/**
 * Kartın donanımına ulaşan modüller: machine, dht, neopixel, onewire, ds18x20, framebuf. Bacaklar, PWM, ADC ve veri
 * yolları C++ defterlerinin kullandığı kartın (sketch/board.ts) aynısıdır.
 */

import { INPUT, INPUT_PULLDOWN, INPUT_PULLUP, OPEN_DRAIN, OUTPUT } from '../sketch/board.ts';
import type { Repeater, SketchBoard } from '../sketch/board.ts';
import { glyph, sendPixels } from '../sketch/libraries/graphics.ts';
import { dhtFrame, oneWireRead, oneWireReset, oneWireWrite } from '../sketch/libraries/sensors.ts';
import { after, co, Pending } from '../sketch/runtime.ts';
import type { Wait } from '../sketch/runtime.ts';
import type { SerialLine } from '../sketch/serial.ts';
import type { WireBus } from '../sketch/wires.ts';
import { bytesOf } from './builtins.ts';
import { BOOT, functions, nativeClass, pause } from './modules.ts';
import { Bytes, Float, List, Native, Obj, osError, raise, toInt, toNumber, Tuple } from './objects.ts';
import type { Class, Keywords, Value } from './objects.ts';
import type { PythonMachine } from './vm.ts';

const US = 1e6;
const MS = 1e9;

export const boardOf = (vm: PythonMachine): SketchBoard => vm.host as SketchBoard;
const isRp2 = (vm: PythonMachine): boolean => boardOf(vm).family.name === 'RP2040';
const isEsp = (vm: PythonMachine): boolean => boardOf(vm).family.name.startsWith('ESP');

/** Adıyla ya da sırasıyla verilen değer. */
const given = (args: readonly Value[], keywords: Keywords, at: number, name: string, fallback: Value = null): Value => keywords.get(name) ?? args[at] ?? fallback;

/** Pin nesnesi, sayı ya da ad ("LED", "GP15", "D4") hangi bacak? */
export function pinOf(vm: PythonMachine, value: Value): number {
  if (value instanceof Obj && typeof (value.native as { pin?: unknown } | null)?.pin === 'number') return (value.native as { pin: number }).pin;
  const { profile } = boardOf(vm);
  if (typeof value === 'number') return boardOf(vm).pin(value).number;
  if (typeof value === 'string') {
    if (value === 'LED' && profile.led >= 0) return profile.led;
    const named = profile.names[value];
    if (named !== undefined) return named;
    const digits = /^(?:GP|GPIO|IO)(\d+)$/i.exec(value)?.[1];
    if (digits !== undefined) return boardOf(vm).pin(Number(digits)).number;
  }
  return raise('ValueError', 'invalid pin');
}

/* ------------------------------ Pin ------------------------------ */

/** Bağlantı noktasına göre değişen sabitler. */
const pinConstants = (vm: PythonMachine): Record<string, number> =>
  isRp2(vm)
    ? { IN: 0, OUT: 1, OPEN_DRAIN: 2, ALT: 3, PULL_UP: 1, PULL_DOWN: 2, IRQ_LOW_LEVEL: 1, IRQ_HIGH_LEVEL: 2, IRQ_FALLING: 4, IRQ_RISING: 8 }
    : { IN: 1, OUT: 3, OPEN_DRAIN: 7, PULL_DOWN: 1, PULL_UP: 2, IRQ_RISING: 1, IRQ_FALLING: 2, IRQ_LOW_LEVEL: 4, IRQ_HIGH_LEVEL: 5, WAKE_LOW: 4, WAKE_HIGH: 5 };

function pinClass(vm: PythonMachine): Class {
  const constants = pinConstants(vm);
  const setUp = (machine: PythonMachine, self: Obj, mode: Value, pull: Value, value: Value): unknown => {
    const board = boardOf(machine);
    const { pin } = self.native as { pin: number };
    const latch = value === null ? null : toNumber(value) !== 0;
    const apply = (): unknown => {
      if (mode === null || mode === -1) return null;
      const wanted = mode === constants.OUT ? OUTPUT : mode === constants.OPEN_DRAIN ? OPEN_DRAIN : pull === constants.PULL_UP ? INPUT_PULLUP : pull === constants.PULL_DOWN ? INPUT_PULLDOWN : INPUT;
      // Çıkış olurken ilk değer de verilirse bacak doğrudan o seviyeyle açılır.
      if (wanted === OUTPUT && latch !== null) return board.drive(board.pin(pin), OUTPUT, latch);
      return board.pinMode(pin, wanted);
    };
    return after(apply(), () => (latch !== null && mode !== constants.OUT ? board.digitalWrite(pin, latch ? 1 : 0) : null));
  };
  const write = (level: 0 | 1) => (machine: PythonMachine, [self]: Value[]): unknown => after(boardOf(machine).digitalWrite((self.native as { pin: number }).pin, level), () => null);
  const value = (machine: PythonMachine, [self, level]: Value[]): unknown => {
    const { pin } = self.native as { pin: number };
    if (level !== undefined) return after(boardOf(machine).digitalWrite(pin, toNumber(level) !== 0 ? 1 : 0), () => null);
    return boardOf(machine).digitalRead(pin);
  };
  return nativeClass('Pin', (machine, self, args, keywords) => {
    self.native = { pin: pinOf(machine, args[0]) };
    return setUp(machine, self, given(args, keywords, 1, 'mode'), given(args, keywords, 2, 'pull'), keywords.get('value') ?? (isEsp(machine) ? null : (args[3] ?? null)));
  }, {
    value,
    __call__: value,
    on: write(1),
    off: write(0),
    ...(isRp2(vm) ? { high: write(1), low: write(0) } : {}),
    toggle: (machine, [self]) => {
      const board = boardOf(machine);
      const pin = board.pin((self.native as { pin: number }).pin);
      return after(board.put(pin, !pin.latch), () => null);
    },
    init: (machine, [self, ...args], keywords) => setUp(machine, self, given(args, keywords, 0, 'mode'), given(args, keywords, 1, 'pull'), keywords.get('value') ?? null),
    irq: (machine, [self, ...args], keywords) => {
      const board = boardOf(machine);
      const handler = given(args, keywords, 0, 'handler');
      const trigger = toInt(given(args, keywords, 1, 'trigger', (constants.IRQ_FALLING as number) | (constants.IRQ_RISING as number)));
      const [falls, rises] = [(trigger & (constants.IRQ_FALLING as number)) !== 0, (trigger & (constants.IRQ_RISING as number)) !== 0];
      const mode = falls && rises ? 1 : falls ? 2 : 3;
      const pin = board.pin((self.native as { pin: number }).pin);
      return after(board.listen(pin, mode, handler === null ? null : (at) => machine.callAt(handler, [self], at)), () => self);
    },
    __repr__: (_, [self]) => `Pin(${(self.native as { pin: number }).pin})`,
  }, constants);
}

/* ------------------------------ ADC ------------------------------ */

/** ESP32 zayıflatıcısının ölçtüğü en yüksek gerilim (V). */
const ATTENUATION = [1.1, 1.5, 2.2, 3.3] as const;
/** RP2040'ın içindeki sıcaklık algılayıcısı (kanal 4) 27 °C'de 0,706 V verir. */
const INNER_SENSOR = 0.706;

const adcClass = (vm: PythonMachine): Class => {
  const fraction = (machine: PythonMachine, self: Obj): unknown => {
    const board = boardOf(machine);
    const { pin, scale } = self.native as { pin: number; scale: number };
    if (pin < 0) return INNER_SENSOR / 3.3;
    const steps = 2 ** board.family.readBits;
    return after(board.analogRead(pin), (code) => Math.min(1, ((code as number) / (steps - 1)) * scale));
  };
  return nativeClass('ADC', (machine, self, args, keywords) => {
    const { profile } = boardOf(machine);
    const source = args[0];
    const channel = isRp2(machine) && typeof source === 'number' && source < 5 ? source : null;
    const pin = channel === 4 ? -1 : channel !== null ? (profile.analog[channel] as number) : boardOf(machine).family.name === 'ESP8266' ? (profile.analog[0] as number) : pinOf(machine, source);
    if (pin >= 0 && !profile.analog.includes(pin)) return raise('ValueError', isRp2(machine) ? "Pin doesn't have ADC capabilities" : 'invalid Pin for ADC');
    const esp32 = isEsp(machine) && boardOf(machine).family.name !== 'ESP8266';
    // ESP32'de zayıflatma ayarlanmazsa giriş yaklaşık 1,1 V'ta doyar.
    self.native = { pin, scale: esp32 ? 3.3 / (ATTENUATION[toInt(keywords.get('atten') ?? 0)] as number) : 1 };
    return null;
  }, {
    read_u16: (machine, [self]) => after(fraction(machine, self), (value) => Math.round((value as number) * 65535)),
    ...(isRp2(vm) ? {} : { read: (machine: PythonMachine, [self]: Value[]) => after(fraction(machine, self), (value) => Math.round((value as number) * (boardOf(machine).family.name === 'ESP8266' ? 1023 : 4095))) }),
    read_uv: (machine, [self]) => after(fraction(machine, self), (value) => Math.round(((value as number) * 3.3e6) / (self.native as { scale: number }).scale)),
    atten: (_, [self, choice]) => void ((self.native as { scale: number }).scale = 3.3 / (ATTENUATION[toInt(choice)] ?? 3.3)),
    width: () => null,
  }, { ATTN_0DB: 0, ATTN_2_5DB: 1, ATTN_6DB: 2, ATTN_11DB: 3, WIDTH_9BIT: 9, WIDTH_10BIT: 10, WIDTH_11BIT: 11, WIDTH_12BIT: 12, CORE_TEMP: 4 });
};

/* ------------------------------ PWM ------------------------------ */

interface Pwm {
  pin: number;
  hz: number;
  /** 0 … 65535. */
  duty: number;
}

const pwmClass = (vm: PythonMachine): Class => {
  const apply = (machine: PythonMachine, self: Obj): unknown => {
    const { pin, hz, duty } = self.native as Pwm;
    return hz <= 0 ? null : after(boardOf(machine).analogWrite(pin, duty, 16, hz), () => null);
  };
  const property = (read: (pwm: Pwm) => Value, write: (pwm: Pwm, value: Value) => void) => (machine: PythonMachine, [self, value]: Value[]): unknown => {
    const pwm = self.native as Pwm;
    if (value === undefined) return read(pwm);
    write(pwm, value);
    return apply(machine, self);
  };
  const clamp = (value: number): number => Math.max(0, Math.min(65535, Math.round(value)));
  const setU16 = (pwm: Pwm, value: Value): void => void (pwm.duty = clamp(toInt(value)));
  const setNs = (pwm: Pwm, value: Value): void => void (pwm.duty = clamp(((toInt(value) * pwm.hz) / 1e9) * 65535));
  const set1023 = (pwm: Pwm, value: Value): void => void (pwm.duty = clamp((toInt(value) / 1023) * 65535));
  const configure = (self: Obj, keywords: Keywords): void => {
    const pwm = self.native as Pwm;
    if (keywords.has('freq')) pwm.hz = toNumber(keywords.get('freq'));
    if (keywords.has('duty_u16')) setU16(pwm, keywords.get('duty_u16'));
    if (keywords.has('duty_ns')) setNs(pwm, keywords.get('duty_ns'));
    if (keywords.has('duty')) set1023(pwm, keywords.get('duty'));
  };
  return nativeClass('PWM', (machine, self, args, keywords) => {
    self.native = { pin: pinOf(machine, args[0]), hz: args[1] === undefined ? (isRp2(machine) ? 0 : 5000) : toNumber(args[1]), duty: isEsp(machine) ? 32768 : 0 } satisfies Pwm;
    if (args[2] !== undefined) set1023(self.native as Pwm, args[2]);
    configure(self, keywords);
    return apply(machine, self);
  }, {
    freq: property((pwm) => Math.round(pwm.hz), (pwm, value) => {
      const hz = toNumber(value);
      if (hz < 1) raise('ValueError', 'freq too small');
      pwm.hz = hz;
    }),
    duty_u16: property((pwm) => pwm.duty, setU16),
    duty_ns: property((pwm) => Math.round((pwm.duty / 65535 / pwm.hz) * 1e9), setNs),
    ...(isRp2(vm) ? {} : { duty: property((pwm) => Math.round((pwm.duty / 65535) * 1023), set1023) }),
    init: (machine, [self], keywords) => {
      configure(self, keywords);
      return apply(machine, self);
    },
    deinit: (machine, [self]) => after(boardOf(machine).stopWave(boardOf(machine).pin((self.native as Pwm).pin)), () => null),
  });
};

/* ------------------------------ I²C ve SPI ------------------------------ */

const wireOf = (self: Obj): WireBus => self.native as WireBus;

function i2cClass(vm: PythonMachine, soft: boolean): Class {
  const failure = (): never => osError(isRp2(vm) ? 5 : 19);
  const send = (self: Obj, address: Value, bytes: string, stop: boolean): unknown =>
    after(wireOf(self).write(toInt(address), bytes, stop, Number.POSITIVE_INFINITY), (status) => (status === 0 ? bytes.length : status === 4 ? osError(110) : failure()));
  const fetch = (self: Obj, address: Value, count: number, stop = true): unknown =>
    after(wireOf(self).read(toInt(address), count, stop, Number.POSITIVE_INFINITY), (text) => (count > 0 && text === '' ? failure() : Bytes.of(text as string)));
  /** Yazmaç adresi: `addrsize` bit, büyük uç önce. */
  const register = (memory: Value, keywords: Keywords): string => {
    const size = toInt(keywords.get('addrsize') ?? 8) / 8;
    return Array.from({ length: size }, (_, at) => String.fromCharCode((toInt(memory) >> (8 * (size - 1 - at))) & 0xff)).join('');
  };
  return nativeClass(soft ? 'SoftI2C' : 'I2C', (machine, self, args, keywords) => {
    const board = boardOf(machine);
    const id = soft ? 0 : toInt(given(args, keywords, 0, 'id', 0));
    const [scl, sda] = [given(args, keywords, soft ? 0 : 1, 'scl'), given(args, keywords, soft ? 1 : 2, 'sda')];
    const wire = board.wires[Math.min(id === -1 ? 0 : id, board.wires.length - 1)] as WireBus;
    self.native = wire;
    wire.setClock(toNumber(keywords.get('freq') ?? 400_000));
    return after(wire.begin(sda === null ? -1 : pinOf(machine, sda), scl === null ? -1 : pinOf(machine, scl)), () => null);
  }, {
    scan: (_, [self]) =>
      co((function* () {
        const found: number[] = [];
        for (let address = 8; address < 120; address++) {
          let status = wireOf(self).write(address, '', true);
          while (status instanceof Pending) status = status.resume(yield status.wait);
          if (status === 0) found.push(address);
        }
        return new List(found);
      })()),
    writeto: (machine, [self, address, data, stop = true]) => send(self, address, new Bytes(bytesOf(machine, data)).text, stop !== false),
    readfrom: (_, [self, address, count, stop = true]) => fetch(self, address, toInt(count), stop !== false),
    readfrom_into: (_, [self, address, buffer]) => after(fetch(self, address, (buffer as Bytes).data.length), (bytes) => void (buffer as Bytes).data.set((bytes as Bytes).data)),
    writeto_mem: (machine, [self, address, memory, data], keywords) => after(send(self, address, register(memory, keywords) + new Bytes(bytesOf(machine, data)).text, true), () => null),
    readfrom_mem: (_, [self, address, memory, count], keywords) => after(send(self, address, register(memory, keywords), false), () => fetch(self, address, toInt(count))),
    readfrom_mem_into: (_, [self, address, memory, buffer], keywords) =>
      after(send(self, address, register(memory, keywords), false), () => after(fetch(self, address, (buffer as Bytes).data.length), (bytes) => void (buffer as Bytes).data.set((bytes as Bytes).data))),
    writevto: (machine, [self, address, parts]) => send(self, address, (parts as List).items.map((part) => new Bytes(bytesOf(machine, part)).text).join(''), true),
    init: () => null,
    deinit: () => null,
  });
}

function spiClass(soft: boolean): Class {
  const transfer = (machine: PythonMachine, bytes: string): unknown => boardOf(machine).spi.transfer(bytes);
  return nativeClass(soft ? 'SoftSPI' : 'SPI', (machine, _self, args, keywords) => {
    const { spi, profile } = boardOf(machine);
    const pick = (name: string, home: number): number => (keywords.get(name) ?? null) === null ? home : pinOf(machine, keywords.get(name));
    const [, mosi, miso, sck] = profile.spi ?? [-1, -1, -1, -1];
    spi.setPins(-1, pick('mosi', mosi), pick('miso', miso), pick('sck', sck));
    spi.configure(toNumber(given(args, keywords, soft ? 0 : 1, 'baudrate', 1_000_000)), toInt(keywords.get('firstbit') ?? 0) === 0, toInt(keywords.get('polarity') ?? 0) * 2 + toInt(keywords.get('phase') ?? 0));
    return after(spi.begin(), () => null);
  }, {
    write: (machine, [, data]) => after(transfer(machine, new Bytes(bytesOf(machine, data)).text), () => null),
    read: (machine, [, count, fill = 0]) => after(transfer(machine, String.fromCharCode(toInt(fill)).repeat(toInt(count))), (text) => Bytes.of(text as string)),
    readinto: (machine, [, buffer, fill = 0]) => after(transfer(machine, String.fromCharCode(toInt(fill)).repeat((buffer as Bytes).data.length)), (text) => void (buffer as Bytes).data.set(Bytes.of(text as string).data)),
    write_readinto: (machine, [, data, buffer]) => after(transfer(machine, new Bytes(bytesOf(machine, data)).text), (text) => void (buffer as Bytes).data.set(Bytes.of(text as string).data)),
    init: () => null,
    deinit: () => null,
  }, { MSB: 0, LSB: 1 });
}

/* ------------------------------ zamanlayıcı ve seri kapı ------------------------------ */

const timerClass = (): Class => {
  const start = (machine: PythonMachine, self: Obj, args: readonly Value[], keywords: Keywords): unknown => {
    const board = boardOf(machine);
    (self.native as Repeater | null) && ((self.native as Repeater).active = false);
    const callback = given(args, keywords, 2, 'callback');
    const hz = keywords.get('freq') ?? null;
    if (callback === null) return null;
    const period = hz === null ? toInt(given(args, keywords, 1, 'period', 1000)) * MS : 1e12 / toNumber(hz);
    const repeater: Repeater = { period, active: true };
    self.native = repeater;
    const run = (at: number): void => machine.callAt(callback, [self], at);
    return board.commit(() => {
      if (toInt(given(args, keywords, 0, 'mode', 1)) === 0) {
        board.later(machine.time + period, (at) => {
          if (!repeater.active) return;
          repeater.active = false;
          run(at);
        }, true);
      } else board.every(repeater, run);
      return null;
    });
  };
  return nativeClass('Timer', (machine, self, _args, keywords) => (keywords.size > 0 ? start(machine, self, [], keywords) : null), {
    init: (machine, [self, ...args], keywords) => start(machine, self, args, keywords),
    deinit: (_, [self]) => void (self.native !== null && ((self.native as Repeater).active = false)),
  }, { ONE_SHOT: 0, PERIODIC: 1 });
};

/** Satır sonuna (ya da `most` bayta) kadar okur; süre dolunca eldekini verir. */
const readUntil = (machine: PythonMachine, line: SerialLine, done: (text: string) => boolean, timeoutPs: number): unknown =>
  co((function* (): Generator<Wait, string, boolean> {
    let text = '';
    const end = machine.time + timeoutPs;
    for (;;) {
      while (line.available() > 0) {
        let byte = line.read();
        while (byte instanceof Pending) byte = byte.resume(yield byte.wait);
        text += String.fromCharCode(byte as number);
        if (done(text)) return text;
      }
      if (machine.time >= end) return text;
      yield { until: Math.min(end, machine.time + MS / 2) };
    }
  })());

/** input(): seri kapıdan bir satır; yazılanlar gerçek karttaki gibi geri yansıtılmaz. */
export const readLine = (machine: PythonMachine): unknown => {
  const { lines, extras } = boardOf(machine);
  // "\r\n" ile biten satırın ikinci işareti sıradaki satırı boş göstermez.
  const returned = extras.get('input-return') === true;
  const own = (text: string): string => (returned ? text.replace(/^\n/, '') : text);
  return after(readUntil(machine, lines[0] as SerialLine, (text) => /[\r\n]$/.test(own(text)), Number.POSITIVE_INFINITY), (text) => {
    extras.set('input-return', (text as string).endsWith('\r'));
    return new TextDecoder().decode(Bytes.of(own(text as string).replace(/[\r\n]+$/, '')).data);
  });
};

const uartClass = (): Class => {
  const lineOf = (self: Obj): SerialLine => (self.native as { line: SerialLine }).line;
  const answer = (text: unknown): Value => (text === '' ? null : Bytes.of(text as string));
  const waits = (self: Obj): number => (self.native as { timeout: number }).timeout * MS;
  return nativeClass('UART', (machine, self, args, keywords) => {
    const board = boardOf(machine);
    const { uarts } = board.profile;
    const wired = uarts.filter((uart) => uart.tx >= 0);
    const home = wired[Math.min(toInt(args[0] ?? 0), wired.length - 1)] ?? { rx: -1, tx: -1 };
    const [tx, rx] = [keywords.get('tx') ?? null, keywords.get('rx') ?? null];
    const pins = { tx: tx === null ? home.tx : pinOf(machine, tx), rx: rx === null ? home.rx : pinOf(machine, rx) };
    const known = uarts.findIndex((uart) => uart.tx === pins.tx && uart.rx === pins.rx && uart.tx >= 0);
    const line = known > 0 ? (board.lines[known] as SerialLine) : board.softSerial(pins.rx, pins.tx);
    self.native = { line, timeout: toNumber(keywords.get('timeout') ?? 0) };
    return after(line.begin(toNumber(given(args, keywords, 1, 'baudrate', 9600)), pins.rx, pins.tx), () => null);
  }, {
    write: (machine, [self, data]) => {
      const bytes = new Bytes(bytesOf(machine, data)).text;
      return after(lineOf(self).put(bytes), () => bytes.length);
    },
    any: (_, [self]) => lineOf(self).available(),
    read: (machine, [self, count = null]) => after(readUntil(machine, lineOf(self), (text) => count !== null && text.length >= toInt(count), waits(self)), answer),
    readline: (machine, [self]) => after(readUntil(machine, lineOf(self), (text) => text.endsWith('\n'), waits(self)), answer),
    readinto: (machine, [self, buffer]) => after(readUntil(machine, lineOf(self), (text) => text.length >= (buffer as Bytes).data.length, waits(self)), (text) => ((buffer as Bytes).data.set(Bytes.of(text as string).data), (text as string).length)),
    flush: () => null,
    init: () => null,
    deinit: () => null,
  });
};

/* ------------------------------ machine ------------------------------ */

/** Darbenin başlamasını ve bitmesini bekler; −2: hiç başlamadı, −1: bitmedi. */
function* pulse(machine: PythonMachine, pin: number, level: number, timeoutPs: number): Generator<Wait, number, boolean> {
  yield { until: machine.time };
  if (boardOf(machine).level(pin) !== level && !(yield { until: machine.time + timeoutPs, pin, level })) return -2;
  const start = machine.time;
  if (!(yield { until: machine.time + timeoutPs, pin, level: 1 - level })) return -1;
  return Math.round((machine.time - start) / US);
}

export function machineModule(vm: PythonMachine): Record<string, Value> {
  const { family } = boardOf(vm);
  return {
    Pin: pinClass(vm),
    ADC: adcClass(vm),
    PWM: pwmClass(vm),
    I2C: i2cClass(vm, false),
    SoftI2C: i2cClass(vm, true),
    SPI: spiClass(false),
    SoftSPI: spiClass(true),
    Timer: timerClass(),
    UART: uartClass(),
    RTC: nativeClass('RTC', (_, self) => void (self.native = 0), {
      datetime: (machine, [self, set]) => {
        if (set !== undefined) {
          const [year, month, day, , hour, minute, second] = (set as Tuple).items.map(toInt) as [number, number, number, number, number, number, number];
          self.native = Date.UTC(year, month - 1, day, hour, minute, second) - BOOT - (machine.time - machine.epoch) / 1e9;
          return null;
        }
        const date = new Date(BOOT + (self.native as number) + (machine.time - machine.epoch) / 1e9);
        return new Tuple([date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), (date.getUTCDay() + 6) % 7, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds() * 1000]);
      },
    }),
    WDT: nativeClass('WDT', () => null, { feed: () => null }),
    ...functions({
      freq: () => family.clock,
      reset: (machine) => {
        const board = boardOf(machine);
        return board.commit(() => {
          board.later(machine.time, () => board.reset());
          return new Pending({ until: Number.POSITIVE_INFINITY }, () => null);
        });
      },
      unique_id: () => Bytes.of('\xe6\x61\x64\x08\x43\x2a\x5c\x27'),
      lightsleep: (machine, [ms = 0]) => pause(machine, toInt(ms) * MS),
      idle: () => null,
      time_pulse_us: (machine, [pin, level, timeout = 1_000_000]) => co(pulse(machine, pinOf(machine, pin), toInt(level), toNumber(timeout) * US)),
      disable_irq: (machine) => (boardOf(machine).mask(true), 0),
      enable_irq: (machine) => after(boardOf(machine).mask(false), () => null),
    }),
  };
}

/* ------------------------------ algılayıcı ve LED modülleri ------------------------------ */

const dhtClass = (name: 'DHT11' | 'DHT22'): Class => {
  const read = (self: Obj): number[] => (self.native as { bytes: number[] }).bytes;
  const scaled = (high: number, low: number): Float => new Float((((high & 0x7f) << 8) | low) * (high & 0x80 ? -0.1 : 0.1));
  return nativeClass(name, (machine, self, [pin]) => void (self.native = { pin: pinOf(machine, pin), bytes: [0, 0, 0, 0, 0] }), {
    measure: (machine, [self]) =>
      after(co(dhtFrame(boardOf(machine), (self.native as { pin: number }).pin, name === 'DHT11' ? 20_000 : 1100)), (text) => {
        if (text === '') return osError(110);
        const bytes = [...Bytes.of(text as string).data] as [number, number, number, number, number];
        if (((bytes[0] + bytes[1] + bytes[2] + bytes[3]) & 0xff) !== bytes[4]) return raise('Exception', 'checksum error');
        (self.native as { bytes: number[] }).bytes = bytes;
        return null;
      }),
    humidity: (_, [self]) => (name === 'DHT11' ? read(self)[0] : scaled(read(self)[0] as number, read(self)[1] as number)),
    temperature: (_, [self]) => (name === 'DHT11' ? read(self)[2] : scaled(read(self)[2] as number, read(self)[3] as number)),
  });
};

const neoPixelClass = (): Class =>
  nativeClass('NeoPixel', (machine, self, args, keywords) => {
    const size = toInt(given(args, keywords, 2, 'bpp', 3));
    self.native = { pin: pinOf(machine, args[0]), size, data: new Uint8Array(size * toInt(args[1])) };
    self.dict.set('n', toInt(args[1]));
  }, {
    __len__: (_, [self]) => self.dict.get('n'),
    __setitem__: (machine, [self, at, color]) => {
      const { size, data } = self.native as { size: number; data: Uint8Array };
      const count = data.length / size;
      const place = toInt(at) < 0 ? toInt(at) + count : toInt(at);
      if (place < 0 || place >= count) return raise('IndexError', 'index out of range');
      const [red = 0, green = 0, blue = 0, white = 0] = [...bytesOf(machine, color)];
      data.set([green, red, blue, white].slice(0, size), place * size);
      return true;
    },
    __getitem__: (_, [self, at]) => {
      const { size, data } = self.native as { size: number; data: Uint8Array };
      const from = toInt(at) * size;
      const [green, red, blue, white] = data.slice(from, from + size);
      return new Tuple(size === 4 ? [red, green, blue, white] : [red, green, blue]);
    },
    fill: (machine, [self, color]) => {
      const { size, data } = self.native as { size: number; data: Uint8Array };
      const [red = 0, green = 0, blue = 0, white = 0] = [...bytesOf(machine, color)];
      for (let from = 0; from < data.length; from += size) data.set([green, red, blue, white].slice(0, size), from);
      return null;
    },
    write: (machine, [self]) => {
      const { pin, data } = self.native as { pin: number; data: Uint8Array };
      return after(sendPixels(boardOf(machine).vm, pin, data.slice()), () => null);
    },
  });

const oneWireClass = (): Class => {
  const pin = (self: Obj): number => (self.native as { pin: number }).pin;
  return nativeClass('OneWire', (machine, self, [target]) => void (self.native = { pin: pinOf(machine, target) }), {
    reset: (machine, [self]) => after(co(oneWireReset(boardOf(machine), pin(self))), (found) => found === 1),
    readbyte: (machine, [self]) => co(oneWireRead(boardOf(machine), pin(self), 8)),
    readbit: (machine, [self]) => co(oneWireRead(boardOf(machine), pin(self), 1)),
    writebyte: (machine, [self, value]) => after(co(oneWireWrite(boardOf(machine), pin(self), toInt(value), 8, false)), () => null),
    writebit: (machine, [self, value]) => after(co(oneWireWrite(boardOf(machine), pin(self), toInt(value) & 1, 1, false)), () => null),
  }, { SEARCH_ROM: 0xf0, MATCH_ROM: 0x55, SKIP_ROM: 0xcc });
};

/* ------------------------------ framebuf ------------------------------ */

/** Biçimler: dikey sekizli tek renk, 565 renk, yatay sekizli tek renk (en anlamlı bit solda). */
const [MONO_VLSB, RGB565, MONO_HLSB] = [0, 1, 3];

class Canvas {
  readonly buffer: Bytes;
  readonly width: number;
  readonly height: number;
  readonly format: number;
  constructor(buffer: Bytes, width: number, height: number, format: number) {
    this.buffer = buffer;
    this.width = width;
    this.height = height;
    this.format = format;
  }
  set(x: number, y: number, color: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const { data } = this.buffer;
    if (this.format === RGB565) {
      const at = 2 * (y * this.width + x);
      data[at] = color & 0xff;
      data[at + 1] = (color >> 8) & 0xff;
      return;
    }
    const at = this.format === MONO_VLSB ? (y >> 3) * this.width + x : y * Math.ceil(this.width / 8) + (x >> 3);
    const bit = this.format === MONO_VLSB ? 1 << (y & 7) : 0x80 >> (x & 7);
    data[at] = color ? (data[at] as number) | bit : (data[at] as number) & ~bit;
  }
  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    const { data } = this.buffer;
    if (this.format === RGB565) return (data[2 * (y * this.width + x)] as number) | ((data[2 * (y * this.width + x) + 1] as number) << 8);
    if (this.format === MONO_VLSB) return ((data[(y >> 3) * this.width + x] as number) >> (y & 7)) & 1;
    return ((data[y * Math.ceil(this.width / 8) + (x >> 3)] as number) >> (7 - (x & 7))) & 1;
  }
  fill(x: number, y: number, width: number, height: number, color: number): void {
    for (let row = Math.max(0, y); row < Math.min(this.height, y + height); row++) for (let column = Math.max(0, x); column < Math.min(this.width, x + width); column++) this.set(column, row, color);
  }
  line(x0: number, y0: number, x1: number, y1: number, color: number): void {
    const [dx, dy] = [Math.abs(x1 - x0), -Math.abs(y1 - y0)];
    let [x, y, error] = [x0, y0, dx + dy];
    for (;;) {
      this.set(x, y, color);
      if (x === x1 && y === y1) return;
      const twice = 2 * error;
      if (twice >= dy) {
        error += dy;
        x += x0 < x1 ? 1 : -1;
      }
      if (twice <= dx) {
        error += dx;
        y += y0 < y1 ? 1 : -1;
      }
    }
  }
}

const canvasOf = (self: Obj): Canvas => self.native as Canvas;
const whole = (values: readonly Value[]): number[] => values.map((value) => (typeof value === 'number' ? value : Math.trunc(toNumber(value))));

const frameBufferClass = (): Class =>
  nativeClass('FrameBuffer', (_, self, [buffer, width, height, format]) => {
    const canvas = new Canvas(buffer, toInt(width), toInt(height), toInt(format));
    const needed = canvas.format === RGB565 ? 2 * canvas.width * canvas.height : canvas.format === MONO_VLSB ? canvas.width * Math.ceil(canvas.height / 8) : Math.ceil(canvas.width / 8) * canvas.height;
    if (canvas.buffer.data.length < needed) raise('ValueError', 'buffer too small');
    self.native = canvas;
  }, {
    fill: (_, [self, color]) => void canvasOf(self).fill(0, 0, canvasOf(self).width, canvasOf(self).height, toInt(color)),
    pixel: (_, [self, x, y, color]) => (color === undefined ? canvasOf(self).get(toInt(x), toInt(y)) : void canvasOf(self).set(toInt(x), toInt(y), toInt(color))),
    hline: (_, [self, ...args]) => {
      const [x, y, width, color] = whole(args) as [number, number, number, number];
      canvasOf(self).fill(x, y, width, 1, color);
      return null;
    },
    vline: (_, [self, ...args]) => {
      const [x, y, height, color] = whole(args) as [number, number, number, number];
      canvasOf(self).fill(x, y, 1, height, color);
      return null;
    },
    line: (_, [self, ...args]) => {
      const [x0, y0, x1, y1, color] = whole(args) as [number, number, number, number, number];
      canvasOf(self).line(x0, y0, x1, y1, color);
      return null;
    },
    rect: (_, [self, ...args]) => {
      const [x, y, width, height, color, solid = 0] = whole(args) as [number, number, number, number, number, number?];
      const canvas = canvasOf(self);
      if (solid) canvas.fill(x, y, width, height, color);
      else {
        canvas.fill(x, y, width, 1, color);
        canvas.fill(x, y + height - 1, width, 1, color);
        canvas.fill(x, y, 1, height, color);
        canvas.fill(x + width - 1, y, 1, height, color);
      }
      return null;
    },
    fill_rect: (_, [self, ...args]) => {
      const [x, y, width, height, color] = whole(args) as [number, number, number, number, number];
      canvasOf(self).fill(x, y, width, height, color);
      return null;
    },
    ellipse: (_, [self, ...args]) => {
      const [x, y, rx, ry, color, solid = 0] = whole(args) as [number, number, number, number, number, number?];
      const inside = (dx: number, dy: number): boolean => (dx * dx) / ((rx + 0.5) * (rx + 0.5)) + (dy * dy) / ((ry + 0.5) * (ry + 0.5)) <= 1;
      for (let dy = -ry; dy <= ry; dy++) {
        for (let dx = -rx; dx <= rx; dx++) {
          if (!inside(dx, dy)) continue;
          const edge = !inside(dx + 1, dy) || !inside(dx - 1, dy) || !inside(dx, dy + 1) || !inside(dx, dy - 1);
          if (solid || edge) canvasOf(self).set(x + dx, y + dy, color);
        }
      }
      return null;
    },
    text: (_, [self, text, x, y, color = 1]) => {
      const canvas = canvasOf(self);
      [...(text as string)].forEach((letter, index) => {
        // 8×8 karelerde 5×7 harfler.
        glyph(letter.codePointAt(0) as number).forEach((bits, column) => {
          for (let row = 0; row < 8; row++) if ((bits >> row) & 1) canvas.set(toInt(x) + 8 * index + 1 + column, toInt(y) + row, toInt(color));
        });
      });
      return null;
    },
    scroll: (_, [self, dx, dy]) => {
      const canvas = canvasOf(self);
      const old = new Canvas(new Bytes(canvas.buffer.data.slice()), canvas.width, canvas.height, canvas.format);
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const [fromX, fromY] = [x - toInt(dx), y - toInt(dy)];
          if (fromX >= 0 && fromY >= 0 && fromX < canvas.width && fromY < canvas.height) canvas.set(x, y, old.get(fromX, fromY));
        }
      }
      return null;
    },
    blit: (_, [self, source, x, y, key = -1]) => {
      const [target, from] = [canvasOf(self), canvasOf(source)];
      for (let row = 0; row < from.height; row++) {
        for (let column = 0; column < from.width; column++) {
          const color = from.get(column, row);
          if (color !== toInt(key)) target.set(toInt(x) + column, toInt(y) + row, color);
        }
      }
      return null;
    },
  });

export const HARDWARE_MODULES: Readonly<Record<string, (vm: PythonMachine) => Record<string, Value>>> = {
  machine: machineModule,
  dht: () => ({ DHT11: dhtClass('DHT11'), DHT22: dhtClass('DHT22') }),
  neopixel: () => ({ NeoPixel: neoPixelClass() }),
  onewire: () => ({ OneWire: oneWireClass() }),
  framebuf: () => ({ FrameBuffer: frameBufferClass(), MONO_VLSB, MVLSB: MONO_VLSB, RGB565, MONO_HLSB }),
  esp32: () => functions({ hall_sensor: () => 0, raw_temperature: () => 127, wake_on_ext0: () => null }),
};

export { Native };
