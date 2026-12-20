/**
 * Accuracy of the linear analyses against closed formulas: voltage dividers, series and
 * parallel resistors, and the charging curve of an RC circuit.
 *
 * The circuits are built from the real library components on a breadboard, exactly as in the
 * application; the expected values are computed here with Ohm's and Kirchhoff's laws.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { Lab, simulate } from '../support/lab';
import { createRecorder } from '../support/record';

const recorder = createRecorder('passive', 'Linear circuits: dividers, series/parallel resistors, RC charging');
afterAll(() => recorder.flush());

/** Internal resistance of the library's 9 V battery (parameter `internalResistance`). */
const R_BATTERY = 1.7;

describe('voltage divider', () => {
  it('divides the battery voltage in the ratio of the resistors', async () => {
    const lab = await Lab.create('Gerilim bölücü');
    lab.add('breadboard-half-400');
    lab.add('battery-9v');
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    lab.add('resistor-axial', { parameters: { resistance: 4_700 } });
    lab.wire('BT1.pos', 'BB1.a1');
    lab.wire('BT1.neg', 'BB1.a20');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b10');
    lab.plug('R2.1', 'BB1.c10');
    lab.plug('R2.2', 'BB1.c20');
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');

    const current = 9 / (R_BATTERY + 10_000 + 4_700);
    recorder.check({ circuit: 'Voltage divider 10 kΩ / 4.7 kΩ on 9 V', quantity: 'output voltage', unit: 'V', reference: 'V·R2/(Ri+R1+R2)', expected: current * 4_700, actual: run.voltageBetween('R2.1', 'R2.2'), tolerance: 1e-6 });
    recorder.check({ circuit: 'Voltage divider 10 kΩ / 4.7 kΩ on 9 V', quantity: 'loop current', unit: 'A', reference: 'V/(Ri+R1+R2)', expected: current, actual: run.current('R1.1'), tolerance: 1e-6 });
    recorder.check({ circuit: 'Voltage divider 10 kΩ / 4.7 kΩ on 9 V', quantity: 'battery terminal voltage', unit: 'V', reference: 'V−I·Ri', expected: 9 - current * R_BATTERY, actual: run.voltageBetween('BT1.pos', 'BT1.neg'), tolerance: 1e-6 });
  });

  it('follows the load when a third resistor is connected to the tap', async () => {
    const lab = await Lab.create('Yüklü gerilim bölücü');
    lab.add('breadboard-half-400');
    lab.add('battery-9v');
    lab.add('resistor-axial', { parameters: { resistance: 1_000 } });
    lab.add('resistor-axial', { parameters: { resistance: 2_200 } });
    lab.add('resistor-axial', { parameters: { resistance: 3_300 } });
    lab.wire('BT1.pos', 'BB1.a1');
    lab.wire('BT1.neg', 'BB1.a20');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b10');
    lab.plug('R2.1', 'BB1.c10');
    lab.plug('R2.2', 'BB1.c20');
    lab.plug('R3.1', 'BB1.d10');
    lab.plug('R3.2', 'BB1.d20');
    const run = await simulate(lab);
    const parallel = (2_200 * 3_300) / (2_200 + 3_300);
    const total = 9 / (R_BATTERY + 1_000 + parallel);
    const tap = total * parallel;
    recorder.check({ circuit: 'Loaded divider 1 kΩ / (2.2 kΩ ∥ 3.3 kΩ)', quantity: 'tap voltage', unit: 'V', reference: 'V·Rp/(Ri+R1+Rp)', expected: tap, actual: run.voltageBetween('R2.1', 'R2.2'), tolerance: 1e-6 });
    recorder.check({ circuit: 'Loaded divider 1 kΩ / (2.2 kΩ ∥ 3.3 kΩ)', quantity: 'current in R2', unit: 'A', reference: 'Vtap/R2', expected: tap / 2_200, actual: run.current('R2.1'), tolerance: 1e-6 });
    recorder.check({ circuit: 'Loaded divider 1 kΩ / (2.2 kΩ ∥ 3.3 kΩ)', quantity: 'current in R3', unit: 'A', reference: 'Vtap/R3', expected: tap / 3_300, actual: run.current('R3.1'), tolerance: 1e-6 });
    // Kirchhoff's current law at the tap.
    recorder.check({ circuit: 'Loaded divider 1 kΩ / (2.2 kΩ ∥ 3.3 kΩ)', quantity: 'KCL residual at the tap', unit: 'A', reference: 'I1−I2−I3 = 0', expected: 0, actual: run.current('R1.1') - run.current('R2.1') - run.current('R3.1'), tolerance: 1e-9, absolute: true });
  });
});

describe('series and parallel resistors', () => {
  it('adds resistances in series', async () => {
    const lab = await Lab.create('Seri dirençler');
    lab.add('breadboard-half-400');
    lab.add('battery-9v');
    const values = [220, 470, 1_000];
    for (const resistance of values) lab.add('resistor-axial', { parameters: { resistance } });
    lab.wire('BT1.pos', 'BB1.a1');
    lab.wire('BT1.neg', 'BB1.a25');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b8');
    lab.plug('R2.1', 'BB1.c8');
    lab.plug('R2.2', 'BB1.c16');
    lab.plug('R3.1', 'BB1.d16');
    lab.plug('R3.2', 'BB1.d25');
    const run = await simulate(lab);
    const current = 9 / (R_BATTERY + 220 + 470 + 1_000);
    recorder.check({ circuit: 'Series 220 Ω + 470 Ω + 1 kΩ on 9 V', quantity: 'current', unit: 'A', reference: 'V/(Ri+ΣR)', expected: current, actual: run.current('R1.1'), tolerance: 1e-6 });
    values.forEach((resistance, index) => {
      const reference = `R${index + 1}`;
      recorder.check({ circuit: 'Series 220 Ω + 470 Ω + 1 kΩ on 9 V', quantity: `voltage across ${reference}`, unit: 'V', reference: 'I·R', expected: current * resistance, actual: run.voltageBetween(`${reference}.1`, `${reference}.2`), tolerance: 1e-6 });
    });
  });

  it('shares the current between parallel branches', async () => {
    const lab = await Lab.create('Paralel dirençler');
    lab.add('breadboard-half-400');
    lab.add('battery-9v');
    const values = [330, 680, 1_500];
    for (const resistance of values) lab.add('resistor-axial', { parameters: { resistance } });
    lab.wire('BT1.pos', 'BB1.a1');
    lab.wire('BT1.neg', 'BB1.a10');
    ['b', 'c', 'd'].forEach((row, index) => {
      lab.plug(`R${index + 1}.1`, `BB1.${row}1`);
      lab.plug(`R${index + 1}.2`, `BB1.${row}10`);
    });
    const run = await simulate(lab);
    const equivalent = 1 / values.reduce((sum, resistance) => sum + 1 / resistance, 0);
    const total = 9 / (R_BATTERY + equivalent);
    const across = total * equivalent;
    recorder.check({ circuit: 'Parallel 330 Ω ∥ 680 Ω ∥ 1.5 kΩ on 9 V', quantity: 'voltage across the branches', unit: 'V', reference: 'V·Rp/(Ri+Rp)', expected: across, actual: run.voltageBetween('R1.1', 'R1.2'), tolerance: 1e-6 });
    values.forEach((resistance, index) => {
      recorder.check({ circuit: 'Parallel 330 Ω ∥ 680 Ω ∥ 1.5 kΩ on 9 V', quantity: `current in R${index + 1}`, unit: 'A', reference: 'Vp/R', expected: across / resistance, actual: run.current(`R${index + 1}.1`), tolerance: 1e-6 });
    });
    recorder.check({ circuit: 'Parallel 330 Ω ∥ 680 Ω ∥ 1.5 kΩ on 9 V', quantity: 'battery current', unit: 'A', reference: 'V/(Ri+Rp)', expected: total, actual: Math.abs(run.current('BT1.pos')), tolerance: 1e-6 });
  });
});

describe('RC charging', () => {
  it('follows V·(1 − e^(−t/RC)) from the discharged state', async () => {
    const resistance = 10_000;
    const capacitance = 100e-6;
    const lab = await Lab.create('RC şarj devresi');
    lab.add('breadboard-half-400');
    lab.add('battery-9v');
    lab.add('resistor-axial', { parameters: { resistance } });
    lab.add('capacitor-electrolytic-radial', { parameters: { capacitance, esr: 0 } });
    lab.wire('BT1.pos', 'BB1.a1');
    lab.wire('BT1.neg', 'BB1.a20');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b10');
    lab.plug('C1.pos', 'BB1.c10');
    lab.plug('C1.neg', 'BB1.c20');

    const tau = (resistance + R_BATTERY) * capacitance;
    const run = await simulate(lab, { type: 'transient', stopTime: 5 * tau, timeStep: tau / 200 }, { transientStart: 'zero-state' });
    expect(run.result.status).toBe('completed');
    const times = run.result.sweep?.values ?? [];
    expect(run.result.sweep?.quantity).toBe('time');
    expect(times.length).toBeGreaterThan(100);
    const positive = run.series('C1.pos');
    const negative = run.series('C1.neg');

    // Sampled at whole multiples of the time constant (the nearest computed point, with its own time).
    for (const multiple of [0.5, 1, 2, 3, 5]) {
      let index = 0;
      for (let position = 0; position < times.length; position += 1) {
        if (Math.abs((times[position] ?? 0) - multiple * tau) < Math.abs((times[index] ?? 0) - multiple * tau)) index = position;
      }
      const time = times[index] ?? 0;
      const expected = 9 * (1 - Math.exp(-time / tau));
      recorder.check({
        circuit: 'RC charging, 10 kΩ and 100 µF on 9 V (τ = 1.00017 s)',
        quantity: `capacitor voltage at t = ${multiple}·τ`,
        unit: 'V',
        reference: 'V·(1−e^(−t/τ))',
        expected,
        actual: (positive[index] ?? 0) - (negative[index] ?? 0),
        tolerance: 2e-3,
      });
    }
    // The capacitor starts discharged.
    recorder.check({ circuit: 'RC charging, 10 kΩ and 100 µF on 9 V (τ = 1.00017 s)', quantity: 'capacitor voltage at t = 0', unit: 'V', reference: 'discharged', expected: 0, actual: (positive[0] ?? 0) - (negative[0] ?? 0), tolerance: 1e-3, absolute: true });
  });
});
