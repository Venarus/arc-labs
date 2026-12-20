// @ts-check
/**
 * Tries @notreda/engine3d inside the real application of @notreda/core WITHOUT touching the
 * core folder: everything happens in a private copy.
 *
 *   node scripts/core-trial.mjs                       (npm run core:trial)
 *   node scripts/core-trial.mjs --core <folder>       core folder (default: ../NOTREDA_LABS_PC01)
 *   node scripts/core-trial.mjs --work <folder>       where the copy is made (default: a temporary folder)
 *   node scripts/core-trial.mjs --keep                keep the copy afterwards (to start the application by hand)
 *   node scripts/core-trial.mjs --core-e2e            also run the core's own end-to-end tests in the copy
 *                                                     (twice, about five minutes more)
 *
 * Steps, each with its result in tests/e2e/core-trial.json:
 *   1. copy the core (sources only: no node_modules, no build output)
 *   2. npm ci in the copy                              (needs the npm registry or a filled npm cache)
 *   3. npm pack of this package                        (the tarball is what gets installed, as after a hand-over)
 *   4. scripts/install-into-core.mjs --apply --core <copy>      (the one adapter file)
 *   5. npm install <tarball> in the copy
 *   6. the core's own type check and unit tests, with the adapter in place
 *   7. the core's builds (product build, build with test hook, library)
 *      [--core-e2e: the core's own end-to-end tests, engine adapter only]
 *   8. the temporary test library (second adapter file + assets), type check and builds again
 *   9. scripts/e2e-core-app.mjs against the copy       (the engine in the running application)
 *      [--core-e2e: the core's own end-to-end tests, engine + temporary test library]
 *
 * The original core folder is only read. The copy is removed at the end unless --keep is given.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const flag = (/** @type {string} */ name) => args.includes(`--${name}`);
const value = (/** @type {string} */ name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

const sourceCore = resolve(value('core') ?? join(packageRoot, '..', 'NOTREDA_LABS_PC01'));
const keep = flag('keep');
const withCoreE2E = flag('core-e2e');
const RESULT_FILE = join(packageRoot, 'tests', 'e2e', 'core-trial.json');
const NOT_COPIED = new Set(['node_modules', 'dist', 'dist-e2e', 'release', '.git']);
const ANSI = /\u001b\[[0-9;]*m/g;

/** @type {Array<{ step: string, ok: boolean, durationMs: number, detail?: unknown }>} */
const steps = [];
let failed = false;

/**
 * Runs a command and returns its exit code and output. On Windows npm and npx are command
 * files, so they go through the shell; arguments with spaces are quoted.
 * @param {string} command @param {string[]} commandArgs @param {string} cwd
 */
function run(command, commandArgs, cwd) {
  const options = { cwd, encoding: /** @type {const} */ ('utf8'), maxBuffer: 64 * 1024 * 1024 };
  const viaShell = process.platform === 'win32' && (command === 'npm' || command === 'npx');
  let result;
  if (viaShell) {
    const quote = (/** @type {string} */ entry) => (/[\s"]/.test(entry) ? `"${entry.replace(/"/g, '\\"')}"` : entry);
    result = spawnSync([command, ...commandArgs.map(quote)].join(' '), { ...options, shell: true });
  } else {
    result = spawnSync(command, commandArgs, options);
  }
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.replace(ANSI, '');
  return { code: result.status ?? 1, output };
}

/** @param {string} name @param {() => Promise<unknown> | unknown} action */
async function step(name, action) {
  if (failed) {
    return;
  }
  const began = Date.now();
  process.stdout.write(`${name} ... `);
  try {
    const detail = await action();
    steps.push({ step: name, ok: true, durationMs: Date.now() - began, ...(detail === undefined ? {} : { detail }) });
    console.log(`ok (${((Date.now() - began) / 1000).toFixed(1)} s)`);
  } catch (error) {
    failed = true;
    const message = error instanceof Error ? error.message : String(error);
    steps.push({ step: name, ok: false, durationMs: Date.now() - began, detail: message.slice(-3000) });
    console.log('FAILED');
    console.log(message.split('\n').slice(-25).join('\n'));
  }
}

/** @param {{ code: number, output: string }} result @param {string} what */
function mustSucceed(result, what) {
  if (result.code !== 0) {
    throw new Error(`${what} ended with exit code ${result.code}\n${result.output.slice(-2500)}`);
  }
}

if (!existsSync(join(sourceCore, 'package.json')) || JSON.parse(await readFile(join(sourceCore, 'package.json'), 'utf8')).name !== '@notreda/core') {
  console.error(`Not the folder of @notreda/core: ${sourceCore}. Use --core <folder>.`);
  process.exit(2);
}
if (!existsSync(join(packageRoot, 'dist', 'core.js'))) {
  console.error('This package is not built yet (dist/core.js is missing). Run "npm run build:lib" first.');
  process.exit(2);
}

const workRoot = value('work') ? resolve(/** @type {string} */ (value('work'))) : await mkdtemp(join(os.tmpdir(), 'notreda-core-trial-'));
const trialCore = join(workRoot, basename(sourceCore));
if (existsSync(trialCore)) {
  console.error(`${trialCore} already exists. Remove it or choose another --work folder.`);
  process.exit(2);
}
await mkdir(workRoot, { recursive: true });
console.log(`core (read only): ${sourceCore}`);
console.log(`trial copy:       ${trialCore}\n`);

let tarball = '';

function buildCore() {
  for (const variant of [[], ['--e2e'], ['--lib']]) {
    mustSucceed(run(process.execPath, ['scripts/build.mjs', ...variant], trialCore), `scripts/build.mjs ${variant.join(' ')}`);
  }
}

/**
 * Runs the end-to-end tests of the core in the copy and sorts the failures by test file.
 * Nothing is judged here: the tests were written for a core in which no module is installed,
 * and the summary shows which of them notice that one is.
 */
async function runCoreEndToEnd() {
  const result = run(process.execPath, ['scripts/run-e2e.mjs'], trialCore);
  const count = (/** @type {string} */ label) => Number(new RegExp(`ℹ ${label} (\\d+)`).exec(result.output)?.[1] ?? Number.NaN);
  const failedNames = new Set(
    result.output
      .split('\n')
      .map((line) => /^\s*✖ (.+?) \(\d+(?:\.\d+)?ms\)\s*$/.exec(line)?.[1])
      .filter((name) => typeof name === 'string'),
  );
  /** @type {Record<string, { total: number, failed: number, failedTests: string[] }>} */
  const files = {};
  const directory = join(trialCore, 'tests', 'e2e');
  for (const file of (await readdir(directory)).filter((name) => name.endsWith('.test.mjs')).sort()) {
    const names = Array.from((await readFile(join(directory, file), 'utf8')).matchAll(/^test\((['"`])(.+?)\1,/gm), (match) => /** @type {string} */ (match[2]));
    const failedTests = names.filter((name) => failedNames.has(name));
    files[file] = { total: names.length, failed: failedTests.length, failedTests };
  }
  return { total: count('tests'), passed: count('pass'), failed: count('fail'), files };
}
/** @type {Record<string, unknown>} */
const coreChecks = {};

try {
  await step('copy the core', async () => {
    let files = 0;
    await cp(sourceCore, trialCore, {
      recursive: true,
      filter: (source) => {
        const keepIt = !NOT_COPIED.has(basename(source));
        if (keepIt) {
          files += 1;
        }
        return keepIt;
      },
    });
    return { entries: files };
  });

  await step('npm ci in the copy', () => {
    const result = run('npm', ['ci', '--no-audit', '--no-fund'], trialCore);
    mustSucceed(result, 'npm ci');
    return { summary: /added \d+ packages[^\n]*/.exec(result.output)?.[0] ?? null };
  });

  await step('npm pack of this package', async () => {
    const result = run('npm', ['pack', '--pack-destination', workRoot], packageRoot);
    mustSucceed(result, 'npm pack');
    const packed = (await readdir(workRoot)).find((name) => name.endsWith('.tgz'));
    if (!packed) {
      throw new Error('npm pack wrote no tarball');
    }
    tarball = join(workRoot, packed);
    return { tarball: packed };
  });

  await step('install the adapter file into the copy', () => {
    const result = run(process.execPath, [join(packageRoot, 'scripts', 'install-into-core.mjs'), '--apply', '--core', trialCore], packageRoot);
    mustSucceed(result, 'install-into-core');
    return { actions: result.output.split('\n').filter((line) => line.startsWith('done: ')).map((line) => line.replace(/^done: copy .* -> /, '')) };
  });

  await step('npm install <tarball> in the copy', async () => {
    const result = run('npm', ['install', '--no-audit', '--no-fund', tarball], trialCore);
    mustSucceed(result, 'npm install');
    const manifest = JSON.parse(await readFile(join(trialCore, 'package.json'), 'utf8'));
    return { dependency: manifest.dependencies?.['@notreda/engine3d'] ?? null };
  });

  await step('type check of the core with the engine adapter', () => {
    const result = run('npm', ['run', 'typecheck'], trialCore);
    coreChecks.typecheckWithEngine = result.code === 0 ? 'no errors' : result.output.slice(-2000);
    mustSucceed(result, 'the type check of the core');
  });

  await step('unit tests of the core with the engine installed', async () => {
    // The core configures its own JSON report (tests/results/unit-results.json of the copy).
    const requested = join(workRoot, 'core-unit.json');
    const configured = join(trialCore, 'tests', 'results', 'unit-results.json');
    await rm(configured, { force: true });
    const result = run('npx', ['vitest', 'run', '--reporter=json', `--outputFile.json=${requested}`], trialCore);
    const report = [requested, configured].find((file) => existsSync(file));
    /** @type {any} */
    const json = report ? JSON.parse(await readFile(report, 'utf8')) : null;
    if (!json) {
      throw new Error(`the unit tests of the core wrote no report\n${result.output.slice(-2000)}`);
    }
    const failedTests = json.testResults.flatMap((/** @type {any} */ suite) =>
      suite.assertionResults.filter((/** @type {any} */ entry) => entry.status === 'failed').map((/** @type {any} */ entry) => entry.fullName),
    );
    coreChecks.unitTests = { total: json.numTotalTests, passed: json.numPassedTests, failed: json.numFailedTests, failedTests };
    // A failing test of the core does not stop the trial: it is recorded and shown. The core
    // has a test that expects every dependency to be an exact version number, which a module
    // installed from a folder or a tarball cannot be.
    return coreChecks.unitTests;
  });

  await step('builds of the core (product, test hook, library)', buildCore);

  if (withCoreE2E) {
    await step("the core's own end-to-end tests with the engine adapter (they were written for a core without modules)", async () => {
      coreChecks.endToEndWithEngine = await runCoreEndToEnd();
      return coreChecks.endToEndWithEngine;
    });
  }

  await step('install the temporary test library into the copy', () => {
    const result = run(process.execPath, [join(packageRoot, 'scripts', 'install-into-core.mjs'), '--apply', '--test-library', '--core', trialCore], packageRoot);
    mustSucceed(result, 'install-into-core --test-library');
    return { actions: result.output.split('\n').filter((line) => line.startsWith('done: ')).length };
  });

  await step('type check of the core with both adapter files', () => {
    const result = run('npm', ['run', 'typecheck'], trialCore);
    coreChecks.typecheckWithEngineAndTestLibrary = result.code === 0 ? 'no errors' : result.output.slice(-2000);
    mustSucceed(result, 'the type check of the core');
  });

  await step('builds of the core with the test library', buildCore);

  await step('the engine in the running application (scripts/e2e-core-app.mjs)', async () => {
    const result = run(process.execPath, [join(packageRoot, 'scripts', 'e2e-core-app.mjs'), '--core', trialCore], packageRoot);
    const lines = result.output.split('\n').filter((line) => /^(ok|FAIL) /.test(line));
    const summary = /\d+ passed, \d+ failed[^\n]*/.exec(result.output)?.[0] ?? null;
    if (result.code !== 0) {
      throw new Error(`in-application trial: ${summary ?? 'no summary'}\n${result.output.slice(-2500)}`);
    }
    return { summary, tests: lines.length };
  });

  if (withCoreE2E) {
    await step("the core's own end-to-end tests with engine and temporary test library", async () => {
      coreChecks.endToEndWithEngineAndTestLibrary = await runCoreEndToEnd();
      return coreChecks.endToEndWithEngineAndTestLibrary;
    });
  }
} finally {
  const corePackage = JSON.parse(await readFile(join(sourceCore, 'package.json'), 'utf8'));
  const ownPackage = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
  const summary = {
    generator: 'scripts/core-trial.mjs',
    finishedAt: new Date().toISOString(),
    ok: !failed,
    core: { name: corePackage.name, version: corePackage.version, folder: basename(sourceCore), modified: false },
    engine: { name: ownPackage.name, version: ownPackage.version, installedFrom: tarball ? basename(tarball) : null },
    environment: { node: process.version, os: `${os.type()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model ?? 'unknown' },
    coreChecks,
    steps,
  };
  await writeFile(RESULT_FILE, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  if (keep) {
    console.log(`\nThe copy was kept: ${trialCore}`);
    console.log('  start the application there with:  npm run start      (or: npm run dev)');
  } else {
    await rm(workRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {
      console.log(`\nThe trial folder could not be removed completely: ${workRoot}`);
    });
  }
  console.log(`\n${failed ? 'TRIAL FAILED' : 'Trial passed'} - details in tests/e2e/core-trial.json`);
}
process.exit(failed ? 1 : 0);
