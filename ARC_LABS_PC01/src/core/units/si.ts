/**
 * SI formatting and parsing for electrical quantities.
 * Values are always stored in base SI units; prefixes exist only in the UI.
 */
const PREFIXES: readonly { exponent: number; symbol: string }[] = [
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

const PREFIX_EXPONENTS: Record<string, number> = {
  T: 12,
  G: 9,
  M: 6,
  k: 3,
  K: 3,
  R: 0,
  m: -3,
  u: -6,
  µ: -6,
  μ: -6,
  n: -9,
  p: -12,
  f: -15,
};

/** Units that are never combined with an SI prefix in this application. */
const PLAIN_UNITS = new Set(['', 'K', '°', '°C', '%', 'deg', 'mm', 'rpm', 'dB']);

export interface FormatOptions {
  locale?: string;
  /** Significant digits of the mantissa (default 4). */
  digits?: number;
}

/** Formats a base-SI value with an engineering prefix, e.g. 4700 Ω -> "4,7 kΩ" (tr-TR). */
export function formatSI(value: number, unit = '', options: FormatOptions = {}): string {
  const locale = options.locale ?? 'tr-TR';
  const formatter = new Intl.NumberFormat(locale, { maximumSignificantDigits: options.digits ?? 4, useGrouping: false });
  if (!Number.isFinite(value)) return '—';
  if (value === 0 || PLAIN_UNITS.has(unit)) return unit ? `${formatter.format(value)} ${unit}` : formatter.format(value);
  const magnitude = Math.abs(value);
  let chosen = PREFIXES[PREFIXES.length - 1] as { exponent: number; symbol: string };
  for (const prefix of PREFIXES) {
    if (magnitude >= 10 ** prefix.exponent * 0.9999995) {
      chosen = prefix;
      break;
    }
  }
  const mantissa = value / 10 ** chosen.exponent;
  return `${formatter.format(mantissa)} ${chosen.symbol}${unit}`;
}

/**
 * Compact text for editing a value: prefix but no unit and no spaces,
 * e.g. 4700 Ω -> "4,7k", 100 nF -> "100n". `parseSI` reads it back exactly.
 */
export function formatSIEditable(value: number, unit = '', locale = 'tr-TR'): string {
  const formatted = formatSI(value, unit, { locale, digits: 9 });
  const withoutUnit = unit && formatted.endsWith(unit) ? formatted.slice(0, formatted.length - unit.length) : formatted;
  return withoutUnit.replace(/\s+/g, '');
}

/** U+03A9 (Greek omega) and U+2126 (ohm sign) are both accepted for ohms. */
const UNIT_ALIASES: Record<string, string[]> = {
  '\u03a9': ['\u03a9', '\u2126', 'ohm', 'Ohm', 'OHM'],
};

/**
 * Parses engineering notation into a base-SI number.
 * Accepts "4.7k", "4,7 kΩ", "4k7", "2u2", "100n", "1M", "1e-6", "330".
 * `m` is milli and `M` is mega. Returns null for invalid input.
 */
export function parseSI(input: string, unit = ''): number | null {
  let source = input.trim().replace(/\s+/g, '');
  if (source === '') return null;
  for (const alias of UNIT_ALIASES[unit] ?? (unit ? [unit] : [])) {
    if (source.length > alias.length && source.endsWith(alias)) {
      source = source.slice(0, -alias.length);
      break;
    }
  }
  const scientific = /^[+-]?\d+(?:[.,]\d+)?[eE][+-]?\d+$/.exec(source);
  if (scientific) {
    const value = Number(source.replace(',', '.'));
    return Number.isFinite(value) ? value : null;
  }
  const match = /^([+-]?)(\d+)(?:[.,](\d+))?(?:([TGMkKRmuµμnpf])(\d*))?$/.exec(source);
  if (!match) return null;
  const [, sign, whole, fraction, prefix, infix] = match;
  if (fraction !== undefined && infix) return null;
  const digits = `${whole}.${fraction ?? infix ?? '0'}`;
  const exponent = prefix ? (PREFIX_EXPONENTS[prefix] ?? 0) : 0;
  const value = Number(`${sign}${digits}e${exponent}`);
  return Number.isFinite(value) ? value : null;
}

/** Formats a plain number for the active locale (no unit, no prefix). */
export function formatNumber(value: number, locale = 'tr-TR', maximumFractionDigits = 3): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale, { maximumFractionDigits, useGrouping: false }).format(value);
}

/** Parses a plain decimal number written with "." or "," as the decimal separator. */
export function parseNumber(input: string): number | null {
  const source = input.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(source)) return null;
  const value = Number(source);
  return Number.isFinite(value) ? value : null;
}

/** Formats a byte count using binary multiples (real measurements only). */
export function formatBytes(bytes: number, locale = 'tr-TR'): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const digits = index === 0 || value >= 100 ? 0 : 1;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value)} ${units[index]}`;
}
