/** Kapı sürücüleri: gecikme, ölü zaman, bootstrap beslemesi, düşük gerilim kilidi. */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { c, dc, problems, r, stateOf } from '../helpers/parts.ts';
import { crossings, frequency, next } from '../helpers/waves.ts';

const pulse = (net: string, width: number, period: number, delay: number, high = 5): BenchPart => [
  'dc-voltage-source',
  { pos: net, neg: '0' },
  { waveform: 'pulse', low: 0, high, width, period, delay, riseTime: 1e-8, fallTime: 1e-8 },
];

describe('IR2101', () => {
  it('üst MOSFET\'i bootstrap kondansatöründen sürer', () => {
    const run = bench({
      VCC: dc('vcc', 12),
      VBUS: dc('bus', 24),
      LIN: pulse('lin', 4e-6, 10e-6, 1e-6),
      HIN: pulse('hin', 4e-6, 10e-6, 6e-6),
      U1: ['ir2101', { vcc: 'vcc', hin: 'hin', lin: 'lin', com: '0', lo: 'gl', vs: 'mid', ho: 'gh', vb: 'vb' }],
      DB: ['diode-schottky', { anode: 'vcc', cathode: 'vb' }],
      CB: c('vb', 'mid', 1e-6),
      Q1: ['mosfet-n', { drain: 'bus', gate: 'gh', source: 'mid' }, { vto: 2, kp: 20 }],
      Q2: ['mosfet-n', { drain: 'mid', gate: 'gl', source: '0' }, { vto: 2, kp: 20 }],
      RL: r('mid', '0', 47),
    }).tran(30e-6);
    expect(problems(run)).toEqual([]);
    // Üst anahtar iletimdeyken orta uç baraya çıkar, kapısı onun 11 V kadar üstündedir.
    expect(run.at('v(mid)', 29e-6)).toBeGreaterThan(23.5);
    expect(run.at('v(gh)', 29e-6) - run.at('v(mid)', 29e-6)).toBeGreaterThan(10);
    expect(run.at('v(mid)', 24e-6)).toBeLessThan(0.3);
  });

  it('besleme 8,9 V\'un altındayken çıkışlarını kapalı tutar', () => {
    const output = (volts: number): number =>
      bench({
        VCC: dc('vcc', volts),
        IN: dc('in', 5),
        U1: ['ir2101', { vcc: 'vcc', hin: 'in', lin: 'in', com: '0', lo: 'lo', vs: '0', ho: 'ho', vb: 'vcc' }],
        R1: r('lo', '0', 1e4),
        R2: r('ho', '0', 1e4),
      })
        .dc()
        .v('lo');
    expect(output(8)).toBeLessThan(0.1);
    expect(output(12)).toBeCloseTo(12, 0);
  });
});

describe('tek girişli yarım köprü sürücüleri', () => {
  /** VS toprağa, VB beslemeye bağlı: iki çıkış da toprağa göre ölçülür. */
  const circuit = (id: string, extra: Record<string, BenchPart> = {}) =>
    bench({
      VCC: dc('vcc', 12),
      SD: dc('sd', 5),
      IN: pulse('in', 10e-6, 20e-6, 5e-6),
      U1: [id, { vcc: 'vcc', in: 'in', sd: 'sd', com: '0', lo: 'lo', vs: '0', ho: 'ho', vb: 'vcc' }],
      C1: c('lo', '0', 1e-9),
      C2: c('ho', '0', 1e-9),
      ...extra,
    });

  it('IR2104 iki çıkış arasında 520 ns ölü zaman bırakır', () => {
    const run = circuit('ir2104').tran(30e-6);
    expect(problems(run)).toEqual([]);
    const [input, high, low] = ['in', 'ho', 'lo'].map((net) => crossings(run, net, net === 'in' ? 2.2 : 6)) as [ReturnType<typeof crossings>, ReturnType<typeof crossings>, ReturnType<typeof crossings>];
    const start = next(input, 0, true);
    // Yükselen giriş: önce alt çıkış kapanır (150 ns), üst çıkış 680 ns sonra açılır (artı R·C yükselme süresi).
    expect(next(low, start, false) - start).toBeGreaterThan(150e-9);
    expect(next(low, start, false) - start).toBeLessThan(210e-9);
    expect(next(high, start, true) - next(low, start, false)).toBeGreaterThan(500e-9);
    expect(next(high, start, true) - next(low, start, false)).toBeLessThan(580e-9);
    const stop = next(input, start, false);
    expect(next(low, stop, true) - next(high, stop, false)).toBeGreaterThan(480e-9);
  });

  it('IR2184 daha kısa ölü zaman ve daha güçlü çıkışla aynı işi yapar', () => {
    const run = circuit('ir2184').tran(30e-6);
    expect(problems(run)).toEqual([]);
    const start = next(crossings(run, 'in', 2.2), 0, true);
    const gap = next(crossings(run, 'ho', 6), start, true) - next(crossings(run, 'lo', 6), start, false);
    expect(gap).toBeGreaterThan(390e-9);
    expect(gap).toBeLessThan(430e-9);
  });

  it('SD alçakken iki çıkış da kapalıdır', () => {
    const run = circuit('ir2104', { SD: dc('sd', 0) }).tran(30e-6);
    expect(Math.max(...run.wave('v(lo)'), ...run.wave('v(ho)'))).toBeLessThan(0.1);
  });
});

describe('IR2110', () => {
  it('5 V mantıkla 15 V kapı sürer, SD ikisini de kapatır', () => {
    const outputs = (shutdown: number) => {
      const circuit = bench({
        VCC: dc('vcc', 15),
        VDD: dc('vdd', 5),
        IN: dc('in', 5),
        SD: dc('sd', shutdown),
        U1: ['ir2110', { vcc: 'vcc', com: '0', vdd: 'vdd', vss: '0', hin: 'in', lin: 'in', sd: 'sd', vb: 'vcc', vs: '0', ho: 'ho', lo: 'lo' }],
        R1: r('ho', '0', 1e4),
        R2: r('lo', '0', 1e4),
      }).dc();
      expect(problems(circuit)).toEqual([]);
      return [circuit.v('ho'), circuit.v('lo')];
    };
    for (const volts of outputs(0)) expect(volts).toBeCloseTo(15, 1);
    for (const volts of outputs(5)) expect(volts).toBeCloseTo(0, 1);
  });
});

describe('IR2153', () => {
  it('R_T ve C_T ile kurulan frekansta kendi salınır', () => {
    const run = bench({
      VCC: dc('vcc', 12),
      RT: r('rt', 'ct', 10e3),
      CT: c('ct', '0', 1e-9),
      U1: ['ir2153', { vcc: 'vcc', com: '0', rt: 'rt', ct: 'ct', lo: 'lo', ho: 'ho', vs: '0', vb: 'vcc' }],
      C1: c('lo', '0', 1e-9),
      C2: c('ho', '0', 1e-9),
    }).tran(200e-6);
    expect(problems(run)).toEqual([]);
    const expected = 1 / (1.4 * (10e3 + 75) * 1e-9);
    expect(Math.abs(frequency(run, 'lo', 6, 30e-6) / expected - 1)).toBeLessThan(0.03);
    // 1,2 µs ölü zaman: iki çıkış aynı anda yüksek olmaz.
    const [low, high] = [run.wave('v(lo)'), run.wave('v(ho)')];
    expect(low.some((value, k) => value > 3 && (high[k] as number) > 3)).toBe(false);
  });
});

describe('TC4420 ve TC4427', () => {
  it('10 nF kapıyı ampermetrelik akımla onlarca nanosaniyede doldurur', () => {
    const run = bench({
      VDD: dc('vdd', 12),
      IN: pulse('in', 1e-6, 2e-6, 0.2e-6),
      U1: ['tc4420', { vdd: 'vdd', gnd: '0', in: 'in', out: 'out' }],
      CG: c('out', '0', 10e-9),
    }).tran(1e-6);
    expect(problems(run)).toEqual([]);
    const start = next(crossings(run, 'in', 1.5), 0, true);
    // 55 ns gecikme + 0,69 · 2,1 Ω · 10 nF
    const delay = next(crossings(run, 'out', 6), start, true) - start;
    expect(delay).toBeGreaterThan(60e-9);
    expect(delay).toBeLessThan(85e-9);
    expect(run.at('v(out)', 0.9e-6)).toBeCloseTo(12, 1);
  });

  it('TC4427 iki bağımsız, evirmeyen kanaldır', () => {
    const circuit = bench({
      VDD: dc('vdd', 12),
      A: dc('a', 5),
      B: dc('b', 0),
      U1: ['tc4427', { vdd: 'vdd', gnd: '0', ina: 'a', inb: 'b', outa: 'oa', outb: 'ob' }],
      R1: r('oa', '0', 1e4),
      R2: r('ob', '0', 1e4),
    }).dc();
    expect(problems(circuit)).toEqual([]);
    expect(circuit.v('oa')).toBeCloseTo(12, 1);
    expect(circuit.v('ob')).toBeCloseTo(0, 1);
    expect(stateOf(circuit, 'U1')).toBeDefined();
  });
});
