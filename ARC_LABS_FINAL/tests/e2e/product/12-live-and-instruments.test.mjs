/**
 * End-to-end: what a user does with a circuit while it is simulated, and the ways into the
 * instruments that the other tests do not take.
 *
 *  - a live simulation follows the push button that is pressed and released while it runs,
 *    and can be paused, resumed and stopped;
 *  - the computed voltages and currents are shown as labels in the 3D view on request;
 *  - the probes of an instrument are taken from the selection of the 3D view;
 *  - a compiled program is loaded from a file of the user.
 *
 * Expectations come from the circuits of the examples: 9 V battery (1.7 Ω), push button (0.1 Ω),
 * 470 Ω, red LED; and the program "blink-fast" (D13 toggles every 8005 CPU cycles). The loop
 * current is estimated for 25 °C, the temperature the model parameters are given for; the
 * examples are simulated at the ambient temperature of a new project, 27 °C, which lowers the
 * current through the LED by 0.06 %. The comparisons allow 0.1 %.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { assert, byId, closeApp, commitField, componentOf, createUserDataDir, diodeLoopCurrent, launchApp, openSample, removeDir, root, screenshot, settleCamera, waitForModules } from '../harness.mjs';

const R_BATTERY = 1.7;
const R_CONTACT = 0.1;
const RESISTANCE = 470;
/** Too small for the 20 mA the LED is rated for: with this value the simulation warns. */
const SMALL_RESISTANCE = 330;
/** Typical red LED of the simulation engine's colour table: 2.0 V at 20 mA, n = 2, rs = 8 Ω. */
const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };
const LED_CURRENT = diodeLoopCurrent(9, R_BATTERY + R_CONTACT + RESISTANCE, RED_LED);
const HIGH_CURRENT = diodeLoopCurrent(9, R_BATTERY + R_CONTACT + SMALL_RESISTANCE, RED_LED);
const relative = (actual, expected) => Math.abs(actual - expected) / Math.abs(expected);

/** Starts the application, opens one example and hands it to the test; always closes the application. */
async function withExample(id, body) {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    await openSample(page, id);
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    await page.click(byId('tab-simulation'));
    await page.waitForSelector(byId('sim-workbench'));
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

/** The state of the simulation the application shows at this moment. */
const snapshot = (page) =>
  page.evaluate(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const state = hook.stores.simulation.getState();
    const result = state.results[state.results.length - 1];
    const led = hook.session.getDocument().components.find((component) => component.reference === 'D1').id;
    const current = result?.pinCurrents.find((entry) => entry.pin.componentId === led && entry.pin.pinId === 'anode')?.values.at(-1);
    return {
      status: state.status,
      live: state.live,
      time: result?.sweep?.values.at(-1) ?? null,
      brightness: result?.componentStates?.find((entry) => entry.componentId === led)?.quantities.brightness ?? null,
      current: current === undefined ? null : Math.abs(current),
    };
  });

async function setButton(page, pressed) {
  await page.click(byId('sim-tab-controls'));
  const control = page.locator(byId('sim-control-SW1-pressed'));
  if ((await control.getAttribute('aria-checked')) !== String(pressed)) await control.click();
  await page.waitForFunction((value) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'SW1').parameters.pressed === value, pressed);
}

/** Waits until the running simulation reports a state of the LED, and returns it. */
async function waitForLed(page, lit) {
  await page.waitForFunction(
    (wanted) => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const state = hook.stores.simulation.getState();
      const result = state.results[state.results.length - 1];
      const led = hook.session.getDocument().components.find((component) => component.reference === 'D1').id;
      const brightness = result?.componentStates?.find((entry) => entry.componentId === led)?.quantities.brightness;
      // Full brightness is the 20 mA of the data sheet; the example runs the LED at about 15 mA.
      return state.live && typeof brightness === 'number' && (wanted ? brightness > 0.7 : brightness < 0.01);
    },
    lit,
    { timeout: 60_000 },
  );
  return snapshot(page);
}

test('a live simulation follows the push button while it runs; it is paused, resumed and stopped', async () => {
  await withExample('led-buton', async (page) => {
    await page.selectOption(byId('sim-analysis-type'), 'interactive');
    await page.click(byId('sim-run'));
    const released = await waitForLed(page, false);
    assert.equal(released.status, 'running');
    assert.ok(released.current < 1e-6, `no current while the button is released (${released.current} A)`);

    // Pressed while the simulation runs: the same run goes on with the closed contact.
    await setButton(page, true);
    const pressed = await waitForLed(page, true);
    assert.equal(pressed.status, 'running');
    assert.ok(pressed.time > released.time, `the run went on (${released.time} s -> ${pressed.time} s) instead of starting again`);
    assert.ok(relative(pressed.current, LED_CURRENT) < 1e-3, `LED current ${pressed.current} A, expected ${LED_CURRENT} A`);
    await page.click(byId('view-isometric'));
    await settleCamera(page);
    await screenshot(page, 'urun-32-canli-buton-basili');

    await setButton(page, false);
    const again = await waitForLed(page, false);
    assert.ok(again.time > pressed.time);

    // Pause holds the circuit time; the run button continues the same run.
    await page.click(byId('sim-pause'));
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'paused');
    await page.waitForTimeout(300);
    const paused = await snapshot(page);
    await page.waitForTimeout(600);
    assert.equal((await snapshot(page)).time, paused.time, 'the circuit time stands still while the simulation is paused');
    assert.equal((await page.locator(byId('sim-run')).innerText()).trim(), 'Sürdür');
    await page.click(byId('sim-run'));
    await page.waitForFunction((time) => {
      const state = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
      return state.status === 'running' && (state.results.at(-1)?.sweep?.values.at(-1) ?? 0) > time + 0.05;
    }, paused.time);

    await page.click(byId('sim-stop'));
    await page.waitForFunction(() => !['running', 'paused'].includes(window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status));
    assert.equal(await page.getAttribute(byId('sim-status'), 'data-status'), 'stopped');
  });
});

test('computed voltages and currents are shown as labels in the 3D view on request, in Turkish number format', async () => {
  await withExample('led-buton', async (page) => {
    const labels = () => page.evaluate(() => [...document.querySelectorAll('[data-notreda-engine3d="overlay"] > *')].map((element) => element.textContent).filter((text) => /^-?[\d,.]+ [a-zµ]?[VA]$/i.test(text ?? '')));
    // The user takes a resistor that is too small: the LED gets more than its 20 mA.
    await page.click(byId('left-tab-project'));
    await page.click(byId('outline-component-R1'));
    await commitField(page, 'prop-param-resistance', String(SMALL_RESISTANCE));
    await setButton(page, true);
    await page.click(byId('sim-run'));
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 60_000 });
    assert.deepEqual(await labels(), [], 'no measurement labels unless they are asked for');

    // What the labels have to show: the values of the result, written as the 3D view writes them
    // (three significant digits, SI prefix, in the number format of the interface language).
    const written = (value, unit) => {
      if (value === 0) return `0 ${unit}`;
      const [factor, prefix] = [[1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']].find(([candidate]) => Math.abs(value) >= candidate);
      return `${Number((value / factor).toPrecision(3)).toLocaleString('tr-TR', { maximumSignificantDigits: 3, useGrouping: false })} ${prefix}${unit}`;
    };
    const result = await page.evaluate(() => {
      const state = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
      return state.results[state.results.length - 1];
    });

    // One label per net: battery plus, the strip behind the button, the LED anode, and the reference node.
    await page.click(byId('sim-show-voltages'));
    await page.waitForFunction(() => [...document.querySelectorAll('[data-notreda-engine3d="overlay"] > *')].some((element) => / V$/.test(element.textContent ?? '')));
    const voltages = await labels();
    assert.equal(voltages.length, 4, JSON.stringify(voltages));
    assert.deepEqual([...voltages].sort(), result.netVoltages.map((entry) => written(entry.values.at(-1), 'V')).sort());
    // The battery terminal under load, with a decimal comma as everywhere in the Turkish interface.
    assert.ok(voltages.includes(written(9 - HIGH_CURRENT * R_BATTERY, 'V')), JSON.stringify(voltages));
    assert.ok(voltages.includes('8,96 V') && voltages.includes('0 V'), JSON.stringify(voltages));

    await page.click(byId('sim-show-currents'));
    await page.waitForFunction(() => [...document.querySelectorAll('[data-notreda-engine3d="overlay"] > *')].some((element) => / mA$/.test(element.textContent ?? '')));
    const currents = (await labels()).filter((text) => text.endsWith('A'));
    const computed = new Set(result.pinCurrents.map((entry) => written(entry.values.at(-1), 'A')));
    for (const text of currents) assert.ok(computed.has(text), `${text} is a current of the result: ${JSON.stringify([...computed])}`);
    // The loop current enters every part on one lead and leaves it on the other.
    const loop = written(HIGH_CURRENT, 'A');
    assert.equal(loop, '21,1 mA');
    assert.ok(currents.includes(loop) && currents.includes(`-${loop}`), JSON.stringify(currents));
    await page.click(byId('view-top'));
    await page.click(byId('view-zoom-fit'));
    await page.click(byId('view-zoom-in'));
    await page.click(byId('view-zoom-in'));
    await settleCamera(page);
    // Labels are never drawn on top of each other: one that would cover another is left out until
    // the view is closer. The warning about the LED and at least one measurement are readable.
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll('[data-notreda-engine3d="overlay"] > *')]
        .filter((element) => element.textContent !== '' && getComputedStyle(element).display !== 'none')
        .map((element) => {
          const box = element.getBoundingClientRect();
          return { text: element.textContent, left: box.left, top: box.top, right: box.right, bottom: box.bottom };
        }),
    );
    assert.ok(boxes.some((box) => box.text.includes('akım sınırı aşıldı')), JSON.stringify(boxes.map((box) => box.text)));
    assert.ok(boxes.some((box) => / m?[VA]$/.test(box.text)), JSON.stringify(boxes.map((box) => box.text)));
    for (const [index, first] of boxes.entries()) {
      for (const second of boxes.slice(index + 1)) {
        const apart = first.right <= second.left + 0.5 || second.right <= first.left + 0.5 || first.bottom <= second.top + 0.5 || second.bottom <= first.top + 0.5;
        assert.ok(apart, `“${first.text}” and “${second.text}” do not cover each other`);
      }
    }
    await screenshot(page, 'urun-33-3d-olcum-etiketleri');

    // Switched off again, the labels leave the view; the choice is stored with the project.
    await page.click(byId('sim-show-voltages'));
    await page.click(byId('sim-show-currents'));
    await page.waitForFunction(() => ![...document.querySelectorAll('[data-notreda-engine3d="overlay"] > *')].some((element) => / m?[VA]$/.test(element.textContent ?? '')));
    assert.deepEqual(await labels(), []);
  });
});

test('the probes of the multimeter are taken from the selection of the 3D view', async () => {
  await withExample('led-buton', async (page) => {
    await setButton(page, true);
    await page.click(byId('sim-tab-multimeter'));
    // Nothing is selected: there is nothing to take a pin from.
    assert.equal(await page.locator(byId('sim-dmm-positive-selection')).isDisabled(), true);
    await page.click(byId('left-tab-project'));
    await page.click(byId('outline-component-R1'));
    await page.click(byId('sim-dmm-positive-selection'));
    // The second probe on the same part takes its other lead.
    await page.click(byId('sim-dmm-negative-selection'));
    assert.equal(await page.getAttribute(byId('sim-dmm-positive'), 'data-pin'), 'R1.1');
    assert.equal(await page.getAttribute(byId('sim-dmm-negative'), 'data-pin'), 'R1.2');
    await page.waitForFunction(() => document.querySelector('[data-testid="sim-dmm-display"]')?.getAttribute('data-state') === 'reading', undefined, { timeout: 30_000 });
    const reading = Number(await page.getAttribute(byId('sim-dmm-display'), 'data-value'));
    // I·R of the loop current. The estimate holds for 25 °C, the project is simulated at its ambient
    // temperature of 27 °C (0.06 % less current through the LED); the 10 MΩ input of the meter takes 0.003 %.
    assert.ok(relative(reading, LED_CURRENT * RESISTANCE) < 1e-3, `the multimeter reads ${reading} V across R1, expected ${LED_CURRENT * RESISTANCE} V`);
    assert.equal((await componentOf(page, 'R1')).parameters.resistance, RESISTANCE);
  });
});

test('a compiled program is loaded from a HEX file of the user and runs; a file that is no program is refused', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-firmware-'));
  try {
    // A program of the user: a copy of an example under another name, and a file that is not Intel HEX.
    const program = path.join(workDir, 'benim-programim.hex');
    fs.copyFileSync(path.join(root, 'examples', 'firmware', 'blink-fast.hex'), program);
    const notAProgram = path.join(workDir, 'notlar.hex');
    fs.writeFileSync(notAProgram, 'Bu bir program değil.\n');

    await withExample('arduino-blink', async (page) => {
      await page.click(byId('sim-tab-mcu'));
      const board = page.locator(`${byId('sim-mcu')} [data-board="A1"][data-emulated]`);
      assert.equal(await board.getAttribute('data-firmware'), 'blink-1hz.hex', 'the example brings its program');

      await page.setInputFiles(byId('sim-mcu-file-A1'), program);
      await page.waitForFunction(() => document.querySelector('[data-testid="sim-mcu"] [data-board="A1"]')?.getAttribute('data-firmware') === 'benim-programim.hex');
      assert.match(await page.locator(byId('sim-mcu-message')).innerText(), /Yazılım yüklendi: benim-programim\.hex \(\d+ bayt\)/);
      // The program is stored with the project, as text.
      const stored = await page.evaluate(() => {
        const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
        const board = document.components.find((component) => component.reference === 'A1').id;
        return document.extensions['@notreda/simulation'].firmware[board];
      });
      assert.equal(stored.name, 'benim-programim.hex');
      assert.equal(stored.hex, fs.readFileSync(program, 'utf8'));

      await page.setInputFiles(byId('sim-mcu-file-A1'), notAProgram);
      await page.waitForFunction(() => /Intel HEX görüntüsü değil/.test(document.querySelector('[data-testid="sim-mcu-message"]')?.textContent ?? ''));
      assert.equal(await board.getAttribute('data-firmware'), 'benim-programim.hex', 'the loaded program stays');

      // The loaded program runs: D13 is a square wave of 16 MHz / (2 · 8005) = 999.375 Hz.
      await page.click(byId('sim-tab-oscilloscope'));
      const enabled = page.locator(byId('sim-scope-ch1-enabled'));
      if ((await enabled.getAttribute('aria-checked')) !== 'true') await enabled.click();
      await page.selectOption(byId('sim-scope-ch1-component'), { label: 'A1' });
      await page.selectOption(byId('sim-scope-ch1-pin'), 'd13');
      await page.selectOption(byId('sim-analysis-type'), 'transient');
      await commitField(page, 'sim-transient-stop', '0.006');
      await commitField(page, 'sim-transient-step', '0.000002');
      await page.click(byId('sim-run'));
      await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 120_000 });
      await page.waitForSelector(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`, { timeout: 30_000 });
      const frequency = Number(await page.locator(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`).getAttribute('data-frequency'));
      const expected = 16_000_000 / (2 * 8005);
      assert.ok(relative(frequency, expected) < 5e-3, `the oscilloscope measures ${frequency} Hz, the program defines ${expected} Hz`);
    });
  } finally {
    removeDir(workDir);
  }
});
