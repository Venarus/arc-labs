#!/usr/bin/env node
/**
 * Measures startup time and idle resource usage of the production build on
 * this computer and writes tests/results/performance.json.
 *
 * Conditions: unpackaged production bundle (dist/), window off-screen and
 * unfocused, empty profile per run. Values are read from the application
 * itself (process creation time, Electron app metrics); nothing is estimated.
 */
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeApp, createUserDataDir, launchApp, openSample, removeDir, root } from '../tests/e2e/harness.mjs';

const RUNS = 5;
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const megabytes = (bytes) => Math.round((bytes / 1024 / 1024) * 10) / 10;

const runs = [];
for (let index = 0; index < RUNS; index += 1) {
  const userDataDir = createUserDataDir();
  const launched = Date.now();
  const { app, page } = await launchApp({ userDataDir, build: 'dist' });
  const visibleAfterMs = Date.now() - launched;
  const info = (await page.evaluate(() => window.notreda.app.getInfo())).value;
  await page.evaluate(() => window.notreda.app.getMetrics());
  await page.waitForTimeout(3000);
  const welcome = (await page.evaluate(() => window.notreda.app.getMetrics())).value;
  await openSample(page, 'led-resistor');
  await page.waitForTimeout(3000);
  const workspace = (await page.evaluate(() => window.notreda.app.getMetrics())).value;
  runs.push({
    appReadyMs: info.startup.appReadyMs,
    windowReadyMs: info.startup.windowReadyMs,
    welcomeScreenVisibleMs: visibleAfterMs,
    welcomeMemoryMB: megabytes(welcome.memoryBytes),
    welcomeCpuPercent: Math.round(welcome.cpuPercent * 100) / 100,
    workspaceMemoryMB: megabytes(workspace.memoryBytes),
    workspaceCpuPercent: Math.round(workspace.cpuPercent * 100) / 100,
    processCount: workspace.processCount,
  });
  await closeApp(app);
  removeDir(userDataDir);
}

const sizeOf = (directory) =>
  readdirSync(directory, { withFileTypes: true }).reduce((total, entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return total + sizeOf(target);
    return entry.name.endsWith('.map') ? total : total + statSync(target).size;
  }, 0);

const report = {
  measuredAt: new Date().toISOString(),
  machine: { cpu: os.cpus()[0]?.model ?? 'unknown', logicalCores: os.cpus().length, memoryGB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10, os: `${os.type()} ${os.release()}` },
  conditions: 'production bundle (dist/), unpackaged, window off-screen and unfocused, fresh profile for every run',
  runs,
  median: Object.fromEntries(Object.keys(runs[0]).map((key) => [key, median(runs.map((run) => run[key]))])),
  bundleBytes: {
    renderer: sizeOf(path.join(root, 'dist', 'renderer')),
    main: sizeOf(path.join(root, 'dist', 'main')),
    preload: sizeOf(path.join(root, 'dist', 'preload')),
  },
};
mkdirSync(path.join(root, 'tests', 'results'), { recursive: true });
writeFileSync(path.join(root, 'tests', 'results', 'performance.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report.median));
