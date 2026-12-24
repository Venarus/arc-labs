/**
 * Programın gerçek kartta kaplayacağı yerin tahmini.
 *
 * Değişkenlerin boyu derleyicinin tür boylarından kesin olarak bilinir. Program belleği tahmindir: burada
 * makine kodu üretilmez, kullanılan çekirdek işlevlerinin ve kitaplıkların Arduino IDE'de (avr-gcc -Os)
 * yaklaşık kapladığı yer ile kullanıcı kodunun komut sayısı toplanır. Sapma çoğu programda dörtte biri aşmaz.
 */

import { compileSketch } from './compile.ts';
import type { SketchTarget } from './compile.ts';
import type { BoardProfile } from './profiles.ts';

export interface MemoryUse {
  readonly used: number;
  readonly limit: number;
}

export interface SketchMemory {
  /** Program belleği (tahmin). */
  readonly flash: MemoryUse;
  /** Genel değişkenler, metinler ve kitaplıkların tamponları. */
  readonly ram: MemoryUse;
  /** RAM'de duran metinlerin baytı: F("…") ile yazılsa boşalırdı. */
  readonly texts: number;
}

/** Program belleği (önyükleyici düşülmüş) ve SRAM, bayt. */
const LIMITS: readonly (readonly [RegExp, flash: number, ram: number])[] = [
  [/mega-2560/, 253952, 8192],
  [/leonardo|pro-micro|arduino-micro|atmega32u4/, 28672, 2560],
  [/nano-every/, 48640, 6144],
  [/arduino-nano-33|samd21/, 262144, 32768],
  [/arduino-due/, 524288, 98304],
  [/pro-mini|arduino-nano/, 30720, 2048],
  [/arduino-uno|atmega328/, 32256, 2048],
  [/rp2040|pico/, 2093056, 262144],
  [/esp32/, 1310720, 327680],
  [/esp8266|esp-12f/, 1044464, 81920],
  [/blue-pill/, 65536, 20480],
  [/stm32f4|black-pill|nucleo/, 524288, 98304],
  [/stm32f030/, 16384, 4096],
  [/atmega8$/, 7680, 1024],
  [/atmega1284/, 130048, 16384],
  [/atmega32$/, 32256, 2048],
  [/attiny85/, 8192, 512],
  [/attiny84/, 8192, 512],
  [/attiny13/, 1024, 64],
  [/attiny2313/, 2048, 128],
];

interface Cost {
  readonly when: RegExp;
  readonly flash: number;
  readonly ram: number;
}

/** AVR'de çekirdek işlevlerinin yaklaşık yükü; ilk kullanımda bir kez eklenir. */
const COSTS: readonly Cost[] = [
  { when: /\b(?:pinMode|digitalWrite|digitalRead)\s*\(/, flash: 330, ram: 0 },
  { when: /\bdelay\s*\(/, flash: 110, ram: 0 },
  { when: /\banalogRead\s*\(/, flash: 100, ram: 0 },
  { when: /\banalogWrite\s*\(/, flash: 320, ram: 0 },
  { when: /\b(?:tone|noTone)\s*\(/, flash: 900, ram: 12 },
  { when: /\battachInterrupt\s*\(/, flash: 250, ram: 4 },
  { when: /\bpulseIn\s*\(/, flash: 220, ram: 0 },
  { when: /\bSerial\d?\s*\./, flash: 1040, ram: 175 },
  { when: /\b(?:float|double)\b|\d\.\d/, flash: 1100, ram: 0 },
  { when: /\bString\b/, flash: 1500, ram: 10 },
  { when: /\brandom\s*\(/, flash: 500, ram: 4 },
  { when: /#include\s*[<"]Wire\.h|LiquidCrystal_I2C|SSD1306|SH110X|RTClib|MPU6050/, flash: 1900, ram: 210 },
  { when: /#include\s*[<"]Servo\.h/, flash: 900, ram: 41 },
  { when: /#include\s*[<"]LiquidCrystal\.h/, flash: 900, ram: 28 },
  { when: /LiquidCrystal_I2C/, flash: 1200, ram: 34 },
  { when: /Adafruit_SSD1306|Adafruit_SH110X/, flash: 10500, ram: 1100 },
  { when: /Adafruit_(?:ILI9341|ST77\d\d)/, flash: 11000, ram: 90 },
  { when: /#include\s*[<"]DHT\w*\.h/, flash: 1700, ram: 30 },
  { when: /#include\s*[<"]SPI\.h/, flash: 250, ram: 2 },
  { when: /#include\s*[<"]SD\.h/, flash: 9500, ram: 830 },
  { when: /#include\s*[<"]IRremote/, flash: 5200, ram: 300 },
  { when: /#include\s*[<"](?:Adafruit_NeoPixel|FastLED)/, flash: 1900, ram: 40 },
  { when: /#include\s*[<"](?:RTClib|MPU6050_light|OneWire|DallasTemperature|Keypad|Stepper|EEPROM|Encoder|ezButton|Bounce2)/, flash: 1100, ram: 40 },
];

/** Boş programın yükü ve büyük kartların çekirdeği. */
const BASE: Readonly<Record<string, readonly [flash: number, ram: number]>> = {
  AVR: [444, 9],
  ESP32: [240000, 21000],
  'ESP32-C3': [230000, 14000],
  ESP8266: [262000, 28000],
  RP2040: [50000, 9000],
  STM32: [10500, 900],
  SAMD21: [11000, 2900],
  SAM3X: [10500, 2100],
};

/** Yorumlayıcının bir komut gözüne düşen makine kodu (bayt). */
const BYTES_PER_WORD = 2.4;

/** RAM'e kopyalanan metin sabitleri: F("…"), PSTR("…") ve PROGMEM bildirimleri dışında kalanlar. */
function textBytes(source: string): number {
  const plain = source
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
    .replace(/^[ \t]*#include[^\n]*$/gm, '')
    .replace(/\b(?:F|PSTR)\s*\(\s*"(?:\\.|[^"\\])*"\s*\)/g, '')
    .replace(/[^;]*\bPROGMEM\b[^;]*;/g, '');
  const texts = new Set([...plain.matchAll(/"((?:\\.|[^"\\\n])*)"/g)].map((match) => (match[1] as string).replace(/\\./g, '.')));
  let bytes = 0;
  // Karakter dizisine yazılan metin zaten değişkenin boyunda sayılır.
  for (const text of texts) if (!new RegExp(`\\bchar\\s+\\w+\\s*\\[[^\\]]*\\]\\s*=\\s*"${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(plain)) bytes += text.length + 1;
  return bytes;
}

export function limitsOf(profileId: string): { flash: number; ram: number } | null {
  const row = LIMITS.find(([pattern]) => pattern.test(profileId));
  return row === undefined ? null : { flash: row[1], ram: row[2] };
}

/** Derlenmeyen kodda ya da belleği bilinmeyen denetleyicide null. */
export function estimateMemory(source: string, profile: BoardProfile, target: SketchTarget): SketchMemory | null {
  const limits = limitsOf(profile.id);
  if (limits === null || source.trim() === '') return null;
  let compiled;
  try {
    ({ compiled } = compileSketch(source, target));
  } catch {
    return null;
  }
  // Yalnızca kullanıcının kendi işlevlerinin komutları: kitaplıklar tabloda sayılır.
  let words = 0;
  compiled.lines.forEach((entry, index) => {
    if (entry.at.file === '' && entry.at.line > 0) words += (compiled.lines[index + 1]?.pc ?? compiled.code.length) - entry.pc;
  });
  const [flashBase, ramBase] = BASE[profile.family.name] ?? BASE.AVR ?? [444, 9];
  const used = COSTS.filter((cost) => cost.when.test(source));
  const texts = textBytes(source);
  // 32 bitlik kartlarda çekirdek tabanın içindedir; kitaplık kodu yaklaşık aynı boydadır.
  const flash = flashBase + used.reduce((sum, cost) => sum + cost.flash, 0) + words * BYTES_PER_WORD + texts;
  const ram = ramBase + used.reduce((sum, cost) => sum + cost.ram, 0) + compiled.globalBytes + (profile.family.name === 'AVR' ? texts : 0);
  return { flash: { used: Math.round(flash), limit: limits.flash }, ram: { used: Math.round(ram), limit: limits.ram }, texts: profile.family.name === 'AVR' ? texts : 0 };
}
