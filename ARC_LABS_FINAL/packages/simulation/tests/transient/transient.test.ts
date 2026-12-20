/**
 * Geçici durum analizi: bilinen analitik çözümlerle karşılaştırma.
 */

import { describe, expect, it } from 'vitest';
import { WaveformRecorder } from '../../src/analysis/transient/waveformRecorder.ts';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import {
  evaluateWaveform,
  nextWaveformBreakpoint,
  normalizeWaveform,
  squareWave,
} from '../../src/models/elements/waveform.ts';
import type { WaveformSpec } from '../../src/models/elements/waveform.ts';
import { codes, recordAccuracy, solveTransient } from '../helpers/harness.ts';
import type { TransientSolution } from '../helpers/harness.ts';
import { solveDiodeResistor, vtAt } from '../helpers/reference.ts';

const SUITE = 'transient';
const VT25 = vtAt(25);

/** Dalga biçimi ile analitik işlev arasındaki en büyük mutlak fark (saklanan tüm örneklerde). */
function maxError(solution: TransientSolution, id: string, reference: (t: number) => number, from = 0): number {
  const values = solution.wave(id);
  let worst = 0;
  for (let k = 0; k < solution.time.length; k++) {
    const t = solution.time[k] as number;
    if (t < from) continue;
    worst = Math.max(worst, Math.abs((values[k] as number) - reference(t)));
  }
  return worst;
}

describe('dalga biçimi tanımları', () => {
  it('darbe, kare, üçgen, sinüs ve PWL değerleri', () => {
    const pulse = normalizeWaveform({ type: 'pulse', low: 0, high: 5, delay: 1, rise: 0.1, fall: 0.2, width: 0.5, period: 2 });
    expect(evaluateWaveform(pulse, 0.5)).toBe(0);
    expect(evaluateWaveform(pulse, 1.05)).toBeCloseTo(2.5, 12);
    expect(evaluateWaveform(pulse, 1.3)).toBe(5);
    expect(evaluateWaveform(pulse, 1.7)).toBeCloseTo(2.5, 12);
    expect(evaluateWaveform(pulse, 2.5)).toBe(0);
    expect(evaluateWaveform(pulse, 3.05)).toBeCloseTo(2.5, 12); // ikinci periyot
    expect(nextWaveformBreakpoint(pulse, 0)).toBe(1);
    expect(nextWaveformBreakpoint(pulse, 1)).toBeCloseTo(1.1, 12);
    expect(nextWaveformBreakpoint(pulse, 1.1)).toBeCloseTo(1.6, 12);
    expect(nextWaveformBreakpoint(pulse, 1.6)).toBeCloseTo(1.8, 12);
    expect(nextWaveformBreakpoint(pulse, 1.8)).toBeCloseTo(3, 12);

    const square = squareWave(2.5, 2.5, 1000, 0.25);
    // %50 geçiş noktaları arasındaki yüksek süre = görev oranı · periyot
    const period = 1e-3;
    let high = 0;
    const samples = 200_000;
    for (let k = 0; k < samples; k++) if (evaluateWaveform(square, (k / samples) * period) > 2.5) high++;
    expect(high / samples).toBeCloseTo(0.25, 4);

    const triangle = normalizeWaveform({ type: 'triangle', offset: 1, amplitude: 2, frequency: 10 });
    expect(evaluateWaveform(triangle, 0)).toBeCloseTo(1, 12);
    expect(evaluateWaveform(triangle, 0.025)).toBeCloseTo(3, 12); // tepe: çeyrek periyot
    expect(evaluateWaveform(triangle, 0.05)).toBeCloseTo(1, 12);
    expect(evaluateWaveform(triangle, 0.075)).toBeCloseTo(-1, 12);
    expect(nextWaveformBreakpoint(triangle, 0)).toBeCloseTo(0.025, 12);
    expect(nextWaveformBreakpoint(triangle, 0.025)).toBeCloseTo(0.075, 12);

    const sine: WaveformSpec = normalizeWaveform({ type: 'sine', offset: 1, amplitude: 2, frequency: 50, phaseDeg: 90 });
    expect(evaluateWaveform(sine, 0)).toBeCloseTo(3, 12);
    expect(evaluateWaveform(sine, 0.005)).toBeCloseTo(1, 12);
    expect(evaluateWaveform(sine, 0.01)).toBeCloseTo(-1, 12);

    const pwl = normalizeWaveform({ type: 'pwl', points: [[0, 0], [1, 2], [3, -2]] });
    expect(evaluateWaveform(pwl, -1)).toBe(0);
    expect(evaluateWaveform(pwl, 0.5)).toBe(1);
    expect(evaluateWaveform(pwl, 2)).toBe(0);
    expect(evaluateWaveform(pwl, 10)).toBe(-2);
    expect(nextWaveformBreakpoint(pwl, 0)).toBe(1);
    expect(nextWaveformBreakpoint(pwl, 3)).toBe(Number.POSITIVE_INFINITY);
  });

  it('geçersiz dalga biçimi tanımlarını reddeder', () => {
    expect(() => normalizeWaveform({ type: 'pulse', low: 0, high: 1, delay: 0, rise: 0, fall: 0, width: 1, period: 0 })).toThrow();
    expect(() => normalizeWaveform({ type: 'pulse', low: 0, high: 1, delay: 0, rise: 1, fall: 1, width: 1, period: 1 })).toThrow();
    expect(() => normalizeWaveform({ type: 'sine', offset: 0, amplitude: 1, frequency: -5 })).toThrow();
    expect(() => normalizeWaveform({ type: 'pwl', points: [[0, 0], [0, 1]] })).toThrow();
    expect(() => normalizeWaveform({ type: 'triangle', offset: 0, amplitude: 1, frequency: 10, symmetry: 1 })).toThrow();
    expect(() => normalizeWaveform({ type: 'dc', value: Number.NaN })).toThrow();
    expect(() => squareWave(0, 1, 1000, 1.5)).toThrow();
  });
});

describe('RC devresi', () => {
  const R = 1000;
  const C1 = 1e-6;
  const TAU = R * C1;

  function charging(extra: Record<string, number> = {}) {
    return new ProjectBuilder('rc-charge')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: R })
      .add('C1', 'capacitor', { capacitance: C1, initialVoltage: 0, ...extra })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
  }

  it('yüklenme: bir zaman sabitinde son değerin %63,2 sine ulaşır', () => {
    const solution = solveTransient(charging(), { stopTime: 5 * TAU }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }] });
    expect(solution.output.ok).toBe(true);
    expect(solution.output.startMode).toBe('initial-conditions');
    const atTau = solution.at('v(out)', TAU);
    recordAccuracy(SUITE, 'RC yüklenme: V(τ)/V∞', 1 - Math.exp(-1), atTau / 5, { relative: 1e-3, source: '1 − e⁻¹ = 0,63212' });
    recordAccuracy(SUITE, 'RC yüklenme: V(5τ)', 5 * (1 - Math.exp(-5)), solution.at('v(out)', 5 * TAU), { relative: 1e-3, unit: 'V', source: 'V(1 − e^(−t/τ))' });
    recordAccuracy(SUITE, 'RC yüklenme: en büyük hata (tüm dalga)', 0, maxError(solution, 'v(out)', (t) => 5 * (1 - Math.exp(-t / TAU))), {
      absolute: 5e-3,
      unit: 'V',
      source: 'V(1 − e^(−t/τ))',
    });
    // t = 0⁺ anında kondansatör boş, akım V/R
    expect(solution.wave('v(out)')[0]).toBeCloseTo(0, 6);
    expect(solution.time[0]).toBe(0);
    expect(solution.output.convergence.acceptedSteps).toBeGreaterThan(20);
  });

  it('sıkı toleransla hata küçülür (yakınsama derecesi)', () => {
    const loose = solveTransient(charging(), { stopTime: 5 * TAU }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }], numerical: { lteReltol: 1e-2 } });
    const tight = solveTransient(charging(), { stopTime: 5 * TAU }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }], numerical: { lteReltol: 1e-5, lteAbstol: 1e-8 } });
    const reference = (t: number): number => 5 * (1 - Math.exp(-t / TAU));
    const looseError = maxError(loose, 'v(out)', reference);
    const tightError = maxError(tight, 'v(out)', reference);
    recordAccuracy(SUITE, 'RC yüklenme (lteReltol = 1e-5): en büyük hata', 0, tightError, { absolute: 5e-4, unit: 'V', source: 'V(1 − e^(−t/τ))' });
    expect(tightError).toBeLessThan(looseError);
    expect((tight.output.convergence.acceptedSteps ?? 0)).toBeGreaterThan(loose.output.convergence.acceptedSteps ?? 0);
  });

  it('sabit adımlı yamuk ve geri Euler: hata dereceleri (h² ve h)', () => {
    const run = (method: 'trapezoidal' | 'backward-euler', timeStep: number): number => {
      const solution = solveTransient(
        charging(),
        { stopTime: 3 * TAU, timeStep, adaptive: false, method },
        { probes: [{ kind: 'node-voltage', nodeId: 'out' }] },
      );
      return Math.abs(solution.at('v(out)', 3 * TAU) - 5 * (1 - Math.exp(-3)));
    };
    const trapCoarse = run('trapezoidal', TAU / 20);
    const trapFine = run('trapezoidal', TAU / 40);
    const eulerCoarse = run('backward-euler', TAU / 20);
    const eulerFine = run('backward-euler', TAU / 40);
    // Adım yarıya inince: yamuk hatası ~4 kat, geri Euler hatası ~2 kat azalır.
    recordAccuracy(SUITE, 'yamuk kuralı yakınsama derecesi', 2, Math.log2(trapCoarse / trapFine), { absolute: 0.3, source: 'O(h²)' });
    recordAccuracy(SUITE, 'geri Euler yakınsama derecesi', 1, Math.log2(eulerCoarse / eulerFine), { absolute: 0.15, source: 'O(h)' });
    expect(trapFine).toBeLessThan(eulerFine);
  });

  it('boşalma: V(t) = V0·e^(−t/τ)', () => {
    const project = new ProjectBuilder('rc-discharge')
      .add('R1', 'resistor', { resistance: R })
      .add('C1', 'capacitor', { capacitance: C1, initialVoltage: 5 })
      .connect('out', ['R1.a', 'C1.pos'])
      .ground(['R1.b', 'C1.neg'])
      .build();
    const solution = solveTransient(project, { stopTime: 5 * TAU }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }, { kind: 'component-current', componentId: 'R1', pinId: 'a' }] });
    expect(solution.output.ok).toBe(true);
    recordAccuracy(SUITE, 'RC boşalma: V(τ)/V0', Math.exp(-1), solution.at('v(out)', TAU) / 5, { relative: 1e-3, source: 'e⁻¹ = 0,36788' });
    recordAccuracy(SUITE, 'RC boşalma: en büyük hata', 0, maxError(solution, 'v(out)', (t) => 5 * Math.exp(-t / TAU)), { absolute: 5e-3, unit: 'V', source: 'V0·e^(−t/τ)' });
    // Başlangıç akımı V0/R
    recordAccuracy(SUITE, 'RC boşalma: I(0⁺)', 5e-3, solution.wave('i(R1.a)')[0] as number, { relative: 1e-6, unit: 'A', source: 'V0/R' });
  });

  it('çalışma noktasından başlangıç: DC kaynakla geçici durum oluşmaz', () => {
    const project = new ProjectBuilder('rc-steady')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: R })
      .add('C1', 'capacitor', { capacitance: C1 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const solution = solveTransient(project, { stopTime: 2 * TAU }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }] });
    expect(solution.output.startMode).toBe('operating-point');
    expect(maxError(solution, 'v(out)', () => 5)).toBeLessThan(1e-9);
  });

  it('sinüs kaynağı: geçici + kalıcı durum tam çözümü', () => {
    const frequency = 1 / (2 * Math.PI * TAU); // kesim frekansı
    const omega = 2 * Math.PI * frequency;
    const project = new ProjectBuilder('rc-sine')
      .add('V1', 'ac-voltage-source', { amplitude: 2, frequency })
      .add('R1', 'resistor', { resistance: R })
      .add('C1', 'capacitor', { capacitance: C1 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const solution = solveTransient(project, { stopTime: 6 / frequency }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }] });
    const wt = omega * TAU;
    const reference = (t: number): number =>
      (2 / (1 + wt * wt)) * (Math.sin(omega * t) - wt * Math.cos(omega * t) + wt * Math.exp(-t / TAU));
    recordAccuracy(SUITE, 'RC sinüs yanıtı: en büyük hata', 0, maxError(solution, 'v(out)', reference), {
      absolute: 4e-3,
      unit: 'V',
      source: 'A/(1+ω²τ²)·[sin ωt − ωτ cos ωt + ωτ e^(−t/τ)]',
    });
    // Kalıcı durumda genlik A/√2
    let peak = 0;
    const values = solution.wave('v(out)');
    for (let k = 0; k < values.length; k++) {
      if ((solution.time[k] as number) > 4 / frequency) peak = Math.max(peak, Math.abs(values[k] as number));
    }
    recordAccuracy(SUITE, 'RC sinüs yanıtı: kalıcı durum genliği', 2 * Math.SQRT1_2, peak, { relative: 2e-3, unit: 'V', source: 'A/√2 (f = fc)' });
  });

  it('kare dalga: periyodik kalıcı durumda uç değerler', () => {
    const frequency = 500; // T = 2 ms = 2τ
    const period = 1 / frequency;
    const project = new ProjectBuilder('rc-square')
      .add('V1', 'voltage-source', { waveform: 'square', amplitude: 2.5, offset: 2.5, frequency, riseTime: 1e-7, fallTime: 1e-7 })
      .add('R1', 'resistor', { resistance: R })
      .add('C1', 'capacitor', { capacitance: C1 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const solution = solveTransient(project, { stopTime: 12 * period }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }, { kind: 'node-voltage', nodeId: 'in' }] });
    expect(solution.output.ok).toBe(true);
    const decay = Math.exp(-period / (2 * TAU));
    const expectedMax = 5 / (1 + decay);
    const expectedMin = (5 * decay) / (1 + decay);
    let max = Number.NEGATIVE_INFINITY;
    let min = Number.POSITIVE_INFINITY;
    const values = solution.wave('v(out)');
    for (let k = 0; k < values.length; k++) {
      if ((solution.time[k] as number) < 9 * period) continue;
      max = Math.max(max, values[k] as number);
      min = Math.min(min, values[k] as number);
    }
    recordAccuracy(SUITE, 'RC kare dalga: kalıcı durum tepe', expectedMax, max, { relative: 2e-3, unit: 'V', source: 'V/(1 + e^(−T/2τ))' });
    recordAccuracy(SUITE, 'RC kare dalga: kalıcı durum çukur', expectedMin, min, { relative: 2e-3, unit: 'V', source: 'V·e^(−T/2τ)/(1 + e^(−T/2τ))' });
    // Kaynak dalga biçimi 0–5 V arasında ve kenarlar kırılma noktalarında yakalanmış olmalı.
    const input = solution.wave('v(in)');
    expect(Math.max(...input)).toBeCloseTo(5, 9);
    expect(Math.min(...input)).toBeCloseTo(0, 9);
  });
});

describe('RL devresi', () => {
  const R = 100;
  const L = 0.1;
  const TAU = L / R;

  it('basamak yanıtı: i(t) = (V/R)(1 − e^(−tR/L))', () => {
    const project = new ProjectBuilder('rl-step')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('R1', 'resistor', { resistance: R })
      .add('L1', 'inductor', { inductance: L, initialCurrent: 0 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'L1.a'])
      .ground(['V1.neg', 'L1.b'])
      .build();
    const solution = solveTransient(
      project,
      { stopTime: 5 * TAU },
      { probes: [{ kind: 'component-current', componentId: 'L1', pinId: 'a' }, { kind: 'node-voltage', nodeId: 'out' }] },
    );
    expect(solution.output.ok).toBe(true);
    recordAccuracy(SUITE, 'RL basamak: i(τ)/i∞', 1 - Math.exp(-1), solution.at('i(L1.a)', TAU) / 0.1, { relative: 1e-3, source: '1 − e⁻¹' });
    recordAccuracy(SUITE, 'RL basamak: en büyük akım hatası', 0, maxError(solution, 'i(L1.a)', (t) => 0.1 * (1 - Math.exp(-t / TAU))), {
      absolute: 1e-4,
      unit: 'A',
      source: '(V/R)(1 − e^(−t/τ))',
    });
    // Bobin gerilimi: v_L = V·e^(−t/τ); t = 0⁺ da tüm kaynak gerilimi bobin üzerinde
    recordAccuracy(SUITE, 'RL basamak: v_L(0⁺)', 10, solution.wave('v(out)')[0] as number, { relative: 1e-6, unit: 'V', source: 'V' });
    recordAccuracy(SUITE, 'RL basamak: en büyük gerilim hatası', 0, maxError(solution, 'v(out)', (t) => 10 * Math.exp(-t / TAU)), {
      absolute: 2e-2,
      unit: 'V',
      source: 'V·e^(−t/τ)',
    });
  });

  it('başlangıç akımlı bobinin dirençten boşalması', () => {
    const project = new ProjectBuilder('rl-decay')
      .add('R1', 'resistor', { resistance: R })
      .add('L1', 'inductor', { inductance: L, initialCurrent: 0.5 })
      .connect('n', ['R1.a', 'L1.b'])
      .ground(['R1.b', 'L1.a'])
      .build();
    const solution = solveTransient(project, { stopTime: 4 * TAU }, { probes: [{ kind: 'component-current', componentId: 'L1', pinId: 'a' }] });
    recordAccuracy(SUITE, 'RL boşalma: en büyük hata', 0, maxError(solution, 'i(L1.a)', (t) => 0.5 * Math.exp(-t / TAU)), {
      absolute: 5e-4,
      unit: 'A',
      source: 'I0·e^(−tR/L)',
    });
  });
});

describe('RLC devresi', () => {
  it('az sönümlü seri RLC basamak yanıtı', () => {
    const R = 20;
    const L = 10e-3;
    const C1 = 1e-6;
    const alpha = R / (2 * L);
    const omega0 = 1 / Math.sqrt(L * C1);
    const omegaD = Math.sqrt(omega0 * omega0 - alpha * alpha);
    const project = new ProjectBuilder('rlc-step')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: R })
      .add('L1', 'inductor', { inductance: L, initialCurrent: 0 })
      .add('C1', 'capacitor', { capacitance: C1, initialVoltage: 0 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('n1', ['R1.b', 'L1.a'])
      .connect('out', ['L1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const stopTime = 8 / alpha;
    const solution = solveTransient(project, { stopTime }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }] });
    expect(solution.output.ok).toBe(true);
    const reference = (t: number): number =>
      5 * (1 - Math.exp(-alpha * t) * (Math.cos(omegaD * t) + (alpha / omegaD) * Math.sin(omegaD * t)));
    recordAccuracy(SUITE, 'RLC basamak: en büyük hata', 0, maxError(solution, 'v(out)', reference), {
      absolute: 2e-2,
      unit: 'V',
      source: 'V[1 − e^(−αt)(cos ωd t + (α/ωd) sin ωd t)]',
    });
    // İlk tepe: t = π/ωd, aşım = e^(−απ/ωd)
    const peakTime = Math.PI / omegaD;
    recordAccuracy(SUITE, 'RLC basamak: ilk tepe değeri', 5 * (1 + Math.exp((-alpha * Math.PI) / omegaD)), solution.at('v(out)', peakTime), {
      relative: 3e-3,
      unit: 'V',
      source: 'V(1 + e^(−απ/ωd))',
    });
    // Salınım periyodu: ardışık yukarı yönlü 5 V geçişlerinden
    const values = solution.wave('v(out)');
    const crossings: number[] = [];
    for (let k = 1; k < values.length; k++) {
      const a = (values[k - 1] as number) - 5;
      const b = (values[k] as number) - 5;
      if (a < 0 && b >= 0) {
        const t0 = solution.time[k - 1] as number;
        const t1 = solution.time[k] as number;
        crossings.push(t0 + ((t1 - t0) * -a) / (b - a));
      }
    }
    expect(crossings.length).toBeGreaterThanOrEqual(3);
    const measuredPeriod = ((crossings[2] as number) - (crossings[0] as number)) / 2;
    recordAccuracy(SUITE, 'RLC basamak: sönümlü salınım periyodu', (2 * Math.PI) / omegaD, measuredPeriod, { relative: 2e-3, unit: 's', source: '2π/ωd' });
  });

  it('kayıpsız LC salınımı: frekans ve enerji korunumu', () => {
    const L = 1e-3;
    const C1 = 1e-6;
    const omega0 = 1 / Math.sqrt(L * C1);
    const period = (2 * Math.PI) / omega0;
    const project = new ProjectBuilder('lc')
      .add('L1', 'inductor', { inductance: L, initialCurrent: 0 })
      .add('C1', 'capacitor', { capacitance: C1, initialVoltage: 1 })
      .connect('n', ['L1.a', 'C1.pos'])
      .ground(['L1.b', 'C1.neg'])
      .build();
    const solution = solveTransient(
      project,
      { stopTime: 20 * period, maxStep: period / 200 },
      { probes: [{ kind: 'node-voltage', nodeId: 'n' }, { kind: 'component-current', componentId: 'L1', pinId: 'a' }] },
    );
    expect(solution.output.ok).toBe(true);
    recordAccuracy(SUITE, 'LC salınım: en büyük hata (20 periyot)', 0, maxError(solution, 'v(n)', (t) => Math.cos(omega0 * t)), {
      absolute: 2e-2,
      unit: 'V',
      source: 'V0·cos(ω0 t)',
    });
    // Enerji: ½CV² + ½LI² sabit kalmalı (yamuk kuralı LC için enerjiyi korur).
    const voltage = solution.wave('v(n)');
    const current = solution.wave('i(L1.a)');
    const initial = 0.5 * C1;
    let worst = 0;
    for (let k = 0; k < voltage.length; k++) {
      const energy = 0.5 * C1 * (voltage[k] as number) ** 2 + 0.5 * L * (current[k] as number) ** 2;
      worst = Math.max(worst, Math.abs(energy - initial) / initial);
    }
    recordAccuracy(SUITE, 'LC salınım: göreli enerji sapması', 0, worst, { absolute: 2e-3, source: '½CV² + ½LI² = sabit' });
  });
});

describe('diyot doğrultma', () => {
  it('yarım dalga doğrultucu (dirençli yük): her anda Shockley + Lambert W çözümü', () => {
    const is = 1e-12;
    const load = 1000;
    const frequency = 50;
    const project = new ProjectBuilder('half-wave')
      .add('V1', 'ac-voltage-source', { amplitude: 10, frequency })
      .add('D1', 'diode', { is, n: 1 })
      .add('RL', 'resistor', { resistance: load })
      .connect('in', ['V1.pos', 'D1.anode'])
      .connect('out', ['D1.cathode', 'RL.a'])
      .ground(['V1.neg', 'RL.b'])
      .build();
    const solution = solveTransient(
      project,
      { stopTime: 2 / frequency },
      { probes: [{ kind: 'node-voltage', nodeId: 'out' }], numerical: { gmin: 0 } },
    );
    expect(solution.output.ok).toBe(true);
    const reference = (t: number): number => {
      const vs = 10 * Math.sin(2 * Math.PI * frequency * t);
      // Negatif yarı periyotta akım −Is'e doyar; Lambert çözümü her iki bölgede de geçerlidir.
      return solveDiodeResistor(vs, load, is, 1, VT25).current * load;
    };
    recordAccuracy(SUITE, 'yarım dalga doğrultucu: en büyük hata', 0, maxError(solution, 'v(out)', reference), {
      absolute: 1e-6,
      unit: 'V',
      source: 'Shockley + Lambert W (yarı durağan)',
    });
    const values = solution.wave('v(out)');
    const peak = Math.max(...values);
    // Tepe anı bir örnekleme noktasına denk gelmeyebilir: tolerans örnekleme aralığını yansıtır (çözüm hatası yukarıda 1e-6 V altındadır).
    recordAccuracy(SUITE, 'yarım dalga doğrultucu: örneklenen tepe çıkış', reference(1 / (4 * frequency)), peak, { relative: 1e-3, unit: 'V', source: 'Vp − Vf(Ip)' });
    expect(Math.min(...values)).toBeGreaterThan(-1e-6);
  });

  it('süzgeç kondansatörlü doğrultucu: tepe gerilimi ve dalgalanma', () => {
    const frequency = 50;
    const load = 1000;
    const capacitance = 100e-6;
    const project = new ProjectBuilder('rectifier-filter')
      .add('V1', 'ac-voltage-source', { amplitude: 10, frequency })
      .add('D1', 'diode-rectifier')
      .add('C1', 'capacitor', { capacitance })
      .add('RL', 'resistor', { resistance: load })
      .connect('in', ['V1.pos', 'D1.anode'])
      .connect('out', ['D1.cathode', 'C1.pos', 'RL.a'])
      .ground(['V1.neg', 'C1.neg', 'RL.b'])
      .build();
    const solution = solveTransient(project, { stopTime: 8 / frequency }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }] });
    expect(solution.output.ok).toBe(true);
    const values = solution.wave('v(out)');
    let max = Number.NEGATIVE_INFINITY;
    let min = Number.POSITIVE_INFINITY;
    for (let k = 0; k < values.length; k++) {
      if ((solution.time[k] as number) < 5 / frequency) continue;
      max = Math.max(max, values[k] as number);
      min = Math.min(min, values[k] as number);
    }
    // Boşalma: tepe anından sonraki iletim başlangıcına kadar V = Vp·e^(−t/RC).
    // Dalgalanma için kapalı biçimli alt/üst sınır: Vp(1 − e^(−T/RC)) (boşalma tüm periyot sürseydi).
    const upperBound = max * (1 - Math.exp(-1 / (frequency * load * capacitance)));
    const ripple = max - min;
    expect(max).toBeGreaterThan(9.0);
    expect(max).toBeLessThan(9.6);
    expect(ripple).toBeLessThan(upperBound);
    expect(ripple).toBeGreaterThan(0.75 * upperBound);
    recordAccuracy(SUITE, 'süzgeçli doğrultucu: dalgalanma / üst sınır', 0.87, ripple / upperBound, {
      absolute: 0.12,
      source: 'Vp(1 − e^(−T/RC)) üst sınırı; iletim açısı düzeltmesi',
    });
  });
});

describe('anahtarlama devreleri', () => {
  it('zamanlanmış anahtar: RC yüklenmesi kapanma anından başlar, açılınca tutulur', () => {
    const R = 1000;
    const C1 = 1e-6;
    const tau = R * C1;
    const project = new ProjectBuilder('switched-rc')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('S1', 'switch-spst', { closed: false, onResistance: 1e-3, offResistance: 1e12 })
      .add('R1', 'resistor', { resistance: R })
      .add('C1', 'capacitor', { capacitance: C1, initialVoltage: 0 })
      .connect('in', ['V1.pos', 'S1.a'])
      .connect('sw', ['S1.b', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const t1 = 1e-3;
    const t2 = 3e-3;
    const solution = solveTransient(
      project,
      {
        stopTime: 6e-3,
        events: [
          { time: t1, componentId: 'S1', state: { closed: true } },
          { time: t2, componentId: 'S1', state: { closed: false } },
        ],
      },
      { probes: [{ kind: 'node-voltage', nodeId: 'out' }] },
    );
    expect(solution.output.ok).toBe(true);
    const held = 5 * (1 - Math.exp(-(t2 - t1) / tau));
    const reference = (t: number): number => {
      if (t <= t1) return 0;
      if (t <= t2) return 5 * (1 - Math.exp(-(t - t1) / tau));
      return held; // açık anahtar: kondansatör yükünü korur (Roff = 1 TΩ)
    };
    recordAccuracy(SUITE, 'anahtarlı RC: en büyük hata', 0, maxError(solution, 'v(out)', reference), {
      absolute: 5e-3,
      unit: 'V',
      source: 'parçalı üstel çözüm',
    });
    recordAccuracy(SUITE, 'anahtarlı RC: kapanmadan τ sonra', 5 * (1 - Math.exp(-1)), solution.at('v(out)', t1 + tau), {
      relative: 1e-3,
      unit: 'V',
      source: 'V(1 − e⁻¹)',
    });
    // Olay anları örneklenmiş olmalı (kırılma noktası).
    expect(Array.from(solution.time).some((t) => Math.abs(t - t1) < 1e-15)).toBe(true);
    expect(Array.from(solution.time).some((t) => Math.abs(t - t2) < 1e-15)).toBe(true);
  });

  it('butonlu LED: basılıyken yanar, bırakılınca söner', () => {
    const project = new ProjectBuilder('button-led')
      .add('V1', 'battery', { voltage: 5 })
      .add('B1', 'push-button', {})
      .add('R1', 'resistor', { resistance: 220 })
      .add('LED1', 'led', { color: 'red' })
      .connect('vcc', ['V1.pos', 'B1.a'])
      .connect('n1', ['B1.b', 'R1.a'])
      .connect('a', ['R1.b', 'LED1.anode'])
      .ground(['V1.neg', 'LED1.cathode'])
      .build();
    const solution = solveTransient(
      project,
      {
        stopTime: 0.03,
        events: [
          { time: 0.01, componentId: 'B1', state: { pressed: true } },
          { time: 0.02, componentId: 'B1', state: { pressed: false } },
        ],
      },
      { probes: [{ kind: 'component-current', componentId: 'LED1', pinId: 'anode' }] },
    );
    expect(solution.output.ok).toBe(true);
    const is = 0.02 / Math.expm1((2.0 - 0.16) / (2 * VT25));
    const on = solveDiodeResistor(5, 220 + 8 + 0.01, is, 2, VT25).current;
    expect(Math.abs(solution.at('i(LED1.anode)', 0.005))).toBeLessThan(1e-7);
    recordAccuracy(SUITE, 'butonlu LED: basılıyken akım', on, solution.at('i(LED1.anode)', 0.015), { relative: 1e-5, unit: 'A', source: 'Lambert W' });
    expect(Math.abs(solution.at('i(LED1.anode)', 0.025))).toBeLessThan(1e-7);
    // Son durum: buton bırakılmış.
    expect(solution.output.snapshot?.components.B1?.state.pressed).toBe(false);
    expect(solution.output.snapshot?.components.LED1?.state.lit).toBe(false);
  });

  it('endüktif yük ve serbest geçiş diyodu: anahtar açılınca akım diyottan sürer', () => {
    const project = new ProjectBuilder('flyback')
      .add('V1', 'dc-voltage-source', { voltage: 12 })
      .add('L1', 'inductor', { inductance: 0.1, seriesResistance: 60, initialCurrent: 0 })
      .add('D1', 'diode', { is: 1e-12, n: 1 })
      .add('S1', 'switch-spst', { closed: true, onResistance: 0.01, offResistance: 1e8 })
      .connect('vcc', ['V1.pos', 'L1.a', 'D1.cathode'])
      .connect('sw', ['L1.b', 'D1.anode', 'S1.a'])
      .ground(['V1.neg', 'S1.b'])
      .build();
    const tOpen = 0.02; // ~12 zaman sabiti: akım kalıcı duruma ulaşır
    const solution = solveTransient(
      project,
      { stopTime: 0.03, events: [{ time: tOpen, componentId: 'S1', state: { closed: false } }] },
      { probes: [{ kind: 'node-voltage', nodeId: 'sw' }, { kind: 'component-current', componentId: 'L1', pinId: 'a' }] },
    );
    expect(solution.output.ok).toBe(true);
    const steady = 12 / 60.01;
    recordAccuracy(SUITE, 'endüktif yük: kalıcı akım', steady, solution.at('i(L1.a)', tOpen), { relative: 1e-3, unit: 'A', source: 'V/(R + Ron)' });
    // Açılma anından hemen sonra düğüm gerilimi Vcc + Vf(I) ile kenetlenir (diyot yoksa kV mertebesinde olurdu).
    const clamp = 12 + VT25 * Math.log(steady / 1e-12 + 1);
    const peak = Math.max(...solution.wave('v(sw)'));
    recordAccuracy(SUITE, 'endüktif yük: kenetleme gerilimi', clamp, peak, { relative: 5e-3, unit: 'V', source: 'Vcc + Vt·ln(I/Is + 1)' });
    // Akım süreklidir: açılmadan hemen sonra akım hemen hemen aynıdır.
    expect(solution.at('i(L1.a)', tOpen + 2e-5)).toBeGreaterThan(0.95 * steady);
    expect(solution.at('i(L1.a)', 0.03)).toBeLessThan(0.05 * steady);
  });
});

describe('adım denetimi, sınırlar ve kayıt', () => {
  const rc = () =>
    new ProjectBuilder('rc-limits')
      .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 1, frequency: 1000 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('C1', 'capacitor', { capacitance: 1e-7 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();

  it('kayıt sınırı: dalga biçimi seyreltilir, son örnek korunur', () => {
    const solution = solveTransient(rc(), { stopTime: 0.05, maxPoints: 200 }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }] });
    expect(solution.output.ok).toBe(true);
    expect(solution.time.length).toBeLessThanOrEqual(201);
    expect(solution.output.waveforms?.decimated).toBe(true);
    expect(solution.output.waveforms?.storedEvery).toBeGreaterThan(1);
    expect(solution.time[solution.time.length - 1]).toBeCloseTo(0.05, 12);
    expect(codes(solution.diagnostics)).toContain('WAVEFORM_DECIMATED');
    for (let k = 1; k < solution.time.length; k++) expect(solution.time[k] as number).toBeGreaterThan(solution.time[k - 1] as number);
  });

  it('halka kayıt: yalnızca son pencere tutulur', () => {
    const solution = solveTransient(rc(), { stopTime: 0.05, maxPoints: 300, storage: 'ring' }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }] });
    expect(solution.time.length).toBe(300);
    expect(solution.time[solution.time.length - 1]).toBeCloseTo(0.05, 12);
    expect(solution.time[0]).toBeGreaterThan(0.03);
  });

  it('kayıt başlangıcı: önceki örnekler saklanmaz', () => {
    const solution = solveTransient(rc(), { stopTime: 0.01, recordStart: 0.005 }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }] });
    expect(solution.time[0]).toBeGreaterThanOrEqual(0.005);
  });

  it('adım sayısı sınırı aşılırsa açık hata ve o ana kadarki dalga biçimi döner', () => {
    const solution = solveTransient(rc(), { stopTime: 0.05 }, { probes: [{ kind: 'node-voltage', nodeId: 'out' }], limits: { maxTimeSteps: 150 } });
    expect(solution.output.ok).toBe(false);
    expect(codes(solution.diagnostics)).toContain('LIMIT_EXCEEDED');
    expect(solution.time.length).toBeGreaterThan(50);
    expect(solution.output.simulationTime).toBeLessThan(0.05);
    expect(solution.output.simulationTime).toBeGreaterThan(0);
  });

  it('geçersiz istekler reddedilir', () => {
    for (const spec of [
      { stopTime: 0 },
      { stopTime: -1 },
      { stopTime: Number.NaN },
      { stopTime: 1e-3, timeStep: 0 },
      { stopTime: 1e-3, adaptive: false },
      { stopTime: 1e-3, minStep: 1, maxStep: 1e-6 },
      { stopTime: 1e-3, recordStart: 2e-3 },
      { stopTime: 1e-3, events: [{ time: -1, componentId: 'R1', state: {} }] },
      { stopTime: 1e-3, events: [{ time: 1e-4, componentId: 'YOK', state: {} }] },
    ]) {
      const solution = solveTransient(rc(), spec);
      expect(solution.output.ok).toBe(false);
      expect(codes(solution.diagnostics)).toContain('REQUEST_INVALID');
    }
    const tooMany = solveTransient(rc(), { stopTime: 1, timeStep: 1e-9 }, { limits: { maxTimeSteps: 1000 } });
    expect(codes(tooMany.diagnostics)).toContain('LIMIT_EXCEEDED');
  });

  it('WaveformRecorder: seyreltme ve halka modları', () => {
    const decimating = new WaveformRecorder(1, 8, 'decimate');
    const value = new Float64Array(1);
    for (let k = 0; k < 100; k++) {
      value[0] = k * 2;
      decimating.push(k, value);
    }
    const result = decimating.finish();
    expect(result.decimated).toBe(true);
    expect(result.time.length).toBeLessThanOrEqual(9);
    expect(result.time[0]).toBe(0);
    expect(result.time[result.time.length - 1]).toBe(99);
    expect(result.values[0]?.[result.time.length - 1]).toBe(198);
    for (let k = 0; k < result.time.length; k++) expect(result.values[0]?.[k]).toBe((result.time[k] as number) * 2);
    expect(decimating.totalSamples).toBe(100);
    expect(decimating.bytes).toBe(2 * 8 * 8);

    const ring = new WaveformRecorder(1, 5, 'ring');
    for (let k = 0; k < 12; k++) {
      value[0] = k;
      ring.push(k * 0.5, value);
    }
    const tail = ring.finish();
    expect(Array.from(tail.time)).toEqual([3.5, 4, 4.5, 5, 5.5]);
    expect(Array.from(tail.values[0] as Float64Array)).toEqual([7, 8, 9, 10, 11]);
  });
});

describe('sınır denetimi ve sıfır durumdan başlangıç', () => {
  /** 3 V – 0,3 Ω kaynak üzerinde 1 A sınırlı Schottky diyot (1N5819: eklem sığası 250 pF, r_s = 0,09 Ω). */
  const circuit = (forward: boolean) => {
    const builder = new ProjectBuilder('rating-start')
      .add('V1', 'dc-voltage-source', { voltage: 3 })
      .add('R1', 'resistor', { resistance: 0.3 })
      .add('D1', 'schottky-diode', { preset: '1n5819', maxCurrent: 1 })
      .connect('a', ['V1.pos', 'R1.a']);
    if (forward) builder.connect('b', ['R1.b', 'D1.anode']).ground(['V1.neg', 'D1.cathode']);
    else builder.connect('b', ['R1.b', 'D1.cathode']).ground(['V1.neg', 'D1.anode']);
    return builder.build();
  };
  const probes = [{ kind: 'component-current' as const, componentId: 'D1', id: 'i' }];

  it('t = 0⁺ anındaki sığasal şarj akımı sınır uyarısı üretmez', () => {
    // Ters kutuplu diyot: kalıcı akım yoktur. Kaynak sıfır sürede 3 V'a çıktığında boş eklem sığası o an
    // kısa devre gibidir: I(0⁺) = 3 V / (0,3 Ω + 0,09 Ω) ≈ 7,7 A, süresi R·C ≈ 0,1 ns.
    const solution = solveTransient(circuit(false), { stopTime: 1e-3, timeStep: 1e-5, startMode: 'initial-conditions' }, { probes });
    expect(solution.output.ok).toBe(true);
    expect(Math.abs(solution.wave('i')[0] as number)).toBeGreaterThan(7);
    expect(Math.abs(solution.at('i', 1e-4))).toBeLessThan(1e-3);
    expect(codes(solution.diagnostics)).not.toContain('ELEC_OVERCURRENT');
  });

  it('kalıcı aşırı akım sıfır durumdan başlangıçta da bildirilir', () => {
    // İleri kutuplu diyot: I ≈ (3 V − V_F) / (0,3 Ω + r_s) ≈ 6 A sürer.
    const solution = solveTransient(circuit(true), { stopTime: 1e-3, timeStep: 1e-5, startMode: 'initial-conditions' }, { probes });
    expect(solution.output.ok).toBe(true);
    const warning = solution.diagnostics.list().find((entry) => entry.code === 'ELEC_OVERCURRENT');
    expect(warning?.componentIds).toEqual(['D1']);
    expect(warning?.time ?? 0).toBeGreaterThan(0);
    // Çalışma noktasından başlangıçta t = 0 gerçek bir durumdur: orada da denetlenir.
    const fromOperatingPoint = solveTransient(circuit(true), { stopTime: 1e-3, timeStep: 1e-5, startMode: 'operating-point' }, { probes });
    expect(fromOperatingPoint.diagnostics.list().find((entry) => entry.code === 'ELEC_OVERCURRENT')?.time).toBe(0);
  });
});
