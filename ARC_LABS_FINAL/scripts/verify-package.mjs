#!/usr/bin/env node
/**
 * Starts the packaged application (release/win-unpacked) and checks from its own log that it
 * works outside the workspace: the four modules are active, the component library is
 * complete - the core library and the expansion packages that follow it in the background -,
 * a project given on the command line is opened and its 3D models are loaded from the packaged
 * assets, and the educational circuit library is there with every circuit.
 *
 * The run uses a data folder of its own (NOTREDA_USER_DATA_DIR), so the profile of the user is
 * not touched. The packaged executable has no debugging interface (the Electron fuses switch
 * it off), which is why the evidence is the log the application writes itself.
 *
 *   node scripts/verify-package.mjs [path-to-exe] [--report <file>]
 *
 * Writes release/package-verification.json (or the file given with --report).
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argumentList = process.argv.slice(2);
const reportIndex = argumentList.indexOf('--report');
const reportFile = reportIndex >= 0 ? path.resolve(argumentList[reportIndex + 1]) : path.join(root, 'release', 'package-verification.json');
if (reportIndex >= 0) argumentList.splice(reportIndex, 2);
const executable = argumentList[0] ? path.resolve(argumentList[0]) : path.join(root, 'release', 'win-unpacked', 'Arc Labs.exe');
if (!existsSync(executable)) {
  console.error(`${executable} does not exist. Run "npm run pack" first.`);
  process.exit(1);
}

const EXAMPLE = 'led-buton.arclabs';
const expectedComponents = JSON.parse(readFileSync(path.join(root, 'examples', 'index.json'), 'utf8')).samples.find((sample) => sample.file === EXAMPLE).componentCount;
// What the library must end up with: the core catalog and every expansion package of the asset folder.
const readJson = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
const coreDefinitions = readJson('assets/catalog/COMPONENT_CATALOG.json').componentCount;
const expansionIndex = path.join(root, 'assets', 'expansions', 'index.json');
const expansionDefinitions = existsSync(expansionIndex) ? JSON.parse(readFileSync(expansionIndex, 'utf8')).components : 0;
const expectedDefinitions = coreDefinitions + expansionDefinitions;
// The circuit library the package must carry: the one of the workspace, when it has been built.
const circuitIndex = path.join(root, 'education', 'library', 'index.json');
const expectedCircuits = existsSync(circuitIndex) ? JSON.parse(readFileSync(circuitIndex, 'utf8')) : null;
const workDir = mkdtempSync(path.join(os.tmpdir(), 'notreda-package-'));
const userData = path.join(workDir, 'userdata');
const projectFile = path.join(workDir, EXAMPLE);
copyFileSync(path.join(root, 'examples', EXAMPLE), projectFile);
const logFile = path.join(userData, 'logs', 'notreda.log');

const productName = JSON.parse(readFileSync(path.join(root, 'apps', 'desktop', 'package.json'), 'utf8')).productName;
const standardProfile = process.env.APPDATA ? path.join(process.env.APPDATA, productName) : null;
const standardProfileExisted = standardProfile !== null && existsSync(standardProfile);

const environment = { ...process.env, NOTREDA_USER_DATA_DIR: userData };
for (const name of ['ELECTRON_RUN_AS_NODE', 'NOTREDA_DEV_SERVER_URL', 'NOTREDA_E2E_OFFSCREEN', 'NOTREDA_E2E_SHELL_ONLY', 'NOTREDA_E2E_SAMPLES_DIR']) delete environment[name];

const started = Date.now();
// windowsHide: the window of this check does not appear on the desktop of whoever runs it.
const child = spawn(executable, [projectFile], { env: environment, stdio: 'ignore', windowsHide: true, cwd: workDir });
let exitCode = null;
child.on('exit', (code) => {
  exitCode = code ?? -1;
});

const readLog = () => (existsSync(logFile) ? readFileSync(logFile, 'utf8') : '');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const find = (log, pattern) => pattern.exec(log);

const TIMEOUT_MS = 90_000;
const LIBRARY_LINE = /\[(?:renderer:)?library\] Component library: (\d+) definitions accepted, (\d+) rejected/g;
/** The last report of the library in the log: the core library reports first, the complete library after it. */
const lastLibraryLine = (text) => [...text.matchAll(LIBRARY_LINE)].pop() ?? null;
const CIRCUITS_LINE = /\[circuits\] Circuit library: (\d+) circuits in (\d+) categories/;
let log = '';
let secondsToModules = null;
let secondsToScene = null;
let secondsToLibrary = null;
while (Date.now() - started < TIMEOUT_MS && exitCode === null) {
  await sleep(500);
  log = readLog();
  if (secondsToModules === null && /\[(?:renderer:)?modules\] Modules: /.test(log)) secondsToModules = (Date.now() - started) / 1000;
  if (secondsToScene === null && /\[(?:renderer:)?engine3d\] Scene: /.test(log)) secondsToScene = (Date.now() - started) / 1000;
  if (secondsToLibrary === null && Number(lastLibraryLine(log)?.[1]) >= expectedDefinitions) secondsToLibrary = (Date.now() - started) / 1000;
  if (secondsToScene !== null && secondsToLibrary !== null && (expectedCircuits === null || CIRCUITS_LINE.test(log))) break;
}
// Give the application a moment to finish what it was writing, then read the log for the last time.
await sleep(1500);
log = readLog();
const ranFor = (Date.now() - started) / 1000;
const aliveAtEnd = exitCode === null;

// Close the application: first the way a user closes a window, then by ending the process.
if (aliveAtEnd) {
  spawnSync('taskkill', ['/PID', String(child.pid)], { stdio: 'ignore' });
  for (let waited = 0; waited < 8000 && exitCode === null; waited += 250) await sleep(250);
  if (exitCode === null) {
    child.kill();
    for (let waited = 0; waited < 5000 && exitCode === null; waited += 250) await sleep(250);
  }
}
await sleep(500);

const modulesLine = find(log, /\[(?:renderer:)?modules\] Modules: (.*)/)?.[1] ?? '';
const modules = modulesLine.split(', ').filter(Boolean).map((entry) => {
  const match = /^(\S+)@(\S+) (\S+)$/.exec(entry.trim());
  return match ? { id: match[1], version: match[2], status: match[3] } : { id: entry, version: '?', status: '?' };
});
const library = lastLibraryLine(log);
const circuits = find(log, CIRCUITS_LINE);
const scene = find(log, /\[(?:renderer:)?engine3d\] Scene: (\d+) components \((\d+) with model\), (\d+) wires, (\d+) models loaded \((\d+) kB\), (\d+) triangles, (\d+) draw calls, (\d+)x(\d+) @([\d.]+), quality (\w+), graphics: (.*)/);
const problems = log.split(/\r?\n/).filter((line) => / (ERROR|WARN ) \[/.test(line));
const startup = find(log, /\[startup\] Window ready after (\d+) ms \(app ready after (\d+) ms\)/);
const runtime = find(log, /\[startup\] Arc Labs (\S+) — Electron (\S+), Chromium (\S+), Node (\S+); packaged=(\w+)/);

const checks = [
  { name: 'the application was still running when the check ended', ok: aliveAtEnd },
  { name: 'the application reports itself as packaged', ok: runtime !== null && runtime[5] === 'true' },
  { name: 'four modules are active', ok: modules.length === 4 && modules.every((module) => module.status === 'active') },
  {
    name: `the component library has ${expectedDefinitions} definitions (${coreDefinitions} of the core library, ${expansionDefinitions} of the expansion packages), none rejected`,
    ok: library !== null && Number(library[1]) === expectedDefinitions && Number(library[2]) === 0,
  },
  { name: `the project given on the command line is shown in 3D (${expectedComponents} components, all with their model)`, ok: scene !== null && Number(scene[1]) === expectedComponents && Number(scene[2]) === expectedComponents },
  ...(expectedCircuits === null
    ? []
    : [
        {
          name: `the circuit library has ${expectedCircuits.circuits.length} circuits in ${expectedCircuits.categories.length} categories`,
          ok: circuits !== null && Number(circuits[1]) === expectedCircuits.circuits.length && Number(circuits[2]) === expectedCircuits.categories.length,
        },
      ]),
  { name: 'the log contains no warning and no error', ok: problems.length === 0 },
  { name: 'the standard profile folder of the user was not created', ok: standardProfile === null || existsSync(standardProfile) === standardProfileExisted },
];

const report = {
  verifiedAt: new Date().toISOString(),
  executable: executable.startsWith(root) ? path.relative(root, executable).replaceAll('\\', '/') : path.basename(path.dirname(executable)) + '/' + path.basename(executable),
  executableBytes: statSync(executable).size,
  project: `examples/${EXAMPLE}`,
  application: runtime ? { version: runtime[1], electron: runtime[2].replace(/,$/, ''), chromium: runtime[3].replace(/,$/, ''), node: runtime[4].replace(/;$/, ''), packaged: runtime[5] === 'true' } : null,
  startup: startup ? { windowReadyMs: Number(startup[1]), appReadyMs: Number(startup[2]) } : null,
  secondsToModules: secondsToModules === null ? null : Math.round(secondsToModules * 10) / 10,
  secondsToScene: secondsToScene === null ? null : Math.round(secondsToScene * 10) / 10,
  secondsToLibrary: secondsToLibrary === null ? null : Math.round(secondsToLibrary * 10) / 10,
  observedSeconds: Math.round(ranFor * 10) / 10,
  modules,
  library: library ? { accepted: Number(library[1]), rejected: Number(library[2]), expected: expectedDefinitions, core: coreDefinitions, expansions: expansionDefinitions } : null,
  circuits: circuits ? { circuits: Number(circuits[1]), categories: Number(circuits[2]), expected: expectedCircuits?.circuits.length ?? null } : null,
  scene: scene
    ? {
        components: Number(scene[1]),
        componentsWithModel: Number(scene[2]),
        wires: Number(scene[3]),
        modelsLoaded: Number(scene[4]),
        modelKiloBytes: Number(scene[5]),
        triangles: Number(scene[6]),
        drawCalls: Number(scene[7]),
        size: `${scene[8]}x${scene[9]}`,
        pixelRatio: Number(scene[10]),
        quality: scene[11],
        graphics: scene[12].trim(),
      }
    : null,
  warningsAndErrors: problems,
  closedBy: exitCode === null ? 'still running' : 'closed',
  checks,
  passed: checks.every((check) => check.ok),
  log: log.split(/\r?\n/).filter(Boolean),
};
writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

try {
  rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
} catch {
  console.warn(`could not remove ${workDir}`);
}

for (const check of checks) console.log(`${check.ok ? 'ok  ' : 'FAIL'} ${check.name}`);
console.log(`modules after ${report.secondsToModules} s, scene after ${report.secondsToScene} s, complete library after ${report.secondsToLibrary} s; report: ${path.relative(root, reportFile)}`);
if (!report.passed) {
  console.log(log);
  process.exit(1);
}
