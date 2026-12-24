/**
 * Kart ve mikrodenetleyici tanımları: hangi bacağın hangi numara olduğu, hangilerinin analog, PWM ya da
 * veri yolu bacağı olduğu ve işlemci ailesinin hızı. Yeni bir kart eklemek bu tabloya bir satır yazmaktır.
 *
 * Bacak dili: `ad|takma=numara`; `d0..13=0` D0–D13 bacaklarını 0'dan başlayarak numaralar.
 */

import type { ChipLogic } from '../models/library/part.ts';
import type { Architecture } from './types.ts';

export interface McuFamily {
  readonly name: string;
  readonly arch: Architecture;
  /** Bir ara komutun süresi (ps) ve bölmenin ek maliyeti (komut). */
  readonly opPs: number;
  readonly divideOps: number;
  /** digitalWrite / digitalRead süresi (ps). */
  readonly ioPs: number;
  readonly adcPs: number;
  readonly adcBits: number;
  /** analogRead() sonucunun öntanımlı bit sayısı. */
  readonly readBits: number;
  /** ADC tam skala gerilimi. */
  readonly adcReference: number | 'supply';
  /** analogReference() sabitleri → gerilim. */
  readonly references?: Readonly<Record<string, number>>;
  readonly pwmHz: number;
  readonly serialBuffer: number;
  readonly wireBuffer: number;
  readonly eepromBytes: number;
  /** AVR davranışı: giriş bacağına HIGH yazmak çekme direncini açar, kesmeler numarayla anılır. */
  readonly avr: boolean;
  /** analogRead(0) A0 demektir; false: analogRead() bacak numarası alır. */
  readonly channels: boolean;
  readonly clock: number;
  readonly supply: readonly [min: number, nominal: number, amps: number];
  readonly logic: ChipLogic;
  readonly defines: Readonly<Record<string, string>>;
}

export interface Uart {
  readonly name: string;
  /** USB üzerinden (bacak yok) ise -1. */
  readonly rx: number;
  readonly tx: number;
}

export interface ProfilePin {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly number: number;
}

/** Kartın besleme düzeni; tümdevrelerde yok. */
export interface BoardPower {
  /** İşlemcinin beslendiği uç. */
  readonly rail: '5v' | '3v3';
  readonly vin?: string;
  readonly five?: string;
  readonly three?: string;
  /** 3,3 V düzenleyicinin verebildiği akım (A). */
  readonly threeAmps?: number;
}

export interface BoardProfile {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly tr: string;
  readonly en: string;
  readonly family: McuFamily;
  readonly pins: readonly ProfilePin[];
  /** ADC kanalı → bacak numarası. */
  readonly analog: readonly number[];
  readonly pwm: ReadonlySet<number>;
  readonly dac: readonly number[];
  readonly inputOnly: ReadonlySet<number>;
  /** Kesme numarası → bacak (AVR); boşsa bütün bacaklar kesme alabilir. */
  readonly interrupts: readonly number[];
  readonly led: number;
  readonly ledActiveLow: boolean;
  /** Karttaki kullanıcı düğmesinin GND'ye çektiği bacak; -1: düğme yok. */
  readonly button: number;
  readonly i2c: readonly (readonly [sda: number, scl: number])[];
  /** SS, MOSI, MISO, SCK. */
  readonly spi: readonly [number, number, number, number] | null;
  readonly uarts: readonly Uart[];
  /** Programda kullanılabilen bacak adları. */
  readonly names: Readonly<Record<string, number>>;
  /** Kapı → 8 bitin bacak numaraları (-1: yok). */
  readonly ports: Readonly<Record<string, readonly number[]>>;
  readonly reset: string | null;
  readonly resetActiveHigh: boolean;
  /** Besleme ve diğer bacaklar (part.ts bacak dili). */
  readonly power: string;
  readonly board: BoardPower | null;
  readonly notes: readonly string[];
}

/* ------------------------------------------------------------------ */
/* Aileler                                                              */
/* ------------------------------------------------------------------ */

const SMALL: Architecture = { intSize: 2, pointerSize: 2, doubleSize: 4 };
const WIDE: Architecture = { intSize: 4, pointerSize: 4, doubleSize: 8 };

const AVR: McuFamily = {
  name: 'AVR',
  arch: SMALL,
  opPs: 250_000,
  divideOps: 8,
  ioPs: 3_500_000,
  adcPs: 112_000_000,
  adcBits: 10,
  readBits: 10,
  adcReference: 'supply',
  references: { INTERNAL: 1.1, INTERNAL1V1: 1.1, INTERNAL2V56: 2.56 },
  // 16 MHz / 64 / 510.
  pwmHz: 490.196,
  serialBuffer: 64,
  wireBuffer: 32,
  eepromBytes: 1024,
  avr: true,
  channels: true,
  clock: 16e6,
  supply: [1.8, 5, 0.012],
  logic: { vil: 0.3, vih: 0.6, ohms: 25, transition: 5e-9, pull: 35e3 },
  defines: { __AVR__: '1', ARDUINO_ARCH_AVR: '1' },
};

/** Küçük 8 bit denetleyiciler (8051, PIC, MSP430): Arduino benzeri dille sürülür. */
const SMALL_MCU: McuFamily = { ...AVR, avr: false, channels: false, references: {}, defines: {}, pwmHz: 1000, eepromBytes: 256, supply: [2.2, 5, 0.008] };

const ARM: McuFamily = {
  name: 'ARM Cortex-M',
  arch: WIDE,
  opPs: 100_000,
  divideOps: 2,
  ioPs: 200_000,
  adcPs: 10_000_000,
  adcBits: 12,
  readBits: 10,
  adcReference: 'supply',
  pwmHz: 1000,
  serialBuffer: 256,
  wireBuffer: 256,
  eepromBytes: 4096,
  avr: false,
  channels: false,
  clock: 48e6,
  supply: [1.8, 3.3, 0.03],
  logic: { vil: 0.3, vih: 0.7, ohms: 30, transition: 4e-9, pull: 40e3 },
  defines: {},
};

const ESP32: McuFamily = {
  ...ARM,
  name: 'ESP32',
  readBits: 12,
  adcReference: 3.3,
  adcPs: 40_000_000,
  pwmHz: 1000,
  wireBuffer: 128,
  clock: 240e6,
  supply: [2.3, 3.3, 0.08],
  logic: { ...ARM.logic, pull: 45e3 },
  defines: { ESP32: '1', ARDUINO_ARCH_ESP32: '1' },
};

const ESP8266: McuFamily = { ...ESP32, name: 'ESP8266', readBits: 10, adcBits: 10, adcReference: 3.3, clock: 80e6, defines: { ESP8266: '1', ARDUINO_ARCH_ESP8266: '1' } };
const RP2040: McuFamily = { ...ARM, name: 'RP2040', clock: 125e6, pwmHz: 1000, logic: { ...ARM.logic, pull: 50e3 }, defines: { ARDUINO_ARCH_RP2040: '1' } };
const STM32: McuFamily = { ...ARM, name: 'STM32', clock: 72e6, defines: { ARDUINO_ARCH_STM32: '1' } };
const SAMD: McuFamily = { ...ARM, name: 'SAMD21', channels: true, defines: { ARDUINO_ARCH_SAMD: '1' } };

/* ------------------------------------------------------------------ */
/* Tablo dili                                                           */
/* ------------------------------------------------------------------ */

function span(name: string): string[] {
  const range = /^(.*?)(\d+)\.\.(\d+)(.*)$/.exec(name);
  if (range === null) return [name];
  const [, before = '', first = '0', last = '0', after = ''] = range;
  const step = Number(last) >= Number(first) ? 1 : -1;
  return Array.from({ length: Math.abs(Number(last) - Number(first)) + 1 }, (_, index) => `${before}${Number(first) + index * step}${after}`);
}

function numbers(text = ''): number[] {
  return text.trim() === '' ? [] : text.trim().split(/\s+/).flatMap((token) => span(token).map(Number));
}

function readPins(text: string): ProfilePin[] {
  return text.trim().split(/\s+/).flatMap((token) => {
    const [names = '', start = '0'] = token.split('=');
    const [main = '', ...others] = names.split('|');
    const aliases = others.map(span);
    return span(main).map((id, index) => ({
      id,
      aliases: aliases.map((group) => group[index]).filter((alias) => alias !== undefined),
      number: Number(start) + index,
    }));
  });
}

/** `B0..5=8 B6=20` → B kapısının 0–5. bitleri 8–13, 6. biti 20 numaralı bacak. */
function readPorts(text = ''): Record<string, number[]> {
  const ports: Record<string, number[]> = {};
  if (text.trim() === '') return ports;
  for (const token of text.trim().split(/\s+/)) {
    const match = /^([A-Z])(\d)(?:\.\.(\d))?=(\d+)(-?)$/.exec(token);
    if (match === null) throw new Error(`Kapı tanımı okunamadı: ${token}`);
    const [, port = '', first = '0', last = first, start = '0', down = ''] = match;
    const bits = (ports[port] ??= new Array<number>(8).fill(-1));
    for (let bit = Number(first); bit <= Number(last); bit++) bits[bit] = Number(start) + (bit - Number(first)) * (down === '-' ? -1 : 1);
  }
  return ports;
}

interface ProfileSpec {
  aliases?: string[];
  tr: string;
  en?: string;
  family: McuFamily;
  pins: string;
  analog?: string;
  pwm?: string;
  dac?: string;
  inputOnly?: string;
  interrupts?: string;
  led?: number;
  ledActiveLow?: boolean;
  button?: number;
  /** SDA SCL çiftleri. */
  i2c?: string;
  spi?: string;
  /** `Serial:rx,tx` ya da `Serial:usb`. */
  uarts?: string;
  /** Ek adlar: `D0..8=16,5,4,…` biçiminde. */
  names?: Record<string, number>;
  ports?: string;
  reset?: string | null;
  resetActiveHigh?: boolean;
  power: string;
  board?: BoardPower;
  notes?: string[];
}

/** Kanal sayan kartlarda `A…` adlarının işareti (aşağıdaki `analogNames`). */
const ANALOG_NAME = 0x80;

/**
 * `A0`… adlarının değerleri. Genellikle bacağın numarasıdır. Kanal sayan bir kartta bu numara aynı zamanda
 * başka bir kanalın sırasıysa (ATtiny85: A1 = PB2, analogRead(2) = A2 = PB4) ad, ATTinyCore'daki gibi
 * 0x80 | kanal olur; yoksa analogRead(A1) öteki bacağı okurdu.
 */
function analogNames(analog: readonly number[], channels: boolean): Record<string, number> {
  return Object.fromEntries(
    analog.map((number, channel) => {
      const ambiguous = channels && number < analog.length && analog[number] !== number;
      return [`A${channel}`, ambiguous ? ANALOG_NAME | channel : number];
    }),
  );
}

/** Programdaki bir sayının gösterdiği bacak: `A…` adıysa kanalın bacağı, değilse kendisi. */
export function pinNumber(profile: BoardProfile, value: number): number {
  if (!profile.family.channels || (value & ANALOG_NAME) === 0) return value;
  return profile.analog[value & ~ANALOG_NAME] ?? value;
}

/** analogRead() değişkeninin gösterdiği bacak; analog girişi yoksa undefined. */
export function analogPinNumber(profile: BoardProfile, value: number): number | undefined {
  const number = profile.family.channels && value < profile.analog.length ? profile.analog[value] : pinNumber(profile, value);
  return number !== undefined && profile.analog.includes(number) ? number : undefined;
}

function profile(id: string, spec: ProfileSpec): BoardProfile {
  const i2c = numbers(spec.i2c);
  const spi = numbers(spec.spi);
  const analog = numbers(spec.analog);
  const pins = readPins(spec.pins);
  return {
    id,
    aliases: spec.aliases ?? [],
    tr: spec.tr,
    en: spec.en ?? spec.tr,
    family: spec.family,
    pins,
    analog,
    pwm: new Set(spec.pwm === '*' ? pins.map((pin) => pin.number) : numbers(spec.pwm)),
    dac: numbers(spec.dac),
    inputOnly: new Set(numbers(spec.inputOnly)),
    interrupts: numbers(spec.interrupts),
    led: spec.led ?? -1,
    ledActiveLow: spec.ledActiveLow ?? false,
    button: spec.button ?? -1,
    i2c: Array.from({ length: Math.floor(i2c.length / 2) }, (_, index) => [i2c[2 * index] as number, i2c[2 * index + 1] as number] as const),
    spi: spi.length === 4 ? (spi as [number, number, number, number]) : null,
    uarts: (spec.uarts ?? '').split(/\s+/).filter((token) => token !== '').map((token) => {
      const [name = 'Serial', wires = 'usb'] = token.split(':');
      const [rx, tx] = wires === 'usb' ? [-1, -1] : wires.split(',').map(Number);
      return { name, rx: rx ?? -1, tx: tx ?? -1 };
    }),
    names: { ...analogNames(analog, spec.family.channels), ...spec.names },
    ports: readPorts(spec.ports),
    reset: spec.reset === undefined ? 'reset' : spec.reset,
    resetActiveHigh: spec.resetActiveHigh ?? false,
    power: spec.power,
    board: spec.board ?? null,
    notes: spec.notes ?? [],
  };
}

function range(prefix: string, values: readonly number[], first = 0): Record<string, number> {
  return Object.fromEntries(values.map((value, index) => [`${prefix}${first + index}`, value]));
}

/** `PA0`…: STM32 bacak adları. */
function stmNames(): Record<string, number> {
  const names: Record<string, number> = {};
  ['A', 'B', 'C', 'D'].forEach((port, index) => {
    for (let bit = 0; bit < 16; bit++) names[`P${port}${bit}`] = 16 * index + bit;
  });
  return names;
}

const FIVE_VOLT_BOARD: BoardPower = { rail: '5v', vin: 'vin', five: '5v', three: '3v3' };
const BOARD_POWER = '5v=p5v|vcc:p 3v3=3_3v|p3v3:p vin:p gnd=g:g';

/* ------------------------------------------------------------------ */
/* Kartlar                                                              */
/* ------------------------------------------------------------------ */

const UNO_LAYOUT = {
  analog: '14..19',
  pwm: '3 5 6 9 10 11',
  interrupts: '2 3',
  led: 13,
  i2c: '18 19',
  spi: '10 11 12 13',
  uarts: 'Serial:0,1',
  ports: 'D0..7=0 B0..5=8 C0..5=14',
};
const MEGA328 = { __AVR_ATmega328P__: '1' };
const U4_LAYOUT = {
  analog: '18..23 24..29',
  pwm: '3 5 6 9 10 11 13',
  interrupts: '3 2 0 1 7',
  led: 13,
  i2c: '2 3',
  spi: '17 16 14 15',
  uarts: 'Serial:usb Serial1:0,1',
  ports: 'D0=3 D1=2 D2=0 D3=1 D4=4 D6=12 D7=6 C6=5 C7=13 E6=7 B0=17 B1=15 B2=16 B3=14 B4..7=8 F7=18 F6=19 F5=20 F4=21 F1=22 F0=23',
};
const MEGA32U4: McuFamily = { ...AVR, defines: { ...AVR.defines, __AVR_ATmega32U4__: '1', ARDUINO_AVR_LEONARDO: '1' } };

/** Uno ve Nano: bacak kimlikleri büyük harflidir (HEX çalıştıran modelle ortak). */
export const UNO_PROFILE = profile('arduino-uno', {
  tr: 'Arduino Uno R3',
  family: { ...AVR, defines: { ...AVR.defines, ...MEGA328, ARDUINO_AVR_UNO: '1' } },
  pins: 'D0..13=0 A0..5=14',
  ...UNO_LAYOUT,
  reset: 'RESET',
  power: '',
});

const NANO_33_PINS = 'd0..13=0 a0..7=14';
const NANO_33_POWER = '5v=vusb|p5v:p 3v3=3_3v:p vin:p gnd:g aref:a?';
const PI_PINS = 'gpio0..27|bcm0..27=0';
const PICO_PINS = 'gp0..22|gpio0..22=0 gp26..28|gpio26..28=26';
const ESP32_PINS =
  'gpio0..5|io0..5|d0..5=0 gpio12..19|io12..19|d12..19=12 gpio21..23|io21..23|d21..23=21 gpio25..27|io25..27|d25..27=25 gpio32..35|io32..35|d32..35=32 ' +
  'gpio36|io36|d36|vp|sensor_vp=36 gpio39|io39|d39|vn|sensor_vn=39';
const ESP32_NAMES = { A0: 36, A3: 39, A4: 32, A5: 33, A6: 34, A7: 35, A10: 4, A11: 0, A12: 2, A13: 15, A14: 13, A15: 12, A16: 14, A17: 27, A18: 25, A19: 26, DAC1: 25, DAC2: 26, T0: 4, TX: 1, RX: 3 };
const F4_LAYOUT = {
  family: { ...STM32, clock: 84e6, defines: { ...STM32.defines, STM32F4xx: '1' } },
  analog: '0..7 16 17 32..37',
  pwm: '0..3 5..11 15 16..26',
  names: stmNames(),
};

export const BOARD_PROFILES: readonly BoardProfile[] = [
  profile('arduino-pro-mini', {
    aliases: ['pro-mini'],
    tr: 'Arduino Pro Mini (5 V, 16 MHz)',
    family: { ...AVR, defines: { ...AVR.defines, ...MEGA328, ARDUINO_AVR_PRO: '1' } },
    pins: 'd0|rxi|rx=0 d1|txo|tx=1 d2..13=2 a0..7=14',
    ...UNO_LAYOUT,
    analog: '14..21',
    reset: 'rst',
    power: '5v=vcc:p raw:p gnd:g dtr:n',
    board: { rail: '5v', vin: 'raw', five: '5v' },
    notes: ['USB girişi yoktur; "USB\'den besleniyor" ayarı programlama kablosunun 5 V vermesi demektir.'],
  }),
  profile('arduino-mega-2560', {
    aliases: ['arduino-mega', 'mega2560'],
    tr: 'Arduino Mega 2560',
    family: { ...AVR, eepromBytes: 4096, defines: { ...AVR.defines, __AVR_ATmega2560__: '1', ARDUINO_AVR_MEGA2560: '1' } },
    pins: 'd0..53=0 a0..15=54',
    analog: '54..69',
    pwm: '2..13 44..46',
    interrupts: '2 3 21 20 19 18',
    led: 13,
    i2c: '20 21',
    spi: '53 51 50 52',
    uarts: 'Serial:0,1 Serial1:19,18 Serial2:17,16 Serial3:15,14',
    ports:
      'A0..7=22 B0..3=53- B4..7=10 C0..7=37- D0..3=21- D7=38 E0..1=0 E3=5 E4=2 E5=3 F0..7=54 G0..2=41- G5=4 H0=17 H1=16 H3..6=6 J0=15 J1=14 K0..7=62 L0..7=49-',
    power: `${BOARD_POWER} aref:a? ioref:p`,
    board: FIVE_VOLT_BOARD,
  }),
  profile('arduino-leonardo', {
    tr: 'Arduino Leonardo',
    family: MEGA32U4,
    pins: 'd0..13=0 miso|d14=14 sck|d15=15 mosi|d16=16 a0..5=18',
    ...U4_LAYOUT,
    power: `${BOARD_POWER} aref:a? ioref:p`,
    board: FIVE_VOLT_BOARD,
  }),
  profile('arduino-micro', {
    tr: 'Arduino Micro',
    family: MEGA32U4,
    pins: 'd0..13=0 miso|d14=14 sck|d15=15 mosi|d16=16 ss|d17=17 a0..5=18',
    ...U4_LAYOUT,
    power: `${BOARD_POWER} aref:a?`,
    board: FIVE_VOLT_BOARD,
  }),
  profile('pro-micro', {
    tr: 'SparkFun Pro Micro (ATmega32U4)',
    family: MEGA32U4,
    pins: 'd0|rxi=0 d1|txo=1 d2..10=2 d14|miso=14 d15|sclk=15 d16|mosi=16 a0..3=18',
    ...U4_LAYOUT,
    led: 17,
    ledActiveLow: true,
    reset: 'rst',
    power: '5v=vcc:p raw:p gnd:g',
    board: { rail: '5v', vin: 'raw', five: '5v' },
  }),
  profile('arduino-due', {
    tr: 'Arduino Due (SAM3X8E)',
    family: { ...SAMD, name: 'SAM3X', clock: 84e6, defines: { ARDUINO_ARCH_SAM: '1', ARDUINO_SAM_DUE: '1' } },
    pins: 'd0..53=0 a0..11=54 dac0..1=66 canrx=68 cantx=69 sda1=70 scl1=71',
    analog: '54..65',
    pwm: '2..13',
    dac: '66 67',
    led: 13,
    i2c: '20 21 70 71',
    spi: '10 75 74 76',
    uarts: 'Serial:0,1 Serial1:19,18 Serial2:17,16 Serial3:15,14',
    names: { DAC0: 66, DAC1: 67 },
    power: `${BOARD_POWER} aref:a? ioref:p`,
    board: { rail: '3v3', vin: 'vin', five: '5v', three: '3v3', threeAmps: 0.8 },
    notes: ['SPI hattı yalnızca ICSP başlığındadır (kütüphane parçasında bu başlık yoktur).'],
  }),
  profile('arduino-nano-every', {
    tr: 'Arduino Nano Every (ATmega4809)',
    family: { ...AVR, defines: { ...AVR.defines, __AVR_ATmega4809__: '1', ARDUINO_ARCH_MEGAAVR: '1' } },
    pins: NANO_33_PINS,
    analog: '14..21',
    pwm: '3 5 6 9 10',
    led: 13,
    i2c: '18 19',
    spi: '10 11 12 13',
    uarts: 'Serial:usb Serial1:0,1',
    power: '5v=p5v|vcc:p 3v3=3_3v:p vin:p gnd:g aref:a?',
    board: FIVE_VOLT_BOARD,
  }),
  profile('arduino-nano-33', {
    aliases: ['arduino-nano-33-iot', 'arduino-nano-33-ble', 'arduino-nano-rp2040-connect'],
    tr: 'Arduino Nano 33 ailesi (3,3 V)',
    en: 'Arduino Nano 33 family (3.3 V)',
    family: { ...SAMD, defines: { ARDUINO_ARCH_SAMD: '1' } },
    pins: NANO_33_PINS,
    analog: '14..21',
    pwm: '2..13',
    dac: '14',
    led: 13,
    i2c: '18 19',
    spi: '10 11 12 13',
    uarts: 'Serial:usb Serial1:0,1',
    power: NANO_33_POWER,
    board: { rail: '3v3', vin: 'vin', five: '5v', three: '3v3', threeAmps: 0.6 },
    notes: ['Wi-Fi, Bluetooth ve kart üzerindeki algılayıcılar benzetilmez.'],
  }),
  profile('xiao-samd21', {
    tr: 'Seeed XIAO SAMD21',
    family: SAMD,
    pins: 'd0..10|a0..10=0',
    analog: '0..10',
    pwm: '*',
    dac: '0',
    led: 13,
    ledActiveLow: true,
    i2c: '4 5',
    spi: '3 10 9 8',
    uarts: 'Serial:usb Serial1:7,6',
    names: range('D', numbers('0..10')),
    reset: null,
    power: '5v:p 3v3:p gnd:g',
    board: { rail: '3v3', five: '5v', three: '3v3' },
  }),
  profile('xiao-rp2040', {
    tr: 'Seeed XIAO RP2040',
    family: RP2040,
    pins: 'd0..3|a0..3=26 d4..5=6 d6..8=0 d9=4 d10=3',
    analog: '26..29',
    pwm: '*',
    led: 25,
    ledActiveLow: true,
    i2c: '6 7',
    spi: '1 3 4 2',
    uarts: 'Serial:usb Serial1:1,0',
    names: range('D', [26, 27, 28, 29, 6, 7, 0, 1, 2, 4, 3]),
    reset: null,
    power: '5v:p 3v3:p gnd:g',
    board: { rail: '3v3', five: '5v', three: '3v3', threeAmps: 0.7 },
  }),
  profile('xiao-esp32c3', {
    tr: 'Seeed XIAO ESP32-C3',
    family: { ...ESP32, name: 'ESP32-C3', clock: 160e6, defines: { ...ESP32.defines, CONFIG_IDF_TARGET_ESP32C3: '1' } },
    pins: 'd0..3|a0..3=2 d4..5=6 d6=21 d7=20 d8..10=8',
    analog: '2 3 4 5',
    pwm: '*',
    i2c: '6 7',
    spi: '5 10 9 8',
    uarts: 'Serial:usb Serial1:20,21',
    names: range('D', [2, 3, 4, 5, 6, 7, 21, 20, 8, 9, 10]),
    reset: null,
    power: '5v:p 3v3:p gnd:g',
    board: { rail: '3v3', five: '5v', three: '3v3', threeAmps: 0.7 },
    notes: ['Kartta programın kullanabileceği bir LED yoktur (LED_BUILTIN tanımsızdır). Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz); Bluetooth benzetilmez.'],
  }),
  profile('esp32', {
    aliases: ['esp32-devkit', 'esp32-devkit-v1', 'esp32-wroom'],
    tr: 'ESP32 geliştirme kartı',
    en: 'ESP32 development board',
    family: ESP32,
    pins: ESP32_PINS,
    analog: '36 37 38 39 32 33 34 35',
    pwm: '0..5 12..19 21..23 25..27 32 33',
    dac: '25 26',
    inputOnly: '34..39',
    led: 2,
    button: 0,
    i2c: '21 22',
    spi: '5 23 19 18',
    uarts: 'Serial:3,1 Serial1:9,10 Serial2:16,17',
    names: ESP32_NAMES,
    reset: 'en',
    power: '3v3=3_3v:p 5v=p5v:p vin:p gnd:g gpio6..11:n',
    board: { rail: '3v3', vin: 'vin', five: '5v', three: '3v3', threeAmps: 0.6 },
    notes: ['GPIO6–GPIO11 modülün flash belleğine bağlıdır ve kullanılamaz. Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz); Bluetooth, dokunmatik uçlar ve FreeRTOS görevleri benzetilmez.'],
  }),
  profile('esp8266', {
    aliases: ['nodemcu', 'esp8266-nodemcu', 'wemos-d1-mini'],
    tr: 'ESP8266 (NodeMCU, D1 mini)',
    family: ESP8266,
    pins: 'd0|io16=16 d1|io5=5 d2|io4=4 d3|io0=0 d4|io2=2 d5|io14=14 d6|io12=12 d7|io13=13 d8|io15=15 rx|io3|rxd=3 tx|io1|txd=1 s2|sd2|io9=9 s3|sd3|io10=10 a0|adc=17',
    analog: '17',
    pwm: '0..5 12..16',
    led: 2,
    ledActiveLow: true,
    i2c: '4 5',
    spi: '15 13 12 14',
    uarts: 'Serial:3,1',
    button: 0,
    names: { ...range('D', [16, 5, 4, 0, 2, 14, 12, 13, 15]), RX: 3, TX: 1 },
    reset: 'rst',
    power: '3v3=3v|3_3v|vcc:p 5v=vu:p vin:p gnd=g:g en:a? rsv:n sd0..1=s0..1:n cmd=sc:n clk=sk|sclk:n',
    board: { rail: '3v3', vin: 'vin', five: '5v', three: '3v3', threeAmps: 0.5 },
    notes: ['Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz). A0 girişi kartlarda 0–3,3 V aralığındadır.'],
  }),
  profile('esp-12f', {
    tr: 'ESP-12F (ESP8266 modülü)',
    family: { ...ESP8266, adcReference: 1 },
    pins: 'io0|gpio0=0 io1|txd=1 io2=2 io3|rxd=3 io4=4 io5=5 io9=9 io10=10 io12..16=12 adc=17',
    analog: '17',
    pwm: '0..5 12..16',
    led: 2,
    ledActiveLow: true,
    i2c: '4 5',
    spi: '15 13 12 14',
    uarts: 'Serial:3,1',
    reset: 'rst',
    power: 'vcc=3v3:p gnd:g en:i- cs0:n miso:n mosi:n sclk:n',
    notes: ['Modülün ADC girişi 0–1 V aralığındadır. EN ucu yüksek olmadan modül çalışmaz. Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz).'],
  }),
  profile('raspberry-pi-pico', {
    aliases: ['pico', 'raspberry-pi-pico-2', 'rp2040'],
    tr: 'Raspberry Pi Pico (RP2040 / RP2350)',
    family: { ...RP2040, defines: { ...RP2040.defines, ARDUINO_RASPBERRY_PI_PICO: '1' } },
    pins: PICO_PINS,
    analog: '26 27 28 29',
    pwm: '*',
    led: 25,
    i2c: '4 5',
    spi: '17 19 16 18',
    uarts: 'Serial:usb Serial1:1,0 Serial2:9,8',
    reset: 'run',
    power: '3v3=3v3_out|3v3out|3_3v:p vsys:p vbus:p gnd:g agnd:g? adc_vref:a? 3v3_en:a? swclk:n swdio:n',
    board: { rail: '3v3', vin: 'vsys', five: 'vbus', three: '3v3', threeAmps: 0.3 },
    notes: ['MicroPython, PIO, ikinci çekirdek ve USB aygıt işlevleri benzetilmez; program Arduino diliyle yazılır.'],
  }),
  profile('raspberry-pi-pico-w', {
    aliases: ['pico-w'],
    tr: 'Raspberry Pi Pico W',
    family: { ...RP2040, defines: { ...RP2040.defines, ARDUINO_RASPBERRY_PI_PICO_W: '1' } },
    pins: PICO_PINS,
    analog: '26 27 28 29',
    pwm: '*',
    led: 64,
    i2c: '4 5',
    spi: '17 19 16 18',
    uarts: 'Serial:usb Serial1:1,0 Serial2:9,8',
    reset: 'run',
    power: '3v3=3v3_out|3v3out|3_3v:p vsys:p vbus:p gnd:g agnd:g? adc_vref:a? 3v3_en:a?',
    board: { rail: '3v3', vin: 'vsys', five: 'vbus', three: '3v3', threeAmps: 0.3 },
    notes: ['Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz); Bluetooth benzetilmez; kart LED\'i (LED_BUILTIN) kablosuz yongaya bağlıdır ve yalnızca durum olarak gösterilir.'],
  }),
  profile('mcu-rp2040', {
    tr: 'RP2040 (QFN-56)',
    family: RP2040,
    pins: 'gpio0..29|gp0..29=0',
    analog: '26 27 28 29',
    pwm: '*',
    led: 25,
    i2c: '4 5',
    spi: '17 19 16 18',
    uarts: 'Serial:usb Serial1:1,0 Serial2:9,8',
    reset: 'run',
    power: 'iovdd:p gnd:g dvdd:a? adc_avdd:a? vreg_vin:a? vreg_vout:a? usb_vdd:a? usb_dm:n usb_dp:n testen:a? xin:a? xout:a? swclk:n swd:n qspi_sd0..3:n qspi_sclk:n qspi_ss:n',
    notes: ['Çekirdek düzenleyicisi, flash belleği ve kristal bağlantıları denetlenmez; program doğrudan yongaya yüklenmiş sayılır.'],
  }),
  profile('stm32-blue-pill', {
    aliases: ['stm32', 'stm32f103', 'mcu-stm32f103'],
    tr: 'STM32F103C8T6',
    family: { ...STM32, defines: { ...STM32.defines, STM32F1xx: '1' } },
    pins: 'pa0..15=0 pb0..15=16 pc13..15=45 pd0..1=48',
    analog: '0..7 16 17',
    pwm: '0..3 6..10 16 17 22..25',
    led: 45,
    ledActiveLow: true,
    i2c: '23 22',
    spi: '4 7 6 5',
    uarts: 'Serial:10,9 Serial2:3,2',
    names: stmNames(),
    reset: 'nrst',
    power: 'vdd=vcc|3v3:p vss=gnd:g vdda:a? vssa:a? vbat:a? boot0:a?',
  }),
  profile('mcu-stm32f4', {
    aliases: ['mcu-stm32f401', 'mcu-stm32f411'],
    tr: 'STM32F401 / F411 (48 bacak)',
    ...F4_LAYOUT,
    pins: 'pa0..15=0 pb0..10=16 pb12..15=28 pc13..15=45 ph0..1=112',
    led: 45,
    ledActiveLow: true,
    i2c: '23 22',
    spi: '4 7 6 5',
    uarts: 'Serial:10,9 Serial2:3,2',
    reset: 'nrst',
    power: 'vdd:p vss=gnd:g vss_ep:g? vdda:a? vssa:a? vbat:a? boot0:a? vcap1=vcap_1:a?',
  }),
  profile('stm32-black-pill', {
    tr: 'STM32F411 Black Pill',
    ...F4_LAYOUT,
    pins: 'a0..12|pa0..12=0 a15|pa15=15 b0..10|pb0..10=16 b12..15|pb12..15=28 c13..15|pc13..15=45',
    led: 45,
    ledActiveLow: true,
    i2c: '23 22',
    spi: '4 7 6 5',
    uarts: 'Serial:usb Serial1:10,9 Serial2:3,2',
    reset: 'r',
    power: '3v3=3_3v:p 5v:p gnd=g:g vb:a?',
    board: { rail: '3v3', five: '5v', three: '3v3', threeAmps: 0.3 },
  }),
  profile('stm32-nucleo-f401re', {
    tr: 'STM32 Nucleo-F401RE',
    ...F4_LAYOUT,
    pins: 'pa0..15=0 pb0..10=16 pb12..15=28 pc0..15=32 pd2=50 ph0..1=112',
    led: 5,
    button: 45,
    i2c: '25 24',
    spi: '22 7 6 5',
    uarts: 'Serial:3,2 Serial1:10,9',
    names: {
      ...stmNames(),
      ...range('D', [3, 2, 10, 19, 21, 20, 26, 8, 9, 39, 22, 7, 6, 5, 25, 24]),
      ...range('A', [0, 1, 4, 16, 33, 32]),
      USER_BTN: 45,
    },
    reset: 'nrst',
    power: '3v3=p3v3:p 5v=p5v:p vin:p gnd:g agnd:g? ioref:p vdd:p e5v:a? u5v:a? vbat:a? avdd:a? boot0:a?',
    board: { rail: '3v3', vin: 'vin', five: '5v', three: '3v3', threeAmps: 0.5 },
  }),
  profile('mcu-stm32f030', {
    tr: 'STM32F030F4P6',
    family: { ...STM32, clock: 48e6, defines: { ...STM32.defines, STM32F0xx: '1' } },
    pins: 'pa0..7=0 pa9..10=9 pa13..14=13 pb1=17 pf0..1=80',
    analog: '0..7 17',
    pwm: '4 6 7 9 10 17',
    i2c: '10 9',
    spi: '4 7 6 5',
    uarts: 'Serial:3,2',
    names: { ...stmNames(), PF0: 80, PF1: 81 },
    reset: 'nrst',
    power: 'vdd:p vss=gnd:g vdda:a? boot0:a?',
  }),
  profile('raspberry-pi', {
    aliases: ['raspberry-pi-3', 'raspberry-pi-4', 'raspberry-pi-zero-2-w', 'raspberry-pi-zero-w'],
    tr: 'Raspberry Pi (40 uçlu başlık)',
    en: 'Raspberry Pi (40-pin header)',
    family: { ...ARM, name: 'Raspberry Pi', opPs: 100_000, ioPs: 100_000, clock: 1000e6, supply: [3, 3.3, 0.35], defines: { RASPBERRY_PI: '1' } },
    pins: PI_PINS,
    pwm: '*',
    i2c: '2 3',
    spi: '8 10 9 11',
    uarts: 'Serial:15,14',
    reset: null,
    power: '3v3:p 5v:p gnd:g',
    board: { rail: '3v3', five: '5v', three: '3v3', threeAmps: 0.8 },
    notes: [
      'Linux ve Python çalıştırılmaz: GPIO bacakları, BCM numarasıyla, Arduino diliyle yazılmış programla sürülür. Analog giriş yoktur.',
    ],
  }),

  /* ------------------------------ Tümdevreler ------------------------------ */

  profile('mcu-atmega328', {
    tr: 'ATmega48/88/168/328',
    family: { ...AVR, supply: [1.8, 5, 0.01], defines: { ...AVR.defines, ...MEGA328 } },
    pins: 'pd0..7=0 pb0..5=8 pc0..5=14 pb6..7=20 adc6..7=22',
    ...UNO_LAYOUT,
    analog: '14..19 22 23',
    ports: 'D0..7=0 B0..5=8 B6..7=20 C0..5=14',
    reset: 'pc6',
    power: 'vcc:p gnd:g avcc:a? aref:a?',
    notes: ['Bacak numaraları Arduino Uno ile aynıdır: PD0–PD7 = 0–7, PB0–PB5 = 8–13, PC0–PC5 = A0–A5, PB6/PB7 = 20/21.'],
  }),
  profile('mcu-atmega8', {
    tr: 'ATmega8A',
    family: { ...AVR, eepromBytes: 512, supply: [2.7, 5, 0.01], defines: { ...AVR.defines, __AVR_ATmega8__: '1' } },
    pins: 'pd0..7=0 pb0..5=8 pc0..5=14 pb6..7=20 adc6..7=22',
    ...UNO_LAYOUT,
    analog: '14..19 22 23',
    pwm: '9 10 11',
    ports: 'D0..7=0 B0..5=8 B6..7=20 C0..5=14',
    reset: 'pc6',
    power: 'vcc:p gnd:g avcc:a? aref:a?',
    notes: ['Bacak numaraları Arduino Uno ile aynıdır; donanım PWM çıkışları 9, 10 ve 11 numaralardadır.'],
  }),
  profile('mcu-atmega32u4', {
    tr: 'ATmega32U4',
    family: MEGA32U4,
    pins: 'pd2=0 pd3=1 pd1=2 pd0=3 pd4=4 pc6=5 pd7=6 pe6=7 pb4..7=8 pd6=12 pc7=13 pb3=14 pb1=15 pb2=16 pb0=17 pf7=18 pf6=19 pf5=20 pf4=21 pf1=22 pf0=23 pd5=30 pe2=31',
    ...U4_LAYOUT,
    power: 'vcc:p gnd:g ugnd:a? uvcc:a? vbus:a? ucap:a? avcc:a? aref:a? xtal1..2:a? dp:a? dn:a?',
    notes: ['Bacak numaraları Arduino Leonardo ile aynıdır. USB aygıt işlevleri (klavye, fare) benzetilmez; Serial, USB seri bağlantı noktasıdır.'],
  }),
  profile('mcu-atmega1284', {
    aliases: ['mcu-atmega644'],
    tr: 'ATmega644P / ATmega1284P',
    family: { ...AVR, eepromBytes: 4096, supply: [1.8, 5, 0.012], defines: { ...AVR.defines, __AVR_ATmega1284P__: '1' } },
    pins: 'pb0..7=0 pd0..7=8 pc0..7=16 pa0..7=24',
    analog: '24..31',
    pwm: '3 4 6 7 12 13 14 15',
    interrupts: '10 11 2',
    led: 0,
    i2c: '17 16',
    spi: '4 5 6 7',
    uarts: 'Serial:8,9 Serial1:10,11',
    ports: 'B0..7=0 D0..7=8 C0..7=16 A0..7=24',
    power: 'vcc:p gnd:g avcc:a? aref:a? xtal1..2:a?',
    notes: ['Bacak numaraları: PB0–PB7 = 0–7, PD0–PD7 = 8–15, PC0–PC7 = 16–23, PA0–PA7 = 24–31 (A0–A7).'],
  }),
  profile('mcu-atmega32', {
    aliases: ['mcu-atmega16'],
    tr: 'ATmega16A / ATmega32A',
    family: { ...AVR, supply: [2.7, 5, 0.012], defines: { ...AVR.defines, __AVR_ATmega32__: '1' } },
    pins: 'pb0..7=0 pd0..7=8 pc0..7=16 pa0..7=24',
    analog: '24..31',
    pwm: '3 12 13 15',
    interrupts: '10 11 2',
    led: 0,
    i2c: '17 16',
    spi: '4 5 6 7',
    uarts: 'Serial:8,9',
    ports: 'B0..7=0 D0..7=8 C0..7=16 A0..7=24',
    power: 'vcc:p gnd:g avcc:a? aref:a? xtal1..2:a?',
    notes: ['Bacak numaraları: PB0–PB7 = 0–7, PD0–PD7 = 8–15, PC0–PC7 = 16–23, PA0–PA7 = 24–31 (A0–A7).'],
  }),
  profile('mcu-attiny85', {
    aliases: ['mcu-attiny25', 'mcu-attiny45'],
    tr: 'ATtiny25/45/85',
    family: { ...AVR, opPs: 500_000, ioPs: 7_000_000, clock: 8e6, eepromBytes: 512, supply: [1.8, 5, 0.005], defines: { ...AVR.defines, __AVR_ATtiny85__: '1' } },
    pins: 'pb0..4=0',
    analog: '5 2 4 3',
    pwm: '0 1 4',
    interrupts: '2',
    led: 1,
    i2c: '0 2',
    spi: '3 0 1 2',
    uarts: 'Serial:1,0',
    ports: 'B0..4=0',
    reset: 'pb5',
    power: 'vcc:p gnd:g',
    notes: ['Bacak numaraları: PB0–PB4 = 0–4; A1 = PB2, A2 = PB4, A3 = PB3. Serial yazılımla üretilir (RX = PB1, TX = PB0).'],
  }),
  profile('mcu-attiny13', {
    tr: 'ATtiny13A',
    family: { ...AVR, opPs: 420_000, ioPs: 7_000_000, clock: 9.6e6, eepromBytes: 64, supply: [1.8, 5, 0.004], defines: { ...AVR.defines, __AVR_ATtiny13__: '1' } },
    pins: 'pb0..4=0',
    analog: '5 2 4 3',
    pwm: '0 1',
    interrupts: '1',
    led: 1,
    ports: 'B0..4=0',
    reset: 'pb5',
    power: 'vcc:p gnd:g',
    notes: ['Bacak numaraları: PB0–PB4 = 0–4; A1 = PB2, A2 = PB4, A3 = PB3. Seri kapısı ve I²C birimi yoktur.'],
  }),
  profile('mcu-attiny84', {
    aliases: ['mcu-attiny24', 'mcu-attiny44'],
    tr: 'ATtiny24/44/84',
    family: { ...AVR, opPs: 500_000, ioPs: 7_000_000, clock: 8e6, eepromBytes: 512, supply: [1.8, 5, 0.005], defines: { ...AVR.defines, __AVR_ATtiny84__: '1' } },
    pins: 'pa0..7=0 pb2=8 pb1=9 pb0=10',
    analog: '0..7',
    pwm: '5 6 7 8',
    interrupts: '8',
    led: 0,
    i2c: '6 4',
    spi: '7 5 6 4',
    uarts: 'Serial:2,1',
    ports: 'A0..7=0 B0..2=10-',
    reset: 'pb3',
    power: 'vcc:p gnd:g',
    notes: ['Bacak numaraları: PA0–PA7 = 0–7 (A0–A7), PB2 = 8, PB1 = 9, PB0 = 10.'],
  }),
  profile('mcu-attiny2313', {
    tr: 'ATtiny2313A',
    family: { ...AVR, opPs: 500_000, ioPs: 7_000_000, clock: 8e6, eepromBytes: 128, supply: [1.8, 5, 0.005], defines: { ...AVR.defines, __AVR_ATtiny2313__: '1' } },
    pins: 'pd0..1=0 pa1=2 pa0=3 pd2..6=4 pb0..7=9',
    pwm: '7 11 12 13',
    interrupts: '4 5',
    led: 9,
    i2c: '14 16',
    spi: '13 14 15 16',
    uarts: 'Serial:0,1',
    ports: 'D0..1=0 A1=2 A0=3 D2..6=4 B0..7=9',
    reset: 'pa2',
    power: 'vcc:p gnd:g',
    notes: ['Bacak numaraları: PD0 = 0, PD1 = 1, PD2–PD6 = 4–8, PB0–PB7 = 9–16. ADC yoktur.'],
  }),
  profile('mcu-8051', {
    aliases: ['mcu-at89c51', 'mcu-at89s52'],
    tr: 'AT89C51 / AT89S52 (8051)',
    family: { ...SMALL_MCU, name: '8051', opPs: 1_000_000, ioPs: 2_000_000, clock: 12e6, supply: [4, 5, 0.02], logic: { vil: 0.2, vih: 0.4, ohms: 60, pull: 30e3 } },
    pins: 'p0_0..7=0 p1_0..7=8 p2_0..7=16 p3_0..7=24',
    interrupts: '26 27',
    uarts: 'Serial:24,25',
    names: {
      ...range('P0_', numbers('0..7')),
      ...range('P1_', numbers('8..15')),
      ...range('P2_', numbers('16..23')),
      ...range('P3_', numbers('24..31')),
    },
    reset: 'rst',
    resetActiveHigh: true,
    power: 'vcc:p gnd:g xtal1..2:a? psen:n ale=ale_prog:n ea=ea_vpp:a?',
    notes: [
      'Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla sürülür. Bacak adları P1_0 biçimindedir ' +
        '(P0 = 0–7, P1 = 8–15, P2 = 16–23, P3 = 24–31). Açılışta kapı çıkışları yüksek empedanstadır.',
    ],
  }),
  profile('mcu-at89c2051', {
    tr: 'AT89C2051',
    family: { ...SMALL_MCU, name: '8051', opPs: 1_000_000, ioPs: 2_000_000, clock: 12e6, supply: [2.7, 5, 0.015], logic: { vil: 0.2, vih: 0.4, ohms: 60, pull: 30e3 } },
    pins: 'p1_0..7=8 p3_0..5=24 p3_7=31',
    interrupts: '26 27',
    uarts: 'Serial:24,25',
    names: { ...range('P1_', numbers('8..15')), ...range('P3_', numbers('24..31')) },
    reset: 'rst',
    resetActiveHigh: true,
    power: 'vcc:p gnd:g xtal1..2:a?',
    notes: ['Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla, P1_0 / P3_0 adlarıyla sürülür.'],
  }),
  ...picProfiles(),
  profile('mcu-msp430g2', {
    tr: 'MSP430G2452 / G2553',
    family: { ...SMALL_MCU, name: 'MSP430', opPs: 300_000, ioPs: 1_500_000, clock: 16e6, supply: [1.8, 3.3, 0.004], readBits: 10, defines: { __MSP430G2553__: '1', ENERGIA: '1' } },
    pins: 'p1_0..5=2 p2_0..5=8 p1_6=14 p1_7=15 p2_7=18 p2_6=19',
    analog: '2..7 14 15',
    pwm: '4 9 10 12 13 14 19',
    led: 2,
    i2c: '15 14',
    spi: '2 15 14 7',
    uarts: 'Serial:3,4',
    names: {
      ...range('P1_', [2, 3, 4, 5, 6, 7, 14, 15]),
      ...range('P2_', [8, 9, 10, 11, 12, 13, 19, 18]),
      RED_LED: 2,
      GREEN_LED: 14,
      PUSH2: 5,
    },
    reset: 'rst',
    power: 'dvcc=vcc:p dvss=gnd:g test:a?',
    notes: ['Makine kodu çalıştırılmaz; program Energia (Arduino) diliyle, P1_0 biçimindeki bacak adlarıyla yazılır.'],
  }),
  ...busMasterProfiles(),
];

function picProfiles(): BoardProfile[] {
  const pic = (volts: number, extra: Partial<McuFamily> = {}): McuFamily => ({
    ...SMALL_MCU,
    name: 'PIC',
    opPs: 400_000,
    ioPs: 1_000_000,
    clock: 20e6,
    supply: [volts, 5, 0.008],
    ...extra,
  });
  const note = (names: string): string[] => [
    `Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla, ${names} adlarıyla sürülür.`,
  ];
  const port = (letter: string, first: number, count = 8): Record<string, number> => range(`R${letter}`, numbers(`${first}..${first + count - 1}`));
  const wide = { ...port('A', 0), ...port('B', 8), ...port('C', 16) };
  const large = { ...wide, ...port('D', 24), ...port('E', 32, 3) };
  return [
    profile('mcu-pic12', {
      aliases: ['mcu-pic12f675'],
      tr: 'PIC12F629 / 675 / 683',
      family: pic(2),
      pins: 'gp0..2=0 gp4..5=4',
      analog: '0 1 2 4',
      pwm: '2',
      names: range('GP', numbers('0..5')),
      reset: 'gp3',
      power: 'vdd=vcc:p vss=gnd:g',
      notes: note('GP0–GP5'),
    }),
    profile('mcu-pic16f628', {
      aliases: ['mcu-pic16f84'],
      tr: 'PIC16F628A / PIC16F84A',
      family: pic(2),
      pins: 'ra0..4=0 ra6..7=6 rb0..7=8',
      pwm: '11',
      uarts: 'Serial:9,10',
      names: { ...port('A', 0), ...port('B', 8) },
      reset: 'mclr',
      power: 'vdd=vcc:p vss=gnd:g osc1=osc1_clkin:a? osc2=osc2_clkout:a?',
      notes: note('RA0–RA7, RB0–RB7'),
    }),
    profile('mcu-pic16f690', {
      tr: 'PIC16F690',
      family: pic(2),
      pins: 'ra0..2=0 ra4..5=4 rb4..7=12 rc0..7=16',
      analog: '0 1 2 4 16 17 18 19 22 23 12 13',
      pwm: '21 20 19 18',
      i2c: '12 14',
      uarts: 'Serial:13,15',
      names: wide,
      reset: 'ra3',
      power: 'vdd=vcc:p vss=gnd:g',
      notes: note('RA0–RA5, RB4–RB7, RC0–RC7'),
    }),
    profile('mcu-pic-28', {
      aliases: ['mcu-pic16f876', 'mcu-pic16f886', 'mcu-pic18f2550'],
      tr: 'PIC16F876A / 886, PIC18F2550',
      family: pic(2),
      pins: 'ra0..7=0 rb0..7=8 rc0..7=16',
      analog: '0 1 2 3 5',
      pwm: '17 18',
      i2c: '20 19',
      spi: '5 21 20 19',
      uarts: 'Serial:23,22',
      names: wide,
      reset: 'mclr',
      power: 'vdd=vcc:p vss=gnd:g osc1=osc1_clkin|osc1_clki:a? osc2=osc2_clkout|osc2_clko:a? vusb:a?',
      notes: note('RA0–RA7, RB0–RB7, RC0–RC7'),
    }),
    profile('mcu-pic-40', {
      aliases: ['mcu-pic16f877', 'mcu-pic16f887', 'mcu-pic18f4550', 'mcu-pic18f452'],
      tr: 'PIC16F877A / 887, PIC18F452 / 4520 / 4550',
      family: pic(2),
      pins: 'ra0..7=0 rb0..7=8 rc0..7=16 rd0..7=24 re0..2=32',
      analog: '0 1 2 3 5 32 33 34',
      pwm: '17 18',
      i2c: '20 19',
      spi: '5 21 20 19',
      uarts: 'Serial:23,22',
      names: large,
      reset: 'mclr',
      power: 'vdd=vcc:p vss=gnd:g osc1=osc1_clkin|osc1_clki:a? osc2=osc2_clkout|osc2_clko:a? vusb:a?',
      notes: note('RA0–RE2'),
    }),
  ];
}

/** Yalnızca veri yolu olan mikroişlemciler: bacakları sürücü programla denenir. */
function busMasterProfiles(): BoardProfile[] {
  const slow: McuFamily = { ...SMALL_MCU, name: 'Mikroişlemci', opPs: 500_000, ioPs: 500_000, supply: [4.5, 5, 0.05], logic: { vil: 0.16, vih: 0.4, ohms: 60 } };
  const note = (names: string): string[] => [
    `Makine kodu çalıştırılmaz: işlemcinin yerine bacaklar Arduino diliyle yazılmış sürücü programla (${names}) sürülür; bellek ve ` +
      'çevre birimi devreleri böyle denenir. Komut çevrimi zamanlaması üretilmez.',
  ];
  return [
    profile('mcu-8085', {
      tr: 'Intel 8085',
      family: slow,
      pins: 'ad0..7=0 a8..15=8 ale=16 wr=17 rd=18 iom|io_m=19 s0=20 s1=21 sod=22 sid=23 trap=24 rst7_5=25 rst6_5=26 rst5_5=27 intr=28 inta=29 ready=30 hold=31 hlda=32 clk_out=33 reset_out=34',
      names: {
        ...range('AD', numbers('0..7')),
        ...range('ADR', numbers('8..15'), 8),
        ALE: 16, WR: 17, RD: 18, IOM: 19, SOD: 22, SID: 23, INTR: 28, INTA: 29, READY: 30, HOLD: 31, HLDA: 32, CLK_OUT: 33, RESET_OUT: 34,
      },
      reset: 'reset_in',
      power: 'vcc:p vss=gnd:g x1..2:a?',
      notes: note('AD0–AD7, ADR8–ADR15, ALE, RD, WR'),
    }),
    profile('mcu-z80', {
      tr: 'Zilog Z80',
      family: slow,
      pins: 'a0..15=0 d0..7=16 mreq=24 iorq=25 rd=26 wr=27 m1=28 rfsh=29 halt=30 wait=31 int=32 nmi=33 busreq=34 busack=35 clk=36',
      names: {
        ...range('ADR', numbers('0..15')),
        ...range('D', numbers('16..23')),
        MREQ: 24, IORQ: 25, RD: 26, WR: 27, M1: 28, RFSH: 29, HALT: 30, WAIT: 31, INT: 32, NMI: 33, BUSREQ: 34, BUSACK: 35, CLK: 36,
      },
      power: 'vcc=p5v:p gnd:g',
      notes: note('ADR0–ADR15, D0–D7, MREQ, RD, WR'),
    }),
    profile('mcu-65c02', {
      tr: 'WDC 65C02',
      family: slow,
      pins: 'a0..15=0 d0..7=16 rwb=24 phi2=25 phi1o=26 phi2o=27 sync=28 rdy=29 irqb=30 nmib=31 mlb=32 vpb=33 be=34 sob=35',
      names: {
        ...range('ADR', numbers('0..15')),
        ...range('D', numbers('16..23')),
        RWB: 24, PHI2: 25, PHI1O: 26, PHI2O: 27, SYNC: 28, RDY: 29, IRQB: 30, NMIB: 31, MLB: 32, VPB: 33, BE: 34, SOB: 35,
      },
      reset: 'resb',
      power: 'vdd=vcc:p vss=gnd:g',
      notes: note('ADR0–ADR15, D0–D7, RWB, PHI2'),
    }),
  ];
}

const BY_ID = new Map<string, BoardProfile>(
  [UNO_PROFILE, ...BOARD_PROFILES].flatMap((entry) => [entry.id, ...entry.aliases].map((id) => [id, entry] as const)),
);

/** Model kimliğinin kart tanımı; Uno ile Nano aynı tanımı kullanır. */
export function profileOf(modelId: string): BoardProfile | undefined {
  return BY_ID.get(modelId === 'arduino-nano' ? 'arduino-uno' : modelId);
}
