/**
 * Rapor üretici: ACCURACY_REPORT.md, TEST_REPORT.md ve docs/DIAGNOSTIC_CODES.md dosyalarını
 * GERÇEK ölçüm ve test çıktılarından üretir. Hiçbir sonuç bu betikte elle yazılmaz.
 *
 * Girdiler (önce `npm test`, isteğe bağlı `npm run e2e` çalıştırılmalıdır):
 *   reports/test-results.json   — vitest JSON raporu
 *   reports/accuracy/*.json     — testlerin kaydettiği doğruluk ölçümleri
 *   reports/preview-e2e.json    — gerçek tarayıcı senaryoları (varsa)
 * Kullanım: node scripts/generate-reports.ts
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus, release, totalmem, type } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIAGNOSTIC_CODES } from '../src/index.ts';
import { EN_DIAGNOSTICS, TR_DIAGNOSTICS } from '../src/locales/index.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPORTS = join(ROOT, 'reports');

interface AccuracyRecord {
  suite: string;
  name: string;
  reference: number;
  measured: number;
  absoluteError: number;
  relativeError: number;
  tolerance: number;
  toleranceKind: 'relative' | 'absolute';
  unit: string;
  referenceSource: string;
  passed: boolean;
}

interface VitestReport {
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  numPendingTests: number;
  numTotalTestSuites: number;
  startTime: number;
  success: boolean;
  testResults: { name: string; status: string; startTime: number; endTime: number; assertionResults: { fullName: string; status: string; duration: number | null }[] }[];
}

const SUITE_TITLES: Record<string, string> = {
  'math-linear-algebra': 'Doğrusal cebir (yoğun ve seyrek LU, karmaşık sayılar)',
  'dc-linear': 'DC — doğrusal devreler',
  'dc-nonlinear': 'DC — doğrusal olmayan aygıtlar',
  'ac-analysis': 'AC — küçük sinyal frekans analizi',
  transient: 'Geçici durum analizi',
  'digital-logic': 'Sayısal mantık (zamanlama)',
  'mixed-signal': 'Karma sinyal',
  'models-ics': 'Tümdevre modelleri (işlemsel yükselteçler, karşılaştırıcı, NE555)',
  'models-sensors': 'Sensör modelleri',
  'models-outputs': 'Çıkış bileşenleri (motor, röle, gösterge, sürücü)',
  instruments: 'Sanal laboratuvar cihazları',
  spice: 'SPICE içe aktarma / üretme',
  'ngspice-reference': 'Bağımsız benzetici karşılaştırması (ngspice 45.2, WebAssembly)',
  microcontroller: 'Mikrodenetleyici emülasyonu (ATmega328P)',
  examples: 'Örnek devreler (19 zorunlu örnek)',
};

const SUITE_ORDER = Object.keys(SUITE_TITLES);

function sci(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  return value.toExponential(2).replace('.', ',');
}

function num(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  const text = magnitude >= 1e-3 && magnitude < 1e6 ? String(Number(value.toPrecision(7))) : value.toExponential(6);
  return text.replace('.', ',');
}

function cell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** Test dosyası yolunu proje köküne göreli ve taşınabilir (ileri eğik çizgili) hale getirir. */
function portable(name: string): string {
  return (isAbsolute(name) ? relative(ROOT, name) : name).replaceAll('\\', '/');
}

function readJson<T>(path: string): T | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : null;
}

function loadAccuracy(): Map<string, AccuracyRecord[]> {
  const suites = new Map<string, AccuracyRecord[]>();
  const directory = join(REPORTS, 'accuracy');
  if (!existsSync(directory)) return suites;
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.json')).sort()) {
    const records = JSON.parse(readFileSync(join(directory, file), 'utf8')) as AccuracyRecord[];
    if (records.length > 0) suites.set(file.replace(/\.json$/, ''), records);
  }
  return suites;
}

function orderedSuites(suites: Map<string, AccuracyRecord[]>): [string, AccuracyRecord[]][] {
  const known = SUITE_ORDER.filter((id) => suites.has(id)).map((id): [string, AccuracyRecord[]] => [id, suites.get(id) as AccuracyRecord[]]);
  const others = Array.from(suites.entries()).filter(([id]) => !SUITE_ORDER.includes(id));
  return [...known, ...others];
}

function accuracyReport(suites: Map<string, AccuracyRecord[]>, tests: VitestReport | null): string {
  const all = Array.from(suites.values()).flat();
  const passed = all.filter((record) => record.passed).length;
  const lines: string[] = [
    '# Sayısal Doğruluk Raporu (ACCURACY_REPORT)',
    '',
    'Bu dosya `npm run reports` (scripts/generate-reports.ts) tarafından, otomatik testlerin çalışma sırasında kaydettiği',
    'GERÇEK ölçümlerden (`reports/accuracy/*.json`) üretilir. Değerler elle yazılmamıştır.',
    '',
    `- Ölçüm sayısı: **${all.length}** (geçen: ${passed}, kalan: ${all.length - passed})`,
    tests !== null ? `- Kaynak test koşusu: ${new Date(tests.startTime).toISOString()} — ${tests.numPassedTests}/${tests.numTotalTests} test geçti` : '- Kaynak test koşusu bilgisi bulunamadı.',
    '',
    '## Yöntem',
    '',
    '- Her ölçüm, motor çıktısını motordan BAĞIMSIZ bir referansla karşılaştırır: kapalı biçimli analitik çözüm,',
    '  bağımsız skaler kök bulma (ikiye bölme / Lambert W), veri sayfası formülü, komut çevrim sayımı veya bağımsız bir',
    '  benzetici (ngspice 45.2 — `eecircuit-engine` WebAssembly derlemesi, yalnızca geliştirme bağımlılığı).',
    '- "Göreli hata" = |ölçülen − referans| / |referans|; referans 0 ise mutlak hata kullanılır. Tolerans türü her satırda belirtilir.',
    '- Aynı uygulama hiçbir ölçümde beklenen değerin tek kaynağı değildir.',
    '- Toleranslar model sınıfına göre seçilmiştir: doğrusal cebirsel çözümler için makine duyarlığına yakın, zaman tümlevleme',
    '  ve basitleştirilmiş davranışsal modeller için yöntemin/modelin belgelenen hata mertebesinde.',
    '- Bu rapor fiziksel donanımla karşılaştırma İÇERMEZ; modellerin gerçek parçalara uygunluğu COMPONENT_COMPATIBILITY.md içinde ayrıca sınıflandırılır.',
    '',
    '## Özet',
    '',
    '| Alan | Ölçüm | Geçen | En büyük göreli hata | En büyük mutlak hata (mutlak toleranslı ölçümler) |',
    '|---|---:|---:|---:|---:|',
  ];
  for (const [id, records] of orderedSuites(suites)) {
    const relatives = records.filter((record) => record.toleranceKind === 'relative').map((record) => record.relativeError);
    const absolutes = records.filter((record) => record.toleranceKind === 'absolute').map((record) => record.absoluteError);
    lines.push(
      `| ${SUITE_TITLES[id] ?? id} | ${records.length} | ${records.filter((record) => record.passed).length} | ${relatives.length > 0 ? sci(Math.max(...relatives)) : '—'} | ${absolutes.length > 0 ? sci(Math.max(...absolutes)) : '—'} |`,
    );
  }
  for (const [id, records] of orderedSuites(suites)) {
    lines.push('', `## ${SUITE_TITLES[id] ?? id}`, '', '| Ölçüm | Referans | Ölçülen | Hata | Tolerans | Referans kaynağı | Sonuç |', '|---|---:|---:|---:|---:|---|---|');
    for (const record of records) {
      const unit = record.unit.length > 0 ? ` ${record.unit}` : '';
      const error = record.toleranceKind === 'absolute' ? `${sci(record.absoluteError)} (mutlak)` : `${sci(record.relativeError)} (göreli)`;
      lines.push(
        `| ${cell(record.name)} | ${num(record.reference)}${unit} | ${num(record.measured)}${unit} | ${error} | ${sci(record.tolerance)} | ${cell(record.referenceSource)} | ${record.passed ? 'geçti' : '**KALDI**'} |`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

/** Görev tanımındaki doğrulama başlıkları → ilgili test dosyaları. */
const COVERAGE: [string, string[]][] = [
  ['Matris işlemleri ve matris çözümü (pivotlama, tekillik algılama)', ['tests/math/linear-algebra.test.ts']],
  ['Devre bağlantısı, netlist üretimi, boşta düğümler, geçersiz kimlikler', ['tests/connectivity/connectivity.test.ts']],
  ['Kirchhoff akım yasası artıkları, gerilim yasası tutarlılığı, DC gerilim/akım, güç dengesi', ['tests/dc/linear.test.ts']],
  ['Doğrusal olmayan aygıt hesapları (diyot, LED, zener, BJT, MOSFET)', ['tests/dc/nonlinear.test.ts']],
  ['AC karmaşık sayı hesapları ve frekans yanıtı', ['tests/ac/ac.test.ts']],
  ['RC / RL / RLC geçici durum yanıtı, doğrultma, anahtarlama', ['tests/transient/transient.test.ts']],
  ['Sayısal doğruluk tabloları ve zamanlama', ['tests/digital/gates.test.ts', 'tests/digital/sequential.test.ts']],
  ['Karma sinyal eşzamanlaması', ['tests/mixed/mixed.test.ts']],
  ['Mikrodenetleyici aygıt yazılımı yürütme', ['tests/mcu/mcu.test.ts']],
  ['Sanal multimetre, osiloskop, fonksiyon üreteci, güç kaynağı, mantık analizörü', ['tests/instruments/instruments.test.ts']],
  ['Bileşen modelleri (tümdevreler, sensörler, çıkış bileşenleri)', ['tests/models/ics.test.ts', 'tests/models/sensors.test.ts', 'tests/models/outputs.test.ts']],
  ['SPICE ayrıştırma, içe aktarma, netlist üretimi, güvenlik', ['tests/spice/spice.test.ts']],
  ['Bağımsız benzeticiyle (ngspice) karşılaştırma', ['tests/spice/ngspice-reference.test.ts']],
  ['Genel API: geçersiz girdi, tekil devre, yakınsama hatası, iptal, duraklatma, eskimiş sonuç', ['tests/engine/api.test.ts']],
  ['İşçi iş parçacığı yürütmesi ve temizliği', ['tests/engine/worker.test.ts']],
  ['JSON şemaları ve bellek sınırları', ['tests/engine/contracts.test.ts']],
  ['Birimler ve Türkçe biçimlendirme, seçenek doğrulama', ['tests/shared/units.test.ts']],
  ['19 zorunlu örnek devre', ['tests/examples/examples.test.ts']],
];

function testReport(tests: VitestReport, suites: Map<string, AccuracyRecord[]>): string {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
  const files = tests.testResults
    .map((file) => ({
      name: portable(file.name),
      total: file.assertionResults.length,
      passed: file.assertionResults.filter((entry) => entry.status === 'passed').length,
      failed: file.assertionResults.filter((entry) => entry.status === 'failed').length,
      skipped: file.assertionResults.filter((entry) => entry.status !== 'passed' && entry.status !== 'failed').length,
      durationMs: file.endTime - file.startTime,
    }))
    .sort((first, second) => first.name.localeCompare(second.name));
  const byName = new Map(files.map((file) => [file.name, file]));
  const accuracyCount = Array.from(suites.values()).reduce((sum, records) => sum + records.length, 0);
  const cpu = cpus();
  const lines: string[] = [
    '# Test Raporu (TEST_REPORT)',
    '',
    'Bu dosya `npm run reports` tarafından GERÇEK test çıktısından (`reports/test-results.json`, vitest JSON raporu) üretilir.',
    '',
    '## Sonuç',
    '',
    `- Test dosyası: **${files.length}**`,
    `- Test: **${tests.numTotalTests}** — geçen **${tests.numPassedTests}**, kalan **${tests.numFailedTests}**, atlanan ${tests.numPendingTests}`,
    `- Genel durum: **${tests.success ? 'BAŞARILI' : 'BAŞARISIZ'}**`,
    `- Bağımsız referansa karşı kaydedilen sayısal ölçüm: ${accuracyCount} (ayrıntı: ACCURACY_REPORT.md)`,
    `- Koşu zamanı: ${new Date(tests.startTime).toISOString()}`,
    '',
    '## Ortam',
    '',
    `- İşlemci: ${cpu[0]?.model.trim() ?? 'bilinmiyor'} (${cpu.length} mantıksal çekirdek); bellek ${(totalmem() / 1073741824).toFixed(2).replace('.', ',')} GB`,
    `- İşletim sistemi: ${type()} ${release()} (${process.arch})`,
    `- Node.js ${process.version}; vitest ${pkg.devDependencies.vitest ?? '?'}; TypeScript ${pkg.devDependencies.typescript ?? '?'}`,
    '- Komut: `npm test` (vitest run; test ortamı: node; eşzamanlı çalışan sayısı 3)',
    '',
    '## Dosya bazında sonuçlar',
    '',
    '| Test dosyası | Test | Geçen | Kalan | Atlanan | Süre (ms) |',
    '|---|---:|---:|---:|---:|---:|',
  ];
  for (const file of files) lines.push(`| \`${file.name}\` | ${file.total} | ${file.passed} | ${file.failed} | ${file.skipped} | ${file.durationMs.toFixed(0)} |`);
  lines.push('', '## Görev tanımındaki doğrulama başlıklarının karşılığı', '', '| Doğrulama başlığı | Test dosyaları | Geçen / toplam |', '|---|---|---:|');
  for (const [title, paths] of COVERAGE) {
    let total = 0;
    let passed = 0;
    for (const path of paths) {
      const file = byName.get(path);
      total += file?.total ?? 0;
      passed += file?.passed ?? 0;
    }
    lines.push(`| ${title} | ${paths.map((path) => `\`${path}\``).join(', ')} | ${total === 0 ? '**çalıştırılmadı**' : `${passed} / ${total}`} |`);
  }
  const uncovered = files.filter((file) => !COVERAGE.some(([, paths]) => paths.includes(file.name)));
  if (uncovered.length > 0) lines.push('', `Tabloda yer almayan test dosyaları: ${uncovered.map((file) => `\`${file.name}\``).join(', ')}.`);

  const failures = tests.testResults.flatMap((file) => file.assertionResults.filter((entry) => entry.status === 'failed').map((entry) => `- \`${portable(file.name)}\`: ${entry.fullName}`));
  lines.push('', '## Başarısız testler', '', failures.length === 0 ? 'Yok.' : failures.join('\n'));

  const e2e = readJson<{ browser: string; passed: number; failed: number; scenarios: { scenario: string; passed: boolean; title: string | null; status: string | null; multimeter: string | null; checksPassed: number; checksFailed: number; plots: number; pageErrors: string[]; screenshot: string; durationMs: number }[] }>(
    join(REPORTS, 'preview-e2e.json'),
  );
  lines.push('', '## Sınama uygulaması: gerçek tarayıcı senaryoları', '');
  if (e2e === null) {
    lines.push('Çalıştırılmadı (`npm run build:preview && npm run e2e` gerekir; kurulu Chrome/Edge kullanır).');
  } else {
    lines.push(
      `\`npm run e2e\` (scripts/capture-screenshots.ts): ${e2e.browser} başsız kipte, Chrome DevTools Protocol ile sürüldü. Her senaryoda örnek seçilir, simülasyon`,
      'Web Worker içinde çalışır, sonuç beklenir ve ekran görüntüsü alınır. Ekran görüntüleri gerçektir (docs/screenshots/).',
      '',
      `Sonuç: **${e2e.passed} / ${e2e.passed + e2e.failed}** senaryo geçti.`,
      '',
      '| Senaryo | Devre | Durum | Doğrulama denetimi | Grafik | Multimetre | Sayfa hatası | Ekran görüntüsü |',
      '|---|---|---|---:|---:|---|---:|---|',
    );
    for (const scenario of e2e.scenarios) {
      lines.push(
        `| ${scenario.scenario} | ${cell(scenario.title ?? '—')} | ${scenario.passed ? 'geçti' : '**KALDI**'} (${scenario.status ?? '—'}) | ${scenario.checksPassed} / ${scenario.checksPassed + scenario.checksFailed} | ${scenario.plots} | ${cell(scenario.multimeter ?? '—')} | ${scenario.pageErrors.length} | \`${scenario.screenshot}\` |`,
      );
    }
  }
  lines.push(
    '',
    '## Çalıştırılamayan / kapsam dışı doğrulamalar',
    '',
    '- **Fiziksel donanım karşılaştırması yapılmadı.** Ölçüm cihazı ve gerçek devre yoktur; doğruluk yalnızca analitik çözümlere ve ngspice karşılaştırmasına dayanır.',
    '- **Electron içinde test yapılmadı.** Electron bu modülün bağımlılığı değildir; paket Node.js (worker_threads) ve tarayıcı (Web Worker, Chrome) ortamlarında sınandı.',
    '- **PC 1, 2, 3, 5 modülleriyle bütünleştirme testi yapılmadı.** Bu modüller erişilebilir değildir; paylaşılan sözleşme yerel varsayımdır (SHARED_CONTRACT.md).',
    '- **avr-gcc / Arduino çekirdeği ile derlenmiş aygıt yazılımları sınanmadı.** Bu makinede derleme araç zinciri kurulu değildir ve sistem düzeyinde kurulum yapılmamıştır; emülasyon, depodaki özgün AVR çevirici kaynaklarıyla sınandı (MICROCONTROLLER_SUPPORT.md).',
    '- **ngspice karşılaştırması** vitest alt süreçlerinde WebAssembly modülü yüklenemediği için ayrı bir Node sürecinde çalıştırılır (`tests/helpers/ngspice-runner.ts`); testler bu süreci başlatır ve sonuçlarını doğrular (yukarıdaki tabloya dahildir).',
    '- **Kod kapsamı (coverage) ölçülmedi.** Kapsam aracı bağımlılıklara eklenmemiştir.',
    '',
  );
  return lines.join('\n');
}

function diagnosticCodes(): string {
  const lines: string[] = [
    '# Tanılama Kodları',
    '',
    'Bu dosya `npm run reports` tarafından `src/diagnostics/codes.ts` ve `src/locales` içeriğinden üretilir.',
    'Kodlar kararlıdır: sürümler arasında yeniden adlandırılmaz, yalnızca yenileri eklenir. Biçim: `contracts/diagnostic.schema.json`.',
    '',
    '- **error / simulation-error**: simülasyon yapılamadı veya sonuç güvenilir değil.',
    '- **warning / electrical-warning**: devre çözüldü, ancak elektriksel veya yapısal bir sorun var.',
    '- **info / information**: bilgilendirme.',
    '',
    '| Kod | Önem | Kategori | Türkçe ileti | Öneri | English |',
    '|---|---|---|---|---|---|',
  ];
  for (const [code, info] of Object.entries(DIAGNOSTIC_CODES)) {
    const tr = TR_DIAGNOSTICS[code as keyof typeof TR_DIAGNOSTICS];
    const en = EN_DIAGNOSTICS[code as keyof typeof EN_DIAGNOSTICS];
    lines.push(`| \`${code}\` | ${info.severity} | ${info.category} | ${cell(tr.message)} | ${cell(tr.hint ?? '')} | ${cell(en.message)} |`);
  }
  return `${lines.join('\n')}\n`;
}

const suites = loadAccuracy();
const tests = readJson<VitestReport>(join(REPORTS, 'test-results.json'));
if (tests === null) {
  console.error('reports/test-results.json bulunamadı: önce "npm test" çalıştırın.');
  process.exit(1);
}
// Ham test çıktısındaki mutlak (makineye özgü) dosya yolları proje köküne göreli yapılır.
for (const file of tests.testResults) file.name = portable(file.name);
writeFileSync(join(REPORTS, 'test-results.json'), `${JSON.stringify(tests)}\n`, 'utf8');
writeFileSync(join(ROOT, 'ACCURACY_REPORT.md'), accuracyReport(suites, tests), 'utf8');
writeFileSync(join(ROOT, 'TEST_REPORT.md'), testReport(tests, suites), 'utf8');
mkdirSync(join(ROOT, 'docs'), { recursive: true });
writeFileSync(join(ROOT, 'docs', 'DIAGNOSTIC_CODES.md'), diagnosticCodes(), 'utf8');
console.log(`Raporlar yazıldı: ACCURACY_REPORT.md (${Array.from(suites.values()).reduce((sum, records) => sum + records.length, 0)} ölçüm), TEST_REPORT.md (${tests.numPassedTests}/${tests.numTotalTests} test), docs/DIAGNOSTIC_CODES.md`);
