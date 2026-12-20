/**
 * Mühendislik birimleri: ayrıştırma ve Türkçe biçimlendirme.
 *
 * İç gösterim her zaman SI birimlerinde çift duyarlıklı sayıdır; biçimlendirme
 * yalnızca gösterim içindir ve hesap duyarlığını etkilemez.
 */

const PREFIX_MULTIPLIERS: Record<string, number> = {
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  µ: 1e-6,
  μ: 1e-6,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  R: 1,
};

const UNIT_SUFFIX = /(ohms?|\u03A9|\u2126|hz|v|a|f|h|w|s|c|j)$/i;
const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Birim soneki içermeyen gövdeyi ayrıştırır: düz sayı, `meg`, sayı+önek veya RKM kodu. */
function parseBody(body: string): number {
  if (PLAIN_NUMBER.test(body)) return Number(body);
  const meg = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)meg$/i.exec(body);
  if (meg) return Number(meg[1]) * 1e6;
  // Sayı + önek: 4.7k, 100n, 220R
  const prefixed = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([fpnuµμmkKMGTR])$/.exec(body);
  if (prefixed) {
    const multiplier = PREFIX_MULTIPLIERS[prefixed[2] as string];
    return multiplier === undefined ? Number.NaN : Number(prefixed[1]) * multiplier;
  }
  // RKM kodu: 4k7, 2M2, 4R7, 1n5
  const rkm = /^([+-]?\d+)([fpnuµμmkKMGTR])(\d+)$/.exec(body);
  if (rkm) {
    const multiplier = PREFIX_MULTIPLIERS[rkm[2] as string];
    return multiplier === undefined ? Number.NaN : Number(`${rkm[1]}.${rkm[3]}`) * multiplier;
  }
  return Number.NaN;
}

/**
 * Mühendislik gösterimli bir değeri ayrıştırır.
 *
 * Desteklenen biçimler: `4700`, `4.7k`, `4,7k` (Türkçe ondalık virgül), `4k7`
 * (RKM kodu), `100n`, `10u`, `10µF`, `2.2M`, `1e-6`, `1meg` (SPICE), `220R`.
 * SPICE uyumluluğu için `mode: 'spice'` verildiğinde `m` = mili ve `meg` = mega
 * büyük/küçük harf ayrımı olmadan yorumlanır (`M` de mili olur).
 *
 * Belirsizlik kuralı: önce önek olarak yorumlanır (`100f` = 100 femto), bu
 * başarısız olursa sondaki birim harfi atılıp yeniden denenir (`10uf` = 10 µF,
 * `1F` = 1 farad, `5V` = 5).
 *
 * Ayrıştırılamayan girdi için `NaN` döner; asla tahmin yürütmez.
 */
export function parseEngineeringValue(input: string | number, mode: 'engineering' | 'spice' = 'engineering'): number {
  if (typeof input === 'number') return input;
  let text = input.trim();
  if (text.length === 0) return Number.NaN;
  text = text.replace(/\s+/g, '');

  if (mode === 'spice') return parseSpiceNumber(text);

  // Türkçe ondalık virgül: yalnızca tek virgül ve nokta yoksa ondalık ayırıcı sayılır.
  if (text.includes(',') && !text.includes('.')) {
    const parts = text.split(',');
    if (parts.length === 2) text = `${parts[0]}.${parts[1]}`;
  }

  const direct = parseBody(text);
  if (!Number.isNaN(direct)) return direct;

  // Birim sonekini at (10uF -> 10u, 5V -> 5, 50Hz -> 50) ve yeniden dene.
  const stripped = text.replace(UNIT_SUFFIX, '');
  if (stripped !== text && stripped.length > 0) return parseBody(stripped);
  return Number.NaN;
}

const SPICE_SUFFIXES: [string, number][] = [
  ['meg', 1e6],
  ['mil', 25.4e-6],
  ['t', 1e12],
  ['g', 1e9],
  ['k', 1e3],
  ['m', 1e-3],
  ['u', 1e-6],
  ['µ', 1e-6],
  ['n', 1e-9],
  ['p', 1e-12],
  ['f', 1e-15],
  ['a', 1e-18],
];

/** SPICE sayı sözdizimi: ölçek soneki büyük/küçük harfe duyarsızdır, ardından gelen harfler yok sayılır. */
export function parseSpiceNumber(text: string): number {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-zµ]*)$/i.exec(text.trim());
  if (!match) return Number.NaN;
  const mantissa = Number(match[1]);
  const suffix = (match[2] ?? '').toLowerCase();
  if (suffix.length === 0) return mantissa;
  for (const [name, multiplier] of SPICE_SUFFIXES) {
    if (suffix.startsWith(name)) return mantissa * multiplier;
  }
  // Tanınmayan harfler birim sayılır (ör. "5v", "10ohm").
  return mantissa;
}

const DISPLAY_PREFIXES: { exponent: number; symbol: string }[] = [
  { exponent: 12, symbol: 'T' },
  { exponent: 9, symbol: 'G' },
  { exponent: 6, symbol: 'M' },
  { exponent: 3, symbol: 'k' },
  { exponent: 0, symbol: '' },
  { exponent: -3, symbol: 'm' },
  { exponent: -6, symbol: 'µ' },
  { exponent: -9, symbol: 'n' },
  { exponent: -12, symbol: 'p' },
  { exponent: -15, symbol: 'f' },
];

export interface FormatOptions {
  /** Anlamlı basamak sayısı (varsayılan 4). */
  digits?: number;
  /** 'tr': ondalık virgül; 'en': ondalık nokta. */
  locale?: 'tr' | 'en';
  /** Önek kullanma, düz değer yaz. */
  noPrefix?: boolean;
}

function trimTrailingZeros(text: string): string {
  if (!text.includes('.')) return text;
  return text.replace(/\.?0+$/, '');
}

/**
 * Bir SI değerini mühendislik önekiyle biçimlendirir: `formatEngineering(0.0047, 'A')` -> `4,7 mA`.
 * Sonsuz/NaN değerler açıkça yazılır; asla sayıya dönüştürülmez.
 */
export function formatEngineering(value: number, unit = '', options: FormatOptions = {}): string {
  const digits = options.digits ?? 4;
  const locale = options.locale ?? 'tr';
  const space = unit.length > 0 ? ' ' : '';
  if (Number.isNaN(value)) return `—${space}${unit}`;
  if (!Number.isFinite(value)) return `${value > 0 ? '∞' : '-∞'}${space}${unit}`;
  if (value === 0) return `0${space}${unit}`;

  let symbol = '';
  let scaled = value;
  if (!options.noPrefix) {
    const magnitude = Math.abs(value);
    let chosen = DISPLAY_PREFIXES[DISPLAY_PREFIXES.length - 1]!;
    for (const prefix of DISPLAY_PREFIXES) {
      if (magnitude >= 10 ** prefix.exponent * 0.9999999999) {
        chosen = prefix;
        break;
      }
    }
    symbol = chosen.symbol;
    scaled = value / 10 ** chosen.exponent;
    // Önek aralığının dışındaki değerler (ör. 6e-23 A) öneksiz bilimsel gösterimle yazılır.
    if (Math.abs(scaled) < 1e-3 || Math.abs(scaled) >= 1e6) {
      symbol = '';
      scaled = value;
    }
  }
  let text = trimTrailingZeros(Number(scaled.toPrecision(digits)).toString());
  if (/e/i.test(text)) text = scaled.toExponential(Math.max(0, digits - 1));
  if (locale === 'tr') text = text.replace('.', ',');
  const suffix = `${symbol}${unit}`;
  return suffix.length > 0 ? `${text} ${suffix}` : text;
}

/** Yüzde biçimlendirme (Türkçe: `%12,5`). */
export function formatPercent(fraction: number, digits = 3, locale: 'tr' | 'en' = 'tr'): string {
  if (!Number.isFinite(fraction)) return '—';
  const text = trimTrailingZeros(Number((fraction * 100).toPrecision(digits)).toString());
  return locale === 'tr' ? `%${text.replace('.', ',')}` : `${text}%`;
}

export const UNIT_SYMBOLS = Object.freeze({
  voltage: 'V',
  current: 'A',
  resistance: 'Ω',
  capacitance: 'F',
  inductance: 'H',
  power: 'W',
  frequency: 'Hz',
  time: 's',
  charge: 'C',
  energy: 'J',
  conductance: 'S',
  temperature: '°C',
  illuminance: 'lx',
  angle: '°',
});
