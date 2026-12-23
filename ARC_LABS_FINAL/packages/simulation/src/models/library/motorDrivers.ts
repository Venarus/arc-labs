/**
 * Motor sürücüleri: H köprüleri (DRV8833, TB6612FNG, L9110S, L298N modülü), adım motoru sürücüleri
 * (A4988, DRV8825) ve MOSFET anahtar modülü.
 *
 * Çıkış katları iletim direnci (MOSFET) ya da doyma gerilimi (bipolar) ile, serbest geçiş diyotlarıyla
 * birlikte modellenir; motorun zıt elektromotor kuvveti ve bobin akımı gerçek yolundan akar.
 */

import type { ComponentSimulationModel } from '../types.ts';
import { Ramp, smoothClamp, softplus, toggling } from '../elements/functional.ts';
import type { Flow } from '../elements/functional.ts';
import { live, numberParam } from './helpers.ts';
import { part } from './part.ts';
import type { PartBuilder } from './part.ts';
import { above, aboveShare, all, any, element, Feed, follow, gated, HalfBridge, lesser, not, supervised } from './switching.ts';
import type { BridgeOptions, Condition } from './switching.ts';

const TESTS = ['tests/models/motor-drivers.test.ts'];
const NO_PROTECTION = 'Aşırı akım ve aşırı sıcaklık koruması devreye girmez; sınır aşımı yalnızca parça sınırı olarak bildirilir.';

/** Bir kanalın çalışma durumu: iki çıkışın seviyesinden okunur. */
function motion(one: HalfBridge, two: HalfBridge): string {
  if (one.level === 'high' && two.level === 'low') return 'forward';
  if (one.level === 'low' && two.level === 'high') return 'reverse';
  if (one.level === 'low' && two.level === 'low') return 'brake';
  return 'coast';
}

/** Bağlı olmayan akım ölçme ucu modülün üzerinde toprağa bağlıdır. */
function senseToGround(p: PartBuilder, pin: string): void {
  if (!p.connected(pin)) p.r(`${pin}.gnd`, pin, 'gnd', 1e-3);
}

/* ------------------------------------------------------------------ */
/* DRV8833                                                              */
/* ------------------------------------------------------------------ */

const drv8833 = part({
  id: 'drv8833',
  tr: 'Çift H köprüsü (DRV8833)',
  en: 'Dual H-bridge (DRV8833)',
  category: 'drivers',
  pins: 'sleep=nsleep|slp:i aout1:a aisen:a? aout2:a bout2:a bisen:a? bout1:a fault=nfault|flt:d bin1:i bin2:i vcp:a? vm:p gnd:g vint:a? ain2:i ain1:i',
  params: [numberParam('onResistance', 'Ω', 'Bir anahtarın iletim direnci.', { default: 0.18, min: 0, exclusiveMin: true })],
  limits: [NO_PROTECTION, 'AISEN/BISEN direnciyle akım sınırlama (PWM kıyma) modellenmez; direnç seri direnç olarak hesaba girer.'],
  check: 'TI SLVSAR1 doğruluk tablosu: 00 boşta, 10 ileri, 01 geri, 11 fren; R_DS(on) = 360 mΩ (üst + alt)',
  tests: TESTS,
  build(p) {
    const ohms = p.num('onResistance');
    senseToGround(p, 'aisen');
    senseToGround(p, 'bisen');
    const names = ['vm', 'gnd', 'sleep', 'fault', 'vint', 'vcp', 'ain1', 'ain2', 'aout1', 'aout2', 'aisen', 'bin1', 'bin2', 'bout1', 'bout2', 'bisen'] as const;
    element(p, 'bridge', 'h-bridge', names, (t) => {
      const awake = follow(all(above(t.vm, t.gnd, 2.6, 0.2), above(t.sleep, t.gnd, 1.4, 0.4)), 1e-6);
      const logic = (pin: number): Condition => above(pin, t.gnd, 1.35, 0.4);
      const options: BridgeOptions = { highOhms: ohms, lowOhms: ohms };
      const half = (out: number, sense: number, own: number, other: number): HalfBridge =>
        new HalfBridge(out, sense, t.vm, gated(awake, all(logic(own), not(logic(other)))), gated(awake, logic(other)), options);
      const a = [half(t.aout1, t.aisen, t.ain1, t.ain2), half(t.aout2, t.aisen, t.ain2, t.ain1)] as const;
      const b = [half(t.bout1, t.bisen, t.bin1, t.bin2), half(t.bout2, t.bisen, t.bin2, t.bin1)] as const;
      const halves = [...a, ...b];
      return {
        ...toggling([awake, ...halves.flatMap((bridge) => bridge.toggles)]),
        currents(f) {
          const on = f.level(awake.ramp);
          for (const bridge of halves) bridge.currents(f);
          for (const input of [t.ain1, t.ain2, t.bin1, t.bin2]) f.resistor(input, t.gnd, 150e3);
          f.resistor(t.sleep, t.gnd, 500e3);
          f.resistor(t.fault, t.gnd, 1e9);
          f.source(t.vint, t.gnd, on * lesser(f.v(t.vm, t.gnd), 3.3), 50);
          f.source(t.vcp, t.vm, 5 * on, 10e3);
          f.load(t.vm, t.gnd, 5e-6 + 1.7e-3 * on, 1);
        },
        state: () => ({ awake: awake.on, a: motion(...a), b: motion(...b) }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* TB6612FNG                                                            */
/* ------------------------------------------------------------------ */

const tb6612 = part({
  id: 'tb6612fng',
  aliases: ['tb6612'],
  tr: 'Çift motor sürücü (TB6612FNG)',
  en: 'Dual motor driver (TB6612FNG)',
  category: 'drivers',
  pins: 'gnd:g vcc:p ao1:a ao2:a bo2:a bo1:a vm=vmot:p pwma:i ain2:i ain1:i stby:i bin1:i bin2:i pwmb:i',
  params: [numberParam('onResistance', 'Ω', 'Bir anahtarın iletim direnci (üst + alt toplamı 0,5 Ω).', { default: 0.25, min: 0, exclusiveMin: true })],
  limits: [NO_PROTECTION],
  check: 'Toshiba TB6612FNG doğruluk tablosu (CW, CCW, kısa fren, durma, bekleme); V_IH = 0,7·V_CC, V_IL = 0,3·V_CC',
  tests: TESTS,
  build(p) {
    const ohms = p.num('onResistance');
    const names = ['gnd', 'vcc', 'vm', 'stby', 'pwma', 'ain1', 'ain2', 'ao1', 'ao2', 'pwmb', 'bin1', 'bin2', 'bo1', 'bo2'] as const;
    element(p, 'bridge', 'h-bridge', names, (t) => {
      const logic = (pin: number): Condition => aboveShare(pin, t.gnd, t.vcc, 0.5, 0.4);
      const awake = follow(all(above(t.vcc, t.gnd, 2.2, 0.4), above(t.vm, t.gnd, 2, 0.4), logic(t.stby)), 1e-6);
      const options: BridgeOptions = { highOhms: ohms, lowOhms: ohms };
      const half = (out: number, pwm: number, own: number, other: number): HalfBridge => {
        const drive = all(logic(pwm), logic(own), not(logic(other)));
        return new HalfBridge(out, t.gnd, t.vm, gated(awake, drive), gated(awake, all(any(logic(own), logic(other)), not(drive))), options);
      };
      const a = [half(t.ao1, t.pwma, t.ain1, t.ain2), half(t.ao2, t.pwma, t.ain2, t.ain1)] as const;
      const b = [half(t.bo1, t.pwmb, t.bin1, t.bin2), half(t.bo2, t.pwmb, t.bin2, t.bin1)] as const;
      const halves = [...a, ...b];
      return {
        ...toggling([awake, ...halves.flatMap((bridge) => bridge.toggles)]),
        currents(f) {
          for (const bridge of halves) bridge.currents(f);
          for (const input of [t.stby, t.pwma, t.ain1, t.ain2, t.pwmb, t.bin1, t.bin2]) f.resistor(input, t.gnd, 200e3);
          f.load(t.vcc, t.gnd, 1.1e-3, 1);
          f.load(t.vm, t.gnd, 1e-6, 1);
        },
        state: () => ({ awake: awake.on, a: motion(...a), b: motion(...b) }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* L9110S                                                               */
/* ------------------------------------------------------------------ */

const L9110_LIMITS = [
  NO_PROTECTION,
  'İki giriş aynı seviyedeyken iki çıkış da GND\'ye çekilir (fren). Üreticilerin veri sayfaları 11 durumunda ayrışır.',
];
const L9110_OPTIONS: BridgeOptions = { highOhms: 0.9, lowOhms: 0.6, highDrop: 0.05, lowDrop: 0.05 };
const L9110_CHECK = 'L9110S doğruluk tablosu; 750 mA yükte toplam gerilim düşümü yaklaşık 1,2 V';

interface TwoInputChannel {
  one: number;
  two: number;
  outOne: number;
  outTwo: number;
}

/** Her zaman sürülen köprü: 10 → OA yüksek, 01 → OB yüksek, 00 ve 11 → ikisi alçak. */
function alwaysDriven(channel: TwoInputChannel, vcc: number, gnd: number): [HalfBridge, HalfBridge] {
  const powered = above(vcc, gnd, 2.2, 0.2);
  const logic = (pin: number): Condition => above(pin, gnd, 1.6, 0.4);
  const half = (out: number, own: number, other: number): HalfBridge => {
    const drive = all(logic(own), not(logic(other)));
    return new HalfBridge(out, gnd, vcc, all(powered, drive), all(powered, not(drive)), L9110_OPTIONS);
  };
  return [half(channel.outOne, channel.one, channel.two), half(channel.outTwo, channel.two, channel.one)];
}

const l9110s = part({
  id: 'l9110s',
  tr: 'H köprüsü (L9110S)',
  en: 'H-bridge (L9110S)',
  category: 'drivers',
  pins: 'oa:a vcc:p ob:a gnd:g ia:i ib:i',
  limits: L9110_LIMITS,
  check: L9110_CHECK,
  tests: TESTS,
  build(p) {
    element(p, 'bridge', 'h-bridge', ['vcc', 'gnd', 'ia', 'ib', 'oa', 'ob'], (t) => {
      const pair = alwaysDriven({ one: t.ia, two: t.ib, outOne: t.oa, outTwo: t.ob }, t.vcc, t.gnd);
      return {
        ...toggling(pair.flatMap((bridge) => bridge.toggles)),
        currents(f) {
          for (const bridge of pair) bridge.currents(f);
          for (const input of [t.ia, t.ib]) f.resistor(input, t.gnd, 100e3);
          f.load(t.vcc, t.gnd, 0.35e-3, 1);
        },
        state: () => ({ direction: motion(...pair) }),
      };
    });
  },
});

const l9110sModule = part({
  id: 'l9110s-module',
  tr: 'Çift motor sürücü modülü (L9110S)',
  en: 'Dual motor driver module (L9110S)',
  category: 'drivers',
  pins:
    'bia=bnia|b1a:i bib=bnib|b1b:i gnd:g vcc:p aia=ania|a1a:i aib=anib|a1b:i ' +
    'motorb1=motornb1:a motorb2=motornb2:a motora1=motorna1:a motora2=motorna2:a',
  limits: L9110_LIMITS,
  check: L9110_CHECK,
  tests: TESTS,
  build(p) {
    const names = ['vcc', 'gnd', 'aia', 'aib', 'motora1', 'motora2', 'bia', 'bib', 'motorb1', 'motorb2'] as const;
    element(p, 'bridge', 'h-bridge', names, (t) => {
      const a = alwaysDriven({ one: t.aia, two: t.aib, outOne: t.motora1, outTwo: t.motora2 }, t.vcc, t.gnd);
      const b = alwaysDriven({ one: t.bia, two: t.bib, outOne: t.motorb1, outTwo: t.motorb2 }, t.vcc, t.gnd);
      return {
        ...toggling([...a, ...b].flatMap((bridge) => bridge.toggles)),
        currents(f) {
          for (const bridge of [...a, ...b]) bridge.currents(f);
          // Modülde girişler 10 kΩ ile beslemeye çekilidir: boş bırakılan iki giriş motoru durdurur.
          for (const input of [t.aia, t.aib, t.bia, t.bib]) f.resistor(t.vcc, input, 10e3);
          f.load(t.vcc, t.gnd, 2e-3, 1);
        },
        state: () => ({ a: motion(...a), b: motion(...b) }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* L298N modülü                                                         */
/* ------------------------------------------------------------------ */

const l298nModule = part({
  id: 'l298n-module',
  tr: 'Çift motor sürücü modülü (L298N)',
  en: 'Dual motor driver module (L298N)',
  category: 'drivers',
  pins: 'out1:a out2:a out3:a out4:a vs=p12v|12v|vm:p gnd:g v5=p5v|5v|vss:a? ena:i? in1:i in2:i in3:i in4:i enb:i?',
  limits: [
    NO_PROTECTION,
    'ENA/ENB bağlanmamışsa üzerlerindeki köprü takılı sayılır (kanal hep açık). 78M05 köprüsü takılıdır: +12V beslenince +5V ucu 5 V verir.',
    'Çıkış katının doyma gerilimi sabit gerilim + dirençtir (1 A\'de toplam yaklaşık 2,5 V).',
  ],
  check: 'ST L298 veri sayfası: 1 A\'de V_CEsat(üst) = 1,35 V, V_CEsat(alt) = 1,2 V; ENABLE alçakken çıkışlar boşta',
  tests: TESTS,
  build(p) {
    const names = ['vs', 'gnd', 'v5', 'ena', 'in1', 'in2', 'out1', 'out2', 'enb', 'in3', 'in4', 'out3', 'out4'] as const;
    const jumpers = { ena: !p.connected('ena'), enb: !p.connected('enb') };
    element(p, 'bridge', 'h-bridge', names, (t) => {
      const regulator = new Feed(t.vs, t.v5, t.gnd, (v) => lesser(v(t.vs, t.gnd) - 1.7, 5), 0.3, 0.5);
      const logic = (pin: number): Condition => above(pin, t.gnd, 1.9, 0.5);
      const powered = follow(all(above(t.v5, t.gnd, 4, 0.4), above(t.vs, t.gnd, 4, 0.4)), 1e-6);
      const options: BridgeOptions = { highOhms: 0.65, lowOhms: 0.5, highDrop: 0.7, lowDrop: 0.7, diodeDrop: 0.7, seconds: 300e-9, deadTime: 700e-9 };
      const half = (out: number, enable: number, input: number): HalfBridge =>
        new HalfBridge(out, t.gnd, t.vs, gated(powered, all(logic(enable), logic(input))), gated(powered, all(logic(enable), not(logic(input)))), options);
      const a = [half(t.out1, t.ena, t.in1), half(t.out2, t.ena, t.in2)] as const;
      const b = [half(t.out3, t.enb, t.in3), half(t.out4, t.enb, t.in4)] as const;
      const halves = [...a, ...b];
      return {
        ...toggling([regulator.limited, powered, ...halves.flatMap((bridge) => bridge.toggles)]),
        currents(f) {
          regulator.currents(f);
          for (const bridge of halves) bridge.currents(f);
          for (const input of [t.in1, t.in2, t.in3, t.in4]) f.resistor(input, t.gnd, 100e3);
          f.resistor(jumpers.ena ? t.v5 : t.ena, jumpers.ena ? t.ena : t.gnd, jumpers.ena ? 10 : 100e3);
          f.resistor(jumpers.enb ? t.v5 : t.enb, jumpers.enb ? t.enb : t.gnd, jumpers.enb ? 10 : 100e3);
          f.load(t.v5, t.gnd, 30e-3, 1);
          f.load(t.vs, t.gnd, 10e-3, 1);
        },
        state: () => ({ powered: powered.on, a: motion(...a), b: motion(...b) }),
        visual: (volts) => ({ ledIntensity: Math.min(1, Math.max(0, ((volts[t.v5] as number) - (volts[t.gnd] as number) - 1.8) / 3)) }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* Adım motoru sürücüleri                                                */
/* ------------------------------------------------------------------ */

/** Elektriksel tur, adımın 1/32'si biriminde: 4 tam adım. Başlangıç (HOME) 45°'dir. */
const CYCLE = 128;
const HOME = 16;

/** Sıradaki kademe: tam adımda 45°, 135° …; mikro adımda 0°'dan başlayan ızgara. */
function advance(index: number, microsteps: number, up: boolean): number {
  const [step, offset] = [32 / microsteps, microsteps === 1 ? HOME : 0];
  const at = (index - offset) / step;
  const next = (up ? Math.floor(at + 1) : Math.ceil(at - 1)) * step + offset;
  return ((next % CYCLE) + CYCLE) % CYCLE;
}

interface StepperDriverOptions {
  id: string;
  aliases: string[];
  tr: string;
  en: string;
  pins: string;
  check: string;
  /** Mikro adım seçim uçları ve seçilen mikro adım sayısı (bit 0 = ilk uç). */
  mode: readonly string[];
  microsteps: readonly number[];
  /** Mantık beslemesi olan sürücüde eşik beslemenin yarısı, olmayanda sabit 1,45 V'tur. */
  logicSupply: boolean;
  minimumSupply: number;
  highOhms: number;
  lowOhms: number;
  limit: number;
  /** Boş bırakılan SLEEP ucu yükseğe (A4988 kartı) ya da toprağa (DRV8825) çekilir. */
  sleepPulledUp: boolean;
}

function stepperDriver(options: StepperDriverOptions): ComponentSimulationModel {
  return part({
    id: options.id,
    aliases: options.aliases,
    tr: options.tr,
    en: options.en,
    category: 'drivers',
    pins: options.pins,
    params: [
      live(numberParam('currentLimit', 'A', 'Faz akımı sınırı (kart üzerindeki trimpotla ayarlanan değer).', { default: options.limit, min: 0.05, max: 2.5 })),
    ],
    limits: [
      'Akım kıyma (PWM) dalgası gösterilmez: faz akımı ortalama değeriyle sürülür, beslemeden güç dengesine göre akım çekilir.',
      'Akım azalırken hızlı sönüm uygulanır; yavaş/karma sönüm ayarı ve onun atladığı küçük mikro adımlar modellenmez.',
      NO_PROTECTION,
    ],
    check: options.check,
    tests: TESTS,
    build(p) {
      const signals = ['enable', 'reset', 'sleep', 'step', 'dir', ...options.mode];
      const rail = options.logicSupply ? 'vdd' : 'vmot';
      element(p, 'driver', 'stepper-driver', ['vmot', 'gnd', rail, 'a1', 'a2', 'b1', 'b2', ...signals], (t) => {
        const at = (name: string): number => t[name] as number;
        const [vm, gnd, logicRail] = [at('vmot'), at('gnd'), at(rail)];
        const high = (name: string): Condition =>
          options.logicSupply ? aboveShare(at(name), gnd, logicRail, 0.5, 0.4) : above(at(name), gnd, 1.45, 0.6);
        const supply = above(vm, gnd, options.minimumSupply, 0.4);
        const powered = follow(options.logicSupply ? all(supply, above(logicRail, gnd, 2.8, 0.2)) : supply, 1e-6);
        const awake = follow(gated(powered, all(high('sleep'), high('reset'))), 1e-6);
        const outputs = follow(gated(awake, not(high('enable'))), 1e-6);
        const clock = follow(high('step'), 10e-9);
        const direction = follow(high('dir'), 10e-9);
        const modes = options.mode.map((name) => follow(high(name), 10e-9));
        const phases = [
          { ramp: new Ramp(1e-6), plus: at('a1'), minus: at('a2') },
          { ramp: new Ramp(1e-6), plus: at('b1'), minus: at('b2') },
        ] as const;
        let index = HOME;
        let clocked = false;
        let steps = 0;
        const microsteps = (): number => options.microsteps[modes.reduce((value, mode, bit) => value + (mode.on ? 1 << bit : 0), 0)] as number;

        /**
         * Akım düzenleyici köprü, faz uçları arasında ortalama gerilimiyle çalışır: hedef akım tuttukça akım
         * kaynağı, besleme yetmediğinde (bobin akımı değişirken) ±besleme gerilimi gibi davranır.
         */
        const regulate = (f: Flow, plus: number, minus: number, target: number, sourceOhms: number): void => {
          const across = f.v(plus, minus);
          const [rail, ohms] = [Math.max(f.v(vm, gnd), 0.1), options.highOhms + options.lowOhms];
          const amps = smoothClamp(target - across / sourceOhms, (-rail - across) / ohms, (rail - across) / ohms, 1e-3);
          f.flow(minus, plus, amps);
          // Beslemeden çekilen akım güç dengesinden gelir; bobin enerjisi geri verilirken yön değiştirir.
          f.flow(vm, gnd, (amps * across + amps * amps * ohms) / rail);
          // Alttaki uç toprağa yakın durur. İki uçtan eşit akım alındığı için faz akımını değiştirmez.
          const lean = 2 * softplus(across, 0.05) - across;
          const common = (f.v(plus, gnd) + f.v(minus, gnd) - lean) / sourceOhms;
          f.flow(plus, gnd, common);
          f.flow(minus, gnd, common);
        };
        return {
          ...supervised(
            [powered, awake, outputs, clock, direction, ...modes],
            (_volts, time, immediate) => {
              if (!awake.on) {
                index = HOME;
                steps = 0;
              } else if (clock.on && !clocked && !immediate) {
                index = advance(index, microsteps(), direction.on);
                steps += direction.on ? 1 : -1;
              }
              clocked = clock.on;
              const angle = (2 * Math.PI * index) / CYCLE;
              const aim = [Math.cos(angle), Math.sin(angle)];
              let changed = false;
              phases.forEach((phase, k) => {
                const level = outputs.on ? Math.round(1e4 * (aim[k] as number)) / 1e4 : 0;
                if (phase.ramp.go(level, time, immediate)) changed = true;
              });
              return changed;
            },
            phases.map((phase) => phase.ramp),
          ),
          currents(f) {
            const limit = p.num('currentLimit');
            const sourceOhms = 1 / (f.level(outputs.ramp) / 2e3 + 1e-6);
            for (const { ramp, plus, minus } of phases) regulate(f, plus, minus, f.level(ramp) * limit, sourceOhms);
            for (const name of signals) if (name !== 'sleep') f.resistor(at(name), gnd, name === 'reset' && options.logicSupply ? 100e6 : 100e3);
            f.resistor(at('sleep'), options.sleepPulledUp ? logicRail : gnd, 100e3);
            f.load(vm, gnd, 4e-3 * f.level(awake.ramp) + 10e-6, 2);
            if (options.logicSupply) f.load(logicRail, gnd, 3e-3, 1);
          },
          state: () => ({ awake: awake.on, enabled: outputs.on, microsteps: microsteps(), position: steps, phase: (index * 360) / CYCLE }),
        };
      });
      if (options.pins.includes('fault')) p.r('fault', 'fault', 'gnd', 1e9);
    },
  });
}

const a4988 = stepperDriver({
  id: 'a4988',
  aliases: ['a4988-module'],
  tr: 'Adım motoru sürücüsü (A4988)',
  en: 'Stepper motor driver (A4988)',
  pins:
    'enable=nenable|en:i? ms1:i? ms2:i? ms3:i? reset=nreset|rst:i sleep=nsleep|slp:i? step:i dir:i vmot=vm|vbb:p gnd:g ' +
    'b2=2b:a b1=2a:a a1=1a:a a2=1b:a vdd=vcc:p',
  check: 'Allegro A4988 Tablo 1–2: MS1–MS3 ile 1, 1/2, 1/4, 1/8, 1/16 adım; HOME 45° (%70,71); STEP yükselen kenarı, DIR yönü',
  mode: ['ms1', 'ms2', 'ms3'],
  microsteps: [1, 2, 4, 8, 16, 16, 16, 16],
  logicSupply: true,
  minimumSupply: 7.4,
  highOhms: 0.32,
  lowOhms: 0.37,
  limit: 1,
  sleepPulledUp: true,
});

const drv8825 = stepperDriver({
  id: 'drv8825',
  aliases: ['drv8825-module'],
  tr: 'Adım motoru sürücüsü (DRV8825)',
  en: 'Stepper motor driver (DRV8825)',
  pins:
    'enable=nenbl|nenable|en:i? m0=mode0:i? m1=mode1:i? m2=mode2:i? reset=nreset|rst:i sleep=nsleep|slp:i step:i dir:i vmot=vm:p gnd:g ' +
    'b2:a b1:a a1:a a2:a fault=nfault|flt:d',
  check: 'TI SLVSA73 Tablo 1–2: MODE0–2 ile 1 … 1/32 adım; HOME 45° (%71); RESET ve SLEEP toprağa çekili',
  mode: ['m0', 'm1', 'm2'],
  microsteps: [1, 2, 4, 8, 16, 32, 32, 32],
  logicSupply: false,
  minimumSupply: 7.8,
  highOhms: 0.2,
  lowOhms: 0.3,
  limit: 1.5,
  sleepPulledUp: false,
});

/* ------------------------------------------------------------------ */
/* IRF520 modülü                                                        */
/* ------------------------------------------------------------------ */

const mosfetModule = part({
  id: 'irf520-module',
  tr: 'MOSFET anahtar modülü (IRF520)',
  en: 'MOSFET switch module (IRF520)',
  category: 'drivers',
  pins: 'sig=signal:i vcc:n? gnd:g vp=vout_p:a vn=vout_n:a vin:p',
  params: [
    numberParam('thresholdVoltage', 'V', 'MOSFET eşik gerilimi.', { default: 3.2, min: 0.5, max: 5 }),
    numberParam('transconductance', 'A/V²', 'MOSFET iletkenlik katsayısı.', { default: 1.6, min: 0, exclusiveMin: true }),
    numberParam('onResistance', 'Ω', 'MOSFET iletim direnci (10 V kapı geriliminde).', { default: 0.2, min: 0, exclusiveMin: true }),
  ],
  limits: [
    'IRF520 mantık seviyeli değildir: 5 V kapı geriliminde yaklaşık 2,5 A\'de doyuma girer, 3,3 V ile neredeyse açılmaz.',
    'Modülün VCC ucu kart üzerinde bir yere bağlı değildir.',
  ],
  check: 'VIN = V+; V− ucunu SIG toprağa bağlar; 5 V kapı geriliminde akım sınırı',
  tests: TESTS,
  currentRatingPins: ['vn'],
  joined: () => [['vp', 'vin']],
  build(p) {
    p.r('rg', 'sig', '#gate', 1000);
    p.r('pull', 'sig', 'gnd', 10e3);
    p.led('led', 'sig', '#led', 2, 2e-3);
    p.r('rled', '#led', 'gnd', 1000);
    p.nmos('q', 'vn', '#gate', 'gnd', {
      vto: p.num('thresholdVoltage'),
      kp: p.num('transconductance'),
      rd: p.num('onResistance'),
      cgs: 330e-12,
      cgd: 30e-12,
      cds: 100e-12,
    });
  },
});

export const MOTOR_DRIVER_MODELS: ComponentSimulationModel[] = [
  drv8833,
  tb6612,
  l9110s,
  l9110sModule,
  l298nModule,
  a4988,
  drv8825,
  mosfetModule,
];
