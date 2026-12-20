/**
 * User-visible strings of the component library. Turkish is the default locale; English is the
 * fallback for integrators. Component names and descriptions live in the catalog itself.
 */
import type { Locale, LocalizedText } from '../shared/types.js';

export const DEFAULT_LOCALE: Locale = 'tr';

export type MessageKey =
  | 'error.catalogNotLoaded'
  | 'error.componentNotFound'
  | 'error.invalidPath'
  | 'error.invalidCatalog'
  | 'error.invalidDefinition'
  | 'error.duplicateId'
  | 'error.loadFailed'
  | 'error.missingAsset'
  | 'error.unknownPin'
  | 'error.unsupportedSchema'
  | 'capability.visualModel'
  | 'capability.physicalMetadata'
  | 'capability.electricalPins'
  | 'capability.simulationModel'
  | 'capability.schematicSymbol'
  | 'capability.pcbFootprint';

const MESSAGES: Record<MessageKey, LocalizedText> = {
  'error.catalogNotLoaded': {
    tr: 'Bileşen kataloğu henüz yüklenmedi. Önce load() çağrılmalıdır.',
    en: 'The component catalog has not been loaded yet. Call load() first.',
  },
  'error.componentNotFound': {
    tr: 'Bileşen bulunamadı: {id}',
    en: 'Component not found: {id}',
  },
  'error.invalidPath': {
    tr: 'Geçersiz veya güvensiz varlık yolu: {path}',
    en: 'Invalid or unsafe asset path: {path}',
  },
  'error.invalidCatalog': {
    tr: 'Katalog dosyası geçersiz: {detail}',
    en: 'The catalog file is invalid: {detail}',
  },
  'error.invalidDefinition': {
    tr: 'Bileşen tanımı geçersiz ({id}): {detail}',
    en: 'Invalid component definition ({id}): {detail}',
  },
  'error.duplicateId': {
    tr: 'Aynı kimliğe sahip bileşen zaten kayıtlı: {id}',
    en: 'A component with the same identifier is already registered: {id}',
  },
  'error.loadFailed': {
    tr: 'Dosya yüklenemedi: {path} ({detail})',
    en: 'Failed to load file: {path} ({detail})',
  },
  'error.missingAsset': {
    tr: 'Bileşenin {kind} varlığı bulunmuyor: {id}',
    en: 'The component has no {kind} asset: {id}',
  },
  'error.unknownPin': {
    tr: '{id} bileşeninde böyle bir pin veya bağlantı noktası yok: {pin}',
    en: 'Component {id} has no such pin or connection point: {pin}',
  },
  'error.unsupportedSchema': {
    tr: 'Desteklenmeyen şema sürümü: {version} (beklenen 1.x)',
    en: 'Unsupported schema version: {version} (expected 1.x)',
  },
  'capability.visualModel': { tr: '3B görsel model', en: '3D visual model' },
  'capability.physicalMetadata': { tr: 'Fiziksel ölçü doğrulaması', en: 'Physical metadata validation' },
  'capability.electricalPins': { tr: 'Elektriksel pin doğrulaması', en: 'Electrical pin validation' },
  'capability.simulationModel': { tr: 'Benzetim modeli', en: 'Simulation model' },
  'capability.schematicSymbol': { tr: 'Şematik sembol', en: 'Schematic symbol' },
  'capability.pcbFootprint': { tr: 'PCB ayak izi', en: 'PCB footprint' },
};

/** Turkish labels for status values that appear in capability and validation fields. */
export const STATUS_LABELS: Record<string, LocalizedText> = {
  available: { tr: 'Mevcut', en: 'Available' },
  missing: { tr: 'Yok', en: 'Missing' },
  validated: { tr: 'Doğrulandı', en: 'Validated' },
  unvalidated: { tr: 'Doğrulanmadı', en: 'Not validated' },
  failed: { tr: 'Başarısız', en: 'Failed' },
  generated: { tr: 'Üretildi', en: 'Generated' },
  'structure-validated': { tr: 'Yapısal olarak doğrulandı (belge doğrulaması bekliyor)', en: 'Structure validated (document check pending)' },
  'requires-validation': { tr: 'Doğrulama gerekli', en: 'Requires validation' },
  'reference-only': { tr: 'Yalnızca referans (model bu pakette değil)', en: 'Reference only (model not in this package)' },
  'not-applicable': { tr: 'Uygulanamaz', en: 'Not applicable' },
  'not-available': { tr: 'Mevcut değil', en: 'Not available' },
};

export const PIN_TYPE_LABELS: Record<string, LocalizedText> = {
  passive: { tr: 'Pasif', en: 'Passive' },
  input: { tr: 'Giriş', en: 'Input' },
  output: { tr: 'Çıkış', en: 'Output' },
  bidirectional: { tr: 'Çift yönlü', en: 'Bidirectional' },
  'power-in': { tr: 'Güç girişi', en: 'Power input' },
  'power-out': { tr: 'Güç çıkışı', en: 'Power output' },
  ground: { tr: 'Toprak', en: 'Ground' },
  'open-collector': { tr: 'Açık kolektör', en: 'Open collector' },
  'open-drain': { tr: 'Açık akaç', en: 'Open drain' },
  'open-emitter': { tr: 'Açık emiter', en: 'Open emitter' },
  'tri-state': { tr: 'Üç durumlu', en: 'Tri-state' },
  'analog-in': { tr: 'Analog giriş', en: 'Analog input' },
  'analog-out': { tr: 'Analog çıkış', en: 'Analog output' },
  'no-connect': { tr: 'Bağlantısız', en: 'No connect' },
};

export const MOUNTING_LABELS: Record<string, LocalizedText> = {
  tht: { tr: 'Delikten geçen (THT)', en: 'Through-hole (THT)' },
  smd: { tr: 'Yüzey montaj (SMD)', en: 'Surface mount (SMD)' },
  module: { tr: 'Modül', en: 'Module' },
  board: { tr: 'Geliştirme kartı', en: 'Development board' },
  panel: { tr: 'Panel montaj', en: 'Panel mount' },
  free: { tr: 'Serbest', en: 'Free standing' },
  base: { tr: 'Taban (breadboard)', en: 'Base (breadboard)' },
};

/** Pick the requested locale with Turkish as the guaranteed fallback. */
export function localize(text: LocalizedText | undefined | null, locale: Locale = DEFAULT_LOCALE): string {
  if (!text) {
    return '';
  }
  return (locale === 'en' ? text.en : text.tr) ?? text.tr;
}

export function formatMessage(
  key: MessageKey,
  values: Record<string, string | number> = {},
  locale: Locale = DEFAULT_LOCALE,
): string {
  let message = localize(MESSAGES[key], locale);
  for (const [name, value] of Object.entries(values)) {
    message = message.split(`{${name}}`).join(String(value));
  }
  return message;
}

export function statusLabel(status: string, locale: Locale = DEFAULT_LOCALE): string {
  const entry = STATUS_LABELS[status];
  return entry ? localize(entry, locale) : status;
}
