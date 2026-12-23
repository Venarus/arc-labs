/**
 * Gerçek zamanlı saatler: DS1307, DS3231, PCF8563 (I²C) ve DS1302 (üç telli), bunlarla kurulu modüller.
 *
 * Takvim, benzetim zamanıyla ilerler; bilgisayarın saati okunmaz, sonuç her çalıştırmada aynıdır. Parça
 * fabrikadan çıktığı gibi başlar (saat ayarsız); `clockSet` açılırsa `initialTime` anından yürür. Besleme
 * kesildiğinde saat, VBAT ucunda pil varsa sürer, yoksa ayarını yitirir.
 */

import type { I2cTarget } from '../../digital/buses.ts';
import type { ChipIo, ChipPart } from '../../digital/chipDevice.ts';
import { registerTarget, serveI2c } from '../../digital/protocols/i2c.ts';
import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import { BUS_PULL, busPulls } from './busSensors.ts';
import { booleanParam, numberParam } from './helpers.ts';
import { eepromTarget } from './memories.ts';
import { chip } from './part.ts';

const TESTS = ['tests/models/clocks.test.ts'];
const SECOND = 1_000_000_000_000;
const FACTORY = Date.UTC(2000, 0, 1) / 1000;
/** Yedek beslemenin saati ayakta tuttuğu en düşük gerilim (V). */
const BACKUP_VOLTS = 2;

const CLOCK_PARAMETERS: ParameterSpec[] = [
  booleanParam('clockSet', 'Saat önceden ayarlı: takvim `initialTime` anından yürür. Kapalıyken parça ayarsızdır.', false),
  { name: 'initialTime', type: 'string', default: '2026-01-01T12:00:00', description: 'Saat önceden ayarlıysa başlangıç anı (YYYY-AA-GGTSS:DD:SS).' },
];
const CLOCK_LIMITS = [
  'Takvim benzetim zamanıyla ilerler; bilgisayarın saati okunmaz ve kristal hatası (ppm) modellenmez.',
];

/* ------------------------------------------------------------------ */
/* Takvim                                                               */
/* ------------------------------------------------------------------ */

type FieldName = 'second' | 'minute' | 'hour' | 'weekday' | 'day' | 'month' | 'year';
type Fields = Record<FieldName, number>;

/** Benzetim zamanıyla yürüyen takvim (1970'ten beri saniye). */
class Calendar {
  running = false;
  /** Haftanın günü ayrı bir sayaçtır: kullanıcının yazdığı değerden devam eder. */
  private shift = 0;
  private base = FACTORY;
  /** `base` saniyesinin başladığı an (ps). */
  origin = 0;
  private readonly io: ChipIo;

  constructor(io: ChipIo) {
    this.io = io;
  }

  get epoch(): number {
    return this.running ? this.base + Math.floor((this.io.timePs - this.origin) / SECOND) : this.base;
  }

  /** Bir sonraki saniyenin başı (ps). */
  get next(): number {
    return this.origin + (Math.floor((this.io.timePs - this.origin) / SECOND) + 1) * SECOND;
  }

  /** `restart`: saniye baştan başlar (bölücü zinciri sıfırlanır). */
  set(epoch: number, restart = true): void {
    if (restart || !this.running) this.origin = this.io.timePs;
    else this.origin = this.next - SECOND;
    this.base = epoch;
  }

  run(on: boolean): void {
    if (on === this.running) return;
    this.base = this.epoch;
    this.origin = this.io.timePs;
    this.running = on;
  }

  get fields(): Fields {
    const epoch = this.epoch;
    const date = new Date(epoch * 1000);
    return {
      second: date.getUTCSeconds(),
      minute: date.getUTCMinutes(),
      hour: date.getUTCHours(),
      weekday: (((date.getUTCDay() + this.shift) % 7) + 7) % 7,
      day: date.getUTCDate(),
      month: date.getUTCMonth() + 1,
      year: date.getUTCFullYear() % 100,
    };
  }

  load(fields: Fields, restart: boolean): void {
    const epoch = Date.UTC(2000 + fields.year, Math.max(1, fields.month) - 1, Math.max(1, fields.day), fields.hour, fields.minute, fields.second) / 1000;
    this.set(epoch, restart);
    this.shift = fields.weekday - new Date(epoch * 1000).getUTCDay();
  }

  get text(): string {
    return new Date(this.epoch * 1000).toISOString().slice(0, 19).replace('T', ' ');
  }
}

const toBcd = (value: number): number => (Math.floor(value / 10) << 4) | (value % 10);
const fromBcd = (byte: number): number => (byte >> 4) * 10 + (byte & 15);

/** Zaman yazmaçları: okuma başında topluca yakalanır, yazılanlar aktarım bitince birlikte geçer. */
class TimeRegisters {
  readonly calendar: Calendar;
  twelve = false;
  private readonly order: readonly FieldName[];
  /** 12 saatlik kip biti. */
  private readonly flag: number;
  private readonly firstWeekday: number;
  private latched: number[] = [];
  private readonly written = new Map<FieldName, number>();

  constructor(calendar: Calendar, order: readonly FieldName[], flag: number, firstWeekday: number) {
    this.calendar = calendar;
    this.order = order;
    this.flag = flag;
    this.firstWeekday = firstWeekday;
  }

  private encode(name: FieldName, value: number): number {
    if (name === 'weekday') return value + this.firstWeekday;
    if (name === 'hour' && this.twelve) return this.flag | (value >= 12 ? 0x20 : 0) | toBcd(value % 12 === 0 ? 12 : value % 12);
    return toBcd(value);
  }

  private decode(name: FieldName, byte: number): number {
    if (name === 'second' || name === 'minute') return fromBcd(byte & 0x7f) % 60;
    if (name === 'weekday') return Math.max(0, (byte & 7) - this.firstWeekday) % 7;
    if (name === 'day') return fromBcd(byte & 0x3f);
    if (name === 'month') return fromBcd(byte & 0x1f);
    if (name === 'year') return fromBcd(byte) % 100;
    this.twelve = this.flag !== 0 && (byte & this.flag) !== 0;
    if (!this.twelve) return fromBcd(byte & 0x3f) % 24;
    return (fromBcd(byte & 0x1f) % 12) + ((byte & 0x20) !== 0 ? 12 : 0);
  }

  capture(): void {
    const fields = this.calendar.fields;
    this.latched = this.order.map((name) => this.encode(name, fields[name]));
  }

  read(index: number): number {
    return this.latched[index] ?? 0;
  }

  write(index: number, byte: number): void {
    this.written.set(this.order[index] as FieldName, byte);
  }

  commit(): void {
    if (this.written.size === 0) return;
    const fields = this.calendar.fields;
    for (const [name, byte] of this.written) fields[name] = this.decode(name, byte);
    this.calendar.load(fields, this.written.has('second'));
    this.written.clear();
  }
}

/** Güç gelişi: ilk açılışta ayarlı/ayarsız başlangıç, sonrakilerde pilin tuttuğu saat. */
function powerUp(io: ChipIo, calendar: Calendar, backup: () => boolean): (factoryRunning: boolean) => boolean {
  let first = true;
  return (factoryRunning) => {
    const start = first || io.timePs === 0;
    first = false;
    if (start && io.flag('clockSet')) {
      const parsed = Date.parse(`${io.text('initialTime')}Z`);
      calendar.set(Number.isFinite(parsed) ? Math.floor(parsed / 1000) : FACTORY);
      calendar.run(true);
      return false;
    }
    if (!start && backup()) return false;
    calendar.running = false;
    calendar.set(FACTORY);
    calendar.run(factoryRunning);
    return true;
  };
}

/** VBAT ucundaki pil ya da modüldeki pil yuvası. */
function backupOf(io: ChipIo, pin: string, module: boolean): () => boolean {
  if (module) return () => io.flag('batteryInstalled');
  if (!io.connected(pin)) return () => false;
  const volts = io.sense(pin);
  return () => volts() >= BACKUP_VOLTS;
}

/**
 * Saniye başına hizalı kare dalga (önce alçak). `setting` sayı dönerse frekans (Hz), mantıksal dönerse
 * sabit düzeydir.
 */
function squareWave(io: ChipIo, pin: string, calendar: Calendar, setting: () => number | boolean): ChipPart {
  if (!io.connected(pin)) return {};
  let armed = -1;
  return {
    reset() {
      armed = -1;
    },
    step() {
      const wanted = setting();
      if (typeof wanted === 'boolean' || !calendar.running) {
        io.set(pin, typeof wanted === 'boolean' ? wanted : true);
        return;
      }
      const half = SECOND / (2 * wanted);
      const index = Math.floor((io.timePs - calendar.origin) / half);
      io.set(pin, index % 2 !== 0);
      const next = calendar.origin + Math.ceil((index + 1) * half);
      if (next !== armed) {
        armed = next;
        io.wakeAt(next);
      }
    },
  };
}

/** Her saniye başında bir kez `run` çağırır. */
function everySecond(io: ChipIo, calendar: Calendar, run: () => void): ChipPart {
  let armed = -1;
  return {
    reset() {
      armed = -1;
    },
    step() {
      if (armed >= 0 && io.timePs >= armed && calendar.running) run();
      const next = calendar.running ? calendar.next : -1;
      if (next !== armed) {
        armed = next;
        if (next >= 0) io.wakeAt(next);
      }
    },
  };
}

/** Aynı hatta iki I²C aygıtı (saat + EEPROM): adresi tanıyan yanıt verir. */
function both(first: I2cTarget, second: I2cTarget): I2cTarget {
  let active: I2cTarget | null = null;
  return {
    matches: (address) => first.matches(address) || second.matches(address),
    start(read, address) {
      const chosen = first.matches(address) ? first : second;
      if (active !== null && active !== chosen) active.stop?.();
      active = chosen;
      chosen.start?.(read, address);
    },
    write: (byte) => (active === null ? false : active.write(byte)),
    read: () => active?.read() ?? 0xff,
    stop() {
      active?.stop?.();
      active = null;
    },
  };
}

const WEEKDAY_FOURTH: readonly FieldName[] = ['second', 'minute', 'hour', 'weekday', 'day', 'month', 'year'];
const MODULE_PARAMETERS: ParameterSpec[] = [
  booleanParam('batteryInstalled', 'Modüldeki pil takılı: besleme kesilince saat sürer.', true),
  numberParam('writeTime', 's', 'EEPROM sayfa yazma süresi.', { default: 5e-3, min: 0 }),
  { name: 'contents', type: 'string', default: '', description: 'EEPROM başlangıç içeriği (Intel HEX ya da onaltılık baytlar).' },
  BUS_PULL,
];
const MODULE_LIMITS = [...CLOCK_LIMITS, 'Modüldeki AT24C32 EEPROM’u da yanıt verir; pilin boşalması modellenmez.'];

/* ------------------------------------------------------------------ */
/* DS1307                                                               */
/* ------------------------------------------------------------------ */

function ds1307(module: boolean): ComponentSimulationModel {
  return chip({
    id: module ? 'ds1307-module' : 'ds1307',
    aliases: module ? ['ds1307-rtc-module', 'tiny-rtc'] : [],
    tr: module ? 'Gerçek zamanlı saat modülü (DS1307 + AT24C32)' : 'Gerçek zamanlı saat (DS1307)',
    en: module ? 'Real-time clock module (DS1307 + AT24C32)' : 'Real-time clock (DS1307)',
    category: module ? 'module' : 'digital-ic',
    pins: module
      ? 'vcc:p gnd:g sda:c scl:c sqw=sq|sqw_out:d bat=vbat:a? ds:a?'
      : 'x1:a? x2:a? vbat=bat:a? gnd:g sda:c scl:c sqw=sqw_out:d vcc:p',
    supply: [4.5, 5, 1.5e-3],
    params: [...CLOCK_PARAMETERS, ...(module ? MODULE_PARAMETERS : [])],
    limits: module
      ? [...MODULE_LIMITS, 'DS ucu (boş DS18B20 yuvası) yalnızca iki soketi birbirine bağlar.']
      : [...CLOCK_LIMITS, 'X1–X2 arasına kristal bağlanmazsa osilatör çalışmaz ve saat ilerlemez.'],
    check: 'CH biti, BCD takvim, 12/24 saat, SQW frekansları ve 56 baytlık RAM; Arduino Wire ile denendi.',
    tests: TESTS,
    build(p) {
      if (module) busPulls(p, 'vcc');
    },
    program(io) {
      const calendar = new Calendar(io);
      const times = new TimeRegisters(calendar, WEEKDAY_FOURTH, 0x40, 1);
      const restore = powerUp(io, calendar, backupOf(io, module ? 'bat' : 'vbat', module));
      const crystal = module || (io.connected('x1') && io.connected('x2'));
      const ram = new Uint8Array(56);
      let halted = true;
      let control = 0x03;
      const target = registerTarget({
        address: () => 0x68,
        start() {
          times.commit();
          times.capture();
        },
        stop: () => times.commit(),
        next: (register) => (register + 1) & 0x3f,
        read(register) {
          if (register === 0) return times.read(0) | (halted ? 0x80 : 0);
          if (register < 7) return times.read(register);
          return register === 7 ? control : (ram[register - 8] as number);
        },
        write(register, value) {
          if (register === 0) {
            halted = (value & 0x80) !== 0;
            calendar.run(!halted && crystal);
          }
          if (register < 7) times.write(register, value);
          else if (register === 7) control = value & 0x93;
          else ram[register - 8] = value;
        },
      });
      const eeprom = module ? eepromTarget(io, { size: 4096, page: 32, pointerBytes: 2, address: () => 0x50, locked: () => false }) : null;
      serveI2c(io, eeprom === null ? target : both(target, eeprom.target));
      io.attach(squareWave(io, 'sqw', calendar, () => ((control & 0x10) !== 0 ? [1, 4096, 8192, 32768][control & 3] as number : (control & 0x80) !== 0)));
      return {
        reset() {
          if (!restore(false)) {
            halted = false;
            return;
          }
          halted = true;
          control = 0x03;
          ram.fill(0);
        },
        describe: () => ({ time: calendar.text, running: calendar.running, ...eeprom?.describe() }),
      };
    },
  });
}

/* ------------------------------------------------------------------ */
/* DS3231                                                               */
/* ------------------------------------------------------------------ */

function ds3231(module: boolean): ComponentSimulationModel {
  return chip({
    id: module ? 'ds3231-module' : 'ds3231',
    aliases: module ? ['ds3231-rtc-module', 'zs-042'] : ['rtc-ds3231'],
    tr: module ? 'Gerçek zamanlı saat modülü (DS3231 + AT24C32)' : 'Sıcaklık denkleştirmeli gerçek zamanlı saat (DS3231)',
    en: module ? 'Real-time clock module (DS3231 + AT24C32)' : 'Temperature-compensated real-time clock (DS3231)',
    category: module ? 'module' : 'digital-ic',
    pins: module
      ? 'k32=32k|32khz:d sqw=int_sqw:d scl:c sda:c vcc:p gnd:g'
      : 'k32=32khz|32k:d vcc:p sqw=int_sqw:d rst:c+? gnd:g vbat=bat:a? sda:c scl:c',
    supply: [2.3, 3.3, 0.2e-3],
    environment: ['temperatureC'],
    params: [...CLOCK_PARAMETERS, ...(module ? MODULE_PARAMETERS : [])],
    limits: [
      ...(module ? MODULE_LIMITS : CLOCK_LIMITS),
      'Yaşlanma yazmacı saklanır ama frekansı değiştirmez; RST ucu ve düğme sıfırlaması modellenmez.',
    ],
    check: 'OSF biti, iki alarm, INT/SQW çıkışı, sıcaklık yazmaçları (0,25 °C) ve takvim; Arduino Wire ile denendi.',
    tests: TESTS,
    build(p) {
      if (module) busPulls(p, 'vcc');
    },
    program(io) {
      const calendar = new Calendar(io);
      const times = new TimeRegisters(calendar, WEEKDAY_FOURTH, 0x40, 1);
      const restore = powerUp(io, calendar, backupOf(io, 'vbat', module));
      const alarms = new Uint8Array(7);
      let control = 0x1c;
      let status = 0x88;
      let aging = 0;
      const hourOf = (byte: number): number =>
        (byte & 0x40) !== 0 ? (fromBcd(byte & 0x1f) % 12) + ((byte & 0x20) !== 0 ? 12 : 0) : fromBcd(byte & 0x3f);
      /** Eşleşme bitleri (bit 7) kapalı olan alanların hepsi tutmalı. */
      const alarm = (offset: number, seconds: boolean): boolean => {
        const now = calendar.fields;
        const bytes = Array.from(alarms.subarray(offset, offset + (seconds ? 4 : 3)));
        const byDay = bytes.pop() as number;
        const hour = bytes.pop() as number;
        const minute = bytes.pop() as number;
        const second = bytes.pop();
        if (second !== undefined && (second & 0x80) === 0 && fromBcd(second & 0x7f) !== now.second) return false;
        if (second === undefined && now.second !== 0) return false;
        if ((minute & 0x80) === 0 && fromBcd(minute & 0x7f) !== now.minute) return false;
        if ((hour & 0x80) === 0 && hourOf(hour & 0x7f) !== now.hour) return false;
        if ((byDay & 0x80) !== 0) return true;
        return (byDay & 0x40) !== 0 ? (byDay & 7) === now.weekday + 1 : fromBcd(byDay & 0x3f) === now.day;
      };
      const temperature = (): number => Math.round(Math.min(127, Math.max(-128, io.number('temperatureC'))) * 4);
      const target = registerTarget({
        address: () => 0x68,
        start() {
          times.commit();
          times.capture();
        },
        stop: () => times.commit(),
        next: (register) => (register + 1) % 0x13,
        read(register) {
          if (register < 7) return times.read(register);
          if (register < 14) return alarms[register - 7] as number;
          if (register === 14) return control;
          if (register === 15) return status;
          if (register === 16) return aging;
          return register === 17 ? (temperature() >> 2) & 0xff : register === 18 ? (temperature() & 3) << 6 : 0;
        },
        write(register, value) {
          if (register < 7) times.write(register, register === 5 ? value & 0x1f : value);
          else if (register < 14) alarms[register - 7] = value;
          // CONV biti dönüşüm bitince (burada hemen) sıfırlanır.
          else if (register === 14) control = value & 0xdf;
          else if (register === 15) status = (status & value & 0x83) | (value & 0x08);
          else if (register === 16) aging = value;
        },
      });
      const eeprom = module ? eepromTarget(io, { size: 4096, page: 32, pointerBytes: 2, address: () => 0x57, locked: () => false }) : null;
      serveI2c(io, eeprom === null ? target : both(target, eeprom.target));
      io.attach(
        everySecond(io, calendar, () => {
          if (alarm(0, true)) status |= 1;
          if (alarm(4, false)) status |= 2;
        }),
      );
      io.attach(
        squareWave(io, 'sqw', calendar, () =>
          (control & 4) === 0 ? ([1, 1024, 4096, 8192][(control >> 3) & 3] as number) : (control & status & 3) === 0,
        ),
      );
      io.attach(squareWave(io, 'k32', calendar, () => ((status & 8) !== 0 ? 32768 : true)));
      return {
        reset() {
          const lost = restore(true);
          control = 0x1c;
          status = lost ? 0x88 : 0x08;
          if (lost) alarms.fill(0);
        },
        describe: () => ({
          time: calendar.text,
          running: calendar.running,
          lostPower: (status & 0x80) !== 0,
          alarm1: (status & 1) !== 0,
          alarm2: (status & 2) !== 0,
          ...eeprom?.describe(),
        }),
      };
    },
  });
}

/* ------------------------------------------------------------------ */
/* PCF8563                                                              */
/* ------------------------------------------------------------------ */

const pcf8563 = chip({
  id: 'pcf8563',
  aliases: ['bm8563'],
  tr: 'Gerçek zamanlı saat (PCF8563)',
  en: 'Real-time clock (PCF8563)',
  category: 'digital-ic',
  pins: 'osci=x1:a? osco=x2:a? int:d gnd=vss:g sda:c scl:c clkout:d vdd=vcc:p',
  supply: [1.8, 3.3, 0.25e-3],
  params: CLOCK_PARAMETERS,
  limits: [...CLOCK_LIMITS, 'OSCI–OSCO arasına kristal bağlanmazsa osilatör çalışmaz ve saat ilerlemez.', 'Yedek pil girişi yoktur; besleme kesilince saat sıfırlanır.'],
  check: 'VL biti, BCD takvim, alarm, geri sayaç ve CLKOUT frekansları; Arduino Wire ile denendi.',
  tests: TESTS,
  program(io) {
    const calendar = new Calendar(io);
    const times = new TimeRegisters(calendar, ['second', 'minute', 'hour', 'day', 'weekday', 'month', 'year'], 0, 0);
    const restore = powerUp(io, calendar, () => false);
    const crystal = io.connected('osci') && io.connected('osco');
    const alarms = new Uint8Array(4);
    const countdown = io.timer();
    let control1 = 0;
    let control2 = 0;
    let low = true;
    let clkout = 0x80;
    let timerControl = 0;
    let timerValue = 0;
    const timerPeriod = (): number => [1 / 4096, 1 / 64, 1, 60][timerControl & 3] as number;
    const armTimer = (): void => {
      if ((timerControl & 0x80) !== 0 && timerValue > 0 && calendar.running) countdown.start(timerValue * timerPeriod());
      else countdown.stop();
    };
    serveI2c(
      io,
      registerTarget({
        address: () => 0x51,
        start() {
          times.commit();
          times.capture();
        },
        stop: () => times.commit(),
        next: (register) => (register + 1) & 15,
        read(register) {
          if (register === 0) return control1;
          if (register === 1) return control2;
          if (register < 9) return times.read(register - 2) | (register === 2 && low ? 0x80 : 0);
          if (register < 13) return alarms[register - 9] as number;
          return register === 13 ? clkout : register === 14 ? timerControl : timerValue;
        },
        write(register, value) {
          if (register === 0) {
            control1 = value & 0xa8;
            calendar.run((value & 0x20) === 0 && crystal);
          } else if (register === 1) control2 = (value & 0x13) | (control2 & value & 0x0c);
          else if (register < 9) {
            if (register === 2) low = (value & 0x80) !== 0;
            times.write(register - 2, value);
          } else if (register < 13) alarms[register - 9] = value;
          else if (register === 13) clkout = value & 0x83;
          else {
            if (register === 14) timerControl = value & 0x83;
            else timerValue = value;
            armTimer();
          }
        },
      }),
    );
    io.attach(
      everySecond(io, calendar, () => {
        const now = calendar.fields;
        if (now.second !== 0) return;
        const wanted = [now.minute, now.hour, now.day, now.weekday];
        const active = Array.from(alarms, (byte, index) => ({ byte, index })).filter((entry) => (entry.byte & 0x80) === 0);
        if (active.length > 0 && active.every(({ byte, index }) => fromBcd(byte & 0x7f) === wanted[index])) control2 |= 8;
      }),
    );
    io.attach(squareWave(io, 'clkout', calendar, () => ((clkout & 0x80) !== 0 ? ([32768, 1024, 32, 1][clkout & 3] as number) : true)));
    return {
      reset() {
        restore(crystal);
        calendar.run(crystal);
        control1 = 0;
        control2 = 0;
        low = !io.flag('clockSet');
        clkout = 0x80;
        alarms.fill(0x80);
        timerControl = 0;
        timerValue = 0;
      },
      step() {
        if (countdown.due()) {
          control2 |= 4;
          armTimer();
        }
        io.set('int', (control2 & (control2 >> 2) & 1) === 0 && (((control2 >> 1) & (control2 >> 3)) & 1) === 0);
      },
      describe: () => ({ time: calendar.text, running: calendar.running, lowVoltage: low, alarm: (control2 & 8) !== 0 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* DS1302                                                               */
/* ------------------------------------------------------------------ */

function ds1302(module: boolean): ComponentSimulationModel {
  return chip({
    id: module ? 'ds1302-module' : 'ds1302',
    aliases: module ? ['ds1302-rtc-module'] : [],
    tr: module ? 'Gerçek zamanlı saat modülü (DS1302)' : 'Üç telli gerçek zamanlı saat (DS1302)',
    en: module ? 'Real-time clock module (DS1302)' : 'Three-wire real-time clock (DS1302)',
    category: module ? 'module' : 'digital-ic',
    pins: module
      ? 'vcc=vcc2:p gnd:g sclk=clk:i- io=dat|i_o:b- ce=rst:i-'
      : 'vcc2=vcc:p x1:a? x2:a? gnd:g ce=rst:i- io=i_o|dat:b- sclk=clk:i- vcc1=bat:a?',
    supply: [2, 5, 0.3e-3],
    logic: { pull: 40e3 },
    params: [...CLOCK_PARAMETERS, ...(module ? [booleanParam('batteryInstalled', 'Modüldeki pil takılı: besleme kesilince saat sürer.', true)] : [])],
    limits: module
      ? CLOCK_LIMITS
      : [...CLOCK_LIMITS, 'X1–X2 arasına kristal bağlanmazsa saat ilerlemez. Haberleşme için VCC2 beslenmelidir; VCC1 yalnız yedektir.', 'Yavaş şarj (trickle) yazmacı saklanır, akım akıtmaz.'],
    check: 'Komut baytı, tekli ve blok aktarım, CH ve WP bitleri, 31 baytlık RAM; shiftOut/shiftIn ile denendi.',
    tests: TESTS,
    program(io) {
      const calendar = new Calendar(io);
      const times = new TimeRegisters(calendar, ['second', 'minute', 'hour', 'day', 'month', 'weekday', 'year'], 0x80, 1);
      const restore = powerUp(io, calendar, backupOf(io, 'vcc1', module));
      const crystal = module || (io.connected('x1') && io.connected('x2'));
      const ram = new Uint8Array(31);
      let halted = true;
      let locked = true;
      let trickle = 0x5c;
      let command = -1;
      /** Geçersiz komut geldi: CE düşene dek hat dinlenmez. */
      let ignored = false;
      let index = 0;
      let bit = 0;
      let value = 0;
      const burst = (): boolean => ((command >> 1) & 31) === 31;
      const inRam = (): boolean => (command & 0x40) !== 0;
      const register = (): number => (burst() ? index : (command >> 1) & 31);
      const load = (): number => {
        const at = register();
        if (inRam()) return ram[at % 31] as number;
        if (at === 0) return times.read(0) | (halted ? 0x80 : 0);
        if (at < 7) return times.read(at);
        return at === 7 ? (locked ? 0x80 : 0) : at === 8 ? trickle : 0;
      };
      const store = (byte: number): void => {
        const at = register();
        if (!inRam() && at === 7) locked = (byte & 0x80) !== 0;
        else if (locked) return;
        else if (inRam()) ram[at % 31] = byte;
        else if (at === 8) trickle = byte;
        else if (at < 7) {
          if (at === 0) {
            halted = (byte & 0x80) !== 0;
            calendar.run(!halted && crystal);
          }
          times.write(at, byte);
        }
      };
      return {
        reset() {
          command = -1;
          bit = 0;
          if (!restore(false)) {
            halted = false;
            return;
          }
          halted = true;
          locked = true;
          ram.fill(0);
        },
        step() {
          if (io.rose('ce')) {
            command = -1;
            ignored = false;
            index = 0;
            bit = 0;
            value = 0;
            times.capture();
          } else if (io.fell('ce')) {
            io.release(['io']);
            times.commit();
          }
          if (!io.high('ce') || ignored) return;
          const reading = command >= 0 && (command & 1) !== 0;
          if (io.rose('sclk') && !reading) {
            if (io.high('io')) value |= 1 << bit;
            if (++bit < 8) return;
            if (command < 0) {
              // Komut baytının 7. biti her zaman 1'dir; değilse aktarım CE düşene dek yok sayılır.
              command = value;
              ignored = (value & 0x80) === 0;
            } else {
              store(value);
              index++;
            }
            bit = 0;
            value = 0;
          } else if (io.fell('sclk') && reading) {
            if (bit === 0) value = load();
            io.set('io', ((value >> bit) & 1) !== 0);
            if (++bit === 8) {
              bit = 0;
              index++;
            }
          }
        },
        describe: () => ({ time: calendar.text, running: calendar.running, writeProtected: locked }),
      };
    },
  });
}

export const CLOCK_MODELS: ComponentSimulationModel[] = [
  ds1307(false),
  ds1307(true),
  ds3231(false),
  ds3231(true),
  pcf8563,
  ds1302(false),
  ds1302(true),
];
