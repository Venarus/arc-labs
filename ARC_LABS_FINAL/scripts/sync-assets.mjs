#!/usr/bin/env node
/**
 * Assembles the runtime asset tree of the application from the packages that own the assets.
 *
 *   node scripts/sync-assets.mjs            copies what changed, removes what no longer exists
 *   node scripts/sync-assets.mjs --check    fails when assets/ differs from the packages
 *
 * Sources stay with their owners (each package remains complete and testable on its own):
 *
 *   packages/components     COMPONENT_CATALOG.json, assets/{models,thumbnails,metadata,connectors,materials,breadboards}
 *   packages/components     expansions/<package>/{models,thumbnails,footprints.json} of every expansion package
 *   packages/pcb-schematic  assets/{symbols,footprints}
 *   COMPONENT_SUPPORT_MATRIX.json (workspace root, written by `npm run matrix`)
 *   examples/firmware       example firmware for the emulated boards (written by `npm run firmware`)
 *
 * Result (served by the application as notreda://app/module-assets/..., packaged as
 * resources/module-assets):
 *
 *   assets/catalog/      COMPONENT_CATALOG.json, COMPONENT_SUPPORT_MATRIX.json
 *   assets/models/       GLB models of the component library (metres, +Y up)
 *   assets/thumbnails/   PNG thumbnails
 *   assets/metadata/     component definitions of the library
 *   assets/connectors/, assets/materials/, assets/breadboards/   shared library data
 *   assets/symbols/      schematic symbols
 *   assets/footprints/   PCB footprints
 *   assets/firmware/     example firmware (Intel HEX with its assembly source)
 *   assets/expansions/   expansion packages of the component library: per package the GLB models,
 *                        the pictures (WebP) and the land patterns, copied from the package, and
 *                        index.json with <package>/definitions/ - the definitions in the form of
 *                        the shared contract, which `npm run expansions` writes in place
 *   assets/ASSET_MANIFEST.json   every file with its owner, size and SHA-256
 *
 * Besides the asset tree, two folders of the desktop application are filled:
 *
 *   apps/desktop/assets/samples/    the example projects of examples/ (welcome screen)
 *   apps/desktop/assets/circuits/   the educational circuit library of education/library/
 *                                   (written by `npm run circuits`; the circuit browser)
 *
 * Only files with an extension the application serves are accepted, and every name must be a
 * portable relative path. Nothing is downloaded.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'assets');
const check = process.argv.includes('--check');

const SOURCES = [
  { owner: '@notreda/components', from: 'packages/components/COMPONENT_CATALOG.json', to: 'catalog/COMPONENT_CATALOG.json' },
  { owner: 'notreda-labs', from: 'COMPONENT_SUPPORT_MATRIX.json', to: 'catalog/COMPONENT_SUPPORT_MATRIX.json', optional: true },
  { owner: '@notreda/components', from: 'packages/components/assets/models', to: 'models', extensions: ['.glb'] },
  { owner: '@notreda/components', from: 'packages/components/assets/thumbnails', to: 'thumbnails', extensions: ['.png'] },
  { owner: '@notreda/components', from: 'packages/components/assets/metadata', to: 'metadata', extensions: ['.json'] },
  { owner: '@notreda/components', from: 'packages/components/assets/connectors', to: 'connectors', extensions: ['.glb', '.json', '.png'] },
  { owner: '@notreda/components', from: 'packages/components/assets/materials', to: 'materials', extensions: ['.json'] },
  { owner: '@notreda/components', from: 'packages/components/assets/breadboards', to: 'breadboards', extensions: ['.json', '.glb'] },
  { owner: '@notreda/pcb-schematic', from: 'packages/pcb-schematic/assets/symbols', to: 'symbols', extensions: ['.json'] },
  { owner: '@notreda/pcb-schematic', from: 'packages/pcb-schematic/assets/footprints', to: 'footprints', extensions: ['.json'] },
  { owner: 'notreda-labs', from: 'examples/firmware', to: 'firmware', extensions: ['.json', '.hex', '.asm'], optional: true },
];

// Expansion packages of the component library. What the application needs at run time is
// copied; the catalog, the metadata and the bindings of a package are inputs of the build
// (scripts/build-expansions.mjs), whose output - the index and the definition chunks - already
// lies in assets/expansions and is listed here as its own source, so it is kept and enters
// the manifest.
const EXPANSIONS = 'packages/components/expansions';
if (existsSync(path.join(root, EXPANSIONS))) {
  const folders = readdirSync(path.join(root, EXPANSIONS), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(root, EXPANSIONS, entry.name, 'catalog.json')))
    .map((entry) => entry.name)
    .sort();
  for (const folder of folders) {
    const from = `${EXPANSIONS}/${folder}`;
    const to = `expansions/${folder}`;
    SOURCES.push(
      { owner: '@notreda/components', from: `${from}/models`, to: `${to}/models`, extensions: ['.glb'] },
      { owner: '@notreda/components', from: `${from}/thumbnails`, to: `${to}/thumbnails`, extensions: ['.webp', '.png'] },
      { owner: '@notreda/components', from: `${from}/footprints.json`, to: `${to}/footprints.json` },
      { owner: 'notreda-labs', from: `assets/${to}/definitions`, to: `${to}/definitions`, extensions: ['.json'] },
    );
  }
  if (folders.length > 0) SOURCES.push({ owner: 'notreda-labs', from: 'assets/expansions/index.json', to: 'expansions/index.json' });
}

/** The same rule the shared contract applies to asset paths. */
const PORTABLE_PATH = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$/;
const MANIFEST = 'ASSET_MANIFEST.json';
/** Hand-written files of the folder that the synchronisation leaves alone. */
const KEEP = new Set([MANIFEST, 'README.md']);

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function listFiles(directory, prefix = '') {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...listFiles(path.join(directory, entry.name), relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

/** destination path -> { owner, source (absolute) } */
const wanted = new Map();
const problems = [];
for (const source of SOURCES) {
  const from = path.join(root, source.from);
  if (!existsSync(from)) {
    if (!source.optional) problems.push(`missing source: ${source.from}`);
    continue;
  }
  const entries = statSync(from).isDirectory() ? listFiles(from).map((name) => ({ source: path.join(from, name), to: `${source.to}/${name}` })) : [{ source: from, to: source.to }];
  for (const entry of entries) {
    const extension = path.extname(entry.to).toLowerCase();
    if (source.extensions && !source.extensions.includes(extension)) continue;
    if (!PORTABLE_PATH.test(entry.to) || entry.to.length > 260) {
      problems.push(`not a portable asset path: ${entry.to}`);
      continue;
    }
    if (wanted.has(entry.to)) problems.push(`two sources for ${entry.to}`);
    wanted.set(entry.to, { owner: source.owner, source: entry.source });
  }
}
if (problems.length > 0) {
  for (const problem of problems) console.error(`[assets] ${problem}`);
  process.exit(1);
}

const existing = existsSync(target) ? listFiles(target).filter((name) => !KEEP.has(name)) : [];
let copied = 0;
let removed = 0;
let stale = 0;
const files = [];
let totalBytes = 0;
for (const [destination, { owner, source }] of [...wanted].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const data = readFileSync(source);
  const hash = sha256(data);
  files.push({ path: destination, owner, bytes: data.length, sha256: hash });
  totalBytes += data.length;
  const file = path.join(target, destination);
  const current = existsSync(file) ? sha256(readFileSync(file)) : null;
  if (current === hash) continue;
  if (check) {
    stale += 1;
    console.error(`[assets] ${current === null ? 'missing' : 'out of date'}: assets/${destination}`);
    continue;
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
  copied += 1;
}
for (const name of existing) {
  if (wanted.has(name)) continue;
  if (check) {
    stale += 1;
    console.error(`[assets] not owned by any package: assets/${name}`);
    continue;
  }
  rmSync(path.join(target, name));
  removed += 1;
}

const byFolder = {};
for (const file of files) {
  const folder = file.path.split('/')[0];
  byFolder[folder] ??= { files: 0, bytes: 0 };
  byFolder[folder].files += 1;
  byFolder[folder].bytes += file.bytes;
}
const manifest = `${JSON.stringify({ schemaVersion: '1.0.0', generatedBy: 'scripts/sync-assets.mjs', fileCount: files.length, totalBytes, folders: byFolder, files }, null, 2)}\n`;
const manifestFile = path.join(target, MANIFEST);
const manifestCurrent = existsSync(manifestFile) ? readFileSync(manifestFile, 'utf8') : null;
if (manifestCurrent !== manifest) {
  if (check) {
    stale += 1;
    console.error(`[assets] out of date: assets/${MANIFEST}`);
  } else {
    mkdirSync(target, { recursive: true });
    writeFileSync(manifestFile, manifest, 'utf8');
  }
}

/* ------------------------------------------------------------------ */
/* Example projects -> samples of the application                      */
/* ------------------------------------------------------------------ */

// The examples of `examples/` (built with the application, see scripts/build-examples.mjs) are
// what the welcome screen offers under "Örnek projeler". The application reads them from
// apps/desktop/assets/samples in the workspace and from resources/samples when it is installed.
const examplesDir = path.join(root, 'examples');
const samplesDir = path.join(root, 'apps', 'desktop', 'assets', 'samples');
let samples = 0;
if (existsSync(path.join(examplesDir, 'index.json'))) {
  const index = JSON.parse(readFileSync(path.join(examplesDir, 'index.json'), 'utf8'));
  const wantedSamples = new Map([['index.json', path.join(examplesDir, 'index.json')]]);
  for (const sample of index.samples ?? []) {
    if (typeof sample.file !== 'string' || !/^[a-z0-9][a-z0-9-]*\.arclabs$/.test(sample.file) || !existsSync(path.join(examplesDir, sample.file))) {
      console.error(`[assets] examples/index.json names a file that does not exist or is not a portable name: ${sample.file}`);
      process.exit(1);
    }
    wantedSamples.set(sample.file, path.join(examplesDir, sample.file));
  }
  samples = wantedSamples.size - 1;
  for (const [name, source] of wantedSamples) {
    const data = readFileSync(source);
    const file = path.join(samplesDir, name);
    if (existsSync(file) && sha256(readFileSync(file)) === sha256(data)) continue;
    if (check) {
      stale += 1;
      console.error(`[assets] out of date: apps/desktop/assets/samples/${name}`);
      continue;
    }
    mkdirSync(samplesDir, { recursive: true });
    writeFileSync(file, data);
    copied += 1;
  }
  for (const name of existsSync(samplesDir) ? readdirSync(samplesDir) : []) {
    if (wantedSamples.has(name)) continue;
    if (check) {
      stale += 1;
      console.error(`[assets] not an example of examples/: apps/desktop/assets/samples/${name}`);
      continue;
    }
    rmSync(path.join(samplesDir, name));
    removed += 1;
  }
}

/* ------------------------------------------------------------------ */
/* Educational circuit library -> circuits of the application          */
/* ------------------------------------------------------------------ */

// The library of education/library (built and validated by `npm run circuits`) is what the
// circuit browser of the application lists. The application reads it from
// apps/desktop/assets/circuits in the workspace and from resources/circuits when it is installed.
const librarySource = path.join(root, 'education', 'library');
const circuitsDir = path.join(root, 'apps', 'desktop', 'assets', 'circuits');
let circuits = 0;
if (existsSync(path.join(librarySource, 'index.json'))) {
  const index = JSON.parse(readFileSync(path.join(librarySource, 'index.json'), 'utf8'));
  const wantedCircuits = new Map([
    ['index.json', path.join(librarySource, 'index.json')],
    ['definitions.json', path.join(librarySource, 'definitions.json')],
  ]);
  for (const circuit of index.circuits ?? []) {
    if (typeof circuit.file !== 'string' || !/^projects\/[a-z0-9]+(-[a-z0-9]+)*\.json$/.test(circuit.file) || !existsSync(path.join(librarySource, circuit.file))) {
      console.error(`[assets] education/library/index.json names a file that does not exist or is not a portable name: ${circuit.file}`);
      process.exit(1);
    }
    wantedCircuits.set(circuit.file, path.join(librarySource, circuit.file));
  }
  circuits = wantedCircuits.size - 2;
  for (const [name, source] of wantedCircuits) {
    if (!existsSync(source)) {
      console.error(`[assets] missing source: education/library/${name}`);
      process.exit(1);
    }
    const data = readFileSync(source);
    const file = path.join(circuitsDir, name);
    if (existsSync(file) && sha256(readFileSync(file)) === sha256(data)) continue;
    if (check) {
      stale += 1;
      console.error(`[assets] out of date: apps/desktop/assets/circuits/${name}`);
      continue;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, data);
    copied += 1;
  }
  for (const name of existsSync(circuitsDir) ? listFiles(circuitsDir) : []) {
    if (wantedCircuits.has(name)) continue;
    if (check) {
      stale += 1;
      console.error(`[assets] not a circuit of education/library: apps/desktop/assets/circuits/${name}`);
      continue;
    }
    rmSync(path.join(circuitsDir, name));
    removed += 1;
  }
}

if (check && stale > 0) {
  console.error(`[assets] ${stale} difference(s). Run "npm run assets:sync".`);
  process.exit(1);
}
const megabytes = (totalBytes / 1024 / 1024).toFixed(1);
console.log(
  check
    ? `[assets] up to date: ${files.length} files, ${megabytes} MB, ${samples} example project(s), ${circuits} library circuit(s)`
    : `[assets] ${files.length} files, ${megabytes} MB, ${samples} example project(s), ${circuits} library circuit(s) (${copied} copied, ${removed} removed)`,
);
