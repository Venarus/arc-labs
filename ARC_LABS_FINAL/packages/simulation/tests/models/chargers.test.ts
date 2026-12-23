import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { c, dc, problems, r, stateOf } from '../helpers/parts.ts';
import { crossings } from '../helpers/waves.ts';

/** Current pushed into the ideal cell (the source absorbs it). */
const intoCell = (circuit: { output: { snapshot?: { components: Record<string, { quantities?: Record<string, unknown> } | undefined> } | null | undefined } }): number =>
  Math.abs(Number(circuit.output.snapshot?.components['CELL']?.quantities?.['current'] ?? 0));

const ONE_AMP = { ltc4054: 1000, mcp73831: 1000, tp4056: 1200 } as const;

const charging = (model: keyof typeof ONE_AMP, cell: number, options: { supply?: number; prog?: number; extra?: Record<string, string> } = {}) =>
  bench({
    VIN: dc('in', options.supply ?? 5),
    CELL: dc('bat', cell),
    U1: [model, { vcc: 'in', gnd: '0', bat: 'bat', prog: 'prog', chrg: 'stat', ...options.extra }],
    RP: r('prog', '0', options.prog ?? ONE_AMP[model]),
    RS: r('in', 'stat', 1000),
  }).dc();

describe('Single-cell charge controllers', () => {
  it.each(['ltc4054', 'mcp73831', 'tp4056'] as const)('%s charges with the current its PROG resistor sets', (model) => {
    const extra: Record<string, string> = model === 'tp4056' ? { temp: '0', ce: 'in' } : {};
    const full = charging(model, 3.7, { extra });
    expect(problems(full)).toEqual([]);
    expect(intoCell(full)).toBeGreaterThan(0.94);
    expect(intoCell(full)).toBeLessThan(1.02);
    expect(full.v('stat')).toBeLessThan(0.3);
    const half = charging(model, 3.7, { extra, prog: 2 * ONE_AMP[model] });
    expect(intoCell(half)).toBeGreaterThan(0.47);
    expect(intoCell(half)).toBeLessThan(0.52);
  });

  it('tapers off at 4.2 V, trickles into a deeply discharged cell and stops without a supply', () => {
    expect(intoCell(charging('ltc4054', 4.2))).toBeLessThan(0.05);
    const trickle = intoCell(charging('ltc4054', 2.5));
    expect(trickle).toBeGreaterThan(0.08);
    expect(trickle).toBeLessThan(0.12);
    expect(intoCell(charging('ltc4054', 3.7, { supply: 0 }))).toBeLessThan(1e-4);
  });

  it('TP4056 stops outside its temperature window and when CE is low', () => {
    const at = (share: number, ce = 'in') =>
      bench({
        VIN: dc('in', 5),
        CELL: dc('bat', 3.7),
        VT: dc('t', 5 * share),
        U1: ['tp4056', { vcc: 'in', gnd: '0', bat: 'bat', prog: 'prog', temp: 't', ce, chrg: 'stat', stdby: 'full' }],
        RP: r('prog', '0', 1200),
        RS: r('in', 'stat', 1000),
        RF: r('in', 'full', 1000),
      }).dc();
    expect(intoCell(at(0.6))).toBeGreaterThan(0.94);
    expect(intoCell(at(0.3))).toBeLessThan(1e-3);
    expect(intoCell(at(0.9))).toBeLessThan(1e-3);
    expect(intoCell(at(0.6, '0'))).toBeLessThan(1e-3);
  });

  it('ends the charge when the current has fallen to a tenth', () => {
    // 20 mF stands for the last part of the charge curve of a cell.
    const run = bench({
      VIN: dc('in', 5),
      BAT: ['capacitor', { pos: 'cell', neg: '0' }, { capacitance: 20e-3, initialVoltage: 4.0 }],
      RI: r('bat', 'cell', 0.1),
      U1: ['mcp73831', { vcc: 'in', gnd: '0', bat: 'bat', prog: 'prog', chrg: 'stat' }],
      RP: r('prog', '0', 1000),
      RS: r('in', 'stat', 1000),
    }).tran(60e-3);
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'U1')['phase']).toBe('done');
    // The status output leaves its low level and is driven high.
    expect(run.at('v(stat)', 1e-3)).toBeLessThan(0.3);
    expect(run.at('v(stat)', 59e-3)).toBeGreaterThan(4.8);
    // Termination is decided at 100 mA and carried out 2 ms later.
    const ended = crossings(run, 'stat', 2.5).find((edge) => edge.rising)?.time ?? 0;
    const amps = (run.at('v(bat)', ended - 2.1e-3) - run.at('v(cell)', ended - 2.1e-3)) / 0.1;
    expect(amps).toBeGreaterThan(0.09);
    expect(amps).toBeLessThan(0.12);
  });
});

describe('Charger module with protection', () => {
  const module = (cell: number, load: number, supply = 0) =>
    bench({
      VIN: dc('in', supply),
      CELL: dc('bp', cell, 'bn'),
      U1: ['tp4056-module', { inp: 'in', inn: '0', outp: 'outp', bp: 'bp', bn: 'bn', outn: '0' }],
      RL: r('outp', '0', load),
    });

  it('feeds the load from the cell and charges the cell from USB', () => {
    const run = module(3.7, 100).tran(30e-3);
    expect(problems(run)).toEqual([]);
    expect(run.at('v(outp)', 25e-3)).toBeGreaterThan(3.6);
    expect(stateOf(run, 'U1')).toMatchObject({ phase: 'off', protection: 'ok' });
    const charged = module(3.7, 1e5, 5).tran(5e-3);
    expect(stateOf(charged, 'U1')).toMatchObject({ phase: 'charging', protection: 'ok' });
    expect(Number(stateOf(charged, 'U1')['chargeCurrent'])).toBeCloseTo(1, 1);
  });

  it('disconnects an empty cell and an overload', () => {
    const empty = module(2.2, 100).tran(40e-3);
    expect(stateOf(empty, 'U1')['protection']).toBe('undervoltage');
    expect(empty.at('v(outp)', 39e-3)).toBeLessThan(0.2);
    // A transistor switches a 0.5 Ω load on at 5 ms; the cut comes about 10 ms later.
    const overload = bench({
      CELL: dc('bp', 3.7, 'bn'),
      U1: ['tp4056-module', { outp: 'outp', bp: 'bp', bn: 'bn', outn: '0' }],
      VG: ['dc-voltage-source', { pos: 'gate', neg: '0' }, { waveform: 'pulse', low: 0, high: 12, delay: 5e-3, width: 1, period: 2, riseTime: 1e-6, fallTime: 1e-6 }],
      M1: ['mosfet-n', { drain: 'load', gate: 'gate', source: '0' }, { vto: 2, kp: 40 }],
      RL: r('outp', 'load', 0.5),
      RK: r('outp', '0', 1000),
    }).tran(20e-3);
    expect(stateOf(overload, 'U1')['protection']).toBe('overcurrent');
    const cut = crossings(overload, 'outp', 1.5).find((edge) => !edge.rising);
    expect(cut?.time).toBeGreaterThan(14e-3);
    expect(cut?.time).toBeLessThan(16e-3);
  });
});

describe('DW01A protection chip', () => {
  const monitored = (cell: number, sense: number) => {
    const run = bench({
      V1: dc('vcc', cell),
      VS: dc('cs', sense),
      U1: ['dw01a', { vcc: 'vcc', gnd: '0', cs: 'cs', od: 'od', oc: 'oc' }],
      R1: r('od', '0', 1e6),
      R2: r('oc', '0', 1e6),
      C1: c('od', '0', 1e-12),
    }).tran(60e-3);
    return [run.at('v(od)', 59e-3), run.at('v(oc)', 59e-3)].map((volts) => volts > cell / 2);
  };

  it('opens the right transistor for each fault', () => {
    expect(monitored(3.7, 0)).toEqual([true, true]);
    expect(monitored(4.5, 0)).toEqual([true, false]);
    expect(monitored(2.0, 0)).toEqual([false, true]);
    expect(monitored(3.7, 0.2)).toEqual([false, true]);
  });
});
