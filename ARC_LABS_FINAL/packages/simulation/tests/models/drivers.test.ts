/**
 * Motor sürücü tümdevreleri: L293D (TI SLRS008D) ve L298 (ST DS0218 Rev 5).
 *
 * Beklenen değerler ya doğrudan veri sayfasından (test akımındaki doyma ve kenetleme gerilimleri,
 * durum başına besleme akımları, işlev tablosu) ya da devrenin kapalı biçimli çözümünden gelir
 * (köprü akımı, algılama direnci gerilimi). Hiçbiri modelin kodundan alınmaz.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import type { ParameterMap, Project } from '../../src/shared/types.ts';
import { codes, recordAccuracy, solveDc, solveTransient } from '../helpers/harness.ts';

const SUITE = 'models-drivers';
const VT = (1.380649e-23 * 298.15) / 1.602176634e-19;

/* ------------------------------------------------------------------ L293D */

interface L293dCircuit {
  vcc1?: number;
  vcc2?: number;
  en12?: number;
  in1?: number;
  in2?: number;
}

/** L293D, VCC1/VCC2 kaynaklı; 1Y çıkışına `load` kurucusu bir yük bağlar. */
function l293d(levels: L293dCircuit, load: (builder: ProjectBuilder) => ProjectBuilder, parameters: ParameterMap = {}): Project {
  const builder = new ProjectBuilder('l293d')
    .add('VL', 'dc-voltage-source', { voltage: levels.vcc1 ?? 5 })
    .add('VS', 'dc-voltage-source', { voltage: levels.vcc2 ?? 12 })
    .add('VEN', 'dc-voltage-source', { voltage: levels.en12 ?? 5 })
    .add('VA1', 'dc-voltage-source', { voltage: levels.in1 ?? 5 })
    .add('U1', 'l293d', parameters)
    .connect('vcc1', ['VL.pos', 'U1.vcc1'])
    .connect('vcc2', ['VS.pos', 'U1.vcc2'])
    .connect('en12', ['VEN.pos', 'U1.en12'])
    .connect('a1', ['VA1.pos', 'U1.in1'])
    .ground(['VL.neg', 'VS.neg', 'VEN.neg', 'VA1.neg', 'U1.gnd1']);
  return load(builder).build();
}

describe('L293D: işlev tablosu ve çıkış katı (TI SLRS008D)', () => {
  it('EN = H, A = H: 0,6 A çeken yükte çıkış VCC2 − 1,4 V’tur (V_OH tipik)', () => {
    // 0,6 A’lik akım kaynağı çıkıştan toprağa akım çeker.
    const project = l293d({}, (b) => b.add('IL', 'dc-current-source', { current: 0.6 }).connect('y1', ['U1.out1', 'IL.neg']).ground(['IL.pos']));
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    recordAccuracy(SUITE, 'L293D V_OH, I_OH = −0,6 A, VCC2 = 12 V', 12 - 1.4, solution.v('y1'), { relative: 2e-4, unit: 'V', source: 'TI SLRS008D §6.5: V_OH = VCC2 − 1,4 V (tipik)' });
    expect(solution.output.snapshot?.components.U1?.state.ch1).toBe('high');
  });

  it('EN = H, A = L: 0,6 A batan akımda çıkış 1,2 V’tur (V_OL tipik)', () => {
    // 0,6 A’lik akım kaynağı çıkışa akım basar.
    const project = l293d({ in1: 0 }, (b) => b.add('IL', 'dc-current-source', { current: 0.6 }).connect('y1', ['U1.out1', 'IL.pos']).connect('vcc2', ['IL.neg']));
    const solution = solveDc(project);
    recordAccuracy(SUITE, 'L293D V_OL, I_OL = 0,6 A', 1.2, solution.v('y1'), { relative: 2e-4, unit: 'V', source: 'TI SLRS008D §6.5: V_OL = 1,2 V (tipik)' });
    expect(solution.output.snapshot?.components.U1?.state.ch1).toBe('low');
  });

  it('EN = L: çıkış kapalıdır (yüksek empedans), A’nın değeri önemsizdir', () => {
    for (const a of [0, 5]) {
      const project = l293d({ en12: 0, in1: a }, (b) => b.add('VT', 'dc-voltage-source', { voltage: 6 }).add('RT', 'resistor', { resistance: 1000 }).connect('t', ['VT.pos', 'RT.a']).connect('y1', ['RT.b', 'U1.out1']).ground(['VT.neg']));
      const solution = solveDc(project);
      // Kapalı çıkış yükü 6 V’a çeker: akım yalnızca sayısal sızıntıdır.
      expect(Math.abs(solution.v('y1') - 6)).toBeLessThan(1e-6);
      expect(solution.output.snapshot?.components.U1?.state.ch1).toBe('off');
    }
  });

  it('giriş eşiği: 1,5 V alçak, 2,3 V yüksek okunur (V_IL / V_IH garanti sınırları)', () => {
    const at = (a: number) => solveDc(l293d({ in1: a }, (b) => b.add('RL', 'resistor', { resistance: 100 }).connect('y1', ['U1.out1', 'RL.a']).ground(['RL.b']))).output.snapshot?.components.U1?.state.ch1;
    expect(at(1.5)).toBe('low');
    expect(at(2.3)).toBe('high');
  });

  it('VCC1 4,5 V’un altındayken çıkış kapalıdır ve uyarı verilir', () => {
    const solution = solveDc(l293d({ vcc1: 3.3 }, (b) => b.add('RL', 'resistor', { resistance: 100 }).connect('y1', ['U1.out1', 'RL.a']).ground(['RL.b'])));
    expect(Math.abs(solution.v('y1'))).toBeLessThan(1e-6);
    expect(codes(solution.diagnostics)).toContain('ELEC_SUPPLY_INVALID');
  });

  it('kenetleme diyotları: kapalı çıkışa 0,6 A basıldığında VCC2 + 1,3 V, çekildiğinde −1,3 V', () => {
    const pushed = solveDc(l293d({ en12: 0 }, (b) => b.add('VP', 'dc-voltage-source', { voltage: 30 }).add('IP', 'dc-current-source', { current: 0.6 }).connect('p', ['VP.pos', 'IP.neg']).connect('y1', ['IP.pos', 'U1.out1']).ground(['VP.neg'])));
    recordAccuracy(SUITE, 'L293D V_OKH, I_OK = 0,6 A', 12 + 1.3, pushed.v('y1'), { relative: 1e-4, unit: 'V', source: 'TI SLRS008D §6.5: V_OKH = VCC2 + 1,3 V (tipik)' });
    const pulled = solveDc(l293d({ en12: 0 }, (b) => b.add('VN', 'dc-voltage-source', { voltage: -30 }).add('IN', 'dc-current-source', { current: 0.6 }).connect('n', ['VN.pos', 'IN.pos']).connect('y1', ['IN.neg', 'U1.out1']).ground(['VN.neg'])));
    recordAccuracy(SUITE, 'L293D V_OKL, I_OK = 0,6 A', -1.3, pulled.v('y1'), { relative: 1e-4, unit: 'V', source: 'TI SLRS008D §6.5: V_OKL = 1,3 V (tipik, toprağın altında)' });
  });

  it('durgun besleme akımları veri sayfasının üç durumuna eşittir (dört kanal aynı durumda, yüksüz)', () => {
    const quad = (en: number, a: number): Project =>
      new ProjectBuilder('l293d-icc')
        .add('VL', 'dc-voltage-source', { voltage: 5 })
        .add('VS', 'dc-voltage-source', { voltage: 24 })
        .add('VEN', 'dc-voltage-source', { voltage: en })
        .add('VA', 'dc-voltage-source', { voltage: a })
        .add('U1', 'l293d', {})
        .add('R1', 'resistor', { resistance: 1e9 })
        .add('R2', 'resistor', { resistance: 1e9 })
        .add('R3', 'resistor', { resistance: 1e9 })
        .add('R4', 'resistor', { resistance: 1e9 })
        .connect('vcc1', ['VL.pos', 'U1.vcc1'])
        .connect('vcc2', ['VS.pos', 'U1.vcc2'])
        .connect('en', ['VEN.pos', 'U1.en12', 'U1.en34'])
        .connect('a', ['VA.pos', 'U1.in1', 'U1.in2', 'U1.in3', 'U1.in4'])
        .connect('y1', ['U1.out1', 'R1.a'])
        .connect('y2', ['U1.out2', 'R2.a'])
        .connect('y3', ['U1.out3', 'R3.a'])
        .connect('y4', ['U1.out4', 'R4.a'])
        .ground(['VL.neg', 'VS.neg', 'VEN.neg', 'VA.neg', 'U1.gnd1', 'R1.b', 'R2.b', 'R3.b', 'R4.b'])
        .build();
    const cases: [string, number, number, number, number][] = [
      ['bütün çıkışlar yüksek', 5, 5, 13e-3, 14e-3],
      ['bütün çıkışlar alçak', 5, 0, 35e-3, 2e-3],
      ['bütün çıkışlar kapalı', 0, 5, 8e-3, 2e-3],
    ];
    for (const [name, en, a, icc1, icc2] of cases) {
      const solution = solveDc(quad(en, a));
      // Kaynağın pozitif bacağına giren akım negatiftir (kaynak akım verir).
      recordAccuracy(SUITE, `L293D I_CC1, ${name}`, icc1, -solution.i('VL', 'pos'), { relative: 1e-3, unit: 'A', source: 'TI SLRS008D §6.5 (tipik)' });
      recordAccuracy(SUITE, `L293D I_CC2, ${name}`, icc2, -solution.i('VS', 'pos'), { relative: 1e-3, unit: 'A', source: 'TI SLRS008D §6.5 (tipik)' });
    }
  });

  it('dört toprak bacağı kılıfın içinde birleşiktir: yalnızca bacak 12 bağlıyken de çalışır', () => {
    const project = new ProjectBuilder('l293d-gnd12')
      .add('VL', 'dc-voltage-source', { voltage: 5 })
      .add('VS', 'dc-voltage-source', { voltage: 12 })
      .add('U1', 'l293d', {})
      .add('RL', 'resistor', { resistance: 100 })
      .connect('vcc1', ['VL.pos', 'U1.vcc1', 'U1.en12', 'U1.in1'])
      .connect('vcc2', ['VS.pos', 'U1.vcc2'])
      .connect('y1', ['U1.out1', 'RL.a'])
      .ground(['VL.neg', 'VS.neg', 'U1.gnd3', 'RL.b'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.snapshot?.components.U1?.state.ch1).toBe('high');
    expect(solution.v('y1')).toBeGreaterThan(10);
  });
});

describe('L293D tam köprü: yük akımı ve yön (TI SLRS008D §9.3.2)', () => {
  const bridge = (a1: number, a2: number, en = 5): Project =>
    new ProjectBuilder('l293d-bridge')
      .add('VL', 'dc-voltage-source', { voltage: 5 })
      .add('VS', 'dc-voltage-source', { voltage: 12 })
      .add('VEN', 'dc-voltage-source', { voltage: en })
      .add('VA1', 'dc-voltage-source', { voltage: a1 })
      .add('VA2', 'dc-voltage-source', { voltage: a2 })
      .add('U1', 'l293d', {})
      .add('RL', 'resistor', { resistance: 20 })
      .connect('vcc1', ['VL.pos', 'U1.vcc1'])
      .connect('vcc2', ['VS.pos', 'U1.vcc2'])
      .connect('en', ['VEN.pos', 'U1.en12'])
      .connect('a1', ['VA1.pos', 'U1.in1'])
      .connect('a2', ['VA2.pos', 'U1.in2'])
      .connect('y1', ['U1.out1', 'RL.a'])
      .connect('y2', ['U1.out2', 'RL.b'])
      .ground(['VL.neg', 'VS.neg', 'VEN.neg', 'VA1.neg', 'VA2.neg', 'U1.gnd1'])
      .build();

  it('A1 = H, A2 = L: yük akımı (VCC2 − V0_H − V0_L)/(R_L + 2·R_ç) ve A girişleri değişince yön değişir', () => {
    // Model: V0 = V_doyma − R_ç·I_test (1,4 V ve 1,2 V, R_ç = 0,05 Ω, I_test = 0,6 A); 0,47 A’de dirsek yumuşatması
    // etkisi 5 mV·e^(−I·R/5 mV) mertebesindedir (10⁻⁶ altında).
    const v0h = 1.4 - 0.05 * 0.6;
    const v0l = 1.2 - 0.05 * 0.6;
    const expected = (12 - v0h - v0l) / (20 + 2 * 0.05);
    const forward = solveDc(bridge(5, 0));
    recordAccuracy(SUITE, 'L293D köprü akımı, 20 Ω yük, ileri', expected, forward.i('RL', 'a'), { relative: 1e-5, unit: 'A', source: 'Kapalı biçim: (VCC2 − V0_H − V0_L)/(R_L + 2·R_ç)' });
    const reverse = solveDc(bridge(0, 5));
    recordAccuracy(SUITE, 'L293D köprü akımı, 20 Ω yük, geri', -expected, reverse.i('RL', 'a'), { relative: 1e-5, unit: 'A', source: 'Simetri: yön değişir' });
  });

  it('A1 = A2: hızlı durdurma (iki çıkış aynı düzeyde, yük akımı yok); EN = L: serbest durma', () => {
    for (const [a1, a2, en] of [[5, 5, 5], [0, 0, 5], [5, 0, 0]] as const) {
      expect(Math.abs(solveDc(bridge(a1, a2, en)).i('RL', 'a'))).toBeLessThan(1e-6);
    }
  });

  it('endüktif yükte kapatılınca akım kenetleme diyotlarıyla söner; çıkış toprağın 1 diyot altına iner', () => {
    // 1Y yüksekten kapalıya geçer; bobin akımını alt kenetleme diyodu taşır.
    const project = new ProjectBuilder('l293d-inductive')
      .add('VL', 'dc-voltage-source', { voltage: 5 })
      .add('VS', 'dc-voltage-source', { voltage: 12 })
      .add('VEN', 'dc-voltage-source', { voltage: 5, waveform: 'pulse', low: 5, high: 0, delay: 2e-3, riseTime: 1e-7, fallTime: 1e-7, width: 1, period: 2 })
      .add('U1', 'l293d', {})
      .add('L1', 'inductor', { inductance: 10e-3 })
      .add('RL', 'resistor', { resistance: 20 })
      .connect('vcc1', ['VL.pos', 'U1.vcc1', 'U1.in1'])
      .connect('vcc2', ['VS.pos', 'U1.vcc2'])
      .connect('en', ['VEN.pos', 'U1.en12'])
      .connect('y1', ['U1.out1', 'L1.a'])
      .connect('m', ['L1.b', 'RL.a'])
      .ground(['VL.neg', 'VS.neg', 'VEN.neg', 'U1.gnd1', 'RL.b'])
      .build();
    const solution = solveTransient(project, { stopTime: 4e-3, maxStep: 2e-6 }, { probes: [{ kind: 'component-current', id: 'iL', componentId: 'L1', pinId: 'a' }, { kind: 'node-voltage', id: 'y1', nodeId: 'y1' }] });
    expect(solution.output.ok).toBe(true);
    const before = solution.at('y1', 1.9e-3);
    expect(before).toBeGreaterThan(10);
    // Kapandıktan hemen sonra: bobin akımı I0 ≈ (12 − 1,37 − …)/20; çıkış −V_T·ln(1 + I/I_s) civarında.
    let minimum = Number.POSITIVE_INFINITY;
    const time = solution.time;
    const y = solution.wave('y1');
    for (let k = 0; k < time.length; k++) if ((time[k] as number) > 2e-3 && (time[k] as number) < 2.2e-3) minimum = Math.min(minimum, y[k] as number);
    const current = solution.at('iL', 1.99e-3);
    const clampIs = 0.6 / Math.expm1(1.3 / VT);
    const expected = -VT * Math.log1p(current / clampIs);
    recordAccuracy(SUITE, 'L293D alt kenetleme, endüktif yük kapatılınca', expected, minimum, { relative: 0.02, unit: 'V', source: 'Diyot denklemi, veri sayfası noktası (0,6 A, 1,3 V) ile I_s' });
    // Akım L/R zaman sabitiyle söner: 1,5 ms sonra neredeyse sıfır.
    expect(Math.abs(solution.at('iL', 3.9e-3))).toBeLessThan(0.01 * current);
  });
});

/* ------------------------------------------------------------------ L298 */

describe('L298: doyma gerilimleri, algılama direnci ve besleme akımları (ST DS0218)', () => {
  const base = (b: ProjectBuilder, levels: { en?: number; in1?: number } = {}): ProjectBuilder =>
    b
      .add('VL', 'dc-voltage-source', { voltage: 5 })
      .add('VS', 'dc-voltage-source', { voltage: 24 })
      .add('VEN', 'dc-voltage-source', { voltage: levels.en ?? 5 })
      .add('VI1', 'dc-voltage-source', { voltage: levels.in1 ?? 5 })
      .add('U1', 'l298', {})
      .connect('vss', ['VL.pos', 'U1.vss'])
      .connect('vs', ['VS.pos', 'U1.vs'])
      .connect('ena', ['VEN.pos', 'U1.ena'])
      .connect('in1', ['VI1.pos', 'U1.in1'])
      .ground(['VL.neg', 'VS.neg', 'VEN.neg', 'VI1.neg', 'U1.gnd', 'U1.sensea']);

  for (const current of [1, 2]) {
    it(`kaynak doyması V_CEsat(H), I_L = ${current} A`, () => {
      const project = base(new ProjectBuilder('l298-source')).add('IL', 'dc-current-source', { current }).connect('o1', ['U1.out1', 'IL.neg']).ground(['IL.pos']).build();
      const solution = solveDc(project);
      const datasheet = current === 1 ? 1.35 : 2.0;
      recordAccuracy(SUITE, `L298 V_CEsat(H), I_L = ${current} A`, 24 - datasheet, solution.v('o1'), { relative: 1e-4, unit: 'V', source: `ST DS0218 Tablo 4: V_CEsat(H) = ${datasheet} V (tipik)` });
    });
    it(`batan doyması V_CEsat(L), I_L = ${current} A`, () => {
      const project = base(new ProjectBuilder('l298-sink'), { in1: 0 }).add('IL', 'dc-current-source', { current }).connect('o1', ['U1.out1', 'IL.pos']).connect('vs', ['IL.neg']).build();
      const solution = solveDc(project);
      const datasheet = current === 1 ? 1.2 : 1.7;
      recordAccuracy(SUITE, `L298 V_CEsat(L), I_L = ${current} A`, datasheet, solution.v('o1'), { relative: 1e-4, unit: 'V', source: `ST DS0218 Tablo 4: V_CEsat(L) = ${datasheet} V (tipik)` });
    });
  }

  it('tam köprü yük akımı algılama direncinden akar: V_sense = I·R_s', () => {
    const project = new ProjectBuilder('l298-bridge')
      .add('VL', 'dc-voltage-source', { voltage: 5 })
      .add('VS', 'dc-voltage-source', { voltage: 12 })
      .add('U1', 'l298', {})
      .add('RL', 'resistor', { resistance: 10 })
      .add('RS', 'resistor', { resistance: 0.5 })
      .connect('vss', ['VL.pos', 'U1.vss', 'U1.ena', 'U1.in1'])
      .connect('vs', ['VS.pos', 'U1.vs'])
      .connect('o1', ['U1.out1', 'RL.a'])
      .connect('o2', ['U1.out2', 'RL.b'])
      .connect('sense', ['U1.sensea', 'RS.a'])
      .ground(['VL.neg', 'VS.neg', 'U1.gnd', 'U1.in2', 'RS.b'])
      .build();
    const solution = solveDc(project);
    // V_CEsat(H) = 0,70 + 0,65·I ve V_CEsat(L) = 0,70 + 0,50·I (1 A ve 2 A tipik değerlerinden geçen doğrular).
    const expected = (12 - 0.7 - 0.7) / (10 + 0.65 + 0.5 + 0.5);
    recordAccuracy(SUITE, 'L298 köprü akımı (10 Ω yük, 0,5 Ω algılama)', expected, solution.i('RL', 'a'), { relative: 1e-5, unit: 'A', source: 'Kapalı biçim, ST DS0218 Tablo 4 doğruları' });
    recordAccuracy(SUITE, 'L298 algılama gerilimi', expected * 0.5, solution.v('sense'), { relative: 1e-5, unit: 'V', source: 'V_sense = I·R_s' });
  });

  it('durgun besleme akımları: V_en = H ve V_i = L / H, V_en = L', () => {
    const quad = (en: number, input: number): Project =>
      new ProjectBuilder('l298-icc')
        .add('VL', 'dc-voltage-source', { voltage: 5 })
        .add('VS', 'dc-voltage-source', { voltage: 42 })
        .add('VEN', 'dc-voltage-source', { voltage: en })
        .add('VI', 'dc-voltage-source', { voltage: input })
        .add('U1', 'l298', {})
        .add('R1', 'resistor', { resistance: 1e9 })
        .add('R2', 'resistor', { resistance: 1e9 })
        .add('R3', 'resistor', { resistance: 1e9 })
        .add('R4', 'resistor', { resistance: 1e9 })
        .connect('vss', ['VL.pos', 'U1.vss'])
        .connect('vs', ['VS.pos', 'U1.vs'])
        .connect('en', ['VEN.pos', 'U1.ena', 'U1.enb'])
        .connect('in', ['VI.pos', 'U1.in1', 'U1.in2', 'U1.in3', 'U1.in4'])
        .connect('o1', ['U1.out1', 'R1.a'])
        .connect('o2', ['U1.out2', 'R2.a'])
        .connect('o3', ['U1.out3', 'R3.a'])
        .connect('o4', ['U1.out4', 'R4.a'])
        .ground(['VL.neg', 'VS.neg', 'VEN.neg', 'VI.neg', 'U1.gnd', 'U1.sensea', 'U1.senseb', 'R1.b', 'R2.b', 'R3.b', 'R4.b'])
        .build();
    const cases: [string, number, number, number, number][] = [
      ['V_en = H, V_i = L', 5, 0, 13e-3, 24e-3],
      ['V_en = H, V_i = H', 5, 5, 50e-3, 7e-3],
      ['V_en = L (en büyük değer)', 0, 0, 4e-3, 6e-3],
    ];
    for (const [name, en, input, is, iss] of cases) {
      const solution = solveDc(quad(en, input));
      recordAccuracy(SUITE, `L298 I_S, ${name}`, is, -solution.i('VS', 'pos'), { relative: 1e-3, unit: 'A', source: 'ST DS0218 Tablo 4' });
      recordAccuracy(SUITE, `L298 I_SS, ${name}`, iss, -solution.i('VL', 'pos'), { relative: 1e-3, unit: 'A', source: 'ST DS0218 Tablo 4' });
    }
  });

  it('2 A’i aşan çıkış akımı uyarı verir (DC çalışma, ST DS0218 Tablo 1)', () => {
    const project = base(new ProjectBuilder('l298-over')).add('RL', 'resistor', { resistance: 5 }).connect('o1', ['U1.out1', 'RL.a']).ground(['RL.b']).build();
    const solution = solveDc(project);
    expect(codes(solution.diagnostics)).toContain('ELEC_OVERCURRENT');
  });
});
