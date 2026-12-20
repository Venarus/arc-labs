/**
 * End-to-end: editing the bench with the mouse and the keyboard. What the user does in the 3D
 * view — moving a part, pulling it out of the breadboard, turning it, removing a wire — changes
 * the one project of the application, as steps that can be undone.
 *
 * The bench is the example "Buton ile LED": a battery beside a breadboard with a push button, a
 * resistor and an LED, and two jumper wires from the battery to the breadboard.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, componentOf, createUserDataDir, launchApp, middle, openSample, partNetsOf, pinPage, removeDir, screenshot, settleCamera, waitForModules, wiresOf } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

const CIRCUIT = [
  ['BT1.neg', 'D1.cathode'],
  ['BT1.pos', 'SW1.p1', 'SW1.p2'],
  ['D1.anode', 'R1.2'],
  ['R1.1', 'SW1.p3', 'SW1.p4'],
];

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
  await openSample(page, 'led-buton');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.click(byId('view-top'));
  await settleCamera(page);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await page.click(byId('view-zoom-out'));
  await settleCamera(page);
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

/** Pixels per millimetre of the top view, from two neighbouring breadboard holes (2.54 mm apart). */
async function scale() {
  const first = await pinPage(page, 'BB1.a1');
  const second = await pinPage(page, 'BB1.a2');
  return Math.hypot(second.x - first.x, second.y - first.y) / 2.54;
}

/** Presses the left button on a point, moves the pointer by the given pixels and releases it. */
async function drag(from, dx, dy) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(from.x + (dx * step) / 12, from.y + (dy * step) / 12);
    await page.waitForTimeout(15);
  }
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(250);
}

const undo = () => page.keyboard.press('Control+z');
const redo = () => page.keyboard.press('Control+y');
const positionOf = async (reference) => (await componentOf(page, reference)).transform.position;

test('the example is the expected circuit', async () => {
  assert.deepEqual(await partNetsOf(page), CIRCUIT);
  const wires = await wiresOf(page);
  assert.ok(wires.includes('jumper:BT1.pos->BB1.a2'));
  assert.ok(wires.includes('jumper:BT1.neg->BB1.e9'));
  // A jumper wire is stored by the two pins it connects, without coordinates: it is drawn
  // between wherever those pins are.
  const stored = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.filter((wire) => wire.kind === 'jumper'));
  for (const wire of stored) assert.equal(wire.path, undefined);
});

test('a part is moved with the mouse: its position changes in the project, its wires stay attached', async () => {
  const pixelsPerMillimetre = await scale();
  const before = await positionOf('BT1');
  const pinBefore = await pinPage(page, 'BT1.pos');
  const grip = middle(pinBefore, await pinPage(page, 'BT1.neg'));
  // 20 mm to the left and 10 mm towards the viewer.
  await drag(grip, -20 * pixelsPerMillimetre, 10 * pixelsPerMillimetre);
  await page.waitForFunction((x) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.position.x !== x, before.x);

  const moved = await positionOf('BT1');
  // Positions snap to the grid of the project (2.54 mm).
  assert.ok(Math.abs(moved.x - before.x + 20) <= 2.6, `moved ${moved.x - before.x} mm along X`);
  assert.ok(Math.abs(moved.z - before.z - 10) <= 2.6, `moved ${moved.z - before.z} mm along Z`);
  assert.equal(moved.y, before.y, 'the battery stays on the bench');
  // The pin the wire ends on went with the part ...
  const pinAfter = await pinPage(page, 'BT1.pos');
  assert.ok(Math.abs(pinAfter.x - pinBefore.x - (moved.x - before.x) * pixelsPerMillimetre) < 3);
  assert.ok(Math.abs(pinAfter.y - pinBefore.y - (moved.z - before.z) * pixelsPerMillimetre) < 3);
  // ... and nothing about the circuit changed.
  assert.deepEqual(await partNetsOf(page), CIRCUIT);
  assert.ok((await wiresOf(page)).includes('jumper:BT1.pos->BB1.a2'));
  await screenshot(page, 'urun-24-3d-pil-tasindi');

  // One step back, one step forward.
  await undo();
  await page.waitForFunction((x) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.position.x === x, before.x);
  assert.deepEqual(await positionOf('BT1'), before);
  await redo();
  await page.waitForFunction((x) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.position.x === x, moved.x);
});

test('the R key turns the selected part by a quarter turn', async () => {
  const before = (await componentOf(page, 'BT1')).transform.rotation;
  const pinBefore = await pinPage(page, 'BT1.pos');
  const grip = middle(pinBefore, await pinPage(page, 'BT1.neg'));
  await page.mouse.click(grip.x, grip.y);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.kind === 'component');
  await page.keyboard.press('r');
  await page.waitForFunction((y) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.rotation.y !== y, before.y);
  const turned = (await componentOf(page, 'BT1')).transform.rotation;
  const delta = (((turned.y - before.y) % 360) + 360) % 360;
  assert.ok(delta === 90 || delta === 270, `turned by ${turned.y - before.y}°`);
  // The terminals moved with the turn; the wires are still the same connections.
  const pinAfter = await pinPage(page, 'BT1.pos');
  assert.ok(Math.hypot(pinAfter.x - pinBefore.x, pinAfter.y - pinBefore.y) > 2, 'the positive terminal is somewhere else now');
  assert.deepEqual(await partNetsOf(page), CIRCUIT);
  await undo();
  await page.waitForFunction((y) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.rotation.y === y, before.y);
});

test('pulling the LED out of the breadboard opens the circuit; undo seats it again', async () => {
  const pixelsPerMillimetre = await scale();
  const lens = middle(await pinPage(page, 'D1.anode'), await pinPage(page, 'D1.cathode'));
  // Far below the breadboard, onto the free bench.
  await drag(lens, 10 * pixelsPerMillimetre, 55 * pixelsPerMillimetre);
  await page.waitForFunction(() => !window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.some((wire) => wire.kind === 'contact' && wire.from.pinId === 'anode'), undefined, { timeout: 15_000 });

  const wires = await wiresOf(page);
  assert.ok(!wires.some((wire) => wire.startsWith('contact:D1.')), 'the LED has no contact with the breadboard any more');
  // The LED is in no net; the rest of the circuit is what it was, with the two strips now ending open.
  const nets = await partNetsOf(page);
  assert.ok(!nets.flat().some((pin) => pin.startsWith('D1.')), JSON.stringify(nets));
  assert.deepEqual(
    nets.filter((net) => net.length > 1),
    [
      ['BT1.pos', 'SW1.p1', 'SW1.p2'],
      ['R1.1', 'SW1.p3', 'SW1.p4'],
    ],
  );
  await screenshot(page, 'urun-25-3d-led-cikarildi');

  await undo();
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.filter((wire) => wire.kind === 'contact' && ['anode', 'cathode'].includes(wire.from.pinId)).length === 2);
  assert.deepEqual(await partNetsOf(page), CIRCUIT);
});

test('a wire is selected with a click and removed with Delete; undo brings the connection back', async () => {
  // A point of the wire as it is drawn: the wire leaves the stud through the snap connector on
  // top of the battery and hangs down to the board, so it is not on the straight line between
  // its two ends (which leads through the battery).
  const battery = await componentOf(page, 'BT1');
  const on = await page.evaluate((batteryId) => {
    const probe = window.__NOTREDA_ENGINE_PROBE__;
    const engine = probe.engine();
    const wire = engine.getProject().wires.find((entry) => entry.start.pin?.componentId === batteryId && entry.start.pin?.pinId === 'neg');
    const midpoint = engine.debug.scene.wires.getSpanMidpoint(wire.id, 0);
    return probe.worldPage({ x: midpoint.x, y: midpoint.y, z: midpoint.z });
  }, battery.id);
  assert.ok(on && on.visible, 'the middle of the wire is on screen');
  await page.mouse.click(on.x, on.y);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.kind === 'wire', undefined, { timeout: 10_000 });
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.filter((wire) => wire.kind === 'jumper').length === 1);
  assert.ok(!(await wiresOf(page)).includes('jumper:BT1.neg->BB1.e9'));
  // The negative terminal of the battery is not connected to the LED any more.
  const nets = await partNetsOf(page);
  assert.ok(!nets.some((net) => net.includes('BT1.neg') && net.includes('D1.cathode')), JSON.stringify(nets));

  await undo();
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.filter((wire) => wire.kind === 'jumper').length === 2);
  assert.deepEqual(await partNetsOf(page), CIRCUIT);
  assert.deepEqual(consoleErrors, []);
});

test('a component is dragged out of the library and dropped onto the breadboard: it is seated where it is dropped', async () => {
  const before = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length);
  await page.click(byId('left-tab-library'));
  await page.fill(byId('library-search'), 'resistor-axial');
  const row = await page.locator(byId('library-row-resistor-axial')).boundingBox();
  // Free holes of the breadboard: the leads of the resistor (10.16 mm apart) go into d16 and d20.
  const target = middle(await pinPage(page, 'BB1.d16'), await pinPage(page, 'BB1.d20'));

  // A real drag with the mouse: press on the row of the library, move onto the view, release.
  await page.mouse.move(row.x + 60, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(row.x + 110, row.y + row.height / 2 + 8, { steps: 4 });
  await page.mouse.move(target.x - 60, target.y - 30, { steps: 8 });
  // While the drag is over the view, the engine shows the preview of the component under it.
  await page.waitForFunction(() => window.__NOTREDA_ENGINE_PROBE__.state().placing === 'resistor-axial');
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await page.waitForTimeout(200);
  await screenshot(page, 'urun-34-kutuphaneden-surukleme');
  await page.mouse.up();
  await page.waitForFunction((count) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === count + 1, before, { timeout: 15_000 });

  // The new resistor is a component of the project, seated in the holes it was dropped on, and selected.
  const resistor = await componentOf(page, 'R2');
  assert.equal(resistor.definitionId, 'resistor-axial');
  const wires = await wiresOf(page);
  assert.ok(wires.includes('contact:R2.1->BB1.d16') && wires.includes('contact:R2.2->BB1.d20'), JSON.stringify(wires.filter((wire) => wire.includes('R2'))));
  assert.equal((await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection)).id, resistor.id);
  assert.equal((await page.evaluate(() => window.__NOTREDA_ENGINE_PROBE__.state())).operation, null);
  // The strips of the breadboard connect nothing else there: the circuit of the example is unchanged.
  assert.deepEqual((await partNetsOf(page)).filter((net) => net.length > 1), CIRCUIT);

  // A drag that ends outside the view places nothing.
  await page.mouse.move(row.x + 60, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(row.x + 100, row.y + 160, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length), before + 1);
  assert.equal((await page.evaluate(() => window.__NOTREDA_ENGINE_PROBE__.state())).operation, null);

  // One step of the history, like every other edit.
  await undo();
  await page.waitForFunction((count) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === count, before);
  await page.fill(byId('library-search'), '');
  assert.deepEqual(await partNetsOf(page), CIRCUIT);
  assert.deepEqual(consoleErrors, []);
});

test('the keyboard edits the bench: arrow keys nudge the selected part by a grid step, Ctrl+D duplicates it', async () => {
  const battery = await componentOf(page, 'BT1');
  const grip = middle(await pinPage(page, 'BT1.pos'), await pinPage(page, 'BT1.neg'));
  await page.mouse.click(grip.x, grip.y);
  await page.waitForFunction((id) => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.id === id, battery.id);
  const before = await positionOf('BT1');
  const at = (x, z) =>
    page.waitForFunction(
      ([wantedX, wantedZ]) => {
        const position = window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.position;
        return Math.abs(position.x - wantedX) < 1e-6 && Math.abs(position.z - wantedZ) < 1e-6;
      },
      [x, z],
      { timeout: 10_000 },
    );

  // One key press is one step of the grid (2.54 mm), in the direction of the arrow on the screen.
  await page.keyboard.press('ArrowLeft');
  await at(before.x - 2.54, before.z);
  await page.keyboard.press('ArrowUp');
  await at(before.x - 2.54, before.z - 2.54);
  // The wires went with the battery: the circuit is the same.
  assert.deepEqual(await partNetsOf(page), CIRCUIT);

  // Ctrl+D puts a copy into the next free place; the copy is a part of its own, connected to nothing.
  const count = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length);
  await page.keyboard.press('Control+d');
  await page.waitForFunction((expected) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === expected, count + 1, { timeout: 10_000 });
  const copy = await componentOf(page, 'BT2');
  assert.equal(copy.definitionId, 'battery-9v');
  assert.notEqual(copy.id, battery.id);
  assert.deepEqual(copy.parameters, battery.parameters);
  assert.ok(!(await wiresOf(page)).some((wire) => wire.includes('BT2.')), 'the copy has no connection');
  assert.deepEqual((await partNetsOf(page)).filter((net) => net.length > 1), CIRCUIT);

  // Three steps of the history: the copy, and the two moves.
  await undo();
  await page.waitForFunction((expected) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === expected, count);
  await undo();
  await at(before.x - 2.54, before.z);
  await undo();
  await at(before.x, before.z);
  assert.deepEqual(await partNetsOf(page), CIRCUIT);
  assert.deepEqual(consoleErrors, []);
});
