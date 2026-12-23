/**
 * Uzaktan kumanda kodlayıcı ve kod çözücüleri (HT12E / HT12D, PT2262 / PT2272-M4) ile telefon tonu
 * çözücüsü MT8870.
 *
 * Kodlar bacaktan gerçek darbeler olarak çıkar ve bacaktaki darbelerden çözülür: araya bir tel, bir
 * 433 MHz modül çifti ya da bir mikrodenetleyici konabilir. Hız, OSC bacakları arasındaki dirençten gelir.
 */

import type { ComponentSimulationModel } from '../types.ts';
import type { ChipIo } from '../../digital/chipDevice.ts';
import { numberParam } from './helpers.ts';
import { chip } from './part.ts';
import type { PartBuilder } from './part.ts';
import { volt } from './switching.ts';

const TESTS = ['tests/models/remote-codecs.test.ts'];

/** Bağlı olmayan bacağın yerine parça içinde bir düğüm açılır. */
const at = (p: PartBuilder, pin: string): string => (p.connected(pin) ? pin : `#${pin}`);

/* ------------------------------------------------------------------ */
/* Ortak: osilatör direnci, adres bacakları                              */
/* ------------------------------------------------------------------ */

interface Oscillator {
  /** OSC bacakları arasında görülen direnç; bağlantı yoksa sonsuz. */
  ohms: number;
}

const PROBE_OHMS = 100e3;

/** Osilatör direncini küçük bir akımla ölçer (OSC1'e 1 V, OSC2'ye 0 V, ikisi de 100 kΩ üzerinden). */
function oscillatorResistor(p: PartBuilder): Oscillator {
  const seen: Oscillator = { ohms: Infinity };
  if (!p.connected('osc1') || !p.connected('osc2')) return seen;
  p.f('osc', 'oscillator-resistor', ['osc1', 'osc2', 'vss'], (first, second, ground) => ({
    currents(f) {
      f.source(first, ground, 1, PROBE_OHMS);
      f.source(second, ground, 0, PROBE_OHMS);
    },
    update(volts) {
      const drop = volt(volts, first, second);
      seen.ohms = drop > 0.9995 || drop < 0 ? Infinity : (2 * PROBE_OHMS * drop) / (1 - drop);
      return false;
    },
  }));
  return seen;
}

/** Osilatör frekansı; direnç yoksa ya da saçma bir değerse 0 (osilatör durur). */
const frequencyOf = (constant: number, oscillator: Oscillator): number =>
  oscillator.ohms > 1e3 && oscillator.ohms < 50e6 ? constant / oscillator.ohms : 0;

const constantParam = (value: number, text: string) =>
  numberParam('oscillatorConstant', '', text, { default: value, min: 0, exclusiveMin: true });

/** Bir hattı verilen düzey ve sürelerden oluşan bir sıraya göre sürer. */
type Segment = readonly [level: 0 | 1, clocks: number];

/** Kodlayıcıların gönderme düzeni: TE düşükken en az dört sözcük, sonra sözcük grubu bitince durur. */
function transmitter(io: ChipIo, options: { enable: string; frequency: () => number; words: number; word: (index: number) => Segment | undefined }) {
  const timer = io.timer();
  const start = io.timer();
  let sending = false;
  let segment = 0;
  let words = 0;
  let level: 0 | 1 = 0;
  let period = 0;
  const play = (first: boolean): void => {
    let next = options.word(segment);
    if (next === undefined) {
      segment = 0;
      words += 1;
      if (words % options.words === 0 && !io.low(options.enable)) {
        sending = false;
        level = 0;
        return;
      }
      next = options.word(0) as Segment;
    }
    segment += 1;
    level = next[0];
    if (first) timer.start(next[1] * period);
    else timer.again(next[1] * period);
  };
  return {
    reset(): void {
      sending = false;
      level = 0;
      words = 0;
      // Osilatör direnci ilk analog çözümden sonra bilinir.
      start.start(10e-6);
    },
    step(): 0 | 1 {
      if (sending) {
        if (timer.due()) play(false);
      } else if (io.low(options.enable) && !(start.active && !start.due())) {
        const frequency = options.frequency();
        if (frequency > 0) {
          period = 1 / frequency;
          sending = true;
          segment = 0;
          words = 0;
          play(true);
        }
      }
      return level;
    },
    describe: () => ({ sending, words }),
  };
}

/* ------------------------------------------------------------------ */
/* HT12E / HT12D                                                         */
/* ------------------------------------------------------------------ */

const ADDRESS = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
const HT_ENCODED = [...ADDRESS, 'ad8', 'ad9', 'ad10', 'ad11'];
const HT_DATA = ['d8', 'd9', 'd10', 'd11'];

/** Boştaki adres bacağı 1 okunur (iç çekme direnci). */
const strapBits = (io: ChipIo, pins: readonly string[]): string => pins.map((pin) => (io.low(pin) ? '0' : '1')).join('');

const ht12e = chip<Oscillator>({
  id: 'ht12e',
  tr: 'Uzaktan kumanda kodlayıcı (HT12E)',
  en: 'Remote control encoder (HT12E)',
  category: 'logic',
  pins: 'a0..7:i+ vss:g ad8..11:i+ te=nte:i+ osc2:a osc1:a dout:o vdd:p',
  supply: [2.4, 5, 100e-6],
  logic: { pull: 100e3 },
  params: [constantParam(3e9, 'Osilatör frekansı × direnç (Hz·Ω): 1 MΩ ile yaklaşık 3 kHz.')],
  limits: [
    'Osilatör frekansı 3·10⁹/R alınır; besleme gerilimiyle küçük kayması modellenmez.',
    'Osilatörün dalga biçimi OSC bacaklarında görünmez.',
  ],
  check:
    'Holtek HT12E: sözcük = 12 bitlik düşük pilot + 1/3 bit eşzamanlama + 12 bit; bit 3 osilatör periyodu (0 = 1 düşük 2 yüksek, 1 = 2 düşük 1 yüksek); en az 4 sözcük',
  tests: TESTS,
  build: oscillatorResistor,
  program(io, oscillator) {
    const sender = transmitter(io, {
      enable: 'te',
      words: 4,
      frequency: () => frequencyOf(io.number('oscillatorConstant'), oscillator),
      word(index) {
        if (index === 0) return [0, 36];
        if (index === 1) return [1, 1];
        const pin = HT_ENCODED[(index - 2) >> 1];
        if (pin === undefined) return undefined;
        const one = !io.low(pin);
        return index % 2 === 0 ? [0, one ? 2 : 1] : [1, one ? 1 : 2];
      },
    });
    return {
      reset: sender.reset,
      step() {
        io.set('dout', sender.step());
      },
      describe: () => ({
        ...sender.describe(),
        code: strapBits(io, HT_ENCODED),
        oscillatorFrequency: Math.round(frequencyOf(io.number('oscillatorConstant'), oscillator)),
      }),
    };
  },
});

const ht12d = chip<Oscillator>({
  id: 'ht12d',
  tr: 'Uzaktan kumanda kod çözücü (HT12D)',
  en: 'Remote control decoder (HT12D)',
  category: 'logic',
  pins: 'a0..7:i+ vss:g d8..11:o din:i osc2:a osc1:a vt:o vdd:p',
  supply: [2.4, 5, 200e-6],
  logic: { pull: 100e3 },
  params: [constantParam(7.65e9, 'Osilatör frekansı × direnç (Hz·Ω): 51 kΩ ile yaklaşık 150 kHz.')],
  limits: [
    'Kodlayıcının osilatörü bu entegreninkinin ellide birinden ±%40’tan fazla ayrılırsa sözcükler çözülmez; gerçek tolerans veri sayfasında verilmez.',
    'Osilatörün dalga biçimi OSC bacaklarında görünmez.',
  ],
  check: 'Holtek HT12D: adresi tutan art arda 3 sözcükten sonra veri çıkışları güncellenir ve VT yükselir; fOSCD ≈ 50·fOSCE',
  tests: TESTS,
  build: oscillatorResistor,
  program(io, oscillator) {
    const silence = io.timer();
    let bits = '';
    let expectSync = false;
    let collecting = false;
    let matches = 0;
    let previous = '';
    let data = 0;
    let valid = false;
    let roseAt = 0;
    let fellAt = 0;
    let high = 0;
    let low = 0;
    let wasHigh = false;
    const drop = (): void => {
      matches = 0;
      previous = '';
      valid = false;
    };
    const frequency = (): number => frequencyOf(io.number('oscillatorConstant'), oscillator);
    return {
      reset() {
        drop();
        bits = '';
        data = 0;
        expectSync = false;
        collecting = false;
        wasHigh = false;
        fellAt = io.timePs;
      },
      step() {
        const level = io.high('din');
        const clock = frequency();
        // Kodlayıcının bir osilatör periyodu, bu entegrenin saatinden beklenen değerle.
        const tick = clock > 0 ? (50 / clock) * 1e12 : 0;
        if (silence.due()) drop();
        if (level !== wasHigh && tick > 0) {
          if (level) {
            roseAt = io.timePs;
            low = roseAt - fellAt;
            if (low > 18 * tick) {
              expectSync = true;
              collecting = false;
            }
          } else {
            fellAt = io.timePs;
            high = fellAt - roseAt;
            silence.start(90 * tick * 1e-12);
            if (expectSync) {
              expectSync = false;
              collecting = true;
              bits = '';
            } else if (collecting) {
              const cell = (low + high) / (3 * tick);
              if (cell < 0.6 || cell > 1.4) {
                collecting = false;
                drop();
              } else {
                bits += high > low ? '0' : '1';
                if (bits.length === 12) {
                  collecting = false;
                  if (bits.slice(0, 8) === strapBits(io, ADDRESS)) {
                    matches = bits === previous ? matches + 1 : 1;
                    previous = bits;
                    if (matches >= 3) {
                      valid = true;
                      data = HT_DATA.reduce((sum, _pin, index) => sum + (bits[8 + index] === '1' ? 1 << index : 0), 0);
                    }
                  } else drop();
                }
              }
            }
          }
        }
        wasHigh = level;
        io.setNum(HT_DATA, data);
        io.set('vt', valid);
      },
      describe: () => ({ address: strapBits(io, ADDRESS), received: previous, valid, data, oscillatorFrequency: Math.round(frequency()) }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* PT2262 / PT2272-M4                                                    */
/* ------------------------------------------------------------------ */

/** Üç durumlu bacak: 0, 1 ya da boşta (F). */
type Trit = '0' | '1' | 'F';

/** Boştaki bacağı beslemenin ortasına çeken bölücü; sürülen bacağı etkilemeyecek kadar yüksek dirençli. */
function floatingInputs(p: PartBuilder, pins: readonly string[]): void {
  for (const pin of pins) {
    if (!p.connected(pin)) continue;
    p.r(`${pin}_up`, 'vcc', pin, 10e6);
    p.r(`${pin}_down`, pin, 'vss', 10e6);
  }
}

function tritReader(io: ChipIo, pins: readonly string[]): (index: number) => Trit {
  const senses = pins.map((pin) => io.sense(pin));
  return (index) => {
    const share = (senses[index]?.() ?? NaN) / io.supply();
    return share < 0.3 ? '0' : share > 0.7 ? '1' : 'F';
  };
}

/** Bir kod hanesinin dört parçası: kısa darbe 4α yüksek 12α düşük, uzun darbe 12α yüksek 4α düşük. */
const SHORT: readonly Segment[] = [
  [1, 4],
  [0, 12],
];
const LONG: readonly Segment[] = [
  [1, 12],
  [0, 4],
];
const TRIT_PULSES: Readonly<Record<Trit, readonly Segment[]>> = {
  '0': [...SHORT, ...SHORT],
  '1': [...LONG, ...LONG],
  F: [...SHORT, ...LONG],
};
const PT_PINS = [...ADDRESS, 'a8', 'a9', 'a10', 'a11'];
const PT_CONSTANT = 5.36e10;

const pt2262 = chip<Oscillator>({
  id: 'pt2262',
  aliases: ['sc2262'],
  tr: 'Uzaktan kumanda kodlayıcı (PT2262)',
  en: 'Remote control encoder (PT2262)',
  category: 'logic',
  pins:
    'a0..7:a vss:g a8=a8_d3|d3:a a9=a9_d2|d2:a a10=a10_d1|d1:a a11=a11_d0|d0:a te=nte:i+ osc1:a osc2:a dout:o vcc=vdd:p',
  supply: [4, 5, 300e-6],
  logic: { pull: 100e3 },
  params: [constantParam(PT_CONSTANT, '1/α × direnç (Hz·Ω): 4,7 MΩ ile α ≈ 88 µs.')],
  limits: [
    'Darbe birimi α = R/5,36·10¹⁰ s alınır (4,7 MΩ ile 88 µs, yani 350 µs’lik kısa darbe); besleme gerilimiyle kayması modellenmez.',
    'Osilatörün dalga biçimi OSC bacaklarında görünmez.',
  ],
  check: 'Princeton PT2262: 0 = kısa kısa, 1 = uzun uzun, boşta = kısa uzun; eşzamanlama 4α yüksek 124α düşük; TE düşükken 4 sözcük',
  tests: TESTS,
  build(p) {
    floatingInputs(p, PT_PINS);
    return oscillatorResistor(p);
  },
  program(io, oscillator) {
    const trit = tritReader(io, PT_PINS);
    const frequency = (): number => frequencyOf(io.number('oscillatorConstant'), oscillator);
    const sender = transmitter(io, {
      enable: 'te',
      words: 4,
      frequency,
      word(index) {
        if (index < 48) return TRIT_PULSES[trit(index >> 2)][index % 4];
        return index === 48 ? [1, 4] : index === 49 ? [0, 124] : undefined;
      },
    });
    return {
      reset: sender.reset,
      step() {
        io.set('dout', sender.step());
      },
      describe: () => ({ ...sender.describe(), code: PT_PINS.map((_pin, index) => trit(index)).join(''), oscillatorFrequency: Math.round(frequency()) }),
    };
  },
});

const pt2272 = chip<Oscillator>({
  id: 'pt2272-m4',
  aliases: ['pt2272', 'sc2272', 'sc2272-m4'],
  tr: 'Uzaktan kumanda kod çözücü, anlık çıkışlı (PT2272-M4)',
  en: 'Remote control decoder, momentary outputs (PT2272-M4)',
  category: 'logic',
  pins: 'a0..7:a vss:g d3:o d2:o d1:o d0:o din:i osc1:a osc2:a vt:o vcc=vdd:p',
  supply: [4, 5, 300e-6],
  params: [constantParam(PT_CONSTANT, '1/α × direnç (Hz·Ω): kod çözücüde 820 kΩ, 4,7 MΩ’luk kodlayıcıyla çalışır.')],
  limits: [
    'Kod çözücünün osilatörü kodlayıcınınkinin 2,5 – 8 katı arasında değilse sözcükler çözülmez (veri sayfasının koşulu).',
    'Veri hanesinde boşta (F) 0 sayılır.',
    'Osilatörün dalga biçimi OSC bacaklarında görünmez.',
  ],
  check: 'Princeton PT2272: adresi tutan art arda 2 sözcükten sonra VT ve veri çıkışları; M4: sinyal kesilince çıkışlar sıfırlanır',
  tests: TESTS,
  build(p) {
    floatingInputs(p, ADDRESS);
    return oscillatorResistor(p);
  },
  program(io, oscillator) {
    const trit = tritReader(io, ADDRESS);
    const gap = io.timer();
    const hold = io.timer();
    let cells = '';
    let clean = false;
    let previous = '';
    let matches = 0;
    let data = 0;
    let roseAt = 0;
    let fellAt = 0;
    let high = 0;
    let wasHigh = false;
    const frequency = (): number => frequencyOf(io.number('oscillatorConstant'), oscillator);
    const clear = (): void => {
      matches = 0;
      previous = '';
      data = 0;
    };
    /** Eşzamanlama boşluğu görüldü: toplanan 24 darbe bir sözcüktür. */
    const word = (alpha: number): void => {
      let code = '';
      for (let k = 0; k < cells.length; k += 2) {
        const pair = cells.slice(k, k + 2);
        code += pair === 'SS' ? '0' : pair === 'LL' ? '1' : pair === 'SL' ? 'F' : '?';
      }
      const address = ADDRESS.map((_pin, index) => trit(index)).join('');
      if (clean && code.length === 12 && !code.includes('?')) {
        if (code.slice(0, 8) === address) {
          matches = code === previous ? matches + 1 : 1;
          previous = code;
          if (matches >= 2) data = [...code.slice(8)].reduce((sum, bit) => sum * 2 + (bit === '1' ? 1 : 0), 0);
          hold.start(1.5 * 512 * alpha * 1e-12);
        } else clear();
      }
      cells = '';
      clean = true;
    };
    return {
      reset() {
        clear();
        cells = '';
        // Yarım yakalanan ilk sözcük zaten 24 darbeye ulaşmadığı için elenir.
        clean = true;
        wasHigh = false;
        fellAt = io.timePs;
      },
      step() {
        const level = io.high('din');
        if (hold.due()) clear();
        if (gap.due()) word(high / 4);
        if (level !== wasHigh) {
          if (level) {
            roseAt = io.timePs;
            const low = roseAt - fellAt;
            if (gap.active) {
              gap.stop();
              const alpha = (high + low) / 16;
              const ratio = alpha * 1e-12 * frequency();
              if (ratio < 2.5 || ratio > 8) clean = false;
              cells += high > low ? 'L' : 'S';
              if (cells.length > 24) {
                cells = '';
                clean = false;
              }
            }
          } else {
            fellAt = io.timePs;
            high = fellAt - roseAt;
            gap.start(10 * high * 1e-12);
          }
        }
        wasHigh = level;
        io.setNum(['d0', 'd1', 'd2', 'd3'], data);
        io.set('vt', matches >= 2);
      },
      describe: () => ({
        address: ADDRESS.map((_pin, index) => trit(index)).join(''),
        received: previous,
        valid: matches >= 2,
        data,
        oscillatorFrequency: Math.round(frequency()),
      }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* MT8870                                                                */
/* ------------------------------------------------------------------ */

const LOW_TONES = [697, 770, 852, 941] as const;
const HIGH_TONES = [1209, 1336, 1477, 1633] as const;
/** Tuş takımının satır ve sütun düzeni. */
const DTMF_KEYS = ['123A', '456B', '789C', '*0#D'] as const;
/** Q4…Q1 kodunun gösterdiği tuş: D = 0, 1–9, 0 = 10, * = 11, # = 12, A–C. */
const DTMF_CODES = 'D1234567890*#ABC';

const SAMPLE_RATE = 8000;
const WINDOW = 104;
/** Karar aralığı ve sesin kesildiğini anlamak için bakılan son bölüm (örnek). */
const DECISION = 8;
const RECENT = 24;
/** Algılanan en düşük ton genliği: −29 dBm = 27,5 mV etkin. */
const LEAST_AMPLITUDE = 27.5e-3 * Math.SQRT2;

function amplitudeOf(samples: Float64Array, head: number, mean: number, frequency: number): number {
  const omega = (2 * Math.PI * frequency) / SAMPLE_RATE;
  const coefficient = 2 * Math.cos(omega);
  let previous = 0;
  let before = 0;
  for (let k = 0; k < WINDOW; k += 1) {
    const value = (samples[(head + k) % WINDOW] as number) - mean + coefficient * previous - before;
    before = previous;
    previous = value;
  }
  const power = previous * previous + before * before - coefficient * previous * before;
  return (2 * Math.sqrt(Math.max(0, power))) / WINDOW;
}

/** Gruptaki en güçlü ton; diğerleri ona yakınsa -1. */
function strongest(amplitudes: readonly number[]): number {
  let best = 0;
  amplitudes.forEach((value, index) => {
    if (value > (amplitudes[best] as number)) best = index;
  });
  const top = amplitudes[best] as number;
  if (top < LEAST_AMPLITUDE) return -1;
  return amplitudes.every((value, index) => index === best || value < 0.5 * top) ? best : -1;
}

const mt8870 = chip({
  id: 'mt8870',
  aliases: ['mt8870d', 'cm8870', 'ht9170'],
  tr: 'Telefon tuş tonu çözücü (DTMF, MT8870)',
  en: 'DTMF tone receiver (MT8870)',
  category: 'logic',
  pins:
    'inp:a inn:a gs:a vref:a inh:i- pwdn:i- osc1:a osc2:a vss:g toe:i+ q1:z q2:z q3:z q4:z std:o est:o st_gt:a vdd:p',
  supply: [4.75, 5, 3e-3],
  logic: { pull: 100e3 },
  limits: [
    '3,579545 MHz kristalin iki OSC bacağına bağlı olması aranır; salınımı çözülmez.',
    'Frekans sapması için veri sayfasının kabul (±%1,5) ve ret (±%3,5) sınırları ayrıca denetlenmez: en yakın ton seçilir.',
    'Sinyal 8 kHz ile örneklenir; 125 µs’den kısa ayrıntılar görülmez.',
  ],
  check: 'Zarlink MT8870D: ton çifti → Q4…Q1; ESt → R·C yönlendirmesi → StD; eşik 0,46·VDD; GT kapasitörü üç durumlu sürer',
  tests: TESTS,
  build(p) {
    p.opamp('amp', [at(p, 'inp'), at(p, 'inn'), at(p, 'gs'), 'vdd', 'vss'], {
      gain: 3000,
      gbw: 1e6,
      outputResistance: 100,
      dropHigh: 0.2,
      dropLow: 0.2,
      quiescentCurrent: 0,
    });
    p.f('half', 'half-supply', [at(p, 'vref'), 'vdd', 'vss'], (out, supply, ground) => ({
      currents(f) {
        f.source(out, ground, f.v(supply, ground) / 2, 1000);
      },
    }));
    // Osilatörün geri besleme direnci: kristalin uçlarına doğru akım yolu verir.
    if (p.connected('osc1') && p.connected('osc2')) {
      p.r('feedback', 'osc1', 'osc2', 1e6);
      p.r('bias', 'osc2', 'vss', 1e6);
    }
    return undefined;
  },
  program(io) {
    const input = io.sense('gs');
    const steering = io.sense('st_gt');
    const guard = io.source('st_gt', { transition: 1e-6 });
    const clock = io.timer();
    const samples = new Float64Array(WINDOW);
    let head = 0;
    let count = 0;
    let code = -1;
    let present = false;
    let registered = false;
    let output = 0;
    let digits = '';

    /** Penceredeki ton çiftinin kodu; yoksa -1. */
    const detect = (): number => {
      let mean = 0;
      for (const value of samples) mean += value / WINDOW;
      let energy = 0;
      let recent = 0;
      for (let k = 0; k < WINDOW; k += 1) {
        const value = (samples[(head + k) % WINDOW] as number) - mean;
        energy += value * value;
        if (k >= WINDOW - RECENT) recent += value * value;
      }
      if (energy / WINDOW < LEAST_AMPLITUDE ** 2 || recent / RECENT < (0.15 * energy) / WINDOW) return -1;
      const low = LOW_TONES.map((tone) => amplitudeOf(samples, head, mean, tone));
      const high = HIGH_TONES.map((tone) => amplitudeOf(samples, head, mean, tone));
      const row = strongest(low);
      const column = strongest(high);
      if (row < 0 || column < 0 || (column === 3 && io.high('inh'))) return -1;
      const first = low[row] as number;
      const second = high[column] as number;
      const twist = first / second;
      if (twist < 0.4 || twist > 2.5 || ((first * first + second * second) / 2) * WINDOW < 0.7 * energy) return -1;
      return DTMF_CODES.indexOf(DTMF_KEYS[row]?.[column] ?? '');
    };

    return {
      reset() {
        samples.fill(0);
        head = 0;
        count = 0;
        code = -1;
        present = false;
        registered = false;
        output = 0;
        clock.start(1 / SAMPLE_RATE);
      },
      step() {
        const asleep = io.high('pwdn') || !io.connected('osc1') || !io.connected('osc2');
        if (clock.due()) {
          clock.again(1 / SAMPLE_RATE);
          const value = asleep ? 0 : input();
          samples[head] = Number.isFinite(value) ? value : 0;
          head = (head + 1) % WINDOW;
          count += 1;
          if (count % DECISION === 0) {
            const found = asleep || count < WINDOW ? -1 : detect();
            present = found >= 0;
            if (present) code = found;
          }
          const over = steering() > 0.46 * io.supply();
          if (present && !registered && over) {
            registered = true;
            output = code;
            digits = (digits + (DTMF_CODES[code] ?? '')).slice(-32);
          } else if (!present && registered && !over) registered = false;
        }
        // GT: yönlendirme sürerken kondansatörü bırakır, karar verilince ucu besleme ya da toprağa çeker.
        if (present === registered) guard.set(registered ? io.supply() : 0, 1000);
        else guard.set(null);
        const names = ['q1', 'q2', 'q3', 'q4'];
        if (io.low('toe')) io.release(names);
        else io.setNum(names, output);
        io.set('est', present);
        io.set('std', registered);
      },
      describe: () => ({ tonePresent: present, valid: registered, digit: digits.slice(-1), digits }),
    };
  },
});

export const REMOTE_CODEC_MODELS: ComponentSimulationModel[] = [ht12e, ht12d, pt2262, pt2272, mt8870];
