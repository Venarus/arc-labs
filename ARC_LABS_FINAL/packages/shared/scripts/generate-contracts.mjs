#!/usr/bin/env node
/**
 * Publishes the machine-readable contract from the TypeScript source of truth.
 *
 *   node scripts/generate-contracts.mjs            writes the files
 *   node scripts/generate-contracts.mjs --check    fails when a published file is out of date
 *
 * Output:
 *   contracts/schemas/<entity>.schema.json        one self-contained schema per shared entity
 *   contracts/schemas/notreda-contract.bundle.schema.json
 *   contracts/typescript/*.ts                     copies of the TypeScript interfaces
 *
 * The sources are loaded directly (Node.js strips the type annotations), so no build is needed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const contract = await import(pathToFileURL(path.join(root, 'src/index.ts')).href);

const outputs = new Map();
for (const [entity, schema] of Object.entries(contract.publishedSchemas())) {
  outputs.set(`contracts/schemas/${contract.entityFileStem(entity)}.schema.json`, `${JSON.stringify(schema, null, 2)}\n`);
}
outputs.set('contracts/schemas/notreda-contract.bundle.schema.json', `${JSON.stringify(contract.contractBundleSchema, null, 2)}\n`);
for (const file of ['types.ts', 'version.ts']) {
  const banner = `// GENERATED COPY of packages/shared/src/contract/${file} (contract ${contract.CONTRACT_VERSION}). Do not edit here.\n`;
  // Published copies use extensionless relative imports, so they compile in any module that vendors them.
  const source = readFileSync(path.join(root, 'src/contract', file), 'utf8').replace(/(from '\.\/[A-Za-z]+)\.ts'/g, "$1'");
  outputs.set(`contracts/typescript/${file}`, banner + source);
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
console.log(check ? `contract files are up to date (${outputs.size} files)` : `contract ${contract.CONTRACT_VERSION}: ${outputs.size} files, ${stale} updated`);
