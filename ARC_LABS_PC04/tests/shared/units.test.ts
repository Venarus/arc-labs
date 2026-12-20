import { describe, expect, it } from 'vitest';
import { thermalVoltage } from '../../src/shared/constants.ts';
import { OptionError, resolveLimits, resolveNumericalOptions } from '../../src/shared/options.ts';
import { formatEngineering, formatPercent, parseEngineeringValue, parseSpiceNumber } from '../../src/shared/units.ts';

describe('mühendislik birimleri: ayrıştırma', () => {
  it.each([
    ['4700', 4700],
    ['4.7k', 4700],
    ['4,7k', 4700],
    ['4k7', 4700],
    ['2M2', 2.2e6],
    ['4R7', 4.7],
    ['220R', 220],
    ['100n', 100e-9],
    ['100nF', 100e-9],
    ['10u', 10e-6],
    ['10uF', 10e-6],
    ['10uf', 10e-6],
    ['10µF', 10e-6],
    ['22p', 22e-12],
    ['1e-6', 1e-6],
    ['1.5E3', 1500],
    ['5V', 5],
    ['50Hz', 50],
    ['10mH', 0.01],
    ['1F', 1],
    ['100f', 100e-15],
    ['1meg', 1e6],
    ['10 kΩ', 10_000],
    ['3.3 V', 3.3],
    ['-12', -12],
    ['.5', 0.5],
    ['2.2M', 2.2e6],
    ['47m', 0.047],
  ])('%s → %s', (text, expected) => {
    const value = parseEngineeringValue(text);
    expect(Math.abs(value - expected)).toBeLessThanOrEqual(Math.abs(expected) * 1e-12);
  });

  it('ayrıştırılamayan girdide NaN döner, tahmin yürütmez', () => {
    for (const text of ['', 'abc', '4.7kk', '1..2', 'k', '--5', '4,7,2k']) {
      expect(Number.isNaN(parseEngineeringValue(text))).toBe(true);
    }
  });

  it('SPICE sayı sözdizimi (harf duyarsız, M = mili, MEG = mega)', () => {
    expect(parseSpiceNumber('1k')).toBe(1000);
    expect(parseSpiceNumber('1K')).toBe(1000);
    expect(parseSpiceNumber('1m')).toBeCloseTo(1e-3, 18);
    expect(parseSpiceNumber('1M')).toBeCloseTo(1e-3, 18);
    expect(parseSpiceNumber('1MEG')).toBe(1e6);
    expect(parseSpiceNumber('2.5meg')).toBe(2.5e6);
    expect(parseSpiceNumber('10uF')).toBeCloseTo(10e-6, 18);
    expect(parseSpiceNumber('5v')).toBe(5);
    expect(parseSpiceNumber('1e3')).toBe(1000);
    expect(parseSpiceNumber('100n')).toBeCloseTo(100e-9, 20);
    expect(parseSpiceNumber('1mil')).toBeCloseTo(25.4e-6, 18);
    expect(Number.isNaN(parseSpiceNumber('abc'))).toBe(true);
    expect(parseEngineeringValue('1M', 'spice')).toBeCloseTo(1e-3, 18);
  });
});

describe('mühendislik birimleri: Türkçe biçimlendirme', () => {
  it('önek seçer ve ondalık virgül kullanır', () => {
    expect(formatEngineering(0.0047, 'A')).toBe('4,7 mA');
    expect(formatEngineering(4700, 'Ω')).toBe('4,7 kΩ');
    expect(formatEngineering(1e-7, 'F')).toBe('100 nF');
    expect(formatEngineering(2.2e6, 'Ω')).toBe('2,2 MΩ');
    expect(formatEngineering(5, 'V')).toBe('5 V');
    expect(formatEngineering(-3.3, 'V')).toBe('-3,3 V');
    expect(formatEngineering(0, 'V')).toBe('0 V');
    expect(formatEngineering(1000, 'Hz')).toBe('1 kHz');
    expect(formatEngineering(999.9, 'Hz', { digits: 4 })).toBe('999,9 Hz');
    expect(formatEngineering(1.23456789, 'V', { digits: 6 })).toBe('1,23457 V');
    expect(formatEngineering(4.7e-6, 'F', { locale: 'en' })).toBe('4.7 µF');
  });

  it('özel değerleri açıkça yazar', () => {
    expect(formatEngineering(Number.NaN, 'V')).toBe('— V');
    expect(formatEngineering(Number.POSITIVE_INFINITY, 'Ω')).toBe('∞ Ω');
    expect(formatEngineering(Number.NEGATIVE_INFINITY, 'V')).toBe('-∞ V');
    expect(formatPercent(0.125)).toBe('%12,5');
    expect(formatPercent(0.632, 3, 'en')).toBe('63.2%');
  });

  it('biçimlendirme iç değeri değiştirmez (gidiş-dönüş duyarlığı)', () => {
    const value = 4.7e3 * (1 + 1e-12);
    formatEngineering(value, 'Ω');
    expect(value).toBe(4.7e3 * (1 + 1e-12));
  });
});

describe('sabitler ve seçenek doğrulama', () => {
  it('ısıl gerilim kT/q', () => {
    // 300 K'de 25.852 mV (CODATA 2018 tam sabitleri)
    expect(thermalVoltage(26.85)).toBeCloseTo(0.025852, 6);
    expect(thermalVoltage(25)).toBeCloseTo(0.0256926, 6);
  });

  it('geçersiz sayısal seçenekleri reddeder', () => {
    expect(() => resolveNumericalOptions({ reltol: 0 })).toThrow(OptionError);
    expect(() => resolveNumericalOptions({ reltol: 2 })).toThrow(OptionError);
    expect(() => resolveNumericalOptions({ gmin: -1 })).toThrow(OptionError);
    expect(() => resolveNumericalOptions({ maxDcIterations: 0 })).toThrow(OptionError);
    expect(() => resolveNumericalOptions({ maxDcIterations: 2.5 })).toThrow(OptionError);
    expect(() => resolveNumericalOptions({ temperatureC: -300 })).toThrow(OptionError);
    expect(() => resolveNumericalOptions({ solver: 'gpu' as never })).toThrow(OptionError);
    expect(() => resolveNumericalOptions({ vntol: Number.NaN })).toThrow(OptionError);
    expect(() => resolveLimits({ maxTimeSteps: 0 })).toThrow(OptionError);
    expect(resolveNumericalOptions({ reltol: 1e-4 }).reltol).toBe(1e-4);
    expect(resolveNumericalOptions().solver).toBe('auto');
  });
});
