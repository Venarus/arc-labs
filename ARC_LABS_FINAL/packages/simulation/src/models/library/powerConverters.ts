/**
 * Anahtarlamalı güç dönüştürücüleri: hazır DC-DC modülleri (güç dengesi), düşürücü ve yükseltici
 * düzenleyici tümdevreleri (tepe akımı denetimi), ICL7660 yük pompası ve HLK-PM01 AC-DC modülü.
 *
 * Düzenleyici tümdevrelerde bobin, diyot, kondansatör ve geri besleme bölücüsü kullanıcının devresidir.
 * Döngü, gerçek tümdevredeki gibi iki basamaklıdır: hata yükselteci akım komutunu üretir, anahtar bobin
 * akımı bu komuta ulaşınca kapanır. DC çözümü ve "ortalama" kipi aynı döngüyü anahtarlama olmadan,
 * anahtar ucuna ortalama akımı vererek çözer.
 */

import type { ComponentSimulationModel } from '../types.ts';
import { Ramp, smoothClamp, softplus } from '../elements/functional.ts';
import type { Flow, Toggle } from '../elements/functional.ts';
import { booleanParam, clamp, enumParam, live, numberParam } from './helpers.ts';
import { part } from './part.ts';
import type { PartBuilder } from './part.ts';
import { above, all, Clock, conduct, element, Feed, follow, lesser, not, supervised, volt } from './switching.ts';
import type { Condition } from './switching.ts';

const TESTS = ['tests/models/power-converters.test.ts'];

/* ------------------------------------------------------------------ */
/* Hazır DC-DC modülleri                                                 */
/* ------------------------------------------------------------------ */

const dcDcModule = part({
  id: 'dc-dc-module',
  tr: 'Ayarlı DC-DC dönüştürücü modülü',
  en: 'Adjustable DC-DC converter module',
  category: 'power',
  pins: 'inp:p inn:g outp:a outn:a',
  params: [
    enumParam('topology', ['buck', 'boost'], 'buck', 'Düşürücü (buck) ya da yükseltici (boost).'),
    live(numberParam('outputVoltage', 'V', 'Ayarlanan çıkış gerilimi (trimpot ya da ön panel).', { default: 5, min: 0, max: 60 })),
    numberParam('minimumInput', 'V', 'Dönüştürücünün çalışmaya başladığı en düşük giriş gerilimi.', { default: 4.5, min: 0.5 }),
    numberParam('minimumOutput', 'V', 'Trimpotla inilebilen en düşük çıkış.', { default: 0.8, min: 0 }),
    numberParam('maximumOutput', 'V', 'Trimpotla çıkılabilen en yüksek çıkış.', { default: 37, min: 1 }),
    live(numberParam('currentLimit', 'A', 'Çıkış (buck) ya da giriş bobini (boost) akım sınırı.', { default: 3, min: 0.01, max: 50 })),
    numberParam('efficiency', '', 'Güç verimi.', { default: 0.9, min: 0.3, max: 1 }),
    numberParam('dropout', 'V', 'Buck modülde girişle çıkış arasında gereken en az fark.', { default: 1.2, min: 0 }),
    numberParam('outputResistance', 'Ω', 'Çıkışın yük altındaki iç direnci.', { default: 0.02, min: 1e-4 }),
    numberParam('quiescentCurrent', 'A', 'Boştaki besleme akımı.', { default: 6e-3, min: 0 }),
  ],
  limits: [
    'Anahtarlama dalgası (ripple) gösterilmez: modül verim ve akım sınırıyla güç dengesine göre çalışır.',
    'Verim yükten bağımsız tek bir değerdir. Trimpotun ayarı modülün üretebildiği aralığa kırpılır.',
  ],
  check: 'Güç dengesi: V_IN·I_IN = V_OUT·I_OUT/η + V_IN·I_Q; akım sınırında çıkış gerilimi düşer',
  tests: TESTS,
  build(p) {
    const boost = p.text('topology') === 'boost';
    const [lowest, highest] = [p.num('minimumOutput'), p.num('maximumOutput')];
    const [efficiency, dropout] = [p.num('efficiency'), p.num('dropout')];
    const limit = (): number => p.num('currentLimit');
    const quiescent = p.num('quiescentCurrent');
    element(p, 'converter', 'dc-dc-converter', ['inp', 'inn', 'outp', 'outn'], (t) => {
      const running = follow(above(t.inp, t.inn, p.num('minimumInput'), 0.2), 1e-5);
      const soft = new Ramp(1e-3);
      let share = 0;
      const setting = (): number => clamp(p.num('outputVoltage'), lowest, Math.max(lowest, highest));
      const feed = new Feed(
        t.inn,
        t.outp,
        t.outn,
        (v) => {
          const input = v(t.inp, t.inn);
          return share * (boost ? setting() : lesser(input - dropout, setting(), 0.05));
        },
        p.num('outputResistance'),
        (v) => (boost ? (limit() * efficiency * Math.max(v(t.inp, t.inn), 0.1)) / Math.max(setting(), 0.5) : limit()),
      );
      let delivered = 0;
      return {
        ...supervised([running, feed.limited], (_volts, time, immediate) => soft.go(running.on ? 1 : 0, time, immediate), [soft]),
        currents(f) {
          share = f.level(soft) * f.level(running.ramp);
          const input = f.v(t.inp, t.inn);
          const amps = feed.currents(f);
          delivered = amps;
          const power = softplus(amps * f.v(t.outp, t.outn), 1e-3) / efficiency;
          f.flow(t.inp, t.inn, power / Math.max(softplus(input, 0.2), 0.05));
          f.resistor(t.inn, t.outn, 5e-3);
          f.resistor(t.outp, t.outn, 1e6);
          if (boost) f.diode(t.inp, t.outp, 0.35, 0.08);
          f.load(t.inp, t.inn, quiescent, 1);
        },
        state: (volts) => ({
          running: running.on,
          currentLimited: feed.limited.on,
          outputVoltage: volt(volts, t.outp, t.outn),
          outputCurrent: delivered,
        }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* Akım denetimli düzenleyici döngüsü                                    */
/* ------------------------------------------------------------------ */

const EDGE = 20e-9;
const BLANK = 100e-9;

/** Sabit frekanslı, tepe akımı denetimli anahtar: saatle açılır, akım komuta ulaşınca kapanır. */
class PeakCurrentSwitch {
  readonly ramp = new Ramp(EDGE);
  /** Son çözüm denemesinin zamanı (`currents` yazar): eğim dengelemesi buna göre hesaplanır. */
  trial = 0;
  private readonly period: number;
  private readonly longest: number;
  private readonly slope: number;
  private startedAt = 0;
  private nextClock: number;

  constructor(frequency: number, maximumDuty: number, slope: number) {
    this.period = 1 / frequency;
    this.longest = maximumDuty * this.period;
    this.slope = slope / this.period;
    this.nextClock = this.period;
  }

  get on(): boolean {
    return this.ramp.target === 1;
  }

  /** Pozitifse anahtarın kapanma anı gelmiştir. */
  excess(amps: number, command: number): number {
    const age = this.trial - this.startedAt;
    if (!this.on || age < BLANK * (1 - 1e-9)) return -1;
    return amps - (command - this.slope * age);
  }

  update(time: number, amps: number, command: number, allowed: boolean): boolean {
    this.trial = time;
    let changed = false;
    if (this.on && (!allowed || time - this.startedAt >= this.longest * (1 - 1e-9) || this.excess(amps, command) > 0)) {
      changed = this.ramp.go(0, time);
    }
    if (time < this.nextClock * (1 - 1e-12)) return changed;
    this.nextClock += this.period * Math.max(1, Math.ceil((time - this.nextClock) / this.period));
    if (this.nextClock <= time) this.nextClock += this.period;
    if (!allowed || this.on) return changed;
    this.startedAt = time;
    return this.ramp.go(1, time) || changed;
  }

  nextBreakpoint(time: number): number {
    let next = this.nextClock;
    if (!this.on) return next;
    for (const at of [this.startedAt + BLANK, this.startedAt + this.longest]) if (at > time) next = Math.min(next, at);
    return next;
  }
}

/** Tümlevin tutulduğu kondansatör (F): #loop ucundaki 1 V, 1 A'lik akım komutudur. */
const LOOP_FARADS = 1e-6;

interface LoopTerminals {
  vin: number;
  gnd: number;
  fb: number;
  loop: number;
}

/** Hata yükselteci: komut = tümlev (#loop) + oransal terim, 0 … tepe akımı arasında. */
class ErrorLoop {
  readonly ready: Toggle;
  readonly soft: Ramp;
  readonly peak: number;
  private readonly t: LoopTerminals;
  private readonly reference: number;
  private readonly gain: number;
  private readonly transconductance: number;
  private share = 0;

  constructor(p: PartBuilder, t: LoopTerminals, enabled: Condition) {
    this.t = t;
    this.reference = p.num('feedbackVoltage');
    this.gain = p.num('loopGain');
    this.peak = p.num('peakCurrent');
    this.transconductance = LOOP_FARADS * this.gain * 2 * Math.PI * p.num('loopZero');
    this.soft = new Ramp(p.num('softStart'));
    this.ready = follow(all(above(t.vin, t.gnd, p.num('minimumInput'), 0.2), enabled), 1e-6);
  }

  update(time: number, immediate: boolean): boolean {
    return this.soft.go(this.ready.on ? 1 : 0, time, immediate);
  }

  private raw(loop: number, feedback: number): number {
    return smoothClamp(loop + this.gain * (this.share * this.reference - feedback), 0, this.peak, 5e-3 * this.peak);
  }

  /** Durum denetiminde kullanılan komut. */
  command(volts: Float64Array): number {
    const { t } = this;
    return this.ready.on ? this.raw(volt(volts, t.loop, t.gnd), volt(volts, t.fb, t.gnd)) : 0;
  }

  /** Döngü akımlarını yazar ve o anki komutu (A) verir. */
  currents(f: Flow): number {
    const { t, transconductance } = this;
    const on = f.level(this.ready.ramp);
    this.share = f.level(this.soft);
    const feedback = f.v(t.fb, t.gnd);
    const error = this.share * this.reference - feedback;
    f.flow(t.gnd, t.loop, on * transconductance * smoothClamp(error, -1, 1, 0.02));
    // DC kazancı 2000 A/V: çıkış gerilimi yükten bağımsız kalır.
    f.resistor(t.loop, t.gnd, 2000 / transconductance);
    f.switch(t.loop, t.gnd, 1 - on, 1);
    f.diode(t.loop, t.gnd, 1.1 * this.peak + 0.3, 1);
    f.diode(t.gnd, t.loop, 0.3, 1);
    return on * this.raw(f.v(t.loop, t.gnd), feedback);
  }
}

const loopParameters = (gain: number, zero: number) => [
  numberParam('feedbackVoltage', 'V', 'Geri besleme (FB) ucunun referans gerilimi.', { default: 1.23, min: 0.1 }),
  numberParam('switchingFrequency', 'Hz', 'Anahtarlama frekansı.', { default: 150e3, min: 1e3, max: 5e6 }),
  numberParam('peakCurrent', 'A', 'Anahtarın tepe akım sınırı.', { default: 4.5, min: 0.1 }),
  numberParam('switchDrop', 'V', 'Anahtarın doyma gerilimi (MOSFET\'te 0).', { default: 0, min: 0 }),
  numberParam('switchResistance', 'Ω', 'Anahtarın iletim direnci.', { default: 0.1, min: 1e-3 }),
  numberParam('minimumInput', 'V', 'Çalışma için gereken en düşük giriş gerilimi.', { default: 4, min: 0.5 }),
  numberParam('maximumDuty', '', 'En büyük görev oranı.', { default: 0.95, min: 0.1, max: 1 }),
  numberParam('enableThreshold', 'V', 'EN / ON-OFF ucunun eşiği.', { default: 1.3, min: 0.1 }),
  booleanParam('enableActiveLow', 'EN ucu alçakken çalışır (LM259x ON/OFF).', false),
  booleanParam('enableFloatsOn', 'Boş bırakılan EN ucunda dönüştürücü çalışır.', true),
  numberParam('softStart', 's', 'Yumuşak kalkış süresi.', { default: 1e-3, min: 1e-6 }),
  numberParam('loopGain', '1/Ω', 'Döngünün oransal kazancı (A/V).', { default: gain, min: 0.1 }),
  numberParam('loopZero', 'Hz', 'Döngünün sıfır frekansı.', { default: zero, min: 1 }),
  numberParam('quiescentCurrent', 'A', 'Besleme akımı.', { default: 5e-3, min: 0 }),
];

/** Yalnızca zayıf dirençle temsil edilen yardımcı uçlar: COMP, SS, FREQ. */
const AUXILIARY = ['comp', 'ss', 'freq'] as const;
const AUXILIARY_NOTE = 'COMP, SS ve FREQ uçlarındaki elemanlar döngüyü, kalkış süresini ve frekansı değiştirmez; bunlar parametrelerden ayarlanır.';

/** EN ucunun koşulu ve boş bırakıldığında gördüğü direnç. */
function enableOf(p: PartBuilder, t: Record<'en' | 'vin' | 'gnd', number>): { condition: Condition; pull(f: Flow): void } {
  const activeLow = p.flag('enableActiveLow');
  const high = above(t.en, t.gnd, p.num('enableThreshold'), 0.1);
  const up = p.flag('enableFloatsOn') !== activeLow;
  return {
    condition: activeLow ? not(high) : high,
    pull: (f) => {
      f.resistor(up ? t.vin : t.en, up ? t.en : t.gnd, 1e6);
      f.resistor(t.en, t.gnd, 5e6);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Düşürücü (buck) düzenleyici                                           */
/* ------------------------------------------------------------------ */

const DIODE_DROP = 0.4;

const buckRegulator = part({
  id: 'buck-regulator',
  tr: 'Düşürücü anahtarlamalı düzenleyici',
  en: 'Step-down switching regulator',
  category: 'power',
  pins: 'vin:p sw:a gnd:g fb:i en:i? boot:a? comp:a? ss:a? freq:a?',
  params: [
    live(
      enumParam(
        'conversion',
        ['averaged', 'switching'],
        'averaged',
        'averaged: SW ucuna ortalama akım verilir (hızlı); switching: her anahtarlama periyodu çözülür (dalgacık ve SW dalga şekli görünür, yavaştır).',
      ),
    ),
    booleanParam('synchronous', 'Alt anahtar tümdevrenin içindedir (dış diyot gerekmez).', false),
    ...loopParameters(12, 500),
  ],
  limits: [
    'Ortalama kipte SW ucunda kare dalga görülmez ve serbest geçiş diyodunun akımı GND ucundan alınır; dalgacık için conversion = switching seçin.',
    AUXILIARY_NOTE,
    'Isıl kapanma ve kısa devrede frekans düşürme modellenmez.',
  ],
  check: 'V_OUT = V_REF·(1 + R1/R2); ΔI_L = (V_IN − V_OUT)·D/(L·f_SW)',
  tests: TESTS,
  build(p) {
    const [drop, ohms] = [p.num('switchDrop'), p.num('switchResistance')];
    const synchronous = p.flag('synchronous');
    const averaged = (): boolean => p.text('conversion') !== 'switching';
    p.c('loop.c', '#loop', 'gnd', LOOP_FARADS);
    const names = ['vin', 'gnd', 'sw', 'fb', 'en', 'boot', '#loop', ...AUXILIARY] as const;
    element(p, 'regulator', 'buck-regulator', names, (t) => {
      const enable = enableOf(p, t);
      const loop = new ErrorLoop(p, { vin: t.vin, gnd: t.gnd, fb: t.fb, loop: t['#loop'] }, enable.condition);
      const pulse = new PeakCurrentSwitch(p.num('switchingFrequency'), p.num('maximumDuty'), 0.3 * loop.peak);
      const through = (volts: Float64Array): number => softplus(volt(volts, t.vin, t.sw) - drop, 0.01) / ohms;
      const base = supervised(
        [loop.ready],
        (volts, time, immediate) => {
          const softened = loop.update(time, immediate);
          if (immediate) return softened;
          const command = loop.command(volts);
          return pulse.update(time, through(volts), command, !averaged() && loop.ready.on && command > 0.03 * loop.peak) || softened;
        },
        [loop.soft, pulse.ramp],
      );
      return {
        ...base,
        nextBreakpoint: (time) => Math.min(base.nextBreakpoint(time), averaged() ? Number.POSITIVE_INFINITY : pulse.nextBreakpoint(time)),
        margins(volts, out) {
          base.margins(volts, out);
          out.push(pulse.excess(through(volts), loop.command(volts)));
        },
        currents(f) {
          pulse.trial = f.time;
          const command = loop.currents(f);
          if (f.settled || averaged()) {
            const amps = lesser(command, softplus(f.v(t.vin, t.sw) - drop, 0.02) / ohms, 0.01);
            const duty = smoothClamp((f.v(t.sw, t.gnd) + DIODE_DROP) / Math.max(f.v(t.vin, t.gnd) - drop + DIODE_DROP, 1), 0, 1, 0.01);
            f.flow(t.vin, t.sw, duty * amps);
            f.flow(t.gnd, t.sw, (1 - duty) * amps);
          } else {
            conduct(f, t.vin, t.sw, f.level(pulse.ramp), ohms, drop);
          }
          if (synchronous) f.diode(t.gnd, t.sw, 0.03, ohms, 0.01);
          else f.diode(t.gnd, t.sw, 1.2, 0.5);
          f.resistor(t.sw, t.gnd, 1e6);
          f.resistor(t.fb, t.gnd, 10e6);
          enable.pull(f);
          f.source(t.boot, t.sw, 5, 10e3);
          for (const name of AUXILIARY) f.resistor(t[name], t.gnd, 1e6);
          f.load(t.vin, t.gnd, p.num('quiescentCurrent') * f.level(loop.ready.ramp) + 50e-6, 1);
        },
        setState: () => true,
        quantities: (volts) => ({ currentCommand: loop.command(volts) }),
        state: () => ({ running: loop.ready.on, mode: averaged() ? 'averaged' : 'switching' }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* Yükseltici (boost) düzenleyici                                        */
/* ------------------------------------------------------------------ */

const boostRegulator = part({
  id: 'boost-regulator',
  tr: 'Yükseltici anahtarlamalı düzenleyici',
  en: 'Step-up switching regulator',
  category: 'power',
  pins: 'vin:p sw:a gnd:g fb:i en:i? comp:a? ss:a? freq:a?',
  params: loopParameters(25, 150),
  limits: [
    'DC çözümünde anahtar kapalıdır: çıkış V_IN eksi diyot düşümü görünür. Yükseltilmiş çıkış zaman analizinde oluşur.',
    'Her anahtarlama periyodu çözüldüğü için uzun ve canlı çalıştırmalar yavaştır.',
    AUXILIARY_NOTE,
  ],
  check: 'V_OUT = V_REF·(1 + R1/R2); D = 1 − V_IN/(V_OUT + V_D)',
  tests: TESTS,
  build(p) {
    const [drop, ohms] = [p.num('switchDrop'), p.num('switchResistance')];
    p.c('loop.c', '#loop', 'gnd', LOOP_FARADS);
    const names = ['vin', 'gnd', 'sw', 'fb', 'en', '#loop', ...AUXILIARY] as const;
    element(p, 'regulator', 'boost-regulator', names, (t) => {
      const enable = enableOf(p, t);
      const loop = new ErrorLoop(p, { vin: t.vin, gnd: t.gnd, fb: t.fb, loop: t['#loop'] }, enable.condition);
      const pulse = new PeakCurrentSwitch(p.num('switchingFrequency'), p.num('maximumDuty'), 0.3 * loop.peak);
      const through = (volts: Float64Array): number => softplus(volt(volts, t.sw, t.gnd) - drop, 0.01) / ohms;
      const base = supervised(
        [loop.ready],
        (volts, time, immediate) => {
          if (immediate) return loop.update(time, true);
          const softened = loop.update(time, false);
          const command = loop.command(volts);
          return pulse.update(time, through(volts), command, loop.ready.on && command > 0.03 * loop.peak) || softened;
        },
        [loop.soft, pulse.ramp],
      );
      return {
        ...base,
        start(volts) {
          // Çalışma noktasında anahtar kapalı olduğundan döngü sıfırdan, yumuşak kalkışla başlar.
          loop.ready.update(volts, 0, true);
          loop.soft.go(0, 0, true);
        },
        nextBreakpoint: (time) => Math.min(base.nextBreakpoint(time), pulse.nextBreakpoint(time)),
        margins(volts, out) {
          base.margins(volts, out);
          out.push(pulse.excess(through(volts), loop.command(volts)));
        },
        currents(f) {
          pulse.trial = f.time;
          if (f.settled) f.resistor(t['#loop'], t.gnd, 1);
          else loop.currents(f);
          conduct(f, t.sw, t.gnd, f.settled ? 0 : f.level(pulse.ramp), ohms, drop);
          f.diode(t.gnd, t.sw, 0.8, 0.2);
          f.resistor(t.sw, t.gnd, 1e6);
          f.resistor(t.fb, t.gnd, 10e6);
          enable.pull(f);
          for (const name of AUXILIARY) f.resistor(t[name], t.gnd, 1e6);
          f.load(t.vin, t.gnd, p.num('quiescentCurrent') * f.level(loop.ready.ramp) + 50e-6, 1);
        },
        quantities: (volts) => ({ currentCommand: loop.command(volts) }),
        state: () => ({ running: loop.ready.on }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* ICL7660                                                              */
/* ------------------------------------------------------------------ */

const icl7660 = part({
  id: 'icl7660',
  aliases: ['max1044', 'tc7660'],
  tr: 'Yük pompalı gerilim çevirici (ICL7660)',
  en: 'Charge-pump voltage converter (ICL7660)',
  category: 'power',
  pins: 'vp=vplus:p capp:a gnd:g capn:a vout:a lv:a? osc:a?',
  params: [
    numberParam('switchResistance', 'Ω', 'Dört anahtarın her birinin iletim direnci.', { default: 4.4, min: 0.01 }),
    numberParam('pumpFrequency', 'Hz', 'Kondansatörün aktarma frekansı (osilatörün yarısı).', { default: 5e3, min: 10, max: 1e6 }),
  ],
  limits: [
    'OSC ucuna bağlanan kondansatör frekansı değiştirmez; pumpFrequency parametresi kullanılır. LV ucu yalnızca temsil edilir.',
    'DC çözümünde çıkış −V+ gerilimi, 55 Ω iç dirençle gösterilir; dalgacık zaman analizinde oluşur.',
  ],
  check: 'V_OUT = −V+ (yüksüz); R_OUT ≈ 1/(f·C) + 8·R_SW = 20 Ω + 35 Ω = 55 Ω (10 µF, 5 kHz)',
  tests: TESTS,
  build(p) {
    const ohms = p.num('switchResistance');
    element(p, 'pump', 'charge-pump', ['vp', 'gnd', 'capp', 'capn', 'vout', 'lv', 'osc'], (t) => {
      const ready = follow(above(t.vp, t.gnd, 1.5, 0.1), 1e-6);
      const clock = new Clock(p.num('pumpFrequency'), 100e-9);
      const base = supervised([ready], (_volts, time, immediate) => (immediate ? false : clock.update(time)), [clock.ramp]);
      return {
        ...base,
        nextBreakpoint: (time) => Math.min(base.nextBreakpoint(time), clock.nextBreakpoint()),
        currents(f) {
          const on = f.level(ready.ramp);
          const phase = f.level(clock.ramp);
          const fill = f.settled ? on : on * Math.max(0, 1 - 2 * phase);
          const pour = f.settled ? 0 : on * Math.max(0, 2 * phase - 1);
          f.switch(t.vp, t.capp, fill, ohms);
          f.switch(t.capn, t.gnd, fill, ohms);
          f.switch(t.capp, t.gnd, pour, ohms);
          f.switch(t.capn, t.vout, pour, ohms);
          if (f.settled && ready.on) f.source(t.vout, t.gnd, -f.v(t.vp, t.gnd), 55);
          // Gövde diyodu: pompa çalışmazken çıkış GND'nin üstüne çıkamaz.
          f.diode(t.vout, t.gnd, 0.7, 10);
          for (const pin of [t.vout, t.lv, t.osc, t.capp, t.capn]) f.resistor(pin, t.gnd, 10e6);
          f.load(t.vp, t.gnd, 170e-6, 0.5);
        },
        state: () => ({ running: ready.on }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* HLK-PM01                                                             */
/* ------------------------------------------------------------------ */

const hlkPm01 = part({
  id: 'hlk-pm01',
  aliases: ['ac-dc-module'],
  tr: 'Yalıtımlı AC-DC modülü (HLK-PM01)',
  en: 'Isolated AC-DC module (HLK-PM01)',
  category: 'power',
  pins: 'ac1:a ac2:a von=nvo:a vop=pvo:a',
  params: [
    numberParam('outputVoltage', 'V', 'Düzenlenmiş çıkış gerilimi.', { default: 5, min: 1, max: 48 }),
    numberParam('ratedCurrent', 'A', 'Sürekli çıkış akımı; sınır bunun 1,3 katıdır.', { default: 0.6, min: 0.05 }),
    numberParam('efficiency', '', 'Güç verimi.', { default: 0.72, min: 0.3, max: 1 }),
    numberParam('minimumInput', 'V', 'Çalışmanın başladığı doğrultulmuş gerilim.', { default: 90, min: 10 }),
  ],
  limits: [
    'Anahtarlama dalgası gösterilmez. Doğrultucu ve depo kondansatörü gerçek yolundan, dönüştürücü katı güç dengesiyle çözülür.',
    'DC çözümünde şebeke sıfır sayıldığı için çıkış 0 V\'tur; çıkış zaman analizinde ilk yarı periyotta kurulur.',
    'Simülasyon yalnızca eğitim amaçlıdır: şebeke gerilimi öldürücüdür.',
  ],
  check: 'V_DC ≈ √2·V_AC − 2·V_D; P_IN = P_OUT/η; birincil ve ikincil arasında iletken yol yoktur',
  tests: TESTS,
  build(p) {
    const efficiency = p.num('efficiency');
    p.c('reservoir', '#hvp', '#hvn', 10e-6);
    // Doğrultucu diyotlarının eklem sığası: sıfır geçişinde dört diyot da kesimdeyken ortak kipi belirler.
    p.c('junction.1', 'ac1', '#hvn', 100e-12);
    p.c('junction.2', 'ac2', '#hvn', 100e-12);
    const names = ['ac1', 'ac2', '#hvp', '#hvn', 'von', 'vop'] as const;
    element(
      p,
      'converter',
      'ac-dc-converter',
      names,
      (t) => {
        const [hvp, hvn] = [t['#hvp'], t['#hvn']];
        const running = follow(above(hvp, hvn, p.num('minimumInput'), 25), 1e-5);
        const soft = new Ramp(1e-3);
        let share = 0;
        const feed = new Feed(t.von, t.vop, t.von, () => share * p.num('outputVoltage'), 0.05, 1.3 * p.num('ratedCurrent'));
        return {
          ...supervised([running, feed.limited], (_volts, time, immediate) => soft.go(running.on ? 1 : 0, time, immediate), [soft]),
          currents(f) {
            share = f.level(soft) * f.level(running.ramp);
            for (const line of [t.ac1, t.ac2]) {
              f.diode(line, hvp, 0.7, 5);
              f.diode(hvn, line, 0.7, 5);
              f.resistor(line, hvn, 100e6);
            }
            f.resistor(hvp, hvn, 2.2e6);
            const amps = feed.currents(f);
            const power = softplus(amps * f.v(t.vop, t.von), 1e-3) / efficiency + 0.08 * f.level(running.ramp);
            f.flow(hvp, hvn, power / Math.max(softplus(f.v(hvp, hvn), 5), 1));
            f.resistor(t.vop, t.von, 10e3);
          },
          state: (volts) => ({ running: running.on, currentLimited: feed.limited.on, reservoirVoltage: volt(volts, hvp, hvn) }),
        };
      },
      { dcPairs: [[0, 1], [0, 2], [0, 3], [4, 5]] },
    );
  },
});

export const POWER_CONVERTER_MODELS: ComponentSimulationModel[] = [dcDcModule, buckRegulator, boostRegulator, icl7660, hlkPm01];
