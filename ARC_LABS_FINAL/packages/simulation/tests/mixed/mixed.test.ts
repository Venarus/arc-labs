/**
 * Karma sinyal (analog + sayısal) eşzamanlama testleri.
 *
 * Referanslar analitiktir: Thévenin bölücü seviyeleri, besleme oranlı eşikler,
 * doğrusal rampaların eşik geçiş anları ve birinci derece RC yanıtı.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder, SCHEMA_VERSION, createSimulationEngine, getDigitalTrace } from '../../src/index.ts';
import type { Project, SimulationRequest, SimulationResult } from '../../src/index.ts';
import { levelOfTrace } from '../helpers/digital.ts';
import { codes, recordAccuracy, solveDc, solveTransient } from '../helpers/harness.ts';

const SUITE = 'mixed-signal';
const VCC = 5;
const R_OUT = 50; // 74HC varsayılan çıkış direnci
const T_PD = 10e-9; // 74HC varsayılan yayılma gecikmesi
const T_R = 6e-9; // 74HC varsayılan geçiş süresi

async function runEngine(project: Project, analysis: SimulationRequest['analysis'], extra: Partial<SimulationRequest> = {}): Promise<SimulationResult> {
  const engine = createSimulationEngine();
  try {
    const loaded = engine.loadProject(project);
    if (!loaded.ok) throw new Error(loaded.diagnostics.map((entry) => entry.message).join(' | '));
    return await engine.run({ schemaVersion: SCHEMA_VERSION, analysis, ...extra });
  } finally {
    engine.dispose();
  }
}

/** `values` dizisinin `level` değerini `after` anından sonra ilk kestiği an (doğrusal ara değerleme). */
function crossingTime(time: ArrayLike<number>, values: ArrayLike<number>, level: number, after = 0): number {
  for (let i = 1; i < time.length; i++) {
    if ((time[i] as number) <= after) continue;
    const a = (values[i - 1] as number) - level;
    const b = (values[i] as number) - level;
    if (a === 0 && (time[i - 1] as number) > after) return time[i - 1] as number;
    if (a * b < 0) return (time[i - 1] as number) + ((time[i] as number) - (time[i - 1] as number)) * (a / (a - b));
  }
  return Number.NaN;
}

describe('sayısal çıkış → analog: seviye ve çıkış direnci (DC)', () => {
  it('yüksek çıkış: V = VCC·RL/(RL + R_çıkış); akım besleme bacağından gelir', () => {
    const project = new ProjectBuilder('mixed-high')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('U1', '74hc04')
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('vcc', ['V1.pos', 'U1.VCC'])
      .connect('out', ['U1.1Y', 'RL.a'])
      .ground(['V1.neg', 'U1.GND', 'U1.1A', 'RL.b'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    const current = VCC / (1000 + R_OUT);
    recordAccuracy(SUITE, '74HC04 yüksek çıkış gerilimi (1 kΩ yük)', (VCC * 1000) / (1000 + R_OUT), solution.v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Thévenin bölücü: VCC·RL/(RL + R_çıkış)',
    });
    recordAccuracy(SUITE, '74HC04 yüksek çıkışta besleme bacağı akımı', current, solution.i('U1', 'VCC'), {
      relative: 1e-9,
      unit: 'A',
      source: 'VCC/(RL + R_çıkış); sürücü akımı VCC bacağından akar',
    });
    recordAccuracy(SUITE, '74HC04 yüksek çıkışta çıkış bacağı akımı', -current, solution.i('U1', '1Y'), {
      relative: 1e-9,
      unit: 'A',
      source: '−VCC/(RL + R_çıkış) (bileşenden dışarı)',
    });
    expect(Math.abs(solution.i('U1', 'GND'))).toBeLessThan(1e-12);
    recordAccuracy(SUITE, '74HC04 çıkış sürücüsünde harcanan güç', current * current * R_OUT, solution.p('U1'), {
      relative: 1e-9,
      unit: 'W',
      source: 'I²·R_çıkış',
    });
    const levels = solution.output.snapshot?.components.U1?.visual?.digitalLevels;
    expect(levels?.['1A']).toBe('L');
    expect(levels?.['1Y']).toBe('H');
    expect(solution.output.snapshot?.components.U1?.state.powered).toBe(true);
  });

  it('alçak çıkış: V = VCC·R_çıkış/(RL + R_çıkış); akım toprak bacağından çıkar', () => {
    const project = new ProjectBuilder('mixed-low')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('U1', '74hc04')
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('vcc', ['V1.pos', 'U1.VCC', 'U1.1A', 'RL.a'])
      .connect('out', ['U1.1Y', 'RL.b'])
      .ground(['V1.neg', 'U1.GND'])
      .build();
    const solution = solveDc(project);
    const current = VCC / (1000 + R_OUT);
    recordAccuracy(SUITE, '74HC04 alçak çıkış gerilimi (1 kΩ çekme yükü)', (VCC * R_OUT) / (1000 + R_OUT), solution.v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Thévenin bölücü: VCC·R_çıkış/(RL + R_çıkış)',
    });
    recordAccuracy(SUITE, '74HC04 alçak çıkışta toprak bacağı akımı', -current, solution.i('U1', 'GND'), {
      relative: 1e-9,
      unit: 'A',
      source: '−VCC/(RL + R_çıkış) (bileşenden toprağa)',
    });
    expect(Math.abs(solution.i('U1', 'VCC'))).toBeLessThan(1e-12);
  });

  it('çıkış direnci parametresi uygulanır; mantık zinciri DC çalışma noktasında yerleşir', () => {
    // Altı evirici art arda: çıkış = giriş (çift sayıda evirme).
    const builder = new ProjectBuilder('mixed-chain')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('U1', '74hc04', { outputResistance: 200 })
      .add('RL', 'resistor', { resistance: 1800 })
      .connect('vcc', ['V1.pos', 'U1.VCC', 'U1.1A'])
      .connect('n1', ['U1.1Y', 'U1.2A'])
      .connect('n2', ['U1.2Y', 'U1.3A'])
      .connect('n3', ['U1.3Y', 'U1.4A'])
      .connect('n4', ['U1.4Y', 'U1.5A'])
      .connect('n5', ['U1.5Y', 'U1.6A'])
      .connect('out', ['U1.6Y', 'RL.a'])
      .ground(['V1.neg', 'U1.GND', 'RL.b']);
    const solution = solveDc(builder.build());
    expect(solution.output.ok).toBe(true);
    expect(codes(solution.diagnostics)).not.toContain('ELEC_NO_STABLE_OPERATING_POINT');
    recordAccuracy(SUITE, 'Altı eviricili zincir çıkışı (R_çıkış = 200 Ω, 1,8 kΩ yük)', (VCC * 1800) / 2000, solution.v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: 'VCC·RL/(RL + R_çıkış), çıkış = giriş (H)',
    });
    expect(solution.v('n1')).toBeCloseTo(0, 6);
    expect(solution.v('n2')).toBeCloseTo(VCC, 6);
    expect(solution.v('n5')).toBeCloseTo(0, 6);
  });
});

describe('analog → sayısal giriş: eşikler ve histerezis', () => {
  function inverterWithSource(vcc = VCC) {
    return new ProjectBuilder('mixed-threshold')
      .add('V1', 'dc-voltage-source', { voltage: vcc })
      .add('VIN', 'dc-voltage-source', { voltage: 0 })
      .add('U1', '74hc04')
      .add('RL', 'resistor', { resistance: 100e3 })
      .connect('vcc', ['V1.pos', 'U1.VCC'])
      .connect('in', ['VIN.pos', 'U1.1A'])
      .connect('out', ['U1.1Y', 'RL.a'])
      .ground(['V1.neg', 'VIN.neg', 'U1.GND', 'RL.b'])
      .build();
  }

  async function switchingPoint(vcc: number, start: number, stop: number): Promise<number> {
    const result = await runEngine(
      inverterWithSource(vcc),
      { type: 'dc-sweep', sourceComponentId: 'VIN', start, stop, points: 501 },
      { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] },
    );
    expect(result.status).toBe('completed');
    const sweep = result.sweep;
    if (sweep === undefined) throw new Error('tarama sonucu yok');
    const output = sweep.signals.find((signal) => signal.id === 'out')?.values;
    if (output === undefined) throw new Error('çıkış sinyali yok');
    const initiallyHigh = (output[0] as number) > vcc / 2;
    for (let i = 1; i < output.length; i++) {
      if ((output[i] as number) > vcc / 2 !== initiallyHigh) return sweep.values[i] as number;
    }
    return Number.NaN;
  }

  it('yükselen girişte çıkış VIH = 0,7·VCC eşiğinde, düşen girişte VIL = 0,3·VCC eşiğinde değişir', async () => {
    const step = VCC / 500;
    recordAccuracy(SUITE, '74HC04 yükselen giriş eşiği (VCC = 5 V)', 0.7 * VCC, await switchingPoint(VCC, 0, VCC), {
      absolute: step * 1.01,
      unit: 'V',
      source: 'VIH = 0,7·VCC (tarama adımı 10 mV)',
    });
    recordAccuracy(SUITE, '74HC04 düşen giriş eşiği (VCC = 5 V)', 0.3 * VCC, await switchingPoint(VCC, VCC, 0), {
      absolute: step * 1.01,
      unit: 'V',
      source: 'VIL = 0,3·VCC (tarama adımı 10 mV)',
    });
  });

  it('eşikler besleme gerilimiyle ölçeklenir (VCC = 3,3 V)', async () => {
    const step = 3.3 / 500;
    recordAccuracy(SUITE, '74HC04 yükselen giriş eşiği (VCC = 3,3 V)', 0.7 * 3.3, await switchingPoint(3.3, 0, 3.3), {
      absolute: step * 1.01,
      unit: 'V',
      source: 'VIH = 0,7·VCC',
    });
  });

  it('geçici durumda eşik geçiş anı konumlanır; çıkış t_geçiş + t_pd + t_r/2 anında yarı seviyededir', () => {
    const project = inverterWithSource();
    const source = project.components.find((component) => component.id === 'VIN');
    Object.assign(source?.parameters as Record<string, unknown>, {
      waveform: 'pwl',
      points: [
        [0, 0],
        [1e-3, 5],
        [2e-3, 5],
        [3e-3, 0],
        [4e-3, 0],
      ],
    });
    const solution = solveTransient(project, { stopTime: 4e-3 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    expect(solution.output.ok).toBe(true);
    const high = (VCC * 100e3) / (100e3 + R_OUT);
    const falling = crossingTime(solution.time, solution.wave('out'), high / 2);
    const rising = crossingTime(solution.time, solution.wave('out'), high / 2, 2e-3);
    recordAccuracy(SUITE, 'Eşik geçişi konumlama: çıkış düşen kenarı (giriş 3,5 V eşiğini 0,7 ms anında geçer)', 0.7e-3 + T_PD + T_R / 2, falling, {
      absolute: 5e-11,
      unit: 's',
      source: 't(VIH) + t_pd + t_r/2 = 0,7 ms + 10 ns + 3 ns',
    });
    recordAccuracy(SUITE, 'Eşik geçişi konumlama: çıkış yükselen kenarı (giriş 1,5 V eşiğini 2,7 ms anında geçer)', 2.7e-3 + T_PD + T_R / 2, rising, {
      absolute: 5e-11,
      unit: 's',
      source: 't(VIL) + t_pd + t_r/2 = 2,7 ms + 10 ns + 3 ns',
    });
    const trace = solution.output.waveforms?.digital.find((entry) => entry.id === 'd(U1.1A)');
    expect(trace).toBeDefined();
    if (trace) {
      expect(levelOfTrace(trace, 0.69e-3)).toBe('L');
      expect(levelOfTrace(trace, 0.71e-3)).toBe('H');
      expect(levelOfTrace(trace, 2.69e-3)).toBe('H');
      expect(levelOfTrace(trace, 2.71e-3)).toBe('L');
    }
  });

  it('histerezis: eşikler arasında kalan giriş çıkışı değiştirmez', () => {
    const project = inverterWithSource();
    const source = project.components.find((component) => component.id === 'VIN');
    Object.assign(source?.parameters as Record<string, unknown>, {
      waveform: 'pwl',
      points: [
        [0, 0],
        [1e-3, 3.4], // VIH altında kalır
        [2e-3, 0],
      ],
    });
    const solution = solveTransient(project, { stopTime: 2e-3 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    const wave = solution.wave('out');
    let minimum = Number.POSITIVE_INFINITY;
    for (const value of wave) minimum = Math.min(minimum, value);
    expect(minimum).toBeGreaterThan(4.9);
  });
});

describe('saat ve olay eşzamanlaması', () => {
  it('saat kenarı RC devresini tam olay anında sürer (birinci derece yanıt)', () => {
    const resistance = 1000;
    const capacitance = 100e-9;
    const project = new ProjectBuilder('mixed-clock-rc')
      .add('CLK', 'clock-source', { frequency: 1000 })
      .add('R1', 'resistor', { resistance })
      .add('C1', 'capacitor', { capacitance })
      .connect('clk', ['CLK.out', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['C1.neg'])
      .build();
    const solution = solveTransient(
      project,
      { stopTime: 1e-3 },
      {
        probes: [
          { kind: 'node-voltage', nodeId: 'out', id: 'out' },
          { kind: 'node-voltage', nodeId: 'clk', id: 'clk' },
        ],
      },
    );
    expect(solution.output.ok).toBe(true);
    // İlk yükselen kenar 0,5 ms: çıkış rampası t_r sürer; τ = (R + R_çıkış)·C.
    const tau = (resistance + R_OUT) * capacitance;
    const edge = 0.5e-3;
    for (const multiple of [1, 2, 3]) {
      const time = edge + T_R / 2 + multiple * tau;
      recordAccuracy(SUITE, `Saat sürümlü RC: v_C(kenar + t_r/2 + ${multiple}τ)`, VCC * (1 - Math.exp(-multiple)), solution.at('out', time), {
        relative: 2e-3,
        unit: 'V',
        source: 'VCC·(1 − e^(−t/τ)), τ = (R + R_çıkış)·C, rampa t_r/2 gecikmeye eşdeğer',
      });
    }
    // Kenardan hemen önce kondansatör boş olmalı (olay, analog zamanın önüne geçmemiştir).
    expect(Math.abs(solution.at('out', edge - 1e-9))).toBeLessThan(1e-6);
    expect(Math.abs(solution.at('clk', edge - 1e-9))).toBeLessThan(1e-6);
  });

  it('üç eviricili zincirde gecikme: eşik geçişleri + yayılma gecikmeleri toplamı', () => {
    const project = new ProjectBuilder('mixed-chain-timing')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('CLK', 'clock-source', { frequency: 1e6 })
      .add('U1', '74hc04')
      .connect('vcc', ['V1.pos', 'U1.VCC'])
      .connect('clk', ['CLK.out', 'U1.1A'])
      .connect('n1', ['U1.1Y', 'U1.2A'])
      .connect('n2', ['U1.2Y', 'U1.3A'])
      .connect('out', ['U1.3Y'])
      .ground(['V1.neg', 'U1.GND'])
      .build();
    const solution = solveTransient(project, { stopTime: 2e-6 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    expect(solution.output.ok).toBe(true);
    // Saat 0,5 µs'de yükselir. Her aşama: giriş rampası eşiğe 0,7·t_r'de ulaşır, sonra t_pd.
    // Toplam: 3·(0,7·t_r + t_pd) + t_r/2 (son çıkışın yarı seviyesi).
    const expected = 0.5e-6 + 3 * (0.7 * T_R + T_PD) + T_R / 2;
    const measured = crossingTime(solution.time, solution.wave('out'), VCC / 2, 0.4e-6);
    recordAccuracy(SUITE, 'Karma sinyal evirici zinciri toplam gecikmesi', expected, measured, {
      absolute: 2e-11,
      unit: 's',
      source: '3·(0,7·t_r + t_pd) + t_r/2 = 45,6 ns (kenardan sonra)',
    });
  });

  it('zamanlanmış durum değişikliği sayısal çıkışı tam zamanında değiştirir', () => {
    const project = new ProjectBuilder('mixed-event')
      .add('S1', 'logic-input', { level: 'L' })
      .add('RL', 'resistor', { resistance: 10e3 })
      .connect('out', ['S1.out', 'RL.a'])
      .ground(['RL.b'])
      .build();
    const solution = solveTransient(
      project,
      { stopTime: 2e-3, events: [{ time: 1e-3, componentId: 'S1', state: { level: 'H' } }] },
      { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] },
    );
    expect(solution.output.ok).toBe(true);
    const high = (VCC * 10e3) / (10e3 + R_OUT);
    recordAccuracy(SUITE, 'Zamanlanmış mantık girişi: çıkışın yarı seviyeye ulaşma anı', 1e-3 + T_R / 2, crossingTime(solution.time, solution.wave('out'), high / 2), {
      absolute: 2e-11,
      unit: 's',
      source: 't_olay + t_r/2',
    });
    expect(solution.at('out', 1.5e-3)).toBeCloseTo(high, 9);
  });

  it('çekirdeğin pikosaniye ızgarasına denk gelmeyen bir anda değişen sayısal durum adımı çökertmez', () => {
    // Çekirdek tam pikosaniye sayar; analog zaman herhangi bir andadır. Etkileşimli ya da zamanlanmış
    // bir durum değişikliği analog zamanın en yakın pikosaniyesine zamanlanır: yuvarlama yukarı
    // olduğunda olay, analog zamanın bir pikosaniyenin kesri kadar SONRASINA düşer. Canlı
    // simülasyonda en küçük adım (bir saatlik pencerede 0,36 ns) bu aralıktan büyüktür: olaya atılan
    // minik adımdan sonraki adım önerisi en küçük adımın altında kalıp analizi "zaman adımı çok
    // küçük" hatasıyla bitirmemelidir. Burada aynı koşul en küçük adım 0,1 ns verilerek kurulur.
    // Giriş ile evirici arasındaki ağ yalnızca sayısaldır: olay analog devrede hemen bir süreksizlik
    // üretmez, yani adım denetimini kendiliğinden kurtaran bir yeniden başlatma olmaz.
    const tau = (10e3 + R_OUT) * 10e-9;
    for (const offset of [0.6e-12, 0.9e-12, 0.51e-12, 0.4e-12, 0]) {
      // Önce hiçbir çıkışı değiştirmeyen olay: giriş zaten bulunduğu seviyeye ayarlanır. Çıkış
      // değişmediği için analog devrede süreksizlik (ve adımı yenileyen yeniden başlatma) olmaz;
      // düzeltmeden önce analizi durduran tam da buydu.
      const idle = solveTransient(
        new ProjectBuilder('mixed-off-grid-idle')
          .add('V1', 'dc-voltage-source', { voltage: VCC })
          .add('S1', 'logic-input', { level: 'L' })
          .add('U1', '74hc04')
          .add('RL', 'resistor', { resistance: 10e3 })
          .connect('vcc', ['V1.pos', 'U1.14'])
          .connect('in', ['S1.out', 'U1.1'])
          .connect('out', ['U1.2', 'RL.a'])
          .ground(['V1.neg', 'U1.7', 'RL.b'])
          .build(),
        { stopTime: 3e-3, minStep: 1e-10, events: [{ time: 1e-3 + offset, componentId: 'S1', state: { level: 'L' } }] },
        { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] },
      );
      expect(codes(idle.diagnostics), `değişmeyen seviye, olay anı 1 ms + ${offset} s`).not.toContain('NUM_TIMESTEP_TOO_SMALL');
      expect(idle.output.ok, `değişmeyen seviye, olay anı 1 ms + ${offset} s`).toBe(true);
      expect(idle.at('out', 2.5e-3)).toBeCloseTo((VCC * 10e3) / (10e3 + R_OUT), 9);

      const project = new ProjectBuilder('mixed-off-grid')
        .add('V1', 'dc-voltage-source', { voltage: VCC })
        .add('S1', 'logic-input', { level: 'L' })
        .add('U1', '74hc04')
        .add('RL', 'resistor', { resistance: 10e3 })
        .add('C1', 'capacitor', { capacitance: 10e-9 })
        .connect('vcc', ['V1.pos', 'U1.14'])
        .connect('in', ['S1.out', 'U1.1'])
        .connect('out', ['U1.2', 'RL.a'])
        .connect('rc', ['RL.b', 'C1.a'])
        .ground(['V1.neg', 'U1.7', 'C1.b'])
        .build();
      const eventTime = 1e-3 + offset;
      const solution = solveTransient(
        project,
        { stopTime: 3e-3, minStep: 1e-10, events: [{ time: eventTime, componentId: 'S1', state: { level: 'H' } }] },
        { probes: [{ kind: 'node-voltage', nodeId: 'rc', id: 'rc' }] },
      );
      expect(codes(solution.diagnostics), `olay anı 1 ms + ${offset} s`).not.toContain('NUM_TIMESTEP_TOO_SMALL');
      expect(solution.output.ok, `olay anı 1 ms + ${offset} s`).toBe(true);
      // Evirici çıkışı olaydan önce yüksektir (kondansatör dolu), olaydan sonra alçağa iner:
      // RC boşalması v(t) = VCC·e^(−(t − t0)/τ), τ = (RL + R_çıkış)·C, t0 = t_olay + t_pd + t_r/2.
      expect(solution.at('rc', 0.9e-3)).toBeCloseTo(VCC, 3);
      const elapsed = 1.1e-3 - (eventTime + T_PD + T_R / 2);
      const expected = VCC * Math.exp(-elapsed / tau);
      if (offset === 0.6e-12) {
        recordAccuracy(SUITE, 'Izgara dışı anda değişen mantık girişi: RC boşalması, olaydan 100 µs sonra', expected, solution.at('rc', 1.1e-3), {
          relative: 2e-3,
          unit: 'V',
          source: 'VCC·e^(−(t − t_olay − t_pd − t_r/2)/τ), τ = (RL + R_çıkış)·C',
        });
      } else {
        expect(Math.abs(solution.at('rc', 1.1e-3) / expected - 1), `olay anı 1 ms + ${offset} s`).toBeLessThan(2e-3);
      }
    }
  });
});

describe('besleme ve üç durumlu çıkış', () => {
  it('yetersiz beslemede çıkış yüksek empedanstır ve uyarı verilir', () => {
    const project = new ProjectBuilder('mixed-unpowered')
      .add('V1', 'dc-voltage-source', { voltage: 1 })
      .add('U1', '74hc04')
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('vcc', ['V1.pos', 'U1.VCC'])
      .connect('out', ['U1.1Y', 'RL.a'])
      .ground(['V1.neg', 'U1.GND', 'U1.1A', 'RL.b'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    expect(Math.abs(solution.v('out'))).toBeLessThan(1e-6);
    const supply = solution.diagnostics.list().filter((entry) => entry.code === 'ELEC_SUPPLY_INVALID');
    expect(supply).toHaveLength(1);
    expect(supply[0]?.componentIds).toEqual(['U1']);
    expect(supply[0]?.severity).toBe('warning');
    expect(solution.output.snapshot?.components.U1?.state.powered).toBe(false);
    expect(solution.output.snapshot?.components.U1?.visual?.digitalLevels?.['1Y']).toBe('Z');
  });

  it('besleme bacakları bağlı olmayan tümdevre çalışmaz ve uyarı verilir', () => {
    const project = new ProjectBuilder('mixed-no-supply')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('U1', '74hc04')
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('in', ['V1.pos', 'U1.1A'])
      .connect('out', ['U1.1Y', 'RL.a'])
      .ground(['V1.neg', 'RL.b'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    expect(Math.abs(solution.v('out'))).toBeLessThan(1e-6);
    expect(codes(solution.diagnostics)).toContain('ELEC_SUPPLY_INVALID');
  });

  it('ters besleme uyarısı', () => {
    const project = new ProjectBuilder('mixed-reverse')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('U1', '74hc04')
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('rail', ['V1.pos', 'U1.GND'])
      .connect('out', ['U1.1Y', 'RL.a'])
      .ground(['V1.neg', 'U1.VCC', 'U1.1A', 'RL.b'])
      .build();
    const solution = solveDc(project);
    expect(codes(solution.diagnostics)).toContain('ELEC_REVERSE_POLARITY');
  });

  it('74HC595 üç durumlu çıkış: OE yüksekken hat çekme direnciyle belirlenir', () => {
    const build = (enable: 'L' | 'H') =>
      new ProjectBuilder('mixed-tristate')
        .add('V1', 'dc-voltage-source', { voltage: VCC })
        .add('U1', '74hc595')
        .add('RP', 'resistor', { resistance: 10e3 })
        .connect('vcc', ['V1.pos', 'U1.VCC', 'U1.SRCLR', 'RP.a', ...(enable === 'H' ? ['U1.OE'] : [])])
        .connect('qa', ['U1.QA', 'RP.b'])
        .ground(['V1.neg', 'U1.GND', 'U1.SER', 'U1.SRCLK', 'U1.RCLK', ...(enable === 'L' ? ['U1.OE'] : [])])
        .build();
    const enabled = solveDc(build('L'));
    recordAccuracy(SUITE, '74HC595 etkin alçak çıkış (10 kΩ çekme direnci)', (VCC * R_OUT) / (10e3 + R_OUT), enabled.v('qa'), {
      relative: 1e-9,
      unit: 'V',
      source: 'VCC·R_çıkış/(R_çekme + R_çıkış)',
    });
    const disabled = solveDc(build('H'));
    recordAccuracy(SUITE, '74HC595 yüksek empedans çıkış (10 kΩ çekme direnci)', VCC, disabled.v('qa'), {
      absolute: 1e-6,
      unit: 'V',
      source: 'Sürücü devre dışı: hat çekme direnciyle VCC',
    });
    expect(disabled.output.snapshot?.components.U1?.visual?.digitalLevels?.QA).toBe('Z');
  });
});

describe('motor üzerinden karma sinyal analizi', () => {
  function counterCircuit() {
    // Saat → 74HC74 ikiye bölücü → LED (analog yük).
    return new ProjectBuilder('mixed-engine')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('CLK', 'clock-source', { frequency: 10e3 })
      .add('U1', '74hc74')
      .add('R1', 'resistor', { resistance: 330 })
      .add('D1', 'led', { color: 'red' })
      .connect('vcc', ['V1.pos', 'U1.VCC', 'U1.1PRE', 'U1.1CLR'])
      .connect('clk', ['CLK.out', 'U1.1CLK'])
      .connect('d', ['U1.1Qn', 'U1.1D'])
      .connect('q', ['U1.1Q', 'R1.a'])
      .connect('led', ['R1.b', 'D1.anode'])
      .ground(['V1.neg', 'U1.GND', 'D1.cathode'])
      .build();
  }

  it('analiz "mixed" olarak raporlanır; sayısal izler ve mantık seviyeleri sonuçta yer alır', async () => {
    const result = await runEngine(
      counterCircuit(),
      { type: 'transient', stopTime: 1e-3 },
      { probes: [{ kind: 'node-voltage', nodeId: 'q', id: 'q' }, { kind: 'component-current', componentId: 'D1', id: 'i_led' }] },
    );
    expect(result.status).toBe('completed');
    expect(result.analysis).toBe('mixed');
    const trace = getDigitalTrace(result, 'd(U1.1Q)');
    expect(trace).toBeDefined();
    if (trace === undefined) return;
    // 10 kHz saat: yükselen kenarlar 50 µs, 150 µs, ...; Q her kenarda değişir → 5 kHz.
    const rising: number[] = [];
    for (let i = 1; i < trace.times.length; i++) if (trace.states[i] === 1) rising.push(trace.times[i] as number);
    expect(rising.length).toBeGreaterThanOrEqual(4);
    recordAccuracy(SUITE, 'Karma 74HC74 ikiye bölücü: Q periyodu', 200e-6, (rising[2] as number) - (rising[1] as number), {
      absolute: 1e-10,
      unit: 's',
      source: '2 / f_saat (f_saat = 10 kHz)',
    });
    // İlk Q yükselişi: saat kenarı 50 µs + giriş rampasının VIH'ye ulaşması (0,7·t_r) + t_pd (20 ns)
    recordAccuracy(SUITE, 'Karma 74HC74: saat kenarından Q olayına gecikme', 50e-6 + 0.7 * T_R + 20e-9, rising[0] as number, {
      absolute: 2e-11,
      unit: 's',
      source: 't_kenar + 0,7·t_r + t_pd(74HC74 = 20 ns)',
    });
    const led = result.components.D1;
    expect(led?.modelId).toBe('led');
    expect(result.components.U1?.visual?.digitalLevels?.['1Q']).toMatch(/^[LH]$/);
    expect(result.components.U1?.state['ff1.q']).toBeTypeOf('number');
    // LED akımı Q yüksekken akar: tepe akım (VCC − V_f)/(R1 + R_çıkış) mertebesinde olmalı.
    const current = result.waveforms?.signals.find((signal) => signal.id === 'i_led')?.values;
    let peak = 0;
    for (const value of current ?? []) peak = Math.max(peak, value);
    expect(peak).toBeGreaterThan(5e-3);
    expect(peak).toBeLessThan(12e-3);
  });

  it('DC analizinde mantık durumu yerleşir ve seviyeler raporlanır', async () => {
    const result = await runEngine(counterCircuit(), { type: 'dc' });
    expect(result.status).toBe('completed');
    expect(result.analysis).toBe('dc');
    const levels = result.components.U1?.visual?.digitalLevels;
    expect(levels?.['1Q']).toBe('L');
    expect(levels?.['1Qn']).toBe('H');
    expect(levels?.['1D']).toBe('H');
    expect(result.nodeVoltages.q).toBeLessThan(0.01);
  });

  it('sayısal olay sınırı aşıldığında karma analiz açık hata ile durur', async () => {
    const result = await runEngine(counterCircuit(), { type: 'transient', stopTime: 0.1 }, { limits: { maxDigitalEvents: 200 } });
    expect(result.status).toBe('failed');
    expect(result.diagnostics.map((entry) => entry.code)).toContain('DIG_EVENT_LIMIT');
    expect(result.simulationTime).toBeGreaterThan(0);
    expect(result.simulationTime).toBeLessThan(0.1);
  });

  it('yalnızca saf sayısal analizi destekleyen model karma analizde açıkça reddedilir', async () => {
    const project = new ProjectBuilder('mixed-unsupported')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('PU', 'logic-pull-up')
      .add('R1', 'resistor', { resistance: 1000 })
      .connect('n', ['V1.pos', 'PU.a', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const result = await runEngine(project, { type: 'dc' });
    expect(result.status).toBe('failed');
    expect(result.diagnostics.map((entry) => entry.code)).toContain('MODEL_ANALYSIS_UNSUPPORTED');
  });
});

describe('güç verildiğindeki durum: kendi çıkışına bağlı girişler ve başlangıç koşullarından başlama', () => {
  /** 1 kHz saat → CD4017; Q5 çıkışı sıfırlama girişine bağlı: sayıcı 0–4 arasında döner. */
  function selfResettingCounter(): Project {
    return new ProjectBuilder('mixed-self-reset')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('CLK', 'clock-source', { frequency: 1e3 })
      .add('U1', 'cd4017')
      .add('R1', 'resistor', { resistance: 10e3 })
      .connect('vdd', ['V1.pos', 'U1.VDD'])
      .connect('clk', ['CLK.out', 'U1.CLK'])
      .connect('rst', ['U1.Q5', 'U1.RST'])
      .connect('q0', ['U1.Q0', 'R1.a'])
      .ground(['V1.neg', 'U1.VSS', 'U1.INH', 'R1.b'])
      .build();
  }

  /** Q0 izinin yükselen kenarları. */
  function risingEdges(result: SimulationResult, id: string): number[] {
    const trace = getDigitalTrace(result, id);
    const edges: number[] = [];
    if (trace === undefined) return edges;
    for (let i = 1; i < trace.times.length; i++) if (trace.states[i] === 1 && trace.states[i - 1] !== 1) edges.push(trace.times[i] as number);
    return edges;
  }

  it('DC çalışma noktası: sayıcı başlangıç durumundadır (Q0 = 1), sıfırlama girişi 0 okunur', async () => {
    // İlk analog çözüm çıkışları ray ortasında (X) görseydi RST girişi "bilinmiyor" okunur, sayıcı
    // durumunu yitirir ve çıkışlarını yeniden X sürerdi: çözüm kendini doğrulayan bir belirsizlikte kalırdı.
    const result = await runEngine(selfResettingCounter(), { type: 'dc' });
    expect(result.status).toBe('completed');
    const levels = result.components.U1?.visual?.digitalLevels;
    expect(levels?.Q0).toBe('H');
    expect(levels?.Q5).toBe('L');
    expect(levels?.RST).toBe('L');
    expect(result.components.U1?.state.count).toBe(0);
    recordAccuracy(SUITE, 'Kendini sıfırlayan CD4017: DC’de Q0 çıkış gerilimi (10 kΩ yük)', (VCC * 10e3) / (10e3 + 400), result.nodeVoltages.q0 as number, {
      relative: 1e-9,
      unit: 'V',
      source: 'VDD·RL/(RL + R_çıkış), R_çıkış = 400 Ω (CD4000)',
    });
  });

  for (const startMode of ['operating-point', 'initial-conditions'] as const) {
    it(`geçici durum (${startMode}): sayıcı beş darbede bir Q0’a döner`, async () => {
      const result = await runEngine(selfResettingCounter(), { type: 'transient', stopTime: 16e-3, startMode });
      expect(result.status).toBe('completed');
      const trace = getDigitalTrace(result, 'd(U1.Q0)');
      expect(trace).toBeDefined();
      if (trace === undefined) return;
      // Hiçbir anda belirsiz (X) değildir.
      expect([...trace.states].every((state) => state === 0 || state === 1)).toBe(true);
      const edges = risingEdges(result, 'd(U1.Q0)');
      expect(edges.length).toBeGreaterThanOrEqual(3);
      recordAccuracy(SUITE, `Kendini sıfırlayan CD4017 (${startMode}): Q0 periyodu`, 5e-3, (edges[2] as number) - (edges[1] as number), {
        absolute: 1e-8,
        unit: 's',
        source: '5 / f_saat (Q5 → RST: sayıcı 0–4 arasında döner)',
      });
    });
  }

  it('başlangıç koşullarından başlayan analizde sabit girişler çekirdeğe ulaşır: 74HC74 ikiye böler', async () => {
    // PRE′ ve CLR′ beslemeye bağlıdır ve analiz boyunca hiç değişmez. t = 0⁺ çözümü bu girişlerin
    // seviyesini kurar; seviye çekirdeğe iletilmezse flip-flop onları X görür ve Q belirsiz kalır.
    const project = new ProjectBuilder('mixed-ic-start')
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('CLK', 'clock-source', { frequency: 1e3 })
      .add('U1', '74hc74')
      .add('R1', 'resistor', { resistance: 10e3 })
      .connect('vcc', ['V1.pos', 'U1.VCC', 'U1.1PRE', 'U1.1CLR'])
      .connect('clk', ['CLK.out', 'U1.1CLK'])
      .connect('d', ['U1.1Qn', 'U1.1D'])
      .connect('q', ['U1.1Q', 'R1.a'])
      .ground(['V1.neg', 'U1.GND', 'R1.b'])
      .build();
    const result = await runEngine(project, { type: 'transient', stopTime: 8e-3, startMode: 'initial-conditions' });
    expect(result.status).toBe('completed');
    const trace = getDigitalTrace(result, 'd(U1.1Q)');
    expect(trace).toBeDefined();
    if (trace === undefined) return;
    expect([...trace.states].every((state) => state === 0 || state === 1)).toBe(true);
    const edges = risingEdges(result, 'd(U1.1Q)');
    expect(edges.length).toBeGreaterThanOrEqual(3);
    recordAccuracy(SUITE, '74HC74 ikiye bölücü (başlangıç koşullarından): Q periyodu', 2e-3, (edges[2] as number) - (edges[1] as number), {
      absolute: 1e-8,
      unit: 's',
      source: '2 / f_saat (f_saat = 1 kHz)',
    });
  });
});
