#!/usr/bin/env node
/**
 * Runs the unit, integration and accuracy tests of every workspace and of tests/ and stores what
 * they reported: tests/results/unit-integration-summary.json. The test report of the product is
 * generated from this file and from the summary of the end-to-end run, so that no number in it
 * is typed by hand.
 *
 *   node scripts/collect-test-results.mjs
 *
 * Exit code 1 when a test failed.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SUITES = [
  { id: '@notreda/core', folder: 'packages/core', origin: 'PC 1', arguments: '' },
  { id: '@notreda/engine3d', folder: 'packages/engine3d', origin: 'PC 2', arguments: '' },
  { id: '@notreda/components', folder: 'packages/components', origin: 'PC 3', arguments: '' },
  { id: '@notreda/simulation', folder: 'packages/simulation', origin: 'PC 4', arguments: '' },
  { id: '@notreda/pcb-schematic', folder: 'packages/pcb-schematic', origin: 'PC 5', arguments: '' },
  { id: '@notreda/desktop', folder: 'apps/desktop', origin: 'PC 1 (shell) + integration', arguments: '' },
  { id: 'tests/ (cross-module)', folder: '.', origin: 'integration', arguments: '--config tests/vitest.config.ts', listTests: true },
];

const workDir = mkdtempSync(path.join(os.tmpdir(), 'notreda-tests-'));
const suites = [];
let failed = false;
for (const [index, suite] of SUITES.entries()) {
  const cwd = path.join(root, suite.folder);
  const output = path.join(workDir, `suite-${index}.json`);
  const started = Date.now();
  const outcome = spawnSync(`npx vitest run ${suite.arguments} --reporter=json --outputFile="${output}"`, { cwd, shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  let report;
  try {
    report = JSON.parse(readFileSync(output, 'utf8'));
  } catch {
    console.error(`${suite.id}: no result file (exit code ${outcome.status})\n${(outcome.stderr || outcome.stdout || '').slice(-2000)}`);
    failed = true;
    suites.push({ id: suite.id, folder: suite.folder, origin: suite.origin, error: 'the test run produced no result', seconds });
    continue;
  }
  const files = report.testResults.map((file) => {
    const relative = path.relative(cwd, file.name).replaceAll('\\', '/');
    const tests = file.assertionResults;
    const entry = {
      file: relative,
      tests: tests.length,
      passed: tests.filter((test) => test.status === 'passed').length,
      failed: tests.filter((test) => test.status === 'failed').length,
      skipped: tests.filter((test) => test.status !== 'passed' && test.status !== 'failed').length,
    };
    if (suite.listTests) entry.names = tests.map((test) => ({ name: test.fullName.trim(), status: test.status, ms: Math.round(test.duration ?? 0) }));
    return entry;
  });
  files.sort((a, b) => a.file.localeCompare(b.file));
  const entry = {
    id: suite.id,
    folder: suite.folder,
    origin: suite.origin,
    files: files.length,
    tests: report.numTotalTests,
    passed: report.numPassedTests,
    failed: report.numFailedTests,
    skipped: report.numPendingTests + (report.numTodoTests ?? 0),
    seconds,
    byFile: files,
    failedTests: report.testResults.flatMap((file) => file.assertionResults.filter((test) => test.status === 'failed').map((test) => `${path.relative(cwd, file.name).replaceAll('\\', '/')}: ${test.fullName.trim()}`)),
  };
  if (entry.failed > 0 || report.success === false) failed = true;
  suites.push(entry);
  console.log(`${suite.id.padEnd(26)} ${String(entry.passed).padStart(5)} passed  ${String(entry.failed).padStart(3)} failed  ${String(entry.skipped).padStart(3)} skipped  ${String(entry.files).padStart(3)} files  ${seconds} s`);
}
rmSync(workDir, { recursive: true, force: true });

const total = (key) => suites.reduce((sum, suite) => sum + (suite[key] ?? 0), 0);
const summary = {
  recordedAt: new Date().toISOString(),
  runner: 'vitest',
  node: process.version,
  total: { suites: suites.length, files: total('files'), tests: total('tests'), passed: total('passed'), failed: total('failed'), skipped: total('skipped') },
  suites,
};
const target = path.join(root, 'tests', 'results', 'unit-integration-summary.json');
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
console.log(`\n${summary.total.passed} passed, ${summary.total.failed} failed, ${summary.total.skipped} skipped in ${summary.total.files} files -> tests/results/unit-integration-summary.json`);
process.exit(failed ? 1 : 0);
