#!/usr/bin/env node
/**
 * Starts the built application (production bundle in dist/).
 * Builds first when the bundle does not exist yet.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!existsSync(path.join(root, 'dist', 'main', 'main.cjs')) || !existsSync(path.join(root, 'dist', 'renderer', 'index.html'))) {
  console.log('[start] dist/ is missing - building first');
  const built = spawnSync(process.execPath, [path.join(root, 'scripts', 'build.mjs')], { cwd: root, stdio: 'inherit' });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

const require = createRequire(import.meta.url);
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.NOTREDA_DEV_SERVER_URL;
const child = spawn(require('electron'), ['.', ...process.argv.slice(2)], { cwd: root, env: environment, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
