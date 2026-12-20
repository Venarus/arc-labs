#!/usr/bin/env node
/**
 * Builds the library packages of the workspace in dependency order.
 *
 *   node scripts/build-packages.mjs              all packages
 *   node scripts/build-packages.mjs simulation   only the named ones (folder names)
 *
 * The desktop application consumes the four module packages through their published entry
 * points (dist/), exactly as their authors tested them, so they are built before the
 * application. The time of every step is measured and printed.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Order matters: later packages import the built entry points of earlier ones. */
const STEPS = [
  { folder: 'shared', workspace: '@notreda/shared', scripts: ['build'] },
  { folder: 'core', workspace: '@notreda/core', scripts: ['build:lib'] },
  { folder: 'engine3d', workspace: '@notreda/engine3d', scripts: ['build:lib'] },
  { folder: 'components', workspace: '@notreda/components', scripts: ['build'] },
  { folder: 'simulation', workspace: '@notreda/simulation', scripts: ['build:lib'] },
  { folder: 'pcb-schematic', workspace: '@notreda/pcb-schematic', scripts: ['build:lib', 'build:types'] },
];

const selected = new Set(process.argv.slice(2));
const steps = selected.size > 0 ? STEPS.filter((step) => selected.has(step.folder)) : STEPS;
if (steps.length === 0) {
  console.error(`Unknown package. Available: ${STEPS.map((step) => step.folder).join(', ')}`);
  process.exit(1);
}

const totalStarted = performance.now();
for (const step of steps) {
  for (const script of step.scripts) {
    const started = performance.now();
    // One command line for the shell (npm is a .cmd file on Windows and needs it).
    const result = spawnSync(`npm run ${script} -w ${step.workspace}`, { cwd: root, stdio: 'inherit', shell: true });
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    if (result.status !== 0) {
      console.error(`\n[build-packages] ${step.workspace} "${script}" failed after ${seconds} s`);
      process.exit(result.status ?? 1);
    }
    console.log(`[build-packages] ${step.workspace.padEnd(24)} ${script.padEnd(12)} ${seconds} s`);
  }
}
console.log(`[build-packages] done in ${((performance.now() - totalStarted) / 1000).toFixed(1)} s`);
