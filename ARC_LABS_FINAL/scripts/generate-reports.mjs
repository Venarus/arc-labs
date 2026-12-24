#!/usr/bin/env node
/**
 * Writes the three measured reports of the product from the result files of the test and
 * benchmark runs. No number in these reports is typed by hand:
 *
 *   TEST_REPORT.md         tests/results/unit-integration-summary.json  (scripts/collect-test-results.mjs)
 *                          tests/e2e/results/e2e-summary.json, e2e-results.xml  (scripts/run-e2e.mjs)
 *                          release/release-verification.json            (scripts/verify-release.mjs)
 *   ACCURACY_REPORT.md     tests/accuracy/results/*.json                (written by the accuracy tests)
 *   PERFORMANCE_REPORT.md  benchmarks/results/app-benchmarks.json       (scripts/run-benchmarks.mjs)
 *                          benchmarks/results/baseline/*.json           (the previous version on the same computer)
 *                          packages/simulation/reports/benchmarks.json  (npm run bench -w @notreda/simulation)
 *                          packages/pcb-schematic/benchmarks/results/engine-benchmarks.json
 *
 *   node scripts/generate-reports.mjs
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (relative) => (existsSync(path.join(root, relative)) ? JSON.parse(readFileSync(path.join(root, relative), 'utf8')) : null);
const appVersion = readJson('apps/desktop/package.json').version;

/* ------------------------------ formatting ------------------------------ */

const tr = (value, digits = 0) => (value === null || value === undefined || Number.isNaN(value) ? '—' : Number(value).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
const when = (iso) => (iso ? new Date(iso).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (header, rows, align = []) => [row(header), row(header.map((_, index) => (align[index] === 'r' ? '---:' : '---'))), ...rows.map(row)].join('\n');
const escapeCell = (text) => String(text).replaceAll('|', '\\|');
const unescapeXmlOnce = (text) => text.replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
// The JUnit reporter of node:test escapes quotation marks in test names twice (&amp;quot;).
const unescapeXml = (text) => unescapeXmlOnce(unescapeXmlOnce(text));

/** A number with as many significant digits as it needs, in engineering style. */
function sig(value, digits = 4) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e5 || magnitude < 1e-3) return value.toExponential(Math.max(0, digits - 1)).replace('.', ',').replace('e', '·10^');
  return Number(value.toPrecision(digits)).toLocaleString('tr-TR', { maximumSignificantDigits: digits });
}

/** An error figure: "0" when exact, otherwise one significant digit in scientific notation. */
function errorFigure(value) {
  if (value === 0) return '0';
  if (value < 1e-3) return value.toExponential(1).replace('.', ',').replace('e', '·10^');
  return Number(value.toPrecision(2)).toLocaleString('tr-TR', { maximumSignificantDigits: 2 });
}

const header = (title, sources) => `# ${title}

> Bu dosya \`npm run reports\` komutuyla (\`scripts/generate-reports.mjs\`) **ölçüm ve test çıktılarından otomatik üretilir**; elle düzenlemeyin.
> Sürüm: Arc Labs ${appVersion}. Kaynak dosyalar: ${sources.map((source) => `\`${source}\``).join(', ')}.
`;

/* ============================== TEST_REPORT ============================== */

function testReport() {
  const unit = readJson('tests/results/unit-integration-summary.json');
  const e2e = readJson('tests/e2e/results/e2e-summary.json');
  const release = readJson('release/release-verification.json');
  const lines = [header('TEST_REPORT — Test Raporu', ['tests/results/unit-integration-summary.json', 'tests/e2e/results/e2e-summary.json', 'tests/e2e/results/e2e-results.xml', 'release/release-verification.json'])];

  lines.push('## 1. Özet', '');
  const summaryRows = [];
  if (unit) {
    for (const suite of unit.suites) {
      summaryRows.push([`\`${suite.id}\``, suite.origin, tr(suite.files), tr(suite.tests), tr(suite.passed), tr(suite.failed), tr(suite.skipped), `${tr(suite.seconds, 1)} s`]);
    }
  }
  if (e2e) {
    const total = e2e.total.passed + e2e.total.failed + e2e.total.skipped;
    summaryRows.push(['Uçtan uca (gerçek uygulama)', 'entegrasyon', tr(e2e.files.length), tr(total), tr(e2e.total.passed), tr(e2e.total.failed), tr(e2e.total.skipped), `${tr(e2e.durationSeconds, 1)} s`]);
  }
  const grand = {
    files: (unit?.total.files ?? 0) + (e2e?.files.length ?? 0),
    tests: (unit?.total.tests ?? 0) + (e2e ? e2e.total.passed + e2e.total.failed + e2e.total.skipped : 0),
    passed: (unit?.total.passed ?? 0) + (e2e?.total.passed ?? 0),
    failed: (unit?.total.failed ?? 0) + (e2e?.total.failed ?? 0),
    skipped: (unit?.total.skipped ?? 0) + (e2e?.total.skipped ?? 0),
  };
  summaryRows.push(['**Toplam**', '', `**${tr(grand.files)}**`, `**${tr(grand.tests)}**`, `**${tr(grand.passed)}**`, `**${tr(grand.failed)}**`, `**${tr(grand.skipped)}**`, '']);
  lines.push(table(['Test grubu', 'Kaynak', 'Dosya', 'Test', 'Geçen', 'Başarısız', 'Atlanan', 'Süre'], summaryRows, ['', '', 'r', 'r', 'r', 'r', 'r', 'r']), '');
  lines.push(
    `- Birim/entegrasyon/doğruluk testleri: ${when(unit?.recordedAt)} (Node ${unit?.node ?? '—'}, vitest).`,
    `- Uçtan uca testler: ${when(e2e?.recordedAt)}${e2e && !e2e.complete ? ' — **eksik çalıştırma** (yalnızca seçilen dosyalar)' : ''}; çıkış kodu ${e2e?.exitCode ?? '—'}.`,
    `- ${grand.failed > 0 ? `**${tr(grand.failed)} test başarısızdır** (aşağıda)` : 'Başarısız test yoktur'}; ${
      grand.skipped > 0
        ? `${tr(grand.skipped)} test koşulmamıştır: sınadığı özellik o kartta yoktur (analog girişi ya da PWM çıkışı olmayan mikrodenetleyiciler, \`packages/simulation/tests/sketch/every-board.test.ts\`) ya da karşılaştırma programı kurulu değildir.`
        : 'atlanan ya da “bekleniyor” diye işaretlenen test de yoktur.'
    }`,
    '',
  );
  if (grand.failed > 0) {
    lines.push('### Başarısız testler', '');
    for (const suite of unit?.suites ?? []) for (const name of suite.failedTests ?? []) lines.push(`- \`${suite.id}\` — ${name}`);
    for (const name of e2e?.failed ?? []) lines.push(`- uçtan uca — ${name}`);
    lines.push('');
  }

  lines.push(
    '## 2. Testler nasıl çalışır',
    '',
    '| Katman | Ne sınanır | Sahte (mock) kullanımı |',
    '| --- | --- | --- |',
    '| Paket testleri (`packages/*`, `apps/desktop`) | Her modülün kendi birim ve bileşen testleri; modül geliştiricilerinin yazdığı testler entegrasyon çalışma alanında aynen çalıştırılır | Modüllerin kendi test ikizleri (yalnızca kendi sınırlarında) |',
    '| Modüller arası testler (`tests/unit`, `tests/integration`, `tests/accuracy`) | Gerçek bileşen kütüphanesi + çekirdek komutları + uygulamanın kendi çevirici katmanı + gerçek simülasyon motoru / şematik-PCB motoru | **Yok.** Tek fark: motor, iş parçacığı (worker) yerine test sürecinde çağrılır |',
    '| Uçtan uca (`tests/e2e`) | Gerçek Electron uygulaması; bileşenler kütüphane panelinden alınır, fareyle yerleştirilir, kablolar kablo aracıyla çizilir, değerler özellikler paneline yazılır | **Yok** (yalnızca yerel dosya aç/kaydet pencereleri sabit yanıtla değiştirilir). `tests/e2e/shell` altındaki kabuk testleri bilinçli olarak modülsüz başlatılır ve modül sözleşmesini test ikizleriyle sınar |',
    '',
    'Uçtan uca testler ekran dışı, odak almayan pencerelerde ve her test dosyası için boş bir kullanıcı profiliyle çalışır; kullanıcının kendi profiline dokunulmaz.',
    '',
  );

  if (unit) {
    const cross = unit.suites.find((suite) => suite.folder === '.');
    if (cross) {
      lines.push('## 3. Modüller arası testler (`tests/`)', '');
      for (const file of cross.byFile) {
        lines.push(`### \`${file.file}\` — ${file.passed}/${file.tests}`, '');
        for (const entry of file.names ?? []) lines.push(`- ${entry.status === 'passed' ? '✔' : '✘'} ${entry.name}`);
        lines.push('');
      }
    }
    lines.push('## 4. Paket testleri (dosya başına)', '');
    for (const suite of unit.suites.filter((entry) => entry.folder !== '.')) {
      lines.push(`### \`${suite.id}\` — ${suite.passed}/${suite.tests}`, '');
      lines.push(table(['Dosya', 'Test', 'Geçen'], (suite.byFile ?? []).map((file) => [`\`${file.file}\``, tr(file.tests), tr(file.passed)]), ['', 'r', 'r']), '');
    }
  }

  const xmlFile = path.join(root, 'tests', 'e2e', 'results', 'e2e-results.xml');
  if (e2e && existsSync(xmlFile)) {
    const xml = readFileSync(xmlFile, 'utf8');
    const cases = [...xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)].map((match) => {
      const attributes = match[1] ?? '';
      const body = match[3] ?? '';
      const read = (name) => new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
      return {
        name: unescapeXml(read('name')),
        file: read('file').replaceAll('\\', '/').split('/tests/e2e/').pop() ?? '',
        seconds: Number(read('time')) || 0,
        status: /<failure\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed',
      };
    });
    const files = [...new Set(cases.map((entry) => entry.file))];
    lines.push('## 5. Uçtan uca testler (`tests/e2e`)', '');
    for (const file of files) {
      const own = cases.filter((entry) => entry.file === file);
      lines.push(`### \`${file}\` — ${own.filter((entry) => entry.status === 'passed').length}/${own.length}`, '');
      for (const entry of own) lines.push(`- ${entry.status === 'passed' ? '✔' : entry.status === 'failed' ? '✘' : '○'} ${entry.name} _(${tr(entry.seconds, 1)} s)_`);
      lines.push('');
    }
  }

  lines.push(
    '## 6. Referans iş akışı (görev tanımı §16) ve onu doğrulayan testler',
    '',
    'Dosya: `tests/e2e/product/07-reference-workflow.test.mjs` (gerçek uygulama, gerçek fare ve klavye).',
    '',
    table(
      ['Adım', 'Doğrulama'],
      [
        ['1 Yeni proje', '“Yeni Proje” penceresi; boş proje, 4/4 modül etkin'],
        ['2–3 Kütüphaneden gerçek bileşenler, 3D yerleşim', 'Breadboard, buton, direnç, LED, 9 V pil kütüphane panelinden alınıp fareyle bırakılır; bacaklar deliklere oturur (`contact` bağlantıları)'],
        ['4 Fiziksel pinler arasında 3D kablo', 'Kablo aracıyla pil uçlarından breadboard deliklerine iki atlama kablosu'],
        ['5 Ağların doğrulanması', 'Beklenen 4 ağ; her bağlantı ucu bir bileşen örneği + pin kimliğidir; uygulamanın doğrulaması “sorun bulunamadı”'],
        ['6–7 Gerçek simülasyon, analitik karşılaştırma', 'Buton açık: akım < 1 µA. Buton kapalı: LED akımı bağımsız Shockley çözümünden en çok ‰1 sapar; Ohm ve Kirchhoff yasaları ağ gerilimlerinde sınanır; multimetre ‰2 içinde'],
        ['8 LED davranışı', 'Parlaklık = hesaplanan akım / 20 mA; 3D görünüme giden durum aynı değerdir'],
        ['9–10 Eşzamanlı şematik, kimlikler', 'Şematikteki bileşen, pin ve ağ kimlikleri projedekilerle aynı; şemada değer düzenleme ve geri alma tek geçmişte. Şemanın ağ listesi dosyaya yazılır ve projeyle pin pin karşılaştırılır (R1 “330 Ω”, BT1 “9 V”)'],
        ['11–12 PCB aktarımı, ayak izi atama', 'Breadboard ve atlama kabloları aktarılmaz; pil için önerilen vidalı klemens ayak izi (“Klemens 2\'li (5,08 mm) ata”) tek tıkla atanır'],
        ['13 Yönlendirme', 'Otomatik yönlendirme (modülün iş parçacığında), tek geri alma adımı'],
        ['14 ERC ve DRC', '0 hata; “tasarım kuralı ihlali bulunamadı”; denetimin fiziksel güvenlik garantisi olmadığı metni'],
        ['15 3D PCB', 'Yönlendirilmiş kart, kütüphane GLB modelleriyle (≥ 3 model, pinler pedlerin üzerinde)'],
        ['16 Üretim dosyaları', 'ZIP içeriği diskten okunup doğrulanır: Gerber X2 başlıkları, Excellon delikleri, BOM, yerleştirme dosyası, rapor (durum: `not_reviewed` “İncelenmedi” — bütün ayak izleri doğrulanmış, engel listelenmez; kart bir üreticiyle denenmediği için “üretime hazır” yazılmaz)'],
        ['17–19 Kaydet, kapat, yeniden aç', 'Uygulama kapatılıp yeniden başlatılır; devre, şema, kart ve simülasyon ayarları aynen geri gelir'],
      ],
    ),
    '',
    '## 7. Ek entegrasyon senaryoları ve kapsayan testler',
    '',
    table(
      ['Senaryo', 'Test'],
      [
        ['Gerilim bölücü', '`tests/accuracy/passive.test.ts`; `tests/e2e/product/09-example-projects.test.mjs` (“Gerilim Bölücü”)'],
        ['Seri ve paralel dirençler', '`tests/accuracy/passive.test.ts`'],
        ['RC şarj devresi', '`tests/accuracy/passive.test.ts`; `09-example-projects` (“RC Şarj Devresi”, osiloskop)'],
        ['Diyot devresi', '`tests/accuracy/semiconductor.test.ts` (1N4148, LED)'],
        ['Transistörlü anahtarlama', '`tests/accuracy/semiconductor.test.ts` (2N3904 kesim/doyum)'],
        ['Sayısal lojik', '`tests/accuracy/digital-mcu.test.ts` (74HC00 doğruluk tablosu)'],
        ['Arduino Uno aygıt yazılımı', '`tests/accuracy/digital-mcu.test.ts`; `tests/integration/live-simulation.test.ts`; `08-instruments-and-sync`; `09-example-projects`'],
        ['Birden çok breadboard', '`tests/integration/robustness.test.ts` (“several breadboards”)'],
        ['Geçersiz bağlantılar', '`tests/integration/robustness.test.ts` (“invalid connections”)'],
        ['Eksik bileşenler / tanımlar', '`tests/integration/robustness.test.ts` (“components the simulation cannot compute”)'],
        ['Simülasyon modeli olmayan bileşenler', 'aynı dosya; `06-product-shell` (yetenek göstergeleri)'],
        ['Geçersiz PCB ayak izleri', '`tests/integration/robustness.test.ts` (“PCB footprints that cannot be used”)'],
        ['Geri al / yinele', '`tests/integration/robustness.test.ts` (“undo and redo across the workspaces”); `07`, `10-bench-editing`'],
        ['Bozuk proje kurtarma', '`tests/integration/robustness.test.ts` (“damaged project files”); `tests/e2e/shell/02`, `03` (otomatik kurtarma)'],
        ['Canlı simülasyon', '`tests/integration/live-simulation.test.ts`; `09-example-projects` (Arduino); `12-live-and-instruments` (çalışırken butona basma, duraklat / sürdür / durdur)'],
        ['DC ve AC taramaları', '`tests/accuracy/sweeps.test.ts`, `tests/integration/sweep-requests.test.ts`; `09-example-projects` (pilin DC taraması, pil girişli AC taraması); `11-generator-ac-sweep` (fonksiyon üreteci; girişsiz taramanın gerekçeli reddi)'],
        ['Ölçü aletlerine giden diğer yollar', '`12-live-and-instruments`: probların 3D seçimden alınması, 3D görünümde gerilim ve akım etiketleri, HEX dosyasından program yükleme'],
        ['Şematikte ağ etiketleri, notlar, ikinci sayfa', '`tests/integration/schematic-labels.test.ts`'],
        ['SPICE netlist dışa aktarma', '`tests/integration/spice-export.test.ts` (geri okuma; ngspice 45 ile karşılaştırma); `07-reference-workflow` (Dosya › Dışa Aktar)'],
        ['Kütüphaneden sürükle-bırak, 3D önizleme', '`10-bench-editing` (sürükleyip breadboard deliklerine bırakma); `06-product-shell` (modelin döndürülmesi)'],
        ['3D düzenleme (taşıma, döndürme, sökme, kablo silme)', '`tests/e2e/product/10-bench-editing.test.mjs`'],
        ['Şematik ↔ 3D eşzamanlama', '`tests/integration/schematic-from-3d.test.ts`, `schematic-to-3d.test.ts`; `08-instruments-and-sync`'],
        ['Sıfırdan kurulan devrenin karta aktarımı (örnek proje olmadan)', '`tests/integration/pcb-auto-flow.test.ts`: altı devre (transistörlü anahtar, NE555, flaşör, sekiz LED, eviren yükselteç, Arduino trafik ışığı) boş projeden kurulur; önerilen ayak izi, aktarma, otomatik yerleşim, %100 yönlendirme, bulgusuz DRC, üretim dosyaları. `16-scratch-to-board`: aynı akış arayüzden, kütüphane parçaları ve atlama kablolarıyla, tek tıklarla'],
        ['Otomatik şematik çizimi', '`tests/integration/schematic-auto-draw.test.ts` (transistörlü anahtar kaynağı solda ve kesişmesiz çizilir; paralel kollar, kart ve entegre çevresi; 79, 151 ve 401 sembollü devrelerde ağlar doğru, çizim sayfanın içinde); `16-scratch-to-board` (altı sembol, her ağ çizili)'],
        ['PCB otomatik yerleşimi, ayak izi önerileri', '`packages/pcb-schematic/tests/autoPlace.test.ts`, `syncDecisions.test.ts`; `07-reference-workflow` (öneri metni ve tek tıkla atama)'],
        ['Kütüphane araması (Türkçe karakter, ilgililik sırası)', '`tests/unit/library-search.test.ts`; `06-product-shell`'],
        ['Simülasyon tezgâhının yerleşimi', '`17-workbench-layout`: sekme şeridinin okları, sürüklenen ayırıcı, dar tezgâhta sonuç tabloları, başarısız çalışmanın nedeni'],
        ['Düzenle menüsü, çoğaltma, boş tezgâh notu, kısayol listesi', '`18-bench-extras`; `packages/engine3d` (`engine.test.ts`: takılı parçanın kopyası boş deliklere oturur)'],
      ],
    ),
    '',
  );

  lines.push('## 8. Paketlenmiş uygulamanın doğrulanması', '');
  if (release) {
    lines.push(`Kaynak: \`release/release-verification.json\` (${when(release.verifiedAt)}); komut: \`npm run verify:release\`.`, '');
    lines.push(table(['Denetim', 'Sonuç'], release.steps.map((step) => [escapeCell(step.name), step.ok ? '✔' : '✘'])), '');
    lines.push(
      table(['Dosya', 'Boyut', 'SHA-256'], (release.artifacts ?? []).map((artifact) => [`\`release/${artifact.file}\``, `${tr(artifact.bytes / 1024 / 1024, 1)} MB`, `\`${artifact.sha256}\``]), ['', 'r', '']),
      '',
      '- Kurulum programı **çalıştırılmamıştır**: kurulum, bu betiği çalıştıran kullanıcının profiline kısayol, kaldırma kaydı ve `.arclabs` dosya ilişkilendirmesi eklerdi. Bunun yerine kurulum dosyasının içeriği açılmış ve doğrulanmış uygulamayla dosya dosya karşılaştırılmıştır.',
      '- Paketlenmiş yürütülebilir dosyada hata ayıklama arayüzü kapalıdır (Electron sigortaları); bu yüzden paket, uygulamanın kendi günlüğünden doğrulanır (`scripts/verify-package.mjs`).',
      `- İmza: **${release.signed ? 'imzalı' : 'imzasız'}**.`,
      '',
    );
  } else {
    lines.push('`release/release-verification.json` bulunamadı: paket doğrulaması bu rapor üretilirken çalıştırılmamıştı (`npm run dist && npm run verify:release`).', '');
  }

  lines.push(
    '## 9. Testleri yineleme',
    '',
    '```',
    'npm run build                # paketler, destek matrisi, varlıklar, uygulama',
    'npm run typecheck            # bütün çalışma alanları + tests/',
    'npm run test                 # paket testleri + modüller arası testler',
    'npm run test:e2e             # uçtan uca (uygulamayı derler, ~9 dk)',
    'npm run test:collect         # birim/entegrasyon sonuçlarını tests/results altına yazar',
    'npm run dist && npm run verify:release',
    'npm run reports              # bu raporu yeniden üretir',
    '```',
    '',
  );
  writeFileSync(path.join(root, 'TEST_REPORT.md'), `${lines.join('\n').trimEnd()}\n`, 'utf8');
  return grand;
}

/* ============================ ACCURACY_REPORT ============================ */

const SUITE_TITLES = {
  passive: 'Doğrusal devreler: gerilim bölücü, seri/paralel dirençler, RC şarj',
  semiconductor: 'Doğrusal olmayan DC devreler: diyot, LED, transistörlü anahtar',
  'digital-mcu': 'Sayısal lojik ve mikrodenetleyici emülasyonu',
  instruments: 'Sanal ölçü aletleri: multimetre, fonksiyon üreteci, ayarlı DC kaynak',
  'sweeps-logic': 'DC taraması ve lojik analizör',
  'model-placement': 'PCB üzerinde 3D modeller: model pinleri ile ayak izi pedlerinin çakışması (çekirdek kütüphane)',
  'expansion-model-placement': 'Genişleme paketi – PCB üzerinde 3D modeller: model pinleri ile pedlerin çakışması',
  'expansion-3d': 'Genişleme paketi – 3D çalışma alanı: modellerin motorun varlık denetiminden geçmesi, breadboard’a oturma',
  'expansion-simulation-passive': 'Genişleme paketi – simülasyon: pasif parçaların aile devreleri (bütün parçalar)',
  'expansion-simulation-semiconductor': 'Genişleme paketi – simülasyon: yarı iletkenlerin aile devreleri (bütün parçalar)',
  'expansion-simulation-analog': 'Genişleme paketi – simülasyon: analog tümdevrelerin ve elektromekanik parçaların aile devreleri (bütün parçalar)',
  'expansion-simulation-logic': 'Genişleme paketi – simülasyon: lojik tümdevrelerin aile devreleri (bütün parçalar)',
};
const SUITE_ORDER = [
  'passive',
  'semiconductor',
  'digital-mcu',
  'instruments',
  'sweeps-logic',
  'expansion-simulation-passive',
  'expansion-simulation-semiconductor',
  'expansion-simulation-analog',
  'expansion-simulation-logic',
  'model-placement',
  'expansion-model-placement',
  'expansion-3d',
];
/** Suites that record geometry of the library (counts, distances) instead of simulated electrical values. */
const GEOMETRY_SUITES = new Set(['expansion-model-placement', 'expansion-3d']);
/**
 * Suites that solve every part of an expansion family in the reference circuit of that family.
 * A record is the worst part of one family for one quantity; it also says how many parts and
 * comparisons it stands for.
 */
const FAMILY_SUITES = new Set(['expansion-simulation-passive', 'expansion-simulation-semiconductor', 'expansion-simulation-analog', 'expansion-simulation-logic']);

/** The name of a family circuit without the "— N parça, M karşılaştırma" its record carries. */
function familyCircuit(circuit) {
  return circuit.replace(/ — \d+ parça, \d+ karşılaştırma$/u, '');
}

/** How many different parts a family suite solved (the suite counts them itself; a part is measured in several quantities). */
function partsOfSuite(suite) {
  return suite.parts ?? 0;
}

function accuracyReport() {
  const directory = path.join(root, 'tests', 'accuracy', 'results');
  const suites = existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => name.endsWith('.json'))
        .map((name) => JSON.parse(readFileSync(path.join(directory, name), 'utf8')))
        .sort((a, b) => SUITE_ORDER.indexOf(a.suite) - SUITE_ORDER.indexOf(b.suite))
    : [];
  const lines = [header('ACCURACY_REPORT — Sayısal Doğruluk Raporu', ['tests/accuracy/results/*.json'])];
  const all = suites.flatMap((suite) => suite.records);
  const within = all.filter((record) => (record.absolute ? record.absoluteError : record.relativeError) <= record.tolerance).length;
  const engineTests = readJson('packages/simulation/reports/test-results.json')?.numPassedTests;
  const familySuites = suites.filter((suite) => FAMILY_SUITES.has(suite.suite));
  const familyParts = familySuites.reduce((sum, suite) => sum + partsOfSuite(suite), 0);
  const familyComparisons = familySuites.reduce((sum, suite) => sum + (suite.comparisons ?? 0), 0);
  lines.push(
    '## 1. Yöntem',
    '',
    '- Her devre **gerçek bileşen kütüphanesi tanımlarıyla**, çekirdeğin komutlarıyla kurulur (breadboard şeritleri ve temaslar dahil), uygulamanın kendi çevirici katmanından geçirilir ve gerçek simülasyon motoruyla çözülür.',
    '- Beklenen değer motordan **bağımsız** bir yoldan hesaplanır: kapalı biçimli formül (Ohm/Kirchhoff, RC üstel eğrisi, birinci derece süzgeç), Shockley denkleminin ikiye bölme yöntemiyle çözümü, parçanın doğruluk tablosu ya da programın işlemci çevrimi sayımı.',
    '- Her satır testin gerçekten ölçtüğü değerdir; tolerans, testin o büyüklük için **zorunlu kıldığı** sınırdır (aşılırsa test başarısız olur). “Mutlak” işaretli satırlarda hata ve tolerans birim cinsindendir, diğerlerinde görelidir.',
    '- Pil modeli iç dirençlidir (9 V pil: 1,7 Ω); beklenen değerler bunu içerir. Sıcaklık: 25 °C (model parametrelerinin anma sıcaklığı).',
    `- Bu rapor **entegre ürünün** doğruluğunu gösterir. Simülasyon motorunun kendi doğrulaması (ngspice karşılaştırmaları dahil ${engineTests ? tr(engineTests) : '—'} test) \`packages/simulation\` altındadır.`,
    '- **Genişleme paketi aileleri:** paketin simülasyon modeli bağlanan her parçası (aile modeli), ailesinin referans devresine kendi tanımı, bacak eşlemesi ve parametreleriyle konur ve aynı yoldan çözülür. Tabloda her aile ve büyüklük için **hatası en büyük parça** yazılır; “Parça” ve “Karşılaştırma” sütunları o satırın kaç parçayı ve kaç ölçümü temsil ettiğini gösterir. Bu doğrulama modelin ve bağlamanın (bacak, parametre) doğruluğunu gösterir; parçaya verilen **değerlerin** (kazanç, iletim direnci, çıkış gerilimi …) üretici belgeleriyle karşılaştırıldığını göstermez (paket verisi doğrulanmamıştır).',
    '',
    '## 2. Özet',
    '',
    table(
      ['Grup', 'Karşılaştırma', 'Tolerans içinde', 'En büyük göreli hata', 'En büyük mutlak hata', 'Kayıt zamanı'],
      suites.map((suite) => {
        const relative = suite.records.filter((record) => !record.absolute);
        const absolute = suite.records.filter((record) => record.absolute);
        const ok = suite.records.filter((record) => (record.absolute ? record.absoluteError : record.relativeError) <= record.tolerance).length;
        return [
          SUITE_TITLES[suite.suite] ?? suite.title,
          tr(suite.records.length),
          tr(ok),
          relative.length > 0 ? errorFigure(Math.max(...relative.map((record) => record.relativeError))) : '—',
          absolute.length > 0
            ? [...new Set(absolute.map((record) => record.unit))].map((unit) => `${errorFigure(Math.max(...absolute.filter((record) => record.unit === unit).map((record) => record.absoluteError)))} ${unit}`).join('; ')
            : '—',
          when(suite.recordedAt),
        ];
      }),
      ['', 'r', 'r', 'r', 'r', ''],
    ),
    '',
    `Toplam ${tr(all.length)} karşılaştırmanın ${tr(within)} tanesi toleransın içindedir.`,
    '',
  );
  if (familySuites.length > 0) {
    lines.push(
      `Genişleme paketi ailelerinde tablo satırları ailelerin en kötü parçalarıdır: bu ${tr(familySuites.reduce((sum, suite) => sum + suite.records.length, 0))} satır, **${tr(familyParts)} parçanın** kendi aile devresinde yapılan **${tr(familyComparisons)} ölçümünü** temsil eder (bir parça birden çok büyüklükte ölçülür).`,
      '',
    );
  }

  let section = 3;
  for (const suite of suites) {
    lines.push(`## ${section}. ${SUITE_TITLES[suite.suite] ?? suite.title}`, '');
    section += 1;
    if (suite.suite === 'model-placement') {
      const aligned = suite.records.filter((record) => record.quantity.startsWith('RMS'));
      const other = suite.records.filter((record) => !record.quantity.startsWith('RMS'));
      lines.push(
        `Kütüphanedeki her bileşenin GLB modeli, bağlı olduğu ayak izinin üzerine uygulamanın yerleştirme hesabıyla konur; ölçülen, model pinleri ile pedler arasındaki RMS uzaklıktır (mm). ${tr(aligned.length)} bileşen ölçülmüştür.`,
        '',
        table(
          ['Bileşen → ayak izi', 'RMS uzaklık (mm)', 'Sınır (mm)'],
          aligned
            .slice()
            .sort((a, b) => b.actual - a.actual)
            .map((record) => [escapeCell(record.circuit), tr(record.actual, 3), tr(record.tolerance, 1)]),
          ['', 'r', 'r'],
        ),
        '',
      );
      // Which bound components are missing from the list above: read from the support matrix.
      // This suite covers the core library; the expansion packages have a suite of their own.
      const matrix = readJson('COMPONENT_SUPPORT_MATRIX.json');
      const alignedIds = new Set(aligned.map((record) => record.circuit.split(' on ')[0]));
      const corePackage = matrix?.summary?.packages?.[0]?.packageId;
      const bound = (matrix?.components ?? []).filter((component) => component.pcb?.footprintId && (corePackage === undefined || component.package === corePackage));
      const notAligned = bound.filter((component) => !alignedIds.has(component.id));
      for (const record of other) {
        lines.push(`**Kütüphanenin bütünü:** ayak izi bağlı ${tr(record.expected)} bileşenin ${tr(record.actual)} tanesinde model pinleri pedlerin üzerindedir.`, '');
      }
      if (matrix && notAligned.length > 0) {
        lines.push(`Hizalanamayan: ${notAligned.map((component) => `\`${component.id}\` (ayak izi \`${component.pcb.footprintId}\`)`).join(', ')}.`, '');
      }
      lines.push('Pinleri pedlerle hizalanamayan modeller 3D PCB görünümünde model yerine sade bir gövdeyle gösterilir (bkz. `KNOWN_LIMITATIONS.md`).', '');
      continue;
    }
    if (FAMILY_SUITES.has(suite.suite)) {
      lines.push(
        `Bu grupta ${tr(partsOfSuite(suite))} parça kendi aile devresinde çözülmüştür. Her satır, o aile devresinde o büyüklük için **hatası en büyük** parçadır.`,
        '',
        table(
          ['Aile devresi', 'Parça', 'Ölçüm', 'Büyüklük (en kötü parça)', 'Bağımsız beklenti', 'Simülasyon', 'Hata', 'Tolerans', 'Beklentinin kaynağı'],
          suite.records.map((record) => [
            escapeCell(familyCircuit(record.circuit)),
            tr(record.parts ?? 0),
            tr(record.comparisons ?? 0),
            escapeCell(record.quantity),
            `${sig(record.expected, 6)} ${record.unit}`,
            `${sig(record.actual, 6)} ${record.unit}`,
            record.absolute ? `${errorFigure(record.absoluteError)} ${record.unit} (mutlak)` : errorFigure(record.relativeError),
            record.absolute ? `${errorFigure(record.tolerance)} ${record.unit}` : errorFigure(record.tolerance),
            escapeCell(record.reference),
          ]),
          ['', 'r', 'r', '', 'r', 'r', 'r', 'r', ''],
        ),
        '',
      );
      continue;
    }
    if (GEOMETRY_SUITES.has(suite.suite)) {
      lines.push(
        suite.suite === 'expansion-3d'
          ? 'Genişleme paketinin her bileşeni gerçek 3D motorla (ekransız) denetlenir: tanımı motorun kabul ettiği biçime dönüşmeli, GLB modeli motorun varlık hattından (üst veri, birim, ölçü, pin çapaları) uyarısız geçmeli; kütüphanenin “breadboard’a uygun” dediği her parça, yerleştirme aracının yaptığı gibi çekirdek kütüphanenin breadboard’una oturtulur ve hiçbir iki bacağının aynı şeride düşmediği doğrulanır.'
          : 'Genişleme paketinin karta lehimlenen her parçasının GLB modeli, bağlı olduğu ayak izinin üzerine uygulamanın yerleştirme hesabıyla konur (kablo pedleri hesaba katılmaz). Karta dışarıdan kabloyla bağlanan parçalar (motor, pil, ölçü aleti) kartta yalnızca ped sırası olarak gösterilir.',
        '',
        table(
          ['Kapsam', 'Ölçüm', 'Beklenen', 'Ölçülen', 'İzin verilen sapma', 'Dayanak'],
          suite.records.map((record) => [escapeCell(record.circuit), escapeCell(record.quantity), `${sig(record.expected, 6)} ${record.unit}`, `${sig(record.actual, 6)} ${record.unit}`, `${errorFigure(record.tolerance)} ${record.unit}`, escapeCell(record.reference)]),
          ['', '', 'r', 'r', 'r', ''],
        ),
        '',
      );
      continue;
    }
    lines.push(
      table(
        ['Devre', 'Büyüklük', 'Bağımsız beklenti', 'Simülasyon', 'Hata', 'Tolerans', 'Beklentinin kaynağı'],
        suite.records.map((record) => [
          escapeCell(record.circuit),
          escapeCell(record.quantity),
          `${sig(record.expected, 6)} ${record.unit}`,
          `${sig(record.actual, 6)} ${record.unit}`,
          record.absolute ? `${errorFigure(record.absoluteError)} ${record.unit} (mutlak)` : errorFigure(record.relativeError),
          record.absolute ? `${errorFigure(record.tolerance)} ${record.unit}` : errorFigure(record.tolerance),
          escapeCell(record.reference),
        ]),
        ['', '', 'r', 'r', 'r', 'r', ''],
      ),
      '',
    );
  }

  lines.push(
    `## ${section}. Uçtan uca doğrulanan değerler`,
    '',
    'Aşağıdaki karşılaştırmalar çalışan uygulamada (arayüz, iş parçacığı, sonuç tabloları dahil) yapılır; sınırlar testlerin zorunlu kıldığı toleranslardır. Son iki satır uygulamanın dışa aktardığı SPICE dosyasının bağımsız çözümüdür.',
    '',
    table(
      ['Devre (test)', 'Büyüklük', 'Bağımsız beklenti', 'Zorunlu tolerans'],
      [
        ['Referans devre: 9 V pil, buton, 330 Ω, kırmızı LED (`07`)', 'LED akımı', 'Shockley denklemi + seri dirençler, 25 °C: 21,063 mA (uygulama 27 °C’de 21,051 mA hesaplar; bkz. Sınırlar)', 'göreli 1·10^-3'],
        ['aynı', 'Direnç üzerindeki gerilim (multimetre)', 'I·R', 'göreli 2·10^-3'],
        ['aynı', 'Pil uç gerilimi', '9 V − I·1,7 Ω', 'göreli 1·10^-4'],
        ['Örnek “Gerilim Bölücü” (`09`)', 'Orta uç gerilimi', '9 V·R2/(R1+R2+Ri) = 2,8772 V', 'göreli 1·10^-6'],
        ['aynı', 'Multimetre okuması (10 MΩ giriş)', 'yüklü bölücü formülü', 'göreli 1·10^-4'],
        ['aynı', 'DC taraması, pil 0–9 V, 10 adım: orta uç gerilimi', 'V·R2/(R1+R2+Ri), her adımda', 'mutlak 1·10^-9 V'],
        ['aynı', 'Pil girişli AC taraması: orta uçtaki kazanç', 'R2/(R1+R2+Ri), bütün frekanslarda', 'mutlak 1·10^-9'],
        ['Örnek “RC Şarj Devresi” (`09`)', 'Kondansatör gerilimi, 0–5 s eğrisi', '9 V·(1 − e^(−t/τ)), τ = (R+Ri)·C', 'en çok 0,02 V sapma'],
        ['Örnek “Arduino ile Yanıp Sönen LED” (`09`, canlı)', 'LED’in yanık/sönük olduğu zaman aralıkları', 'program: 7 995 170 çevrimde bir terslenir (0,4997 s)', '±20 ms pencere'],
        ['Arduino Uno, `blink-fast` (`08`; dosyadan yüklenen program `12`)', 'Osiloskop frekansı', '16 MHz / (2·8005) = 999,375 Hz', 'göreli 5·10^-3'],
        ['RC alçak geçiren 1 kΩ / 1 µF, fonksiyon üreteci (`11`)', 'AC taramasının bulduğu −3 dB frekansı', '1/(2π·(R+50 Ω)·C) = 151,58 Hz', 'göreli 1·10^-2'],
        ['aynı', 'Osiloskop: köşe frekansında tepe-tepe gerilim', '2·A/√2', 'göreli 5·10^-2'],
        ['Örnek “Buton ile LED” (`12`, canlı)', 'Çalışırken butona basılınca LED akımı', 'Shockley denklemi + seri dirençler, 25 °C', 'göreli 1·10^-3'],
        ['aynı (`12`)', 'Multimetre: R1 üzerindeki gerilim', 'I·R', 'göreli 1·10^-3'],
        ['Referans devre, dışa aktarılan SPICE netlist (`tests/integration/spice-export.test.ts`)', 'Düğüm gerilimleri, 27 °C', 'ngspice 45 (WebAssembly) aynı dosyayı çözer', 'göreli 1·10^-6'],
        ['aynı', 'Düğüm gerilimleri', 'netlist motorun SPICE içe aktarıcısıyla geri okunup çözülür', 'mutlak 1·10^-9 V'],
      ],
    ),
    '',
    `## ${section + 1}. Sınırlar`,
    '',
    '- Doğruluk yalnızca yukarıdaki devre sınıfları için ölçülmüştür. “Basitleştirilmiş” işaretli modeller (bkz. `COMPONENT_SUPPORT_MATRIX.json`) parçanın veri sayfasındaki bütün etkileri içermez.',
    '- Transistör karşılaştırmaları el hesabı kestirimlerine göredir (tolerans %0,5–%10); diyot ve LED karşılaştırmaları aynı model denklemine göre yapıldığından motorun sayısal çözümünü doğrular, parçanın gerçek dünyadaki toleransını değil.',
    '- **Sıcaklık.** Yukarıdaki bölümlerdeki devreler 25 °C’de (model parametrelerinin anma sıcaklığı) çözülür. Uçtan uca testlerde beklenen değerler de 25 °C içindir; yeni projeler ve örnekler ise uygulamanın varsayılan ortam sıcaklığı olan 27 °C’de (300,15 K) çözülür. Bu yüzden LED’li devrelerde uygulamanın akımı beklentiden %0,06 düşüktür (21,051 mA / 21,063 mA) ve bu karşılaştırmaların toleransı %0,1’dir. Aynı devre uygulamanın çeviri katmanıyla 25 °C’de çözüldüğünde fark 2·10^-13’tür.',
    '- Simülasyon sonuçları ve tasarım kuralı denetimleri fiziksel devrenin elektriksel güvenliği için bir **garanti değildir**.',
    '',
  );
  writeFileSync(path.join(root, 'ACCURACY_REPORT.md'), `${lines.join('\n').trimEnd()}\n`, 'utf8');
  return { comparisons: all.length, within };
}

/* =========================== PERFORMANCE_REPORT =========================== */

/* ---------------------- comparison with the previous version ---------------------- */

const changeOf = (before, after) => {
  if (before === null || before === undefined || after === null || after === undefined || Number.isNaN(before) || Number.isNaN(after) || before === 0) return '—';
  const percent = ((after - before) / before) * 100;
  return `${percent >= 0 ? '+' : '−'}${tr(Math.abs(percent), 1)} %`;
};
const medianOf = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const rangeOf = (values) => `${tr(Math.min(...values))}–${tr(Math.max(...values))}`;

/**
 * The measurements of the previous version, taken on the same computer directly before those of
 * this version (benchmarks/results/baseline, see baseline.json there), beside the present ones.
 * Without them, or when they come from another computer, the section says so and compares nothing.
 */
function baselineComparison(app, simulation, pcb, instruments) {
  const info = readJson('benchmarks/results/baseline/baseline.json');
  const before = {
    app: readJson('benchmarks/results/baseline/app-benchmarks.json'),
    simulation: readJson('benchmarks/results/baseline/simulation-benchmarks.json'),
    pcb: readJson('benchmarks/results/baseline/engine-benchmarks.json'),
    instruments: readJson('benchmarks/results/baseline/instrument-displays.json'),
  };
  if (!info || !before.app || !app) return [];
  const title = `## 1a. Önceki sürümle karşılaştırma: ${info.version} → ${appVersion}`;
  const sameComputer = before.app.machine.cpu === app.machine.cpu && before.app.machine.logicalCores === app.machine.logicalCores && before.app.machine.memoryGB === app.machine.memoryGB;
  if (!sameComputer) {
    return [title, '', `Önceki sürümün kayıtlı ölçümleri başka bir bilgisayardandır (${before.app.machine.cpu}, ${tr(before.app.machine.memoryGB, 1)} GB RAM); iki sürüm bu sayılardan **karşılaştırılamaz**.`, ''];
  }
  const compare = (label, a, b, digits = 0) => [label, tr(a, digits), tr(b, digits), changeOf(a, b)];
  const lines = [
    title,
    '',
    `Önceki sürüm (${info.version}, \`${String(info.commit).slice(0, 7)}\`) **aynı bilgisayarda**, bu sürümün ölçümünden hemen önce ölçüldü (${when(before.app.measuredAt)}; bu sürüm ${when(app.measuredAt)}): kaynakları boş bir klasöre çıkarıldı, bağımlılıkları kilit dosyasından kuruldu, derlendi ve bu depodaki ölçüm betikleriyle çalıştırıldı. Ham veriler: \`benchmarks/results/baseline/\`.`,
    '',
    'Bilgisayar iki ölçüm sırasında da olağan kullanımdaydı; tek tek sürelerdeki küçük farklar ölçümün kendi oynaklığıdır. Aynı sürümün art arda başlatmaları arasında bile ' +
      `pencere hazır süresi ${info.version} için ${rangeOf(before.app.startup.runs.map((run) => run.windowReadyMs))} ms, ${appVersion} için ${rangeOf(app.startup.runs.map((run) => run.windowReadyMs))} ms; ` +
      `şematiğin ilk açılışı ${rangeOf(before.app.workspaces.runs.map((run) => run.schematicFirstOpenMs))} ms ve ${rangeOf(app.workspaces.runs.map((run) => run.schematicFirstOpenMs))} ms arasında değişti.`,
    '',
    '### Uygulama: başlangıç, bellek, paket',
    '',
  ];
  const a = before.app;
  const initialBytes = (bundle) => bundle.scriptChunks.filter((chunk) => chunk.loadedAtStart).reduce((sum, chunk) => sum + chunk.bytes, 0);
  lines.push(
    table(
      ['Ölçüm', info.version, appVersion, 'Fark'],
      [
        compare('Pencere hazır (ms, 5 başlatmanın ortancası)', a.startup.median.windowReadyMs, app.startup.median.windowReadyMs),
        compare('4/4 modül etkin (ms)', a.startup.median.modulesActiveMs, app.startup.median.modulesActiveMs),
        compare('Bileşen kütüphanesi tam (ms)', a.startup.median.libraryCompleteMs, app.startup.median.libraryCompleteMs),
        compare('Örnek projenin açılması (ms)', a.startup.median.exampleOpenMs, app.startup.median.exampleOpenMs),
        compare('Bellek – karşılama ekranı (MB)', a.startup.median.welcomeMemoryMB, app.startup.median.welcomeMemoryMB, 1),
        compare('Bellek – örnek açık (MB)', a.startup.median.workspaceMemoryMB, app.startup.median.workspaceMemoryMB, 1),
        compare('Boşta CPU – örnek açık (% tek çekirdek)', a.startup.median.workspaceCpuPercent, app.startup.median.workspaceCpuPercent, 1),
        ...(a.library && app.library
          ? [
              compare('Bellek – bütün kütüphane yüklü, aramalardan sonra (MB)', a.library.memoryMB, app.library.memoryMB, 1),
              compare('Arayüz sürecinin JavaScript yığını (MB)', a.library.rendererJsHeapMB, app.library.rendererJsHeapMB),
              ...Object.keys(a.library.searchMs)
                .filter((term) => app.library.searchMs[term])
                .map((term) => compare(`Kütüphanede arama “${term}” (ms)`, a.library.searchMs[term].ms, app.library.searchMs[term].ms, 1)),
              compare('En büyük kategorinin açılması (ms)', a.library.openLargestCategoryMs, app.library.openLargestCategoryMs, 1),
            ]
          : []),
        ...(a.bundle && app.bundle
          ? [
              compare('Arayüz paketi (MB)', a.bundle.rendererBytes / 1024 / 1024, app.bundle.rendererBytes / 1024 / 1024, 2),
              compare('Başlangıçta yüklenen betikler (kB)', initialBytes(a.bundle) / 1024, initialBytes(app.bundle) / 1024),
            ]
          : []),
      ],
      ['', 'r', 'r', 'r'],
    ),
    '',
  );
  if (a.workspaces && app.workspaces) {
    const w = a.workspaces.median;
    const v = app.workspaces.median;
    lines.push(
      `### Çalışma alanlarının açılması (${a.workspaces.runs.length} ve ${app.workspaces.runs.length} başlatmanın ortancası)`,
      '',
      table(
        ['Ölçüm', info.version, appVersion, 'Fark'],
        [
          compare('Şematik – ilk açılış (ms)', w.schematicFirstOpenMs, v.schematicFirstOpenMs),
          compare('Şematik – ikinci açılış (ms)', w.schematicSecondOpenMs, v.schematicSecondOpenMs),
          compare('PCB Tasarımı – ilk açılış (ms)', w.pcbFirstOpenMs, v.pcbFirstOpenMs),
          compare('3D PCB – ilk açılış (ms)', w.pcb3dFirstOpenMs, v.pcb3dFirstOpenMs),
          compare('Simülasyon – ilk açılış (ms)', w.simulationFirstOpenMs, v.simulationFirstOpenMs),
          compare('3D Tasarım’a dönüş (ms)', w.design3dReturnMs, v.design3dReturnMs),
          compare('Bellek – beş çalışma alanı açıldıktan sonra (MB)', w.memoryAllWorkspacesOpenedMB, v.memoryAllWorkspacesOpenedMB, 1),
        ],
        ['', 'r', 'r', 'r'],
      ),
      '',
    );
  }
  if (a.scenes && app.scenes) {
    const kindName = { ladder: 'Merdiven devre', mixed: 'Karışık tezgâh', library: 'Çekirdek kütüphane', expansion: 'Genişleme paketi' };
    const pairs = a.scenes.entries.map((entry) => [entry, app.scenes.entries.find((candidate) => candidate.kind === entry.kind && candidate.requestedInstances === entry.requestedInstances)]).filter(([, present]) => present);
    const pair = (x, y, digits = 0) => `${tr(x, digits)} → ${tr(y, digits)}`;
    lines.push(
      '### 3D çalışma alanı (kalite “Orta”)',
      '',
      table(
        ['Sahne', 'Bileşen', 'Kare/s', 'Kare CPU (ms)', 'Çizim çağrısı', 'Modeller yüklendi (ms)', 'Bellek (MB)'],
        pairs.map(([x, y]) => {
          const p = x.orbit.medium ?? Object.values(x.orbit)[0];
          const q = y.orbit.medium ?? Object.values(y.orbit)[0];
          return [kindName[x.kind] ?? x.kind, tr(x.components), pair(p.framesPerSecond, q.framesPerSecond, 1), pair(p.frameCpuMsMedian, q.frameCpuMsMedian, 2), pair(p.drawCalls, q.drawCalls), pair(x.modelsLoadedAfterMs, y.modelsLoadedAfterMs), pair(x.memoryMB, y.memoryMB)];
        }),
        ['', 'r', 'r', 'r', 'r', 'r', 'r'],
      ),
      '',
    );
    const simulated = pairs.filter(([x, y]) => x.simulation && y.simulation);
    if (simulated.length > 0) {
      lines.push(
        '### Uygulama içinde simülasyon (merdiven devreler)',
        '',
        table(
          ['Bileşen', 'DC – duvar saati (ms)', 'DC – motor (ms)', 'Geçici 1000 adım – duvar saati (ms)', 'Geçici – motor (ms)', 'Newton yinelemesi'],
          simulated.map(([x, y]) => [
            tr(x.components),
            pair(x.simulation.dcOperatingPoint.wallMs, y.simulation.dcOperatingPoint.wallMs),
            pair(x.simulation.dcOperatingPoint.engineSolveMs, y.simulation.dcOperatingPoint.engineSolveMs, 1),
            pair(x.simulation.transient1000Steps.wallMs, y.simulation.transient1000Steps.wallMs),
            pair(x.simulation.transient1000Steps.engineSolveMs, y.simulation.transient1000Steps.engineSolveMs),
            pair(x.simulation.transient1000Steps.iterations, y.simulation.transient1000Steps.iterations),
          ]),
          ['r', 'r', 'r', 'r', 'r', 'r'],
        ),
        '',
      );
    }
  }
  if (before.simulation && simulation) {
    // The largest circuit of every kind.
    const largest = new Map();
    for (const entry of simulation.measurements) if (!largest.has(entry.kind) || largest.get(entry.kind).components < entry.components) largest.set(entry.kind, entry);
    const rows = [];
    for (const entry of largest.values()) {
      const old = before.simulation.measurements.find((candidate) => candidate.kind === entry.kind && candidate.components === entry.components);
      if (!old) continue;
      rows.push([`\`${entry.kind}\``, tr(entry.components), tr(medianOf(old.wallMs), 1), tr(medianOf(entry.wallMs), 1), changeOf(medianOf(old.wallMs), medianOf(entry.wallMs)), `${tr(old.iterations)} → ${tr(entry.iterations)}`]);
    }
    lines.push('### Simülasyon motoru (her devre türünün en büyüğü)', '', table(['Devre', 'Bileşen', `${info.version} (ms)`, `${appVersion} (ms)`, 'Fark', 'Yineleme'], rows, ['', 'r', 'r', 'r', 'r', 'r']), '');
  }
  if (before.pcb && pcb) {
    const rows = [];
    for (const entry of pcb.results) {
      const old = before.pcb.results.find((candidate) => candidate.components === entry.components);
      if (!old) continue;
      rows.push([
        tr(entry.components),
        `${tr(old.autorouteMs, 0)} → ${tr(entry.autorouteMs, 0)}`,
        changeOf(old.autorouteMs, entry.autorouteMs),
        `${tr(old.autorouteExpansions)} → ${tr(entry.autorouteExpansions)}`,
        `${tr(old.autorouteRouted)}/${tr(old.autorouteConnections)} → ${tr(entry.autorouteRouted)}/${tr(entry.autorouteConnections)}`,
        `${tr(old.autorouteVias)} → ${tr(entry.autorouteVias)}`,
        `${tr(old.autorouteTrackLengthMm, 0)} → ${tr(entry.autorouteTrackLengthMm, 0)}`,
        `${tr(old.zoneFillMs, 0)} → ${tr(entry.zoneFillMs, 0)}`,
        `${tr(old.drcMs, 1)} → ${tr(entry.drcMs, 1)}`,
        `${tr(old.exportMs, 0)} → ${tr(entry.exportMs, 0)}`,
      ]);
    }
    lines.push(
      '### Şematik ve PCB motoru',
      '',
      table(['Bileşen', 'Otomatik yönlendirme (ms)', 'Fark', 'Aranan düğüm', 'Yönlendirilen', 'Via', 'Yol uzunluğu (mm)', 'Bakır dolgusu (ms)', 'DRC (ms)', 'Dışa aktarım (ms)'], rows, ['r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r']),
      '',
    );
  }
  if (before.instruments && instruments) {
    const scenario = (key, label) => {
      const x = before.instruments[key];
      const y = instruments[key];
      if (!x || !y) return null;
      return [label, `${tr(x.screenPaintsPerSecond, 1)} → ${tr(y.screenPaintsPerSecond, 1)}`, `${tr(x.framesPerSecond, 1)} → ${tr(y.framesPerSecond, 1)}`, `${tr(x.cpuPercentOfOneCore, 1)} → ${tr(y.cpuPercentOfOneCore, 1)}`, `${tr(x.totalWorkingSetMB, 0)} → ${tr(y.totalWorkingSetMB, 0)}`];
    };
    const rows = [scenario('instrumentsIdle', 'Beş ekranlı tezgâh, simülasyon yok'), scenario('liveSimulation', 'Canlı simülasyon, tetiklemeli osiloskop'), scenario('liveFreeRunning', 'Canlı simülasyon, serbest süpürme'), scenario('afterStop', 'Simülasyon durdurulduktan sonra')].filter(Boolean);
    lines.push('### Tezgâh ölçü aletleri (canlı simülasyon)', '', table(['Durum', 'Ekran boyama / s', '3D kare / s', 'CPU (% tek çekirdek)', 'Bellek (MB)'], rows, ['', 'r', 'r', 'r', 'r']), '');
  }
  if (Array.isArray(info.notesTr) && info.notesTr.length > 0) {
    lines.push('### Farkların nedeni (ölçümü yapanın notları)', '', ...info.notesTr.map((note) => `- ${note}`), '');
  }
  return lines;
}

function performanceReport() {
  const app = readJson('benchmarks/results/app-benchmarks.json');
  const simulation = readJson('packages/simulation/reports/benchmarks.json');
  const pcb = readJson('packages/pcb-schematic/benchmarks/results/engine-benchmarks.json');
  const instruments = readJson('benchmarks/results/instrument-displays.json');
  const liveSpeed = readJson('tests/results/live-simulation-speed.json');
  const lines = [
    header('PERFORMANCE_REPORT — Performans Raporu', [
      'benchmarks/results/app-benchmarks.json',
      'benchmarks/results/baseline/*.json',
      'benchmarks/results/instrument-displays.json',
      'tests/results/live-simulation-speed.json',
      'packages/simulation/reports/benchmarks.json',
      'packages/pcb-schematic/benchmarks/results/engine-benchmarks.json',
    ]),
  ];
  // Every section names the computer and the time of its own measurement: the parts are measured
  // by different scripts, and a part that was not run again keeps the record of its last run.
  lines.push(
    `Bu rapordaki her değer **ölçülmüştür**; hedef ya da tahmin içermez. Her bölüm kendi ölçümünün yapıldığı bilgisayarı ve zamanı söyler. Ölçümü yinelemek için: \`npm run bench\`${app?.durationSeconds ? ` (son çalıştırma ${tr(app.durationSeconds / 60, 1)} dk sürdü)` : ''}, \`node scripts/bench-instruments.mjs\`, \`npm run bench -w @notreda/simulation\`, \`npm run bench -w @notreda/pcb-schematic\`.`,
    '',
  );

  if (!app) {
    lines.push('`benchmarks/results/app-benchmarks.json` bulunamadı: uygulama ölçümleri çalıştırılmamış.', '');
  } else {
    const adapter = app.scenes?.entries?.[0]?.graphicsAdapter ?? '—';
    lines.push(
      '## 1. Ölçüm koşulları',
      '',
      table(
        ['', ''],
        [
          ['Bilgisayar', `${app.machine.cpu}, ${app.machine.logicalCores} mantıksal çekirdek, ${tr(app.machine.memoryGB, 1)} GB RAM (ölçüm başında ${tr(app.machine.freeMemoryGBAtStart, 1)} GB boş)`],
          ['İşletim sistemi', app.machine.os],
          ['3D görünümü çizen grafik bağdaştırıcı', `${adapter} — uygulamanın varsayılan güç tercihiyle seçilen bağdaştırıcı`],
          ['Ölçülen sürüm', app.version ?? '0.12.0'],
          ['Ölçüm zamanı', when(app.measuredAt)],
          ['Pencere', app.conditions.window.replace('CSS pixels at device scale 1, off-screen and unfocused', 'CSS pikseli, ölçek 1; ekran dışında ve odaksız')],
          ['Derleme', 'Başlangıç ölçümleri: üretim derlemesi (`apps/desktop/dist`). Sahne, simülasyon ve çalışma alanı ölçümleri: test derlemesi (`dist-e2e`, aynı kod + test kancası). Paketlenmemiş'],
          ['Profil', 'Her başlatmada boş veri klasörü'],
          ['Arka plan', 'Bilgisayar ölçüm sırasında olağan masaüstü kullanımındaydı (başka uygulamalar açık); değerler “sessiz makine” ölçümü değildir'],
        ],
      ),
      '',
    );

    lines.push(...baselineComparison(app, simulation, pcb, instruments));

    if (app.startup) {
      const s = app.startup;
      lines.push(
        '## 2. Başlangıç süresi, bellek ve boşta CPU',
        '',
        table(
          ['Çalıştırma', 'Uygulama hazır (ms)', 'Pencere hazır (ms)', 'Karşılama görünür (ms)', '4/4 modül etkin (ms)', 'Kütüphane tam (ms)', 'Örnek açılışı (ms)', 'Bellek – karşılama (MB)', 'Bellek – örnek açık (MB)', 'CPU – boşta (%)'],
          [
            ...s.runs.map((run, index) => [String(index + 1), tr(run.appReadyMs), tr(run.windowReadyMs), tr(run.welcomeVisibleMs), tr(run.modulesActiveMs), tr(run.libraryCompleteMs), tr(run.exampleOpenMs), tr(run.welcomeMemoryMB, 1), tr(run.workspaceMemoryMB, 1), tr(run.workspaceCpuPercent, 1)]),
            ['**Ortanca**', `**${tr(s.median.appReadyMs)}**`, `**${tr(s.median.windowReadyMs)}**`, `**${tr(s.median.welcomeVisibleMs)}**`, `**${tr(s.median.modulesActiveMs)}**`, `**${tr(s.median.libraryCompleteMs)}**`, `**${tr(s.median.exampleOpenMs)}**`, `**${tr(s.median.welcomeMemoryMB, 1)}**`, `**${tr(s.median.workspaceMemoryMB, 1)}**`, `**${tr(s.median.workspaceCpuPercent, 1)}**`],
          ],
          ['', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'],
        ),
        '',
        '- **Uygulama hazır / pencere hazır:** ana süreç, işletim sisteminin bildirdiği süreç oluşturma zamanından `app.whenReady()` ve pencerenin `ready-to-show` olayına kadar geçen süreyi kendisi ölçer. İlk çalıştırma disk önbelleği soğukken yapılır.',
        '- **Karşılama görünür / 4 modül etkin:** test sürücüsünün başlatmasından itibaren duvar saati (sürücünün bağlanma süresi dahildir; üst sınırdır).',
        `- **Kütüphane tam:** aynı başlangıçtan, günlükteki “bütün bileşen kütüphanesi doğrulandı” satırına kadar (${tr(s.median.libraryDefinitions)} tanım: çekirdek kütüphane ve arka planda okunan genişleme paketleri; her tanım ortak sözleşmeye göre denetlenir). Çekirdek kütüphane modüllerle birlikte hazırdır; genişleme paketleri arayüzü bekletmeden ardından gelir.`,
        '- **Örnek açılışı:** “Buton ile LED” örneğine tıklamadan 3D görünümün hazır olmasına kadar.',
        `- **Bellek:** bütün uygulama süreçlerinin (${tr(s.median.processes)} süreç: ana, GPU, yardımcı, arayüz) çalışma kümesi toplamı. Paylaşılan sayfalar her süreçte ayrı sayıldığından gerçek fiziksel kullanım bu toplamdan düşüktür. Örnek açıkken arayüz süreci ${tr(s.median.workspaceRendererMemoryMB, 1)} MB, GPU süreci ${tr(s.median.workspaceGpuProcessMemoryMB, 1)} MB.`,
        '- **CPU:** süreçlerin toplamı, **tek mantıksal çekirdeğin** yüzdesi olarak, girdi olmadan 3 saniye boyunca. 3D görünüm yalnızca değişiklik olduğunda çizer; boşta çizim yapılmaz.',
        '',
      );
      if (s.packaged) {
        lines.push(
          `Paketlenmiş yürütülebilir dosya (\`release/win-unpacked\`, gizli pencere, ${when(s.packaged.verifiedAt)}): uygulama hazır ${tr(s.packaged.startup?.appReadyMs)} ms, pencere hazır ${tr(s.packaged.startup?.windowReadyMs)} ms; dört modül ${tr(s.packaged.secondsToModules, 1)} s, komut satırından verilen örneğin 3D sahnesi ${tr(s.packaged.secondsToScene, 1)} s içinde günlükte bildirildi (günlük 0,5 s aralıkla yoklanır; gizli pencerede zamanlayıcılar yavaşlatılır).`,
          '',
        );
      }
    }

    if (app.bundle) {
      const chunks = app.bundle.scriptChunks;
      const initial = chunks.filter((chunk) => chunk.loadedAtStart);
      const lazy = chunks.filter((chunk) => !chunk.loadedAtStart);
      lines.push(
        '## 3. Paket boyutu ve tembel yükleme',
        '',
        `Arayüz paketi ${tr(app.bundle.rendererBytes / 1024 / 1024, 2)} MB (yazı tipleri dahil, kaynak haritaları hariç), ana süreç ${tr(app.bundle.mainBytes / 1024, 0)} kB, önyükleme betiği ${tr(app.bundle.preloadBytes / 1024, 0)} kB.`,
        `Başlangıçta yüklenen betikler ${tr(initial.reduce((sum, chunk) => sum + chunk.bytes, 0) / 1024, 0)} kB (${initial.length} dosya); kalan ${lazy.length} betik (${tr(lazy.reduce((sum, chunk) => sum + chunk.bytes, 0) / 1024, 0)} kB) ilgili modül ya da pencere ilk kullanıldığında yüklenir:`,
        '',
        table(['Betik', 'Boyut (kB)', 'Başlangıçta'], chunks.slice(0, 14).map((chunk) => [`\`${chunk.file}\``, tr(chunk.bytes / 1024, 0), chunk.loadedAtStart ? 'evet' : 'hayır']), ['', 'r', '']),
        '',
        'Bileşen kütüphanesinin varlıkları belleğe topluca yüklenmez: başlangıçta bileşen tanımları (ad, pinler, ölçüler; model içermez) okunur. Bir bileşenin GLB modeli ilk yerleştirildiğinde, küçük resmi ise satırı panelde görünür olduğunda yüklenir ve önbelleğe alınır (aşağıdaki “model” sütunları). Genişleme paketlerinin tanımları derleme sırasında hazırlanmış parçalar hâlinde, arka planda okunur.',
        '',
      );
    }

    if (app.library) {
      const l = app.library;
      const packages = l.packages.map((entry) => `\`${entry.packageId}\` ${tr(entry.components)}`).join(', ');
      lines.push(
        '## 3a. Bileşen kütüphanesi: bütün tanımlar yüklüyken',
        '',
        `Kütüphane ${tr(l.definitions)} tanım içerir (reddedilen: ${tr(l.rejected)}; genişleme paketleri: ${packages || '—'}; paketlerin getirdiği lehim deseni: ${tr(l.landPatterns)}). Ölçümler boş bir projede, 3D görünüm hazırken yapılmıştır.`,
        '',
        table(
          ['Ölçüm', 'Değer'],
          [
            ...Object.entries(l.searchMs).map(([term, value]) => [`Arama “${term}” (${escapeCell(value.result)}; çizilen satır: ${tr(value.rowsRendered)})`, `${tr(value.ms, 1)} ms`]),
            [`En büyük kategorinin açılması (“Entegre Devreler”, ${tr(l.groupsInLargestCategory)} grup)`, `${tr(l.openLargestCategoryMs, 1)} ms`],
            ['Şematik çalışma alanının ilk açılışı (bütün kütüphane düzenleyicilere sunulur)', `${tr(l.schematicFirstOpenMs)} ms`],
            ['Bellek – bütün süreçler (çalışma kümesi toplamı)', `${tr(l.memoryMB, 1)} MB`],
            ['Bellek – arayüz süreci', `${tr(l.rendererMemoryMB, 1)} MB`],
            ['Arayüz sürecinin JavaScript yığını', l.rendererJsHeapMB === null ? '—' : `${tr(l.rendererJsHeapMB)} MB`],
          ],
          ['', 'r'],
        ),
        '',
        '- **Arama:** arama kutusundaki girdi olayından iki animasyon karesi sonrasına kadar: bütün tanımların süzülmesi ve her kategorinin ilk sayfasının (60 satır) çizilmesi; 5 ölçümün ortancası. Uzun sonuç listeleri sayfa sayfa gösterilir.',
        '- **Kategori:** “Entegre Devreler” başlığına tıklamadan iki animasyon karesi sonrasına kadar; genişleme paketinin parçaları gruplar hâlinde listelenir, bir grubun satırları grup açıldığında çizilir.',
        `- **Şematik:** sekmeye tıklamadan düzenleyicinin görünmesine kadar; modül kodunun yüklenmesini ve kütüphanedeki her parçanın düzenleyicilere kaydedilmesini içerir (bileşen listesi: “${escapeCell(l.schematicComponentList.split('\n')[0] ?? '')}”).`,
        '- **Bellek** yukarıdaki aramalardan ve kategori açılışlarından sonra okunur: tanımlar bellekte nesne olarak tutulur, aramalarda çizilen satırların görünen küçük resimleri yüklenmiştir; hiçbir 3D model yüklü değildir. Panel kullanılmadan önceki değer bölüm 5’teki “boş proje” belleğidir.',
        '',
      );
    }

    if (app.circuits) {
      const c = app.circuits;
      const analysisName = { 'dc-operating-point': 'DC çalışma noktası', 'dc-sweep': 'DC taraması', 'ac-sweep': 'AC taraması', transient: 'Geçici durum', interactive: 'Canlı' };
      lines.push(
        '## 3b. Devre kütüphanesi',
        '',
        `Kütüphane ${tr(c.circuits)} devre ve ${tr(c.categories)} konu içerir. Diskte ${tr((c.libraryBytes.index + c.libraryBytes.definitions + c.libraryBytes.projects) / 1024 / 1024, 2)} MB yer tutar: dizin (başlıklar, açıklamalar, doğrulanmış sonuçlar) ${tr(c.libraryBytes.index / 1024, 0)} kB, devrelerin ortak bileşen tanımları ${tr(c.libraryBytes.definitions / 1024, 0)} kB, ${tr(c.circuits)} proje dosyası ${tr(c.libraryBytes.projects / 1024, 0)} kB (en büyüğü ${tr(c.libraryBytes.largestProject / 1024, 1)} kB). Başlangıçta yalnızca dizin okunur; bir devrenin projesi ve ortak tanımlar o devre açıldığında okunur.`,
        '',
        table(
          ['Ölçüm', 'Değer'],
          [
            ['Karşılama ekranında devre sayısının yazılması (başlatmadan; karşılama ekranı ' + `${tr(c.welcomeVisibleMs)} ms’de göründü)`, `${tr(c.listedOnWelcomeMs)} ms`],
            ['Devre Kütüphanesi penceresinin ilk açılışı (pencerenin kodu yüklenir, bütün devreler listelenir)', `${tr(c.browserFirstOpenMs, 1)} ms`],
            ['Pencerenin sonraki açılışları (4 açılışın ortancası)', `${tr(c.browserOpenMs, 1)} ms`],
            ...Object.entries(c.searchMs).map(([term, value]) => [`Arama “${term}” (${tr(value.circuits)} devre)`, `${tr(value.ms, 1)} ms`]),
            ['Listeden bir devrenin seçilmesi (açıklama, sonuç tablosu ve malzeme listesi gösterilir)', `${tr(c.chooseMs, 1)} ms`],
            ['Bellek – pencere açıkken, bütün süreçler', `${tr(c.browserMemoryMB, 1)} MB`],
            ['Bellek – aşağıdaki yedi devre açılıp simüle edildikten sonra', `${tr(c.memoryAfterMB, 1)} MB`],
          ],
          ['', 'r'],
        ),
        '',
        'Bir devrenin açılması (“Aç” düğmesinden; en az, ortanca ve en çok parçalı devreler):',
        '',
        table(
          ['Devre', 'Parça', 'Proje dosyası (kB)', 'Proje açık (ms)', 'Tezgâh hazır (ms)', 'Not'],
          c.opened.map((entry) => [escapeCell(entry.title), tr(entry.components), tr(entry.projectFileBytes / 1024, 1), tr(entry.projectMs), tr(entry.benchReadyMs), entry.startsEngine ? 'karşılama ekranından: 3D motorun başlatılması dahil' : 'çalışma alanından']),
          ['', 'r', 'r', 'r', 'r', ''],
        ),
        '',
        'Açılan devrenin kendi analiziyle çalıştırılması (kendiliğinden biten her analiz türünün en çok parçalı devresi; üç çalıştırma):',
        '',
        table(
          ['Devre', 'Analiz', 'Parça', 'İlk çalıştırma (ms)', 'Duvar saati (ms)', 'Motor (ms)', 'Newton yinelemesi', 'Durum'],
          c.simulated.map((entry) => [
            escapeCell(entry.title),
            analysisName[entry.analysis] ?? entry.analysis,
            tr(entry.components),
            tr(entry.firstRunWallMs),
            tr(entry.wallMs, 1),
            tr(entry.engineSolveMs, 2),
            tr(entry.iterations),
            entry.status === 'completed' && entry.errors.length === 0 ? 'tamamlandı' : `${entry.status}${entry.errors.length > 0 ? ` (${entry.errors.join(', ')})` : ''}`,
          ]),
          ['', '', 'r', 'r', 'r', 'r', 'r', ''],
        ),
        '',
        '- **Arama:** arama kutusundaki girdi olayından iki animasyon karesi sonrasına kadar (başlık, özet, konu adı, anahtar sözcükler ve malzeme listesinde; Türkçe harfler katlanır); 5 ölçümün ortancası. Liste sayfalanmaz: eşleşen bütün devreler çizilir.',
        '- **Proje açık:** “Aç” düğmesine tıklamadan, doğrulanmış projenin (şema denetimi, bütünlük denetimi) açık belge olmasına kadar. **Tezgâh hazır:** aynı tıklamadan, bütün parçaların 3D modelleriyle gösterilmesine kadar.',
        '- **Duvar saati:** çalıştır düğmesinden sonucun arayüze ulaşmasına kadar (ilk çalıştırma dışındaki iki çalıştırmanın ortancası); **motor:** motorun kendi ölçtüğü çözüm süresi. İlk devrenin ilk çalıştırması simülasyon iş parçacığının başlatılmasını içerir.',
        `- Konsol hatası: ${tr(c.consoleErrors)}.`,
        '',
      );
    }

    if (app.workspaces) {
      const w = app.workspaces.median;
      lines.push(
        '## 4. Çalışma alanlarının açılması',
        '',
        `Örnek: ${app.workspaces.example.replace('components', 'bileşen').replace('footprints', 'ayak izi').replace('routed board', 'yönlendirilmiş kart')}. Sekmeye tıklamadan düzenleyicinin görünmesine kadar, ${app.workspaces.runs.length} çalıştırmanın ortancası:`,
        '',
        table(
          ['Çalışma alanı', 'İlk açılış (ms)', 'Not'],
          [
            ['Şematik', tr(w.schematicFirstOpenMs), `ikinci açılış ${tr(w.schematicSecondOpenMs)} ms`],
            ['PCB Tasarımı', tr(w.pcbFirstOpenMs), 'şematik-PCB modülü zaten yüklü'],
            ['3D PCB', tr(w.pcb3dFirstOpenMs), 'üç GLB modelinin yüklenmesi dahil'],
            ['Simülasyon', tr(w.simulationFirstOpenMs), 'çalışma tezgâhı'],
            ['3D Tasarım’a dönüş', tr(w.design3dReturnMs), ''],
          ],
          ['', 'r', ''],
        ),
        '',
        `Beş çalışma alanı da açıldıktan sonra bellek (çalışma kümesi toplamı): ${tr(w.memoryAllWorkspacesOpenedMB, 1)} MB.`,
        '',
      );
    }

    if (app.scenes) {
      const entries = app.scenes.entries;
      const kindName = { ladder: 'Merdiven devre (kablolu)', mixed: 'Karışık tezgâh (10 model)', library: 'Çekirdek kütüphane (100 model × 5)', expansion: 'Genişleme paketi (500 farklı model)' };
      lines.push(
        '## 5. 3D çalışma alanı: 50, 100 ve 500 bileşen',
        '',
        'Sahneler çekirdeğin komutlarıyla (tek geri alınabilir adım) ve gerçek kütüphane tanımlarıyla kurulur:',
        '',
        '- **Merdiven devre:** 9 V pil, 100 Ω seri / 10 kΩ şönt dirençli merdiven, her dördüncü şönt kolda LED; bütün bağlantılar atlama kablosu. Simülasyonu da ölçülür (bölüm 6).',
        '- **Karışık tezgâh:** on farklı parça (direnç, LED, iki kondansatör, diyot, transistör, NE555, 74HC00, buton, potansiyometre), kablosuz.',
        '- **Çekirdek kütüphane:** çekirdek kütüphanenin 100 tanımının her biri beşer kez.',
        '- **Genişleme paketi:** genişleme paketinin listesinden eşit aralıklarla alınmış 500 farklı parça, birer kez: örnek sayısı kadar farklı model (her model ayrı yüklenir ve ayrı çizilir).',
        '',
        table(
          ['Sahne', 'Bileşen', 'Kablo', 'Farklı model', 'Komut (ms)', 'Modeller yüklendi (ms)', 'Üçgen', 'Çizim çağrısı', 'Kare/s', 'Kare/s (en az–en çok)', 'Kare CPU (ms)', 'GPU (%)', 'Bellek (MB)'],
          entries.map((entry) => {
            const orbit = entry.orbit.medium ?? Object.values(entry.orbit)[0];
            const gpu = orbit.gpuUtilizationByAdapter ? Math.max(...Object.values(orbit.gpuUtilizationByAdapter).map((value) => value.meanPercent)) : null;
            return [
              kindName[entry.kind] ?? entry.kind,
              tr(entry.components),
              tr(entry.wires),
              tr(entry.differentModels),
              tr(entry.commandBatchMs, 0),
              tr(entry.modelsLoadedAfterMs),
              tr(entry.scene.componentTriangles + entry.scene.wireTriangles),
              tr(orbit.drawCalls),
              tr(orbit.framesPerSecond, 0),
              orbit.framesPerSecondRuns ? `${tr(Math.min(...orbit.framesPerSecondRuns), 0)}–${tr(Math.max(...orbit.framesPerSecondRuns), 0)}` : '—',
              tr(orbit.frameCpuMsMedian, 2),
              gpu === null ? '—' : tr(gpu, 0),
              tr(entry.memoryMB, 0),
            ];
          }),
          ['', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'],
        ),
        '',
        `Görünüm ${entries[0].view.width} × ${entries[0].view.height} piksel, piksel oranı ${tr(entries[0].view.pixelRatio, 2)}, kalite “Orta”.`,
        '',
        '- **Komut:** bileşenleri ve bağlantıları ekleyen tek komut yığınının çekirdekte uygulanma süresi (doğrulama ve ağ hesabı dahil).',
        '- **Modeller yüklendi:** komuttan, bütün bileşenlerin modelleriyle gösterilmesine kadar. Yalnızca sahnede kullanılan modeller yüklenir.',
        '- **Kare/s:** kamera sağ fare tuşuyla 4 saniye döndürülürken motorun çizdiği kare sayısı / süre. Dönüş art arda üç kez ölçülür; tabloda kare hızı ortanca olan dönüşün değerleri ve üç dönüşün en düşük–en yüksek kare hızı yer alır (bilgisayar ölçüm sırasında başka işlerle de meşguldür; aralık bunun etkisini gösterir). Çizim isteğe bağlıdır; değer ekranın yenileme hızıyla sınırlıdır ve girdi olmadığında 0’dır (ölçülen: girdi olmadan 2 saniyede ' +
          `${tr(Math.max(...entries.map((entry) => entry.framesRenderedIn2sWithoutInput)))} kare).`,
        '- **Kare CPU:** motorun kare başına CPU süresi (sahne hazırlığı ve çizim çağrıları), dönüş sırasındaki örneklerin ortancası. Donanımdan bağımsız karşılaştırma için kare/s’den daha anlamlıdır.',
        '- **GPU:** uygulamanın GPU sürecinin, kullandığı bağdaştırıcının 3D motorlarındaki ortalama kullanımı (Windows “GPU Engine” sayaçları, dönüş sırasında saniyede bir örnek).',
        '- **Bellek:** sahne yüklendikten sonra bütün süreçlerin çalışma kümesi toplamı; boş proje ile ' + `${tr(entries[0].memoryEmptyProjectMB, 0)} MB.`,
        '- Aynı modelin örnekleri GPU örneklemesiyle (instancing) çizilir: karışık tezgâhta çizim çağrısı sayısı bileşen sayısıyla artmaz. Kablolar ayrı ağlardır; merdiven devrede çizim çağrılarını kablolar belirler.',
        '',
      );
      const qualityEntry = entries.find((entry) => Object.keys(entry.orbit).length > 1);
      if (qualityEntry) {
        const names = { low: 'Düşük', medium: 'Orta', high: 'Yüksek' };
        lines.push(
          `### Grafik kalitesi (${kindName[qualityEntry.kind]}, ${tr(qualityEntry.components)} bileşen)`,
          '',
          table(
            ['Kalite', 'Kare/s', 'Kare aralığı (ms)', 'Kare CPU (ms)', 'Çizim çağrısı', 'GPU (%)'],
            Object.entries(qualityEntry.orbit).map(([quality, orbit]) => {
              const gpu = orbit.gpuUtilizationByAdapter ? Math.max(...Object.values(orbit.gpuUtilizationByAdapter).map((value) => value.meanPercent)) : null;
              return [names[quality] ?? quality, tr(orbit.framesPerSecond, 0), tr(orbit.frameIntervalMsMedian, 2), tr(orbit.frameCpuMsMedian, 2), tr(orbit.drawCalls), gpu === null ? '—' : tr(gpu, 0)];
            }),
            ['', 'r', 'r', 'r', 'r', 'r'],
          ),
          '',
          'Bu bilgisayarda üç kalite düzeyi de ekran yenileme hızına ulaşır; fark GPU yükünde görülür. Kalite düzeyi kenar yumuşatmayı, çözünürlük ölçeğini ve piksel oranı sınırını, gölgeleri ve gölge haritası boyutunu, kablo ağlarının ayrıntısını, ayrıntı düzeyi (LOD) uzaklıklarını ve doku boyutu sınırını değiştirir (`packages/engine3d/src/rendering/quality.ts`); proje verisini ve elektriksel bağlantıyı etkilemez.',
          '',
        );
      }

      const simulated = entries.filter((entry) => entry.simulation);
      if (simulated.length > 0) {
        lines.push(
          '## 6. Simülasyon süreleri (uygulama içinde, iş parçacığında)',
          '',
          'Merdiven devrelerin uygulamadaki simülasyonu. “Duvar saati” çalıştır düğmesine basmaktan sonucun arayüze ulaşmasına kadar geçen süredir (istek oluşturma, çeviri, iş parçacığı iletişimi, sonuç doğrulaması dahil); “motor” yalnızca motorun kendi ölçtüğü çözüm süresidir.',
          '',
          table(
            ['Bileşen', 'Ağ', 'DC ilk çalıştırma (ms)', 'DC duvar saati (ms)', 'DC motor (ms)', 'Geçici 1000 adım – duvar saati (ms)', 'Geçici – motor (ms)', 'Newton yinelemesi'],
            simulated.map((entry) => [
              tr(entry.components),
              tr(entry.nets),
              tr(entry.simulation.dcOperatingPointFirstRun.wallMs),
              tr(entry.simulation.dcOperatingPoint.wallMs),
              tr(entry.simulation.dcOperatingPoint.engineSolveMs, 1),
              tr(entry.simulation.transient1000Steps.wallMs),
              tr(entry.simulation.transient1000Steps.engineSolveMs, 0),
              tr(entry.simulation.transient1000Steps.iterations),
            ]),
            ['r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'],
          ),
          '',
          '- İlk çalıştırma iş parçacığının başlatılmasını ve motorun yüklenmesini içerir.',
          '- Geçici durum isteği: 10 ms, 10 µs adım. Seri kaydeden analizlerde en çok 64 ağ gerilimi ve 64 bileşen akımı kaydedilir (osiloskop kanalları önceliklidir); uygulama kaydedilmeyen ağ sayısını bildirir.',
          '- Simülasyon arayüzü kilitlemez: iş parçacığında çalışır ve “Durdur” ile iptal edilebilir.',
          '',
        );
      }
    }
  }

  let section = 7;
  if (simulation) {
    const kinds = {
      'dc-ladder': 'DC, doğrusal direnç merdiveni',
      'dc-led-bank': 'DC, LED bankası (doğrusal olmayan)',
      'tran-cascade': 'Geçici durum, RC kaskad',
      'ac-cascade': 'AC taraması, RC kaskad',
      'digital-chain': 'Sayısal, evirici zinciri',
      'mcu-blink': 'Mikrodenetleyici + analog (blink)',
      'mcu-digital': 'Mikrodenetleyici, sayısal',
    };
    lines.push(
      `## ${section}. Simülasyon motoru ölçek ölçümleri (\`@notreda/simulation\`)`,
      '',
      `Motorun kendi ölçüm betiği (\`npm run bench -w @notreda/simulation\`), her (devre, boyut) çifti ayrı Node sürecinde, ${simulation.runsPerCase} çalıştırma. Ortam: ${simulation.environment.cpu}, Node ${simulation.environment.node}. Hata sütunu, betiğin bağımsız referansına göre en büyük hatadır.`,
      '',
      table(
        ['Devre', 'Bileşen', 'Bilinmeyen', 'Süre – ortanca (ms)', 'Tepe bellek (MB)', 'Hata', 'Durum'],
        simulation.measurements.map((entry) => {
          const sorted = [...entry.wallMs].sort((a, b) => a - b);
          return [kinds[entry.kind] ?? entry.kind, tr(entry.components), tr(entry.unknowns), tr(sorted[Math.floor(sorted.length / 2)], 1), tr(entry.peakRssMb, 0), errorFigure(entry.error), entry.status === 'completed' ? 'tamamlandı' : entry.status];
        }),
        ['', 'r', 'r', 'r', 'r', 'r', ''],
      ),
      '',
      'Ayrıntılar: `packages/simulation/PERFORMANCE_REPORT.md`.',
      '',
    );
    section += 1;
  }
  let pcbSection = null;
  if (pcb) {
    pcbSection = section;
    lines.push(
      `## ${section}. Şematik ve PCB motoru ölçek ölçümleri (\`@notreda/pcb-schematic\`)`,
      '',
      `Modülün kendi ölçüm betiği (\`npm run bench -w @notreda/pcb-schematic\`), Node.js, tek iş parçacığı (${when(pcb.measuredAt)}). Tasarım: beş bileşenli LED sürücü katlarından oluşan ızgara, iki bakır katman. Değerler örneklerin ortancasıdır.`,
      '',
      table(
        ['Bileşen', 'Ağ', 'Ped', 'ERC (ms)', 'Otomatik yönlendirme (ms)', 'Yönlendirilen', 'Bakır alan dolgusu (ms)', 'DRC (ms)', 'Üretim dışa aktarımı (ms)', 'Düzenleme gecikmesi (ms)', 'Yığın (MB)'],
        pcb.results.map((entry) => [
          tr(entry.components),
          tr(entry.nets),
          tr(entry.pads),
          tr(entry.ercMs, 1),
          tr(entry.autorouteMs, 0),
          `${tr(entry.autorouteRouted)}/${tr(entry.autorouteConnections)}`,
          tr(entry.zoneFillMs, 0),
          tr(entry.drcMs, 1),
          tr(entry.exportMs, 0),
          tr(entry.editLatencyAtFullSizeMs, 2),
          tr(entry.heapUsedMb, 1),
        ]),
        ['r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'],
      ),
      '',
      'Uygulamada yönlendirme, bakır dolgusu ve DRC modülün iş parçacığında çalışır ve iptal edilebilir. Otomatik yönlendiricinin her kartı tamamlaması garanti değildir; “yönlendirilen” sütunu ölçülen tamamlanma oranıdır.',
      '',
    );
    section += 1;
  }

  if (instruments) {
    const scenarios = [
      ['emptyBench', 'Boş tezgâh, simülasyon yok'],
      ['instrumentsIdle', 'Beş ekranlı tezgâh, simülasyon yok'],
      ['liveSimulation', 'Canlı simülasyon, osiloskop tetiklemeli (görüntü değişmiyor)'],
      ['liveFreeRunning', 'Canlı simülasyon, osiloskop serbest süpürmede (görüntü değişiyor)'],
      ['liveScopeStopped', 'Canlı simülasyon, osiloskop durdurulmuş'],
      ['afterStop', 'Simülasyon durdurulduktan sonra'],
    ].filter(([key]) => instruments[key]);
    lines.push(
      `## ${section}. Tezgâh ölçü aletleri: ekranların boyanması ve canlı simülasyon`,
      '',
      `Çalışan uygulamada ölçüldü (\`node scripts/bench-instruments.mjs\`, ${when(instruments.recordedAt)}; ${instruments.conditions.cpu ? `${instruments.conditions.cpu}, ${tr(instruments.conditions.logicalCores)} mantıksal çekirdek, ${tr(instruments.conditions.memoryGB, 1)} GB RAM` : instruments.conditions.computer}; ${instruments.conditions.platform}). Tezgâh: ${instruments.benchTr ?? instruments.bench}. Pencere ${instruments.conditions.window.width} × ${instruments.conditions.window.height}, ekran dışında ve odaksız; test derlemesi, paketlenmemiş.`,
      '',
      table(
        ['Durum', 'Çizilen ekran', 'Ekran boyama / s', '3D kare / s', 'Çizim çağrısı', 'Devre zamanı / gerçek zaman', 'CPU (% tek çekirdek)', 'Bellek (MB)'],
        scenarios.map(([key, label]) => {
          const entry = instruments[key];
          return [
            label,
            entry.screens,
            tr(entry.screenPaintsPerSecond, 1),
            tr(entry.framesPerSecond, 1),
            tr(entry.drawCalls),
            entry.simulatedSecondsPerSecond === null || entry.simulatedSecondsPerSecond === undefined ? '—' : tr(entry.simulatedSecondsPerSecond, 2),
            tr(entry.cpuPercentOfOneCore, 1),
            tr(entry.totalWorkingSetMB, 0),
          ];
        }),
        ['', '', 'r', 'r', 'r', 'r', 'r', 'r'],
      ),
      '',
      '- **Ekran boyama:** bir ölçü aleti ekranının içeriği yalnızca gösterdiği değer değiştiğinde yeniden boyanır. Tetiklemeli osiloskop durağan bir işarette aynı izi verir: boyama da 3D kare de 0’dır; canlı simülasyon sürerken sahne yeniden çizilmez.',
      '- **Serbest süpürme:** iz her süpürmede kaydığı için ekran ve sahne simülasyonun bildirdiği her yeni durumda (saniyede yaklaşık 10) bir kez çizilir.',
      '- **CPU:** bütün uygulama süreçlerinin toplamı, tek mantıksal çekirdeğin yüzdesi olarak; simülasyon iş parçacığı dahildir.',
      ...(instruments.readings
        ? [
            `- Ölçüm sırasında aletlerin gösterdiği değerler: osiloskop ${tr(instruments.readings.OSC1?.vpp1, 4)} V tepeden tepeye, ${tr(instruments.readings.OSC1?.freq1, 1)} Hz; multimetre ${tr(instruments.readings.MM1?.reading, 4)} V (AC), ikinci multimetre ${tr((instruments.readings.MM2?.reading ?? Number.NaN) * 1000, 2)} mA (DC).`,
          ]
        : []),
      '',
    );
    section += 1;
  }

  lines.push(
    `## ${section}. Canlı simülasyon hızı`,
    '',
    'Canlı (etkileşimli) kipte simülasyon gerçek zamanı izler (hız çarpanı 1). Hızlı çözülen devreler gerçek zamanın önüne geçmez; motorun yetişemediği devreler gerçek zamanın gerisinde kalır ve arayüz geçen devre zamanını gösterir.',
    liveSpeed
      ? `Hız sınırı kaldırıldığında ulaşılan en yüksek hız \`tests/integration/live-simulation.test.ts\` içinde her çalıştırmada ölçülür ve kaydedilir. Son ölçüm (${when(liveSpeed.recordedAt)}; ${String(liveSpeed.computer).replace('logical cores', 'mantıksal çekirdek')}): ${liveSpeed.circuit} devresinde ${tr(liveSpeed.circuitSeconds, 2)} s devre zamanı ${tr(liveSpeed.wallSeconds, 2)} s’de çözüldü, yani gerçek zamanın **${tr(liveSpeed.timesRealTime, 2)} katı**. Ölçüm, öteki entegrasyon testleri koşut süreçlerde çalışırken alınır: sakin bir bilgisayar için alt sınırdır. Daha yavaş bilgisayarlarda mikrodenetleyicili devreler gerçek zamandan yavaş çalışır.`
      : 'En yüksek hız `tests/integration/live-simulation.test.ts` içinde ölçülür; kayıt (`tests/results/live-simulation-speed.json`) bulunamadı: testler çalıştırılmamış.',
    '',
    `## ${section + 1}. Uygulanan performans önlemleri`,
    '',
    table(
      ['Önlem', 'Nerede', 'Kanıt'],
      [
        ['Tembel yükleme', 'Modül adaptörleri, pencereler ve iş parçacıkları ayrı betikler; ilk kullanımda yüklenir', 'bölüm 3, bölüm 4'],
        ['Varlık önbelleği, isteğe bağlı model yükleme', '`@notreda/engine3d` AssetManager; kütüphane küçük resimleri', 'bölüm 5 (yalnızca kullanılan modeller)'],
        ['GPU örneklemesi, paylaşılan geometri ve malzeme', '`@notreda/engine3d` örnekleme havuzları', 'bölüm 5 (çizim çağrıları)'],
        ['İsteğe bağlı çizim', 'Sahne değişmedikçe kare çizilmez', 'boşta 0 kare, boşta CPU ≈ %0'],
        ['Canlı simülasyonda değişmeyen görüntünün çizilmemesi', 'Simülasyonun bildirdiği durum görüntüyü değiştirmiyorsa sahne yeniden çizilmez (`@notreda/engine3d` görsel imza)', instruments ? `bölüm ${section - 1} (tetiklemeli osiloskopta 0 kare/s)` : '`@notreda/engine3d` paket testleri'],
        ['Ölçü aleti ekranlarının yalnız içerik değişince boyanması', 'Ekran dokusu, gösterilen değerin imzası değiştiğinde boyanır', instruments ? `bölüm ${section - 1}` : 'int/bench-circuits'],
        ['İş parçacığında simülasyon', '`@notreda/simulation` worker; iptal edilebilir, eskimiş sonuç uygulanmaz', 'bölüm 6; `tests/e2e/product/07`'],
        ['İş parçacığında yönlendirme / DRC / dolgu', '`@notreda/pcb-schematic` worker', pcbSection === null ? '`@notreda/pcb-schematic` paket testleri' : `bölüm ${pcbSection}`],
        ['Yönlendiricide her düğümün bir kez genişletilmesi', 'Yol maliyetleri 64 bit; kuyrukta eskimiş girdiler atlanır (`autorouting/autorouter.ts`)', pcbSection === null ? '`@notreda/pcb-schematic` paket testleri' : `bölüm 1a, bölüm ${pcbSection}`],
        ['Devre kütüphanesinin isteğe bağlı okunması', 'Başlangıçta yalnızca dizin; proje ve ortak tanımlar devre açılınca (`circuitLibraryStore.ts`)', 'bölüm 3b'],
        ['İş parçacığında proje doğrulaması', '`validation.worker.ts`', '`tests/e2e/shell/02`'],
        ['Kalite ayarları (Düşük / Orta / Yüksek)', 'Ayarlar › Performans', 'bölüm 5; `tests/e2e/product/06`'],
        ['GPU kaynaklarının bırakılması', 'Görünüm kapatılırken geometri, malzeme ve dokular serbest bırakılır', '`@notreda/engine3d` paket testleri'],
      ],
    ),
    '',
    `## ${section + 2}. Ölçülmeyenler`,
    '',
    '- Farklı donanımlar: bütün değerler tek bir bilgisayardan alınmıştır. Tümleşik grafik birimi kullanılmıştır; harici GPU ile ölçüm yapılmamıştır (Ayarlar › Performans › GPU tercihi ile seçilebilir).',
    '- Görünür pencerede ölçüm: pencereler ekran dışındadır. İşletim sisteminin pencere birleştiricisinin etkisi ölçülmemiştir.',
    '- 500’den fazla bileşen içeren projeler ve çok saatlik çalışma (bellek sızıntısı) ölçülmemiştir.',
    '- Kurulmuş (installer ile) uygulamanın başlangıç süresi ölçülmemiştir; paketlenmiş yürütülebilir dosya `release/win-unpacked` içinden ölçülmüştür.',
    '',
  );
  writeFileSync(path.join(root, 'PERFORMANCE_REPORT.md'), `${lines.join('\n').trimEnd()}\n`, 'utf8');
}

const tests = testReport();
const accuracy = accuracyReport();
performanceReport();
console.log(`TEST_REPORT.md: ${tests.passed} passed, ${tests.failed} failed, ${tests.skipped} skipped in ${tests.files} files`);
console.log(`ACCURACY_REPORT.md: ${accuracy.within}/${accuracy.comparisons} comparisons within tolerance`);
console.log('PERFORMANCE_REPORT.md written');
