/**
 * Numbers and values as the panels of the editors print them: with the decimal sign of the
 * language of the interface and, for electrical quantities, with their SI prefix ("100 µF").
 */
import { formatEngineering, formatMm, parseEngineering } from '../shared/units';

const withDecimalSign = (text: string, locale: string | undefined): string => (locale === 'en' ? text : text.replace('.', ','));

/** A number with at most `decimals` fractional digits and no trailing zeros: "2,54" in Turkish, "2.54" in English. */
export function formatDecimal(value: number, locale: string | undefined, decimals = 3): string {
  return withDecimalSign(formatMm(value, decimals), locale);
}

/** A point in millimetres: "(42,5; 55)" in Turkish, "(42.5, 55)" in English. */
export function formatPoint(x: number, y: number, locale: string | undefined, decimals = 2): string {
  return `(${formatDecimal(x, locale, decimals)}${locale === 'en' ? ',' : ';'} ${formatDecimal(y, locale, decimals)})`;
}

/**
 * Numbers that are written inside a name ("Eksenel Direnç 1/4 W (10.16 mm)") with the decimal
 * sign of the language. Names are data of the libraries; this is how a panel shows them.
 */
export function localizeDecimals(text: string, locale: string | undefined): string {
  return locale === 'en' ? text : text.replace(/(\d)\.(\d)/g, '$1,$2');
}

/** Units whose values are written with an SI prefix: 0.0001 F is "100 µF". */
const PREFIXED_UNITS: ReadonlySet<string> = new Set(['Ω', 'F', 'H', 'V', 'A', 'W', 'Hz', 's', 'S']);

/** The value of a numeric parameter as a field shows it: "330 Ω", "100 µF", "0,55 Ah", "150". */
export function formatParameterValue(value: number, unit: string | undefined, locale: string | undefined): string {
  if (!Number.isFinite(value)) {
    return '';
  }
  if (unit && PREFIXED_UNITS.has(unit) && value !== 0) {
    const [, digits = '', prefix = ''] = /^(.*?)([GMkmµnp]?)$/.exec(formatEngineering(value)) ?? [];
    return `${withDecimalSign(digits, locale)} ${prefix}${unit}`;
  }
  const digits = withDecimalSign(String(Number(value.toPrecision(9))), locale);
  return unit ? `${digits} ${unit}` : digits;
}

/**
 * Reads what a user types into the field of a numeric parameter: "100u", "100 µF", "4k7",
 * "0,55", "9 V". The unit of the parameter may be written or left out. NaN when it is no value.
 */
export function parseParameterValue(text: string, unit: string | undefined): number {
  let cleaned = text.trim().replace(/ohm$/i, '').trim();
  if (unit) {
    const sameCase = cleaned.endsWith(unit);
    // "khz" for "kHz": units of more than one letter are recognised in any case.
    const anyCase = unit.length > 1 && cleaned.toLowerCase().endsWith(unit.toLowerCase());
    if (sameCase || anyCase) {
      cleaned = cleaned.slice(0, cleaned.length - unit.length).trim();
    }
  }
  return parseEngineering(cleaned);
}
