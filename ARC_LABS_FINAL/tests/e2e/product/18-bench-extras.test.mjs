/**
 * End-to-end: small things a student trips over on the 3D bench.
 *
 *  - an empty bench says how a circuit is started;
 *  - a part that sits in the breadboard is duplicated into the next free holes, not left hovering;
 *  - duplicating and turning are in the Edit menu, with the keys that do the same;
 *  - a view turned by hand is no longer shown as "Üst";
 *  - the list of keyboard shortcuts covers the bench and the editors, not only the file commands.
 */
import { after, before, test } from 'node:test';
import {
  assert,
  byId,
  chooseMenu,
  closeApp,
  componentOf,
  createProject,
  createUserDataDir,
  launchApp,
  middle,
  pinPage,
  placeFromLibrary,
  removeDir,
  screenshot,
  settleCamera,
  waitForModules,
  wiresOf,
} from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const select = async (reference) => {
  await page.click(byId('left-tab-project'));
  await page.click(byId(`outline-component-${reference}`));
  await page.click(byId('left-tab-library'));
};
const contactsOf = async (reference) => (await wiresOf(page)).filter((entry) => entry.startsWith(`contact:${reference}.`)).sort();

test('an empty bench says where to start, and stops saying it with the first part', async () => {
  await createProject(page, 'Tezgâh');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  const hint = page.locator(byId('bench-empty-hint'));
  await hint.waitFor();
  const text = await hint.innerText();
  assert.match(text, /Tezgâh boş/);
  assert.match(text, /breadboard’u tezgâha sürükleyin/);
  assert.match(text, /Kablo Çiz aracıyla \(K\)/);
  await screenshot(page, 'urun-42-bos-tezgah-ipucu');

  await page.click(byId('view-top'));
  await settleCamera(page);
  const viewport = await page.locator(byId('viewport')).boundingBox();
  // The note lies over the bench without taking the drop away from it.
  await placeFromLibrary(page, 'breadboard-half-400', { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 });
  assert.equal(await hint.count(), 0);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
});

test('a seated resistor is duplicated into the next free holes of the board (Edit menu)', async () => {
  await placeFromLibrary(page, 'resistor-axial', middle(await pinPage(page, 'BB1.d4'), await pinPage(page, 'BB1.d8')));
  assert.deepEqual(await contactsOf('R1'), ['contact:R1.1->BB1.d4', 'contact:R1.2->BB1.d8']);

  await select('R1');
  await chooseMenu(page, 'edit', 'duplicate');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.some((component) => component.reference === 'R2'));
  const copy = await contactsOf('R2');
  // Both leads of the copy sit in holes of the board - other holes, in the same row.
  assert.equal(copy.length, 2, copy.join(', '));
  for (const contact of copy) assert.match(contact, /^contact:R2\.[12]->BB1\.d\d+$/);
  assert.ok(!copy.some((contact) => /BB1\.d[48]$/.test(contact)), copy.join(', '));
  const [original, duplicate] = [await componentOf(page, 'R1'), await componentOf(page, 'R2')];
  assert.ok(Math.abs(duplicate.transform.position.y - original.transform.position.y) < 0.01, 'the copy is seated at the height of the original');
  // The copy is what is selected now, and one undo takes the whole duplication back.
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.kind), 'component');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => !window.__NOTREDA_TEST_HOOK__.session.getDocument().components.some((component) => component.reference === 'R2'));
  await page.keyboard.press('Control+y');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.some((component) => component.reference === 'R2'));
  assert.deepEqual(await contactsOf('R2'), copy);
});

test('the Edit menu turns the selected part, as the R key does', async () => {
  await placeFromLibrary(page, 'battery-9v', { x: (await pinPage(page, 'BB1.a1')).x - 150, y: (await pinPage(page, 'BB1.a1')).y - 20 });
  await select('BT1');
  const before = (await componentOf(page, 'BT1')).transform.rotation.y;
  await chooseMenu(page, 'edit', 'rotate-clockwise');
  await page.waitForFunction((angle) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.rotation.y !== angle, before);
  const turned = (await componentOf(page, 'BT1')).transform.rotation.y;
  assert.equal((((before - turned) % 360) + 360) % 360, 90, `${before}° -> ${turned}°: a quarter turn clockwise seen from above`);
  await chooseMenu(page, 'edit', 'rotate-counter-clockwise');
  await page.waitForFunction((angle) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.rotation.y !== angle, turned);
  assert.equal((((await componentOf(page, 'BT1')).transform.rotation.y - before) % 360 + 360) % 360, 0);
});

test('a view that was turned by hand is not shown as a named view any more', async () => {
  await page.click(byId('view-top'));
  await settleCamera(page);
  assert.equal(await page.locator(byId('viewport')).getAttribute('data-orientation'), 'top');
  assert.equal(await page.locator(byId('view-top')).getAttribute('aria-pressed'), 'true');
  const box = await page.locator(byId('viewport')).boundingBox();
  const centre = { x: box.x + box.width / 2, y: box.y + box.height * 0.7 };
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(centre.x + 80, centre.y - 40, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  assert.equal(await page.locator(byId('viewport')).getAttribute('data-orientation'), 'free');
  assert.equal(await page.locator(byId('view-top')).getAttribute('aria-pressed'), 'false');
  // The button brings the named view back.
  await page.click(byId('view-top'));
  await settleCamera(page);
  assert.equal(await page.locator(byId('view-top')).getAttribute('aria-pressed'), 'true');
});

test('the shortcut list covers the bench and the editors', async () => {
  await chooseMenu(page, 'help', 'shortcuts');
  const dialog = page.locator(byId('dialog-shortcuts'));
  await dialog.waitFor();
  const text = await dialog.innerText();
  for (const expected of ['GENEL', '3D TASARIM TEZGÂHI', 'ŞEMATİK', 'PCB TASARIMI', 'Ctrl+D', 'R / Shift+R', 'S / T / D / K', 'Sağ tuşla sürükle', 'V / W / J / L', 'S / X / V / M']) {
    assert.ok(text.toLocaleUpperCase('tr').includes(expected.toLocaleUpperCase('tr')), `the list names "${expected}"`);
  }
  await screenshot(page, 'urun-43-klavye-kisayollari');
  await page.keyboard.press('Escape');
  assert.deepEqual(consoleErrors, []);
});
