#!/usr/bin/env node
/**
 * Runs the end-to-end tests against the built application and stores the results of the run:
 *
 *   tests/e2e/results/e2e-results.xml   JUnit report (machine-readable)
 *   tests/e2e/results/e2e-output.txt    the test list exactly as printed
 *   tests/e2e/results/e2e-summary.json  counts per file, read by the report generator
 *
 * The tests drive the real Electron application: `apps/desktop/dist-e2e` (the product code with
 * the test hook) and `apps/desktop/dist` (the product build itself). Windows are created
 * off-screen and are never focused, so a run does not disturb other work on the computer.
 *
 *   node scripts/run-e2e.mjs                 all tests
 *   node scripts/run-e2e.mjs product         the tests of one folder
 *   node scripts/run-e2e.mjs shell/03        the files whose path contains the text
 *   node scripts/run-e2e.mjs --no-build ...  use the existing builds
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appRoot = path.join(root, 'apps', 'desktop');
const args = process.argv.slice(2);
const build = !args.includes('--no-build');
const filters = args.filter((argument) => !argument.startsWith('--'));

/** Runs one command line in the shell (npm is a .cmd file on Windows and needs it). */
function run(commandLine, cwd) {
  const outcome = spawnSync(commandLine, { cwd, stdio: 'inherit', shell: true });
  if (outcome.status !== 0) {
    console.error(`"${commandLine}" failed`);
    process.exit(outcome.status ?? 1);
  }
}

if (build) {
  // The product build and the test build are made from the same sources, one after the other.
  run('npm run build -w @notreda/desktop', root);
  run('npm run build:e2e -w @notreda/desktop', root);
  run('npm run build:web', root);
}
for (const required of ['dist-e2e/main/main.cjs', 'dist/main/main.cjs', 'dist-web/index.html']) {
  if (!existsSync(path.join(appRoot, required))) {
    console.error(`apps/desktop/${required} is missing. Run "npm run test:e2e" without --no-build.`);
    process.exit(1);
  }
}
for (const required of ['packages/core/dist/lib/notreda-core.js', 'assets/catalog/COMPONENT_CATALOG.json']) {
  if (!existsSync(path.join(root, required))) {
    console.error(`${required} is missing. Run "npm run build" first.`);
    process.exit(1);
  }
}

const testRoot = path.join(root, 'tests', 'e2e');
const files = [];
for (const folder of ['shell', 'product']) {
  const directory = path.join(testRoot, folder);
  if (!existsSync(directory)) continue;
  for (const name of readdirSync(directory).filter((entry) => entry.endsWith('.test.mjs')).sort()) {
    const relative = path.posix.join('tests', 'e2e', folder, name);
    if (filters.length === 0 || filters.some((filter) => relative.includes(filter.replaceAll('\\', '/')))) files.push(relative);
  }
}
if (files.length === 0) {
  console.error(`No test file matches ${JSON.stringify(filters)}`);
  process.exit(1);
}

const results = path.join(testRoot, 'results');
mkdirSync(results, { recursive: true });
const textReport = path.join(results, filters.length === 0 ? 'e2e-output.txt' : 'e2e-output.partial.txt');
const junitReport = path.join(results, filters.length === 0 ? 'e2e-results.xml' : 'e2e-results.partial.xml');

// Recorded before the first application start, so the tests can prove that a run which uses
// its own data folder never creates the standard per-user profile folder of the product.
const productName = JSON.parse(readFileSync(path.join(appRoot, 'package.json'), 'utf8')).productName;
const standardProfile = process.env.APPDATA ? path.join(process.env.APPDATA, productName) : null;
const environment = {
  ...process.env,
  NOTREDA_E2E_STANDARD_PROFILE_EXISTED: standardProfile !== null && existsSync(standardProfile) ? '1' : '0',
};

const started = Date.now();
const child = spawn(
  process.execPath,
  [
    '--test',
    '--test-concurrency=1',
    '--test-timeout=300000',
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    '--test-reporter=spec',
    `--test-reporter-destination=${textReport}`,
    '--test-reporter=junit',
    `--test-reporter-destination=${junitReport}`,
    ...files,
  ],
  { cwd: root, stdio: 'inherit', env: environment },
);
/** Paths inside the reports are relative to the repository: the folder of the user is nobody's business. */
const withoutRoot = (text) => text.replaceAll(`${pathToFileURL(root).href}/`, '').replaceAll(`${root}${path.sep}`, '').replaceAll(`${root.replaceAll('\\', '/')}/`, '');

child.on('exit', (code) => {
  // The text report is written with the colours of the terminal; store it as plain text.
  if (existsSync(textReport)) {
    writeFileSync(textReport, withoutRoot(readFileSync(textReport, 'utf8').replace(/\u001b\[[0-9;]*m/g, '')), 'utf8');
  }
  if (existsSync(junitReport)) {
    // Counts per test file, taken from the JUnit report of this run.
    const xml = withoutRoot(readFileSync(junitReport, 'utf8'));
    writeFileSync(junitReport, xml, 'utf8');
    const cases = [...xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)].map((match) => {
      const attributes = match[1] ?? '';
      const body = match[3] ?? '';
      const read = (name) => new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
      const status = /<failure\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed';
      return { name: read('name'), file: read('file').replaceAll('\\', '/').split('tests/e2e/').pop() ?? '', seconds: Number(read('time')) || 0, status };
    });
    const byFile = {};
    for (const entry of cases) {
      const bucket = (byFile[entry.file] ??= { passed: 0, failed: 0, skipped: 0, seconds: 0 });
      bucket[entry.status] += 1;
      bucket.seconds = Math.round((bucket.seconds + entry.seconds) * 10) / 10;
    }
    const total = { passed: 0, failed: 0, skipped: 0 };
    for (const entry of cases) total[entry.status] += 1;
    const summary = {
      recordedAt: new Date().toISOString(),
      complete: filters.length === 0,
      files,
      durationSeconds: Math.round((Date.now() - started) / 100) / 10,
      exitCode: code ?? 1,
      total,
      byFile,
      failed: cases.filter((entry) => entry.status === 'failed').map((entry) => `${entry.file}: ${entry.name}`),
    };
    writeFileSync(path.join(results, filters.length === 0 ? 'e2e-summary.json' : 'e2e-summary.partial.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    console.log(`\nE2E: ${total.passed} passed, ${total.failed} failed, ${total.skipped} skipped in ${summary.durationSeconds} s`);
  }
  process.exit(code ?? 1);
});
