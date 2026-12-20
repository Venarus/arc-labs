#!/usr/bin/env node
/**
 * Runs the end-to-end tests against the built application (dist-e2e + dist)
 * and stores the results of that run in tests/results/:
 *   e2e-results.xml   JUnit report (machine-readable)
 *   e2e-output.txt    the readable test list exactly as printed
 *
 * The tests drive the real Electron application. Windows are created
 * off-screen and are never focused, so the run does not disturb other work.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const required of ['dist-e2e/main/main.cjs', 'dist/main/main.cjs', 'dist/lib/notreda-core.js']) {
  if (!existsSync(path.join(root, required))) {
    console.error(`${required} is missing. Run "npm run test:e2e" (it builds everything first).`);
    process.exit(1);
  }
}
const results = path.join(root, 'tests', 'results');
mkdirSync(results, { recursive: true });
const textReport = path.join(results, 'e2e-output.txt');
const selected = process.argv.slice(2);
const files = (selected.length > 0 ? selected : readdirSync(path.join(root, 'tests', 'e2e')).filter((name) => name.endsWith('.test.mjs')).sort()).map((name) =>
  path.isAbsolute(name) ? name : path.join('tests', 'e2e', path.basename(name)),
);

// Recorded before the first application start, so the tests can prove that a run which uses
// its own data folder never creates the standard per-user profile folder of the product.
const productName = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).productName;
const standardProfile = process.env.APPDATA ? path.join(process.env.APPDATA, productName) : null;
const environment = {
  ...process.env,
  NOTREDA_E2E_STANDARD_PROFILE_EXISTED: standardProfile !== null && existsSync(standardProfile) ? '1' : '0',
};

const child = spawn(
  process.execPath,
  [
    '--test',
    '--test-concurrency=1',
    '--test-timeout=180000',
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    '--test-reporter=spec',
    `--test-reporter-destination=${textReport}`,
    '--test-reporter=junit',
    `--test-reporter-destination=${path.join(results, 'e2e-results.xml')}`,
    ...files,
  ],
  { cwd: root, stdio: 'inherit', env: environment },
);
child.on('exit', (code) => {
  // The text report is written with the colours of the terminal; store it as plain text.
  if (existsSync(textReport)) {
    writeFileSync(textReport, readFileSync(textReport, 'utf8').replace(/\u001b\[[0-9;]*m/g, ''), 'utf8');
  }
  process.exit(code ?? 1);
});
