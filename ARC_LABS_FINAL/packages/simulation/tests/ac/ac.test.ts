/**
 * AC küçük sinyal analizi: analitik aktarım işlevleriyle karşılaştırma.
 * Referanslar bu dosyada karmaşık aritmetikle kapalı biçimde hesaplanır.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import { buildFrequencyList } from '../../src/analysis/ac/acAnalysis.ts';
import { codes, recordAccuracy, solveAc } from '../helpers/harness.ts';
import { vtAt } from '../helpers/reference.ts';

const SUITE = 'ac-analysis';
const VT25 = vtAt(25);

interface C {
  re: number;
  im: number;
}
const c = (re: number, im = 0): C => ({ re, im });
const add = (a: C, b: C): C => c(a.re + b.re, a.im + b.im);
const mul = (a: C, b: C): C => c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a: C, b: C): C => {
  const d = b.re * b.re + b.im * b.im;
  return c((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const abs = (a: C): number => Math.hypot(a.re, a.im);
const phaseDeg = (a: C): number => (Math.atan2(a.im, a.re) * 180) / Math.PI;
const zc = (omega: number, capacitance: number): C => c(0, -1 / (omega * capacitance));
const zl = (omega: number, inductance: number): C => c(0, omega * inductance);

/** Simülasyon ile analitik aktarım işlevi arasındaki en büyük göreli karmaşık hata. */
function compareTransfer(
  frequencies: Float64Array,
  real: Float64Array,
  imag: Float64Array,
  reference: (f: number) => C,
): { magnitude: number; phase: number; complex: number } {
  let magnitude = 0;
  let phase = 0;
  let complexError = 0;
  for (let k = 0; k < frequencies.length; k++) {
    const expected = reference(frequencies[k] as number);
    const actual = c(real[k] as number, imag[k] as number);
    const scale = Math.max(abs(expected), 1e-300);
    complexError = Math.max(complexError, abs(c(actual.re - expected.re, actual.im - expected.im)) / scale);
    magnitude = Math.max(magnitude, Math.abs(abs(actual) - abs(expected)) / scale);
    let delta = phaseDeg(actual) - phaseDeg(expected);
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    if (abs(expected) > 1e-12) phase = Math.max(phase, Math.abs(delta));
  }
  return { magnitude, phase, complex: complexError };
}

describe('frekans listesi', () => {
  it('doğrusal, onluk ve oktav taramaları', () => {
    const linear = buildFrequencyList({ type: 'ac', sweep: 'linear', startFrequency: 100, stopFrequency: 1000, points: 10 });
    expect(Array.from(linear)).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
    const decade = buildFrequencyList({ type: 'ac', sweep: 'decade', startFrequency: 1, stopFrequency: 1000, points: 2 });
    expect(decade.length).toBe(7);
    expect(decade[0]).toBe(1);
    expect(decade[6]).toBe(1000);
    expect(decade[1]).toBeCloseTo(Math.sqrt(10), 12);
    const octave = buildFrequencyList({ type: 'ac', sweep: 'octave', startFrequency: 100, stopFrequency: 800, points: 1 });
    expect(Array.from(octave).map((f) => Math.round(f))).toEqual([100, 200, 400, 800]);
    // Tam onluk olmayan aralıkta son nokta tam olarak bitiş frekansıdır.
    const partial = buildFrequencyList({ type: 'ac', sweep: 'decade', startFrequency: 10, stopFrequency: 250, points: 5 });
    expect(partial[partial.length - 1]).toBe(250);
    const single = buildFrequencyList({ type: 'ac', sweep: 'decade', startFrequency: 50, stopFrequency: 50, points: 10 });
    expect(Array.from(single)).toEqual([50]);
  });
});

describe('RC süzgeçler', () => {
  const R = 1000;
  const C1 = 159.154943091895e-9; // fc = 1 kHz
  const FC = 1 / (2 * Math.PI * R * C1);

  it('RC alçak geçiren: H = 1/(1 + jωRC), kesim frekansı ve −20 dB/onluk eğim', () => {
    const project = new ProjectBuilder('rc-lowpass')
      .add('V1', 'ac-voltage-source', { amplitude: 1, frequency: 1000, acMagnitude: 1 })
      .add('R1', 'resistor', { resistance: R })
      .add('C1', 'capacitor', { capacitance: C1 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const solution = solveAc(
      project,
      {
        sweep: 'decade',
        startFrequency: 10,
        stopFrequency: 1e5,
        points: 20,
        inputSourceComponentId: 'V1',
        output: { pin: { componentId: 'C1', pinId: 'pos' } },
      },
      { probes: [{ kind: 'node-voltage', nodeId: 'out' }] },
    );
    expect(solution.output.ok).toBe(true);
    const transfer = solution.transfer();
    const error = compareTransfer(solution.frequencies, transfer.real, transfer.imag, (f) =>
      div(c(1), c(1, 2 * Math.PI * f * R * C1)),
    );
    recordAccuracy(SUITE, 'RC alçak geçiren: en büyük karmaşık hata', 0, error.complex, { absolute: 1e-10, source: '1/(1+jωRC)' });
    recordAccuracy(SUITE, 'RC alçak geçiren: en büyük faz hatası', 0, error.phase, { absolute: 1e-8, unit: '°', source: '−atan(ωRC)' });
    const cutoffs = solution.output.frequencyResponse?.cutoffFrequencies ?? [];
    expect(cutoffs.length).toBe(1);
    recordAccuracy(SUITE, 'RC alçak geçiren: −3 dB kesim frekansı', FC, cutoffs[0] ?? Number.NaN, {
      relative: 1e-8,
      unit: 'Hz',
      source: '1/(2πRC)',
    });
    // Kesimde genlik 1/√2, faz −45°
    const atCutoff = solveAc(project, { sweep: 'linear', startFrequency: FC, stopFrequency: FC, points: 1, output: { pin: { componentId: 'C1', pinId: 'pos' } } });
    recordAccuracy(SUITE, 'RC alçak geçiren: |H(fc)|', Math.SQRT1_2, atCutoff.transfer().magnitude[0] as number, { relative: 1e-12, source: '1/√2' });
    recordAccuracy(SUITE, 'RC alçak geçiren: faz(fc)', -45, atCutoff.transfer().phaseDeg[0] as number, { absolute: 1e-9, unit: '°', source: '−45°' });
    recordAccuracy(SUITE, 'RC alçak geçiren: |H(fc)| dB', -3.010299956639812, atCutoff.transfer().magnitudeDb[0] as number, {
      absolute: 1e-10,
      unit: 'dB',
      source: '20·log10(1/√2)',
    });
    // Yüksek frekansta eğim: 10 kHz → 100 kHz arası −20 dB/onluk
    const db = transfer.magnitudeDb;
    const index10k = Array.from(solution.frequencies).findIndex((f) => Math.abs(f - 1e4) < 1e-6);
    const slope = (db[db.length - 1] as number) - (db[index10k] as number);
    recordAccuracy(SUITE, 'RC alçak geçiren: yüksek frekans eğimi', -20, slope, { absolute: 0.05, unit: 'dB/onluk', source: 'tek kutup' });
    // Sonda sinyali aktarım işleviyle aynıdır (giriş 1∠0°).
    expect(solution.signal('v(out)').magnitude[0]).toBeCloseTo(transfer.magnitude[0] as number, 14);
  });

  it('RC yüksek geçiren: H = jωRC/(1 + jωRC)', () => {
    const project = new ProjectBuilder('rc-highpass')
      .add('V1', 'ac-voltage-source', { acMagnitude: 1 })
      .add('C1', 'capacitor', { capacitance: C1 })
      .add('R1', 'resistor', { resistance: R })
      .connect('in', ['V1.pos', 'C1.pos'])
      .connect('out', ['C1.neg', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const solution = solveAc(project, {
      sweep: 'decade',
      startFrequency: 10,
      stopFrequency: 1e5,
      points: 15,
      output: { pin: { componentId: 'R1', pinId: 'a' } },
    });
    const transfer = solution.transfer();
    const error = compareTransfer(solution.frequencies, transfer.real, transfer.imag, (f) => {
      const jw = c(0, 2 * Math.PI * f * R * C1);
      return div(jw, add(c(1), jw));
    });
    recordAccuracy(SUITE, 'RC yüksek geçiren: en büyük karmaşık hata', 0, error.complex, { absolute: 1e-10, source: 'jωRC/(1+jωRC)' });
    recordAccuracy(SUITE, 'RC yüksek geçiren: −3 dB kesim frekansı', FC, solution.output.frequencyResponse?.cutoffFrequencies?.[0] ?? Number.NaN, {
      relative: 1e-8,
      unit: 'Hz',
      source: '1/(2πRC)',
    });
  });

  it('giriş fazı ve genliği aktarım işlevini etkilemez (H = Vçıkış/Vgiriş)', () => {
    const project = new ProjectBuilder('rc-phase')
      .add('V1', 'ac-voltage-source', { acMagnitude: 2.5, acPhase: 30 })
      .add('R1', 'resistor', { resistance: R })
      .add('C1', 'capacitor', { capacitance: C1 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const solution = solveAc(
      project,
      { sweep: 'linear', startFrequency: 1000, stopFrequency: 1000, points: 1, output: { pin: { componentId: 'C1', pinId: 'pos' } } },
      { probes: [{ kind: 'node-voltage', nodeId: 'out' }] },
    );
    const expected = div(c(1), c(1, 2 * Math.PI * 1000 * R * C1));
    recordAccuracy(SUITE, 'giriş fazı: |H|', abs(expected), solution.transfer().magnitude[0] as number, { relative: 1e-12, source: '1/(1+jωRC)' });
    recordAccuracy(SUITE, 'giriş fazı: faz(H)', phaseDeg(expected), solution.transfer().phaseDeg[0] as number, { absolute: 1e-9, unit: '°', source: '1/(1+jωRC)' });
    // Düğüm fazörü giriş fazörünü içerir: |V| = 2.5·|H|, faz = 30° + faz(H)
    recordAccuracy(SUITE, 'giriş fazı: |Vout|', 2.5 * abs(expected), solution.signal('v(out)').magnitude[0] as number, { relative: 1e-12, source: '|Vin|·|H|' });
    recordAccuracy(SUITE, 'giriş fazı: faz(Vout)', 30 + phaseDeg(expected), solution.signal('v(out)').phaseDeg[0] as number, {
      absolute: 1e-9,
      unit: '°',
      source: 'faz(Vin) + faz(H)',
    });
  });
});

describe('RL süzgeçler', () => {
  const R = 100;
  const L = 0.0159154943091895; // fc = R/(2πL) = 1 kHz

  it('RL alçak geçiren: H = R/(R + jωL)', () => {
    const project = new ProjectBuilder('rl-lowpass')
      .add('V1', 'ac-voltage-source', { acMagnitude: 1 })
      .add('L1', 'inductor', { inductance: L })
      .add('R1', 'resistor', { resistance: R })
      .connect('in', ['V1.pos', 'L1.a'])
      .connect('out', ['L1.b', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const solution = solveAc(project, {
      sweep: 'decade',
      startFrequency: 10,
      stopFrequency: 1e5,
      points: 15,
      output: { pin: { componentId: 'R1', pinId: 'a' } },
    });
    const transfer = solution.transfer();
    const error = compareTransfer(solution.frequencies, transfer.real, transfer.imag, (f) =>
      div(c(R), c(R, 2 * Math.PI * f * L)),
    );
    recordAccuracy(SUITE, 'RL alçak geçiren: en büyük karmaşık hata', 0, error.complex, { absolute: 1e-10, source: 'R/(R+jωL)' });
    recordAccuracy(SUITE, 'RL alçak geçiren: −3 dB kesim frekansı', R / (2 * Math.PI * L), solution.output.frequencyResponse?.cutoffFrequencies?.[0] ?? Number.NaN, {
      relative: 1e-8,
      unit: 'Hz',
      source: 'R/(2πL)',
    });
  });

  it('RL yüksek geçiren: H = jωL/(R + jωL), sargı dirençli', () => {
    const dcr = 5;
    const project = new ProjectBuilder('rl-highpass')
      .add('V1', 'ac-voltage-source', { acMagnitude: 1 })
      .add('R1', 'resistor', { resistance: R })
      .add('L1', 'inductor', { inductance: L, seriesResistance: dcr })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'L1.a'])
      .ground(['V1.neg', 'L1.b'])
      .build();
    const solution = solveAc(project, {
      sweep: 'decade',
      startFrequency: 10,
      stopFrequency: 1e5,
      points: 15,
      output: { pin: { componentId: 'L1', pinId: 'a' } },
    });
    const transfer = solution.transfer();
    const error = compareTransfer(solution.frequencies, transfer.real, transfer.imag, (f) => {
      const z = c(dcr, 2 * Math.PI * f * L);
      return div(z, add(c(R), z));
    });
    recordAccuracy(SUITE, 'RL yüksek geçiren (DCR): en büyük karmaşık hata', 0, error.complex, {
      absolute: 1e-10,
      source: '(Rs+jωL)/(R+Rs+jωL)',
    });
  });
});

describe('RLC rezonans', () => {
  const R = 50;
  const L = 10e-3;
  const C1 = 100e-9;
  const F0 = 1 / (2 * Math.PI * Math.sqrt(L * C1));
  const Q = Math.sqrt(L / C1) / R;

  function seriesRlc(outputAcross: 'R' | 'C') {
    const builder = new ProjectBuilder(`rlc-${outputAcross}`).add('V1', 'ac-voltage-source', { acMagnitude: 1 });
    if (outputAcross === 'R') {
      builder
        .add('L1', 'inductor', { inductance: L })
        .add('C1', 'capacitor', { capacitance: C1 })
        .add('R1', 'resistor', { resistance: R })
        .connect('in', ['V1.pos', 'L1.a'])
        .connect('n1', ['L1.b', 'C1.pos'])
        .connect('out', ['C1.neg', 'R1.a'])
        .ground(['V1.neg', 'R1.b']);
    } else {
      builder
        .add('R1', 'resistor', { resistance: R })
        .add('L1', 'inductor', { inductance: L })
        .add('C1', 'capacitor', { capacitance: C1 })
        .connect('in', ['V1.pos', 'R1.a'])
        .connect('n1', ['R1.b', 'L1.a'])
        .connect('out', ['L1.b', 'C1.pos'])
        .ground(['V1.neg', 'C1.neg']);
    }
    return builder.build();
  }

  it('seri RLC bant geçiren (çıkış R üzerinde): f0, Q ve bant genişliği', () => {
    const solution = solveAc(seriesRlc('R'), {
      sweep: 'decade',
      startFrequency: 100,
      stopFrequency: 1e6,
      points: 40,
      output: { pin: { componentId: 'R1', pinId: 'a' } },
    });
    const transfer = solution.transfer();
    const error = compareTransfer(solution.frequencies, transfer.real, transfer.imag, (f) => {
      const w = 2 * Math.PI * f;
      return div(c(R), add(add(c(R), zl(w, L)), zc(w, C1)));
    });
    recordAccuracy(SUITE, 'seri RLC (R): en büyük karmaşık hata', 0, error.complex, { absolute: 1e-9, source: 'R/(R+jωL+1/jωC)' });
    const resonance = solution.output.frequencyResponse?.resonance;
    expect(resonance?.kind).toBe('peak');
    recordAccuracy(SUITE, 'seri RLC (R): rezonans frekansı', F0, resonance?.frequency ?? Number.NaN, { relative: 1e-6, unit: 'Hz', source: '1/(2π√LC)' });
    recordAccuracy(SUITE, 'seri RLC (R): rezonansta |H|', 1, resonance?.magnitude ?? Number.NaN, { relative: 1e-9, source: 'saf dirençli' });
    recordAccuracy(SUITE, 'seri RLC (R): bant genişliği', R / (2 * Math.PI * L), resonance?.bandwidth ?? Number.NaN, {
      relative: 1e-6,
      unit: 'Hz',
      source: 'R/(2πL)',
    });
    recordAccuracy(SUITE, 'seri RLC (R): kalite faktörü', Q, resonance?.qualityFactor ?? Number.NaN, { relative: 1e-6, source: '√(L/C)/R' });
    // Rezonansta faz sıfırdan geçer.
    const atResonance = solveAc(seriesRlc('R'), { sweep: 'linear', startFrequency: F0, stopFrequency: F0, points: 1, output: { pin: { componentId: 'R1', pinId: 'a' } } });
    recordAccuracy(SUITE, 'seri RLC (R): rezonansta faz', 0, atResonance.transfer().phaseDeg[0] as number, { absolute: 1e-6, unit: '°', source: 'X_L = X_C' });
  });

  it('seri RLC alçak geçiren (çıkış C üzerinde): tepe genliği ve tepe frekansı', () => {
    const solution = solveAc(seriesRlc('C'), {
      sweep: 'decade',
      startFrequency: 100,
      stopFrequency: 1e6,
      points: 40,
      output: { pin: { componentId: 'C1', pinId: 'pos' } },
    });
    const transfer = solution.transfer();
    const error = compareTransfer(solution.frequencies, transfer.real, transfer.imag, (f) => {
      const w = 2 * Math.PI * f;
      return div(zc(w, C1), add(add(c(R), zl(w, L)), zc(w, C1)));
    });
    recordAccuracy(SUITE, 'seri RLC (C): en büyük karmaşık hata', 0, error.complex, { absolute: 1e-9, source: '(1/jωC)/(R+jωL+1/jωC)' });
    const resonance = solution.output.frequencyResponse?.resonance;
    recordAccuracy(SUITE, 'seri RLC (C): tepe frekansı', F0 * Math.sqrt(1 - 1 / (2 * Q * Q)), resonance?.frequency ?? Number.NaN, {
      relative: 1e-6,
      unit: 'Hz',
      source: 'f0·√(1 − 1/(2Q²))',
    });
    recordAccuracy(SUITE, 'seri RLC (C): tepe genliği', Q / Math.sqrt(1 - 1 / (4 * Q * Q)), resonance?.magnitude ?? Number.NaN, {
      relative: 1e-8,
      source: 'Q/√(1 − 1/(4Q²))',
    });
    // Faz −180° ye yaklaşır ve açılmış (unwrapped) olarak süreklidir.
    const phase = transfer.phaseDeg;
    expect(phase[phase.length - 1]).toBeLessThan(-170);
    for (let k = 1; k < phase.length; k++) expect(Math.abs((phase[k] as number) - (phase[k - 1] as number))).toBeLessThan(90);
  });

  it('çentik süzgeç: seri LC şönt kolu rezonansta kısa devre olur', () => {
    const rs = 2; // bobin sargı direnci: çentik derinliğini belirler
    const project = new ProjectBuilder('notch')
      .add('V1', 'ac-voltage-source', { acMagnitude: 1 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('L1', 'inductor', { inductance: L, seriesResistance: rs })
      .add('C1', 'capacitor', { capacitance: C1 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'L1.a'])
      .connect('mid', ['L1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const solution = solveAc(project, {
      sweep: 'decade',
      startFrequency: 100,
      stopFrequency: 1e6,
      points: 30,
      output: { pin: { componentId: 'R1', pinId: 'b' } },
    });
    const resonance = solution.output.frequencyResponse?.resonance;
    expect(resonance?.kind).toBe('notch');
    recordAccuracy(SUITE, 'çentik: frekans', F0, resonance?.frequency ?? Number.NaN, { relative: 1e-5, unit: 'Hz', source: '1/(2π√LC)' });
    recordAccuracy(SUITE, 'çentik: derinlik', rs / (1000 + rs), resonance?.magnitude ?? Number.NaN, { relative: 1e-6, source: 'Rs/(R+Rs)' });
  });

  it('paralel RLC: akım kaynağı ile sürülen tank devresinin empedansı', () => {
    const rp = 10_000;
    const project = new ProjectBuilder('parallel-rlc')
      .add('I1', 'current-source', { current: 0, acMagnitude: 1e-3 })
      .add('R1', 'resistor', { resistance: rp })
      .add('L1', 'inductor', { inductance: L, seriesResistance: 1e-3 })
      .add('C1', 'capacitor', { capacitance: C1 })
      .connect('tank', ['I1.pos', 'R1.a', 'L1.a', 'C1.pos'])
      .ground(['I1.neg', 'R1.b', 'L1.b', 'C1.neg'])
      .build();
    const solution = solveAc(
      project,
      { sweep: 'decade', startFrequency: 1000, stopFrequency: 1e5, points: 50 },
      { probes: [{ kind: 'node-voltage', nodeId: 'tank' }] },
    );
    const signal = solution.signal('v(tank)');
    const error = compareTransfer(solution.frequencies, signal.real, signal.imag, (f) => {
      const w = 2 * Math.PI * f;
      const admittance = add(add(c(1 / rp), div(c(1), c(1e-3, w * L))), c(0, w * C1));
      return mul(c(1e-3), div(c(1), admittance));
    });
    recordAccuracy(SUITE, 'paralel RLC: en büyük karmaşık hata', 0, error.complex, { absolute: 1e-8, source: 'I/(1/R + 1/(Rs+jωL) + jωC)' });
  });
});

describe('yükselteç frekans yanıtı (doğrusallaştırma)', () => {
  it('ortak yayıcı BJT: H = −gm·Rc/(1 + jωRcCL), gm = Ic/Vt', () => {
    const vbe = 0.65;
    const is = 1e-14;
    const rc = 2000;
    const cl = 10e-9;
    const project = new ProjectBuilder('ce-amp')
      .add('VCC', 'dc-voltage-source', { voltage: 12 })
      .add('VIN', 'voltage-source', { voltage: vbe, acMagnitude: 1 })
      .add('RC', 'resistor', { resistance: rc })
      .add('CL', 'capacitor', { capacitance: cl })
      .add('Q1', 'bjt-npn', { is, bf: 100, br: 1 })
      .connect('vcc', ['VCC.pos', 'RC.a'])
      .connect('in', ['VIN.pos', 'Q1.base'])
      .connect('out', ['RC.b', 'Q1.collector', 'CL.pos'])
      .ground(['VCC.neg', 'VIN.neg', 'Q1.emitter', 'CL.neg'])
      .build();
    const solution = solveAc(
      project,
      { sweep: 'decade', startFrequency: 10, stopFrequency: 1e7, points: 10, inputSourceComponentId: 'VIN', output: { pin: { componentId: 'Q1', pinId: 'collector' } } },
      { numerical: { gmin: 0 } },
    );
    expect(solution.output.ok).toBe(true);
    const gm = (is * Math.exp(vbe / VT25)) / VT25;
    const transfer = solution.transfer();
    const error = compareTransfer(solution.frequencies, transfer.real, transfer.imag, (f) =>
      div(c(-gm * rc), c(1, 2 * Math.PI * f * rc * cl)),
    );
    recordAccuracy(SUITE, 'ortak yayıcı: orta bant kazancı', gm * rc, transfer.magnitude[0] as number, { relative: 1e-5, source: 'gm·Rc (10 Hz, kutup 7,96 kHz)' });
    recordAccuracy(SUITE, 'ortak yayıcı: en büyük karmaşık hata', 0, error.complex, { absolute: 1e-7, source: '−gm·Rc/(1+jωRcCL)' });
    recordAccuracy(SUITE, 'ortak yayıcı: −3 dB bant genişliği', 1 / (2 * Math.PI * rc * cl), solution.output.frequencyResponse?.cutoffFrequencies?.[0] ?? Number.NaN, {
      relative: 1e-6,
      unit: 'Hz',
      source: '1/(2πRcCL)',
    });
    // Evirici yükselteç: düşük frekansta faz 180°
    expect(Math.abs(Math.abs(transfer.phaseDeg[0] as number) - 180)).toBeLessThan(0.1);
  });

  it('ortak kaynak MOSFET: H = −gm·Rd, gm = β·(Vgs − Vto)', () => {
    const project = new ProjectBuilder('cs-amp')
      .add('VDD', 'dc-voltage-source', { voltage: 12 })
      .add('VIN', 'voltage-source', { voltage: 3, acMagnitude: 1 })
      .add('RD', 'resistor', { resistance: 2000 })
      .add('M1', 'mosfet-n', { vto: 2, kp: 2e-3, lambda: 0, bodyDiode: false })
      .connect('vdd', ['VDD.pos', 'RD.a'])
      .connect('in', ['VIN.pos', 'M1.gate'])
      .connect('out', ['RD.b', 'M1.drain'])
      .ground(['VDD.neg', 'VIN.neg', 'M1.source'])
      .build();
    const solution = solveAc(
      project,
      { sweep: 'linear', startFrequency: 1000, stopFrequency: 1000, points: 1, inputSourceComponentId: 'VIN', output: { pin: { componentId: 'M1', pinId: 'drain' } } },
      { numerical: { gmin: 0 } },
    );
    recordAccuracy(SUITE, 'ortak kaynak: kazanç', 2e-3 * 1 * 2000, solution.transfer().magnitude[0] as number, { relative: 1e-10, source: 'β·Vov·Rd' });
    expect(Math.abs(Math.abs(solution.transfer().phaseDeg[0] as number) - 180)).toBeLessThan(1e-6);
  });

  it('diyot küçük sinyal direnci ve kapasitesi: rd = n·Vt/Id, C = TT·gd + Cj', () => {
    const is = 1e-14;
    const tt = 5e-9;
    const cjo = 2e-12;
    const bias = 1e-3;
    const project = new ProjectBuilder('diode-ss')
      .add('I1', 'current-source', { current: bias, acMagnitude: 1e-6 })
      .add('D1', 'diode', { is, n: 1, tt, cjo, vj: 0.7, m: 0.5, fc: 0.5 })
      .connect('a', ['I1.pos', 'D1.anode'])
      .ground(['I1.neg', 'D1.cathode'])
      .build();
    const solution = solveAc(
      project,
      { sweep: 'decade', startFrequency: 1e3, stopFrequency: 1e9, points: 5 },
      { probes: [{ kind: 'node-voltage', nodeId: 'a' }], numerical: { gmin: 0 } },
    );
    const vd = VT25 * Math.log(bias / is + 1);
    const gd = (is * Math.exp(vd / VT25)) / VT25;
    // Vd > FC·VJ: doğrusal sürdürme bölgesi
    const f2 = Math.pow(1 - 0.5, 1 + 0.5);
    const f3 = 1 - 0.5 * (1 + 0.5);
    const cj = (cjo * (f3 + (0.5 * vd) / 0.7)) / f2;
    const capacitance = tt * gd + cj;
    const signal = solution.signal('v(a)');
    const error = compareTransfer(solution.frequencies, signal.real, signal.imag, (f) =>
      div(c(1e-6), c(gd, 2 * Math.PI * f * capacitance)),
    );
    recordAccuracy(SUITE, 'diyot küçük sinyal: düşük frekans direnci', 1 / gd, (signal.magnitude[0] as number) / 1e-6, {
      relative: 1e-6,
      unit: 'Ω',
      source: 'n·Vt/(Id + Is)',
    });
    recordAccuracy(SUITE, 'diyot küçük sinyal: en büyük karmaşık hata', 0, error.complex, { absolute: 1e-7, source: 'i/(gd + jωC)' });
  });
});

describe('çözücü tutarlılığı ve hata durumları', () => {
  it('60 kademeli RC merdiveninde yoğun ve seyrek (gerçek gömme) çözücüler uyuşur', () => {
    const builder = new ProjectBuilder('rc-ladder').add('V1', 'ac-voltage-source', { acMagnitude: 1 });
    const stages = 60;
    const groundPins = ['V1.neg'];
    builder.connect('n0', ['V1.pos']);
    for (let k = 1; k <= stages; k++) {
      builder.add(`R${k}`, 'resistor', { resistance: 100 + k });
      builder.add(`C${k}`, 'capacitor', { capacitance: 1e-9 * (1 + (k % 5)) });
      builder.connect(`n${k - 1}`, [`R${k}.a`]);
      builder.connect(`n${k}`, [`R${k}.b`, `C${k}.pos`]);
      groundPins.push(`C${k}.neg`);
    }
    builder.ground(groundPins);
    const project = builder.build();
    const spec = { sweep: 'decade' as const, startFrequency: 100, stopFrequency: 1e7, points: 8, output: { pin: { componentId: `C${stages}`, pinId: 'pos' } } };
    const dense = solveAc(project, spec, { numerical: { solver: 'dense' } });
    const sparse = solveAc(project, spec, { numerical: { solver: 'sparse' } });
    expect(dense.output.convergence.solver).toBe('dense');
    expect(sparse.output.convergence.solver).toBe('sparse');
    let worst = 0;
    const a = dense.transfer();
    const b = sparse.transfer();
    for (let k = 0; k < a.real.length; k++) {
      const scale = Math.max(Math.hypot(a.real[k] as number, a.imag[k] as number), 1e-300);
      worst = Math.max(worst, Math.hypot((a.real[k] as number) - (b.real[k] as number), (a.imag[k] as number) - (b.imag[k] as number)) / scale);
    }
    recordAccuracy(SUITE, 'RC merdiven (60): yoğun − seyrek en büyük göreli fark', 0, worst, { absolute: 1e-7, source: 'iki bağımsız çözücü' });
    // Tek kademeli sınır durumu için analitik denetim: ilk düğüm DC'de 1
    expect(a.magnitude[0]).toBeGreaterThan(0.9);
  });

  it('üç özdeş RC kademesi: H = 1/((jωτ)³ + 5(jωτ)² + 6jωτ + 1), faz −270° ye sürekli iner', () => {
    const resistance = 1000;
    const capacitance = 100e-9;
    const tau = resistance * capacitance;
    const builder = new ProjectBuilder('rc3').add('V1', 'ac-voltage-source', { acMagnitude: 1 });
    const groundPins = ['V1.neg'];
    builder.connect('n0', ['V1.pos']);
    for (let k = 1; k <= 3; k++) {
      builder.add(`R${k}`, 'resistor', { resistance }).add(`C${k}`, 'capacitor', { capacitance });
      builder.connect(`n${k - 1}`, [`R${k}.a`]);
      builder.connect(`n${k}`, [`R${k}.b`, `C${k}.pos`]);
      groundPins.push(`C${k}.neg`);
    }
    builder.ground(groundPins);
    const solution = solveAc(builder.build(), {
      sweep: 'decade',
      startFrequency: 1,
      stopFrequency: 1e7,
      points: 20,
      output: { pin: { componentId: 'C3', pinId: 'pos' } },
    });
    const transfer = solution.transfer();
    const error = compareTransfer(solution.frequencies, transfer.real, transfer.imag, (f) => {
      const s = c(0, 2 * Math.PI * f * tau);
      const s2 = mul(s, s);
      const s3 = mul(s2, s);
      return div(c(1), add(add(add(s3, mul(c(5), s2)), mul(c(6), s)), c(1)));
    });
    recordAccuracy(SUITE, 'üç kademeli RC: en büyük karmaşık hata', 0, error.complex, { absolute: 1e-9, source: '1/(s³τ³+5s²τ²+6sτ+1)' });
    const phase = transfer.phaseDeg;
    recordAccuracy(SUITE, 'üç kademeli RC: yüksek frekans fazı (açılmış)', -270, phase[phase.length - 1] as number, {
      absolute: 0.1,
      unit: '°',
      source: 'üç kutup: −270° asimptot',
    });
    for (let k = 1; k < phase.length; k++) expect((phase[k] as number) - (phase[k - 1] as number)).toBeLessThanOrEqual(1e-9);
  });

  it('AC kaynak akımı sondası: I = V/(R + 1/jωC)', () => {
    const project = new ProjectBuilder('ac-current')
      .add('V1', 'ac-voltage-source', { acMagnitude: 1 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('C1', 'capacitor', { capacitance: 1e-7 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const solution = solveAc(
      project,
      { sweep: 'linear', startFrequency: 2000, stopFrequency: 2000, points: 1 },
      { probes: [{ kind: 'component-current', componentId: 'V1' }] },
    );
    const w = 2 * Math.PI * 2000;
    const current = div(c(1), add(c(1000), zc(w, 1e-7)));
    // Kaynağın artı ucuna GİREN akım = −(devreye verilen akım)
    const signal = solution.signal('i(V1)');
    recordAccuracy(SUITE, 'AC kaynak akımı: gerçek kısım', -current.re, signal.real[0] as number, { relative: 1e-10, unit: 'A', source: '−V/(R+1/jωC)' });
    recordAccuracy(SUITE, 'AC kaynak akımı: sanal kısım', -current.im, signal.imag[0] as number, { relative: 1e-10, unit: 'A', source: '−V/(R+1/jωC)' });
  });

  it('AC kaynağı yoksa veya istek geçersizse açık hata döner', () => {
    const project = new ProjectBuilder('no-ac')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 1000 })
      .connect('n', ['V1.pos', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const missing = solveAc(project, { sweep: 'decade', startFrequency: 10, stopFrequency: 1000, points: 5 });
    expect(missing.output.ok).toBe(false);
    expect(codes(missing.diagnostics)).toContain('REQUEST_INVALID');
    // Giriş kaynağı belirtilirse genliği 1 kabul edilir ve analiz yapılır.
    const assumed = solveAc(project, { sweep: 'decade', startFrequency: 10, stopFrequency: 1000, points: 5, inputSourceComponentId: 'V1', output: { pin: { componentId: 'R1', pinId: 'a' } } });
    expect(assumed.output.ok).toBe(true);
    expect(assumed.transfer().magnitude[0]).toBeCloseTo(1, 12);
    for (const bad of [
      { sweep: 'decade' as const, startFrequency: 0, stopFrequency: 1000, points: 5 },
      { sweep: 'decade' as const, startFrequency: 1000, stopFrequency: 10, points: 5 },
      { sweep: 'linear' as const, startFrequency: 10, stopFrequency: 1000, points: 1 },
      { sweep: 'decade' as const, startFrequency: 10, stopFrequency: 1000, points: 0 },
      { sweep: 'decade' as const, startFrequency: Number.NaN, stopFrequency: 1000, points: 5 },
    ]) {
      const result = solveAc(project, { ...bad, inputSourceComponentId: 'V1' });
      expect(result.output.ok).toBe(false);
      expect(codes(result.diagnostics)).toContain('REQUEST_INVALID');
    }
    const tooMany = solveAc(project, { sweep: 'decade', startFrequency: 1, stopFrequency: 1e9, points: 1000, inputSourceComponentId: 'V1' }, { limits: { maxFrequencyPoints: 100 } });
    expect(codes(tooMany.diagnostics)).toContain('LIMIT_EXCEEDED');
  });
});
