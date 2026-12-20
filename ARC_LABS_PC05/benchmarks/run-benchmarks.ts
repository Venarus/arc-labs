/**
 * Engine benchmarks (Node.js, single thread).
 *
 *   npm run bench                 25, 100, 250 and 500 components
 *   npm run bench -- 25 100       selected sizes
 *
 * Results are written to benchmarks/results/engine-benchmarks.json. The
 * generated designs are also stored in benchmarks/.cache/ so that the render
 * benchmark (npm run bench:render) can load exactly the same projects.
 * Every number in the result file is measured in this run; nothing is estimated.
 *
 * Method: a small design is run once and discarded to warm up the JIT. Every
 * engine is then measured several times; the result file holds the median and
 * the [min, max] range of the samples. The engines cache derived data per
 * document object, so each sample gets a document with a fresh identity ("cold",
 * as after an edit); the cost of a repeated call on an unchanged document is
 * reported separately as "cached".
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { arch, cpus, freemem, platform, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { autoroute } from '../src/autorouting/autorouter';
import { analyzeSchematic } from '../src/connectivity/schematicConnectivity';
import { deriveNets } from '../src/connectivity/netDerivation';
import { buildZoneFillCommand, fillZonesSync } from '../src/copper-zones/zoneFill';
import { runDrc } from '../src/drc/drc';
import { runErc } from '../src/erc/erc';
import { exportManufacturing, MODULE_VERSION } from '../src/export/manufacturing';
import { generateNetlist } from '../src/netlist/netlist';
import { copperConnectivity } from '../src/pcb/connectivity';
import { flattenPcb } from '../src/pcb/flatten';
import { buildAutorouteCommand } from '../src/pcb/operations';
import { createTaskContext, isCancelledError } from '../src/shared/errors';
import type { Project } from '../src/shared/types';
import { parseProjectJson, serializeProject } from '../src/shared/validate';
import { generateBenchDesign } from './generate';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RESULTS = join(ROOT, 'benchmarks', 'results');
const CACHE = join(ROOT, 'benchmarks', '.cache');
const DEFAULT_SIZES = [25, 100, 250, 500];

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

interface Sampled {
  median: number;
  range: [number, number];
}

function summarise(samples: number[]): Sampled {
  return { median: round(median(samples)), range: [round(Math.min(...samples)), round(Math.max(...samples))] };
}

/** Wall time of `runs` executions of a synchronous action. */
function sample(runs: number, action: () => unknown): Sampled {
  const samples: number[] = [];
  for (let run = 0; run < runs; run += 1) {
    const started = performance.now();
    action();
    samples.push(performance.now() - started);
  }
  return summarise(samples);
}

async function sampleAsync(runs: number, action: () => Promise<unknown>): Promise<Sampled> {
  const samples: number[] = [];
  for (let run = 0; run < runs; run += 1) {
    const started = performance.now();
    await action();
    samples.push(performance.now() - started);
  }
  return summarise(samples);
}

/** Same content, new object identity of the schematic document: defeats the per-document caches. */
function freshSchematic(project: Project): Project {
  return { ...project, schematic: { ...project.schematic } };
}

/** Same content, new object identity of the PCB document. */
function freshPcb(project: Project): Project {
  return { ...project, pcb: { ...project.pcb } };
}

function heapMb(): number {
  const collect = (globalThis as { gc?: () => void }).gc;
  collect?.();
  return round(process.memoryUsage().heapUsed / 1024 / 1024, 1);
}

async function benchmark(size: number): Promise<Record<string, unknown>> {
  const heapBefore = heapMb();
  const started = performance.now();
  const design = generateBenchDesign(size);
  const generationMs = performance.now() - started;
  const b = design.builder;
  const unrouted = b.project;
  const ranges: Record<string, [number, number]> = {};
  const row: Record<string, unknown> = {
    requestedComponents: size,
    components: design.components,
    nets: unrouted.nets.length,
    schematicWires: unrouted.schematic.sheets.reduce((sum, sheet) => sum + sheet.wires.length, 0),
    boardMm: `${(unrouted.pcb.board.outline[2]?.x ?? 0).toFixed(2)} x ${(unrouted.pcb.board.outline[2]?.y ?? 0).toFixed(2)}`,
    generationMs: round(generationMs),
    schematicEditOperations: design.operations,
    schematicEditsTotalMs: round(design.schematicMs),
    editLatencyAtFullSizeMs: round(design.lateOperationMs),
  };
  const record = (name: string, sampled: Sampled): void => {
    row[name] = sampled.median;
    ranges[name] = sampled.range;
  };

  // -- schematic engines (cold: the schematic document is a new object for every sample) --------
  record('connectivityMs', sample(5, () => analyzeSchematic(freshSchematic(unrouted), b.symbols)));
  record('netDerivationMs', sample(5, () => deriveNets(freshSchematic(unrouted), b.symbols, b.idGenerator)));
  record('netlistMs', sample(5, () => generateNetlist(freshSchematic(unrouted), b.symbols, 'full')));
  const erc = runErc(unrouted, b.symbols, { footprints: b.footprints });
  record('ercMs', sample(5, () => runErc(freshSchematic(unrouted), b.symbols, { footprints: b.footprints })));
  record('ercCachedMs', sample(5, () => runErc(unrouted, b.symbols, { footprints: b.footprints })));
  row.ercErrors = erc.errorCount;
  row.ercWarnings = erc.warningCount;

  // -- PCB engines before routing -----------------------------------------------------------------
  record('flattenMs', sample(5, () => flattenPcb(freshPcb(unrouted), b.footprints, b.symbols)));
  const flat = flattenPcb(unrouted, b.footprints, b.symbols);
  row.pads = flat.pads.length;
  // What the PCB editor pays after an edit: flatten + copper connectivity (ratsnest).
  record('ratsnestMs', sample(5, () => copperConnectivity(flattenPcb(freshPcb(unrouted), b.footprints, b.symbols))));
  record('ratsnestCachedMs', sample(5, () => copperConnectivity(flattenPcb(unrouted, b.footprints, b.symbols))));
  row.unroutedBefore = copperConnectivity(flat).ratsnest.length;

  // -- cancellation latency (in-thread) --------------------------------------------------------------
  {
    const { context, handle } = createTaskContext({ yieldIntervalMs: 16 });
    const requestedAt = { time: 0 };
    const job = autoroute(unrouted, b.footprints, b.symbols, {}, context);
    const timer = setTimeout(() => {
      requestedAt.time = performance.now();
      handle.cancel();
    }, 30);
    try {
      const result = await job;
      clearTimeout(timer);
      row.cancelLatencyMs = result.status === 'cancelled' && requestedAt.time > 0 ? round(performance.now() - requestedAt.time) : null;
      row.cancelNote = result.status === 'cancelled' ? 'returned a partial result with status "cancelled"' : `finished (${result.status}) before the cancel request`;
    } catch (error) {
      clearTimeout(timer);
      row.cancelLatencyMs = isCancelledError(error) && requestedAt.time > 0 ? round(performance.now() - requestedAt.time) : null;
      row.cancelNote = isCancelledError(error) ? 'rejected with CancelledError' : String(error);
    }
  }

  // -- automatic routing (pure function of the unrouted project; the last result is applied) ---------
  let routed = await autoroute(unrouted, b.footprints, b.symbols, {});
  record(
    'autorouteMs',
    await sampleAsync(3, async () => {
      routed = await autoroute(freshPcb(unrouted), b.footprints, b.symbols, {});
    }),
  );
  b.apply(buildAutorouteCommand(b.project, b.pcbContext, routed).command);
  row.autorouteStatus = routed.status;
  row.autorouteConnections = routed.stats.connections;
  row.autorouteRouted = routed.stats.routedCount;
  row.autorouteFailed = routed.stats.failedCount;
  row.autorouteVias = routed.stats.viaCount;
  row.autorouteGridCells = routed.stats.cells;
  row.autorouteExpansions = routed.stats.expansions;
  row.autorouteTrackLengthMm = round(routed.stats.totalLengthMm);
  row.trackSegments = b.project.pcb.tracks.length;

  // -- zone fill: ground plane over the whole bottom layer ---------------------------------------------
  const outline = b.project.pcb.board.outline;
  const maxX = Math.max(...outline.map((point) => point.x));
  const maxY = Math.max(...outline.map((point) => point.y));
  b.zone('GND', 'bottom_copper', [
    { x: 0.6, y: 0.6 },
    { x: maxX - 0.6, y: 0.6 },
    { x: maxX - 0.6, y: maxY - 0.6 },
    { x: 0.6, y: maxY - 0.6 },
  ]);
  const withZone = b.project;
  let outcome = fillZonesSync(withZone, b.footprints, b.symbols);
  record(
    'zoneFillMs',
    sample(3, () => {
      outcome = fillZonesSync(freshPcb(withZone), b.footprints, b.symbols);
    }),
  );
  b.apply(buildZoneFillCommand(b.project, outcome.fills));
  const fill = b.project.pcb.zones[0]?.fill;
  row.zoneIslands = fill?.polygons.length ?? 0;
  row.zoneHoles = fill?.polygons.reduce((sum, polygon) => sum + polygon.holes.length, 0) ?? 0;
  row.zoneRemovedIslands = fill?.removedIslands ?? 0;

  // -- DRC (cold: includes flattening the board) ------------------------------------------------------
  const routedProject = b.project;
  const drc = runDrc(routedProject, b.footprints, b.symbols);
  record('drcMs', sample(5, () => runDrc(freshPcb(routedProject), b.footprints, b.symbols)));
  row.drcCheckedObjects = drc.checkedObjects;
  row.drcErrors = drc.errorCount;
  row.drcWarnings = drc.warningCount;
  row.unroutedAfter = drc.unroutedCount;

  // -- export (cold; runs its own DRC and re-verifies every file) ---------------------------------------
  const settings = { creationDate: '2026-12-02T00:00:00Z', zip: true };
  let pack = exportManufacturing(routedProject, b.footprints, b.symbols, settings);
  record(
    'exportMs',
    sample(3, () => {
      pack = exportManufacturing(freshPcb(routedProject), b.footprints, b.symbols, settings);
    }),
  );
  row.exportFiles = pack.files.length;
  row.exportBytes = pack.files.reduce((sum, file) => sum + file.content.length, 0);
  row.exportZipBytes = pack.zip?.length ?? 0;
  row.exportFilesPassedStructuralCheck = pack.report.validation.allFilesPassed;

  // -- serialisation -------------------------------------------------------------------------------------
  const json = serializeProject(routedProject);
  row.projectJsonBytes = json.length;
  record('serializeMs', sample(5, () => serializeProject(routedProject)));
  record('parseAndValidateMs', sample(5, () => parseProjectJson(json)));

  row.heapUsedMb = heapMb();
  row.heapGrowthMb = round((row.heapUsedMb as number) - heapBefore, 1);
  row.rssMb = round(process.memoryUsage().rss / 1024 / 1024, 1);
  row.rangesMs = ranges;

  mkdirSync(CACHE, { recursive: true });
  writeFileSync(join(CACHE, `bench-${size}.json`), json, 'utf8');
  return row;
}

async function main(): Promise<void> {
  const requested = process.argv.slice(2).map(Number).filter((value) => Number.isFinite(value) && value > 0);
  const sizes = requested.length > 0 ? requested : DEFAULT_SIZES;
  const rows: Array<Record<string, unknown>> = [];
  console.log('warming up (25 components, discarded) ...');
  await benchmark(25);
  for (const size of sizes) {
    console.log(`benchmarking ${size} components ...`);
    const row = await benchmark(size);
    rows.push(row);
    console.log(
      `  ERC ${String(row.ercMs)} ms | autoroute ${String(row.autorouteMs)} ms (${String(row.autorouteRouted)}/${String(row.autorouteConnections)}) | zone fill ${String(row.zoneFillMs)} ms | DRC ${String(row.drcMs)} ms | export ${String(row.exportMs)} ms | heap ${String(row.heapUsedMb)} MB`,
    );
  }
  const cpu = cpus();
  const result = {
    module: `@notreda/pcb-schematic ${MODULE_VERSION}`,
    kind: 'engine benchmarks (Node.js, one thread, no worker)',
    measuredAt: new Date().toISOString(),
    environment: {
      cpu: cpu[0]?.model.trim() ?? 'unknown',
      logicalCores: cpu.length,
      totalMemoryGb: round(totalmem() / 1024 ** 3, 1),
      freeMemoryGbAtStart: round(freemem() / 1024 ** 3, 1),
      os: `${platform()} ${release()} ${arch()}`,
      node: process.version,
      gcExposed: typeof (globalThis as { gc?: unknown }).gc === 'function',
    },
    design: 'grid of 5-component LED driver stages, alternating SMD and through-hole, two copper layers; see benchmarks/generate.ts',
    method: {
      warmUp: 'one discarded run of the 25-component design before the measurements',
      samples: 'schematic engines, flatten, ratsnest, DRC, serialisation: 5 samples; autorouter, zone fill, export: 3 samples',
      reported: 'median of the samples in the "...Ms" fields; [min, max] of the samples in rangesMs',
      cold: 'every sample receives a document object with a fresh identity, so per-document caches do not help (state after an edit)',
      cached: 'ercCachedMs and ratsnestCachedMs repeat the call on an unchanged document',
    },
    notes: [
      'Timings are wall-clock milliseconds on a machine that was in normal desktop use during the run (see freeMemoryGbAtStart).',
      'editLatencyAtFullSizeMs is the mean duration of the last 10 % of the schematic edit operations (operation + net derivation).',
      'The autorouter is not guaranteed to complete a board; autorouteRouted / autorouteConnections is the measured completion.',
      'heapUsedMb is measured after a forced garbage collection when gcExposed is true.',
    ],
    results: rows,
  };
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, 'engine-benchmarks.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(`\nwritten: benchmarks/results/engine-benchmarks.json`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
