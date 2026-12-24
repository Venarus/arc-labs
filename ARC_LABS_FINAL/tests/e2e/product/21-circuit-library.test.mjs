/**
 * End-to-end: the educational circuit library.
 *
 *  - The welcome screen and the file menu offer the library; its browser lists every circuit of
 *    education/library, searches them (Turkish letters or not), filters by subject and level and
 *    shows the texts, the validated results and the materials of the chosen circuit.
 *  - A circuit is opened as an unsaved copy. On the bench every part has its model and its legs
 *    are in the holes the project names; the simulation gives the documented values; the
 *    schematic is drawn from the same nets and the board is made with the steps the PCB
 *    workspace offers.
 *  - A circuit that is opened for the interactive simulation is operated on the bench.
 *  - Unsaved work is not thrown away when a circuit is opened.
 *  - With the interface in English the library is in English: texts, results, formulas, materials
 *    and the name of the opened project.
 *
 * Every circuit of the library is built, simulated and compared with its hand calculation when
 * the library is made (`npm run circuits`) and again in tests/integration/circuit-library.test.ts;
 * here the application itself is driven for circuits of every kind of analysis.
 */
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, chooseMenu, closeApp, componentOf, createUserDataDir, launchApp, partNetsOf, removeDir, root, screenshot, settleCamera, waitForModules } from '../harness.mjs';

const library = JSON.parse(fs.readFileSync(path.join(root, 'education', 'library', 'index.json'), 'utf8'));
const circuitOf = (id) => {
  const circuit = library.circuits.find((entry) => entry.id === id);
  assert.ok(circuit, `the library has the circuit "${id}"`);
  return circuit;
};
const relative = (actual, expected) => Math.abs(actual - expected) / Math.abs(expected);

let app;
let page;
let consoleErrors;
let userDataDir;

before(async () => {
  userDataDir = createUserDataDir();
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  await closeApp(app);
  removeDir(userDataDir);
});

const project = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());
const problems = () =>
  page.evaluate(() =>
    window.__NOTREDA_TEST_HOOK__.stores.diagnostics
      .getState()
      .entries.filter((entry) => entry.severity === 'error')
      .map((entry) => `${entry.text} ${entry.detail ?? ''}`),
  );

/** Opens the browser from the workspace and the named circuit from it. */
async function openFromLibrary(id) {
  const circuit = circuitOf(id);
  await page.keyboard.press('Control+l');
  await page.waitForSelector(byId('dialog-circuits'));
  await page.fill(byId('circuits-search'), circuit.title);
  await page.click(byId(`circuit-${id}`));
  await page.waitForSelector(byId(`circuit-detail-${id}`));
  await page.click(byId('circuit-open'));
  await page.waitForFunction((name) => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === name, circuit.title, { timeout: 30_000 });
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.waitForFunction(
    (count) => {
      const scene = window.__NOTREDA_ENGINE_PROBE__.stats().scene;
      return scene.instances === count && scene.instancesWithAsset === count;
    },
    circuit.componentCount,
    { timeout: 60_000 },
  );
  return circuit;
}

/** Runs the analysis the circuit was opened with and returns the result the application shows. */
async function runAnalysis() {
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  await page.click(byId('sim-tab-results'));
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 120_000 });
  await page.waitForFunction(() => !window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().outdated);
  return page.evaluate(() => {
    const state = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
    return state.results[state.results.length - 1];
  });
}

function seriesOf(document, result, reference, pinId) {
  const component = document.components.find((entry) => entry.reference === reference);
  const net = document.nets.find((entry) => entry.pins.some((pin) => pin.componentId === component.id && pin.pinId === pinId));
  assert.ok(net, `${reference}.${pinId} is on a net`);
  const series = result.netVoltages.find((entry) => entry.netId === net.id);
  assert.ok(series, `the result has the voltage of the net of ${reference}.${pinId}`);
  return series.values;
}

test('the welcome screen offers the library; the browser lists, searches and filters its circuits', async () => {
  await waitForModules(page);
  assert.ok(library.circuits.length >= 10, `the library has ${library.circuits.length} circuits`);
  await page.waitForFunction((count) => document.querySelector('[data-testid="welcome-circuits-count"]')?.textContent?.includes(String(count)), library.circuits.length);
  assert.match(await page.locator(byId('welcome-circuits')).innerText(), /Devre Kütüphanesi/);

  await page.click(byId('welcome-circuits'));
  await page.waitForSelector(byId('dialog-circuits'));
  assert.equal(await page.locator(byId('circuits-count')).innerText(), `${library.circuits.length} DEVRE`.toLocaleUpperCase('tr'));
  assert.equal(await page.locator(`${byId('circuits-list')} > li`).count(), library.circuits.length);
  // Every subject of the index with the number of its circuits.
  for (const category of library.categories) {
    const expected = library.circuits.filter((circuit) => circuit.category === category.id).length;
    const row = await page.locator(byId(`circuits-category-${category.id}`)).innerText();
    assert.ok(row.includes(category.name) && row.trim().endsWith(String(expected)), `${category.name}: ${expected} (${JSON.stringify(row)})`);
  }

  // What ships with the application is the library of education/library, byte for byte.
  for (const name of ['index.json', 'definitions.json', ...library.circuits.map((circuit) => circuit.file)]) {
    const shipped = fs.readFileSync(path.join(root, 'apps', 'desktop', 'assets', 'circuits', ...name.split('/')));
    assert.ok(shipped.equals(fs.readFileSync(path.join(root, 'education', 'library', ...name.split('/')))), `${name} is the file of education/library`);
  }

  // A number finds the circuit that carries it in its title first.
  await page.fill(byId('circuits-search'), '555');
  const timer = await page.locator(`${byId('circuits-list')} > li`).first().innerText();
  assert.match(timer, /555/);
  // Typed without Turkish letters, in capitals: the same circuits as with them.
  await page.fill(byId('circuits-search'), 'kondansator');
  const plain = await page.locator(`${byId('circuits-list')} > li`).count();
  await page.fill(byId('circuits-search'), 'KONDANSATÖR');
  assert.equal(await page.locator(`${byId('circuits-list')} > li`).count(), plain);
  assert.ok(plain >= 1, 'the capacitor circuits are found');
  await page.fill(byId('circuits-search'), 'zzqqxx');
  await page.waitForSelector(byId('circuits-no-results'));
  await page.fill(byId('circuits-search'), '');

  // Level and subject narrow the list.
  for (const level of [1, 2, 3]) {
    const expected = library.circuits.filter((circuit) => circuit.level === level).length;
    await page.click(byId(`circuits-level-${level}`));
    assert.equal(await page.locator(`${byId('circuits-list')} > li`).count(), expected, `level ${level}`);
  }
  await page.click(byId('circuits-level-all'));
  const subject = library.categories[0];
  await page.click(byId(`circuits-category-${subject.id}`));
  assert.equal(await page.locator(`${byId('circuits-list')} > li`).count(), library.circuits.filter((circuit) => circuit.category === subject.id).length);
  await page.click(byId('circuits-category-all'));

  // The chosen circuit: its texts, the values that were validated, its materials.
  const circuit = circuitOf('rc-sarj-egrisi');
  await page.click(byId(`circuit-${circuit.id}`));
  const detail = await page.locator(byId(`circuit-detail-${circuit.id}`)).innerText();
  assert.ok(detail.includes(circuit.title));
  for (const paragraph of circuit.explanation) assert.ok(detail.includes(paragraph), 'the explanation is shown');
  assert.equal(await page.locator(`${byId('circuit-results')} tbody tr`).count(), circuit.results.length);
  for (const result of circuit.results) assert.ok(detail.includes(result.expected) && detail.includes(result.simulated) && detail.includes(result.formula), `${result.label}: ${result.expected}`);
  for (const material of circuit.materials) assert.ok(detail.includes(material.name), `${material.reference} is listed`);
  assert.match(detail, /Geçici durum/);
  await page.waitForTimeout(200);
  await screenshot(page, 'urun-48-devre-kutuphanesi');
});

test('a circuit is opened as an unsaved copy and gives the documented values in the simulation', async () => {
  const circuit = circuitOf('rc-sarj-egrisi');
  await page.click(byId('circuit-open'));
  await page.waitForSelector(byId('workspace'));
  await page.waitForFunction((name) => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === name, circuit.title);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  const document = await project();
  // A copy of its own: a fresh identifier, no file, nothing to save yet.
  assert.notEqual(document.id, `prj_edu-${circuit.id}`);
  assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'unsaved');
  assert.equal(document.components.length, circuit.componentCount);
  assert.deepEqual(await partNetsOf(page), [
    ['BT1.neg', 'C1.neg'],
    ['BT1.pos', 'R1.1'],
    ['C1.pos', 'R1.2'],
  ]);
  // Every part is drawn with its model; the legs are in the holes of the breadboard.
  await page.waitForFunction((count) => {
    const scene = window.__NOTREDA_ENGINE_PROBE__.stats().scene;
    return scene.instances === count && scene.instancesWithAsset === count;
  }, circuit.componentCount);
  const seated = document.wires.filter((wire) => wire.kind === 'contact');
  assert.equal(seated.length, 4, 'two legs of the resistor and two of the capacitor are in holes');
  await page.click(byId('view-isometric'));
  await settleCamera(page);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await screenshot(page, 'urun-49-kutuphane-devresi-3d');

  // The analysis the circuit is saved with: five time constants from the discharged state.
  const result = await runAnalysis();
  const times = result.sweep.values;
  const voltage = seriesOf(document, result, 'C1', 'pos');
  const ground = seriesOf(document, result, 'BT1', 'neg');
  const tau = (10_000 + 1.7) * 100e-6;
  const at = (moment) => {
    const index = times.findIndex((time) => time >= moment - 1e-9);
    return voltage[index] - ground[index];
  };
  assert.ok(relative(at(1), 9 * (1 - Math.exp(-1 / tau))) < 0.01, `v(1 s) = ${at(1)} V`);
  assert.ok(relative(at(5), 9 * (1 - Math.exp(-5 / tau))) < 0.005, `v(5 s) = ${at(5)} V`);
  // The oscilloscope of the workbench is already on the capacitor.
  await page.click(byId('sim-tab-oscilloscope'));
  assert.equal(await page.locator(byId('sim-scope-ch1-enabled')).getAttribute('aria-checked'), 'true');
  await page.waitForTimeout(300);
  await screenshot(page, 'urun-50-kutuphane-devresi-osiloskop');
  assert.deepEqual(await problems(), []);
});

test('the schematic of a library circuit is drawn from its nets and its board is made with the steps of the PCB workspace', async () => {
  const circuit = await openFromLibrary('led-on-direnci');
  const document = await project();
  const nets = await partNetsOf(page);
  assert.deepEqual(nets, [
    ['BT1.neg', 'D1.cathode'],
    ['BT1.pos', 'R1.1'],
    ['D1.anode', 'R1.2'],
  ]);

  // DC operating point: the current of the hand calculation within its tolerance.
  const result = await runAnalysis();
  const led = (await componentOf(page, 'D1')).id;
  const current = Math.abs(result.pinCurrents.find((entry) => entry.pin.componentId === led && entry.pin.pinId === 'anode').values[0]);
  assert.ok(relative(current, (9 - 2) / (470 + 1.7)) < 0.03, `LED current ${current} A`);
  assert.equal(result.diagnostics.filter((entry) => entry.severity !== 'info').length, 0, JSON.stringify(result.diagnostics));

  // Schematic: a symbol for every part (the breadboard is no part of the circuit), the same nets.
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 30_000 });
  await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__.project()?.schematic.sheets[0].symbols.length === 3, undefined, { timeout: 30_000 });
  const eda = await page.evaluate(() => window.__NOTREDA_EDA_PROBE__.project());
  const referenceOf = new Map(eda.components.map((component) => [component.id, component.reference]));
  // The battery, the resistor and the LED; the same three nets, pin by pin.
  assert.deepEqual(eda.schematic.sheets[0].symbols.map((symbol) => referenceOf.get(symbol.componentId)).sort(), ['BT1', 'D1', 'R1']);
  const edaNets = eda.nets
    .map((net) => net.pins.map((pin) => `${referenceOf.get(pin.componentId)}.${pin.pinId}`).filter((pin) => !pin.startsWith('BB1.')).sort())
    .filter((pins) => pins.length > 1)
    .sort((a, b) => a.join().localeCompare(b.join()));
  assert.deepEqual(edaNets, nets);
  await page.waitForTimeout(300);
  await screenshot(page, 'urun-51-kutuphane-devresi-sematik');

  // Board: the recommended footprint for the battery, transfer, automatic placement, automatic routing.
  const board = byId('eda-pcb');
  await page.click(byId('tab-pcb'));
  await page.waitForSelector(`${board} .nl-workspace`, { timeout: 30_000 });
  await page.click(`${board} ${byId('eda-transfer-decisions')} ${byId('eda-decisions-apply')}`);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').extensions?.['@notreda/pcb-schematic']?.footprintId === 'screw_terminal_1x02_p5.08');
  await page.click(`${board} ${byId('eda-transfer')} ${byId('eda-transfer-apply')}`);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.footprints.length === 3);
  await page.click(`${board} ${byId('eda-place')} ${byId('eda-place-apply')}`);
  await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__.offBoard().length === 0, undefined, { timeout: 15_000 });
  await page.click(`${board} ${byId('autoroute-start')}`);
  await page.waitForFunction(() => new Set(window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.traces.map((trace) => trace.netId)).size === 3, undefined, { timeout: 60_000 });
  await page.waitForFunction(() => /Bağlantısız Hatlar: 0/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="unrouted-count"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  await page.waitForTimeout(300);
  await screenshot(page, 'urun-52-kutuphane-devresi-pcb');
  assert.equal(document.components.length, circuit.componentCount);
  assert.deepEqual(await problems(), []);
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
});

test('unsaved work is not thrown away when a circuit of the library is opened', async () => {
  // The board that was just made is unsaved work.
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getState().dirty), true);
  const before = await project();
  await page.keyboard.press('Control+l');
  await page.waitForSelector(byId('dialog-circuits'));
  await page.click(byId('circuit-ohm-kanunu'));
  await page.click(byId('circuit-open'));
  // The question about the unsaved changes; "cancel" keeps the document.
  await page.waitForSelector(byId('dialog-unsaved'));
  await page.click(byId('unsaved-cancel'));
  await page.waitForSelector(byId('dialog-unsaved'), { state: 'detached' });
  const kept = await project();
  assert.equal(kept.id, before.id);
  assert.equal(kept.pcb.traces.length, before.pcb.traces.length);
  // "Don't save" opens the circuit.
  await chooseMenu(page, 'file', 'circuits');
  await page.waitForSelector(byId('dialog-circuits'));
  await page.click(byId('circuit-ohm-kanunu'));
  await page.click(byId('circuit-open'));
  await page.waitForSelector(byId('dialog-unsaved'));
  await page.click(byId('unsaved-discard'));
  await page.waitForFunction((name) => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === name, circuitOf('ohm-kanunu').title, { timeout: 30_000 });
});

test('a circuit that is opened for the interactive simulation is operated on the bench', async () => {
  await openFromLibrary('buton-ile-led');
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().settings.simulation.analysis), 'interactive');
  await page.click(byId('view-top'));
  await settleCamera(page);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);

  const brightness = () =>
    page.evaluate(() => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const state = hook.stores.simulation.getState();
      const result = state.results[state.results.length - 1];
      const led = hook.session.getDocument().components.find((component) => component.reference === 'D1').id;
      const value = result?.componentStates?.find((entry) => entry.componentId === led)?.quantities.brightness;
      return state.live && typeof value === 'number' ? value : null;
    });
  await page.click(byId('toolbar-sim-start'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().live === true, undefined, { timeout: 60_000 });
  await page.waitForFunction(() => {
    const state = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
    return state.results.length > 0 && (state.results.at(-1)?.sweep?.values.at(-1) ?? 0) > 0.02;
  }, undefined, { timeout: 60_000 });
  assert.ok((await brightness()) < 0.01, 'the LED is dark while the button is released');

  // The cap of the button on the model, held with the mouse.
  const button = await componentOf(page, 'SW1');
  const cap = await page.evaluate(([id, name]) => window.__NOTREDA_ENGINE_PROBE__.partPage(id, name), [button.id, 'PART__cap']);
  assert.ok(cap && cap.visible, 'the cap of the button is on screen');
  await page.mouse.move(cap.x, cap.y, { steps: 4 });
  await page.waitForFunction(() => /basmak için/.test(window.__NOTREDA_ENGINE_PROBE__.hoverLabel() ?? ''));
  await page.mouse.down();
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'SW1').parameters.pressed === true);
  await page.waitForFunction(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const result = hook.stores.simulation.getState().results.at(-1);
    const led = hook.session.getDocument().components.find((component) => component.reference === 'D1').id;
    return (result?.componentStates?.find((entry) => entry.componentId === led)?.quantities.brightness ?? 0) > 0.5;
  }, undefined, { timeout: 30_000 });
  // 15 mA of 20 mA: the brightness the documented current gives.
  const lit = await brightness();
  assert.ok(Math.abs(lit - (9 - 2) / (470 + 1.8) / 0.02) < 0.03, `brightness ${lit}`);
  await screenshot(page, 'urun-53-kutuphane-devresi-canli');
  await page.mouse.up();
  await page.waitForFunction(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const result = hook.stores.simulation.getState().results.at(-1);
    const led = hook.session.getDocument().components.find((component) => component.reference === 'D1').id;
    return (result?.componentStates?.find((entry) => entry.componentId === led)?.quantities.brightness ?? 1) < 0.01;
  }, undefined, { timeout: 30_000 });
  await page.click(byId('toolbar-sim-stop'));
  await page.waitForFunction(() => !['running', 'paused'].includes(window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status));
  assert.deepEqual(await problems(), []);
  assert.deepEqual(consoleErrors, []);
});

test('with the interface in English the library is in English', async () => {
  const useLanguage = async (language) => {
    await page.keyboard.press('Control+,');
    await page.waitForSelector(byId('dialog-settings'));
    await page.selectOption(byId('settings-language'), language);
    await page.click(byId('settings-close'));
    await page.waitForSelector(byId('dialog-settings'), { state: 'detached' });
  };
  const english = JSON.parse(fs.readFileSync(path.join(root, 'education', 'translations', 'en.json'), 'utf8'));
  const id = 'gerilim-bolucu';
  const text = english.circuits[id];

  await useLanguage('en');
  await page.keyboard.press('Control+l');
  await page.waitForSelector(byId('dialog-circuits'));
  // Found by its English title and, for whoever knows it from a Turkish lesson, by the Turkish one.
  await page.fill(byId('circuits-search'), circuitOf(id).title);
  await page.waitForSelector(byId(`circuit-${id}`));
  await page.fill(byId('circuits-search'), text.title);
  await page.click(byId(`circuit-${id}`));
  const detail = page.locator(byId(`circuit-detail-${id}`));
  await detail.waitFor();
  const shown = await detail.innerText();
  assert.ok(shown.includes(text.title) && shown.includes(text.explanation[0]) && shown.includes(text.tryIt[0]), 'title, explanation and suggestions');
  assert.doesNotMatch(shown, /[ğışĞİŞ]/, 'no Turkish text is left in the description');
  const results = await page.locator(byId('circuit-results')).innerText();
  assert.match(results, /\d\.\d+ V/);
  assert.doesNotMatch(results, /\d,\d/, 'numbers are written with a decimal point');
  await screenshot(page, 'urun-84-devre-kutuphanesi-ingilizce');

  await page.click(byId('circuit-open'));
  await page.waitForSelector(byId('dialog-unsaved'), { timeout: 3_000 }).then(() => page.click(byId('unsaved-discard')), () => undefined);
  await page.waitForFunction((name) => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === name, text.title, { timeout: 30_000 });
  await useLanguage('tr');
  assert.deepEqual(consoleErrors, []);
});
