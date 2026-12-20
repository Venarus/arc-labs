/**
 * Üretilen klasörleri siler (yalnızca proje kökünün içindeki, izin verilen adlar).
 * Kullanım: node scripts/clean.ts dist [dist-preview ...]
 */

import { rmSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED = new Set(['dist', 'dist-preview', 'coverage']);

for (const name of process.argv.slice(2)) {
  if (!ALLOWED.has(name)) {
    console.error(`Silinmesine izin verilmeyen klasör: ${name}`);
    process.exitCode = 1;
    continue;
  }
  const target = join(ROOT, name);
  if (!target.startsWith(ROOT + sep)) {
    console.error(`Proje kökü dışındaki yol reddedildi: ${target}`);
    process.exitCode = 1;
    continue;
  }
  rmSync(target, { recursive: true, force: true });
  console.log(`Silindi: ${name}`);
}
