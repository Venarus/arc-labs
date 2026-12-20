/**
 * Accuracy of the nonlinear DC analysis: a silicon diode, an LED and a transistor switch.
 *
 * Diode and LED are compared with an independent solution of the Shockley equation (bisection
 * of the loop equation, tests/support/analytic.ts) using the model parameters the engine
 * documents. The transistor switch is compared with the hand calculation an engineer would
 * make (V_BE ≈ 0.7 V, V_CE(sat) ≈ 0.1 V) and with Kirchhoff's laws.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { bisect, diodeLoopCurrent, thermalVoltage } from '../support/analytic';
import { Lab, simulate } from '../support/lab';
import { createRecorder } from '../support/record';

const recorder = createRecorder('semiconductor', 'Nonlinear DC circuits: diode, LED, transistor switch');
afterAll(() => recorder.flush());

const R_BATTERY = 1.7;
/** The engine's parameters are defined at 25 °C; the tests run the circuits at that temperature. */
const ROOM_KELVIN = 298.15;

async function bench(name: string): Promise<Lab> {
  const lab = await Lab.create(name);
  lab.session.dispatch({ type: 'project/update-settings', simulation: { temperature: ROOM_KELVIN } });
  lab.add('breadboard-half-400');
  lab.add('battery-9v');
  lab.wire('BT1.pos', 'BB1.a1');
  lab.wire('BT1.neg', 'BB1.a30');
  return lab;
}

describe('silicon diode (1N4148)', () => {
  /** Preset "1n4148" of @notreda/simulation: typical-value fit, not a manufacturer model. */
  const DIODE = { is: 3.5e-9, n: 1.85, rs: 0.6 };
  const loopCurrent = (voltage: number, resistance: number): number => {
    const vt = thermalVoltage(25);
    return bisect((current) => current * (resistance + DIODE.rs) + DIODE.n * vt * Math.log1p(current / DIODE.is) - voltage, 0, voltage / resistance);
  };

  for (const resistance of [470, 1_000, 10_000]) {
    it(`conducts the Shockley current through ${resistance} Ω`, async () => {
      const lab = await bench(`Diyot devresi ${resistance} Ω`);
      lab.add('resistor-axial', { parameters: { resistance } });
      lab.add('diode-signal-1n4148');
      lab.plug('R1.1', 'BB1.b1');
      lab.plug('R1.2', 'BB1.b10');
      lab.plug('D1.anode', 'BB1.c10');
      lab.plug('D1.cathode', 'BB1.c30');
      const run = await simulate(lab);
      expect(run.result.status).toBe('completed');
      const expected = loopCurrent(9, resistance + R_BATTERY);
      const circuit = `1N4148 in series with ${resistance} Ω on 9 V`;
      recorder.check({ circuit, quantity: 'forward current', unit: 'A', reference: 'Shockley equation with rs, bisection', expected, actual: run.current('D1.anode'), tolerance: 1e-4 });
      recorder.check({
        circuit,
        quantity: 'forward voltage',
        unit: 'V',
        reference: 'n·Vt·ln(I/Is+1)+I·rs',
        expected: DIODE.n * thermalVoltage(25) * Math.log1p(expected / DIODE.is) + expected * DIODE.rs,
        actual: run.voltageBetween('D1.anode', 'D1.cathode'),
        tolerance: 1e-4,
      });
    });
  }

  it('blocks in reverse direction', async () => {
    const lab = await bench('Ters yönde diyot');
    lab.add('resistor-axial', { parameters: { resistance: 1_000 } });
    lab.add('diode-signal-1n4148');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b10');
    lab.plug('D1.cathode', 'BB1.c10');
    lab.plug('D1.anode', 'BB1.c30');
    const run = await simulate(lab);
    // Only the saturation current flows (3.5 nA plus the engine's minimum conductance).
    recorder.check({ circuit: '1N4148 reverse biased with 9 V', quantity: 'reverse current', unit: 'A', reference: '≈ Is (3.5 nA)', expected: 3.5e-9, actual: Math.abs(run.current('D1.anode')), tolerance: 2e-8, absolute: true });
    recorder.check({ circuit: '1N4148 reverse biased with 9 V', quantity: 'voltage across the diode', unit: 'V', reference: '≈ source voltage', expected: 9, actual: run.voltageBetween('D1.cathode', 'D1.anode'), tolerance: 1e-4 });
  });
});

describe('red LED (5 mm)', () => {
  /** Typical red LED of the engine's colour table: 2.0 V at 20 mA, n = 2, rs = 8 Ω. */
  const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };

  for (const resistance of [220, 330, 1_000, 4_700]) {
    it(`glows with the computed current behind ${resistance} Ω`, async () => {
      const lab = await bench(`LED devresi ${resistance} Ω`);
      lab.add('resistor-axial', { parameters: { resistance } });
      lab.add('led-5mm');
      lab.plug('R1.1', 'BB1.b1');
      lab.plug('R1.2', 'BB1.b10');
      lab.plug('D1.anode', 'BB1.c10');
      lab.plug('D1.cathode', 'BB1.c30');
      const run = await simulate(lab);
      const expected = diodeLoopCurrent(9, resistance + R_BATTERY, RED_LED);
      const circuit = `Red LED in series with ${resistance} Ω on 9 V`;
      recorder.check({ circuit, quantity: 'LED current', unit: 'A', reference: 'Shockley equation through (2.0 V, 20 mA)', expected, actual: run.current('D1.anode'), tolerance: 1e-4 });
      recorder.check({ circuit, quantity: 'brightness shown in 3D (I / 20 mA, at most 1)', unit: '', reference: 'min(1, I/20 mA)', expected: Math.min(1, expected / 0.02), actual: Number(run.quantities('D1').brightness), tolerance: 1e-3 });
    });
  }
});

describe('transistor switch (2N3904)', () => {
  async function build(pressed: boolean): Promise<Lab> {
    const lab = await bench('Transistörlü anahtar');
    lab.add('resistor-axial', { reference: 'RC', parameters: { resistance: 1_000 } });
    lab.add('resistor-axial', { reference: 'RB', parameters: { resistance: 10_000 } });
    lab.add('transistor-npn-2n3904');
    lab.add('button-tactile-6mm');
    // Collector load from the supply, emitter to ground.
    lab.plug('RC.1', 'BB1.b1');
    lab.plug('RC.2', 'BB1.b10');
    lab.plug('Q1.c', 'BB1.c10');
    lab.plug('Q1.e', 'BB1.c30');
    // Base resistor from the supply through the push button.
    lab.plug('SW1.p1', 'BB1.d1');
    lab.plug('SW1.p3', 'BB1.d5');
    lab.plug('RB.1', 'BB1.e5');
    lab.plug('RB.2', 'BB1.e15');
    lab.plug('Q1.b', 'BB1.d15');
    lab.setParameter('SW1', 'pressed', pressed);
    return lab;
  }

  it('is off while the base is not driven', async () => {
    const run = await simulate(await build(false));
    expect(run.result.status).toBe('completed');
    const circuit = '2N3904 switch, button released';
    const ib = run.current('Q1.b');
    const ic = run.current('Q1.c');
    const vcb = run.voltageBetween('Q1.c', 'Q1.b');
    // The open contact is modelled with 1 GΩ: a few nanoamperes reach the base and are amplified.
    // The load stays off: microamperes instead of the 8.9 mA of the switched-on state.
    recorder.check({ circuit, quantity: 'collector current (off state)', unit: 'A', reference: 'cut-off: below 5 µA', expected: 0, actual: ic, tolerance: 5e-6, absolute: true });
    recorder.check({ circuit, quantity: 'collector voltage', unit: 'V', reference: '≈ supply voltage', expected: 9, actual: run.voltageBetween('Q1.c', 'Q1.e'), tolerance: 1e-3 });
    // Forward-active gain law with the Early effect: Ic = βF·(1 + Vcb/VAF)·Ib (βF = 150, VAF = 100 V).
    recorder.check({ circuit, quantity: 'leakage current gain Ic/Ib', unit: '', reference: 'βF·(1+Vcb/VAF)', expected: 150 * (1 + vcb / 100), actual: ic / ib, tolerance: 0.02 });
  });

  it('saturates when the base is driven through 10 kΩ', async () => {
    const run = await simulate(await build(true));
    expect(run.result.status).toBe('completed');
    const circuit = '2N3904 switch, RB = 10 kΩ, RC = 1 kΩ on 9 V';
    const vbe = run.voltageBetween('Q1.b', 'Q1.e');
    const vce = run.voltageBetween('Q1.c', 'Q1.e');
    const supply = run.voltageBetween('BT1.pos', 'BT1.neg');
    const ib = run.current('Q1.b');
    const ic = run.current('Q1.c');
    const ie = run.current('Q1.e');

    // Hand calculation with the usual estimates V_BE ≈ 0.7 V and V_CE(sat) ≈ 0.1 V.
    recorder.check({ circuit, quantity: 'base current', unit: 'A', reference: '(9 V − 0.7 V)/10 kΩ, hand estimate', expected: (9 - 0.7) / 10_000, actual: ib, tolerance: 0.03 });
    recorder.check({ circuit, quantity: 'collector current', unit: 'A', reference: '(9 V − 0.1 V)/1 kΩ, hand estimate', expected: (9 - 0.1) / 1_000, actual: ic, tolerance: 0.03 });
    expect(vbe).toBeGreaterThan(0.6);
    expect(vbe).toBeLessThan(0.8);
    expect(vce).toBeGreaterThan(0);
    expect(vce).toBeLessThan(0.3);
    // The forced gain is far below the transistor's gain: it is saturated.
    expect(ic / ib).toBeLessThan(20);
    // Kirchhoff: the emitter carries base plus collector current; the load obeys Ohm's law.
    recorder.check({ circuit, quantity: 'KCL residual at the transistor', unit: 'A', reference: 'Ib+Ic+Ie = 0', expected: 0, actual: ib + ic + ie, tolerance: 1e-9, absolute: true });
    recorder.check({ circuit, quantity: 'collector current from the load line', unit: 'A', reference: '(Vsupply − Vce)/RC with the simulated voltages', expected: (supply - vce) / 1_000, actual: ic, tolerance: 1e-6 });
  });
});
