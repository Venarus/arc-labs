/**
 * Özel analog tümdevreler: ayarlı şönt referans, Hall etkili akım sensörü, akım şönt yükselteci, çarpıcı,
 * OTA, dengeli modülatör, LM311, gerilim–frekans çevirici, LED çubuk sürücüsü, ton çözücü, işaret
 * üreteçleri ve sayısal yankı yongası.
 *
 * Her model veri sayfasının "işlevsel tanım" bölümündeki bağıntıları uygular; dış elemanlar (R, C) gerçek
 * devre elemanlarıdır, zamanlama ve genlik onlardan çıkar.
 */

import type { ComponentSimulationModel } from '../types.ts';
import { smoothClamp, smoothStep, softplus, Toggle, toggling } from '../elements/functional.ts';
import { booleanParam, enumParam, numberParam } from './helpers.ts';
import { part } from './part.ts';

const TESTS = ['tests/models/analog-specials.test.ts'];
const THERMAL_VOLTAGE = 25.85e-3;
/** Giriş kutuplama yolu: açık bırakılan giriş belirsiz kalmasın, ölçülen devreyi yüklemesin. */
const INPUT_BIAS = 100e6;

const volt = (volts: Float64Array, a: number, b: number): number => (volts[a] as number) - (volts[b] as number);

/* ------------------------------------------------------------------ */
/* TL431                                                                */
/* ------------------------------------------------------------------ */

const shuntReference = part({
  id: 'shunt-reference',
  aliases: ['tl431', 'tl432'],
  tr: 'Ayarlı şönt referans (TL431)',
  en: 'Adjustable shunt reference (TL431)',
  category: 'power',
  pins: 'cathode=k|c:a ref=r|reference:a anode=a:a',
  params: [
    numberParam('referenceVoltage', 'V', 'REF–anot referans gerilimi.', { default: 2.495, min: 0.5, max: 10 }),
    numberParam('minimumCurrent', 'A', 'Düzenleme için gereken en küçük katot akımı.', { default: 0.4e-3, min: 0, max: 5e-3 }),
  ],
  limits: [
    'Referansın sıcaklık kayması ve gürültüsü yoktur; dinamik iç direnç 0,2 Ω sabittir.',
    'Kapasitif yükte kararsızlık (veri sayfasındaki kararlılık bölgeleri) benzetilmez.',
  ],
  check: 'TI SLVS543: V_KA = V_ref(1 + R1/R2) + I_ref·R1, I_ref = 2 µA, dinamik iç direnç 0,2 Ω',
  tests: TESTS,
  currentRatingPins: ['cathode'],
  build(p) {
    const reference = p.num('referenceVoltage');
    const minimum = p.num('minimumCurrent');
    p.f('ref', 'shunt-reference', ['cathode', 'anode', 'ref'], (K, A, R) => {
      const [k, a, r] = [K as number, A as number, R as number];
      const gain = 5;
      const cathode = (error: number, headroom: number): number =>
        gain * softplus(error + 2e-3, 0.5e-3) * Math.tanh(softplus(headroom - 1.9, 0.02) / 0.05);
      return {
        currents(f) {
          f.flow(k, a, cathode(f.v(r, a) - reference, f.v(k, a)));
          f.load(k, a, minimum, 1);
          f.load(r, a, 2e-6);
          f.diode(a, k, 0.7, 1);
        },
        state: (volts) => ({ regulating: volt(volts, r, a) > reference - 5e-3 }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* ACS712                                                               */
/* ------------------------------------------------------------------ */

const hallCurrentSensor = part({
  id: 'hall-current-sensor',
  aliases: ['acs712'],
  tr: 'Hall etkili akım sensörü (ACS712)',
  en: 'Hall-effect current sensor (ACS712)',
  category: 'sensors',
  pins: 'ipp=ip+:a ipn=ip-:a gnd:g filter:a? out=viout|vout:a? vcc:p',
  params: [
    numberParam('sensitivity', 'V/A', 'Çıkış duyarlılığı (anma beslemesinde).', { default: 0.185, min: 1e-3, max: 10 }),
    numberParam('nominalSupply', 'V', 'Duyarlılığın verildiği besleme gerilimi.', { default: 5, min: 1 }),
    numberParam('pathResistance', 'Ω', 'Akım yolunun iç direnci.', { default: 1.2e-3, min: 1e-6 }),
    numberParam('supplyCurrent', 'A', 'Besleme akımı.', { default: 10e-3, min: 0 }),
  ],
  limits: ['Çıkış gürültüsü, manyetik histerezis ve sıfır kayması benzetilmez.', 'Bant genişliği FILTER ucundaki dahili 1,7 kΩ ve kondansatörle belirlenir (boşta 80 kHz).'],
  check: 'Allegro ACS712 veri sayfası: V_IOUT = V_CC/2 + S·I_P, R_F(INT) = 1,7 kΩ, iletken direnci 1,2 mΩ',
  tests: TESTS,
  build(p) {
    const sensitivity = p.num('sensitivity') / p.num('nominalSupply');
    const path = p.num('pathResistance');
    const supply = p.num('supplyCurrent');
    p.c('cf', 'filter', 'gnd', 1.17e-9);
    p.f(
      'hall',
      'hall-sensor',
      ['ipp', 'ipn', 'vcc', 'gnd', 'filter', 'out'],
      (...pins) => {
        const [ipp, ipn, vcc, gnd, filter, out] = pins as [number, number, number, number, number, number];
        return {
          currents(f) {
            const amps = f.resistor(ipp, ipn, path);
            const rail = Math.max(f.v(vcc, gnd), 0);
            const target = smoothClamp(rail * (0.5 + sensitivity * amps), 0.05 * rail, 0.95 * rail, 0.01);
            f.source(filter, gnd, target, 1.7e3);
            f.drive(out, gnd, vcc, Math.min(Math.max(f.v(filter, gnd), 0), rail), 2, 10e-3);
            f.load(vcc, gnd, supply, 2);
          },
          quantities: (volts) => ({ primaryCurrent: volt(volts, ipp, ipn) / path }),
        };
      },
      { dcPairs: [[0, 1], [2, 3], [4, 3], [5, 3]] },
    );
  },
});

/* ------------------------------------------------------------------ */
/* INA169                                                               */
/* ------------------------------------------------------------------ */

const currentShuntAmplifier = part({
  id: 'current-shunt-amplifier',
  aliases: ['ina169', 'ina139'],
  tr: 'Akım çıkışlı şönt yükselteci (INA169)',
  en: 'Current-output shunt monitor (INA169)',
  category: 'analog',
  pins: 'out:a gnd:g vinp=vin+|inp:a vinn=vin-|inn:a vp=v+|vcc:p',
  params: [numberParam('transconductance', 'A/V', 'Geçiş iletkenliği.', { default: 1e-3, min: 1e-6, max: 1 })],
  limits: ['Yalnızca VIN+ > VIN− yönündeki akım ölçülür.', 'Ortak mod hatası ve ofset gerilimi yoktur.'],
  check: 'TI SBOS181: V_O = I_S·R_S·R_L·1000 µA/V; çıkış üst sınırı V+ − 0,7 V ve V_IN− − 0,6 V',
  tests: TESTS,
  build(p) {
    const gain = p.num('transconductance');
    p.f('gm', 'shunt-amplifier', ['out', 'gnd', 'vinp', 'vinn', 'vp'], (...pins) => {
      const [out, gnd, inp, inn, supply] = pins as [number, number, number, number, number];
      return {
        currents(f) {
          const ceiling = Math.min(f.v(supply, gnd) - 0.7, f.v(inn, gnd) - 0.6);
          const alive = smoothStep(f.v(supply, gnd) - 2.3, 0.1);
          f.flow(inp, out, gain * softplus(f.v(inp, inn), 50e-6) * alive * smoothStep(ceiling - f.v(out, gnd), 0.03));
          f.resistor(out, gnd, 1e9);
          f.resistor(inp, gnd, INPUT_BIAS);
          f.resistor(inn, gnd, INPUT_BIAS);
          f.load(supply, gnd, 60e-6, 2);
        },
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* AD633                                                                */
/* ------------------------------------------------------------------ */

const analogMultiplier = part({
  id: 'analog-multiplier',
  aliases: ['ad633'],
  tr: 'Analog çarpıcı (AD633)',
  en: 'Analog multiplier (AD633)',
  category: 'analog',
  pins: 'x1:a x2:a y1:a y2:a nvs=-vs|vn|v-:g w=out:a? z:a pvs=+vs|vp|v+:p',
  params: [
    numberParam('scale', 'V', 'Ölçek gerilimi (W = X·Y / ölçek + Z).', { default: 10, min: 0.1 }),
    numberParam('bandwidth', 'Hz', 'Küçük işaret bant genişliği.', { default: 1e6, min: 1 }),
  ],
  limits: ['Doğrusallık hatası, ofset ve gürültü yoktur.', 'Çıkış raylara 2 V yaklaşana kadar doğrusaldır.'],
  check: 'Analog Devices AD633: W = (X1 − X2)(Y1 − Y2)/10 V + Z, giriş direnci 10 MΩ, çıkış 30 mA kısa devre',
  tests: TESTS,
  build(p) {
    const scale = p.num('scale');
    p.c('pole', '#filtered', 'nvs', 1 / (2 * Math.PI * p.num('bandwidth') * 1e3));
    p.f('mul', 'multiplier', ['x1', 'x2', 'y1', 'y2', 'z', 'nvs', 'pvs', '#filtered', 'w'], (...pins) => {
      const [x1, x2, y1, y2, z, low, high, inner, out] = pins as [number, number, number, number, number, number, number, number, number];
      return {
        currents(f) {
          const rail = Math.max(f.v(high, low), 0);
          const product = (f.v(x1, x2) * f.v(y1, y2)) / scale + f.v(z, low);
          const target = smoothClamp(product, Math.min(2, rail / 2), Math.max(rail - 2, rail / 2), 0.02);
          f.source(inner, low, target, 1e3);
          f.drive(out, low, high, Math.min(Math.max(f.v(inner, low), 0), rail), 10, 30e-3);
          f.resistor(x1, x2, 10e6);
          f.resistor(y1, y2, 10e6);
          for (const input of [x1, x2, y1, y2, z]) f.resistor(input, low, INPUT_BIAS);
          f.load(high, low, 4e-3, 4);
        },
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* OTA                                                                  */
/* ------------------------------------------------------------------ */

type Builder = Parameters<Parameters<typeof part>[0]['build']>[0];

/** İletkenliği kutuplama akımıyla ayarlanan yükselteç: I_O = I_ABC · tanh(V_D / 2V_T). */
function transconductor(p: Builder, id: string, [inp, inn, bias, out]: readonly [string, string, string, string], biasDrop: number): void {
  p.f(id, 'ota', [inp, inn, bias, out, 'vn', 'vp'], (...pins) => {
    const [plus, minus, abc, output, low, high] = pins as [number, number, number, number, number, number];
    return {
      currents(f) {
        const amps = f.diode(abc, low, biasDrop, 25);
        const drive = amps * Math.tanh(f.v(plus, minus) / (2 * THERMAL_VOLTAGE));
        const above = smoothStep(f.v(high, output) - 0.7, 0.05);
        const below = smoothStep(f.v(output, low) - 0.7, 0.05);
        if (drive >= 0) f.flow(high, output, drive * above);
        else f.flow(output, low, -drive * below);
        f.flow(high, low, amps * smoothStep(f.v(high, low) - 1.5, 0.1));
        f.resistor(plus, low, INPUT_BIAS);
        f.resistor(minus, low, INPUT_BIAS);
        f.resistor(output, low, 1e9);
      },
      quantities: (volts) => ({ biasCurrent: softplus(volt(volts, abc, low) - biasDrop, 0.03) / 25 }),
    };
  });
}

const OTA_LIMITS = [
  'Giriş kutuplama akımı, ofset ve gürültü yoktur; eğim ortam sıcaklığından bağımsızdır (V_T = 25,85 mV).',
  'Kutuplama girişi sabit gerilim düşümlü bir diyottur; akım dış dirençle sınırlanmalıdır.',
];

const ota = part({
  id: 'ota',
  aliases: ['ca3080'],
  tr: 'İşlemsel geçiş iletkenliği yükselteci (CA3080)',
  en: 'Operational transconductance amplifier (CA3080)',
  category: 'analog',
  pins: 'inn=in-:a inp=in+:a vn=v-|vee:g bias=amp_bias|abc:a out=output:a vp=v+|vcc:p',
  limits: OTA_LIMITS,
  check: 'CA3080: g_m = I_ABC / 2V_T = 19,2·I_ABC (25 °C), en büyük çıkış akımı I_ABC',
  tests: TESTS,
  build(p) {
    transconductor(p, 'ota', ['inp', 'inn', 'bias', 'out'], 0.65);
  },
});

const otaDual = part({
  id: 'ota-dual',
  aliases: ['lm13700', 'ne5517'],
  tr: 'İkili OTA, doğrusallaştırma diyotlu ve tamponlu (LM13700)',
  en: 'Dual OTA with linearizing diodes and buffers (LM13700)',
  category: 'analog',
  pins:
    'bias_a=amp_bias_a:a diode_a=diode_bias_a:a? inp_a=in+a|inpa:a inn_a=in-a|inna:a out_a:a vn=v-|vee:g buf_in_a:a? buf_out_a:a? ' +
    'buf_out_b:a? buf_in_b:a? vp=v+|vcc:p out_b:a inn_b=in-b|innb:a inp_b=in+b|inpb:a diode_b=diode_bias_b:a? bias_b=amp_bias_b:a',
  limits: OTA_LIMITS,
  check: 'TI SNOSBW2: g_m = 19,2·I_ABC, kutuplama girişi iki diyot (≈1,3 V), Darlington tampon çıkışı',
  tests: TESTS,
  build(p) {
    for (const side of ['a', 'b']) {
      transconductor(p, `ota${side}`, [`inp_${side}`, `inn_${side}`, `bias_${side}`, `out_${side}`], 1.2);
      if (p.connected(`diode_${side}`)) {
        p.d(`d1${side}`, `diode_${side}`, `inp_${side}`);
        p.d(`d2${side}`, `diode_${side}`, `inn_${side}`);
      }
      if (p.connected(`buf_in_${side}`) || p.connected(`buf_out_${side}`)) {
        p.npn(`q1${side}`, 'vp', `buf_in_${side}`, `#e${side}`);
        p.npn(`q2${side}`, 'vp', `#e${side}`, `buf_out_${side}`);
      }
    }
  },
});

/* ------------------------------------------------------------------ */
/* MC1496                                                               */
/* ------------------------------------------------------------------ */

const balancedModulator = part({
  id: 'balanced-modulator',
  aliases: ['mc1496', 'lm1496'],
  tr: 'Dengeli modülatör/demodülatör (MC1496)',
  en: 'Balanced modulator/demodulator (MC1496)',
  category: 'analog',
  pins:
    'sigp=sig_in+|sig_inp:a gain_2=gain_adj_2:a gain_3=gain_adj_3:a sign=sig_in-|sig_inn:a bias:a outp=out+:a ' +
    'carp=carrier+|carrierp:a carn=carrier-|carriern:a outn=out-:a vee=v-|vn:g',
  limits: ['Transistörler eşleniktir; taşıyıcı sızıntısı yalnızca dış kutuplama dengesizliğinden doğar.', 'Transistör kapasiteleri (300 MHz bant genişliği) benzetilmez.'],
  check: 'ON Semiconductor MC1496 iç şeması (Gilbert hücresi); küçük işaret kazancı R_L/(R_E + 2r_e)',
  tests: TESTS,
  build(p) {
    const matched = { bf: 200, is: 1e-15 };
    p.npn('q1', 'outp', 'carp', '#left', matched);
    p.npn('q2', 'outn', 'carn', '#left', matched);
    p.npn('q3', 'outp', 'carn', '#right', matched);
    p.npn('q4', 'outn', 'carp', '#right', matched);
    p.npn('q5', '#left', 'sigp', 'gain_2', matched);
    p.npn('q6', '#right', 'sign', 'gain_3', matched);
    p.npn('q7', 'gain_2', 'bias', '#e7', matched);
    p.npn('q8', 'gain_3', 'bias', '#e8', matched);
    p.npn('qd', 'bias', 'bias', '#ed', matched);
    for (const emitter of ['7', '8', 'd']) p.r(`re${emitter}`, `#e${emitter}`, 'vee', 500);
  },
});

/* ------------------------------------------------------------------ */
/* LM311                                                                */
/* ------------------------------------------------------------------ */

const lm311 = part({
  id: 'lm311',
  aliases: ['lm211', 'lm111'],
  tr: 'Karşılaştırıcı, ayrık çıkış transistörlü (LM311)',
  en: 'Comparator with floating output transistor (LM311)',
  category: 'analog',
  pins: 'emit=emit_out|emitter|gnd:a inp=in+:a inn=in-:a vn=v-|vee:g balance=bal:a? strobe=bal_strobe:a? out=col_out|collector:a vp=v+|vcc:p',
  params: [
    numberParam('responseTime', 's', 'Yanıt süresi.', { default: 200e-9, min: 1e-9 }),
    numberParam('onResistance', 'Ω', 'Çıkış transistörünün doyma direnci.', { default: 15, min: 0.1 }),
  ],
  limits: ['Giriş ofseti ve kutuplama akımı yoktur; denge ucu ofset ayarı yapmaz.', 'Çıkış transistörünün akım sınırı benzetilmez.'],
  check: 'TI SLCS007: IN+ < IN− iken çıkış transistörü iletir, yanıt 200 ns, STROBE ucundan akım çekilince çıkış kesilir',
  tests: TESTS,
  build(p) {
    const delay = p.num('responseTime');
    const on = p.num('onResistance');
    p.f(
      'cmp',
      'comparator',
      ['emit', 'inp', 'inn', 'vn', 'balance', 'strobe', 'out', 'vp'],
      (...pins) => {
        const [emit, inp, inn, low, balance, strobe, out, high] = pins as [number, number, number, number, number, number, number, number];
        // İletim koşulu: IN− > IN+, besleme var ve STROBE çekilmemiş.
        const conducting = (v: Float64Array): number =>
          Math.min(volt(v, inn, inp), 0.01 * (volt(v, high, low) - 3.5), 0.01 * (1.5 - volt(v, high, strobe)));
        const output = new Toggle({
          rise: (v) => conducting(v) - 50e-6,
          fall: (v) => -conducting(v) - 50e-6,
          seconds: 50e-9,
          delayOn: Math.max(delay - 50e-9, 0),
          delayOff: Math.max(delay - 50e-9, 0),
        });
        return {
          ...toggling([output]),
          currents(f) {
            f.switch(out, emit, f.level(output.ramp), on);
            f.resistor(inp, low, INPUT_BIAS);
            f.resistor(inn, low, INPUT_BIAS);
            f.resistor(balance, high, 1.5e3);
            f.resistor(strobe, high, 1.5e3);
            f.load(high, low, 5e-3, 3);
          },
          state: () => ({ outputOn: output.on }),
        };
      },
    );
  },
});

/* ------------------------------------------------------------------ */
/* LM331                                                                */
/* ------------------------------------------------------------------ */

const voltageToFrequency = part({
  id: 'voltage-to-frequency',
  aliases: ['lm331'],
  tr: 'Gerilim–frekans çevirici (LM331)',
  en: 'Voltage-to-frequency converter (LM331)',
  category: 'analog',
  pins: 'iout=current_out:a iref=ref_current:a fout=freq_out:a gnd:g rc=r_c:a threshold=thr:a cin=comp_in:a vs=vcc|v+:p',
  params: [numberParam('referenceVoltage', 'V', 'REF_CURRENT ucunun gerilimi.', { default: 1.9, min: 0.5, max: 3 })],
  limits: ['Karşılaştırıcı gecikmesi 200 ns sabittir; doğrusallık hatası benzetilmez.'],
  check: 'TI SNOSBI2: f = (V_IN/2,09)·(R_S/R_L)·1/(R_t·C_t), tek atım süresi 1,1·R_t·C_t, V_REF = 1,90 V',
  tests: TESTS,
  build(p) {
    const reference = p.num('referenceVoltage');
    p.f('vfc', 'voltage-to-frequency', ['iout', 'iref', 'fout', 'gnd', 'rc', 'threshold', 'cin', 'vs'], (...pins) => {
      const [iout, iref, fout, gnd, rc, threshold, input, supply] = pins as [number, number, number, number, number, number, number, number];
      const shot = new Toggle({
        rise: (v) => Math.min(volt(v, input, threshold), volt(v, supply, gnd) - 3.5),
        fall: (v) => Math.max(Math.min(volt(v, rc, gnd) - (2 / 3) * volt(v, supply, gnd), volt(v, threshold, input)), 3 - volt(v, supply, gnd)),
        seconds: 100e-9,
        delayOn: 100e-9,
        delayOff: 100e-9,
      });
      return {
        ...toggling([shot]),
        frozenInDc: true,
        currents(f) {
          const on = f.level(shot.ramp);
          const alive = smoothStep(f.v(supply, gnd) - 3, 0.1);
          const amps = Math.max(f.drive(iref, gnd, supply, reference * alive, 1), 0);
          f.flow(supply, iout, on * amps * smoothStep(f.v(supply, iout) - 0.6, 0.05));
          f.switch(rc, gnd, 1 - on, 100);
          f.switch(fout, gnd, on, 40);
          for (const pin of [iout, threshold, input]) f.resistor(pin, gnd, INPUT_BIAS);
          f.load(supply, gnd, 3e-3, 2);
        },
        state: () => ({ timing: shot.on }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* LM3914 / LM3915 / LM3916                                             */
/* ------------------------------------------------------------------ */

const VU_STEPS = [-20, -10, -7, -5, -3, -1, 0, 1, 2, 3];
/** Kademe eşikleri (bölücü geriliminin oranı) ve bölücünün toplam direnci. */
const BAR_SCALES: Record<string, { steps: number[]; divider: number }> = {
  linear: { steps: Array.from({ length: 10 }, (_, k) => (k + 1) / 10), divider: 12e3 },
  log: { steps: Array.from({ length: 10 }, (_, k) => 10 ** ((-3 * (9 - k)) / 20)), divider: 28e3 },
  vu: { steps: VU_STEPS.map((db) => 10 ** ((db - 3) / 20)), divider: 10e3 },
};

const ledBarDriver = part({
  id: 'led-bar-driver',
  aliases: ['lm3914', 'lm3915', 'lm3916'],
  tr: 'Nokta/çubuk LED sürücü (LM3914/15/16)',
  en: 'Dot/bar LED display driver (LM3914/15/16)',
  category: 'drivers',
  pins: 'led1..10:a? vn=v-|gnd:g vp=v+|vcc:p rlo:a sig=signal:a rhi:a ref_out:a ref_adj:a mode:a?',
  params: [enumParam('scale', ['linear', 'log', 'vu'], 'linear', 'Kademe aralığı: doğrusal (LM3914), 3 dB (LM3915), VU (LM3916).')],
  limits: [
    'Karşılaştırıcı ofsetleri yoktur; komşu kademeler arası geçiş 2 mV genişliktedir.',
    'Birden çok yonganın nokta kipinde zincirlenmesi (pin 9–11 bağlantısı) desteklenmez; çubuk kipinde zincir çalışır.',
  ],
  check: 'TI SNVS761/SNVS762: V_REF = 1,25 V, LED akımı = 10 × REF_OUT akımı, eşikler k/10 (LM3914) ve 3 dB (LM3915)',
  tests: TESTS,
  build(p) {
    const { steps, divider } = BAR_SCALES[p.text('scale')] as (typeof BAR_SCALES)[string];
    const leds = steps.map((_, index) => `led${index + 1}`);
    p.f('bar', 'bar-driver', ['vn', 'vp', 'rlo', 'sig', 'rhi', 'ref_out', 'ref_adj', 'mode', ...leds], (...pins) => {
      const [low, high, rlo, sig, rhi, refOut, refAdj, mode, ...outputs] = pins as [number, number, number, number, number, number, number, number, ...number[]];
      const levels = (signal: number, span: number): number[] => steps.map((step) => smoothStep(signal - step * span, 1e-3));
      let lit = 0;
      return {
        currents(f) {
          const rail = Math.max(f.v(high, low), 0);
          const alive = smoothStep(rail - 2.6, 0.1);
          const target = smoothClamp(f.v(refAdj, low) + 1.25, 0, Math.max(rail - 1, 0), 0.01) * alive;
          const reference = Math.max(f.drive(refOut, low, high, target, 2, 30e-3), 0);
          f.load(high, refAdj, 75e-6, 1);
          f.resistor(rhi, rlo, divider);
          f.resistor(rlo, low, INPUT_BIAS);
          f.resistor(sig, low, INPUT_BIAS);
          f.resistor(mode, low, 200e3);
          const bar = smoothStep(f.v(mode, high) + 0.2, 0.03);
          const level = levels(f.v(sig, rlo), f.v(rhi, rlo));
          const amps = Math.min(10 * reference, 35e-3) * alive;
          outputs.forEach((led, index) => {
            const own = level[index] as number;
            const on = own - (1 - bar) * (level[index + 1] ?? 0);
            f.flow(led, low, amps * Math.max(on, 0) * Math.tanh(Math.max(f.v(led, low), 0) / 0.15));
            f.resistor(led, low, 10e6);
          });
          f.load(high, low, 2.4e-3, 1.5);
        },
        state(volts) {
          lit = levels(volt(volts, sig, rlo), volt(volts, rhi, rlo)).filter((level) => level > 0.5).length;
          return { level: lit, mode: volt(volts, mode, high) > -0.2 ? 'bar' : 'dot' };
        },
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* LM567                                                                */
/* ------------------------------------------------------------------ */

/** RC osilatör eşikleri: T = 2RC·ln((½ + a)/(½ − a)) = 1,1·RC. */
const TONE_SPAN = 0.134145;

const toneDecoder = part({
  id: 'tone-decoder',
  aliases: ['lm567', 'ne567'],
  tr: 'Ton çözücü (LM567)',
  en: 'Tone decoder (LM567)',
  category: 'analog',
  pins: 'cout=out_filter:a cloop=loop_filter:a in=input:a vp=v+|vcc:p rt=timing_r:a ct=timing_c:a gnd:g out=output:a',
  limits: [
    'Kilitlenme aralığı döngünün kendisinden çıkar; veri sayfasındaki bant genişliği eğrisine yaklaşıktır.',
    'Harmonik ve alt harmonik kilitlenmeleri yalnızca kare dalga çarpımıyla oluştuğu ölçüde görülür.',
  ],
  check: 'TI SNOSBQ4: f0 = 1/(1,1·R1·C1), en büyük bant genişliği %14, algılama eşiği ≈ 20 mV_rms',
  tests: TESTS,
  build(p) {
    p.f('pll', 'tone-decoder', ['cout', 'cloop', 'in', 'vp', 'rt', 'ct', 'gnd', 'out'], (...pins) => {
      const [outFilter, loop, input, supply, square, timing, gnd, out] = pins as [number, number, number, number, number, number, number, number];
      const rail = (v: Float64Array): number => Math.max(volt(v, supply, gnd), 0.1);
      // Döngü süzgecinin kutuplama gerilimine göre sapması osilatör periyodunu en çok ±%7 değiştirir.
      const span = (v: Float64Array): number => TONE_SPAN * (1 - 0.07 * Math.tanh((0.72 * (volt(v, loop, gnd) - 0.5 * rail(v))) / 0.07));
      const osc = new Toggle({
        rise: (v) => (0.5 - span(v)) * rail(v) - volt(v, timing, gnd),
        fall: (v) => volt(v, timing, gnd) - (0.5 + span(v)) * rail(v),
        seconds: 100e-9,
        initial: 1,
      });
      const tone = new Toggle({
        rise: (v) => 0.75 * rail(v) - volt(v, outFilter, gnd) - 16e-3,
        fall: (v) => volt(v, outFilter, gnd) - 0.75 * rail(v) + 12e-3,
        seconds: 1e-6,
      });
      return {
        ...toggling([osc, tone]),
        frozenInDc: true,
        currents(f) {
          const supplied = Math.max(f.v(supply, gnd), 0);
          const drive = f.level(osc.ramp);
          const signal = 0.15 * Math.tanh((f.v(input, gnd) - Math.min(1.4, supplied / 2)) / 0.15);
          f.drive(square, gnd, supply, drive * supplied, 50);
          // Döngü dedektörü osilatörün karesiyle, çıkış dedektörü 90° kaymışıyla (üçgenin işareti) çarpar.
          const quadrature = Math.tanh((f.v(timing, gnd) - 0.5 * supplied) / 0.05);
          f.source(loop, gnd, 0.5 * supplied + signal * (2 * drive - 1), 3.6e3);
          f.source(outFilter, gnd, 0.75 * supplied - signal * quadrature, 4.7e3);
          f.source(input, gnd, Math.min(1.4, supplied / 2), 20e3);
          f.resistor(timing, gnd, INPUT_BIAS);
          f.switch(out, gnd, f.level(tone.ramp), 10);
          f.load(supply, gnd, 7e-3, 2);
        },
        state: () => ({ toneDetected: tone.on }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* ICL8038                                                              */
/* ------------------------------------------------------------------ */

const waveformGenerator8038 = part({
  id: 'icl8038',
  tr: 'Hassas dalga şekli üreteci (ICL8038)',
  en: 'Precision waveform generator (ICL8038)',
  category: 'sources',
  pins:
    'sine_adj_1:a? sine:a? triangle:a? duty_4:a duty_5:a vp=v+|vcc:p fm_bias:a? fm_sweep:a square:a? ' +
    'timing_c=tc:a vn=v-|gnd:g sine_adj_12:a?',
  limits: ['Sinüs biçimlendirici idealdir; SINE_ADJ uçları bozulmayı değiştirmez.', 'Kare dalga çıkışı açık kollektördür: dış yukarı çekme direnci gerekir.'],
  check: 'Renesas FN2864: t1 = R_A·C/0,66, t2 = R_A·R_B·C/(0,66(2R_A − R_B)), eşikler 1/3–2/3 V_S, sinüs genliği 0,22·V_S(pp)',
  tests: TESTS,
  build(p) {
    p.r('bias1', 'vp', 'fm_bias', 11e3);
    p.r('bias2', 'fm_bias', 'vn', 39e3);
    for (const pin of ['sine_adj_1', 'sine_adj_12']) p.r(`r${pin}`, pin, 'vn', 50e3);
    p.f('osc', 'waveform-generator', ['sine', 'triangle', 'duty_4', 'duty_5', 'vp', 'fm_sweep', 'square', 'timing_c', 'vn'], (...pins) => {
      const [sine, triangle, rise, fall, high, sweep, square, timing, low] = pins as [number, number, number, number, number, number, number, number, number];
      const falling = new Toggle({
        rise: (v) => volt(v, timing, low) - (2 / 3) * volt(v, high, low),
        fall: (v) => (1 / 3) * volt(v, high, low) - volt(v, timing, low),
        seconds: 100e-9,
      });
      return {
        ...toggling([falling]),
        frozenInDc: true,
        currents(f) {
          const rail = Math.max(f.v(high, low), 0);
          const down = f.level(falling.ramp);
          const [up, sink] = [softplus(f.v(rise, sweep), 1e-3), softplus(f.v(fall, sweep), 1e-3)];
          f.flow(rise, timing, up * smoothStep(f.v(rise, timing) - 0.1, 0.05));
          f.flow(fall, low, sink);
          f.flow(timing, low, 2 * down * sink * smoothStep(f.v(timing, low) - 0.1, 0.05));
          const wave = Math.min(Math.max(f.v(timing, low), 0), rail);
          f.drive(triangle, low, high, wave, 200);
          const unit = Math.max(-1, Math.min(1, (wave - rail / 2) / Math.max(rail / 6, 1e-3)));
          f.drive(sine, low, high, rail / 2 + 0.11 * rail * Math.sin((Math.PI / 2) * unit), 1e3);
          f.switch(square, low, down, 100);
          f.resistor(sweep, low, INPUT_BIAS);
          f.resistor(timing, low, 1e9);
          f.load(high, low, 12e-3, 3);
        },
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* XR2206                                                               */
/* ------------------------------------------------------------------ */

const functionGenerator2206 = part({
  id: 'xr2206',
  tr: 'Monolitik işlev üreteci (XR2206)',
  en: 'Monolithic function generator (XR2206)',
  category: 'sources',
  pins:
    'amsi:a? sto:a? mo:a vcc=v+:p tc1:a tc2:a tr1:a tr2:a? fski:a? bias:a? synco:a? gnd:g ' +
    'wavea1:a? wavea2:a? syma1:a? syma2:a?',
  limits: [
    'Simetri uçları (SYMA1/2) dalga şeklini değiştirmez.',
    'Sinüs biçimi WAVEA1–WAVEA2 arasına yaklaşık 1 kΩ altı bir direnç bağlanınca seçilir; bozulma ayarı benzetilmez.',
  ],
  check: 'Exar XR2206: f = 1/(R·C), MO genliği 60 mV/kΩ (sinüs) ve 160 mV/kΩ (üçgen), FSK girişi 1 V/2 V eşikli',
  tests: TESTS,
  build(p) {
    for (const pin of ['syma1', 'syma2']) p.r(`r${pin}`, pin, 'gnd', 20e3);
    const terminals = ['amsi', 'sto', 'mo', 'vcc', 'tc1', 'tc2', 'tr1', 'tr2', 'fski', 'bias', 'synco', 'gnd', 'wavea1', 'wavea2'];
    p.f('gen', 'function-generator', terminals, (...pins) => {
      const [am, sto, mo, supply, c1, c2, r1, r2, fsk, bias, sync, gnd, w1, w2] = pins as [number, number, number, number, number, number, number, number, number, number, number, number, number, number];
      const peak = 0.78125;
      const falling = new Toggle({
        rise: (v) => volt(v, c1, c2) - peak,
        fall: (v) => -peak - volt(v, c1, c2),
        seconds: 50e-9,
      });
      return {
        ...toggling([falling]),
        frozenInDc: true,
        currents(f) {
          const rail = Math.max(f.v(supply, gnd), 0);
          const alive = smoothStep(rail - 6, 0.3);
          const first = f.drive(r1, gnd, supply, 3 * alive, 1);
          const second = f.drive(r2, gnd, supply, 3 * alive, 1);
          f.drive(bias, gnd, supply, 3.1 * alive, 1e3);
          f.source(fsk, gnd, Math.min(4, rail), 200e3);
          const select = smoothStep(f.v(fsk, gnd) - 1.5, 0.1);
          const amps = Math.max(select * first + (1 - select) * second, 0);
          const down = f.level(falling.ramp);
          f.flow(c2, c1, amps * (1 - 2 * down));
          // Ortak mod: iki ucun ortalaması besleme ortasında tutulur, kondansatörü yüklemez.
          const common = ((f.v(c1, gnd) + f.v(c2, gnd)) / 2 - rail / 2) / 100;
          f.flow(c1, gnd, common);
          f.flow(c2, gnd, common);
          f.drive(w1, gnd, supply, Math.min(f.v(w2, gnd) + 0.1, rail), 3e3);
          f.source(w2, gnd, Math.min(1, rail), 10);
          const sine = smoothStep(0.03 - f.v(w1, w2), 5e-3);
          const unit = Math.max(-1, Math.min(1, f.v(c1, c2) / peak));
          const shape = sine * 60e-6 * Math.sin((Math.PI / 2) * unit) + (1 - sine) * 160e-6 * unit;
          f.resistor(am, gnd, 100e3);
          const modulation = smoothClamp((rail / 2 - f.v(am, gnd)) / 4, -1, 1, 0.01);
          const current = shape * modulation * alive;
          if (current >= 0) f.flow(supply, mo, current * smoothStep(f.v(supply, mo) - 1, 0.1));
          else f.flow(mo, gnd, -current * smoothStep(f.v(mo, gnd) - 1, 0.1));
          f.resistor(mo, gnd, 10e6);
          f.drive(sto, gnd, supply, Math.min(Math.max(f.v(mo, gnd), 0), rail), 600);
          f.switch(sync, gnd, down, 100);
          f.load(supply, gnd, 12e-3, 4);
        },
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* PT2399                                                               */
/* ------------------------------------------------------------------ */

const DELAY_SAMPLE = 25e-6;

const echoProcessor = part({
  id: 'echo-processor',
  aliases: ['pt2399'],
  tr: 'Sayısal yankı yongası (PT2399)',
  en: 'Digital echo processor (PT2399)',
  category: 'audio',
  pins:
    'vcc:p ref:a agnd=gnd:g dgnd:g? clk_o:a? vco:a? cc1:a? cc0:a? op1_out:a? op1_in:a? op2_in:a? op2_out:a? ' +
    'lpf2_in:a? lpf2_out:a? lpf1_out:a? lpf1_in:a?',
  params: [booleanParam('quantization', 'Gecikmeli işaret 10 bit çözünürlükle nicemlenir.', true)],
  limits: [
    'Delta modülatörünün saat gürültüsü yerine 10 bitlik nicemleme uygulanır; CLK_O durağandır.',
    'OP1/OP2 uçlarındaki dış kondansatörler yüktür, integratör zaman sabitini değiştirmez.',
  ],
  check: 'Princeton PT2399 gecikme tablosu: t_d ≈ 11,46·R6[kΩ] + 29,7 ms (R6 = 27,6 kΩ → 342 ms), REF = V_CC/2',
  tests: TESTS,
  build(p) {
    p.r('refa', 'vcc', 'ref', 3e3);
    p.r('refb', 'ref', 'agnd', 3e3);
    const filter = { gain: 1e4, gbw: 1e6, outputResistance: 100 };
    p.opamp('lpf1', ['ref', 'lpf1_in', 'lpf1_out', 'vcc', 'agnd'], filter);
    p.opamp('lpf2', ['ref', 'lpf2_in', 'lpf2_out', 'vcc', 'agnd'], filter);
    for (const pin of ['cc0', 'cc1', 'clk_o']) p.r(`r${pin}`, pin, 'agnd', 100e3);
    p.r('gnd2', 'dgnd', 'agnd', 1);
    p.f('delay', 'delay-line', ['vcc', 'ref', 'agnd', 'vco', 'op1_out', 'op1_in', 'op2_in', 'op2_out', 'lpf1_out'], (...pins) => {
      const [supply, ref, gnd, vco, out1, in1, in2, out2, input] = pins as [number, number, number, number, number, number, number, number, number];
      const quantize = p.flag('quantization');
      const memory = new Float64Array(65_536);
      let written = 0;
      let delay = 0.1;
      let delayed = 0;
      let previousTime = 0;
      let previousValue = 0;
      const recall = (time: number): number => {
        const position = (time - delay) / DELAY_SAMPLE;
        const index = Math.floor(position);
        if (index < 0 || index + 1 >= written || index < written - memory.length) return 0;
        const from = memory[index % memory.length] as number;
        return from + (position - index) * ((memory[(index + 1) % memory.length] as number) - from);
      };
      return {
        maxTimeStep: () => 2 * DELAY_SAMPLE,
        start() {
          written = 0;
          previousTime = 0;
          previousValue = 0;
          delayed = 0;
        },
        currents(f) {
          const rail = Math.max(f.v(supply, gnd), 0);
          const target = (swing: number): number => Math.min(Math.max(f.v(ref, gnd) + swing, 0), rail);
          f.drive(vco, gnd, supply, Math.min(2.5, rail), 2.7e3);
          f.drive(out1, gnd, supply, target(f.v(input, ref)), 200);
          f.drive(out2, gnd, supply, target(f.settled ? 0 : delayed), 200);
          f.resistor(in1, ref, 10e3);
          f.resistor(in2, ref, 10e3);
          f.load(supply, gnd, 15e-3, 2);
        },
        accept(volts, time) {
          // VCO ucundan çekilen akım gecikmeyi belirler: R6 = V/I.
          const ohms = volt(volts, vco, gnd) / Math.max((2.5 - volt(volts, vco, gnd)) / 2.7e3, 1e-6);
          delay = Math.min(29.7e-3 + 11.46e-6 * ohms, 1);
          const value = volt(volts, input, ref);
          while (written * DELAY_SAMPLE <= time) {
            const share = time > previousTime ? (written * DELAY_SAMPLE - previousTime) / (time - previousTime) : 1;
            const sample = previousValue + Math.max(0, share) * (value - previousValue);
            memory[written % memory.length] = quantize ? Math.round(sample * 204.8) / 204.8 : sample;
            written++;
          }
          previousTime = time;
          previousValue = value;
          delayed = recall(time);
        },
        quantities: () => ({ delay }),
      };
    });
  },
});

export const ANALOG_SPECIAL_MODELS: ComponentSimulationModel[] = [
  shuntReference,
  hallCurrentSensor,
  currentShuntAmplifier,
  analogMultiplier,
  ota,
  otaDual,
  balancedModulator,
  lm311,
  voltageToFrequency,
  ledBarDriver,
  toneDecoder,
  waveformGenerator8038,
  functionGenerator2206,
  echoProcessor,
];
