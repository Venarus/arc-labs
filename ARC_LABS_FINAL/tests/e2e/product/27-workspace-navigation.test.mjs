/**
 * End-to-end: finding one's way in a project.
 *
 *  - Ctrl+F goes to the search of the left panel: the filter of the project explorer or the
 *    search of the library, whichever is shown;
 *  - the filter of the project explorer finds parts by reference, name and value, nets by their
 *    pins, connections by their ends; the arrow keys move through the rows;
 *  - Alt+← / Alt+→ go back and forward through the selections, skipping what was deleted;
 *  - the context menu of a library part places it (the command of the palette) and keeps it
 *    among the favourites.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, componentOf, createUserDataDir, launchApp, openSample, removeDir, screenshot, settleCamera, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
  await openSample(page, 'led-buton');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const focused = () => page.evaluate(() => document.activeElement?.dataset.testid ?? null);
const selection = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection);
const rows = (kind) => page.locator(`${byId('project-outline')} [data-testid^="outline-${kind}-"]`).evaluateAll((items) => items.map((item) => item.dataset.testid));
const selectedReference = async () => {
  const selected = await selection();
  if (!selected) return null;
  return page.evaluate(
    ({ kind, id }) => {
      const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
      if (kind === 'component') return document.components.find((component) => component.id === id)?.reference ?? null;
      if (kind === 'net') return document.nets.find((net) => net.id === id)?.name ?? null;
      return id;
    },
    selected,
  );
};

test('Ctrl+F goes to the filter of the project explorer, which finds parts, nets and connections', async () => {
  await page.click(byId('left-tab-project'));
  await page.keyboard.press('Control+f');
  await page.waitForFunction(() => document.activeElement?.dataset.testid === 'outline-filter');
  const totals = await page.evaluate(() => {
    const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
    return document.components.length + document.nets.length + document.wires.length;
  });

  // By reference: the resistor, the two nets it is in and the two connections that end on it.
  await page.keyboard.type('r1');
  await page.waitForSelector(`${byId('outline-filter-count')}[data-shown="5"]`);
  assert.equal(await page.locator(byId('outline-filter-count')).innerText(), `5 / ${totals}`);
  assert.deepEqual(await rows('component'), ['outline-component-R1']);
  assert.equal((await rows('net')).length, 2);
  assert.equal((await rows('wire')).length, 2);
  await screenshot(page, 'urun-61-proje-gezgini-suzgec');

  // By value, without Turkish letters, with two words.
  await page.fill(byId('outline-filter'), '330');
  await page.waitForSelector(`${byId('outline-filter-count')}[data-shown="1"]`);
  assert.deepEqual(await rows('component'), ['outline-component-R1']);
  await page.fill(byId('outline-filter'), 'DIRENC eksenel');
  await page.waitForSelector(`${byId('outline-filter-count')}[data-shown="1"]`);
  assert.deepEqual(await rows('component'), ['outline-component-R1']);

  await page.fill(byId('outline-filter'), 'zzz');
  await page.waitForSelector(`${byId('outline-filter-count')}[data-shown="0"]`);
  assert.match(await page.locator(byId('project-outline')).innerText(), /Aramaya uyan bileşen, ağ ya da bağlantı yok\./);

  // Escape empties the filter and leaves the cursor in it.
  await page.focus(byId('outline-filter'));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('[data-testid="outline-filter"]').value === '');
  assert.equal(await focused(), 'outline-filter');
  assert.equal((await rows('component')).length, 5);
});

test('the arrow keys move through the rows of the project explorer', async () => {
  await page.focus(byId('outline-filter'));
  await page.keyboard.press('ArrowDown');
  assert.equal(await focused(), 'outline-component-BB1');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focused(), 'outline-component-SW1');
  await page.keyboard.press('Enter');
  assert.equal(await selectedReference(), 'SW1');
  await page.keyboard.press('End');
  assert.match(await focused(), /^outline-wire-/);
  await page.keyboard.press('Home');
  assert.equal(await focused(), 'outline-component-BB1');
  await page.keyboard.press('ArrowUp');
  assert.equal(await focused(), 'outline-filter');
});

test('Alt+← and Alt+→ go back and forward through the selections and skip what was deleted', async () => {
  // The trail so far: SW1. Three more selections.
  await page.click(byId('outline-component-R1'));
  await page.click(byId('outline-component-D1'));
  await page.click(byId('outline-net-NET1'));
  assert.equal(await selectedReference(), 'NET1');

  await page.keyboard.press('Alt+ArrowLeft');
  assert.equal(await selectedReference(), 'D1');
  await page.keyboard.press('Alt+ArrowLeft');
  assert.equal(await selectedReference(), 'R1');
  await page.keyboard.press('Alt+ArrowRight');
  assert.equal(await selectedReference(), 'D1');

  // The palette offers both directions here, with their keys.
  await page.keyboard.press('Control+k');
  await page.waitForSelector(byId('command-palette'));
  await page.keyboard.type('seçime');
  const offered = await page.locator(`${byId('command-palette-list')} [role="option"]`).evaluateAll((items) => items.map((item) => `${item.dataset.command} ${item.querySelector('kbd')?.textContent ?? ''}`));
  assert.ok(offered.includes('navigate.back Alt+←') && offered.includes('navigate.forward Alt+→'), offered.join(' | '));
  await page.click(`${byId('command-palette-list')} [data-command="navigate.back"]`);
  await page.waitForSelector(byId('command-palette'), { state: 'detached' });
  assert.equal(await selectedReference(), 'R1');
  await page.keyboard.press('Alt+ArrowRight');
  assert.equal(await selectedReference(), 'D1');

  // With nothing selected, "back" returns to the part that was selected last.
  await page.focus(byId('outline-component-BB1'));
  await page.keyboard.press('Escape');
  assert.equal(await selection(), null);
  await page.keyboard.press('Alt+ArrowLeft');
  assert.equal(await selectedReference(), 'D1');

  // A deleted part is skipped; undo brings it back.
  const diode = await componentOf(page, 'D1');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => !window.__NOTREDA_TEST_HOOK__.session.getDocument().components.some((component) => component.reference === 'D1'));
  await page.keyboard.press('Alt+ArrowLeft');
  assert.equal(await selectedReference(), 'R1');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.some((component) => component.reference === 'D1'));
  assert.deepEqual(await componentOf(page, 'D1'), diode);
});

test('the context menu of a library part places it and keeps it among the favourites', async () => {
  await page.click(byId('view-top'));
  await settleCamera(page);
  await page.click(byId('left-tab-library'));
  await page.keyboard.press('Control+f');
  await page.waitForFunction(() => document.activeElement?.dataset.testid === 'library-search');
  await page.keyboard.type('led-5mm');
  await page.waitForSelector(byId('library-row-led-5mm'));

  await page.click(byId('library-row-led-5mm'), { button: 'right', position: { x: 60, y: 12 } });
  await page.waitForSelector(byId('context-menu'));
  const entries = await page.locator(`${byId('context-menu')} [role="menuitem"]`).evaluateAll((items) => items.map((item) => `${item.dataset.testid}: ${item.textContent}`));
  assert.deepEqual(entries, ['context-menu-place: Tezgâha yerleştir', 'context-menu-favorite: Sık kullanılanlara ekle']);
  await page.click(byId('context-menu-favorite'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.favorites.includes('led-5mm'));

  await page.click(byId('library-row-led-5mm'), { button: 'right', position: { x: 60, y: 12 } });
  await page.waitForSelector(byId('context-menu'));
  assert.equal(await page.locator(byId('context-menu-favorite')).innerText(), 'Sık kullanılanlardan çıkar');
  // Placing from the menu is the placement of the library: the part follows the pointer until it is put down.
  const before = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length);
  await page.click(byId('context-menu-place'));
  await page.waitForFunction(() => window.__NOTREDA_ENGINE_PROBE__.state().placing === 'led-5mm');
  const box = await page.locator(byId('viewport')).boundingBox();
  const point = { x: box.x + 140, y: box.y + box.height - 110 };
  await page.mouse.move(point.x + 30, point.y + 20, { steps: 4 });
  await page.mouse.move(point.x, point.y, { steps: 6 });
  await page.waitForTimeout(250);
  await page.mouse.click(point.x, point.y);
  await page.waitForFunction((count) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === count + 1, before);
  assert.equal((await componentOf(page, 'D2')).definitionId, 'led-5mm');
  assert.deepEqual(consoleErrors, []);
});
