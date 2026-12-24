/**
 * Aile modelleri: doğrusal gerilim düzenleyiciler, sigortalar, Darlington transistör, IGBT, çift
 * yönlü kırpıcı, kuvars kristali, hoparlör, tek ve dörtlü karşılaştırıcı, çift zamanlayıcı ve sekiz
 * kanallı Darlington dizisi.
 *
 * Her beklenen değer modelden bağımsız bir kapalı biçimli ifadeden ya da bağımsız bir sayısal
 * çözümden (ikiye bölme) gelir.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import type { ParameterMap, Project } from '../../src/shared/types.ts';
import { recordAccuracy, solveAc, solveDc, solveTransient } from '../helpers/harness.ts';
import { bisect, vtAt } from '../helpers/reference.ts';

const SUITE = 'models-families';
const EXACT = { numerical: { gmin: 0 } };
const VT = vtAt(25);

describe('doğrusal gerilim düzenleyici (sabit çıkışlı)', () => {
  const circuit = (input: number, load: number, parameters: ParameterMap = {}): Project =>
    new ProjectBuilder('regulator')
      .add('V1', 'dc-voltage-source', { voltage: input })
      .add('U1', 'linear-regulator', { outputVoltage: 5, dropoutVoltage: 2, outputResistance: 0.02, quiescentCurrent: 0.005, ...parameters })
      .add('RL', 'resistor', { resistance: load })
      .connect('vin', ['V1.pos', 'U1.in'])
      .connect('vout', ['U1.out', 'RL.a'])
      .ground(['V1.neg', 'U1.gnd', 'RL.b'])
      .build();

  it('düzenleme bölgesinde çıkış ayar gerilimidir; giriş akımı = yük akımı + durgun akım', () => {
    const solution = solveDc(circuit(12, 100), EXACT);
    expect(solution.output.ok).toBe(true);
    // 5 V'luk kaynak, 0,02 Ω iç direnç, 100 Ω yük: bölücü.
    const expected = (5 * 100) / 100.02;
    recordAccuracy(SUITE, 'Düzenleyici çıkış gerilimi (12 V giriş, 100 Ω yük)', expected, solution.v('vout'), { relative: 1e-9, unit: 'V', source: 'Gerilim bölücü: 5 V, 0,02 Ω çıkış direnci' });
    // Durgun akım tanh(V_giriş) ile yumuşatılmıştır; 12 V'ta 1'den farkı 10⁻¹⁰ düzeyindedir.
    recordAccuracy(SUITE, 'Düzenleyici giriş akımı', expected / 100 + 0.005, solution.i('U1', 'in'), { relative: 1e-8, unit: 'A', source: 'Kirchhoff: I_giriş = I_yük + I_q' });
    expect(solution.output.snapshot?.components.U1?.state.mode).toBe('regulating');
  });

  it('düşüm bölgesinde çıkış, girişin düşüm gerilimi kadar altındadır', () => {
    const solution = solveDc(circuit(6, 100), EXACT);
    // Tavan 6 − 2 = 4 V; aynı çıkış direnci.
    recordAccuracy(SUITE, 'Düzenleyici düşüm bölgesi çıkışı (6 V giriş)', (4 * 100) / 100.02, solution.v('vout'), { relative: 1e-9, unit: 'V', source: 'V_giriş − düşüm, bölücü' });
    expect(solution.output.snapshot?.components.U1?.state.mode).toBe('dropout');
  });

  it('giriş düşüm geriliminin altındayken çıkış sıfırdır', () => {
    const solution = solveDc(circuit(1.5, 100), EXACT);
    expect(Math.abs(solution.v('vout'))).toBeLessThan(1e-9);
  });

  it('yük değişince çıkış yalnızca çıkış direnci kadar oynar (yük düzenlemesi)', () => {
    const light = solveDc(circuit(12, 1000), EXACT).v('vout');
    const heavy = solveDc(circuit(12, 10), EXACT).v('vout');
    recordAccuracy(SUITE, 'Düzenleyici yük düzenlemesi (1 kΩ → 10 Ω)', 5 * (1000 / 1000.02 - 10 / 10.02), light - heavy, { relative: 1e-6, unit: 'V', source: 'İki bölücü çözümünün farkı' });
  });
});

describe('doğrusal gerilim düzenleyici (ayarlı)', () => {
  const R1 = 240;
  const R2 = 720;
  const IADJ = 50e-6;
  const circuit = (input: number): Project =>
    new ProjectBuilder('lm317')
      .add('V1', 'dc-voltage-source', { voltage: input })
      .add('U1', 'adjustable-regulator', { referenceVoltage: 1.25, dropoutVoltage: 2, outputResistance: 1e-6, adjustCurrent: IADJ })
      .add('R1', 'resistor', { resistance: R1 })
      .add('R2', 'resistor', { resistance: R2 })
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('vin', ['V1.pos', 'U1.in'])
      .connect('vout', ['U1.out', 'R1.a', 'RL.a'])
      .connect('adj', ['U1.adj', 'R1.b', 'R2.a'])
      .ground(['V1.neg', 'R2.b', 'RL.b'])
      .build();

  it('çıkış gerilimi bölücüyle ayarlanır: V_ref·(1 + R2/R1) + I_ayar·R2', () => {
    const solution = solveDc(circuit(15), EXACT);
    expect(solution.output.ok).toBe(true);
    // I_ayar, tanh(V_giriş − V_ayar) ile yumuşatılır; 11 V'luk farkta etkisi 10⁻⁹'un altındadır.
    const expected = 1.25 * (1 + R2 / R1) + IADJ * R2;
    recordAccuracy(SUITE, 'Ayarlı düzenleyici çıkışı (R1 = 240 Ω, R2 = 720 Ω)', expected, solution.v('vout'), { relative: 2e-6, unit: 'V', source: 'LM317 çıkış bağıntısı' });
    recordAccuracy(SUITE, 'Ayarlı düzenleyici referansı (V_çıkış − V_ayar)', 1.25, solution.v('vout') - solution.v('adj'), { relative: 2e-6, unit: 'V', source: 'Referans gerilimi' });
  });

  it('giriş yetmediğinde çıkış, girişin düşüm gerilimi kadar altında kalır', () => {
    const solution = solveDc(circuit(5), EXACT);
    recordAccuracy(SUITE, 'Ayarlı düzenleyici düşüm bölgesi (5 V giriş)', 3, solution.v('vout'), { relative: 1e-4, unit: 'V', source: 'V_giriş − düşüm' });
  });
});

describe('sigorta', () => {
  const circuit = (voltage: number, parameters: ParameterMap = {}, model = 'fuse'): Project =>
    new ProjectBuilder('fuse')
      .add('V1', 'dc-voltage-source', { voltage })
      .add('F1', model, { ratedCurrent: 1, coldResistance: 0.1, ...parameters })
      .add('RL', 'resistor', { resistance: 10 })
      .connect('vin', ['V1.pos', 'F1.a'])
      .connect('load', ['F1.b', 'RL.a'])
      .ground(['V1.neg', 'RL.b'])
      .build();

  it('anma akımının altında küçük bir dirençtir', () => {
    const solution = solveDc(circuit(5), EXACT);
    recordAccuracy(SUITE, 'Sağlam sigorta: yük gerilimi (0,5 A)', (5 * 10) / 10.1, solution.v('load'), { relative: 1e-12, unit: 'V', source: 'Bölücü: 0,1 Ω sigorta, 10 Ω yük' });
    expect(solution.output.snapshot?.components.F1?.state).toMatchObject({ blown: false, condition: 'intact' });
  });

  it('sürekli aşırı akımda atar ve devreyi açar', () => {
    // 30 V / 10,1 Ω ≈ 2,97 A > 2,1 · 1 A
    const solution = solveDc(circuit(30), EXACT);
    expect(solution.output.ok).toBe(true);
    expect(solution.output.snapshot?.components.F1?.state).toMatchObject({ blown: true, condition: 'blown' });
    recordAccuracy(SUITE, 'Atmış sigorta: yük gerilimi', (30 * 10) / (1e9 + 10), solution.v('load'), { relative: 1e-9, unit: 'V', source: 'Bölücü: 1 GΩ açık sigorta' });
  });

  it('anma akımının 2,1 katının altındaki sürekli akımı taşır', () => {
    // 20 V / 10,1 Ω ≈ 1,98 A < 2,1 A
    const solution = solveDc(circuit(20), EXACT);
    expect(solution.output.snapshot?.components.F1?.state.blown).toBe(false);
  });

  it('zaman analizinde I²t dolunca açar: t = I²t / (i² − I_n²)', () => {
    const melting = 0.5;
    const project = new ProjectBuilder('fuse-tran')
      .add('V1', 'voltage-source', { waveform: 'dc', voltage: 50.5 })
      .add('F1', 'fuse', { ratedCurrent: 1, coldResistance: 0.1, meltingI2t: melting })
      .add('RL', 'resistor', { resistance: 10 })
      .connect('vin', ['V1.pos', 'F1.a'])
      .connect('load', ['F1.b', 'RL.a'])
      .ground(['V1.neg', 'RL.b'])
      .build();
    // Başlangıç: çalışma noktası yerine sıfırdan başlanır ki sigorta zaman içinde ısınsın.
    const solution = solveTransient(project, { stopTime: 0.06, timeStep: 2e-4, startMode: 'initial-conditions' }, { probes: [{ kind: 'node-voltage', id: 'load', nodeId: 'load' }] });
    expect(solution.output.ok).toBe(true);
    const current = 50.5 / 10.1;
    const expected = melting / (current * current - 1);
    const wave = solution.wave('load');
    const time = solution.time;
    let opened = Number.NaN;
    for (let k = 1; k < wave.length; k++) {
      if ((wave[k - 1] as number) > 25 && (wave[k] as number) < 25) {
        opened = time[k] as number;
        break;
      }
    }
    recordAccuracy(SUITE, 'Sigorta erime süresi (5 A, I²t = 0,5 A²s)', expected, opened, { relative: 0.03, unit: 's', source: 't = I²t / (i² − I_n²)' });
    expect(solution.at('load', 0.055)).toBeLessThan(1e-3);
  });

  it('kendini onaran sigorta açınca akımı küçültür', () => {
    const solution = solveDc(circuit(30, { openResistance: 1e4 }, 'fuse-resettable'), EXACT);
    expect(solution.output.snapshot?.components.F1?.state).toMatchObject({ blown: true, condition: 'tripped' });
    recordAccuracy(SUITE, 'Açmış PPTC: yük gerilimi', (30 * 10) / (1e4 + 10), solution.v('load'), { relative: 1e-9, unit: 'V', source: 'Bölücü: 10 kΩ açmış eleman' });
  });
});

describe('Darlington transistör', () => {
  const GAIN = 1000;
  const IS = 1e-14;
  it('aktif bölgede toplam akım kazancı verilen değere eşittir', () => {
    const IB = 10e-6;
    const project = new ProjectBuilder('darlington')
      .add('VCC', 'dc-voltage-source', { voltage: 10 })
      .add('IB', 'dc-current-source', { current: IB })
      .add('Q1', 'darlington-npn', { gain: GAIN, is: IS })
      .connect('vcc', ['VCC.pos', 'Q1.collector', 'IB.neg'])
      .connect('b', ['IB.pos', 'Q1.base'])
      .ground(['VCC.neg', 'Q1.emitter'])
      .build();
    const solution = solveDc(project, EXACT);
    expect(solution.output.ok).toBe(true);
    const ic = solution.i('Q1', 'collector');
    // Early etkisi (VAF = 100 V) kazancı V_CE ile artırır: I_C ≈ hFE·I_B·(1 + düzeltme), düzeltme < %25.
    expect(ic / IB).toBeGreaterThan(GAIN * 0.98);
    expect(ic / IB).toBeLessThan(GAIN * 1.25);
    // İki eklem düşümü: her transistörün V_BE'si kendi kollektör akımından.
    const beta = Math.sqrt(GAIN + 1) - 1;
    const vbe1 = VT * Math.log((IB * beta) / IS + 1);
    const vbe2 = VT * Math.log(ic / IS + 1);
    recordAccuracy(SUITE, 'Darlington taban–yayıcı gerilimi (iki eklem)', vbe1 + vbe2, solution.v('b'), { relative: 0.03, unit: 'V', source: 'Shockley: V_BE1 + V_BE2' });
  });

  it('PNP Darlington aynı büyüklükleri ters işaretle verir', () => {
    const IB = 10e-6;
    const project = new ProjectBuilder('darlington-pnp')
      .add('VCC', 'dc-voltage-source', { voltage: 10 })
      .add('IB', 'dc-current-source', { current: IB })
      .add('Q1', 'darlington-pnp', { gain: GAIN, is: IS })
      .connect('vcc', ['VCC.pos', 'Q1.emitter'])
      .connect('b', ['Q1.base', 'IB.neg'])
      .ground(['VCC.neg', 'Q1.collector', 'IB.pos'])
      .build();
    const solution = solveDc(project, EXACT);
    expect(solution.output.ok).toBe(true);
    const ic = -solution.i('Q1', 'collector');
    expect(ic / IB).toBeGreaterThan(GAIN * 0.98);
    expect(ic / IB).toBeLessThan(GAIN * 1.25);
    expect(10 - solution.v('b')).toBeGreaterThan(1.0);
    expect(10 - solution.v('b')).toBeLessThan(1.6);
  });
});

describe('IGBT', () => {
  const circuit = (gate: number): Project =>
    new ProjectBuilder('igbt')
      .add('VCC', 'dc-voltage-source', { voltage: 100 })
      .add('VG', 'dc-voltage-source', { voltage: gate })
      .add('RL', 'resistor', { resistance: 9.8 })
      .add('Q1', 'igbt', { thresholdVoltage: 5, saturationVoltage: 2, ratedCurrent: 10, gateDrive: 15 })
      .connect('vcc', ['VCC.pos', 'RL.a'])
      .connect('c', ['RL.b', 'Q1.collector'])
      .connect('g', ['VG.pos', 'Q1.gate'])
      .ground(['VCC.neg', 'VG.neg', 'Q1.emitter'])
      .build();

  it('anma noktasında doyma gerilimi verilen değerdir', () => {
    // (100 − 2) / 9,8 = 10 A: tam anma noktası.
    const solution = solveDc(circuit(15));
    expect(solution.output.ok).toBe(true);
    recordAccuracy(SUITE, 'IGBT doyma gerilimi (10 A, V_GE = 15 V)', 2, solution.v('c'), { relative: 1e-3, unit: 'V', source: 'Model tanımı: anma noktasında V_CE(sat)' });
  });

  it('eşiğin altında kesimdedir', () => {
    const solution = solveDc(circuit(3));
    expect(solution.v('c')).toBeGreaterThan(99.9);
  });
});

describe('çift yönlü kırpıcı', () => {
  const circuit = (voltage: number): Project =>
    new ProjectBuilder('clamp')
      .add('V1', 'dc-voltage-source', { voltage })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('D1', 'clamp-bidirectional', { clampVoltage: 12, testCurrent: 1e-3, seriesResistance: 0.5 })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'D1.a'])
      .ground(['V1.neg', 'D1.b'])
      .build();

  it('kırılmanın altında iletmez', () => {
    const solution = solveDc(circuit(8));
    expect(solution.v('out')).toBeGreaterThan(7.999);
  });

  it('iki yönde de simetrik kırpar', () => {
    const positive = solveDc(circuit(30)).v('out');
    const negative = solveDc(circuit(-30)).v('out');
    // Kırılma 12 V + bir ileri düşüm (0,6–0,8 V) + seri direnç düşümü.
    expect(positive).toBeGreaterThan(12.5);
    expect(positive).toBeLessThan(13.2);
    recordAccuracy(SUITE, 'Çift yönlü kırpıcı simetrisi', -positive, negative, { relative: 1e-6, unit: 'V', source: 'Simetrik yapı' });
  });
});

describe('kuvars kristali', () => {
  const FS = 1e6;
  const C1 = 20e-15;
  const C0 = 5e-12;
  const R1 = 30;
  it('seri rezonansta empedansı hareket direncine iner; paralel rezonans f_s·√(1 + C₁/C₀) dolayındadır', () => {
    const project = new ProjectBuilder('crystal')
      .add('V1', 'ac-voltage-source', { amplitude: 1, acMagnitude: 1 })
      .add('RS', 'resistor', { resistance: 1000 })
      .add('X1', 'crystal', { frequency: FS, motionalCapacitance: C1, seriesResistance: R1, shuntCapacitance: C0 })
      .connect('vin', ['V1.pos', 'RS.a'])
      .connect('x', ['RS.b', 'X1.a'])
      .ground(['V1.neg', 'X1.b'])
      .build();
    const fp = FS * Math.sqrt(1 + C1 / C0);
    // Q = 1/(2π·f_s·C₁·R₁) ≈ 265 000: rezonans birkaç Hz genişliğindedir. İki dar tarama (0,1 Hz adım), her biri
    // beklenen frekansı tam ortasında örnekler; böylece ölçüm tarama ızgarasına bağlı kalmaz.
    const sweep = (center: number): { frequency: Float64Array; magnitude: Float64Array; current: Float64Array } => {
      const solution = solveAc(project, { sweep: 'linear', startFrequency: center - 50, stopFrequency: center + 50, points: 1001 }, { probes: [{ kind: 'node-voltage', id: 'x', nodeId: 'x' }] });
      expect(solution.output.ok).toBe(true);
      const signal = solution.signal('x');
      // Kaynak 1∠0° V: seri dirençten geçen akım (V_kaynak − V_x)/R_s, yani 1/|R_s + Z| ile orantılıdır.
      const current = new Float64Array(signal.real.length);
      for (let k = 0; k < current.length; k++) current[k] = Math.hypot(1 - (signal.real[k] as number), signal.imag[k] as number) / 1000;
      return { frequency: solution.frequencies, magnitude: signal.magnitude, current };
    };
    const extremum = (values: Float64Array, sign: 1 | -1): number => {
      let best = 0;
      for (let k = 1; k < values.length; k++) {
        if (sign * (values[k] as number) > sign * (values[best] as number)) best = k;
      }
      return best;
    };
    const series = sweep(FS);
    const low = extremum(series.magnitude, -1);
    recordAccuracy(SUITE, 'Kristal seri rezonans frekansı', FS, series.frequency[low] as number, { relative: 2e-7, unit: 'Hz', source: 'f_s = 1/(2π√(L₁C₁))' });
    // Seri rezonansta kol empedansı R₁'dir (C₀ = 5 pF'ın 31,8 kΩ'luk tepkisi paraleldedir, etkisi 10⁻⁶ düzeyinde): bölücü R₁/(R_s + R₁).
    recordAccuracy(SUITE, 'Kristal seri rezonansta bölücü çıkışı', R1 / (1000 + R1), series.magnitude[low] as number, { relative: 1e-4, unit: 'V', source: 'R₁/(R_s + R₁)' });
    // Paralel rezonans: empedans en büyük, kaynaktan çekilen akım en küçüktür.
    const shunt = sweep(fp);
    const high = extremum(shunt.current, -1);
    recordAccuracy(SUITE, 'Kristal paralel rezonans frekansı', fp, shunt.frequency[high] as number, { relative: 2e-7, unit: 'Hz', source: 'f_p = f_s·√(1 + C₁/C₀)' });
    // Rezonanstaki empedans R_p ≈ 1/(ω²·C₀²·R₁) (C₁ ≪ C₀ için), megaohm düzeyindedir.
    const omega = 2 * Math.PI * fp;
    const parallelResistance = 1 / (omega * omega * C0 * C0 * R1);
    recordAccuracy(SUITE, 'Kristal paralel rezonans empedansı', parallelResistance, 1 / (shunt.current[high] as number) - 1000, { relative: 0.02, unit: 'Ω', source: 'R_p ≈ 1/(ω²·C₀²·R₁)' });
  });
});

describe('hoparlör', () => {
  it('DC\'de anma empedansı kadar dirençtir; akım L/R zaman sabitiyle kurulur', () => {
    const build = (): Project =>
      new ProjectBuilder('speaker')
        .add('V1', 'voltage-source', { waveform: 'dc', voltage: 4 })
        .add('LS1', 'speaker', { impedance: 8, inductance: 0.8e-3 })
        .add('RS', 'resistor', { resistance: 2 })
        .connect('vin', ['V1.pos', 'RS.a'])
        .connect('x', ['RS.b', 'LS1.pos'])
        .ground(['V1.neg', 'LS1.neg'])
        .build();
    const dc = solveDc(build(), EXACT);
    recordAccuracy(SUITE, 'Hoparlör DC gerilimi (8 Ω, 2 Ω seri)', 3.2, dc.v('x'), { relative: 1e-12, unit: 'V', source: 'Bölücü' });
    const solution = solveTransient(build(), { stopTime: 4e-4, timeStep: 1e-6, startMode: 'initial-conditions' }, { probes: [{ kind: 'node-voltage', id: 'x', nodeId: 'x' }] });
    // i(t) = 0,4·(1 − e^(−t/τ)), τ = L/(R + R_s) = 80 µs; v_x = 4 − 2·i
    const tau = 0.8e-3 / 10;
    recordAccuracy(SUITE, 'Hoparlör akımının kurulması (t = τ)', 4 - 2 * 0.4 * (1 - Math.exp(-1)), solution.at('x', tau), { relative: 2e-3, unit: 'V', source: 'R–L üstel yanıtı' });
  });
});

describe('hoparlörün sesi', () => {
  it('uç geriliminin frekansını bildirir; doğru gerilimde ses yoktur', () => {
    const drive = (parameters: Record<string, string | number>) =>
      solveTransient(
        new ProjectBuilder('tone').add('V1', 'voltage-source', parameters).add('RS', 'resistor', { resistance: 100 }).add('LS1', 'speaker').connect('a', ['V1.pos', 'RS.a']).connect('b', ['RS.b', 'LS1.pos']).ground(['V1.neg', 'LS1.neg']).build(),
        { stopTime: 0.06, timeStep: 2e-5 },
      ).output.snapshot?.components.LS1?.visual;
    const tone = drive({ waveform: 'square', amplitude: 2.5, offset: 2.5, frequency: 440, dutyCycle: 0.5 });
    expect(tone?.buzzerActive).toBe(true);
    expect(tone?.buzzerFrequency).toBeCloseTo(440, 0);
    expect(drive({ waveform: 'dc', voltage: 5 })?.buzzerActive).toBe(false);
  });
});

describe('karşılaştırıcılar (tek ve dörtlü)', () => {
  it('tek karşılaştırıcı: giriş eşiği aşınca açık toplayıcı çıkış bırakılır', () => {
    const circuit = (input: number): Project =>
      new ProjectBuilder('comparator')
        .add('VCC', 'dc-voltage-source', { voltage: 5 })
        .add('VIN', 'dc-voltage-source', { voltage: input })
        .add('VREF', 'dc-voltage-source', { voltage: 2.5 })
        .add('RP', 'resistor', { resistance: 10e3 })
        .add('U1', 'comparator')
        .connect('vcc', ['VCC.pos', 'U1.v+', 'RP.a'])
        .connect('in', ['VIN.pos', 'U1.in1+'])
        .connect('ref', ['VREF.pos', 'U1.in1-'])
        .connect('out', ['U1.out1', 'RP.b'])
        .ground(['VCC.neg', 'VIN.neg', 'VREF.neg', 'U1.v-'])
        .build();
    const high = solveDc(circuit(3));
    const low = solveDc(circuit(2));
    recordAccuracy(SUITE, 'Tek karşılaştırıcı yüksek çıkış (çekme direnci)', 5, high.v('out'), { relative: 1e-3, unit: 'V', source: 'Açık toplayıcı: V_CC' });
    // Alçak seviye: 60 Ω doyma direnci ile 10 kΩ çekme direncinin bölücüsü.
    recordAccuracy(SUITE, 'Tek karşılaştırıcı alçak çıkış', (5 * 60) / 10060, low.v('out'), { relative: 0.02, unit: 'V', source: 'Bölücü: 60 Ω doyma, 10 kΩ çekme' });
  });

  it('dörtlü karşılaştırıcı: dört kanal birbirinden bağımsızdır (pencere dizisi)', () => {
    const builder = new ProjectBuilder('lm339')
      .add('VCC', 'dc-voltage-source', { voltage: 5 })
      .add('VIN', 'dc-voltage-source', { voltage: 2.2 })
      .add('U1', 'lm339');
    const thresholds = [1, 2, 3, 4];
    thresholds.forEach((threshold, index) => {
      const k = index + 1;
      builder
        .add(`VR${k}`, 'dc-voltage-source', { voltage: threshold })
        .add(`RP${k}`, 'resistor', { resistance: 10e3 })
        .connect(`ref${k}`, [`VR${k}.pos`, `U1.in${k}-`])
        .connect(`out${k}`, [`U1.out${k}`, `RP${k}.b`]);
    });
    builder
      .connect('vcc', ['VCC.pos', 'U1.v+', 'RP1.a', 'RP2.a', 'RP3.a', 'RP4.a'])
      .connect('in', ['VIN.pos', 'U1.in1+', 'U1.in2+', 'U1.in3+', 'U1.in4+'])
      .ground(['VCC.neg', 'VIN.neg', 'U1.v-', 'VR1.neg', 'VR2.neg', 'VR3.neg', 'VR4.neg']);
    const solution = solveDc(builder.build());
    expect(solution.output.ok).toBe(true);
    // 2,2 V: 1 V ve 2 V eşikleri aşılmış (çıkış yüksek), 3 V ve 4 V aşılmamış (çıkış alçak).
    const levels = thresholds.map((_, index) => (solution.v(`out${index + 1}`) > 2.5 ? 'H' : 'L')).join('');
    expect(levels).toBe('HHLL');
  });
});

describe('çift zamanlayıcı (556)', () => {
  it('iki hücre kendi R–C değerleriyle bağımsız salınır: f = 1,44/((RA + 2·RB)·C)', () => {
    const RA = 1000;
    const RB = 10e3;
    const C1 = 100e-9;
    const C2 = 47e-9;
    const builder = new ProjectBuilder('ne556').add('VCC', 'dc-voltage-source', { voltage: 5 }).add('U1', 'ne556');
    [C1, C2].forEach((capacitance, index) => {
      const k = index + 1;
      builder
        .add(`RA${k}`, 'resistor', { resistance: RA })
        .add(`RB${k}`, 'resistor', { resistance: RB })
        .add(`C${k}`, 'capacitor', { capacitance, initialVoltage: 0 })
        .connect(`dis${k}`, [`RA${k}.b`, `RB${k}.a`, `U1.dis${k}`])
        .connect(`cap${k}`, [`RB${k}.b`, `C${k}.pos`, `U1.thr${k}`, `U1.trig${k}`])
        .connect(`out${k}`, [`U1.out${k}`]);
    });
    builder
      .connect('vcc', ['VCC.pos', 'U1.vcc', 'U1.reset1', 'U1.reset2', 'RA1.a', 'RA2.a'])
      .ground(['VCC.neg', 'U1.gnd', 'C1.neg', 'C2.neg']);
    const stop = 0.012;
    const solution = solveTransient(builder.build(), { stopTime: stop }, {
      probes: [
        { kind: 'node-voltage', id: 'out1', nodeId: 'out1' },
        { kind: 'node-voltage', id: 'out2', nodeId: 'out2' },
      ],
    });
    expect(solution.output.ok).toBe(true);
    /** Yükselen kenar anları (doğrusal ara değerlemeyle); ilk çevrim kondansatör 0 V'tan dolduğu için atlanır. */
    const frequencyOf = (id: string): number => {
      const wave = solution.wave(id);
      const time = solution.time;
      const rises: number[] = [];
      for (let k = 1; k < wave.length; k++) {
        const before = wave[k - 1] as number;
        const after = wave[k] as number;
        if (before < 2 && after >= 2) {
          const t0 = time[k - 1] as number;
          const t1 = time[k] as number;
          rises.push(t0 + ((2 - before) / (after - before)) * (t1 - t0));
        }
      }
      const steady = rises.slice(1);
      expect(steady.length).toBeGreaterThan(3);
      return (steady.length - 1) / ((steady.at(-1) as number) - (steady[0] as number));
    };
    // Kesin çözüm: yüksek süre (RA + RB)·C·ln 2; alçak süre boşaltma transistörünün 10 Ω direncini içerir.
    const RON = 10;
    const VCC = 5;
    const exact = (capacitance: number): number => {
      const high = (RA + RB) * capacitance * Math.LN2;
      const vth = (VCC * RON) / (RA + RON);
      const rth = (RA * RON) / (RA + RON);
      const low = (RB + rth) * capacitance * Math.log(((2 / 3) * VCC - vth) / ((1 / 3) * VCC - vth));
      return 1 / (high + low);
    };
    const f1 = frequencyOf('out1');
    const f2 = frequencyOf('out2');
    recordAccuracy(SUITE, '556 birinci hücre frekansı (100 nF)', exact(C1), f1, { relative: 2e-3, unit: 'Hz', source: 'Kesin çözüm: t_H = (RA + RB)·C·ln 2, t_L boşaltma direnci (10 Ω) dahil' });
    recordAccuracy(SUITE, '556 ikinci hücre frekansı (47 nF)', exact(C2), f2, { relative: 2e-3, unit: 'Hz', source: 'Kesin çözüm: t_H = (RA + RB)·C·ln 2, t_L boşaltma direnci (10 Ω) dahil' });
    // Ders kitabı formülü ideal boşaltma varsayar; fark boşaltma direncinden gelir (< %2).
    recordAccuracy(SUITE, '556 birinci hücre frekansı (ders kitabı formülü)', 1.44 / ((RA + 2 * RB) * C1), f1, { relative: 0.02, unit: 'Hz', source: 'f ≈ 1,44/((RA + 2·RB)·C)' });
    // Hücreler bağımsızdır: frekans oranı kondansatör oranının tersidir.
    recordAccuracy(SUITE, '556 hücre frekanslarının oranı', C1 / C2, f2 / f1, { relative: 2e-3, unit: '', source: 'f₂/f₁ = C₁/C₂' });
  });
});

describe('ULN2803A (sekiz kanal)', () => {
  it('sekizinci kanal da yükü anahtarlar; sürülmeyen kanal açıktır', () => {
    const project = new ProjectBuilder('uln2803')
      .add('VCC', 'dc-voltage-source', { voltage: 12 })
      .add('VIN', 'dc-voltage-source', { voltage: 5 })
      .add('U1', 'uln2803a')
      .add('R8', 'resistor', { resistance: 120 })
      .add('R1', 'resistor', { resistance: 120 })
      .connect('vcc', ['VCC.pos', 'R8.a', 'R1.a', 'U1.com'])
      .connect('in8', ['VIN.pos', 'U1.in8'])
      .connect('out8', ['R8.b', 'U1.out8'])
      .connect('out1', ['R1.b', 'U1.out1'])
      .ground(['VCC.neg', 'VIN.neg', 'U1.gnd', 'U1.in1'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    // Darlington doyma gerilimi: 0,6–1,3 V (veri sayfası tipik 0,9–1,1 V @ 100 mA).
    expect(solution.v('out8')).toBeGreaterThan(0.6);
    expect(solution.v('out8')).toBeLessThan(1.3);
    expect(solution.v('out1')).toBeGreaterThan(11.99);
    // Giriş akımı: (5 − 2·V_BE) / 2,7 kΩ dolayında, veri sayfası 5 V'ta tipik 0,93–1,35 mA.
    const input = bisect((i) => 5 - i * 2700 - 2 * VT * Math.log(i / 1e-14 + 1), 1e-6, 2e-3);
    expect(Math.abs(solution.i('VIN', 'pos'))).toBeGreaterThan(input * 0.9);
    expect(Math.abs(solution.i('VIN', 'pos'))).toBeLessThan(input * 1.6);
  });
});

describe('analog anahtarlar ve çoklayıcılar', () => {
  const RON = 125;
  const ROFF = 1e10;

  it('dörtlü anahtar: denetim yüksekken R_on ile iletir, alçakken açık devredir; kanallar bağımsızdır', () => {
    const circuit = (control1: number, control2: number): Project =>
      new ProjectBuilder('cd4066')
        .add('VDD', 'dc-voltage-source', { voltage: 5 })
        .add('VS', 'dc-voltage-source', { voltage: 3 })
        .add('VC1', 'dc-voltage-source', { voltage: control1 })
        .add('VC2', 'dc-voltage-source', { voltage: control2 })
        .add('U1', 'analog-switch-quad')
        .add('RL1', 'resistor', { resistance: 1000 })
        .add('RL2', 'resistor', { resistance: 1000 })
        .connect('vdd', ['VDD.pos', 'U1.VCC'])
        .connect('sig', ['VS.pos', 'U1.1A', 'U1.2A'])
        .connect('c1', ['VC1.pos', 'U1.1C'])
        .connect('c2', ['VC2.pos', 'U1.2C'])
        .connect('out1', ['U1.1B', 'RL1.a'])
        .connect('out2', ['U1.2B', 'RL2.a'])
        .ground(['VDD.neg', 'VS.neg', 'VC1.neg', 'VC2.neg', 'U1.GND', 'RL1.b', 'RL2.b'])
        .build();
    const on = solveDc(circuit(5, 0), EXACT);
    expect(on.output.ok).toBe(true);
    recordAccuracy(SUITE, 'Analog anahtar iletimde: yük gerilimi', (3 * 1000) / (1000 + RON), on.v('out1'), { relative: 1e-9, unit: 'V', source: 'Bölücü: R_on = 125 Ω, 1 kΩ yük' });
    recordAccuracy(SUITE, 'Analog anahtar kesimde: yük gerilimi', (3 * 1000) / (1000 + ROFF), on.v('out2'), { relative: 1e-6, unit: 'V', source: 'Bölücü: kaçak direnci 10 GΩ' });
    const swapped = solveDc(circuit(0, 5), EXACT);
    recordAccuracy(SUITE, 'Analog anahtar: ikinci kanal bağımsız', (3 * 1000) / (1000 + RON), swapped.v('out2'), { relative: 1e-9, unit: 'V', source: 'Bölücü' });
    expect(swapped.v('out1')).toBeLessThan(1e-5);
  });

  it('8 kanallı çoklayıcı: her adreste yalnızca seçilen kanal iletir; engelleme tümünü kapatır', () => {
    const RL = 100e3;
    const circuit = (selected: number, inhibit: boolean): Project => {
      const builder = new ProjectBuilder('cd4051').add('VDD', 'dc-voltage-source', { voltage: 5 }).add('U1', 'analog-mux-8').add('RL', 'resistor', { resistance: RL });
      const grounds = ['VDD.neg', 'U1.GND', 'U1.VEE', 'RL.b'];
      for (let channel = 0; channel < 8; channel++) {
        builder.add(`V${channel}`, 'dc-voltage-source', { voltage: 0.5 * (channel + 1) }).connect(`y${channel}`, [`V${channel}.pos`, `U1.Y${channel}`]);
        grounds.push(`V${channel}.neg`);
      }
      ['S0', 'S1', 'S2'].forEach((name, bit) => {
        builder.add(`A${bit}`, 'dc-voltage-source', { voltage: (selected >> bit) & 1 ? 5 : 0 }).connect(`a${bit}`, [`A${bit}.pos`, `U1.${name}`]);
        grounds.push(`A${bit}.neg`);
      });
      builder.add('VE', 'dc-voltage-source', { voltage: inhibit ? 5 : 0 }).connect('inh', ['VE.pos', { componentId: 'U1', pinId: '~E' }]);
      grounds.push('VE.neg');
      return builder.connect('vdd', ['VDD.pos', 'U1.VCC']).connect('com', ['U1.Z', 'RL.a']).ground(grounds).build();
    };
    /** Ortak uç: seçilen kanal R_on, diğer yedi kanal kaçak direnci üzerinden (Millman). */
    const expected = (selected: number): number => {
      let numerator = 0;
      let denominator = 1 / RL;
      for (let channel = 0; channel < 8; channel++) {
        const conductance = 1 / (channel === selected ? RON : ROFF);
        numerator += 0.5 * (channel + 1) * conductance;
        denominator += conductance;
      }
      return numerator / denominator;
    };
    for (let selected = 0; selected < 8; selected++) {
      const solution = solveDc(circuit(selected, false), EXACT);
      expect(solution.output.ok).toBe(true);
      recordAccuracy(SUITE, `8 kanallı çoklayıcı: adres ${selected}`, expected(selected), solution.v('com'), { relative: 1e-9, unit: 'V', source: 'Millman: seçilen kanal R_on, diğerleri kaçak' });
    }
    expect(solveDc(circuit(5, true), EXACT).v('com')).toBeLessThan(1e-3);
  });

  it('çift 4 kanallı ve üçlü 2 kanallı çoklayıcılar', () => {
    const dual = (selected: number): Project =>
      new ProjectBuilder('cd4052')
        .add('VDD', 'dc-voltage-source', { voltage: 5 })
        .add('VX', 'dc-voltage-source', { voltage: 1 })
        .add('VY', 'dc-voltage-source', { voltage: 2 })
        .add('A0', 'dc-voltage-source', { voltage: selected & 1 ? 5 : 0 })
        .add('A1', 'dc-voltage-source', { voltage: selected & 2 ? 5 : 0 })
        .add('U1', 'analog-mux-dual-4')
        .add('RX', 'resistor', { resistance: 10e3 })
        .add('RY', 'resistor', { resistance: 10e3 })
        .connect('vdd', ['VDD.pos', 'U1.VCC'])
        .connect('x2', ['VX.pos', 'U1.1Y2'])
        .connect('y2', ['VY.pos', 'U1.2Y2'])
        .connect('a0', ['A0.pos', 'U1.S0'])
        .connect('a1', ['A1.pos', 'U1.S1'])
        .connect('cx', ['U1.1Z', 'RX.a'])
        .connect('cy', ['U1.2Z', 'RY.a'])
        .ground(['VDD.neg', 'VX.neg', 'VY.neg', 'A0.neg', 'A1.neg', 'U1.GND', 'U1.VEE', { componentId: 'U1', pinId: '~E' }, 'RX.b', 'RY.b'])
        .build();
    const selected = solveDc(dual(2), EXACT);
    recordAccuracy(SUITE, 'Çift çoklayıcı: adres 2, birinci bölüm', (1 * 10e3) / (10e3 + RON), selected.v('cx'), { relative: 1e-9, unit: 'V', source: 'Bölücü' });
    recordAccuracy(SUITE, 'Çift çoklayıcı: adres 2, ikinci bölüm', (2 * 10e3) / (10e3 + RON), selected.v('cy'), { relative: 1e-9, unit: 'V', source: 'Bölücü' });
    expect(solveDc(dual(1), EXACT).v('cx')).toBeLessThan(1e-5);

    const triple = (select: number): Project =>
      new ProjectBuilder('cd4053')
        .add('VDD', 'dc-voltage-source', { voltage: 5 })
        .add('V0', 'dc-voltage-source', { voltage: 1 })
        .add('V1', 'dc-voltage-source', { voltage: 4 })
        .add('SEL', 'dc-voltage-source', { voltage: select })
        .add('U1', 'analog-mux-triple-2')
        .add('RL', 'resistor', { resistance: 10e3 })
        .connect('vdd', ['VDD.pos', 'U1.VCC'])
        .connect('in0', ['V0.pos', 'U1.2Y0'])
        .connect('in1', ['V1.pos', 'U1.2Y1'])
        .connect('sel', ['SEL.pos', 'U1.S2'])
        .connect('com', ['U1.2Z', 'RL.a'])
        .ground(['VDD.neg', 'V0.neg', 'V1.neg', 'SEL.neg', 'U1.GND', 'U1.VEE', { componentId: 'U1', pinId: '~E' }, 'RL.b'])
        .build();
    /** Seçilen kanal R_on, diğeri kaçak direnci üzerinden. */
    const expected = (on: number, off: number): number => (on / RON + off / ROFF) / (1 / RON + 1 / ROFF + 1 / 10e3);
    recordAccuracy(SUITE, 'Üçlü çoklayıcı: seçme alçak (kanal 0)', expected(1, 4), solveDc(triple(0), EXACT).v('com'), { relative: 1e-9, unit: 'V', source: 'Millman' });
    recordAccuracy(SUITE, 'Üçlü çoklayıcı: seçme yüksek (kanal 1)', expected(4, 1), solveDc(triple(5), EXACT).v('com'), { relative: 1e-9, unit: 'V', source: 'Millman' });
  });

  it('beslenmeyen tümdevrede anahtarlar açıktır', () => {
    const project = new ProjectBuilder('unpowered')
      .add('VS', 'dc-voltage-source', { voltage: 3 })
      .add('VC', 'dc-voltage-source', { voltage: 5 })
      .add('U1', 'analog-switch-quad')
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('sig', ['VS.pos', 'U1.1A'])
      .connect('c', ['VC.pos', 'U1.1C'])
      .connect('out', ['U1.1B', 'RL.a'])
      .ground(['VS.neg', 'VC.neg', 'U1.GND', 'U1.VCC', 'RL.b'])
      .build();
    expect(solveDc(project, EXACT).v('out')).toBeLessThan(1e-5);
  });
});

describe('enstrümantasyon yükselteci', () => {
  const RF = 24.7e3;
  const circuit = (positive: number, negative: number, reference: number, gainResistor: number | null): Project => {
    const builder = new ProjectBuilder('ina')
      .add('VP', 'dc-voltage-source', { voltage: 15 })
      .add('VN', 'dc-voltage-source', { voltage: 15 })
      .add('VA', 'dc-voltage-source', { voltage: positive })
      .add('VB', 'dc-voltage-source', { voltage: negative })
      .add('VR', 'dc-voltage-source', { voltage: reference })
      .add('U1', 'instrumentation-amplifier', { feedbackResistance: RF, differenceGain: 1, gain: 1e7 })
      .add('RL', 'resistor', { resistance: 10e3 })
      .connect('vp', ['VP.pos', 'U1.v+'])
      .connect('vn', ['VN.neg', 'U1.v-'])
      .connect('a', ['VA.pos', 'U1.in+'])
      .connect('b', ['VB.pos', 'U1.in-'])
      .connect('ref', ['VR.pos', 'U1.ref'])
      .connect('out', ['U1.out', 'RL.a']);
    if (gainResistor !== null) builder.add('RG', 'resistor', { resistance: gainResistor }).connect('g1', ['RG.a', 'U1.rg1']).connect('g2', ['RG.b', 'U1.rg2']);
    return builder.ground(['VP.neg', 'VN.pos', 'VA.neg', 'VB.neg', 'VR.neg', 'RL.b']).build();
  };

  it('kazanç dış dirençle ayarlanır: G = 1 + 2·R_f/R_G', () => {
    const solution = solveDc(circuit(2.505, 2.495, 0, 499));
    expect(solution.output.ok).toBe(true);
    const gain = 1 + (2 * RF) / 499;
    recordAccuracy(SUITE, 'Enstrümantasyon yükselteci çıkışı (R_G = 499 Ω, 10 mV fark)', gain * 0.01, solution.v('out'), { relative: 1e-3, unit: 'V', source: 'G = 1 + 2·R_f/R_G = 100' });
  });

  it('R_G bağlanmazsa kazanç 1\'dir; REF çıkışı kaydırır; ortak kip bastırılır', () => {
    recordAccuracy(SUITE, 'Enstrümantasyon yükselteci, R_G açık (G = 1)', 0.4, solveDc(circuit(1.7, 1.3, 0, null)).v('out'), { relative: 1e-4, unit: 'V', source: 'G = 1' });
    recordAccuracy(SUITE, 'Enstrümantasyon yükselteci, REF = 1 V', 1 + (1 + (2 * RF) / 4990) * 0.02, solveDc(circuit(0.01, -0.01, 1, 4990)).v('out'), { relative: 1e-3, unit: 'V', source: 'V_çıkış = V_REF + G·ΔV' });
    recordAccuracy(SUITE, 'Enstrümantasyon yükselteci ortak kip (3 V, fark 0)', 0, solveDc(circuit(3, 3, 0, 499)).v('out'), { absolute: 1e-4, unit: 'V', source: 'Ortak kip bastırma (ideal direnç eşleşmesi)' });
  });
});

describe('çok kutuplu anahtarlar ve DIP anahtar', () => {
  /** 5 V – [kontak] – 1 kΩ – toprak: kapalı kontakta yük gerilimi, açıkta sıfır. */
  const closedLevel = (5 * 1000) / (1000 + 0.01);
  const openLevel = (5 * 1000) / (1000 + 1e9);

  it('DIP anahtar: on konum, her kontak bağımsız', () => {
    const closed = [2, 7, 10];
    const builder = new ProjectBuilder('dip').add('V1', 'dc-voltage-source', { voltage: 5 }).add('S1', 'dip-switch-12', { positions: 10, switch2: true, switch7: true, switch10: true });
    const grounds = ['V1.neg'];
    const supply = ['V1.pos'];
    for (let k = 1; k <= 10; k++) {
      builder.add(`R${k}`, 'resistor', { resistance: 1000 }).connect(`n${k}`, [`S1.b${k}`, `R${k}.a`]);
      supply.push(`S1.a${k}`);
      grounds.push(`R${k}.b`);
    }
    const solution = solveDc(builder.connect('vcc', supply).ground(grounds).build(), EXACT);
    expect(solution.output.ok).toBe(true);
    let matching = 0;
    for (let k = 1; k <= 10; k++) {
      const expected = closed.includes(k) ? closedLevel : openLevel;
      if (Math.abs(solution.v(`n${k}`) - expected) <= 1e-9 * Math.max(1, expected)) matching++;
    }
    recordAccuracy(SUITE, 'DIP anahtar: doğru durumdaki kontak sayısı', 10, matching, { absolute: 0, unit: 'kontak', source: 'Bölücü: 10 mΩ kapalı, 1 GΩ açık' });
  });

  it('DPDT anahtar: iki kutup birlikte konum değiştirir', () => {
    const circuit = (position: string): Project =>
      new ProjectBuilder('dpdt')
        .add('V1', 'dc-voltage-source', { voltage: 5 })
        .add('S1', 'switch-dpdt', { position })
        .add('R1A', 'resistor', { resistance: 1000 })
        .add('R1B', 'resistor', { resistance: 1000 })
        .add('R2A', 'resistor', { resistance: 1000 })
        .add('R2B', 'resistor', { resistance: 1000 })
        .connect('vcc', ['V1.pos', 'S1.1com', 'S1.2com'])
        .connect('p1a', ['S1.1a', 'R1A.a'])
        .connect('p1b', ['S1.1b', 'R1B.a'])
        .connect('p2a', ['S1.2a', 'R2A.a'])
        .connect('p2b', ['S1.2b', 'R2B.a'])
        .ground(['V1.neg', 'R1A.b', 'R1B.b', 'R2A.b', 'R2B.b'])
        .build();
    const atA = solveDc(circuit('a'), EXACT);
    const atB = solveDc(circuit('b'), EXACT);
    recordAccuracy(SUITE, 'DPDT konum a: birinci kutup a ucu', closedLevel, atA.v('p1a'), { relative: 1e-12, unit: 'V', source: 'Bölücü' });
    recordAccuracy(SUITE, 'DPDT konum a: ikinci kutup a ucu', closedLevel, atA.v('p2a'), { relative: 1e-12, unit: 'V', source: 'Bölücü' });
    expect(atA.v('p1b')).toBeLessThan(1e-5);
    recordAccuracy(SUITE, 'DPDT konum b: birinci kutup b ucu', closedLevel, atB.v('p1b'), { relative: 1e-12, unit: 'V', source: 'Bölücü' });
    recordAccuracy(SUITE, 'DPDT konum b: ikinci kutup b ucu', closedLevel, atB.v('p2b'), { relative: 1e-12, unit: 'V', source: 'Bölücü' });
    expect(atB.v('p2a')).toBeLessThan(1e-5);
  });

  it('DPST anahtar: iki kontak birlikte kapanır', () => {
    const circuit = (closed: boolean): Project =>
      new ProjectBuilder('dpst')
        .add('V1', 'dc-voltage-source', { voltage: 5 })
        .add('S1', 'switch-dpst', { closed })
        .add('R1', 'resistor', { resistance: 1000 })
        .add('R2', 'resistor', { resistance: 1000 })
        .connect('vcc', ['V1.pos', 'S1.1a', 'S1.2a'])
        .connect('n1', ['S1.1b', 'R1.a'])
        .connect('n2', ['S1.2b', 'R2.a'])
        .ground(['V1.neg', 'R1.b', 'R2.b'])
        .build();
    const on = solveDc(circuit(true), EXACT);
    recordAccuracy(SUITE, 'DPST kapalı: birinci kutup', closedLevel, on.v('n1'), { relative: 1e-12, unit: 'V', source: 'Bölücü' });
    recordAccuracy(SUITE, 'DPST kapalı: ikinci kutup', closedLevel, on.v('n2'), { relative: 1e-12, unit: 'V', source: 'Bölücü' });
    const off = solveDc(circuit(false), EXACT);
    expect(off.v('n1')).toBeLessThan(1e-5);
    expect(off.v('n2')).toBeLessThan(1e-5);
  });
});

describe('çift diyot ve direnç ağları', () => {
  it('çift diyot: anma noktasında ileri gerilim; ters yönde keser; iki diyot bağımsızdır', () => {
    // Ortak katotlu bağlantı: iki anot ayrı kaynaklardan, katotlar ortak yükte.
    const VF = 0.32;
    const IF = 0.01;
    const N = 1.05;
    const project = new ProjectBuilder('bat54c')
      .add('I1', 'dc-current-source', { current: IF })
      .add('V2', 'dc-voltage-source', { voltage: -5 })
      .add('D1', 'diode-dual', { forwardVoltage: VF, forwardCurrent: IF, n: N })
      .add('R2', 'resistor', { resistance: 1000 })
      .connect('a1', ['I1.pos', 'D1.a1'])
      .connect('a2', ['V2.pos', 'R2.a'])
      .connect('x2', ['R2.b', 'D1.a2'])
      .ground(['I1.neg', 'V2.neg', 'D1.k1', 'D1.k2'])
      .build();
    const solution = solveDc(project, EXACT);
    expect(solution.output.ok).toBe(true);
    // İkinci diyottan akan ters doyma akımı birinci diyodun akımını etkilemez (katotlar toprakta).
    recordAccuracy(SUITE, 'Çift diyot: anma akımında ileri gerilim', VF, solution.v('a1'), { relative: 1e-9, unit: 'V', source: 'Model tanımı: (V_F, I_F) noktası' });
    const saturation = IF / Math.expm1(VF / (N * VT));
    recordAccuracy(SUITE, 'Çift diyot: ters yönde doyma akımı', -saturation, solution.i('D1', 'a2'), { relative: 1e-6, unit: 'A', source: 'Shockley: I = −I_S (V ≪ −V_T)' });
  });

  it('ortak uçlu direnç ağı (13 direnç) ve yalıtılmış direnç dizisi', () => {
    const builder = new ProjectBuilder('network').add('V1', 'dc-voltage-source', { voltage: 5 }).add('RN1', 'resistor-network-sip', { resistance: 4700 }).add('RA1', 'resistor-network-isolated', { resistance: 2200 });
    const grounds = ['V1.neg'];
    const supply = ['V1.pos', 'RN1.com', 'RA1.r3a'];
    // Ağ: 9., 11. ve 13. dirençler ayrı yüklere; dizi: 3. direnç tek başına bir bölücüde.
    for (const index of [9, 11, 13]) {
      builder.add(`L${index}`, 'resistor', { resistance: 1000 * index }).connect(`n${index}`, [`RN1.r${index}`, `L${index}.a`]);
      grounds.push(`L${index}.b`);
    }
    builder.add('LA', 'resistor', { resistance: 3300 }).connect('na', ['RA1.r3b', 'LA.a']);
    grounds.push('LA.b');
    const solution = solveDc(builder.connect('vcc', supply).ground(grounds).build(), EXACT);
    expect(solution.output.ok).toBe(true);
    for (const index of [9, 11, 13]) {
      recordAccuracy(SUITE, `Direnç ağı: ${index}. direnç bölücüsü`, (5 * 1000 * index) / (1000 * index + 4700), solution.v(`n${index}`), { relative: 1e-12, unit: 'V', source: 'Gerilim bölücü' });
    }
    recordAccuracy(SUITE, 'Direnç dizisi: 3. direnç bölücüsü', (5 * 3300) / (3300 + 2200), solution.v('na'), { relative: 1e-12, unit: 'V', source: 'Gerilim bölücü' });
    // Ortak uçtan çekilen akım üç kolun toplamıdır.
    const total = [9, 11, 13].reduce((sum, index) => sum + 5 / (1000 * index + 4700), 0);
    recordAccuracy(SUITE, 'Direnç ağı: ortak uç akımı', total, solution.i('RN1', 'com'), { relative: 1e-12, unit: 'A', source: 'Kirchhoff akım yasası' });
  });
});
