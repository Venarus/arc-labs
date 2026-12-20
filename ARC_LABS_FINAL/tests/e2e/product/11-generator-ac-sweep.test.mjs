/**
 * End-to-end: the virtual sources of the workbench in the running application. An RC low-pass
 * is built on the breadboard without any source of its own; the function generator drives it
 * for an AC sweep and for a transient run, and the adjustable DC supply for an operating point.
 *
 * Expectations come from the circuit: R = 1 kΩ, C = 1 µF, and the 50 Ω output impedance of the
 * generator in series: fc = 1 / (2π · 1050 Ω · 1 µF) = 151.58 Hz.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, commitField, componentOf, createProject, createUserDataDir, launchApp, middle, partNetsOf, pinPage, placeFromLibrary, removeDir, screenshot, settleCamera, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

const RESISTANCE = 1_000;
const CAPACITANCE = 1e-6;
const GENERATOR_IMPEDANCE = 50;
const CORNER = 1 / (2 * Math.PI * (RESISTANCE + GENERATOR_IMPEDANCE) * CAPACITANCE);
const relative = (actual, expected) => Math.abs(actual - expected) / Math.abs(expected);

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

async function run() {
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 120_000 });
  await page.waitForFunction(() => !window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().outdated);
}

/** Error entries of the diagnostics panel of the application. */
const hostErrors = () =>
  page.evaluate(() =>
    window.__NOTREDA_TEST_HOOK__.stores.diagnostics
      .getState()
      .entries.filter((entry) => entry.severity === 'error')
      .map((entry) => entry.text),
  );

/** Diagnostics of the last run as the results tab lists them. */
async function runDiagnostics() {
  await page.click(byId('sim-tab-results'));
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="sim-diagnostics"] li')].map((item) => ({ severity: item.dataset.severity, code: item.dataset.code, text: item.textContent })));
}

async function setSwitch(testId, wanted) {
  const control = page.locator(byId(testId));
  if ((await control.getAttribute('aria-checked')) !== String(wanted)) await control.click();
}

async function connect(testId, reference, pinId) {
  await page.selectOption(byId(`${testId}-component`), { label: reference });
  await page.selectOption(byId(`${testId}-pin`), pinId);
  await page.waitForFunction(([id, expected]) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('data-pin') === expected, [testId, `${reference}.${pinId}`]);
}

test('an RC low-pass is built on the breadboard, without a source of its own', async () => {
  await createProject(page, 'RC Süzgeç');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  await page.click(byId('view-top'));
  await settleCamera(page);
  const viewport = await page.locator(byId('viewport')).boundingBox();
  await placeFromLibrary(page, 'breadboard-half-400', { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await placeFromLibrary(page, 'resistor-axial', middle(await pinPage(page, 'BB1.d4'), await pinPage(page, 'BB1.d8')));
  await placeFromLibrary(page, 'capacitor-ceramic-disc', middle(await pinPage(page, 'BB1.b8'), await pinPage(page, 'BB1.b10')));
  // One net: the resistor and the capacitor share strip 8 of the breadboard.
  const joined = (await partNetsOf(page)).filter((net) => net.length > 1);
  assert.equal(joined.length, 1, JSON.stringify(joined));
  assert.ok(joined[0].includes('R1.2') && joined[0].some((pin) => pin.startsWith('C1.')), JSON.stringify(joined));
  // Which lead of the capacitor sits on the shared strip depends on how it was put down.
  const shared = joined[0].find((pin) => pin.startsWith('C1.')).slice(3);
  const free = shared === '1' ? '2' : '1';
  await page.evaluate(([inner, outer]) => Object.assign(window, { __capacitorPins: { shared: inner, free: outer } }), [shared, free]);

  await page.click(byId('left-tab-project'));
  await page.click(byId('outline-component-C1'));
  await commitField(page, 'prop-param-capacitance', '1u');
  assert.equal((await componentOf(page, 'C1')).parameters.capacitance, CAPACITANCE);
  assert.equal((await componentOf(page, 'R1')).parameters.resistance, RESISTANCE);
  await page.click(byId('left-tab-library'));
});

test('the function generator drives an AC sweep; the plot shows the corner frequency of the circuit', async () => {
  const pins = await page.evaluate(() => window.__capacitorPins);
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  await page.click(byId('sim-tab-generator'));
  await connect('sim-fg-positive', 'R1', '1');
  await connect('sim-fg-negative', 'C1', pins.free);
  await setSwitch('sim-fg-enabled', true);
  await page.waitForSelector(`${byId('sim-generator')}[data-enabled="true"][data-connected="true"]`);

  await page.selectOption(byId('sim-analysis-type'), 'ac-sweep');
  await commitField(page, 'sim-ac-start', '1');
  await commitField(page, 'sim-ac-stop', '100000');
  await connect('sim-ac-output', 'C1', pins.shared);
  await run();

  await page.click(byId('sim-tab-plot'));
  await page.waitForSelector(`${byId('sim-plot-panel')}[data-quantity="frequency"]`, { timeout: 30_000 });
  assert.ok(Number(await page.getAttribute(byId('sim-plot-panel'), 'data-points')) >= 100, 'five decades with 20 points each');
  const cutoff = Number(await page.locator(`${byId('sim-ac-summary')} [data-cutoff]`).getAttribute('data-cutoff'));
  assert.ok(relative(cutoff, CORNER) < 1e-2, `the sweep finds the corner at ${cutoff} Hz; the circuit defines ${CORNER} Hz`);
  // Magnitude and phase are drawn: the transfer function and the node voltages that move.
  assert.ok(Number(await page.getAttribute(byId('sim-plot-magnitude'), 'data-series')) >= 1);
  assert.ok(Number(await page.getAttribute(byId('sim-plot-phase'), 'data-series')) >= 1);
  assert.match(await page.locator(`${byId('sim-plot-panel')} .nl-sim-signal.is-active`).first().innerText(), /Aktarım işlevi/);
  await screenshot(page, 'urun-27-ac-taramasi');
  // A sweep that succeeded lists no error: the engine is asked only for what a small-signal
  // solution has (node voltages and the transfer function).
  assert.deepEqual((await runDiagnostics()).filter((entry) => entry.severity === 'error'), []);
  assert.deepEqual(await hostErrors(), []);
  assert.deepEqual(consoleErrors, []);
});

test('at the corner frequency the oscilloscope shows the sine attenuated to 1/√2', async () => {
  const pins = await page.evaluate(() => window.__capacitorPins);
  await page.click(byId('sim-tab-generator'));
  await page.selectOption(byId('sim-fg-waveform'), 'sine');
  await commitField(page, 'sim-fg-frequency', CORNER.toFixed(3));
  await commitField(page, 'sim-fg-amplitude', '1');

  await page.click(byId('sim-tab-oscilloscope'));
  await setSwitch('sim-scope-ch1-enabled', true);
  await page.selectOption(byId('sim-scope-ch1-component'), { label: 'C1' });
  await page.selectOption(byId('sim-scope-ch1-pin'), pins.shared);

  // Fifteen periods in steps of a 330th of a period.
  await page.selectOption(byId('sim-analysis-type'), 'transient');
  await commitField(page, 'sim-transient-stop', '0.1');
  await commitField(page, 'sim-transient-step', '0.00002');
  await run();
  await page.waitForSelector(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`, { timeout: 30_000 });
  const measured = await page.locator(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`).evaluate((row) => ({
    frequency: Number(row.dataset.frequency),
    peakToPeak: Number(row.dataset.peakToPeak),
    mean: Number(row.dataset.mean),
  }));
  assert.ok(relative(measured.frequency, CORNER) < 1e-2, `the oscilloscope measures ${measured.frequency} Hz`);
  // 1 V amplitude, gain 1/√2: 1.414 V peak to peak (the first period still carries the switch-on transient).
  assert.ok(relative(measured.peakToPeak, Math.SQRT2) < 5e-2, `peak-to-peak ${measured.peakToPeak} V, expected ${Math.SQRT2} V`);
  assert.ok(Math.abs(measured.mean) < 0.02, `no DC component (${measured.mean} V)`);
  await screenshot(page, 'urun-28-fonksiyon-ureteci-osiloskop');
  assert.deepEqual(consoleErrors, []);
});

test('the adjustable DC supply sets its voltage; a capacitor takes no direct current', async () => {
  const pins = await page.evaluate(() => window.__capacitorPins);
  await page.click(byId('sim-tab-generator'));
  await setSwitch('sim-fg-enabled', false);
  await page.click(byId('sim-tab-supply'));
  await connect('sim-ps-positive', 'R1', '1');
  await connect('sim-ps-negative', 'C1', pins.free);
  await commitField(page, 'sim-ps-voltage', '5');
  await setSwitch('sim-ps-enabled', true);
  await page.waitForSelector(`${byId('sim-supply')}[data-enabled="true"][data-connected="true"]`);

  await page.selectOption(byId('sim-analysis-type'), 'dc-operating-point');
  await run();
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-ps-display"]')?.getAttribute('data-voltage') !== '', undefined, { timeout: 30_000 });
  const display = await page.locator(byId('sim-ps-display')).evaluate((node) => ({ voltage: Number(node.dataset.voltage), current: Number(node.dataset.current), mode: node.dataset.mode }));
  assert.ok(Math.abs(display.voltage - 5) < 1e-6, `the supply delivers ${display.voltage} V`);
  assert.ok(Math.abs(display.current) < 1e-6, `direct current through the capacitor: ${display.current} A`);
  await screenshot(page, 'urun-29-dc-guc-kaynagi');
  assert.deepEqual(consoleErrors, []);
});

test('an AC sweep without an input is refused with a note that says what to connect', async () => {
  // The generator is switched off; the DC supply is connected, but it limits its current and is
  // no small-signal source. The input list offers the generator only (the circuit has no battery).
  await page.selectOption(byId('sim-analysis-type'), 'ac-sweep');
  assert.deepEqual(await page.locator(`${byId('sim-ac-input')} option`).allInnerTexts(), ['Fonksiyon üreteci']);
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'failed', undefined, { timeout: 30_000 });
  const errors = (await runDiagnostics()).filter((entry) => entry.severity === 'error');
  assert.equal(errors.length, 1, JSON.stringify(errors));
  assert.equal(errors[0].code, 'AC_INPUT_MISSING');
  assert.match(errors[0].text, /AC taraması için giriş kaynağı yok\. “Fonksiyon Üreteci” sekmesinde/);
  // The message is written for the user of the workbench, not in the vocabulary of the engine's request.
  assert.doesNotMatch(errors[0].text, /acMagnitude|inputSourceComponentId/);
  assert.ok((await hostErrors()).some((text) => text.includes('AC taraması için giriş kaynağı yok')), 'the diagnostics panel of the application shows the same message');
  assert.deepEqual(consoleErrors, []);
});
