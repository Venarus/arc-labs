/**
 * Ses yükselteçleri: kazanç, durgun çıkış ve kırpılma veri sayfalarındaki uygulama devrelerinde ölçülür.
 */

import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { Bench, BenchPart } from '../helpers/bench.ts';

const dc = (net: string, voltage: number): BenchPart => ['dc-voltage-source', { pos: net, neg: '0' }, { voltage }];
const r = (a: string, b: string, resistance: number): BenchPart => ['resistor', { a, b }, { resistance }];
const c = (a: string, b: string, capacitance: number): BenchPart => ['capacitor', { a, b }, { capacitance }];
const tone = (net: string, amplitude: number, frequency = 1000): BenchPart => ['ac-voltage-source', { pos: net, neg: '0' }, { amplitude, frequency }];

/** Son periyotlardaki tepeden tepeye değerin yarısı. */
function amplitude(circuit: Bench, nets: [string, string?], stopTime = 6e-3): number {
  const run = circuit.tran(stopTime, { maxStep: 10e-6 });
  const [first, second] = [run.wave(`v(${nets[0]})`), nets[1] === undefined ? null : run.wave(`v(${nets[1]})`)];
  let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  first.forEach((value, index) => {
    if ((run.time[index] as number) < stopTime - 2e-3) return;
    const volts = value - (second?.[index] ?? 0);
    low = Math.min(low, volts);
    high = Math.max(high, volts);
  });
  return (high - low) / 2;
}

describe('LM386', () => {
  const circuit = (network: Record<string, BenchPart>, input = 10e-3, supply = 9) =>
    bench({
      VS: dc('vs', supply),
      VI: tone('in', input),
      U1: ['lm386', { 'in+': 'in', 'in-': '0', gnd: '0', vs: 'vs', out: 'out', gain1: 'g1', gain8: 'g8', bypass: 'by' }],
      CB: c('by', '0', 10e-6),
      RL: r('out', '0', 1000),
      ...network,
    });

  it('durgun çıkış V_S/2 düzeyindedir', () => {
    expect(circuit({}).dc().v('out')).toBeCloseTo(4.5, 1);
  });

  it('kazanç dış ağa göre 20, 39 ve 200 olur', () => {
    // Evirmeyen girişten sürülünce iç ağın kazancı 1 + 30 kΩ/1,5 kΩ'dur; veri sayfası 20 diye yuvarlar.
    expect(amplitude(circuit({}), ['out']) / 10e-3).toBeCloseTo(21, 0);
    // Veri sayfası 1,2 kΩ için 50 der; iç ağı 1 + 30 kΩ/(150 Ω + 1,35 kΩ ∥ 1,2 kΩ) = 39 verir.
    const middle = amplitude(circuit({ RG: r('g1', 'gx', 1200), CG: c('gx', 'g8', 100e-6) }), ['out']) / 10e-3;
    expect(middle).toBeGreaterThan(37);
    expect(middle).toBeLessThan(41);
    const high = amplitude(circuit({ CG: c('g1', 'g8', 100e-6) }), ['out']) / 10e-3;
    expect(high).toBeGreaterThan(185);
    expect(high).toBeLessThan(203);
  });

  it('büyük işarette raylarda kırpılır', () => {
    const swing = amplitude(circuit({}, 0.5), ['out']);
    expect(swing).toBeGreaterThan(3.6);
    expect(swing).toBeLessThan(4.2);
  });
});

describe('Güç işlemsel yükselteçleri', () => {
  it('LM1875: evirmeyen kazanç 1 + R1/R2, 8 Ω yük', () => {
    const circuit = bench({
      VP: dc('p', 25),
      VN: dc('n', -25),
      VI: tone('in', 0.5),
      U1: ['lm1875', { inp: 'in', inn: 'fb', pvs: 'p', nvs: 'n', out: 'out' }],
      R1: r('out', 'fb', 20e3),
      R2: r('fb', '0', 1e3),
      RL: r('out', '0', 8),
    });
    expect(amplitude(circuit, ['out']) / 0.5).toBeCloseTo(21, 0);
  });

  it('TDA7294: susturma ve bekleme uçlarıyla denetlenir', () => {
    const build = (mute: number, standby: number): Bench =>
      bench({
        VP: dc('p', 30),
        VN: dc('n', -30),
        VI: tone('in', 0.5),
        VM: dc('m', mute),
        VB: dc('s', standby),
        U1: ['tda7294', { stby_gnd: '0', inn: 'fb', inp: 'in', svr: 'svr', bootstrap: 'bs', pvs: 'p', nvs: 'n', stby: 's', mute: 'm', pvsp: 'p', out: 'out', pwvsn: 'n' }],
        CS: c('svr', '0', 10e-6),
        CB: c('bs', 'out', 22e-6),
        R1: r('out', 'fb', 22e3),
        R2: r('fb', '0', 680),
        RL: r('out', '0', 8),
      });
    expect(amplitude(build(5, 5), ['out']) / 0.5).toBeCloseTo(1 + 22e3 / 680, 0);
    expect(amplitude(build(0, 5), ['out'])).toBeLessThan(0.05);
    expect(build(5, 0).dc().output.snapshot?.components.U1?.state?.mode).toBe('standby');
  });
});

describe('Tek beslemeli yükselteçler', () => {
  it('TDA2003: durgun çıkış V_S/2, kazanç (R1 + R2)/R2', () => {
    const circuit = bench({
      VS: dc('vs', 14.4),
      VI: tone('src', 20e-3),
      C1: c('src', 'in', 10e-6),
      U1: ['tda2003', { inp: 'in', inn: 'fb', gnd: '0', out: 'out', pvs: 'vs' }],
      R1: r('out', 'n', 220),
      R2: r('n', '0', 2.2),
      C2: c('n', 'fb', 470e-6),
      CO: c('out', 'spk', 1000e-6),
      RL: r('spk', '0', 4),
    });
    expect(circuit.dc().v('out')).toBeCloseTo(7.2, 1);
    const gain = amplitude(circuit, ['spk']) / 20e-3;
    expect(gain).toBeGreaterThan(94);
    expect(gain).toBeLessThan(103);
  });

  it('TBA820M: kazanç 1 + 6 kΩ/R_f', () => {
    const circuit = bench({
      VS: dc('vs', 9),
      VI: tone('in', 20e-3),
      U1: ['tba820m', { input: 'in', gain: 'fb', gnd: '0', output: 'out', vs: 'vs' }],
      RF: r('fb', 'x', 120),
      CF: c('x', '0', 100e-6),
      CO: c('out', 'spk', 470e-6),
      RL: r('spk', '0', 8),
    });
    expect(circuit.dc().v('out')).toBeCloseTo(4.5, 1);
    const gain = amplitude(circuit, ['spk']) / 20e-3;
    expect(gain).toBeGreaterThan(47);
    expect(gain).toBeLessThan(53);
  });

  it('TDA2822M: iki kanal, 39 dB', () => {
    const circuit = bench({
      VS: dc('vcc', 6),
      VI: tone('in', 5e-3),
      U1: ['tda2822m', { vcc: 'vcc', gnd: '0', in1p: 'in', in1n: 'n1', out1: 'o1', in2p: '0', in2n: 'n2', out2: 'o2' }],
      C1: c('n1', '0', 100e-6),
      C2: c('n2', '0', 100e-6),
      R1: r('o1', '0', 1000),
      R2: r('o2', '0', 1000),
    });
    const gain = 20 * Math.log10(amplitude(circuit, ['o1']) / 5e-3);
    expect(gain).toBeCloseTo(39, 0);
    expect(amplitude(circuit, ['o2'])).toBeLessThan(0.02);
  });

  it('PAM8403: köprü çıkış 24 dB, MUTE alçakken sessiz', () => {
    const build = (mute: Record<string, string>): Bench =>
      bench({
        VS: dc('vdd', 5),
        VI: tone('src', 0.1),
        CI: c('src', 'in', 10e-6),
        CR: c('vref', '0', 1e-6),
        U1: ['pam8403', { pvdd: 'vdd', vdd: 'vdd', pgnd: '0', gnd: '0', inl: 'in', vref: 'vref', pout_l: 'lp', nout_l: 'ln', ...mute }],
        RL: r('lp', 'ln', 8),
      });
    const gain = amplitude(build({}), ['lp', 'ln']) / 0.1;
    expect(gain).toBeGreaterThan(14.5);
    expect(gain).toBeLessThan(16);
    expect(amplitude(build({ nmute: '0' }), ['lp', 'ln'])).toBeLessThan(0.02);
  });
});
