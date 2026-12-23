/**
 * Hat sürücüleri ve alıcıları: RS-232 (MAX232, MAX3232), RS-485 (MAX485 ailesi), CAN (MCP2551, TJA1050,
 * SN65HVD230), CAN denetleyicisi (MCP2515) ve USB - seri dönüştürücü yongaları (CH340, FT232RL).
 *
 * Hatlar gerçek gerilimlerle çalışır: sonlandırma direnci, uzun hat direnci, ters bağlı A/B ya da eksik
 * şarj pompası kondansatörü sonucu değiştirir.
 */

import { serveCan } from '../../digital/protocols/can.ts';
import type { CanError, CanFrame } from '../../digital/protocols/can.ts';
import { bytewise, serveSpi } from '../../digital/protocols/spi.ts';
import type { ChipBehavior, ChipIo } from '../../digital/chipDevice.ts';
import { Ramp, softplus, toggling } from '../elements/functional.ts';
import type { Flow, Toggle } from '../elements/functional.ts';
import type { ComponentSimulationModel } from '../types.ts';
import { booleanParam, numberParam } from './helpers.ts';
import { chip, part } from './part.ts';
import type { PartBuilder } from './part.ts';
import { usbSerial } from './serialModules.ts';
import { Feed, PushPull, above, aboveShare, all, below, follow, not, volt } from './switching.ts';
import type { Condition } from './switching.ts';

const TESTS = ['tests/models/links.test.ts'];

/** Bağlı olmayan bacağın yerine parça içinde bir düğüm açılır; böylece kanal yine de kurulabilir. */
const at = (p: PartBuilder, pin: string): string => (p.connected(pin) ? pin : `#${pin}`);

/* ------------------------------------------------------------------ */
/* RS-232                                                                */
/* ------------------------------------------------------------------ */

function rs232(options: {
  id: string;
  aliases: string[];
  name: string;
  /** Anma beslemesi (V). */
  supply: number;
  current: number;
  /** Pompanın yüksüz çıkışı (V) ve çıkış direnci (Ω). */
  pumped: (supply: number) => number;
  pumpOhms: number;
  driverOhms: number;
  /** Girişin bağlı olmadığı zamanki düzeyi: MAX232'de içten yukarı çekilidir. */
  pullUp: boolean;
  output: string;
}): ComponentSimulationModel {
  return part({
    id: options.id,
    aliases: options.aliases,
    tr: `RS-232 düzey dönüştürücü (${options.name})`,
    en: `RS-232 line driver / receiver (${options.name})`,
    category: 'digital',
    pins:
      'c1p:a? vsp=vp:a? c1n:a? c2p:a? c2n:a? vsn=vn:a? t2out:a? r2in:a? r2out:a? t2in:a? t1in:a? r1out:a? r1in:a? t1out:a? gnd:g vcc:p',
    limits: [
      'Şarj pompası ortalama değeriyle modellenir: C1 ve C2 bağlıysa çalışır, anahtarlama dalgalanması ve kondansatör değerinin etkisi yoktur.',
      `Sürücü çıkışı ${options.output}; kısa devre koruması yalnızca iç dirençle temsil edilir.`,
    ],
    check: 'Veri sayfasındaki sürücü çıkış gerilimi, alıcı eşikleri ve 5 kΩ giriş direnci',
    tests: TESTS,
    build(p) {
      const pumping = ['c1p', 'c1n', 'c2p', 'c2n'].every((pin) => p.connected(pin));
      const up = at(p, 'vsp');
      const down = at(p, 'vsn');
      p.quiescent('vcc', 'gnd', options.supply, options.current);
      // Pompa kondansatörlerinin uçları ortalama gerilimlerinde tutulur.
      const holds: [string, string][] = [['c1p', 'vcc'], ['c1n', 'gnd'], ['c2p', up], ['c2n', 'gnd']];
      for (const [pin, rail] of holds) if (p.connected(pin)) p.r(`hold-${pin}`, pin, rail, 100e3);
      p.f('pump', 'charge-pump', ['vcc', 'gnd', up, down], (vcc, gnd, plus, minus) => {
        const target = (supply: number): number => (pumping ? softplus(options.pumped(supply), 0.1) : softplus(supply - 0.6, 0.1));
        return {
          currents(f) {
            const supply = f.v(vcc, gnd);
            const wanted = target(supply);
            const positive = f.source(plus, gnd, wanted, pumping ? options.pumpOhms : 1e3);
            const negative = f.source(minus, gnd, pumping ? -wanted : 0, pumping ? options.pumpOhms : 1e3);
            // Pompa, verdiği akımın iki katını beslemeden çeker.
            f.flow(vcc, gnd, 2 * (softplus(positive, 1e-5) + softplus(-negative, 1e-5)));
          },
          quantities: (volts) => ({ positiveRail: volt(volts, plus, gnd), negativeRail: volt(volts, minus, gnd) }),
        };
      });
      const bridge = (id: string, input: string, output: string, low: string, high: string, threshold: number, hysteresis: number, ohms: number, seconds: number): void => {
        p.f(id, 'line-stage', ['gnd', input, output, low, high], (gnd, from, out, bottom, top) => {
          const stage = new PushPull(out, bottom, top, below(from, gnd, threshold, hysteresis), { highOhms: ohms, lowOhms: ohms, seconds, delayOn: seconds / 2, delayOff: seconds / 2 });
          return { ...toggling([stage.output]), currents: (f) => stage.currents(f), state: () => ({ [`${id}High`]: stage.output.on }) };
        });
      };
      for (const n of [1, 2]) {
        const input = `t${n}in`;
        const output = `t${n}out`;
        if (p.connected(input) || p.connected(output)) {
          p.r(`pull${n}`, at(p, input), options.pullUp ? 'vcc' : 'gnd', options.pullUp ? 400e3 : 1e6);
          bridge(`driver${n}`, at(p, input), at(p, output), down, up, 1.4, 0.4, options.driverOhms, 1e-6);
        }
        const line = `r${n}in`;
        const logic = `r${n}out`;
        if (p.connected(line) || p.connected(logic)) {
          p.r(`load${n}`, at(p, line), 'gnd', 5e3);
          bridge(`receiver${n}`, at(p, line), at(p, logic), 'gnd', 'vcc', 1.55, 0.5, 100, 200e-9);
        }
      }
    },
  });
}

const max232 = rs232({
  id: 'max232',
  aliases: ['max232n', 'rs232-transceiver'],
  name: 'MAX232',
  supply: 5,
  current: 8e-3,
  pumped: (supply) => 2 * supply - 1.5,
  pumpOhms: 300,
  driverOhms: 300,
  pullUp: true,
  output: '3 kΩ yükte yaklaşık ±7 V',
});

const max3232 = rs232({
  id: 'max3232',
  aliases: ['max3232n'],
  name: 'MAX3232',
  supply: 3.3,
  current: 0.5e-3,
  pumped: (supply) => Math.min(5.5, 2 * supply - 0.4),
  pumpOhms: 50,
  driverOhms: 50,
  pullUp: false,
  output: '3 kΩ yükte yaklaşık ±5,3 V',
});

/* ------------------------------------------------------------------ */
/* RS-485                                                                */
/* ------------------------------------------------------------------ */

interface Rs485Options {
  id: string;
  aliases?: string[];
  name: string;
  minimum: number;
  /** Sürücünün uç başına çıkış direnci (Ω). */
  ohms: number;
  /** Uç başına giriş direnci (Ω). */
  input: number;
  module?: boolean;
}

function rs485(options: Rs485Options): ComponentSimulationModel {
  const { module = false, ohms } = options;
  return part({
    id: options.id,
    ...(options.aliases === undefined ? {} : { aliases: options.aliases }),
    tr: module ? `RS-485 modülü (${options.name})` : `RS-485 alıcı-verici (${options.name})`,
    en: module ? `RS-485 module (${options.name})` : `RS-485 transceiver (${options.name})`,
    category: module ? 'module' : 'digital',
    pins: 'ro=r:a? re=n_re:a? de:a? di=d:a? gnd:g a:a? b:a? vcc:p',
    params: module ? [booleanParam('terminator', 'Karttaki 120 Ω sonlandırma direnci takılı.', true)] : [],
    limits: [
      'Hat gecikmesi ve yansıma modellenmez; sonlandırma direnci yalnızca gerilim bölücü olarak etki eder.',
      'Alıcı eşiği −90 mV / −20 mV aralığındadır; açık hat bu nedenle yüksek (boşta) okunur. Isıl kapanma yoktur.',
    ],
    check: '54 Ω yükte fark gerilimi, alıcı eşikleri ve üç durumlu çıkış (veri sayfası)',
    tests: TESTS,
    build(p) {
      const pins = ['ro', 're', 'de', 'di', 'a', 'b'].map((pin) => at(p, pin));
      const [ro, re, de, di, a, b] = pins as [string, string, string, string, string, string];
      p.quiescent('vcc', 'gnd', 5, module ? 1e-3 : 0.5e-3);
      if (module) {
        for (const pin of [ro, re, de, di]) p.r(`pull-${pin}`, pin, 'vcc', 10e3);
        p.r('bias-a', a, 'vcc', 20e3);
        p.r('bias-b', b, 'gnd', 20e3);
        if (p.flag('terminator')) p.r('terminator', a, b, 120);
      } else for (const pin of [re, de, di]) p.r(`hold-${pin}`, pin, 'gnd', 1e6);
      p.f('transceiver', 'rs485-transceiver', ['vcc', 'gnd', ro, re, de, di, a, b], (vcc, gnd, out, notReceive, drive, data, plus, minus) => {
        const powered = above(vcc, gnd, options.minimum, 0.3);
        const driving = follow(all(powered, above(drive, gnd, 1.4, 0.4)), 10e-9, 30e-9, 30e-9);
        const level = follow(above(data, gnd, 1.4, 0.4), 10e-9, 30e-9, 30e-9);
        const receiving = follow(all(powered, below(notReceive, gnd, 1.4, 0.4)), 10e-9, 20e-9, 20e-9);
        const seen = follow(above(plus, minus, -0.055, 0.07), 10e-9, 60e-9, 60e-9);
        const line = (f: Flow, node: number, x: number, share: number): void => {
          if (share > 0) f.drive(node, gnd, vcc, f.v(vcc, gnd) * x, ohms / share, 0.25);
        };
        return {
          ...toggling([driving, level, receiving, seen]),
          currents(f) {
            const share = f.level(driving.ramp);
            const x = f.level(level.ramp);
            line(f, plus, x, share);
            line(f, minus, 1 - x, share);
            f.resistor(plus, gnd, options.input);
            f.resistor(minus, gnd, options.input);
            const answering = f.level(receiving.ramp);
            if (answering > 0) f.drive(out, gnd, vcc, f.v(vcc, gnd) * f.level(seen.ramp), 40 / answering, 0.05);
            f.resistor(out, gnd, 10e6);
          },
          quantities: (volts) => ({ busVoltage: volt(volts, plus, minus) }),
          state: () => ({ driving: driving.on, receiving: receiving.on, received: seen.on ? 1 : 0 }),
        };
      });
    },
  });
}

const RS485_MODELS = [
  rs485({ id: 'max485', aliases: ['rs485-transceiver', 'max485e'], name: 'MAX485', minimum: 4, ohms: 27, input: 12e3 }),
  rs485({ id: 'sn75176b', aliases: ['sn75176'], name: 'SN75176B', minimum: 4, ohms: 27, input: 12e3 }),
  rs485({ id: 'max3485', name: 'MAX3485', minimum: 2.7, ohms: 11.7, input: 12e3 }),
  rs485({ id: 'sp3485', name: 'SP3485', minimum: 2.7, ohms: 11.7, input: 12e3 }),
  rs485({ id: 'max485-module', aliases: ['rs485-module'], name: 'MAX485', minimum: 4, ohms: 27, input: 12e3, module: true }),
];

/* ------------------------------------------------------------------ */
/* CAN alıcı-vericileri                                                  */
/* ------------------------------------------------------------------ */

interface CanLine {
  /** Baskın bitte uç başına iletim direnci (Ω). */
  ohms: number;
  /** Çekinik düzeyin beslemeye oranı. */
  idle: number;
  minimum: number;
}

const FIVE_VOLT_CAN: CanLine = { ohms: 38, idle: 0.5, minimum: 4.2 };
const THREE_VOLT_CAN: CanLine = { ohms: 19.5, idle: 0.7, minimum: 2.7 };

/** Hattı süren kat: baskın bitte CANH yukarı, CANL aşağı çekilir; çekinik bitte iki uç da orta gerilimde boştadır. */
function driveCan(f: Flow, line: CanLine, vcc: number, gnd: number, canh: number, canl: number, dominant: number): void {
  f.switch(vcc, canh, dominant, line.ohms);
  f.switch(canl, gnd, dominant, line.ohms);
  const idle = line.idle * f.v(vcc, gnd);
  f.source(canh, gnd, idle, 25e3);
  f.source(canl, gnd, idle, 25e3);
}

/** Alıcı eşiği: 0,9 V üstü kesin baskın, 0,5 V altı kesin çekinik. */
const dominantOn = (canh: number, canl: number): Condition => above(canh, canl, 0.7, 0.4);

function canTransceiver(options: {
  id: string;
  aliases?: string[];
  name: string;
  pins: string;
  nominal: number;
  line: CanLine;
  /** Kip bacağı: boştayken ne olduğu ve yüksekken ne yaptığı. */
  mode: { pin: string; pull: 'up' | 'down'; share: number; sleeps: boolean };
  current: number;
  about: string;
}): ComponentSimulationModel {
  return part({
    id: options.id,
    ...(options.aliases === undefined ? {} : { aliases: options.aliases }),
    tr: `CAN alıcı-verici (${options.name})`,
    en: `CAN transceiver (${options.name})`,
    category: 'digital',
    pins: options.pins,
    limits: [
      options.about,
      'TXD\'nin uzun süre baskın kalmasında hattı bırakan zamanlayıcı ve eğim (slope) denetimi modellenmez.',
    ],
    check: '60 Ω yükte baskın ve çekinik hat gerilimleri, alıcı eşikleri (veri sayfası)',
    tests: TESTS,
    build(p) {
      const [txd, rxd, vref, canh, canl, mode] = ['txd', 'rxd', 'vref', 'canh', 'canl', options.mode.pin].map((pin) => at(p, pin)) as [string, string, string, string, string, string];
      p.quiescent('vcc', 'gnd', options.nominal, options.current);
      p.r('pull-txd', txd, 'vcc', 25e3);
      p.r('pull-mode', mode, options.mode.pull === 'up' ? 'vcc' : 'gnd', 100e3);
      p.f('transceiver', 'can-transceiver', ['vcc', 'gnd', txd, rxd, vref, canh, canl, mode], (vcc, gnd, data, out, middle, high, low, select) => {
        const powered = above(vcc, gnd, options.line.minimum, 0.3);
        const awake = all(powered, not(aboveShare(select, gnd, vcc, options.mode.share, 0.2)));
        const dominant = follow(all(awake, below(data, gnd, 1.4, 0.4)), 30e-9, 40e-9, 40e-9);
        const seen = follow(all(options.mode.sleeps ? awake : powered, dominantOn(high, low)), 20e-9, 40e-9, 40e-9);
        return {
          ...toggling([dominant, seen]),
          currents(f) {
            driveCan(f, options.line, vcc, gnd, high, low, f.level(dominant.ramp));
            const supply = f.v(vcc, gnd);
            f.drive(out, gnd, vcc, supply * (1 - f.level(seen.ramp)), 50, 0.03);
            f.source(middle, gnd, supply / 2, 1e3);
          },
          quantities: (volts) => ({ busVoltage: volt(volts, high, low) }),
          state: () => ({ dominant: dominant.on, received: seen.on ? 0 : 1 }),
        };
      });
    },
  });
}

const CAN_TRANSCEIVERS = [
  canTransceiver({
    id: 'mcp2551',
    aliases: ['can-transceiver'],
    name: 'MCP2551',
    pins: 'txd:a? vss=gnd:g vdd=vcc:p rxd:a? vref:a? canl:a? canh:a? rs:a?',
    nominal: 5,
    line: FIVE_VOLT_CAN,
    mode: { pin: 'rs', pull: 'up', share: 0.75, sleeps: false },
    current: 6e-3,
    about: 'RS bacağı boşta ya da VDD\'de iken yonga beklemededir (sürücü kapalı); hızlı kip için GND\'ye bağlanır.',
  }),
  canTransceiver({
    id: 'tja1050',
    name: 'TJA1050',
    pins: 'txd:a? gnd=vss:g vcc=vdd:p rxd:a? vref:a? canl:a? canh:a? s:a?',
    nominal: 5,
    line: FIVE_VOLT_CAN,
    mode: { pin: 's', pull: 'down', share: 0.4, sleeps: false },
    current: 6e-3,
    about: 'S bacağı yüksekken sessiz kip: hat sürülmez, alıcı çalışmaya devam eder.',
  }),
  canTransceiver({
    id: 'sn65hvd230',
    aliases: ['vp230'],
    name: 'SN65HVD230',
    pins: 'txd=d:a? gnd=vss:g vcc=vdd:p rxd=r:a? vref:a? canl:a? canh:a? rs:a?',
    nominal: 3.3,
    line: THREE_VOLT_CAN,
    mode: { pin: 'rs', pull: 'up', share: 0.75, sleeps: false },
    current: 6e-3,
    about: 'RS bacağı boşta ya da VCC\'de iken yonga beklemededir (sürücü kapalı); hızlı kip için GND\'ye bağlanır.',
  }),
];

/* ------------------------------------------------------------------ */
/* CAN denetleyicisi (MCP2515)                                           */
/* ------------------------------------------------------------------ */

const REG = {
  BFPCTRL: 0x0c,
  TXRTSCTRL: 0x0d,
  CANSTAT: 0x0e,
  CANCTRL: 0x0f,
  TEC: 0x1c,
  REC: 0x1d,
  CNF3: 0x28,
  CNF2: 0x29,
  CNF1: 0x2a,
  CANINTE: 0x2b,
  CANINTF: 0x2c,
  EFLG: 0x2d,
  RXB0CTRL: 0x60,
  RXB1CTRL: 0x70,
} as const;

const MODE = { normal: 0, sleep: 1, loopback: 2, listen: 3, config: 4 } as const;
const MODE_NAMES = ['normal', 'sleep', 'loopback', 'listen-only', 'configuration', '', '', ''];
const TX_CONTROL = [0x30, 0x40, 0x50] as const;
const FILTERS = [0x00, 0x04, 0x08, 0x10, 0x14, 0x18] as const;
const RX = { ERRIF: 0x20, WAKIF: 0x40, MERRF: 0x80 } as const;
const TXREQ = 0x08;

interface CanTransport {
  /** true: hat çekinik. */
  level(): boolean;
  drive(recessive: boolean): void;
  /** Osilatör çalışıyor mu (bacaklarına bir kristal bağlı mı)? */
  clocked(): boolean;
}

function mcp2515Program(io: ChipIo, line: CanTransport): ChipBehavior {
  const regs = new Uint8Array(128);
  let mode: number = MODE.config;
  let pendingMode = -1;
  let current = 0;
  let sentCount = 0;
  let receivedCount = 0;
  let lastId = '';
  const reg = (address: number): number => regs[address] as number;
  const flag = (bits: number): void => {
    regs[REG.CANINTF] = reg(REG.CANINTF) | bits;
  };

  const bitTiming = (): { bit: number; sample: number } => {
    const quantum = (2 * ((reg(REG.CNF1) & 0x3f) + 1) * 1e12) / io.number('crystalFrequency');
    const before = 1 + (reg(REG.CNF2) & 7) + 1 + ((reg(REG.CNF2) >> 3) & 7) + 1;
    const after = (reg(REG.CNF2) & 0x80) !== 0 ? (reg(REG.CNF3) & 7) + 1 : Math.max(2, ((reg(REG.CNF2) >> 3) & 7) + 1);
    return { bit: Math.round((before + after) * quantum), sample: Math.round(before * quantum) };
  };

  const pendingBuffer = (): number => {
    let best = -1;
    let priority = -1;
    for (let n = 0; n < 3; n++) {
      const control = reg(TX_CONTROL[n] as number);
      if ((control & TXREQ) !== 0 && (control & 3) >= priority) {
        best = n;
        priority = control & 3;
      }
    }
    return best;
  };

  const loadFrame = (n: number): CanFrame => {
    const base = TX_CONTROL[n] as number;
    const low = reg(base + 2);
    const standard = (reg(base + 1) << 3) | (low >> 5);
    const extended = (low & 8) !== 0;
    const control = reg(base + 5);
    const length = control & 15;
    const remote = (control & 0x40) !== 0;
    return {
      id: extended ? standard * 0x40000 + (((low & 3) << 16) | (reg(base + 3) << 8) | reg(base + 4)) : standard,
      extended,
      remote,
      length,
      data: remote ? [] : Array.from({ length: Math.min(8, length) }, (_, k) => reg(base + 6 + k)),
    };
  };

  /** Kabul süzgeci: maskede 1 olan bitler süzgeçle aynı olmalıdır. */
  const accepts = (filter: number, mask: number, frame: CanFrame): boolean => {
    const base = FILTERS[filter] as number;
    if (((reg(base + 1) & 8) !== 0) !== frame.extended) return false;
    const standard = (register: number): number => (reg(register) << 3) | (reg(register + 1) >> 5);
    const rest = (register: number): number => ((reg(register + 1) & 3) << 16) | (reg(register + 2) << 8) | reg(register + 3);
    const top = frame.extended ? Math.floor(frame.id / 0x40000) : frame.id;
    // Standart çerçevede genişletilmiş kimlik bitleri ilk iki veri baytına uygulanır.
    const bottom = frame.extended ? frame.id & 0x3ffff : ((frame.data[0] ?? 0) << 8) | (frame.data[1] ?? 0);
    const extra = frame.extended ? rest(mask) : rest(mask) & 0xffff;
    return ((top ^ standard(base)) & standard(mask)) === 0 && ((bottom ^ rest(base)) & extra) === 0;
  };

  const store = (n: number, hit: number, frame: CanFrame): void => {
    const base = n === 0 ? REG.RXB0CTRL : REG.RXB1CTRL;
    const control = reg(base) & (n === 0 ? 0x66 : 0x60);
    regs[base] = control | (frame.remote ? 8 : 0) | (n === 0 ? hit & 1 : hit);
    const top = frame.extended ? Math.floor(frame.id / 0x40000) : frame.id;
    regs[base + 1] = top >> 3;
    regs[base + 2] = ((top & 7) << 5) | (frame.extended ? 8 | ((frame.id >> 16) & 3) : frame.remote ? 0x10 : 0);
    regs[base + 3] = frame.extended ? (frame.id >> 8) & 0xff : 0;
    regs[base + 4] = frame.extended ? frame.id & 0xff : 0;
    regs[base + 5] = (frame.extended && frame.remote ? 0x40 : 0) | frame.length;
    frame.data.forEach((byte, k) => {
      regs[base + 6 + k] = byte;
    });
    flag(1 << n);
    receivedCount++;
    lastId = frame.id.toString(16).toUpperCase().padStart(frame.extended ? 8 : 3, '0');
  };

  const overflow = (n: number): void => {
    regs[REG.EFLG] = reg(REG.EFLG) | (0x40 << n);
    flag(RX.ERRIF);
  };

  const receive = (frame: CanFrame): void => {
    const interrupts = reg(REG.CANINTF);
    const open = (control: number): boolean => ((control >> 5) & 3) === 3;
    const first = open(reg(REG.RXB0CTRL)) ? 0 : [0, 1].find((filter) => accepts(filter, 0x20, frame));
    if (first !== undefined) {
      const rollover = (reg(REG.RXB0CTRL) & 4) !== 0;
      if ((interrupts & 1) === 0) store(0, first, frame);
      else if (rollover && (interrupts & 2) === 0) store(1, first, frame);
      else overflow(rollover ? 1 : 0);
      return;
    }
    const second = open(reg(REG.RXB1CTRL)) ? 2 : [2, 3, 4, 5].find((filter) => accepts(filter, 0x24, frame));
    if (second === undefined) return;
    if ((interrupts & 2) === 0) store(1, second, frame);
    else overflow(1);
  };

  const drop = (n: number, mark: number): void => {
    const control = TX_CONTROL[n] as number;
    regs[control] = (reg(control) & ~TXREQ) | mark;
  };
  const oneShot = (): boolean => (reg(REG.CANCTRL) & 8) !== 0;

  const can = serveCan(io, {
    timing: () => (mode === MODE.config || mode === MODE.sleep || !line.clocked() ? null : bitTiming()),
    level: () => mode === MODE.loopback || line.level(),
    drive: (recessive) => line.drive(recessive || mode === MODE.loopback),
    silent: () => mode === MODE.listen,
    loopback: () => mode === MODE.loopback,
    next() {
      const n = pendingBuffer();
      if (n < 0) return null;
      current = n;
      return loadFrame(n);
    },
    received: receive,
    sent() {
      drop(current, 0);
      flag(4 << current);
      sentCount++;
    },
    lost() {
      const control = TX_CONTROL[current] as number;
      regs[control] = reg(control) | 0x20;
      if (oneShot()) drop(current, 0x20);
    },
    failed(_error: CanError, transmitting) {
      flag(RX.MERRF);
      if (!transmitting) return;
      const control = TX_CONTROL[current] as number;
      regs[control] = reg(control) | 0x10;
      if (oneShot()) drop(current, 0x10);
    },
    counted() {
      const tec = can.transmitErrors;
      const rec = can.receiveErrors;
      const flags =
        (tec >= 96 || rec >= 96 ? 1 : 0) | (rec >= 96 ? 2 : 0) | (tec >= 96 ? 4 : 0) | (rec >= 128 ? 8 : 0) | (tec >= 128 ? 16 : 0) | (tec > 255 ? 32 : 0);
      const before = reg(REG.EFLG);
      if ((before & 0x3f) === flags) return;
      regs[REG.EFLG] = (before & 0xc0) | flags;
      flag(RX.ERRIF);
    },
  });

  const enter = (next: number): void => {
    mode = next;
    pendingMode = -1;
    can.restart();
  };

  const reset = (): void => {
    regs.fill(0);
    regs[REG.CANCTRL] = 0x87;
    current = 0;
    can.clear();
    enter(MODE.config);
  };

  /** CANSTAT'taki kesme kodu: en öncelikli etkin kesme. */
  const cause = (): number => {
    const active = reg(REG.CANINTE) & reg(REG.CANINTF);
    const order = [RX.ERRIF, RX.WAKIF, 4, 8, 16, 1, 2];
    return order.findIndex((bit) => (active & bit) !== 0) + 1;
  };

  const read = (address: number): number => {
    const low = address & 15;
    if (low === REG.CANSTAT) return (mode << 5) | (cause() << 1);
    if (low === REG.CANCTRL) return reg(REG.CANCTRL);
    if (address === REG.TEC) return Math.min(255, can.transmitErrors);
    if (address === REG.REC) return can.receiveErrors;
    if (address === REG.TXRTSCTRL) {
      const control = reg(REG.TXRTSCTRL) & 7;
      return [0, 1, 2].reduce((value, n) => value | ((control >> n) & 1 || !io.high(`tx${n}rts`) ? 0 : 8 << n), control);
    }
    return reg(address);
  };

  const configurationOnly = (address: number): boolean =>
    address < REG.BFPCTRL || address === REG.TXRTSCTRL || (address >= 0x10 && address < 0x1c) || (address >= 0x20 && address <= REG.CNF1);

  const write = (address: number, data: number, mask = 0xff): void => {
    const low = address & 15;
    if (low === REG.CANSTAT || address === REG.TEC || address === REG.REC) return;
    const target = low === REG.CANCTRL ? REG.CANCTRL : address;
    const before = reg(target);
    const value = (before & ~mask) | (data & mask);
    if (target === REG.CANCTRL) {
      regs[REG.CANCTRL] = value;
      if ((value & 0x10) !== 0) {
        for (let n = 0; n < 3; n++) if ((reg(TX_CONTROL[n] as number) & TXREQ) !== 0 && !(can.transmitting && n === current)) drop(n, 0x40);
      }
      const wanted = value >> 5;
      if (wanted <= MODE.config && wanted !== mode) {
        // Süren gönderim bitmeden kip değişmez.
        if (can.transmitting) pendingMode = wanted;
        else enter(wanted);
      }
      return;
    }
    if (configurationOnly(target) && mode !== MODE.config) return;
    if (target === REG.EFLG) {
      regs[REG.EFLG] = (before & 0x3f) | (value & 0xc0);
      return;
    }
    const buffer = TX_CONTROL.findIndex((control) => target >= control && target < control + 14);
    if (buffer >= 0) {
      const control = TX_CONTROL[buffer] as number;
      if (target !== control) {
        if ((reg(control) & TXREQ) === 0) regs[target] = value;
        return;
      }
      if ((value & TXREQ) === 0) regs[control] = (before & 0x70) | ((before & TXREQ) !== 0 ? 0x40 : 0) | (value & 3);
      else {
        regs[control] = TXREQ | (value & 3);
        can.poke();
      }
      return;
    }
    if (target === REG.RXB0CTRL) regs[target] = (before & 9) | (value & 0x64) | ((value & 4) >> 1);
    else if (target === REG.RXB1CTRL) regs[target] = (before & 15) | (value & 0x60);
    else if (target < 0x61) regs[target] = value;
  };

  const status = (): number => {
    const flags = reg(REG.CANINTF);
    return TX_CONTROL.reduce(
      (value, control, n) => value | ((reg(control) & TXREQ) !== 0 ? 4 << (2 * n) : 0) | ((flags & (4 << n)) !== 0 ? 8 << (2 * n) : 0),
      flags & 3,
    );
  };
  const receiveStatus = (): number => {
    const full = reg(REG.CANINTF) & 3;
    if (full === 0) return 0;
    const base = (full & 1) !== 0 ? REG.RXB0CTRL : REG.RXB1CTRL;
    const extended = (reg(base + 2) & 8) !== 0;
    const remote = (reg(base) & 8) !== 0;
    const hit = (full & 1) !== 0 ? reg(base) & 1 : reg(base) & 7;
    return (full << 6) | (extended ? 0x10 : 0) | (remote ? 8 : 0) | ((full & 1) === 0 && hit < 2 ? hit + 6 : hit);
  };

  let instruction = -1;
  let address = -1;
  let mask = -1;
  let release = 0;
  const bitModifiable = (register: number): boolean =>
    (register & 15) === REG.CANCTRL || [REG.BFPCTRL, REG.TXRTSCTRL, REG.CNF1, REG.CNF2, REG.CNF3, REG.CANINTE, REG.CANINTF, REG.EFLG, ...TX_CONTROL, REG.RXB0CTRL, REG.RXB1CTRL].includes(register as 0x0c);

  const start = (command: number): void => {
    instruction = command;
    address = -1;
    mask = -1;
    release = 0;
    if (command === 0xc0) reset();
    else if ((command & 0xf9) === 0x90) {
      address = [0x61, 0x66, 0x71, 0x76][(command >> 1) & 3] as number;
      release = (command & 4) === 0 ? 1 : 2;
      instruction = 0x03;
    } else if ((command & 0xf8) === 0x40 && (command & 7) < 6) {
      address = [0x31, 0x36, 0x41, 0x46, 0x51, 0x56][command & 7] as number;
      instruction = 0x02;
    } else if ((command & 0xf8) === 0x80) {
      for (let n = 0; n < 3; n++) if ((command & (1 << n)) !== 0) write(TX_CONTROL[n] as number, TXREQ, TXREQ);
    }
  };

  serveSpi(io, { sck: 'sck', mosi: 'si', miso: 'so', cs: 'cs' }, bytewise({
    select() {
      instruction = -1;
    },
    deselect() {
      if (release !== 0) regs[REG.CANINTF] = reg(REG.CANINTF) & ~release;
      release = 0;
      instruction = -1;
    },
    receive(byte) {
      if (instruction < 0) start(byte);
      else if (instruction === 0x03 || instruction === 0x02 || instruction === 0x05) {
        if (address < 0) address = byte & 0x7f;
        else if (instruction === 0x05) {
          if (mask < 0) mask = byte;
          else {
            write(address, byte, bitModifiable(address) ? mask : 0xff);
            instruction = 0;
          }
        } else {
          if (instruction === 0x02) write(address, byte);
          address = (address + 1) & 0x7f;
        }
      }
    },
    transmit() {
      if (instruction === 0x03 && address >= 0) return read(address);
      if (instruction === 0xa0) return status();
      if (instruction === 0xb0) return receiveStatus();
      return -1;
    },
  }));

  return {
    reset,
    step() {
      if (io.connected('reset') && io.low('reset')) {
        if (mode !== MODE.config || reg(REG.CANCTRL) !== 0x87) reset();
        return;
      }
      for (let n = 0; n < 3; n++) if (((reg(REG.TXRTSCTRL) >> n) & 1) !== 0 && io.fell(`tx${n}rts`)) write(TX_CONTROL[n] as number, TXREQ, TXREQ);
      if (pendingMode >= 0 && !can.transmitting) enter(pendingMode);
      if (mode === MODE.sleep && (reg(REG.CANINTE) & RX.WAKIF) !== 0 && !line.level()) {
        flag(RX.WAKIF);
        regs[REG.CANCTRL] = (reg(REG.CANCTRL) & 0x1f) | (MODE.listen << 5);
        enter(MODE.listen);
      }
      const flags = reg(REG.CANINTF);
      io.set('int', (flags & reg(REG.CANINTE)) === 0);
      const outputs = reg(REG.BFPCTRL);
      for (let n = 0; n < 2; n++) {
        const pin = `rx${n}bf`;
        if (!io.connected(pin)) continue;
        if (((outputs >> (2 + n)) & 1) === 0) io.release([pin]);
        else io.set(pin, ((outputs >> n) & 1) !== 0 ? ((flags >> n) & 1) === 0 : ((outputs >> (4 + n)) & 1) !== 0);
      }
    },
    describe: () => ({
      mode: MODE_NAMES[mode] as string,
      bitRate: mode === MODE.config ? 0 : Math.round(1e12 / bitTiming().bit),
      transmitErrors: can.transmitErrors,
      receiveErrors: can.receiveErrors,
      busOff: can.busOff,
      messagesSent: sentCount,
      messagesReceived: receivedCount,
      lastId,
    }),
  };
}

const CAN_CONTROLLER_LIMITS = [
  'CAN çerçeveleri bit bit gönderilir: bit doldurma, CRC, tahkim, onay, hata çerçevesi ve hata sayaçları gerçek kurallarla çalışır.',
  'Kristal hatası yoktur; bu nedenle bit içinde yeniden eşitleme (SJW) ve üçlü örnekleme etkisizdir. CLKOUT saat çıkışı üretilmez.',
];

const crystal = (frequency: number) => numberParam('crystalFrequency', 'Hz', 'Denetleyicinin kristali; bit hızı buna göre hesaplanır.', { default: frequency, min: 1e6, max: 40e6 });

const mcp2515 = chip({
  id: 'mcp2515',
  aliases: ['can-controller'],
  tr: 'CAN denetleyicisi (MCP2515)',
  en: 'CAN controller (MCP2515)',
  category: 'digital',
  pins:
    'txcan:o rxcan:i+ clkout=clkout_sof:o tx0rts:i+ tx1rts:i+ tx2rts:i+ osc2:a osc1:a vss=gnd:g rx1bf:z rx0bf:z int:o sck:i si=mosi:i so=miso:z cs:i+ reset:i+ vdd=vcc:p',
  supply: [2.7, 5, 5e-3],
  params: [crystal(16e6)],
  limits: [...CAN_CONTROLLER_LIMITS, 'OSC1/OSC2 uçlarına kristal bağlı değilse denetleyici SPI\'dan yanıt verir ama hatta katılmaz.'],
  check: 'Yazmaç haritası, SPI komutları ve bit zamanlaması (veri sayfası DS21801)',
  tests: TESTS,
  build(p) {
    if (p.connected('osc1')) p.r('osc-bias', 'osc1', 'gnd', 1e6);
    if (p.connected('osc1') && p.connected('osc2')) p.r('osc-feedback', 'osc1', 'osc2', 1e6);
    else if (p.connected('osc2')) p.r('osc-hold', 'osc2', 'gnd', 1e6);
  },
  program: (io) =>
    mcp2515Program(io, {
      level: () => !io.low('rxcan'),
      drive: (recessive) => io.set('txcan', recessive),
      clocked: () => io.connected('osc1'),
    }),
});

interface SharedLine {
  /** Denetleyicinin hatta istediği düzey: baskın mı? */
  driven: boolean;
  /** Alıcının gördüğü düzey: çekinik mi? */
  recessive: boolean;
  changed(time: number): void;
}

const mcp2515Module = chip<SharedLine>({
  id: 'mcp2515-can-module',
  aliases: ['can-module'],
  tr: 'CAN modülü (MCP2515 + TJA1050)',
  en: 'CAN bus module (MCP2515 + TJA1050)',
  category: 'module',
  pins: 'int:o sck:i si=mosi:i so=miso:z cs:i+ gnd:g vcc:p canh=h:a canl=l:a',
  supply: [4.5, 5, 12e-3],
  params: [crystal(8e6), booleanParam('terminator', 'J1 atlaması takılı: 120 Ω sonlandırma direnci hatta.', true)],
  limits: [...CAN_CONTROLLER_LIMITS, 'Karttaki RESET, RXnBF ve TXnRTS uçları dışarı çıkarılmamıştır. Çoğu kartta 8 MHz kristal bulunur; başka değer `crystalFrequency` ile seçilir.'],
  check: 'İki düğüm arasında standart ve genişletilmiş çerçeve aktarımı, tahkim ve onay hatası',
  tests: TESTS,
  build(p) {
    const line: SharedLine = { driven: false, recessive: true, changed() {} };
    const canh = at(p, 'canh');
    const canl = at(p, 'canl');
    if (p.flag('terminator')) p.r('terminator', canh, canl, 120);
    p.f('transceiver', 'can-transceiver', ['vcc', 'gnd', canh, canl], (vcc, gnd, high, low) => {
      const dominant = new Ramp(30e-9);
      const seen: Toggle = follow(all(above(vcc, gnd, FIVE_VOLT_CAN.minimum, 0.3), dominantOn(high, low)), 20e-9, 40e-9, 40e-9);
      const base = toggling([seen]);
      return {
        ...base,
        ramps: [...(base.ramps ?? []), dominant],
        update(volts, time, immediate) {
          const changed = base.update?.(volts, time, immediate) ?? false;
          if (line.recessive === seen.on) {
            line.recessive = !seen.on;
            line.changed(time);
          }
          return dominant.go(line.driven ? 1 : 0, time, immediate) || changed;
        },
        currents: (f) => driveCan(f, FIVE_VOLT_CAN, vcc, gnd, high, low, f.level(dominant)),
        quantities: (volts) => ({ busVoltage: volt(volts, high, low) }),
      };
    });
    return line;
  },
  program(io, line) {
    line.changed = (time) => io.wakeAt(Math.max(io.timePs, Math.round(time * 1e12)));
    return mcp2515Program(io, {
      level: () => line.recessive,
      drive: (recessive) => {
        line.driven = !recessive;
      },
      clocked: () => true,
    });
  },
});

/* ------------------------------------------------------------------ */
/* USB - seri dönüştürücü yongaları                                      */
/* ------------------------------------------------------------------ */

/** Yonganın dışarı verdiği 3,3 V: besleme daha düşükse onu izler. */
function threeVoltOutput(p: PartBuilder, supply: string, pin: string, limit: number): void {
  if (!p.connected(pin)) return;
  p.f('regulator', 'regulated-feed', [supply, pin, 'gnd'], (from, out, gnd) => {
    const feed = new Feed(from, out, gnd, (v) => Math.min(3.3, v(from, gnd)), 2, limit);
    return { ...toggling([feed.limited]), currents: (f) => void feed.currents(f) };
  });
}

/** USB veri uçları: numaralandırma yoktur, uçlar yalnızca boşta kalmaz. */
function usbPins(p: PartBuilder, pins: readonly string[]): void {
  for (const pin of pins) if (p.connected(pin)) p.r(`usb-${pin}`, pin, 'gnd', 15e3);
}

const CH340_PINS = 'gnd:g txd=tx:o rxd=rx:i+ v3:a udp:a udn:a';
const CH340_LIMIT = 'Yonga USB hattından beslenir: devrede VCC\'ye 5 V (ya da 3,3 V) verilmelidir. R232 bacağının ters çevirme işlevi yoktur.';

const ch340c = usbSerial({
  id: 'ch340c',
  name: 'CH340C',
  pins: `${CH340_PINS} cts:i+ dsr:i+ ri:i+ dcd:i+ dtr:o rts:o r232:i- vcc:p`,
  supply: [3, 5, 12e-3],
  tests: TESTS,
  handshake: ['dtr', 'rts'],
  limits: [CH340_LIMIT],
  build(p) {
    threeVoltOutput(p, 'vcc', 'v3', 25e-3);
    usbPins(p, ['udp', 'udn']);
  },
});

const ch340g = usbSerial({
  id: 'ch340g',
  aliases: ['ch340'],
  name: 'CH340G',
  pins: `${CH340_PINS} xi:a xo:a cts:i+ dsr:i+ ri:i+ dcd:i+ dtr:o rts:o r232:i- vcc:p`,
  supply: [3, 5, 12e-3],
  tests: TESTS,
  handshake: ['dtr', 'rts'],
  limits: [CH340_LIMIT, 'XI/XO uçlarına 12 MHz kristal bağlı değilse yonga çalışmaz.'],
  crystal: 'xi',
  build(p) {
    threeVoltOutput(p, 'vcc', 'v3', 25e-3);
    usbPins(p, ['udp', 'udn']);
    for (const pin of ['xi', 'xo']) if (p.connected(pin)) p.r(`bias-${pin}`, pin, 'gnd', 1e6);
  },
});

const ft232rl = usbSerial({
  id: 'ft232rl',
  aliases: ['ft232'],
  name: 'FT232RL',
  pins:
    'vccio:p gnd:g txd=tx:o dtr:o rts:o rxd=rx:i+ ri:i+ dsr:i+ dcd:i+ cts:i+ cbus4:o cbus2:o cbus3:o usbdp:a usbdm:a 3v3out:a reset:i+ vcc:a cbus1:o cbus0:o agnd:a test:a osci:a osco:a',
  supply: [1.8, 5, 1e-3],
  tests: TESTS,
  handshake: ['dtr', 'rts', 'cbus3'],
  limits: [
    'Yonga USB hattından beslenir: devrede VCC\'ye 5 V, VCCIO\'ya mantık düzeyi (5 V ya da 3V3OUT) verilmelidir.',
    'CBUS uçları fabrika ayarındadır: CBUS0 TX LED, CBUS1 RX LED, CBUS2 TXDEN, CBUS3 PWREN#, CBUS4 SLEEP#. EEPROM ayarları ve bit-bang kipi yoktur.',
  ],
  core: 'vcc',
  activity: { sending: 'cbus0', receiving: 'cbus1', enable: 'cbus2', awake: 'cbus4' },
  build(p) {
    if (p.connected('vcc')) p.r('core', 'vcc', 'gnd', 5 / 15e-3);
    threeVoltOutput(p, p.connected('vcc') ? 'vcc' : 'vccio', '3v3out', 50e-3);
    usbPins(p, ['usbdp', 'usbdm']);
    for (const pin of ['agnd', 'test']) if (p.connected(pin)) p.r(`tie-${pin}`, pin, 'gnd', 10);
    for (const pin of ['osci', 'osco']) if (p.connected(pin)) p.r(`bias-${pin}`, pin, 'gnd', 1e6);
  },
});

export const LINK_MODELS: ComponentSimulationModel[] = [
  max232,
  max3232,
  ...RS485_MODELS,
  ...CAN_TRANSCEIVERS,
  mcp2515,
  mcp2515Module,
  ch340c,
  ch340g,
  ft232rl,
];
