/**
 * Zamanlayıcı mantık entegreleri (74x123, CD14538, CD4046, CD4047, CD4541), sayısal potansiyometreler
 * (MCP41010, X9C103) ve TXB0104 seviye çevirici.
 *
 * Süreler kullanıcının direnç ve kondansatöründen çıkar: kondansatörün gerilimi gerçekten izlenir,
 * eşikler veri sayfasındaki süre bağıntısını verecek biçimde seçilmiştir. Mantık sayısal çekirdekte,
 * RC bölümü işlevsel elemanda çalışır; ikisi `Shot` ve `Oscillator` nesneleriyle haberleşir.
 */

import type { ComponentSimulationModel } from '../types.ts';
import type { ChipIo } from '../../digital/chipDevice.ts';
import { frameTarget, serveSpi } from '../../digital/protocols/spi.ts';
import { Ramp, softplus } from '../elements/functional.ts';
import { live, numberParam } from './helpers.ts';
import { chip, part, TTL_INPUTS } from './part.ts';
import type { PartBuilder } from './part.ts';
import { aboveShare, element, follow, not, PushPull, supervised, volt } from './switching.ts';

const TESTS = ['tests/models/timers-and-pots.test.ts'];

/** Analog elemanın mantığı uyandırması: olay, içinde bulunulan analog ana yazılır. */
const waker = (io: ChipIo) => (time: number): void => io.wakeAt(Math.max(io.timePs, Math.round(time * 1e12)));

/** Mantığın değiştirdiği ortak durumu analog eleman bir sonraki zaman noktasında görür: 1 ns sonrasını işaretler. */
const nudge = (io: ChipIo): void => io.wakeAt(io.timePs + 1000);

/* ------------------------------------------------------------------ */
/* Tek atımlar: 74HC123, 74LS123, CD14538                                */
/* ------------------------------------------------------------------ */

interface Shot {
  /** Mantığın verdiği tetik sayısı; artınca kondansatör yeniden boşaltılır. */
  triggers: number;
  /** Çıkış yüksek (süre işliyor). */
  active: boolean;
  /** Süre doldu; mantık okuyunca siler. */
  expired: boolean;
  changed(time: number): void;
}

/** Kondansatörün boşaltıldığı düzey (beslemenin oranı). */
const EMPTY = 0.05;

function shotTimer(p: PartBuilder, id: string, rc: string, groundPin = 'gnd', supplyPin = 'vcc'): Shot {
  const shot: Shot = { triggers: 0, active: false, expired: false, changed: () => undefined };
  const full = 1 - (1 - EMPTY) * Math.exp(-p.num('widthFactor'));
  const ohms = p.num('dischargeResistance');
  p.f(id, 'monostable-timer', [rc, groundPin, supplyPin], (pin, ground, supply) => {
    const discharge = new Ramp(20e-9);
    let phase: 'idle' | 'discharging' | 'timing' = 'idle';
    let seen = 0;
    const over = (volts: Float64Array, share: number): number => volt(volts, pin, ground) - share * volt(volts, supply, ground);
    return {
      frozenInDc: true,
      ramps: [discharge],
      margins(volts, out) {
        out.push(phase === 'discharging' ? over(volts, EMPTY) : phase === 'timing' ? over(volts, full) : 1);
      },
      update(volts, time) {
        if (shot.triggers !== seen) {
          seen = shot.triggers;
          phase = 'discharging';
        }
        if (!shot.active) phase = 'idle';
        if (phase === 'discharging' && over(volts, EMPTY) <= 0) phase = 'timing';
        else if (phase === 'timing' && over(volts, full) >= 0) {
          phase = 'idle';
          shot.expired = true;
          shot.changed(time);
        }
        return discharge.go(phase === 'discharging' ? 1 : 0, time);
      },
      currents(f) {
        f.switch(pin, ground, f.level(discharge), ohms, 1e9);
        f.diode(pin, supply, 0.6, 50);
      },
      quantities: (volts) => ({ capacitorVoltage: volt(volts, pin, ground) }),
    };
  });
  return shot;
}

interface ShotPins {
  /** Tetik koşulu: yanlıştan doğruya geçiş süreyi başlatır. */
  armed(io: ChipIo): boolean;
  clear: string;
  q: string;
  nq: string;
}

function shotLogic(io: ChipIo, shots: readonly Shot[], channels: readonly ShotPins[]) {
  const armed = channels.map(() => true);
  for (const shot of shots) shot.changed = waker(io);
  return {
    reset() {
      shots.forEach((shot, k) => {
        shot.active = false;
        shot.expired = false;
        armed[k] = true;
      });
    },
    step() {
      channels.forEach((pins, k) => {
        const shot = shots[k] as Shot;
        const ready = pins.armed(io);
        const [wasActive, wasTriggers] = [shot.active, shot.triggers];
        if (shot.expired) {
          shot.expired = false;
          shot.active = false;
        }
        if (!io.high(pins.clear)) shot.active = false;
        else if (ready && !armed[k] && !io.settling) {
          shot.active = true;
          shot.triggers += 1;
        }
        armed[k] = ready;
        if (shot.active !== wasActive || shot.triggers !== wasTriggers) nudge(io);
        io.set(pins.q, shot.active);
        io.set(pins.nq, !shot.active);
      });
    },
    describe: () => ({ output1: (shots[0] as Shot).active, output2: (shots[1] as Shot).active }),
  };
}

const shotParams = (factor: number, note: string, ohms: number) => [
  numberParam('widthFactor', '', `Darbe süresi çarpanı K: t = K·R·C. ${note}`, { default: factor, min: 0.05, max: 5 }),
  numberParam('dischargeResistance', 'Ω', 'Kondansatörü boşaltan transistörün iç direnci.', { default: ohms, min: 0, exclusiveMin: true }),
];

/** 74x123: tetik ~A·B·~CLR çarpımının yükselen kenarıdır; süre dolmadan gelen tetik darbeyi uzatır. */
function dual123(id: string, aliases: string[], name: string, factor: number, source: string, low: boolean): ComponentSimulationModel {
  const channels = (['1', '2'] as const).map((k): ShotPins => ({
    armed: (io) => io.low(`n${k}a`) && io.high(`${k}b`) && io.high(`n${k}clr`),
    clear: `n${k}clr`,
    q: `${k}q`,
    nq: `n${k}q`,
  }));
  return chip({
    id,
    aliases,
    tr: `İkili yeniden tetiklenebilir tek atım (${name})`,
    en: `Dual retriggerable monostable (${name})`,
    category: 'logic',
    pins:
      'n1a:i 1b:i n1clr:i n1q:o 2q:o 2cext:a 2rext_cext:a gnd:g n2a:i 2b:i n2clr:i n2q:o 1q:o 1cext:a 1rext_cext:a vcc:p',
    supply: low ? [2, 5, 100e-6] : [4.75, 5, 12e-3],
    logic: low ? { ohms: 60 } : { ...TTL_INPUTS, ohms: 40, dropHigh: 1.4, dropLow: 0.2 },
    delay: 25e-9,
    params: shotParams(factor, source, 30),
    limits: [
      'Süre bağıntısı C_EXT ≥ 10 nF içindir; küçük kondansatörlerde gerçek parçada K büyür.',
      'Büyük kondansatörün boşalma süresi (30 Ω·C·3) darbeye eklenir.',
    ],
    check: `${source}; yeniden tetikleme, ~CLR ile kesme ve ~CLR yükselen kenarıyla tetikleme`,
    tests: TESTS,
    build(p) {
      return (['1', '2'] as const).map((k) => {
        // CEXT ucu tümdevrenin içinde GND'dedir.
        p.r(`ground${k}`, `${k}cext`, 'gnd', 0.01);
        return shotTimer(p, `timer${k}`, `${k}rext_cext`);
      });
    },
    program: (io, shots) => shotLogic(io, shots, channels),
  });
}

const cd14538 = chip({
  id: 'cd14538b',
  aliases: ['cd14538', 'cd4538', 'mc14538'],
  tr: 'İkili hassas tek atım (CD14538B)',
  en: 'Dual precision monostable (CD14538B)',
  category: 'logic',
  pins:
    't1a:a t2a:a nrsta:i ptra:i ntra:i qa:o nqa:o vss:g nqb:o qb:o ntrb:i ptrb:i nrstb:i t2b:a t1b:a vdd=vcc:p',
  supply: [3, 5, 20e-6],
  logic: { ohms: 400 },
  delay: 150e-9,
  params: shotParams(1, 'CD14538B: t = R·C.', 60),
  limits: ['Kondansatörün boşalma süresi (60 Ω·C·3) darbeye eklenir.'],
  check: 'TI SCHS093: T = R_X·C_X; +TR yükselen ve −TR düşen kenarla tetikleme, ~RESET ile kesme',
  tests: TESTS,
  build(p) {
    return (['a', 'b'] as const).map((k) => {
      p.r(`ground${k}`, `t1${k}`, 'vss', 0.01);
      return shotTimer(p, `timer${k}`, `t2${k}`, 'vss', 'vdd');
    });
  },
  program: (io, shots) =>
    shotLogic(
      io,
      shots,
      (['a', 'b'] as const).map((k): ShotPins => ({
        armed: () => io.high(`ptr${k}`) || io.low(`ntr${k}`),
        clear: `nrst${k}`,
        q: `q${k}`,
        nq: `nq${k}`,
      })),
    ),
});

/* ------------------------------------------------------------------ */
/* CD4046: faz kilitlemeli döngü                                         */
/* ------------------------------------------------------------------ */

/** CD4000 ailesi çıkışının 5 V'taki yaklaşık iç direnci (Ω). */
const CMOS_OHMS = 400;

const cd4046 = part({
  id: 'cd4046b',
  aliases: ['cd4046', '4046', 'hef4046'],
  tr: 'Faz kilitlemeli döngü (CD4046B)',
  en: 'Phase-locked loop (CD4046B)',
  category: 'analog-ic',
  pins:
    'pcp:a pc1:a comp_in:a vco_out:a inh:a c1a:a c1b:a vss:g vco_in:a dem:a r1:a r2:a pc2:a sig_in:a zener:a vdd=vcc:p',
  params: [
    numberParam('strayCapacitance', 'F', 'VCO kondansatörüne eklenen iç sığa.', { default: 32e-12, min: 1e-12 }),
    numberParam('followerDrop', 'V', 'Demodülatör çıkışının VCO_IN’den farkı.', { default: 1.5, min: 0 }),
    numberParam('zenerVoltage', 'V', 'İç zener gerilimi.', { default: 7, min: 1 }),
  ],
  limits: [
    'VCO frekansı veri sayfası bağıntısını tam doğrusal izler; gerçek parçada VCO_IN ≈ 1 V altında durur ve uçlarda eğrilir.',
    'C1A/C1B uçlarındaki dalga ±V_DD/4 arasındadır; gerçek parçada −0,7 V … V_DD/2’dir (frekans aynıdır).',
    'DC çözümünde osilatör durur.',
  ],
  check: 'TI SCHS043: f_min = 1/[R2·(C1 + 32 pF)], f_max = f_min + 1/[R1·(C1 + 32 pF)]; PC1 XOR, PC2 faz-frekans algılayıcı',
  tests: TESTS,
  build(p) {
    p.c('stray', 'c1a', 'c1b', p.num('strayCapacitance'));
    if (p.connected('zener')) p.zener('zener', 'vss', 'zener', p.num('zenerVoltage'));
    p.quiescent('vdd', 'vss', 5, 20e-6);
    const drop = p.num('followerDrop');

    element(p, 'vco', 'pll-oscillator', ['vdd', 'vss', 'inh', 'c1a', 'c1b', 'vco_in', 'dem', 'r1', 'r2', 'vco_out'], (t) => {
      const enabled = follow(not(aboveShare(t.inh, t.vss, t.vdd, 0.5, 0.2)), 20e-9);
      /** true: C1A tarafı doldu, akım ters yöne (C1B’ye) akar. */
      const reversed = follow((volts, held) => {
        const swing = volt(volts, t.vdd, t.vss) / 4;
        return held ? volt(volts, t.c1a, t.c1b) + swing : volt(volts, t.c1a, t.c1b) - swing;
      }, 10e-9);
      const output = new PushPull(t.vco_out, t.vss, t.vdd, () => (enabled.on && reversed.on ? 1 : -1), {
        highOhms: CMOS_OHMS,
        lowOhms: CMOS_OHMS,
        seconds: 10e-9,
      });
      let last = -1;
      let frequency = 0;
      let wasReversed = false;
      return {
        ...supervised([enabled, reversed, output.output], (_volts, time, immediate) => {
          if (!immediate && reversed.on && !wasReversed) {
            if (last >= 0 && time > last) frequency = 1 / (time - last);
            last = time;
          }
          wasReversed = reversed.on;
          return false;
        }),
        frozenInDc: true,
        start(volts) {
          enabled.update(volts, 0, true);
        },
        currents(f) {
          output.currents(f);
          const supply = f.v(t.vdd, t.vss);
          const on = f.settled ? 0 : f.level(enabled.ramp);
          const share = f.level(reversed.ramp);
          // R1 ucu VCO_IN gerilimini, R2 ucu V_DD’yi taşır; çekilen akımların toplamı C1’i doldurur.
          const first = f.source(t.r1, t.vss, Math.min(Math.max(f.v(t.vco_in, t.vss), 0), supply) * on, 50);
          const second = f.source(t.r2, t.vss, supply * on, 50);
          const charge = Math.max(first, 0) + Math.max(second, 0);
          f.flow(t.vdd, t.c1a, charge * (1 - share));
          f.flow(t.vdd, t.c1b, charge * share);
          f.switch(t.c1a, t.vss, share, 100, 1e7);
          f.switch(t.c1b, t.vss, 1 - share, 100, 1e7);
          f.resistor(t.vco_in, t.vss, 1e9);
          f.resistor(t.inh, t.vss, 1e9);
          f.resistor(t.r1, t.vss, 1e9);
          f.resistor(t.r2, t.vss, 1e9);
          f.diode(t.vco_in, t.dem, drop, 300);
          f.resistor(t.dem, t.vss, 1e8);
        },
        quantities: () => ({ vcoFrequency: enabled.on ? frequency : 0 }),
      };
    });

    element(p, 'comparators', 'phase-comparators', ['vdd', 'vss', 'sig_in', 'comp_in', 'pc1', 'pc2', 'pcp'], (t) => {
      const signal = follow(aboveShare(t.sig_in, t.vss, t.vdd, 0.5, 0.2), 10e-9);
      const compare = follow(aboveShare(t.comp_in, t.vss, t.vdd, 0.5, 0.2), 10e-9);
      const different = new Ramp(20e-9);
      const up = new Ramp(20e-9);
      const down = new Ramp(20e-9);
      const idle = new Ramp(20e-9, 1);
      /** Hangi giriş öne geçti: +1 SIG_IN, −1 COMP_IN, 0 kenarlar eşleşti (PC2 yüksek empedans). */
      let lead = 0;
      let wasSignal = false;
      let wasCompare = false;
      return {
        ...supervised(
          [signal, compare],
          (_volts, time, immediate) => {
            if (!immediate) {
              if (signal.on && !wasSignal) lead = Math.min(lead + 1, 1);
              if (compare.on && !wasCompare) lead = Math.max(lead - 1, -1);
            }
            wasSignal = signal.on;
            wasCompare = compare.on;
            const moves = [
              different.go(signal.on === compare.on ? 0 : 1, time, immediate),
              up.go(lead > 0 ? 1 : 0, time, immediate),
              down.go(lead < 0 ? 1 : 0, time, immediate),
              idle.go(lead === 0 ? 1 : 0, time, immediate),
            ];
            return moves.includes(true);
          },
          [different, up, down, idle],
        ),
        currents(f) {
          const supply = f.v(t.vdd, t.vss);
          f.drive(t.pc1, t.vss, t.vdd, supply * f.level(different), CMOS_OHMS);
          f.drive(t.pcp, t.vss, t.vdd, supply * f.level(idle), CMOS_OHMS);
          f.switch(t.vdd, t.pc2, f.level(up), CMOS_OHMS, 1e10);
          f.switch(t.pc2, t.vss, f.level(down), CMOS_OHMS, 1e10);
          // SIG_IN kendini V_DD/2’ye kutuplar: küçük işaret kondansatörle bağlanabilir.
          f.resistor(t.vdd, t.sig_in, 2e6);
          f.resistor(t.sig_in, t.vss, 2e6);
          f.resistor(t.comp_in, t.vss, 1e9);
        },
        state: () => ({ phaseMatched: lead === 0 }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* CD4047 ve CD4541: RC osilatörlü zamanlayıcılar                        */
/* ------------------------------------------------------------------ */

interface Oscillator {
  /** Mantığın izni; kapalıyken faz 0’da bekler. */
  run: boolean;
  /** Bir sonraki yükselişte dur: tek atımın son çevrimi. Yükseliş sayılır ama çıkış değişmez. */
  last: boolean;
  rises: number;
  high: boolean;
  frequency: number;
  changed(time: number): void;
}

/**
 * İki eviricili RC osilatörü: `same` ucu fazı, `inverse` ucu tersini sürer; ikisi arasındaki R–C düğümü
 * `sense` ucundan V_DD/2 ile karşılaştırılır. Periyot 2·ln[(1,5 + h)/(0,5 − h)]·R·C (h = eşik payı).
 */
function relaxation(p: PartBuilder, sense: string, same: string, inverse: string, slack: number): Oscillator {
  const shared: Oscillator = { run: false, last: false, rises: 0, high: false, frequency: 0, changed: () => undefined };
  const ohms = p.num('timingResistance');
  p.f('oscillator', 'rc-oscillator', [sense, same, inverse, 'vss', 'vdd'], (input, straight, inverted, ground, supply) => {
    const phase = new Ramp(50e-9);
    let lastRise = -1;
    const over = (volts: Float64Array): number =>
      volt(volts, input, ground) - (shared.high ? 0.5 - slack : 0.5 + slack) * volt(volts, supply, ground);
    return {
      frozenInDc: true,
      ramps: [phase],
      margins(volts, out) {
        out.push(shared.run ? over(volts) : 1);
      },
      update(volts, time) {
        const margin = over(volts);
        if (!shared.run) shared.high = false;
        else if (!shared.high && margin > 0) {
          if (lastRise >= 0 && time > lastRise) shared.frequency = 1 / (time - lastRise);
          lastRise = time;
          shared.rises += 1;
          if (shared.last) shared.run = false;
          else shared.high = true;
          shared.last = false;
          shared.changed(time);
        } else if (shared.high && margin < 0) {
          shared.high = false;
          shared.changed(time);
        }
        return phase.go(shared.high ? 1 : 0, time);
      },
      currents(f) {
        const level = f.level(phase);
        // Beslemesi açık ya da ters bırakılan tümdevre çıkışlarını sürmez.
        const volts = softplus(f.v(supply, ground), 0.05);
        f.drive(straight, ground, supply, level * volts, ohms);
        f.drive(inverted, ground, supply, (1 - level) * volts, ohms);
        f.resistor(input, ground, 1e10);
        f.resistor(supply, ground, 1e8);
      },
    };
  });
  return shared;
}

const timingResistance = numberParam('timingResistance', 'Ω', 'Zamanlama uçlarının çıkış direnci.', { default: 100, min: 0, exclusiveMin: true });

const cd4047 = chip({
  id: 'cd4047b',
  aliases: ['cd4047', '4047', 'hef4047'],
  tr: 'Kararsız / tek atımlı multivibratör (CD4047B)',
  en: 'Astable / monostable multivibrator (CD4047B)',
  category: 'logic',
  pins:
    'c:a r:a rc_com:a nastable:i astable:i ntrig:i vss:g ptrig:i ext_rst:i q:o nq:o retrig:i osc:o vdd=vcc:p',
  supply: [3, 5, 20e-6],
  logic: { ohms: CMOS_OHMS },
  delay: 150e-9,
  params: [timingResistance],
  limits: ['RETRIGGER girişi süreyi bir osilatör periyodu (2,2·R·C) uzatır.', 'DC çözümünde osilatör durur.'],
  check: 'TI SCHS044: OSC periyodu 2,2·R·C, Q periyodu 4,4·R·C, tek atım 2,48·R·C',
  tests: TESTS,
  // Eşiklerin 2 mV aralıklı olması, aynı anda iki kez dönmeyi önler; periyodu binde birden az değiştirir.
  build: (p) => relaxation(p, 'rc_com', 'c', 'r', 0.002),
  program(io, osc) {
    let q = false;
    let seen = 0;
    let extend = false;
    let started = false;
    let wasTrigger = true;
    let wasRetrig = true;
    osc.changed = waker(io);
    const clear = (): void => {
      q = false;
      extend = false;
      started = false;
      osc.last = false;
    };
    return {
      reset() {
        clear();
        wasTrigger = true;
        wasRetrig = true;
        osc.run = false;
      },
      step() {
        const free = io.high('astable') || io.low('nastable');
        const trigger = io.high('ptrig') && io.low('ntrig');
        const retrig = io.high('retrig');
        for (; seen < osc.rises; seen += 1) {
          if (q && extend) extend = false;
          else q = !q;
          started = false;
        }
        if (!io.settling) {
          if (trigger && !wasTrigger && !q) started = true;
          if (retrig && !wasRetrig && q) extend = true;
        }
        wasTrigger = trigger;
        wasRetrig = retrig;
        if (io.high('ext_rst')) clear();
        const run = free || q || started;
        if (run !== osc.run) nudge(io);
        osc.run = run;
        // Kapı kapandığında ya da tek atımda, Q sıfıra döneceği yükselişte osilatör durur.
        osc.last = !free && q && !extend;
        io.set('q', q);
        io.set('nq', !q);
        io.set('osc', osc.high);
      },
      describe: () => ({ q, oscillating: osc.run }),
    };
  },
});

/** A, B seçimine göre bölücünün katı: 2^13, 2^10, 2^8, 2^16. */
const STAGES = [13, 10, 8, 16] as const;

const cd4541 = chip({
  id: 'cd4541b',
  aliases: ['cd4541', '4541', 'mc14541'],
  tr: 'Programlanabilir zamanlayıcı (CD4541B)',
  en: 'Programmable timer (CD4541B)',
  category: 'logic',
  pins: 'rtc:a ctc:a rs:a ar:i mr:i vss:g q:o q_nq_sel:i mode:i a:i b:i vdd=vcc:p',
  supply: [3, 5, 20e-6],
  logic: { ohms: CMOS_OHMS },
  delay: 300e-9,
  params: [timingResistance],
  limits: [
    'Osilatör periyodu 2,3·R_TC·C_TC’dir; R_S yalnızca giriş akımını sınırlar.',
    'Sayaç kalkışta her zaman sıfırlanır; AR ucu yalnızca belgelidir.',
    '65536’ya bölmede binlerce osilatör çevrimi çözülür; uzun süreler yavaş ilerler.',
  ],
  check: 'TI SCHS085: f = 1/(2,3·R_TC·C_TC); A/B = 00 → 2^13, 01 → 2^10, 10 → 2^8, 11 → 2^16; tek çevrimde yarım periyot sonra çıkış döner',
  tests: TESTS,
  build: (p) => relaxation(p, 'rs', 'ctc', 'rtc', 0.019),
  program(io, osc) {
    let count = 0;
    let seen = 0;
    let done = false;
    osc.changed = waker(io);
    return {
      reset() {
        count = 0;
        done = false;
        osc.run = false;
      },
      step() {
        const half = 2 ** ((STAGES[io.num(['b', 'a'])] ?? 13) - 1);
        const recycling = io.high('mode');
        count += osc.rises - seen;
        seen = osc.rises;
        if (io.high('mr')) {
          count = 0;
          done = false;
        }
        if (osc.run === io.high('mr')) nudge(io);
        osc.run = !io.high('mr');
        if (recycling) done = false;
        else if (count >= half) done = true;
        const active = recycling ? Math.floor(count / half) % 2 === 1 : done;
        io.set('q', active !== io.high('q_nq_sel'));
      },
      describe: () => ({ count, done, oscillatorFrequency: Math.round(osc.frequency * 100) / 100 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Sayısal potansiyometreler                                             */
/* ------------------------------------------------------------------ */

interface Slider {
  /** B ucundan sürgüye kadar olan direncin toplam dirence oranı. */
  position: number;
  /** A ucu açık (MCP41010 kapatma kipi). */
  detached: boolean;
}

const potParams = (total: number, wiper: number) => [
  numberParam('totalResistance', 'Ω', 'Uçtan uca direnç.', { default: total, min: 0, exclusiveMin: true }),
  numberParam('wiperResistance', 'Ω', 'Sürgü anahtarının direnci.', { default: wiper, min: 0, exclusiveMin: true }),
];

function resistorString(p: PartBuilder, [high, wiper, low]: readonly [string, string, string], start: number): Slider {
  const slider: Slider = { position: start, detached: false };
  const [total, contact] = [p.num('totalResistance'), p.num('wiperResistance')];
  p.f('string', 'digital-potentiometer', [high, wiper, low, '#wiper'], (a, w, b, tap) => {
    const place = new Ramp(1e-6, start);
    const link = new Ramp(100e-9, 1);
    return {
      ramps: [place, link],
      update(_volts, time, immediate) {
        const moved = place.go(slider.position, time, immediate);
        return link.go(slider.detached ? 0 : 1, time, immediate) || moved;
      },
      currents(f) {
        const share = f.level(place);
        f.switch(a, tap, f.level(link), Math.max(total * (1 - share), 0.5), 1e9);
        f.resistor(tap, b, Math.max(total * share, 0.5));
        f.resistor(tap, w, contact);
      },
      quantities: () => ({ resistanceToLow: total * slider.position + contact }),
    };
  });
  return slider;
}

const mcp41010 = chip({
  id: 'mcp41010',
  tr: 'SPI sayısal potansiyometre (MCP41010, 10 kΩ, 256 basamak)',
  en: 'SPI digital potentiometer (MCP41010, 10 kΩ, 256 steps)',
  category: 'analog-ic',
  pins: 'cs:i sck:i si:i vss:g pa0:a pw0:a pb0:a vdd=vcc:p',
  supply: [2.7, 5, 340e-6],
  params: potParams(10e3, 52),
  limits: ['Direnç uçları besleme rayları arasında kalmalıdır (gerçek parçada koruma diyotları iletir).'],
  check: 'Microchip DS11195: R_WB = R_AB·D/256 + R_W; 16 bitlik çerçeve, C1C0 = 01 yaz, 10 kapat; açılışta D = 0x80',
  tests: TESTS,
  build: (p) => resistorString(p, ['pa0', 'pw0', 'pb0'], 0.5),
  program(io, slider) {
    let code = 0x80;
    const apply = (shutdown: boolean): void => {
      slider.position = shutdown ? 0 : code / 256;
      slider.detached = shutdown;
      nudge(io);
    };
    serveSpi(
      io,
      { sck: 'sck', mosi: 'si', cs: 'cs' },
      frameTarget((value, bits) => {
        if (bits === 0 || bits % 16 !== 0 || (value & 0x100) === 0) return;
        const command = (value >> 12) & 3;
        if (command === 1) {
          code = value & 0xff;
          apply(false);
        } else if (command === 2) apply(true);
      }),
    );
    return {
      reset() {
        code = 0x80;
        apply(false);
      },
      describe: () => ({ code, shutdown: slider.detached, position: Math.round((code / 256) * 1000) / 10 }),
    };
  },
});

const TAPS = 99;

const x9c103 = chip({
  id: 'x9c103',
  aliases: ['x9c103s', 'x9c103p'],
  tr: 'Yukarı/aşağı sayısal potansiyometre (X9C103, 10 kΩ, 100 basamak)',
  en: 'Up/down digital potentiometer (X9C103, 10 kΩ, 100 taps)',
  category: 'analog-ic',
  pins: 'inc:i+ u_d:i+ vh_rh=vh:a vss:g vw_rw=vw:a vl_rl=vl:a cs:i+ vcc:p',
  supply: [4.5, 5, 1e-3],
  logic: TTL_INPUTS,
  params: [
    ...potParams(10e3, 40),
    live(numberParam('wiperStart', '%', 'Enerji verildiğinde kalıcı bellekten okunan sürgü konumu.', { default: 50, min: 0, max: 100 })),
  ],
  limits: ['CS yükselirken INC yüksekse konum kalıcı belleğe yazılır; bellek yalnızca çalışma süresince saklanır.'],
  check: 'Renesas FN8222: INC düşen kenarında bir basamak, 99 direnç dilimi, R_W = 40 Ω; uçlarda durur',
  tests: TESTS,
  build: (p) => resistorString(p, ['vh_rh', 'vw_rw', 'vl_rl'], Math.round((p.num('wiperStart') / 100) * TAPS) / TAPS),
  program(io, slider) {
    let stored = Math.round((io.number('wiperStart') / 100) * TAPS);
    let tap = stored;
    const move = (to: number): void => {
      tap = Math.min(TAPS, Math.max(0, to));
      slider.position = tap / TAPS;
      nudge(io);
    };
    return {
      reset: () => move(stored),
      step() {
        if (io.settling) return;
        if (io.low('cs') && io.fell('inc')) move(tap + (io.high('u_d') ? 1 : -1));
        if (io.rose('cs') && io.high('inc')) stored = tap;
      },
      describe: () => ({ tap, storedTap: stored, position: Math.round((tap / TAPS) * 1000) / 10 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* TXB0104: yönü kendi bulan seviye çevirici                             */
/* ------------------------------------------------------------------ */

const TXB_HOLD_OHMS = 4000;
const TXB_EDGE_OHMS = 50;
/** Kenar hızlandırıcısının süresi ve ardından hatların yeniden değerlendirilmesine kadar geçen süre. */
const TXB_EDGE_SECONDS = 15e-9;
const TXB_SETTLE_SECONDS = 60e-9;

function translatorChannel(p: PartBuilder, k: number): void {
  p.f(`channel${k}`, 'auto-direction-translator', ['vcca', 'vccb', 'gnd', 'oe', `a${k}`, `b${k}`], (va, vb, ground, oe, a, b) => {
    const enabled = follow(aboveShare(oe, ground, va, 0.5, 0.2), 50e-9);
    const base = supervised([enabled], () => false);
    const level = new Ramp(3e-9);
    const boost = new Ramp(3e-9);
    const sides = [
      { pin: a, rail: va, settled: true },
      { pin: b, rail: vb, settled: true },
    ];
    let high = false;
    let edgeEnd = -1;
    let checkAt = -1;
    const over = (volts: Float64Array, side: { pin: number; rail: number }): number =>
      volt(volts, side.pin, ground) - 0.5 * volt(volts, side.rail, ground);
    return {
      ...base,
      ramps: [...(base.ramps ?? []), level, boost],
      margins(volts, out) {
        base.margins?.(volts, out);
        for (const side of sides) out.push(over(volts, side));
      },
      update(volts, time, immediate) {
        let changed = base.update?.(volts, time, immediate) ?? false;
        if (time >= edgeEnd) changed = boost.go(0, time, immediate) || changed;
        // Yeni düzeye ulaşan taraf bundan sonra ayrılırsa bu, dışarıdan gelen bir istektir.
        if (time >= checkAt) for (const side of sides) if (over(volts, side) > 0 === high) side.settled = true;
        const initiator = sides.find((side) => side.settled && over(volts, side) > 0 !== high);
        if (initiator === undefined || !enabled.on) return changed;
        high = !high;
        for (const side of sides) side.settled = side === initiator;
        if (!immediate) {
          edgeEnd = time + TXB_EDGE_SECONDS;
          checkAt = edgeEnd + TXB_SETTLE_SECONDS;
          boost.go(1, time);
        }
        level.go(high ? 1 : 0, time, immediate);
        return true;
      },
      nextBreakpoint(time) {
        const own = [edgeEnd, checkAt].filter((at) => at > time);
        return Math.min(base.nextBreakpoint?.(time) ?? Number.POSITIVE_INFINITY, ...own);
      },
      currents(f) {
        const on = f.level(enabled.ramp);
        const conductance = on * (1 / TXB_HOLD_OHMS + f.level(boost) / TXB_EDGE_OHMS) + 1e-9;
        for (const side of sides) {
          f.drive(side.pin, ground, side.rail, f.level(level) * f.v(side.rail, ground), 1 / conductance);
          f.resistor(side.pin, ground, 1e8);
        }
        f.resistor(oe, ground, 1e7);
      },
      state: () => ({ [`channel${k}`]: high }),
    };
  });
}

const txb0104 = part({
  id: 'txb0104',
  aliases: ['txb0104pwr'],
  tr: 'Yönü kendi bulan 4 kanallı seviye çevirici (TXB0104)',
  en: 'Auto-direction 4-channel level translator (TXB0104)',
  category: 'logic',
  pins: 'vcca:p a1..4:a gnd:g oe:a b1..4:a vccb:a',
  limits: [
    'Her iki uç da 4 kΩ ile tutulur; 50 kΩ’dan küçük çekme dirençleriyle ya da açık kollektörlü (I²C) hatlarla kullanılmaz.',
    'Kenar hızlandırıcısı 15 ns süren 50 Ω’luk sürücüdür.',
  ],
  check: 'TI SCES650: iki yönlü çeviri, 4 kΩ tutma direnci, OE düşükken bütün uçlar yüksek empedans',
  tests: TESTS,
  build(p) {
    for (const k of [1, 2, 3, 4]) translatorChannel(p, k);
    p.quiescent('vcca', 'gnd', 3.3, 5e-6);
    p.r('supplyB', 'vccb', 'gnd', 1e6);
  },
});

export const TIMER_AND_POT_MODELS: ComponentSimulationModel[] = [
  dual123('74hc123', ['74hc123a', 'cd74hc123'], '74HC123', 0.45, 'Nexperia 74HC123: K = 0,45 (V_CC = 5 V, C_EXT ≥ 10 nF)', true),
  dual123('74ls123', ['sn74ls123', 'dm74ls123'], '74LS123', 0.37, 'Fairchild DM74LS123: K ≈ 0,37 (C_EXT > 1000 pF)', false),
  cd14538,
  cd4046,
  cd4047,
  cd4541,
  mcp41010,
  x9c103,
  txb0104,
];
