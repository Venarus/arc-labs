/**
 * Derleme sonrası düzeltme: TypeScript, `rewriteRelativeImportExtensions` ile üretilen
 * JavaScript dosyalarında göreli içe aktarmaları `.js` yapar, ancak bildirim (`.d.ts`)
 * dosyalarında `.ts` uzantısını bırakır. Tüketici projelerin (PC 1) her çözümleme
 * kipinde sorunsuz tip bulabilmesi için bildirimlerdeki göreli `.ts` uzantıları `.js` yapılır.
 * Kullanım: node scripts/fix-dts.ts (build:lib tarafından çağrılır)
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const PATTERN = /((?:from|import)\s*\(?\s*['"])(\.{1,2}\/[^'"]+)\.ts(['"])/g;

let files = 0;
let rewrites = 0;

function visit(directory: string): void {
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      visit(path);
      continue;
    }
    if (!name.endsWith('.d.ts')) continue;
    const original = readFileSync(path, 'utf8');
    let count = 0;
    const fixed = original.replace(PATTERN, (_match, prefix: string, specifier: string, quote: string) => {
      count += 1;
      return `${prefix}${specifier}.js${quote}`;
    });
    if (count > 0) {
      writeFileSync(path, fixed, 'utf8');
      files += 1;
      rewrites += count;
    }
  }
}

visit(DIST);
console.log(`Bildirim dosyaları düzeltildi: ${files} dosyada ${rewrites} içe aktarma (.ts → .js).`);
