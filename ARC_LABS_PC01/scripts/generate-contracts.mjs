#!/usr/bin/env node
/**
 * Exports the machine-readable contract from the TypeScript source of truth.
 *
 *   node scripts/build.mjs --lib && node scripts/generate-contracts.mjs
 *   node scripts/generate-contracts.mjs --check   (fails when files are out of date)
 *
 * Output:
 *   contracts/schemas/<entity>.schema.json        one self-contained schema per shared entity
 *   contracts/schemas/notreda-contract.bundle.schema.json
 *   contracts/typescript/*.ts                     copies of the TypeScript interfaces
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const libraryFile = path.join(root, 'dist/lib/notreda-core.js');
const check = process.argv.includes('--check');

if (!existsSync(libraryFile)) {
  console.error('dist/lib/notreda-core.js is missing. Run "node scripts/build.mjs --lib" first.');
  process.exit(1);
}
const core = await import(pathToFileURL(libraryFile).href);

const outputs = new Map();
for (const [entity, schema] of Object.entries(core.publishedSchemas())) {
  outputs.set(`contracts/schemas/${core.entityFileStem(entity)}.schema.json`, `${JSON.stringify(schema, null, 2)}\n`);
}
outputs.set('contracts/schemas/notreda-contract.bundle.schema.json', `${JSON.stringify(core.contractBundleSchema, null, 2)}\n`);
for (const file of ['types.ts', 'version.ts']) {
  const banner = `// GENERATED COPY of src/shared/contract/${file} (contract ${core.CONTRACT_VERSION}). Do not edit here.\n`;
  outputs.set(`contracts/typescript/${file}`, banner + readFileSync(path.join(root, 'src/shared/contract', file), 'utf8'));
}

let stale = 0;
for (const [relativePath, content] of outputs) {
  const target = path.join(root, relativePath);
  const current = existsSync(target) ? readFileSync(target, 'utf8') : null;
  if (current === content) continue;
  stale += 1;
  if (check) {
    console.error(`out of date: ${relativePath}`);
  } else {
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, 'utf8');
    console.log(`wrote ${relativePath}`);
  }
}
if (check && stale > 0) process.exit(1);
console.log(check ? `contract files are up to date (${outputs.size} files)` : `contract ${core.CONTRACT_VERSION}: ${outputs.size} files, ${stale} updated`);
