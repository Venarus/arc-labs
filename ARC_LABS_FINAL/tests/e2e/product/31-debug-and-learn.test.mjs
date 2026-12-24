/**
 * End-to-end: understanding a program and learning with the application.
 *
 *  - the debugger stops a running program at a line, shows its variables and goes on step by step; the serial
 *    plotter draws what the program prints; the size of the program on the real board is estimated;
 *  - the time line pauses the circuit and goes back to earlier moments;
 *  - a lesson checks by itself that the circuit ran, the measured value and the change; its stars are kept;
 *  - a puzzle is solved with one part, and homework goes from the teacher to the learner and back with points.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createUserDataDir, launchApp, openSample, removeDir, stubDialogs, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

const benchReady = async () => {
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
};
const tool = async (id) => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId(`tool-entry-${id}`));
  await page.waitForSelector(byId(`card-${id}`));
};
const attribute = (id, name) => page.locator(byId(id)).getAttribute(name);
const learning = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.learning);

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 860 }, view: 'simple' }));
  await openSample(page, 'park-sensoru');
  await benchReady();
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('The debugger stops at a line, shows variables and steps', { timeout: 120_000 }, async () => {
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  assert.ok(Number(await attribute('sim-code-memory', 'data-flash')) > 2000, 'the size of the program is estimated');
  await page.click(byId('toolbar-sim-start'));
  await page.click(byId('sim-code-aside-debug'));
  await page.waitForSelector(byId('debug-value-uzaklik'));
  const line = await page.evaluate(() => document.querySelector('[data-testid="sim-code-editor"]').value.split('\n').findIndex((text) => text.includes('int uzaklik = olc()')) + 1);
  await page.click(`.nl-code__number[data-line="${line}"]`);
  await page.waitForSelector(`${byId('sim-debug')}[data-halted="true"][data-line="${line}"]`);
  await page.click(byId('debug-over'));
  await page.waitForSelector(`${byId('sim-debug')}[data-halted="true"][data-line="${line + 1}"]`);
  assert.equal((await page.locator(`${byId('debug-value-uzaklik')} td`).first().textContent())?.trim(), '50');
  await page.click(byId('debug-draw-uzaklik'));
  await page.waitForSelector(byId('debug-graph'));
  await page.click(byId('debug-clear'));
  await page.click(byId('debug-continue'));
  await page.waitForSelector(`${byId('sim-debug')}[data-halted="false"]`);
});

test('The serial plotter draws what the program prints', { timeout: 60_000 }, async () => {
  await page.click(byId('sim-code-aside-serial'));
  await page.click(byId('sim-serial-plot-toggle'));
  await page.waitForFunction((id) => Number(document.querySelector(id)?.getAttribute('data-points')) >= 3, byId('sim-serial-plot'));
  assert.equal(await attribute('sim-serial-plot', 'data-tracks'), '1');
  await page.click(byId('sim-serial-plot-toggle'));
});

test('The time line goes back to earlier moments', { timeout: 60_000 }, async () => {
  await page.click(byId('tab-design3d'));
  await page.click(byId('timeline-open'));
  await page.waitForSelector(byId('timeline'));
  const newest = Number(await attribute('timeline', 'data-time'));
  await page.click(byId('timeline-before'));
  await page.click(byId('timeline-before'));
  const earlier = Number(await attribute('timeline', 'data-time'));
  assert.ok(earlier < newest, `${earlier} < ${newest}`);
  const shown = await page.evaluate(() => {
    const { results } = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
    return results.length;
  });
  assert.ok(shown >= 1);
  await page.click(byId('timeline-go'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'running');
  await page.click(byId('toolbar-sim-stop'));
});

test('A lesson checks the run, the measured value and the change by itself', { timeout: 120_000 }, async () => {
  await tool('lessons');
  await page.click(byId('lesson-resume'));
  await page.waitForSelector(`${byId('lesson')}[data-circuit="ohm-kanunu"]`);
  await page.click(byId('lesson-run'));
  await page.waitForSelector(`${byId('lesson-task-0')}[data-done]`);
  await page.fill(byId('lesson-answer'), '1');
  await page.click(byId('lesson-check'));
  await page.waitForSelector(byId('lesson-wrong'));
  await page.fill(byId('lesson-answer'), '8,98 mA');
  await page.click(byId('lesson-check'));
  await page.waitForSelector(`${byId('lesson-task-1')}[data-done]`);
  await page.evaluate(() => {
    const { session } = window.__NOTREDA_TEST_HOOK__;
    const resistor = session.getDocument().components.find((entry) => entry.reference === 'R1');
    session.dispatch({ type: 'component/set-parameter', componentId: resistor.id, parameterId: 'resistance', value: 2200 });
  });
  await page.click(byId('toolbar-sim-start'));
  await page.waitForSelector(`${byId('lesson-task-2')}[data-done]`);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.learning.lessons['ohm-kanunu'] === 3);
  await page.click(byId('lesson-next'));
  await page.waitForSelector(`${byId('lesson')}[data-circuit="direncte-guc"]`);
  await page.click(byId('lesson-previous'));
  await page.waitForSelector(`${byId('lesson')}[data-circuit="ohm-kanunu"]`);
});

test('A puzzle is unsolved as given and solved with the missing part', { timeout: 120_000 }, async () => {
  await tool('puzzles');
  await page.click(byId('puzzle-gerilimi-bol'));
  await page.waitForSelector(byId('puzzle'));
  await page.click(byId('puzzle-check'));
  await page.waitForFunction((id) => document.querySelector(id)?.getAttribute('data-met') === '0', byId('goals'));
  await page.evaluate(() => {
    const { session } = window.__NOTREDA_TEST_HOOK__;
    const project = session.getDocument();
    const by = (reference) => project.components.find((entry) => entry.reference === reference);
    const part = { ...by('R1'), id: 'yeni-direnc', reference: 'R9', parameters: { ...by('R1').parameters, resistance: 4700 }, transform: { ...by('R1').transform, position: { x: 90, y: 0, z: 60 } } };
    session.dispatch({ type: 'component/add', component: part });
    session.dispatch({ type: 'connectivity/connect', from: { componentId: by('R1').id, pinId: '2' }, to: { componentId: 'yeni-direnc', pinId: '1' } });
    session.dispatch({ type: 'connectivity/connect', from: { componentId: by('BT1').id, pinId: 'neg' }, to: { componentId: 'yeni-direnc', pinId: '2' } });
  });
  await page.click(byId('puzzle-check'));
  await page.waitForSelector(byId('puzzle-solved'));
  assert.equal((await learning()).puzzles['gerilimi-bol'], 3);
});

test('Homework goes to the learner and back, and the points are computed anew', { timeout: 120_000 }, async () => {
  const homework = path.join(userDataDir, 'odev.arcodev');
  const handedIn = path.join(userDataDir, 'teslim.arcteslim');
  await tool('homework');
  await page.click(byId('homework-tab-teacher'));
  await page.fill(byId('teacher-title'), 'Gerilim bölücü ödevi');
  await page.click(byId('teacher-take'));
  await page.waitForFunction((id) => Number(document.querySelector(id)?.getAttribute('data-goals')) >= 3, byId('teacher'));
  await stubDialogs(app, { save: homework });
  await page.click(byId('teacher-save'));
  await page.waitForFunction(() => /odev\.arcodev/.test(document.querySelector('[data-testid="teacher"]')?.textContent ?? ''));
  assert.equal(JSON.parse(readFileSync(homework, 'utf8')).format, 'arc-labs-odev');

  await page.click(byId('homework-tab-student'));
  await page.setInputFiles(byId('homework-open'), homework);
  // The circuit of the puzzle was changed: the application asks before it opens another one.
  const discard = page.locator(byId('unsaved-discard'));
  await Promise.race([discard.waitFor(), page.waitForSelector(byId('homework'))]);
  if (await discard.count()) await discard.click();
  await page.waitForSelector(byId('homework'));
  await page.click(byId('homework-check'));
  await page.waitForSelector(`${byId('homework')}[data-points="100"]`);
  await page.fill(byId('homework-name'), 'Ayşe Yılmaz');
  await stubDialogs(app, { save: handedIn });
  await page.click(byId('homework-hand-in'));
  await page.waitForFunction(() => /teslim\.arcteslim/.test(document.querySelector('[data-testid="homework"]')?.textContent ?? ''));

  // A second learner took a part out and wrote better points into nothing: the file has none.
  const work = JSON.parse(readFileSync(handedIn, 'utf8'));
  const worse = path.join(userDataDir, 'eksik.arcteslim');
  work.student = '=Veli';
  work.project.wires = [];
  work.project.nets = [];
  writeFileSync(worse, JSON.stringify(work));
  await page.click(byId('homework-tab-grade'));
  await page.setInputFiles(byId('grade-open'), [handedIn, worse]);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="grade-points"]')].length === 2 && [...document.querySelectorAll('[data-testid="grade-points"]')].every((cell) => cell.textContent !== '…'));
  const points = await page.locator(byId('grade-points')).allTextContents();
  assert.equal(points[0], '100');
  assert.ok(Number(points[1]) < 60, `the broken circuit gets ${points[1]}`);
  const table = path.join(userDataDir, 'notlar.csv');
  await stubDialogs(app, { save: table });
  await page.click(byId('grade-csv'));
  await page.waitForTimeout(500);
  const csv = readFileSync(table, 'utf8');
  assert.match(csv, /Ayşe Yılmaz;/);
  assert.match(csv, /'=Veli;/);
  assert.deepEqual(consoleErrors, []);
});
