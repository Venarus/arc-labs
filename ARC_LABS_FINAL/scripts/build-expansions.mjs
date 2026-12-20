#!/usr/bin/env node
/**
 * Builds the component definitions of the expansion packages in the form the application loads.
 *
 *   node scripts/build-expansions.mjs            writes the files
 *   node scripts/build-expansions.mjs --check    fails when the files are out of date
 *
 * The core library has a hundred components; the application converts their definitions when it
 * starts. An expansion package brings thousands, so the same conversion - `toContractDefinition`
 * of @notreda/components, with the binding the package declares and the support levels of
 * COMPONENT_SUPPORT_MATRIX.json - is done here, once, and the result is stored in chunks the
 * application reads with a handful of requests:
 *
 *   assets/expansions/index.json                        the packages, their chunks and land patterns
 *   assets/expansions/<folder>/definitions/<nnn>.json   contract definitions, CHUNK_SIZE per file
 *
 * Models, pictures and the land patterns of a package are copied by `npm run assets:sync`, which
 * also lists the files written here in the asset manifest.
 *
 * Every definition is validated against the shared contract before it is written, the files it
 * names must exist, and the footprint a part is bound to must have a pad for every pin number of
 * the part. A single failure stops the build: the application never receives a part that is
 * known to be broken.
 *
 * Run `npm run build:packages` and `npm run matrix` first.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ComponentLibrary,
  EXPANSION_FILES,
  expansionAssetRoot,
  expansionFootprintsAsset,
  EXPANSIONS_FOLDER,
  toContractDefinition,
} from '@notreda/components';
import { createNodeFsLoader, loadExpansionPackages } from '@notreda/components/node';
import { schemaFor, validateAgainstSchema } from '@notreda/core';
import { createDefaultFootprintLibrary } from '@notreda/pcb-schematic';
import { createDefaultRegistry } from '@notreda/simulation';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const componentsRoot = path.join(root, 'packages/components');
const outputRoot = path.join(root, 'assets', EXPANSIONS_FOLDER);
const check = process.argv.includes('--check');

/** Definitions per chunk: small enough to parse without a visible pause, few enough requests. */
const CHUNK_SIZE = 120;
const INDEX_FILE = 'index.json';
const DEFINITIONS_FOLDER = 'definitions';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const fail = (message) => {
  console.error(`[expansions] ${message}`);
  process.exit(1);
};

const matrixFile = path.join(root, 'COMPONENT_SUPPORT_MATRIX.json');
if (!existsSync(matrixFile)) fail('COMPONENT_SUPPORT_MATRIX.json is missing. Run "npm run matrix" first.');
const support = new Map(JSON.parse(readFileSync(matrixFile, 'utf8')).components.map((entry) => [entry.id, entry.support]));

const library = new ComponentLibrary({ loader: createNodeFsLoader(componentsRoot) });
await library.load();
const schema = schemaFor('ComponentDefinition');
const builtinFootprints = createDefaultFootprintLibrary();
// The simulation models: parts of a package are bound to the model of their family (expansions/families.ts).
const simulationModels = createDefaultRegistry();

/** relative path below assets/expansions -> file content */
const wanted = new Map();
const packages = [];
const problems = [];

for (const expansion of await loadExpansionPackages(componentsRoot, { models: (modelId) => simulationModels.get(modelId) })) {
  const catalog = await library.registerPackage(EXPANSION_FILES.catalog, expansion.loader);
  const assetRoot = expansionAssetRoot(expansion.folder);
  const footprintsAsset = expansionFootprintsAsset(expansion.folder);
  const definitions = [];
  const usedFootprints = new Set();

  for (const entry of catalog.components) {
    const source = await library.getDefinition(entry.id);
    const binding = expansion.bindings.get(entry.id) ?? null;
    const componentSupport = support.get(entry.id);
    if (!componentSupport) {
      problems.push(`${entry.id}: not in COMPONENT_SUPPORT_MATRIX.json (run "npm run matrix")`);
      continue;
    }
    const definition = toContractDefinition(source, {
      binding,
      support: componentSupport,
      assetRoot,
      symbolRoot: 'symbols',
      footprintRoot: 'footprints',
      footprintAsset: (footprintId) => (expansion.footprints.has(footprintId) ? footprintsAsset : undefined),
    });

    const verdict = validateAgainstSchema(schema, definition, { maxIssues: 3 });
    if (!verdict.valid) {
      problems.push(`${entry.id}: ${verdict.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`);
      continue;
    }
    if (new Set(definition.pins.map((pin) => pin.id)).size !== definition.pins.length) {
      problems.push(`${entry.id}: pin identifiers are not unique`);
      continue;
    }
    for (const kind of ['model', 'thumbnail']) {
      const asset = definition.assets[kind];
      if (!asset) continue;
      const relative = asset.slice(assetRoot.length + 1);
      if (!asset.startsWith(`${assetRoot}/`) || !existsSync(path.join(expansion.directory, relative))) {
        problems.push(`${entry.id}: the ${kind} "${asset}" is not a file of the package`);
      }
    }

    // The footprint must exist and carry a pad for every pin number the part connects.
    if (binding?.pcb) {
      const footprint = builtinFootprints.get(binding.pcb.footprintId) ?? expansion.footprints.get(binding.pcb.footprintId);
      if (!footprint) {
        problems.push(`${entry.id}: the footprint "${binding.pcb.footprintId}" does not exist`);
      } else {
        if (expansion.footprints.has(binding.pcb.footprintId)) usedFootprints.add(binding.pcb.footprintId);
        if (binding.numbering === 'part') {
          const pads = new Set(footprint.pads.map((pad) => pad.number));
          const missing = source.pins.filter((pin) => !pads.has(pin.number)).map((pin) => pin.number);
          if (missing.length > 0) problems.push(`${entry.id}: the footprint "${footprint.id}" has no pad for pin ${missing.slice(0, 6).join(', ')}`);
        }
      }
    }
    definitions.push(definition);
  }

  const unused = [...expansion.footprints.keys()].filter((id) => !usedFootprints.has(id));
  if (unused.length > 0) problems.push(`${expansion.folder}: ${unused.length} land pattern(s) no component uses, for example "${unused[0]}"`);

  const chunks = [];
  for (let start = 0; start < definitions.length; start += CHUNK_SIZE) {
    const slice = definitions.slice(start, start + CHUNK_SIZE);
    const name = `${String(chunks.length).padStart(3, '0')}.json`;
    const text = `${JSON.stringify({ schemaVersion: '1.0.0', packageId: catalog.packageId, definitions: slice })}\n`;
    wanted.set(`${expansion.folder}/${DEFINITIONS_FOLDER}/${name}`, text);
    chunks.push({ file: `${assetRoot}/${DEFINITIONS_FOLDER}/${name}`, components: slice.length, bytes: Buffer.byteLength(text), sha256: sha256(text) });
  }

  packages.push({
    packageId: catalog.packageId,
    folder: expansion.folder,
    name: catalog.package,
    version: catalog.catalogVersion,
    components: definitions.length,
    // What the package itself says about its technical data (pin functions, ratings).
    technicalStatus: expansion.summary.source?.technicalStatus ?? {},
    source: { package: expansion.summary.source?.package ?? '', importedBy: expansion.summary.importedBy },
    // What was corrected while the definitions of the package were read (expansions/corrections.ts).
    corrections: [...expansion.corrections].sort((a, b) => (a.componentId < b.componentId ? -1 : 1)),
    footprints: { file: footprintsAsset, count: expansion.footprints.size },
    chunks,
  });
}

if (problems.length > 0) {
  for (const problem of problems.slice(0, 40)) console.error(`[expansions] ${problem}`);
  fail(`${problems.length} problem(s); nothing was written.`);
}

const total = packages.reduce((sum, entry) => sum + entry.components, 0);
wanted.set(
  INDEX_FILE,
  `${JSON.stringify({ schemaVersion: '1.0.0', generatedBy: 'scripts/build-expansions.mjs', chunkSize: CHUNK_SIZE, components: total, packages }, null, 2)}\n`,
);

/** Generated files that exist now: the index and the chunk files of every package folder. */
function existingFiles() {
  const files = [];
  if (!existsSync(outputRoot)) return files;
  if (existsSync(path.join(outputRoot, INDEX_FILE))) files.push(INDEX_FILE);
  for (const entry of readdirSync(outputRoot, { withFileTypes: true })) {
    const folder = path.join(outputRoot, entry.name, DEFINITIONS_FOLDER);
    if (!entry.isDirectory() || !existsSync(folder)) continue;
    for (const file of readdirSync(folder)) files.push(`${entry.name}/${DEFINITIONS_FOLDER}/${file}`);
  }
  return files;
}

let written = 0;
let removed = 0;
let stale = 0;
let bytes = 0;
for (const [relative, text] of wanted) {
  bytes += Buffer.byteLength(text);
  const file = path.join(outputRoot, relative);
  if (existsSync(file) && readFileSync(file, 'utf8') === text) continue;
  if (check) {
    stale += 1;
    console.error(`[expansions] out of date: assets/${EXPANSIONS_FOLDER}/${relative}`);
    continue;
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf8');
  written += 1;
}
for (const relative of existingFiles()) {
  if (wanted.has(relative)) continue;
  if (check) {
    stale += 1;
    console.error(`[expansions] no longer produced: assets/${EXPANSIONS_FOLDER}/${relative}`);
    continue;
  }
  rmSync(path.join(outputRoot, relative));
  removed += 1;
}

if (check && stale > 0) fail(`${stale} difference(s). Run "npm run expansions".`);
const megabytes = (bytes / 1024 / 1024).toFixed(1);
const corrected = packages.reduce((sum, entry) => sum + entry.corrections.length, 0);
if (corrected > 0) console.log(`[expansions] ${corrected} definition(s) corrected while reading: ${packages.flatMap((entry) => entry.corrections.map((item) => item.componentId)).join(', ')}`);
console.log(
  check
    ? `[expansions] up to date: ${packages.length} package(s), ${total} definitions, ${wanted.size - 1} chunk(s), ${megabytes} MB`
    : `[expansions] ${packages.length} package(s), ${total} definitions in ${wanted.size - 1} chunk(s), ${megabytes} MB (${written} written, ${removed} removed)`,
);
