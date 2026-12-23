import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { c, dc, problems, r, stateOf } from '../helpers/parts.ts';
import { crossings } from '../helpers/waves.ts';

/** Kodlayıcı ve kod çözücünün osilatör dirençleri: veri sayfasındaki çiftin onda biri, on kat hızlı koşar. */
const HT_ENCODER = 100e3;
const HT_DECODER = 5.1e3;
const PT_ENCODER = 470e3;
const PT_DECODER = 82e3;

const loads = (nets: readonly string[]): Record<string, BenchPart> => Object.fromEntries(nets.map((net) => [`RL_${net}`, r(net, '0', 100e3)]));

/** TE: verilen süre boyunca düşük, sonra yüksek. */
const enableFor = (seconds: number): BenchPart => [
  'dc-voltage-source',
  { pos: 'te', neg: '0' },
  { waveform: 'pulse', low: 0, high: 5, delay: seconds, width: 10, period: 20, riseTime: 1e-6, fallTime: 1e-6 },
];

describe('HT12E / HT12D', () => {
  const encoder = (nets: Record<string, string> = {}): BenchPart => [
    'ht12e',
    { vdd: 'vcc', vss: '0', te: '0', osc1: 'e1', osc2: 'e2', dout: 'x', a0: '0', a3: '0', ad8: '0', ad10: '0', ...nets },
  ];
  const decoder = (nets: Record<string, string> = {}): BenchPart => [
    'ht12d',
    { vdd: 'vcc', vss: '0', din: 'x', osc1: 'd1', osc2: 'd2', vt: 'vt', d8: 'q8', d9: 'q9', d10: 'q10', d11: 'q11', a0: '0', a3: '0', ...nets },
  ];
  const oscillators = { RE: r('e1', 'e2', HT_ENCODER), RD: r('d1', 'd2', HT_DECODER) };
  const CLOCK = HT_ENCODER / 3e9;

  it('bitleri veri sayfasındaki darbe süreleriyle gönderir', () => {
    const run = bench({ V1: dc('vcc', 5), U1: encoder(), ...oscillators, RL: r('x', '0', 100e3) }).tran(5e-3);
    expect(problems(run)).toEqual([]);
    const edges = crossings(run, 'x', 2.5);
    // İlk darbe eşzamanlama: 36 saat düşükten sonra bir saat yüksek.
    const first = edges[0];
    expect(first?.time).toBeCloseTo(36 * CLOCK, 4);
    const pulses = edges.filter((edge) => edge.rising).map((edge, index) => ((edges[2 * index + 1]?.time ?? 0) - edge.time) / CLOCK);
    // A0 = 0 (iki saatlik darbe), A1 ve A2 = 1 (bir saat), A3 = 0, A4–A7 = 1, veri 0 1 0 1.
    expect(pulses.slice(0, 13).map((clocks) => Math.round(clocks))).toEqual([1, 2, 1, 1, 2, 1, 1, 1, 1, 2, 1, 2, 1]);
  });

  it('aynı adresteki çözücü üçüncü sözcükte veriyi verir', () => {
    const word = 73 * CLOCK;
    const run = bench({ V1: dc('vcc', 5), U1: encoder(), U2: decoder(), ...oscillators, ...loads(['vt', 'q8', 'q9', 'q10', 'q11']) }).tran(3.6 * word);
    expect(problems(run)).toEqual([]);
    const accepted = crossings(run, 'vt', 2.5)[0]?.time ?? 0;
    expect(accepted / word).toBeGreaterThan(2.98);
    expect(accepted / word).toBeLessThan(3.02);
    expect(['q8', 'q9', 'q10', 'q11'].map((net) => (run.at(`v(${net})`, 3.5 * word) > 2.5 ? 1 : 0))).toEqual([0, 1, 0, 1]);
    expect(stateOf(run, 'U2').address).toBe('01101111');
  });

  it('adresi farklı çözücü sinyali yok sayar', () => {
    const run = bench({ V1: dc('vcc', 5), U1: encoder(), U2: decoder({ a7: '0' }), ...oscillators, ...loads(['vt']) }).tran(3.6 * 73 * CLOCK);
    expect(crossings(run, 'vt', 2.5)).toEqual([]);
    expect(stateOf(run, 'U2').valid).toBe(false);
  });

  it('osilatör dirençleri uyuşmuyorsa çözmez', () => {
    const run = bench({ V1: dc('vcc', 5), U1: encoder(), U2: decoder(), RE: r('e1', 'e2', HT_ENCODER), RD: r('d1', 'd2', 2 * HT_DECODER), ...loads(['vt']) }).tran(3.6 * 73 * CLOCK);
    expect(crossings(run, 'vt', 2.5)).toEqual([]);
  });

  it('TE bırakılınca dört sözcüğü tamamlar, VT sinyal bitince düşer ve veri kalır', () => {
    const word = 73 * CLOCK;
    const run = bench({ V1: dc('vcc', 5), V2: enableFor(0.5 * word), U1: encoder({ te: 'te' }), U2: decoder(), ...oscillators, ...loads(['vt', 'q9', 'q11']) }).tran(6 * word);
    expect(problems(run)).toEqual([]);
    const last = crossings(run, 'x', 2.5).at(-1)?.time ?? 0;
    expect(last / word).toBeGreaterThan(3.9);
    expect(last / word).toBeLessThan(4.02);
    expect(crossings(run, 'vt', 2.5).map((edge) => edge.rising)).toEqual([true, false]);
    expect(run.at('v(q9)', 5.9 * word)).toBeGreaterThan(4);
  });

  it('osilatör direnci takılı değilse göndermez', () => {
    const run = bench({ V1: dc('vcc', 5), U1: encoder({ osc2: 'e1' }), RE: r('e1', '0', 1e6), RL: r('x', '0', 100e3) }).tran(3e-3);
    expect(crossings(run, 'x', 2.5)).toEqual([]);
    expect(stateOf(run, 'U1').oscillatorFrequency).toBe(0);
  });

  it('433 MHz modül çifti üzerinden çalışır', () => {
    const word = 73 * (1e6 / 3e9);
    const run = bench({
      V1: dc('vcc', 5),
      U1: encoder({ dout: 'tx' }),
      T1: ['rf-transmitter-433', { data: 'tx', vcc: 'vcc', gnd: '0' }],
      R1: ['rf-receiver-433', { data: 'x', vcc: 'vcc', gnd: '0' }],
      U2: decoder(),
      RE: r('e1', 'e2', 1e6),
      RD: r('d1', 'd2', 51e3),
      ...loads(['vt', 'q9', 'q10']),
    }).tran(4.2 * word);
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'U2').valid).toBe(true);
    expect(run.at('v(q9)', 4.1 * word)).toBeGreaterThan(4);
    expect(run.at('v(q10)', 4.1 * word)).toBeLessThan(1);
  });
});

describe('PT2262 / PT2272-M4', () => {
  const encoder = (nets: Record<string, string> = {}): BenchPart => [
    'pt2262',
    { vcc: 'vcc', vss: '0', te: '0', osc1: 'e1', osc2: 'e2', dout: 'x', a0: '0', a1: 'vcc', d3: 'vcc', d2: '0', d1: 'vcc', d0: '0', ...nets },
  ];
  const decoder = (nets: Record<string, string> = {}): BenchPart => [
    'pt2272-m4',
    { vcc: 'vcc', vss: '0', din: 'x', osc1: 'd1', osc2: 'd2', vt: 'vt', d3: 'q3', d2: 'q2', d1: 'q1', d0: 'q0', a0: '0', a1: 'vcc', ...nets },
  ];
  const oscillators = { RE: r('e1', 'e2', PT_ENCODER), RD: r('d1', 'd2', PT_DECODER) };
  const ALPHA = PT_ENCODER / 5.36e10;
  const WORD = 512 * ALPHA;

  it('0, 1 ve boştaki bacağı darbe çiftleriyle, eşzamanlamayı 31 birimlik boşlukla gönderir', () => {
    const run = bench({ V1: dc('vcc', 5), U1: encoder(), RE: r('e1', 'e2', PT_ENCODER), RL: r('x', '0', 100e3) }).tran(1.1 * WORD);
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'U1').code).toBe('01FFFFFF1010');
    const edges = crossings(run, 'x', 2.5);
    const high = edges.filter((edge) => edge.rising).map((edge, index) => Math.round(((edges[2 * index + 1]?.time ?? 0) - edge.time) / ALPHA));
    // 0: kısa kısa, 1: uzun uzun, F: kısa uzun; son darbe eşzamanlama.
    expect(high.slice(0, 6)).toEqual([4, 4, 12, 12, 4, 12]);
    expect(high.slice(16, 25)).toEqual([12, 12, 4, 4, 12, 12, 4, 4, 4]);
    const sync = edges[49]?.time ?? 0;
    expect(((edges[50]?.time ?? 0) - sync) / ALPHA).toBeCloseTo(124, 0);
  });

  it('iki sözcük sonra çıkışları verir, yayın bitince anlık çıkışlar sıfırlanır', () => {
    const run = bench({ V1: dc('vcc', 5), V2: enableFor(0.5 * WORD), U1: encoder({ te: 'te' }), U2: decoder(), ...oscillators, ...loads(['vt', 'q0', 'q1', 'q2', 'q3']) }).tran(6.2 * WORD);
    expect(problems(run)).toEqual([]);
    const accepted = crossings(run, 'vt', 2.5);
    expect((accepted[0]?.time ?? 0) / WORD).toBeGreaterThan(1.7);
    expect((accepted[0]?.time ?? 0) / WORD).toBeLessThan(2.05);
    expect(['q3', 'q2', 'q1', 'q0'].map((net) => (run.at(`v(${net})`, 3 * WORD) > 2.5 ? 1 : 0))).toEqual([1, 0, 1, 0]);
    expect(accepted.map((edge) => edge.rising)).toEqual([true, false]);
    expect(run.at('v(q3)', 6.1 * WORD)).toBeLessThan(0.5);
  });

  it('boştaki adres bacağı ile topraklanmış bacak farklı adrestir', () => {
    const run = bench({ V1: dc('vcc', 5), U1: encoder(), U2: decoder({ a5: '0' }), ...oscillators, ...loads(['vt']) }).tran(2.5 * WORD);
    expect(crossings(run, 'vt', 2.5)).toEqual([]);
  });
});

describe('MT8870', () => {
  /** Tuş tonu: iki sinüs seri; anahtar açılınca ton kesilir. */
  const receiver = (low: number, high: number, nets: Record<string, string> = {}): Record<string, BenchPart> => ({
    V1: dc('vcc', 5),
    V2: ['ac-voltage-source', { pos: 'n1', neg: '0' }, { amplitude: 0.3, frequency: low }],
    V3: ['ac-voltage-source', { pos: 'tone', neg: 'n1' }, { amplitude: 0.3, frequency: high }],
    S1: ['push-button', { a: 'tone', b: 'line' }, {}, { pressed: true }],
    RB: r('line', '0', 10e3),
    CIN: c('line', 'n2', 100e-9),
    R1: r('n2', 'inn', 100e3),
    R2: r('inn', 'gs', 100e3),
    X1: ['crystal', { a: 'x1', b: 'x2' }, { frequency: 3.579545e6 }],
    C1: c('vcc', 'st', 100e-9),
    R3: r('st', 'est', 300e3),
    U1: [
      'mt8870',
      { vdd: 'vcc', vss: '0', inp: 'ref', vref: 'ref', inn: 'inn', gs: 'gs', osc1: 'x1', osc2: 'x2', est: 'est', st_gt: 'st', std: 'std', q1: 'q1', q2: 'q2', q3: 'q3', q4: 'q4', inh: '0', pwdn: '0', ...nets },
    ],
    ...loads(['std', 'q1', 'q2', 'q3', 'q4']),
  });

  it('ton çiftini tanır; StD yönlendirme süresi kadar sonra yükselir ve ton kesilince düşer', () => {
    const run = bench(receiver(770, 1336)).tran(75e-3, { events: [{ time: 38e-3, componentId: 'S1', state: { pressed: false } }] });
    expect(problems(run)).toEqual([]);
    const est = crossings(run, 'est', 2.5);
    const std = crossings(run, 'std', 2.5);
    expect(est[0]?.time).toBeGreaterThan(5e-3);
    expect(est[0]?.time).toBeLessThan(15e-3);
    // tGTP = R·C·ln(VDD / (VDD − 0,46·VDD)) = 30 ms · 0,616
    expect((std[0]?.time ?? 0) - (est[0]?.time ?? 0)).toBeCloseTo(18.5e-3, 3);
    expect(['q4', 'q3', 'q2', 'q1'].map((net) => (run.at(`v(${net})`, 35e-3) > 2.5 ? 1 : 0))).toEqual([0, 1, 0, 1]);
    // tGTA = R·C·ln(VDD / 0,46·VDD) = 30 ms · 0,777
    expect((std[1]?.time ?? 0) - (est[1]?.time ?? 0)).toBeCloseTo(23.3e-3, 3);
    expect((est[1]?.time ?? 0) - 38e-3).toBeLessThan(8.5e-3);
    expect(stateOf(run, 'U1').digits).toBe('5');
  });

  it('INH yüksekken A–D tuşlarını yok sayar, tek tonu tuş saymaz', () => {
    const blocked = bench(receiver(697, 1633, { inh: 'vcc' })).tran(20e-3);
    expect(stateOf(blocked, 'U1').tonePresent).toBe(false);
    const allowed = bench(receiver(697, 1633)).tran(20e-3);
    expect(stateOf(allowed, 'U1').tonePresent).toBe(true);
    const single = bench(receiver(770, 770)).tran(20e-3);
    expect(stateOf(single, 'U1').tonePresent).toBe(false);
  });

  it('TOE düşükken veri çıkışlarını bırakır', () => {
    const run = bench({ ...receiver(941, 1209, { toe: '0' }), RP: r('vcc', 'q1', 10e3) }).tran(40e-3);
    expect(stateOf(run, 'U1').digits).toBe('*');
    // q1 yalnızca dirençlerle belirlenir: 10 kΩ yukarı, 100 kΩ aşağı.
    expect(run.at('v(q1)', 39e-3)).toBeCloseTo((5 * 100) / 110, 2);
  });
});
