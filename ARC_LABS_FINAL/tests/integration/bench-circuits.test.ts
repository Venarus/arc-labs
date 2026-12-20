/**
 * Representative bench circuits, built from the real library with the core's commands and solved
 * by the real simulation engine — and what the instruments on the bench then show on their
 * screens in the 3D view.
 *
 * Every electrical value is compared with an independent calculation (a closed formula or a
 * bisection of the circuit equation, tests/support/analytic.ts). The screen content is computed
 * with the same function the application uses to draw the screens (integration/simulation/displays.ts),
 * so a reading that is asserted here is the reading a user sees.
 *
 * The comparisons are recorded for ACCURACY_REPORT.md (tests/accuracy/results/bench-circuits.json).
 */
import { readLibraryExtension } from '@notreda/components';
import type { SimulationAnalysis } from '@notreda/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { displayContent, meterReading, type DisplayContent, type MultimeterContent, type OscilloscopeContent, type SupplyContent } from '../../apps/desktop/src/integration/simulation/displays';
import { paintDisplay, type Painter } from '../../apps/desktop/src/integration/simulation/displayPainter';
import { diodeLoopCurrent, relativeError } from '../support/analytic';
import { Lab, simulate, type LabRun } from '../support/lab';
import { createRecorder } from '../support/record';

const recorder = createRecorder('bench-circuits', 'Tezgah devreleri: ölçü aletleri, etkileşimli parçalar ve temel devreler');
afterAll(() => recorder.flush());

/** Typical red LED of the engine's colour table (20 mA operating point); a segment of the display is the same junction. */
const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };
const BATTERY_9V = { voltage: 9, resistance: 1.7 };
const METER = { inputResistance: 10e6, shuntResistance: 0.1 };

const parallel = (a: number, b: number): number => (a * b) / (a + b);

/** What the screen of a component shows for a run, computed the way the application computes it. */
function screenOf(run: LabRun, reference: string, simulated = true): DisplayContent | null {
  const component = run.lab.component(reference);
  const definition = run.lab.library.get(component.definitionId);
  const display = readLibraryExtension(definition)?.display;
  if (!display) throw new Error(`${reference} has no screen`);
  const defaults = Object.fromEntries(definition.parameters.map((parameter) => [parameter.id, parameter.default]));
  return displayContent(display, { ...defaults, ...component.parameters }, simulated ? run.quantities(reference) : null);
}

const meterScreen = (run: LabRun, reference = 'MM1'): MultimeterContent => {
  const content = screenOf(run, reference);
  if (content?.kind !== 'multimeter') throw new Error(`${reference} shows no multimeter reading`);
  return content;
};

/** Texts a painter writes on the canvas, in order: what a user can read on the screen. */
function paintedTexts(content: DisplayContent): string[] {
  const texts: string[] = [];
  const calls = new Proxy(
    {},
    {
      get: (_target, name) => (name === 'fillText' ? (text: string) => texts.push(text) : () => undefined),
      set: () => true,
    },
  ) as unknown as Painter;
  paintDisplay(calls, 320, 160, content);
  return texts;
}

describe('battery and multimeter', () => {
  async function battery(): Promise<Lab> {
    const lab = await Lab.create('Pil ve multimetre');
    lab.add('battery-9v');
    lab.add('instrument-multimeter');
    return lab;
  }

  it('shows the battery voltage when the probes are across the terminals', async () => {
    const lab = await battery();
    lab.wire('MM1.v', 'BT1.pos');
    lab.wire('MM1.com', 'BT1.neg');
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');

    // The meter loads the battery with its 10 MΩ input: V = E · Rm / (Rm + Ri).
    const expected = (BATTERY_9V.voltage * METER.inputResistance) / (METER.inputResistance + BATTERY_9V.resistance);
    const reading = Number(run.quantities('MM1').reading);
    recorder.check({ circuit: 'Pil + multimetre (DC V)', quantity: 'Okunan gerilim', unit: 'V', reference: 'E·Rm/(Rm+Ri)', expected, actual: reading, tolerance: 1e-9 });
    expect(run.quantities('MM1')).toMatchObject({ mode: 'dc-voltage', unit: 'V', overload: false, warning: '' });

    const screen = meterScreen(run);
    expect(screen).toMatchObject({ digits: '9.000', unit: 'V', mode: 'DC', note: null });
    expect(paintedTexts(screen)).toEqual(['DC', 'V', '9.000']);
    // No instrument warning accompanies a correct measurement.
    expect(run.codes().filter((code) => code.startsWith('INSTRUMENT_'))).toEqual([]);
  });

  it('shows a negative reading with the probes reversed and nothing at all when switched off', async () => {
    const lab = await battery();
    lab.wire('MM1.v', 'BT1.neg');
    lab.wire('MM1.com', 'BT1.pos');
    const reversed = await simulate(lab);
    expect(Number(reversed.quantities('MM1').reading)).toBeCloseTo(-9, 5);
    expect(meterScreen(reversed)).toMatchObject({ digits: '-9.000', unit: 'V' });

    lab.setParameter('MM1', 'mode', 'off');
    const off = await simulate(lab);
    // The selector at "off": the screen stays dark - no picture is drawn.
    expect(screenOf(off, 'MM1')).toBeNull();
  });

  it('shows dashes instead of a number while no simulation result exists', async () => {
    const lab = await battery();
    lab.wire('MM1.v', 'BT1.pos');
    lab.wire('MM1.com', 'BT1.neg');
    const run = await simulate(lab);
    const idle = screenOf(run, 'MM1', false);
    expect(idle).toMatchObject({ kind: 'multimeter', digits: '----', unit: 'V', note: 'SİMÜLASYON KAPALI' });
  });

  it('measures the current of a series circuit through the current jack', async () => {
    const lab = await battery();
    lab.add('resistor-axial', { parameters: { resistance: 1000 } });
    lab.setParameter('MM1', 'mode', 'dc-current');
    lab.wire('BT1.pos', 'R1.1');
    lab.wire('R1.2', 'MM1.a');
    lab.wire('MM1.com', 'BT1.neg');
    const run = await simulate(lab);
    const expected = BATTERY_9V.voltage / (BATTERY_9V.resistance + 1000 + METER.shuntResistance);
    recorder.check({ circuit: 'Pil + 1 kΩ + multimetre (DC A, seri)', quantity: 'Okunan akım', unit: 'A', reference: 'E/(Ri+R+Rşönt)', expected, actual: Number(run.quantities('MM1').reading), tolerance: 1e-9 });
    expect(relativeError(Math.abs(run.current('R1.1')), expected)).toBeLessThan(1e-9);
    expect(meterScreen(run)).toMatchObject({ digits: '8.984', unit: 'mA', mode: 'DC', note: null });
  });

  it('measures a resistor, beeps on a closed contact and shows OL on an open one', async () => {
    const lab = await Lab.create('Direnç ve süreklilik');
    lab.add('instrument-multimeter', { parameters: { mode: 'resistance' } });
    lab.add('resistor-axial', { parameters: { resistance: 4700 } });
    lab.add('button-tactile-6mm');
    lab.wire('MM1.v', 'R1.1');
    lab.wire('MM1.com', 'R1.2');
    const resistance = await simulate(lab);
    recorder.check({ circuit: 'Multimetre (Ω) + 4,7 kΩ', quantity: 'Okunan direnç', unit: 'Ω', reference: 'R', expected: 4700, actual: Number(resistance.quantities('MM1').reading), tolerance: 1e-6 });
    expect(meterScreen(resistance)).toMatchObject({ digits: '4.700', unit: 'kΩ', mode: 'Ω' });

    // Continuity across the push button: open -> OL, pressed -> 0.1 Ω of the contact and the beeper.
    lab.session.dispatch({ type: 'connectivity/disconnect-pin', pin: lab.pin('MM1.v') });
    lab.session.dispatch({ type: 'connectivity/disconnect-pin', pin: lab.pin('MM1.com') });
    lab.wire('MM1.v', 'SW1.p1');
    lab.wire('MM1.com', 'SW1.p3');
    lab.setParameter('MM1', 'mode', 'continuity');
    const open = await simulate(lab);
    expect(meterScreen(open)).toMatchObject({ digits: 'OL', beep: false });
    lab.setParameter('SW1', 'pressed', true);
    const closed = await simulate(lab);
    recorder.check({ circuit: 'Multimetre (süreklilik) + basılı buton', quantity: 'Okunan direnç', unit: 'Ω', reference: 'kontak direnci', expected: 0.1, actual: Number(closed.quantities('MM1').reading), tolerance: 1e-6 });
    expect(meterScreen(closed)).toMatchObject({ digits: '0.100', unit: 'Ω', beep: true });
    expect(paintedTexts(meterScreen(closed))).toContain('•)))');
  });

  it('says in Turkish what is wrong when the instrument is connected or set wrongly', async () => {
    // One probe in the air.
    const floating = await battery();
    floating.wire('MM1.v', 'BT1.pos');
    const first = await simulate(floating);
    expect(first.quantities('MM1').warning).toBe('not-connected');
    expect(meterScreen(first).note).toBe('PROBLAR BAĞLI DEĞİL');
    const diagnostic = first.result.diagnostics.find((entry) => entry.code === 'INSTRUMENT_NOT_CONNECTED');
    expect(diagnostic).toMatchObject({ severity: 'warning', componentId: floating.component('MM1').id });
    expect(diagnostic?.message).toBe('MM1: ölçü aletinin probları devreye bağlı değil. COM ucunu ve ölçüm ucunu ölçülecek iki noktaya bağlayın.');

    // Red probe in the current jack while the selector is on volts: the shunt shorts the battery.
    const shorted = await battery();
    shorted.wire('MM1.a', 'BT1.pos');
    shorted.wire('MM1.com', 'BT1.neg');
    const second = await simulate(shorted);
    expect(second.quantities('MM1').warning).toBe('probe-in-current-jack');
    expect(meterScreen(second).note).toBe('PROB A GİRİŞİNDE');
    expect(second.codes()).toContain('INSTRUMENT_PROBE_IN_CURRENT_JACK');
    // The short-circuit current is real and is computed: E / (Ri + Rşönt).
    const shortCurrent = BATTERY_9V.voltage / (BATTERY_9V.resistance + METER.shuntResistance);
    recorder.check({ circuit: 'Pil + multimetre (yanlış: prob A girişinde)', quantity: 'Kısa devre akımı', unit: 'A', reference: 'E/(Ri+Rşönt)', expected: shortCurrent, actual: Math.abs(Number(second.quantities('MM1').shuntCurrent)), tolerance: 1e-9 });

    // Selector on amperes, probe still in the voltage jack.
    const wrongJack = await battery();
    wrongJack.setParameter('MM1', 'mode', 'dc-current');
    wrongJack.wire('MM1.v', 'BT1.pos');
    wrongJack.wire('MM1.com', 'BT1.neg');
    const third = await simulate(wrongJack);
    expect(third.quantities('MM1').warning).toBe('current-jack-open');
    expect(meterScreen(third).note).toBe('A GİRİŞİ BOŞ');
    expect(third.result.diagnostics.find((entry) => entry.code === 'INSTRUMENT_CURRENT_JACK_OPEN')?.message).toContain('seri bağlanmalıdır');
  });

  it('formats readings like an autoranging meter', () => {
    expect(meterReading(8.9999985, 'V')).toEqual({ digits: '9.000', unit: 'V' });
    expect(meterReading(0.3512, 'V')).toEqual({ digits: '351.2', unit: 'mV' });
    expect(meterReading(-12.34, 'V')).toEqual({ digits: '-12.34', unit: 'V' });
    expect(meterReading(0.000152, 'A')).toEqual({ digits: '152.0', unit: 'µA' });
    expect(meterReading(2.2e6, 'Ω')).toEqual({ digits: '2.200', unit: 'MΩ' });
    expect(meterReading(50, 'Hz')).toEqual({ digits: '50.00', unit: 'Hz' });
    expect(meterReading(-0.00004, 'V')).toEqual({ digits: '-0.040', unit: 'mV' });
    expect(meterReading(4700, 'Ω')).toEqual({ digits: '4.700', unit: 'kΩ' });
    expect(meterReading(999.96, 'Ω')).toEqual({ digits: '1.000', unit: 'kΩ' });
    expect(meterReading(-1e-9, 'V')).toEqual({ digits: '0.000', unit: 'mV' });
  });
});

describe('light: battery, resistor, LED, push button and seven-segment display', () => {
  it('drives an LED with the analytically expected current across two breadboards', async () => {
    const lab = await Lab.create('İki breadboard');
    lab.add('breadboard-half-400');
    lab.add('breadboard-half-400');
    lab.add('battery-9v');
    lab.add('resistor-axial', { parameters: { resistance: 330 } });
    lab.add('led-5mm');
    lab.wire('BT1.pos', 'BB1.a1');
    lab.plug('R1.1', 'BB1.c1');
    lab.plug('R1.2', 'BB1.c5');
    // A jumper from the first board to the second, the LED on the second, and back to the battery.
    lab.wire('BB1.e5', 'BB2.a3');
    lab.plug('D1.anode', 'BB2.c3');
    lab.plug('D1.cathode', 'BB2.c7');
    lab.wire('BB2.e7', 'BT1.neg');

    // The strips of the two boards are separate conductors that the jumper joins.
    expect(lab.sameNet('R1.2', 'D1.anode')).toBe(true);
    expect(lab.sameNet('BB1.a3', 'BB2.a3')).toBe(false);
    expect(lab.sameNet('R1.1', 'R1.2')).toBe(false);

    const run = await simulate(lab);
    const expected = diodeLoopCurrent(BATTERY_9V.voltage, BATTERY_9V.resistance + 330, RED_LED);
    recorder.check({ circuit: 'Pil + 330 Ω + LED (iki breadboard)', quantity: 'LED akımı', unit: 'A', reference: 'Shockley + KVL (ikiye bölme)', expected, actual: run.current('D1.anode'), tolerance: 1e-3 });
    recorder.check({ circuit: 'Pil + 330 Ω + LED (iki breadboard)', quantity: 'Direnç gerilimi', unit: 'V', reference: 'I·R', expected: expected * 330, actual: run.voltageBetween('R1.1', 'R1.2'), tolerance: 1e-3 });
    expect(Number(run.quantities('D1').brightness)).toBeCloseTo(Math.min(1, expected / 0.02), 3);
  });

  it('lights the LED only while the push button is pressed', async () => {
    const lab = await Lab.create('Butonlu LED');
    lab.add('battery-9v');
    lab.add('button-tactile-6mm');
    lab.add('resistor-axial', { parameters: { resistance: 470 } });
    lab.add('led-5mm');
    lab.wire('BT1.pos', 'SW1.p1');
    lab.wire('SW1.p3', 'R1.1');
    lab.wire('R1.2', 'D1.anode');
    lab.wire('D1.cathode', 'BT1.neg');

    const released = await simulate(lab);
    expect(Math.abs(released.current('D1.anode'))).toBeLessThan(1e-6);
    expect(Number(released.quantities('D1').brightness)).toBeLessThan(1e-4);

    // What a click on the cap in the 3D view does: the parameter "pressed" is set.
    lab.setParameter('SW1', 'pressed', true);
    const pressed = await simulate(lab);
    const expected = diodeLoopCurrent(BATTERY_9V.voltage, BATTERY_9V.resistance + 0.1 + 470, RED_LED);
    recorder.check({ circuit: 'Pil + buton + 470 Ω + LED', quantity: 'LED akımı (basılı)', unit: 'A', reference: 'Shockley + KVL (ikiye bölme)', expected, actual: pressed.current('D1.anode'), tolerance: 1e-3 });
    expect(pressed.quantities('SW1')).toMatchObject({ closed: true, pressed: true });
    expect(Number(pressed.quantities('D1').brightness)).toBeGreaterThan(0.6);

    lab.setParameter('SW1', 'pressed', false);
    const again = await simulate(lab);
    expect(Number(again.quantities('D1').brightness)).toBeLessThan(1e-4);
  });

  it('shows a 7 on the seven-segment display with the computed segment currents', async () => {
    const lab = await Lab.create('Yedi parçalı gösterge');
    lab.add('battery-9v');
    lab.add('display-7segment-056');
    // Segments a, b and c, each through its own 330 Ω resistor; common cathode to the negative terminal.
    for (const [index, pin] of ['p7', 'p6', 'p4'].entries()) {
      lab.add('resistor-axial', { parameters: { resistance: 330 } });
      lab.wire('BT1.pos', `R${index + 1}.1`);
      lab.wire(`R${index + 1}.2`, `DS1.${pin}`);
    }
    lab.wire('DS1.p3', 'BT1.neg');
    const run = await simulate(lab);
    // Three equal branches share the internal resistance of the battery: E = I·(3·Ri + R) + V_LED(I).
    const expected = diodeLoopCurrent(BATTERY_9V.voltage, 3 * BATTERY_9V.resistance + 330, RED_LED);
    for (const resistor of ['R1', 'R2', 'R3']) {
      recorder.check({ circuit: 'Yedi parçalı gösterge "7"', quantity: `Parça akımı (${resistor})`, unit: 'A', reference: 'Shockley + KVL, üç eş kol', expected, actual: Math.abs(run.current(`${resistor}.1`)), tolerance: 1e-3 });
    }
    const state = run.quantities('DS1');
    expect(state.character).toBe('7');
    for (const segment of ['a', 'b', 'c']) expect(Number(state[`segment_${segment}`])).toBeCloseTo(Math.min(1, expected / 0.02), 3);
    for (const segment of ['d', 'e', 'f', 'g', 'dp']) expect(Number(state[`segment_${segment}`] ?? 0)).toBe(0);
  });
});

describe('potentiometer', () => {
  it('divides the battery voltage in proportion to the position of its shaft', async () => {
    const lab = await Lab.create('Potansiyometre');
    lab.add('battery-9v');
    lab.add('potentiometer-rotary-9mm');
    lab.add('instrument-multimeter');
    lab.wire('BT1.pos', 'RV1.p3');
    lab.wire('BT1.neg', 'RV1.p1');
    lab.wire('MM1.v', 'RV1.p2');
    lab.wire('MM1.com', 'RV1.p1');
    const total = 10_000;
    const shown: string[] = [];
    for (const position of [0.25, 0.5, 0.9]) {
      // What dragging the shaft in the 3D view does: the parameter "position" is set.
      lab.setParameter('RV1', 'position', position);
      const run = await simulate(lab);
      const lower = parallel(total * position, METER.inputResistance);
      const expected = (BATTERY_9V.voltage * lower) / (lower + total * (1 - position) + BATTERY_9V.resistance);
      recorder.check({ circuit: `Potansiyometre bölücü (konum ${position})`, quantity: 'Kol gerilimi', unit: 'V', reference: 'E·(xR∥Rm)/((xR∥Rm)+(1−x)R+Ri)', expected, actual: Number(run.quantities('MM1').reading), tolerance: 1e-8 });
      // The shaft of the model is drawn at the angle of the parameter: -140° .. +140°.
      expect(Number(run.quantities('RV1').positionDeg)).toBeCloseTo(-140 + 280 * position, 6);
      shown.push(`${meterScreen(run).digits} ${meterScreen(run).unit}`);
    }
    expect(shown).toEqual(['2.249 V', '4.498 V', '8.098 V']);
  });
});

describe('motors', () => {
  it('runs the 130 motor at the operating points of its data sheet', async () => {
    // Mabuchi FA-130RA-2270 at 1.5 V (the part the model stands for): no load 9100 r/min and 0.20 A;
    // maximum efficiency 6990 r/min and 0.66 A at 0.59 mN·m (0.43 W); stall 2.55 mN·m and 2.20 A.
    const rpm = (speed: number): number => (speed * 60) / (2 * Math.PI);
    const at = async (loadTorque: number) => {
      const lab = await Lab.create('DC motor veri sayfası');
      lab.add('power-supply-lab', { parameters: { voltage: 1.5, currentLimit: 5, outputEnabled: true } });
      lab.add('motor-dc-130', { parameters: { loadTorque } });
      lab.wire('PS1.pos', 'M1.pos');
      lab.wire('PS1.neg', 'M1.neg');
      return simulate(lab);
    };
    const free = await at(0);
    recorder.check({ circuit: 'DC motor (FA-130RA-2270), 1,5 V boşta', quantity: 'Devir', unit: 'dev/dk', reference: 'Mabuchi veri sayfası: 9100 dev/dk', expected: 9100, actual: rpm(Number(free.quantities('M1').motorSpeed)), tolerance: 0.01 });
    recorder.check({ circuit: 'DC motor (FA-130RA-2270), 1,5 V boşta', quantity: 'Akım', unit: 'A', reference: 'Mabuchi veri sayfası: 0,20 A', expected: 0.2, actual: free.current('M1.pos'), tolerance: 0.01 });
    expect(free.quantities('M1')).toMatchObject({ running: true, stalled: false, motorDirection: 1 });

    const efficient = await at(0.59e-3);
    const speed = Number(efficient.quantities('M1').motorSpeed);
    recorder.check({ circuit: 'DC motor (FA-130RA-2270), 1,5 V, 0,59 mN·m yük', quantity: 'Devir', unit: 'dev/dk', reference: 'Mabuchi veri sayfası: 6990 dev/dk', expected: 6990, actual: rpm(speed), tolerance: 0.015 });
    recorder.check({ circuit: 'DC motor (FA-130RA-2270), 1,5 V, 0,59 mN·m yük', quantity: 'Akım', unit: 'A', reference: 'Mabuchi veri sayfası: 0,66 A', expected: 0.66, actual: efficient.current('M1.pos'), tolerance: 0.015 });
    recorder.check({ circuit: 'DC motor (FA-130RA-2270), 1,5 V, 0,59 mN·m yük', quantity: 'Mil gücü', unit: 'W', reference: 'Mabuchi veri sayfası: 0,43 W', expected: 0.43, actual: 0.59e-3 * speed, tolerance: 0.02 });

    // A load above the stall torque (2.55 mN·m): the shaft stands still and the winding alone limits the current.
    const stalled = await at(3e-3);
    recorder.check({ circuit: 'DC motor (FA-130RA-2270), 1,5 V, kilitli rotor', quantity: 'Akım', unit: 'A', reference: 'Mabuchi veri sayfası: 2,20 A', expected: 2.2, actual: stalled.current('M1.pos'), tolerance: 0.01 });
    expect(stalled.quantities('M1')).toMatchObject({ running: false, stalled: true, motorSpeed: 0, motorDirection: 0 });
    // Just below the stall torque the shaft still turns.
    expect((await at(2.4e-3)).quantities('M1')).toMatchObject({ running: true, stalled: false });
  });

  it('runs a DC motor from two cells at the speed the motor equations give', async () => {
    const lab = await Lab.create('DC motor');
    lab.add('battery-aa');
    lab.add('battery-aa');
    lab.add('motor-dc-130');
    lab.wire('BT1.pos', 'M1.pos');
    lab.wire('BT1.neg', 'BT2.pos');
    lab.wire('BT2.neg', 'M1.neg');
    const run = await simulate(lab);
    // Constant friction torque: k_t·I = T_s at any speed, and E = I·(Ri + R) + k_e·ω.
    const motor = { resistance: 0.68, torqueConstant: 1.275e-3, backEmfConstant: 1.4313e-3, frictionTorque: 2.55e-4 };
    const source = { voltage: 3.0, resistance: 0.3 };
    const current = motor.frictionTorque / motor.torqueConstant;
    const speed = (source.voltage - current * (source.resistance + motor.resistance)) / motor.backEmfConstant;
    recorder.check({ circuit: '2×AA + DC motor', quantity: 'Açısal hız', unit: 'rad/s', reference: '(E − I₀·(Ri+R))/k_e', expected: speed, actual: Number(run.quantities('M1').motorSpeed), tolerance: 1e-6 });
    recorder.check({ circuit: '2×AA + DC motor', quantity: 'Motor akımı', unit: 'A', reference: 'I₀ = T_s/k_t', expected: current, actual: run.current('M1.pos'), tolerance: 1e-6 });
    expect(run.quantities('M1')).toMatchObject({ running: true, motorDirection: 1 });

    // Reversed supply: the shaft turns the other way at the same speed.
    const reversed = await Lab.create('DC motor ters');
    reversed.add('battery-aa');
    reversed.add('battery-aa');
    reversed.add('motor-dc-130');
    reversed.wire('BT1.pos', 'M1.neg');
    reversed.wire('BT1.neg', 'BT2.pos');
    reversed.wire('BT2.neg', 'M1.pos');
    const back = await simulate(reversed);
    expect(Number(back.quantities('M1').motorSpeed)).toBeCloseTo(-speed, 3);
    expect(back.quantities('M1').motorDirection).toBe(-1);
  });

  it('turns the horn of a servo to the angle of the pulse width', async () => {
    const lab = await Lab.create('Servo');
    lab.add('power-supply-lab', { parameters: { voltage: 5, outputEnabled: true } });
    lab.add('instrument-function-generator', { parameters: { waveform: 'square', dial: 4, range: '100', amplitude: 2.5, offset: 2.5 } });
    lab.add('motor-servo-sg90');
    lab.wire('PS1.pos', 'M1.vcc');
    lab.wire('PS1.neg', 'M1.gnd');
    lab.wire('FG1.out', 'M1.signal');
    lab.wire('FG1.gnd', 'M1.gnd');
    // A 400 Hz square wave between 0 V and 5 V: pulses of 1.25 ms.
    const analysis: SimulationAnalysis = { type: 'transient', stopTime: 0.5, timeStep: 2e-5 };
    const run = await simulate(lab, analysis);
    expect(run.result.status).toBe('completed');
    const pulse = 0.5 / 400;
    const expected = -90 + ((pulse - 0.5e-3) / (2.4e-3 - 0.5e-3)) * 180;
    recorder.check({ circuit: 'Servo + 400 Hz kare dalga', quantity: 'Kol açısı', unit: '°', reference: '−90 + (t_darbe − 0,5 ms)/(1,9 ms)·180', expected, actual: Number(run.quantities('M1').angleDeg), tolerance: 0.5, absolute: true });
  }, 60_000);
});

describe('RC charging', () => {
  it('charges a capacitor through a resistor along the exponential curve', async () => {
    const lab = await Lab.create('RC şarj');
    lab.add('battery-9v');
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    lab.add('capacitor-electrolytic-radial', { parameters: { capacitance: 100e-6 } });
    lab.wire('BT1.pos', 'R1.1');
    lab.wire('R1.2', 'C1.pos');
    lab.wire('C1.neg', 'BT1.neg');
    const analysis: SimulationAnalysis = { type: 'transient', stopTime: 3, timeStep: 5e-3 };
    const run = await simulate(lab, analysis, { transientStart: 'zero-state' });
    expect(run.result.status).toBe('completed');
    const times = run.result.sweep?.values ?? [];
    const positive = run.series('C1.pos');
    const negative = run.series('C1.neg');
    expect(times.length).toBeGreaterThan(500);

    // The capacitor of the library has 0.5 Ω of series resistance: τ = (Ri + R + ESR)·C.
    const esr = 0.5;
    const resistance = BATTERY_9V.resistance + 10_000 + esr;
    const tau = resistance * 100e-6;
    for (const moment of [0.25, 0.5, 1, 2, 3]) {
      const index = times.findIndex((time) => time >= moment - 1e-9);
      const time = times[index] as number;
      // Across the terminals: the capacitor voltage plus the drop across its series resistance.
      const expected = BATTERY_9V.voltage * (1 - ((resistance - esr) / resistance) * Math.exp(-time / tau));
      recorder.check({ circuit: 'RC şarj (10 kΩ, 100 µF)', quantity: `Kondansatör gerilimi, t = ${moment} s`, unit: 'V', reference: 'E·(1 − e^(−t/τ)), τ = (Ri+R+ESR)·C', expected, actual: (positive[index] as number) - (negative[index] as number), tolerance: 2e-3 });
    }
  }, 60_000);
});

describe('oscilloscope and function generator', () => {
  async function scope(): Promise<Lab> {
    const lab = await Lab.create('Osiloskop ve fonksiyon üreteci');
    lab.add('instrument-function-generator', { parameters: { waveform: 'sine', dial: 1, range: '1000', amplitude: 1 } });
    lab.add('instrument-oscilloscope');
    lab.wire('FG1.out', 'OSC1.ch1');
    lab.wire('FG1.gnd', 'OSC1.gnd');
    return lab;
  }
  const analysis: SimulationAnalysis = { type: 'transient', stopTime: 0.03, timeStep: 1e-5 };
  const scopeScreen = (run: LabRun): OscilloscopeContent => {
    const content = screenOf(run, 'OSC1');
    if (content?.kind !== 'oscilloscope') throw new Error('no oscilloscope picture');
    return content;
  };

  it('shows the generated sine wave with its amplitude and frequency', async () => {
    const run = await simulate(await scope(), analysis);
    expect(run.result.status).toBe('completed');
    const state = run.quantities('OSC1');
    // 1 V of amplitude behind 50 Ω into the 1 MΩ input of the oscilloscope.
    const expectedVpp = (2 * 1e6) / (1e6 + 50);
    recorder.check({ circuit: 'Fonksiyon üreteci (1 kHz sinüs) + osiloskop', quantity: 'Tepe-tepe gerilim', unit: 'V', reference: '2·A·Rg/(Rg+Rç)', expected: expectedVpp, actual: Number(state.vpp1), tolerance: 5e-3 });
    recorder.check({ circuit: 'Fonksiyon üreteci (1 kHz sinüs) + osiloskop', quantity: 'Frekans', unit: 'Hz', reference: 'kadran × kademe', expected: 1000, actual: Number(state.freq1), tolerance: 5e-3 });

    const screen = scopeScreen(run);
    expect(screen.scales).toEqual(['CH1 1 V/böl', 'CH2 1 V/böl']);
    expect(screen.timeBase).toBe('1 ms/böl');
    expect(screen.note).toBeNull();
    // Channel 1 carries the signal; channel 2 is not connected and draws nothing.
    const trace = screen.traces[0] as number[];
    expect(trace).toHaveLength(120);
    expect(screen.traces[1]).toBeNull();
    // 2 V peak to peak at 1 V per division: two divisions, 32 counts each, centred on the screen.
    expect(Math.max(...trace) - Math.min(...trace)).toBeGreaterThanOrEqual(62);
    expect(Math.max(...trace) - Math.min(...trace)).toBeLessThanOrEqual(65);
    expect(Math.abs((Math.max(...trace) + Math.min(...trace)) / 2 - 128)).toBeLessThanOrEqual(1.5);
    // 1 kHz at 1 ms per division: ten periods across the screen - twenty zero crossings.
    const crossings = trace.filter((value, index) => index > 0 && value >= 128 !== (trace[index - 1] as number) >= 128).length;
    expect(crossings).toBeGreaterThanOrEqual(18);
    expect(crossings).toBeLessThanOrEqual(20);
    expect(screen.readouts[0]).toMatch(/^CH1 {2}Vpp 2 V {2}Ort 0 V {2}f 1 kHz$/);
    expect(screen.readouts[1]).toBe('CH2 —');
    expect(paintedTexts(screen)).toEqual(expect.arrayContaining(['CH1 1 V/böl', '1 ms/böl', screen.readouts[0]]));
  }, 60_000);

  it('follows the knobs: volts per division scales the trace, a square wave looks square', async () => {
    const lab = await scope();
    // What turning the CH1 knob in the 3D view does.
    lab.setParameter('OSC1', 'voltsDiv1', '0.5');
    lab.setParameter('FG1', 'waveform', 'square');
    const run = await simulate(lab, analysis);
    const screen = scopeScreen(run);
    const trace = screen.traces[0] as number[];
    expect(screen.scales[0]).toBe('CH1 500 mV/böl');
    // The same 2 V now cover four divisions.
    expect(Math.max(...trace) - Math.min(...trace)).toBeGreaterThanOrEqual(125);
    expect(Math.max(...trace) - Math.min(...trace)).toBeLessThanOrEqual(129);
    // A square wave spends its time at the two levels, not between them.
    const atLevels = trace.filter((value) => Math.abs(value - Math.max(...trace)) <= 3 || Math.abs(value - Math.min(...trace)) <= 3).length;
    expect(atLevels / trace.length).toBeGreaterThan(0.8);
    // The generator shows what it is set to.
    expect(screenOf(run, 'FG1')).toMatchObject({ kind: 'function-generator', waveform: 'square', frequency: '1 kHz', amplitude: '1 V tepe', output: true, outputLabel: 'ÇIKIŞ AÇIK' });
  }, 60_000);

  it('shows an empty graticule and says so when no channel is connected or nothing is simulated', async () => {
    const lab = await Lab.create('Boş osiloskop');
    lab.add('instrument-oscilloscope');
    lab.add('battery-9v');
    lab.add('resistor-axial');
    lab.wire('BT1.pos', 'R1.1');
    lab.wire('R1.2', 'BT1.neg');
    const run = await simulate(lab);
    expect(scopeScreen(run)).toMatchObject({ traces: [null, null], note: 'KANAL BAĞLI DEĞİL' });
    expect(screenOf(run, 'OSC1', false)).toMatchObject({ traces: [null, null], note: 'SİMÜLASYON KAPALI', status: '' });
  });
});

describe('laboratory power supply', () => {
  it('shows the output voltage and current, and the red CC mark when it limits the current', async () => {
    const lab = await Lab.create('Güç kaynağı');
    lab.add('power-supply-lab', { parameters: { voltage: 12, currentLimit: 1, outputEnabled: true } });
    lab.add('resistor-axial', { parameters: { resistance: 100 } });
    lab.wire('PS1.pos', 'R1.1');
    lab.wire('R1.2', 'PS1.neg');
    const supplyScreen = (run: LabRun): SupplyContent => screenOf(run, 'PS1') as SupplyContent;

    const constantVoltage = await simulate(lab);
    recorder.check({ circuit: 'Güç kaynağı 12 V + 100 Ω (CV)', quantity: 'Çıkış akımı', unit: 'A', reference: 'V/R', expected: 0.12, actual: Number(constantVoltage.quantities('PS1').outputCurrent), tolerance: 1e-9 });
    expect(supplyScreen(constantVoltage)).toEqual({ kind: 'power-supply', voltage: '12.00 V', current: '0.120 A', mode: 'CV', limiting: false });

    // A limit of 50 mA: the supply lowers its voltage to V = I_limit · R.
    lab.setParameter('PS1', 'currentLimit', 0.05);
    const constantCurrent = await simulate(lab);
    recorder.check({ circuit: 'Güç kaynağı 12 V + 100 Ω (CC, 50 mA)', quantity: 'Çıkış gerilimi', unit: 'V', reference: 'I_sınır·R', expected: 5, actual: Number(constantCurrent.quantities('PS1').outputVoltage), tolerance: 1e-6 });
    expect(supplyScreen(constantCurrent)).toEqual({ kind: 'power-supply', voltage: '5.00 V', current: '0.050 A', mode: 'CC', limiting: true });

    lab.setParameter('PS1', 'outputEnabled', false);
    const off = await simulate(lab);
    expect(supplyScreen(off)).toMatchObject({ voltage: '0.00 V', mode: 'KAPALI' });
    // Without a result the supply shows what it is set to, marked as a setting.
    expect(screenOf(constantVoltage, 'PS1', false)).toMatchObject({ voltage: '12.00 V', mode: 'KAPALI' });
  });
});

describe('character LCD', () => {
  const hex = (codes: number[]): string => codes.map((code) => code.toString(16).padStart(2, '0')).join('');
  const line = (text: string): number[] => Array.from(text.padEnd(16, ' '), (character) => character.charCodeAt(0));

  it('shows the characters the simulated controller holds, its own characters and the cursor; stays dark without supply', async () => {
    const lab = await Lab.create('LCD');
    lab.add('display-lcd-1602');
    const definition = lab.library.get('display-lcd-1602');
    const display = readLibraryExtension(definition)?.display;
    if (!display) throw new Error('the LCD has no screen');
    expect(display).toMatchObject({ type: 'character-lcd', columns: 16, rows: 2 });

    // No result of a simulation, or a module without backlight and contrast: the glass stays as it is.
    expect(displayContent(display, {}, null)).toBeNull();
    expect(displayContent(display, {}, { backlight: 0, contrast: 0, displayOn: true, displayCodes: hex([...line('ARC LABS'), ...line('')]) })).toBeNull();

    // A custom character 0 (a heart) and text, as the HD44780 model reports them.
    const heart = [0b00000, 0b01010, 0b11111, 0b11111, 0b01110, 0b00100, 0b00000, 0b00000];
    const cgram = [...heart, ...new Array<number>(56).fill(0)];
    const codes = [...line('ARC LABS \u0000'.replace('\u0000', String.fromCharCode(0))), ...line('V=4.98 V')];
    const content = displayContent(display, {}, { backlight: 1, contrast: 0.8, displayOn: true, cursorOn: true, cursorPosition: 24, displayCodes: hex(codes), cgram: hex(cgram) });
    if (content?.kind !== 'character-lcd') throw new Error('no LCD picture');
    expect(content.codes).toEqual(codes);
    expect(content.cgram.slice(0, 8)).toEqual(heart);
    expect(content).toMatchObject({ columns: 16, rows: 2, backlight: 1, contrast: 0.8, cursor: 24 });

    // What reaches the canvas: every printable character once, in reading order.
    const texts = paintedTexts(content);
    expect(texts.join('')).toBe('ARCLABSV=4.98V');
    // The custom character is drawn dot by dot: the 16 dots of the heart, besides the cell backgrounds and the cursor bar.
    let rectangles = 0;
    const counter = new Proxy(
      {},
      {
        get: (_target, name) => (name === 'fillRect' ? () => (rectangles += 1) : () => undefined),
        set: () => true,
      },
    ) as unknown as Painter;
    paintDisplay(counter, 512, 110, content);
    const dots = heart.reduce((sum, row) => sum + row.toString(2).replace(/0/g, '').length, 0);
    expect(dots).toBe(16);
    expect(rectangles).toBe(1 + 32 + dots + 1);

    // Display switched off by the program: backlight on, no characters.
    const blank = displayContent(display, {}, { backlight: 1, contrast: 0.8, displayOn: false, displayCodes: hex(codes) });
    if (blank?.kind !== 'character-lcd') throw new Error('no LCD picture');
    expect(blank.codes.every((code) => code === 0x20)).toBe(true);
  });
});

describe('basic analog and digital circuits', () => {
  it('amplifies by 1 + R2/R1 with an operational amplifier', async () => {
    const lab = await Lab.create('Evirmeyen yükselteç');
    lab.add('power-supply-lab', { parameters: { voltage: 9, outputEnabled: true } });
    lab.add('ic-lm358-dip8');
    lab.add('resistor-axial', { parameters: { resistance: 8000 } });
    lab.add('resistor-axial', { parameters: { resistance: 1000 } });
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    // Supply: pin 8 = V+, pin 4 = ground.
    lab.wire('PS1.pos', 'U1.p8');
    lab.wire('PS1.neg', 'U1.p4');
    // Input divider 8 kΩ / 1 kΩ: 1 V at the non-inverting input (pin 3).
    lab.wire('PS1.pos', 'R1.1');
    lab.wire('R1.2', 'R2.1');
    lab.wire('R2.2', 'PS1.neg');
    lab.wire('R1.2', 'U1.p3');
    // Feedback: output (pin 1) - R3 - inverting input (pin 2) - R4 - ground.
    lab.wire('U1.p1', 'R3.1');
    lab.wire('R3.2', 'U1.p2');
    lab.wire('U1.p2', 'R4.1');
    lab.wire('R4.2', 'PS1.neg');
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');
    const input = run.voltageBetween('U1.p3', 'PS1.neg');
    expect(input).toBeCloseTo(1, 2);
    recorder.check({ circuit: 'LM358 evirmeyen yükselteç (kazanç 2)', quantity: 'Çıkış gerilimi', unit: 'V', reference: 'V_giriş·(1 + R3/R4)', expected: 2 * input, actual: run.voltageBetween('U1.p1', 'PS1.neg'), tolerance: 5e-3 });
  });

  it('computes the truth table of an AND gate', async () => {
    const outputs: number[] = [];
    for (const [a, b] of [[false, false], [false, true], [true, false], [true, true]] as const) {
      const lab = await Lab.create('VE kapısı');
      lab.add('power-supply-lab', { parameters: { voltage: 5, outputEnabled: true } });
      lab.add('ic-74hc08-dip14');
      lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
      lab.wire('PS1.pos', 'U1.p14');
      lab.wire('PS1.neg', 'U1.p7');
      lab.wire(a ? 'PS1.pos' : 'PS1.neg', 'U1.p1');
      lab.wire(b ? 'PS1.pos' : 'PS1.neg', 'U1.p2');
      // A light load on the output (pin 3).
      lab.wire('U1.p3', 'R1.1');
      lab.wire('R1.2', 'PS1.neg');
      const run = await simulate(lab);
      expect(run.result.status).toBe('completed');
      outputs.push(run.voltageBetween('U1.p3', 'PS1.neg'));
    }
    const [low00, low01, low10, high11] = outputs as [number, number, number, number];
    for (const low of [low00, low01, low10]) expect(low).toBeLessThan(0.3);
    recorder.check({ circuit: '74HC08 VE kapısı (A = B = 1)', quantity: 'Çıkış gerilimi', unit: 'V', reference: 'lojik 1 ≈ VCC', expected: 5, actual: high11, tolerance: 0.05 });
  });
});
