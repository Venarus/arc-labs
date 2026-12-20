#!/usr/bin/env node
/**
 * Generates the third-party licence documentation of the product from what is actually
 * installed and actually bundled:
 *
 *   apps/desktop/assets/licenses/THIRD_PARTY_NOTICES.txt
 *       full licence texts of everything that is shipped inside the application; it is copied
 *       into the installer and shown in the application under Yardım › Lisans Bildirimleri
 *   LICENSE_NOTICES.md
 *       overview for people: shipped components, obligations, assets, development tools
 *
 * "Bundled" is not a hand-maintained list. It is derived from
 *   - the source maps of the production build of the application (apps/desktop/dist),
 *   - the source maps of the library builds the application consumes (packages/<name>/dist),
 *   - the font files the style sheets of the application refer to.
 *
 * Run `npm run build` first.   node scripts/generate-license-notices.mjs [--check]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appRoot = path.join(root, 'apps', 'desktop');
const check = process.argv.includes('--check');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const rootPackage = readJson(path.join(root, 'package.json'));
const appPackage = readJson(path.join(appRoot, 'package.json'));
const lock = readJson(path.join(root, 'package-lock.json'));

if (!existsSync(path.join(appRoot, 'dist', 'renderer', 'assets'))) {
  console.error('apps/desktop/dist is missing. Run "npm run build" first.');
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* What is bundled                                                     */
/* ------------------------------------------------------------------ */

/** `.../node_modules/@scope/name/...` -> `@scope/name` */
function packageNameFromPath(source) {
  const marker = 'node_modules/';
  const index = source.lastIndexOf(marker);
  if (index === -1) return null;
  const parts = source.slice(index + marker.length).split('/');
  return parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
}

function filesBelow(directory, extension) {
  if (!existsSync(directory)) return [];
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...filesBelow(full, extension));
    else if (entry.name.endsWith(extension)) found.push(full);
  }
  return found;
}

/** Package name -> where its code ends up ("uygulama", "@notreda/pcb-schematic", ...). */
const bundled = new Map();
const note = (name, where) => {
  if (name.startsWith('@notreda/')) return;
  if (!bundled.has(name)) bundled.set(name, new Set());
  bundled.get(name).add(where);
};

for (const file of filesBelow(path.join(appRoot, 'dist'), '.map')) {
  for (const source of readJson(file).sources ?? []) {
    const name = packageNameFromPath(source.replace(/\\/g, '/'));
    if (name) note(name, 'uygulama paketi');
  }
}
const workspacePackages = readdirSync(path.join(root, 'packages'))
  .map((folder) => path.join(root, 'packages', folder))
  .filter((directory) => existsSync(path.join(directory, 'package.json')));
for (const directory of workspacePackages) {
  const manifest = readJson(path.join(directory, 'package.json'));
  for (const file of filesBelow(path.join(directory, 'dist'), '.map')) {
    for (const source of readJson(file).sources ?? []) {
      const name = packageNameFromPath(source.replace(/\\/g, '/'));
      if (name) note(name, `${manifest.name} kitaplık derlemesi`);
    }
  }
}
for (const file of filesBelow(path.join(appRoot, 'src', 'styles'), '.css')) {
  for (const match of readFileSync(file, 'utf8').matchAll(/url\(['"]?((?:[^'")]*node_modules\/)?(@[a-z0-9-]+\/[a-z0-9-]+|[a-z0-9-]+)\/[^'")]*\.woff2?)['"]?\)/g)) {
    const name = match[1].includes('node_modules/') ? packageNameFromPath(match[1]) : match[2];
    if (name && existsSync(path.join(root, 'node_modules', ...name.split('/'), 'package.json'))) note(name, 'arayüz yazı tipi');
  }
}

/* ------------------------------------------------------------------ */
/* Licence data of a package                                           */
/* ------------------------------------------------------------------ */

const SPDX_ALIASES = { BSL: 'BSL-1.0' };

function normalizeLicense(manifest) {
  const value = manifest.license ?? manifest.licenses;
  let text = 'UNKNOWN';
  if (typeof value === 'string') text = value;
  else if (Array.isArray(value)) text = value.map((entry) => entry.type ?? entry).join(' OR ');
  else if (value && typeof value === 'object') text = value.type ?? 'UNKNOWN';
  return SPDX_ALIASES[text] ?? text;
}

const BOOST_LICENSE = `Boost Software License - Version 1.0 - August 17th, 2003

Permission is hereby granted, free of charge, to any person or organization
obtaining a copy of the software and accompanying documentation covered by
this license (the "Software") to use, reproduce, display, distribute,
execute, and transmit the Software, and to prepare derivative works of the
Software, and to permit third-parties to whom the Software is furnished to
do so, all subject to the following:

The copyright notices in the Software and this entire statement, including
the above license grant, this restriction and the following disclaimer,
must be included in all copies of the Software, in whole or in part, and
all derivative works of the Software, unless such copies or derivative
works are solely in the form of machine-executable object code generated by
a source language processor.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.`;

/** JSBN (Tom Wu) is contained in clipper-lib; its licence asks for an intact copy of this notice. */
const JSBN_LICENSE = `JSBN (inside clipper-lib) - http://www-cs-students.stanford.edu/~tjw/jsbn/

Copyright (c) 2003-2005  Tom Wu
All Rights Reserved.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS-IS" AND WITHOUT WARRANTY OF ANY KIND,
EXPRESS, IMPLIED OR OTHERWISE, INCLUDING WITHOUT LIMITATION, ANY
WARRANTY OF MERCHANTABILITY OR FITNESS FOR A PARTICULAR PURPOSE.

IN NO EVENT SHALL TOM WU BE LIABLE FOR ANY SPECIAL, INCIDENTAL,
INDIRECT OR CONSEQUENTIAL DAMAGES OF ANY KIND, OR ANY DAMAGES WHATSOEVER
RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER OR NOT ADVISED OF
THE POSSIBILITY OF DAMAGE, AND ON ANY THEORY OF LIABILITY, ARISING OUT
OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

In addition, the following condition applies:

All redistributions must retain an intact copy of this copyright notice
and disclaimer.`;

/** Texts for packages that state their licence only in a source header. */
const SUPPLEMENTS = {
  'clipper-lib': { headerOf: 'clipper.js', texts: [BOOST_LICENSE, JSBN_LICENSE] },
};

/** The comment blocks at the very top of a source file (copyright headers). */
function leadingComments(file) {
  const source = readFileSync(file, 'utf8');
  let position = 0;
  const blocks = [];
  for (;;) {
    const rest = source.slice(position);
    const match = /^\s*\/\*[\s\S]*?\*\//.exec(rest);
    if (!match) break;
    blocks.push(match[0].trim());
    position += match[0].length;
  }
  return blocks.join('\n');
}

function describe(name) {
  const directory = path.join(root, 'node_modules', ...name.split('/'));
  const manifest = readJson(path.join(directory, 'package.json'));
  const licenseFiles = readdirSync(directory).filter((file) => /^(licen[sc]e|copying|notice)/i.test(file) && statSync(path.join(directory, file)).isFile()).sort();
  const repository = typeof manifest.repository === 'string' ? manifest.repository : (manifest.repository?.url ?? manifest.homepage ?? '');
  const texts = licenseFiles.map((file) => readFileSync(path.join(directory, file), 'utf8').trim());
  const supplement = SUPPLEMENTS[name];
  if (texts.length === 0 && supplement) {
    texts.push(leadingComments(path.join(directory, supplement.headerOf)), ...supplement.texts);
  }
  return {
    name,
    version: manifest.version,
    license: normalizeLicense(manifest),
    repository: repository.replace(/^git\+/, '').replace(/\.git$/, ''),
    texts,
  };
}

const shipped = [...bundled.keys()].sort().map((name) => ({ ...describe(name), where: [...bundled.get(name)].sort() }));
const electron = describe('electron');
const missingTexts = shipped.filter((item) => item.texts.length === 0).map((item) => item.name);
if (missingTexts.length > 0) {
  console.error(`No licence text found for: ${missingTexts.join(', ')}. Add a supplement to scripts/generate-license-notices.mjs.`);
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* THIRD_PARTY_NOTICES.txt                                             */
/* ------------------------------------------------------------------ */

const rule = '='.repeat(78);
const sections = [
  `Arc Labs ${appPackage.version} - THIRD-PARTY SOFTWARE NOTICES`,
  '',
  'This application includes the open-source components listed below. Each',
  'component is distributed under its own license; the full license texts follow.',
  '',
  'The application runs on Electron, which bundles Chromium and Node.js. Their',
  'license files (LICENSE.electron.txt, LICENSES.chromium.html) are installed',
  'next to the application executable.',
  '',
  'The installer is built with NSIS (Nullsoft Scriptable Install System, zlib/libpng',
  'license, https://nsis.sourceforge.io/License).',
  '',
];
for (const item of [...shipped, electron]) {
  sections.push(rule, `${item.name} ${item.version}`, `License: ${item.license}`);
  if (item.repository) sections.push(`Source:  ${item.repository}`);
  sections.push(rule, '');
  for (const text of item.texts) sections.push(text, '');
}
const noticesFile = path.join(appRoot, 'assets', 'licenses', 'THIRD_PARTY_NOTICES.txt');
const noticesText = `${sections.join('\n').replace(/\r\n/g, '\n')}\n`;

/* ------------------------------------------------------------------ */
/* LICENSE_NOTICES.md                                                  */
/* ------------------------------------------------------------------ */

const USES = {
  react: 'Arayüz',
  'react-dom': 'Arayüz',
  scheduler: 'Arayüz (react-dom bağımlılığı)',
  three: '3D çalışma alanı ve 3D PCB görünümü (WebGL), `examples/jsm` yükleyici ve denetimleri dahil',
  'lucide-react': 'Genel arayüz simgeleri',
  avr8js: 'ATmega328P (Arduino Uno / Nano) işlemci ve çevre birimi emülasyonu',
  'clipper-lib': 'Çokgen kırpma ve öteleme (bakır alanlar, açıklık hesapları); içinde JSBN (Tom Wu) bulunur',
  fflate: 'Üretim dosyaları ZIP paketi',
  '@fontsource-variable/inter': 'Arayüz yazı tipi (Inter; yalnızca Latin ve Latin Extended alt kümeleri)',
  '@fontsource-variable/jetbrains-mono': 'Sayısal değerler için eş aralıklı yazı tipi (JetBrains Mono; Latin ve Latin Extended)',
};

/** Direct development dependencies of the root and of every workspace, with the workspaces that declare them. */
const development = new Map();
const manifests = [rootPackage, appPackage, ...workspacePackages.map((directory) => readJson(path.join(directory, 'package.json')))];
for (const manifest of manifests) {
  for (const group of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const name of Object.keys(manifest[group] ?? {})) {
      if (name.startsWith('@notreda/') || bundled.has(name) || name === 'electron') continue;
      if (!existsSync(path.join(root, 'node_modules', ...name.split('/'), 'package.json'))) continue;
      if (!development.has(name)) development.set(name, new Set());
      development.get(name).add(manifest.name === rootPackage.name ? 'kök' : manifest.name.replace('@notreda/', ''));
    }
  }
}

const tally = new Map();
const review = [];
let installedCount = 0;
/** Licences that need no further review for a bundled or build-time dependency. */
const PERMISSIVE = /^\(?(MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD|BlueOak-1\.0\.0|OFL-1\.1|CC0-1\.0|CC-BY-4\.0|Python-2\.0|WTFPL|Unlicense|BSL-1\.0)( (OR|AND) (MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD|CC0-1\.0|WTFPL))*\)?$/;
for (const [location, entry] of Object.entries(lock.packages)) {
  if (location === '' || entry.link || !location.includes('node_modules/')) continue;
  const manifestFile = path.join(root, location, 'package.json');
  if (!existsSync(manifestFile)) continue;
  installedCount += 1;
  const manifest = readJson(manifestFile);
  const license = SPDX_ALIASES[entry.license] ?? entry.license ?? normalizeLicense(manifest);
  tally.set(license, (tally.get(license) ?? 0) + 1);
  if (!PERMISSIVE.test(license)) {
    const name = packageNameFromPath(location);
    review.push([`\`${name}\``, manifest.version, license, bundled.has(name) ? '**DAĞITILIR**' : 'Yalnızca derleme/test aracı; dağıtılmaz']);
  }
}
const tallyRows = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
review.sort((a, b) => a[0].localeCompare(b[0]));

const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (header, rows) => [row(header), row(header.map(() => '---')), ...rows.map(row)].join('\n');

// Assets of the component library: the core catalog and the expansion packages of the asset folder.
const coreComponents = readJson(path.join(root, 'packages', 'components', 'COMPONENT_CATALOG.json')).componentCount;
const expansionIndexFile = path.join(root, 'assets', 'expansions', 'index.json');
const expansionPackages = existsSync(expansionIndexFile) ? readJson(expansionIndexFile).packages : [];
/**
 * What was done to the models of a package after delivery (its PACKAGE.json records it): in some
 * models the operable part was separated into a node of its own; the others are unchanged.
 */
const controlNote = (source) => {
  const recordFile = path.join(root, ...source.split('/'), 'PACKAGE.json');
  const controls = existsSync(recordFile) ? readJson(recordFile).controls : null;
  if (!controls || !controls.components) return 'Modeller bayt düzeyinde değiştirilmeden alınmıştır. ';
  return `${controls.components} modelde düğme, kol ve sürgüler Blender ${controls.blender} ile kendi düğümlerine ayrılmıştır (${controls.nodes} düğüm; \`packages/components/${controls.separatedBy}\`): geometri, malzemeler ve pin çapaları teslim edilen modelle üçgen üçgen aynıdır, teslim edilen dosyaların özetleri \`${source}/PACKAGE.json\` içinde kayıtlıdır. Diğer modeller bayt düzeyinde değiştirilmeden alınmıştır. `;
};
// The educational circuit library, when it has been built.
const circuitIndexFile = path.join(root, 'education', 'library', 'index.json');
const circuitCount = existsSync(circuitIndexFile) ? readJson(circuitIndexFile).circuits.length : 0;
const circuitRow =
  circuitCount > 0
    ? `${row([
        `Devre kütüphanesi (\`education/library\`: ${circuitCount} devre — projeler, Türkçe açıklamalar, hesaplar)`,
        'Bu proje için yazılmış tariflerden (`education/src/catalog`) uygulamanın kendi koduyla kurulur; kapsam için bakılan kaynaklar ve parça verilerinin dayandığı belgeler `education/SOURCES.md` dosyasındadır',
        'Hiçbir ders kitabından, öğretim modülünden, uygulama notundan ya da siteden metin, şekil, şema ya da proje dosyası alınmamıştır',
      ])}\n`
    : '';
const expansionRows = expansionPackages
  .flatMap((entry) => {
    const folder = `assets/expansions/${entry.folder}`;
    const source = `packages/components/expansions/${entry.folder}`;
    const pending = Object.entries(entry.technicalStatus ?? {}).map(([status, count]) => `${count} × \`${status}\``).join(', ');
    return [
      row([
        `“${entry.name} ${entry.version}” genişleme paketinin ${entry.components} bileşeninin GLB modelleri ve küçük resimleri (\`${folder}/models\`, \`${folder}/thumbnails\`)`,
        `Paketin kendi parametrik Blender şablonlarından üretilmiş çıktılar; bildirimleri \`${source}/LICENSE_NOTICES.md\` ve \`${source}/LEGAL_COMPLIANCE.md\` dosyalarındadır. ${controlNote(source)}Küçük resimler 256 piksel WebP biçimine dönüştürülmüştür`,
        'Üçüncü taraf model, doku veya tarama verisi yoktur. Paketin GPL-3.0-or-later lisanslı üretim betikleri (`source/`) çalışma alanına alınmamıştır ve uygulamayla **dağıtılmaz**; Blender çıktıları GPL kapsamına girmez',
      ]),
      row([
        `Aynı paketin bileşen tanımları (\`${folder}/definitions\`) ve ${entry.footprints?.count ?? 0} üretilmiş lehim deseni (\`${folder}/footprints.json\`)`,
        `Paketin üst verisinden \`packages/components/scripts/import_expansion.py\` ile türetilmiştir; lehim desenleri modellerin pin konumlarından ve bacak kesitlerinden üretilir`,
        `Teknik veriler yapay zekâ desteğiyle derlenmiştir ve üretici belgeleriyle **doğrulanmamıştır** (paketin kendi beyanı: ${pending || '—'}). Uygulama bunu her bileşende belirtir; üretilmiş lehim desenleri “doğrulanmadı” olarak işaretlidir`,
      ]),
    ];
  })
  .map((line) => `${line}\n`)
  .join('');
const copyleft = tallyRows.filter(([license]) => /\b(A?GPL|LGPL)\b/i.test(license));

const markdown = `# LICENSE_NOTICES — Lisans Bildirimleri

> Bu dosya \`npm run licenses\` komutuyla **kurulu paketlerden ve gerçek derleme çıktılarından otomatik üretilir**
> (\`scripts/generate-license-notices.mjs\`). Elle düzenlemeyin; varlık ve araç bölümlerindeki sabit metinler betiğin içindedir.
> Üretim: Arc Labs ${appPackage.version}, ${installedCount} kurulu paket incelendi.
> Bu belge hukuki görüş değildir.

## 1. Arc Labs'ın kendi lisansı

**Ürün için bir lisans seçilmemiştir.** Kök \`package.json\` ve bütün çalışma alanı paketleri \`"license": "UNLICENSED"\`,
\`"private": true\` olarak işaretlidir: kaynak kod Arc Labs'a aittir, yayımlanmış bir açık kaynak lisansı yoktur.
Ticari ya da açık kaynak dağıtım lisansını **proje sahibi** belirleyecektir; entegrasyon sırasında bu karar bilinçli olarak verilmemiştir.

## 2. Uygulamayla birlikte dağıtılan üçüncü taraf yazılımlar

Liste, üretim derlemesinin kaynak haritalarından (\`apps/desktop/dist\`), uygulamanın kullandığı kitaplık derlemelerinin
kaynak haritalarından (\`packages/*/dist\`) ve stil dosyalarının başvurduğu yazı tiplerinden türetilmiştir.
Tam lisans metinleri \`apps/desktop/assets/licenses/THIRD_PARTY_NOTICES.txt\` dosyasındadır; bu dosya kurulum paketine
\`resources/licenses/\` altında eklenir ve uygulamada **Yardım › Lisans Bildirimleri** altında gösterilir.

${table(
  ['Bileşen', 'Sürüm', 'Lisans', 'Kullanım', 'Pakete girdiği yer'],
  [
    ...shipped.map((item) => [`\`${item.name}\``, item.version, item.license, USES[item.name] ?? '—', item.where.join(', ')]),
    [`\`${electron.name}\``, electron.version, electron.license, 'Çalışma zamanı (Chromium ve Node.js içerir)', 'kendi lisans dosyalarıyla birlikte'],
  ],
)}

Lisans yükümlülükleri ve nasıl karşılandıkları:

- **MIT / ISC** (React, three.js, avr8js, fflate, lucide): telif hakkı ve izin bildirimi korunur — \`THIRD_PARTY_NOTICES.txt\`.
- **Boost Software License 1.0** (clipper-lib): kaynak biçimindeki kopyalarda telif bildirimi ve lisans metni yer almalıdır.
  Paket bir lisans dosyası taşımadığı için kaynak dosyasının başlık bildirimi, Boost lisans metni ve içindeki JSBN
  kitaplığının (Tom Wu) bildirimi \`THIRD_PARTY_NOTICES.txt\` dosyasına eklenmiştir.
- **SIL Open Font License 1.1** (Inter, JetBrains Mono): yazı tipleri yazılımla birlikte dağıtılabilir; lisans metni ve telif
  bildirimi eklenmiştir. Yazı tipleri tek başına satılmaz ve değiştirilmeden kullanılır ("Reserved Font Name").
- **Electron / Chromium / Node.js**: electron-builder \`LICENSE.electron.txt\` ve \`LICENSES.chromium.html\` dosyalarını
  paketlenmiş uygulamanın yanına kopyalar.
- **NSIS** (kurulum programı): zlib/libpng lisansı; kurulum dosyasının dağıtımına izin verir, ek bildirim gerektirmez.

## 3. Uygulamayla dağıtılan varlıklar

| Varlık | Kaynak | Durum |
| --- | --- | --- |
| Çekirdek kütüphanenin ${coreComponents} bileşeninin GLB modelleri ve küçük resimleri (\`assets/models\`, \`assets/thumbnails\`) | PC 3 modülünün Blender betikleriyle üretilmiş özgün geometri (\`packages/components/ASSET_PROVENANCE.json\`) | Üçüncü taraf model, doku veya CAD dosyası yoktur |
| Bileşen tanımları, pin ve breadboard bağlantı tabloları (\`assets/metadata\`, \`assets/breadboards\`) | PC 3; ölçüler ve pin atamaları üretici belgelerine göre doğrulanmıştır | Belgeler kopyalanmamış, yalnızca kaynak gösterilmiştir |
${expansionRows}| Şematik semboller ve PCB ayak izleri (\`assets/symbols\`, \`assets/footprints\`) | PC 5 modülü için özgün olarak çizilmiştir (\`packages/pcb-schematic/ASSET_PROVENANCE.json\`) | Başka EDA yazılımından kopyalanmamıştır |
| Örnek aygıt yazılımları (\`examples/firmware\`, AVR çevirici kaynağı ve HEX) | Bu proje için yazılmıştır | — |
| Örnek projeler (\`examples/*.arclabs\`) | Uygulamanın kendisiyle oluşturulmuştur (\`scripts/build-examples.mjs\`) | Yalnızca veri |
${circuitRow}| Uygulama simgesi, logo, kategori piktogramları | PC 1 modülü için özgün olarak üretilmiştir | — |

Sahibin hukuki değerlendirmesine bırakılan noktalar (modüllerin kendi bildirimlerinden aynen aktarılmıştır):

1. **Arduino kart ölçüleri.** Beş Arduino kartının dış hat, montaj deliği, başlık ve parça konumları, Arduino'nun ürün
   sayfalarında CC BY-SA 4.0 ile yayımladığı kart dosyalarından *ölçü referansı* olarak okunmuştur. Hiçbir kart dosyası,
   bakır yerleşimi ya da çizim dahil edilmemiştir; bütün şekiller PC 3'ün kendi betikleriyle üretilir. "Benzer paylaşım"
   koşulunun, kendi şekillerini bu konumlara yerleştiren bir 3D modeli etkileyip etkilemediği **incelenmemiştir**.
2. **Model üzerindeki yazılar** Blender'ın varsayılan yazı tipinden (Bfont; DejaVu Sans / Bitstream Vera türevi, gömmeye izin
   veren lisans) üretilmiş ağ (mesh) hatlarıdır.
3. **Ticari markalar.** Arduino, Raspberry Pi, Espressif/ESP32, STMicroelectronics/STM32, Texas Instruments ve diğer ürün
   adları sahiplerinin markalarıdır; yalnızca modelin karşılık geldiği donanımı belirtmek için kullanılır. Hiçbir logo
   yeniden üretilmemiştir; üreticilerle bir bağ ya da onay ima edilmez.
4. **Yöntem atıfları.** Simülasyon motoru yayımlanmış yöntemlerin (Değiştirilmiş Düğüm Analizi, SPICE2/3 aygıt denklemleri,
   Gilbert–Peierls seyrek LU) özgün uygulamasıdır; SPICE ya da ngspice kaynak kodu içermez.
5. **Tezgâh ölçü aletleri (0.11.0).** Multimetre, osiloskop ve fonksiyon üreteci modelleri PC 3'ün kendi Blender şablonuyla
   (\`packages/components/blender/templates/instruments.py\`) üretilmiş özgün, markasız geometridir; üzerlerinde yalnızca
   "ARC LABS" yazısı ve işlev adları bulunur. Herhangi bir üreticinin ürününe ait çizim, fotoğraf ya da model kullanılmamıştır.
   Davranış modelleri (giriş direnci, şönt, tetikleme) genel ölçü tekniği bilgisine dayanır; üretici simülasyon modeli içermez.
6. **Arayüz.** PCB ve şematik çalışma alanlarının düzeni, simgeleri ve yeni şematik simgeleri (JFET, tristör, triyak, PTC,
   DIP anahtar, kodlayıcı, ölçü aletleri) bu proje için çizilmiştir; simgeler IEC 60617'deki genel kabul görmüş biçimleri
   izler. Hiçbir ticari EDA yazılımının (Proteus/ARES dahil) kaynak kodu, simgesi, görseli ya da ayırt edici arayüz ögesi
   kopyalanmamıştır; bu yazılımlar yalnızca genel kullanım alışkanlıkları açısından göz önünde tutulmuştur.
7. **Genişleme paketindeki marka ve model adları.** "NOTREDA Component" paketinin 22 laboratuvar aleti modelinden bir kısmı
   gerçek ürün adlarını taşır (Fluke 117 / 87V, Rigol DS1054Z / DG1022Z, Tektronix TBS1052B, Siglent SDS1202X-E, UNI-T UT61E,
   Hakko FX-888D, FeelTech FY6900 vb.). Bu adlar sahiplerinin markalarıdır ve pakette yalnızca modelin hangi ürün sınıfını
   andırdığını belirtmek için kullanılmıştır; modeller paketin kendi şablonlarından üretilmiş genel gövdelerdir (paketin kendi
   bildirimine göre üretici logosu ya da çizimi içermez; bu, bu sürümde ayrıca denetlenmemiştir).
   Bu modeller **ölçüm yapmaz** (ekranlarındaki yazı sabittir). Ticari dağıtımdan önce bu adların ürün içinde kullanımının
   (tanımlayıcı kullanım sınırları içinde kalıp kalmadığının) bir hukukçu tarafından değerlendirilmesi **önerilir**; istenirse
   adlar genel adlarla ("El tipi multimetre", "2 kanallı osiloskop") değiştirilebilir.
8. **Devre kütüphanesi (0.12.0).** Devrelerin topolojileri elektronik öğretiminin ortak yapılarıdır (gerilim bölücü, köprü
   doğrultucu, ortak emiterli yükselteç, 555 kararsız çalışma …); anlatımları, parça değerleri, yerleşimleri ve hesapları bu
   proje için yazılmıştır. Millî Eğitim Bakanlığı öğretim programlarının ve açık ders kitaplarının yalnızca **konu
   başlıklarına** kapsam denetimi için bakılmıştır; içerik alınmamıştır. Kütüphane hiçbir kurum tarafından onaylanmamıştır
   ve bir öğretim programının resmî karşılığı değildir (\`education/SOURCES.md\`).
9. **Aile modelleri (0.12.0).** Genişleme paketinin parçalarına bağlanan simülasyon modelleri motorun kendi genel
   modelleridir (diyot, BJT, MOSFET, işlemsel yükselteç makrosu, lojik davranış tabloları …); hiçbir üreticinin SPICE modeli,
   alt devresi ya da şifreli modeli kullanılmamış ve dağıtılmamıştır. Parçaya verilen değerler paketin doğrulanmamış
   verisidir; lojik entegrelerin doğruluk tabloları parça numarasının genel kabul görmüş işlevidir.
10. **Üretici verilerinden türetilen sabitler (0.12.0).** DC motorun (FA-130RA) tork ve hız sabitleri üreticinin yayımladığı
    çalışma noktalarından, SIP-9 direnç ağının ayak izi ölçüleri üreticinin veri sayfasındaki ölçülerden hesaplanmıştır.
    Yalnızca sayısal değerler okunmuştur; veri sayfaları, eğrileri ve çizimleri dağıtılmaz.

## 4. Geliştirme ve doğrulama araçları (dağıtılmaz)

Aşağıdaki paketler yalnızca derleme, test ve doğrulama sırasında kullanılır; kurulum paketine girmez
(paket içeriği \`dist/\` + çalışma zamanı varlıklarıdır, \`node_modules\` dağıtılmaz).

${table(
  ['Paket', 'Sürüm', 'Lisans', 'Bildiren çalışma alanı'],
  [...development.keys()].sort().map((name) => {
    const item = describe(name);
    return [`\`${name}\``, item.version, item.license, [...development.get(name)].sort().join(', ')];
  }),
)}

Paket olmayan araçlar:

| Araç | Lisans | Not |
| --- | --- | --- |
| Blender 5.3 | GPL-2.0-or-later | PC 3 varlık üretiminde ve genişleme paketinin modellerinde hareketli parçaların ayrılmasında, resmî Python arayüzüyle kullanılmıştır. GPL, Blender ile üretilen dosyaları kapsamaz; Blender çalışma zamanında gerekmez ve dağıtılmaz |
| ngspice (\`eecircuit-engine\` içindeki WebAssembly derlemesi) | Ağırlıklı olarak Modified BSD | Yalnızca simülasyon paketinin bağımsız referans karşılaştırma testlerinde; ürünle dağıtılmaz. Dağıtılmak istenirse lisansı ayrıca incelenmelidir |
| \`gerber-parser\`, \`gerber-plotter\`, \`pcb-stackup\` | MIT | Üretim dosyalarının bağımsız doğrulaması (yalnızca testler) |
| Node.js, npm | MIT, Artistic-2.0 | Derleme ve test ortamı |

## 5. Kurulu tüm paketlerin lisans dağılımı

Doğrudan ve dolaylı ${installedCount} paketin lisans tanımlayıcıları (\`package-lock.json\` ve paket bildirimleri):

${table(['Lisans', 'Paket sayısı'], tallyRows.map(([license, count]) => [license, String(count)]))}

İzin verici lisanslar (MIT, ISC, Apache-2.0, BSD, 0BSD, BlueOak, OFL, CC0, BSL-1.0, Python-2.0) dışındaki tanımlayıcılar:

${review.length > 0 ? table(['Paket', 'Sürüm', 'Lisans', 'Durum'], review) : '_Yok._'}

Kurulu ağaçta GPL/LGPL/AGPL lisanslı paket ${copyleft.length > 0 ? `**VARDIR** (${copyleft.map(([license, count]) => `${license}: ${count}`).join(', ')}) — yukarıdaki tabloya bakın` : 'yoktur'}.
MPL-2.0 lisanslı paketler derleme aracının (CSS işleme) platform ikilileridir; yalnızca geliştirme sırasında kullanılır.

## 6. Dağıtımdan önce sahibin karar vermesi gerekenler

- Ürünün dağıtım lisansı (bkz. 1).
- Arduino kart ölçülerinin CC BY-SA 4.0 kaynağına ilişkin değerlendirme (bkz. 3, madde 1).
- Genişleme paketindeki gerçek ürün adlarının (ölçü aleti markaları) üründe kalıp kalmayacağı (bkz. 3, madde 7).
- Kurulum dosyasının kod imzası: **bu derleme imzalanmamıştır** (yetkili sertifika yoktur).
`;

const markdownFile = path.join(root, 'LICENSE_NOTICES.md');
const markdownText = markdown.replace(/\r\n/g, '\n');

if (check) {
  const current = (file) => (existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null);
  const stale = [];
  if (current(noticesFile) !== noticesText) stale.push(path.relative(root, noticesFile));
  if (current(markdownFile) !== markdownText) stale.push(path.relative(root, markdownFile));
  if (stale.length > 0) {
    console.error(`Out of date: ${stale.join(', ')}. Run "npm run licenses".`);
    process.exit(1);
  }
  console.log('licence notices are up to date');
} else {
  mkdirSync(path.dirname(noticesFile), { recursive: true });
  writeFileSync(noticesFile, noticesText, 'utf8');
  writeFileSync(markdownFile, markdownText, 'utf8');
  console.log(`bundled: ${shipped.map((item) => `${item.name}@${item.version} (${item.license})`).join(', ')}`);
  console.log(`runtime: ${electron.name}@${electron.version} (${electron.license})`);
  console.log(`licences in the installed tree (${installedCount} packages): ${tallyRows.map(([license, count]) => `${license} x${count}`).join(', ')}`);
  console.log(`wrote ${path.relative(root, noticesFile)} and ${path.relative(root, markdownFile)}`);
}
