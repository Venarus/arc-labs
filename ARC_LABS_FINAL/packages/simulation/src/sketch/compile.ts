/**
 * Kaynak metinden çalıştırılabilir programa giden yol: önsöz → kitaplıklar → kullanıcı kodu → derleyici.
 *
 * Hedef (kart) ne sunduğunu `SketchTarget` ile anlatır: tür genişlikleri, hazır tanımlar, önsöz kaynağı,
 * #include ile gelebilecek kitaplıklar ve yerli işlevler. Aynı kaynak aynı hedefte bir kez derlenir;
 * canlı benzetim yeniden kurulduğunda sonuç bellekten gelir.
 */

import { Compiler, SketchErrors } from './compiler.ts';
import type { Compiled } from './compiler.ts';
import { CORE_NATIVES, CORE_SOURCE } from './core.ts';
import { Preprocessor, SketchError } from './lexer.ts';
import type { SourcePosition } from './lexer.ts';
import { Parser } from './parser.ts';
import type { Native, SketchLibrary } from './runtime.ts';
import type { Architecture } from './types.ts';

export interface SketchTarget {
  /** Aynı hedef için aynı kimlik (derleme belleğinin anahtarı). */
  readonly id: string;
  readonly arch: Architecture;
  readonly defines: Readonly<Record<string, string>>;
  /** Çekirdekten sonra, kullanıcı kodundan önce gelen C++ bildirimleri. */
  readonly prelude: string;
  /** Önsözün yerli işlevleri. */
  readonly natives: Readonly<Record<string, Native>>;
  readonly libraries: readonly SketchLibrary[];
  /** Donanım yazmacının numarası (PORTB …); bilinmeyen ad −1. */
  register?(name: string): number;
  /** Tanınmayan ad için yol gösteren ek açıklama. */
  hint?(name: string): string | null;
}

export interface SketchProgram {
  readonly compiled: Compiled;
  readonly natives: Readonly<Record<string, Native>>;
  /** Kullanılan kitaplıkların başlık adları. */
  readonly libraries: readonly string[];
}

/** Hiçbir şey yapmayan ya da çekirdekte zaten bulunan başlıklar. */
const BUILT_IN_HEADERS = new Set([
  'arduino.h', 'wprogram.h', 'pins_arduino.h', 'print.h', 'printable.h', 'stream.h', 'wstring.h', 'hardwareserial.h',
  'math.h', 'cmath', 'stdint.h', 'cstdint', 'stdlib.h', 'cstdlib', 'stdio.h', 'cstdio', 'string.h', 'cstring', 'stdbool.h', 'stddef.h',
  'cstddef', 'limits.h', 'climits', 'float.h', 'ctype.h', 'cctype', 'inttypes.h', 'binary.h', 'avr/io.h', 'avr/pgmspace.h', 'pgmspace.h',
  'avr/interrupt.h', 'util/delay.h', 'avr/dtostrf.h', 'esp_system.h', 'pico/stdlib.h',
]);

/** Kitaplıkların kendi aralarında kullandığı başlıklar; kullanıcıya gösterilmez. */
const INTERNAL = 'notreda_';

/** Benzetimde karşılığı olmayan yaygın kitaplıklar için aynı işi gören, kullanılabilir olanlar. */
const INSTEAD: Readonly<Record<string, string>> = {
  'u8g2lib.h': 'Adafruit_SSD1306.h ya da Adafruit_SH110X.h',
  'u8x8lib.h': 'Adafruit_SSD1306.h ya da Adafruit_SH110X.h',
  'ssd1306wire.h': 'Adafruit_SSD1306.h',
  'sh1106wire.h': 'Adafruit_SH110X.h',
  'ssd1306ascii.h': 'Adafruit_SSD1306.h',
  'tft_espi.h': 'Adafruit_ILI9341.h, Adafruit_ST7735.h ya da Adafruit_ST7789.h',
  'ucglib.h': 'Adafruit_ILI9341.h ya da Adafruit_ST7735.h',
  'mcufriend_kbv.h': 'Adafruit_ILI9341.h',
  'md_max72xx.h': 'LedControl.h',
  'md_parola.h': 'LedControl.h',
  'max7219.h': 'LedControl.h',
  'adafruit_ledbackpack.h': 'TM1637Display.h ya da LedControl.h',
  'hd44780.h': 'LiquidCrystal_I2C.h',
  'ds3231.h': 'RTClib.h',
  'ds1307rtc.h': 'RTClib.h',
  'timelib.h': 'RTClib.h',
  'varspeedservo.h': 'Servo.h',
  'servotimer2.h': 'Servo.h',
  'afmotor.h': 'L298N.h',
  'adafruit_motorshield.h': 'L298N.h',
  'onebutton.h': 'ezButton.h ya da Bounce2.h',
  'jc_button.h': 'ezButton.h ya da Bounce2.h',
  'rotaryencoder.h': 'Encoder.h',
  'mpu6050_6axis_motionapps20.h': 'MPU6050_light.h',
};

/** Ağ ve radyo kitaplıkları: yalnızca WiFi olan kartlarda ve sanal ağda çalışanlar vardır (libraries/network.ts). */
const NETWORK = /^(wifi|esp8266wifi|esp8266webserver|esp8266httpclient|webserver|asynctcp|espasyncwebserver|httpclient|wificlient|wifimanager|wifiudp|bluetoothserial|bledevice|nimbledevice|pubsubclient|blynk|ethernet|esp_now|espnow|arduinoota|firebase)/;

/** Bu kadar başlığa kadar liste iletide açıkça yazılır; daha uzunu okunmaz. */
const LISTED_HEADERS = 12;

const CACHE_LIMIT = 24;
const cache = new Map<string, SketchProgram | SketchErrors>();

function remember(key: string, value: SketchProgram | SketchErrors): void {
  cache.set(key, value);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
}

/** Desteklenen kitaplık başlıkları (belge ve hata iletileri için). */
export function headersOf(target: SketchTarget): string[] {
  const headers = target.libraries.flatMap((library) => library.headers).filter((header) => !header.startsWith(INTERNAL));
  return [...new Set(headers)].sort((a, b) => a.localeCompare(b, 'en'));
}

/** En yakın başlık adı: yazım yanlışlarında öneri sunar. */
function nearest(name: string, headers: readonly string[]): string | null {
  const wanted = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const stem = wanted.replace(/h$/, '');
  if (stem.length < 3) return null;
  return headers.find((header) => {
    const plain = header.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/h$/, '');
    return plain === stem || plain.includes(stem) || stem.includes(plain);
  }) ?? null;
}

/** Bulunamayan kitaplık için yapılabilecek şey: aynı işi gören, adı benzeyen ya da listenin yeri. */
function advice(header: string, known: readonly string[]): string {
  const instead = INSTEAD[header.slice(header.lastIndexOf('/') + 1)];
  if (instead !== undefined) return `Aynı işi görür: ${instead}.`;
  if (NETWORK.test(header)) {
    return known.includes('WiFi.h')
      ? 'Sanal WiFi şu kitaplıkları tanır: WiFi.h, WebServer.h, ESPAsyncWebServer.h, HTTPClient.h, PubSubClient.h. Bluetooth ve bu kitaplık benzetilmez.'
      : 'Bu kartta WiFi yoktur. Sanal WiFi için ESP32, ESP8266 ya da Pico W kullanın; Bluetooth benzetilmez.';
  }
  const close = nearest(header, known);
  if (close !== null) return `Bunu mu demek istediniz: ${close}?`;
  if (known.length <= LISTED_HEADERS) return `Kullanılabilen kitaplıklar: ${known.join(', ')}.`;
  return `Kullanılabilen ${known.length} başlık, "#include <" yazınca düzenleyicide listelenir.`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Derleme anı: `__DATE__` ("Dec 23 2026", günün boşlukla doldurulmuş hali) ve `__TIME__` ("08:50:00"). */
function stampNow(): { __DATE__: string; __TIME__: string } {
  const now = new Date();
  const two = (value: number): string => String(value).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, ' ');
  return {
    __DATE__: `"${MONTHS[now.getMonth()]} ${day} ${now.getFullYear()}"`,
    __TIME__: `"${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}"`,
  };
}

function build(source: string, target: SketchTarget, everything = false): SketchProgram {
  const byHeader = new Map<string, SketchLibrary>();
  for (const library of target.libraries) for (const header of library.headers) byHeader.set(header.toLowerCase(), library);
  const used = new Map<SketchLibrary, string>();
  const natives: Record<string, Native> = { ...CORE_NATIVES, ...target.natives };
  const include = (name: string, at: SourcePosition): { file: string; source: string } | null => {
    const header = name.toLowerCase();
    const library = byHeader.get(header) ?? byHeader.get(header.slice(header.lastIndexOf('/') + 1));
    if (library !== undefined) {
      if (used.has(library)) return null;
      used.set(library, name);
      Object.assign(natives, library.natives);
      return { file: library.headers[0] as string, source: library.source };
    }
    if (BUILT_IN_HEADERS.has(header)) return null;
    throw new SketchError(`"${name}" kitaplığı benzetimde yok. ${advice(header, headersOf(target))}`, at);
  };
  const preprocessor = new Preprocessor({ defines: { ...target.defines, ...stampNow() }, include });
  preprocessor.process(CORE_SOURCE, 'Arduino.h');
  if (target.prelude !== '') preprocessor.process(target.prelude, 'Arduino.h');
  preprocessor.process(source, '');
  const program = new Parser(preprocessor.finish(), target.arch).parse();
  const compiled = new Compiler(program, {
    arch: target.arch,
    natives: new Set(Object.keys(natives)),
    register: (name) => target.register?.(name) ?? -1,
    hint: (name) => target.hint?.(name) ?? null,
    everything,
  }).compile();
  return { compiled, natives, libraries: [...used.values()] };
}

/** Kaynağı derler; yanlış varsa satır numaralı iletilerle `SketchErrors` atar. */
export function compileSketch(source: string, target: SketchTarget): SketchProgram {
  // Derleme saatini kullanan bir yazılım her seferinde yeniden derlenir; saat modülü eski ana kurulmasın.
  const stamped = /__(DATE|TIME)__/.test(source);
  const key = `${target.id}\u0000${source}${stamped ? `\u0000${Date.now()}` : ''}`;
  const known = cache.get(key);
  if (known instanceof SketchErrors) throw known;
  if (known !== undefined) return known;
  let made: SketchProgram;
  try {
    made = build(source, target);
  } catch (error) {
    const errors = error instanceof SketchErrors ? error : error instanceof SketchError ? new SketchErrors([error]) : null;
    if (errors === null) throw error;
    remember(key, errors);
    throw errors;
  }
  remember(key, made);
  return made;
}

/** Bir kitaplığın çağrılmayan işlevleri dahil tamamını derler; geliştirme ve sınama içindir. */
export function checkLibrary(library: SketchLibrary, target: SketchTarget): readonly SketchError[] {
  try {
    build(`#include <${library.headers[0] as string}>\nvoid setup() {}\nvoid loop() {}\n`, target, true);
    return [];
  } catch (error) {
    if (error instanceof SketchErrors) return error.errors;
    if (error instanceof SketchError) return [error];
    throw error;
  }
}

/** Derleme denetimi: iletilerin listesi (boş: kod derleniyor). */
export function checkSketch(source: string, target: SketchTarget): readonly SketchError[] {
  try {
    compileSketch(source, target);
    return [];
  } catch (error) {
    if (error instanceof SketchErrors) return error.errors;
    throw error;
  }
}
