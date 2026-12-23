/**
 * Ses güç yükselteçleri. Kazanç, iç geri besleme ağının ve dış elemanların sonucudur; hoparlör, bağlama
 * kondansatörleri ve kazanç dirençleri gerçek devre elemanlarıdır.
 */

import type { ComponentSimulationModel } from '../types.ts';
import { smoothClamp, smoothStep, Toggle, toggling } from '../elements/functional.ts';
import { numberParam } from './helpers.ts';
import { part, type PartBuilder } from './part.ts';

const TESTS = ['tests/models/audio.test.ts'];

const AUDIO_LIMITS = [
  'Harmonik bozulma, gürültü, ısıl kapanma ve soğutucu hesabı benzetilmez.',
  'Çıkış, belgelenen en büyük salınım ve akım sınırında kırpılır.',
];

/* ------------------------------------------------------------------ */
/* LM386                                                                */
/* ------------------------------------------------------------------ */

const lm386 = part({
  id: 'lm386',
  aliases: ['lm386n', 'lm386n-1', 'lm386n-3', 'lm386m'],
  tr: 'LM386 ses güç yükselteci',
  en: 'LM386 audio power amplifier',
  category: 'analog-ic',
  pins: 'gain1=gain_1|gain|1:a? in-=inn|-in|2:a in+=inp|+in|3:a gnd=4:g out=vout|output|5:a vs=vcc|v+|6:p bypass=7:a? gain8=gain_8|8:a?',
  params: [
    numberParam('bandwidth', 'Hz', 'Kazanç 20 iken −3 dB bant genişliği.', { default: 300e3, min: 1 }),
    numberParam('quiescentCurrent', 'A', 'Durgun besleme akımı.', { default: 4e-3, min: 0 }),
    numberParam('outputCurrentLimit', 'A', 'Çıkış akımı sınırı.', { default: 0.8, min: 1e-3 }),
  ],
  limits: [
    ...AUDIO_LIMITS,
    'Kazanç, veri sayfasındaki iç ağdan (150 Ω, 1,35 kΩ, 15 kΩ) ve 1–8 bacakları arasındaki dış ağdan hesaplanır; giriş transistörlerinin iç direnci ihmal edilir.',
  ],
  check: 'TI SNAS545 iç şeması: kazanç 30 kΩ/(150 Ω + 1,35 kΩ) = 20; 1–8 arası kondansatörle 200, seri 1,2 kΩ ile 39 (veri sayfası 50 diye anar)',
  tests: TESTS,
  build(p) {
    const feedback = 15e3;
    p.r('ra', '#a', 'gain8', 150);
    p.r('rb', 'gain8', 'gain1', 1350);
    p.r('rf', 'out', 'gain1', feedback);
    p.r('rs1', '#a', 'bypass', 15e3);
    p.r('rs2', 'bypass', 'vs', 15e3);
    p.r('rinp', 'in+', 'gnd', 50e3);
    p.r('rinn', 'in-', 'gnd', 50e3);
    p.c('cm', '#m', 'gnd', 1 / (2 * Math.PI * feedback * p.num('bandwidth')));
    const quiescent = p.num('quiescentCurrent');
    const limit = p.num('outputCurrentLimit');
    p.f('amp', 'audio-amplifier', ['in+', 'in-', '#a', 'gain1', '#m', 'out', 'vs', 'gnd'], (...pins) => {
      const [inp, inn, left, right, mid, out, supply, gnd] = pins as [number, number, number, number, number, number, number, number];
      return {
        currents(f) {
          const rail = Math.max(f.v(supply, gnd), 0);
          const alive = smoothStep(rail - 3.2, 0.1);
          // Giriş transistörlerinin yayıcı akımları eşitlenir (iç akım aynası).
          const a = f.source(left, gnd, (f.v(inn, gnd) + 1.3) * alive, 0.5);
          const b = f.source(right, gnd, (f.v(inp, gnd) + 1.3) * alive, 0.5);
          f.flow(gnd, mid, alive * (b - a - 0.65 / feedback));
          f.source(mid, gnd, rail / 2, 10e6);
          f.diode(mid, supply, 0.1, 1e3);
          f.diode(gnd, mid, 0.1, 1e3);
          const swing = smoothClamp(f.v(mid, gnd), Math.min(0.3, rail / 2), Math.max(rail - 0.8, rail / 2), 0.02);
          f.drive(out, gnd, supply, swing * alive, 0.5, limit);
          f.load(supply, gnd, quiescent, 3);
        },
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* Güç işlemsel yükselteçleri                                           */
/* ------------------------------------------------------------------ */

const powerOpamp = part({
  id: 'power-opamp',
  aliases: ['lm1875', 'tda2030', 'tda2050'],
  tr: 'Güç işlemsel yükselteci (LM1875, TDA2030, TDA2050)',
  en: 'Power operational amplifier (LM1875, TDA2030, TDA2050)',
  category: 'analog-ic',
  pins: 'inp=in+:a inn=in-:a nvs=-vs|vn|v-:g out=output:a pvs=+vs|vp|v+:p',
  params: [
    numberParam('gain', 'V/V', 'Açık çevrim kazancı.', { default: 31.6e3, min: 100 }),
    numberParam('gainBandwidth', 'Hz', 'Kazanç–bant genişliği çarpımı.', { default: 5.5e6, min: 1 }),
    numberParam('slewRate', 'V/s', 'Dönüş hızı.', { default: 8e6, min: 1 }),
    numberParam('outputCurrentLimit', 'A', 'Çıkış akımı sınırı.', { default: 3.5, min: 1e-3 }),
    numberParam('outputDrop', 'V', 'Çıkışın her raya en fazla yaklaşabildiği fark.', { default: 2, min: 0 }),
    numberParam('quiescentCurrent', 'A', 'Durgun besleme akımı.', { default: 40e-3, min: 0 }),
  ],
  limits: AUDIO_LIMITS,
  check: 'TI SNAS524 (LM1875), ST TDA2030/TDA2050: açık çevrim 90/80 dB, kapalı çevrim kazancı 1 + R1/R2',
  tests: TESTS,
  currentRatingPins: ['out'],
  build(p) {
    const [limit, drop] = [p.num('outputCurrentLimit'), p.num('outputDrop')];
    p.opamp('amp', ['inp', 'inn', 'out', 'pvs', 'nvs'], {
      gain: p.num('gain'),
      gbw: p.num('gainBandwidth'),
      slewRate: p.num('slewRate'),
      outputResistance: 0.3,
      dropHigh: drop,
      dropLow: drop,
      sourceLimit: limit,
      sinkLimit: limit,
      quiescentCurrent: p.num('quiescentCurrent'),
      inputResistance: 5e6,
    });
  },
});

/* ------------------------------------------------------------------ */
/* Tek beslemeli köprüler                                               */
/* ------------------------------------------------------------------ */

/** Yarım besleme referanslı çıkış katı: `reference` = V_S/2 + V(input). */
function midRail(p: PartBuilder, id: string, input: string, reference: string, supply: string, ground: string): void {
  p.f(id, 'bias', [input, reference, supply, ground], (...pins) => {
    const [source, target, high, low] = pins as [number, number, number, number];
    return {
      currents(f) {
        f.source(target, low, Math.max(f.v(high, low), 0) / 2 + f.v(source, low), 1e3);
        f.resistor(source, low, 5e6);
      },
    };
  });
}

const tda2003 = part({
  id: 'tda2003',
  tr: 'Araç radyosu ses yükselteci (TDA2003)',
  en: 'Car radio audio amplifier (TDA2003)',
  category: 'analog-ic',
  pins: 'inp=in+:a inn=in-:a gnd:g out=output:a pvs=+vs|vs|vcc:p',
  limits: AUDIO_LIMITS,
  check: 'ST TDA2003: durgun çıkış V_S/2, giriş direnci 70 kΩ, kapalı çevrim kazancı (R1 + R2)/R2, 3,5 A tepe akımı',
  tests: TESTS,
  currentRatingPins: ['out'],
  build(p) {
    p.r('ref1', 'pvs', '#half', 20e3);
    p.r('ref2', '#half', 'gnd', 20e3);
    p.r('rin', '#half', 'inp', 60e3);
    p.r('rf', 'out', 'inn', 20e3);
    p.opamp('amp', ['inp', 'inn', 'out', 'pvs', 'gnd'], {
      gain: 1e4,
      gbw: 1.5e6,
      outputResistance: 0.2,
      dropHigh: 1.2,
      dropLow: 0.6,
      sourceLimit: 3.5,
      sinkLimit: 3.5,
      quiescentCurrent: 44e-3,
    });
  },
});

const tba820m = part({
  id: 'tba820m',
  tr: 'Küçük ses güç yükselteci (TBA820M)',
  en: 'Low-power audio amplifier (TBA820M)',
  category: 'analog-ic',
  pins: 'freq_comp:a? gain:a input=in:a gnd:g output=out:a vs=vcc:p bootstrap:a? ripple_rej:a?',
  limits: [...AUDIO_LIMITS, 'BOOTSTRAP, FREQ_COMP ve RIPPLE_REJ uçları elektriksel olarak yüksek dirençlidir; bant genişliği sabittir.'],
  check: 'ST TBA820M: kapalı çevrim kazancı 1 + 6 kΩ/R_f, giriş direnci 5 MΩ, durgun akım 4 mA',
  tests: TESTS,
  currentRatingPins: ['output'],
  build(p) {
    midRail(p, 'bias', 'input', '#ref', 'vs', 'gnd');
    p.r('rf', 'output', 'gain', 6e3);
    for (const pin of ['freq_comp', 'bootstrap', 'ripple_rej']) p.r(`r${pin}`, pin, 'gnd', 1e6);
    p.opamp('amp', ['#ref', 'gain', 'output', 'vs', 'gnd'], {
      gain: 5.6e3,
      gbw: 5e6,
      outputResistance: 0.5,
      dropHigh: 0.7,
      dropLow: 0.3,
      sourceLimit: 1.5,
      sinkLimit: 1.5,
      quiescentCurrent: 4e-3,
    });
  },
});

const tda2822m = part({
  id: 'tda2822m',
  tr: 'İki kanallı düşük gerilimli ses yükselteci (TDA2822M)',
  en: 'Dual low-voltage audio amplifier (TDA2822M)',
  category: 'analog-ic',
  pins: 'out1:a? vcc=vs:p out2:a? gnd:g in2n=in2-:a? in2p=in2+:a? in1p=in1+:a? in1n=in1-:a?',
  limits: AUDIO_LIMITS,
  check: 'ST TDA2822M: kapalı çevrim kazancı 39 dB, durgun çıkış ≈ V_CC/2, giriş direnci 100 kΩ, tepe akımı 1 A',
  tests: TESTS,
  currentRatingPins: ['out1', 'out2'],
  build(p) {
    for (const channel of ['1', '2']) {
      midRail(p, `bias${channel}`, `in${channel}p`, `#ref${channel}`, 'vcc', 'gnd');
      p.r(`rin${channel}`, `in${channel}p`, 'gnd', 100e3);
      p.r(`rf${channel}`, `out${channel}`, `#fb${channel}`, 44.5e3);
      p.r(`rg${channel}`, `#fb${channel}`, `in${channel}n`, 500);
      p.opamp(`amp${channel}`, [`#ref${channel}`, `#fb${channel}`, `out${channel}`, 'vcc', 'gnd'], {
        gain: 1e4,
        gbw: 10e6,
        outputResistance: 0.5,
        dropHigh: 0.5,
        dropLow: 0.2,
        sourceLimit: 1,
        sinkLimit: 1,
        quiescentCurrent: 3e-3,
      });
    }
  },
});

/* ------------------------------------------------------------------ */
/* TDA7294                                                              */
/* ------------------------------------------------------------------ */

const tda7294 = part({
  id: 'tda7294',
  tr: '100 W ses yükselteci, susturma ve bekleme girişli (TDA7294)',
  en: '100 W audio amplifier with mute and standby (TDA7294)',
  category: 'analog-ic',
  pins: 'stby_gnd=gnd:g inn=in-:a inp=in+:a svr:a? bootstrap:a? pvs=+vs:p nvs=-vs:a stby=standby:a mute:a pvsp=ppwvs|+pwvs:a out=output:a pwvsn=npwvs|-pwvs:a',
  limits: [...AUDIO_LIMITS, 'Susturma ve bekleme geçişleri 1,5 V eşikte, 1 ms içinde olur; ara (kısmi susturma) bölgesi benzetilmez.'],
  check: 'ST TDA7294: açık çevrim 80 dB, V_STBY ve V_MUTE < 1,5 V kapalı / > 3,5 V açık, giriş direnci 100 kΩ, tepe akımı 10 A',
  tests: TESTS,
  currentRatingPins: ['out'],
  build(p) {
    p.r('rsvr', 'svr', 'nvs', 1e6);
    p.r('rboot', 'bootstrap', 'out', 1e6);
    p.r('rlink1', 'pvs', '#p', 1e6);
    p.r('rlink2', '#p', 'nvs', 1e6);
    // Güç katının ayrı besleme uçları: bağlanmadıklarında gerilimleri toprağa oturur.
    p.r('rpower1', 'pvsp', 'stby_gnd', 1e6);
    p.r('rpower2', 'pwvsn', 'stby_gnd', 1e6);
    p.f('gate', 'mute', ['stby_gnd', 'inp', 'mute', 'stby', '#x', 'pvs', 'nvs', '#o', 'out'], (...pins) => {
      const [gnd, input, mute, standby, inner, high, low, stage, out] = pins as [number, number, number, number, number, number, number, number, number];
      const above = (pin: number) => ({
        rise: (v: Float64Array): number => (v[pin] as number) - (v[gnd] as number) - 2.5,
        fall: (v: Float64Array): number => 1.8 - ((v[pin] as number) - (v[gnd] as number)),
        seconds: 1e-3,
      });
      const [playing, active] = [new Toggle(above(mute)), new Toggle(above(standby))];
      return {
        ...toggling([playing, active]),
        currents(f) {
          f.resistor(input, gnd, 100e3);
          f.resistor(mute, gnd, 200e3);
          f.resistor(standby, gnd, 200e3);
          f.source(inner, gnd, f.level(playing.ramp) * f.v(input, gnd), 1e3);
          f.switch(stage, out, f.level(active.ramp), 0.05, 1e6);
          f.load(high, low, 1e-3 + 29e-3 * f.level(active.ramp), 4);
        },
        state: () => ({ mode: !active.on ? 'standby' : playing.on ? 'play' : 'mute' }),
      };
    });
    p.opamp('amp', ['#x', 'inn', '#o', 'pvsp', 'pwvsn'], {
      gain: 1e4,
      gbw: 3e6,
      slewRate: 10e6,
      outputResistance: 0.1,
      dropHigh: 2.5,
      dropLow: 2.5,
      sourceLimit: 10,
      sinkLimit: 10,
    });
  },
});

/* ------------------------------------------------------------------ */
/* PAM8403                                                              */
/* ------------------------------------------------------------------ */

const pam8403 = part({
  id: 'pam8403',
  aliases: ['class-d-stereo'],
  tr: 'Süzgeçsiz D sınıfı stereo yükselteç (PAM8403)',
  en: 'Filterless class-D stereo amplifier (PAM8403)',
  category: 'analog-ic',
  pins:
    'pout_l=+out_l:a? pgnd=pgnd_2:g nout_l=-out_l:a? pvdd=pvdd_4:p nmute=~mute:a? vdd:a inl:a? vref:a? inr:a? gnd:a nshdn=~shdn:a? ' +
    'nout_r=-out_r:a? pout_r=+out_r:a?',
  params: [
    numberParam('gain', 'V/V', 'Köprü çıkışının toplam kazancı (24 dB).', { default: 15.85, min: 1, max: 100 }),
    numberParam('quiescentCurrent', 'A', 'Yüksüz besleme akımı.', { default: 10e-3, min: 0 }),
  ],
  limits: [
    ...AUDIO_LIMITS,
    'Çıkış anahtarlama dalgası (260 kHz PWM) yerine ortalama değer benzetilir; elektromanyetik girişim ve anahtarlama kaybı yoktur.',
  ],
  check: 'Diodes Inc. PAM8403: kazanç 24 dB, köprü (BTL) çıkış, R_DS(on) 0,18 Ω, MUTE/SHDN alçakken susar',
  tests: TESTS,
  currentRatingPins: ['pout_l', 'nout_l', 'pout_r', 'nout_r'],
  build(p) {
    const gain = p.num('gain');
    const idle = p.num('quiescentCurrent');
    p.r('rm', 'nmute', 'vdd', 100e3);
    p.r('rs', 'nshdn', 'vdd', 100e3);
    p.r('rgnd', 'gnd', 'pgnd', 0.05);
    p.r('inl', 'inl', 'vref', 10e3);
    p.r('inr', 'inr', 'vref', 10e3);
    p.f(
      'amp',
      'class-d',
      ['pgnd', 'pvdd', 'vdd', 'gnd', 'vref', 'nmute', 'nshdn', 'inl', 'inr', 'pout_l', 'nout_l', 'pout_r', 'nout_r'],
      (...pins) => {
        const [low, high, vdd, gnd, vref, mute, shutdown, inl, inr, pl, nl, pr, nr] = pins as [
          number, number, number, number, number, number, number, number, number, number, number, number, number,
        ];
        return {
          currents(f) {
            const rail = Math.max(f.v(high, low), 0);
            const awake = smoothStep(f.v(shutdown, gnd) - 1, 0.1) * smoothStep(rail - 2.4, 0.05);
            const loud = smoothStep(f.v(mute, gnd) - 1, 0.1);
            f.source(vref, gnd, (awake * Math.max(f.v(vdd, gnd), 0)) / 2, 5e3);
            for (const [input, positive, negative] of [[inl, pl, nl], [inr, pr, nr]] as const) {
              const half = (gain / 2) * f.v(input, vref) * loud * awake;
              f.drive(positive, low, high, awake * smoothClamp(rail / 2 + half, 0, rail, 0.02), 0.2, 3);
              f.drive(negative, low, high, awake * smoothClamp(rail / 2 - half, 0, rail, 0.02), 0.2, 3);
            }
            f.load(high, low, idle * awake, 2);
          },
        };
      },
    );
  },
});

export const AUDIO_MODELS: readonly ComponentSimulationModel[] = Object.freeze([lm386, powerOpamp, tda2003, tba820m, tda2822m, tda7294, pam8403]);
