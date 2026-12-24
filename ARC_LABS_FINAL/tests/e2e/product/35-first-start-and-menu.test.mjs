/**
 * End-to-end: the first start and the menu of the bench.
 *
 *  - the first project that is opened begins with a short tour; it goes on with a click, is kept as seen, and
 *    is shown again from the Help menu;
 *  - a right click on a part, a wire and the empty bench opens the menu that belongs to it.
 */
import { after, before, test } from 'node:test';
import { assert, byId, chooseMenu, closeApp, createUserDataDir, launchApp, openSample, pinPage, removeDir, settleCamera, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const count = (id) => page.locator(byId(id)).count();
const step = () => page.locator(byId('tour')).getAttribute('data-step');
const menuItems = () => page.locator(`${byId('context-menu')} [role="menuitem"]`).evaluateAll((items) => items.map((item) => item.dataset.testid.replace('context-menu-', '')));

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 860 }, view: 'simple', tour: true }));
  await openSample(page, 'led-buton');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('the first project begins with the tour, and only the first', { timeout: 60_000 }, async () => {
  await page.waitForSelector(byId('tour'));
  const seen = [];
  while (await count('tour')) {
    seen.push(await step());
    // The card never leaves the window.
    const card = await page.locator('.nl-tour__card').boundingBox();
    assert.ok(card.x >= 0 && card.y >= 0 && card.x + card.width <= 1440 && card.y + card.height <= 860, JSON.stringify(card));
    await page.click(byId('tour-next'));
    await page.waitForTimeout(150);
  }
  assert.deepEqual(seen, ['parts', 'bench', 'wire', 'run', 'views', 'tools']);
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.learning.tourSeen), true);
  await page.click(byId('tab-schematic'));
  await page.click(byId('tab-design3d'));
  await page.waitForTimeout(1200);
  assert.equal(await count('tour'), 0);
  await chooseMenu(page, 'help', 'tour');
  await page.waitForSelector(byId('tour'));
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction((id) => document.querySelector(id)?.dataset.step === 'bench', byId('tour'));
  await page.keyboard.press('Escape');
  assert.equal(await count('tour'), 0);
});

test('a right click opens the menu of what is under the pointer', { timeout: 60_000 }, async () => {
  await settleCamera(page);
  const cathode = await pinPage(page, 'D1.cathode');
  await page.mouse.click(cathode.x, cathode.y - 12, { button: 'right' });
  await page.waitForSelector(byId('context-menu'));
  const part = await menuItems();
  assert.ok(part.includes('wire') && part.includes('edit.rotate-cw') && part.includes('edit.delete'), part.join());
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.kind), 'component');
  await page.keyboard.press('Escape');
  assert.equal(await count('context-menu'), 0);

  // The black wire of the battery, in the middle of what is drawn of it: it is coloured from its menu.
  const wire = await page.evaluate(() => {
    const probe = window.__NOTREDA_ENGINE_PROBE__;
    const engine = probe.engine();
    const battery = window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((entry) => entry.reference === 'BT1');
    const found = engine.getProject().wires.find((entry) => entry.start.pin?.componentId === battery.id && entry.start.pin?.pinId === 'neg');
    const middle = engine.debug.scene.wires.getSpanMidpoint(found.id, 0);
    return { id: found.id, ...probe.worldPage({ x: middle.x, y: middle.y, z: middle.z }) };
  });
  await page.mouse.click(wire.x, wire.y, { button: 'right' });
  await page.waitForSelector(byId('context-menu-color-blue'));
  assert.ok((await menuItems()).includes('edit.delete'));
  await page.click(byId('context-menu-color-blue'));
  assert.equal(await page.evaluate((id) => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.find((entry) => entry.id === id).color.toLowerCase(), wire.id), '#2b6fd6');

  const bench = await page.locator('.nl-viewport__engine').boundingBox();
  await page.mouse.click(bench.x + 40, bench.y + bench.height - 60, { button: 'right' });
  await page.waitForSelector(byId('context-menu'));
  const empty = await menuItems();
  assert.ok(empty.includes('run') && empty.includes('add') && empty.includes('advisor') && empty.includes('grid'), empty.join());
  await page.click(byId('context-menu-grid'));
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().gridVisible), false);
  await page.mouse.click(bench.x + 40, bench.y + bench.height - 60, { button: 'right' });
  await page.click(byId('context-menu-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'running', undefined, { timeout: 60_000 });
  // The button of the circuit is pressed from its menu.
  const corners = [await pinPage(page, 'SW1.p1'), await pinPage(page, 'SW1.p4')];
  await page.mouse.click((corners[0].x + corners[1].x) / 2, (corners[0].y + corners[1].y) / 2 - 6, { button: 'right' });
  await page.waitForSelector(byId('context-menu'));
  const operated = await menuItems();
  assert.ok(operated.includes('press'), operated.join());
  await page.click(byId('context-menu-press'));
  await page.waitForFunction(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const led = hook.session.getDocument().components.find((entry) => entry.reference === 'D1');
    return (hook.stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === led.id)?.quantities.brightness ?? 0) > 0.05;
  }, undefined, { timeout: 20_000 });
  assert.deepEqual(consoleErrors, []);
});
