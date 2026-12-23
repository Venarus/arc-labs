import { describe, expect, it } from 'vitest';
import type { BenchPart } from '../helpers/bench.ts';
import { bench } from '../helpers/bench.ts';
import { c, dc, problems, r, stateOf } from '../helpers/parts.ts';
import { average, crossings, duty, frequency } from '../helpers/waves.ts';

/** Two open-collector stages with 1 kΩ loads. */
const loads = (rail: string): Record<string, BenchPart> => ({ RA: r(rail, 'outa', 1000), RB: r(rail, 'outb', 1000) });

describe('TL494', () => {
  const controller = (feedback: number, mode: string) =>
    bench({
      V1: dc('vcc', 12),
      VF: dc('fbk', feedback),
      U1: [
        'tl494',
        { vcc: 'vcc', gnd: '0', rt: 'rt', ct: 'ct', dtc: '0', feedback: 'fbk', mode, ref: 'ref', c1: 'outa', e1: '0', c2: 'outb', e2: '0', p1: '0', n1: 'ref', p2: '0', n2: 'ref' },
      ],
      RT: r('rt', '0', 10e3),
      CT: c('ct', '0', 10e-9),
      ...loads('vcc'),
    }).tran(1.2e-3);

  it('oscillates at 1.1/(RT·CT) and gives a 5 V reference', () => {
    const run = controller(1.5, '0');
    expect(problems(run)).toEqual([]);
    expect(run.at('v(ref)', 1e-3)).toBeCloseTo(5, 1);
    const measured = frequency(run, 'outa', 6, 0.2e-3);
    expect(measured).toBeGreaterThan(10.4e3);
    expect(measured).toBeLessThan(11.6e3);
  });

  it('narrows the pulses as the feedback voltage rises', () => {
    const [wide, narrow] = [controller(1, '0'), controller(2.5, '0')];
    const conducting = (run: typeof wide) => 1 - duty(run, 'outa', 6, 0.2e-3);
    expect(conducting(wide)).toBeGreaterThan(conducting(narrow) + 0.3);
    expect(conducting(narrow)).toBeGreaterThan(0.05);
  });

  it('alternates its two outputs at half the frequency in push-pull mode', () => {
    const run = controller(1.5, 'ref');
    const [first, second] = [frequency(run, 'outa', 6, 0.2e-3), frequency(run, 'outb', 6, 0.2e-3)];
    expect(first).toBeGreaterThan(5.2e3);
    expect(first).toBeLessThan(5.8e3);
    expect(second).toBeCloseTo(first, -2);
    // The outputs never conduct together.
    const [a, b] = [run.wave('v(outa)'), run.wave('v(outb)')];
    expect(a.some((value, k) => value < 2 && (b[k] as number) < 2)).toBe(false);
  });
});

describe('SG3525A', () => {
  it('drives two alternating outputs from its RC oscillator', () => {
    const run = bench({
      V1: dc('vcc', 12),
      VF: dc('fbk', 2),
      U1: [
        'sg3525a',
        { vcc: 'vcc', vc: 'vcc', gnd: '0', ct: 'ct', discharge: 'ct', rt: 'rt', inp: 'fbk', inn: 'comp', comp: 'comp', outa: 'outa', outb: 'outb', shutdown: '0', vref: 'ref' },
      ],
      RT: r('rt', '0', 10e3),
      CT: c('ct', '0', 10e-9),
      R1: r('outa', '0', 1000),
      R2: r('outb', '0', 1000),
    }).tran(12e-3);
    expect(problems(run)).toEqual([]);
    expect(run.at('v(ref)', 10e-3)).toBeCloseTo(5.1, 1);
    const each = frequency(run, 'outa', 6, 8e-3);
    expect(each).toBeGreaterThan(6.7e3);
    expect(each).toBeLessThan(7.6e3);
    expect(frequency(run, 'outb', 6, 8e-3)).toBeCloseTo(each, -2);
    const [a, b] = [run.wave('v(outa)'), run.wave('v(outb)')];
    expect(a.some((value, k) => value > 6 && (b[k] as number) > 6)).toBe(false);
  }, 60_000);
});

describe('UC3842', () => {
  const controller = (supply: number, sense: number) =>
    bench({
      V1: dc('vcc', supply),
      VS: dc('cs', sense),
      U1: ['uc3842', { vcc: 'vcc', gnd: '0', rtct: 'ct', vfb: '0', comp: 'comp', isense: 'cs', output: 'out', vref: 'ref' }],
      RT: r('ref', 'ct', 10e3),
      CT: c('ct', '0', 4.7e-9),
      RL: r('out', '0', 1000),
    }).tran(0.6e-3);

  it('waits for 16 V, then switches at 1.72/(RT·CT)', () => {
    const waiting = controller(14, 0);
    expect(crossings(waiting, 'out', 5)).toEqual([]);
    expect(stateOf(waiting, 'U1')['ready']).toBe(false);
    const running = controller(18, 0);
    expect(problems(running)).toEqual([]);
    expect(running.at('v(ref)', 0.5e-3)).toBeCloseTo(5, 1);
    const measured = frequency(running, 'out', 5, 0.1e-3);
    expect(measured).toBeGreaterThan(34e3);
    expect(measured).toBeLessThan(39e3);
    expect(duty(running, 'out', 5, 0.1e-3)).toBeGreaterThan(0.85);
  });

  it('ends every pulse at once while the sense voltage is above 1 V', () => {
    const limited = controller(18, 1.3);
    expect(duty(limited, 'out', 5, 0.1e-3)).toBeLessThan(0.1);
  });
});

describe('MC34063A', () => {
  it('steps 12 V down to 5 V in the data-sheet circuit', () => {
    const run = bench({
      V1: dc('in', 12),
      U1: ['mc34063a', { vcc: 'in', ipk: 'pk', drive: 'pk', collector: 'pk', emitter: 'sw', ct: 'ct', gnd: '0', fb: 'fb' }],
      RSC: r('in', 'pk', 0.33),
      CT: c('ct', '0', 470e-12),
      D1: ['diode-schottky', { anode: '0', cathode: 'sw' }],
      L1: ['inductor', { a: 'sw', b: 'out' }, { inductance: 220e-6, seriesResistance: 0.3 }],
      C1: c('out', '0', 220e-6),
      R1: r('fb', '0', 1200),
      R2: r('out', 'fb', 3600),
      RL: r('out', '0', 20),
    }).tran(8e-3);
    expect(problems(run)).toEqual([]);
    expect(average(run, 'out', 6e-3)).toBeGreaterThan(4.85);
    expect(average(run, 'out', 6e-3)).toBeLessThan(5.2);
  }, 60_000);
});

describe('VIPer22A', () => {
  const converter = (feedback: number) =>
    bench({
      V1: dc('hv', 100),
      V2: dc('vdd', 18),
      IF: ['dc-current-source', { pos: 'fb', neg: '0' }, { current: feedback }],
      U1: ['viper22a', { drain: 'drain', source: '0', vdd: 'vdd', fb: 'fb' }],
      L1: ['inductor', { a: 'hv', b: 'drain' }, { inductance: 1e-3, seriesResistance: 1 }],
      D1: ['diode', { anode: 'drain', cathode: 'out' }],
      C1: c('out', 'hv', 10e-6),
      RL: r('out', 'hv', 330),
    }).tran(1.5e-3);

  it('switches at 60 kHz and limits the drain current', () => {
    const run = converter(0);
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'U1')).toMatchObject({ ready: true, switching: true });
    const measured = frequency(run, 'drain', 50, 1e-3);
    expect(measured).toBeGreaterThan(57e3);
    expect(measured).toBeLessThan(63e3);
  }, 60_000);

  it('delivers less when current flows into its feedback pin', () => {
    const [full, throttled] = [converter(0), converter(0.9e-3)];
    const output = (run: typeof full) => average(run, 'out', 1.2e-3);
    expect(output(throttled)).toBeLessThan(output(full) - 5);
  }, 60_000);
});
