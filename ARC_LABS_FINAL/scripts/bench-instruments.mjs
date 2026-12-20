#!/usr/bin/env node
/**
 * Measures what the instruments on the 3D bench cost while a circuit is simulated live.
 *
 *   node scripts/bench-instruments.mjs
 *
 * The real application is started (test bundle, off-screen, never focused) with a bench that
 * carries a function generator, an oscilloscope, a multimeter, a laboratory supply with a load
 * and a second multimeter. Nothing is estimated: paint counts come from the display manager of
 * the application, frame figures from the 3D engine, CPU and memory from Electron.
 *
 * Result: benchmarks/results/instrument-displays.json
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { byId, closeApp, createProject, createUserDataDir, launchApp, removeDir, root, settleCamera, waitForModules } from '../tests/e2e/harness.mjs';

const resultFile = path.join(root, 'benchmarks', 'results', 'instrument-displays.json');
const WINDOW = { width: 1440, height: 900 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round = (value, digits = 1) => (value === null || value === undefined || Number.isNaN(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits);

async function processMetrics(app) {
  const metrics = await app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics().map((metric) => ({ type: metric.type, workingSetKb: metric.memory.workingSetSize, cpuPercent: metric.cpu.percentCPUUsage })));
  return {
    totalWorkingSetMB: round(metrics.reduce((sum, metric) => sum + metric.workingSetKb, 0) / 1024),
    cpuPercentOfOneCore: round(metrics.reduce((sum, metric) => sum + metric.cpuPercent, 0)),
  };
}

/** Paints of the screens, frames of the 3D view and results of the simulation during `seconds`. */
async function sample(app, page, seconds) {
  const read = () =>
    page.evaluate(() => {
      const element = document.querySelector('[data-testid="viewport"] .nl-viewport__engine');
      const render = window.__NOTREDA_ENGINE_PROBE__.stats().render;
      const simulation = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
      return {
        paints: Number(element?.getAttribute('data-screen-paints') ?? 0),
        screens: element?.getAttribute('data-screens') ?? '',
        frames: render?.frameCount ?? 0,
        frameTimeMs: render?.frameTimeMs ?? 0,
        drawCalls: render?.drawCalls ?? 0,
        triangles: render?.triangles ?? 0,
        simulatedTime: simulation.results.at(-1)?.sweep?.values.at(-1) ?? null,
        live: simulation.live,
      };
    });
  await processMetrics(app);
  const before = await read();
  const started = Date.now();
  await sleep(seconds * 1000);
  const after = await read();
  const elapsed = (Date.now() - started) / 1000;
  const metrics = await processMetrics(app);
  return {
    seconds: round(elapsed, 2),
    screens: after.screens,
    screenPaintsPerSecond: round((after.paints - before.paints) / elapsed, 2),
    framesPerSecond: round((after.frames - before.frames) / elapsed, 1),
    frameTimeMs: round(after.frameTimeMs, 2),
    drawCalls: after.drawCalls,
    triangles: after.triangles,
    simulatedSecondsPerSecond: after.simulatedTime !== null && before.simulatedTime !== null ? round((after.simulatedTime - before.simulatedTime) / elapsed, 3) : null,
    live: after.live,
    cpuPercentOfOneCore: metrics.cpuPercentOfOneCore,
    totalWorkingSetMB: metrics.totalWorkingSetMB,
  };
}

const userDataDir = createUserDataDir();
const { app, page } = await launchApp({ userDataDir, size: WINDOW });
let result;
try {
  await createProject(page, 'Ölçü aletleri ölçümü');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });

  const emptyBench = await sample(app, page, 3);

  // The bench: generator -> oscilloscope and multimeter; supply -> resistor -> second multimeter in series.
  await page.evaluate(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const library = hook.stores.library.getState().byId;
    const ids = {};
    const add = (definitionId, reference, x, z, parameters = {}) => {
      const definition = library.get(definitionId);
      const defaults = Object.fromEntries(definition.parameters.map((parameter) => [parameter.id, parameter.default]));
      const component = {
        id: `cmp_${crypto.randomUUID()}`,
        definitionId,
        definitionVersion: definition.version,
        reference,
        transform: { position: { x, y: 0, z }, rotation: { x: 0, y: 0, z: 0 } },
        parameters: { ...defaults, ...parameters },
      };
      hook.session.dispatch({ type: 'component/add', component, definition });
      ids[reference] = component.id;
    };
    const wire = (from, to) => {
      const [fromReference, fromPin] = from.split('.');
      const [toReference, toPin] = to.split('.');
      hook.session.dispatch({ type: 'connectivity/connect', from: { componentId: ids[fromReference], pinId: fromPin }, to: { componentId: ids[toReference], pinId: toPin }, kind: 'jumper' });
    };
    add('instrument-function-generator', 'FG1', -260, 0, { waveform: 'sine', dial: 1, range: '1000', amplitude: 2 });
    add('instrument-oscilloscope', 'OSC1', 0, 0, { timeDiv: '0.0005' });
    add('instrument-multimeter', 'MM1', 240, 0, { mode: 'ac-voltage' });
    add('power-supply-lab', 'PS1', -260, 260, { voltage: 12, currentLimit: 1, outputEnabled: true });
    add('resistor-axial', 'R1', -60, 260, { resistance: 220 });
    add('instrument-multimeter', 'MM2', 120, 260, { mode: 'dc-current' });
    wire('FG1.out', 'OSC1.ch1');
    wire('FG1.gnd', 'OSC1.gnd');
    wire('MM1.v', 'FG1.out');
    wire('MM1.com', 'FG1.gnd');
    wire('PS1.pos', 'R1.1');
    wire('R1.2', 'MM2.a');
    wire('MM2.com', 'PS1.neg');
  });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  await sleep(1500);
  const instrumentsIdle = await sample(app, page, 3);

  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  await page.selectOption(byId('sim-analysis-type'), 'interactive');
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().live === true, undefined, { timeout: 60_000 });
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  await sleep(2000);
  const liveSimulation = await sample(app, page, 6);
  const readings = await page.evaluate(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const state = hook.stores.simulation.getState();
    const result = state.results.at(-1);
    const byReference = Object.fromEntries(hook.session.getDocument().components.map((component) => [component.id, component.reference]));
    const picked = {};
    for (const entry of result?.componentStates ?? []) {
      const reference = byReference[entry.componentId];
      if (reference === 'MM1' || reference === 'MM2') picked[reference] = { reading: entry.quantities.reading, unit: entry.quantities.unit, mode: entry.quantities.mode };
      if (reference === 'OSC1') picked.OSC1 = { vpp1: entry.quantities.vpp1, freq1: entry.quantities.freq1, points: String(entry.quantities.trace1 ?? '').length / 2 };
    }
    return picked;
  });

  // The trigger level above the signal: the oscilloscope sweeps without a trigger, every sweep
  // starts at another phase and its screen really has something new to paint each time.
  const setScope = (parameterId, value) =>
    page.evaluate(
      ([id, next]) => {
        const hook = window.__NOTREDA_TEST_HOOK__;
        const scope = hook.session.getDocument().components.find((component) => component.reference === 'OSC1');
        hook.session.dispatch({ type: 'component/set-parameter', componentId: scope.id, parameterId: id, value: next });
      },
      [parameterId, value],
    );
  await setScope('triggerLevel', 4.5);
  await sleep(2000);
  const liveFreeRunning = await sample(app, page, 6);
  await setScope('triggerLevel', 0);

  // Stopped oscilloscope: the trace is frozen, so its screen has nothing new to paint.
  await setScope('running', false);
  await sleep(1500);
  const liveScopeStopped = await sample(app, page, 4);

  await page.click(byId('toolbar-sim-stop'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().live === false, undefined, { timeout: 30_000 });
  await sleep(1500);
  const afterStop = await sample(app, page, 3);

  result = {
    recordedAt: new Date().toISOString(),
    conditions: {
      computer: `${os.cpus()[0]?.model.trim()} (${os.cpus().length} logical cores), ${round(os.totalmem() / 2 ** 30, 1)} GB RAM`,
      cpu: os.cpus()[0]?.model.trim() ?? '?',
      logicalCores: os.cpus().length,
      memoryGB: round(os.totalmem() / 2 ** 30, 1),
      platform: `${os.type()} ${os.release()}`,
      node: process.version,
      window: WINDOW,
      note: 'Test bundle, unpackaged, window off-screen and never focused; the computer is in normal desktop use during the run.',
    },
    bench: '1 function generator, 1 oscilloscope, 2 multimeters, 1 laboratory supply, 1 resistor, 7 jumper wires',
    benchTr: '1 fonksiyon üreteci, 1 osiloskop, 2 multimetre, 1 ayarlı güç kaynağı, 1 direnç, 7 atlama kablosu',
    emptyBench,
    instrumentsIdle,
    liveSimulation,
    liveFreeRunning,
    liveScopeStopped,
    afterStop,
    readings,
  };
} finally {
  await closeApp(app);
  removeDir(userDataDir);
}

fs.mkdirSync(path.dirname(resultFile), { recursive: true });
fs.writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(result, null, 2));
