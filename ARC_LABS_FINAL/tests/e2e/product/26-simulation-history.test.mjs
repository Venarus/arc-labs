/**
 * End-to-end: the simulation history of a project ("Geçmiş" in the diagnostics panel).
 *
 * The voltage divider example (10 kΩ over 4.7 kΩ on a 9 V battery) is saved, solved, changed to
 * 10 kΩ over 10 kΩ and solved again. Both runs are listed with their analysis, time, revision and
 * circuit; chosen together they are compared (the divider voltage rises by 1.62 V); the history
 * is exported as CSV and read back; after a restart the runs are there again, read from the
 * profile, where only summaries are stored. A transient with hundreds of points takes a few
 * kilobytes there.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { assert, byId, chooseMenu, closeApp, commitField, createUserDataDir, launchApp, openSample, removeDir, screenshot, stubDialogs, waitForModules } from '../harness.mjs';

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-history-'));
after(() => removeDir(workDir));

const BATTERY = 9;
const SOURCE_RESISTANCE = 1.7;
const divider = (upper, lower) => (BATTERY * lower) / (upper + lower + SOURCE_RESISTANCE);
const relative = (actual, expected) => Math.abs(actual - expected) / Math.abs(expected);

const historyRuns = (page) => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.history.getState().runs);
const waitForRuns = (page, count) => page.waitForFunction((expected) => window.__NOTREDA_TEST_HOOK__.stores.history.getState().runs.length === expected, count, { timeout: 120_000 });

async function ready(page) {
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
}

async function solve(page, runsAfterwards) {
  await page.click(byId('toolbar-sim-start'));
  await waitForRuns(page, runsAfterwards);
  await page.waitForFunction(() => !['running', 'paused'].includes(window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status));
}

/** Voltage of the divider node against the negative terminal of the battery, from a run record. */
function dividerVoltage(run) {
  const last = (name) => run.series.find((series) => series.kind === 'voltage' && series.label === name)?.last;
  return last('NET2') - last('NET3');
}

async function waitForFile(file) {
  for (let attempt = 0; attempt < 100 && !fs.existsSync(file); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(fs.existsSync(file), `${file} was written`);
}

test('runs are kept, compared, exported as CSV and there again after a restart', async () => {
  const userDataDir = createUserDataDir();
  const projectFile = path.join(workDir, 'gerilim-bolucu.arclabs');
  let { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    await openSample(page, 'gerilim-bolucu');
    await ready(page);
    await stubDialogs(app, { save: projectFile });
    await chooseMenu(page, 'file', 'save-as');
    await waitForFile(projectFile);
    const projectId = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().id);

    // Nothing has run yet.
    await page.click(byId('bottom-tab-history'));
    await page.waitForSelector(byId('history-empty'));
    assert.match(await page.locator(byId('history-empty')).innerText(), /henüz kayıtlı simülasyon yok/);

    // First run: 10 kΩ over 4.7 kΩ.
    await solve(page, 1);
    await page.click(byId('bottom-tab-history'));
    await page.waitForSelector(`${byId('history-row')}[data-number="1"]`);
    let runs = await historyRuns(page);
    assert.equal(runs[0].analysis, 'dc-operating-point');
    assert.equal(runs[0].status, 'completed');
    assert.ok(relative(dividerVoltage(runs[0]), divider(10_000, 4_700)) < 1e-4, `${dividerVoltage(runs[0])} V`);
    const firstRow = page.locator(`${byId('history-row')}[data-number="1"]`);
    assert.match(await firstRow.innerText(), /DC çalışma noktası/);
    assert.match(await firstRow.innerText(), /Tamamlandı/);
    assert.match(await firstRow.innerText(), /NET2/);
    assert.equal(await firstRow.locator('td[data-current]').getAttribute('data-current'), 'true');

    // The circuit changes: the first run is no longer a run of the circuit on the bench.
    await page.click(byId('left-tab-project'));
    await page.click(byId('outline-component-R2'));
    await commitField(page, 'prop-param-resistance', '10k');
    await page.waitForFunction(() => document.querySelector('[data-testid="history-row"][data-number="1"] td[data-current]')?.getAttribute('data-current') === 'false');

    await solve(page, 2);
    await page.click(byId('bottom-tab-history'));
    runs = await historyRuns(page);
    assert.ok(relative(dividerVoltage(runs[1]), divider(10_000, 10_000)) < 1e-4, `${dividerVoltage(runs[1])} V`);
    assert.notEqual(runs[0].circuit, runs[1].circuit);
    assert.ok(runs[1].revision > runs[0].revision, 'the revision of the document grew with the edit');
    assert.equal(await page.locator(byId('history-row')).count(), 2);
    // Newest first.
    assert.deepEqual(await page.locator(byId('history-row')).evaluateAll((rows) => rows.map((row) => row.dataset.number)), ['2', '1']);

    // Comparison of the two runs.
    assert.equal(await page.locator(byId('history-compare')).count(), 0);
    await page.check(byId('history-select-1'));
    await page.check(byId('history-select-2'));
    const comparison = page.locator(byId('history-compare'));
    await comparison.waitFor();
    assert.equal(await comparison.getAttribute('data-same-circuit'), 'false');
    assert.equal(await comparison.getAttribute('data-same-analysis'), 'true');
    assert.match(await comparison.innerText(), /Karşılaştırma: #1 → #2/);
    assert.match(await comparison.innerText(), /Devre değişmiş/);
    const node = comparison.locator(`${byId('history-compare-row')}[data-label="NET2"]`);
    assert.equal(await node.getAttribute('data-changed'), 'true');
    const cells = await node.locator('td').allInnerTexts();
    assert.equal(cells[0], 'NET2');
    // "+1,6… V" and a relative change of about +56 %.
    const before = runs[0].series.find((series) => series.label === 'NET2').last;
    const afterValue = runs[1].series.find((series) => series.label === 'NET2').last;
    assert.match(cells[3], /^\+\d/);
    assert.match(cells[4], new RegExp(`^\\+${(((afterValue - before) / Math.abs(before)) * 100).toFixed(1).replace('.', ',')} %$`));
    await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.setState({ bottomPanelHeight: 500 }));
    await screenshot(page, 'urun-60-simulasyon-gecmisi');

    // CSV export: one row per series of every run, with the values of the summaries.
    const csvFile = path.join(workDir, 'gecmis.csv');
    await stubDialogs(app, { save: csvFile });
    await page.click(byId('history-export'));
    await waitForFile(csvFile);
    const lines = fs.readFileSync(csvFile, 'utf8').trimEnd().split('\r\n');
    assert.equal(lines[0], 'run,recorded_at,analysis,status,revision,circuit,project_saved_at,kind,name,unit,first,last,min,max,mean,points');
    assert.equal(lines.length, 1 + runs[0].series.length + runs[1].series.length);
    const rows = lines.slice(1).map((line) => line.split(','));
    for (const [index, run] of runs.entries()) {
      const row = rows.find((cells) => cells[0] === run.id && cells[7] === 'voltage' && cells[8] === 'NET2');
      assert.ok(row, `run ${index + 1} has a NET2 row`);
      assert.equal(row[2], 'dc-operating-point');
      assert.equal(Number(row[11]), run.series.find((series) => series.label === 'NET2').last);
      assert.equal(row[15], '1');
    }

    // Saved and closed; the history is in the profile, not in the project file.
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getState().dirty === false);
    assert.ok(!fs.readFileSync(projectFile, 'utf8').includes(runs[0].id), 'the project file carries no simulation history');
    const historyFile = path.join(userDataDir, 'simulation-history', `history-${projectId}.json`);
    await waitForFile(historyFile);
    assert.deepEqual(consoleErrors, []);
    await closeApp(app);

    ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
    await waitForModules(page);
    await stubDialogs(app, { open: projectFile });
    await page.keyboard.press('Control+o');
    await page.waitForSelector(byId('workspace'));
    await waitForRuns(page, 2);
    await page.click(byId('bottom-tab-history'));
    await page.waitForSelector(`${byId('history-row')}[data-number="2"]`);
    assert.deepEqual(await historyRuns(page), runs);
    // The circuit that was saved is the circuit of the second run.
    assert.equal(await page.locator(`${byId('history-row')}[data-number="2"] td[data-current]`).getAttribute('data-current'), 'true');
    assert.equal(await page.locator(`${byId('history-row')}[data-number="1"] td[data-current]`).getAttribute('data-current'), 'false');

    // Clearing asks first, then removes the file.
    await page.click(byId('history-clear'));
    await page.click(byId('history-clear-confirm'));
    await page.waitForSelector(byId('history-empty'));
    for (let attempt = 0; attempt < 50 && fs.existsSync(historyFile); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(fs.existsSync(historyFile), false);
    assert.deepEqual(consoleErrors, []);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
});

test('a transient with hundreds of points is kept as a summary of a few kilobytes', async () => {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    await openSample(page, 'rc-sarj');
    await ready(page);
    const projectId = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().id);
    await solve(page, 1);
    const [run] = await historyRuns(page);
    assert.equal(run.analysis, 'transient');
    assert.equal(run.status, 'completed');
    assert.equal(run.sweep.quantity, 'time');
    assert.ok(run.sweep.points > 400, `${run.sweep.points} time points`);
    assert.ok(Math.abs(run.sweep.to - 5) < 1e-9, `the run ended at ${run.sweep.to} s`);
    const points = await page.evaluate(() => {
      const state = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
      return state.results.at(-1).netVoltages.reduce((sum, entry) => sum + entry.values.length, 0);
    });
    assert.ok(points > 1000, `the result holds ${points} voltage values`);
    // Every series is summarised: the capacitor charges, so its maximum is its last value.
    const charged = run.series.filter((series) => series.kind === 'voltage' && series.points === run.sweep.points && series.max - series.min > 1);
    assert.ok(charged.length > 0);
    for (const series of charged) assert.ok(series.min <= series.mean && series.mean <= series.max);

    const historyFile = path.join(userDataDir, 'simulation-history', `history-${projectId}.json`);
    await waitForFile(historyFile);
    const stored = fs.readFileSync(historyFile, 'utf8');
    assert.ok(stored.length < 8_000, `${stored.length} bytes for a run with ${points} values`);
    assert.ok(!stored.includes('"values"'), 'no waveform is stored');
    assert.equal(JSON.parse(stored).runs.length, 1);

    // The palette opens the history.
    await page.keyboard.press('Control+k');
    await page.waitForSelector(byId('command-palette'));
    await page.keyboard.type('simülasyon geçmişi');
    await page.waitForFunction(() => document.querySelector('[data-testid="command-palette-list"] [role="option"]')?.dataset.command === 'simulation.history');
    await page.keyboard.press('Enter');
    await page.waitForSelector(byId('history-panel'));
    assert.match(await page.locator(`${byId('history-row')}[data-number="1"]`).innerText(), /Geçici durum/);
    assert.deepEqual(consoleErrors, []);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
});
