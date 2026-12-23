/**
 * Veri yolundan sürülen giriş/çıkış ve PWM yongaları: PCF8574/8575, MCP23008/017/S17, PCA9685 ve servo kartı.
 */

import type { ChipIo } from '../../digital/chipDevice.ts';
import { registerTarget, serveI2c } from '../../digital/protocols/i2c.ts';
import { bytewise, serveSpi } from '../../digital/protocols/spi.ts';
import type { ComponentSimulationModel } from '../types.ts';
import { numberParam } from './helpers.ts';
import { chip } from './part.ts';

const TESTS = ['tests/models/port-expanders.test.ts'];

const names = (prefix: string, count: number, from = 0): string[] => Array.from({ length: count }, (_, index) => `${prefix}${from + index}`);

/** Bacakların düzeyini sayıya çevirir; belirsiz düzey 0 okunur. */
const levels = (io: ChipIo, pins: readonly string[]): number =>
  pins.reduce((value, pin, index) => (io.high(pin) ? value | (1 << index) : value), 0);

/* ------------------------------------------------------------------ */
/* PCF8574 / PCF8575: yarı çift yönlü kapılar                            */
/* ------------------------------------------------------------------ */

const QUASI_LIMITS = [
  'Yüksek düzey yalnızca zayıf akım kaynağıyla (dirençle) tutulur; yükselen kenardaki kısa süreli güçlü çekme modellenmez.',
  'Kesme ucu, giriş değiştikten 4 µs sonra çekilir; okuma ya da yazma sırasındaki kaybolan kesme koşulları modellenmez.',
];

/** Yarı çift yönlü kapı: 1 yazılan bacak zayıf çekilir ve giriş olarak okunabilir. */
function quasiPort(io: ChipIo, ports: readonly (readonly string[])[], address: () => number) {
  const all = ports.flat();
  const outputs = ports.map(() => 0xff);
  const settle = io.timer();
  const notify = io.timer();
  let reference = all.map(() => true);
  let turn = 0;
  let pulled = false;
  const now = (): boolean[] => all.map((pin) => !io.low(pin));
  const release = (): void => {
    reference = now();
    notify.stop();
    pulled = false;
    io.set('int', true);
  };
  serveI2c(io, {
    matches: (value) => value === address(),
    start: () => {
      turn = 0;
    },
    write(byte) {
      const port = turn++ % ports.length;
      outputs[port] = byte;
      io.setNum([...ports[port]!], byte);
      release();
      settle.start(4e-6);
    },
    read() {
      const value = levels(io, ports[turn++ % ports.length]!);
      release();
      return value;
    },
  });
  return {
    reset() {
      outputs.fill(0xff);
      for (const pin of all) io.set(pin, true);
      release();
      settle.start(4e-6);
    },
    step() {
      if (settle.due()) release();
      if (settle.active) return;
      const changed = now().some((level, index) => level !== reference[index]);
      if (!changed && (pulled || notify.active)) release();
      else if (changed && !pulled && !notify.active) notify.start(4e-6);
      if (notify.due()) {
        pulled = true;
        io.set('int', false);
      }
    },
    describe: () => ({
      outputs: outputs.reduce((value, byte, index) => value + byte * 2 ** (8 * index), 0),
      inputs: ports.reduce((value, port, index) => value + levels(io, port) * 2 ** (8 * index), 0),
      interrupt: pulled,
      i2cAddress: address(),
    }),
  };
}

const pcf8574 = (id: string, base: number, name: string): ComponentSimulationModel =>
  chip({
    id,
    aliases: [`${id}t`],
    tr: `I²C 8 bit giriş/çıkış genişletici (${name})`,
    en: `I²C 8-bit I/O expander (${name})`,
    category: 'digital-ic',
    pins: 'a0..2:i p0..7:c+ vss=gnd:g int:d scl:c sda:c vdd=vcc:p',
    supply: [2.5, 5, 40e-6],
    logic: { ohms: 40, pull: 50e3 },
    limits: QUASI_LIMITS,
    check: 'Yazılan düzeyler, 1 yazılmış bacaktan giriş okuma, adres bacakları ve kesme ucu denendi.',
    tests: TESTS,
    program: (io) => quasiPort(io, [names('p', 8)], () => base | io.num(['a0', 'a1', 'a2'])),
  });

const pcf8575 = chip({
  id: 'pcf8575',
  tr: 'I²C 16 bit giriş/çıkış genişletici (PCF8575)',
  en: 'I²C 16-bit I/O expander (PCF8575)',
  category: 'digital-ic',
  pins: `int:d a1:i a2:i ${names('p0', 8).map((pin) => `${pin}:c+`).join(' ')} vss=gnd:g ${names('p1', 8).map((pin) => `${pin}:c+`).join(' ')} a0:i scl:c sda:c vdd=vcc:p`,
  supply: [2.5, 5, 100e-6],
  logic: { ohms: 40, pull: 50e3 },
  limits: QUASI_LIMITS,
  check: 'İki kapının sırayla yazılması ve okunması, adres bacakları ve kesme ucu denendi.',
  tests: TESTS,
  program: (io) => quasiPort(io, [names('p0', 8), names('p1', 8)], () => 0x20 | io.num(['a0', 'a1', 'a2'])),
});

/* ------------------------------------------------------------------ */
/* MCP23008 / MCP23017 / MCP23S17                                        */
/* ------------------------------------------------------------------ */

const REG = { IODIR: 0, IPOL: 1, GPINTEN: 2, DEFVAL: 3, INTCON: 4, IOCON: 5, GPPU: 6, INTF: 7, INTCAP: 8, GPIO: 9, OLAT: 10 } as const;
const REGISTERS = 11;

interface Bank {
  pins: readonly string[];
  interrupt: string;
}

/** MCP23x yazmaçları, kapıları ve kesmeleri; veri yolundan bağımsızdır. */
class McpPort {
  private readonly io: ChipIo;
  private readonly banks: readonly Bank[];
  readonly registers: Uint8Array[];
  private previous: number[];
  config = 0;

  constructor(io: ChipIo, banks: readonly Bank[]) {
    this.io = io;
    this.banks = banks;
    this.registers = banks.map(() => new Uint8Array(REGISTERS));
    this.previous = banks.map(() => 0);
  }

  get hardwareAddress(): boolean {
    return (this.config & 0x08) !== 0;
  }

  reset(): void {
    this.config = 0;
    this.registers.forEach((registers, bank) => {
      registers.fill(0);
      registers[REG.IODIR] = 0xff;
      this.drive(bank);
      this.previous[bank] = levels(this.io, this.banks[bank]!.pins);
    });
    this.signal();
  }

  /** Yazmaç adresi → kapı ve yazmaç sırası; geçersiz adres null. */
  private locate(address: number): { bank: number; register: number } | null {
    if (this.banks.length === 1) return address < REGISTERS ? { bank: 0, register: address } : null;
    if ((this.config & 0x80) !== 0) {
      const register = address & 0x0f;
      return address < 0x20 && register < REGISTERS ? { bank: address >> 4, register } : null;
    }
    return address < 2 * REGISTERS ? { bank: address & 1, register: address >> 1 } : null;
  }

  next(address: number): number {
    const double = this.banks.length === 2;
    if ((this.config & 0x20) !== 0) return double && (this.config & 0x80) === 0 ? address ^ 1 : address;
    if (!double) return (address + 1) % REGISTERS;
    if ((this.config & 0x80) !== 0) return address === 0x0a ? 0x10 : address >= 0x1a ? 0 : address + 1;
    return (address + 1) % (2 * REGISTERS);
  }

  read(address: number): number {
    const place = this.locate(address);
    if (place === null) return 0;
    const registers = this.registers[place.bank]!;
    if (place.register === REG.IOCON) return this.config;
    if (place.register === REG.GPIO) {
      const value = levels(this.io, this.banks[place.bank]!.pins) ^ registers[REG.IPOL]!;
      this.clear(place.bank);
      return value;
    }
    const value = registers[place.register]!;
    if (place.register === REG.INTCAP) this.clear(place.bank);
    return value;
  }

  write(address: number, value: number): void {
    const place = this.locate(address);
    if (place === null) return;
    const registers = this.registers[place.bank]!;
    if (place.register === REG.IOCON) {
      this.config = value & 0xfe;
      this.signal();
      return;
    }
    if (place.register === REG.INTF || place.register === REG.INTCAP) return;
    registers[place.register === REG.GPIO ? REG.OLAT : place.register] = value;
    if (place.register === REG.IODIR || place.register >= REG.GPPU) this.drive(place.bank);
  }

  step(): void {
    this.banks.forEach((bank, index) => {
      const registers = this.registers[index]!;
      const pins = levels(this.io, bank.pins);
      const compared = registers[REG.INTCON]!;
      const differs = ((pins ^ registers[REG.DEFVAL]!) & compared) | ((pins ^ this.previous[index]!) & ~compared);
      const raised = differs & registers[REG.GPINTEN]!;
      this.previous[index] = pins;
      if (raised === 0 || registers[REG.INTF] !== 0) return;
      registers[REG.INTF] = raised;
      registers[REG.INTCAP] = pins ^ registers[REG.IPOL]!;
      this.signal();
    });
  }

  private clear(bank: number): void {
    if (this.registers[bank]![REG.INTF] === 0) return;
    this.registers[bank]![REG.INTF] = 0;
    this.signal();
    this.io.touch();
  }

  private drive(bank: number): void {
    const registers = this.registers[bank]!;
    this.banks[bank]!.pins.forEach((pin, bit) => {
      const input = ((registers[REG.IODIR]! >> bit) & 1) === 1;
      this.io.pull(pin, input && ((registers[REG.GPPU]! >> bit) & 1) === 1);
      if (input) this.io.release([pin]);
      else this.io.set(pin, ((registers[REG.OLAT]! >> bit) & 1) === 1);
    });
  }

  private signal(): void {
    const raised = this.registers.map((registers) => registers[REG.INTF] !== 0);
    const any = raised.includes(true);
    const [openDrain, activeHigh] = [(this.config & 0x04) !== 0, (this.config & 0x02) !== 0];
    this.banks.forEach((bank, index) => {
      const active = (this.config & 0x40) !== 0 ? any : raised[index]!;
      if (openDrain && !active) this.io.release([bank.interrupt]);
      else this.io.set(bank.interrupt, openDrain ? false : active === activeHigh);
    });
  }
}

const MCP_LIMITS = [
  'Giriş örneklemesi anlıktır; INT ve veri çıkışının süreleri veri sayfasındaki 0,6–1 µs yerine yayılım gecikmesiyle verilir.',
];

const SINGLE: readonly Bank[] = [{ pins: names('gp', 8), interrupt: 'int' }];
const DOUBLE: readonly Bank[] = [
  { pins: names('gpa', 8), interrupt: 'inta' },
  { pins: names('gpb', 8), interrupt: 'intb' },
];

function expander(id: string, name: string, bits: 8 | 16, bus: 'i2c' | 'spi', pins: string): ComponentSimulationModel {
  return chip({
    id,
    tr: `${bus === 'i2c' ? 'I²C' : 'SPI'} ${bits} bit giriş/çıkış genişletici (${name})`,
    en: `${bus === 'i2c' ? 'I²C' : 'SPI'} ${bits}-bit I/O expander (${name})`,
    category: 'digital-ic',
    pins,
    supply: [1.8, 5, 1e-3],
    logic: { ohms: 40, pull: 100e3, vil: 0.2, vih: 0.8 },
    limits: MCP_LIMITS,
    check: 'Yön, çekme direnci, ters çevirme, çıkış ve kesme yazmaçları ile adres bacakları denendi.',
    tests: TESTS,
    program(io) {
      const port = new McpPort(io, bits === 8 ? SINGLE : DOUBLE);
      const strap = (): number => io.num(['a0', 'a1', 'a2']);
      let pointer = 0;
      let held = false;
      if (bus === 'i2c') {
        serveI2c(
          io,
          registerTarget({
            address: () => 0x20 | strap(),
            read: (address) => port.read(address),
            write: (address, value) => port.write(address, value),
            next: (address) => port.next(address),
          }),
        );
      } else {
        let stage = 0;
        let reading = false;
        serveSpi(
          io,
          { sck: 'sck', mosi: 'si', miso: 'so', cs: 'cs' },
          bytewise({
            select() {
              stage = 0;
              reading = false;
            },
            receive(byte) {
              if (stage === 0) {
                stage = byte >> 4 === 4 && ((byte >> 1) & 7) === (port.hardwareAddress ? strap() : 0) ? 1 : 3;
                reading = (byte & 1) === 1;
              } else if (stage === 1) {
                pointer = byte;
                stage = 2;
              } else if (stage === 2 && !reading) {
                port.write(pointer, byte);
                pointer = port.next(pointer);
              }
            },
            transmit() {
              if (stage !== 2 || !reading) return -1;
              const value = port.read(pointer);
              pointer = port.next(pointer);
              return value;
            },
          }),
        );
      }
      return {
        reset: () => port.reset(),
        step() {
          const low = io.low('reset');
          if (low && !held) port.reset();
          held = low;
          if (!held) port.step();
        },
        describe: () => ({
          direction: port.registers.reduce((value, registers, index) => value + registers[REG.IODIR]! * 2 ** (8 * index), 0),
          outputs: port.registers.reduce((value, registers, index) => value + registers[REG.OLAT]! * 2 ** (8 * index), 0),
          interrupt: port.registers.some((registers) => registers[REG.INTF] !== 0),
          ...(bus === 'i2c' ? { i2cAddress: 0x20 | strap() } : {}),
        }),
      };
    },
  });
}

/* ------------------------------------------------------------------ */
/* PCA9685                                                               */
/* ------------------------------------------------------------------ */

const PCA_LIMITS = [
  'Yeni görev oranı bir sonraki PWM çevriminin başında uygulanır; kapatma ve sürekli açık bitleri hemen etkilidir.',
  'Yazılım sıfırlaması (genel çağrı adresi 0x00, 0x06) ve harici saat girişi (EXTCLK) desteklenmez.',
];

/** 16 kanallı PWM üreteci; bütün kanallar tek sayaçtan sürülür. */
function pwmController(io: ChipIo, outputs: readonly string[], enable: string, address: () => number) {
  const registers = new Uint8Array(256);
  const active = new Uint8Array(64);
  const timer = io.timer();
  let epoch = 0;
  let dirty = false;
  let running = false;
  const tick = (): number => (Math.max(3, registers[0xfe]!) + 1) * 40_000;
  const cycle = (): number => tick() * 4096;

  const word = (offset: number): number => active[offset]! | (active[offset + 1]! << 8);
  /** Kanalın verilen sayaç değerindeki düzeyi. */
  const levelAt = (channel: number, count: number): boolean => {
    const [on, off] = [word(channel * 4), word(channel * 4 + 2)];
    if ((off & 0x1000) !== 0) return false;
    if ((on & 0x1000) !== 0) return true;
    const [start, end] = [on & 0xfff, off & 0xfff];
    if (start === end || !running) return false;
    return start < end ? count >= start && count < end : count >= start || count < end;
  };

  /** Hemen uygulanacak değişiklikler: sürekli açık/kapalı bitleri ve duran sayaç. */
  const load = (all: boolean): void => {
    for (let channel = 0; channel < 16; channel++) {
      const from = 6 + channel * 4;
      const constant = ((registers[from + 1]! | registers[from + 3]!) & 0x10) !== 0;
      if (all || constant || !running) active.set(registers.subarray(from, from + 4), channel * 4);
    }
    if (all) dirty = false;
  };

  const show = (): void => {
    const mode = registers[1]!;
    const count = running ? Math.floor(((io.timePs - epoch) % cycle()) / tick()) : 0;
    const totem = (mode & 0x04) !== 0;
    const disabled = io.high(enable);
    outputs.forEach((pin, channel) => {
      if (disabled) {
        if ((mode & 3) === 0) io.set(pin, false);
        else if ((mode & 3) === 1 && totem) io.set(pin, true);
        else io.release([pin]);
        return;
      }
      const level = levelAt(channel, count) !== ((mode & 0x10) !== 0);
      if (level && !totem) io.release([pin]);
      else io.set(pin, level);
    });
  };

  /** Sayaçtaki sıradaki kenara (ya da çevrim başına) kurulur. */
  const schedule = (): void => {
    timer.stop();
    if (!running) return;
    const [step, length] = [tick(), cycle()];
    const position = (io.timePs - epoch) % length;
    const count = Math.floor(position / step);
    let next = dirty ? 4096 : Infinity;
    for (let channel = 0; channel < 16; channel++) {
      const [on, off] = [word(channel * 4), word(channel * 4 + 2)];
      if (((on | off) & 0x1000) !== 0 || (on & 0xfff) === (off & 0xfff)) continue;
      if (!io.connected(outputs[channel]!)) continue;
      for (const edge of [on & 0xfff, off & 0xfff]) next = Math.min(next, edge > count ? edge : edge + 4096);
    }
    if (next !== Infinity) timer.start((next * step - position) * 1e-12);
  };

  const refresh = (): void => {
    show();
    schedule();
  };

  const store = (register: number, value: number): void => {
    if (register >= 0xfa && register <= 0xfd) {
      for (let channel = 0; channel < 16; channel++) registers[6 + channel * 4 + register - 0xfa] = value;
      dirty = true;
      return;
    }
    if (register === 0xfe) {
      // Ön bölücü yalnızca uyku kipinde yazılabilir.
      if ((registers[0]! & 0x10) !== 0) registers[0xfe] = Math.max(3, value);
      return;
    }
    if (register === 0) {
      // RESTART biti 1 yazılınca temizlenir.
      registers[0] = value & 0x7f;
      const awake = (value & 0x10) === 0;
      if (awake && !running) {
        epoch = io.timePs;
        running = true;
      } else if (!awake) {
        running = false;
      }
      return;
    }
    registers[register] = value;
    if (register >= 6 && register < 0x46) dirty = true;
  };

  serveI2c(io, registerTarget({
    address: () => address(),
    read: (register) => registers[register]!,
    write: (register, value) => store(register, value),
    next: (register) => ((registers[0]! & 0x20) === 0 ? register : register === 0x45 ? 0 : (register + 1) & 0xff),
    stop() {
      load(false);
      refresh();
    },
  }));

  return {
    reset() {
      registers.fill(0);
      registers.set([0x11, 0x04, 0xe2, 0xe4, 0xe8, 0xe0]);
      for (let channel = 0; channel < 16; channel++) registers[6 + channel * 4 + 3] = 0x10;
      registers[0xfe] = 0x1e;
      running = false;
      load(true);
      refresh();
    },
    step() {
      const due = timer.due();
      if (due && dirty && Math.floor(((io.timePs - epoch) % cycle()) / tick()) === 0) load(true);
      if (due || io.rose(enable) || io.fell(enable)) refresh();
    },
    describe() {
      const duty = (channel: number): number => {
        const [on, off] = [word(channel * 4), word(channel * 4 + 2)];
        if ((off & 0x1000) !== 0) return 0;
        if ((on & 0x1000) !== 0) return 1;
        return running ? (((off & 0xfff) - (on & 0xfff) + 4096) % 4096) / 4096 : 0;
      };
      return {
        running,
        frequency: 1e12 / cycle(),
        i2cAddress: address(),
        ...Object.fromEntries(outputs.map((pin, channel) => [`duty_${pin}`, duty(channel)])),
      };
    },
  };
}

const pca9685 = chip({
  id: 'pca9685',
  tr: '16 kanallı I²C PWM sürücü (PCA9685)',
  en: '16-channel I²C PWM driver (PCA9685)',
  category: 'digital-ic',
  pins: 'a0..4:i led0..15:z vss=gnd:g oe=noe:i a5:i extclk:i- scl:c sda:c vdd=vcc:p',
  supply: [2.3, 5, 6e-3],
  logic: { ohms: 25, vil: 0.3, vih: 0.7 },
  limits: PCA_LIMITS,
  check: 'Ön bölücü frekansı, kanal görev oranları, tümünü ayarlama, sürekli açık/kapalı bitleri, OE ve açık kollektör kipi denendi.',
  tests: TESTS,
  program: (io) => pwmController(io, names('led', 16), 'oe', () => 0x40 | io.num(['a0', 'a1', 'a2', 'a3', 'a4', 'a5'])),
});

const servoBoard = chip({
  id: 'pca9685-module',
  aliases: ['pca9685-servo-driver-board'],
  tr: '16 kanallı servo sürücü kartı (PCA9685)',
  en: '16-channel servo driver board (PCA9685)',
  category: 'module',
  pins: 'gnd:g oe=noe:i- scl:c+ sda:c+ vcc:p vp=v:a? pwm0..15:z',
  params: [
    numberParam('addressJumpers', '', 'Lehim köprüleriyle verilen adres eki (0–63); adres 0x40 + bu değerdir.', { default: 0, min: 0, max: 63 }),
  ],
  supply: [2.3, 5, 10e-3],
  logic: { ohms: 245, pull: 10e3 },
  limits: [...PCA_LIMITS, 'Çıkışlardaki 220 Ω dirençler modele katılıdır; V+ klemensinin ters bağlanma koruması modellenmez.'],
  check: 'Servo darbe genişliği ve adres köprüsü denendi.',
  tests: TESTS,
  build(p) {
    if (p.connected('vp')) p.c('bulk', 'vp', 'gnd', 1e-6);
    if (p.connected('vp')) p.r('bleed', 'vp', 'gnd', 1e6);
  },
  program: (io) => pwmController(io, names('pwm', 16), 'oe', () => 0x40 | io.number('addressJumpers')),
});

export const PORT_EXPANDER_MODELS: ComponentSimulationModel[] = [
  pcf8574('pcf8574', 0x20, 'PCF8574'),
  pcf8574('pcf8574a', 0x38, 'PCF8574A'),
  pcf8575,
  expander('mcp23008', 'MCP23008', 8, 'i2c', 'scl:c sda:c a2:i a1:i a0:i reset:i int:z vss=gnd:g gp0..7:b* vdd=vcc:p'),
  expander('mcp23017', 'MCP23017', 16, 'i2c', 'gpb0..7:b* vdd=vcc:p vss=gnd:g scl:c sda:c a0..2:i reset:i intb:z inta:z gpa0..7:b*'),
  expander('mcp23s17', 'MCP23S17', 16, 'spi', 'gpb0..7:b* vdd=vcc:p vss=gnd:g cs:i sck:i si:i so:z a0..2:i reset:i intb:z inta:z gpa0..7:b*'),
  pca9685,
  servoBoard,
];
