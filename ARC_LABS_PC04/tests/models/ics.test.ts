/**
 * Analog tümdevre modelleri: işlemsel yükselteçler, karşılaştırıcı, LM386 ve
 * NE555. Referanslar makro modelin kapalı biçimli çözümleridir (sonlu kazanç,
 * çıkış direnci, tek kutup, dönüş hızı) ve 555 için RC üstel denklemleridir.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/index.ts';
import { codes, interpolate, recordAccuracy, solveAc, solveDc, solveTransient } from '../helpers/harness.ts';

const SUITE = 'models-ics';
const A0 = 1e5;
const ROUT = 75;

/** `values` dizisinin `level` değerini `after` anından sonra verilen yönde ilk kestiği an. */
function crossing(time: ArrayLike<number>, values: ArrayLike<number>, level: number, after: number, rising: boolean): number {
  for (let i = 1; i < time.length; i++) {
    if ((time[i - 1] as number) < after) continue;
    const a = values[i - 1] as number;
    const b = values[i] as number;
    if (rising ? a < level && b >= level : a > level && b <= level) {
      return (time[i - 1] as number) + (((time[i] as number) - (time[i - 1] as number)) * (level - a)) / (b - a);
    }
  }
  return Number.NaN;
}

function nonInverting(definition: string, vin: number, r1: number, r2: number, supplies: 'internal' | 'dual' | 'single' = 'internal') {
  const single = definition === 'opamp' || definition === 'lm741';
  const builder = new ProjectBuilder(`ni-${definition}`)
    .add('V1', 'voltage-source', { voltage: vin, acMagnitude: 1 })
    .add('U1', definition)
    .add('R1', 'resistor', { resistance: r1 })
    .add('R2', 'resistor', { resistance: r2 })
    .connect('in', ['V1.pos', single ? 'U1.in+' : 'U1.in1+'])
    .connect('fb', [single ? 'U1.in-' : 'U1.in1-', 'R1.a', 'R2.a'])
    .connect('out', [single ? 'U1.out' : 'U1.out1', 'R2.b']);
  const grounded = ['V1.neg', 'R1.b'];
  if (supplies === 'dual') {
    builder
      .add('VP', 'dc-voltage-source', { voltage: 15 })
      .add('VN', 'dc-voltage-source', { voltage: 15 })
      .connect('vp', ['VP.pos', 'U1.v+'])
      .connect('vn', ['VN.neg', 'U1.v-']);
    grounded.push('VP.neg', 'VN.pos');
  } else if (supplies === 'single') {
    builder.add('VP', 'dc-voltage-source', { voltage: 5 }).connect('vp', ['VP.pos', 'U1.v+']);
    grounded.push('VP.neg', 'U1.v-');
  }
  return builder.ground(grounded).build();
}

describe('genel işlemsel yükselteç (makro model)', () => {
  it('evirmeyen yükselteç: sonlu kazanç ve çıkış direnciyle kapalı biçimli çözüm', () => {
    const r1 = 1000;
    const r2 = 10000;
    const solution = solveDc(nonInverting('opamp', 0.5, r1, r2));
    expect(solution.output.ok).toBe(true);
    const beta = r1 / (r1 + r2);
    const reference = (A0 * 0.5) / (1 + ROUT / (r1 + r2) + A0 * beta);
    recordAccuracy(SUITE, 'Evirmeyen yükselteç çıkışı (kazanç 11, V_g = 0,5 V)', reference, solution.v('out'), {
      relative: 1e-7,
      unit: 'V',
      source: 'V_ç = A₀·V_g / (1 + R_ç/(R₁+R₂) + A₀·β)',
    });
    recordAccuracy(SUITE, 'Evirmeyen yükselteç: ideal kazançtan sapma', 5.5, solution.v('out'), {
      relative: 2e-4,
      unit: 'V',
      source: 'İdeal işlemsel yükselteç: V_g·(1 + R₂/R₁)',
    });
  });

  it('eviren yükselteç', () => {
    const r1 = 1000;
    const r2 = 4700;
    const project = new ProjectBuilder('inv')
      .add('V1', 'dc-voltage-source', { voltage: 1 })
      .add('U1', 'opamp')
      .add('R1', 'resistor', { resistance: r1 })
      .add('R2', 'resistor', { resistance: r2 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('sum', ['R1.b', 'R2.a', 'U1.in-'])
      .connect('out', ['U1.out', 'R2.b'])
      .ground(['V1.neg', 'U1.in+'])
      .build();
    const solution = solveDc(project);
    // V₋ = (V_g·R₂ + V_ç·R₁)/(R₁+R₂);  V_ç = −A₀·V₋ − R_ç·(V_ç − V₋)/R₂
    const k = ROUT / r2 - A0;
    const reference = (k * r2) / (r1 + r2) / (1 + ROUT / r2 - (k * r1) / (r1 + r2));
    recordAccuracy(SUITE, 'Eviren yükselteç çıkışı (kazanç −4,7)', reference, solution.v('out'), {
      relative: 1e-7,
      unit: 'V',
      source: 'Sonlu kazanç ve çıkış dirençli iki düğümlü kapalı biçimli çözüm',
    });
    expect(Math.abs(solution.v('sum'))).toBeLessThan(1e-4); // sanal toprak
  });

  it('küçük sinyal bant genişliği: f_c = (GBW/A₀)·(1 + A₀·β/k)', () => {
    const r1 = 1000;
    const r2 = 10000;
    const project = nonInverting('opamp', 0, r1, r2);
    const beta = r1 / (r1 + r2);
    const k = 1 + ROUT / (r1 + r2);
    const cutoff = (1e6 / A0) * (1 + (A0 * beta) / k);
    const output = { pin: { componentId: 'U1', pinId: 'out' } };
    const low = solveAc(project, { sweep: 'linear', startFrequency: 1, stopFrequency: 1, points: 1, inputSourceComponentId: 'V1', output });
    const at = solveAc(project, { sweep: 'linear', startFrequency: cutoff, stopFrequency: cutoff, points: 1, inputSourceComponentId: 'V1', output });
    const dcGain = low.transfer().magnitude[0] as number;
    recordAccuracy(SUITE, 'Evirmeyen yükselteç alçak frekans kazancı', A0 / (k + A0 * beta), dcGain, {
      relative: 1e-6,
      source: 'A₀/(k + A₀·β), k = 1 + R_ç/(R₁+R₂)',
    });
    recordAccuracy(SUITE, 'Kapalı çevrim kesim frekansında |H|/|H(0)|', Math.SQRT1_2, (at.transfer().magnitude[0] as number) / dcGain, {
      relative: 1e-6,
      source: 'Tek kutuplu yanıt: 1/√2 (f_c = 90,3 kHz)',
    });
    recordAccuracy(SUITE, 'Kapalı çevrim kesim frekansında faz', -45, at.transfer().phaseDeg[0] as number, {
      absolute: 1e-3,
      unit: '°',
      source: 'Tek kutuplu yanıt: −45°',
    });
  });
});

describe('LM741 ve LM358 ön ayarları', () => {
  it('LM741: çıkış her raydan ≈ 1 V içeride doyar', () => {
    const solution = solveDc(nonInverting('lm741', 2, 1000, 10000, 'dual'));
    expect(solution.output.ok).toBe(true);
    recordAccuracy(SUITE, 'LM741 pozitif doyma gerilimi (±15 V besleme, 11 kΩ yük)', 14 / (1 + ROUT / 11000), solution.v('out'), {
      absolute: 3e-3,
      unit: 'V',
      source: '(V+ − 1 V) / (1 + R_ç/R_yük); yumuşak kıskaç payı ≈ 1 mV',
    });
    expect(solution.output.snapshot?.components.U1?.state.output).toBe('saturated-high');
    // Besleme akımı: durgun akım + çıkış akımı (kaynak akımı V+ bacağından)
    const load = solution.v('out') / 11000;
    recordAccuracy(SUITE, 'LM741 V+ bacağı akımı (durgun + çıkış)', 1.7e-3 + load, solution.i('U1', 'v+'), {
      relative: 2e-3,
      unit: 'A',
      source: 'I_q·tanh(V_s/1 V) + I_çıkış',
    });
  });

  it('LM741: dönüş hızı 0,5 V/µs', () => {
    const project = new ProjectBuilder('slew')
      .add('V1', 'voltage-source', { waveform: 'pulse', low: 0, high: 10, delay: 10e-6, riseTime: 10e-9, fallTime: 10e-9, width: 1, period: 2 })
      .add('VP', 'dc-voltage-source', { voltage: 15 })
      .add('VN', 'dc-voltage-source', { voltage: 15 })
      .add('U1', 'lm741')
      .add('RL', 'resistor', { resistance: 10000 })
      .connect('in', ['V1.pos', 'U1.in+'])
      .connect('out', ['U1.out', 'U1.in-', 'RL.a'])
      .connect('vp', ['VP.pos', 'U1.v+'])
      .connect('vn', ['VN.neg', 'U1.v-'])
      .ground(['V1.neg', 'VP.neg', 'VN.pos', 'RL.b'])
      .build();
    const solution = solveTransient(project, { stopTime: 60e-6 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    expect(solution.output.ok).toBe(true);
    const t2 = crossing(solution.time, solution.wave('out'), 2, 0, true);
    const t8 = crossing(solution.time, solution.wave('out'), 8, 0, true);
    recordAccuracy(SUITE, 'LM741 dönüş hızı (gerilim izleyici, 10 V basamak)', 0.5e6, 6 / (t8 - t2), {
      relative: 0.02,
      unit: 'V/s',
      source: 'Ön ayar dönüş hızı 0,5 V/µs (SR = I_maks/C₁)',
    });
    expect(solution.at('out', 55e-6)).toBeCloseTo(10, 2);
  });

  it('LM358: tek beslemede çıkış toprağa ≈ 20 mV yaklaşır; V+ − 1,5 V üstüne çıkamaz', () => {
    const low = solveDc(nonInverting('lm358', 0, 1000, 10000, 'single'));
    expect(low.v('out')).toBeGreaterThan(0.005);
    expect(low.v('out')).toBeLessThan(0.03);
    const high = solveDc(nonInverting('lm358', 1, 1000, 10000, 'single'));
    recordAccuracy(SUITE, 'LM358 pozitif doyma (5 V tek besleme, 11 kΩ yük)', 3.5 / (1 + 100 / 11000), high.v('out'), {
      absolute: 3e-3,
      unit: 'V',
      source: '(V+ − 1,5 V) / (1 + R_ç/R_yük)',
    });
    const linear = solveDc(nonInverting('lm358', 0.2, 1000, 10000, 'single'));
    // Makro modelde açık çevrim çıkışı orta beslemeye (2,5 V) referanslıdır: V_int = V_orta + A₀·v_d.
    recordAccuracy(SUITE, 'LM358 doğrusal bölge (kazanç 11, V_g = 0,2 V)', (2.5 + A0 * 0.2) / (1 + 100 / 11000 + A0 / 11), linear.v('out'), {
      relative: 1e-6,
      unit: 'V',
      source: 'V_ç = (V_orta + A₀·V_g) / (1 + R_ç/(R₁+R₂) + A₀·β)',
    });
  });

  it('besleme bağlı değilse uyarı verilir; aşırı besleme gerilimi sınır uyarısı üretir', () => {
    const unpowered = new ProjectBuilder('no-supply')
      .add('V1', 'dc-voltage-source', { voltage: 1 })
      .add('U1', 'lm358')
      .add('RL', 'resistor', { resistance: 10000 })
      .connect('in', ['V1.pos', 'U1.in1+'])
      .connect('out', ['U1.out1', 'U1.in1-', 'RL.a'])
      .ground(['V1.neg', 'RL.b'])
      .build();
    expect(codes(solveDc(unpowered).diagnostics)).toContain('ELEC_SUPPLY_INVALID');

    const project = nonInverting('lm358', 0.2, 1000, 10000, 'single');
    const supply = project.components.find((component) => component.id === 'VP');
    (supply?.parameters as Record<string, number>).voltage = 40;
    const over = solveDc(project);
    const warnings = over.diagnostics.list().filter((entry) => entry.code === 'ELEC_OVERVOLTAGE');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.componentIds).toEqual(['U1']);
  });
});

describe('LM393 karşılaştırıcı (açık toplayıcı)', () => {
  function comparator(vPlus: number, vMinus: number) {
    return new ProjectBuilder('cmp')
      .add('VCC', 'dc-voltage-source', { voltage: 5 })
      .add('VA', 'dc-voltage-source', { voltage: vPlus })
      .add('VB', 'dc-voltage-source', { voltage: vMinus })
      .add('U1', 'lm393')
      .add('RP', 'resistor', { resistance: 10000 })
      .connect('vcc', ['VCC.pos', 'U1.v+', 'RP.a'])
      .connect('a', ['VA.pos', 'U1.in1+'])
      .connect('b', ['VB.pos', 'U1.in1-'])
      .connect('out', ['U1.out1', 'RP.b'])
      .ground(['VCC.neg', 'VA.neg', 'VB.neg', 'U1.v-'])
      .build();
  }

  it('V₊ > V₋: çıkış transistörü kesimde, hat çekme direnciyle yüksek', () => {
    const solution = solveDc(comparator(3, 2));
    recordAccuracy(SUITE, 'LM393 yüksek çıkış (10 kΩ çekme direnci)', 5, solution.v('out'), {
      absolute: 1e-5,
      unit: 'V',
      source: 'Açık toplayıcı kesimde: V_çekme',
    });
  });

  it('V₊ < V₋: çıkış doyma direnciyle toprağa çekilir', () => {
    const solution = solveDc(comparator(1, 2));
    recordAccuracy(SUITE, 'LM393 alçak çıkış (10 kΩ çekme direnci)', (5 * 60) / 10060, solution.v('out'), {
      relative: 2e-3,
      unit: 'V',
      source: 'V_çekme·R_doyma/(R_çekme + R_doyma), R_doyma = 60 Ω',
    });
  });

  it('geçici durumda sinüs girişi eşikte kare dalgaya çevrilir', () => {
    const project = comparator(0, 2.5);
    const source = project.components.find((component) => component.id === 'VA');
    Object.assign(source?.parameters as Record<string, unknown>, { waveform: 'sine', offset: 2.5, amplitude: 1, frequency: 1000 });
    const solution = solveTransient(project, { stopTime: 3e-3 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    expect(solution.output.ok).toBe(true);
    expect(solution.at('out', 1.25e-3)).toBeGreaterThan(4.9);
    expect(solution.at('out', 1.75e-3)).toBeLessThan(0.1);
    const rising = crossing(solution.time, solution.wave('out'), 2.5, 0.6e-3, true);
    const falling = crossing(solution.time, solution.wave('out'), 2.5, rising, false);
    recordAccuracy(SUITE, 'LM393 çıkış kare dalgası: yüksek süre', 0.5e-3, falling - rising, {
      absolute: 5e-6,
      unit: 's',
      source: 'Sinüsün eşik üstünde kaldığı yarı periyot (1 kHz); karşılaştırıcı yanıt süresi mertebesinde sapma',
    });
  });
});

describe('LM386 (deneysel davranışsal model)', () => {
  it('çıkış V_s/2 düzeyindedir, kazanç 20; model deneysel olarak bildirilir', () => {
    const project = new ProjectBuilder('lm386')
      .add('VS', 'dc-voltage-source', { voltage: 9 })
      .add('V1', 'voltage-source', { voltage: 0, acMagnitude: 1 })
      .add('U1', 'lm386')
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('vs', ['VS.pos', 'U1.vs'])
      .connect('in', ['V1.pos', 'U1.in+'])
      .connect('out', ['U1.out', 'RL.a'])
      .ground(['VS.neg', 'V1.neg', 'U1.gnd', 'U1.in-', 'RL.b'])
      .build();
    const dc = solveDc(project);
    expect(codes(dc.diagnostics)).toContain('MODEL_EXPERIMENTAL');
    recordAccuracy(SUITE, 'LM386 (deneysel): durgun çıkış gerilimi', 4.5 / (1 + 1 / 1000), dc.v('out'), {
      relative: 1e-6,
      unit: 'V',
      source: 'V_s/2 (1 Ω çıkış direnci, 1 kΩ yük)',
    });
    const ac = solveAc(project, {
      sweep: 'linear',
      startFrequency: 1000,
      stopFrequency: 1000,
      points: 1,
      inputSourceComponentId: 'V1',
      output: { pin: { componentId: 'U1', pinId: 'out' } },
    });
    recordAccuracy(SUITE, 'LM386 (deneysel): 1 kHz gerilim kazancı', 20, ac.transfer().magnitude[0] as number, {
      relative: 2e-3,
      source: 'Yapılandırılan kazanç (20); kutup 300 kHz',
    });
  });
});

describe('NE555 zamanlayıcı', () => {
  const RA = 1000;
  const RB = 10000;
  const C = 100e-9;
  const VCC = 5;
  const RON = 10;

  function astable() {
    return new ProjectBuilder('ne555-astable')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('U1', 'ne555')
      .add('RA', 'resistor', { resistance: RA })
      .add('RB', 'resistor', { resistance: RB })
      .add('C1', 'capacitor', { capacitance: C, initialVoltage: 0 })
      .add('RL', 'resistor', { resistance: 10000 })
      .connect('vcc', ['V1.pos', 'U1.vcc', 'U1.reset', 'RA.a'])
      .connect('dis', ['RA.b', 'RB.a', 'U1.dis'])
      .connect('cap', ['RB.b', 'C1.pos', 'U1.thr', 'U1.trig'])
      .connect('out', ['U1.out', 'RL.a'])
      .ground(['V1.neg', 'U1.gnd', 'C1.neg', 'RL.b'])
      .build();
  }

  it('kararsız çalışma: yüksek/alçak süreler ve frekans analitik çözümle uyumlu', () => {
    const solution = solveTransient(
      astable(),
      { stopTime: 8e-3 },
      {
        probes: [
          { kind: 'node-voltage', nodeId: 'out', id: 'out' },
          { kind: 'node-voltage', nodeId: 'cap', id: 'cap' },
        ],
      },
    );
    expect(solution.output.ok).toBe(true);
    const out = solution.wave('out');
    const rise1 = crossing(solution.time, out, 2, 1e-3, true);
    const fall1 = crossing(solution.time, out, 2, rise1, false);
    const rise2 = crossing(solution.time, out, 2, fall1, true);
    // Yüksek süre: C, RA + RB üzerinden VCC'ye doğru 1/3 → 2/3 VCC.
    const tHigh = (RA + RB) * C * Math.LN2;
    // Alçak süre: boşaltma transistörü direnci R_on dahil Thévenin eşdeğeri.
    const vth = (VCC * RON) / (RA + RON);
    const rth = (RA * RON) / (RA + RON);
    const tLow = (RB + rth) * C * Math.log(((2 / 3) * VCC - vth) / ((1 / 3) * VCC - vth));
    recordAccuracy(SUITE, 'NE555 kararsız: yüksek süre', tHigh, fall1 - rise1, {
      relative: 1e-3,
      unit: 's',
      source: '(R_A + R_B)·C·ln 2',
    });
    recordAccuracy(SUITE, 'NE555 kararsız: alçak süre', tLow, rise2 - fall1, {
      relative: 1e-3,
      unit: 's',
      source: '(R_B + R_A∥R_on)·C·ln((⅔V − V_th)/(⅓V − V_th)), R_on = 10 Ω',
    });
    recordAccuracy(SUITE, 'NE555 kararsız: frekans (ders kitabı formülü)', 1.44 / ((RA + 2 * RB) * C), 1 / (rise2 - rise1), {
      relative: 0.02,
      unit: 'Hz',
      source: 'f ≈ 1,44/((R_A + 2·R_B)·C) (ideal boşaltma varsayımı; fark boşaltma direncinden)',
    });
    // Kondansatör gerilimi eşikler arasında salınır.
    let minimum = Number.POSITIVE_INFINITY;
    let maximum = 0;
    for (let i = 0; i < solution.time.length; i++) {
      if ((solution.time[i] as number) < rise1) continue;
      minimum = Math.min(minimum, solution.wave('cap')[i] as number);
      maximum = Math.max(maximum, solution.wave('cap')[i] as number);
    }
    recordAccuracy(SUITE, 'NE555 kondansatör alt eşiği', VCC / 3, minimum, { absolute: 5e-3, unit: 'V', source: '⅓·VCC' });
    recordAccuracy(SUITE, 'NE555 kondansatör üst eşiği', (2 * VCC) / 3, maximum, { absolute: 5e-3, unit: 'V', source: '⅔·VCC' });
    // Çıkış seviyeleri
    expect(interpolate(solution.time, out, rise1 + tHigh / 2)).toBeCloseTo(((VCC - 1.4) * 10000) / 10010, 3);
    expect(interpolate(solution.time, out, fall1 + tLow / 2)).toBeCloseTo((0.1 * 10000) / 10010, 3);
  });

  it('kararsız devrede kararlı DC çalışma noktası olmadığı bildirilir', () => {
    const project = astable();
    delete (project.components.find((component) => component.id === 'C1')?.parameters as Record<string, unknown>).initialVoltage;
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    const warning = solution.diagnostics.list().filter((entry) => entry.code === 'ELEC_NO_STABLE_OPERATING_POINT');
    expect(warning).toHaveLength(1);
    expect(warning[0]?.componentIds).toEqual(['U1']);
  });

  it('tek atımlı çalışma: darbe genişliği R·C·ln 3 ≈ 1,1·R·C', () => {
    const r = 10000;
    const project = new ProjectBuilder('ne555-mono')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('VT', 'voltage-source', { waveform: 'pulse', low: 5, high: 0, delay: 1e-3, riseTime: 1e-6, fallTime: 1e-6, width: 50e-6, period: 1 })
      .add('U1', 'ne555')
      .add('R1', 'resistor', { resistance: r })
      .add('C1', 'capacitor', { capacitance: C })
      .add('RL', 'resistor', { resistance: 10000 })
      .connect('vcc', ['V1.pos', 'U1.vcc', 'U1.reset', 'R1.a'])
      .connect('cap', ['R1.b', 'C1.pos', 'U1.thr', 'U1.dis'])
      .connect('trig', ['VT.pos', 'U1.trig'])
      .connect('out', ['U1.out', 'RL.a'])
      .ground(['V1.neg', 'VT.neg', 'U1.gnd', 'C1.neg', 'RL.b'])
      .build();
    const solution = solveTransient(project, { stopTime: 4e-3 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    expect(solution.output.ok).toBe(true);
    expect(solution.at('out', 0.5e-3)).toBeLessThan(0.2); // tetiklenmeden önce alçak
    const rise = crossing(solution.time, solution.wave('out'), 2, 0, true);
    const fall = crossing(solution.time, solution.wave('out'), 2, rise, false);
    // Kondansatör boşaltma doyma geriliminden (≈ VCC·R_on/(R+R_on)) başlar.
    const start = (VCC * RON) / (r + RON);
    recordAccuracy(SUITE, 'NE555 tek atımlı darbe genişliği', r * C * Math.log((VCC - start) / (VCC / 3)), fall - rise, {
      relative: 1e-3,
      unit: 's',
      source: 'R·C·ln((VCC − V_başlangıç)/(VCC/3)) ≈ 1,1·R·C',
    });
  });

  it('RESET alçakken çıkış alçaktır', () => {
    const project = astable();
    const net = project.nets.find((entry) => entry.id === 'vcc');
    if (net) net.pins = net.pins.filter((entry) => !(entry.componentId === 'U1' && entry.pinId === 'reset'));
    project.nets.find((entry) => entry.id === 'gnd')?.pins.push({ componentId: 'U1', pinId: 'reset' });
    const solution = solveTransient(project, { stopTime: 3e-3 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    let maximum = 0;
    for (const value of solution.wave('out')) maximum = Math.max(maximum, value);
    expect(maximum).toBeLessThan(0.2);
  });
});
