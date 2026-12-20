#!/usr/bin/env node
/**
 * Measures the fixed cost of one simulation in the engine of @notreda/simulation, in the
 * steady state: creating the engine (its model register), loading a project and solving the
 * DC operating point. With --baseline the same is measured on the sources of an older
 * version, in turns with this version, so that the load of the computer affects both alike.
 *
 *   node scripts/bench-engine-creation.mjs [--baseline <root of the other source tree>] [--rounds 12]
 *
 * Every measurement runs in a Node process of its own. Nothing is estimated.
 * Result: benchmarks/results/engine-creation.json
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const file = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(file), '..');
const resultFile = path.join(root, 'benchmarks', 'results', 'engine-creation.json');
const CASES = [
  { components: 10, repeats: 600 },
  { components: 100, repeats: 400 },
  { components: 1000, repeats: 60 },
];
const PHASES = ['createMs', 'loadMs', 'runMs', 'totalMs'];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const round = (value, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;

function argument(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : (process.argv[index + 1] ?? null);
}

/** Child process: one source tree, one circuit size. Prints one line of JSON. */
async function measureTree(treeRoot, components, repeats) {
  const entry = pathToFileURL(path.join(treeRoot, 'packages', 'simulation', 'src', 'index.ts')).href;
  const { ProjectBuilder, SCHEMA_VERSION, createSimulationEngine } = await import(entry);

  // Resistor ladder, the circuit "dc-ladder" of packages/simulation/benchmarks/run-benchmarks.ts.
  const stages = Math.max(1, Math.floor((components - 1) / 2));
  const builder = new ProjectBuilder(`engine-creation-${components}`).add('V1', 'dc-voltage-source', { voltage: 10 });
  const grounded = ['V1.neg'];
  let previous = 'V1.pos';
  for (let stage = 1; stage <= stages; stage++) {
    builder.add(`RS${stage}`, 'resistor', { resistance: 10 }).add(`RP${stage}`, 'resistor', { resistance: 10e3 });
    builder.connect(`n${stage - 1}`, [previous, `RS${stage}.a`]);
    builder.connect(`n${stage}`, [`RS${stage}.b`, `RP${stage}.a`]);
    previous = `RP${stage}.a`;
    grounded.push(`RP${stage}.b`);
  }
  builder.ground(grounded);
  const project = builder.build();
  const request = { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } };

  const samples = { createMs: [], loadMs: [], runMs: [], totalMs: [] };
  for (let index = 0; index < repeats; index++) {
    const started = performance.now();
    const engine = createSimulationEngine();
    const created = performance.now();
    const loaded = engine.loadProject(project);
    const loadedAt = performance.now();
    if (!loaded.ok) throw new Error('the project was rejected');
    const result = await engine.run(request);
    const finished = performance.now();
    if (result.status !== 'completed') throw new Error(`simulation status: ${result.status}`);
    engine.dispose();
    samples.createMs.push(created - started);
    samples.loadMs.push(loadedAt - created);
    samples.runMs.push(finished - loadedAt);
    samples.totalMs.push(finished - started);
  }
  // Steady state: the second half of the repetitions (the first half warms the code up).
  const steady = Object.fromEntries(PHASES.map((phase) => [phase, median(samples[phase].slice(Math.floor(repeats / 2)))]));
  console.log(JSON.stringify(steady));
}

function runChild(treeRoot, components, repeats) {
  const child = spawnSync(process.execPath, [file, '--child', treeRoot, String(components), String(repeats)], { cwd: treeRoot, encoding: 'utf8' });
  if (child.status !== 0) throw new Error(`measurement failed in ${treeRoot}: ${child.stderr || child.stdout}`);
  return JSON.parse(child.stdout.trim().split('\n').pop());
}

function versionOf(treeRoot) {
  return JSON.parse(fs.readFileSync(path.join(treeRoot, 'package.json'), 'utf8')).version;
}

async function main() {
  if (process.argv[2] === '--child') {
    await measureTree(process.argv[3], Number(process.argv[4]), Number(process.argv[5]));
    return;
  }
  const baselineRoot = argument('--baseline');
  const rounds = Number(argument('--rounds') ?? 12);
  const trees = [];
  if (baselineRoot !== null) trees.push({ version: versionOf(path.resolve(baselineRoot)), root: path.resolve(baselineRoot) });
  trees.push({ version: versionOf(root), root });

  const entries = [];
  for (const { components, repeats } of CASES) {
    const collected = new Map(trees.map((tree) => [tree.version, []]));
    for (let turn = 0; turn < rounds; turn++) {
      // Order A B, B A, B A, A B, ...: neither version is always the first of a round.
      const ordered = turn % 4 === 0 || turn % 4 === 3 ? trees : [...trees].reverse();
      for (const tree of ordered) collected.get(tree.version).push(runChild(tree.root, components, repeats));
    }
    const entry = { components, repeatsPerProcess: repeats, processesPerVersion: rounds, versions: {} };
    for (const tree of trees) {
      const runs = collected.get(tree.version);
      entry.versions[tree.version] = {
        median: Object.fromEntries(PHASES.map((phase) => [phase, round(median(runs.map((run) => run[phase])))])),
        fastest: Object.fromEntries(PHASES.map((phase) => [phase, round(Math.min(...runs.map((run) => run[phase])))])),
        totalMsOfEveryProcess: runs.map((run) => round(run.totalMs)),
      };
    }
    entries.push(entry);
    console.log(
      `${String(components).padStart(5)} components: ` +
        trees.map((tree) => `${tree.version} create ${entry.versions[tree.version].median.createMs} ms, total ${entry.versions[tree.version].median.totalMs} ms`).join(' | '),
    );
  }

  const report = {
    measuredAt: new Date().toISOString(),
    machine: { cpu: os.cpus()[0]?.model ?? null, logicalCores: os.cpus().length, memoryGB: round(os.totalmem() / 2 ** 30, 1), os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version },
    versions: trees.map((tree) => tree.version),
    circuit: 'resistor ladder ("dc-ladder"), DC operating point',
    entries,
    notes: {
      phases: 'createMs: createSimulationEngine(); loadMs: engine.loadProject(); runMs: engine.run(); totalMs: the three together',
      steadyState: 'every process repeats the measurement repeatsPerProcess times and reports the median of the second half; "median" and "fastest" are taken over the processes',
      order: 'the versions are measured in turns (one process each per round, the order changes from round to round), so that other work on the computer affects them alike',
    },
  };
  fs.mkdirSync(path.dirname(resultFile), { recursive: true });
  fs.writeFileSync(resultFile, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`written: ${path.relative(root, resultFile)}`);
}

await main();
