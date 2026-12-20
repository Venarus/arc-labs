// Runs the Vitest suite and writes tests/reports/vitest_results.json for scripts/build_reports.py.
//
//   npm run test:report
//
// Vitest's JSON reporter stores absolute file names. They are rewritten here relative to the project
// root, so the report says nothing about the computer it was produced on and stays valid after the
// folder is moved. The exit code is the exit code of the test run.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const reportPath = resolve(root, 'tests', 'reports', 'vitest_results.json');
const vitestEntry = resolve(root, 'node_modules', 'vitest', 'vitest.mjs');

if (!existsSync(vitestEntry)) {
  console.error('vitest is not installed - run "npm ci" first');
  process.exit(1);
}
mkdirSync(dirname(reportPath), { recursive: true });

const run = spawnSync(
  process.execPath,
  [vitestEntry, 'run', '--reporter=default', '--reporter=json', `--outputFile.json=${reportPath}`],
  { cwd: root, stdio: 'inherit' },
);

function escapeForRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Matches the project root in a JSON text, whatever separator style or drive-letter case was used. */
function projectRootPattern() {
  const separator = '(?:/|\\\\\\\\|\\\\)';
  const segments = root.split(/[\\/]+/).filter((segment) => segment.length > 0).map(escapeForRegExp);
  const leading = root.startsWith('/') ? separator : '';
  return new RegExp(`(?:file:/{2,3})?${leading}${segments.join(separator)}${separator}?`, 'gi');
}

if (existsSync(reportPath)) {
  const original = readFileSync(reportPath, 'utf8');
  const portable = original.replace(projectRootPattern(), '');
  JSON.parse(portable); // fail loudly rather than leave a damaged report behind
  writeFileSync(reportPath, portable, 'utf8');
  console.log(`test report: ${reportPath.slice(root.length + 1).replaceAll('\\', '/')}`);
} else {
  console.error('vitest did not write a JSON report');
}

process.exit(run.status ?? 1);
