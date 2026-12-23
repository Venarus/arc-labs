/** Laboratuvar aletleri: dört yuvalı multimetre, dört kanallı osiloskop, iki kanallı üreteç, panel ölçerler. */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { dc, problems, r, stateOf, visualOf } from '../helpers/parts.ts';

const sine = (net: string, frequency: number, amplitude: number, offset = 0): BenchPart => [
  'ac-voltage-source',
  { pos: net, neg: '0' },
  { amplitude, frequency, offset },
];

describe('El tipi multimetre (multimeter-handheld)', () => {
  it('VΩ yuvasından gerilimi okur', () => {
    const run = bench({ V1: dc('in', 9), M1: ['multimeter-handheld', { v: 'in', com: '0' }, { mode: 'dc-voltage' }] }).dc();
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'M1').reading as number).toBeCloseTo(9, 6);
  });

  it('akımı mA yuvasında 1 Ω, A yuvasında 0,1 Ω şöntle ölçer', () => {
    const current = (jack: 'ma' | 'a') => {
      const run = bench({ V1: dc('in', 9), R1: r('in', 'x', 100), M1: ['multimeter-handheld', { [jack]: 'x', com: '0' }, { mode: 'dc-current' }] }).dc();
      expect(problems(run)).toEqual([]);
      return stateOf(run, 'M1').reading as number;
    };
    expect(current('ma')).toBeCloseTo(9 / 101, 5);
    expect(current('a')).toBeCloseTo(9 / 100.1, 5);
  });

  it('mA yuvasının sigorta değeri aşılınca uyarır', () => {
    const run = bench({ V1: dc('in', 9), R1: r('in', 'x', 10), M1: ['multimeter-handheld', { ma: 'x', com: '0' }, { mode: 'dc-current' }] }).dc();
    expect(stateOf(run, 'M1').warning).toBe('over-current');
  });

  it('direnç kademesinde enerjisiz devreyi ölçer', () => {
    const run = bench({ R1: r('x', '0', 4700), M1: ['multimeter-handheld', { v: 'x', com: '0' }, { mode: 'resistance' }] }).dc();
    expect(stateOf(run, 'M1').reading as number).toBeCloseTo(4700, 0);
  });
});

describe('Dört kanallı osiloskop (oscilloscope-4-channel)', () => {
  const run = bench({
    V1: sine('a', 1000, 1),
    V2: sine('b', 2000, 2, 1),
    V3: sine('c', 4000, 0.5),
    V4: dc('d', 3.3),
    S1: ['oscilloscope-4-channel', { ch1: 'a', ch2: 'b', ch3: 'c', ch4: 'd' }, { timeDiv: 5e-4, triggerSource: 1 }],
  }).tran(45e-3);
  const state = stateOf(run, 'S1') as Record<string, number>;

  it('her kanalın tepe-tepe değerini ve frekansını ölçer', () => {
    expect(problems(run)).toEqual([]);
    expect(state.vpp1).toBeCloseTo(2, 1);
    expect(state.vpp2).toBeCloseTo(4, 1);
    expect(state.vpp3).toBeCloseTo(1, 1);
    expect(state.freq1).toBeCloseTo(1000, -1);
    expect(state.freq2).toBeCloseTo(2000, -1);
    expect(state.freq3).toBeCloseTo(4000, -2);
  });

  it('etkin değer ve ortalama doğrudur', () => {
    expect(state.vrms1).toBeCloseTo(Math.SQRT1_2, 1);
    expect(state.vmean2).toBeCloseTo(1, 1);
    expect(state.vmean4).toBeCloseTo(3.3, 2);
  });

  it('dört izi de ekrana hazırlar', () => {
    for (const channel of [1, 2, 3, 4]) expect(String(state[`trace${channel}`])).toMatch(/^[0-9a-f]{240}$/);
  });

  it('3. kanaldan tetiklenince bütün izler aynı süpürmeye hizalanır', () => {
    const other = bench({
      V1: sine('a', 1000, 1),
      V3: sine('c', 1000, 1),
      S1: ['oscilloscope-4-channel', { ch1: 'a', ch3: 'c' }, { timeDiv: 5e-4, triggerSource: 3 }],
    }).tran(12e-3);
    const traces = stateOf(other, 'S1');
    expect(traces.trace1).toBe(traces.trace3);
  });
});

describe('İki kanallı üreteç (function-generator-2-channel)', () => {
  const run = bench({
    G1: [
      'function-generator-2-channel',
      { ch1: 'a', ch2: 'b' },
      { waveform1: 'sine', frequency1: 1000, amplitude1: 2, offset1: 0, waveform2: 'square', frequency2: 2000, amplitude2: 1, offset2: 1, dutyCycle2: 0.25 },
    ],
    RA: r('a', '0', 1e6),
    RB: r('b', '0', 50),
    S1: ['oscilloscope-4-channel', { ch1: 'a', ch2: 'b' }, { timeDiv: 5e-4 }],
  }).tran(45e-3);
  const state = stateOf(run, 'S1') as Record<string, number>;

  it('kanallar birbirinden bağımsızdır', () => {
    expect(problems(run)).toEqual([]);
    expect(state.vpp1).toBeCloseTo(4, 1);
    expect(state.freq1).toBeCloseTo(1000, -1);
    expect(state.freq2).toBeCloseTo(2000, -1);
  });

  it('50 Ω yükte gerilim yarıya iner ve görev oranı korunur', () => {
    expect(state.vpp2).toBeCloseTo(1, 1);
    // 0 V / 2 V, %25 → yüksüz ortalama 0,5 V; yükte yarısı.
    expect(state.vmean2).toBeCloseTo(0.25, 1);
  });

  it('kapatılan kanal çıkış vermez', () => {
    const off = bench({ G1: ['function-generator-2-channel', { ch1: 'a' }, { output1: false, amplitude1: 5 }], R1: r('a', '0', 1000) }).tran(2e-3);
    expect(Math.max(...Array.from(off.wave('v(a)')).map(Math.abs))).toBeLessThan(1e-6);
  });
});

describe('İbreli panel ölçer (panel-meter)', () => {
  it('voltmetre tam skalada 1 mA çeker, ibre orantılı sapar', () => {
    const run = bench({ V1: dc('in', 12), M1: ['panel-meter', { p: 'in', n: '0' }, { quantity: 'voltage', fullScale: 30 }] }).dc();
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'M1').needle as number).toBeCloseTo(0.4, 6);
    expect(stateOf(run, 'M1').reading as number).toBeCloseTo(12, 5);
    expect(Math.abs(run.i('M1', 'p'))).toBeCloseTo(12 / 30e3, 7);
  });

  it('ampermetre tam skalada 75 mV düşürür', () => {
    const run = bench({ V1: dc('in', 10), R1: r('in', 'x', 4), M1: ['panel-meter', { p: 'x', n: '0' }, { quantity: 'current', fullScale: 5 }] }).dc();
    const amps = 10 / (4 + 0.075 / 5);
    expect(stateOf(run, 'M1').reading as number).toBeCloseTo(amps, 4);
    expect(run.v('x')).toBeCloseTo(amps * 0.015, 5);
  });

  it('ters bağlantıda ibre sola dayanır', () => {
    const run = bench({ V1: dc('in', 12), M1: ['panel-meter', { p: '0', n: 'in' }, { fullScale: 30 }] }).dc();
    expect(stateOf(run, 'M1').needle).toBe(-0.05);
  });

  it('ibre yeni değere gecikmeyle oturur', () => {
    const run = bench({
      V1: ['dc-voltage-source', { pos: 'in', neg: '0' }, { waveform: 'pulse', low: 0, high: 15, delay: 1e-3, width: 10, period: 20, riseTime: 1e-6, fallTime: 1e-6 }],
      M1: ['panel-meter', { p: 'in', n: '0' }, { fullScale: 30, settling: 0.1 }],
    }).tran(0.101);
    expect(stateOf(run, 'M1').needle as number).toBeCloseTo(0.5 * (1 - Math.exp(-1)), 2);
  });
});

describe('Dijital panel voltmetre (panel-voltmeter)', () => {
  const shown = (volts: number, supply = 12) => {
    const run = bench({ V1: dc('vcc', supply), V2: dc('in', volts), M1: ['panel-voltmeter', { vcc: 'vcc', gnd: '0', in: 'in' }] }).dc();
    return { text: stateOf(run, 'M1').displayText, segments: visualOf(run, 'M1').segments as Record<string, number> };
  };

  it('ondalık basamağı büyüklüğe göre seçer', () => {
    expect(shown(3.3).text).toBe('3.30');
    expect(shown(12.34).text).toBe('12.3');
    expect(shown(99.99).text).toBe('100');
  });

  it('aralık aşılınca çizgi, besleme yetmeyince boş ekran gösterir', () => {
    expect(shown(150).text).toBe('---');
    expect(shown(5, 3).text).toBe('');
  });

  it('rakamların parçalarını yakar', () => {
    // "3.30": 1. hane 3 + nokta, 3. hane 0 (g sönük).
    const { segments } = shown(3.3);
    expect(segments).toMatchObject({ '1a': 1, '1g': 1, '1dp': 1, '3f': 1 });
    expect(segments['3g']).toBeUndefined();
  });
});

describe('Mantık çözümleyici (logic-analyzer)', () => {
  const run = bench({
    V1: dc('vcc', 5),
    C1: ['clock-source', { out: 'clk', vcc: 'vcc', gnd: '0' }, { frequency: 10e3 }],
    C2: ['clock-source', { out: 'slow', vcc: 'vcc', gnd: '0' }, { frequency: 2.5e3 }],
    L1: ['logic-analyzer', { ch1: 'clk', ch2: 'slow', ch3: 'vcc', ch4: '0', gnd: '0' }, { timeDiv: 1e-4 }],
  }).tran(5e-3);
  const state = stateOf(run, 'L1') as Record<string, number | string>;

  it('kanalların frekansını ve geçiş sayısını verir', () => {
    expect(problems(run)).toEqual([]);
    expect(state.frequency1).toBeCloseTo(10e3, -2);
    expect(state.frequency2).toBeCloseTo(2.5e3, -2);
    expect(state.edges1).toBeGreaterThanOrEqual(98);
    expect(state.frequency3).toBe(0);
  });

  it('bağlı kanalların seviyesini, bağlı olmayanları çizgiyle yazar', () => {
    expect(String(state.levels).slice(2)).toBe('10----');
  });

  it('izleri ekrana çizer: sabit kanallar tek yatay çizgidir', () => {
    const { data, width, height } = visualOf(run, 'L1').screen as { data: string; width: number; height: number };
    const bytes = Buffer.from(data, 'base64');
    const rowBits = (y: number) => Array.from(bytes.subarray((y * width) / 8, ((y + 1) * width) / 8)).reduce((sum, byte) => sum + byte.toString(2).replaceAll('0', '').length, 0);
    expect([width, height]).toEqual([240, 80]);
    expect(rowBits(21)).toBe(width); // CH3 = 1: satırın üst çizgisi
    expect(rowBits(28)).toBe(0);
    expect(rowBits(38)).toBe(width); // CH4 = 0: satırın alt çizgisi
    // CH1: 1 ms'lik ekranda 10 dönem → 20 düşey kenar (uçlardaki kenar görünmeyebilir).
    const verticals = Array.from({ length: width }, (_, x) => {
      const lit = (y: number) => ((bytes[(y * width) / 8 + (x >> 3)] as number) >> (7 - (x & 7))) & 1;
      return lit(3) === 1 && lit(5) === 1;
    }).filter(Boolean).length;
    expect(verticals).toBeGreaterThanOrEqual(18);
    expect(verticals).toBeLessThanOrEqual(21);
  });
});

describe('USB programlayıcı (usb-programmer)', () => {
  it('5 V ve 3,3 V uçlarını besler, akımı sınırlar', () => {
    const run = bench({ U1: ['usb-programmer', { v5: 'v5', v3: 'v3', gnd: '0' }], R1: r('v5', '0', 100), R2: r('v3', '0', 1) }).dc();
    expect(run.v('v5')).toBeCloseTo(5, 1);
    expect(run.v('v3')).toBeCloseTo(0.2, 1);
  });

  it('USB çıkarılınca gerilim vermez', () => {
    const run = bench({ U1: ['usb-programmer', { v5: 'v5', gnd: '0' }, { plugged: false }], R1: r('v5', '0', 100) }).dc();
    expect(Math.abs(run.v('v5'))).toBeLessThan(1e-6);
  });
});
