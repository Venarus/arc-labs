import { describe, expect, it } from 'vitest';
import { interpolate, listMessageKeys } from '../../src/core/i18n/i18n';
import { createId, isValidId } from '../../src/core/ids';
import { compareSemVer, isContractCompatible, parseSemVer } from '../../src/core/semver';
import { createStore, shallowEqual } from '../../src/core/store/createStore';
import { formatBytes, formatNumber, formatSI, parseNumber, parseSI } from '../../src/core/units/si';
import { VALIDATION_CODES } from '../../src/core/validation/projectValidator';
import { catalogs, createI18n, DEFAULT_LANGUAGE, LANGUAGES } from '../../src/locales';
import { en } from '../../src/locales/en';
import { tr } from '../../src/locales/tr';
import { COMPONENT_CATEGORY_IDS, PIN_ELECTRICAL_TYPES } from '@notreda/shared';
import { MODULE_IDS } from '@notreda/shared';
import { APP_ERROR_CODES } from '../../src/shared/result';

describe('SI units', () => {
  it('formats base-SI values with engineering prefixes in the Turkish locale', () => {
    expect(formatSI(4700, 'Ω')).toBe('4,7 kΩ');
    expect(formatSI(330, 'Ω')).toBe('330 Ω');
    expect(formatSI(1e-7, 'F')).toBe('100 nF');
    expect(formatSI(2.2e-6, 'F')).toBe('2,2 µF');
    expect(formatSI(0.02, 'A')).toBe('20 mA');
    expect(formatSI(1e6, 'Hz')).toBe('1 MHz');
    expect(formatSI(0, 'V')).toBe('0 V');
    expect(formatSI(-12, 'V')).toBe('-12 V');
    expect(formatSI(300.15, 'K')).toBe('300,2 K');
    expect(formatSI(4700, 'Ω', { locale: 'en-US' })).toBe('4.7 kΩ');
    expect(formatSI(Number.NaN, 'V')).toBe('—');
  });

  it('parses engineering notation into base units', () => {
    expect(parseSI('4k7')).toBeCloseTo(4700);
    expect(parseSI('4,7 kΩ', 'Ω')).toBeCloseTo(4700);
    expect(parseSI('4.7k')).toBeCloseTo(4700);
    expect(parseSI('330')).toBe(330);
    expect(parseSI('330 ohm', 'Ω')).toBe(330);
    expect(parseSI('100n', 'F')).toBeCloseTo(1e-7, 12);
    expect(parseSI('100 nF', 'F')).toBeCloseTo(1e-7, 12);
    expect(parseSI('2u2', 'F')).toBeCloseTo(2.2e-6, 12);
    expect(parseSI('1M', 'Ω')).toBe(1e6);
    expect(parseSI('20m', 'A')).toBeCloseTo(0.02);
    expect(parseSI('1e-6')).toBeCloseTo(1e-6, 12);
    expect(parseSI('4R7', 'Ω')).toBeCloseTo(4.7);
    expect(parseSI('300 K', 'K')).toBe(300);
    expect(parseSI('-5 V', 'V')).toBe(-5);
  });

  it('rejects malformed input instead of guessing', () => {
    for (const input of ['', 'abc', '4.7.1k', '4,7k7', 'k', '--5', '5 parsec']) expect(parseSI(input), input).toBeNull();
    expect(parseNumber('12,5')).toBe(12.5);
    expect(parseNumber('1e3')).toBe(1000);
    expect(parseNumber('12abc')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });

  it('round-trips representative values', () => {
    for (const [value, unit] of [[4700, 'Ω'], [1e-7, 'F'], [0.02, 'A'], [3.3, 'V'], [16e6, 'Hz']] as const) {
      expect(parseSI(formatSI(value, unit), unit)).toBeCloseTo(value, 10);
    }
  });

  it('formats plain numbers and byte counts', () => {
    expect(formatNumber(2.54)).toBe('2,54');
    expect(formatNumber(1234.5678, 'en-US')).toBe('1234.568');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1,5 KB');
    expect(formatBytes(187 * 1024 * 1024)).toBe('187 MB');
    expect(formatBytes(-1)).toBe('—');
  });
});

describe('localization', () => {
  it('uses Turkish as the default language', () => {
    expect(DEFAULT_LANGUAGE).toBe('tr');
    const i18n = createI18n();
    expect(i18n.getLanguage()).toBe('tr');
    expect(i18n.t('welcome.newProject')).toBe('Yeni Proje');
    expect(i18n.t('toolbar.start')).toBe('Çalıştır');
  });

  // The specification says "Başlat"; since 0.14.0 the button carries the word the whole application uses for it, "Çalıştır".
  it('contains the labels required by the product specification', () => {
    const required: Record<string, string[]> = {
      welcome: ['Yeni Proje', 'Proje Aç', 'Son Projeler', 'Örnek Devreler', 'Ayarlar', 'Yardım'],
      menu: ['Dosya', 'Düzenle', 'Görünüm', 'Araçlar', 'Yardım'],
      workspaces: ['3D Tasarım', 'Şematik', 'Simülasyon', 'PCB Tasarımı', '3D PCB'],
      toolbar: ['Kaydet', 'Geri Al', 'Yinele', 'Çalıştır', 'Duraklat', 'Durdur'],
      diagnostics: ['Mesajlar', 'Hatalar', 'Uyarılar', 'Simülasyon Sonuçları'],
      categories: [
        'Temel Bileşenler', 'Dirençler', 'Kondansatörler', 'Diyotlar', 'Transistörler', 'Entegre Devreler', 'Mikrodenetleyiciler',
        'Sensörler', 'Motorlar', 'Ekranlar', 'Güç Kaynakları', 'Breadboard', 'Kablolar', 'Ölçüm Cihazları',
      ],
    };
    for (const [section, labels] of Object.entries(required)) {
      const values = Object.values((tr as unknown as Record<string, Record<string, string>>)[section] ?? {});
      for (const label of labels) expect(values, `${section}: ${label}`).toContain(label);
    }
    expect(Object.keys(tr.categories)).toEqual([...COMPONENT_CATEGORY_IDS]);
  });

  it('keeps every catalog in sync with the Turkish catalog', () => {
    const reference = listMessageKeys(tr).sort();
    expect(reference.length).toBeGreaterThan(400);
    for (const language of LANGUAGES) expect(listMessageKeys(catalogs[language]).sort()).toEqual(reference);
    for (const key of reference) {
      const source = createI18n('tr').tx(key);
      const target = createI18n('en').tx(key);
      const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').sort();
      expect(placeholders(target), key).toEqual(placeholders(source));
      expect(target.trim().length, key).toBeGreaterThan(0);
    }
    expect(en.menu.file).toBe('File');
  });

  it('has a message for every error code, validation code, module and pin type', () => {
    const i18n = createI18n();
    for (const code of APP_ERROR_CODES) expect(i18n.has(`errors.${code}`), code).toBe(true);
    for (const code of VALIDATION_CODES) expect(i18n.has(`validation.${code}`), code).toBe(true);
    for (const id of MODULE_IDS) {
      expect(i18n.has(`modules.${id}`), id).toBe(true);
      expect(i18n.has(`modules.scope.${id}`), id).toBe(true);
    }
    for (const type of PIN_ELECTRICAL_TYPES) expect(i18n.has(`pinTypes.${type}`), type).toBe(true);
  });

  it('interpolates parameters, switches language and falls back gracefully', () => {
    const i18n = createI18n();
    expect(i18n.t('status.modules', { active: 1, total: 4 })).toBe('Modüller 1/4');
    expect(interpolate('{a} {missing}', { a: 'x' })).toBe('x {missing}');
    expect(i18n.tx('does.not.exist')).toBe('does.not.exist');
    expect(i18n.tx('does.not.exist', undefined, 'yedek')).toBe('yedek');
    let notified = 0;
    const unsubscribe = i18n.subscribe(() => {
      notified += 1;
    });
    i18n.setLanguage('en');
    i18n.setLanguage('en');
    expect(notified).toBe(1);
    expect(i18n.t('welcome.newProject')).toBe('New Project');
    unsubscribe();
  });
});

describe('small utilities', () => {
  it('creates unique, schema-valid identifiers', () => {
    const ids = new Set(Array.from({ length: 500 }, () => createId('cmp')));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(isValidId(id)).toBe(true);
    for (const bad of ['', '.hidden', 'a b', 'a/b', '../x', 'x'.repeat(129), 5, null]) expect(isValidId(bad), String(bad)).toBe(false);
  });

  it('compares semantic versions and contract compatibility', () => {
    expect(parseSemVer('1.2.3-beta+5')).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(parseSemVer('1.2')).toBeNull();
    expect(compareSemVer(parseSemVer('1.2.3')!, parseSemVer('1.10.0')!)).toBeLessThan(0);
    expect(isContractCompatible('1.0.0', '1.0.0')).toBe(true);
    expect(isContractCompatible('1.0.5', '1.2.0')).toBe(true);
    expect(isContractCompatible('1.3.0', '1.2.0')).toBe(false);
    expect(isContractCompatible('2.0.0', '1.0.0')).toBe(false);
    expect(isContractCompatible('x', '1.0.0')).toBe(false);
  });

  it('notifies store subscribers only for real changes', () => {
    const store = createStore({ count: 0, label: 'a' });
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });
    store.setState({ count: 0 });
    store.setState((state) => ({ count: state.count + 1 }));
    store.setState({ label: 'a' });
    expect(calls).toBe(1);
    expect(store.getState()).toEqual({ count: 1, label: 'a' });
    unsubscribe();
    store.setState({ count: 5 });
    expect(calls).toBe(1);
    expect(shallowEqual([1, 2], [1, 2])).toBe(true);
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallowEqual([1], { 0: 1 })).toBe(false);
  });
});
