import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { c, dc, problems, r, stateOf } from '../helpers/parts.ts';
import { average, frequency, ripple } from '../helpers/waves.ts';

/** A 1 A Schottky as used around small converters. */
const schottky = (anode: string, cathode: string): BenchPart => ['diode-schottky', { anode, cathode }];
const coil = (a: string, b: string, inductance: number, seriesResistance = 0.05): BenchPart => [
  'inductor',
  { a, b },
  { inductance, seriesResistance },
];

describe('Ready-made DC-DC modules', () => {
  const module = (volts: number, ohms: number, params = {}) =>
    bench({
      V1: dc('in', volts),
      U1: ['dc-dc-module', { inp: 'in', inn: '0', outp: 'out', outn: '0' }, params],
      RL: r('out', '0', ohms),
    }).dc();

  it('regulates 12 V down to 5 V and draws the power it delivers divided by the efficiency', () => {
    const circuit = module(12, 5);
    expect(problems(circuit)).toEqual([]);
    expect(circuit.v('out')).toBeCloseTo(5 / (1 + 0.02 / 5), 1);
    const quantities = circuit.output.snapshot?.components['V1']?.quantities ?? {};
    const drawn = Math.abs(Number(quantities['current']));
    const load = (circuit.v('out') ** 2) / 5;
    expect(drawn).toBeGreaterThan(load / 0.9 / 12 - 0.02);
    expect(drawn).toBeLessThan(load / 0.9 / 12 + 0.04);
  });

  it('follows the input minus its dropout when the input is too low', () => {
    const circuit = module(5.5, 50);
    expect(circuit.v('out')).toBeGreaterThan(4.1);
    expect(circuit.v('out')).toBeLessThan(4.4);
  });

  it('limits the current into an overload instead of holding the voltage', () => {
    const circuit = module(12, 1);
    expect(circuit.v('out')).toBeGreaterThan(2.7);
    expect(circuit.v('out')).toBeLessThan(3.3);
    expect(circuit.output.snapshot?.components['U1']?.state?.['currentLimited']).toBe(true);
  });

  it('steps up when it is a boost module', () => {
    const circuit = module(5, 60, { topology: 'boost', outputVoltage: 12, minimumInput: 3 });
    expect(problems(circuit)).toEqual([]);
    expect(circuit.v('out')).toBeGreaterThan(11.8);
    expect(circuit.v('out')).toBeLessThan(12.1);
  });
});

describe('Switching regulator controllers', () => {
  const buck = (params: Record<string, string | number | boolean>, load = 10) =>
    bench({
      V1: dc('in', 12),
      U1: ['buck-regulator', { vin: 'in', sw: 'sw', gnd: '0', fb: 'fb' }, params],
      D1: schottky('0', 'sw'),
      L1: coil('sw', 'out', 33e-6),
      C1: c('out', '0', 220e-6),
      R1: r('fb', '0', 1000),
      R2: r('out', 'fb', 3100),
      RL: r('out', '0', load),
    });

  it('settles at the voltage of its feedback divider (averaged)', () => {
    const run = buck({}).tran(12e-3);
    expect(problems(run)).toEqual([]);
    expect(average(run, 'out', 10e-3)).toBeCloseTo(1.23 * 4.1, 1);
  });

  it('switches at its own frequency when asked to show the switching', () => {
    const run = buck({ conversion: 'switching' }, 4).tran(5e-3);
    expect(problems(run)).toEqual([]);
    expect(average(run, 'out', 4.5e-3)).toBeGreaterThan(4.9);
    expect(average(run, 'out', 4.5e-3)).toBeLessThan(5.2);
    expect(frequency(run, 'sw', 6, 4.5e-3)).toBeGreaterThan(145e3);
    expect(frequency(run, 'sw', 6, 4.5e-3)).toBeLessThan(155e3);
    expect(ripple(run, 'out', 4.5e-3)).toBeLessThan(0.1);
  }, 60_000);

  it('steps 5 V up to 12 V through an inductor and a diode', () => {
    const run = bench({
      V1: dc('in', 5),
      U1: ['boost-regulator', { vin: 'in', sw: 'sw', gnd: '0', fb: 'fb' }],
      L1: coil('in', 'sw', 47e-6),
      D1: schottky('sw', 'out'),
      C1: c('out', '0', 47e-6),
      R1: r('fb', '0', 1000),
      R2: r('out', 'fb', 8760),
      RL: r('out', '0', 120),
    }).tran(6e-3);
    expect(problems(run)).toEqual([]);
    expect(average(run, 'out', 5e-3)).toBeGreaterThan(11.7);
    expect(average(run, 'out', 5e-3)).toBeLessThan(12.3);
  }, 60_000);
});

describe('Voltage inverter and mains module', () => {
  it('makes the negative supply through its flying capacitor', () => {
    const inverted = (ohms: number) => {
      const run = bench({
        V1: dc('vcc', 5),
        U1: ['icl7660', { vp: 'vcc', capp: 'cp', capn: 'cn', gnd: '0', vout: 'neg' }],
        C1: c('cp', 'cn', 10e-6),
        C2: c('0', 'neg', 10e-6),
        RL: r('neg', '0', ohms),
      }).tran(12e-3);
      expect(problems(run)).toEqual([]);
      return average(run, 'neg', 10e-3);
    };
    const light = inverted(5000);
    const heavy = inverted(1000);
    expect(light).toBeLessThan(-4.8);
    expect(light).toBeGreaterThan(-5.01);
    expect(heavy).toBeGreaterThan(light);
    expect(heavy).toBeLessThan(-4.4);
  }, 60_000);

  it('turns the mains into an isolated 5 V', () => {
    const run = bench({
      V1: ['ac-voltage-source', { pos: 'l', neg: '0' }, { amplitude: 325, frequency: 50 }],
      U1: ['hlk-pm01', { ac1: 'l', ac2: '0', vop: 'out', von: '0' }],
      RL: r('out', '0', 10),
    }).tran(60e-3);
    expect(problems(run)).toEqual([]);
    expect(average(run, 'out', 45e-3)).toBeGreaterThan(4.9);
    expect(average(run, 'out', 45e-3)).toBeLessThan(5.1);
    expect(stateOf(run, 'U1')['running']).toBe(true);
  });
});
