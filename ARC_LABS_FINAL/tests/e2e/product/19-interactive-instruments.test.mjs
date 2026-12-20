/**
 * End-to-end: instruments and controls that are operated directly on the 3D bench.
 *
 *  - the colour of a jumper wire is chosen before it is drawn (palette of the wire tool) and
 *    changed afterwards (palette of the selected wire); the connection stays, undo takes it back;
 *  - a multimeter connected across a 9 V battery shows the simulated voltage on its own screen;
 *  - its selector is turned with a click on the model: the measuring mode of the project changes,
 *    and the screen follows; "off" darkens the screen;
 *  - a push button on the bench is pressed by holding the mouse button on its cap.
 *
 * The parts are placed and wired with the real mouse, as a user does it.
 */
import { after, before, test } from 'node:test';
import {
  assert,
  byId,
  closeApp,
  componentOf,
  createProject,
  createUserDataDir,
  drawWire,
  launchApp,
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

const documentOf = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());
const parameterOf = async (reference, parameter) => {
  const document = await documentOf();
  return document.components.find((component) => component.reference === reference)?.parameters[parameter];
};
const wireBetween = async (from, to) => {
  const document = await documentOf();
  const id = (reference) => document.components.find((component) => component.reference === reference).id;
  const [fromReference, fromPin] = from.split('.');
  const [toReference, toPin] = to.split('.');
  return document.wires.find((wire) => wire.from.componentId === id(fromReference) && wire.from.pinId === fromPin && wire.to.componentId === id(toReference) && wire.to.pinId === toPin);
};
/** Page position of a movable part of a component. */
const partPage = async (reference, node) => {
  const component = await componentOf(page, reference);
  const point = await page.evaluate(([id, name]) => window.__NOTREDA_ENGINE_PROBE__.partPage(id, name), [component.id, node]);
  assert.ok(point && point.visible, `${reference} ${node} is on screen`);
  return point;
};
const partState = async (reference, node) => {
  const component = await componentOf(page, reference);
  return page.evaluate(([id, name]) => window.__NOTREDA_ENGINE_PROBE__.partState(id, name), [component.id, node]);
};
/** The reading the simulation reported for the multimeter with its newest result. */
const meterState = () =>
  page.evaluate(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const state = hook.stores.simulation.getState();
    if (state.outdated) return null;
    const result = state.results[state.results.length - 1];
    const meter = hook.session.getDocument().components.find((component) => component.reference === 'MM1').id;
    return result?.componentStates?.find((entry) => entry.componentId === meter)?.quantities ?? null;
  });
const screens = () => page.locator(`${byId('viewport')} .nl-viewport__engine`).getAttribute('data-screens');

test('the wire colour is chosen before drawing and changed afterwards', async () => {
  await createProject(page, 'Ölçü aletleri');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.click(byId('view-top'));
  await settleCamera(page);
  const viewport = await page.locator(byId('viewport')).boundingBox();
  const centre = { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 };
  await placeFromLibrary(page, 'battery-9v', { x: centre.x - 160, y: centre.y });
  await placeFromLibrary(page, 'instrument-multimeter', { x: centre.x + 120, y: centre.y });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);

  // The palette comes with the wire tool; the colour chosen there is the colour of the next wire.
  await page.click(byId('tool-wire'));
  const palette = page.locator(byId('viewport-wire-color'));
  await palette.waitFor();
  assert.match(await palette.innerText(), /Yeni kabloların rengi/);
  await page.click(byId('wire-color-red'));
  assert.equal(await page.locator(byId('wire-color-red')).getAttribute('aria-checked'), 'true');
  await drawWire(page, 'MM1.v', 'BT1.pos');
  await page.click(byId('tool-wire'));
  await page.click(byId('wire-color-black'));
  await drawWire(page, 'MM1.com', 'BT1.neg');
  const red = await wireBetween('MM1.v', 'BT1.pos');
  const black = await wireBetween('MM1.com', 'BT1.neg');
  assert.equal(red.color.toLowerCase(), '#d0312d');
  assert.equal(black.color.toLowerCase(), '#26272a');

  // Afterwards: select the wire, pick another colour. The two pins it joins stay joined.
  const netsBefore = JSON.stringify((await documentOf()).nets);
  await page.click(byId('left-tab-project'));
  await page.click(byId(`outline-wire-${red.id}`));
  await page.locator(byId('viewport-wire-color')).waitFor();
  assert.equal(await page.locator(byId('wire-color-red')).getAttribute('aria-checked'), 'true', 'the palette shows the colour of the selected wire');
  await page.click(byId('wire-color-yellow'));
  assert.equal((await wireBetween('MM1.v', 'BT1.pos')).color.toLowerCase(), '#f0c22e');
  assert.equal(JSON.stringify((await documentOf()).nets), netsBefore, 'the nets are untouched');
  assert.deepEqual((await wiresOf(page)).sort(), ['jumper:MM1.com->BT1.neg', 'jumper:MM1.v->BT1.pos']);
  // The same palette is in the properties of the wire.
  assert.equal(await page.locator(byId('prop-wire-palette-yellow')).getAttribute('aria-checked'), 'true');
  await page.click(byId('prop-wire-palette-green'));
  assert.equal((await wireBetween('MM1.v', 'BT1.pos')).color.toLowerCase(), '#2e9e4f');
  // Undo and redo go through the colours.
  await page.keyboard.press('Control+z');
  assert.equal((await wireBetween('MM1.v', 'BT1.pos')).color.toLowerCase(), '#f0c22e');
  await page.keyboard.press('Control+z');
  assert.equal((await wireBetween('MM1.v', 'BT1.pos')).color.toLowerCase(), '#d0312d');
  await page.keyboard.press('Control+y');
  assert.equal((await wireBetween('MM1.v', 'BT1.pos')).color.toLowerCase(), '#f0c22e');
  await page.click(byId('left-tab-library'));
  await screenshot(page, 'urun-44-kablo-rengi');
});

test('the library offers the wire colours in its wires category', async () => {
  await page.fill(byId('library-search'), '');
  const category = page.locator(byId('category-wires'));
  if ((await category.getAttribute('aria-expanded')) !== 'true') await category.click();
  const choice = page.locator(byId('library-wire-color'));
  await choice.waitFor();
  assert.match(await choice.innerText(), /Yeni kabloların rengi/);
  await page.click(byId('library-wire-palette-purple'));
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().wireColor), '#8b45c4');
  assert.match(await choice.innerText(), /Mor/);
  await page.click(byId('library-wire-draw'));
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().tool), 'wire');
  assert.equal(await page.locator(byId('wire-color-purple')).getAttribute('aria-checked'), 'true');
  await page.click(byId('tool-select'));
  await category.click();
});

test('the multimeter shows the simulated battery voltage on its own screen', async () => {
  // Before any simulation the screen says so instead of showing a number.
  assert.equal(await screens(), '1/1');
  assert.equal((await partState('MM1', 'PART__screen')).display, true);

  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  await page.selectOption(byId('sim-analysis-type'), 'interactive');
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().live === true, undefined, { timeout: 60_000 });
  await page.waitForFunction(
    () => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const state = hook.stores.simulation.getState();
      const result = state.results[state.results.length - 1];
      const meter = hook.session.getDocument().components.find((component) => component.reference === 'MM1').id;
      const reading = result?.componentStates?.find((entry) => entry.componentId === meter)?.quantities.reading;
      return typeof reading === 'number' && Math.abs(reading - 9) < 0.01;
    },
    undefined,
    { timeout: 60_000 },
  );
  const state = await meterState();
  // 9 V behind 1.7 Ω into the 10 MΩ input of the meter.
  const expected = (9 * 10e6) / (10e6 + 1.7);
  assert.ok(Math.abs(state.reading - expected) < 1e-6, `reading ${state.reading} V, expected ${expected} V`);
  assert.equal(state.unit, 'V');
  assert.equal(state.warning, '');
  assert.equal(await screens(), '1/1');
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await screenshot(page, 'urun-45-multimetre-pil-gerilimi');
});

test('the selector of the multimeter is turned on the model and the reading follows', async () => {
  assert.equal(await parameterOf('MM1', 'mode'), 'dc-voltage');
  const before = (await partState('MM1', 'PART__selector')).rotationDeg;
  const knob = await partPage('MM1', 'PART__selector');
  await page.mouse.move(knob.x, knob.y, { steps: 4 });
  await page.waitForFunction(() => /Ölçüm kipi|kipi/i.test(window.__NOTREDA_ENGINE_PROBE__.hoverLabel() ?? ''));
  const hint = await page.evaluate(() => window.__NOTREDA_ENGINE_PROBE__.hoverLabel());
  assert.match(hint, /DC gerilim/);
  assert.match(hint, /tıklama: sonraki konum/);

  // One click: the next position of the selector, AC voltage. A battery has none: 0 V.
  const selectionBefore = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection);
  const placeBefore = (await componentOf(page, 'MM1')).transform;
  await page.mouse.click(knob.x, knob.y);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'MM1').parameters.mode === 'ac-voltage');
  const turned = (await partState('MM1', 'PART__selector')).rotationDeg;
  assert.ok(Math.abs(Math.abs(turned - before) - 30) < 0.5, `the selector turned by one position (${before}° -> ${turned}°)`);
  await page.waitForFunction(
    () => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const state = hook.stores.simulation.getState();
      const result = state.results[state.results.length - 1];
      const meter = hook.session.getDocument().components.find((component) => component.reference === 'MM1').id;
      const quantities = result?.componentStates?.find((entry) => entry.componentId === meter)?.quantities;
      return quantities?.mode === 'ac-voltage' && typeof quantities.reading === 'number' && Math.abs(quantities.reading) < 0.05;
    },
    undefined,
    { timeout: 60_000 },
  );
  // The component was operated, not selected or moved: the selection is what it was.
  assert.deepEqual(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection), selectionBefore);
  assert.deepEqual((await componentOf(page, 'MM1')).transform, placeBefore);

  // Shift + click: one position back, DC voltage again, and 9 V again.
  await page.keyboard.down('Shift');
  await page.mouse.click(knob.x, knob.y);
  await page.keyboard.up('Shift');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'MM1').parameters.mode === 'dc-voltage');
  await page.waitForFunction(
    () => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const state = hook.stores.simulation.getState();
      const result = state.results[state.results.length - 1];
      const meter = hook.session.getDocument().components.find((component) => component.reference === 'MM1').id;
      const quantities = result?.componentStates?.find((entry) => entry.componentId === meter)?.quantities;
      return quantities?.mode === 'dc-voltage' && Math.abs(quantities.reading - 9) < 0.01;
    },
    undefined,
    { timeout: 60_000 },
  );

  // "Off": the screen of the model goes dark.
  await page.keyboard.down('Shift');
  await page.mouse.click(knob.x, knob.y);
  await page.keyboard.up('Shift');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'MM1').parameters.mode === 'off');
  await page.waitForFunction(() => document.querySelector('[data-testid="viewport"] .nl-viewport__engine')?.getAttribute('data-screens') === '0/1', undefined, { timeout: 30_000 });
  assert.equal((await partState('MM1', 'PART__screen')).display, false);
  await page.mouse.click(knob.x, knob.y);
  await page.waitForFunction(() => document.querySelector('[data-testid="viewport"] .nl-viewport__engine')?.getAttribute('data-screens') === '1/1', undefined, { timeout: 30_000 });

  await page.click(byId('toolbar-sim-stop'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().live === false, undefined, { timeout: 30_000 });
});

test('a push button on the bench is pressed by holding the mouse on its cap', async () => {
  const battery = await pinPage(page, 'BT1.pos');
  await placeFromLibrary(page, 'button-tactile-6mm', { x: battery.x, y: battery.y + 150 });
  assert.equal(await parameterOf('SW1', 'pressed'), false);
  const cap = await partPage('SW1', 'PART__cap');
  await page.mouse.move(cap.x, cap.y, { steps: 4 });
  await page.waitForFunction(() => /basmak için/.test(window.__NOTREDA_ENGINE_PROBE__.hoverLabel() ?? ''));
  await page.mouse.down();
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'SW1').parameters.pressed === true);
  const down = await partState('SW1', 'PART__cap');
  assert.ok(Math.hypot(down.offset.x, down.offset.y, down.offset.z) > 0.1, 'the cap is down');
  await page.mouse.up();
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'SW1').parameters.pressed === false);
  const up = await partState('SW1', 'PART__cap');
  assert.ok(Math.hypot(up.offset.x, up.offset.y, up.offset.z) < 0.01, 'the cap is up again');
  // The button stayed where it was put.
  const position = (await componentOf(page, 'SW1')).transform.position;
  await page.mouse.move(cap.x + 60, cap.y + 40, { steps: 4 });
  assert.deepEqual((await componentOf(page, 'SW1')).transform.position, position);
});

test('a connection of the schematic is made on the bench with one click, where there is room for a wire', async () => {
  // What drawing a wire in the schematic records: a connection of the circuit without a wire on the bench.
  await page.evaluate(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const document = hook.session.getDocument();
    const id = (reference) => document.components.find((component) => component.reference === reference).id;
    hook.session.dispatch({ type: 'connectivity/connect', from: { componentId: id('SW1'), pinId: 'p1' }, to: { componentId: id('MM1'), pinId: 'a' }, kind: 'logical' });
  });
  const notice = page.locator(byId('unresolved-notice'));
  await notice.waitFor();
  assert.match(await notice.innerText(), /Tel ile kurulmamış 1 bağlantı/);
  assert.match(await notice.innerText(), /SW1\.p1 ↔ MM1\.a/);
  const before = (await documentOf()).wires.length;
  await page.click(byId('unresolved-connect-all'));
  await page.waitForFunction((count) => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.length === count + 1, before);
  // A jumper wire joins the two pins now, in the colour that is chosen for new wires; the notice is gone.
  const wires = await wiresOf(page);
  assert.ok(wires.includes('jumper:SW1.p1->MM1.a') || wires.includes('jumper:MM1.a->SW1.p1'), wires.join(', '));
  await page.waitForFunction(() => document.querySelector('[data-testid="unresolved-notice"]') === null);
  // One undo takes the wire away and the notice is back: nothing was hidden.
  await page.keyboard.press('Control+z');
  await notice.waitFor();
  await page.keyboard.press('Control+y');
  await page.waitForFunction(() => document.querySelector('[data-testid="unresolved-notice"]') === null);
  await screenshot(page, 'urun-46-sematik-baglantisi-tezgahta');
  assert.deepEqual(consoleErrors, []);
});
