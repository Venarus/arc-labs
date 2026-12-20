/**
 * Negatif doğrusal düzenleyiciler: sabit çıkışlı (L79xx / L79Lxx, ST DS0428 ve DocID2511) ve ayarlı
 * (LM337, TI SLVS047L).
 *
 * Beklenen değerler kapalı biçimli ifadelerden gelir (bölücü, LM337 çıkış bağıntısı, Kirchhoff);
 * ayrıca negatif model, aynalanmış devrede pozitif modelin ters işaretlisini vermelidir.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import type { ParameterMap, Project } from '../../src/shared/types.ts';
import { recordAccuracy, solveDc } from '../helpers/harness.ts';

const SUITE = 'models-negative-regulators';
const EXACT = { numerical: { gmin: 0 } };

describe('negatif doğrusal düzenleyici (sabit çıkışlı, 79xx)', () => {
  const circuit = (input: number, load: number, parameters: ParameterMap = {}): Project =>
    new ProjectBuilder('negative-regulator')
      .add('V1', 'dc-voltage-source', { voltage: input })
      .add('U1', 'negative-linear-regulator', { outputVoltage: -5, dropoutVoltage: 1.4, outputResistance: 0.067, quiescentCurrent: 0.003, ...parameters })
      .add('RL', 'resistor', { resistance: load })
      .connect('vin', ['V1.pos', 'U1.in'])
      .connect('vout', ['U1.out', 'RL.a'])
      .ground(['V1.neg', 'U1.gnd', 'RL.b'])
      .build();

  it('düzenleme bölgesinde çıkış −5 V’tur; giriş akımı = yük akımı + durgun akım', () => {
    const solution = solveDc(circuit(-12, 100), EXACT);
    expect(solution.output.ok).toBe(true);
    const expected = (-5 * 100) / 100.067;
    recordAccuracy(SUITE, 'L79xx çıkışı (−12 V giriş, 100 Ω yük)', expected, solution.v('vout'), { relative: 1e-9, unit: 'V', source: 'Bölücü: −5 V, 0,067 Ω çıkış direnci' });
    // Kaynağın pozitif bacağı (giriş) negatif gerilimdedir: düzenleyici o bacaktan akım VERİR (yük + durgun akım).
    recordAccuracy(SUITE, 'L79xx giriş bacağından çıkan akım', -expected / 100 + 0.003, -solution.i('U1', 'in'), { relative: 1e-8, unit: 'A', source: 'Kirchhoff: I_giriş = I_yük + I_q' });
    expect(solution.output.snapshot?.components.U1?.state.mode).toBe('regulating');
  });

  it('düşüm bölgesinde |çıkış|, |giriş| − düşüm gerilimidir', () => {
    const solution = solveDc(circuit(-6, 100), EXACT);
    recordAccuracy(SUITE, 'L79xx düşüm bölgesi (−6 V giriş)', (-(6 - 1.4) * 100) / 100.067, solution.v('vout'), { relative: 1e-9, unit: 'V', source: '−(|V_giriş| − düşüm), bölücü' });
    expect(solution.output.snapshot?.components.U1?.state.mode).toBe('dropout');
  });

  it('aynalanmış devrede pozitif düzenleyicinin tam tersini verir', () => {
    const positive = solveDc(
      new ProjectBuilder('mirror')
        .add('V1', 'dc-voltage-source', { voltage: 15 })
        .add('U1', 'linear-regulator', { outputVoltage: 12, dropoutVoltage: 1.1, outputResistance: 0.1, quiescentCurrent: 0.003 })
        .add('RL', 'resistor', { resistance: 47 })
        .connect('vin', ['V1.pos', 'U1.in'])
        .connect('vout', ['U1.out', 'RL.a'])
        .ground(['V1.neg', 'U1.gnd', 'RL.b'])
        .build(),
      EXACT,
    );
    const negative = solveDc(circuit(-15, 47, { outputVoltage: -12, dropoutVoltage: 1.1, outputResistance: 0.1 }), EXACT);
    recordAccuracy(SUITE, 'Ayna simetrisi: çıkış (pozitif ↔ negatif)', -positive.v('vout'), negative.v('vout'), { relative: 1e-12, unit: 'V', source: 'Doğrusal devrenin işaret simetrisi' });
    recordAccuracy(SUITE, 'Ayna simetrisi: giriş akımı', -positive.i('U1', 'in'), negative.i('U1', 'in'), { relative: 1e-10, unit: 'A', source: 'Doğrusal devrenin işaret simetrisi' });
  });

  it('yük değişince çıkış yalnızca çıkış direnci kadar oynar (yük düzenlemesi sınırı içinde)', () => {
    const light = solveDc(circuit(-12, 1000), EXACT).v('vout');
    const heavy = solveDc(circuit(-12, 5), EXACT).v('vout');
    // ST L7905C: yük düzenlemesi en çok 100 mV (5 mA … 1,5 A); 5 mA → 1 A aralığında model farkı:
    const expected = -5 * (1000 / 1000.067 - 5 / 5.067);
    recordAccuracy(SUITE, 'L79xx yük düzenlemesi (1 kΩ → 5 Ω)', expected, light - heavy, { relative: 1e-6, unit: 'V', source: 'İki bölücü çözümünün farkı' });
    expect(Math.abs(light - heavy)).toBeLessThan(0.1);
  });
});

describe('negatif ayarlı düzenleyici (LM337)', () => {
  const R1 = 120;
  const R2 = 360;
  const IADJ = 65e-6;
  const circuit = (input: number): Project =>
    new ProjectBuilder('lm337')
      .add('V1', 'dc-voltage-source', { voltage: input })
      .add('U1', 'negative-adjustable-regulator', { referenceVoltage: 1.25, dropoutVoltage: 2.5, outputResistance: 1e-6, adjustCurrent: IADJ })
      .add('R1', 'resistor', { resistance: R1 })
      .add('R2', 'resistor', { resistance: R2 })
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('vin', ['V1.pos', 'U1.in'])
      .connect('vout', ['U1.out', 'R1.a', 'RL.a'])
      .connect('adj', ['U1.adj', 'R1.b', 'R2.a'])
      .ground(['V1.neg', 'R2.b', 'RL.b'])
      .build();

  it('çıkış gerilimi bölücüyle ayarlanır: −V_ref·(1 + R2/R1) − I_ayar·R2 (TI SLVS047L)', () => {
    const solution = solveDc(circuit(-15), EXACT);
    expect(solution.output.ok).toBe(true);
    const expected = -1.25 * (1 + R2 / R1) - IADJ * R2;
    recordAccuracy(SUITE, 'LM337 çıkışı (R1 = 120 Ω, R2 = 360 Ω)', expected, solution.v('vout'), { relative: 2e-6, unit: 'V', source: 'TI LM337 çıkış bağıntısı' });
    recordAccuracy(SUITE, 'LM337 referansı (V_çıkış − V_ayar)', -1.25, solution.v('vout') - solution.v('adj'), { relative: 2e-6, unit: 'V', source: 'V_REF = −1,25 V (tipik)' });
  });

  it('giriş yetmediğinde |çıkış|, |giriş| − 2,5 V’ta kalır', () => {
    const solution = solveDc(circuit(-6), EXACT);
    recordAccuracy(SUITE, 'LM337 düşüm bölgesi (−6 V giriş)', -(6 - 2.5), solution.v('vout'), { relative: 1e-4, unit: 'V', source: '−(|V_giriş| − düşüm)' });
  });
});
