/**
 * End-to-end: the serial port of an emulated board, and simulated data saved as files.
 *
 * Part 1 — the example "arduino-blink" gets the example program "serial-echo". In a live
 * simulation the Serial Port tab shows the greeting of the program; a line the user types comes
 * back in capitals; the bit rate of the monitor is checked against the rate the program set
 * (UBRR0 = 103 at 16 MHz: 9615 bit/s); the log is saved through the save dialog.
 * Part 2 — the program "blink-fast" with the oscilloscope on D13 (the program toggles D13 every
 * 8005 CPU cycles): the captured window and the plotted series are saved as CSV and read back.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, commitField, createUserDataDir, launchApp, openSample, removeDir, screenshot, stubDialogs, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-serial-'));

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
  await openSample(page, 'arduino-blink');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
  removeDir(workDir);
});

const serialState = () =>
  page.locator(byId('sim-serial')).evaluate((element) => ({
    received: Number(element.dataset.received),
    sent: Number(element.dataset.sent),
    lost: Number(element.dataset.lost),
    live: element.dataset.live,
    verdict: element.dataset.verdict,
  }));

const outputContains = (text, timeout = 30_000) =>
  page.waitForFunction((expected) => (document.querySelector('[data-testid="sim-serial-output"]')?.textContent ?? '').includes(expected), text, { timeout });

const loadExample = async (programId) => {
  await page.click(byId('sim-tab-mcu'));
  await page.selectOption(byId('sim-mcu-example-A1'), programId);
  await page.waitForFunction((expected) => document.querySelector('[data-testid="sim-mcu"] [data-board="A1"]')?.getAttribute('data-firmware') === expected, `${programId}.hex`);
};

test('the serial port shows what the board writes and sends what the user types', async () => {
  await loadExample('serial-echo');
  await page.click(byId('sim-tab-serial'));
  await page.waitForSelector(byId('sim-serial'));
  assert.equal(await page.locator(byId('sim-serial-send')).isDisabled(), true, 'nothing can be sent before a live simulation runs');
  assert.equal(await page.locator(byId('sim-serial-input')).isDisabled(), true);

  await page.selectOption(byId('sim-analysis-type'), 'interactive');
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-serial"]')?.dataset.live === 'true', undefined, { timeout: 60_000 });
  await outputContains('Yankı hazır. Yazılan geri gelir (a-z -> A-Z).');

  // The program set 9615 bit/s (8N1); the monitor's 9600 matches it (+0.16 %).
  assert.match(await page.locator(byId('sim-serial-firmware-rate')).innerText(), /9[.,]?615 bit\/s · 8N1/);
  assert.equal((await serialState()).verdict, 'match');

  await page.fill(byId('sim-serial-input'), 'merhaba arc labs');
  await page.press(byId('sim-serial-input'), 'Enter');
  await outputContains('MERHABA ARC LABS');
  assert.equal(await page.locator(byId('sim-serial-input')).inputValue(), '', 'the line is cleared after it was sent');
  // "merhaba arc labs" and the line feed of the default line ending.
  assert.equal((await serialState()).sent, 17);
  assert.equal((await serialState()).lost, 0);
  const lines = await page.locator(`${byId('sim-serial-output')} .nl-sim-serial__line`).evaluateAll((elements) => elements.map((element) => [element.dataset.kind, element.textContent]));
  assert.deepEqual(lines.slice(-2), [
    ['tx', '→ merhaba arc labs'],
    ['rx', 'MERHABA ARC LABS'],
  ]);

  // A monitor at 115200 bit/s would not understand the board.
  await page.selectOption(byId('sim-serial-baud'), '115200');
  await page.waitForFunction(() => document.querySelector('[data-testid="sim-serial"]')?.dataset.verdict === 'mismatch');
  await screenshot(page, 'urun-30-seri-port');
  await page.selectOption(byId('sim-serial-baud'), '9600');

  // The hexadecimal view shows the same bytes.
  await page.selectOption(byId('sim-serial-view'), 'hex');
  await page.waitForFunction(() => (document.querySelector('[data-testid="sim-serial-output"]')?.textContent ?? '').includes('4D 45 52 48 41 42 41'));
  await page.selectOption(byId('sim-serial-view'), 'text');

  // The log is saved through the save dialog of the application.
  const logFile = path.join(workDir, 'seri-port.txt');
  await stubDialogs(app, { save: logFile });
  await page.click(byId('sim-serial-save'));
  await page.waitForFunction(() => /Kaydedildi/.test(document.querySelector('[data-testid="sim-serial-message"]')?.textContent ?? ''));
  const saved = fs.readFileSync(logFile, 'utf8');
  assert.match(saved, /^\d+\.\d{6}\tRX\tYankı hazır\. Yazılan geri gelir \(a-z -> A-Z\)\.$/m);
  assert.match(saved, /^\d+\.\d{6}\tTX\tmerhaba arc labs$/m);
  assert.match(saved, /^\d+\.\d{6}\tRX\tMERHABA ARC LABS$/m);

  await page.click(byId('sim-stop'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'stopped', undefined, { timeout: 30_000 });
  assert.equal((await serialState()).live, 'false');
  assert.equal(await page.locator(byId('sim-serial-send')).isDisabled(), true);
  assert.deepEqual(consoleErrors, []);
});

test('the oscilloscope capture and the plotted series are saved as CSV', async () => {
  await loadExample('blink-fast');
  await page.click(byId('sim-tab-oscilloscope'));
  const enabled = page.locator(byId('sim-scope-ch1-enabled'));
  if ((await enabled.getAttribute('aria-checked')) !== 'true') await enabled.click();
  await page.selectOption(byId('sim-scope-ch1-component'), { label: 'A1' });
  await page.selectOption(byId('sim-scope-ch1-pin'), 'd13');
  await page.selectOption(byId('sim-analysis-type'), 'transient');
  await commitField(page, 'sim-transient-stop', '0.004');
  await commitField(page, 'sim-transient-step', '0.000002');
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'completed', undefined, { timeout: 120_000 });
  await page.waitForSelector(`${byId('sim-scope-measurements')} tbody tr[data-channel="1"]`, { timeout: 30_000 });

  const scopeFile = path.join(workDir, 'osiloskop.csv');
  await stubDialogs(app, { save: scopeFile });
  await page.click(byId('sim-scope-export'));
  await page.waitForSelector(byId('sim-scope-export-message'));
  const [header, ...rows] = fs.readFileSync(scopeFile, 'utf8').trimEnd().split('\r\n');
  assert.equal(header, 't (s),CH1 A1.d13 (V)');
  const samples = rows.map((row) => row.split(',').map(Number));
  assert.ok(samples.length >= 500, `${samples.length} samples`);
  assert.ok(samples.every(([time, volts]) => Number.isFinite(time) && Number.isFinite(volts)));
  // The rising edges of the saved samples give the period the program defines: 2 · 8005 / 16 MHz.
  const rising = [];
  for (let index = 1; index < samples.length; index += 1) {
    const [t0, v0] = samples[index - 1];
    const [t1, v1] = samples[index];
    if (v0 < 2.5 && v1 >= 2.5) rising.push(t0 + ((2.5 - v0) / (v1 - v0)) * (t1 - t0));
  }
  assert.ok(rising.length >= 3, `${rising.length} rising edges`);
  const period = (rising[rising.length - 1] - rising[0]) / (rising.length - 1);
  const expected = (2 * 8005) / 16_000_000;
  assert.ok(Math.abs(period - expected) / expected < 0.01, `period ${period} s from the CSV, ${expected} s from the program`);

  await page.click(byId('sim-tab-plot'));
  await page.waitForSelector(byId('sim-plot-panel'));
  const points = Number(await page.locator(byId('sim-plot-panel')).getAttribute('data-points'));
  const plotFile = path.join(workDir, 'grafik.csv');
  await stubDialogs(app, { save: plotFile });
  await page.click(byId('sim-plot-export'));
  await page.waitForSelector(byId('sim-plot-export-message'));
  const plotted = fs.readFileSync(plotFile, 'utf8').trimEnd().split('\r\n');
  assert.match(plotted[0], /^time \(s\),V\(.+\) \(V\)/);
  assert.equal(plotted.length - 1, points, 'one row per computed time point');
  assert.deepEqual(consoleErrors, []);
});
