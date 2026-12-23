/**
 * PWM denetleyicileri: TL494, SG3525A, UC3842, MC34063A ve VIPer22A. Osilatör, referans, hata
 * yükselteci, karşılaştırıcı ve mandal ayrı ayrı modellenir; zamanlama kullanıcının R_T ve C_T
 * elemanlarından çıkar. Osilatörler DC çözümünde durur.
 */

import type { ComponentSimulationModel } from '../types.ts';
import { Ramp, softplus } from '../elements/functional.ts';
import type { Flow, Toggle } from '../elements/functional.ts';
import { numberParam } from './helpers.ts';
import { part } from './part.ts';
import { above, conduct, element, Feed, follow, lesser, PushPull, supervised, volt } from './switching.ts';

const TESTS = ['tests/models/pwm-controllers.test.ts'];
const DC_NOTE = 'DC çözümünde osilatör durur ve çıkışlar kapalı görünür; çalışma zaman analizinde izlenir.';
const EDGE = 40e-9;

/** Sabit akımla boşaltma: gerilim sıfıra yaklaşınca kesilir. */
const sink = (f: Flow, from: number, to: number, on: number, amps: number): void => {
  f.flow(from, to, on * amps * Math.tanh(softplus(f.v(from, to), 0.01) / 0.05));
};

/** Doldurma ↔ boşaltma arasında salınan zamanlama kondansatörü: true iken boşalır. */
function sawtooth(ct: number, gnd: number, low: number, high: number): Toggle {
  return follow((volts, held) => (held ? volt(volts, ct, gnd) - low : volt(volts, ct, gnd) - high), EDGE);
}

/** Yalnızca kalkışta (DC çözümünde değil) değişen durumlar için ortak başlangıç. */
const begin = (...toggles: readonly Toggle[]) => (volts: Float64Array): void => {
  for (const toggle of toggles) toggle.update(volts, 0, true);
};

/* ------------------------------------------------------------------ */
/* TL494                                                                */
/* ------------------------------------------------------------------ */

const tl494 = part({
  id: 'tl494',
  aliases: ['ka7500', 'tl494cn'],
  tr: 'PWM denetleyicisi (TL494)',
  en: 'PWM controller (TL494)',
  category: 'power',
  pins:
    'p1=1inp:a n1=1inn:a feedback:a dtc:a ct:a rt:a gnd:g c1:a e1:a e2:a c2:a vcc:p mode=output_ctrl:i ref:a n2=2inn:a p2=2inp:a',
  params: [
    numberParam('saturationVoltage', 'V', 'Çıkış transistörünün küçük akımdaki doyma gerilimi.', { default: 0.7, min: 0.01 }),
    numberParam('saturationResistance', 'Ω', 'Doyma gerilimini akımla artıran direnç.', { default: 3, min: 0.01 }),
  ],
  limits: [DC_NOTE, 'Hata yükselteçlerinin çıkışı FEEDBACK ucuna diyotla bağlıdır; uç en çok 0,7 mA çeker.'],
  check: 'TI SLVS074: f = 1,1/(R_T·C_T) (tek uçlu), itme-çekmede yarısı; ölü zaman ofseti 0,12 V, FEEDBACK 0,7 – 3,5 V aralığında %max – 0',
  tests: TESTS,
  build(p) {
    const [drop, ohms] = [p.num('saturationVoltage'), p.num('saturationResistance')];
    for (const [k, plus, minus] of [['1', 'p1', 'n1'], ['2', 'p2', 'n2']] as const) {
      p.opamp(`amp${k}`, [plus, minus, `#e${k}`, 'vcc', 'gnd'], { gain: 3000, gbw: 800e3, outputResistance: 100, dropHigh: 1.5, dropLow: 0.02, quiescentCurrent: 0 });
    }
    const names = ['vcc', 'gnd', 'ref', 'ct', 'rt', 'dtc', 'feedback', 'mode', 'c1', 'e1', 'c2', 'e2', '#e1', '#e2'] as const;
    element(p, 'controller', 'pwm-controller', names, (t) => {
      const ready = follow(above(t.vcc, t.gnd, 6.2, 0.5), 1e-6);
      const reference = new Feed(t.vcc, t.ref, t.gnd, (v) => (ready.on ? lesser(v(t.vcc, t.gnd) - 1.2, 5) : 0), 2, 35e-3);
      const discharge = sawtooth(t.ct, t.gnd, 0.02, 3);
      /** Testere dişi iki kontrol geriliminin de üstündeyken çıkış izinlidir. */
      const window = follow((volts, held) => {
        const ramp = volt(volts, t.ct, t.gnd) + (held ? 0.004 : -0.004);
        return ready.on && !discharge.on ? Math.min(ramp - volt(volts, t.dtc, t.gnd) - 0.12, ramp + 0.7 - volt(volts, t.feedback, t.gnd)) : -1;
      }, EDGE);
      const one = new Ramp(100e-9);
      const two = new Ramp(100e-9);
      let first = false;
      let discharging = false;
      return {
        ...supervised(
          [ready, reference.limited, discharge, window],
          (volts, time) => {
            if (discharge.on && !discharging) first = !first;
            discharging = discharge.on;
            const paired = volt(volts, t.mode, t.gnd) > 2;
            const a = one.go(window.on && (!paired || first) ? 1 : 0, time);
            const b = two.go(window.on && (!paired || !first) ? 1 : 0, time);
            return a || b;
          },
          [one, two],
        ),
        frozenInDc: true,
        start: begin(ready),
        currents(f) {
          const on = f.level(ready.ramp);
          reference.currents(f);
          const timing = f.source(t.rt, t.gnd, 3.3 * on, 20);
          const fall = f.level(discharge.ramp);
          f.flow(t.ref, t.ct, on * (1 - fall) * softplus(timing, 1e-6));
          sink(f, t.ct, t.gnd, on * fall, 30e-3);
          f.resistor(t.ct, t.gnd, 1e9);
          f.diode(t['#e1'], t.feedback, 0.02, 50, 0.01);
          f.diode(t['#e2'], t.feedback, 0.02, 50, 0.01);
          sink(f, t.feedback, t.gnd, on, 0.7e-3);
          f.resistor(t.feedback, t.gnd, 1e6);
          f.resistor(t.dtc, t.gnd, 5e6);
          f.resistor(t.mode, t.gnd, 1e6);
          conduct(f, t.c1, t.e1, f.level(one), ohms, drop);
          conduct(f, t.c2, t.e2, f.level(two), ohms, drop);
          for (const pin of [t.c1, t.e1, t.c2, t.e2]) f.resistor(pin, t.gnd, 100e6);
          f.load(t.vcc, t.gnd, 7.5e-3, 1);
        },
        state: () => ({ ready: ready.on, output1: one.target === 1, output2: two.target === 1 }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* SG3525A                                                              */
/* ------------------------------------------------------------------ */

const sg3525 = part({
  id: 'sg3525a',
  aliases: ['sg3525', 'uc3525a'],
  tr: 'PWM denetleyicisi (SG3525A)',
  en: 'PWM controller (SG3525A)',
  category: 'power',
  pins:
    'inn=inv_in:a inp=ni_in:a sync:a? osc_out:a? ct:a rt:a discharge:a? ss=soft_start:a? comp:a shutdown:i? outa=output_a:a gnd:g vc:p outb=output_b:a vcc:p vref:a',
  params: [
    numberParam('sourceResistance', 'Ω', 'Çıkışın yüksek seviye direnci.', { default: 6, min: 0.1 }),
    numberParam('sinkResistance', 'Ω', 'Çıkışın alçak seviye direnci.', { default: 4, min: 0.1 }),
  ],
  limits: [DC_NOTE, 'SYNC girişi modellenmez; birden çok denetleyici birbirine kilitlenemez.'],
  check: 'onsemi SG3525A: f_osc = 1/(C_T·(0,7·R_T + 3·R_D)); çıkışlar f_osc/2\'de sırayla iletir; referans 5,1 V',
  tests: TESTS,
  build(p) {
    const stage = { highOhms: p.num('sourceResistance'), highDrop: 1.3, lowOhms: p.num('sinkResistance'), lowDrop: 0.05, seconds: 100e-9 };
    const names = ['vcc', 'gnd', 'vref', 'inn', 'inp', 'comp', 'ss', 'shutdown', 'sync', 'osc_out', 'ct', 'rt', 'discharge', 'vc', 'outa', 'outb'] as const;
    element(p, 'controller', 'pwm-controller', names, (t) => {
      const ready = follow(above(t.vcc, t.gnd, 7, 0.6), 1e-6);
      const reference = new Feed(t.vcc, t.vref, t.gnd, (v) => (ready.on ? lesser(v(t.vcc, t.gnd) - 1.5, 5.1) : 0), 2, 50e-3);
      const discharge = sawtooth(t.ct, t.gnd, 0.9, 3.3);
      const stop = follow(above(t.shutdown, t.gnd, 0.9, 0.2), 200e-9);
      const beyond = follow((volts, held) => {
        const limit = Math.min(volt(volts, t.comp, t.gnd), volt(volts, t.ss, t.gnd));
        return volt(volts, t.ct, t.gnd) - limit + (held ? 0.01 : 0);
      }, EDGE);
      let latched = false;
      let first = false;
      let discharging = false;
      const on = (mine: boolean) => () => (ready.on && !stop.on && latched && !discharge.on && first === mine ? 1 : -1);
      const a = new PushPull(t.outa, t.gnd, t.vc, on(true), stage);
      const b = new PushPull(t.outb, t.gnd, t.vc, on(false), stage);
      return {
        ...supervised([ready, reference.limited, stop, discharge, beyond, a.output, b.output], (volts, time) => {
          if (discharging && !discharge.on) {
            first = !first;
            latched = !beyond.on;
          }
          discharging = discharge.on;
          if (beyond.on) latched = false;
          const moved = a.output.update(volts, time, false);
          return b.output.update(volts, time, false) || moved;
        }),
        frozenInDc: true,
        start: begin(ready, stop),
        currents(f) {
          const run = f.level(ready.ramp);
          reference.currents(f);
          const timing = f.source(t.rt, t.gnd, 3.43 * run, 20);
          const fall = f.level(discharge.ramp);
          f.flow(t.vref, t.ct, run * (1 - fall) * softplus(timing, 1e-6));
          const drain = (run * fall * softplus(f.v(t.discharge, t.gnd) - 0.774, 0.02)) / 5;
          f.flow(t.discharge, t.gnd, drain);
          f.resistor(t.discharge, t.gnd, 1e9);
          f.resistor(t.ct, t.gnd, 1e9);
          // İletkenlikli hata yükselteci: ±200 µA, 2 mS, çıkış 0,2 – 4,3 V.
          const drive = 200e-6 * Math.tanh((2e-3 * f.v(t.inp, t.inn)) / 200e-6);
          const up = softplus(drive, 1e-7);
          const comp = f.v(t.comp, t.gnd);
          f.flow(t.vref, t.comp, run * up * Math.tanh(softplus(f.v(t.vref, t.comp) - 0.6, 0.05) / 0.2));
          f.flow(t.comp, t.gnd, run * (up - drive) * Math.tanh(softplus(comp - 0.1, 0.02) / 0.05));
          f.resistor(t.comp, t.gnd, 2.8e6);
          const halt = f.level(stop.ramp);
          f.flow(t.vref, t.ss, run * (1 - halt) * 50e-6 * Math.tanh(softplus(f.v(t.vref, t.ss), 0.02) / 0.1));
          sink(f, t.ss, t.gnd, Math.max(halt, 1 - run), 150e-6);
          f.resistor(t.ss, t.gnd, 100e6);
          for (const input of [t.inn, t.inp]) f.resistor(input, t.gnd, 10e6);
          f.resistor(t.shutdown, t.gnd, 10e3);
          f.resistor(t.sync, t.gnd, 20e3);
          f.source(t.osc_out, t.gnd, 4.2 * run * fall, 300);
          a.currents(f);
          b.currents(f);
          f.load(t.vcc, t.gnd, 14e-3, 1);
        },
        state: () => ({ ready: ready.on, outputA: a.output.on, outputB: b.output.on, shutdown: stop.on }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* UC3842                                                               */
/* ------------------------------------------------------------------ */

const uc3842 = part({
  id: 'uc3842',
  aliases: ['uc384x', 'ka3842'],
  tr: 'Akım denetimli PWM denetleyicisi (UC3842)',
  en: 'Current-mode PWM controller (UC3842)',
  category: 'power',
  pins: 'comp:a vfb:a isense:a rtct=rt_ct:a gnd:g output:a vcc:p vref:a',
  params: [
    numberParam('startThreshold', 'V', 'Çalışmanın başladığı besleme (UC3842/44: 16 V, UC3843/45: 8,4 V).', { default: 16, min: 5 }),
    numberParam('stopThreshold', 'V', 'Çalışmanın durduğu besleme (UC3842/44: 10 V, UC3843/45: 7,6 V).', { default: 10, min: 4 }),
    numberParam('outputResistance', 'Ω', 'Kapı sürücü çıkışının direnci.', { default: 8, min: 0.1 }),
  ],
  limits: [DC_NOTE, 'Görev oranı sınırı UC3842/43 içindir (yaklaşık %100); UC3844/45\'in yarıya bölen devresi yoktur.'],
  check: 'TI SLUS223: f ≈ 1,72/(R_T·C_T); I_SENSE sınırı (V_COMP − 1,4 V)/3, en çok 1 V; kilit 16/10 V',
  tests: TESTS,
  build(p) {
    const [start, stop] = [p.num('startThreshold'), p.num('stopThreshold')];
    const ohms = p.num('outputResistance');
    p.r('divider.top', 'vref', '#half', 100e3);
    p.r('divider.low', '#half', 'gnd', 100e3);
    p.opamp('amp', ['#half', 'vfb', 'comp', 'vref', 'gnd'], {
      gain: 30000, gbw: 1e6, outputResistance: 50, dropHigh: 0.02, dropLow: 0.7, sourceLimit: 1e-3, sinkLimit: 6e-3, quiescentCurrent: 0,
    });
    element(p, 'controller', 'pwm-controller', ['vcc', 'gnd', 'vref', 'comp', 'isense', 'rtct', 'output'], (t) => {
      const ready = follow(above(t.vcc, t.gnd, (start + stop) / 2, start - stop), 1e-6);
      const reference = new Feed(t.vcc, t.vref, t.gnd, (v) => (ready.on ? lesser(v(t.vcc, t.gnd) - 1.5, 5) : 0), 2, 50e-3);
      const discharge = sawtooth(t.rtct, t.gnd, 1.1, 2.8);
      const tripped = follow((volts, held) => {
        const limit = Math.min(1, (volt(volts, t.comp, t.gnd) - 1.4) / 3);
        return volt(volts, t.isense, t.gnd) - limit + (held ? 0.02 : 0);
      }, EDGE);
      let latched = false;
      let discharging = false;
      const drive = new PushPull(t.output, t.gnd, t.vcc, () => (ready.on && latched && !discharge.on ? 1 : -1), {
        highOhms: ohms, highDrop: 0.9, lowOhms: ohms, lowDrop: 0.05, seconds: 60e-9,
      });
      return {
        ...supervised([ready, reference.limited, discharge, tripped, drive.output], (volts, time) => {
          if (discharging && !discharge.on) latched = !tripped.on;
          discharging = discharge.on;
          if (tripped.on) latched = false;
          return drive.output.update(volts, time, false);
        }),
        frozenInDc: true,
        start: begin(ready),
        currents(f) {
          const run = f.level(ready.ramp);
          reference.currents(f);
          sink(f, t.rtct, t.gnd, run * f.level(discharge.ramp), 8.3e-3);
          f.resistor(t.rtct, t.gnd, 1e9);
          f.resistor(t.isense, t.gnd, 1e6);
          f.resistor(t.comp, t.gnd, 1e6);
          drive.currents(f);
          f.resistor(t.output, t.gnd, 1e6);
          f.diode(t.gnd, t.vcc, 0.7, 5);
          f.diode(t.vcc, t.gnd, 36, 5);
          f.load(t.vcc, t.gnd, 0.5e-3 + 10.5e-3 * run, 1);
        },
        state: () => ({ ready: ready.on, output: drive.output.on }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* MC34063A                                                             */
/* ------------------------------------------------------------------ */

const mc34063 = part({
  id: 'mc34063a',
  aliases: ['mc34063', 'mc33063a'],
  tr: 'Anahtarlamalı düzenleyici denetleyicisi (MC34063A)',
  en: 'Switching regulator controller (MC34063A)',
  category: 'power',
  pins: 'collector=switch_collector|swc:a emitter=switch_emitter|swe:a ct=timing_cap|tc:a gnd:g fb=comp_inv_in|cii:a vcc:p ipk=ipk_sense:a drive=driver_collector|drc:a',
  params: [
    numberParam('transistorGain', '', 'Çıkış transistörünün akım kazancı.', { default: 75, min: 5 }),
    numberParam('switchResistance', 'Ω', 'Çıkış transistörünün doyma direnci.', { default: 0.35, min: 0.01 }),
  ],
  limits: [DC_NOTE],
  check: 'onsemi MC34063A: C_T = 4·10⁻⁵·t_on; C_T 0,75 – 1,25 V arasında 35 µA ile dolar, 220 µA ile boşalır; V_REF = 1,25 V; I_pk = 0,33 V/R_SC',
  tests: TESTS,
  build(p) {
    const [beta, ohms] = [p.num('transistorGain'), p.num('switchResistance')];
    element(p, 'controller', 'pwm-controller', ['vcc', 'gnd', 'ct', 'fb', 'ipk', 'drive', 'collector', 'emitter'], (t) => {
      const ready = follow(above(t.vcc, t.gnd, 2.7, 0.2), 1e-6);
      const discharge = sawtooth(t.ct, t.gnd, 0.75, 1.25);
      const low = follow((volts, held) => 1.25 - volt(volts, t.fb, t.gnd) + (held ? 1e-3 : -1e-3), EDGE);
      const switched = new Ramp(100e-9);
      let latched = false;
      return {
        ...supervised(
          [ready, discharge, low],
          (_volts, time) => {
            if (discharge.on || !ready.on) latched = false;
            else if (low.on) latched = true;
            return switched.go(latched ? 1 : 0, time);
          },
          [switched],
        ),
        frozenInDc: true,
        start: begin(ready, low),
        currents(f) {
          const run = f.level(ready.ramp);
          const fall = f.level(discharge.ramp);
          const over = softplus(f.v(t.vcc, t.ipk) - 0.33, 4e-3);
          f.flow(t.vcc, t.ct, run * (1 - fall) * (35e-6 + 0.05 * over));
          sink(f, t.ct, t.gnd, run * fall, 220e-6);
          f.resistor(t.ct, t.gnd, 1e9);
          f.resistor(t.ipk, t.vcc, 100e3);
          f.resistor(t.fb, t.gnd, 5e6);
          // Darlington: sürücü transistörün emetör akımı çıkış transistörünün baz akımıdır.
          const on = f.level(switched);
          const base = (on * softplus(f.v(t.drive, t.emitter) - 0.85, 0.02)) / 10;
          const saturated = (on * softplus(f.v(t.collector, t.emitter) - 0.1, 0.02)) / ohms;
          f.flow(t.drive, t.emitter, base);
          f.flow(t.collector, t.emitter, lesser(saturated, beta * base, 0.01));
          for (const pin of [t.drive, t.collector, t.emitter]) f.resistor(pin, t.gnd, 100e6);
          f.load(t.vcc, t.gnd, 2.5e-3, 1);
        },
        state: () => ({ ready: ready.on, switching: switched.target === 1 }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* VIPer22A                                                             */
/* ------------------------------------------------------------------ */

const viper22 = part({
  id: 'viper22a',
  aliases: ['viper22'],
  tr: 'Yüksek gerilimli anahtarlamalı düzenleyici (VIPer22A)',
  en: 'Off-line primary switcher (VIPer22A)',
  category: 'power',
  pins: 'source:g fb:a vdd:p drain:a',
  params: [
    numberParam('switchingFrequency', 'Hz', 'Dahili osilatör frekansı.', { default: 60e3, min: 1e3, max: 1e6 }),
    numberParam('currentLimit', 'A', 'FB boştayken tepe DRAIN akımı.', { default: 0.7, min: 0.01 }),
    numberParam('feedbackGain', '', 'FB akımından DRAIN akımına kazanç.', { default: 560, min: 1 }),
    numberParam('onResistance', 'Ω', 'MOSFET\'in iletim direnci.', { default: 15, min: 0.1 }),
  ],
  limits: [DC_NOTE, 'Isıl kapanma ve VDD aşırı gerilim koruması (42 V) modellenmez.'],
  check: 'ST VIPer22A: 60 kHz, I_D(lim) = 0,7 A, I_D = G_ID·(1,25 mA − I_FB), VDD başlama 14,5 V, durma 8 V',
  tests: TESTS,
  build(p) {
    const [limit, gain, ohms] = [p.num('currentLimit'), p.num('feedbackGain'), p.num('onResistance')];
    const period = 1 / p.num('switchingFrequency');
    const FB_OHMS = 1.23e3;
    element(p, 'controller', 'offline-switcher', ['source', 'fb', 'vdd', 'drain'], (t) => {
      const ready = follow(above(t.vdd, t.source, 11.25, 6.5), 1e-6);
      const gate = new Ramp(50e-9);
      let next = period;
      let since = 0;
      let trial = 0;
      const allowed = (volts: Float64Array): number => limit - (gain * volt(volts, t.fb, t.source)) / FB_OHMS;
      const excess = (volts: Float64Array): number =>
        gate.target === 1 && trial - since > 300e-9 ? volt(volts, t.drain, t.source) / ohms - Math.max(allowed(volts), 0.02) : -1;
      const base = supervised(
        [ready],
        (volts, time, immediate) => {
          if (immediate) return false;
          trial = time;
          let changed = false;
          if (gate.target === 1 && (!ready.on || time - since >= 0.65 * period || excess(volts) > 0)) changed = gate.go(0, time);
          if (time >= next * (1 - 1e-12)) {
            next += period * Math.max(1, Math.ceil((time - next) / period));
            if (next <= time) next += period;
            if (ready.on && gate.target === 0 && allowed(volts) > 0.15 * limit) {
              since = time;
              changed = gate.go(1, time) || changed;
            }
          }
          return changed;
        },
        [gate],
      );
      return {
        ...base,
        frozenInDc: true,
        start: begin(ready),
        margins(volts, out) {
          base.margins(volts, out);
          out.push(excess(volts));
        },
        nextBreakpoint(time) {
          const limitAt = since + 0.65 * period;
          return Math.min(base.nextBreakpoint(time), next, gate.target === 1 && limitAt > time ? limitAt : Number.POSITIVE_INFINITY);
        },
        currents(f) {
          trial = f.time;
          const run = f.level(ready.ramp);
          f.switch(t.drain, t.source, f.level(gate), ohms, 50e6);
          f.diode(t.source, t.drain, 0.8, 1);
          // Yüksek gerilim kalkış kaynağı: VDD eşiğe gelene kadar kondansatörü DRAIN'den doldurur.
          f.flow(t.drain, t.vdd, (1 - run) * 1e-3 * Math.tanh(softplus(f.v(t.drain, t.vdd) - 20, 2) / 10));
          f.resistor(t.fb, t.source, FB_OHMS);
          f.load(t.vdd, t.source, 60e-6 + 4.4e-3 * run, 1);
          f.resistor(t.vdd, t.source, 10e6);
        },
        state: () => ({ ready: ready.on, switching: since > 0 && trial - since < 3 * period }),
      };
    });
  },
});

export const PWM_CONTROLLER_MODELS: ComponentSimulationModel[] = [tl494, sg3525, uc3842, mc34063, viper22];
