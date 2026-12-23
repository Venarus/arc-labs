/**
 * Gerilimini hiçbir şeyin belirlemediği düğümler: beslemesi bağlanmamış bir tümdevre, boşta kalan bir ayar
 * ucu… Bunlar denklem takımını tekil yapar; ama kullanıcının geri kalan devresi yine de çözülmelidir.
 */

import { describe, expect, it } from 'vitest';
import { Resistor } from '../../src/models/elements/passive.ts';
import { VoltageSource } from '../../src/models/elements/sources.ts';
import { DEFAULT_NUMERICAL_OPTIONS } from '../../src/shared/options.ts';
import { AnalogSystem } from '../../src/solver/analogSystem.ts';
import { Circuit } from '../../src/solver/circuit.ts';
import { DiagnosticCollector } from '../../src/diagnostics/collector.ts';
import { createSystem, solveOperatingPoint } from '../../src/analysis/dc/operatingPoint.ts';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { codes, solveAc } from '../helpers/harness.ts';
import { c, dc, problems, r, stateOf } from '../helpers/parts.ts';

/** 10 V'u ikiye bölen, çevresinden bağımsız bir bölücü. */
const divider = (): Record<string, BenchPart> => ({
  V1: dc('in', 10),
  R1: r('in', 'mid', 1000),
  R2: r('mid', '0', 1000),
});

/** Yalnız toprağı bağlı parçalar: her biri ayrı bir nedenle belirsiz bir düğüm bırakır. */
const OPEN_PARTS: Record<string, BenchPart> = {
  'gate-driver-opto': ['gate-driver-opto', { gnd: '0' }],
  'current-shunt-amplifier': ['current-shunt-amplifier', { gnd: '0' }],
  lm311: ['lm311', { gnd: '0' }],
  tda7294: ['tda7294', { stby_gnd: '0' }],
};

const loose = (diagnostics: DiagnosticCollector) => diagnostics.list().filter((entry) => entry.code === 'CONN_LOOSE_NODE');

describe('gerilimi belirlenmemiş düğüm', () => {
  it.each(Object.entries(OPEN_PARTS))('beslemesi açık bırakılan %s, yanındaki devrenin çözümünü durdurmaz', (_name, part) => {
    const run = bench({ ...divider(), U1: part }).dc();
    // 1 TΩ'luk bağın 500 Ω'luk düğüme etkisi 2,5 nV'tur.
    expect(run.v('mid')).toBeCloseTo(5, 7);
    expect(problems(run)).toEqual([]);
    const found = loose(run.diagnostics);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: 'info', componentIds: ['U1'] });
    // Kullanıcı iç düğüm adı değil, bileşeni ve bacağını görür.
    expect(found[0]?.message).toContain('U1');
    expect(found[0]?.message).not.toContain('node:');
  });

  it('zaman analizi de tamamlanır ve durum bir kez bildirilir', () => {
    const run = bench({ ...divider(), C1: c('mid', '0', 1e-6), U1: OPEN_PARTS['current-shunt-amplifier'] as BenchPart }).tran(5e-3, {
      startMode: 'initial-conditions',
    });
    // 500 Ω · 1 µF = 0,5 ms: 5 ms sonunda kondansatör bölücünün gerilimindedir.
    expect(run.at('v(mid)', 5e-3)).toBeCloseTo(5, 3);
    expect(run.at('v(mid)', 0.5e-3)).toBeCloseTo(5 * (1 - Math.exp(-1)), 2);
    expect(loose(run.diagnostics)).toHaveLength(1);
  });

  it('AC analizi de tamamlanır', () => {
    const { project } = bench({
      V1: ['dc-voltage-source', { pos: 'in', neg: '0' }, { voltage: 10, acMagnitude: 1 }],
      R1: r('in', 'mid', 1000),
      R2: r('mid', '0', 1000),
      U1: OPEN_PARTS['current-shunt-amplifier'] as BenchPart,
    });
    const run = solveAc(
      project,
      { sweep: 'linear', startFrequency: 100, stopFrequency: 100, points: 1 },
      { probes: [{ kind: 'node-voltage', id: 'mid', nodeId: 'mid' }] },
    );
    expect(run.output.frequencyResponse).not.toBeNull();
    expect(loose(run.diagnostics)).toHaveLength(1);
  });

  it('sağlam devrede bağ hiç devreye girmez', () => {
    const run = bench({ ...divider(), U1: ['lm358', { 'v+': 'in', 'v-': '0', 'in1+': 'mid', 'in1-': 'out', out1: 'out', 'in2+': '0', 'in2-': 'b', out2: 'b' }] }).dc();
    expect(codes(run.diagnostics)).not.toContain('CONN_LOOSE_NODE');
    expect(run.v('out')).toBeCloseTo(5, 1);
  });
});

describe('ideal kaynak döngüsü', () => {
  /** Aynı iki düğüme bağlı 5 V ve 6 V: hiçbir düğüm bağı bu çelişkiyi çözemez. */
  function conflict(): Circuit {
    const circuit = new Circuit();
    const out = circuit.addNode('out');
    circuit.addElement(new VoltageSource('V1', 'V1', out, 0, { waveform: { type: 'dc', value: 5 } }));
    circuit.addElement(new VoltageSource('V2', 'V2', out, 0, { waveform: { type: 'dc', value: 6 } }));
    circuit.addElement(new Resistor('R1', 'R1', out, 0, 1000, ['a', 'b']));
    return circuit;
  }

  it('hata olarak kalır ve düğüm bağı geri alınır', () => {
    const diagnostics = new DiagnosticCollector('tr');
    const system = createSystem(conflict(), DEFAULT_NUMERICAL_OPTIONS, diagnostics);
    const result = solveOperatingPoint(system, diagnostics);
    expect(result).toMatchObject({ converged: false, failure: 'singular' });
    expect(system.nodeShunt).toBe(0);
    expect(codes(diagnostics)).toEqual(['NUM_SINGULAR_MATRIX']);
  });
});

describe('floatingNodeConductance', () => {
  /** Hiçbir yere akım vermeyen tek bir düğüm: yalnız bağ sayesinde çözülür. */
  const island = (): Circuit => {
    const circuit = new Circuit();
    const [a, b] = [circuit.addNode('a'), circuit.addNode('b')];
    circuit.addElement(new Resistor('R1', 'R1', a, b, 1000, ['a', 'b']));
    return circuit;
  };

  it('ada düğümlerini 0 V\'a oturtur', () => {
    const system = new AnalogSystem(island(), DEFAULT_NUMERICAL_OPTIONS);
    const found: number[] = [];
    system.onLooseNode = (unknown) => found.push(unknown);
    expect(system.newton(50).converged).toBe(true);
    expect([system.x[0], system.x[1]]).toEqual([0, 0]);
    expect(system.nodeShunt).toBe(DEFAULT_NUMERICAL_OPTIONS.floatingNodeConductance);
    expect(found).toHaveLength(1);
  });

  it('0 yapılırsa tekil devre tekil kalır', () => {
    const system = new AnalogSystem(island(), { ...DEFAULT_NUMERICAL_OPTIONS, floatingNodeConductance: 0 });
    expect(system.newton(50)).toMatchObject({ converged: false, failure: 'singular' });
  });
});

describe('programsız geliştirme kartı', () => {
  it.each(['arduino-mega-2560', 'esp32', 'raspberry-pi-pico', 'stm32-nucleo-f401re'])('%s devreyi durdurmaz; yalnızca yazılım eksikliği bildirilir', (model) => {
    const run = bench({ ...divider(), U1: [model, { gnd: '0' }] }).tran(1e-3);
    expect(run.at('v(mid)', 1e-3)).toBeCloseTo(5, 6);
    expect(codes(run.diagnostics)).toContain('MCU_FIRMWARE_MISSING');
    expect(codes(run.diagnostics)).not.toContain('PARAM_INVALID');
    expect(stateOf(run, 'U1').programError ?? '').toBe('');
  });
});
