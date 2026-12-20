/**
 * Removes generated output and temporary files so the folder can be archived
 * or transferred. Nothing outside this package is touched.
 *
 *   npm run clean            build output, caches, temporary profiles, logs
 *   npm run clean -- --all   additionally node_modules (reinstall with `npm ci`)
 *
 * Generated deliverables that belong to the hand-over (examples/, assets/,
 * SYMBOL_CATALOG.json, FOOTPRINT_CATALOG.json, docs/screenshots/, benchmark and
 * test result files) are kept; regenerate them with `npm run catalogs`,
 * `npm run examples`, `npm run screenshots`, `npm run bench`, `npm run bench:render`.
 */
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const removeDependencies = process.argv.includes('--all');

const targets = ['dist', 'dist-preview', 'dist-consumer', '.vite', '.e2e-profile', 'coverage', join('benchmarks', '.cache'), join('node_modules', '.vite'), join('node_modules', '.vitest')];
if (removeDependencies) {
  targets.push('node_modules');
}

/** Refuses anything that is not strictly inside the package folder. */
function inside(path) {
  const rel = relative(root, path);
  return rel !== '' && !rel.startsWith('..') && !rel.includes(`..${sep}`) && resolve(root, rel) === path;
}

function remove(path) {
  if (!inside(path) || !existsSync(path)) {
    return false;
  }
  rmSync(path, { recursive: true, force: true });
  return true;
}

const removed = [];
for (const target of targets) {
  const path = resolve(root, target);
  if (remove(path)) {
    removed.push(target);
  }
}

/** Stray files: TypeScript build info, logs and scratch scripts (names starting with "_"). */
function sweep(directory, depth) {
  for (const name of readdirSync(directory)) {
    if (name === 'node_modules' || name === '.git') {
      continue;
    }
    const path = join(directory, name);
    const stats = statSync(path);
    if (stats.isDirectory()) {
      if (depth < 4) {
        sweep(path, depth + 1);
      }
    } else if (/\.tsbuildinfo$|\.log$/.test(name) || (/^_.*\.(ts|mjs|cjs|js)$/.test(name) && directory === join(root, 'scripts'))) {
      if (remove(path)) {
        removed.push(relative(root, path));
      }
    }
  }
}
sweep(root, 0);

console.log(removed.length > 0 ? `removed: ${removed.join(', ')}` : 'nothing to remove');
