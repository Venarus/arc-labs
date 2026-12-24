#!/usr/bin/env node
/**
 * Measures the integrated application on this computer. Nothing is estimated: every number in
 * the result file was read from the running application (its own startup figures, Electron's
 * process metrics, the statistics of the 3D engine, the statistics of the simulation engine)
 * or from the clock of this script.
 *
 *   node scripts/run-benchmarks.mjs               everything
 *   node scripts/run-benchmarks.mjs startup       one part: startup | library | workspaces | circuits | scenes | simulation
 *
 * Result: benchmarks/results/app-benchmarks.json (parts that are not run keep their last values).
 *
 * Conditions (also written into the result): production bundle for the startup figures, test
 * bundle (the same code plus the test hook) for the scenes; unpackaged; window 1440 x 900 at
 * device scale 1, positioned off-screen and never focused, so that the measurement does not
 * disturb work on the computer. The computer is in normal desktop use during the run.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { byId, closeApp, commitField, createProject, createUserDataDir, launchApp, openSample, removeDir, root, settleCamera, waitForModules } from '../tests/e2e/harness.mjs';

const resultFile = path.join(root, 'benchmarks', 'results', 'app-benchmarks.json');
const selected = process.argv.slice(2);
const wanted = (part) => selected.length === 0 || selected.includes(part);

const WINDOW = { width: 1440, height: 900 };
const SIZES = [50, 100, 500];
/** Definitions the library ends up with: the core catalog and the expansion packages of the asset folder. */
const CORE_DEFINITIONS = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'catalog', 'COMPONENT_CATALOG.json'), 'utf8')).componentCount;
const EXPANSION_INDEX = path.join(root, 'assets', 'expansions', 'index.json');
const EXPANSION_DEFINITIONS = fs.existsSync(EXPANSION_INDEX) ? JSON.parse(fs.readFileSync(EXPANSION_INDEX, 'utf8')).components : 0;
const EXPECTED_DEFINITIONS = CORE_DEFINITIONS + EXPANSION_DEFINITIONS;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const round = (value, digits = 1) => (value === null || value === undefined || Number.isNaN(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits);
const megabytes = (kilobytes) => round(kilobytes / 1024, 1);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Working set and CPU of every process of the application, as Electron reports them. */
async function processMetrics(app) {
  const metrics = await app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics().map((metric) => ({ pid: metric.pid, type: metric.type, name: metric.name ?? '', workingSetKb: metric.memory.workingSetSize, cpuPercent: metric.cpu.percentCPUUsage })));
  const byType = {};
  for (const metric of metrics) {
    const key = metric.type === 'Tab' ? 'renderer' : metric.type === 'Browser' ? 'main' : metric.type === 'GPU' ? 'gpu' : 'utility';
    byType[key] = (byType[key] ?? 0) + metric.workingSetKb;
  }
  return {
    processes: metrics.length,
    totalWorkingSetMB: megabytes(metrics.reduce((sum, metric) => sum + metric.workingSetKb, 0)),
    workingSetMB: Object.fromEntries(Object.entries(byType).map(([key, value]) => [key, megabytes(value)])),
    // Percent of one logical core, summed over the processes, since the previous reading.
    cpuPercentOfOneCore: round(metrics.reduce((sum, metric) => sum + metric.cpuPercent, 0), 1),
    gpuProcessId: metrics.find((metric) => metric.type === 'GPU')?.pid ?? null,
  };
}

/** Resources while nothing happens: CPU over `seconds`, memory at the end. */
async function idleMetrics(app, seconds = 3) {
  await processMetrics(app);
  await sleep(seconds * 1000);
  return processMetrics(app);
}

/**
 * Utilisation of the 3D engines of the graphics adapters by one process, from the performance
 * counters of Windows ("GPU Engine"), sampled once per second. Resolves with null when the
 * counters are not available.
 */
function sampleGpu(processId, seconds) {
  if (process.platform !== 'win32' || processId === null) return Promise.resolve(null);
  const script = `
$ErrorActionPreference = 'Stop'
$category = New-Object System.Diagnostics.PerformanceCounterCategory('GPU Engine')
$names = $category.GetInstanceNames() | Where-Object { $_ -like 'pid_${processId}_*engtype_3D' }
$counters = @($names | ForEach-Object { New-Object System.Diagnostics.PerformanceCounter('GPU Engine', 'Utilization Percentage', $_) })
$counters | ForEach-Object { [void]$_.NextValue() }
$samples = @()
for ($i = 0; $i -lt ${seconds}; $i++) {
  Start-Sleep -Milliseconds 1000
  $byAdapter = @{}
  foreach ($counter in $counters) {
    $adapter = ($counter.InstanceName -replace '^pid_\\d+_luid_(0x[0-9A-Fa-f]+_0x[0-9A-Fa-f]+)_.*$', '$1')
    $byAdapter[$adapter] = [double]$byAdapter[$adapter] + $counter.NextValue()
  }
  $samples += ,$byAdapter
}
$samples | ConvertTo-Json -Depth 4 -Compress
`;
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.on('error', () => resolve(null));
    child.on('exit', () => {
      try {
        const parsed = JSON.parse(output.trim());
        const samples = Array.isArray(parsed) ? parsed : [parsed];
        const adapters = {};
        for (const sample of samples) for (const [adapter, value] of Object.entries(sample)) (adapters[adapter] ??= []).push(Number(value));
        resolve(Object.fromEntries(Object.entries(adapters).map(([adapter, values]) => [adapter, { meanPercent: round(values.reduce((sum, value) => sum + value, 0) / values.length, 1), maxPercent: round(Math.max(...values), 1), samples: values.length }])));
      } catch {
        resolve(null);
      }
    });
  });
}

function machine() {
  const cpus = os.cpus();
  return {
    cpu: cpus[0]?.model.trim() ?? 'unknown',
    logicalCores: cpus.length,
    memoryGB: round(os.totalmem() / 1024 ** 3, 1),
    freeMemoryGBAtStart: round(os.freemem() / 1024 ** 3, 1),
    os: `${os.type()} ${os.release()} ${os.arch()}`,
    node: process.version,
  };
}

const previous = fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile, 'utf8')) : {};
const result = {
  ...previous,
  measuredAt: new Date().toISOString(),
  version: JSON.parse(fs.readFileSync(path.join(root, 'apps', 'desktop', 'package.json'), 'utf8')).version,
  machine: machine(),
  conditions: {
    window: `${WINDOW.width} x ${WINDOW.height} CSS pixels at device scale 1, off-screen and unfocused`,
    builds: 'startup: production bundle (apps/desktop/dist); scenes, simulation, workspaces: test bundle (apps/desktop/dist-e2e, the same code plus the test hook); unpackaged',
    profile: 'an empty data folder for every start',
    load: 'the computer was in normal desktop use during the run (other applications open)',
  },
};
const save = () => {
  fs.mkdirSync(path.dirname(resultFile), { recursive: true });
  fs.writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
};

/* ------------------------------------------------------------------ */
/* 1. Startup, memory and idle CPU                                     */
/* ------------------------------------------------------------------ */

async function measureStartup() {
  const RUNS = 5;
  const runs = [];
  for (let index = 0; index < RUNS; index += 1) {
    const userDataDir = createUserDataDir();
    const launched = Date.now();
    const { app, page } = await launchApp({ userDataDir, build: 'dist', size: WINDOW });
    try {
      const welcomeVisibleMs = Date.now() - launched;
      // The moment the fourth module became active, from the log of the application.
      const logFile = path.join(userDataDir, 'logs', 'notreda.log');
      let modulesActiveMs = null;
      for (let waited = 0; waited < 60_000 && modulesActiveMs === null; waited += 100) {
        const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
        const line = /^(\S+) INFO  \[renderer:modules\] Modules: /m.exec(log);
        if (line) modulesActiveMs = Date.parse(line[1]) - launched;
        else await sleep(100);
      }
      // The core library is listed first; the expansion packages follow in the background. The
      // last report of the library in the log is the complete one.
      let libraryCompleteMs = null;
      let libraryDefinitions = null;
      for (let waited = 0; waited < 60_000 && libraryCompleteMs === null; waited += 100) {
        const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
        const lines = [...log.matchAll(/^(\S+) INFO  \[renderer:library\] Component library: (\d+) definitions accepted/gm)];
        const last = lines[lines.length - 1];
        if (last && Number(last[2]) >= EXPECTED_DEFINITIONS) {
          libraryCompleteMs = Date.parse(last[1]) - launched;
          libraryDefinitions = Number(last[2]);
        } else await sleep(100);
      }
      const info = (await page.evaluate(() => window.notreda.app.getInfo())).value;
      const welcome = await idleMetrics(app);
      const opened = Date.now();
      await openSample(page, 'led-buton');
      await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
      const exampleOpenMs = Date.now() - opened;
      const workspace = await idleMetrics(app);
      runs.push({
        appReadyMs: info.startup.appReadyMs,
        windowReadyMs: info.startup.windowReadyMs,
        welcomeVisibleMs,
        modulesActiveMs,
        libraryCompleteMs,
        libraryDefinitions,
        exampleOpenMs,
        welcomeMemoryMB: welcome.totalWorkingSetMB,
        welcomeCpuPercent: welcome.cpuPercentOfOneCore,
        workspaceMemoryMB: workspace.totalWorkingSetMB,
        workspaceRendererMemoryMB: workspace.workingSetMB.renderer ?? null,
        workspaceGpuProcessMemoryMB: workspace.workingSetMB.gpu ?? null,
        workspaceCpuPercent: workspace.cpuPercentOfOneCore,
        processes: workspace.processes,
      });
      console.log(`  startup run ${index + 1}: window ${info.startup.windowReadyMs} ms, modules ${modulesActiveMs} ms, ${workspace.totalWorkingSetMB} MB with the example open`);
    } finally {
      await closeApp(app);
      removeDir(userDataDir);
    }
  }
  const keys = Object.keys(runs[0]);
  result.startup = {
    runs,
    median: Object.fromEntries(keys.map((key) => [key, round(median(runs.map((run) => run[key])), 1)])),
    notes: {
      appReadyMs: 'process creation to app.whenReady(), measured by the main process',
      windowReadyMs: 'process creation to the ready-to-show event of the window, measured by the main process',
      welcomeVisibleMs: 'start of the test driver to the welcome screen in the DOM (includes the time the driver needs to attach)',
      modulesActiveMs: 'start of the test driver to the log line that reports all four modules active (same upper bound)',
      libraryCompleteMs: 'start of the test driver to the log line that reports the complete component library: the core library and the expansion packages, every definition validated against the contract',
      exampleOpenMs: 'click on the example "Buton ile LED" to the 3D view being ready',
      memory: 'sum of the working sets of all processes of the application (shared pages are counted in every process)',
      cpu: 'sum over the processes, in percent of ONE logical core, over 3 s without input',
    },
  };
  const packaged = path.join(root, 'release', 'package-verification.json');
  if (fs.existsSync(packaged)) {
    const report = JSON.parse(fs.readFileSync(packaged, 'utf8'));
    result.startup.packaged = { source: 'release/package-verification.json (packaged executable, hidden window)', verifiedAt: report.verifiedAt, startup: report.startup, secondsToModules: report.secondsToModules, secondsToScene: report.secondsToScene };
  }
  const bundle = (directory) => fs.readdirSync(directory, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile() && !entry.name.endsWith('.map')).reduce((sum, entry) => sum + fs.statSync(path.join(entry.parentPath ?? entry.path, entry.name)).size, 0);
  const assetsDir = path.join(root, 'apps', 'desktop', 'dist', 'renderer', 'assets');
  const html = fs.readFileSync(path.join(root, 'apps', 'desktop', 'dist', 'renderer', 'index.html'), 'utf8');
  const initial = new Set([...html.matchAll(/(?:src|href)="\.?\/?assets\/([^"]+\.js)"/g)].map((match) => match[1]));
  const chunks = fs.readdirSync(assetsDir).filter((name) => name.endsWith('.js')).map((name) => ({ file: name.replace(/-[A-Za-z0-9_-]{8}\.js$/, '.js'), bytes: fs.statSync(path.join(assetsDir, name)).size, loadedAtStart: initial.has(name) }));
  result.bundle = {
    rendererBytes: bundle(path.join(root, 'apps', 'desktop', 'dist', 'renderer')),
    mainBytes: bundle(path.join(root, 'apps', 'desktop', 'dist', 'main')),
    preloadBytes: bundle(path.join(root, 'apps', 'desktop', 'dist', 'preload')),
    scriptChunks: chunks.sort((a, b) => b.bytes - a.bytes),
    note: 'loadedAtStart: referenced by index.html (entry and its static imports); the other chunks are fetched when a module or a dialog is first used',
  };
}

/* ------------------------------------------------------------------ */
/* 2. Scenes with 50, 100 and 500 component instances                   */
/* ------------------------------------------------------------------ */

const MIXED = ['resistor-axial', 'led-5mm', 'capacitor-ceramic-disc', 'capacitor-electrolytic-radial', 'diode-signal-1n4148', 'transistor-npn-2n3904', 'ic-ne555-dip8', 'ic-74hc00-dip14', 'button-tactile-6mm', 'potentiometer-rotary-9mm'];

/**
 * Fills the open project with `count` component instances through the commands of the core
 * (one undoable batch), using the definitions of the component library.
 *
 *   ladder     a 9 V battery and a resistor ladder with an LED in every fourth shunt branch, wired
 *              with jumper wires: a circuit the simulation solves
 *   mixed      ten different parts on a grid, without wires
 *   library    every definition of the core library, five times
 *   expansion  `count` different parts of the expansion packages, taken evenly from their whole
 *              list: as many different models as instances
 */
function buildScene(page, kind, count) {
  return page.evaluate(
    ({ kind, count, mixed }) => {
      const hook = window.__NOTREDA_TEST_HOOK__;
      const library = hook.stores.library.getState();
      const commands = [];
      const counters = new Map();
      const add = (definitionId, x, z, parameters = {}) => {
        const definition = library.byId.get(definitionId);
        if (!definition) throw new Error(`The library has no definition "${definitionId}"`);
        const index = (counters.get(definition.referencePrefix) ?? 0) + 1;
        counters.set(definition.referencePrefix, index);
        const defaults = Object.fromEntries(definition.parameters.map((parameter) => [parameter.id, parameter.default]));
        const component = {
          id: `cmp_${crypto.randomUUID()}`,
          definitionId,
          definitionVersion: definition.version,
          reference: `${definition.referencePrefix}${index}`,
          transform: { position: { x, y: 0, z }, rotation: { x: 0, y: 0, z: 0 } },
          parameters: { ...defaults, ...parameters },
        };
        commands.push({ type: 'component/add', component, definition });
        return component;
      };
      const connect = (from, fromPin, to, toPin) => commands.push({ type: 'connectivity/connect', from: { componentId: from.id, pinId: fromPin }, to: { componentId: to.id, pinId: toPin }, kind: 'jumper' });
      let wires = 0;

      if (kind === 'ladder') {
        const COLUMNS = 25;
        const battery = add('battery-9v', -60, 0);
        const stages = Math.floor((count - 1) / 2);
        let node = { component: battery, pin: 'pos' };
        let ground = { component: battery, pin: 'neg' };
        for (let stage = 0; stage < stages; stage += 1) {
          const x = (stage % COLUMNS) * 30;
          const z = Math.floor(stage / COLUMNS) * 40;
          const series = add('resistor-axial', x, z, { resistance: 100 });
          const shunt = stage % 4 === 3 ? add('led-5mm', x, z + 18) : add('resistor-axial', x, z + 18, { resistance: 10_000 });
          const [top, bottom] = shunt.definitionId === 'led-5mm' ? ['anode', 'cathode'] : ['1', '2'];
          connect(node.component, node.pin, series, '1');
          connect(series, '2', shunt, top);
          connect(shunt, bottom, ground.component, ground.pin);
          wires += 3;
          node = { component: series, pin: '2' };
          ground = { component: shunt, pin: bottom };
        }
        // An odd remainder: one more load resistor at the end of the ladder.
        if (1 + stages * 2 < count) {
          const load = add('resistor-axial', (stages % COLUMNS) * 30, Math.floor(stages / COLUMNS) * 40, { resistance: 1_000 });
          connect(node.component, node.pin, load, '1');
          connect(load, '2', ground.component, ground.pin);
          wires += 2;
        }
      } else {
        const fromExpansion = (definition) => (definition.assets.model ?? '').startsWith('expansions/');
        let ids = mixed;
        if (kind === 'library') ids = library.definitions.filter((definition) => !fromExpansion(definition)).map((definition) => definition.id);
        if (kind === 'expansion') {
          const all = library.definitions.filter(fromExpansion).map((definition) => definition.id);
          if (all.length < count) throw new Error(`The expansion packages have ${all.length} parts, ${count} are needed`);
          // Evenly over the whole list, so that every category of the package takes part.
          ids = Array.from({ length: count }, (_, index) => all[Math.floor((index * all.length) / count)]);
        }
        const pitch = kind === 'library' || kind === 'expansion' ? 110 : 30;
        const columns = Math.ceil(Math.sqrt(count * 1.6));
        for (let index = 0; index < count; index += 1) add(ids[index % ids.length], (index % columns) * pitch, Math.floor(index / columns) * pitch);
      }

      const started = performance.now();
      hook.session.dispatch({ type: 'batch', label: 'benchmark', commands });
      const document = hook.session.getDocument();
      return { dispatchMs: performance.now() - started, components: document.components.length, wires: document.wires.length, nets: document.nets.length, definitions: new Set(document.components.map((component) => component.definitionId)).size };
    },
    { kind, count, mixed: MIXED },
  );
}

const engineStats = (page) => page.evaluate(() => window.__NOTREDA_ENGINE_PROBE__.stats());

/** Waits until every component of the project is shown with its model. */
async function waitForModels(page, count, timeout = 180_000) {
  const started = Date.now();
  for (;;) {
    const stats = await engineStats(page);
    if (stats.scene.instances === count && stats.scene.instancesWithAsset === count) return { ms: Date.now() - started, stats };
    if (Date.now() - started > timeout) throw new Error(`Only ${stats.scene.instancesWithAsset} of ${count} models were loaded after ${timeout} ms`);
    await sleep(50);
  }
}

/** Orbits the camera with the right mouse button for `seconds` and reads the frame statistics while it moves. */
async function orbit(page, app, seconds = 4) {
  const box = await page.locator(`${byId('viewport')} canvas`).first().boundingBox();
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const before = await engineStats(page);
  const gpuProcessId = (await processMetrics(app)).gpuProcessId;
  const gpu = sampleGpu(gpuProcessId, Math.max(2, seconds - 1));
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down({ button: 'right' });
  const samples = [];
  const started = Date.now();
  let step = 0;
  let nextSample = 1000;
  while (Date.now() - started < seconds * 1000) {
    step += 1;
    // A slow circle of the pointer: the view turns continuously without leaving the scene.
    await page.mouse.move(centre.x + Math.cos(step / 40) * 120, centre.y + Math.sin(step / 40) * 40);
    if (Date.now() - started >= nextSample) {
      nextSample += 500;
      const stats = (await engineStats(page)).render;
      samples.push({ fps: stats.fps, frameTimeMs: stats.frameTimeMs, cpuTimeMs: stats.cpuTimeMs, drawCalls: stats.drawCalls, triangles: stats.triangles });
    }
  }
  await page.mouse.up({ button: 'right' });
  const after = await engineStats(page);
  const frames = after.render.frameCount - before.render.frameCount;
  const elapsed = (Date.now() - started) / 1000;
  return {
    seconds: round(elapsed, 2),
    framesRendered: frames,
    framesPerSecond: round(frames / elapsed, 1),
    fpsLastSecondMedian: round(median(samples.map((sample) => sample.fps)), 1),
    frameIntervalMsMedian: round(median(samples.map((sample) => sample.frameTimeMs)), 2),
    frameCpuMsMedian: round(median(samples.map((sample) => sample.cpuTimeMs)), 2),
    drawCalls: Math.max(...samples.map((sample) => sample.drawCalls)),
    triangles: Math.max(...samples.map((sample) => sample.triangles)),
    pointerMoves: step,
    gpuUtilizationByAdapter: await gpu,
  };
}

/** Orbits measured in a row for one figure. */
const ORBIT_RUNS = 3;

/**
 * `ORBIT_RUNS` orbits in a row. Reported is the orbit with the median frame rate, so that a
 * moment in which the computer was busy with something else does not decide the figure; the
 * frame rates of all orbits are kept beside it.
 */
async function measureOrbit(page, app) {
  const runs = [];
  for (let run = 0; run < ORBIT_RUNS; run += 1) {
    runs.push(await orbit(page, app));
    await sleep(300);
  }
  const ordered = [...runs].sort((a, b) => a.framesPerSecond - b.framesPerSecond);
  return { ...ordered[Math.floor(ordered.length / 2)], framesPerSecondRuns: runs.map((run) => run.framesPerSecond) };
}

async function setQuality(page, level) {
  await page.keyboard.press('Control+,');
  await page.waitForSelector(byId('dialog-settings'));
  await page.selectOption(byId('settings-quality'), level);
  await page.waitForFunction((value) => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.viewport.quality === value, level);
  await page.click(byId('settings-close'));
  await sleep(400);
}

async function graphicsAdapter(page) {
  return page.evaluate(() => {
    const gl = document.querySelector('[data-testid="viewport"] canvas')?.getContext('webgl2');
    if (!gl) return 'unknown';
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(extension ? extension.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  });
}

async function measureScene(kind, count, { qualities = ['medium'], simulate = false } = {}) {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: WINDOW });
  try {
    await createProject(page, `Ölçüm ${kind} ${count}`);
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    const empty = await idleMetrics(app, 2);

    const built = await buildScene(page, kind, count);
    const loaded = await waitForModels(page, count);
    await page.click(byId('view-isometric'));
    await settleCamera(page);
    await page.click(byId('view-zoom-fit'));
    await settleCamera(page);
    await sleep(500);
    const stats = await engineStats(page);
    const entry = {
      kind,
      requestedInstances: count,
      components: built.components,
      differentModels: built.definitions,
      wires: built.wires,
      nets: built.nets,
      commandBatchMs: round(built.dispatchMs, 1),
      modelsLoadedAfterMs: loaded.ms,
      scene: stats.scene,
      assets: { models: stats.assets.assets, geometries: stats.assets.geometries, materials: stats.assets.materials, textures: stats.assets.textures, megabytes: round(stats.assets.bytes / 1024 / 1024, 2), totalLoadTimeMs: round(stats.assets.totalLoadTimeMs, 0) },
      view: { width: stats.render.width, height: stats.render.height, pixelRatio: stats.render.pixelRatio },
      graphicsAdapter: await graphicsAdapter(page),
      memoryEmptyProjectMB: empty.totalWorkingSetMB,
      orbit: {},
    };
    for (const quality of qualities) {
      await setQuality(page, quality);
      entry.orbit[quality] = await measureOrbit(page, app);
    }
    if (!qualities.includes('medium')) await setQuality(page, 'medium');
    const idle = await idleMetrics(app, 3);
    entry.memoryMB = idle.totalWorkingSetMB;
    entry.memoryByProcessMB = idle.workingSetMB;
    entry.idleCpuPercentOfOneCore = idle.cpuPercentOfOneCore;
    const idleFrames = await engineStats(page);
    await sleep(2000);
    entry.framesRenderedIn2sWithoutInput = (await engineStats(page)).render.frameCount - idleFrames.render.frameCount;

    if (simulate) entry.simulation = await measureSimulation(page);
    entry.consoleErrors = consoleErrors.length;
    console.log(
      `  ${kind} ${count}: models after ${entry.modelsLoadedAfterMs} ms, ${entry.scene.componentTriangles + entry.scene.wireTriangles} triangles, ` +
        Object.entries(entry.orbit).map(([quality, value]) => `${quality} ${value.framesPerSecond} fps (${value.frameCpuMsMedian} ms CPU/frame, ${value.drawCalls} draws)`).join(', ') +
        `, ${entry.memoryMB} MB`,
    );
    return entry;
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
}

/* ------------------------------------------------------------------ */
/* 3. Simulation of the ladder circuits (worker of the application)     */
/* ------------------------------------------------------------------ */

async function runSelectedAnalysis(page) {
  await page.click(byId('sim-tab-results'));
  const started = Date.now();
  await page.click(byId('sim-run'));
  await page.waitForFunction(() => ['completed', 'failed', 'stopped'].includes(window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status), undefined, { timeout: 300_000 });
  const wallMs = Date.now() - started;
  const summary = await page.evaluate(() => {
    const state = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
    const last = state.results[state.results.length - 1];
    return {
      status: state.status,
      engineSolveMs: last?.statistics?.solveTimeMs ?? null,
      steps: last?.statistics?.steps ?? null,
      iterations: last?.statistics?.iterations ?? null,
      points: last?.sweep?.values.length ?? 1,
      nets: last?.netVoltages.length ?? 0,
      errors: (last?.diagnostics ?? []).filter((entry) => entry.severity === 'error').map((entry) => entry.code),
      litLeds: (last?.componentStates ?? []).filter((entry) => typeof entry.quantities.brightness === 'number' && entry.quantities.brightness > 0.01).length,
    };
  });
  return { wallMs, ...summary };
}

async function measureSimulation(page) {
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  const output = {};
  await page.selectOption(byId('sim-analysis-type'), 'dc-operating-point');
  // The first run includes starting the worker and loading the engine; the second one does not.
  output.dcOperatingPointFirstRun = await runSelectedAnalysis(page);
  const repeats = [];
  for (let index = 0; index < 3; index += 1) repeats.push(await runSelectedAnalysis(page));
  output.dcOperatingPoint = { ...repeats[repeats.length - 1], wallMs: median(repeats.map((entry) => entry.wallMs)), engineSolveMs: round(median(repeats.map((entry) => entry.engineSolveMs ?? Number.NaN)), 2), runs: repeats.length };

  await page.selectOption(byId('sim-analysis-type'), 'transient');
  await commitField(page, 'sim-transient-stop', '0.01');
  await commitField(page, 'sim-transient-step', '0.00001');
  const transient = [];
  for (let index = 0; index < 3; index += 1) transient.push(await runSelectedAnalysis(page));
  output.transient1000Steps = { ...transient[transient.length - 1], wallMs: median(transient.map((entry) => entry.wallMs)), engineSolveMs: round(median(transient.map((entry) => entry.engineSolveMs ?? Number.NaN)), 2), runs: transient.length, request: '10 ms in 10 µs steps' };
  await page.click(byId('tab-design3d'));
  return output;
}

async function measureScenes() {
  const scenes = [];
  for (const count of SIZES) scenes.push(await measureScene('ladder', count, { simulate: true }));
  for (const count of SIZES) scenes.push(await measureScene('mixed', count, { qualities: count === 500 ? ['low', 'medium', 'high'] : ['medium'] }));
  scenes.push(await measureScene('library', 500));
  if (EXPANSION_DEFINITIONS >= 500) scenes.push(await measureScene('expansion', 500));
  result.scenes = {
    entries: scenes,
    notes: {
      kinds: `ladder: battery, resistor ladder and LEDs with jumper wires (simulated); mixed: ten different parts; library: all ${CORE_DEFINITIONS} definitions of the core library, five instances each; expansion: 500 different parts of the expansion packages, one instance each`,
      orbit: `the camera is turned with the right mouse button for 4 s, ${ORBIT_RUNS} times in a row; reported is the orbit with the median frame rate, framesPerSecondRuns lists the frame rate of every orbit. framesPerSecond = frames the engine rendered / duration. Rendering is on demand: without input no frame is drawn (framesRenderedIn2sWithoutInput).`,
      frameCpuMs: 'CPU time of the engine per frame (scene preparation and draw calls), median of the samples during the orbit',
      gpu: 'utilisation of the 3D engines by the GPU process of the application, per graphics adapter (LUID), from the Windows performance counters; null when they could not be read',
      memory: 'sum of the working sets of all processes of the application after the scene was loaded',
    },
  };
}

/* ------------------------------------------------------------------ */
/* 4. The component panel with the complete library                     */
/* ------------------------------------------------------------------ */

/** Median of `runs` measurements of `action`, in milliseconds, each timed inside the page. */
async function timedInPage(page, runs, prepare, action) {
  const values = [];
  for (let index = 0; index < runs; index += 1) {
    if (prepare) await prepare();
    values.push(await action());
  }
  return round(median(values), 1);
}

async function measureLibrary() {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: WINDOW });
  try {
    await createProject(page, 'Ölçüm kütüphane');
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    const counts = await page.evaluate(() => {
      const library = window.__NOTREDA_TEST_HOOK__.stores.library.getState();
      const catalog = window.__NOTREDA_TEST_HOOK__.stores.libraryCatalog.getState().current;
      return { definitions: library.definitions.length, rejected: library.rejected, packages: catalog.packages.map((entry) => ({ packageId: entry.packageId, components: entry.components })), landPatterns: catalog.footprints.size };
    });
    // Time from typing a search term until the panel shows the result (the rows are rendered).
    const search = (term) =>
      page.evaluate(
        (value) =>
          new Promise((resolve) => {
            const input = document.querySelector('[data-testid="library-search"]');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            const started = performance.now();
            setter.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            // Two frames: React has committed and the browser has laid the rows out.
            requestAnimationFrame(() => requestAnimationFrame(() => resolve({ ms: performance.now() - started, rows: document.querySelectorAll('[data-testid^="library-row-"]').length, summary: document.querySelector('[data-testid="library-result-count"]')?.textContent ?? '' })));
          }),
        term,
      );
    const searches = {};
    for (const term of ['a', 'direnç', 'lm358', 'işlemsel yükselteç', 'stm32']) {
      const runs = [];
      for (let index = 0; index < 5; index += 1) {
        await search('');
        runs.push(await search(term));
      }
      searches[term] = { ms: round(median(runs.map((run) => run.ms)), 1), rowsRendered: runs[0].rows, result: runs[0].summary };
    }
    await search('');
    // Opening the largest category: its groups are listed, then one group with its rows.
    const openCategory = await timedInPage(
      page,
      5,
      async () => {
        if ((await page.getAttribute(byId('category-integrated-circuits'), 'aria-expanded')) === 'true') await page.click(byId('category-integrated-circuits'));
      },
      () =>
        page.evaluate(
          () =>
            new Promise((resolve) => {
              const started = performance.now();
              document.querySelector('[data-testid="category-integrated-circuits"]').click();
              requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - started)));
            }),
        ),
    );
    const groups = await page.locator(`${byId('library-groups-integrated-circuits')} > li`).count();
    const memory = await idleMetrics(app, 2);
    const heap = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1024 / 1024) : null));
    // The schematic editor is offered the whole catalogue the first time it opens.
    const started = Date.now();
    await page.click(byId('tab-schematic'));
    await page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 60_000 });
    const schematicFirstOpenMs = Date.now() - started;
    const symbols = await page.evaluate(() => document.querySelector('[data-testid="eda-schematic"]').shadowRoot.querySelector('[data-testid="symbol-library"] .nl-hint')?.textContent ?? '');
    result.library = {
      ...counts,
      searchMs: searches,
      openLargestCategoryMs: openCategory,
      groupsInLargestCategory: groups,
      memoryMB: memory.totalWorkingSetMB,
      rendererMemoryMB: memory.workingSetMB.renderer ?? null,
      rendererJsHeapMB: heap,
      schematicFirstOpenMs,
      schematicComponentList: symbols.trim(),
      consoleErrors: consoleErrors.length,
      notes: {
        searchMs: 'from the input event of the search field until two animation frames later: filtering all definitions and rendering the first page of rows of every category; median of 5',
        openLargestCategoryMs: 'click on "Entegre Devreler" until two animation frames later; median of 5',
        memory: 'empty project, 3D view ready, complete library loaded, read after the searches and category openings above: every definition is kept as an object and the pictures of the rows that were shown are loaded; no 3D model is loaded',
        schematicFirstOpenMs: 'click on the tab "Şematik" until the editor is shown; includes loading the code of the module and registering every part of the library with the editors',
      },
    };
    console.log(`  library: ${counts.definitions} definitions, search ${Object.entries(searches).map(([term, value]) => `"${term}" ${value.ms} ms`).join(', ')}, category ${openCategory} ms, ${memory.totalWorkingSetMB} MB, schematic ${schematicFirstOpenMs} ms`);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
}

/* ------------------------------------------------------------------ */
/* 5. Opening the workspaces of an example                              */
/* ------------------------------------------------------------------ */

async function measureWorkspaces() {
  // Nine starts: the openings take tens of milliseconds, three starts did not give a stable median.
  const RUNS = 9;
  const runs = [];
  for (let index = 0; index < RUNS; index += 1) {
    const userDataDir = createUserDataDir();
    const { app, page } = await launchApp({ userDataDir, size: WINDOW });
    try {
      await openSample(page, 'led-buton');
      await waitForModules(page);
      await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
      const timed = async (action, ready) => {
        const started = Date.now();
        await action();
        await ready();
        return Date.now() - started;
      };
      const run = {};
      run.schematicFirstOpenMs = await timed(() => page.click(byId('tab-schematic')), () => page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 60_000 }));
      run.pcbFirstOpenMs = await timed(() => page.click(byId('tab-pcb')), () => page.waitForSelector(`${byId('eda-pcb')} .nl-workspace`, { timeout: 60_000 }));
      run.pcb3dFirstOpenMs = await timed(
        () => page.click(byId('tab-pcb3d')),
        () => page.waitForFunction(() => Number(document.querySelector('[data-testid="eda-pcb3d"]')?.shadowRoot?.querySelector('[data-testid="viewer3d-host"]')?.getAttribute('data-models-loaded') ?? 0) >= 3, undefined, { timeout: 60_000 }),
      );
      run.simulationFirstOpenMs = await timed(() => page.click(byId('tab-simulation')), () => page.waitForSelector(byId('sim-workbench'), { timeout: 60_000 }));
      run.design3dReturnMs = await timed(() => page.click(byId('tab-design3d')), () => page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 }));
      run.schematicSecondOpenMs = await timed(() => page.click(byId('tab-schematic')), () => page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 60_000 }));
      // Automatic routing of the example board (4 footprints, 4 nets) after removing its tracks.
      await page.click(byId('tab-pcb'));
      await page.waitForSelector(`${byId('eda-pcb')} .nl-workspace`, { timeout: 60_000 });
      const memory = await idleMetrics(app, 2);
      run.memoryAllWorkspacesOpenedMB = memory.totalWorkingSetMB;
      runs.push(run);
      console.log(`  workspaces run ${index + 1}: ${JSON.stringify(run)}`);
    } finally {
      await closeApp(app);
      removeDir(userDataDir);
    }
  }
  const keys = Object.keys(runs[0]);
  result.workspaces = {
    example: 'Buton ile LED (5 components, 4 footprints, routed board)',
    runs,
    median: Object.fromEntries(keys.map((key) => [key, round(median(runs.map((run) => run[key])), 1)])),
    note: 'time from the click on the workspace tab until its editor is shown; the first opening includes loading the code of the module (lazy chunk) and, for the 3D board view, its GLB models',
  };
}

/* ------------------------------------------------------------------ */
/* 6. The educational circuit library                                   */
/* ------------------------------------------------------------------ */

const CIRCUIT_LIBRARY_DIR = path.join(root, 'education', 'library');

/** Clicks `selector` in the page and resolves with the milliseconds until the browser of the library lists `rows` circuits (one frame later, when they are laid out). */
function openCircuitBrowser(page, selector, rows) {
  return page.evaluate(
    ({ selector, rows }) =>
      new Promise((resolve) => {
        const started = performance.now();
        document.querySelector(selector).click();
        const check = () => {
          const listed = document.querySelectorAll('[data-testid="circuits-list"] > li').length;
          if (listed >= rows) requestAnimationFrame(() => resolve(performance.now() - started));
          else if (performance.now() - started > 30_000) resolve(null);
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
    { selector, rows },
  );
}

async function measureCircuits() {
  const indexFile = path.join(CIRCUIT_LIBRARY_DIR, 'index.json');
  if (!fs.existsSync(indexFile)) {
    console.log('  education/library/index.json is missing: the circuit library is not measured');
    return;
  }
  const library = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  const total = library.circuits.length;
  const sizeOf = (file) => fs.statSync(path.join(CIRCUIT_LIBRARY_DIR, file)).size;
  const projectBytes = library.circuits.map((circuit) => sizeOf(circuit.file));
  // Opened: the circuits with the fewest, the median and the most parts.
  const bySize = [...library.circuits].sort((a, b) => a.componentCount - b.componentCount || a.id.localeCompare(b.id));
  const opened = [bySize[0], bySize[Math.floor(bySize.length / 2)], bySize[bySize.length - 1]];
  // Simulated: for every analysis that ends by itself, the circuit with the most parts.
  const simulated = ['dc-operating-point', 'dc-sweep', 'ac-sweep', 'transient'].map((analysis) => [...bySize].reverse().find((circuit) => circuit.analysis === analysis)).filter(Boolean);

  const userDataDir = createUserDataDir();
  const launched = Date.now();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: WINDOW });
  try {
    const welcomeVisibleMs = Date.now() - launched;
    await page.waitForFunction((count) => document.querySelector('[data-testid="welcome-circuits-count"]')?.textContent?.includes(String(count)), total, { timeout: 60_000, polling: 'raf' });
    const listedOnWelcomeMs = Date.now() - launched;
    await waitForModules(page);

    // The browser: the first opening and the following ones.
    const openings = [];
    for (let index = 0; index < 5; index += 1) {
      openings.push(await openCircuitBrowser(page, '[data-testid="welcome-circuits"]', total));
      await page.keyboard.press('Escape');
      await page.waitForSelector(byId('dialog-circuits'), { state: 'detached' });
    }
    await openCircuitBrowser(page, '[data-testid="welcome-circuits"]', total);

    // Searching: from the input event until two animation frames later, like the component panel.
    const search = (term) =>
      page.evaluate(
        (value) =>
          new Promise((resolve) => {
            const input = document.querySelector('[data-testid="circuits-search"]');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            const started = performance.now();
            setter.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            requestAnimationFrame(() => requestAnimationFrame(() => resolve({ ms: performance.now() - started, rows: document.querySelectorAll('[data-testid="circuits-list"] > li').length })));
          }),
        term,
      );
    const searches = {};
    for (const term of ['a', '555', 'kondansatör', 'işlemsel yükselteç', 'arduino']) {
      const runs = [];
      for (let index = 0; index < 5; index += 1) {
        await search('');
        runs.push(await search(term));
      }
      searches[term] = { ms: round(median(runs.map((run) => run.ms)), 1), circuits: runs[0].rows };
    }
    await search('');

    // Choosing a circuit: its texts, its validated results and its list of materials are shown.
    const choices = [];
    for (const circuit of [...opened, ...simulated]) {
      choices.push(
        await page.evaluate(
          (id) =>
            new Promise((resolve) => {
              const started = performance.now();
              document.querySelector(`[data-testid="circuit-${id}"]`).click();
              const check = () => {
                if (document.querySelector(`[data-testid="circuit-detail-${id}"]`)) requestAnimationFrame(() => resolve(performance.now() - started));
                else if (performance.now() - started > 30_000) resolve(null);
                else requestAnimationFrame(check);
              };
              requestAnimationFrame(check);
            }),
          circuit.id,
        ),
      );
    }
    const browserMemory = await idleMetrics(app, 2);
    await page.keyboard.press('Escape');
    await page.waitForSelector(byId('dialog-circuits'), { state: 'detached' });

    /** Opens a circuit from the browser; the time runs from the click on "Aç" until every part is shown with its model. */
    const openCircuit = async (circuit, fromWelcome) => {
      if (fromWelcome) await page.click(byId('welcome-circuits'));
      else await page.keyboard.press('Control+l');
      await page.waitForSelector(byId('dialog-circuits'));
      await page.click(byId(`circuit-${circuit.id}`));
      await page.waitForSelector(byId(`circuit-detail-${circuit.id}`));
      const started = Date.now();
      await page.click(byId('circuit-open'));
      await page.waitForFunction((name) => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === name, circuit.title, { timeout: 60_000 });
      const projectMs = Date.now() - started;
      await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
      await page.waitForFunction(
        (count) => {
          const scene = window.__NOTREDA_ENGINE_PROBE__.stats().scene;
          return scene.instances === count && scene.instancesWithAsset === count;
        },
        circuit.componentCount,
        { timeout: 60_000 },
      );
      return { projectMs, benchReadyMs: Date.now() - started };
    };

    const openedEntries = [];
    for (const [index, circuit] of opened.entries()) {
      // The first circuit is opened from the welcome screen (the 3D engine starts with it), the others from the workspace.
      const timing = await openCircuit(circuit, index === 0);
      openedEntries.push({ id: circuit.id, title: circuit.title, components: circuit.componentCount, projectFileBytes: sizeOf(circuit.file), ...timing, startsEngine: index === 0 });
    }

    const simulatedEntries = [];
    for (const circuit of simulated) {
      await page.keyboard.press('Control+l');
      await page.waitForSelector(byId('dialog-circuits'));
      await page.click(byId(`circuit-${circuit.id}`));
      await page.waitForSelector(byId(`circuit-detail-${circuit.id}`));
      await page.click(byId('circuit-open'));
      await page.waitForFunction((name) => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.name === name, circuit.title, { timeout: 60_000 });
      await page.click(byId('tab-simulation'));
      await page.waitForSelector(byId('sim-workbench'));
      const runs = [];
      for (let index = 0; index < 3; index += 1) runs.push(await runSelectedAnalysis(page));
      const last = runs[runs.length - 1];
      simulatedEntries.push({
        id: circuit.id,
        title: circuit.title,
        analysis: circuit.analysis,
        components: circuit.componentCount,
        status: last.status,
        errors: last.errors,
        firstRunWallMs: runs[0].wallMs,
        wallMs: median(runs.slice(1).map((run) => run.wallMs)),
        engineSolveMs: round(median(runs.slice(1).map((run) => run.engineSolveMs ?? Number.NaN)), 2),
        steps: last.steps,
        iterations: last.iterations,
      });
      await page.click(byId('tab-design3d'));
    }
    const memory = await idleMetrics(app, 2);

    result.circuits = {
      circuits: total,
      categories: library.categories.length,
      libraryBytes: { index: sizeOf('index.json'), definitions: sizeOf('definitions.json'), projects: projectBytes.reduce((sum, bytes) => sum + bytes, 0), largestProject: Math.max(...projectBytes) },
      welcomeVisibleMs,
      listedOnWelcomeMs,
      browserFirstOpenMs: round(openings[0], 1),
      browserOpenMs: round(median(openings.slice(1)), 1),
      searchMs: searches,
      chooseMs: round(median(choices), 1),
      browserMemoryMB: browserMemory.totalWorkingSetMB,
      opened: openedEntries,
      simulated: simulatedEntries,
      memoryAfterMB: memory.totalWorkingSetMB,
      consoleErrors: consoleErrors.length,
      notes: {
        listedOnWelcomeMs: 'start of the test driver until the welcome screen names the number of circuits: the index has been read and validated by the main process. welcomeVisibleMs is the same clock when the welcome screen is in the DOM (both include the time the driver needs to attach)',
        browserOpenMs: 'click on "Devre Kütüphanesi" until every circuit is listed and laid out; the first opening (includes loading the code of the browser) and the median of the next four',
        searchMs: 'from the input event of the search field until two animation frames later; median of 5',
        chooseMs: 'click on a circuit of the list until its texts, results and materials are shown; median over the circuits opened and simulated below',
        opened: 'the circuits with the fewest, the median and the most parts. projectMs: click on "Aç" until the validated project is the open document; benchReadyMs: until every part is shown with its model in the 3D view. The first circuit is opened from the welcome screen and includes starting the 3D engine',
        simulated: 'for every analysis that ends by itself, the circuit with the most parts, run three times with the settings it is opened with: the first run (includes starting the worker for the first circuit) and the median of the other two; engineSolveMs is the time the engine reports',
      },
    };
    console.log(
      `  circuits: ${total} listed after ${listedOnWelcomeMs} ms (welcome ${welcomeVisibleMs} ms), browser ${round(openings[0], 1)} / ${round(median(openings.slice(1)), 1)} ms, search ${Object.entries(searches).map(([term, value]) => `"${term}" ${value.ms} ms`).join(', ')}, ` +
        `open ${openedEntries.map((entry) => `${entry.components} parts ${entry.benchReadyMs} ms`).join(', ')}; ${simulatedEntries.map((entry) => `${entry.analysis} ${entry.wallMs} ms`).join(', ')}`,
    );
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
}

for (const required of ['dist-e2e/main/main.cjs', 'dist/main/main.cjs']) {
  if (!fs.existsSync(path.join(root, 'apps', 'desktop', required))) {
    console.error(`apps/desktop/${required} is missing. Run "npm run build" and "npm run build:e2e -w @notreda/desktop" first.`);
    process.exit(1);
  }
}
const started = Date.now();
if (wanted('startup')) {
  console.log('startup, memory, idle CPU (5 starts)');
  await measureStartup();
  save();
}
if (wanted('library')) {
  console.log('component panel with the complete library');
  await measureLibrary();
  save();
}
if (wanted('workspaces')) {
  console.log('opening the workspaces (9 runs)');
  await measureWorkspaces();
  save();
}
if (wanted('circuits')) {
  console.log('educational circuit library');
  await measureCircuits();
  save();
}
if (wanted('scenes') || wanted('simulation')) {
  console.log('scenes with 50, 100 and 500 instances');
  await measureScenes();
  save();
}
const elapsedSeconds = round((Date.now() - started) / 1000, 0);
// The duration the report states is that of a complete run; a run of one part keeps it.
if (selected.length === 0) result.durationSeconds = elapsedSeconds;
save();
console.log(`written: ${path.relative(root, resultFile)} (${elapsedSeconds} s)`);
