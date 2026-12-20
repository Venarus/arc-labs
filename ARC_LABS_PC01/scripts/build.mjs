#!/usr/bin/env node
/**
 * Builds NOTREDA Labs with Vite.
 *   node scripts/build.mjs          -> dist/      (renderer, main, preload)
 *   node scripts/build.mjs --e2e    -> dist-e2e/  (same, with the end-to-end test hook)
 *   node scripts/build.mjs --lib    -> dist/lib/  (public @notreda/core entry point)
 */
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const flags = new Set(process.argv.slice(2));
if (flags.has('--e2e')) process.env.NOTREDA_E2E = '1';

const targets = flags.has('--lib')
  ? ['vite.lib.config.ts']
  : ['vite.renderer.config.ts', 'vite.main.config.ts', 'vite.preload.config.ts'];

for (const configFile of targets) {
  const started = performance.now();
  await build({ configFile: path.join(root, configFile), logLevel: 'warn' });
  console.log(`built ${configFile.replace('vite.', '').replace('.config.ts', '').padEnd(9)} ${Math.round(performance.now() - started)} ms`);
}
