/**
 * End-to-end: the virtual instruments with a microcontroller, and the two-way link between
 * the schematic and the bench.
 *
 * Part 1 — an Arduino Uno R3 runs one of the example programs of the product; the
 * oscilloscope shows the square wave on D13 with the frequency the program defines.
 * Part 2 — a component and a connection are added in the schematic: both exist in the project
 * at once, and the 3D workspace says honestly that they are not on the bench yet. A connection
 * that exists physically cannot be removed from the schematic.
 */
import { after, before, test } from 'node:test';
import {
  assert,
  byId,
  closeApp,
  commitField,
  componentOf,
  createProject,
  createUserDataDir,
  drawWire,
  editorPointToClient,
  launchApp,
  middle,
  partNetsOf,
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

const project = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());

test('an Arduino Uno with an LED on D13 is built on the bench', async () => {
  await createProject(page, 'Arduino Denemesi');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  await page.click(byId('view-top'));
  await settleCamera(page);
  const viewport = await page.locator(byId('viewport')).boundingBox();
  await placeFromLibrary(page, 'breadboard-half-400', { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  // Room for the board beside the breadboard.
  for (let step = 0; step < 3; step += 1) await page.click(byId('view-zoom-out'));
  await settleCamera(page);
  await placeFromLibrary(page, 'resistor-axial', middle(await pinPage(page, 'BB1.d4'), await pinPage(page, 'BB1.d8')));
  await placeFromLibrary(page, 'led-5mm', middle(await pinPage(page, 'BB1.b8'), await pinPage(page, 'BB1.b9')));
  const corner = await pinPage(page, 'BB1.a1');
  const hole = await pinPage(page, 'BB1.a2');
  // 60 mm to the left of the breadboard (the distance between two holes is 2.54 mm).
  const millimetre = (hole.x - corner.x) / 2.54;
  await placeFromLibrary(page, 'board-arduino-uno-r3', { x: corner.x - 60 * millimetre, y: corner.y - 10 * millimetre });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);

  await drawWire(page, 'A1.d13', 'BB1.a4');
  await drawWire(page, 'A1.gnd', 'BB1.e9');
  assert.deepEqual(await partNetsOf(page), [
    ['A1.d13', 'R1.1'],
    ['A1.gnd', 'D1.cathode'],
    ['D1.anode', 'R1.2'],
  ]);
  await page.click(byId('left-tab-project'));
  await page.click(byId('outline-component-R1'));
  await commitField(page, 'prop-param-resistance', '220');
  await page.click(byId('left-tab-library'));
  await page.click(byId('view-isometric'));
  await settleCamera(page);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await screenshot(page, 'urun-15-arduino-3d');
});

test('the board runs an example program and the oscilloscope measures its square wave', async () => {
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));

  // The program is loaded from the examples that ship with the application.
  await page.click(byId('sim-tab-mcu'));
  // A board without a program starts with the sketch editor; compiled programs have a section of their own.
  await page.click(byId('sim-code-aside-firmware'));
  await page.selectOption(byId('sim-mcu-example-A1'), 'blink-fast');
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-mcu"] [data-board="A1"]')?.getAttribute('data-firmware') === 'blink-fast.hex');
  assert.match(await page.locator(byId('sim-mcu-message')).innerText(), /blink-fast\.hex \(16 /);

  // Channel 1 of the oscilloscope on D13.
  await page.click(byId('sim-tab-oscilloscope'));
  const enabled = page.locator(byId('sim-scope-ch1-enabled'));
  if ((await enabled.getAttribute('aria-checked')) !== 'true') await enabled.click();
  await page.selectOption(byId('sim-scope-ch1-component'), { label: 'A1' });
  await page.selectOption(byId('sim-scope-ch1-pin'), 'd13');

  // Six milliseconds of the circuit in 2 µs steps.
  await page.selectOption(byId('sim-analysis-type'), 'transient');
  await commitField(page, 'sim-transient-stop', '0.006');
  await commitField(page, 'sim-transient-step', '0.000002');
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 120_000 });
  await page.waitForSelector(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`, { timeout: 30_000 });
  const measured = await page.locator(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`).evaluate((row) => ({
    frequency: Number(row.dataset.frequency),
    peakToPeak: Number(row.dataset.peakToPeak),
    mean: Number(row.dataset.mean),
  }));
  // The program toggles D13 every 8005 CPU cycles at 16 MHz: 999.375 Hz.
  const expected = 16_000_000 / (2 * 8005);
  assert.ok(Math.abs(measured.frequency - expected) / expected < 5e-3, `the oscilloscope measures ${measured.frequency} Hz, the program defines ${expected} Hz`);
  assert.ok(measured.peakToPeak > 4.2 && measured.peakToPeak < 5.05, `peak-to-peak ${measured.peakToPeak} V on a 5 V board driving an LED`);
  assert.ok(measured.mean > 2 && measured.mean < 2.7, 'about half of the time HIGH');
  await screenshot(page, 'urun-16-osiloskop-arduino');
  assert.deepEqual(consoleErrors, []);
});

test('the logic analyzer shows the same square wave for a channel on the net of D13', async () => {
  await page.click(byId('sim-tab-logic'));
  // A channel is a pin of the project. The resistor lead is wired to D13: it shows the level of that pin.
  await page.selectOption(byId('sim-la-pin-component'), { label: 'R1' });
  await page.selectOption(byId('sim-la-pin-pin'), '1');
  await page.click(byId('sim-la-add'));
  // The cathode of the LED is on the ground net, where no pin has a logic level.
  await page.selectOption(byId('sim-la-pin-component'), { label: 'D1' });
  await page.selectOption(byId('sim-la-pin-pin'), 'cathode');
  await page.click(byId('sim-la-add'));
  assert.equal(await page.locator(`${byId('sim-la-channels')} li`).count(), 2);

  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 120_000 });
  await page.waitForSelector(`${byId('sim-la-measurements')} tbody tr`, { timeout: 30_000 });
  const rows = await page.locator(`${byId('sim-la-measurements')} tbody tr`).evaluateAll((nodes) => nodes.map((row) => ({ channel: row.dataset.channel, rising: Number(row.dataset.rising), frequency: Number(row.dataset.frequency) })));
  assert.equal(rows.length, 1, JSON.stringify(rows));
  const expected = 16_000_000 / (2 * 8005);
  assert.ok(Math.abs(rows[0].frequency - expected) / expected < 5e-3, `the logic analyzer measures ${rows[0].frequency} Hz, the program defines ${expected} Hz`);
  assert.ok(rows[0].rising >= 5 && rows[0].rising <= 6, `${rows[0].rising} rising edges in 6 ms`);
  // The channel without a logic level is named instead of being shown as a flat line.
  assert.match(await page.locator(byId('sim-la-not-recorded')).innerText(), /D1/);
  await screenshot(page, 'urun-26-lojik-analizor');
  assert.deepEqual(consoleErrors, []);
});

test('a component added in the schematic exists in the project and waits for its place on the bench', async () => {
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 30_000 });
  await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__?.project()?.schematic.sheets[0]?.symbols.length === 3);

  // The schematic offers the whole component library of the application, not only what the project uses:
  // the 93 real parts of the core library and the 1678 of the expansion package. The list shows 200 rows
  // at once and counts the rest; a search narrows it.
  const panel = `${byId('eda-schematic')} ${byId('symbol-library')}`;
  await page.waitForSelector(`${panel} ${byId('symbol-more')}`, { timeout: 30_000 });
  assert.equal(await page.locator(`${panel} [data-testid^="symbol-nl."]`).count(), 200);
  assert.match(await page.locator(`${panel} ${byId('symbol-more')}`).innerText(), /^1574 bileşen daha var/);
  assert.match(await page.locator(`${panel} .nl-hint`).first().innerText(), /^1774 sembol/, 'every real part of the library can be added in the schematic');

  // Pick the push button in the list and click on the sheet.
  await page.locator(`${byId('eda-schematic')} ${byId('symbol-search')}`).fill('buton');
  await page.locator(`${byId('eda-schematic')} [data-testid="symbol-nl.button-tactile-6mm"]`).click();
  // A free place of the sheet that is on screen: the lower left part of the drawing area.
  const free = await page.evaluate(() => {
    const overlay = document.querySelector('[data-testid="eda-schematic"]').shadowRoot.querySelector('.nl-stage__overlay');
    const view = overlay.notredaStage.controller.view;
    const rect = overlay.getBoundingClientRect();
    return { x: (rect.width * 0.25 - view.offsetX) / view.scale, y: (rect.height * 0.8 - view.offsetY) / view.scale };
  });
  const spot = await editorPointToClient(page, 'schematic', free);
  await page.mouse.move(spot.x, spot.y, { steps: 4 });
  await page.mouse.click(spot.x, spot.y);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.some((component) => component.reference === 'SW1'));
  await page.keyboard.press('Escape');
  const button = await componentOf(page, 'SW1');
  assert.equal(button.definitionId, 'button-tactile-6mm');
  assert.equal(button.extensions['@notreda/pcb-schematic'].placement, 'unresolved');
  // Nothing was wired on the bench for it.
  assert.ok(!(await wiresOf(page)).some((wire) => wire.includes('SW1')));

  // Connect one side of the button to D13 with a wire drawn in the schematic.
  const pinOf = (reference, pinId) => page.evaluate(async ([name, id]) => {
    const component = window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((entry) => entry.reference === name);
    return window.__NOTREDA_EDA_PROBE__.pinOnSheet(component.id, id);
  }, [reference, pinId]);
  const from = await editorPointToClient(page, 'schematic', await pinOf('SW1', 'p1'));
  const to = await editorPointToClient(page, 'schematic', await pinOf('R1', '1'));
  await page.locator(`${byId('eda-schematic')} ${byId('tool-wire')}`).click();
  await page.mouse.click(from.x, from.y);
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.click(to.x, to.y);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.some((wire) => wire.kind === 'logical'));
  await page.locator(`${byId('eda-schematic')} ${byId('tool-select')}`).click();
  // The connection is part of the circuit at once …
  const nets = await partNetsOf(page);
  assert.ok(nets.some((net) => net.includes('A1.d13') && net.includes('R1.1') && net.includes('SW1.p1')), JSON.stringify(nets));
  await screenshot(page, 'urun-17-sematikten-ekleme');

  // … and the bench says what is missing there: no wire is invented, no part is placed.
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(byId('unresolved-notice'));
  assert.match(await page.locator(byId('unresolved-connections')).innerText(), /Tel ile kurulmamış 1 bağlantı: (SW1\.p1 ↔ R1\.1|R1\.1 ↔ SW1\.p1)/);
  assert.match(await page.locator(byId('unresolved-components')).innerText(), /Yerleştirilmeyi bekleyen 1 bileşen/);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await screenshot(page, 'urun-18-3d-cozulmemis-baglanti');

  // Simulation uses the declared connection like any other.
  assert.equal((await project()).wires.filter((wire) => wire.kind === 'logical').length, 1);
});

test('a physical connection cannot be removed from the schematic; the user is told why', async () => {
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 30_000 });
  const before = await project();

  // The wire between the resistor and the LED stands for a shared breadboard strip.
  const wire = await page.evaluate(() => {
    const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
    const eda = window.__NOTREDA_EDA_PROBE__.project();
    const led = document.components.find((component) => component.reference === 'D1');
    const net = eda.nets.find((candidate) => candidate.pins.some((pin) => pin.componentId === led.id && pin.pinId === 'anode'));
    const sheet = eda.schematic.sheets[0];
    const anode = window.__NOTREDA_EDA_PROBE__.pinOnSheet(led.id, 'anode');
    // The wire that ends on the anode: its first bend (or its other end) gives a point on the wire.
    const isAnode = (end) => end.kind === 'pin' && end.componentId === led.id && end.pinId === 'anode';
    const positionOf = (end) => (end.kind === 'pin' ? window.__NOTREDA_EDA_PROBE__.pinOnSheet(end.componentId, end.pinId) : end);
    for (const candidate of sheet.wires) {
      // The segment of the wire that leaves the anode: towards the nearest bend, or the other end.
      let neighbour = null;
      if (isAnode(candidate.start)) neighbour = candidate.points[0] ?? positionOf(candidate.end);
      else if (isAnode(candidate.end)) neighbour = candidate.points[candidate.points.length - 1] ?? positionOf(candidate.start);
      if (!neighbour) continue;
      return { netId: net.id, point: { x: (anode.x + neighbour.x) / 2, y: (anode.y + neighbour.y) / 2 } };
    }
    return null;
  });
  assert.ok(wire, 'the drawing has a wire on the anode of the LED');
  const spot = await editorPointToClient(page, 'schematic', wire.point);
  await page.mouse.click(spot.x, spot.y);
  await page.keyboard.press('Delete');

  // The edit is refused with an explanation, and nothing changed.
  await page.waitForSelector(byId('dialog-notice'));
  const notice = await page.locator(byId('dialog-notice')).innerText();
  assert.match(notice, /Şematik ve PCB/);
  assert.match(notice, /3D çalışma alanında/);
  await screenshot(page, 'urun-19-fiziksel-baglanti-korunur');
  await page.keyboard.press('Escape');
  await page.waitForSelector(byId('dialog-notice'), { state: 'detached' });
  const after = await project();
  assert.deepEqual(after.wires, before.wires);
  assert.deepEqual(after.nets, before.nets);
  // The drawing shows the connection again: what the editors show is what is true.
  const stillDrawn = await page.evaluate((netId) => window.__NOTREDA_EDA_PROBE__.project().nets.some((net) => net.id === netId && net.pins.length >= 2), wire.netId);
  assert.equal(stillDrawn, true);
  assert.deepEqual(consoleErrors, []);
});
