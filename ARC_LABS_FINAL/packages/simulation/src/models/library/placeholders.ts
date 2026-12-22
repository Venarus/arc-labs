/**
 * Henüz uygulanmamış bileşen türleri için kayıt girişleri.
 *
 * Bu girişler SAHTE DAVRANIŞ ÜRETMEZ: bileşen açık devre sayılır ve her
 * kullanımda "Bu bileşen henüz simülasyonu desteklemiyor" tanılaması verilir.
 * Amaç, model kataloğunda hangi türlerin bilinçli olarak kapsam dışında
 * olduğunu açıkça göstermek ve ileride gerçek modelin aynı kimlikle
 * kaydedilebilmesini sağlamaktır (`registerModel(model, { replace: true })`).
 */

import type { ComponentSimulationModel, ModelCapability, ModelDomain } from '../types.ts';

interface Placeholder {
  modelId: string;
  aliases?: string[];
  tr: string;
  en: string;
  category: string;
  domain?: ModelDomain;
  capability?: ModelCapability;
  reason: string;
}

const PLACEHOLDERS: Placeholder[] = [
  // Karmaşık modüller ve doğrulanmış davranışı henüz kurulmamış parçalar
  { modelId: 'oled-ssd1306', aliases: ['oled', 'oled-128x64'], tr: 'OLED ekran (SSD1306)', en: 'OLED display (SSD1306)', category: 'display', reason: 'I²C/SPI ekran denetleyici modeli uygulanmadı.' },
  { modelId: 'dht11', aliases: ['dht22'], tr: 'DHT11/DHT22', en: 'DHT11/DHT22', category: 'sensor', reason: 'Tek hat sayısal protokol modeli uygulanmadı.' },
  { modelId: 'neopixel', aliases: ['ws2812', 'ws2812b'], tr: 'Adreslenebilir LED (WS2812)', en: 'Addressable LED (WS2812)', category: 'output', reason: 'Tek hat zamanlama protokolü modeli uygulanmadı.' },
  // 'l298n' / 'l293d' yer tutucusu kaldırıldı: gerçek modeller src/models/library/drivers.ts içindedir
  // ('l293d' ve takma adları 'l298n', 'l298hn', 'l298p' olan 'l298'). Genel 'motor-driver' takma adı
  // belirli bir parçayı göstermediği için artık kullanılmaz.
  { modelId: 'rtc-ds3231', aliases: ['ds1307'], tr: 'Gerçek zaman saati', en: 'Real-time clock', category: 'digital-ic', reason: 'I²C protokol modeli uygulanmadı.' },
  { modelId: 'eeprom-24c02', aliases: ['at24c02'], tr: 'I²C EEPROM', en: 'I²C EEPROM', category: 'digital-ic', reason: 'I²C protokol modeli uygulanmadı.' },
];

export const PLACEHOLDER_MODELS: ComponentSimulationModel[] = PLACEHOLDERS.map((entry) => {
  const model: ComponentSimulationModel = {
    modelId: entry.modelId,
    displayName: { tr: entry.tr, en: entry.en },
    category: entry.category,
    domain: entry.domain ?? 'none',
    capability: entry.capability ?? 'not-implemented',
    fidelity: 'none',
    pins: [],
    parameters: [],
    limitations: [`Uygulanmadı: ${entry.reason} Bileşen simülasyonda açık devre sayılır ve tanılama ile bildirilir.`],
  };
  if (entry.aliases !== undefined) model.aliases = entry.aliases;
  return model;
});
