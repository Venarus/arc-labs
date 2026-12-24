/**
 * Gerçek zamana yetişemeyen canlı çalıştırma: motor sürücüsünü PWM ile süren bir devre kaba adımlarla
 * hesaplanır. Ölçülen büyüklükler (hız, ortalama gerilim) ince hesapla aynı kalmalı, adım sayısı azalmalıdır.
 */
import { describe, expect, it } from 'vitest';
import { createSimulationEngine, SCHEMA_VERSION } from '../../src/index.ts';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';

const bridge = () =>
  new ProjectBuilder('coarse')
    .add('BAT', 'dc-voltage-source', { voltage: 7.4 })
    .add('PWM', 'voltage-source', { waveform: 'square', amplitude: 2.5, offset: 2.5, frequency: 976.6, dutyCycle: 0.6 })
    .add('U1', 'l298n-module')
    .add('M1', 'dc-motor')
    .add('R1', 'resistor', { resistance: 10_000 })
    .add('C1', 'capacitor', { capacitance: 1e-6 })
    .ground(['BAT.neg', 'PWM.neg', 'U1.gnd', 'U1.in2', 'C1.2'])
    .connect('vm', ['BAT.pos', 'U1.vs'])
    .connect('pwm', ['PWM.pos', 'U1.ena', 'R1.1'])
    .connect('five', ['U1.v5', 'U1.in1'])
    .connect('avg', ['R1.2', 'C1.1'])
    .connect('m1', ['U1.out1', 'M1.pos'])
    .connect('m2', ['U1.out2', 'M1.neg'])
    .build();

async function run(realTimeFactor: number | undefined) {
  const engine = createSimulationEngine();
  const loaded = engine.loadProject(bridge() as never);
  expect(loaded.ok).toBe(true);
  const result = await engine.run({
    schemaVersion: SCHEMA_VERSION,
    analysis: { type: 'transient', stopTime: 0.3, timeStep: 1e-4, storage: 'ring', maxPoints: 200, ...(realTimeFactor ? { realTimeFactor } : {}) },
  });
  engine.dispose();
  expect(result.diagnostics.filter((entry) => entry.severity === 'error')).toEqual([]);
  expect(result.status).toBe('completed');
  return result;
}

describe('kaba adımlar', () => {
  it('motor hızını ve PWM ortalamasını değiştirmeden adım sayısını azaltır', async () => {
    const fine = await run(undefined);
    // Bu hıza hiçbir bilgisayar yetişemez: hesabın tamamına yakını kaba adımlarla yapılır.
    const coarse = await run(10_000);
    const speed = (result: typeof fine): number => result.components.M1?.visual?.motorSpeed ?? Number.NaN;
    expect(speed(fine)).toBeGreaterThan(100);
    expect(Math.abs(speed(coarse) / speed(fine) - 1)).toBeLessThan(0.01);
    const average = (result: typeof fine): number => result.nodeVoltages.avg ?? Number.NaN;
    expect(Math.abs(average(coarse) - average(fine))).toBeLessThan(0.05);
    const steps = (result: typeof fine): number => result.convergence?.acceptedSteps ?? Number.NaN;
    expect(steps(coarse)).toBeLessThan(steps(fine) * 0.6);
  });
});
