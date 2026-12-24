/**
 * End-to-end: the simulation workbench leaves nothing out of reach on an ordinary window.
 *
 * With both side panels of the application open the workbench is narrow. Its eleven tabs do not
 * fit beside the analysis settings, the result tables are wider than the panel, and the 3D
 * laboratory above it is small. A student must still get at every tab, read every column, give
 * the laboratory more room and be told why a run failed - without knowing where to look.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createUserDataDir, launchApp, openSample, removeDir, screenshot, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1366, height: 768 } }));
  await openSample(page, 'led-buton');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'), { timeout: 30_000 });
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

/** True when the element lies completely inside the strip of tabs. */
const inStrip = (testId) =>
  page.evaluate((id) => {
    const strip = document.querySelector('.nl-sim-tabs').getBoundingClientRect();
    const tab = document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
  }, testId);

test('tabs that do not fit are announced by an arrow and brought in by it', async () => {
  // The last tabs are outside the strip, and the arrow on that side says so.
  assert.equal(await inStrip('sim-tab-mcu'), true);
  assert.equal(await inStrip('sim-tab-results'), true);
  assert.equal(await inStrip('sim-tab-logic'), false);
  const previous = page.locator(byId('sim-tabs-previous'));
  const next = page.locator(byId('sim-tabs-next'));
  assert.equal(await previous.isDisabled(), true, 'nothing is hidden on the left');
  assert.equal(await next.isDisabled(), false);
  assert.equal(await next.getAttribute('title'), 'Sonraki sekmeler');
  for (let step = 0; step < 4 && !(await next.isDisabled()); step += 1) await next.click();
  assert.equal(await inStrip('sim-tab-logic'), true, 'the logic analyzer came into view');
  assert.equal(await next.isDisabled(), true, 'the arrow is dim where nothing is hidden');
  assert.equal(await previous.getAttribute('title'), 'Önceki sekmeler');

  // A tab chosen while it was out of sight is scrolled into the strip ...
  for (let step = 0; step < 4 && !(await previous.isDisabled()); step += 1) await previous.click();
  assert.equal(await inStrip('sim-tab-logic'), false);
  await page.evaluate(() => document.querySelector('[data-testid="sim-tab-logic"]').click());
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-workbench"]').dataset.tab === 'logic');
  await page.waitForTimeout(150);
  assert.equal(await inStrip('sim-tab-logic'), true);
  // ... and after that the strip is the user's again: scrolled back to the first tabs, it stays there.
  for (let step = 0; step < 4 && !(await previous.isDisabled()); step += 1) await previous.click();
  await page.waitForTimeout(150);
  assert.equal(await inStrip('sim-tab-mcu'), true);
  assert.equal(await inStrip('sim-tab-logic'), false, 'the selected tab is not pulled back into view');
  await page.click(byId('sim-tab-results'));
});

test('the result tables fit the panel and the analysis settings are not cut off', async () => {
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 120_000 });
  await page.waitForSelector(byId('sim-component-table'));
  const layout = await page.evaluate(() => {
    const panel = document.querySelector('.nl-sim-panel');
    const table = document.querySelector('[data-testid="sim-component-table"]').getBoundingClientRect();
    const select = document.querySelector('[data-testid="sim-analysis-type"]');
    const sidebar = document.querySelector('[data-testid="sim-sidebar"]');
    return {
      panelOverflow: panel.scrollWidth - panel.clientWidth,
      tableRight: table.right,
      panelRight: panel.getBoundingClientRect().right,
      // The widest option of the analysis list fits into the control.
      selectWidth: select.getBoundingClientRect().width,
      sidebarOverflow: sidebar.scrollWidth - sidebar.clientWidth,
    };
  });
  assert.ok(layout.panelOverflow <= 0, `the panel does not scroll sideways (${layout.panelOverflow} px)`);
  assert.ok(layout.tableRight <= layout.panelRight + 1, 'the last column of the parts table is inside the panel');
  assert.ok(layout.selectWidth >= 200, `the analysis list has the width of the sidebar (${layout.selectWidth} px)`);
  assert.ok(layout.sidebarOverflow <= 0);
  await screenshot(page, 'urun-40-simulasyon-tezgahi');
});

test('the line between the laboratory and the workbench is a handle', async () => {
  const laboratory = page.locator(byId('center-laboratory'));
  const handle = page.locator(byId('center-split'));
  const before = (await laboratory.boundingBox()).height;
  const box = await handle.boundingBox();
  // Dragged down by 60 px, the laboratory is 60 px taller (the workbench is still above its smallest height).
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 60, { steps: 6 });
  await page.mouse.up();
  const enlarged = (await laboratory.boundingBox()).height;
  assert.ok(Math.abs(enlarged - before - 60) <= 4, `laboratory ${before} -> ${enlarged}`);
  // The workbench keeps a usable height however far the handle is pushed.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, 2000, { steps: 4 });
  await page.mouse.up();
  assert.ok((await page.locator(byId('center-surface')).boundingBox()).height >= 150);
  // A double click gives both their share back.
  await handle.dblclick();
  const restored = (await laboratory.boundingBox()).height;
  assert.ok(Math.abs(restored - before) <= 4, `laboratory ${restored} after the double click, ${before} before`);
});

test('a run that fails says why, in the workbench itself', async () => {
  // An AC sweep needs an input source; this circuit has a battery but nothing is chosen.
  await page.selectOption(byId('sim-analysis-type'), 'ac-sweep');
  await page.click(byId('sim-run'));
  const banner = page.locator(byId('sim-failed'));
  await banner.waitFor({ timeout: 60_000 });
  const text = await banner.innerText();
  assert.match(text, /^Simülasyon başarısız oldu:/);
  assert.ok(text.length > 60, `the banner carries the reason: ${text}`);
  // The message list of the application says the same instead of "finished (failed)".
  const messages = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.diagnostics.getState().entries.map((entry) => entry.text));
  assert.ok(messages.some((entry) => entry.startsWith('Simülasyon başarısız oldu: ')), messages.slice(-4).join(' | '));
  assert.ok(!messages.some((entry) => /Simülasyon tamamlandı \(/.test(entry)));
  await screenshot(page, 'urun-41-simulasyon-basarisiz');

  // A run that succeeds takes the banner away again.
  await page.selectOption(byId('sim-analysis-type'), 'dc-operating-point');
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 120_000 });
  assert.equal(await banner.count(), 0);
  assert.deepEqual(consoleErrors, []);
});
