/**
 * Numbers as the panels of the editors print them and read them back: decimal sign of the
 * language, SI prefixes of electrical quantities.
 */
import { describe, expect, it } from 'vitest';
import { formatDecimal, formatParameterValue, formatPoint, localizeDecimals, parseParameterValue } from '../src/ui/format';

describe('numbers in the panels of the editors', () => {
  it('writes lengths with the decimal sign of the language and without trailing zeros', () => {
    expect(formatDecimal(1.6, 'tr')).toBe('1,6');
    expect(formatDecimal(1.6, 'en')).toBe('1.6');
    expect(formatDecimal(0.254, 'tr')).toBe('0,254');
    expect(formatDecimal(2000, 'tr')).toBe('2000');
    expect(formatDecimal(2.5400001, undefined)).toBe('2,54');
    expect(formatPoint(42.5, 55, 'tr')).toBe('(42,5; 55)');
    expect(formatPoint(42.5, 55, 'en')).toBe('(42.5, 55)');
  });

  it('localizes the numbers inside a name of the library, and nothing else in it', () => {
    expect(localizeDecimals('Eksenel Direnç 1/4 W (10.16 mm)', 'tr')).toBe('Eksenel Direnç 1/4 W (10,16 mm)');
    expect(localizeDecimals('Klemens 2\'li (5.08 mm)', 'tr')).toBe('Klemens 2\'li (5,08 mm)');
    expect(localizeDecimals('Eksenel Direnç 1/4 W (10.16 mm)', 'en')).toBe('Eksenel Direnç 1/4 W (10.16 mm)');
    // A full stop that ends a sentence or separates words is not a decimal sign.
    expect(localizeDecimals('DIP-8. 7.62 mm', 'tr')).toBe('DIP-8. 7,62 mm');
  });

  it('prints electrical values with their SI prefix', () => {
    expect(formatParameterValue(330, 'Ω', 'tr')).toBe('330 Ω');
    expect(formatParameterValue(4700, 'Ω', 'tr')).toBe('4,7 kΩ');
    expect(formatParameterValue(4700, 'Ω', 'en')).toBe('4.7 kΩ');
    expect(formatParameterValue(0.0001, 'F', 'tr')).toBe('100 µF');
    expect(formatParameterValue(1e-7, 'F', 'tr')).toBe('100 nF');
    expect(formatParameterValue(0.02, 'A', 'tr')).toBe('20 mA');
    expect(formatParameterValue(9, 'V', 'tr')).toBe('9 V');
    // A unit without prefixes keeps its number: capacity in ampere hours, a plain ratio.
    expect(formatParameterValue(0.55, 'Ah', 'tr')).toBe('0,55 Ah');
    expect(formatParameterValue(150, undefined, 'tr')).toBe('150');
    expect(formatParameterValue(0, 'V', 'tr')).toBe('0 V');
    expect(formatParameterValue(Number.NaN, 'V', 'tr')).toBe('');
  });

  it('reads back what it printed and what a user types', () => {
    for (const [value, unit] of [
      [330, 'Ω'],
      [4700, 'Ω'],
      [0.0001, 'F'],
      [1e-7, 'F'],
      [0.02, 'A'],
      [0.55, 'Ah'],
      [1000, 'Hz'],
    ] as const) {
      for (const locale of ['tr', 'en']) {
        expect(parseParameterValue(formatParameterValue(value, unit, locale), unit), `${value} ${unit} (${locale})`).toBeCloseTo(value, 12);
      }
    }
    expect(parseParameterValue('100u', 'F')).toBeCloseTo(1e-4, 12);
    expect(parseParameterValue('4k7', 'Ω')).toBeCloseTo(4700, 9);
    expect(parseParameterValue('10 kohm', 'Ω')).toBeCloseTo(10000, 9);
    expect(parseParameterValue('2 khz', 'Hz')).toBeCloseTo(2000, 9);
    expect(parseParameterValue('0,55', 'Ah')).toBeCloseTo(0.55, 12);
    expect(Number.isNaN(parseParameterValue('on iki', 'V'))).toBe(true);
  });
});
