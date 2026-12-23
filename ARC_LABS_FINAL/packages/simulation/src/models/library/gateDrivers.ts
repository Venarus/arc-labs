/**
 * MOSFET/IGBT kapı sürücüleri: üst + alt sürücüler (IR2101, IR2104, IR2110, IR2184), osilatörlü yarım köprü
 * sürücüsü (IR2153) ve tek uçlu sürücüler (TC4420, TC4427).
 *
 * Üst sürücü VB–VS arasından beslenir: bootstrap diyodu ve kondansatörü kullanıcının devresidir, kondansatör
 * boşalırsa üst çıkış düşük gerilim kilidiyle kapanır.
 */

import type { ComponentSimulationModel } from '../types.ts';
import type { Toggle } from '../elements/functional.ts';
import { toggling } from '../elements/functional.ts';
import { numberParam } from './helpers.ts';
import { part } from './part.ts';
import { above, aboveShare, all, element, follow, gated, not, PushPull, supervised, volt } from './switching.ts';
import type { Condition } from './switching.ts';

const TESTS = ['tests/models/gate-drivers.test.ts'];
const LIMITS = [
  'Çıkış katı sabit dirençle modellenir; tepe akımı 15 V beslemede veri sayfası değerine denk gelir.',
  'VS ucunun eksi gerilime ve dV/dt\'ye dayanımı denetlenmez.',
];

const DRIVER_PARAMETERS = (onDelay: number, offDelay: number, source: number, sink: number) => [
  numberParam('turnOnDelay', 's', 'Girişten çıkışın yükselmesine gecikme.', { default: onDelay, min: 0 }),
  numberParam('turnOffDelay', 's', 'Girişten çıkışın düşmesine gecikme.', { default: offDelay, min: 0 }),
  numberParam('sourceResistance', 'Ω', 'Çıkışın yükseğe sürme direnci.', { default: source, min: 0, exclusiveMin: true }),
  numberParam('sinkResistance', 'Ω', 'Çıkışın alçağa sürme direnci.', { default: sink, min: 0, exclusiveMin: true }),
  numberParam('undervoltageOn', 'V', 'Düşük gerilim kilidinin açıldığı gerilim.', { default: 8.9, min: 0 }),
  numberParam('undervoltageOff', 'V', 'Düşük gerilim kilidinin devreye girdiği gerilim.', { default: 8.2, min: 0 }),
];

interface HalfBridgeDriver {
  id: string;
  tr: string;
  en: string;
  pins: string;
  check: string;
  onDelay: number;
  offDelay: number;
  source: number;
  sink: number;
  /** Giriş uçları (toprağa ya da beslemeye çekili). */
  inputs: readonly string[];
  /** Mantık beslemesi ve toprağı ayrı olan parçada uç adları. */
  logicRails?: readonly [string, string];
  /** Üst ve alt çıkışın koşulu: `on(ad)` girişin yüksek olmasıdır. */
  high(on: (name: string) => Condition): Condition;
  low(on: (name: string) => Condition): Condition;
}

function halfBridgeDriver(options: HalfBridgeDriver): ComponentSimulationModel {
  return part({
    id: options.id,
    tr: options.tr,
    en: options.en,
    category: 'drivers',
    pins: options.pins,
    params: DRIVER_PARAMETERS(options.onDelay, options.offDelay, options.source, options.sink),
    limits: LIMITS,
    check: options.check,
    tests: TESTS,
    build(p) {
      const [enable, disable] = [p.num('undervoltageOn'), p.num('undervoltageOff')];
      const stage = {
        highOhms: p.num('sourceResistance'),
        lowOhms: p.num('sinkResistance'),
        delayOn: p.num('turnOnDelay'),
        delayOff: p.num('turnOffDelay'),
      };
      const rails = options.logicRails ?? [];
      element(p, 'driver', 'half-bridge-driver', ['vcc', 'com', 'vb', 'vs', 'ho', 'lo', ...rails, ...options.inputs], (t) => {
        const at = (name: string): number => t[name] as number;
        const [vcc, com, vb, vs] = [at('vcc'), at('com'), at('vb'), at('vs')];
        const ground = rails.length === 2 ? at(rails[1] as string) : com;
        const lockout = (rail: number, reference: number): Toggle => follow(above(rail, reference, (enable + disable) / 2, enable - disable), 1e-6);
        const supply = lockout(vcc, com);
        const boot = lockout(vb, vs);
        const on = (name: string): Condition =>
          rails.length === 2 ? aboveShare(at(name), ground, at(rails[0] as string), 0.52, 1) : above(at(name), ground, 1.7, 1);
        const both: Condition = (volts, held) => (supply.on && boot.on ? options.high(on)(volts, held) : -1);
        const upper = new PushPull(at('ho'), vs, vb, both, stage);
        const lower = new PushPull(at('lo'), com, vcc, gated(supply, options.low(on)), stage);
        return {
          ...toggling([supply, boot, upper.output, lower.output]),
          currents(f) {
            upper.currents(f);
            lower.currents(f);
            for (const input of options.inputs) f.resistor(at(input), ground, input === 'sd' && options.id !== 'ir2110' ? 1e6 : 500e3);
            f.load(vcc, com, 150e-6, 2);
            f.load(vb, vs, 55e-6, 2);
            f.resistor(vs, com, 100e6);
            if (rails.length === 2) {
              f.resistor(ground, com, 100e6);
              f.load(at(rails[0] as string), ground, 15e-6, 1);
            }
          },
          state: () => ({ ready: supply.on, bootstrapReady: boot.on, ho: upper.output.on, lo: lower.output.on }),
        };
      });
    },
  });
}

const HIGH_LOW = (on: (name: string) => Condition, input: string): Condition => on(input);

const ir2101 = halfBridgeDriver({
  id: 'ir2101',
  tr: 'Üst/alt kapı sürücüsü (IR2101)',
  en: 'High- and low-side gate driver (IR2101)',
  pins: 'vcc:p hin:i lin:i com=gnd:g lo:o vs:a ho:o vb:a',
  check: 'IR2101: HIN → HO, LIN → LO; t_on = 160 ns, t_off = 150 ns; 210 mA / 360 mA',
  onDelay: 160e-9,
  offDelay: 150e-9,
  source: 60,
  sink: 35,
  inputs: ['hin', 'lin'],
  high: (on) => HIGH_LOW(on, 'hin'),
  low: (on) => HIGH_LOW(on, 'lin'),
});

const ir2110 = halfBridgeDriver({
  id: 'ir2110',
  tr: 'Üst/alt kapı sürücüsü (IR2110)',
  en: 'High- and low-side gate driver (IR2110)',
  pins: 'lo:o com:g vcc:p vs:a vb:a ho:o vdd:p hin:i sd:i? lin:i vss=gnd:g',
  check: 'IR2110: HIN → HO, LIN → LO, SD ikisini kapatır; t_on = 120 ns, t_off = 94 ns; 2 A; giriş eşiği V_DD ile ölçeklenir',
  onDelay: 120e-9,
  offDelay: 94e-9,
  source: 6,
  sink: 5,
  inputs: ['hin', 'lin', 'sd'],
  logicRails: ['vdd', 'vss'],
  high: (on) => all(on('hin'), not(on('sd'))),
  low: (on) => all(on('lin'), not(on('sd'))),
});

/** Tek girişli sürücüler: ölü zaman, açılma ve kapanma gecikmelerinin farkıdır. */
const oneInput = (id: string, name: string, onDelay: number, offDelay: number, source: number, sink: number, pins: string, check: string): ComponentSimulationModel =>
  halfBridgeDriver({
    id,
    tr: `Yarım köprü sürücüsü (${name})`,
    en: `Half-bridge driver (${name})`,
    pins,
    check,
    onDelay,
    offDelay,
    source,
    sink,
    inputs: ['in', 'sd'],
    high: (on) => all(on('sd'), on('in')),
    low: (on) => all(on('sd'), not(on('in'))),
  });

const ir2104 = oneInput('ir2104', 'IR2104', 680e-9, 150e-9, 60, 35, 'vcc:p in:i sd=nsd:i com=gnd:g lo:o vs:a ho:o vb:a',
  'IR2104: IN yüksek → HO, alçak → LO; t_on = 680 ns, t_off = 150 ns → 520 ns ölü zaman');
const ir2184 = oneInput('ir2184', 'IR2184', 680e-9, 270e-9, 7, 5.5, 'in:i sd=nsd:i com=gnd:g lo:o vcc:p vs:a ho:o vb:a',
  'IR2184: IN yüksek → HO, alçak → LO; t_on = 680 ns, t_off = 270 ns → 400 ns ölü zaman; 1,9 A / 2,3 A');

/* ------------------------------------------------------------------ */
/* IR2153                                                               */
/* ------------------------------------------------------------------ */

const ir2153 = part({
  id: 'ir2153',
  aliases: ['ir2153d', 'ir2151'],
  tr: 'Osilatörlü yarım köprü sürücüsü (IR2153)',
  en: 'Self-oscillating half-bridge driver (IR2153)',
  category: 'drivers',
  pins: 'vcc:p rt:a ct:a com=gnd:g lo:o vs:a ho:o vb:a',
  params: DRIVER_PARAMETERS(1.2e-6, 150e-9, 90, 50).map((spec) => (spec.name === 'undervoltageOn' ? { ...spec, default: 9 } : spec.name === 'undervoltageOff' ? { ...spec, default: 8 } : spec)),
  limits: [...LIMITS, 'DC çözümünde osilatör durur (iki çıkış da kapalı).'],
  check: 'IR2153: f = 1/(1,4·(R_T + 75 Ω)·C_T), 1,2 µs ölü zaman, 15,6 V dahili kenetleme, kilit 9/8 V',
  tests: TESTS,
  build(p) {
    const [enable, disable] = [p.num('undervoltageOn'), p.num('undervoltageOff')];
    const stage = {
      highOhms: p.num('sourceResistance'),
      lowOhms: p.num('sinkResistance'),
      delayOn: p.num('turnOnDelay'),
      delayOff: p.num('turnOffDelay'),
    };
    element(p, 'driver', 'half-bridge-driver', ['vcc', 'com', 'rt', 'ct', 'vb', 'vs', 'ho', 'lo'], (t) => {
      const supply = follow(above(t.vcc, t.com, (enable + disable) / 2, enable - disable), 1e-6);
      const boot = follow(above(t.vb, t.vs, 8, 1), 1e-6);
      /** Yüksekken C_T dolar: 1/3 ile 2/3·V_CC arasında 555 gibi salınır. */
      const charging = follow(
        (volts, held) => {
          const [ct, rail] = [volt(volts, t.ct, t.com), volt(volts, t.vcc, t.com)];
          return held ? (2 / 3) * rail - ct : rail / 3 - ct;
        },
        20e-9,
      );
      const upper = new PushPull(t.ho, t.vs, t.vb, () => (supply.on && boot.on && charging.on ? 1 : -1), stage);
      const lower = new PushPull(t.lo, t.com, t.vcc, () => (supply.on && !charging.on ? 1 : -1), stage);
      return {
        ...supervised([supply, boot, charging, upper.output, lower.output], () => false),
        frozenInDc: true,
        start(volts) {
          supply.update(volts, 0, true);
          boot.update(volts, 0, true);
        },
        currents(f) {
          const run = f.level(supply.ramp);
          const up = f.level(charging.ramp);
          upper.currents(f);
          lower.currents(f);
          f.switch(t.vcc, t.rt, run * up, 75);
          f.switch(t.rt, t.com, run * (1 - up), 75);
          f.resistor(t.ct, t.com, 100e6);
          f.resistor(t.vs, t.com, 100e6);
          f.diode(t.com, t.vcc, 0.7, 5);
          f.diode(t.vcc, t.com, 15.6, 5);
          f.load(t.vcc, t.com, 75e-6 + 0.4e-3 * run, 2);
          f.load(t.vb, t.vs, 50e-6, 2);
        },
        state: () => ({ ready: supply.on, bootstrapReady: boot.on, ho: upper.output.on, lo: lower.output.on }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* TC4420, TC4427                                                       */
/* ------------------------------------------------------------------ */

interface LowSideDriver {
  id: string;
  aliases: string[];
  name: string;
  pins: string;
  check: string;
  channels: readonly (readonly [input: string, output: string])[];
  source: number;
  sink: number;
  delay: number;
  joined?: string[][];
}

function lowSideDriver(options: LowSideDriver): ComponentSimulationModel {
  const { joined } = options;
  return part({
    id: options.id,
    aliases: options.aliases,
    tr: `Kapı sürücüsü (${options.name})`,
    en: `Gate driver (${options.name})`,
    category: 'drivers',
    pins: options.pins,
    params: [
      numberParam('sourceResistance', 'Ω', 'Çıkışın yükseğe sürme direnci.', { default: options.source, min: 0, exclusiveMin: true }),
      numberParam('sinkResistance', 'Ω', 'Çıkışın alçağa sürme direnci.', { default: options.sink, min: 0, exclusiveMin: true }),
      numberParam('propagationDelay', 's', 'Girişten çıkışa gecikme.', { default: options.delay, min: 0 }),
    ],
    limits: ['Çıkış katı sabit dirençle modellenir; tepe akımı 18 V beslemede veri sayfası değerine denk gelir.'],
    check: options.check,
    tests: TESTS,
    ...(joined === undefined ? {} : { joined: () => joined }),
    build(p) {
      const delay = p.num('propagationDelay');
      const stage = { highOhms: p.num('sourceResistance'), lowOhms: p.num('sinkResistance'), delayOn: delay, delayOff: delay };
      element(p, 'driver', 'gate-driver', ['vdd', 'gnd', ...options.channels.flat()], (t) => {
        const at = (name: string): number => t[name] as number;
        const powered = above(at('vdd'), at('gnd'), 4, 0.4);
        const stages = options.channels.map(
          ([input, output]) => new PushPull(at(output), at('gnd'), at('vdd'), all(powered, above(at(input), at('gnd'), 1.5, 0.3)), stage),
        );
        return {
          ...toggling(stages.map((entry) => entry.output)),
          currents(f) {
            for (const entry of stages) entry.currents(f);
            for (const [input] of options.channels) f.resistor(at(input), at('gnd'), 1e6);
            f.load(at('vdd'), at('gnd'), 0.5e-3, 1);
          },
          state: () => Object.fromEntries(options.channels.map(([, output], k) => [output, (stages[k] as PushPull).output.on])),
        };
      });
    },
  });
}

const tc4420 = lowSideDriver({
  id: 'tc4420',
  aliases: ['mic4420'],
  name: 'TC4420, 6 A',
  pins: 'vdd=vcc:p in=input:i gnd:g out=output:o',
  check: 'Microchip TC4420: evirmeyen sürücü, V_IH = 2,4 V, V_IL = 0,8 V, 55 ns gecikme, 2,1/1,5 Ω çıkış',
  channels: [['in', 'out']],
  source: 2.1,
  sink: 1.5,
  delay: 55e-9,
});

const tc4427 = lowSideDriver({
  id: 'tc4427',
  aliases: ['mic4427'],
  name: 'TC4427, 2 × 1,5 A',
  pins: 'ina=in_a:i gnd:g inb=in_b:i outb=out_b:o vdd=vcc:p outa=out_a:o',
  check: 'Microchip TC4427: iki evirmeyen sürücü, V_IH = 2,4 V, V_IL = 0,8 V, 30 ns gecikme, 7 Ω çıkış',
  channels: [
    ['ina', 'outa'],
    ['inb', 'outb'],
  ],
  source: 7,
  sink: 7,
  delay: 30e-9,
});

export const GATE_DRIVER_MODELS: ComponentSimulationModel[] = [ir2101, ir2104, ir2110, ir2184, ir2153, tc4420, tc4427];
