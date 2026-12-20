/**
 * Sanal laboratuvar cihazları: multimetre, osiloskop, fonksiyon üreteci,
 * laboratuvar güç kaynağı ve mantık analizörü. Tüm okumalar gerçek motor
 * çalıştırmalarından gelir; referanslar analitiktir.
 */

import { describe, expect, it } from 'vitest';
import {
  ProjectBuilder,
  SCHEMA_VERSION,
  autoScale,
  captureLogicAnalyzer,
  captureOscilloscope,
  createFunctionGenerator,
  createPowerSupply,
  createSimulationEngine,
  functionGeneratorOutput,
  measureWaveform,
  measureWithMultimeter,
  readPowerSupply,
} from '../../src/index.ts';
import type { FunctionGeneratorSettings, Project, SimulationRequest, SimulationResult } from '../../src/index.ts';
import { recordAccuracy } from '../helpers/harness.ts';
import { solveDiodeResistor, vtAt } from '../helpers/reference.ts';

const SUITE = 'instruments';

async function runEngine(project: Project, analysis: SimulationRequest['analysis'], extra: Partial<SimulationRequest> = {}): Promise<SimulationResult> {
  const engine = createSimulationEngine();
  try {
    engine.loadProject(project);
    return await engine.run({ schemaVersion: SCHEMA_VERSION, analysis, ...extra });
  } finally {
    engine.dispose();
  }
}

const pin = (componentId: string, pinId: string) => ({ componentId, pinId });

describe('multimetre', () => {
  function divider(r1: number, r2: number) {
    return new ProjectBuilder('dmm-divider')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('R1', 'resistor', { resistance: r1 })
      .add('R2', 'resistor', { resistance: r2 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'R2.a'])
      .ground(['V1.neg', 'R2.b'])
      .build();
  }

  it('DC gerilim: 10 MΩ giriş direncinin yükleme etkisi ölçüme yansır', async () => {
    const project = divider(1e6, 1e6);
    const reading = await measureWithMultimeter(project, { mode: 'dc-voltage', positive: pin('R2', 'a'), negative: pin('R2', 'b') });
    const loaded = (1e6 * 10e6) / (1e6 + 10e6);
    recordAccuracy(SUITE, 'Multimetre DC gerilim (1 MΩ/1 MΩ bölücü, 10 MΩ giriş)', (10 * loaded) / (1e6 + loaded), reading.value ?? Number.NaN, {
      relative: 1e-9,
      unit: 'V',
      source: '10 V · (R₂∥R_giriş)/(R₁ + R₂∥R_giriş) = 4,7619 V (ideal 5 V değil)',
    });
    expect(reading.display).toBe('4,762 V');
    expect(reading.reliable).toBe(true);
    // İdeale yakın cihaz: giriş direnci çok büyük seçilirse 5 V'a yaklaşır.
    const ideal = await measureWithMultimeter(project, { mode: 'dc-voltage', positive: pin('R2', 'a'), negative: pin('R2', 'b'), inputResistance: 1e15 });
    expect(ideal.value).toBeCloseTo(5, 6);
    // Yetkili proje değişmedi.
    expect(project.components.map((component) => component.id)).toEqual(['V1', 'R1', 'R2', 'GND']);
    expect(project.wires).toHaveLength(0);
  });

  it('DC akım: şönt araya girer; yön ağdan bacağa doğru pozitiftir', async () => {
    const project = divider(1000, 3000);
    const reading = await measureWithMultimeter(project, { mode: 'dc-current', seriesPin: pin('R1', 'a') });
    recordAccuracy(SUITE, 'Multimetre DC akım (0,1 Ω şönt)', 10 / 4000.1, reading.value ?? Number.NaN, {
      relative: 1e-9,
      unit: 'A',
      source: 'V/(R₁ + R₂ + R_şönt)',
    });
    const reversed = await measureWithMultimeter(project, { mode: 'dc-current', seriesPin: pin('R1', 'b') });
    expect(reversed.value).toBeCloseTo(-10 / 4000.1, 12);
    const missing = await measureWithMultimeter(project, { mode: 'dc-current', seriesPin: pin('R1', 'x') });
    expect(missing.diagnostics.map((entry) => entry.code)).toContain('INSTR_INVALID_CONFIGURATION');
  });

  function network(powered: boolean) {
    const builder = new ProjectBuilder('dmm-ohm')
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 2000 })
      .add('R3', 'resistor', { resistance: 2000 })
      .connect('a', ['R1.a', 'R2.a'])
      .connect('m', ['R2.b', 'R3.a'])
      .connect('b', ['R1.b', 'R3.b']);
    if (powered) builder.add('V1', 'battery', { voltage: 9 }).connect('a', ['V1.pos']).connect('b', ['V1.neg']);
    return builder.build();
  }

  it('direnç: enerjisiz devrede eşdeğer direnç', async () => {
    const reading = await measureWithMultimeter(network(false), { mode: 'resistance', positive: pin('R1', 'a'), negative: pin('R1', 'b') });
    recordAccuracy(SUITE, 'Multimetre direnç (1 kΩ ∥ (2 kΩ + 2 kΩ))', 800, reading.value ?? Number.NaN, {
      relative: 1e-9,
      unit: 'Ω',
      source: 'R₁ ∥ (R₂ + R₃)',
    });
    expect(reading.reliable).toBe(true);
    expect(reading.diagnostics.map((entry) => entry.code)).not.toContain('INSTR_RESISTANCE_ENERGIZED');
    expect(reading.display).toBe('800 Ω');
  });

  it('direnç: enerjili devrede uyarı verilir ve okuma güvenilmez işaretlenir', async () => {
    const reading = await measureWithMultimeter(network(true), { mode: 'resistance', positive: pin('R1', 'a'), negative: pin('R1', 'b') });
    expect(reading.reliable).toBe(false);
    const warning = reading.diagnostics.find((entry) => entry.code === 'INSTR_RESISTANCE_ENERGIZED');
    expect(warning?.severity).toBe('warning');
    expect(warning?.message).toContain('Enerjili devrede');
  });

  it('süreklilik ve açık devre', async () => {
    const build = (resistance: number | null) => {
      const builder = new ProjectBuilder('dmm-cont').add('RA', 'resistor', { resistance: 1 }).add('RB', 'resistor', { resistance: 1 });
      if (resistance !== null) builder.add('RX', 'resistor', { resistance }).connect('n1', ['RA.b', 'RX.a']).connect('n2', ['RX.b', 'RB.a']);
      else builder.connect('n1', ['RA.b']).connect('n2', ['RB.a']);
      return builder.build();
    };
    const config = { mode: 'continuity' as const, positive: pin('RA', 'a'), negative: pin('RB', 'b') };
    const closed = await measureWithMultimeter(build(10), config);
    expect(closed.continuity).toBe(true);
    expect(closed.value).toBeCloseTo(12, 9);
    const high = await measureWithMultimeter(build(1000), config);
    expect(high.continuity).toBe(false);
    const open = await measureWithMultimeter(build(null), config);
    expect(open.overload).toBe(true);
    expect(open.display).toBe('OL');
    expect(open.continuity).toBe(false);
  });

  it('diyot testi: ileri yönde eklem gerilimi, ters yönde OL', async () => {
    const project = new ProjectBuilder('dmm-diode').add('D1', 'diode').add('RA', 'resistor', { resistance: 1e-3 }).connect('k', ['D1.cathode', 'RA.a']).build();
    const forward = await measureWithMultimeter(project, { mode: 'diode', positive: pin('D1', 'anode'), negative: pin('RA', 'b') });
    const reference = solveDiodeResistor(3, 3000 + 1e-3, 1e-14, 1, vtAt(25));
    recordAccuracy(SUITE, 'Multimetre diyot testi ileri gerilimi (3 V / 3 kΩ test kaynağı)', reference.diodeVoltage + reference.current * 1e-3, forward.value ?? Number.NaN, {
      relative: 1e-6,
      unit: 'V',
      source: 'Shockley diyodu + seri direnç: Lambert W analitik çözümü',
    });
    const reverse = await measureWithMultimeter(project, { mode: 'diode', positive: pin('RA', 'b'), negative: pin('D1', 'anode') });
    expect(reverse.overload).toBe(true);
    expect(reverse.display).toBe('OL');
  });

  it('AC gerilim ve akım: AC bileşenin gerçek RMS değeri, DC bileşen ayrı raporlanır', async () => {
    const project = new ProjectBuilder('dmm-ac')
      .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 2, offset: 1, frequency: 1000 })
      .add('R1', 'resistor', { resistance: 1000 })
      .connect('a', ['V1.pos', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const voltage = await measureWithMultimeter(project, { mode: 'ac-voltage', positive: pin('R1', 'a'), negative: pin('R1', 'b'), window: { duration: 5e-3 } });
    recordAccuracy(SUITE, 'Multimetre AC gerilim (2 V tepe sinüs + 1 V DC)', 2 / Math.SQRT2, voltage.value ?? Number.NaN, {
      relative: 1e-3,
      unit: 'V',
      source: 'A/√2 (DC bileşen hariç)',
    });
    expect(voltage.dcComponent).toBeCloseTo(1, 3);
    expect(voltage.frequency).toBeCloseTo(1000, 0);
    const current = await measureWithMultimeter(project, { mode: 'ac-current', seriesPin: pin('R1', 'a'), window: { duration: 5e-3 } });
    recordAccuracy(SUITE, 'Multimetre AC akım (1 kΩ yük)', 2 / Math.SQRT2 / 1000.1, current.value ?? Number.NaN, {
      relative: 1e-3,
      unit: 'A',
      source: '(A/√2)/(R + R_şönt)',
    });
    const noWindow = await measureWithMultimeter(project, { mode: 'ac-voltage', positive: pin('R1', 'a'), negative: pin('R1', 'b') });
    expect(noWindow.diagnostics.map((entry) => entry.code)).toContain('INSTR_INVALID_CONFIGURATION');
  });

  it('aralık aşımı "OL" olarak gösterilir', async () => {
    const reading = await measureWithMultimeter(divider(1000, 1000), { mode: 'dc-voltage', positive: pin('R2', 'a'), negative: pin('R2', 'b'), range: 2 });
    expect(reading.overload).toBe(true);
    expect(reading.value).toBeNull();
    expect(reading.diagnostics.map((entry) => entry.code)).toContain('INSTR_OVERLOAD');
  });
});

describe('osiloskop', () => {
  async function capture(): Promise<SimulationResult> {
    const project = new ProjectBuilder('scope')
      .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 2, offset: 0.5, frequency: 1000 })
      .add('V2', 'voltage-source', { waveform: 'square', amplitude: 1, offset: 1, frequency: 2000, dutyCycle: 0.25, riseTime: 1e-7, fallTime: 1e-7 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 1000 })
      .connect('sine', ['V1.pos', 'R1.a'])
      .connect('square', ['V2.pos', 'R2.a'])
      .ground(['V1.neg', 'V2.neg', 'R1.b', 'R2.b'])
      .build();
    return runEngine(
      project,
      { type: 'transient', stopTime: 10e-3, maxStep: 5e-6 },
      {
        probes: [
          { kind: 'node-voltage', nodeId: 'sine', id: 'ch1' },
          { kind: 'node-voltage', nodeId: 'square', id: 'ch2' },
        ],
      },
    );
  }

  it('otomatik ölçümler: frekans, tepe, tepeden tepeye, RMS, ortalama, görev oranı', async () => {
    const result = await capture();
    const scope = captureOscilloscope(result, { channels: [{ signalId: 'ch1' }, { signalId: 'ch2' }], timePerDivision: 0.5e-3, samples: 500 });
    expect(scope.diagnostics).toEqual([]);
    const [sine, square] = scope.channels;
    if (sine === undefined || square === undefined) throw new Error('kanal yok');
    const m = sine.measurements;
    recordAccuracy(SUITE, 'Osiloskop frekans (1 kHz sinüs)', 1000, m.frequency ?? Number.NaN, { relative: 1e-4, unit: 'Hz', source: 'Kaynak frekansı' });
    recordAccuracy(SUITE, 'Osiloskop tepeden tepeye (2 V tepe)', 4, m.peakToPeak, { relative: 1e-3, unit: 'V', source: '2·A' });
    recordAccuracy(SUITE, 'Osiloskop tepe değeri', 2.5, m.maximum, { relative: 1e-3, unit: 'V', source: 'ofset + A' });
    recordAccuracy(SUITE, 'Osiloskop RMS (2 V tepe + 0,5 V DC)', Math.sqrt(0.25 + 2), m.rms, { relative: 1e-4, unit: 'V', source: '√(V_dc² + A²/2)' });
    recordAccuracy(SUITE, 'Osiloskop ortalama', 0.5, m.mean, { absolute: 1e-4, unit: 'V', source: 'DC ofset' });
    const q = square.measurements;
    recordAccuracy(SUITE, 'Osiloskop görev oranı (2 kHz kare, %25)', 0.25, q.dutyCycle ?? Number.NaN, { absolute: 1e-3, source: 'Kaynak görev oranı' });
    recordAccuracy(SUITE, 'Osiloskop frekans (2 kHz kare)', 2000, q.frequency ?? Number.NaN, { relative: 1e-4, unit: 'Hz', source: 'Kaynak frekansı' });
    recordAccuracy(SUITE, 'Osiloskop kare dalga RMS', Math.sqrt(0.25 * 4), q.rms, { relative: 2e-3, unit: 'V', source: '√(D·V_yüksek²), V_alçak = 0' });
    // Zaman tabanı ve örnekleme
    expect(sine.time).toHaveLength(500);
    expect(scope.windowEnd - scope.windowStart).toBeCloseTo(5e-3, 9);
    expect(scope.sampleInterval).toBeCloseTo(5e-3 / 499, 12);
    // Otomatik dikey ölçek: 4 V / 8 bölme → 0,5 V/bölme
    expect(sine.voltsPerDivision).toBe(0.5);
    expect(sine.clipped).toBe(false);
    expect(autoScale(4, 8)).toBe(0.5);
    expect(autoScale(3.3, 8)).toBe(0.5);
    expect(autoScale(0.03, 8)).toBe(0.005);
  });

  it('tetikleme: yükselen ve düşen kenar, tetik konumu', async () => {
    const result = await capture();
    const level = 1.5;
    const phase = Math.asin((level - 0.5) / 2) / (2 * Math.PI * 1000);
    const rising = captureOscilloscope(result, {
      channels: [{ signalId: 'ch1' }],
      timePerDivision: 0.2e-3,
      trigger: { source: 'ch1', level, edge: 'rising' },
    });
    expect(rising.triggered).toBe(true);
    // Pencere 2 ms, tetik ortada: ilk uygun yükselen geçiş t = faz + 1 ms.
    recordAccuracy(SUITE, 'Osiloskop yükselen kenar tetik anı', phase + 1e-3, rising.triggerTime ?? Number.NaN, { absolute: 2e-8, unit: 's', source: 'asin((L − ofset)/A)/(2πf) + T' });
    expect(rising.windowStart).toBeCloseTo((rising.triggerTime ?? 0) - 1e-3, 9);
    const falling = captureOscilloscope(result, {
      channels: [{ signalId: 'ch1' }],
      timePerDivision: 0.2e-3,
      triggerPosition: 0.1,
      trigger: { source: 'ch1', level, edge: 'falling' },
    });
    recordAccuracy(SUITE, 'Osiloskop düşen kenar tetik anı', 0.5e-3 - phase, falling.triggerTime ?? Number.NaN, { absolute: 2e-8, unit: 's', source: 'T/2 − asin((L − ofset)/A)/(2πf)' });
    expect(falling.windowStart).toBeCloseTo((falling.triggerTime ?? 0) - 0.2e-3, 9);
  });

  it('tetik koşulu sağlanmazsa: otomatik kipte serbest çalışma, normal kipte görüntü yok', async () => {
    const result = await capture();
    const auto = captureOscilloscope(result, { channels: [{ signalId: 'ch1' }], timePerDivision: 0.2e-3, trigger: { source: 'ch1', level: 9, edge: 'rising' } });
    expect(auto.triggered).toBe(false);
    expect(auto.channels).toHaveLength(1);
    expect(auto.diagnostics.map((entry) => entry.code)).toEqual(['INSTR_NO_TRIGGER']);
    const normal = captureOscilloscope(result, { channels: [{ signalId: 'ch1' }], timePerDivision: 0.2e-3, trigger: { source: 'ch1', level: 9, edge: 'rising', mode: 'normal' } });
    expect(normal.channels).toHaveLength(0);
  });

  it('imleçler, AC bağlaşım ve geçersiz yapılandırma', async () => {
    const result = await capture();
    const scope = captureOscilloscope(result, {
      channels: [{ signalId: 'ch1', coupling: 'ac', voltsPerDivision: 1 }],
      timePerDivision: 0.5e-3,
      cursors: { t1: 2.25e-3, t2: 2.75e-3 },
    });
    const channel = scope.channels[0];
    expect(scope.cursors?.deltaT).toBeCloseTo(0.5e-3, 12);
    expect(scope.cursors?.frequency).toBeCloseTo(2000, 6);
    // AC bağlaşım: ortalama (0,5 V) çıkarılır → tepe +2 V ve çukur −2 V.
    recordAccuracy(SUITE, 'Osiloskop imleç gerilim farkı (tepe → çukur, AC bağlaşım)', -4, channel?.cursor?.deltaV ?? Number.NaN, { relative: 1e-3, unit: 'V', source: '−2·A' });
    expect(channel?.cursor?.v1).toBeCloseTo(2, 2);
    let mean = 0;
    for (const value of channel?.values ?? []) mean += value;
    expect(Math.abs(mean / (channel?.values.length ?? 1))).toBeLessThan(0.01);
    const invalid = captureOscilloscope(result, { channels: [{ signalId: 'yok' }], timePerDivision: 1e-3 });
    expect(invalid.diagnostics.map((entry) => entry.code)).toEqual(['INSTR_INVALID_CONFIGURATION']);
  });

  it('measureWaveform: düzensiz örneklenmiş üçgen dalgada analitik değerler', () => {
    // 0..1 arası üçgen (periyot 2): ortalama 0,5, RMS 1/√3.
    const time: number[] = [];
    const values: number[] = [];
    for (let k = 0; k <= 400; k++) {
      const t = (k * 0.0237) % 1 === 0 ? k * 0.0237 : k * 0.0237 + 0.003 * Math.sin(k);
      time.push(t);
      const phase = ((t % 2) + 2) % 2;
      values.push(phase < 1 ? phase : 2 - phase);
    }
    const measured = measureWaveform(time, values);
    expect(measured.period).toBeCloseTo(2, 2);
    expect(measured.mean).toBeCloseTo(0.5, 2);
    expect(measured.rms).toBeCloseTo(1 / Math.sqrt(3), 2);
  });
});

describe('fonksiyon üreteci', () => {
  it.each<[string, FunctionGeneratorSettings]>([
    ['sinüs', { waveform: 'sine', frequency: 1000, amplitude: 2, offset: 0.5 }],
    ['üçgen', { waveform: 'triangle', frequency: 500, amplitude: 1.5, offset: -0.5 }],
    ['kare', { waveform: 'square', frequency: 1000, amplitude: 1, offset: 1, dutyCycle: 0.3, edgeTime: 1e-6 }],
    ['darbe', { waveform: 'pulse', frequency: 2000, amplitude: 3.3, offset: 0, dutyCycle: 0.2, edgeTime: 1e-6 }],
  ])('%s: yük altındaki çıkış, çıkış empedansı bölücüsüyle ölçeklenmiş yüksüz dalga biçimidir', async (_label, settings) => {
    const builder = new ProjectBuilder('fgen').add('R1', 'resistor', { resistance: 150 });
    const project = builder.connect('out', ['FG1.pos', 'R1.a']).ground(['FG1.neg', 'R1.b']).build();
    project.components.push(createFunctionGenerator('FG1', settings));
    const result = await runEngine(project, { type: 'transient', stopTime: 4e-3, maxStep: 2e-6 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    expect(result.status).toBe('completed');
    const waveform = result.waveforms;
    const signal = waveform?.signals.find((entry) => entry.id === 'out');
    if (waveform === undefined || signal === undefined) throw new Error('dalga biçimi yok');
    let worst = 0;
    for (let i = 0; i < waveform.time.length; i++) {
      const expected = functionGeneratorOutput(settings, waveform.time[i] as number) * (150 / 200);
      worst = Math.max(worst, Math.abs((signal.values[i] as number) - expected));
    }
    recordAccuracy(SUITE, `Fonksiyon üreteci (${settings.waveform}): en büyük sapma (50 Ω çıkış, 150 Ω yük)`, 0, worst, {
      absolute: 1e-9,
      unit: 'V',
      source: 'Yüksüz dalga biçimi · R_yük/(R_yük + 50 Ω)',
    });
  });

  it('geçersiz ayarlar reddedilir', () => {
    expect(() => createFunctionGenerator('FG', { waveform: 'sine', frequency: 0, amplitude: 1 })).toThrow(/frekans/);
    expect(() => createFunctionGenerator('FG', { waveform: 'square', frequency: 1, amplitude: 1, dutyCycle: 1 })).toThrow(/görev oranı/);
  });
});

describe('laboratuvar güç kaynağı (CV/CC)', () => {
  function withLoad(resistance: number, settings: { voltage: number; currentLimit: number; enabled?: boolean }) {
    const project = new ProjectBuilder('psu').add('RL', 'resistor', { resistance }).connect('out', ['PS1.pos', 'RL.a']).ground(['PS1.neg', 'RL.b']).build();
    project.components.push(createPowerSupply('PS1', settings));
    return project;
  }

  it('sabit gerilim bölgesi', async () => {
    const result = await runEngine(withLoad(100, { voltage: 5, currentLimit: 1 }), { type: 'dc' });
    const reading = readPowerSupply(result, 'PS1');
    recordAccuracy(SUITE, 'Güç kaynağı CV: çıkış gerilimi', 5, reading?.voltage ?? Number.NaN, { relative: 1e-8, unit: 'V', source: 'V_ayar (I < I_sınır)' });
    recordAccuracy(SUITE, 'Güç kaynağı CV: çıkış akımı', 0.05, reading?.current ?? Number.NaN, { relative: 1e-8, unit: 'A', source: 'V_ayar/R' });
    expect(reading?.mode).toBe('CV');
    expect(reading?.setVoltage).toBe(5);
  });

  it('sabit akım bölgesi', async () => {
    const result = await runEngine(withLoad(10, { voltage: 5, currentLimit: 0.1 }), { type: 'dc' });
    const reading = readPowerSupply(result, 'PS1');
    recordAccuracy(SUITE, 'Güç kaynağı CC: çıkış akımı', 0.1, reading?.current ?? Number.NaN, { relative: 1e-8, unit: 'A', source: 'I_sınır (V < V_ayar)' });
    recordAccuracy(SUITE, 'Güç kaynağı CC: çıkış gerilimi', 1, reading?.voltage ?? Number.NaN, { relative: 1e-8, unit: 'V', source: 'I_sınır·R' });
    expect(reading?.mode).toBe('CC');
    expect(result.nodeVoltages.out).toBeCloseTo(1, 7);
  });

  it('kısa devrede akım sınırlanır; çıkış kapalıyken akım akmaz', async () => {
    const short = await runEngine(withLoad(1e-3, { voltage: 12, currentLimit: 0.5 }), { type: 'dc' });
    expect(readPowerSupply(short, 'PS1')?.current).toBeCloseTo(0.5, 7);
    expect(readPowerSupply(short, 'PS1')?.mode).toBe('CC');
    const off = await runEngine(withLoad(100, { voltage: 5, currentLimit: 1, enabled: false }), { type: 'dc' });
    expect(off.status).toBe('completed');
    expect(Math.abs(readPowerSupply(off, 'PS1')?.current ?? 1)).toBeLessThan(1e-12);
    expect(readPowerSupply(off, 'PS1')?.mode).toBe('OFF');
  });

  it('doğrusal olmayan yük (LED) ve çalışma sırasında ayar değişikliği', async () => {
    const project = new ProjectBuilder('psu-led').add('D1', 'led').connect('out', ['PS1.pos', 'D1.anode']).ground(['PS1.neg', 'D1.cathode']).build();
    project.components.push(createPowerSupply('PS1', { voltage: 5, currentLimit: 0.02 }));
    // LED doğrudan bağlı: akım 20 mA ile sınırlanır, gerilim LED ileri gerilimine (2,0 V) oturur.
    const dc = await runEngine(project, { type: 'dc' });
    const reading = readPowerSupply(dc, 'PS1');
    expect(reading?.mode).toBe('CC');
    recordAccuracy(SUITE, 'Güç kaynağı CC ile LED: uç gerilimi', 2.0, reading?.voltage ?? Number.NaN, { relative: 1e-6, unit: 'V', source: 'LED anma noktası (V_f = 2,0 V @ 20 mA)' });
    const transient = await runEngine(
      project,
      { type: 'transient', stopTime: 2e-3, events: [{ time: 1e-3, componentId: 'PS1', state: { currentLimit: 0.01 } }] },
      { probes: [{ kind: 'component-current', componentId: 'D1', id: 'i' }] },
    );
    const current = transient.waveforms?.signals.find((entry) => entry.id === 'i')?.values;
    const time = transient.waveforms?.time;
    expect(transient.status).toBe('completed');
    if (current && time) {
      expect(current[0]).toBeCloseTo(0.02, 7);
      expect(current[current.length - 1]).toBeCloseTo(0.01, 7);
    }
  });
});

describe('mantık analizörü', () => {
  async function digital(): Promise<SimulationResult> {
    const project = new ProjectBuilder('la')
      .add('CLK', 'clock-source', { frequency: 1e6, dutyCycle: 0.25 })
      .add('U1', 'binary-counter-4bit')
      .add('EN', 'logic-input', { level: 'Z' })
      .add('U2', 'logic-and')
      .connect('clk', ['CLK.out', 'U1.clk'])
      .connect('q0', ['U1.q0', 'U2.a'])
      .connect('q1', ['U1.q1'])
      .connect('en', ['EN.out', 'U2.b'])
      .connect('y', ['U2.y'])
      .build();
    return runEngine(project, { type: 'digital', stopTime: 20e-6, events: [{ time: 10e-6, componentId: 'EN', state: { level: 'H' } }] });
  }

  it('çok kanallı yakalama, kenar tetikleme ve zamanlama ölçümleri', async () => {
    const result = await digital();
    const capture = captureLogicAnalyzer(result, {
      channels: ['d(clk)', 'd(q0)', 'd(q1)'],
      trigger: { channel: 'd(q1)', type: 'rising' },
      preTrigger: 2e-6,
      postTrigger: 8e-6,
    });
    expect(capture.diagnostics).toEqual([]);
    expect(capture.triggered).toBe(true);
    // Tetik, tetik öncesi bellek (2 µs) dolduktan sonra aranır: q1'in 2 µs'den sonraki ilk yükselişi
    // sayı 5 → 6 geçişidir (6. saat kenarı 5,75 µs + 10 ns).
    recordAccuracy(SUITE, 'Mantık analizörü tetik anı (q1 yükselen kenar)', 5.76e-6, capture.triggerTime ?? Number.NaN, { absolute: 1e-15, unit: 's', source: '6. saat kenarı + t_pd' });
    expect(capture.windowStart).toBeCloseTo(3.76e-6, 15);
    expect(capture.windowEnd).toBeCloseTo(13.76e-6, 15);
    const [clock, q0] = capture.channels;
    recordAccuracy(SUITE, 'Mantık analizörü saat frekansı', 1e6, clock?.frequency ?? Number.NaN, { relative: 1e-12, unit: 'Hz', source: 'Saat kaynağı frekansı' });
    recordAccuracy(SUITE, 'Mantık analizörü en kısa yüksek darbe (görev oranı %25)', 0.25e-6, clock?.minHighPulse ?? Number.NaN, { absolute: 1e-15, unit: 's', source: 'D·T' });
    recordAccuracy(SUITE, 'Mantık analizörü q0 periyodu', 2e-6, q0?.period ?? Number.NaN, { absolute: 1e-15, unit: 's', source: '2·T_saat' });
    expect(clock?.risingEdges).toBe(10);
    expect(clock?.initial).toBe('H');
  });

  it('desen tetikleme; X ve Z durumları korunur', async () => {
    const result = await digital();
    const pattern = captureLogicAnalyzer(result, {
      channels: ['d(q0)', 'd(q1)', 'd(en)', 'd(y)'],
      trigger: { type: 'pattern', levels: { 'd(q0)': 'H', 'd(q1)': 'H' } },
    });
    // q0 = q1 = H ilk kez sayı 3 olduğunda: 3. kenar (2,75 µs) + 10 ns.
    expect(pattern.triggerTime).toBeCloseTo(2.76e-6, 15);
    const enable = pattern.channels[2];
    const output = pattern.channels[3];
    expect(enable?.initial).toBe('Z');
    expect(enable?.states).toEqual(['H']);
    // AND(q0, Z): q0 = L iken L, q0 = H iken X (sürülmeyen giriş); EN = H olduktan sonra q0'ı izler.
    expect(output?.states.slice(0, 4)).toEqual(['X', 'L', 'X', 'L']);
    expect(output?.states.at(-1)).toMatch(/^[LH]$/);
    const missing = captureLogicAnalyzer(result, { channels: ['d(yok)'] });
    expect(missing.diagnostics.map((entry) => entry.code)).toEqual(['INSTR_INVALID_CONFIGURATION']);
    const never = captureLogicAnalyzer(result, { channels: ['d(clk)'], trigger: { channel: 'd(clk)', type: 'change' }, preTrigger: 30e-6 });
    expect(never.diagnostics.map((entry) => entry.code)).toEqual(['INSTR_NO_TRIGGER']);
  });
});
