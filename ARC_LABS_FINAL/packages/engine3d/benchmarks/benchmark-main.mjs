// @ts-check
/**
 * Rendering benchmark of @notreda/engine3d.
 *
 *   npm run build:preview && npm run benchmark
 *   npm run benchmark -- --sizes=50,100 --qualities=medium --duration=2000
 *
 * The runner starts the real standalone preview in Electron (real WebGL on the local GPU),
 * loads deterministic scenes with about 50, 100 and 500 component instances
 * (benchmarks/sceneGenerator.ts) and measures them through the automation API of the preview.
 * Every number written to benchmarks/results/ is measured on the machine the runner is
 * started on; nothing is estimated.
 *
 * What is measured for every scene, quality preset and instancing mode:
 * - frames per second and frame intervals of the display-synchronised render loop while the
 *   camera orbits (capped by the refresh rate of the monitor),
 * - the cost of a complete frame (scene preparation and draw call submission on the main
 *   thread plus GPU execution, forced to completion with a one pixel `readPixels`), which is
 *   not capped by the display,
 * - draw calls and triangles of a steady frame and of a frame that also renders the shadow map,
 * - the latency of a complete edit (moving a populated breadboard),
 * - frames rendered while nothing changes (render on demand),
 * - JavaScript heap and process memory.
 *
 * Robustness
 * - The benchmark window is shown without taking the keyboard focus and may be covered by
 *   other windows: Chromium's occlusion throttling is switched off for this run, so the render
 *   loop keeps its display cadence. A minimised or hidden window cannot be measured; the runner
 *   restores the window and repeats that measurement.
 * - Other applications share the CPU and the GPU and make single measurements slower, never
 *   faster. When a display measurement shows fewer frames than the measured frame cost allows,
 *   it is repeated (up to three passes) and the best pass is reported together with all passes.
 * - The frame cost is measured in three batches that are spread over the measurement of a view.
 *   The batch with the lowest median is reported (the one that was disturbed least); the
 *   medians of all batches are recorded next to it.
 * - Frame cost and edit latency are reported as medians, which single disturbances do not move.
 * - With every scene the runner records how long keyboard and mouse had been idle and how busy
 *   the processors of the machine were, so that a reader can judge the conditions.
 *
 * For representative numbers close other heavy applications and leave the machine alone. When
 * that is not possible, run the benchmark several times and combine the runs with
 * `npm run benchmark:merge` (benchmarks/merge-runs.mjs).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { app, powerMonitor, screen } from 'electron';
import {
  createAppWindow,
  evaluate,
  prepareApp,
  PROJECT_ROOT,
  registerAppScheme,
  waitForAutomation,
} from '../src/preview/electron/appShell.mjs';

const API = 'window.__NOTREDA_AUTOMATION__';
const RESULTS_DIR = join(PROJECT_ROOT, 'benchmarks', 'results');

/** @param {string} name @param {string} fallback */
function argument(name, fallback) {
  const prefix = `--${name}=`;
  const entry = process.argv.find((value) => value.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : fallback;
}

const SIZES = argument('sizes', '50,100,500')
  .split(',')
  .map((value) => Number(value))
  .filter((value) => Number.isFinite(value) && value >= 3);
const QUALITIES = argument('qualities', 'low,medium,high')
  .split(',')
  .filter((value) => value === 'low' || value === 'medium' || value === 'high');
const INSTANCING_MODES = argument('instancing', 'on,off')
  .split(',')
  .filter((value) => value === 'on' || value === 'off');
const DISPLAY_DURATION_MS = Number(argument('duration', '2500'));
const COST_FRAMES = Number(argument('frames', '100'));
const EDIT_ITERATIONS = Number(argument('edits', '20'));
const WINDOW_SIZE = { width: 1600, height: 900 };
const MAX_DISPLAY_PASSES = 3;
const MAX_VISIBILITY_ATTEMPTS = 6;
/** Batches of `COST_FRAMES` frames per view; the batch with the lowest median is reported. */
const COST_BATCHES = 3;

// Precise (unbucketed) JS heap numbers and an explicit garbage collection before reading them.
app.commandLine.appendSwitch('enable-precise-memory-info');
app.commandLine.appendSwitch('js-flags', '--expose-gc');
// A window that is covered by another window must keep rendering at display cadence.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
registerAppScheme();
// Every configuration runs in a fresh window; closing one must not end the run.
app.on('window-all-closed', () => {});

/** @param {number} value @param {number} [digits] */
function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** @param {number} ms */
function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

/** Accumulated times of all logical processors since the system started. */
function processorTimes() {
  let idle = 0;
  let total = 0;
  for (const processor of os.cpus()) {
    idle += processor.times.idle;
    total += processor.times.user + processor.times.nice + processor.times.sys + processor.times.idle + processor.times.irq;
  }
  return { idle, total };
}

/**
 * Share of the capacity of all logical processors that was in use since `before`, in percent.
 * It covers everything that runs on the machine, the benchmark included.
 * @param {{ idle: number, total: number }} before
 */
function processorsBusyPercent(before) {
  const now = processorTimes();
  const total = now.total - before.total;
  return total > 0 ? round(100 * (1 - (now.idle - before.idle) / total), 1) : null;
}

async function collectHardware() {
  const cpus = os.cpus();
  const display = screen.getPrimaryDisplay();
  /** @type {any} */
  let gpuInfo = null;
  try {
    gpuInfo = await app.getGPUInfo('complete');
  } catch {
    try {
      gpuInfo = await app.getGPUInfo('basic');
    } catch {
      gpuInfo = null;
    }
  }
  const devices = Array.isArray(gpuInfo?.gpuDevice)
    ? gpuInfo.gpuDevice.map((/** @type {any} */ device) => ({
        vendorId: `0x${Number(device.vendorId).toString(16).padStart(4, '0')}`,
        deviceId: `0x${Number(device.deviceId).toString(16).padStart(4, '0')}`,
        active: Boolean(device.active),
        driverVendor: device.driverVendor ?? null,
        driverVersion: device.driverVersion ?? null,
      }))
    : [];
  const aux = gpuInfo?.auxAttributes ?? {};
  return {
    cpu: cpus[0]?.model.trim() ?? 'unknown',
    logicalCores: cpus.length,
    totalMemoryGb: round(os.totalmem() / 2 ** 30, 2),
    freeMemoryGbAtStart: round(os.freemem() / 2 ** 30, 2),
    os: `${os.type()} ${os.release()}`,
    osVersion: os.version(),
    arch: os.arch(),
    onBattery: powerMonitor.isOnBatteryPower(),
    display: {
      width: display.size.width,
      height: display.size.height,
      scaleFactor: display.scaleFactor,
      refreshRateHz: display.displayFrequency,
    },
    gpu: {
      devices,
      glRenderer: aux.glRenderer ?? null,
      glVendor: aux.glVendor ?? null,
      glVersion: aux.glVersion ?? null,
    },
    runtime: {
      electron: process.versions.electron,
      chromium: process.versions.chrome,
      node: process.versions.node,
      v8: process.versions.v8,
    },
  };
}

/** @param {import('electron').BrowserWindow} window */
function processMemory(window) {
  const metrics = app.getAppMetrics();
  const rendererPid = window.webContents.getOSProcessId();
  const renderer = metrics.find((entry) => entry.pid === rendererPid);
  const gpu = metrics.find((entry) => entry.type === 'GPU');
  const browser = metrics.find((entry) => entry.type === 'Browser');
  /** @param {Electron.ProcessMetric | undefined} entry */
  const megabytes = (entry) => (entry ? round(entry.memory.workingSetSize / 1024, 1) : null);
  return {
    rendererWorkingSetMb: megabytes(renderer),
    gpuProcessWorkingSetMb: megabytes(gpu),
    browserWorkingSetMb: megabytes(browser),
  };
}

/** @param {import('electron').BrowserWindow} window */
async function ensureVisible(window) {
  if (window.isMinimized() || !window.isVisible()) {
    window.restore();
    window.showInactive();
    await sleep(900);
  }
}

/**
 * One display measurement that is only accepted when the window stayed visible.
 * @param {import('electron').BrowserWindow} window
 */
async function measureDisplayOnce(window) {
  for (let attempt = 1; attempt <= MAX_VISIBILITY_ATTEMPTS; attempt += 1) {
    await ensureVisible(window);
    let disturbed = false;
    const mark = () => {
      disturbed = true;
    };
    window.on('minimize', mark);
    window.on('hide', mark);
    const display = await evaluate(window, `${API}.measureDisplayFrames(${DISPLAY_DURATION_MS})`);
    window.off('minimize', mark);
    window.off('hide', mark);
    if (!disturbed && !display.hidden && !window.isMinimized() && window.isVisible()) {
      return { display, attempts: attempt };
    }
    await sleep(1200);
  }
  return { display: null, attempts: MAX_VISIBILITY_ATTEMPTS };
}

/**
 * @param {import('electron').BrowserWindow} window
 * @param {'overview' | 'closeup'} view
 * @param {number} refreshRateHz
 */
async function measureView(window, view, refreshRateHz) {
  await evaluate(window, `${API}.setBenchmarkView(${JSON.stringify(view)})`);
  await evaluate(window, `${API}.measureFrameCost(20)`);
  const measureCostBatch = () => evaluate(window, `${API}.measureFrameCost(${COST_FRAMES})`);
  /** @type {any[]} */
  const costBatches = [await measureCostBatch()];
  // What the display loop can reach at best: the refresh rate, or less when a frame costs more.
  const firstMedian = costBatches[0].frameTimeMs.p50;
  const attainable = Math.min(refreshRateHz, firstMedian > 0 ? 1000 / firstMedian : refreshRateHz);

  /** @type {any} */
  let best = null;
  /** @type {number[]} */
  const passes = [];
  let hiddenAttempts = 0;
  for (let pass = 1; pass <= MAX_DISPLAY_PASSES; pass += 1) {
    const { display, attempts } = await measureDisplayOnce(window);
    hiddenAttempts += attempts - 1;
    if (!display) {
      break;
    }
    passes.push(round(display.fps, 1));
    if (!best || display.fps > best.fps) {
      best = display;
    }
    if (display.fps >= attainable * 0.93) {
      break;
    }
  }

  // Further batches of the frame cost, some seconds after the first one.
  while (costBatches.length < COST_BATCHES) {
    if (costBatches.length > 1) {
      await sleep(400);
    }
    costBatches.push(await measureCostBatch());
  }
  const frameCost = costBatches.reduce((lowest, batch) => (batch.frameTimeMs.p50 < lowest.frameTimeMs.p50 ? batch : lowest));

  const steady = await evaluate(window, `${API}.describe().stats.render`);
  const shadowFrame = await evaluate(window, `${API}.shadowFrameStats()`);
  return {
    presented: best
      ? {
          fps: round(best.fps, 1),
          frames: best.frames,
          frameIntervalMs: {
            mean: round(best.frameTimeMs.mean),
            p50: round(best.frameTimeMs.p50),
            p95: round(best.frameTimeMs.p95),
            p99: round(best.frameTimeMs.p99),
            max: round(best.frameTimeMs.max),
          },
          passesFps: passes,
          repeatedBecauseWindowWasHidden: hiddenAttempts,
        }
      : null,
    frameCost: {
      frames: frameCost.frames,
      cpuMeanMs: round(frameCost.cpuMeanMs, 3),
      meanMs: round(frameCost.frameTimeMs.mean, 3),
      p50Ms: round(frameCost.frameTimeMs.p50, 3),
      p95Ms: round(frameCost.frameTimeMs.p95, 3),
      maxMs: round(frameCost.frameTimeMs.max, 3),
      framesPerSecondUncapped: frameCost.frameTimeMs.p50 > 0 ? round(1000 / frameCost.frameTimeMs.p50, 1) : null,
      // Medians of all batches, in the order in which they were measured.
      batchMediansMs: costBatches.map((batch) => round(batch.frameTimeMs.p50, 3)),
    },
    drawCalls: steady.drawCalls,
    triangles: steady.triangles,
    shadowFrame,
    canvas: { width: steady.width, height: steady.height, pixelRatio: steady.pixelRatio },
  };
}

/**
 * @param {'low' | 'medium' | 'high'} quality
 * @param {boolean} instancing
 * @param {number} refreshRateHz
 */
async function runConfiguration(quality, instancing, refreshRateHz) {
  const startedAt = Date.now();
  const window = createAppWindow({
    ...WINDOW_SIZE,
    show: false,
    query: `automation=1&empty=1&quality=${quality}&instancing=${instancing ? '1' : '0'}`,
    preload: null,
    title: `NOTREDA engine3d ölçümü sürüyor (${quality}, instancing ${instancing ? 'açık' : 'kapalı'}) - lütfen küçültmeyin`,
  });
  // Keep the explanatory title instead of the page title.
  window.on('page-title-updated', (event) => event.preventDefault());
  window.showInactive();
  await waitForAutomation(window);
  const startupMs = Date.now() - startedAt;
  await evaluate(window, `(${API}.setPointerInput(false), true)`);

  const webgl = await evaluate(window, `${API}.webglInfo()`);
  const versions = await evaluate(window, `${API}.versions()`);
  const assetLoad = {
    wallMs: round(await evaluate(window, `${API}.assetPreloadWallMs()`), 1),
    perAsset: (await evaluate(window, `${API}.assetLoadTimes()`)).map((/** @type {any} */ entry) => ({
      definitionId: entry.definitionId,
      ok: entry.ok,
      loadTimeMs: round(entry.loadTimeMs, 1),
    })),
  };

  // The first scene of a session also compiles the shader programs. It is loaded once up
  // front and reported separately, so that the timed scene loads below are comparable.
  const warmup = await evaluate(window, `${API}.loadBenchmarkScene(12)`);
  const firstSceneLoadMs = round(warmup.engineLoadMs, 1);

  const scenes = [];
  for (const size of SIZES) {
    const processorsBefore = processorTimes();
    const load = await evaluate(window, `${API}.loadBenchmarkScene(${size})`);
    const overview = await measureView(window, 'overview', refreshRateHz);
    const closeup = await measureView(window, 'closeup', refreshRateHz);
    const edit = await evaluate(window, `${API}.measureEditCost(${EDIT_ITERATIONS})`);
    await ensureVisible(window);
    const idle = await evaluate(window, `${API}.measureIdleFrames(1200)`);
    const stats = await evaluate(window, `${API}.describe().stats`);
    const heap = await evaluate(window, `(typeof gc === 'function' && gc(), ${API}.memory())`);
    const scene = {
      requestedComponents: size,
      components: load.components,
      wires: load.wires,
      nets: load.nets,
      instancesPerDefinition: load.counts,
      loadMs: {
        generate: round(load.generateMs, 1),
        hostLoad: round(load.hostLoadMs, 1),
        engineLoadAndFirstFrame: round(load.engineLoadMs, 1),
      },
      views: { overview, closeup },
      edit: edit
        ? {
            iterations: edit.frames,
            applied: edit.applied,
            movedComponents: edit.movedComponents,
            movedWires: edit.movedWires,
            meanMs: round(edit.frameTimeMs.mean),
            p50Ms: round(edit.frameTimeMs.p50),
            p95Ms: round(edit.frameTimeMs.p95),
            maxMs: round(edit.frameTimeMs.max),
          }
        : null,
      idle: { durationMs: round(idle.durationMs, 0), framesRendered: idle.frames },
      gpuResources: {
        geometries: stats.render.geometries,
        textures: stats.render.textures,
        programs: stats.render.programs,
      },
      scene: stats.scene,
      memory: {
        usedJsHeapMb: heap.usedJsHeapBytes === null ? null : round(heap.usedJsHeapBytes / 2 ** 20, 1),
        totalJsHeapMb: heap.totalJsHeapBytes === null ? null : round(heap.totalJsHeapBytes / 2 ** 20, 1),
        ...processMemory(window),
      },
      // Seconds since the last keyboard or mouse input anywhere on the machine.
      systemIdleSeconds: powerMonitor.getSystemIdleTime(),
      // How busy all logical processors were while this scene was measured (everything that
      // runs on the machine, this benchmark included).
      processorsBusyPercent: processorsBusyPercent(processorsBefore),
    };
    scenes.push(scene);
    const describeView = (/** @type {typeof overview} */ view) =>
      `${view.presented ? `${view.presented.fps} fps` : 'not presented'}, ${view.frameCost.p50Ms} ms/frame, ${view.drawCalls} calls, ${view.triangles} tris`;
    console.log(
      `[${quality} / instancing ${instancing ? 'on' : 'off'}] ${scene.components} components, ${scene.wires} wires: ` +
        `overview ${describeView(overview)} | closeup ${describeView(closeup)} | edit ${scene.edit?.p50Ms ?? '-'} ms`,
    );
  }

  const closed = new Promise((done) => window.once('closed', () => done(true)));
  window.destroy();
  await closed;
  await sleep(300);
  return { quality, instancing, startupMs, firstSceneLoadMs, webgl, versions, assetLoad, scenes };
}

/**
 * @param {Awaited<ReturnType<typeof collectHardware>>} hardware
 * @param {Array<Awaited<ReturnType<typeof runConfiguration>>>} configurations
 * @param {string} timestamp
 */
function toMarkdown(hardware, configurations, timestamp) {
  const lines = [];
  const first = configurations[0];
  lines.push('# Benchmark results (generated file)');
  lines.push('');
  lines.push(`Measured on ${timestamp} by \`npm run benchmark\`. Do not edit: the runner overwrites this file.`);
  lines.push('');
  lines.push('## Hardware and software');
  lines.push('');
  lines.push(`- CPU: ${hardware.cpu} (${hardware.logicalCores} logical cores)`);
  lines.push(`- Memory: ${hardware.totalMemoryGb} GB (${hardware.freeMemoryGbAtStart} GB free at start)`);
  lines.push(`- GPU (WebGL): ${first?.webgl?.renderer ?? hardware.gpu.glRenderer ?? 'unknown'}`);
  const active = hardware.gpu.devices.find((/** @type {any} */ device) => device.active) ?? hardware.gpu.devices[0];
  if (active) {
    lines.push(`- GPU device: vendor ${active.vendorId}, device ${active.deviceId}, driver ${active.driverVersion ?? 'unknown'}`);
  }
  lines.push(
    `- Display: ${hardware.display.width} x ${hardware.display.height} @ ${hardware.display.refreshRateHz} Hz, scale ${hardware.display.scaleFactor}`,
  );
  lines.push(`- OS: ${hardware.os} (${hardware.osVersion}), ${hardware.arch}`);
  lines.push(
    `- Electron ${hardware.runtime.electron}, Chromium ${hardware.runtime.chromium}, Node.js ${hardware.runtime.node}, three.js r${first?.versions?.three ?? '?'}`,
  );
  lines.push(`- Window content size: ${WINDOW_SIZE.width} x ${WINDOW_SIZE.height} CSS pixels`);
  lines.push('');
  lines.push('## Frame rate, frame time, draw calls and triangles');
  lines.push('');
  lines.push(
    `"FPS" is the display-synchronised render loop while the camera orbits (${DISPLAY_DURATION_MS} ms, capped by the refresh rate); when several passes were needed all of them are listed. ` +
      `"Frame cost" is a complete frame including GPU execution (forced with a one pixel \`readPixels\`), not capped by the display; it is measured in ${COST_BATCHES} batches of ${COST_FRAMES} frames and the batch with the lowest median is reported (all medians are listed). "CPU" is the main-thread part of a frame.`,
  );
  lines.push('');
  lines.push(
    '| Quality | Instancing | Components | Wires | View | Canvas (px) | FPS | Passes (FPS) | Interval p95 (ms) | Frame cost median / p95 (ms) | Batch medians (ms) | CPU mean (ms) | Draw calls | Triangles | With shadow pass: draw calls / triangles |',
  );
  lines.push('|---|---|---:|---:|---|---|---:|---|---:|---:|---|---:|---:|---:|---:|');
  for (const configuration of configurations) {
    for (const scene of configuration.scenes) {
      for (const [name, view] of Object.entries(scene.views)) {
        lines.push(
          `| ${configuration.quality} | ${configuration.instancing ? 'on' : 'off'} | ${scene.components} | ${scene.wires} | ${name} | ` +
            `${view.canvas.width} x ${view.canvas.height} | ${view.presented ? view.presented.fps : 'not measured'} | ` +
            `${view.presented ? view.presented.passesFps.join(', ') : '-'} | ${view.presented ? view.presented.frameIntervalMs.p95 : '-'} | ` +
            `${view.frameCost.p50Ms} / ${view.frameCost.p95Ms} | ${view.frameCost.batchMediansMs.join(', ')} | ${view.frameCost.cpuMeanMs} | ${view.drawCalls} | ${view.triangles} | ` +
            `${view.shadowFrame ? `${view.shadowFrame.drawCalls} / ${view.shadowFrame.triangles}` : '-'} |`,
        );
      }
    }
  }
  lines.push('');
  lines.push('## Scene loading, editing, idle rendering and memory');
  lines.push('');
  lines.push(
    '| Quality | Instancing | Components | Load + first frame (ms) | Edit median / p95 (ms) | Moved parts / wires | Idle frames | GPU geometries / textures / programs | JS heap (MB) | Renderer process (MB) | GPU process (MB) | Input idle (s) | Processors busy (%) |',
  );
  lines.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const configuration of configurations) {
    for (const scene of configuration.scenes) {
      lines.push(
        `| ${configuration.quality} | ${configuration.instancing ? 'on' : 'off'} | ${scene.components} | ${scene.loadMs.engineLoadAndFirstFrame} | ` +
          `${scene.edit ? `${scene.edit.p50Ms} / ${scene.edit.p95Ms}` : '-'} | ` +
          `${scene.edit ? `${scene.edit.movedComponents} / ${scene.edit.movedWires}` : '-'} | ` +
          `${scene.idle.framesRendered} in ${scene.idle.durationMs} ms | ` +
          `${scene.gpuResources.geometries} / ${scene.gpuResources.textures} / ${scene.gpuResources.programs} | ` +
          `${scene.memory.usedJsHeapMb ?? '-'} | ${scene.memory.rendererWorkingSetMb ?? '-'} | ${scene.memory.gpuProcessWorkingSetMb ?? '-'} | ${scene.systemIdleSeconds} | ${scene.processorsBusyPercent ?? '-'} |`,
      );
    }
  }
  lines.push('');
  lines.push('## Start-up and asset loading');
  lines.push('');
  lines.push(
    '| Quality | Instancing | Window start to ready (ms) | All test assets, wall time (ms) | First scene incl. shader compilation, 12 components (ms) |',
  );
  lines.push('|---|---|---:|---:|---:|');
  for (const configuration of configurations) {
    lines.push(
      `| ${configuration.quality} | ${configuration.instancing ? 'on' : 'off'} | ${configuration.startupMs} | ${configuration.assetLoad.wallMs} | ${configuration.firstSceneLoadMs} |`,
    );
  }
  if (first) {
    lines.push('');
    lines.push(`Per asset (first configuration, loaded concurrently; fetch + parse + validation + unit conversion):`);
    lines.push('');
    lines.push('| Definition | Load time (ms) |');
    lines.push('|---|---:|');
    for (const entry of first.assetLoad.perAsset) {
      lines.push(`| ${entry.definitionId} | ${entry.loadTimeMs}${entry.ok ? '' : ' (failed)'} |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

async function main() {
  await prepareApp();
  await mkdir(RESULTS_DIR, { recursive: true });
  const hardware = await collectHardware();
  console.log(`CPU ${hardware.cpu}, ${hardware.totalMemoryGb} GB, display ${hardware.display.refreshRateHz} Hz`);

  const configurations = [];
  for (const quality of QUALITIES) {
    for (const mode of INSTANCING_MODES) {
      configurations.push(
        await runConfiguration(/** @type {'low' | 'medium' | 'high'} */ (quality), mode === 'on', hardware.display.refreshRateHz || 60),
      );
    }
  }

  const timestamp = new Date().toISOString();
  const result = {
    generatedAt: timestamp,
    generator: 'benchmarks/benchmark-main.mjs',
    parameters: {
      sizes: SIZES,
      qualities: QUALITIES,
      instancing: INSTANCING_MODES,
      displayDurationMs: DISPLAY_DURATION_MS,
      maxDisplayPasses: MAX_DISPLAY_PASSES,
      frameCostFrames: COST_FRAMES,
      frameCostBatches: COST_BATCHES,
      editIterations: EDIT_ITERATIONS,
      window: WINDOW_SIZE,
      occlusionThrottling: 'disabled (CalculateNativeWinOcclusion)',
    },
    hardware,
    configurations,
  };
  const stamp = timestamp.replace(/[:.]/g, '-');
  await writeFile(join(RESULTS_DIR, `benchmark-${stamp}.json`), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  await writeFile(join(RESULTS_DIR, 'latest.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  await writeFile(join(RESULTS_DIR, 'latest.md'), toMarkdown(hardware, configurations, timestamp), 'utf8');
  console.log(`results written to ${join(RESULTS_DIR, 'latest.json')}`);
  app.quit();
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});
