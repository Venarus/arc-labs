/**
 * Tek hücreli Li-ion şarj parçaları: LTC4054, MCP73831, TP4056, TP4056 modülü ve DW01A koruma tümdevresi.
 *
 * Şarj akımı üç sınırın en küçüğüdür: PROG direncinin belirlediği sabit akım, 4,2 V'taki sabit gerilim ve
 * giriş gerilimi − pil gerilimi farkının geçiş direncinden akıtabileceği akım.
 */

import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import { softplus } from '../elements/functional.ts';
import type { Flow, Toggle } from '../elements/functional.ts';
import { live, numberParam } from './helpers.ts';
import { part } from './part.ts';
import { above, all, below, element, follow, gated, lesser, not, PushPull, supervised, volt } from './switching.ts';
import type { Condition } from './switching.ts';

const TESTS = ['tests/models/chargers.test.ts'];

const CHARGE_LIMITS = [
  'Şarj sonlandırması zaman analizinde çalışır; DC çözümü sabit akım / sabit gerilim bölgesindeki denge noktasını verir.',
  'Isıl akım azaltma ve şarj zamanlayıcısı modellenmez.',
];

/* ------------------------------------------------------------------ */
/* Şarj denetimi                                                         */
/* ------------------------------------------------------------------ */

interface ChargerTerminals {
  vcc: number;
  bat: number;
  gnd: number;
}

type Phase = 'off' | 'precharge' | 'charging' | 'done';

/** Ön şarj → sabit akım → sabit gerilim → sonlandırma. */
class LinearCharger {
  readonly supplied: Toggle;
  readonly weak: Toggle;
  readonly low: Toggle;
  /** Akım C/10'un altına indi ve pil dolu: sonlandırma. */
  readonly finished: Toggle;
  private readonly t: ChargerTerminals;
  /** Sabit akım bölgesindeki akım komutu (A). */
  private readonly programmed: (f: Flow, share: number) => number;
  private readonly dropout: number;
  private amps = 0;

  /** `level`: pile akan akımın programlanan akıma oranı; C/10 sonlandırması buna bakar. */
  constructor(
    t: ChargerTerminals,
    enabled: Condition,
    programmed: (f: Flow, share: number) => number,
    level: (volts: Float64Array, amps: number) => number,
    dropout = 0.6,
  ) {
    this.t = t;
    this.programmed = programmed;
    this.dropout = dropout;
    this.supplied = follow(all(above(t.vcc, t.gnd, 3.8, 0.2), above(t.vcc, t.bat, 0.08, 0.06), enabled), 1e-6);
    this.weak = follow(below(t.bat, t.gnd, 2.9, 0.1), 1e-6);
    this.low = follow(below(t.bat, t.gnd, 4.05, 0.02), 1e-6);
    this.finished = follow(
      gated(this.supplied, (volts, held) => {
        if (held) return this.low.on ? -1 : 1;
        return Math.min(volt(volts, t.bat, t.gnd) - 4.1, 0.1 - level(volts, this.amps), this.weak.on ? -1 : 1);
      }),
      1e-6,
      2e-3,
    );
  }

  get toggles(): Toggle[] {
    return [this.supplied, this.weak, this.low];
  }

  get phase(): Phase {
    if (!this.supplied.on) return 'off';
    if (this.finished.on) return 'done';
    return this.weak.on ? 'precharge' : 'charging';
  }

  update(volts: Float64Array, time: number, immediate: boolean): boolean {
    return immediate ? false : this.finished.update(volts, time, false);
  }

  /** Pile akan akımı yazar ve verir. */
  currents(f: Flow): number {
    const { t } = this;
    const on = f.level(this.supplied.ramp) * (1 - f.level(this.finished.ramp));
    const wanted = this.programmed(f, 1 - 0.9 * f.level(this.weak.ramp));
    const battery = f.v(t.bat, t.gnd);
    const knee = 5e-3;
    const regulated = softplus((4.2 - battery) / 0.05, knee);
    const headroom = softplus(f.v(t.vcc, t.bat) / this.dropout, knee);
    const amps = on * softplus(lesser(lesser(wanted, regulated, knee), headroom, knee), 1e-6);
    f.flow(t.vcc, t.bat, amps);
    f.resistor(t.bat, t.gnd, 5e6);
    this.amps = amps;
    return amps;
  }

  state(): Record<string, string | number | boolean> {
    return { phase: this.phase, charging: this.phase === 'charging' || this.phase === 'precharge', done: this.phase === 'done', chargeCurrent: this.amps };
  }
}

/**
 * PROG ucu: pil akımının `gain`'de biri akar ve R_PROG üzerinde 1 V'ta (ön şarjda 0,1 V'ta) dengelenir. Akım
 * komutu bu uçtaki gerilimden türetilir; direnç değişince akım da değişir.
 */
const programmedBy = (prog: number, gnd: number) => (f: Flow, share: number): number => softplus(1000 * (share - f.v(prog, gnd)), 1e-3);

interface ChargerOptions {
  id: string;
  aliases?: string[];
  tr: string;
  en: string;
  pins: string;
  check: string;
  gain: number;
  /** Durum çıkışının davranışı. */
  status: 'open-drain' | 'tri-state' | 'pair';
}

function charger(options: ChargerOptions): ComponentSimulationModel {
  const params: ParameterSpec[] = [
    numberParam('programGain', 'V', 'I_CHG = programGain / R_PROG.', { default: options.gain, min: 1 }),
  ];
  return part({
    id: options.id,
    ...(options.aliases ? { aliases: options.aliases } : {}),
    tr: options.tr,
    en: options.en,
    category: 'power',
    pins: options.pins,
    params,
    limits: CHARGE_LIMITS,
    check: options.check,
    tests: TESTS,
    build(p) {
      const gain = p.num('programGain');
      const paired = options.status === 'pair';
      const names = ['vcc', 'gnd', 'bat', 'prog', 'chrg', ...(paired ? ['stdby', 'ce', 'temp'] : [])];
      element(p, 'charger', 'li-ion-charger', names, (t) => {
        const [vcc, gnd, bat, prog, chrg] = [t.vcc, t.gnd, t.bat, t.prog, t.chrg] as [number, number, number, number, number];
        const stdby = paired ? (t.stdby as number) : -1;
        const [ce, temp] = paired ? [t.ce as number, t.temp as number] : [-1, -1];
        /** TEMP beslemenin %45 – %80'i dışındaysa şarj durur; GND'ye bağlıysa denetim kapalıdır. */
        const permitted: Condition = paired
          ? (volts, held) => {
              const ratio = volt(volts, temp, gnd) / Math.max(volt(volts, vcc, gnd), 0.1);
              const slack = held ? 0.01 : -0.01;
              const inWindow = Math.min(ratio - 0.45, 0.8 - ratio) + slack;
              return Math.min(volt(volts, ce, gnd) - 1.2 + slack, Math.max(inWindow, 0.05 - ratio));
            }
          : () => 1;
        const core = new LinearCharger({ vcc, bat, gnd }, permitted, programmedBy(prog, gnd), (volts) => volt(volts, prog, gnd));
        // Üç durumlu STAT: şarjda alçak, dolunca yüksek, beslemesizken yüksek empedans.
        return {
          ...supervised([...core.toggles], (volts, time, immediate) => core.update(volts, time, immediate), [core.finished.ramp]),
          nextBreakpoint: (time) => core.finished.nextBreakpoint(time),
          currents(f) {
            const amps = core.currents(f);
            const running = f.level(core.supplied.ramp);
            const done = running * f.level(core.finished.ramp);
            const charging = running * (1 - f.level(core.finished.ramp));
            f.flow(vcc, prog, (amps / gain) * Math.tanh(softplus(f.v(vcc, prog), 0.05) / 0.2));
            f.resistor(prog, gnd, 10e6);
            f.switch(chrg, gnd, charging, 25);
            if (options.status === 'tri-state') f.switch(vcc, chrg, done, 60);
            if (options.status === 'open-drain') f.flow(chrg, gnd, done * 20e-6 * Math.tanh(softplus(f.v(chrg, gnd), 0.02) / 0.1));
            if (paired) {
              f.switch(stdby, gnd, done, 25);
              f.resistor(vcc, ce, 1e6);
              f.resistor(temp, gnd, 5e6);
            }
            f.load(vcc, gnd, 200e-6, 0.5);
          },
          state: () => core.state(),
        };
      });
    },
  });
}

const ltc4054 = charger({
  id: 'ltc4054',
  aliases: ['tp4054', 'ltc4054-4.2'],
  tr: 'Li-ion şarj denetleyicisi (LTC4054)',
  en: 'Li-ion charger (LTC4054)',
  pins: 'chrg=nchrg:d gnd:g bat:a vcc:p prog:a',
  check: 'LTC4054: I_CHG = 1000 V/R_PROG, V_FLOAT = 4,2 V; 2,9 V altında ön şarj (%10); sonlandırma C/10; yeniden şarj 4,05 V',
  gain: 1000,
  status: 'open-drain',
});

const mcp73831 = charger({
  id: 'mcp73831',
  aliases: ['mcp73831t'],
  tr: 'Li-ion şarj denetleyicisi (MCP73831)',
  en: 'Li-ion charger (MCP73831)',
  pins: 'chrg=stat:z vcc=vdd:p gnd=vss:g bat=vbat:a prog:a',
  check: 'MCP73831-2: I_REG = 1000 V/R_PROG, V_REG = 4,2 V; STAT şarjda alçak, bitince yüksek, beslemesizken yüksek empedans',
  gain: 1000,
  status: 'tri-state',
});

const tp4056 = charger({
  id: 'tp4056',
  tr: 'Li-ion şarj denetleyicisi (TP4056)',
  en: 'Li-ion charger (TP4056)',
  pins: 'temp:a prog:a gnd:g vcc:p bat:a stdby=nstdby:d chrg=nchrg:d ce:i?',
  check: 'TP4056: I_BAT = 1200 V/R_PROG (1,2 kΩ → 1 A), 4,2 V; TEMP penceresi V_CC\'nin %45 – %80\'i; TEMP = GND denetimi kapatır',
  gain: 1200,
  status: 'pair',
});

/* ------------------------------------------------------------------ */
/* TP4056 modülü                                                         */
/* ------------------------------------------------------------------ */

const PROTECTION = { undervoltage: 2.4, recovery: 3.0, overcurrent: 3, fetOhms: 0.05 };

const tp4056Module = part({
  id: 'tp4056-module',
  aliases: ['tp4056-charger-module'],
  tr: 'Korumalı Li-ion şarj modülü (TP4056 + DW01A)',
  en: 'Li-ion charger module with protection (TP4056 + DW01A)',
  category: 'power',
  pins: 'inp:p? inn:g? outp:a bp:a bn:a outn:a',
  params: [live(numberParam('chargeCurrent', 'A', 'R_PROG ile seçilen şarj akımı (1,2 kΩ → 1 A).', { default: 1, min: 0.05, max: 1.2 }))],
  limits: [...CHARGE_LIMITS, 'Aşırı akımda (3 A) çıkış 10 ms sonra kesilir ve yük kalkınca geri gelir. Aşırı şarj koruması devreye girmez: şarj zaten 4,2 V\'ta durur.'],
  check: 'Kırmızı LED şarjda, mavi LED dolunca yanar; koruma 2,4 V altında B− ucunu OUT− ucundan ayırır, 3,0 V\'ta (şarjla) geri bağlar',
  tests: TESTS,
  build(p) {
    element(p, 'module', 'li-ion-charger', ['inp', 'inn', 'outp', 'bp', 'bn', 'outn'], (t) => {
      // Şarj devresi OUT− hattına (modülün toprağına) göre ölçer.
      const full = (): number => p.num('chargeCurrent');
      const core = new LinearCharger({ vcc: t.inp, bat: t.bp, gnd: t.outn }, () => 1, (_f, share) => share * full(), (_volts, amps) => amps / full());
      const empty = follow((volts, held) => {
        const cell = volt(volts, t.bp, t.bn);
        return held ? PROTECTION.recovery - cell : PROTECTION.undervoltage - cell;
      }, 1e-6, 20e-3);
      const overload = follow((volts, held) => {
        const sensed = volt(volts, t.outn, t.bn);
        return held ? sensed - 0.05 : sensed / PROTECTION.fetOhms - PROTECTION.overcurrent;
      }, 1e-6, 10e-3);
      return {
        ...supervised([...core.toggles, empty, overload], (volts, time, immediate) => core.update(volts, time, immediate), [core.finished.ramp]),
        nextBreakpoint: (time) => Math.min(core.finished.nextBreakpoint(time), empty.nextBreakpoint(time), overload.nextBreakpoint(time)),
        currents(f) {
          core.currents(f);
          f.resistor(t.inp, t.inn, 1e6);
          f.resistor(t.inn, t.outn, 5e-3);
          f.resistor(t.bp, t.outp, 5e-3);
          const closed = (1 - f.level(empty.ramp)) * (1 - f.level(overload.ramp));
          f.switch(t.outn, t.bn, closed, PROTECTION.fetOhms, 1e7);
          // Boşalma FET'i kapalıyken gövde diyodu şarj akımına (B+ → B− → OUT−) izin verir.
          f.diode(t.bn, t.outn, 0.6, 0.05);
          f.load(t.inp, t.inn, 3e-3 * f.level(core.supplied.ramp), 1);
          f.load(t.bp, t.bn, 3e-6, 1);
        },
        state: () => ({ ...core.state(), protection: empty.on ? 'undervoltage' : overload.on ? 'overcurrent' : 'ok' }),
        visual: () => {
          const { phase } = core;
          const red = phase === 'charging' || phase === 'precharge' ? 1 : 0;
          const blue = phase === 'done' ? 1 : 0;
          return { ledIntensity: Math.max(red, blue), rgb: { r: red, g: 0, b: blue } };
        },
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* DW01A                                                                */
/* ------------------------------------------------------------------ */

const dw01a = part({
  id: 'dw01a',
  aliases: ['dw01'],
  tr: 'Tek hücreli Li-ion koruma tümdevresi (DW01A)',
  en: 'Single-cell Li-ion protection IC (DW01A)',
  category: 'power',
  pins: 'od:o cs:a oc:o td:a? vcc:p gnd:g',
  params: [
    numberParam('overcharge', 'V', 'Aşırı şarj eşiği.', { default: 4.3, min: 3, max: 5 }),
    numberParam('overdischarge', 'V', 'Aşırı boşalma eşiği.', { default: 2.4, min: 1.5, max: 3.5 }),
    numberParam('detectionDelay', 's', 'Aşırı şarj ve boşalma gecikmesi.', { default: 20e-3, min: 0 }),
  ],
  limits: ['Gecikmeler tek değerlidir (gerçekte aşırı şarj için 80 ms, boşalma için 40 ms). Uyku kipindeki akım farkı modellenmez.'],
  check: 'DW01A: V_OCP 4,30 V (geri dönüş 4,10 V), V_ODP 2,40 V (geri dönüş 3,0 V), V_OI1 = 150 mV / 10 ms, kısa devre 1,35 V',
  tests: TESTS,
  build(p) {
    const [overcharge, overdischarge, delay] = [p.num('overcharge'), p.num('overdischarge'), p.num('detectionDelay')];
    element(p, 'monitor', 'cell-protection', ['vcc', 'gnd', 'cs', 'od', 'oc', 'td'], (t) => {
      const high = follow((volts, held) => volt(volts, t.vcc, t.gnd) - (held ? overcharge - 0.2 : overcharge), 1e-6, delay);
      const empty = follow((volts, held) => (held ? overdischarge + 0.6 : overdischarge) - volt(volts, t.vcc, t.gnd), 1e-6, delay);
      const overload = follow(above(t.cs, t.gnd, 0.14, 0.02), 1e-6, 10e-3);
      const short = follow((volts, held) => volt(volts, t.cs, t.gnd) - (held ? 0.14 : 1.35), 1e-6, 5e-6);
      const stage = { highOhms: 5e3, lowOhms: 5e3, seconds: 1e-6 };
      const discharge = new PushPull(t.od, t.gnd, t.vcc, all(() => (empty.on || overload.on || short.on ? -1 : 1)), stage);
      const charge = new PushPull(t.oc, t.cs, t.vcc, not(() => (high.on ? 1 : -1)), stage);
      return {
        ...supervised([empty, high, overload, short, discharge.output, charge.output], (volts, time, immediate) => {
          const moved = discharge.output.update(volts, time, immediate);
          return charge.output.update(volts, time, immediate) || moved;
        }),
        currents(f) {
          discharge.currents(f);
          charge.currents(f);
          f.resistor(t.cs, t.gnd, 10e6);
          f.resistor(t.td, t.gnd, 10e6);
          f.load(t.vcc, t.gnd, 3e-6, 1);
        },
        state: () => ({
          status: high.on ? 'overcharge' : empty.on ? 'overdischarge' : short.on ? 'short-circuit' : overload.on ? 'overcurrent' : 'ok',
        }),
      };
    });
  },
});

export const CHARGER_MODELS: ComponentSimulationModel[] = [ltc4054, mcp73831, tp4056, tp4056Module, dw01a];
