/**
 * SIMULATION_MODEL_CATALOG.json üretici: katalog, model kaydının (çalışan kodun)
 * kendisinden türetilir; elle yazılmış yetenek iddiası içermez.
 * Kullanım: node scripts/generate-catalog.ts
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPABILITY_LABELS_TR, SCHEMA_VERSION, createDefaultRegistry } from '../src/index.ts';
import type { ComponentSimulationModel, ModelCapability } from '../src/index.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export interface CatalogEntry {
  modelId: string;
  aliases: string[];
  displayName: { tr: string; en: string };
  category: string;
  domain: string;
  capability: ModelCapability;
  capabilityLabel: string;
  fidelity: string;
  analyses: { dc: boolean; ac: boolean; transient: boolean; digital: boolean };
  pins: ComponentSimulationModel['pins'];
  parameters: ComponentSimulationModel['parameters'];
  limitations: string[];
  validation?: ComponentSimulationModel['validation'];
  ratings?: ComponentSimulationModel['ratings'];
  environmentInputs?: ComponentSimulationModel['environmentInputs'];
  isGround?: boolean;
  sourceTerminals?: string[];
}

export function catalogEntry(model: ComponentSimulationModel): CatalogEntry {
  const usable = model.capability !== 'not-implemented' && model.capability !== 'unsupported';
  const analog = usable && (model.buildAnalog !== undefined || model.domain === 'connectivity');
  const entry: CatalogEntry = {
    modelId: model.modelId,
    aliases: [...(model.aliases ?? [])],
    displayName: { ...model.displayName },
    category: model.category,
    domain: model.domain,
    capability: model.capability,
    capabilityLabel: CAPABILITY_LABELS_TR[model.capability],
    fidelity: model.fidelity,
    analyses: {
      dc: analog,
      ac: analog,
      transient: analog,
      digital: usable && (model.buildDigital !== undefined || model.domain === 'connectivity'),
    },
    pins: model.pins.map((pin) => ({ ...pin })),
    parameters: model.parameters.map((parameter) => ({ ...parameter })),
    limitations: [...model.limitations],
  };
  if (model.validation !== undefined) entry.validation = { reference: model.validation.reference, tests: [...model.validation.tests] };
  if (model.ratings !== undefined) entry.ratings = { ...model.ratings };
  if (model.environmentInputs !== undefined) entry.environmentInputs = [...model.environmentInputs];
  if (model.isGround === true) entry.isGround = true;
  if (model.sourceTerminals !== undefined) entry.sourceTerminals = [...model.sourceTerminals];
  return entry;
}

export function buildCatalog(): Record<string, unknown> {
  const registry = createDefaultRegistry();
  const models = registry.list().map(catalogEntry);
  const byCapability: Record<string, number> = {};
  const byDomain: Record<string, number> = {};
  for (const model of models) {
    byCapability[model.capability] = (byCapability[model.capability] ?? 0) + 1;
    byDomain[model.domain] = (byDomain[model.domain] ?? 0) + 1;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    package: '@notreda/simulation',
    generatedBy: 'scripts/generate-catalog.ts',
    summary: {
      total: models.length,
      byCapability,
      byDomain,
      simulationReady: (byCapability['validated-full'] ?? 0) + (byCapability['validated-simplified'] ?? 0),
    },
    models,
  };
}

/** Görev tanımındaki öncelikli bileşen listesi → model kimlikleri. */
const PRIORITY_GROUPS: [string, [string, string[]][]][] = [
  [
    'Temel bileşenler',
    [
      ['Dirençler', ['resistor']],
      ['Kondansatörler', ['capacitor']],
      ['Bobinler', ['inductor']],
      ['Potansiyometreler', ['potentiometer']],
      ['Piller', ['battery']],
      ['DC gerilim kaynakları', ['dc-voltage-source', 'voltage-source', 'ac-voltage-source']],
      ['Akım kaynakları', ['dc-current-source', 'current-source']],
      ['Butonlar', ['push-button', 'push-button-4pin']],
      ['Mekanik anahtarlar', ['switch-spst', 'switch-spdt']],
      ['Breadboardlar', ['breadboard-830', 'breadboard-400', 'breadboard-170']],
      ['Atlama telleri', ['jumper-wire']],
    ],
  ],
  [
    'Yarı iletkenler',
    [
      ['Doğrultucu diyotlar', ['diode-rectifier']],
      ['Küçük sinyal diyotları', ['diode-small-signal']],
      ['Schottky diyotlar', ['diode-schottky']],
      ['Zener diyotlar', ['diode-zener']],
      ['LED\'ler', ['led']],
      ['RGB LED\'ler', ['rgb-led']],
      ['NPN transistörler', ['bjt-npn']],
      ['PNP transistörler', ['bjt-pnp']],
      ['N kanal MOSFET\'ler', ['mosfet-n']],
      ['P kanal MOSFET\'ler', ['mosfet-p']],
    ],
  ],
  [
    'Tümdevreler',
    [
      ['NE555', ['ne555']],
      ['LM358', ['lm358']],
      ['LM324', ['lm324']],
      ['LM393', ['lm393']],
      ['LM741', ['lm741']],
      ['74HC00 / 04 / 08 / 32 / 86', ['74hc00', '74hc04', '74hc08', '74hc32', '74hc86']],
      ['74HC74', ['74hc74']],
      ['74HC595', ['74hc595']],
      ['CD4017', ['cd4017']],
      ['LM386', ['lm386']],
      ['ULN2003A', ['uln2003a']],
    ],
  ],
  [
    'Sensörler ve çıkış bileşenleri',
    [
      ['Foto dirençler', ['photoresistor']],
      ['Termistörler', ['thermistor']],
      ['Sıcaklık sensörleri', ['lm35', 'tmp36']],
      ['DC motorlar', ['dc-motor']],
      ['Buzzerlar', ['buzzer']],
      ['Röleler', ['relay']],
      ['Yedi parçalı göstergeler', ['seven-segment']],
    ],
  ],
  [
    'Mikrodenetleyici kartları ve cihazlar',
    [
      ['Arduino Uno R3 / Nano (ATmega328P)', ['arduino-uno', 'arduino-nano']],
      ['Fonksiyon üreteci, laboratuvar güç kaynağı', ['function-generator', 'lab-power-supply']],
    ],
  ],
];

const FIDELITY_LABELS_TR: Record<string, string> = {
  ideal: 'ideal',
  'simplified-educational': 'basitleştirilmiş eğitim modeli',
  'physically-parameterized': 'fiziksel parametreli',
  'manufacturer-validated': 'üretici onaylı',
  behavioral: 'davranışsal',
  'connectivity-only': 'yalnızca bağlantı',
  none: '—',
};

function cell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** COMPONENT_COMPATIBILITY.md içeriği: model kaydından türetilir. */
export function compatibilityDocument(): string {
  const registry = createDefaultRegistry();
  const models = registry.list().map(catalogEntry);
  const counts: Record<string, number> = {};
  for (const model of models) counts[model.capability] = (counts[model.capability] ?? 0) + 1;
  const lines: string[] = [
    '# Bileşen Uyumluluğu (COMPONENT_COMPATIBILITY)',
    '',
    'Bu dosya `npm run catalog` (scripts/generate-catalog.ts) tarafından MODEL KAYDINDAN üretilir; makinece okunabilir karşılığı',
    '`SIMULATION_MODEL_CATALOG.json` dosyasıdır (şema: `contracts/component-model.schema.json`). Yetenek durumları çalışan koddaki',
    'kayıtlardır; elle yazılmış iddia içermez.',
    '',
    '## Yetenek sınıfları',
    '',
    '| Sınıf | Anlamı |',
    '|---|---|',
    '| `validated-full` — Tam uygulanmış ve doğrulanmış | Modelin denklemleri ideal elemanı tam olarak temsil eder ve bağımsız referansla sınanmıştır. |',
    '| `validated-simplified` — Basitleştirilmiş ve doğrulanmış | Belgelenmiş basitleştirmeler içeren model; modellenen davranış bağımsız referansla sınanmıştır. ÜRETİCİ DÜZEYİNDE DOĞRULUK İDDİA EDİLMEZ. |',
    '| `experimental` — Deneysel | Çalışır, ancak doğrulaması sınırlıdır; sonuçlar yalnızca nitel değerlendirme içindir. Kullanıldığında `MODEL_EXPERIMENTAL` uyarısı verilir. |',
    '| `not-implemented` — Uygulanmadı | Yalnızca kayıt arayüzü vardır (bacak adları kabul edilir); bileşen açık devre sayılır ve `MODEL_NOT_IMPLEMENTED` tanılaması verilir. Sahte davranış üretilmez. |',
    '| `unsupported` — Desteklenmiyor | Kayıtta hiç bulunmayan tanım kimlikleri: `MODEL_UNSUPPORTED` ("Bu bileşen henüz simülasyonu desteklemiyor"). |',
    '',
    '## Özet',
    '',
    `- Kayıtlı model: **${models.length}**`,
    `- Tam uygulanmış ve doğrulanmış: **${counts['validated-full'] ?? 0}**`,
    `- Basitleştirilmiş ve doğrulanmış: **${counts['validated-simplified'] ?? 0}**`,
    `- Deneysel: **${counts.experimental ?? 0}**`,
    `- Uygulanmadı (yalnızca kayıt arayüzü): **${counts['not-implemented'] ?? 0}**`,
    '',
    'PC 3 bileşen kütüphanesindeki 100 bileşen türünün TAMAMI simülasyona hazır DEĞİLDİR. Bir bileşen tanımı, `simulation.modelId`',
    'alanıyla (veya tanım kimliği / takma adıyla) aşağıdaki modellerden birine eşlenirse simüle edilir; aksi halde açıkça bildirilir.',
    '',
    '## Görev tanımındaki öncelikli bileşenler',
    '',
  ];
  for (const [group, entries] of PRIORITY_GROUPS) {
    lines.push(`### ${group}`, '', '| Bileşen | Model kimliği | Durum | Doğruluk sınıfı |', '|---|---|---|---|');
    for (const [label, ids] of entries) {
      for (const id of ids) {
        const model = models.find((entry) => entry.modelId === id);
        lines.push(model === undefined ? `| ${label} | \`${id}\` | **kayıtlı değil** | — |` : `| ${label} | \`${id}\` | ${model.capabilityLabel} | ${FIDELITY_LABELS_TR[model.fidelity] ?? model.fidelity} |`);
      }
    }
    lines.push('');
  }
  lines.push(
    '## 3B görselleştirme çıktıları ve türetimleri',
    '',
    'Bileşen sonuçlarındaki `visual` alanı PC 2 (Three.js motoru) içindir. Değerler basitleştirilmiş modellerden türetilir;',
    'fiziksel (fotometrik, akustik, mekanik) doğruluk iddiası taşımaz.',
    '',
    '| Alan | Türetim |',
    '|---|---|',
    '| `ledIntensity` (0..1) | clamp(I_F / I_anma, 0, 1); I_anma = `forwardCurrent` parametresi (varsayılan 20 mA). Işık akısının akımla doğrusal değiştiği varsayılır. |',
    '| `rgb` {r, g, b} (0..1) | Her kanal için clamp(I_kanal / I_anma, 0, 1). Renk karışımı ve algısal düzeltme uygulanmaz. |',
    '| `motorSpeed` (rad/s), `motorDirection` | Motor modelinin mekanik durum değişkeni ω; yön = işaret(ω) (|ω| < 10⁻³ rad/s ise 0). |',
    '| `relayEnergized`, `switchClosed` | Rölenin ayrık durumu: bobin gerilimi çekme eşiğini aşınca true, bırakma eşiğinin altına inince false (histerezis). |',
    '| `switchClosed` (anahtar, buton) | Bileşenin etkileşimli durumu (`closed`, `pressed`, `position`). |',
    '| `segments` {a..g, dp} (0..1) | Her parça için clamp(I_parça / I_anma, 0, 1); `state.character` 0,1 eşiğiyle çözülen karakterdir. |',
    '| `digitalLevels` | Sayısal bacakların son mantık seviyeleri (L / H / X / Z). |',
    '| `buzzerActive`, `buzzerFrequency` | Uç gerilimi en düşük çalışma geriliminin üzerindeyse etkin; frekans model parametresidir (ses sentezi yapılmaz). |',
    '',
    '## Sınır değerleri (ratings)',
    '',
    'Motor sınır değeri UYDURMAZ. Aşım uyarıları (`ELEC_OVERCURRENT`, `ELEC_OVERVOLTAGE`, `ELEC_OVERPOWER`, `ELEC_REVERSE_POLARITY`)',
    'yalnızca (a) bileşen tanımının `ratings` alanında veya örnek parametrelerinde (`maxCurrent`, `maxVoltage`, `maxPower`,',
    '`maxReverseVoltage`) açıkça verilen ya da (b) aşağıdaki tabloda kaynağı belirtilen değerlere göre üretilir.',
    'Simülasyon, fiziksel bir devrenin güvenliğini garanti etmez.',
    '',
    '| Model | Sınırlar | Kaynak |',
    '|---|---|---|',
  );
  for (const model of models) {
    if (model.ratings === undefined) continue;
    const { source, ...values } = model.ratings;
    lines.push(`| \`${model.modelId}\` | ${Object.entries(values).map(([key, value]) => `${key} = ${String(value)}`).join(', ')} | ${cell(source)} |`);
  }
  lines.push('', '## Tüm modeller', '', '| Model kimliği | Ad | Alan | Durum | Doğruluk sınıfı | DC | AC | Geçici | Sayısal | Doğrulama testleri |', '|---|---|---|---|---|:-:|:-:|:-:|:-:|---|');
  const mark = (value: boolean): string => (value ? '✓' : '—');
  for (const model of models) {
    lines.push(
      `| \`${model.modelId}\` | ${cell(model.displayName.tr)} | ${model.domain} | ${model.capabilityLabel} | ${FIDELITY_LABELS_TR[model.fidelity] ?? model.fidelity} | ${mark(model.analyses.dc)} | ${mark(model.analyses.ac)} | ${mark(model.analyses.transient)} | ${mark(model.analyses.digital)} | ${(model.validation?.tests ?? []).map((test) => `\`${test}\``).join(', ') || '—'} |`,
    );
  }
  lines.push('', '## Model sınırlamaları', '', 'Her uygulanmış modelin belgelenmiş sınırlamaları (uygulanmamış kayıtlar hariç):', '');
  for (const model of models) {
    if (model.capability === 'not-implemented' || model.capability === 'unsupported') continue;
    lines.push(`### \`${model.modelId}\` — ${model.displayName.tr}`, '');
    if (model.aliases.length > 0) lines.push(`Takma adlar: ${model.aliases.map((alias) => `\`${alias}\``).join(', ')}`, '');
    if (model.validation !== undefined) lines.push(`Doğrulama: ${model.validation.reference}`, '');
    if (model.environmentInputs !== undefined) lines.push(`Gerekli çevresel girişler: ${model.environmentInputs.map((input) => `\`${input}\``).join(', ')} (verilmezse \`ENV_INPUT_MISSING\`; değer uydurulmaz)`, '');
    lines.push(...model.limitations.map((entry) => `- ${entry}`), '');
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const catalog = buildCatalog();
  const file = join(ROOT, 'SIMULATION_MODEL_CATALOG.json');
  writeFileSync(file, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  writeFileSync(join(ROOT, 'COMPONENT_COMPATIBILITY.md'), compatibilityDocument(), 'utf8');
  const summary = catalog.summary as { total: number; byCapability: Record<string, number>; simulationReady: number };
  console.log(`Katalog yazıldı: ${summary.total} model (${JSON.stringify(summary.byCapability)}), simülasyona hazır: ${summary.simulationReady}`);
}
