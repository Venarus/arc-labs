/**
 * Runs the end-to-end scenarios, the screenshot capture or the rendering
 * benchmark of the preview application in Electron.
 *
 *   npm run test:e2e        functional scenarios   -> tests/e2e/e2e-results.json
 *   npm run screenshots     PNG files              -> docs/screenshots/*.png
 *   npm run bench:render    rendering benchmark    -> benchmarks/results/render-benchmarks.json
 *
 * The preview application is built first when dist-preview does not exist.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const mode = process.argv.includes('--screenshots') ? 'screenshots' : process.argv.includes('--bench') ? 'bench' : 'e2e';
const out = mode === 'bench' ? 'benchmarks/results/render-benchmarks.json' : mode === 'screenshots' ? 'docs/screenshots/screenshots.json' : 'tests/e2e/e2e-results.json';

if (!existsSync(join(root, 'dist-preview', 'index.html')) || process.argv.includes('--build')) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const build = spawnSync(npm, ['run', 'build:preview'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }
}

let electronBinary;
try {
  electronBinary = require('electron');
} catch (error) {
  console.error('Electron is not installed correctly:', error instanceof Error ? error.message : error);
  process.exit(1);
}

const result = spawnSync(electronBinary, [join(root, 'scripts', 'e2e', 'electron-main.cjs'), `--mode=${mode}`, `--out=${out}`], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' },
});
process.exit(result.status ?? 1);
