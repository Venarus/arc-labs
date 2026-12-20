#!/usr/bin/env node
/**
 * Generates the third-party license documentation from what is actually
 * installed and actually bundled:
 *
 *   assets/licenses/THIRD_PARTY_NOTICES.txt  full license texts of everything shipped inside the application
 *   LICENSE_NOTICES.md                       human-readable overview (shipped + development dependencies)
 *
 * "Bundled" is derived from the source maps of the production renderer build
 * and from the font files referenced by the style sheets, not from a
 * hand-maintained list. Run `npm run build` first.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const rootPackage = readJson(path.join(root, 'package.json'));
const lock = readJson(path.join(root, 'package-lock.json'));

const assetsDir = path.join(root, 'dist', 'renderer', 'assets');
if (!existsSync(assetsDir)) {
  console.error('dist/renderer is missing. Run "npm run build" first.');
  process.exit(1);
}

/** `node_modules/@scope/name/...` -> `@scope/name` */
function packageNameFromPath(source) {
  const marker = 'node_modules/';
  const index = source.lastIndexOf(marker);
  if (index === -1) return null;
  const parts = source.slice(index + marker.length).split('/');
  return parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
}

const bundled = new Set();
for (const file of readdirSync(assetsDir).filter((name) => name.endsWith('.map'))) {
  for (const source of readJson(path.join(assetsDir, file)).sources ?? []) {
    const name = packageNameFromPath(source.replace(/\\/g, '/'));
    if (name) bundled.add(name);
  }
}
for (const file of readdirSync(path.join(root, 'src', 'styles')).filter((name) => name.endsWith('.css'))) {
  for (const match of readFileSync(path.join(root, 'src', 'styles', file), 'utf8').matchAll(/url\(['"]?([^'")]*node_modules[^'")]*)['"]?\)/g)) {
    const name = packageNameFromPath(match[1]);
    if (name) bundled.add(name);
  }
}

function normalizeLicense(manifest) {
  const value = manifest.license ?? manifest.licenses;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((entry) => entry.type ?? entry).join(' OR ');
  if (value && typeof value === 'object') return value.type ?? 'UNKNOWN';
  return 'UNKNOWN';
}

function describe(name) {
  const directory = path.join(root, 'node_modules', ...name.split('/'));
  const manifest = readJson(path.join(directory, 'package.json'));
  const licenseFiles = readdirSync(directory).filter((file) => /^(licen[sc]e|copying|notice)/i.test(file)).sort();
  const repository = typeof manifest.repository === 'string' ? manifest.repository : (manifest.repository?.url ?? manifest.homepage ?? '');
  return {
    name,
    version: manifest.version,
    license: normalizeLicense(manifest),
    repository: repository.replace(/^git\+/, '').replace(/\.git$/, ''),
    texts: licenseFiles.map((file) => ({ file, text: readFileSync(path.join(directory, file), 'utf8').trim() })),
  };
}

const shipped = [...bundled].sort().map(describe);
const electron = describe('electron');

/* ---------------------------- THIRD_PARTY_NOTICES.txt ---------------------------- */

const rule = '='.repeat(78);
const sections = [
  `NOTREDA Labs ${rootPackage.version} - THIRD-PARTY SOFTWARE NOTICES`,
  '',
  'This application includes the open-source components listed below. Each',
  'component is distributed under its own license; the full license texts follow.',
  '',
  'The application runs on Electron, which bundles Chromium and Node.js. Their',
  'license files (LICENSE.electron.txt, LICENSES.chromium.html) are installed',
  'next to the application executable.',
  '',
];
for (const item of [...shipped, electron]) {
  sections.push(rule, `${item.name} ${item.version}`, `License: ${item.license}`, item.repository ? `Source:  ${item.repository}` : '', rule, '');
  if (item.texts.length === 0) sections.push('(The package does not ship a separate license file; see the license identifier above.)', '');
  for (const { text } of item.texts) sections.push(text, '');
}
const noticesFile = path.join(root, 'assets', 'licenses', 'THIRD_PARTY_NOTICES.txt');
mkdirSync(path.dirname(noticesFile), { recursive: true });
writeFileSync(noticesFile, `${sections.filter((line) => line !== undefined).join('\n').replace(/\r\n/g, '\n')}\n`, 'utf8');

/* ------------------------------ LICENSE_NOTICES.md ------------------------------ */

const direct = (group) =>
  Object.keys(rootPackage[group] ?? {})
    .sort()
    .map((name) => {
      const item = describe(name);
      return { ...item, bundled: bundled.has(name) };
    });

const tally = new Map();
let installedCount = 0;
for (const [location, entry] of Object.entries(lock.packages)) {
  if (location === '') continue;
  const manifestFile = path.join(root, location, 'package.json');
  if (!existsSync(manifestFile)) continue;
  installedCount += 1;
  const license = entry.license ?? normalizeLicense(readJson(manifestFile));
  tally.set(license, (tally.get(license) ?? 0) + 1);
}
const tallyRows = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

/** Licenses that need no further review for a bundled or build-time dependency. */
const PERMISSIVE = /^\(?(MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD|BlueOak-1\.0\.0|OFL-1\.1|CC0-1\.0|CC-BY-4\.0|Python-2\.0|WTFPL|Unlicense)( (OR|AND) (MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD|CC0-1\.0|WTFPL))*\)?$/;
const reviewRows = [];
for (const [location, entry] of Object.entries(lock.packages)) {
  if (location === '') continue;
  const manifestFile = path.join(root, location, 'package.json');
  if (!existsSync(manifestFile)) continue;
  const license = entry.license ?? normalizeLicense(readJson(manifestFile));
  if (PERMISSIVE.test(license)) continue;
  const name = packageNameFromPath(location);
  reviewRows.push([`\`${name}\``, readJson(manifestFile).version, license, bundled.has(name) ? 'DAĞITILIR' : 'Yalnızca derleme/test aracı; dağıtılmaz']);
}

const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (header, rows) => [row(header), row(header.map(() => '---')), ...rows.map(row)].join('\n');

const markdown = `# LICENSE_NOTICES — Üçüncü Taraf Lisans Bildirimleri

> Bu dosya \`npm run licenses\` komutuyla **kurulu paketlerden otomatik üretilir**
> (\`scripts/generate-license-notices.mjs\`). Elle düzenlemeyin.
> Üretim: NOTREDA Labs ${rootPackage.version}, ${installedCount} kurulu paket incelendi.

## 1. NOTREDA Labs'ın kendi lisansı

\`package.json\` içinde \`"license": "UNLICENSED"\` ve \`"private": true\` olarak işaretlidir:
kaynak kod NOTREDA Labs'a aittir ve yayımlanmış bir açık kaynak lisansı yoktur.
Ürünün dağıtım lisansı proje sahibi tarafından belirlenecektir.

## 2. Uygulamayla birlikte dağıtılan bileşenler

Aşağıdaki liste, üretim derlemesinin kaynak haritalarından (hangi paketlerin
gerçekten pakete girdiği) ve stil dosyalarının başvurduğu yazı tiplerinden
türetilmiştir. Tam lisans metinleri \`assets/licenses/THIRD_PARTY_NOTICES.txt\`
dosyasındadır; bu dosya kurulum paketine eklenir ve uygulamada
**Yardım › Lisans Bildirimleri** altında gösterilir.

${table(
  ['Bileşen', 'Sürüm', 'Lisans', 'Kullanım'],
  [
    ...shipped.map((item) => [`\`${item.name}\``, item.version, item.license, item.name.startsWith('@fontsource') ? 'Arayüz yazı tipi (yalnızca Latin ve Latin Extended alt kümeleri)' : 'Arayüz paketine derlenir']),
    [`\`${electron.name}\``, electron.version, electron.license, 'Çalışma zamanı (Chromium ve Node.js içerir; kendi lisans dosyalarıyla birlikte dağıtılır)'],
  ],
)}

Lisans yükümlülükleri:

- **MIT / ISC**: telif hakkı ve izin bildirimi korunur (\`THIRD_PARTY_NOTICES.txt\`).
- **SIL Open Font License 1.1** (Inter, JetBrains Mono): yazı tipleri yazılımla birlikte
  dağıtılabilir; lisans metni ve telif bildirimi eklenmiştir, yazı tipleri tek başına satılmaz
  ve "Reserved Font Name" kuralları gereği değiştirilmeden kullanılır.
- **Electron / Chromium / Node.js**: electron-builder, \`LICENSE.electron.txt\` ve
  \`LICENSES.chromium.html\` dosyalarını paketlenmiş uygulamanın yanına kopyalar.

## 3. Bildirilen ancak bu derlemeye girmeyen bağımlılıklar

${table(
  ['Paket', 'Sürüm', 'Lisans', 'Not'],
  direct('dependencies')
    .filter((item) => !item.bundled)
    .map((item) => [`\`${item.name}\``, item.version, item.license, 'Modüller için sabitlenen ortak sürüm; çekirdek kodu içe aktarmaz, bu yüzden pakete girmez']),
) || '_Yok._'}

## 4. Geliştirme araçları (dağıtılmaz)

${table(
  ['Paket', 'Sürüm', 'Lisans'],
  direct('devDependencies').map((item) => [`\`${item.name}\``, item.version, item.license]),
)}

## 5. Kurulu tüm paketlerin lisans dağılımı

Doğrudan ve dolaylı ${installedCount} paketin lisans tanımlayıcıları (\`package-lock.json\` ve paket bildirimleri):

${table(['Lisans', 'Paket sayısı'], tallyRows.map(([license, count]) => [license, String(count)]))}

İzin verici (MIT, ISC, Apache-2.0, BSD, 0BSD, BlueOak, OFL, CC0, Python-2.0, WTFPL) dışındaki tanımlayıcılar:

${reviewRows.length > 0 ? table(['Paket', 'Sürüm', 'Lisans', 'Durum'], reviewRows) : '_Yok._'}

Kurulu ağaçta GPL/AGPL lisanslı paket ${tallyRows.some(([license]) => /GPL/i.test(license)) ? '**VARDIR - yukarıdaki tabloya bakın**' : 'yoktur'}.

## 6. Özgün varlıklar

- Uygulama simgesi ve logo (\`assets/icons\`), kategori piktogramları (\`src/renderer/ui/icons.tsx\`)
  bu proje için özgün olarak üretilmiştir.
- Genel arayüz simgeleri \`lucide-react\` paketinden gelir (ISC).
- Örnek devreler (\`assets/samples\`) yalnızca veri içerir; üçüncü taraf model veya görsel içermez.
- Başka bir yazılımın arayüzü, kaynak kodu veya korunan varlığı kopyalanmamıştır.
`;
writeFileSync(path.join(root, 'LICENSE_NOTICES.md'), markdown.replace(/\r\n/g, '\n'), 'utf8');

console.log(`bundled: ${shipped.map((item) => `${item.name}@${item.version} (${item.license})`).join(', ')}`);
console.log(`runtime: ${electron.name}@${electron.version} (${electron.license})`);
console.log(`licenses in the installed tree: ${tallyRows.map(([license, count]) => `${license} x${count}`).join(', ')}`);
console.log('wrote assets/licenses/THIRD_PARTY_NOTICES.txt and LICENSE_NOTICES.md');
