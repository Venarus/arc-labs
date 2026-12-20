/**
 * End-to-end: the reference project of the product, built and used the way a user does.
 *
 *   9 V battery — push button — 330 Ω resistor — red LED, on a half-size breadboard.
 *
 * Every step goes through the real application with the four real modules: the components
 * come from the library panel and are put down with the mouse, the wires are drawn with the
 * wire tool, the simulation is the engine in its worker, the schematic and the board are the
 * real editors, the manufacturing files are written through the save dialog of the
 * application, and the project is saved, the application closed and started again.
 *
 * The only things a test does that a user would not: it reads the project and the page
 * positions of pins through the hooks of the test build (to aim the mouse and to compare
 * results), and it answers the native file dialogs.
 *
 * Screenshots of the run are stored in docs/screenshots (these are the screenshots of the
 * documentation: they show the application as it really ran).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { unzipSync } from 'fflate';
import {
  assert,
  byId,
  chooseMenu,
  closeApp,
  commitField,
  componentOf,
  createProject,
  createUserDataDir,
  diodeLoopCurrent,
  dragInEditor,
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
  stubDialogs,
  text,
  waitForModules,
  wiresOf,
} from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-reference-'));
const projectFile = path.join(workDir, 'referans-devre.arclabs');
const zipFile = path.join(workDir, 'referans-devre-uretim.zip');
const netlistFile = path.join(workDir, 'referans-devre-netlist.json');
const spiceFile = path.join(workDir, 'referans-devre.cir');

/** Typical red LED of the simulation engine's colour table: 2.0 V at 20 mA, n = 2, rs = 8 Ω. */
const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };
/** Series resistance of the loop besides the resistor: battery (1.7 Ω) and closed button contact (0.1 Ω). */
const R_SOURCE = 1.7 + 0.1;
const relative = (actual, expected) => Math.abs(actual - expected) / Math.abs(expected);

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
  removeDir(workDir);
});

const project = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());
const edaProject = () => page.evaluate(() => window.__NOTREDA_EDA_PROBE__.project());
const hostProblems = () =>
  page.evaluate(() =>
    window.__NOTREDA_TEST_HOOK__.stores.diagnostics
      .getState()
      .entries.filter((entry) => entry.severity === 'error')
      .map((entry) => `${entry.text} ${entry.detail ?? ''}`),
  );

/** Runs the analysis that is selected and returns what the result tables show. */
async function runSimulation() {
  await page.click(byId('sim-tab-results'));
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-results"]')?.getAttribute('data-status') === 'completed', undefined, { timeout: 60_000 });
  await page.waitForFunction(() => !window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().outdated);
  return page.evaluate(() => ({
    components: Object.fromEntries(
      [...document.querySelectorAll('[data-testid="sim-component-table"] tbody tr')].map((row) => [row.dataset.reference, { current: Number(row.dataset.current), brightness: row.dataset.brightness === undefined ? null : Number(row.dataset.brightness), role: row.dataset.role }]),
    ),
    nets: Object.fromEntries([...document.querySelectorAll('[data-testid="sim-net-table"] tbody tr')].map((row) => [row.dataset.net, Number(row.dataset.voltage)])),
    diagnostics: [...document.querySelectorAll('[data-testid="sim-diagnostics"] li')].map((item) => ({ severity: item.dataset.severity, code: item.dataset.code, text: item.textContent })),
  }));
}

/** Presses or releases the push button with its control in the workbench ("Kontroller"). */
async function setButton(pressed) {
  await page.click(byId('sim-tab-controls'));
  const control = page.locator(byId('sim-control-SW1-pressed'));
  if ((await control.getAttribute('aria-checked')) !== String(pressed)) await control.click();
  await page.waitForFunction((value) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'SW1').parameters.pressed === value, pressed);
}

test('1–3: a new project gets real components from the library, placed with the mouse', async () => {
  await createProject(page, 'Referans Devre');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  assert.equal(await text(page, 'status-modules'), 'Modüller 4/4');
  await page.click(byId('view-top'));
  await settleCamera(page);

  const viewport = await page.locator(byId('viewport')).boundingBox();
  await placeFromLibrary(page, 'breadboard-half-400', { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);

  // The push button straddles the centre channel. As its model lies, its two contacts would share
  // terminal strips; the placement tool turns it by a quarter turn on its own, the user does not press R.
  await placeFromLibrary(page, 'button-tactile-6mm', middle(await pinPage(page, 'BB1.e2'), await pinPage(page, 'BB1.f4')));
  // The resistor spans four holes (10.16 mm), the LED two neighbouring ones. The LED goes two
  // rows away from the resistor: the engine does not put a part where it would collide with another.
  await placeFromLibrary(page, 'resistor-axial', middle(await pinPage(page, 'BB1.d4'), await pinPage(page, 'BB1.d8')));
  await placeFromLibrary(page, 'led-5mm', middle(await pinPage(page, 'BB1.b8'), await pinPage(page, 'BB1.b9')));
  // The battery stands beside the board.
  const corner = await pinPage(page, 'BB1.a1');
  await placeFromLibrary(page, 'battery-9v', { x: corner.x - 150, y: corner.y - 40 });

  const document = await project();
  assert.deepEqual(document.components.map((component) => `${component.reference}:${component.definitionId}`), ['BB1:breadboard-half-400', 'SW1:button-tactile-6mm', 'R1:resistor-axial', 'D1:led-5mm', 'BT1:battery-9v']);
  // Every definition used is embedded in the project, so the file can be opened on another computer.
  assert.deepEqual((document.definitions ?? []).map((definition) => definition.id).sort(), ['battery-9v', 'breadboard-half-400', 'button-tactile-6mm', 'led-5mm', 'resistor-axial']);
  // Leads that were put into holes are connected to those holes (contacts), nothing else is.
  assert.deepEqual((await wiresOf(page)).sort(), [
    'contact:D1.anode->BB1.b8',
    'contact:D1.cathode->BB1.b9',
    'contact:R1.1->BB1.d4',
    'contact:R1.2->BB1.d8',
    'contact:SW1.p1->BB1.e2',
    'contact:SW1.p2->BB1.f2',
    'contact:SW1.p3->BB1.e4',
    'contact:SW1.p4->BB1.f4',
  ]);
  // Parts on the board sit on its surface (8.5 mm); the battery stands on the bench.
  const height = Object.fromEntries(document.components.map((component) => [component.reference, component.transform.position.y]));
  assert.equal(height.BB1, 0);
  assert.equal(height.BT1, 0);
  for (const reference of ['SW1', 'R1', 'D1']) assert.ok(Math.abs(height[reference] - 8.5) < 0.01, `${reference} sits on the breadboard`);
  await screenshot(page, 'urun-01-3d-yerlesim-ustten');
});

test('4–5: jumper wires drawn with the wire tool complete the circuit; the nets are the expected ones', async () => {
  await drawWire(page, 'BT1.pos', 'BB1.a2');
  await drawWire(page, 'BT1.neg', 'BB1.e9');
  const wires = await wiresOf(page);
  assert.ok(wires.includes('jumper:BT1.pos->BB1.a2'));
  assert.ok(wires.includes('jumper:BT1.neg->BB1.e9'));

  // Electrical connectivity is stored as nets of component pins — never derived from positions.
  assert.deepEqual(await partNetsOf(page), [
    ['BT1.neg', 'D1.cathode'],
    ['BT1.pos', 'SW1.p1', 'SW1.p2'],
    ['D1.anode', 'R1.2'],
    ['R1.1', 'SW1.p3', 'SW1.p4'],
  ]);
  const document = await project();
  const known = new Map(document.components.map((component) => [component.id, document.definitions.find((definition) => definition.id === component.definitionId)]));
  for (const wire of document.wires) {
    for (const end of [wire.from, wire.to]) {
      assert.ok(known.get(end.componentId)?.pins.some((pin) => pin.id === end.pinId), `wire end ${end.componentId}.${end.pinId} names a pin of its component`);
    }
  }

  // The validation of the application (schema and integrity in a background worker, then the
  // electrical rules of the schematic module) finds nothing wrong with the circuit.
  await chooseMenu(page, 'tools', 'validate');
  await page.waitForSelector(`${byId('bottom-panel')}[data-open="true"]`);
  await page.waitForFunction(() => document.querySelector('[data-testid="bottom-body"]')?.textContent?.includes('Proje doğrulandı: sorun bulunamadı.'));
  // What the rule check has to say about a bench circuit is listed as notes, in Turkish.
  const messages = await page.locator(byId('bottom-body')).innerText();
  assert.match(messages, /Şematik kuralı — Toprak bağlantısı eksik/);
  assert.deepEqual(await hostProblems(), []);
  await page.click(byId('bottom-toggle'));
  await page.waitForSelector(`${byId('bottom-panel')}[data-open="false"]`);

  await page.click(byId('view-isometric'));
  await settleCamera(page);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await screenshot(page, 'urun-02-3d-tasarim');
});

test('6–8: the simulation computes the circuit; the LED follows the computed current', async () => {
  // Clicking a part in the 3D view selects it: the LED stands free on the board.
  await page.click(byId('view-top'));
  await settleCamera(page);
  const lens = middle(await pinPage(page, 'D1.anode'), await pinPage(page, 'D1.cathode'));
  await page.mouse.click(lens.x, lens.y);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.kind === 'component');
  assert.equal((await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection)).id, (await componentOf(page, 'D1')).id);
  assert.equal(await page.locator(byId('prop-param-forwardVoltage')).count(), 1, 'the properties panel shows the parameters of the LED');

  // The resistor is chosen in the project outline and gets its value in the properties panel.
  await page.click(byId('left-tab-project'));
  await page.click(byId('outline-component-R1'));
  await page.waitForFunction((id) => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.id === id, (await componentOf(page, 'R1')).id);
  await commitField(page, 'prop-param-resistance', '330');
  assert.equal((await componentOf(page, 'R1')).parameters.resistance, 330);
  await page.click(byId('left-tab-library'));

  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));

  // Button released: the circuit is open.
  const open = await runSimulation();
  assert.ok(Math.abs(open.components.D1.current) < 1e-6, 'no current through the LED while the button is open');
  assert.ok(open.components.D1.brightness < 1e-4);
  assert.deepEqual(open.diagnostics.filter((entry) => entry.severity === 'error'), []);

  // Press the button with its control in the workbench: the old result is outdated until the next run.
  await setButton(true);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().outdated === true);
  const closed = await runSimulation();

  const expected = diodeLoopCurrent(9, R_SOURCE + 330, RED_LED);
  assert.ok(expected > 0.019 && expected < 0.022, 'the analytic expectation is about 21 mA');
  assert.ok(relative(closed.components.D1.current, expected) < 1e-3, `LED current ${closed.components.D1.current} A, expected ${expected} A`);
  assert.ok(relative(Math.abs(closed.components.R1.current), expected) < 1e-3, 'the same current flows through the resistor');
  // Voltages of the nets against the negative terminal of the battery (the reference of the run).
  const voltages = Object.values(closed.nets).sort((a, b) => a - b);
  assert.equal(voltages.length, 4);
  assert.ok(Math.abs(voltages[0]) < 1e-6);
  assert.ok(relative(voltages[3], 9 - expected * 1.7) < 1e-4, 'battery terminal voltage = 9 V − I·Ri');
  assert.ok(relative(voltages[3] - voltages[2], expected * 0.1) < 1e-2, 'drop over the closed button contact');
  assert.ok(relative(voltages[2] - voltages[1], expected * 330) < 1e-3, 'Ohm\'s law on the resistor');
  // The LED shows what was computed: brightness = I / 20 mA, limited to 1.
  assert.ok(Math.abs(closed.components.D1.brightness - Math.min(1, expected / 0.02)) < 1e-3);
  const shown = await page.evaluate(() => {
    const state = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
    const result = state.results[state.results.length - 1];
    return { outdated: state.outdated, status: result.status, states: result.componentStates };
  });
  assert.equal(shown.outdated, false);
  assert.equal(shown.status, 'completed');
  const led = shown.states.find((state) => state.componentId.length > 0 && typeof state.quantities.brightness === 'number' && state.quantities.color);
  assert.ok(led.quantities.brightness > 0.99, 'the 3D view received the brightness of the lit LED');
  await screenshot(page, 'urun-03-simulasyon-led-yaniyor');

  // The multimeter across the resistor reads I·R (its 10 MΩ input does not matter here).
  await page.click(byId('sim-tab-multimeter'));
  await page.selectOption(byId('sim-dmm-positive-component'), { label: 'R1' });
  await page.selectOption(byId('sim-dmm-positive-pin'), '1');
  await page.selectOption(byId('sim-dmm-negative-component'), { label: 'R1' });
  await page.selectOption(byId('sim-dmm-negative-pin'), '2');
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-dmm-display"]')?.getAttribute('data-state') === 'reading', undefined, { timeout: 30_000 });
  const reading = await page.evaluate(() => {
    const display = document.querySelector('[data-testid="sim-dmm-display"]');
    return { value: Number(display.dataset.value), unit: display.dataset.unit };
  });
  assert.equal(reading.unit, 'V');
  assert.ok(relative(reading.value, expected * 330) < 2e-3, `multimeter reads ${reading.value} V, expected ${expected * 330} V`);
  await screenshot(page, 'urun-04-simulasyon-multimetre');

  // A change of the circuit marks the result as outdated; it is not shown as current any more.
  await setButton(false);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().outdated === true);
  await setButton(true);
  assert.deepEqual(consoleErrors, []);
});

test('9–10: the schematic shows the same components, pins and nets, and edits them in the same project', async () => {
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 30_000 });
  await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__?.project()?.schematic.sheets[0]?.symbols.length === 4);

  const core = await project();
  const eda = await edaProject();
  // Same identities: component IDs, reference designators and definition IDs of the library.
  const identity = (component) => `${component.id}|${component.reference}|${component.definitionId}`;
  assert.deepEqual(eda.components.map(identity).sort(), core.components.map(identity).sort());
  // The breadboard is prototyping infrastructure: the editors know it, but it is never a symbol.
  const breadboard = core.components.find((component) => component.reference === 'BB1');
  const drawn = eda.schematic.sheets[0].symbols.map((symbol) => symbol.componentId).sort();
  assert.deepEqual(drawn, core.components.filter((component) => component.id !== breadboard.id).map((component) => component.id).sort());
  // Same nets, by the identifiers of the core, with pins that are pins of the library definitions.
  const coreNets = new Map(core.nets.map((net) => [net.id, new Set(net.pins.map((pin) => `${pin.componentId}.${pin.pinId}`))]));
  assert.equal(eda.nets.length, 4);
  for (const net of eda.nets) {
    const pins = coreNets.get(net.id);
    assert.ok(pins, `net ${net.name} exists in the project under the same identifier`);
    for (const pin of net.pins) assert.ok(pins.has(`${pin.componentId}.${pin.pinId}`), `${net.name}: pin ${pin.componentId}.${pin.pinId} is on the same net in the project`);
  }
  // The drawing was completed for the circuit built on the bench and is not stored until it is edited.
  const notice = await page.locator(`${byId('eda-schematic')} ${byId('eda-notice')}`).first().innerText();
  assert.match(notice, /4 bileşenin sembolü otomatik yerleştirildi/);
  assert.equal(core.schematic.extensions?.['@notreda/pcb-schematic'], undefined);
  await screenshot(page, 'urun-05-sematik');

  // Select the resistor's symbol with the mouse and change its value in the schematic.
  const resistor = await componentOf(page, 'R1');
  const pinOne = await page.evaluate(([id]) => window.__NOTREDA_EDA_PROBE__.pinOnSheet(id, '1'), [resistor.id]);
  const pinTwo = await page.evaluate(([id]) => window.__NOTREDA_EDA_PROBE__.pinOnSheet(id, '2'), [resistor.id]);
  const symbol = await editorPointToClient(page, 'schematic', { x: (pinOne.x + pinTwo.x) / 2, y: (pinOne.y + pinTwo.y) / 2 });
  await page.mouse.click(symbol.x, symbol.y);
  // The selection is shared: the shell knows which component is selected.
  await page.waitForFunction((id) => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.id === id, resistor.id);
  const valueField = page.locator(`${byId('eda-schematic')} ${byId('prop-value')}`);
  await valueField.fill('470');
  await valueField.press('Enter');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'R1').parameters.resistance === 470);
  // One history for all workspaces: the undo of the application takes the edit back.
  await chooseMenu(page, 'edit', 'undo');
  assert.equal((await componentOf(page, 'R1')).parameters.resistance, 330);

  // Moving a symbol is an edit of the drawing: from now on the drawing is stored with the project.
  const centre = { x: (pinOne.x + pinTwo.x) / 2, y: (pinOne.y + pinTwo.y) / 2 };
  await dragInEditor(page, 'schematic', centre, { x: centre.x, y: centre.y + 15 });
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().schematic.extensions?.['@notreda/pcb-schematic']?.document !== undefined);
  const stored = (await project()).schematic.extensions['@notreda/pcb-schematic'].document;
  assert.equal(stored.sheets[0].symbols.length, 4);
  // The wires followed the symbol: the circuit is the same as before.
  assert.deepEqual(await partNetsOf(page), [
    ['BT1.neg', 'D1.cathode'],
    ['BT1.pos', 'SW1.p1', 'SW1.p2'],
    ['D1.anode', 'R1.2'],
    ['R1.1', 'SW1.p3', 'SW1.p4'],
  ]);
  assert.equal(await page.locator(byId('dialog-notice')).count(), 0, 'no edit was refused');
  assert.deepEqual(await hostProblems(), []);
  await screenshot(page, 'urun-05b-sematik-duzenlendi');
});

test('10: the netlist of the schematic names the parts, values and nets of the project and is written to a file', async () => {
  const panel = `${byId('eda-schematic')} ${byId('netlist-panel')}`;
  await page.click(`${byId('eda-schematic')} ${byId('netlist-open')}`);
  await page.waitForSelector(panel);
  // Four parts in four nets; the breadboard is prototyping infrastructure and is listed as left out.
  assert.equal((await page.locator(`${panel} ${byId('netlist-summary')}`).innerText()).trim(), '4 bileşen · 4 ağ · 1 hariç tutulan');

  await stubDialogs(app, { save: netlistFile });
  await page.click(`${panel} .nl-panel__footer button`);
  for (let attempt = 0; attempt < 50 && !fs.existsSync(netlistFile); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(fs.existsSync(netlistFile), 'the netlist was written through the save dialog of the application');
  const netlist = JSON.parse(fs.readFileSync(netlistFile, 'utf8'));
  const core = await project();
  assert.equal(netlist.format, 'notreda-netlist');
  assert.deepEqual(netlist.components.map((component) => component.reference).sort(), ['BT1', 'D1', 'R1', 'SW1']);
  assert.deepEqual(netlist.excluded.map((entry) => `${entry.reference}:${entry.reason}`), ['BB1:prototyping']);
  // The file names the components and nets by the identifiers of the project, pin by pin.
  const netOfPin = new Map(core.nets.flatMap((net) => net.pins.map((pin) => [`${pin.componentId}.${pin.pinId}`, net.id])));
  let pins = 0;
  for (const component of netlist.components) {
    assert.ok(core.components.some((candidate) => candidate.id === component.id && candidate.definitionId === component.definitionId), `${component.reference} is the component of the project`);
    for (const pin of component.pins) {
      if (pin.netId === null) continue;
      assert.equal(netOfPin.get(`${component.id}.${pin.pinId}`), pin.netId, `${component.reference}.${pin.pinId} is on the net of the project`);
      pins += 1;
    }
  }
  assert.ok(pins >= 8, 'every part is connected with both of its sides');
  assert.deepEqual(netlist.nets.map((net) => net.id).sort(), core.nets.map((net) => net.id).sort());
  // The printed values: a resistor by its resistance, a battery by its voltage, the others by their part number.
  const valueOf = Object.fromEntries(netlist.components.map((component) => [component.reference, component.value]));
  assert.equal(valueOf.R1, '330 Ω');
  assert.equal(valueOf.BT1, '9 V');
  assert.equal(valueOf.SW1, 'B3F-1000');

  // The text listing in the style of SPICE is marked experimental; it names the same parts and nets.
  const formatField = page.locator(`${panel} select`).nth(1);
  assert.match(await formatField.locator('option[value="spice"]').innerText(), /deneysel/);
  await formatField.selectOption('spice');
  const listing = await page.locator(`${panel} ${byId('netlist-text')}`).innerText();
  assert.match(listing, /experimental SPICE export/);
  for (const reference of ['BT1', 'D1', 'R1', 'SW1']) assert.match(listing, new RegExp(`X${reference} `), `the listing names ${reference}`);
  assert.match(listing, /XR1 resistor-axial 1=NET\d 2=NET\d/);
  assert.match(listing.trimEnd(), /\.end$/);
  assert.deepEqual(await hostProblems(), []);
});

test('10: the export menu writes the circuit as a SPICE netlist, as the simulation engine solves it', async () => {
  await stubDialogs(app, { save: spiceFile });
  await chooseMenu(page, 'file', 'export-spice-netlist');
  for (let attempt = 0; attempt < 100 && !fs.existsSync(spiceFile); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(fs.existsSync(spiceFile), 'the netlist was written through the save dialog of the application');
  const netlist = fs.readFileSync(spiceFile, 'utf8');
  const lines = netlist.split('\n');
  // A SPICE program reads ASCII; the first line is the title.
  assert.ok(/^[\n\x20-\x7e]*$/.test(netlist), 'plain ASCII');
  assert.match(lines[0], /^\* Referans Devre - Arc Labs \d+\.\d+\.\d+$/);
  // The elements carry the reference designators of the project; the button is pressed (0.1 Ω).
  assert.ok(lines.some((line) => /^vBT1 \S+ \S+ DC 9$/i.test(line)), netlist);
  assert.ok(lines.some((line) => /^rBT1_rs \S+ \S+ 1\.7$/i.test(line)), netlist);
  assert.ok(lines.some((line) => /^rSW1 \S+ \S+ 0\.1$/i.test(line)), netlist);
  assert.ok(lines.some((line) => /^rR1 \S+ \S+ 330$/i.test(line)), netlist);
  assert.ok(lines.some((line) => /^dD1 \S+ \S+ d_d1$/i.test(line)), netlist);
  assert.ok(lines.some((line) => /^\.model d_d1 D\(is=/i.test(line)), netlist);
  // The nodes are the nets of the project; the ambient temperature and the chosen analysis are part of the file.
  assert.ok(lines.some((line) => /^rR1 net\d net\d 330$/i.test(line)), netlist);
  assert.ok(lines.includes('.options temp=27 tnom=27'), netlist);
  assert.ok(lines.includes('.op'));
  assert.equal(netlist.trimEnd().split('\n').at(-1), '.end');
  assert.ok(!/BB1/i.test(netlist), 'the breadboard is a conductor of the bench, not an element of the netlist');
  assert.deepEqual(await hostProblems(), []);
});

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

const footprintsOnBoard = () =>
  page.evaluate(() => {
    const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
    const reference = new Map(document.components.map((component) => [component.id, component.reference]));
    return Object.fromEntries(document.pcb.footprints.map((footprint) => [reference.get(footprint.componentId), { footprintId: footprint.footprintId, x: footprint.position.x, y: footprint.position.y }]));
  });

test('11–12: the parts are transferred to the board; breadboard and wires are not; footprints are assigned', async () => {
  await page.click(byId('tab-pcb'));
  await page.waitForSelector(`${byId('eda-pcb')} .nl-workspace`, { timeout: 30_000 });

  // What waits to be transferred is announced; nothing is put on the board on its own.
  assert.deepEqual(await footprintsOnBoard(), {});
  const waiting = await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer')}`).innerText();
  assert.match(waiting, /Devredeki 3 bileşen karta aktarılmayı bekliyor: SW1, R1, D1/);
  assert.ok(!waiting.includes('BB1'), 'the breadboard is not offered for the board');
  // The battery has no board package: the user has to decide.
  assert.match(await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer-decisions')}`).innerText(), /Ayak izi kararı bekleyen bileşenler için öneri: BT1 → Klemens 2'li \(5,08 mm\)/);

  await page.click(`${byId('eda-pcb')} ${byId('eda-transfer-apply')}`);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.footprints.length === 3);
  let placed = await footprintsOnBoard();
  // The footprints the library binds to these parts: verified land patterns for resistor and button.
  assert.equal(placed.R1.footprintId, 'r_axial_p10.16');
  assert.equal(placed.SW1.footprintId, 'tact_6x6');
  assert.equal(placed.D1.footprintId, 'led_5mm');

  // The battery is connected through a screw terminal: a verified two-pin footprint. The review panel
  // recommends it with one click and lists the other pin-compatible footprints below; the user chooses.
  const decision = page.locator(`${byId('eda-pcb')} ${byId('sync-decision')}`).filter({ hasText: 'BT1' });
  assert.match(await decision.locator(byId('sync-assign-recommended')).innerText(), /Klemens 2'li \(5,08 mm\) ata/);
  const assign = decision.locator(byId('sync-assign'));
  const offered = await assign.locator('option').evaluateAll((options) => options.map((option) => option.value).filter(Boolean));
  assert.ok(offered.includes('pinheader_1x02') && !offered.includes('screw_terminal_1x02_p5.08'), `the other pin-compatible footprints are offered: ${offered.join(', ')}`);
  await decision.locator(byId('sync-assign-recommended')).click();
  await page.waitForFunction(() => {
    const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
    return document.components.find((component) => component.reference === 'BT1').extensions?.['@notreda/pcb-schematic']?.footprintId === 'screw_terminal_1x02_p5.08';
  });
  await page.click(`${byId('eda-pcb')} ${byId('eda-transfer-apply')}`);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.footprints.length === 4);
  placed = await footprintsOnBoard();
  assert.deepEqual(Object.keys(placed).sort(), ['BT1', 'D1', 'R1', 'SW1']);
  assert.equal(await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer')}`).count(), 0, 'nothing is left to transfer');

  // The footprints are dragged from below the outline to their places on the 50 × 40 mm board.
  const targets = { SW1: { x: 10, y: 12 }, R1: { x: 26, y: 12 }, D1: { x: 41, y: 12 }, BT1: { x: 25, y: 30 } };
  for (const [reference, target] of Object.entries(targets)) {
    const current = (await footprintsOnBoard())[reference];
    await dragInEditor(page, 'pcb', { x: current.x, y: current.y }, target);
    const moved = (await footprintsOnBoard())[reference];
    assert.ok(Math.abs(moved.x - target.x) < 0.3 && Math.abs(moved.y - target.y) < 0.3, `${reference} is at ${moved.x}, ${moved.y}`);
  }
  await screenshot(page, 'urun-06-pcb-yerlesim');
});

test('13–14: the board is routed automatically and passes the design rule check', async () => {
  // Routing runs in the worker of the module; the tracks arrive as one undoable edit of the project.
  await page.click(`${byId('eda-pcb')} ${byId('autoroute-start')}`);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.traces.length > 0, undefined, { timeout: 60_000 });
  const routed = await project();
  const netIds = new Set(routed.nets.map((net) => net.id));
  for (const trace of routed.pcb.traces) assert.ok(netIds.has(trace.netId), 'every track belongs to a net of the project');
  // All four nets of the circuit have copper.
  assert.equal(new Set(routed.pcb.traces.map((trace) => trace.netId)).size, 4);

  await page.click(`${byId('eda-pcb')} ${byId('drc-run')}`);
  await page.waitForFunction(() => /0 hata/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="pcb-drc-panel"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  await screenshot(page, 'urun-07-pcb-yonlendirilmis');

  // Undo takes the routing back as a whole, redo brings it back: one history for every workspace.
  const tracks = routed.pcb.traces.length;
  await chooseMenu(page, 'edit', 'undo');
  assert.equal((await project()).pcb.traces.length, 0);
  await chooseMenu(page, 'edit', 'redo');
  assert.equal((await project()).pcb.traces.length, tracks);

  // The design check lists electrical rules and design rules together.
  await page.click(`${byId('eda-pcb')} ${byId('eda-tab-check')}`);
  await page.waitForFunction(() => /bağlantısız hatlar: 0/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="check-drc-summary"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  const check = await page.locator(`${byId('eda-pcb')} ${byId('check-workspace')}`).innerText();
  assert.match(check, /0 hata/);
  assert.match(check, /Tasarım kuralı ihlali bulunamadı/);
  // The check does not claim more than it knows.
  assert.match(check, /kartın üretilebileceğini veya elektriksel olarak güvenli olduğunu garanti etmez/);
  await screenshot(page, 'urun-08-tasarim-kontrolu');
  await page.click(`${byId('eda-pcb')} ${byId('eda-tab-editor')}`);
  assert.deepEqual(await hostProblems(), []);
});

test('15: the 3D view of the board shows the routed board with the models of the component library', async () => {
  await page.click(byId('tab-pcb3d'));
  const host = page.locator(`${byId('eda-pcb3d')} ${byId('viewer3d-host')}`);
  await host.waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="eda-pcb3d"]').shadowRoot.querySelector('[data-testid="viewer3d-host"]')?.getAttribute('data-triangles') ?? 0) > 0, undefined, { timeout: 30_000 });
  // Resistor, button and LED are shown with their GLB models, turned and shifted so that their
  // pins sit on the pads. The battery is off the board (a screw terminal stands for it).
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="eda-pcb3d"]').shadowRoot.querySelector('[data-testid="viewer3d-host"]')?.getAttribute('data-models-loaded') ?? 0) >= 3, undefined, { timeout: 30_000 });
  assert.equal(await page.locator(`${byId('eda-pcb3d')} ${byId('webgl-unavailable')}`).count(), 0);
  await page.waitForTimeout(800);
  await screenshot(page, 'urun-09-pcb-3d');
  assert.deepEqual(consoleErrors, []);
});

test('16: manufacturing files are generated, checked and written; open issues are stated', async () => {
  await page.click(byId('tab-pcb'));
  await page.click(`${byId('eda-pcb')} ${byId('eda-tab-manufacturing')}`);
  await page.click(`${byId('eda-pcb')} ${byId('export-run')}`);
  await page.waitForSelector(`${byId('eda-pcb')} ${byId('export-report')}`, { timeout: 60_000 });
  const report = await page.locator(`${byId('eda-pcb')} ${byId('export-report')}`).innerText();
  assert.match(report, /50 × 40 × 1,6 mm/);
  assert.match(report, /4 yerleştirilmiş/);
  assert.match(report, /0 hata/);
  // Every land pattern of this board was compared with a manufacturer drawing, so nothing blocks
  // the package. It is still not called ready: that takes a review by the user.
  assert.match(report, /İncelenmedi – üretime hazır olarak işaretlenmedi/);
  assert.ok(!/Engellendi|Doğrulanmamış/.test(report), 'no blocker is listed');
  assert.equal(await page.locator(`${byId('eda-pcb')} ${byId('export-blockers')}`).count(), 0);
  await screenshot(page, 'urun-10-uretim-dosyalari');

  await stubDialogs(app, { save: zipFile });
  await page.click(`${byId('eda-pcb')} ${byId('export-zip')}`);
  await page.waitForFunction(() => document.querySelector('[data-testid="bottom-panel"]') !== null);
  await assert.doesNotReject(async () => {
    for (let attempt = 0; attempt < 50 && !fs.existsSync(zipFile); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(fs.existsSync(zipFile), 'the archive was written through the save dialog of the application');
  });

  // The archive as a manufacturer would receive it.
  const archive = unzipSync(new Uint8Array(fs.readFileSync(zipFile)));
  const names = Object.keys(archive).sort();
  const textOf = (name) => Buffer.from(archive[name]).toString('utf8');
  const find = (pattern) => names.find((name) => pattern.test(name));
  for (const pattern of [/\.GTL$/i, /\.GBL$/i, /\.GTS$/i, /\.GBS$/i, /\.GTO$/i, /\.GKO$/i, /PTH\.DRL$/i]) assert.ok(find(pattern), `the archive contains ${pattern}`);
  const copper = textOf(find(/\.GTL$/i));
  // Gerber X2: millimetres, absolute coordinates, file function attribute, end of file.
  assert.match(copper, /%MOMM\*%/);
  assert.match(copper, /%FSLAX\d\dY\d\d\*%/);
  assert.match(copper, /TF\.FileFunction,Copper,L1,Top/);
  assert.match(copper.trimEnd(), /M02\*$/);
  const drill = textOf(find(/PTH\.DRL$/i));
  assert.match(drill, /^M48/);
  assert.match(drill, /METRIC/);
  // Ten plated holes: 2 resistor, 4 button, 2 LED, 2 screw terminal.
  const hits = drill.split(/\r?\n/).filter((line) => /^X-?\d/.test(line)).length;
  assert.equal(hits, 10);
  // Bill of materials and placement list name the parts of the project — and only those on the board.
  const bom = textOf(find(/bom.*\.csv$/i) ?? find(/\.csv$/i));
  for (const reference of ['R1', 'D1', 'SW1', 'BT1']) assert.ok(bom.includes(reference), `the BOM lists ${reference}`);
  assert.ok(!bom.includes('BB1'), 'the breadboard is not in the BOM');
  assert.match(bom, /330/);
  // The report of the export travels with the files.
  const reportFile = find(/report.*\.json$/i) ?? find(/\.json$/i);
  assert.ok(reportFile, `the archive contains the export report (${names.join(', ')})`);
  const stored = JSON.parse(textOf(reportFile));
  assert.equal(stored.status, 'not_reviewed');
  assert.deepEqual(stored.blockers, []);
  assert.deepEqual(stored.footprints.unverified, []);
  await page.click(`${byId('eda-pcb')} ${byId('eda-tab-editor')}`);
});

/* ------------------------------------------------------------------ */
/* File                                                                */
/* ------------------------------------------------------------------ */

test('17–19: the project is saved, the application closed and started again; everything is restored', async () => {
  await stubDialogs(app, { save: projectFile });
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => document.querySelector('[data-testid="status-save"]')?.getAttribute('data-state') === 'saved', undefined, { timeout: 30_000 });
  const saved = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
  const before = await project();
  assert.equal(saved.schemaVersion, '1.0.0');
  assert.deepEqual(saved.components, before.components);
  assert.deepEqual(saved.wires, before.wires);
  assert.deepEqual(saved.nets, before.nets);
  assert.deepEqual(saved.pcb, before.pcb);
  assert.deepEqual(saved.schematic, before.schematic);
  assert.ok(!fs.readFileSync(projectFile, 'utf8').includes(userDataDir), 'the file contains no path of this computer');

  await closeApp(app);
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
  // The project is offered under "Son Projeler" and opened from there.
  await page.locator(`${byId('welcome-recent-list')} li .nl-welcome__row`).filter({ hasText: 'referans-devre.arclabs' }).click();
  await page.waitForSelector(byId('workspace'));
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);

  const reopened = await project();
  // Components with positions and parameters, breadboard contacts, jumper wires with their routes
  // and colours, nets, the schematic drawing and the board with its routing.
  assert.deepEqual(reopened.components, before.components);
  assert.deepEqual(reopened.wires, before.wires);
  assert.deepEqual(reopened.nets, before.nets);
  assert.deepEqual(reopened.schematic, before.schematic);
  assert.deepEqual(reopened.pcb, before.pcb);
  assert.deepEqual(reopened.settings, before.settings);
  assert.deepEqual(reopened.extensions, before.extensions);
  assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'saved');
  assert.deepEqual(await partNetsOf(page), [
    ['BT1.neg', 'D1.cathode'],
    ['BT1.pos', 'SW1.p1', 'SW1.p2'],
    ['D1.anode', 'R1.2'],
    ['R1.1', 'SW1.p3', 'SW1.p4'],
  ]);
  await page.click(byId('view-isometric'));
  await settleCamera(page);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await screenshot(page, 'urun-11-yeniden-acildi-3d');

  // The reopened circuit computes the same current as before.
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  const again = await runSimulation();
  const expected = diodeLoopCurrent(9, R_SOURCE + 330, RED_LED);
  assert.ok(relative(again.components.D1.current, expected) < 1e-3);

  // The schematic shows the stored drawing (nothing has to be completed), the board its routing.
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 30_000 });
  await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__?.project()?.schematic.sheets[0]?.symbols.length === 4);
  assert.equal(await page.locator(`${byId('eda-schematic')} ${byId('eda-notice')}`).count(), 0);
  await page.click(byId('tab-pcb'));
  await page.waitForSelector(`${byId('eda-pcb')} .nl-workspace`, { timeout: 30_000 });
  const eda = await edaProject();
  assert.equal(eda.pcb.footprints.length, 4);
  assert.equal(eda.pcb.tracks.length, reopened.pcb.traces.length);
  assert.equal(await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer')}`).count(), 0);
  assert.equal(await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer-review')}`).count(), 0, 'the board is in step with the circuit');
  await screenshot(page, 'urun-12-yeniden-acildi-pcb');
  assert.deepEqual(await hostProblems(), []);
  assert.deepEqual(consoleErrors, []);
});
