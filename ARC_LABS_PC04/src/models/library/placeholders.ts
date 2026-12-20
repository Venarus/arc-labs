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
  { modelId: 'servo-motor', aliases: ['servo', 'sg90'], tr: 'Servo motor', en: 'Servo motor', category: 'output', reason: 'Darbe genişliği çözme ve konum denetimi modeli doğrulanmadı.' },
  { modelId: 'stepper-motor', aliases: ['28byj-48', 'nema17'], tr: 'Adım motoru', en: 'Stepper motor', category: 'output', reason: 'Çok fazlı elektromekanik model uygulanmadı.' },
  { modelId: 'lcd-1602', aliases: ['lcd-16x2', 'hd44780'], tr: 'LCD 16×2', en: 'LCD 16×2', category: 'display', reason: 'HD44780 denetleyici protokol modeli uygulanmadı.' },
  { modelId: 'oled-ssd1306', aliases: ['oled', 'oled-128x64'], tr: 'OLED ekran (SSD1306)', en: 'OLED display (SSD1306)', category: 'display', reason: 'I²C/SPI ekran denetleyici modeli uygulanmadı.' },
  { modelId: 'ultrasonic-hc-sr04', aliases: ['hc-sr04'], tr: 'Ultrasonik mesafe sensörü', en: 'Ultrasonic distance sensor', category: 'sensor', reason: 'Tetik/yankı zamanlama modeli (mesafe girişiyle) uygulanmadı.' },
  { modelId: 'dht11', aliases: ['dht22'], tr: 'DHT11/DHT22', en: 'DHT11/DHT22', category: 'sensor', reason: 'Tek hat sayısal protokol modeli uygulanmadı.' },
  { modelId: 'pir-sensor', aliases: ['hc-sr501'], tr: 'PIR hareket sensörü', en: 'PIR motion sensor', category: 'sensor', reason: 'Davranış modeli doğrulanmadı.' },
  { modelId: 'hall-sensor', aliases: ['a3144'], tr: 'Hall etkisi sensörü', en: 'Hall-effect sensor', category: 'sensor', reason: 'Manyetik alan girişli model uygulanmadı.' },
  { modelId: 'ir-receiver', aliases: ['tsop38238', 'vs1838b'], tr: 'Kızılötesi alıcı', en: 'Infrared receiver', category: 'sensor', reason: 'Kip çözücü davranış modeli uygulanmadı.' },
  { modelId: 'phototransistor', tr: 'Fototransistör', en: 'Phototransistor', category: 'sensor', reason: 'Işık akımı modeli doğrulanmadı.' },
  { modelId: 'microphone', aliases: ['electret-microphone'], tr: 'Mikrofon', en: 'Microphone', category: 'sensor', reason: 'Akustik giriş modeli uygulanmadı.' },
  { modelId: 'speaker', tr: 'Hoparlör', en: 'Speaker', category: 'output', reason: 'Elektroakustik model uygulanmadı.' },
  { modelId: 'buzzer-passive', aliases: ['passive-buzzer', 'piezo'], tr: 'Buzzer (pasif)', en: 'Buzzer (passive)', category: 'output', reason: 'Piezo eşdeğer devre modeli doğrulanmadı.' },
  { modelId: 'voltage-regulator-7805', aliases: ['lm7805', '7805', 'l7805'], tr: '7805 gerilim düzenleyici', en: '7805 voltage regulator', category: 'analog-ic', reason: 'Düşüm gerilimi ve akım sınırı modeli doğrulanmadı.' },
  { modelId: 'lm317', tr: 'LM317 ayarlı düzenleyici', en: 'LM317 adjustable regulator', category: 'analog-ic', reason: 'Düzenleyici modeli uygulanmadı.' },
  { modelId: 'ams1117', aliases: ['ams1117-3.3'], tr: 'AMS1117 LDO', en: 'AMS1117 LDO', category: 'analog-ic', reason: 'Düzenleyici modeli uygulanmadı.' },
  { modelId: 'optocoupler', aliases: ['pc817', '4n35'], tr: 'Optokuplör', en: 'Optocoupler', category: 'semiconductor', reason: 'Akım aktarım oranı modeli doğrulanmadı.' },
  { modelId: 'triac', aliases: ['bt136'], tr: 'Triyak', en: 'TRIAC', category: 'semiconductor', reason: 'Tutma/kilitlenme modeli uygulanmadı.' },
  { modelId: 'scr', aliases: ['thyristor'], tr: 'Tristör (SCR)', en: 'SCR', category: 'semiconductor', reason: 'Tutma/kilitlenme modeli uygulanmadı.' },
  { modelId: 'crystal', aliases: ['crystal-16mhz', 'quartz-crystal'], tr: 'Kristal', en: 'Crystal', category: 'passive', reason: 'Yüksek Q rezonatör eşdeğer devresi (ve gereken çok küçük zaman adımı) doğrulanmadı.' },
  { modelId: 'transformer', tr: 'Transformatör', en: 'Transformer', category: 'passive', reason: 'Bağlaşık bobin modeli uygulanmadı.' },
  { modelId: 'fuse', tr: 'Sigorta', en: 'Fuse', category: 'passive', reason: 'I²t erime modeli uygulanmadı.' },
  { modelId: 'neopixel', aliases: ['ws2812', 'ws2812b'], tr: 'Adreslenebilir LED (WS2812)', en: 'Addressable LED (WS2812)', category: 'output', reason: 'Tek hat zamanlama protokolü modeli uygulanmadı.' },
  { modelId: 'l298n', aliases: ['l293d', 'motor-driver'], tr: 'Motor sürücü (L298N/L293D)', en: 'Motor driver (L298N/L293D)', category: 'analog-ic', reason: 'H köprüsü modeli doğrulanmadı.' },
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
