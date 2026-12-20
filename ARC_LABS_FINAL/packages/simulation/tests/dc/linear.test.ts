/**
 * Doğrusal DC devreler: bağımsız (elle türetilmiş) analitik referanslarla karşılaştırma.
 * Referans değerler test içinde kapalı biçimli formüllerle hesaplanır; simülatörün
 * kendi çıktısı hiçbir yerde beklenen değer olarak kullanılmaz.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import { codes, kclResidual, recordAccuracy, solveDc } from '../helpers/harness.ts';
import type { DcSolution } from '../helpers/harness.ts';

const SUITE = 'dc-linear';

/** Tüm bileşen güçlerinin toplamı (enerji korunumu: sıfır olmalı). */
function powerSum(solution: DcSolution): { sum: number; scale: number } {
  let sum = 0;
  let scale = 0;
  for (const component of Object.values(solution.output.snapshot?.components ?? {})) {
    sum += component.power;
    scale += Math.abs(component.power);
  }
  return { sum, scale };
}

function expectConservation(solution: DcSolution, label: string): void {
  recordAccuracy(SUITE, `${label}: KCL artığı (en büyük |ΣI|)`, 0, kclResidual(solution), {
    absolute: 1e-12,
    unit: 'A',
    source: 'Kirchhoff akım yasası',
  });
  const { sum, scale } = powerSum(solution);
  recordAccuracy(SUITE, `${label}: güç dengesi ΣP`, 0, sum, {
    absolute: Math.max(1e-12, scale * 1e-12),
    unit: 'W',
    source: 'enerji korunumu',
  });
}

describe('tek dirençli devre', () => {
  it('Ohm yasası: 5 V / 1 kΩ', () => {
    const project = new ProjectBuilder('single-resistor')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 1000 })
      .connect('vcc', ['V1.pos', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    expect(solution.output.convergence.method).toBe('linear');
    recordAccuracy(SUITE, 'tek direnç: düğüm gerilimi', 5, solution.v('vcc'), { relative: 1e-12, unit: 'V', source: 'V = Vs' });
    recordAccuracy(SUITE, 'tek direnç: akım', 5e-3, solution.i('R1', 'a'), { relative: 1e-12, unit: 'A', source: 'I = V/R' });
    recordAccuracy(SUITE, 'tek direnç: güç', 25e-3, solution.p('R1'), { relative: 1e-12, unit: 'W', source: 'P = V²/R' });
    recordAccuracy(SUITE, 'tek direnç: kaynak gücü', -25e-3, solution.p('V1'), { relative: 1e-12, unit: 'W', source: 'P = −V·I' });
    const source = solution.output.snapshot?.sources[0];
    expect(source?.componentId).toBe('V1');
    recordAccuracy(SUITE, 'tek direnç: kaynak akımı', 5e-3, source?.current ?? Number.NaN, { relative: 1e-12, unit: 'A', source: 'I = V/R' });
    recordAccuracy(SUITE, 'tek direnç: eşdeğer direnç', 1000, source?.equivalentResistance ?? Number.NaN, {
      relative: 1e-12,
      unit: 'Ω',
      source: 'Req = R',
    });
    expectConservation(solution, 'tek direnç');
    expect(solution.diagnostics.hasErrors()).toBe(false);
  });

  it('mühendislik gösterimli parametreleri kabul eder ("4.7k")', () => {
    const project = new ProjectBuilder('eng-notation')
      .add('V1', 'battery', { voltage: '9V' })
      .add('R1', 'resistor', { resistance: '4.7k' })
      .connect('n1', ['V1.pos', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const solution = solveDc(project);
    recordAccuracy(SUITE, 'mühendislik gösterimi: akım', 9 / 4700, solution.i('R1', 'a'), { relative: 1e-12, unit: 'A', source: '9/4700' });
  });
});

describe('seri ve paralel devreler', () => {
  it('seri dirençler: 12 V, 1k + 2k + 3k', () => {
    const project = new ProjectBuilder('series')
      .add('V1', 'dc-voltage-source', { voltage: 12 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 2000 })
      .add('R3', 'resistor', { resistance: 3000 })
      .connect('n1', ['V1.pos', 'R1.a'])
      .connect('n2', ['R1.b', 'R2.a'])
      .connect('n3', ['R2.b', 'R3.a'])
      .ground(['V1.neg', 'R3.b'])
      .build();
    const solution = solveDc(project);
    const current = 12 / 6000;
    recordAccuracy(SUITE, 'seri: akım', current, solution.i('R2', 'a'), { relative: 1e-12, unit: 'A', source: 'V/(R1+R2+R3)' });
    recordAccuracy(SUITE, 'seri: V(n2)', 12 - current * 1000, solution.v('n2'), { relative: 1e-12, unit: 'V', source: 'Vs − I·R1' });
    recordAccuracy(SUITE, 'seri: V(n3)', current * 3000, solution.v('n3'), { relative: 1e-12, unit: 'V', source: 'I·R3' });
    recordAccuracy(SUITE, 'seri: eşdeğer direnç', 6000, solution.output.snapshot?.sources[0]?.equivalentResistance ?? Number.NaN, {
      relative: 1e-12,
      unit: 'Ω',
      source: 'R1+R2+R3',
    });
    // KVL: gerilim düşümlerinin toplamı kaynak gerilimine eşit.
    const drops =
      (solution.v('n1') - solution.v('n2')) + (solution.v('n2') - solution.v('n3')) + (solution.v('n3') - 0);
    recordAccuracy(SUITE, 'seri: KVL (düşümlerin toplamı)', 12, drops, { relative: 1e-12, unit: 'V', source: 'Kirchhoff gerilim yasası' });
    expectConservation(solution, 'seri');
  });

  it('paralel dirençler: 10 V, 100 ∥ 220 ∥ 470 Ω', () => {
    const project = new ProjectBuilder('parallel')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('R2', 'resistor', { resistance: 220 })
      .add('R3', 'resistor', { resistance: 470 })
      .connect('n1', ['V1.pos', 'R1.a', 'R2.a', 'R3.a'])
      .ground(['V1.neg', 'R1.b', 'R2.b', 'R3.b'])
      .build();
    const solution = solveDc(project);
    const equivalent = 1 / (1 / 100 + 1 / 220 + 1 / 470);
    recordAccuracy(SUITE, 'paralel: eşdeğer direnç', equivalent, solution.output.snapshot?.sources[0]?.equivalentResistance ?? Number.NaN, {
      relative: 1e-12,
      unit: 'Ω',
      source: '1/(1/R1+1/R2+1/R3)',
    });
    recordAccuracy(SUITE, 'paralel: I(R2)', 10 / 220, solution.i('R2', 'a'), { relative: 1e-12, unit: 'A', source: 'V/R2' });
    recordAccuracy(SUITE, 'paralel: toplam akım', 10 / equivalent, solution.output.snapshot?.sources[0]?.current ?? Number.NaN, {
      relative: 1e-12,
      unit: 'A',
      source: 'V/Req',
    });
    recordAccuracy(SUITE, 'paralel: toplam güç', 100 / equivalent, solution.output.snapshot?.totalPowerDissipated ?? Number.NaN, {
      relative: 1e-12,
      unit: 'W',
      source: 'V²/Req',
    });
    expectConservation(solution, 'paralel');
  });

  it('gerilim bölücü: 9 V, 10k / 4.7k', () => {
    const project = new ProjectBuilder('divider')
      .add('V1', 'battery', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 10_000 })
      .add('R2', 'resistor', { resistance: 4700 })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('vout', ['R1.b', 'R2.a'])
      .ground(['V1.neg', 'R2.b'])
      .build();
    const solution = solveDc(project);
    recordAccuracy(SUITE, 'gerilim bölücü: Vout', (9 * 4700) / 14_700, solution.v('vout'), { relative: 1e-12, unit: 'V', source: 'Vs·R2/(R1+R2)' });
    expectConservation(solution, 'gerilim bölücü');
  });

  it('iç dirençli pil: 9 V, 1 Ω iç direnç, 8 Ω yük', () => {
    const project = new ProjectBuilder('battery-rs')
      .add('B1', 'battery', { voltage: 9, internalResistance: 1 })
      .add('R1', 'resistor', { resistance: 8 })
      .connect('n1', ['B1.pos', 'R1.a'])
      .ground(['B1.neg', 'R1.b'])
      .build();
    const solution = solveDc(project);
    recordAccuracy(SUITE, 'iç dirençli pil: uç gerilimi', 8, solution.v('n1'), { relative: 1e-12, unit: 'V', source: 'Vs·RL/(RL+Ri)' });
    recordAccuracy(SUITE, 'iç dirençli pil: akım', 1, solution.i('R1', 'a'), { relative: 1e-12, unit: 'A', source: 'Vs/(RL+Ri)' });
  });
});

describe('çok kaynaklı devreler', () => {
  it('iki gerilim kaynağı (düğüm analizi)', () => {
    // V1=10 V —R1(1k)— A —R3(3k)— toprak ; V2=5 V —R2(2k)— A
    const project = new ProjectBuilder('two-sources')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('V2', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 2000 })
      .add('R3', 'resistor', { resistance: 3000 })
      .connect('v1', ['V1.pos', 'R1.a'])
      .connect('v2', ['V2.pos', 'R2.a'])
      .connect('a', ['R1.b', 'R2.b', 'R3.a'])
      .ground(['V1.neg', 'V2.neg', 'R3.b'])
      .build();
    const solution = solveDc(project);
    const va = (10 / 1000 + 5 / 2000) / (1 / 1000 + 1 / 2000 + 1 / 3000);
    recordAccuracy(SUITE, 'iki kaynak: V(a)', va, solution.v('a'), { relative: 1e-12, unit: 'V', source: 'düğüm gerilimi yöntemi' });
    recordAccuracy(SUITE, 'iki kaynak: I(V1)', (10 - va) / 1000, solution.output.snapshot?.sources.find((s) => s.componentId === 'V1')?.current ?? Number.NaN, {
      relative: 1e-12,
      unit: 'A',
      source: '(V1−Va)/R1',
    });
    // V2 düğümden düşük potansiyelde: akım kaynağa doğru akar (negatif verilen akım).
    recordAccuracy(SUITE, 'iki kaynak: I(V2)', (5 - va) / 2000, solution.output.snapshot?.sources.find((s) => s.componentId === 'V2')?.current ?? Number.NaN, {
      relative: 1e-12,
      unit: 'A',
      source: '(V2−Va)/R2',
    });
    expectConservation(solution, 'iki kaynak');
  });

  it('akım kaynağı: 2 mA → 1k ∥ 3k', () => {
    const project = new ProjectBuilder('current-source')
      .add('I1', 'dc-current-source', { current: 2e-3 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 3000 })
      .connect('n1', ['I1.pos', 'R1.a', 'R2.a'])
      .ground(['I1.neg', 'R1.b', 'R2.b'])
      .build();
    const solution = solveDc(project);
    recordAccuracy(SUITE, 'akım kaynağı: V(n1)', 2e-3 * 750, solution.v('n1'), { relative: 1e-12, unit: 'V', source: 'I·(R1∥R2)' });
    recordAccuracy(SUITE, 'akım kaynağı: I(R1)', 1.5e-3, solution.i('R1', 'a'), { relative: 1e-12, unit: 'A', source: 'akım bölücü' });
    recordAccuracy(SUITE, 'akım kaynağı: verilen güç', 3e-3, -solution.p('I1'), { relative: 1e-12, unit: 'W', source: 'I²·(R1∥R2)' });
    expectConservation(solution, 'akım kaynağı');
  });

  it('gerilim + akım kaynağı (süperpozisyon)', () => {
    // V1=12 V —R1(4k)— A ; I1=3 mA A'ya enjekte ; A —R2(6k)— toprak
    const project = new ProjectBuilder('mixed-sources')
      .add('V1', 'dc-voltage-source', { voltage: 12 })
      .add('I1', 'dc-current-source', { current: 3e-3 })
      .add('R1', 'resistor', { resistance: 4000 })
      .add('R2', 'resistor', { resistance: 6000 })
      .connect('v1', ['V1.pos', 'R1.a'])
      .connect('a', ['R1.b', 'R2.a', 'I1.pos'])
      .ground(['V1.neg', 'R2.b', 'I1.neg'])
      .build();
    const solution = solveDc(project);
    const parallel = (4000 * 6000) / 10_000;
    const va = (12 * 6000) / 10_000 + 3e-3 * parallel;
    recordAccuracy(SUITE, 'süperpozisyon: V(a)', va, solution.v('a'), { relative: 1e-12, unit: 'V', source: 'süperpozisyon' });
    expectConservation(solution, 'süperpozisyon');
  });
});

describe('Wheatstone köprüsü', () => {
  function bridge(r4: number): DcSolution {
    const project = new ProjectBuilder('wheatstone')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 2000 })
      .add('R3', 'resistor', { resistance: 3000 })
      .add('R4', 'resistor', { resistance: r4 })
      .add('R5', 'resistor', { resistance: 5000 })
      .connect('top', ['V1.pos', 'R1.a', 'R3.a'])
      .connect('a', ['R1.b', 'R2.a', 'R5.a'])
      .connect('b', ['R3.b', 'R4.a', 'R5.b'])
      .ground(['V1.neg', 'R2.b', 'R4.b'])
      .build();
    return solveDc(project);
  }

  it('dengesiz köprü: Cramer kuralıyla elde edilen düğüm gerilimleri', () => {
    const r4 = 4000;
    const solution = bridge(r4);
    // KCL (a): (Va−10)/R1 + Va/R2 + (Va−Vb)/R5 = 0 ;  (b): (Vb−10)/R3 + Vb/R4 + (Vb−Va)/R5 = 0
    const g1 = 1 / 1000;
    const g2 = 1 / 2000;
    const g3 = 1 / 3000;
    const g4 = 1 / r4;
    const g5 = 1 / 5000;
    const a11 = g1 + g2 + g5;
    const a12 = -g5;
    const a21 = -g5;
    const a22 = g3 + g4 + g5;
    const b1 = 10 * g1;
    const b2 = 10 * g3;
    const determinant = a11 * a22 - a12 * a21;
    const va = (b1 * a22 - a12 * b2) / determinant;
    const vb = (a11 * b2 - a21 * b1) / determinant;
    recordAccuracy(SUITE, 'Wheatstone dengesiz: V(a)', va, solution.v('a'), { relative: 1e-12, unit: 'V', source: 'Cramer kuralı (2×2)' });
    recordAccuracy(SUITE, 'Wheatstone dengesiz: V(b)', vb, solution.v('b'), { relative: 1e-12, unit: 'V', source: 'Cramer kuralı (2×2)' });
    recordAccuracy(SUITE, 'Wheatstone dengesiz: köprü akımı', (va - vb) * g5, solution.i('R5', 'a'), {
      relative: 1e-11,
      unit: 'A',
      source: '(Va−Vb)/R5',
    });
    expectConservation(solution, 'Wheatstone dengesiz');
  });

  it('dengeli köprü: R1/R2 = R3/R4 iken köprü akımı sıfır', () => {
    const solution = bridge(6000);
    recordAccuracy(SUITE, 'Wheatstone dengeli: köprü akımı', 0, solution.i('R5', 'a'), { absolute: 1e-15, unit: 'A', source: 'denge koşulu' });
    recordAccuracy(SUITE, 'Wheatstone dengeli: V(a)', (10 * 2) / 3, solution.v('a'), { relative: 1e-12, unit: 'V', source: 'Vs·R2/(R1+R2)' });
  });
});

describe('bağımlı kaynaklar', () => {
  it('VCVS: kazanç 10 ile yükseltme', () => {
    const project = new ProjectBuilder('vcvs')
      .add('V1', 'dc-voltage-source', { voltage: 0.25 })
      .add('E1', 'vcvs', { gain: 10 })
      .add('RL', 'resistor', { resistance: 500 })
      .connect('in', ['V1.pos', 'E1.cpos'])
      .connect('out', ['E1.pos', 'RL.a'])
      .ground(['V1.neg', 'E1.cneg', 'E1.neg', 'RL.b'])
      .build();
    const solution = solveDc(project);
    recordAccuracy(SUITE, 'VCVS: çıkış gerilimi', 2.5, solution.v('out'), { relative: 1e-12, unit: 'V', source: 'kazanç·Vin' });
    recordAccuracy(SUITE, 'VCVS: yük akımı', 5e-3, solution.i('RL', 'a'), { relative: 1e-12, unit: 'A', source: 'Vout/RL' });
    expectConservation(solution, 'VCVS');
  });

  it('VCCS: gm = 2 mS', () => {
    // Akım "pos" ucundan kaynağın içinden "neg" ucuna akar: pos toprağa, neg yük üstüne bağlı → yüke akım basılır.
    const project = new ProjectBuilder('vccs')
      .add('V1', 'dc-voltage-source', { voltage: 1.5 })
      .add('G1', 'vccs', { transconductance: 2e-3 })
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('in', ['V1.pos', 'G1.cpos'])
      .connect('out', ['G1.neg', 'RL.a'])
      .ground(['V1.neg', 'G1.cneg', 'G1.pos', 'RL.b'])
      .build();
    const solution = solveDc(project);
    recordAccuracy(SUITE, 'VCCS: çıkış gerilimi', 3, solution.v('out'), { relative: 1e-12, unit: 'V', source: 'gm·Vin·RL' });
    expectConservation(solution, 'VCCS');
  });

  it('CCCS ve CCVS: kontrol akımı gerilim kaynağından', () => {
    // Vs=2 V —R1(1k)— Vsense(0 V) — toprak → kontrol akımı Vsense içinden.
    const project = new ProjectBuilder('cc-sources')
      .add('VS', 'dc-voltage-source', { voltage: 2 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('VSENSE', 'dc-voltage-source', { voltage: 0 })
      .add('F1', 'cccs', { gain: 5, controlSource: 'VSENSE' })
      .add('RF', 'resistor', { resistance: 100 })
      .add('H1', 'ccvs', { transresistance: 2500, controlSource: 'VSENSE' })
      .add('RH', 'resistor', { resistance: 1000 })
      .connect('vs', ['VS.pos', 'R1.a'])
      .connect('sense', ['R1.b', 'VSENSE.pos'])
      .connect('fout', ['F1.neg', 'RF.a'])
      .connect('hout', ['H1.pos', 'RH.a'])
      .ground(['VS.neg', 'VSENSE.neg', 'F1.pos', 'RF.b', 'H1.neg', 'RH.b'])
      .build();
    const solution = solveDc(project);
    // Kontrol akımı: VSENSE artı ucundan içeri akan akım = 2 mA.
    recordAccuracy(SUITE, 'CCCS: çıkış gerilimi', 5 * 2e-3 * 100, solution.v('fout'), { relative: 1e-12, unit: 'V', source: 'β·Ic·RF' });
    recordAccuracy(SUITE, 'CCVS: çıkış gerilimi', 2500 * 2e-3, solution.v('hout'), { relative: 1e-12, unit: 'V', source: 'r·Ic' });
    expectConservation(solution, 'CCCS/CCVS');
  });
});

describe('potansiyometre, anahtar ve 0 Ω direnç', () => {
  it.each([0, 0.25, 0.5, 0.8, 1])('potansiyometre bölücü, konum %s', (position) => {
    const project = new ProjectBuilder('pot')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('P1', 'potentiometer', { resistance: 10_000, position })
      .connect('top', ['V1.pos', 'P1.a'])
      .connect('wiper', ['P1.wiper'])
      .ground(['V1.neg', 'P1.b'])
      .build();
    const solution = solveDc(project);
    const upper = Math.max(1e-3, 10_000 * position);
    const lower = Math.max(1e-3, 10_000 * (1 - position));
    recordAccuracy(SUITE, `potansiyometre konum ${position}: V(kol)`, (5 * lower) / (upper + lower), solution.v('wiper'), {
      absolute: 1e-11,
      unit: 'V',
      source: 'Vs·Ralt/(Rüst+Ralt)',
    });
  });

  it('anahtar açık/kapalı ve basılı buton', () => {
    const build = (closed: boolean) =>
      new ProjectBuilder('switch')
        .add('V1', 'dc-voltage-source', { voltage: 5 })
        .add('S1', 'switch-spst', { closed })
        .add('R1', 'resistor', { resistance: 1000 })
        .connect('n1', ['V1.pos', 'S1.a'])
        .connect('n2', ['S1.b', 'R1.a'])
        .ground(['V1.neg', 'R1.b'])
        .build();
    const on = solveDc(build(true));
    const off = solveDc(build(false));
    recordAccuracy(SUITE, 'anahtar kapalı: akım', 5 / 1000.01, on.i('R1', 'a'), { relative: 1e-12, unit: 'A', source: 'V/(R+Ron)' });
    recordAccuracy(SUITE, 'anahtar açık: akım', 5 / (1000 + 1e9), off.i('R1', 'a'), { relative: 1e-9, unit: 'A', source: 'V/(R+Roff)' });
    expect(on.output.snapshot?.components.S1?.visual?.switchClosed).toBe(true);
    expect(off.output.snapshot?.components.S1?.visual?.switchClosed).toBe(false);

    // Örnek durum alanı (state) parametreyi ezer.
    const project = new ProjectBuilder('button')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('B1', 'push-button', {}, { pressed: true })
      .add('R1', 'resistor', { resistance: 1000 })
      .connect('n1', ['V1.pos', 'B1.a'])
      .connect('n2', ['B1.b', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const pressed = solveDc(project);
    expect(pressed.v('n2')).toBeGreaterThan(4.99);
  });

  it('SPDT anahtar iki konumda doğru yolu seçer', () => {
    const build = (position: string) =>
      new ProjectBuilder('spdt')
        .add('V1', 'dc-voltage-source', { voltage: 6 })
        .add('S1', 'switch-spdt', { position })
        .add('RA', 'resistor', { resistance: 1000 })
        .add('RB', 'resistor', { resistance: 2000 })
        .connect('n1', ['V1.pos', 'S1.common'])
        .connect('na', ['S1.a', 'RA.a'])
        .connect('nb', ['S1.b', 'RB.a'])
        .ground(['V1.neg', 'RA.b', 'RB.b'])
        .build();
    const a = solveDc(build('a'));
    const b = solveDc(build('b'));
    expect(a.i('RA', 'a')).toBeCloseTo(6e-3, 6);
    expect(a.i('RB', 'a')).toBeLessThan(1e-8);
    expect(b.i('RB', 'a')).toBeCloseTo(3e-3, 6);
    expect(b.i('RA', 'a')).toBeLessThan(1e-8);
  });

  it('0 Ω direnç ideal kısa devre olarak çözülür', () => {
    const project = new ProjectBuilder('zero-ohm')
      .add('V1', 'dc-voltage-source', { voltage: 3 })
      .add('R0', 'resistor', { resistance: 0 })
      .add('R1', 'resistor', { resistance: 150 })
      .connect('n1', ['V1.pos', 'R0.a'])
      .connect('n2', ['R0.b', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const solution = solveDc(project);
    recordAccuracy(SUITE, '0 Ω: V(n2)', 3, solution.v('n2'), { relative: 1e-12, unit: 'V', source: 'ideal kısa devre' });
    recordAccuracy(SUITE, '0 Ω: akım', 0.02, solution.i('R0', 'a'), { relative: 1e-12, unit: 'A', source: 'V/R1' });
  });
});

describe('daha büyük doğrusal ağlar ve çözücü tutarlılığı', () => {
  function r2rLadder(bits: number, code: number) {
    // R–2R merdiven DAC: Vout = Vref · kod / 2^bit (yüksüz).
    const builder = new ProjectBuilder('r2r').add('VREF', 'dc-voltage-source', { voltage: 5 });
    const groundPins: string[] = ['VREF.neg'];
    builder.connect('vref', ['VREF.pos']);
    // Düğümler n0 (LSB) … n(bits−1) (MSB = çıkış)
    for (let bit = 0; bit < bits; bit++) {
      const leg = `RL${bit}`;
      builder.add(leg, 'resistor', { resistance: 20_000 });
      builder.connect(`n${bit}`, [`${leg}.a`]);
      if ((code >> bit) & 1) builder.connect('vref', [`${leg}.b`]);
      else groundPins.push(`${leg}.b`);
      if (bit > 0) {
        const series = `RS${bit}`;
        builder.add(series, 'resistor', { resistance: 10_000 });
        builder.connect(`n${bit - 1}`, [`${series}.a`]);
        builder.connect(`n${bit}`, [`${series}.b`]);
      }
    }
    builder.add('RT', 'resistor', { resistance: 20_000 });
    builder.connect('n0', ['RT.a']);
    groundPins.push('RT.b');
    builder.ground(groundPins);
    return builder.build();
  }

  it.each([1, 85, 128, 255])('8 bit R–2R merdiven, kod %s', (code) => {
    const solution = solveDc(r2rLadder(8, code));
    recordAccuracy(SUITE, `R–2R kod ${code}: Vout`, (5 * code) / 256, solution.v('n7'), {
      relative: 1e-11,
      unit: 'V',
      source: 'Vref·kod/2^N',
    });
  });

  it('yoğun ve seyrek çözücüler aynı sonucu verir (60 düğümlü direnç ızgarası)', () => {
    const builder = new ProjectBuilder('grid').add('V1', 'dc-voltage-source', { voltage: 10 });
    const size = 8;
    const node = (r: number, c: number): string => `g${r}_${c}`;
    let index = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (c + 1 < size) {
          const id = `RH${index++}`;
          builder.add(id, 'resistor', { resistance: 100 + 7 * ((r * 13 + c * 5) % 11) });
          builder.connect(node(r, c), [`${id}.a`]);
          builder.connect(node(r, c + 1), [`${id}.b`]);
        }
        if (r + 1 < size) {
          const id = `RV${index++}`;
          builder.add(id, 'resistor', { resistance: 150 + 3 * ((r * 7 + c * 11) % 13) });
          builder.connect(node(r, c), [`${id}.a`]);
          builder.connect(node(r + 1, c), [`${id}.b`]);
        }
      }
    }
    builder.connect(node(0, 0), ['V1.pos']);
    builder.add('GND', 'ground');
    builder.connect(node(size - 1, size - 1), ['V1.neg', 'GND.gnd']);
    const project = builder.build();
    const dense = solveDc(project, { numerical: { solver: 'dense' } });
    const sparse = solveDc(project, { numerical: { solver: 'sparse' } });
    expect(dense.output.convergence.solver).toBe('dense');
    expect(sparse.output.convergence.solver).toBe('sparse');
    let worst = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (r === size - 1 && c === size - 1) continue;
        worst = Math.max(worst, Math.abs(dense.v(node(r, c)) - sparse.v(node(r, c))));
      }
    }
    recordAccuracy(SUITE, 'ızgara: yoğun − seyrek en büyük fark', 0, worst, { absolute: 1e-11, unit: 'V', source: 'iki bağımsız LU uygulaması' });
    recordAccuracy(SUITE, 'ızgara (seyrek): KCL artığı', 0, kclResidual(sparse), { absolute: 1e-12, unit: 'A', source: 'Kirchhoff akım yasası' });
    // Karşılıklılık / simetri denetimi yerine enerji korunumu:
    const { sum, scale } = powerSum(sparse);
    expect(Math.abs(sum)).toBeLessThan(scale * 1e-12);
  });

  it('toprak yoksa uyarı verir ve referans seçerek çözer', () => {
    const project = new ProjectBuilder('no-ground')
      .add('V1', 'battery', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 900 })
      .connect('p', ['V1.pos', 'R1.a'])
      .connect('m', ['V1.neg', 'R1.b'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    expect(codes(solution.diagnostics)).toContain('CONN_NO_GROUND');
    expect(solution.diagnostics.list().find((d) => d.code === 'CONN_NO_GROUND')?.message).toBe(
      'Devrede toprak bağlantısı bulunamadı.',
    );
    // Referans pilin eksi ucudur; gerilim farkı ve akım referanstan bağımsızdır.
    expect(solution.v('p') - solution.v('m')).toBeCloseTo(9, 12);
    expect(solution.i('R1', 'a')).toBeCloseTo(0.01, 14);
  });
});
