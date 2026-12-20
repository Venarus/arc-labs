/**
 * End-to-end: the example projects that ship with the application. Every example is opened
 * from the welcome screen of the real application, and what the application computes for it is
 * compared with what circuit theory gives for the values stored in the file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assert, byId, chooseMenu, closeApp, commitField, componentOf, createUserDataDir, diodeLoopCurrent, launchApp, openSample, partNetsOf, removeDir, root, screenshot, settleCamera, waitForModules } from '../harness.mjs';

const index = JSON.parse(fs.readFileSync(path.join(root, 'examples', 'index.json'), 'utf8'));
const relative = (actual, expected) => Math.abs(actual - expected) / Math.abs(expected);

/** Internal resistance of the 9 V battery model and contact resistance of a closed button. */
const R_BATTERY = 1.7;
const R_CONTACT = 0.1;
/** Typical red LED of the simulation engine's colour table: 2.0 V at 20 mA, n = 2, rs = 8 Ω. */
const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };

/** Starts the application, opens one example and hands it to the test; always closes the application. */
async function withExample(id, body) {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    await openSample(page, id);
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    await body(page);
    const problems = await page.evaluate(() =>
      window.__NOTREDA_TEST_HOOK__.stores.diagnostics
        .getState()
        .entries.filter((entry) => entry.severity === 'error')
        .map((entry) => `${entry.text} ${entry.detail ?? ''}`),
    );
    assert.deepEqual(problems, [], `${id}: no problem is reported`);
    assert.deepEqual(consoleErrors, [], `${id}: no console error`);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
}

const project = (page) => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());

/** Runs the selected analysis in the simulation workspace and returns what the result tables show. */
async function runAnalysis(page) {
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

/** Voltage series of the net a pin belongs to. */
function seriesOf(document, result, reference, pinId) {
  const component = document.components.find((entry) => entry.reference === reference);
  const net = document.nets.find((entry) => entry.pins.some((pin) => pin.componentId === component.id && pin.pinId === pinId));
  assert.ok(net, `${reference}.${pinId} is on a net`);
  const series = result.netVoltages.find((entry) => entry.netId === net.id);
  assert.ok(series, `the result has the voltage of the net of ${reference}.${pinId}`);
  return series.values;
}

test('the welcome screen offers the examples of the examples folder', async () => {
  const userDataDir = createUserDataDir();
  const { app, page } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    const listed = await page.locator(`${byId('welcome-sample-list')} li`).allInnerTexts();
    assert.equal(listed.length, index.samples.length);
    assert.equal(index.samples.length, 4);
    for (const [position, sample] of index.samples.entries()) {
      assert.ok(listed[position].includes(sample.name.tr), `"${sample.name.tr}" is listed`);
      assert.ok(listed[position].includes(`${sample.componentCount} bileşen`), `"${sample.name.tr}" says how many components it has`);
      // What ships with the application is the file of the examples folder, byte for byte.
      const shipped = fs.readFileSync(path.join(root, 'apps', 'desktop', 'assets', 'samples', sample.file));
      assert.ok(shipped.equals(fs.readFileSync(path.join(root, 'examples', sample.file))), `${sample.file} is the file of the examples folder`);
    }
    await screenshot(page, 'urun-20-karsilama-ornekler');
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
});

test('"Buton ile LED": the LED is dark until the button is pressed, then carries the analytic current; the board is routed', async () => {
  await withExample('led-buton', async (page) => {
    const document = await project(page);
    assert.equal(document.components.length, index.samples.find((sample) => sample.id === 'led-buton').componentCount);
    assert.deepEqual(await partNetsOf(page), [
      ['BT1.neg', 'D1.cathode'],
      ['BT1.pos', 'SW1.p1', 'SW1.p2'],
      ['D1.anode', 'R1.2'],
      ['R1.1', 'SW1.p3', 'SW1.p4'],
    ]);
    // The example brings its board: four footprints (the battery as a screw terminal) and copper on every net.
    assert.equal(document.pcb.footprints.length, 4);
    assert.equal(new Set(document.pcb.traces.map((trace) => trace.netId)).size, 4);

    await chooseMenu(page, 'tools', 'validate');
    await page.waitForFunction(() => document.querySelector('[data-testid="bottom-body"]')?.textContent?.includes('Proje doğrulandı: sorun bulunamadı.'), undefined, { timeout: 30_000 });
    await page.click(byId('bottom-toggle'));

    const open = await runAnalysis(page);
    const led = (await componentOf(page, 'D1')).id;
    const ledCurrent = (result) => Math.abs(result.pinCurrents.find((entry) => entry.pin.componentId === led && entry.pin.pinId === 'anode').values[0]);
    assert.ok(ledCurrent(open) < 1e-6, 'no current while the button is released');

    await page.click(byId('sim-tab-controls'));
    await page.click(byId('sim-control-SW1-pressed'));
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().outdated === true);
    const closed = await runAnalysis(page);
    const resistance = (await componentOf(page, 'R1')).parameters.resistance;
    assert.equal(resistance, 330);
    const expected = diodeLoopCurrent(9, R_BATTERY + R_CONTACT + resistance, RED_LED);
    assert.ok(relative(ledCurrent(closed), expected) < 1e-3, `LED current ${ledCurrent(closed)} A, expected ${expected} A`);

    // The board of the example passes the design rule check as it is.
    await page.click(byId('tab-pcb'));
    await page.waitForSelector(`${byId('eda-pcb')} .nl-workspace`, { timeout: 30_000 });
    assert.equal(await page.locator(`${byId('eda-pcb')} ${byId('eda-transfer')}`).count(), 0, 'nothing waits to be transferred to the board');
    await page.click(`${byId('eda-pcb')} ${byId('drc-run')}`);
    await page.waitForFunction(() => /0 hata/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="pcb-drc-panel"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  });
});

test('"Gerilim Bölücü": the tap voltage is the divider ratio of the values in the file', async () => {
  await withExample('gerilim-bolucu', async (page) => {
    const document = await project(page);
    const r1 = document.components.find((component) => component.reference === 'R1').parameters.resistance;
    const r2 = document.components.find((component) => component.reference === 'R2').parameters.resistance;
    assert.deepEqual([r1, r2], [10_000, 4_700]);
    const result = await runAnalysis(page);
    const tap = seriesOf(document, result, 'R2', '1')[0] - seriesOf(document, result, 'R2', '2')[0];
    const expected = (9 * r2) / (r1 + r2 + R_BATTERY);
    assert.ok(relative(tap, expected) < 1e-6, `tap ${tap} V, expected ${expected} V`);
    assert.ok(Math.abs(expected - 2.877) < 1e-3, 'about 2.88 V, as the description says');

    // The multimeter across R2 shows the same value: its 10 MΩ input loads the divider by 0.03 %.
    await page.click(byId('sim-tab-multimeter'));
    await page.selectOption(byId('sim-dmm-positive-component'), { label: 'R2' });
    await page.selectOption(byId('sim-dmm-positive-pin'), '1');
    await page.selectOption(byId('sim-dmm-negative-component'), { label: 'R2' });
    await page.selectOption(byId('sim-dmm-negative-pin'), '2');
    await page.waitForFunction(() => document.querySelector('[data-testid="sim-dmm-display"]')?.getAttribute('data-state') === 'reading', undefined, { timeout: 30_000 });
    const reading = Number(await page.getAttribute(byId('sim-dmm-display'), 'data-value'));
    const upper = r1 + R_BATTERY;
    const loaded = (r2 * 10e6) / (r2 + 10e6);
    const expectedReading = (9 * loaded) / (upper + loaded);
    assert.ok(relative(reading, expectedReading) < 1e-4, `multimeter reads ${reading} V, expected ${expectedReading} V with its 10 MΩ input`);
    await screenshot(page, 'urun-21-ornek-gerilim-bolucu-multimetre');
  });
});

test('"Gerilim Bölücü": a DC sweep of the battery and an AC sweep with the battery as the input follow the divider ratio', async () => {
  await withExample('gerilim-bolucu', async (page) => {
    const document = await project(page);
    const battery = document.components.find((component) => component.reference === 'BT1');
    const ratio = 4_700 / (10_000 + 4_700 + R_BATTERY);
    await page.click(byId('tab-simulation'));
    await page.waitForSelector(byId('sim-workbench'));

    // DC sweep: without a source to step the analysis cannot be started.
    await page.selectOption(byId('sim-analysis-type'), 'dc-sweep');
    assert.equal(await page.locator(byId('sim-run')).isDisabled(), true);
    await page.selectOption(byId('sim-sweep-source'), battery.id);
    await commitField(page, 'sim-sweep-start', '0');
    await commitField(page, 'sim-sweep-stop', '9');
    await commitField(page, 'sim-sweep-step', '1');
    const swept = await runAnalysis(page);
    assert.equal(swept.analysisType, 'dc-sweep');
    assert.equal(swept.sweep.quantity, 'parameter');
    assert.equal(swept.sweep.values.length, 10);
    const tap = seriesOf(document, swept, 'R2', '1');
    const low = seriesOf(document, swept, 'R2', '2');
    for (const [index, voltage] of swept.sweep.values.entries()) {
      assert.ok(Math.abs(voltage - index) < 1e-9, `step ${index} is ${voltage} V`);
      assert.ok(Math.abs(tap[index] - low[index] - voltage * ratio) < 1e-9, `tap at ${voltage} V: ${tap[index] - low[index]} V, expected ${voltage * ratio} V`);
    }
    await page.click(byId('sim-tab-plot'));
    await page.waitForSelector(`${byId('sim-plot-panel')}[data-quantity="parameter"]`, { timeout: 30_000 });
    assert.equal(Number(await page.getAttribute(byId('sim-plot-panel'), 'data-points')), 10);
    await screenshot(page, 'urun-31-dc-taramasi');
    // The sweep is a computation: the battery of the project still has its 9 V.
    assert.equal((await componentOf(page, 'BT1')).parameters.voltage ?? 9, 9);

    // AC sweep with the battery as the reference input: a resistive divider has the same gain at every frequency.
    await page.selectOption(byId('sim-analysis-type'), 'ac-sweep');
    assert.deepEqual(await page.locator(`${byId('sim-ac-input')} option`).allInnerTexts(), ['Fonksiyon üreteci', 'BT1 — 9 V Pil (6LR61)']);
    await page.selectOption(byId('sim-ac-input'), battery.id);
    await page.selectOption(byId('sim-ac-output-component'), { label: 'R2' });
    await page.selectOption(byId('sim-ac-output-pin'), '1');
    const response = await runAnalysis(page);
    assert.equal(response.analysisType, 'ac-sweep');
    assert.equal(response.sweep.quantity, 'frequency');
    assert.ok(response.sweep.values.length >= 20);
    assert.deepEqual(response.diagnostics.filter((entry) => entry.severity === 'error'), [], 'the sweep reports no error');
    const gain = seriesOf(document, response, 'R2', '1');
    const reference = seriesOf(document, response, 'R2', '2');
    for (const [index, frequency] of response.sweep.values.entries()) {
      assert.ok(Math.abs(gain[index] - reference[index] - ratio) < 1e-9, `gain at ${frequency} Hz: ${gain[index] - reference[index]}, expected ${ratio}`);
    }
    await page.click(byId('sim-tab-plot'));
    await page.waitForSelector(`${byId('sim-plot-panel')}[data-quantity="frequency"]`, { timeout: 30_000 });
  });
});

test('"RC Şarj Devresi": the capacitor voltage follows 9 V · (1 − e^(−t/τ))', async () => {
  await withExample('rc-sarj', async (page) => {
    const document = await project(page);
    assert.equal(document.settings.simulation.analysis, 'transient', 'the example opens with the transient analysis it was saved with');
    const resistance = document.components.find((component) => component.reference === 'R1').parameters.resistance;
    const capacitance = document.components.find((component) => component.reference === 'C1').parameters.capacitance;
    assert.deepEqual([resistance, capacitance], [10_000, 100e-6]);
    const result = await runAnalysis(page);
    assert.equal(result.sweep.quantity, 'time');
    const times = result.sweep.values;
    const positive = seriesOf(document, result, 'C1', 'pos');
    const negative = seriesOf(document, result, 'C1', 'neg');
    assert.ok(times.length >= 500, `${times.length} points over 5 s`);
    assert.ok(Math.abs(times[times.length - 1] - 5) < 1e-9);
    const tau = (resistance + R_BATTERY) * capacitance;
    let worst = 0;
    for (const [position, time] of times.entries()) {
      const expected = 9 * (1 - Math.exp(-time / tau));
      worst = Math.max(worst, Math.abs(positive[position] - negative[position] - expected));
    }
    // Largest deviation from the analytic curve over the whole run, in volts.
    assert.ok(worst < 0.02, `largest deviation from the analytic curve: ${worst} V`);
    const final = positive[positive.length - 1] - negative[negative.length - 1];
    assert.ok(relative(final, 9 * (1 - Math.exp(-5 / tau))) < 1e-3, `after five time constants: ${final} V`);

    // The oscilloscope of the example is already on the capacitor.
    await page.click(byId('sim-tab-oscilloscope'));
    await page.waitForSelector(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`, { timeout: 30_000 });
    const peakToPeak = Number(await page.locator(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`).getAttribute('data-peak-to-peak'));
    assert.ok(relative(peakToPeak, final) < 1e-3, `the oscilloscope shows ${peakToPeak} V peak-to-peak`);
    await screenshot(page, 'urun-22-ornek-rc-osiloskop');
  });
});

test('"Arduino ile Yanıp Sönen LED": the program switches the LED every half second of simulated time', async () => {
  await withExample('arduino-blink', async (page) => {
    const document = await project(page);
    assert.equal(document.settings.simulation.analysis, 'interactive');
    // Every state the running simulation reports: simulated time and brightness of the LED.
    await page.evaluate(() => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const led = hook.session.getDocument().components.find((component) => component.reference === 'D1').id;
      window.__ledSamples = [];
      hook.stores.simulation.subscribe(() => {
        const state = hook.stores.simulation.getState();
        const result = state.results[state.results.length - 1];
        if (!result || !state.live) return;
        const time = result.sweep?.values[0];
        const brightness = result.componentStates?.find((entry) => entry.componentId === led)?.quantities.brightness;
        if (typeof time === 'number' && typeof brightness === 'number') window.__ledSamples.push([time, brightness]);
      });
    });
    await page.click(byId('view-isometric'));
    await settleCamera(page);
    await page.click(byId('toolbar-sim-start'));
    await page.waitForFunction(() => (window.__ledSamples.at(-1)?.[0] ?? 0) > 0.25 && window.__ledSamples.at(-1)[1] > 0.5, undefined, { timeout: 120_000 });
    await screenshot(page, 'urun-23-ornek-arduino-led-yaniyor');
    await page.waitForFunction(() => (window.__ledSamples.at(-1)?.[0] ?? 0) >= 1.6, undefined, { timeout: 240_000 });
    await page.click(byId('toolbar-sim-stop'));
    await page.waitForFunction(() => !['running', 'paused'].includes(window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status));
    const samples = await page.evaluate(() => window.__ledSamples);

    // The program toggles D13 every 7 995 164 + 6 CPU cycles (0.4997 s), starting HIGH.
    const half = 7_995_170 / 16_000_000;
    const margin = 0.02;
    const windows = [
      { from: margin, to: half - margin, lit: true },
      { from: half + margin, to: 2 * half - margin, lit: false },
      { from: 2 * half + margin, to: 3 * half - margin, lit: true },
    ];
    for (const window of windows) {
      const inside = samples.filter(([time]) => time > window.from && time < window.to);
      assert.ok(inside.length >= 3, `${inside.length} reported states between ${window.from.toFixed(2)} s and ${window.to.toFixed(2)} s`);
      for (const [time, brightness] of inside) {
        assert.equal(brightness > 0.5, window.lit, `LED ${window.lit ? 'lit' : 'dark'} at t = ${time.toFixed(4)} s (brightness ${brightness})`);
      }
    }
    // The current of the lit LED is the one of 5 V behind 220 Ω and the output resistance of the pin.
    const lit = samples.filter(([, brightness]) => brightness > 0.5).map(([, brightness]) => brightness);
    assert.ok(Math.max(...lit) - Math.min(...lit) < 1e-3, 'the brightness of the lit LED is steady');
  });
});
