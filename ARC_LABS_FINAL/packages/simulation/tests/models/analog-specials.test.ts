/**
 * Özel analog tümdevreler: beklenen değerler veri sayfalarındaki tasarım bağıntılarıdır.
 */

import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import type { TransientSolution } from '../helpers/harness.ts';

const THERMAL_VOLTAGE = 25.85e-3;

const dc = (net: string, voltage: number): BenchPart => ['dc-voltage-source', { pos: net, neg: '0' }, { voltage }];
const r = (a: string, b: string, resistance: number): BenchPart => ['resistor', { a, b }, { resistance }];
const c = (a: string, b: string, capacitance: number, initialVoltage?: number): BenchPart => [
  'capacitor',
  { a, b },
  { capacitance, ...(initialVoltage === undefined ? {} : { initialVoltage }) },
];

/** `after` anından sonraki yükselen geçişlerin ortalama frekansı. */
function frequency(run: TransientSolution, net: string, level: number, after = 0): number {
  const wave = run.wave(`v(${net})`);
  const edges: number[] = [];
  for (let i = 1; i < wave.length; i++) {
    const [t0, t1] = [run.time[i - 1] as number, run.time[i] as number];
    const [a, b] = [wave[i - 1] as number, wave[i] as number];
    if (t0 >= after && a < level && b >= level) edges.push(t0 + ((t1 - t0) * (level - a)) / (b - a));
  }
  if (edges.length < 2) return 0;
  return (edges.length - 1) / ((edges.at(-1) as number) - (edges[0] as number));
}

function range(run: TransientSolution, net: string, after = 0): { min: number; max: number } {
  const wave = run.wave(`v(${net})`).filter((_, index) => (run.time[index] as number) >= after);
  return { min: Math.min(...wave), max: Math.max(...wave) };
}

describe('TL431', () => {
  it('katot gerilimini V_ref(1 + R1/R2) değerine getirir', () => {
    const circuit = bench({
      V1: dc('in', 12),
      RS: r('in', 'k', 1000),
      R1: r('k', 'ref', 10e3),
      R2: r('ref', '0', 10e3),
      U1: ['tl431', { cathode: 'k', ref: 'ref', anode: '0' }],
    }).dc();
    expect(circuit.v('k')).toBeCloseTo(2 * 2.495 + 2e-6 * 10e3, 2);
    expect(circuit.output.snapshot?.components.U1?.state?.regulating).toBe(true);
  });

  it('REF eşiğin altındayken iletmez', () => {
    const circuit = bench({ V1: dc('in', 2), RS: r('in', 'k', 1000), U1: ['tl431', { cathode: 'k', ref: 'k', anode: '0' }] }).dc();
    expect(circuit.v('k')).toBeGreaterThan(1.3);
    expect(circuit.v('k')).toBeLessThan(2);
  });
});

describe('Akım ölçümü', () => {
  it.each([2, -3])('ACS712: %d A için V_CC/2 + 0,185·I', (amps) => {
    const circuit = bench({
      V1: dc('vcc', 5),
      I1: ['dc-current-source', { pos: 'load', neg: '0' }, { current: amps }],
      U1: ['acs712', { ipp: 'load', ipn: '0', gnd: '0', vcc: 'vcc', out: 'out' }],
      RL: r('out', '0', 100e3),
    }).dc();
    const measured = Math.abs(circuit.v('out') - 2.5);
    expect(measured).toBeCloseTo(0.185 * Math.abs(amps), 3);
    expect(Math.abs(circuit.output.snapshot?.components.U1?.quantities?.['hall.primaryCurrent'] ?? 0)).toBeCloseTo(Math.abs(amps), 3);
  });

  it('INA169: V_O = I_S·R_S·R_L·1 mA/V', () => {
    const circuit = bench({
      V1: dc('vcc', 5),
      V2: dc('bus', 12),
      RS: r('bus', 'load', 0.1),
      RL: r('load', '0', 11.9),
      U1: ['ina169', { vp: 'vcc', vinp: 'bus', vinn: 'load', gnd: '0', out: 'out' }],
      RO: r('out', '0', 10e3),
    }).dc();
    expect(circuit.v('out')).toBeCloseTo(1, 2);
  });
});

describe('AD633', () => {
  it('W = X·Y/10 + Z ve raylara 2 V kala kırpılır', () => {
    const circuit = (x: number, y: number): number =>
      bench({
        VP: dc('p', 15),
        VN: dc('n', -15),
        VX: dc('x', x),
        VY: dc('y', y),
        VZ: dc('z', 1),
        U1: ['ad633', { x1: 'x', x2: '0', y1: 'y', y2: '0', z: 'z', w: 'w', pvs: 'p', nvs: 'n' }],
        RL: r('w', '0', 10e3),
      })
        .dc()
        .v('w');
    expect(circuit(4, -5)).toBeCloseTo(-1, 2);
    expect(circuit(10, 10)).toBeCloseTo(11, 1);
    expect(circuit(15, 15)).toBeCloseTo(13, 1);
  });
});

describe('Geçiş iletkenliği yükselteçleri', () => {
  it('CA3080: çıkış akımı I_ABC·tanh(V_D/2V_T)', () => {
    const difference = 10e-3;
    const solution = bench({
      VP: dc('p', 12),
      VN: dc('n', -12),
      VD: dc('in', difference),
      RB: r('0', 'abc', 113.5e3),
      U1: ['ca3080', { inp: 'in', inn: '0', vn: 'n', vp: 'p', bias: 'abc', out: 'out' }],
      RL: r('out', '0', 10e3),
    }).dc();
    const bias = (0 - solution.v('abc')) / 113.5e3;
    expect(bias).toBeCloseTo(100e-6, 5);
    expect(solution.v('out')).toBeCloseTo(bias * Math.tanh(difference / (2 * THERMAL_VOLTAGE)) * 10e3, 2);
  });

  it('LM13700: her kat kendi kutuplama akımıyla çalışır, tampon çıkışı izler', () => {
    const solution = bench({
      VP: dc('p', 12),
      VN: dc('n', -12),
      VD: dc('in', 20e-3),
      RA: r('p', 'ba', 228e3),
      RB: r('p', 'bb', 114e3),
      U1: [
        'lm13700',
        {
          vp: 'p', vn: 'n', bias_a: 'ba', bias_b: 'bb', inp_a: 'in', inn_a: '0', inp_b: '0', inn_b: 'in',
          out_a: 'oa', out_b: 'ob', buf_in_a: 'oa', buf_out_a: 'fa',
        },
      ],
      LA: r('oa', '0', 30e3),
      LB: r('ob', '0', 10e3),
      LE: r('fa', 'n', 10e3),
    }).dc();
    const share = Math.tanh(20e-3 / (2 * THERMAL_VOLTAGE));
    const [first, second] = [(12 - solution.v('ba')) / 228e3, (12 - solution.v('bb')) / 114e3];
    expect(second / first).toBeCloseTo(2, 1);
    expect(solution.v('oa')).toBeCloseTo(first * share * 30e3, 1);
    expect(solution.v('ob')).toBeCloseTo(-second * share * 10e3, 1);
    expect(solution.v('oa') - solution.v('fa')).toBeGreaterThan(1);
    expect(solution.v('oa') - solution.v('fa')).toBeLessThan(1.5);
  });

  it('MC1496: taşıyıcı yön değiştirince işaret yön değiştirir', () => {
    const output = (carrier: number, signal: number): number => {
      const solution = bench({
        VP: dc('vcc', 12),
        VE: dc('vee', -8),
        VC: dc('cc', 6),
        VX: ['dc-voltage-source', { pos: 'cp', neg: 'cc' }, { voltage: carrier }],
        VS: dc('sp', signal),
        U1: [
          'mc1496',
          { sigp: 'sp', sign: '0', gain_2: 'g2', gain_3: 'g3', bias: 'b', outp: 'op', outn: 'on', carp: 'cp', carn: 'cc', vee: 'vee' },
        ],
        RE: r('g2', 'g3', 1000),
        RB: r('0', 'b', 6.8e3),
        R1: r('vcc', 'op', 3.9e3),
        R2: r('vcc', 'on', 3.9e3),
      }).dc();
      return solution.v('op') - solution.v('on');
    };
    const forward = output(0.3, 0.2);
    expect(output(-0.3, 0.2)).toBeCloseTo(-forward, 2);
    expect(output(0.3, -0.2)).toBeCloseTo(-forward, 2);
    // Fark kazancı ≈ 2·R_L/(R_E + 2r_e) (tam açılmış taşıyıcı).
    expect(Math.abs(forward) / 0.2).toBeGreaterThan(5.5);
    expect(Math.abs(forward) / 0.2).toBeLessThan(7.8);
  });
});

describe('LM311', () => {
  const circuit = (input: number, strobe = false) =>
    bench({
      VP: dc('vp', 5),
      VR: dc('ref', 2.5),
      VI: dc('in', input),
      U1: ['lm311', { emit: '0', inp: 'in', inn: 'ref', vn: '0', vp: 'vp', out: 'out', ...(strobe ? { strobe: 's' } : {}) }],
      RP: r('vp', 'out', 1000),
      ...(strobe ? { RS: r('s', '0', 1000) } : {}),
    }).dc();

  it('IN+ < IN− iken çıkış transistörü iletir', () => {
    expect(circuit(2.4).v('out')).toBeLessThan(0.1);
    expect(circuit(2.6).v('out')).toBeCloseTo(5, 2);
  });

  it('STROBE çekilince çıkış kesilir', () => {
    expect(circuit(2.4, true).v('out')).toBeGreaterThan(4.9);
  });
});

describe('LM331', () => {
  it('f = V_IN/2,09 · R_S/R_L · 1/(R_t·C_t)', () => {
    const [rt, ct, rs, rl, vin] = [6.8e3, 10e-9, 14.2e3, 100e3, 5];
    const run = bench({
      VS: dc('vs', 15),
      VI: dc('vin', vin),
      RI: r('vin', 'cin', 100e3),
      CI: c('cin', '0', 1e-9),
      RT: r('vs', 'rc', rt),
      CT: c('rc', '0', ct),
      RS: r('iref', '0', rs),
      RL: r('iout', '0', rl),
      CL: c('iout', '0', 100e-9),
      RP: r('vs', 'fout', 10e3),
      U1: ['lm331', { iout: 'iout', threshold: 'iout', iref: 'iref', fout: 'fout', gnd: '0', rc: 'rc', cin: 'cin', vs: 'vs' }],
    }).tran(20e-3, { maxStep: 10e-6 });
    const expected = (vin / 2.09) * (rs / rl) * (1 / (rt * ct));
    expect(frequency(run, 'fout', 7, 8e-3) / expected).toBeGreaterThan(0.95);
    expect(frequency(run, 'fout', 7, 8e-3) / expected).toBeLessThan(1.05);
  });
});

describe('LM3914', () => {
  const circuit = (volts: number, bar: boolean, scale = 'linear') => {
    const leds = Array.from({ length: 10 }, (_, k) => k + 1);
    return bench({
      VP: dc('vp', 5),
      VS: dc('sig', volts),
      R1: r('ref', '0', 1.25e3),
      U1: [
        'lm3914',
        {
          vp: 'vp', vn: '0', rlo: '0', rhi: 'ref', ref_out: 'ref', ref_adj: '0', sig: 'sig', mode: bar ? 'vp' : 'open',
          ...Object.fromEntries(leds.map((k) => [`led${k}`, `l${k}`])),
        },
        { scale },
      ],
      ...Object.fromEntries(leds.map((k): [string, BenchPart] => [`D${k}`, ['led', { anode: 'vp', cathode: `l${k}` }]])),
    }).dc();
  };
  const lit = (solution: ReturnType<typeof circuit>): number[] =>
    Array.from({ length: 10 }, (_, k) => k + 1).filter((k) => solution.i(`D${k}`, 'anode') > 1e-3);

  it('çubuk kipinde eşiği geçen bütün LED\'ler, nokta kipinde yalnızca sonuncusu yanar', () => {
    const bar = circuit(0.55, true);
    expect(lit(bar)).toEqual([1, 2, 3, 4]);
    expect(bar.i('D1', 'anode')).toBeCloseTo(10 * (1.25 / 1.25e3 + 1.25 / 12e3), 3);
    expect(bar.output.snapshot?.components.U1?.state?.level).toBe(4);
    expect(lit(circuit(0.55, false))).toEqual([4]);
  });

  it('LM3915: kademeler 3 dB aralıklıdır', () => {
    // Tam ölçeğin −7 dB'i: 7 kademe (−27 … −9 dB) aşılmıştır.
    expect(lit(circuit(1.25 * 10 ** (-7 / 20), true, 'log'))).toHaveLength(7);
  });
});

describe('LM567', () => {
  const [rt, ct] = [10e3, 100e-9];
  const centre = 1 / (1.1 * rt * ct);
  const circuit = (tone: number) =>
    bench({
      VP: dc('vp', 5),
      VS: ['ac-voltage-source', { pos: 'src', neg: '0' }, { amplitude: 0.2, frequency: tone }],
      CC: c('src', 'in', 1e-6),
      RT: r('rt', 'ct', rt),
      CT: c('ct', '0', ct),
      C2: c('loop', '0', 1e-6),
      C3: c('of', '0', 2.2e-6),
      RL: r('vp', 'out', 10e3),
      U1: ['lm567', { cout: 'of', cloop: 'loop', in: 'in', vp: 'vp', rt: 'rt', ct: 'ct', gnd: '0', out: 'out' }],
    }).tran(80e-3, { maxStep: 40e-6 });

  it('serbest osilatör 1/(1,1·R1·C1) frekansındadır, merkezdeki ton algılanır', () => {
    const run = circuit(centre);
    expect(frequency(run, 'rt', 2.5, 40e-3) / centre).toBeCloseTo(1, 1);
    expect(run.at('v(out)', 79e-3)).toBeLessThan(0.5);
    expect(run.output.snapshot?.components.U1?.state?.toneDetected).toBe(true);
  });

  it('bant dışındaki ton algılanmaz', () => {
    const run = circuit(centre * 1.6);
    expect(run.at('v(out)', 79e-3)).toBeGreaterThan(4.5);
  });
});

describe('İşaret üreteçleri', () => {
  it('ICL8038: R_A = R_B iken f = 0,33/(R·C), üçgen 1/3 V_S, sinüs 0,22 V_S', () => {
    const [ra, ct] = [10e3, 10e-9];
    const run = bench({
      VP: dc('vp', 12),
      RA: r('vp', 'd4', ra),
      RB: r('vp', 'd5', ra),
      CT: c('tc', '0', ct, 0),
      RP: r('vp', 'sq', 10e3),
      U1: [
        'icl8038',
        { vp: 'vp', vn: '0', duty_4: 'd4', duty_5: 'd5', fm_bias: 'fm', fm_sweep: 'fm', timing_c: 'tc', square: 'sq', triangle: 'tri', sine: 'sin' },
      ],
      R1: r('tri', '0', 100e3),
      R2: r('sin', '0', 1e6),
    }).tran(2e-3, { maxStep: 2e-6, startMode: 'initial-conditions' });
    const measured = frequency(run, 'sq', 6, 0.6e-3);
    expect(measured / (0.33 / (ra * ct))).toBeGreaterThan(0.95);
    expect(measured / (0.33 / (ra * ct))).toBeLessThan(1.05);
    const triangle = range(run, 'tri', 0.6e-3);
    expect(triangle.max - triangle.min).toBeCloseTo(4, 0);
    const sine = range(run, 'sin', 0.6e-3);
    expect(sine.max - sine.min).toBeCloseTo(0.22 * 12, 0);
  });

  it('XR2206: f = 1/(R·C), FSK girişi alçakken ikinci direnç seçilir', () => {
    const build = (fsk: string) =>
      bench({
        VP: dc('vp', 12),
        CT: c('c1', 'c2', 10e-9, 0),
        R1: r('t1', '0', 10e3),
        R2: r('t2', '0', 20e3),
        RM: r('ref', 'mo', 50e3),
        VR: dc('ref', 6),
        RS: r('w1', 'w2', 200),
        RL: r('vp', 'sy', 10e3),
        U1: [
          'xr2206',
          { vcc: 'vp', gnd: '0', amsi: '0', tc1: 'c1', tc2: 'c2', tr1: 't1', tr2: 't2', mo: 'mo', sto: 'out', synco: 'sy', wavea1: 'w1', wavea2: 'w2', fski: fsk },
        ],
        RO: r('out', '0', 100e3),
      }).tran(1.5e-3, { maxStep: 2e-6, startMode: 'initial-conditions' });
    const run = build('open');
    expect(frequency(run, 'sy', 6, 0.5e-3) / (1 / (10e3 * 10e-9))).toBeCloseTo(1, 1);
    const sine = range(run, 'out', 0.5e-3);
    // MO genliği 60 mV/kΩ · 50 kΩ = 3 V tepe.
    expect((sine.max - sine.min) / 2).toBeCloseTo(3, 0);
    expect(frequency(build('0'), 'sy', 6, 0.5e-3) / (1 / (20e3 * 10e-9))).toBeCloseTo(1, 1);
  });
});

describe('PT2399', () => {
  it('gecikme R6 ile belirlenir: 11,46·R6[kΩ] + 29,7 ms', () => {
    const resistance = 5e3;
    const run = bench({
      VP: dc('vcc', 5),
      VS: ['dc-voltage-source', { pos: 'src', neg: 'ref' }, { waveform: 'pulse', low: 0, high: 0.5, delay: 10e-3, width: 200e-3, period: 1, riseTime: 1e-4, fallTime: 1e-4 }],
      R6: r('vco', '0', resistance),
      RA: r('src', 'fin', 10e3),
      RB: r('fin', 'fout', 10e3),
      U1: [
        'pt2399',
        { vcc: 'vcc', ref: 'ref', agnd: '0', dgnd: '0', vco: 'vco', lpf1_in: 'fin', lpf1_out: 'fout', op1_in: 'i1', op1_out: 'o1', op2_in: 'i2', op2_out: 'o2', cc0: 'k0', cc1: 'k1' },
      ],
      C0: c('k0', '0', 100e-9),
      C1: c('k1', '0', 100e-9),
    }).tran(150e-3, { maxStep: 100e-6 });
    const wave = run.wave('v(o2)');
    const index = wave.findIndex((value, at) => (run.time[at] as number) > 12e-3 && value < 2.25);
    const delay = (run.time[index] as number) - 10e-3;
    expect(delay * 1e3).toBeCloseTo(11.46 * 5 + 29.7, 0);
  });
});
