/**
 * Optokuplör, opto-kapı, opto-triyak, katı hal rölesi ve fototransistör referans devreleri.
 */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';

describe('hızlı optokuplörler', () => {
  const circuit = (ledOhms: number, parameters = {}) =>
    bench({
      V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 5 }],
      R1: ['resistor', { a: 'vcc', b: 'led' }, { resistance: ledOhms }],
      U1: ['optocoupler-base', { a: 'led', k: '0', gnd: '0', out: 'out', vcc: 'vcc' }, parameters],
      R2: ['resistor', { a: 'vcc', b: 'out' }, { resistance: 10_000 }],
    });

  it('LED iletimdeyken açık kollektör çıkışı toprağa çeker, sönükken bırakır', () => {
    const on = circuit(330, { ctr: 25 }).dc();
    expect(on.v('out')).toBeLessThan(0.5);
    const off = circuit(10e6, { ctr: 25 }).dc();
    expect(off.v('out')).toBeGreaterThan(4.8);
  });

  it('akım aktarım oranı kadar akım geçirir', () => {
    const solution = bench({
      I1: ['dc-current-source', { pos: 'led', neg: '0' }, { current: 0.01 }],
      V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 5 }],
      U1: ['optocoupler-base', { a: 'led', k: '0', gnd: '0', out: 'out', vcc: 'vcc' }, { ctr: 20 }],
      R2: ['resistor', { a: 'vcc', b: 'out' }, { resistance: 100 }],
    }).dc();
    const collector = (5 - solution.v('out')) / 100;
    expect(Math.abs(collector)).toBeGreaterThan(0.0015);
    expect(Math.abs(collector)).toBeLessThan(0.0026);
  });
});

describe('çok kanallı ve AC girişli optokuplör', () => {
  it('kanallar birbirinden bağımsızdır', () => {
    const solution = bench({
      V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 5 }],
      R1: ['resistor', { a: 'vcc', b: 'l1' }, { resistance: 390 }],
      U1: ['optocoupler-multi', { a1: 'l1', k1: '0', e1: '0', c1: 'o1', a2: '0', k2: '0', e2: '0', c2: 'o2' }],
      R2: ['resistor', { a: 'vcc', b: 'o1' }, { resistance: 10_000 }],
      R3: ['resistor', { a: 'vcc', b: 'o2' }, { resistance: 10_000 }],
    }).dc();
    expect(solution.v('o1')).toBeLessThan(0.4);
    expect(solution.v('o2')).toBeGreaterThan(4.9);
  });

  it.each([5, -5])('AC girişli optokuplör %d V girişte de iletir', (voltage) => {
    const solution = bench({
      V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 5 }],
      V2: ['dc-voltage-source', { pos: 'in', neg: '0' }, { voltage }],
      R1: ['resistor', { a: 'in', b: 'l1' }, { resistance: 330 }],
      U1: ['optocoupler-ac', { a1: 'l1', a2: '0', emitter: '0', collector: 'out' }],
      R2: ['resistor', { a: 'vcc', b: 'out' }, { resistance: 10_000 }],
    }).dc();
    expect(solution.v('out')).toBeLessThan(0.5);
  });
});

describe('lojik çıkışlı optokuplörler', () => {
  const gate = (ledOhms: number) =>
    bench({
      V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 5 }],
      R1: ['resistor', { a: 'vcc', b: 'led' }, { resistance: ledOhms }],
      U1: ['opto-gate', { a: 'led', k: '0', gnd: '0', out: 'out', vcc: 'vcc' }],
      R2: ['resistor', { a: 'vcc', b: 'out' }, { resistance: 1000 }],
    });

  it('6N137 türü: eşik akımının üzerinde çıkış alçalır', () => {
    expect(gate(360).dc().v('out')).toBeLessThan(0.6);
    expect(gate(100_000).dc().v('out')).toBeGreaterThan(4.8);
  });

  it('kapı sürücü opto: MOSFET kapısını besleme gerilimine sürer', () => {
    const drive = (ledOhms: number) =>
      bench({
        V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 15 }],
        V2: ['dc-voltage-source', { pos: 'in', neg: '0' }, { voltage: 5 }],
        R1: ['resistor', { a: 'in', b: 'led' }, { resistance: ledOhms }],
        U1: ['gate-driver-opto', { a: 'led', k: '0', gnd: '0', out: 'gate', vcc: 'vcc' }],
        R2: ['resistor', { a: 'gate', b: '0' }, { resistance: 10_000 }],
      }).dc();
    expect(drive(270).v('gate')).toBeGreaterThan(12);
    expect(drive(100_000).v('gate')).toBeLessThan(0.5);
  });
});

describe('triyak çıkışlı parçalar', () => {
  const mains = (parameters: Record<string, number>, ledOn: boolean, phase = 90) =>
    bench({
      V1: ['ac-voltage-source', { pos: 'line', neg: '0' }, { amplitude: 100, frequency: 50, phase }],
      RL: ['resistor', { a: 'line', b: 'load' }, { resistance: 1000 }],
      V2: ['dc-voltage-source', { pos: 'in', neg: '0' }, { voltage: ledOn ? 5 : 0 }],
      R1: ['resistor', { a: 'in', b: 'led' }, { resistance: 180 }],
      U1: ['opto-triac', { a: 'led', k: '0', mt2: 'load', mt1: '0' }, parameters],
    });

  it('rastgele faz: tetiklenince hemen iletir ve akım sıfırında bırakır', () => {
    const on = mains({ inhibitVoltage: 0 }, true).tran(20e-3, { maxStep: 1e-4 });
    expect(Math.abs(on.at('v(load)', 1e-3))).toBeLessThan(4);
    const off = mains({ inhibitVoltage: 0 }, false).tran(5e-3, { maxStep: 1e-4 });
    expect(Math.abs(off.at('v(load)', 1e-3))).toBeGreaterThan(80);
  });

  it('sıfır geçişli: gerilim yüksekken tetiklenmez, sıfırı bekler', () => {
    const run = mains({ inhibitVoltage: 20 }, true).tran(12e-3, { maxStep: 5e-5 });
    expect(Math.abs(run.at('v(load)', 1e-3))).toBeGreaterThan(80);
    expect(Math.abs(run.at('v(load)', 8e-3))).toBeLessThan(5);
  });
});

describe('katı hal rölesi', () => {
  it('giriş geriliminde yükü anahtarlar', () => {
    const relay = (input: number) =>
      bench({
        V1: ['ac-voltage-source', { pos: 'line', neg: '0' }, { amplitude: 311, frequency: 50, phase: 0 }],
        RL: ['resistor', { a: 'line', b: 'load' }, { resistance: 100 }],
        V2: ['dc-voltage-source', { pos: 'in', neg: '0' }, { voltage: input }],
        U1: ['solid-state-relay', { inp: 'in', inn: '0', ac1: 'load', ac2: '0' }],
      }).tran(20e-3, { maxStep: 1e-4 });
    expect(Math.abs(relay(5).at('v(load)', 15e-3))).toBeLessThan(5);
    expect(Math.abs(relay(1).at('v(load)', 15e-3))).toBeGreaterThan(250);
  });
});

describe('fototransistör', () => {
  it('akım aydınlıkla doğru orantılıdır', () => {
    const at = (lux: number) => {
      const solution = bench({
        V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 5 }],
        Q1: ['phototransistor', { collector: 'vcc', emitter: 'out' }],
        R1: ['resistor', { a: 'out', b: '0' }, { resistance: 1000 }],
      }).dc({ environment: { components: { Q1: { illuminanceLux: lux } } } });
      return solution.v('out');
    };
    expect(at(100) / 1000).toBeCloseTo(100 * 2.5e-6, 5);
    expect(at(400)).toBeCloseTo(4 * at(100), 1);
    expect(at(0)).toBeLessThan(0.01);
  });
});
