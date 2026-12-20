/**
 * End-to-end: a project saved with an earlier version in the application of today, and the reset
 * button of an emulated board.
 *
 * A project file carries the definitions of its components as they were when it was saved, and
 * the application prefers them over the library. `tests/fixtures/projects-0.10.0` holds the
 * example projects exactly as version 0.10.0 built them: in those files the push button has no
 * control on its 3D model and the reset button of the Arduino cannot be pressed.
 *
 *  - Such a file is opened with the definitions of the library where that cannot change the
 *    circuit, and the user is told so. This also holds when the file is opened before the library
 *    is there (a file passed on the command line).
 *  - The push button of the old project can then be pressed on its model.
 *  - The reset button of the Arduino Uno holds the program of the board while the mouse button is
 *    held on it, in a running simulation, and lets the program start from its first instruction
 *    when it is let go. The LED on D13 shows it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  assert,
  byId,
  chooseMenu,
  closeApp,
  componentOf,
  createProject,
  createUserDataDir,
  launchApp,
  removeDir,
  root,
  screenshot,
  settleCamera,
  stubDialogs,
  waitForModules,
} from '../harness.mjs';

const fixtures = path.join(root, 'tests', 'fixtures', 'projects-0.10.0');

/** A copy of a project of version 0.10.0 in the data folder of the test: the fixture is never opened itself. */
function copyOf(userDataDir, name) {
  const file = path.join(userDataDir, name);
  fs.copyFileSync(path.join(fixtures, name), file);
  return file;
}

const documentOf = (page) => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());
const messagesOf = (page) => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.diagnostics.getState().entries.map((entry) => ({ severity: entry.severity, text: entry.text })));
const errorsOf = async (page) => (await messagesOf(page)).filter((entry) => entry.severity === 'error').map((entry) => entry.text);
/** Controls the snapshot of a definition in the open project declares for the 3D view. */
const controlsOf = (page, definitionId) =>
  page.evaluate((id) => {
    const definition = window.__NOTREDA_TEST_HOOK__.session.getDocument().definitions.find((candidate) => candidate.id === id);
    return (definition?.extensions?.['@notreda/engine3d']?.controls ?? []).map((control) => `${control.node}:${control.property}:${control.action}`);
  }, definitionId);
const partPage = async (page, reference, node) => {
  const component = await componentOf(page, reference);
  const point = await page.evaluate(([id, name]) => window.__NOTREDA_ENGINE_PROBE__.partPage(id, name), [component.id, node]);
  assert.ok(point && point.visible, `${reference} ${node} is on screen`);
  return point;
};
const partState = async (page, reference, node) => {
  const component = await componentOf(page, reference);
  return page.evaluate(([id, name]) => window.__NOTREDA_ENGINE_PROBE__.partState(id, name), [component.id, node]);
};
const parameterOf = async (page, reference, parameter) => (await componentOf(page, reference)).parameters[parameter];

test('a project of version 0.10.0 passed on the command line gets the definitions of today: its button is pressed on the model', async () => {
  const userDataDir = createUserDataDir();
  const file = copyOf(userDataDir, 'led-buton.arclabs');
  const before = fs.readFileSync(file);
  // What the file says about its button: a part that moves with a parameter, but no control.
  const saved = JSON.parse(before.toString('utf8'));
  assert.equal(saved.definitions.find((definition) => definition.id === 'button-tactile-6mm').extensions['@notreda/engine3d'].controls, undefined);

  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 }, args: [file], screen: 'workspace' });
  try {
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    // The file may have been read before the library was there: the snapshots follow as soon as it is.
    await page.waitForFunction(() => {
      const definition = window.__NOTREDA_TEST_HOOK__.session.getDocument()?.definitions?.find((candidate) => candidate.id === 'button-tactile-6mm');
      return (definition?.extensions?.['@notreda/engine3d']?.controls ?? []).length === 1;
    });
    assert.deepEqual(await controlsOf(page, 'button-tactile-6mm'), ['PART__cap:pressed:momentary']);

    // The user is told what was done, in Turkish, once; nothing is reported as kept back.
    const notes = (await messagesOf(page)).filter((entry) => /güncel hâline yenilendi/.test(entry.text));
    assert.equal(notes.length, 1, JSON.stringify(await messagesOf(page)));
    assert.equal(notes[0].severity, 'info');
    assert.match(notes[0].text, /Anlık Basmalı Buton/);
    assert.match(notes[0].text, /Standart LED/);
    assert.match(notes[0].text, /Bağlantılar, değerler ve yerleşim değişmedi/);
    assert.equal((await messagesOf(page)).filter((entry) => /eski tanımlarıyla açıldı/.test(entry.text)).length, 0);

    // The circuit is the one of the file: same components, same connections, same board; nothing to save.
    const document = await documentOf(page);
    assert.deepEqual(document.components.map((component) => [component.id, component.reference, component.definitionId]), saved.components.map((component) => [component.id, component.reference, component.definitionId]));
    assert.deepEqual(document.nets, saved.nets);
    assert.deepEqual(document.wires, saved.wires);
    assert.deepEqual(document.pcb, saved.pcb);
    assert.deepEqual(document.schematic, saved.schematic);
    assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'saved', 'opening the project did not make it unsaved');
    assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getState().dirty), false);
    assert.ok(before.equals(fs.readFileSync(file)), 'the file on disk is untouched');

    // The button of the old project is operated on its model.
    await page.click(byId('view-top'));
    await settleCamera(page);
    assert.equal(await parameterOf(page, 'SW1', 'pressed'), false);
    const cap = await partPage(page, 'SW1', 'PART__cap');
    await page.mouse.move(cap.x, cap.y, { steps: 4 });
    await page.waitForFunction(() => /basmak için/.test(window.__NOTREDA_ENGINE_PROBE__.hoverLabel() ?? ''));
    await page.mouse.down();
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'SW1').parameters.pressed === true);
    const down = await partState(page, 'SW1', 'PART__cap');
    assert.ok(Math.hypot(down.offset.x, down.offset.y, down.offset.z) > 0.1, 'the cap is down');
    await page.mouse.up();
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'SW1').parameters.pressed === false);

    assert.deepEqual(await errorsOf(page), []);
    assert.deepEqual(consoleErrors, []);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
});

test('the reset button of the Arduino holds the program while it is pressed and starts it again when it is let go', async () => {
  const userDataDir = createUserDataDir();
  const file = copyOf(userDataDir, 'arduino-blink.arclabs');
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    // The library is complete before the file is opened: the snapshots are refreshed while it is read.
    await createProject(page, 'Boş');
    await waitForModules(page);
    await stubDialogs(app, { open: file });
    await chooseMenu(page, 'file', 'open');
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === 'Arduino ile Yanıp Sönen LED', undefined, { timeout: 30_000 });
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    assert.deepEqual(await controlsOf(page, 'board-arduino-uno-r3'), ['PART__button_reset:resetPressed:momentary']);
    const notes = (await messagesOf(page)).filter((entry) => /güncel hâline yenilendi/.test(entry.text));
    assert.equal(notes.length, 1);
    assert.match(notes[0].text, /Arduino Uno R3/);
    // The parameter the definition gained starts released.
    assert.equal(await parameterOf(page, 'A1', 'resetPressed'), false);
    assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getState().dirty), false);

    // Every state the running simulation reports: time, brightness of the LED, the board in reset or not.
    await page.evaluate(() => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const document = hook.session.getDocument();
      const led = document.components.find((component) => component.reference === 'D1').id;
      const board = document.components.find((component) => component.reference === 'A1').id;
      window.__samples = [];
      hook.stores.simulation.subscribe(() => {
        const state = hook.stores.simulation.getState();
        const result = state.results[state.results.length - 1];
        if (!result || !state.live) return;
        const time = result.sweep?.values[0];
        const brightness = result.componentStates?.find((entry) => entry.componentId === led)?.quantities.brightness;
        const inReset = result.componentStates?.find((entry) => entry.componentId === board)?.quantities.inReset;
        const last = window.__samples.at(-1);
        if (typeof time === 'number' && typeof brightness === 'number' && (!last || last[0] !== time)) window.__samples.push([time, brightness, inReset === true]);
      });
    });

    await page.click(byId('view-top'));
    await settleCamera(page);
    const button = await partPage(page, 'A1', 'PART__button_reset');
    await page.mouse.move(button.x, button.y, { steps: 4 });
    await page.waitForFunction(() => /Sıfırlama düğmesi/.test(window.__NOTREDA_ENGINE_PROBE__.hoverLabel() ?? ''));
    assert.match(await page.evaluate(() => window.__NOTREDA_ENGINE_PROBE__.hoverLabel()), /basmak için tıklayıp tutun/);

    // The program of the file (blink-1hz) sets D13 HIGH at its start and toggles it every 0.4997 s.
    const half = 7_995_170 / 16_000_000;
    const margin = 0.02;
    await page.click(byId('toolbar-sim-start'));
    await page.waitForFunction(() => (window.__samples.at(-1)?.[0] ?? 0) > 0.25, undefined, { timeout: 120_000 });
    // What the run reported during the first half period, read from the record: the check does not
    // depend on how long the test itself takes to look (the computer may be busy with other work).
    const firstHalf = await page.evaluate(([from, to]) => window.__samples.filter(([time]) => time > from && time < to), [0.05, half - margin]);
    assert.ok(firstHalf.length >= 1, 'the run reported states during the first half period');
    for (const [time, brightness, inReset] of firstHalf) {
      assert.ok(brightness > 0.5 && inReset === false, `the program runs and the LED is lit at t = ${time.toFixed(4)} s (brightness ${brightness}, in reset ${inReset})`);
    }

    // Held: the board is in reset, the pin is an input, the LED is dark - for longer than a whole
    // period of the program (2 × 0.4997 s), so whatever the phase was when the button went down, a
    // program that kept running would have lit the LED for half of that time.
    await page.mouse.move(button.x, button.y, { steps: 2 });
    await page.mouse.down();
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'A1').parameters.resetPressed === true);
    await page.waitForFunction(() => window.__samples.at(-1)?.[2] === true, undefined, { timeout: 30_000 });
    const pressedState = await partState(page, 'A1', 'PART__button_reset');
    assert.ok(Math.hypot(pressedState.offset.x, pressedState.offset.y, pressedState.offset.z) > 0.1, 'the button of the model is down');
    const heldFrom = await page.evaluate(() => window.__samples.find((sample) => sample[2] === true)[0]);
    await page.waitForFunction((until) => (window.__samples.at(-1)?.[0] ?? 0) > until, heldFrom + 2 * half + 0.1, { timeout: 120_000 });
    await screenshot(page, 'urun-47-arduino-sifirlama-dugmesi');
    const heldSamples = await page.evaluate(() => {
      const first = window.__samples.findIndex((sample) => sample[2] === true);
      return window.__samples.slice(first);
    });
    assert.ok(heldSamples.length >= 8, `${heldSamples.length} states while the button is held`);
    assert.ok(heldSamples.at(-1)[0] - heldSamples[0][0] > 2 * half, 'the hold covers a whole period of the program');
    for (const [time, brightness, inReset] of heldSamples) {
      assert.equal(inReset, true, `in reset at t = ${time.toFixed(4)} s`);
      assert.ok(brightness < 1e-3, `LED dark at t = ${time.toFixed(4)} s (brightness ${brightness})`);
    }
    // The simulation was not started again for this: it is the same run, still live.
    assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().live), true);

    // Let go: the program starts with its first instruction, so the LED is lit for half a period
    // from the release and dark for the next half - whatever the phase was before.
    await page.mouse.up();
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'A1').parameters.resetPressed === false);
    await page.waitForFunction(() => window.__samples.at(-1)?.[2] === false, undefined, { timeout: 30_000 });
    const released = await page.evaluate(() => {
      const lastHeld = window.__samples.findLastIndex((sample) => sample[2] === true);
      return { lastHeld: window.__samples[lastHeld][0], first: window.__samples[lastHeld + 1][0] };
    });
    await page.waitForFunction((until) => (window.__samples.at(-1)?.[0] ?? 0) > until, released.first + 2 * half, { timeout: 120_000 });
    const upState = await partState(page, 'A1', 'PART__button_reset');
    assert.ok(Math.hypot(upState.offset.x, upState.offset.y, upState.offset.z) < 0.01, 'the button of the model is up again');
    await page.click(byId('toolbar-sim-stop'));
    await page.waitForFunction(() => !['running', 'paused'].includes(window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status));

    const samples = await page.evaluate(() => window.__samples);
    const windows = [
      { from: released.first + margin, to: released.lastHeld + half - margin, lit: true },
      { from: released.first + half + margin, to: released.lastHeld + 2 * half - margin, lit: false },
    ];
    for (const window of windows) {
      const inside = samples.filter(([time]) => time > window.from && time < window.to);
      assert.ok(inside.length >= 2, `${inside.length} reported states between ${window.from.toFixed(2)} s and ${window.to.toFixed(2)} s`);
      for (const [time, brightness, inReset] of inside) {
        assert.equal(brightness > 0.5, window.lit, `LED ${window.lit ? 'lit' : 'dark'} at t = ${time.toFixed(4)} s, ${(time - released.first).toFixed(4)} s after the release (brightness ${brightness})`);
        assert.equal(inReset, false);
      }
    }
    // One run from the first state to the last: the circuit time never went back.
    assert.ok(samples.every(([time], index) => index === 0 || time > samples[index - 1][0]), 'the circuit time only grows');

    assert.deepEqual(await errorsOf(page), []);
    assert.deepEqual(consoleErrors, []);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
});
