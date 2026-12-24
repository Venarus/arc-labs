/**
 * End-to-end: parts of the expansion package in every workspace, used the way a user does.
 *
 *   CD4011B (DIP-14), LM555 (DIP-8), a metal-film resistor, a 3 mm LED on a half-size breadboard,
 *   a BC547 (TO-92) standing beside it.
 *
 * The parts come from the library panel and are put down with the mouse. The test follows them
 * through the product: the 3D bench (an IC turns by itself to straddle the centre channel, leads
 * are connected to the holes they sit in, jumper wires go to the leads of a part that stands
 * free), the schematic (symbols with the pin numbers of the parts), the board (land patterns of
 * the PCB editor and land patterns the package brings, routed and rule-checked), the 3D view of
 * the board (the models of the package on their pads), the manufacturing export (which says
 * that generated land patterns are not verified) and save, close, reopen.
 *
 * The circuit is not a design: it connects pins so that every workspace has nets to show. The
 * parts are simulated by the models of their families (the package brings no models of its own);
 * that the simulation takes them in and says what this circuit lacks - a supply, driven inputs -
 * is checked as well. Working circuits of package parts are solved and compared with their
 * expectations in tests/integration/expansion-simulation-*.test.ts and in 21-expansion-simulation.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  assert,
  byId,
  closeApp,
  componentOf,
  createProject,
  createUserDataDir,
  dragInEditor,
  drawWire,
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
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-expansion-'));
const projectFile = path.join(workDir, 'genisleme-devresi.arclabs');

const PARTS = {
  U1: 'ntc.dig.cd4011b.dip-14',
  R1: 'ntc.pas.r-mf-0w25',
  D1: 'ntc.dsc.led-3mm',
  Q1: 'ntc.dsc.bc547.to-92',
  U2: 'ntc.ana.lm555.dip-8',
};
/** Nets of the circuit between pins of parts (pins that only sit in a hole of their own are not listed). */
const NETS = [
  ['D1.p1', 'R1.p2'],
  ['D1.p2', 'U1.p14'],
  ['Q1.p1', 'U1.p13'],
  ['Q1.p2', 'U1.p4'],
  ['Q1.p3', 'U1.p7'],
  ['R1.p1', 'U1.p3'],
];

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
const connectedNets = async () => (await partNetsOf(page)).filter((pins) => pins.length > 1);
const hostProblems = () =>
  page.evaluate(() =>
    window.__NOTREDA_TEST_HOOK__.stores.diagnostics
      .getState()
      .entries.filter((entry) => entry.severity === 'error')
      .map((entry) => `${entry.text} ${entry.detail ?? ''}`),
  );
/** Holes the leads of a part sit in, by pin: { p1: 'e5', ... }. */
const seatsOf = async (reference) => Object.fromEntries((await wiresOf(page)).filter((wire) => wire.startsWith(`contact:${reference}.`)).map((wire) => /^contact:\w+\.(\S+)->BB1\.(\S+)$/.exec(wire).slice(1)));

test('parts of the expansion package are put on the bench; an IC turns by itself to straddle the channel', async () => {
  await createProject(page, 'Genişleme Devresi');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  await page.click(byId('view-top'));
  await settleCamera(page);
  const viewport = await page.locator(byId('viewport')).boundingBox();
  await placeFromLibrary(page, 'breadboard-half-400', { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);

  // The model of the IC has its two rows of pins from front to back, like the terminal strips of
  // the board. Pointed at the centre channel, the preview turns by a quarter turn on its own.
  await placeFromLibrary(page, PARTS.U1, middle(await pinPage(page, 'BB1.e8'), await pinPage(page, 'BB1.f8')));
  const ic = await componentOf(page, 'U1');
  assert.equal(ic.definitionId, PARTS.U1);
  assert.equal(Math.round(ic.transform.rotation.y), 90);
  // Seven pins on each side of the channel, every pin in a strip of its own, pin 1 at the front left
  // and pin 14 opposite to it - as on every drawing of the package seen from above.
  assert.deepEqual(await seatsOf('U1'), {
    p1: 'e5', p2: 'e6', p3: 'e7', p4: 'e8', p5: 'e9', p6: 'e10', p7: 'e11',
    p8: 'f11', p9: 'f10', p10: 'f9', p11: 'f8', p12: 'f7', p13: 'f6', p14: 'f5',
  });

  // An axial resistor spans four holes; the LED goes next to its second lead.
  await placeFromLibrary(page, PARTS.R1, middle(await pinPage(page, 'BB1.c16'), await pinPage(page, 'BB1.c20')));
  assert.deepEqual(await seatsOf('R1'), { p1: 'c16', p2: 'c20' });
  // One row away from the resistor: right next to it the bodies would touch, and the engine moves the LED to
  // the nearest free holes - one row down or one strip on, which are equally near.
  await placeFromLibrary(page, PARTS.D1, middle(await pinPage(page, 'BB1.a20'), await pinPage(page, 'BB1.a21')));
  const led = await seatsOf('D1');
  assert.match(led.p1, /^[a-e]20$/, 'the cathode shares strip 20 with the resistor');
  assert.match(led.p2, /^[a-e]21$/);

  // The leads of a TO-92 transistor are 1.27 mm apart: they do not fit the 2.54 mm grid of the
  // board, and the library says so. The part stands beside the board on its leads.
  const corner = await pinPage(page, 'BB1.a1');
  await placeFromLibrary(page, PARTS.Q1, { x: corner.x - 120, y: corner.y - 30 });
  assert.deepEqual(await seatsOf('Q1'), {});
  const transistor = await componentOf(page, 'Q1');
  assert.ok(transistor.transform.position.y > 1 && transistor.transform.position.y < 6, `the transistor stands on the bench (${transistor.transform.position.y})`);

  // A heading the user chooses is kept: two presses of R turn the preview half a turn from what
  // it showed, and the second IC sits with pin 1 on the other side of the channel.
  await placeFromLibrary(page, PARTS.U2, middle(await pinPage(page, 'BB1.e25'), await pinPage(page, 'BB1.f25')), { rotate: 2 });
  const second = await componentOf(page, 'U2');
  assert.equal(((Math.round(second.transform.rotation.y) % 360) + 360) % 360, 270);
  const timer = await seatsOf('U2');
  assert.match(timer.p1, /^f\d+$/);
  assert.match(timer.p8, /^e\d+$/);
  assert.equal(new Set(Object.values(timer).map((hole) => `${hole[0] < 'f' ? 'low' : 'high'}${hole.slice(1)}`)).size, 8, 'every pin of the timer has a strip of its own');

  const document = await project();
  assert.deepEqual(document.components.map((component) => `${component.reference}:${component.definitionId}`), ['BB1:breadboard-half-400', ...['U1', 'R1', 'D1', 'Q1', 'U2'].map((reference) => `${reference}:${PARTS[reference]}`)]);
  // The definitions of the parts travel with the project.
  assert.deepEqual((document.definitions ?? []).map((definition) => definition.id).sort(), ['breadboard-half-400', ...Object.values(PARTS)].sort());
  const height = Object.fromEntries(document.components.map((component) => [component.reference, component.transform.position.y]));
  for (const reference of ['U1', 'R1', 'D1', 'U2']) assert.ok(Math.abs(height[reference] - 8.5) < 0.01, `${reference} sits on the breadboard`);
  // Every part is drawn with its model.
  await page.waitForFunction(() => {
    const scene = window.__NOTREDA_ENGINE_PROBE__.stats().scene;
    return scene.instances === 6 && scene.instancesWithAsset === 6;
  });
  assert.deepEqual(await hostProblems(), []);
  await screenshot(page, 'urun-17-genisleme-3d-ustten');
});

test('jumper wires connect leads in holes and the leads of the part that stands free', async () => {
  // Gate output to the resistor, LED anode to the supply pin, the transistor with three wires to its leads.
  await drawWire(page, 'BB1.a7', 'BB1.a16');
  await drawWire(page, 'BB1.d21', 'BB1.j5');
  await drawWire(page, 'Q1.p2', 'BB1.a8');
  await drawWire(page, 'Q1.p3', 'BB1.a11');
  await drawWire(page, 'Q1.p1', 'BB1.j6');
  assert.deepEqual(await connectedNets(), NETS);
  const wires = await wiresOf(page);
  for (const wire of ['jumper:BB1.a7->BB1.a16', 'jumper:BB1.d21->BB1.j5', 'jumper:Q1.p2->BB1.a8', 'jumper:Q1.p3->BB1.a11', 'jumper:Q1.p1->BB1.j6']) assert.ok(wires.includes(wire), wire);

  await page.click(byId('view-isometric'));
  await settleCamera(page);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await page.waitForTimeout(400);
  await screenshot(page, 'urun-18-genisleme-3d');
  assert.deepEqual(await hostProblems(), []);
});

test('the simulation takes the parts in with the models of their families and says what the circuit lacks', async () => {
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  await page.click(byId('sim-tab-results'));
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => ['completed', 'failed'].includes(document.querySelector('[data-testid="sim-results"]')?.getAttribute('data-status') ?? ''), undefined, { timeout: 60_000 });
  const diagnostics = await page.locator(`${byId('sim-diagnostics')} li`).evaluateAll((items) => items.map((item) => ({ severity: item.dataset.severity, code: item.dataset.code, text: item.textContent })));
  const named = diagnostics.map((entry) => entry.text).join(' ');
  // Every one of the five parts has a model: the gate IC, the timer, the resistor, the LED and the
  // transistor are simulated by the model of their family. None is left out as an open circuit.
  assert.deepEqual(diagnostics.filter((entry) => /^MODEL_/.test(entry.code)), [], named);
  // The circuit has no supply, and the simulation says so about the part that needs one instead of
  // showing a result as if the gate worked: its supply is 0 V, its inputs are driven by nothing.
  const supply = diagnostics.find((entry) => entry.code === 'ELEC_SUPPLY_INVALID');
  assert.ok(supply && /"U1"/.test(supply.text) && /0 V/.test(supply.text), named);
  const floating = diagnostics.filter((entry) => entry.code === 'DIG_FLOATING_INPUT').map((entry) => /"(\w+)" girişi/.exec(entry.text)?.[1]).sort();
  // Gate 1 drives the resistor and gate 2 the transistor, with open inputs; gate 4 has one input on
  // the transistor and the other open. Gate 3 is not used at all and is not complained about.
  assert.deepEqual(floating, ['1A', '1B', '2A', '2B', '4A']);
  // The gate model has room for six gates of eight inputs; the part has four of two. Only pins the
  // part really has are listed as unconnected - never the inputs of gates it does not contain.
  const open = diagnostics.find((entry) => entry.code === 'CONN_UNCONNECTED_PIN' && /"U1"/.test(entry.text));
  assert.ok(open, named);
  const count = Number(/bileşeninin (\d+) bacağı/.exec(open.text)?.[1]);
  assert.ok(count >= 1 && count <= 14, `U1 has 14 pins; ${count} are reported as unconnected: ${open.text}`);
  assert.ok(!/\b[1-6][C-H]\b|\b[56][ABY]\b/.test(open.text), open.text);
  // The timer is on the board without a single wire: that is said too.
  assert.ok(diagnostics.some((entry) => entry.code === 'CONN_DISCONNECTED_COMPONENT' && /"U2"/.test(entry.text)), named);
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
});

test('the schematic draws the parts with the pin numbers of the parts', async () => {
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 30_000 });
  const eda = await edaProject();
  const core = await project();
  // The same components with the same identifiers; the breadboard is not drawn.
  const parts = eda.components.filter((component) => component.reference !== 'BB1');
  assert.deepEqual(parts.map((component) => `${component.reference}:${component.definitionId}`), ['U1', 'R1', 'D1', 'Q1', 'U2'].map((reference) => `${reference}:${PARTS[reference]}`));
  for (const component of parts) assert.ok(core.components.some((candidate) => candidate.id === component.id), `${component.reference} is the component of the project`);
  assert.equal(eda.schematic.sheets[0].symbols.length, 5);
  assert.deepEqual(eda.schematic.sheets[0].symbols.map((symbol) => symbol.symbolId).sort(), Object.values(PARTS).map((id) => `nl.${id}`).sort());
  // The printed values: the type number of an IC and of the transistor, the resistance of the resistor.
  const valueOf = Object.fromEntries(parts.map((component) => [component.reference, component.value]));
  assert.equal(valueOf.U1, 'CD4011B');
  assert.equal(valueOf.Q1, 'BC547');
  assert.equal(valueOf.R1, '10 kΩ');
  // The nets of the bench, pin by pin.
  const reference = new Map(eda.components.map((component) => [component.id, component.reference]));
  const nets = eda.nets.map((net) => net.pins.map((pin) => `${reference.get(pin.componentId)}.${pin.pinId}`).sort()).sort((a, b) => a.join().localeCompare(b.join()));
  assert.deepEqual(nets, NETS);
  const notice = await page.locator(`${byId('eda-schematic')} ${byId('eda-notice')}`).first().innerText();
  assert.match(notice, /5 bileşenin sembolü otomatik yerleştirildi/);

  // The component list offers the whole library; it shows a first page and the search finds the rest.
  const list = `${byId('eda-schematic')} ${byId('symbol-library')}`;
  assert.match(await page.locator(`${list} .nl-hint`).first().innerText(), /1774 sembol/);
  assert.equal(await page.locator(`${list} [data-testid^="symbol-nl."]`).count(), 200);
  assert.match(await page.locator(`${list} ${byId('symbol-more')}`).innerText(), /1574 bileşen daha var/);
  await page.locator(`${list} ${byId('symbol-search')}`).fill('bc547');
  assert.equal(await page.locator(`${list} ${byId('symbol-nl.ntc.dsc.bc547.to-92')}`).count(), 1);
  assert.equal(await page.locator(`${list} ${byId('symbol-more')}`).count(), 0);
  await page.locator(`${list} ${byId('symbol-search')}`).fill('');

  // The transistor is drawn with the transistor symbol; its pins carry the numbers of the BC547
  // (collector 1, base 2, emitter 3). Selecting it shows them, and the note on its land pattern.
  const transistor = await componentOf(page, 'Q1');
  const base = await page.evaluate(([id]) => window.__NOTREDA_EDA_PROBE__.pinOnSheet(id, 'p2'), [transistor.id]);
  const collector = await page.evaluate(([id]) => window.__NOTREDA_EDA_PROBE__.pinOnSheet(id, 'p1'), [transistor.id]);
  const emitter = await page.evaluate(([id]) => window.__NOTREDA_EDA_PROBE__.pinOnSheet(id, 'p3'), [transistor.id]);
  assert.ok(base && collector && emitter, 'the three pins of the transistor are drawn');
  const overlay = await page.evaluate(() => {
    const element = document.querySelector('[data-testid="eda-schematic"]').shadowRoot.querySelector('.nl-stage__overlay');
    const view = element.notredaStage.controller.view;
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, scale: view.scale, offsetX: view.offsetX, offsetY: view.offsetY };
  });
  const body = { x: (collector.x + emitter.x) / 2, y: (collector.y + emitter.y) / 2 };
  await page.mouse.click(overlay.left + body.x * overlay.scale + overlay.offsetX, overlay.top + body.y * overlay.scale + overlay.offsetY);
  await page.waitForFunction((id) => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.id === id, transistor.id);
  const properties = await page.locator(`${byId('eda-schematic')} .nl-workspace`).innerText();
  assert.match(properties, /BC547 NPN transistör/);
  assert.match(properties, /2\s+B/);
  assert.match(properties, /1\s+C/);
  assert.match(properties, /3\s+E/);
  assert.match(properties, /Bu ayak izi doğrulanmadı/);
  await page.waitForTimeout(300);
  await screenshot(page, 'urun-19-genisleme-sematik');
  assert.equal(await page.locator(byId('dialog-notice')).count(), 0, 'nothing was refused');
  assert.deepEqual(await hostProblems(), []);
});

const footprintsOnBoard = () =>
  page.evaluate(() => {
    const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
    const reference = new Map(document.components.map((component) => [component.id, component.reference]));
    return Object.fromEntries(document.pcb.footprints.map((footprint) => [reference.get(footprint.componentId), { footprintId: footprint.footprintId, x: footprint.position.x, y: footprint.position.y }]));
  });

test('the parts go to the board with their land patterns, are routed and pass the design rule check', async () => {
  await page.click(byId('tab-pcb'));
  await page.waitForSelector(`${byId('eda-pcb')} .nl-workspace`, { timeout: 30_000 });
  assert.deepEqual(await footprintsOnBoard(), {});
  const waiting = await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer')}`).innerText();
  assert.match(waiting, /Devredeki 5 bileşen karta aktarılmayı bekliyor: U1, R1, D1, Q1, U2/);
  // Every part of the package has a footprint: nothing waits for a decision.
  assert.equal(await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer-decisions')}`).count(), 0);

  await page.click(`${byId('eda-pcb')} ${byId('eda-transfer-apply')}`);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.footprints.length === 5);
  const placed = await footprintsOnBoard();
  // Land patterns of the PCB editor for the standard packages, one the package brings for the TO-92.
  assert.equal(placed.U1.footprintId, 'dip14');
  assert.equal(placed.U2.footprintId, 'dip8');
  assert.equal(placed.R1.footprintId, 'r_axial_p10.16');
  assert.equal(placed.D1.footprintId, 'led_3mm');
  assert.match(placed.Q1.footprintId, /^ntc\.fp\.to-92\.[0-9a-f]{8}$/);

  const targets = { U1: { x: 13, y: 10 }, U2: { x: 37, y: 10 }, R1: { x: 13, y: 28 }, D1: { x: 28, y: 28 }, Q1: { x: 41, y: 28 } };
  for (const [reference, target] of Object.entries(targets)) {
    const current = (await footprintsOnBoard())[reference];
    await dragInEditor(page, 'pcb', { x: current.x, y: current.y }, target);
    const moved = (await footprintsOnBoard())[reference];
    assert.ok(Math.abs(moved.x - target.x) < 0.3 && Math.abs(moved.y - target.y) < 0.3, `${reference} is at ${moved.x}, ${moved.y}`);
  }

  await page.click(`${byId('eda-pcb')} ${byId('autoroute-start')}`);
  await page.waitForFunction((count) => new Set(window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.traces.map((trace) => trace.netId)).size === count, NETS.length, { timeout: 60_000 });
  const routed = await project();
  const netIds = new Set(routed.nets.map((net) => net.id));
  for (const trace of routed.pcb.traces) assert.ok(netIds.has(trace.netId), 'every track belongs to a net of the project');

  // The rule check runs in the worker of the module, which was sent the land patterns this board uses.
  await page.click(`${byId('eda-pcb')} ${byId('drc-run')}`);
  await page.waitForFunction(() => /0 hata/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="pcb-drc-panel"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  const panel = await page.locator(`${byId('eda-pcb')} ${byId('pcb-drc-panel')}`).innerText();
  assert.doesNotMatch(panel, /ayak izi (bulunamadı|tanımsız)/i);
  await screenshot(page, 'urun-20-genisleme-pcb');
  assert.equal(await page.locator(byId('dialog-notice')).count(), 0, 'nothing was refused');
  assert.deepEqual(await hostProblems(), []);
});

test('the 3D view of the board shows the models of the package on their pads', async () => {
  await page.click(byId('tab-pcb3d'));
  const host = page.locator(`${byId('eda-pcb3d')} ${byId('viewer3d-host')}`);
  await host.waitFor({ timeout: 30_000 });
  // All five parts are mounted on the board: each is shown with its GLB model, turned and shifted
  // so that its pins sit on the pads of its footprint.
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="eda-pcb3d"]').shadowRoot.querySelector('[data-testid="viewer3d-host"]')?.getAttribute('data-models-loaded') ?? 0) >= 5, undefined, { timeout: 30_000 });
  assert.equal(await page.locator(`${byId('eda-pcb3d')} ${byId('webgl-unavailable')}`).count(), 0);
  await page.waitForTimeout(800);
  await screenshot(page, 'urun-21-genisleme-pcb-3d');
  assert.deepEqual(consoleErrors, []);
});

test('the manufacturing export states that the generated land pattern is not verified', async () => {
  await page.click(byId('tab-pcb'));
  await page.click(`${byId('eda-pcb')} ${byId('eda-tab-manufacturing')}`);
  await page.click(`${byId('eda-pcb')} ${byId('export-run')}`);
  await page.waitForSelector(`${byId('eda-pcb')} ${byId('export-report')}`, { timeout: 60_000 });
  const report = await page.locator(`${byId('eda-pcb')} ${byId('export-report')}`).innerText();
  assert.match(report, /5 yerleştirilmiş/);
  assert.match(report, /0 hata/);
  // The files are written, but the package is not called ready for production.
  assert.match(report, /Engellendi/);
  assert.match(report, /Doğrulanmamış ayak izleri kullanılıyor: [^\n]*ntc\.fp\.to-92\.[0-9a-f]{8}/);
  await page.click(`${byId('eda-pcb')} ${byId('eda-tab-editor')}`);
});

test('the project is saved, the application closed and started again; the parts are all there', async () => {
  await stubDialogs(app, { save: projectFile });
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => document.querySelector('[data-testid="status-save"]')?.getAttribute('data-state') === 'saved', undefined, { timeout: 30_000 });
  const before = await project();
  const saved = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
  assert.deepEqual(saved.components, before.components);
  assert.deepEqual(saved.pcb, before.pcb);
  assert.deepEqual(saved.definitions.map((definition) => definition.id).sort(), ['breadboard-half-400', ...Object.values(PARTS)].sort());

  await closeApp(app);
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
  await page.locator(`${byId('welcome-recent-list')} li .nl-welcome__row`).filter({ hasText: 'genisleme-devresi.arclabs' }).click();
  await page.waitForSelector(byId('workspace'));
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);

  const reopened = await project();
  assert.deepEqual(reopened.components, before.components);
  assert.deepEqual(reopened.wires, before.wires);
  assert.deepEqual(reopened.nets, before.nets);
  assert.deepEqual(reopened.schematic, before.schematic);
  assert.deepEqual(reopened.pcb, before.pcb);
  assert.deepEqual(await connectedNets(), NETS);
  // The bench shows every part with its model again.
  await page.waitForFunction(() => {
    const scene = window.__NOTREDA_ENGINE_PROBE__.stats().scene;
    return scene.instances === 6 && scene.instancesWithAsset === 6;
  }, undefined, { timeout: 30_000 });
  // The board of the reopened project resolves the land pattern the package brings.
  await page.click(byId('tab-pcb'));
  await page.waitForSelector(`${byId('eda-pcb')} .nl-workspace`, { timeout: 30_000 });
  assert.equal(await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer')}`).count(), 0, 'nothing is left to transfer');
  await page.click(`${byId('eda-pcb')} ${byId('drc-run')}`);
  await page.waitForFunction(() => /0 hata/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="pcb-drc-panel"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  assert.equal(await text(page, 'status-modules'), 'Modüller 4/4');
  assert.equal(await page.locator(byId('dialog-notice')).count(), 0);
  assert.deepEqual(await hostProblems(), []);
  assert.deepEqual(consoleErrors, []);
});
