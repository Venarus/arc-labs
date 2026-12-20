/**
 * Sensör modelleri: fotodirenç, NTC termistör, LM35 ve TMP36. Okumalar yalnızca
 * açıkça verilen çevresel girişlerden hesaplanır; referanslar modelin kapalı
 * biçimli denklemleridir.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/index.ts';
import type { EnvironmentInputs, ParameterMap } from '../../src/index.ts';
import { codes, recordAccuracy, solveDc, solveTransient } from '../helpers/harness.ts';

const SUITE = 'models-sensors';

function divider(definition: string, id: string, parameters: ParameterMap = {}, state?: ParameterMap) {
  return new ProjectBuilder(`divider-${definition}`)
    .add('V1', 'dc-voltage-source', { voltage: 5 })
    .add('R1', 'resistor', { resistance: 10000 })
    .add(id, definition, parameters, state)
    .connect('vcc', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', `${id}.a`])
    .ground(['V1.neg', `${id}.b`])
    .build();
}

const lux = (value: number): EnvironmentInputs => ({ components: { LDR1: { illuminanceLux: value } } });

describe('fotodirenç', () => {
  it.each([
    [10, 10000],
    [100, 10000 * Math.pow(0.1, 0.7)],
    [1000, 10000 * Math.pow(0.01, 0.7)],
    [0, 1e6],
    [1e7, 100],
  ])('%d lüks: direnç güç yasasına uyar', (illuminance, resistance) => {
    const solution = solveDc(divider('photoresistor', 'LDR1'), { environment: lux(illuminance) });
    expect(solution.output.ok).toBe(true);
    recordAccuracy(SUITE, `Fotodirenç bölücü çıkışı (${illuminance} lx)`, (5 * resistance) / (resistance + 10000), solution.v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: 'R = clamp(R₁₀·(10/E)^γ, R_min, R_karanlık); V = 5·R/(R + 10 kΩ)',
    });
  });

  it('aydınlık girişi verilmezse okuma uydurulmaz: açık hata', () => {
    const solution = solveDc(divider('photoresistor', 'LDR1'));
    const missing = solution.diagnostics.list().filter((entry) => entry.code === 'ENV_INPUT_MISSING');
    expect(missing).toHaveLength(1);
    expect(missing[0]?.componentIds).toEqual(['LDR1']);
    expect(missing[0]?.severity).toBe('error');
  });

  it('aydınlık, etkileşimli durum alanıyla da verilebilir ve çalışma sırasında değiştirilebilir', () => {
    const project = divider('photoresistor', 'LDR1', {}, { illuminanceLux: 10 });
    expect(solveDc(project).v('out')).toBeCloseTo(2.5, 9);
    const solution = solveTransient(
      project,
      { stopTime: 2e-3, events: [{ time: 1e-3, componentId: 'LDR1', state: { illuminanceLux: 100 } }] },
      { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] },
    );
    const bright = 10000 * Math.pow(0.1, 0.7);
    expect(solution.at('out', 0.5e-3)).toBeCloseTo(2.5, 9);
    expect(solution.at('out', 1.5e-3)).toBeCloseTo((5 * bright) / (bright + 10000), 9);
  });
});

describe('NTC termistör', () => {
  const resistanceAt = (temperatureC: number): number => 10000 * Math.exp(3950 * (1 / (temperatureC + 273.15) - 1 / 298.15));

  it.each([-10, 0, 25, 50, 100])('%d °C: direnç β denklemine uyar', (temperature) => {
    const solution = solveDc(divider('thermistor', 'RT1'), { environment: { components: { RT1: { temperatureC: temperature } } } });
    const resistance = resistanceAt(temperature);
    recordAccuracy(SUITE, `Termistör bölücü çıkışı (${temperature} °C)`, (5 * resistance) / (resistance + 10000), solution.v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: 'R = R₂₅·exp(β·(1/T − 1/T₂₅)), β = 3950 K',
    });
  });

  it('bileşene özel sıcaklık verilmezse ortam sıcaklığı kullanılır', () => {
    expect(solveDc(divider('thermistor', 'RT1')).v('out')).toBeCloseTo(2.5, 9);
    const cold = solveDc(divider('thermistor', 'RT1'), { environment: { ambientTemperatureC: 0 } });
    const resistance = resistanceAt(0);
    expect(cold.v('out')).toBeCloseTo((5 * resistance) / (resistance + 10000), 9);
  });
});

describe('LM35 ve TMP36', () => {
  function sensor(definition: string, supply: number, load: number | null, parameters: ParameterMap = {}) {
    const builder = new ProjectBuilder(`sensor-${definition}`)
      .add('V1', 'dc-voltage-source', { voltage: supply })
      .add('U1', definition, parameters)
      .connect('vs', ['V1.pos', 'U1.vs']);
    const grounded = ['V1.neg', 'U1.gnd'];
    if (load === null) builder.connect('out', ['U1.out']);
    else {
      builder.add('RL', 'resistor', { resistance: load }).connect('out', ['U1.out', 'RL.a']);
      grounded.push('RL.b');
    }
    return builder.ground(grounded).build();
  }
  const at = (temperature: number): EnvironmentInputs => ({ components: { U1: { temperatureC: temperature } } });

  it('LM35: 10 mV/°C; yük altında çıkış direnci bölücüsü', () => {
    for (const temperature of [2, 25, 37.5, 100]) {
      const solution = solveDc(sensor('lm35', 5, 10000), { environment: at(temperature) });
      recordAccuracy(SUITE, `LM35 çıkışı (${temperature} °C, 10 kΩ yük)`, (0.01 * temperature * 10000) / 10001, solution.v('out'), {
        relative: 1e-9,
        unit: 'V',
        source: '10 mV/°C · T · R_yük/(R_yük + 1 Ω)',
      });
    }
    const solution = solveDc(sensor('lm35', 5, 10000), { environment: at(37.5) });
    recordAccuracy(SUITE, 'LM35 besleme akımı (durgun + yük)', 60e-6 * Math.tanh(5) + 0.375 / 10001, solution.i('U1', 'vs'), {
      relative: 1e-6,
      unit: 'A',
      source: 'I_q·tanh(V_s/1 V) + V_ç/R_yük',
    });
    expect(solution.output.snapshot?.components.U1?.quantities.indicatedTemperatureC).toBeCloseTo(37.5, 2);
  });

  it('TMP36: 0 °C\'de 500 mV, 25 °C\'de 750 mV', () => {
    recordAccuracy(SUITE, 'TMP36 çıkışı (ortam 25 °C)', 0.75, solveDc(sensor('tmp36', 3.3, null)).v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: '0,5 V + 10 mV/°C · T',
    });
    recordAccuracy(SUITE, 'TMP36 çıkışı (−20 °C)', 0.3, solveDc(sensor('tmp36', 3.3, null), { environment: at(-20) }).v('out'), {
      relative: 1e-9,
      unit: 'V',
      source: '0,5 V + 10 mV/°C · T',
    });
  });

  it('yetersiz beslemede çıkış 0 V; çıkış besleme − boşluk değerini aşamaz; negatif hedef 0 V', () => {
    const unpowered = solveDc(sensor('lm35', 3, 10000), { environment: at(50) });
    expect(Math.abs(unpowered.v('out'))).toBeLessThan(1e-9);
    expect(unpowered.output.snapshot?.components.U1?.state.powered).toBe(false);
    const clipped = solveDc(sensor('lm35', 5, null, { offset: 4.5 }), { environment: at(37.5) });
    expect(clipped.v('out')).toBeCloseTo(4, 9);
    expect(clipped.output.snapshot?.components.U1?.state.limited).toBe(true);
    const negative = solveDc(sensor('lm35', 5, null), { environment: at(-10) });
    expect(Math.abs(negative.v('out'))).toBeLessThan(1e-9);
  });

  it('sıcaklık çalışma sırasında etkileşimli olarak değiştirilebilir', () => {
    const solution = solveTransient(
      sensor('lm35', 5, 10000),
      { stopTime: 2e-3, events: [{ time: 1e-3, componentId: 'U1', state: { temperatureC: 100 } }] },
      { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] },
    );
    expect(codes(solution.diagnostics).filter((code) => code.startsWith('NUM_'))).toEqual([]);
    expect(solution.at('out', 0.5e-3)).toBeCloseTo((0.25 * 10000) / 10001, 9);
    expect(solution.at('out', 1.5e-3)).toBeCloseTo((1.0 * 10000) / 10001, 9);
  });
});
