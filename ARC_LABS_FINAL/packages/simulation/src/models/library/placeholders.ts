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
  // Mikrodenetleyici kartları (uzun vadeli hedefler)
  { modelId: 'arduino-mega-2560', aliases: ['arduino-mega'], tr: 'Arduino Mega 2560', en: 'Arduino Mega 2560', category: 'microcontroller', domain: 'microcontroller', reason: 'ATmega2560 çevre birimleri ve bacak eşlemesi doğrulanmadı.' },
  { modelId: 'arduino-leonardo', tr: 'Arduino Leonardo', en: 'Arduino Leonardo', category: 'microcontroller', domain: 'microcontroller', reason: 'ATmega32U4 (USB çevre birimi dahil) emülasyonu uygulanmadı.' },
  { modelId: 'arduino-micro', tr: 'Arduino Micro', en: 'Arduino Micro', category: 'microcontroller', domain: 'microcontroller', reason: 'ATmega32U4 emülasyonu uygulanmadı.' },
  { modelId: 'esp32', aliases: ['esp32-devkit', 'esp32-wroom'], tr: 'ESP32', en: 'ESP32', category: 'microcontroller', domain: 'microcontroller', reason: 'Xtensa/RISC-V çekirdek ve Wi-Fi/Bluetooth çevre birimi emülasyonu bu sürümün kapsamı dışındadır.' },
  { modelId: 'esp8266', aliases: ['nodemcu', 'wemos-d1-mini'], tr: 'ESP8266', en: 'ESP8266', category: 'microcontroller', domain: 'microcontroller', reason: 'Xtensa çekirdek emülasyonu uygulanmadı.' },
  { modelId: 'stm32', aliases: ['stm32-blue-pill', 'stm32f103'], tr: 'STM32', en: 'STM32', category: 'microcontroller', domain: 'microcontroller', reason: 'ARM Cortex-M çekirdek ve çevre birimi emülasyonu uygulanmadı.' },
  { modelId: 'raspberry-pi-pico', aliases: ['pico', 'rp2040'], tr: 'Raspberry Pi Pico', en: 'Raspberry Pi Pico', category: 'microcontroller', domain: 'microcontroller', reason: 'RP2040 (çift çekirdekli Cortex-M0+) emülasyonu uygulanmadı.' },
  { modelId: 'raspberry-pi-pico-w', aliases: ['pico-w'], tr: 'Raspberry Pi Pico W', en: 'Raspberry Pi Pico W', category: 'microcontroller', domain: 'microcontroller', reason: 'RP2040 ve kablosuz modül emülasyonu uygulanmadı.' },
  // Karmaşık modüller ve doğrulanmış davranışı henüz kurulmamış parçalar
  { modelId: 'oled-ssd1306', aliases: ['oled', 'oled-128x64'], tr: 'OLED ekran (SSD1306)', en: 'OLED display (SSD1306)', category: 'display', reason: 'I²C/SPI ekran denetleyici modeli uygulanmadı.' },
  { modelId: 'dht11', aliases: ['dht22'], tr: 'DHT11/DHT22', en: 'DHT11/DHT22', category: 'sensor', reason: 'Tek hat sayısal protokol modeli uygulanmadı.' },
  { modelId: 'phototransistor', tr: 'Fototransistör', en: 'Phototransistor', category: 'sensor', reason: 'Işık akımı modeli doğrulanmadı.' },
  { modelId: 'microphone', aliases: ['electret-microphone'], tr: 'Mikrofon', en: 'Microphone', category: 'sensor', reason: 'Akustik giriş modeli uygulanmadı.' },
  { modelId: 'transformer', tr: 'Transformatör', en: 'Transformer', category: 'passive', reason: 'Bağlaşık bobin modeli uygulanmadı.' },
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
