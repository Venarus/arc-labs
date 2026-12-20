#!/usr/bin/env node
/**
 * Development mode with live reload:
 *   - the renderer is served by the Vite dev server (hot module replacement),
 *   - the main and preload bundles are rebuilt on change and Electron restarts.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const electronBinary = require('electron');

const server = await createServer({ configFile: path.join(root, 'vite.renderer.config.ts') });
await server.listen();
const address = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5317/';
console.log(`[dev] renderer: ${address}`);

let electronProcess = null;
let restarting = false;
let builtTargets = 0;

function startElectron() {
  const env = { ...process.env, NOTREDA_DEV_SERVER_URL: address };
  delete env.ELECTRON_RUN_AS_NODE;
  electronProcess = spawn(electronBinary, ['.'], { cwd: root, env, stdio: 'inherit' });
  electronProcess.on('exit', async () => {
    if (restarting) return;
    await server.close();
    process.exit(0);
  });
}

function restartElectron() {
  if (!electronProcess) {
    startElectron();
    return;
  }
  restarting = true;
  electronProcess.once('exit', () => {
    restarting = false;
    startElectron();
  });
  electronProcess.kill();
}

/** Starts Electron after both bundles exist, restarts it after later rebuilds. */
const restartOnBuild = () => ({
  name: 'notreda-restart-electron',
  closeBundle() {
    builtTargets += 1;
    if (builtTargets >= 2) restartElectron();
  },
});

for (const configFile of ['vite.main.config.ts', 'vite.preload.config.ts']) {
  await build({
    configFile: path.join(root, configFile),
    logLevel: 'warn',
    build: { watch: {} },
    plugins: [restartOnBuild()],
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    restarting = true;
    electronProcess?.kill();
    await server.close();
    process.exit(0);
  });
}
