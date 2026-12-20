/**
 * Tezgâha konan ölçü aletleri: multimetre (`multimeter`) ve osiloskop (`oscilloscope`).
 *
 * Aletler devrenin gerçek bir parçasıdır; okumaları yalnızca çözülen devreden gelir. Buradaki
 * her beklenen değer bağımsız bir analitik çözümdür (aletin yükleme etkisi dahil).
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import { SCOPE_POINTS } from '../../src/models/elements/meters.ts';
import type { ParameterMap, Project } from '../../src/shared/types.ts';
import { recordAccuracy, solveAc, solveDc, solveTransient } from '../helpers/harness.ts';
import { parallel, solveDiodeResistor, vtAt } from '../helpers/reference.ts';

const SUITE = 'bench-instruments';
const EXACT = { numerical: { gmin: 0 } };

type State = Record<string, string | number | boolean> | undefined;
const reading = (state: State): number => Number(state?.reading);

describe('multimetre: DC ölçümler', () => {
  it('pilin uçlarına bağlanınca pil gerilimini gösterir', () => {
    // 9 V pil, 1,5 Ω iç direnç: 10 MΩ'luk alet yükü okumayı yalnızca 1,35 µV düşürür.
    const project = new ProjectBuilder('battery-meter')
      .add('B1', 'battery', { voltage: 9, internalResistance: 1.5 })
      .add('M1', 'multimeter', { mode: 'dc-voltage' })
      .connect('pos', ['B1.pos', 'M1.v'])
      .connect('neg', ['B1.neg', 'M1.com'])
      .build();
    const solution = solveDc(project, EXACT);
    expect(solution.output.ok).toBe(true);
    const state = solution.output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, 'Multimetre: 9 V pil gerilimi', (9 * 10e6) / (10e6 + 1.5), reading(state), { relative: 1e-12, unit: 'V', source: 'Bölücü: 1,5 Ω iç direnç, 10 MΩ giriş' });
    expect(state).toMatchObject({ mode: 'dc-voltage', unit: 'V', overload: false, warning: '' });
  });

  it('problar ters bağlanınca okuma negatiftir', () => {
    const project = new ProjectBuilder('reversed')
      .add('V1', 'dc-voltage-source', { voltage: 9 })
      .add('M1', 'multimeter', { mode: 'dc-voltage' })
      .connect('pos', ['V1.pos', 'M1.com'])
      .ground(['V1.neg', 'M1.v'])
      .build();
    recordAccuracy(SUITE, 'Multimetre: ters prob', -9, reading(solveDc(project, EXACT).output.snapshot?.components.M1?.state), { relative: 1e-12, unit: 'V', source: 'Kutup' });
  });

  it('yüksek empedanslı bölücüde aletin yükleme etkisi görünür', () => {
    const project = new ProjectBuilder('loading')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('R1', 'resistor', { resistance: 1e6 })
      .add('R2', 'resistor', { resistance: 1e6 })
      .add('M1', 'multimeter', { mode: 'dc-voltage' })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('mid', ['R1.b', 'R2.a', 'M1.v'])
      .ground(['V1.neg', 'R2.b', 'M1.com'])
      .build();
    const lower = parallel(1e6, 10e6);
    recordAccuracy(SUITE, 'Multimetre: 1 MΩ / 1 MΩ bölücü (yüklü)', (10 * lower) / (1e6 + lower), reading(solveDc(project, EXACT).output.snapshot?.components.M1?.state), { relative: 1e-12, unit: 'V', source: '10 MΩ giriş direnci paralel' });
  });

  it('akım: devreye seri bağlanır, şönt direnci devrededir', () => {
    const project = new ProjectBuilder('ammeter')
      .add('V1', 'dc-voltage-source', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('M1', 'multimeter', { mode: 'dc-current' })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('series', ['R1.b', 'M1.a'])
      .ground(['V1.neg', 'M1.com'])
      .build();
    const state = solveDc(project, EXACT).output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, 'Multimetre: seri akım', 9 / 1000.1, reading(state), { relative: 1e-12, unit: 'A', source: 'V / (R + 0,1 Ω şönt)' });
    expect(state).toMatchObject({ unit: 'A', warning: '' });
  });

  it('direnç, süreklilik ve açık devre', () => {
    const ohms = (resistance: number, mode: string): State => {
      const project = new ProjectBuilder('ohms')
        .add('R1', 'resistor', { resistance })
        .add('M1', 'multimeter', { mode })
        .connect('a', ['R1.a', 'M1.v'])
        .ground(['R1.b', 'M1.com'])
        .build();
      return solveDc(project, EXACT).output.snapshot?.components.M1?.state;
    };
    for (const resistance of [10, 4700, 2.2e6]) {
      recordAccuracy(SUITE, `Multimetre: direnç ${resistance} Ω`, resistance, reading(ohms(resistance, 'resistance')), { relative: 1e-9, unit: 'Ω', source: 'R = V / I (sınama kaynağı 0,5 V / 1 kΩ)' });
    }
    expect(ohms(10, 'continuity')).toMatchObject({ beep: true, overload: false });
    expect(ohms(1000, 'continuity')).toMatchObject({ beep: false, overload: false });
    expect(ohms(100e6, 'resistance')).toMatchObject({ overload: true, unit: 'Ω' });
  });

  it('diyot sınaması: ileri gerilim ve ters yönde "OL"', () => {
    const diode = (reversed: boolean): State => {
      const project = new ProjectBuilder('diode-test')
        .add('D1', 'diode', { is: 3.5e-9, n: 1.85 })
        .add('M1', 'multimeter', { mode: 'diode' })
        .connect('a', [reversed ? 'D1.cathode' : 'D1.anode', 'M1.v'])
        .ground([reversed ? 'D1.anode' : 'D1.cathode', 'M1.com'])
        .build();
      return solveDc(project, EXACT).output.snapshot?.components.M1?.state;
    };
    const reference = solveDiodeResistor(2.8, 2200, 3.5e-9, 1.85, vtAt(25));
    recordAccuracy(SUITE, 'Multimetre: diyot ileri gerilimi', reference.diodeVoltage, reading(diode(false)), { relative: 1e-9, unit: 'V', source: 'Shockley + Lambert W (2,8 V / 2,2 kΩ sınama kaynağı)' });
    expect(diode(false)).toMatchObject({ unit: 'V', overload: false });
    expect(diode(true)).toMatchObject({ overload: true });
  });
});

describe('multimetre: yanlış bağlantı uyarıları', () => {
  it('prob akım girişindeyken gerilim ölçmek pili kısa devre eder ve bildirilir', () => {
    const project = new ProjectBuilder('wrong-jack')
      .add('B1', 'battery', { voltage: 9, internalResistance: 1.5 })
      .add('M1', 'multimeter', { mode: 'dc-voltage' })
      .connect('pos', ['B1.pos', 'M1.a'])
      .connect('neg', ['B1.neg', 'M1.com'])
      .build();
    const solution = solveDc(project, EXACT);
    const state = solution.output.snapshot?.components.M1?.state;
    expect(state?.warning).toBe('probe-in-current-jack');
    // Şönt gerçekten devrededir: pilden 9 / 1,6 A akar.
    recordAccuracy(SUITE, 'Multimetre: akım girişinden kısa devre akımı', 9 / 1.6, solution.i('M1', 'a'), { relative: 1e-12, unit: 'A', source: 'V / (r_iç + R_şönt)' });
  });

  it('gerilim ölçerken akım girişi de bağlıysa uyarır', () => {
    const project = new ProjectBuilder('both-jacks')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('M1', 'multimeter', { mode: 'dc-voltage' })
      .connect('vin', ['V1.pos', 'R1.a', 'M1.v'])
      .connect('mid', ['R1.b', 'M1.a'])
      .ground(['V1.neg', 'M1.com'])
      .build();
    expect(solveDc(project, EXACT).output.snapshot?.components.M1?.state.warning).toBe('probe-in-current-jack');
  });

  it('akım kipinde kırmızı prob gerilim girişinde kalmışsa uyarır', () => {
    const project = new ProjectBuilder('current-wrong-jack')
      .add('V1', 'dc-voltage-source', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('M1', 'multimeter', { mode: 'dc-current' })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('series', ['R1.b', 'M1.v'])
      .ground(['V1.neg', 'M1.com'])
      .build();
    const state = solveDc(project, EXACT).output.snapshot?.components.M1?.state;
    expect(state).toMatchObject({ warning: 'current-jack-open', reading: 0 });
  });

  it('enerjili devrede direnç ölçmek uyarı verir', () => {
    const project = new ProjectBuilder('live-ohms')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 1000 })
      .add('M1', 'multimeter', { mode: 'resistance' })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('mid', ['R1.b', 'R2.a', 'M1.v'])
      .ground(['V1.neg', 'R2.b', 'M1.com'])
      .build();
    expect(solveDc(project, EXACT).output.snapshot?.components.M1?.state.warning).toBe('live-circuit');
  });
});

describe('multimetre: AC ölçümler (geçici durum)', () => {
  const ac = (mode: string, source: ParameterMap): Project =>
    new ProjectBuilder('ac-meter')
      .add('V1', 'voltage-source', source)
      .add('R1', 'resistor', { resistance: 1000 })
      .add('M1', 'multimeter', { mode })
      .connect('vin', ['V1.pos', 'R1.a', 'M1.v'])
      .ground(['V1.neg', 'R1.b', 'M1.com'])
      .build();

  it('sinüs: gerçek etkin değer ve frekans', () => {
    const source = { waveform: 'sine', amplitude: 5, frequency: 50 };
    const rms = solveTransient(ac('ac-voltage', source), { stopTime: 0.5, timeStep: 2e-4 }).output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, 'Multimetre: 5 V tepe sinüsün etkin değeri', 5 / Math.SQRT2, reading(rms), { relative: 1e-3, unit: 'V', source: 'V_tepe / √2' });
    const frequency = solveTransient(ac('frequency', source), { stopTime: 0.5, timeStep: 2e-4 }).output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, 'Multimetre: sinüs frekansı', 50, reading(frequency), { relative: 1e-3, unit: 'Hz', source: 'Kaynak frekansı' });
    expect(frequency?.unit).toBe('Hz');
  });

  it('DC ofsetli işarette DC kipi ortalamayı, AC kipi yalnızca dalgalanmayı gösterir', () => {
    const source = { waveform: 'sine', amplitude: 1, offset: 3, frequency: 100 };
    const dc = solveTransient(ac('dc-voltage', source), { stopTime: 0.45, timeStep: 1e-4 }).output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, 'Multimetre: ofsetli sinüsün ortalaması', 3, reading(dc), { relative: 1e-3, unit: 'V', source: 'DC bileşen' });
    const acOnly = solveTransient(ac('ac-voltage', source), { stopTime: 0.45, timeStep: 1e-4 }).output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, 'Multimetre: ofsetli sinüsün AC etkin değeri', 1 / Math.SQRT2, reading(acOnly), { relative: 2e-3, unit: 'V', source: 'AC bağlaşımlı etkin değer' });
  });

  it('kare dalga akımının etkin değeri', () => {
    const project = new ProjectBuilder('ac-current')
      .add('V1', 'voltage-source', { waveform: 'square', amplitude: 2, frequency: 200 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('M1', 'multimeter', { mode: 'ac-current' })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('series', ['R1.b', 'M1.a'])
      .ground(['V1.neg', 'M1.com'])
      .build();
    const state = solveTransient(project, { stopTime: 0.45, timeStep: 5e-5 }).output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, 'Multimetre: kare dalga akımı etkin değeri', 2 / 100.1, reading(state), { relative: 3e-3, unit: 'A', source: 'Simetrik kare dalga: I_etkin = I_tepe' });
  });
});

describe('osiloskop', () => {
  const decode = (trace: string): number[] => {
    const bytes: number[] = [];
    for (let k = 0; k + 1 < trace.length; k += 2) bytes.push(parseInt(trace.slice(k, k + 2), 16));
    return bytes;
  };
  const scope = (parameters: ParameterMap): Project =>
    new ProjectBuilder('scope')
      .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 2, frequency: 1000 })
      .add('V2', 'voltage-source', { waveform: 'square', amplitude: 1.5, offset: 1.5, frequency: 500 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 1000 })
      .add('S1', 'oscilloscope', parameters)
      .connect('a', ['V1.pos', 'R1.a', 'S1.ch1'])
      .connect('b', ['V2.pos', 'R2.a', 'S1.ch2'])
      .ground(['V1.neg', 'V2.neg', 'R1.b', 'R2.b', 'S1.gnd'])
      .build();

  it('kanal ölçümleri: tepe-tepe, etkin değer, ortalama, frekans', () => {
    const state = solveTransient(scope({ timeDiv: 0.2e-3 }), { stopTime: 0.03, timeStep: 1e-5 }).output.snapshot?.components.S1?.state;
    recordAccuracy(SUITE, 'Osiloskop K1 tepe-tepe (2 V sinüs)', 4, Number(state?.vpp1), { relative: 2e-3, unit: 'V', source: '2·V_tepe' });
    recordAccuracy(SUITE, 'Osiloskop K1 etkin değer', 2 / Math.SQRT2, Number(state?.vrms1), { relative: 2e-3, unit: 'V', source: 'V_tepe / √2' });
    recordAccuracy(SUITE, 'Osiloskop K1 frekans', 1000, Number(state?.freq1), { relative: 1e-3, unit: 'Hz', source: 'Kaynak frekansı' });
    recordAccuracy(SUITE, 'Osiloskop K2 tepe-tepe (0–3 V kare)', 3, Number(state?.vpp2), { relative: 2e-3, unit: 'V', source: 'Kare dalga genliği' });
    recordAccuracy(SUITE, 'Osiloskop K2 ortalama', 1.5, Number(state?.vmean2), { relative: 5e-3, unit: 'V', source: '%50 görev oranı' });
    recordAccuracy(SUITE, 'Osiloskop K2 frekans', 500, Number(state?.freq2), { relative: 1e-3, unit: 'Hz', source: 'Kaynak frekansı' });
  });

  it('ekran izi: tetiklenmiş süpürme gerçek işareti izler', () => {
    const state = solveTransient(scope({ timeDiv: 0.2e-3, voltsDiv1: 1, voltsDiv2: 1, triggerLevel: 0 }), { stopTime: 0.03, timeStep: 1e-5 }).output.snapshot?.components.S1?.state;
    expect(state?.triggered).toBe(true);
    expect(Number(state?.sweeps)).toBeGreaterThan(3);
    const trace = decode(String(state?.trace1));
    expect(trace).toHaveLength(SCOPE_POINTS);
    // Süpürme yükselen sıfır geçişinde başlar: v(k) = 2·sin(2π·1 kHz·k·Δt), Δt = 2 ms / 120.
    let worst = 0;
    for (let k = 0; k < SCOPE_POINTS; k++) {
      const expected = 128 + 2 * Math.sin(2 * Math.PI * 1000 * k * (2e-3 / SCOPE_POINTS)) * 32;
      worst = Math.max(worst, Math.abs((trace[k] as number) - expected));
    }
    recordAccuracy(SUITE, 'Osiloskop izi: sinüsten en büyük sapma (ekran sayımı)', 0, worst, { absolute: 1.5, unit: 'sayım', source: '8 bit düşey çözünürlük, 32 sayım/bölme' });
    // İkinci kanal 0 ve 3 V arasında gider: ekranda 128 ve 224.
    const second = decode(String(state?.trace2));
    expect(Math.min(...second)).toBe(128);
    expect(Math.max(...second)).toBe(224);
  });

  it('tetik seviyesine ulaşılmazsa serbest süpürme yapar; durdurulunca ekran donar', () => {
    const free = solveTransient(scope({ timeDiv: 0.2e-3, triggerLevel: 10 }), { stopTime: 0.02, timeStep: 1e-5 }).output.snapshot?.components.S1?.state;
    expect(free?.triggered).toBe(false);
    expect(String(free?.trace1)).toHaveLength(2 * SCOPE_POINTS);
    const stopped = solveTransient(scope({ timeDiv: 0.2e-3, running: false }), { stopTime: 0.02, timeStep: 1e-5 }).output.snapshot?.components.S1?.state;
    expect(stopped?.trace1).toBe('');
    expect(stopped?.sweeps).toBe(0);
  });

  it('DC çalışma noktasında iz düz bir çizgidir; bağlı olmayan kanalın izi yoktur', () => {
    const project = new ProjectBuilder('scope-dc')
      .add('V1', 'dc-voltage-source', { voltage: 2.5 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('S1', 'oscilloscope', { voltsDiv1: 1 })
      .connect('a', ['V1.pos', 'R1.a', 'S1.ch1'])
      .ground(['V1.neg', 'R1.b', 'S1.gnd'])
      .build();
    const state = solveDc(project, EXACT).output.snapshot?.components.S1?.state;
    expect(new Set(decode(String(state?.trace1)))).toEqual(new Set([208]));
    expect(state?.trace2).toBe('');
    recordAccuracy(SUITE, 'Osiloskop giriş akımı (1 MΩ)', 2.5 / 1e6, solveDc(project, EXACT).i('S1', 'ch1'), { relative: 1e-12, unit: 'A', source: 'V / R_giriş' });
  });
});

describe('fonksiyon üreteci (tezgâh tipi)', () => {
  const generator = (parameters: ParameterMap, mode: string, load: number): Project =>
    new ProjectBuilder('bench-generator')
      .add('FG1', 'bench-function-generator', parameters)
      .add('RL', 'resistor', { resistance: load })
      .add('M1', 'multimeter', { mode })
      .connect('out', ['FG1.out', 'RL.a', 'M1.v'])
      .ground(['FG1.gnd', 'RL.b', 'M1.com'])
      .build();
  const measure = (parameters: ParameterMap, mode: string, load: number): number =>
    reading(solveTransient(generator(parameters, mode, load), { stopTime: 0.45, timeStep: 2e-5 }).output.snapshot?.components.M1?.state);

  it('frekans = kadran × kademe; 50 Ω yükte genlik yarıya iner', () => {
    const settings = { waveform: 'sine', amplitude: 2, dial: 5, range: 100 };
    recordAccuracy(SUITE, 'Fonksiyon üreteci frekansı (kadran 5 × 100 Hz)', 500, measure(settings, 'frequency', 50), { relative: 1e-3, unit: 'Hz', source: 'kadran × kademe' });
    const loaded = parallel(50, 10e6);
    recordAccuracy(SUITE, 'Fonksiyon üreteci: 50 Ω yükte etkin değer', ((2 * loaded) / (50 + loaded)) / Math.SQRT2, measure(settings, 'ac-voltage', 50), { relative: 1e-3, unit: 'V', source: 'Çıkış empedansı / yük bölücüsü' });
  });

  it('kare ve üçgen dalganın etkin değerleri (yüksüz)', () => {
    const load = 1e6;
    const divider = parallel(load, 10e6) / (50 + parallel(load, 10e6));
    recordAccuracy(SUITE, 'Fonksiyon üreteci: kare dalga etkin değeri', 3 * divider, measure({ waveform: 'square', amplitude: 3, dial: 2, range: 100 }, 'ac-voltage', load), { relative: 3e-3, unit: 'V', source: 'Simetrik kare dalga: V_etkin = V_tepe' });
    recordAccuracy(SUITE, 'Fonksiyon üreteci: üçgen dalga etkin değeri', (3 * divider) / Math.sqrt(3), measure({ waveform: 'triangle', amplitude: 3, dial: 2, range: 100 }, 'ac-voltage', load), { relative: 2e-3, unit: 'V', source: 'Üçgen dalga: V_etkin = V_tepe / √3' });
    recordAccuracy(SUITE, 'Fonksiyon üreteci: DC ofset', 1.5 * divider, measure({ waveform: 'sine', amplitude: 1, offset: 1.5, dial: 2, range: 100 }, 'dc-voltage', load), { relative: 1e-3, unit: 'V', source: 'Ortalama değer = ofset' });
  });

  it('çıkış kapalıyken yüke gerilim vermez', () => {
    const solution = solveDc(generator({ waveform: 'sine', amplitude: 5, offset: 2, outputEnabled: false }, 'dc-voltage', 1000), EXACT);
    expect(Math.abs(solution.v('out'))).toBeLessThan(1e-9);
    expect(solution.output.snapshot?.components.FG1?.state).toMatchObject({ outputEnabled: false, waveform: 'sine' });
  });

  it('frekans taramasının giriş kaynağı olur: aktarım işlevi çıkış direncini (50 Ω) içerir', () => {
    // RC alçak geçiren: R = 950 Ω (+ 50 Ω çıkış direnci = 1 kΩ), C = 159,15 nF -> f_c = 1 kHz.
    const capacitance = 159.154943091895e-9;
    const project = new ProjectBuilder('bench-generator-ac')
      // Dalga biçimi ve genlik ayarı taramayı etkilemez: küçük sinyal birim genliklidir.
      .add('FG1', 'bench-function-generator', { waveform: 'square', amplitude: 3, offset: 1, dial: 2, range: 100 })
      .add('R1', 'resistor', { resistance: 950 })
      .add('C1', 'capacitor', { capacitance })
      .connect('in', ['FG1.out', 'R1.a'])
      .connect('out', ['R1.b', 'C1.pos'])
      .ground(['FG1.gnd', 'C1.neg'])
      .build();
    const solution = solveAc(project, { sweep: 'decade', startFrequency: 10, stopFrequency: 1e5, points: 10, inputSourceComponentId: 'FG1', output: { pin: { componentId: 'C1', pinId: 'pos' } } });
    expect(solution.output.ok).toBe(true);
    const transfer = solution.transfer();
    let worst = 0;
    solution.frequencies.forEach((frequency, index) => {
      const ratio = frequency / 1000;
      // H = 1 / (1 + j·f/f_c)
      const real = 1 / (1 + ratio * ratio);
      const imag = -ratio / (1 + ratio * ratio);
      worst = Math.max(worst, Math.hypot((transfer.real[index] as number) - real, (transfer.imag[index] as number) - imag));
    });
    recordAccuracy(SUITE, 'Fonksiyon üreteci AC giriş kaynağı: RC alçak geçiren, en büyük karmaşık hata', 0, worst, { absolute: 1e-9, source: '1/(1 + jω(R + 50 Ω)C)' });
    const cutoffs = solution.output.frequencyResponse?.cutoffFrequencies ?? [];
    recordAccuracy(SUITE, 'Fonksiyon üreteci AC giriş kaynağı: −3 dB kesim frekansı', 1000, cutoffs[0] ?? Number.NaN, { relative: 1e-6, unit: 'Hz', source: '1/(2π(R + 50 Ω)C)' });
  });
});
