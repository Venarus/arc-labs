/**
 * Doğrusal olmayan DC devreler: diyot, LED, zener, BJT ve MOSFET.
 * Referanslar: Shockley denkleminin Lambert W çözümü, Ebers–Moll özdeşlikleri,
 * Shichman–Hodges bölge denklemlerinin kapalı biçimli çözümleri.
 *
 * Kesin analitik karşılaştırmalarda gmin = 0 kullanılır (gmin, eklemlere paralel
 * 1 pS'lik sayısal yardımcı iletkenliktir ve analitik modelde yer almaz).
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import type { ParameterMap } from '../../src/shared/types.ts';
import { codes, kclResidual, recordAccuracy, solveDc } from '../helpers/harness.ts';
import {
  bisect,
  saturationCurrentAtTemperature,
  solveDiodeResistor,
  solveExponentialLoad,
  vtAt,
} from '../helpers/reference.ts';

const SUITE = 'dc-nonlinear';
const EXACT = { numerical: { gmin: 0 } };
const VT25 = vtAt(25);

function diodeCircuit(vs: number, r: number, diode: ParameterMap, definitionId = 'diode') {
  return new ProjectBuilder('diode-resistor')
    .add('V1', 'dc-voltage-source', { voltage: vs })
    .add('R1', 'resistor', { resistance: r })
    .add('D1', definitionId, diode)
    .connect('vin', ['V1.pos', 'R1.a'])
    .connect('d', ['R1.b', 'D1.anode'])
    .ground(['V1.neg', 'D1.cathode'])
    .build();
}

describe('diyot', () => {
  it.each([
    [5, 1000, 1e-14, 1],
    [0.4, 100, 1e-14, 1],
    [12, 470, 3.5e-9, 1.85],
    [100, 10, 1e-12, 1.5],
    [0.05, 1e6, 1e-9, 2],
  ])('Vs=%s V, R=%s Ω, Is=%s A, n=%s: Lambert W çözümüyle uyuşur', (vs, r, is, n) => {
    const solution = solveDc(diodeCircuit(vs, r, { is, n }), EXACT);
    expect(solution.output.ok).toBe(true);
    const reference = solveDiodeResistor(vs, r, is, n, VT25);
    const label = `diyot Vs=${vs} R=${r} Is=${is} n=${n}`;
    recordAccuracy(SUITE, `${label}: Vd`, reference.diodeVoltage, solution.v('d'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Shockley + Lambert W',
    });
    recordAccuracy(SUITE, `${label}: I`, reference.current, solution.i('D1', 'anode'), {
      relative: 1e-8,
      unit: 'A',
      source: 'Shockley + Lambert W',
    });
    recordAccuracy(SUITE, `${label}: KCL artığı`, 0, kclResidual(solution), {
      absolute: Math.max(1e-12, reference.current * 1e-9),
      unit: 'A',
      source: 'Kirchhoff akım yasası',
    });
  });

  it('ters kutuplamada akım −Is doyma değerine gider', () => {
    const project = new ProjectBuilder('reverse')
      .add('V1', 'dc-voltage-source', { voltage: -5 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('D1', 'diode', { is: 2e-9, n: 1 })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('d', ['R1.b', 'D1.anode'])
      .ground(['V1.neg', 'D1.cathode'])
      .build();
    const solution = solveDc(project, EXACT);
    recordAccuracy(SUITE, 'ters diyot: akım', -2e-9, solution.i('D1', 'anode'), {
      relative: 1e-9,
      unit: 'A',
      source: 'I = −Is (V ≪ −Vt)',
    });
    expect(solution.output.snapshot?.components.D1?.state.reverseBiased).toBe(true);
  });

  it('seri dirençli (RS) diyot: toplam direnç R + RS ile aynı çözüm', () => {
    const solution = solveDc(diodeCircuit(5, 100, { is: 1e-14, n: 1, rs: 5 }), EXACT);
    const reference = solveDiodeResistor(5, 105, 1e-14, 1, VT25);
    recordAccuracy(SUITE, 'RS diyot: akım', reference.current, solution.i('D1', 'anode'), {
      relative: 1e-8,
      unit: 'A',
      source: 'Lambert W (R + RS)',
    });
    // Uç gerilimi = eklem gerilimi + I·RS
    recordAccuracy(SUITE, 'RS diyot: uç gerilimi', reference.diodeVoltage + reference.current * 5, solution.v('d'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Vj + I·RS',
    });
  });

  it('varsayılan gmin ile sonuç analitik çözümden en fazla gmin·V/I kadar sapar', () => {
    const solution = solveDc(diodeCircuit(5, 1000, { is: 1e-14, n: 1 }));
    const reference = solveDiodeResistor(5, 1000, 1e-14, 1, VT25);
    recordAccuracy(SUITE, 'diyot (gmin = 1 pS): Vd', reference.diodeVoltage, solution.v('d'), {
      relative: 1e-8,
      unit: 'V',
      source: 'Shockley + Lambert W',
    });
  });

  it('sıcaklık: ileri gerilim sıcaklıkla azalır (Is(T) ölçeklemesi)', () => {
    const is = 1e-14;
    const current = 1e-3;
    for (const temperatureC of [-20, 25, 85]) {
      const project = new ProjectBuilder('diode-temp')
        .add('I1', 'dc-current-source', { current })
        .add('D1', 'diode', { is, n: 1 })
        .connect('d', ['I1.pos', 'D1.anode'])
        .ground(['I1.neg', 'D1.cathode'])
        .build();
      const solution = solveDc(project, { numerical: { gmin: 0, temperatureC } });
      const isT = saturationCurrentAtTemperature(is, 1, temperatureC, 25);
      const expected = vtAt(temperatureC) * Math.log(current / isT + 1);
      recordAccuracy(SUITE, `diyot Vf @ ${temperatureC} °C, 1 mA`, expected, solution.v('d'), {
        relative: 1e-9,
        unit: 'V',
        source: 'Vf = Vt(T)·ln(I/Is(T) + 1)',
      });
    }
    // Yaklaşık −2 mV/°C eğim (silisyum için bilinen davranış)
    const slope = (() => {
      const at = (t: number) =>
        vtAt(t) * Math.log(current / saturationCurrentAtTemperature(is, 1, t, 25) + 1);
      return (at(35) - at(25)) / 10;
    })();
    expect(slope).toBeLessThan(-1.5e-3);
    expect(slope).toBeGreaterThan(-2.5e-3);
  });

  it('ön ayarlı parçalar (1N4148, 1N4007, 1N5819) tanım kimliğinden seçilir', () => {
    const cases: [string, number, number, number, number][] = [
      // tanım, Is, n, rs, test akımı
      ['1n4148', 3.5e-9, 1.85, 0.6, 10e-3],
      ['1n4007', 3.05e-8, 1.9, 0.085, 1],
      ['1n5819', 1.48e-6, 1.05, 0.09, 1],
    ];
    for (const [definitionId, is, n, rs, current] of cases) {
      const project = new ProjectBuilder('preset')
        .add('I1', 'dc-current-source', { current })
        .add('D1', definitionId)
        .connect('d', ['I1.pos', 'D1.anode'])
        .ground(['I1.neg', 'D1.cathode'])
        .build();
      const solution = solveDc(project, EXACT);
      const expected = n * VT25 * Math.log(current / is + 1) + current * rs;
      recordAccuracy(SUITE, `${definitionId} Vf @ ${current} A`, expected, solution.v('d'), {
        relative: 1e-9,
        unit: 'V',
        source: 'n·Vt·ln(I/Is + 1) + I·RS (ön ayar parametreleriyle)',
      });
    }
  });
});

describe('LED', () => {
  it.each([
    ['red', 2.0],
    ['green', 2.2],
    ['blue', 3.2],
    ['white', 3.2],
    ['infrared', 1.25],
  ])('%s LED anma akımında (20 mA) tipik ileri gerilimi verir', (color, forwardVoltage) => {
    const project = new ProjectBuilder('led-nominal')
      .add('I1', 'dc-current-source', { current: 0.02 })
      .add('LED1', 'led', { color })
      .connect('a', ['I1.pos', 'LED1.anode'])
      .ground(['I1.neg', 'LED1.cathode'])
      .build();
    const solution = solveDc(project, EXACT);
    recordAccuracy(SUITE, `LED ${color}: Vf @ 20 mA`, forwardVoltage, solution.v('a'), {
      relative: 1e-9,
      unit: 'V',
      source: 'anma noktası tanımı (Vf, If)',
    });
    const visual = solution.output.snapshot?.components.LED1?.visual;
    recordAccuracy(SUITE, `LED ${color}: normalize parlaklık @ 20 mA`, 1, visual?.ledIntensity ?? Number.NaN, {
      absolute: 1e-9,
      source: 'I/I_anma',
    });
  });

  it('LED + seri direnç: 5 V, 220 Ω, kırmızı (Lambert W)', () => {
    const project = new ProjectBuilder('led-resistor')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 220 })
      .add('LED1', 'led', { color: 'red' })
      .connect('vcc', ['V1.pos', 'R1.a'])
      .connect('a', ['R1.b', 'LED1.anode'])
      .ground(['V1.neg', 'LED1.cathode'])
      .build();
    const solution = solveDc(project, EXACT);
    // Kırmızı LED: Vf = 2.0 V @ 20 mA, n = 2, rs = 8 Ω → Is = If / (exp((Vf − If·rs)/(n·Vt)) − 1)
    const n = 2;
    const rs = 8;
    const is = 0.02 / Math.expm1((2.0 - 0.02 * rs) / (n * VT25));
    const reference = solveDiodeResistor(5, 220 + rs, is, n, VT25);
    recordAccuracy(SUITE, 'LED+R: akım', reference.current, solution.i('LED1', 'anode'), {
      relative: 1e-8,
      unit: 'A',
      source: 'Lambert W (R + rs)',
    });
    recordAccuracy(SUITE, 'LED+R: LED gerilimi', reference.diodeVoltage + reference.current * rs, solution.v('a'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Vj + I·rs',
    });
    const intensity = solution.output.snapshot?.components.LED1?.visual?.ledIntensity ?? Number.NaN;
    recordAccuracy(SUITE, 'LED+R: normalize parlaklık', reference.current / 0.02, intensity, {
      relative: 1e-8,
      source: 'I/I_anma',
    });
    expect(solution.output.snapshot?.components.LED1?.state.lit).toBe(true);
  });

  it('ters bağlı LED yanmaz; ters gerilim sınırı verilmişse uyarı üretir', () => {
    const project = new ProjectBuilder('led-reverse')
      .add('V1', 'dc-voltage-source', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 330 })
      .add('LED1', 'led', { color: 'green', maxReverseVoltage: 5 })
      .connect('vcc', ['V1.pos', 'R1.a'])
      .connect('k', ['R1.b', 'LED1.cathode'])
      .ground(['V1.neg', 'LED1.anode'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.snapshot?.components.LED1?.visual?.ledIntensity).toBe(0);
    expect(solution.output.snapshot?.components.LED1?.state.lit).toBe(false);
    expect(codes(solution.diagnostics)).toContain('ELEC_REVERSE_POLARITY');
  });

  it('akım sınırı verilmişse aşımda "Bileşenin modellenen akım sınırı aşıldı" tanılaması üretir', () => {
    const project = new ProjectBuilder('led-overcurrent')
      .add('V1', 'dc-voltage-source', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 47 })
      .add('LED1', 'led', { color: 'red', maxCurrent: 0.03 })
      .connect('vcc', ['V1.pos', 'R1.a'])
      .connect('a', ['R1.b', 'LED1.anode'])
      .ground(['V1.neg', 'LED1.cathode'])
      .build();
    const solution = solveDc(project);
    const diagnostic = solution.diagnostics.list().find((entry) => entry.code === 'ELEC_OVERCURRENT');
    expect(diagnostic).toBeDefined();
    expect(diagnostic?.message.startsWith('Bileşenin modellenen akım sınırı aşıldı')).toBe(true);
    expect(diagnostic?.componentIds).toEqual(['LED1']);
    expect(diagnostic?.kind).toBe('electrical-warning');
    // Sınır verilmemişse motor sınır uydurmaz:
    const unrated = new ProjectBuilder('led-unrated')
      .add('V1', 'dc-voltage-source', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 47 })
      .add('LED1', 'led', { color: 'red' })
      .connect('vcc', ['V1.pos', 'R1.a'])
      .connect('a', ['R1.b', 'LED1.anode'])
      .ground(['V1.neg', 'LED1.cathode'])
      .build();
    expect(codes(solveDc(unrated).diagnostics)).not.toContain('ELEC_OVERCURRENT');
  });

  it('RGB LED: ortak katot ve ortak anot kanal akımları', () => {
    const build = (commonType: string) => {
      const builder = new ProjectBuilder(`rgb-${commonType}`)
        .add('V1', 'dc-voltage-source', { voltage: 5 })
        .add('RGB', 'rgb-led', { commonType })
        .add('RR', 'resistor', { resistance: 150 })
        .add('RG', 'resistor', { resistance: 100 })
        .add('RB', 'resistor', { resistance: 100 });
      if (commonType === 'cathode') {
        builder
          .connect('vcc', ['V1.pos', 'RR.a', 'RG.a'])
          .connect('r', ['RR.b', 'RGB.red'])
          .connect('g', ['RG.b', 'RGB.green'])
          .connect('b', ['RB.b', 'RGB.blue'])
          .ground(['V1.neg', 'RGB.common', 'RB.a']);
      } else {
        builder
          .connect('vcc', ['V1.pos', 'RGB.common', 'RB.a'])
          .connect('r', ['RR.b', 'RGB.red'])
          .connect('g', ['RG.b', 'RGB.green'])
          .connect('b', ['RB.b', 'RGB.blue'])
          .ground(['V1.neg', 'RR.a', 'RG.a']);
      }
      return builder.build();
    };
    for (const commonType of ['cathode', 'anode']) {
      const solution = solveDc(build(commonType), EXACT);
      // Kırmızı kanal: Vf = 2.0 V @ 20 mA, n = 2, rs = 8 Ω ; yeşil: Vf = 3.1, n = 2.5, rs = 12 Ω
      const red = solveDiodeResistor(5, 150 + 8, 0.02 / Math.expm1((2.0 - 0.16) / (2 * VT25)), 2, VT25);
      const green = solveDiodeResistor(5, 100 + 12, 0.02 / Math.expm1((3.1 - 0.24) / (2.5 * VT25)), 2.5, VT25);
      const visual = solution.output.snapshot?.components.RGB?.visual;
      recordAccuracy(SUITE, `RGB ${commonType}: kırmızı parlaklık`, red.current / 0.02, visual?.rgb?.r ?? Number.NaN, {
        relative: 1e-7,
        source: 'Lambert W / I_anma',
      });
      recordAccuracy(SUITE, `RGB ${commonType}: yeşil parlaklık`, green.current / 0.02, visual?.rgb?.g ?? Number.NaN, {
        relative: 1e-7,
        source: 'Lambert W / I_anma',
      });
      // Mavi kanal her iki uca da aynı potansiyelden bağlı: akım yok.
      expect(visual?.rgb?.b ?? Number.NaN).toBeLessThan(1e-9);
    }
  });
});

describe('zener diyot', () => {
  it('test akımında ters gerilim = Vz', () => {
    for (const [vz, izt] of [
      [5.1, 5e-3],
      [3.3, 5e-3],
      [12, 20e-3],
    ] as const) {
      const project = new ProjectBuilder('zener-test')
        .add('I1', 'dc-current-source', { current: izt })
        .add('Z1', 'diode-zener', { zenerVoltage: vz, testCurrent: izt })
        .connect('k', ['I1.pos', 'Z1.cathode'])
        .ground(['I1.neg', 'Z1.anode'])
        .build();
      const solution = solveDc(project, EXACT);
      recordAccuracy(SUITE, `zener ${vz} V: V @ Izt`, vz, solution.v('k'), {
        relative: 1e-9,
        unit: 'V',
        source: 'kırılma tanımı I(−Vz) = −Izt',
      });
    }
  });

  it('zener regülatör: 12 V, 470 Ω, 5.1 V zener, 1 kΩ yük (Lambert W)', () => {
    const project = new ProjectBuilder('zener-regulator')
      .add('V1', 'dc-voltage-source', { voltage: 12 })
      .add('R1', 'resistor', { resistance: 470 })
      .add('Z1', 'diode-zener', { zenerVoltage: 5.1, testCurrent: 5e-3 })
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('vin', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'Z1.cathode', 'RL.a'])
      .ground(['V1.neg', 'Z1.anode', 'RL.b'])
      .build();
    const solution = solveDc(project, EXACT);
    // Thevenin: Vth = 12·1000/1470, Rth = 470∥1000 ; kırılma: Iz = Izt·exp((Vr − Vz)/Vt)
    const vth = (12 * 1000) / 1470;
    const rth = (470 * 1000) / 1470;
    const reference = solveExponentialLoad(vth, rth, 5e-3, 5.1, VT25);
    recordAccuracy(SUITE, 'zener regülatör: Vout', reference.diodeVoltage, solution.v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Lambert W (Thevenin eşdeğeri)',
    });
    recordAccuracy(SUITE, 'zener regülatör: zener akımı', reference.current, -solution.i('Z1', 'anode'), {
      relative: 1e-8,
      unit: 'A',
      source: 'Lambert W (Thevenin eşdeğeri)',
    });
    expect(solution.output.snapshot?.components.Z1?.state.regulating).toBe(true);
  });

  it('dinamik empedans: dV/dI = Zzt (test akımında)', () => {
    const zzt = 7;
    const izt = 49e-3;
    const measure = (current: number): number => {
      const project = new ProjectBuilder('zener-impedance')
        .add('I1', 'dc-current-source', { current })
        .add('Z1', 'diode-zener', { zenerVoltage: 5.1, testCurrent: izt, dynamicImpedance: zzt })
        .connect('k', ['I1.pos', 'Z1.cathode'])
        .ground(['I1.neg', 'Z1.anode'])
        .build();
      return solveDc(project, EXACT).v('k');
    };
    const delta = izt * 1e-3;
    const slope = (measure(izt + delta) - measure(izt - delta)) / (2 * delta);
    recordAccuracy(SUITE, 'zener dinamik empedans', zzt, slope, { relative: 1e-5, unit: 'Ω', source: 'Nbv·Vt/Izt' });
  });

  it('ileri yönde normal diyot gibi iletir', () => {
    const project = new ProjectBuilder('zener-forward')
      .add('I1', 'dc-current-source', { current: 1e-3 })
      .add('Z1', 'diode-zener', { zenerVoltage: 5.1 })
      .connect('a', ['I1.pos', 'Z1.anode'])
      .ground(['I1.neg', 'Z1.cathode'])
      .build();
    const solution = solveDc(project, EXACT);
    recordAccuracy(SUITE, 'zener ileri gerilim @ 1 mA', VT25 * Math.log(1e-3 / 1e-14 + 1), solution.v('a'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Vt·ln(I/Is + 1)',
    });
  });
});

describe('BJT', () => {
  const IS = 1e-14;
  const BF = 100;
  const BR = 1;

  function commonEmitter(polarity: 1 | -1, rb: number, rc: number, vbb: number, vcc: number, extra: ParameterMap = {}) {
    const definitionId = polarity === 1 ? 'bjt-npn' : 'bjt-pnp';
    return new ProjectBuilder('ce')
      .add('VBB', 'dc-voltage-source', { voltage: polarity * vbb })
      .add('VCC', 'dc-voltage-source', { voltage: polarity * vcc })
      .add('RB', 'resistor', { resistance: rb })
      .add('RC', 'resistor', { resistance: rc })
      .add('Q1', definitionId, { is: IS, bf: BF, br: BR, ...extra })
      .connect('vbb', ['VBB.pos', 'RB.a'])
      .connect('vcc', ['VCC.pos', 'RC.a'])
      .connect('b', ['RB.b', 'Q1.base'])
      .connect('c', ['RC.b', 'Q1.collector'])
      .ground(['VBB.neg', 'VCC.neg', 'Q1.emitter'])
      .build();
  }

  it.each([1, -1] as const)('ileri aktif bölge (kutup %s): Lambert W ile taban devresi çözümü', (polarity) => {
    const rb = 1e6;
    const rc = 1000;
    const solution = solveDc(commonEmitter(polarity, rb, rc, 5, 10), EXACT);
    // Ib = (Is/Bf)(e^{Vbe/Vt} − 1) − Is/Br  (Vbc ≪ 0 iken Ir = −Is)
    const base = solveDiodeResistor(5 + (rb * IS) / BR, rb, IS / BF, 1, VT25);
    const ib = base.current - IS / BR;
    const vbeExact = 5 - ib * rb;
    // Tutarlılık: Lambert çözümündeki eklem gerilimi Vbb − Ib·Rb ile aynı olmalı.
    expect(Math.abs(base.diodeVoltage - vbeExact)).toBeLessThan(1e-12);
    const ic = BF * (ib + IS / BR) + IS + IS / BR;
    const name = polarity === 1 ? 'NPN' : 'PNP';
    recordAccuracy(SUITE, `${name} aktif: Vbe`, polarity * vbeExact, solution.v('b'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Ebers–Moll + Lambert W',
    });
    recordAccuracy(SUITE, `${name} aktif: Ib`, polarity * ib, solution.i('Q1', 'base'), {
      relative: 1e-8,
      unit: 'A',
      source: 'Ebers–Moll + Lambert W',
    });
    recordAccuracy(SUITE, `${name} aktif: Ic`, polarity * ic, solution.i('Q1', 'collector'), {
      relative: 1e-8,
      unit: 'A',
      source: 'Ic = Bf·(Ib + Is/Br) + Is·(1 + 1/Br)',
    });
    recordAccuracy(SUITE, `${name} aktif: Vc`, polarity * (10 - ic * rc), solution.v('c'), {
      relative: 1e-8,
      unit: 'V',
      source: 'Vcc − Ic·Rc',
    });
    expect(solution.output.snapshot?.components.Q1?.state.region).toBe('active');
    recordAccuracy(SUITE, `${name} aktif: KCL artığı`, 0, kclResidual(solution), {
      absolute: 1e-12,
      unit: 'A',
      source: 'Kirchhoff akım yasası',
    });
  });

  it('doyma: VCE(sat) Ebers–Moll özdeşliğini sağlar', () => {
    const solution = solveDc(commonEmitter(1, 10_000, 1000, 5, 5), EXACT);
    const ic = solution.i('Q1', 'collector');
    const ib = solution.i('Q1', 'base');
    const vce = solution.v('c');
    // VCEsat = Vt·ln[ (1/αR + (Ic/Ib)/βR) / (1 − (Ic/Ib)/βF) ],  1/αR = 1 + 1/βR
    const ratio = ic / ib;
    const expected = VT25 * Math.log((1 + 1 / BR + ratio / BR) / (1 - ratio / BF));
    recordAccuracy(SUITE, 'NPN doyma: VCE(sat) özdeşliği', expected, vce, {
      relative: 1e-7,
      unit: 'V',
      source: 'Ebers–Moll VCE(sat) kapalı biçimi',
    });
    expect(vce).toBeLessThan(0.2);
    expect(ratio).toBeLessThan(BF);
    expect(solution.output.snapshot?.components.Q1?.state.region).toBe('saturation');
    // Bağımsız sayısal çözüm: Vbe ve Vbc için iç içe ikiye bölme (Ebers–Moll denklemleri).
    const ifwd = (vbe: number) => IS * Math.expm1(vbe / VT25);
    const solveVbc = (vbe: number): number =>
      bisect(
        (vbc) => {
          const collector = ifwd(vbe) - ifwd(vbc) - ifwd(vbc) / BR;
          return 5 - collector * 1000 - (vbe - vbc);
        },
        -6,
        1,
      );
    const vbeReference = bisect(
      (vbe) => {
        const vbc = solveVbc(vbe);
        const baseCurrent = ifwd(vbe) / BF + ifwd(vbc) / BR;
        return (5 - vbe) / 10_000 - baseCurrent;
      },
      0.3,
      0.9,
    );
    const vbcReference = solveVbc(vbeReference);
    recordAccuracy(SUITE, 'NPN doyma: Vbe (ikiye bölme)', vbeReference, solution.v('b'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Ebers–Moll, iç içe ikiye bölme',
    });
    recordAccuracy(SUITE, 'NPN doyma: Vce (ikiye bölme)', vbeReference - vbcReference, vce, {
      relative: 1e-8,
      unit: 'V',
      source: 'Ebers–Moll, iç içe ikiye bölme',
    });
  });

  it('kesim: taban sürülmezken toplayıcı akımı sızıntı düzeyindedir', () => {
    const solution = solveDc(commonEmitter(1, 10_000, 1000, 0, 5), EXACT);
    expect(Math.abs(solution.i('Q1', 'collector'))).toBeLessThan(1e-12);
    expect(solution.v('c')).toBeCloseTo(5, 9);
    expect(solution.output.snapshot?.components.Q1?.state.region).toBe('cutoff');
  });

  it('Early etkisi: Ic, (1 + Vce/VAF) ile artar', () => {
    const vaf = 50;
    const rb = 1e6;
    const rc = 1000;
    const solution = solveDc(commonEmitter(1, rb, rc, 5, 10, { vaf }), EXACT);
    // q1 = 1/(1 − Vbc/VAF); Ic = (If − Ir)/qb − Ir/Br ; Ib = If/Bf + Ir/Br
    // İç içe ikiye bölme ile bağımsız çözüm:
    const reference = (() => {
      const solveCollector = (vbe: number): number =>
        bisect(
          (vc) => {
            const vbc = vbe - vc;
            const ifwd = IS * Math.expm1(vbe / VT25);
            const irev = IS * Math.expm1(vbc / VT25);
            const qb = 1 / (1 - vbc / vaf);
            const ic = (ifwd - irev) / qb - irev / BR;
            return 10 - ic * rc - vc;
          },
          0,
          10,
        );
      const vbe = bisect(
        (candidate) => {
          const vc = solveCollector(candidate);
          const ib = (IS * Math.expm1(candidate / VT25)) / BF + (IS * Math.expm1((candidate - vc) / VT25)) / BR;
          return (5 - candidate) / rb - ib;
        },
        0.3,
        0.9,
      );
      return { vbe, vc: solveCollector(vbe) };
    })();
    recordAccuracy(SUITE, 'NPN Early: Vc', reference.vc, solution.v('c'), {
      relative: 1e-8,
      unit: 'V',
      source: 'Gummel–Poon (VAF), iç içe ikiye bölme',
    });
    recordAccuracy(SUITE, 'NPN Early: Vbe', reference.vbe, solution.v('b'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Gummel–Poon (VAF), iç içe ikiye bölme',
    });
  });

  it('yayıcı izleyici: Vout = Vin − Vbe ve güç dengesi', () => {
    const project = new ProjectBuilder('follower')
      .add('VCC', 'dc-voltage-source', { voltage: 12 })
      .add('VIN', 'dc-voltage-source', { voltage: 5 })
      .add('Q1', 'bjt-npn', { is: IS, bf: BF, br: BR })
      .add('RE', 'resistor', { resistance: 1000 })
      .connect('vcc', ['VCC.pos', 'Q1.collector'])
      .connect('in', ['VIN.pos', 'Q1.base'])
      .connect('out', ['Q1.emitter', 'RE.a'])
      .ground(['VCC.neg', 'VIN.neg', 'RE.b'])
      .build();
    const solution = solveDc(project, EXACT);
    // Ie = (Is(1 + 1/Bf))(e^{Vbe/Vt} − 1) + sızıntı ; Vout = Ie·RE ; Vbe = 5 − Vout
    const vout = bisect(
      (candidate) => {
        const vbe = 5 - candidate;
        const vbc = 5 - 12;
        const ifwd = IS * Math.expm1(vbe / VT25);
        const irev = IS * Math.expm1(vbc / VT25);
        const emitter = ifwd - irev + ifwd / BF;
        return emitter * 1000 - candidate;
      },
      3,
      5,
    );
    recordAccuracy(SUITE, 'yayıcı izleyici: Vout', vout, solution.v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: 'Ebers–Moll, ikiye bölme',
    });
    let power = 0;
    for (const component of Object.values(solution.output.snapshot?.components ?? {})) power += component.power;
    recordAccuracy(SUITE, 'yayıcı izleyici: güç dengesi ΣP', 0, power, { absolute: 1e-12, unit: 'W', source: 'enerji korunumu' });
  });
});

describe('MOSFET (Level 1)', () => {
  function commonSource(definitionId: string, sign: number, vgs: number, vdd: number, rd: number, params: ParameterMap) {
    return new ProjectBuilder('cs')
      .add('VG', 'dc-voltage-source', { voltage: sign * vgs })
      .add('VDD', 'dc-voltage-source', { voltage: sign * vdd })
      .add('RD', 'resistor', { resistance: rd })
      .add('M1', definitionId, { bodyDiode: false, ...params })
      .connect('g', ['VG.pos', 'M1.gate'])
      .connect('vdd', ['VDD.pos', 'RD.a'])
      .connect('d', ['RD.b', 'M1.drain'])
      .ground(['VG.neg', 'VDD.neg', 'M1.source'])
      .build();
  }
  const base = { vto: 2, kp: 2e-3, lambda: 0 };

  it.each([
    ['mosfet-n', 1],
    ['mosfet-p', -1],
  ] as const)('%s doyma bölgesi: Id = β/2·(Vgs − Vto)²', (definitionId, sign) => {
    const solution = solveDc(commonSource(definitionId, sign, 3, 10, 1000, base), EXACT);
    recordAccuracy(SUITE, `${definitionId} doyma: Id`, sign * 1e-3, solution.i('M1', 'drain'), {
      relative: 1e-10,
      unit: 'A',
      source: 'β/2·Vov²',
    });
    recordAccuracy(SUITE, `${definitionId} doyma: Vd`, sign * 9, solution.v('d'), {
      relative: 1e-10,
      unit: 'V',
      source: 'Vdd − Id·Rd',
    });
    expect(solution.output.snapshot?.components.M1?.state.region).toBe('saturation');
  });

  it.each([
    ['mosfet-n', 1],
    ['mosfet-p', -1],
  ] as const)('%s doğrusal bölge: ikinci derece denklemin kökü', (definitionId, sign) => {
    const solution = solveDc(commonSource(definitionId, sign, 10, 10, 1000, base), EXACT);
    // (10 − x)/Rd = β·x·(8 − x/2), β·Rd = 2  →  x² − 17x + 10 = 0
    const vds = (17 - Math.sqrt(17 * 17 - 40)) / 2;
    recordAccuracy(SUITE, `${definitionId} doğrusal: Vds`, sign * vds, solution.v('d'), {
      relative: 1e-9,
      unit: 'V',
      source: 'x² − 17x + 10 = 0',
    });
    recordAccuracy(SUITE, `${definitionId} doğrusal: Id`, (sign * (10 - vds)) / 1000, solution.i('M1', 'drain'), {
      relative: 1e-9,
      unit: 'A',
      source: '(Vdd − Vds)/Rd',
    });
    expect(solution.output.snapshot?.components.M1?.state.region).toBe('linear');
  });

  it('kanal boyu modülasyonu: Id = K(1 + λVdd)/(1 + KλRd)', () => {
    const lambda = 0.02;
    const solution = solveDc(commonSource('mosfet-n', 1, 3, 10, 1000, { ...base, lambda }), EXACT);
    const k = 0.5 * 2e-3 * 1 * 1;
    const id = (k * (1 + lambda * 10)) / (1 + k * lambda * 1000);
    recordAccuracy(SUITE, 'NMOS λ: Id', id, solution.i('M1', 'drain'), { relative: 1e-10, unit: 'A', source: 'kapalı biçim' });
  });

  it('kesim: Vgs < Vto iken akım yok', () => {
    const solution = solveDc(commonSource('mosfet-n', 1, 1.5, 10, 1000, base), EXACT);
    expect(Math.abs(solution.i('M1', 'drain'))).toBeLessThan(1e-18);
    expect(solution.v('d')).toBeCloseTo(10, 12);
    expect(solution.output.snapshot?.components.M1?.state.region).toBe('cutoff');
  });

  it('gövde diyodu ters yönde iletir', () => {
    // Kaynak pozitif, savak dirençle toprağa: gövde diyodu (kaynak → savak) iletir.
    const project = new ProjectBuilder('body-diode')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('M1', 'mosfet-n', { ...base, bodyDiode: true, bodyIs: 1e-12, bodyN: 1 })
      .connect('s', ['V1.pos', 'M1.source', 'M1.gate'])
      .connect('d', ['M1.drain', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const solution = solveDc(project, EXACT);
    const reference = solveDiodeResistor(5, 1000, 1e-12, 1, VT25);
    // Vgs = 0 ve ters iletimde Vgd = Vsd − ... < Vto olduğundan kanal kapalıdır; akım yalnızca diyottan akar.
    recordAccuracy(SUITE, 'gövde diyodu: akım', reference.current, solution.i('R1', 'a'), {
      relative: 1e-8,
      unit: 'A',
      source: 'Shockley + Lambert W',
    });
  });

  it('düşük taraf anahtar: ön ayarlı 2N7000 lamba yükünü sürer', () => {
    const project = new ProjectBuilder('lowside')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('VG', 'dc-voltage-source', { voltage: 5 })
      .add('RL', 'resistor', { resistance: 100 })
      .add('M1', '2n7000')
      .connect('vcc', ['V1.pos', 'RL.a'])
      .connect('d', ['RL.b', 'M1.drain'])
      .connect('g', ['VG.pos', 'M1.gate'])
      .ground(['V1.neg', 'VG.neg', 'M1.source'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    // Vgs = 5 V ile kanal açık: yük akımı ≈ 5/(100 + RDS) ; RDS(on) birkaç ohm mertebesinde
    const current = solution.i('RL', 'a');
    expect(current).toBeGreaterThan(0.045);
    expect(current).toBeLessThan(0.05);
    expect(solution.output.snapshot?.components.M1?.state.conducting).toBe(true);
  });
});

describe('yakınsama davranışı', () => {
  it('seri bağlı 20 diyot yakınsar ve gerilim eşit paylaşılır', () => {
    const builder = new ProjectBuilder('diode-chain')
      .add('V1', 'dc-voltage-source', { voltage: 15 })
      .add('R1', 'resistor', { resistance: 100 });
    builder.connect('n0', ['V1.pos', 'R1.a']);
    const count = 20;
    for (let i = 0; i < count; i++) {
      builder.add(`D${i}`, 'diode', { is: 1e-14, n: 1 });
      builder.connect(`n${i + 1}`, [i === 0 ? 'R1.b' : `D${i - 1}.cathode`, `D${i}.anode`]);
    }
    builder.ground(['V1.neg', `D${count - 1}.cathode`]);
    const solution = solveDc(builder.build(), EXACT);
    expect(solution.output.ok).toBe(true);
    // 20 özdeş diyot: Vs − I·R = 20·Vt·ln(I/Is + 1) → n = 20 etkin emisyon katsayılı tek diyot
    const reference = solveDiodeResistor(15, 100, 1e-14, count, VT25);
    recordAccuracy(SUITE, '20 diyot zinciri: akım', reference.current, solution.i('R1', 'a'), {
      relative: 1e-8,
      unit: 'A',
      source: 'Lambert W (n = 20)',
    });
    recordAccuracy(SUITE, '20 diyot zinciri: diyot başına gerilim', reference.diodeVoltage / count, solution.v('n1') - solution.v('n2'), {
      relative: 1e-8,
      unit: 'V',
      source: 'eşit paylaşım',
    });
    expect(solution.output.convergence.iterations).toBeLessThan(200);
  });

  it('köprü doğrultucu DC çalışma noktası (dört diyot)', () => {
    const builder = new ProjectBuilder('bridge')
      .add('V1', 'dc-voltage-source', { voltage: 12 })
      .add('RL', 'resistor', { resistance: 500 });
    for (const id of ['D1', 'D2', 'D3', 'D4']) builder.add(id, 'diode', { is: 1e-12, n: 1 });
    builder
      .connect('acp', ['V1.pos', 'D1.anode', 'D3.cathode'])
      .connect('acn', ['V1.neg', 'D2.anode', 'D4.cathode'])
      .connect('dcp', ['D1.cathode', 'D2.cathode', 'RL.a'])
      .connect('dcn', ['D3.anode', 'D4.anode', 'RL.b']);
    builder.add('GND', 'ground').connect('dcn', ['GND.gnd']);
    const solution = solveDc(builder.build(), EXACT);
    expect(solution.output.ok).toBe(true);
    // İletim yolu: D1 → RL → D4 (iki diyot seri): n = 2 etkin
    const reference = solveDiodeResistor(12, 500, 1e-12, 2, VT25);
    recordAccuracy(SUITE, 'köprü doğrultucu: yük akımı', reference.current, solution.i('RL', 'a'), {
      relative: 1e-7,
      unit: 'A',
      source: 'Lambert W (iki seri diyot; ters diyot sızıntısı ihmal)',
    });
  });
});
