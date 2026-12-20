import { describe, expect, it } from 'vitest';
import { ENGINE_COMMAND_TYPES } from '../../src/integration/commands';
import { en } from '../../src/locales/en';
import { DEFAULT_LOCALE, formatMessage, I18n } from '../../src/locales/I18n';
import type { MessageKey } from '../../src/locales/I18n';
import { tr } from '../../src/locales/tr';
import { ENGINE_ERROR_CODES, EngineError, issue } from '../../src/shared/errors';
import { WIRE_COLOR_PALETTE } from '../../src/wires/wireStyle';

const PLACEHOLDER = /\{(\w+)\}/g;

function placeholders(text: string): string[] {
  return Array.from(text.matchAll(PLACEHOLDER), (match) => match[1] as string).sort();
}

describe('localization', () => {
  it('uses Turkish by default', () => {
    const i18n = new I18n();
    expect(DEFAULT_LOCALE).toBe('tr');
    expect(i18n.locale).toBe('tr');
    expect(i18n.availableLocales).toEqual(['tr', 'en']);
    expect(new I18n('xx').locale).toBe('tr');
  });

  it('provides the required Turkish interface labels', () => {
    const i18n = new I18n();
    const expected: Array<[MessageKey, string]> = [
      ['command.addComponent', 'Bileşen Ekle'],
      ['tool.move', 'Taşı'],
      ['tool.rotate', 'Döndür'],
      ['tool.wire', 'Kablo Bağla'],
      ['command.delete', 'Sil'],
      ['tool.select', 'Seç'],
      ['view.top', 'Üst Görünüm'],
      ['view.front', 'Ön Görünüm'],
      ['view.side', 'Yan Görünüm'],
      ['view.perspective', 'Perspektif'],
      ['view.isometric', 'İzometrik'],
      ['camera.reset', 'Kamerayı Sıfırla'],
      ['camera.focusSelection', 'Seçilene Odaklan'],
      ['pin.connectionPoint', 'Bağlantı Noktası'],
      ['wire.color', 'Kablo Rengi'],
      ['command.cancelConnection', 'Bağlantıyı İptal Et'],
      ['quality.low', 'Düşük'],
      ['quality.medium', 'Orta'],
      ['quality.high', 'Yüksek'],
    ];
    for (const [key, text] of expected) {
      expect(i18n.t(key)).toBe(text);
    }
  });

  it('keeps every language complete and consistent with the Turkish reference', () => {
    const turkishKeys = Object.keys(tr).sort();
    expect(Object.keys(en).sort()).toEqual(turkishKeys);
    for (const key of turkishKeys as MessageKey[]) {
      expect(tr[key].trim().length, key).toBeGreaterThan(0);
      expect(en[key].trim().length, key).toBeGreaterThan(0);
      // Both languages must use the same placeholders.
      expect(placeholders(en[key]), key).toEqual(placeholders(tr[key]));
    }
  });

  it('has a readable message for every error code, command action and wire colour', () => {
    const i18n = new I18n();
    for (const code of ENGINE_ERROR_CODES) {
      const text = i18n.t(`error.${code}`);
      expect(text, code).not.toBe(`error.${code}`);
      expect(text.length, code).toBeGreaterThan(10);
    }
    for (const option of WIRE_COLOR_PALETTE) {
      expect(i18n.has(`wireColor.${option.id}`)).toBe(true);
      expect(option.color).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(ENGINE_COMMAND_TYPES).toHaveLength(11);
    expect(i18n.has('action.addWire')).toBe(true);
    expect(i18n.has('no.such.key')).toBe(false);
  });

  it('substitutes parameters and leaves unknown placeholders visible', () => {
    expect(formatMessage('{a} + {b} = {c}', { a: 1, b: 2 })).toBe('1 + 2 = {c}');
    const i18n = new I18n();
    expect(i18n.t('error.CONNECTION_OCCUPIED', { componentId: 'BB1', pinId: 'A10' })).toBe(
      'Bu bağlantı noktası dolu: BB1 · A10.',
    );
    expect(i18n.errorMessage(new EngineError('PIN_NOT_FOUND', { componentId: 'R1', pinId: '9' }))).toBe(
      'Bağlantı noktası bulunamadı: R1 · 9.',
    );
    expect(i18n.issueMessage(issue('ASSET_EMPTY', { uri: 'a.glb' }))).toBe('3B modelde çizilecek geometri yok: a.glb.');
  });

  it('switches language and notifies listeners', () => {
    const i18n = new I18n();
    const seen: string[] = [];
    const unsubscribe = i18n.subscribe((locale) => seen.push(locale));
    expect(i18n.setLocale('en')).toBe(true);
    expect(i18n.t('tool.wire')).toBe('Connect Wire');
    expect(i18n.setLocale('en')).toBe(true);
    expect(i18n.setLocale('klingon')).toBe(false);
    expect(i18n.locale).toBe('en');
    unsubscribe();
    i18n.setLocale('tr');
    expect(seen).toEqual(['en']);
  });

  it('can be extended with further languages that fall back to Turkish', () => {
    const i18n = new I18n();
    i18n.registerLocale('de', { 'tool.select': 'Auswählen', 'tool.wire': 'Kabel verbinden' });
    expect(i18n.availableLocales).toContain('de');
    expect(i18n.setLocale('de')).toBe(true);
    expect(i18n.t('tool.select')).toBe('Auswählen');
    // Not translated yet: falls back to the Turkish reference text.
    expect(i18n.t('tool.move')).toBe('Taşı');
    // Individual messages of an existing language can be overridden.
    i18n.registerLocale('tr', { 'tool.move': 'Taşı (özel)' });
    expect(i18n.t('tool.move')).toBe('Taşı (özel)');
  });
});
