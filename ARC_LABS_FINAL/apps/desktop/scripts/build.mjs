#!/usr/bin/env node
/**
 * Builds Arc Labs with Vite.
 *   node scripts/build.mjs          -> dist/      (renderer, main, preload)
 *   node scripts/build.mjs --e2e    -> dist-e2e/  (same, with the end-to-end test hook)
 *   node scripts/build.mjs --lib    -> dist/lib/  (public @notreda/core entry point)
 *   node scripts/build.mjs --web    -> dist-web/  (browser version with its models, samples and circuits)
 */
import { cp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const flags = new Set(process.argv.slice(2));
if (flags.has('--e2e')) process.env.NOTREDA_E2E = '1';

const targets = flags.has('--web')
  ? ['vite.web.config.ts']
  : flags.has('--lib')
  ? ['vite.lib.config.ts']
  : ['vite.renderer.config.ts', 'vite.main.config.ts', 'vite.preload.config.ts'];

for (const configFile of targets) {
  const started = performance.now();
  await build({ configFile: path.join(root, configFile), logLevel: 'warn' });
  console.log(`built ${configFile.replace('vite.', '').replace('.config.ts', '').padEnd(9)} ${Math.round(performance.now() - started)} ms`);
}

if (flags.has('--web')) {
  // What the desktop application reads from its resources lies next to the page here.
  const out = path.join(root, 'dist-web');
  await cp(path.resolve(root, '../../assets'), path.join(out, 'module-assets'), { recursive: true });
  for (const folder of ['circuits', 'samples']) await cp(path.join(root, 'assets', folder), path.join(out, folder), { recursive: true });
  await cp(path.join(root, 'assets/licenses/THIRD_PARTY_NOTICES.txt'), path.join(out, 'licenses.txt'));
  // GitHub Pages would leave out files whose names begin with "_" otherwise.
  await writeFile(path.join(out, '.nojekyll'), '');
  console.log(`web       ${path.relative(process.cwd(), out)}`);
}
