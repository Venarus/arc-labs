/**
 * Consumer smoke test (npm run test:consumer).
 *
 * Checks the BUILT package the way a host application consumes it:
 *   1. the headless entry runs in plain Node.js (ERC, DRC, export of an example);
 *   2. a small host (tests/consumer) that imports only the public entry points
 *      type-checks against dist/types;
 *   3. Vite bundles that host: the worker entry becomes its own chunk and
 *      Three.js stays out of everything that is loaded at start-up;
 *   4. the bundle runs in Electron under the strict Content-Security-Policy:
 *      editors mount, DRC and export run in the worker, Three.js is fetched
 *      only when the 3D viewer is mounted.
 *
 * Requires `npm run build` (dist) first. Result: tests/consumer/consumer-results.json
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const consumer = join(root, 'tests', 'consumer');
const out = join(root, 'dist-consumer');
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok: Boolean(ok), detail: detail ?? null });
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
};

if (!existsSync(join(root, 'dist', 'index.js')) || !existsSync(join(root, 'dist', 'types', 'index.d.ts'))) {
  console.error('dist is missing: run "npm run build" first.');
  process.exit(1);
}

// 1. Headless entry in plain Node.js, resolved through the "exports" map of package.json.
{
  const api = await import('@notreda/pcb-schematic');
  const snapshot = JSON.parse(readFileSync(join(root, 'examples', 'ne555-oscillator', 'project.json'), 'utf8'));
  const module = api.createPcbSchematicModule({ mode: 'controlled' });
  const loaded = module.loadProject(snapshot);
  const erc = module.runErc();
  const drc = await module.runDrc().promise;
  const pack = await module.exportManufacturing({ creationDate: '2026-12-02T00:00:00Z' }).promise;
  const committed = readFileSync(join(root, 'examples', 'ne555-oscillator', 'manufacturing', 'NE555_Osilator.GTL'), 'utf8');
  const top = pack.files.find((file) => file.name.endsWith('.GTL'));
  module.dispose();
  check('node: headless entry loads through package.json "exports"', typeof api.createPcbSchematicModule === 'function', `version ${api.MODULE_VERSION}`);
  check('node: example project loads, ERC and DRC are clean', loaded.ok && erc.errorCount === 0 && drc.errorCount === 0 && drc.unroutedCount === 0, {
    ercErrors: erc.errorCount,
    drcErrors: drc.errorCount,
    unrouted: drc.unroutedCount,
  });
  check('node: exported top copper equals the committed example file', top !== undefined && top.content === committed, `${pack.files.length} files`);
}

// 2. Types of the public entry points.
{
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  const run = spawnSync(process.execPath, [tsc, '-p', join(consumer, 'tsconfig.json'), '--noEmit'], { cwd: root, encoding: 'utf8' });
  check('types: the host type-checks against dist/types', run.status === 0, run.status === 0 ? undefined : `${run.stdout}${run.stderr}`.trim().slice(0, 1500));
}

// 3. Bundle the host with Vite.
rmSync(out, { recursive: true, force: true });
await build({
  configFile: false,
  root: consumer,
  base: './',
  logLevel: 'warn',
  plugins: [react()],
  worker: { format: 'es' },
  build: { outDir: out, emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 2000 },
});
const assets = readdirSync(join(out, 'assets'));
const sizes = Object.fromEntries(assets.map((name) => [name, statSync(join(out, 'assets', name)).size]));
const html = readFileSync(join(out, 'index.html'), 'utf8');
const entry = /<script[^>]+src="\.\/assets\/([^"]+)"/.exec(html)?.[1];
const text = (name) => readFileSync(join(out, 'assets', name), 'utf8');
/** Files that are fetched before any user action: the entry and everything it imports statically. */
const eager = new Set();
const follow = (name) => {
  if (!name || eager.has(name) || !assets.includes(name)) {
    return;
  }
  eager.add(name);
  for (const match of text(name).matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) {
    follow(match[1]);
  }
};
follow(entry);
const threeChunks = assets.filter((name) => name.endsWith('.js') && text(name).includes('WebGLRenderer'));
const workerChunk = assets.find((name) => /engine\.worker.*\.js$/.test(name));
check('bundle: Vite bundles the host from the public entry points', Boolean(entry), sizes);
check('bundle: the worker entry of the package became its own file', Boolean(workerChunk), workerChunk);
check('bundle: the stylesheet of the package is emitted', assets.some((name) => name.endsWith('.css') && text(name).includes('.nl-workspace')));
check('bundle: Three.js is in a lazy chunk, not in the files loaded at start-up', threeChunks.length > 0 && threeChunks.every((name) => !eager.has(name)), {
  eager: [...eager],
  three: threeChunks,
});

// 4. Run the bundle in Electron.
let runtime = null;
{
  const electron = require('electron');
  const run = spawnSync(electron, [join(consumer, 'electron-main.cjs')], { cwd: root, encoding: 'utf8', env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' }, timeout: 120000 });
  const line = `${run.stdout ?? ''}`.split(/\r?\n/).find((entry) => entry.startsWith('CONSUMER_RESULT '));
  const outcome = line ? JSON.parse(line.slice('CONSUMER_RESULT '.length)) : { ok: false, error: `no result (exit ${run.status})`, consoleErrors: [] };
  runtime = outcome.result ?? null;
  check('electron: the host application ran to the end', outcome.ok, outcome.ok ? undefined : outcome.error);
  check('electron: no console errors (strict Content-Security-Policy)', outcome.consoleErrors.length === 0, outcome.consoleErrors.slice(0, 5));
  if (runtime) {
    check('electron: engines run in the worker of the package', runtime.workers === true && runtime.drc.errors === 0 && runtime.drc.unrouted === 0 && runtime.drc.checkedObjects > 0, runtime.drc);
    check('electron: manufacturing export through the worker', runtime.exportedFiles >= 12, `${runtime.exportedFiles} files, status ${runtime.exportStatus}`);
    check('electron: schematic and PCB workspaces mount, Turkish, styled', runtime.schematicMounted && runtime.pcbMounted && runtime.canvases >= 4 && runtime.styleSheetApplied && runtime.turkishTitle.startsWith('Bağlantı Oluştur'), {
      canvases: runtime.canvases,
      title: runtime.turkishTitle,
    });
    // The main process recorded the order of the requests; the page fetched index.html a second
    // time as a marker immediately before it mounted the 3D viewer.
    const requests = outcome.requests ?? [];
    const marker = requests.indexOf('index.html', 1);
    const atStartUp = marker < 0 ? requests : requests.slice(0, marker);
    const forViewer = marker < 0 ? [] : requests.slice(marker + 1);
    check(
      'electron: Three.js is fetched only when the 3D viewer is mounted',
      marker > 0 && threeChunks.every((name) => !atStartUp.includes(name)) && threeChunks.some((name) => forViewer.includes(name)),
      { atStartUp, forViewer },
    );
    check('electron: 3D viewer mounted', runtime.viewerElement === 'canvas' && runtime.viewer3d === true, `${runtime.viewerElement}, capabilities.viewer3d = ${runtime.viewer3d}`);
    check('electron: unmount and dispose leave nothing behind', runtime.cleanAfterUnmount === true);
  }
}
rmSync(out, { recursive: true, force: true });

const failed = checks.filter((entry) => !entry.ok).length;
writeFileSync(
  join(consumer, 'consumer-results.json'),
  `${JSON.stringify({ passed: checks.length - failed, failed, node: process.version, checks, runtime }, null, 2)}\n`,
  'utf8',
);
console.log(`\n${checks.length - failed} passed, ${failed} failed -> tests/consumer/consumer-results.json`);
process.exit(failed === 0 ? 0 : 1);
