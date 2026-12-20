/**
 * Digital logic and microcontroller emulation, checked against what the parts and the
 * programs define:
 *
 * - a 74HC00 NAND gate against its truth table, with real voltages on its pins;
 * - an Arduino Uno R3 (ATmega328P at 16 MHz) running the example programs of the product
 *   (examples/firmware): the timing of a delay loop counted in CPU cycles, the frequency and
 *   duty cycle of a hardware PWM timer, the threshold of the analogue-to-digital converter and
 *   a digital input with the internal pull-up.
 *
 * The programs are the Intel HEX files the application ships; nothing is stubbed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Lab, simulate, type LabRun } from '../support/lab';
import { workspaceRoot } from '../support/library';
import { createRecorder } from '../support/record';

const recorder = createRecorder('digital-mcu', 'Digital logic and microcontroller emulation');
afterAll(() => recorder.flush());

const firmware = (id: string): string => readFileSync(path.join(workspaceRoot, 'examples', 'firmware', `${id}.hex`), 'utf8');
const CLOCK_HZ = 16_000_000;

/** Times at which a series crosses the threshold, linearly interpolated between samples. */
function crossings(times: readonly number[], values: readonly number[], threshold: number): { time: number; rising: boolean }[] {
  const edges: { time: number; rising: boolean }[] = [];
  for (let index = 1; index < values.length; index += 1) {
    const before = values[index - 1] ?? 0;
    const after = values[index] ?? 0;
    if (before < threshold === after < threshold) continue;
    const t0 = times[index - 1] ?? 0;
    const t1 = times[index] ?? 0;
    edges.push({ time: t0 + ((threshold - before) / (after - before)) * (t1 - t0), rising: after > before });
  }
  return edges;
}

describe('74HC00 NAND gate', () => {
  const cases: { a: boolean; b: boolean }[] = [
    { a: false, b: false },
    { a: false, b: true },
    { a: true, b: false },
    { a: true, b: true },
  ];

  for (const { a, b } of cases) {
    it(`drives ${a && b ? 'LOW' : 'HIGH'} for A=${a ? 1 : 0}, B=${b ? 1 : 0}`, async () => {
      const lab = await Lab.create('74HC00 doğruluk tablosu');
      lab.add('breadboard-full-830');
      lab.add('power-supply-lab', { parameters: { voltage: 5, outputEnabled: true } });
      lab.add('ic-74hc00-dip14');
      lab.add('switch-toggle-spdt', { reference: 'SA', parameters: { position: a ? '1' : '3' } });
      lab.add('switch-toggle-spdt', { reference: 'SB', parameters: { position: b ? '1' : '3' } });
      lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
      // Supply.
      lab.wire('PS1.pos', 'U1.p14');
      lab.wire('PS1.neg', 'U1.p7');
      // Each input is switched to VCC (position 1) or GND (position 3).
      for (const [reference, input] of [['SA', 'p1'], ['SB', 'p2']] as const) {
        lab.wire(`${reference}.p1`, 'PS1.pos');
        lab.wire(`${reference}.p3`, 'PS1.neg');
        lab.wire(`${reference}.p2`, `U1.${input}`);
      }
      // Unused inputs of the other three gates are tied to GND, as on a real board.
      for (const input of ['p4', 'p5', 'p9', 'p10', 'p12', 'p13']) lab.wire(`U1.${input}`, 'PS1.neg');
      // Output load.
      lab.wire('U1.p3', 'R1.1');
      lab.wire('R1.2', 'PS1.neg');

      const run = await simulate(lab);
      expect(run.result.status, run.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
      const supply = run.voltageBetween('PS1.pos', 'PS1.neg');
      const output = run.voltageBetween('U1.p3', 'PS1.neg');
      const high = !(a && b);
      recorder.check({
        circuit: '74HC00 at 5 V, output loaded with 10 kΩ',
        quantity: `output for A=${a ? 1 : 0}, B=${b ? 1 : 0}`,
        unit: 'V',
        reference: high ? 'truth table: HIGH ≈ VCC' : 'truth table: LOW ≈ 0 V',
        expected: high ? supply : 0,
        actual: output,
        tolerance: 0.1,
        absolute: true,
      });
    });
  }
});

describe('Arduino Uno R3 running the example programs', () => {
  async function board(name: string): Promise<Lab> {
    const lab = await Lab.create(name);
    lab.add('breadboard-half-400');
    lab.add('board-arduino-uno-r3');
    return lab;
  }
  const run = (lab: Lab, program: string, stopTime: number, timeStep: number): Promise<LabRun> =>
    simulate(lab, { type: 'transient', stopTime, timeStep }, { firmware: { [lab.component('A1').id]: firmware(program) } });

  it('toggles D13 every 8005 CPU cycles (blink-fast)', async () => {
    const lab = await board('Arduino hızlı kare dalga');
    lab.add('resistor-axial', { parameters: { resistance: 220 } });
    lab.add('led-5mm');
    lab.wire('A1.d13', 'BB1.a1');
    lab.wire('A1.gnd', 'BB1.a20');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b10');
    lab.plug('D1.anode', 'BB1.c10');
    lab.plug('D1.cathode', 'BB1.c20');

    const result = await run(lab, 'blink-fast', 0.006, 2e-6);
    expect(result.result.status, result.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
    const times = result.result.sweep?.values ?? [];
    const pin = result.series('A1.d13');
    const ground = result.series('A1.gnd');
    const edges = crossings(times, pin.map((value, index) => value - (ground[index] ?? 0)), 2.5);
    expect(edges.length).toBeGreaterThanOrEqual(8);
    const intervals = edges.slice(1).map((edge, index) => edge.time - (edges[index]?.time ?? 0));
    const mean = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
    recorder.check({
      circuit: 'Arduino Uno R3, program blink-fast',
      quantity: 'mean interval between edges of D13',
      unit: 's',
      reference: '8005 cycles / 16 MHz (counted from the program)',
      expected: 8005 / CLOCK_HZ,
      actual: mean,
      tolerance: 2e-3,
    });
    // The pin swings between the rails of the board.
    const high = Math.max(...pin.map((value, index) => value - (ground[index] ?? 0)));
    recorder.check({ circuit: 'Arduino Uno R3, program blink-fast', quantity: 'HIGH level of D13 driving an LED through 220 Ω', unit: 'V', reference: '≈ 5 V minus the drop in the output driver', expected: 5, actual: high, tolerance: 0.5, absolute: true });
  });

  it('generates 62.5 kHz PWM with 25 % duty on D6 (pwm-d6)', async () => {
    const lab = await board('Arduino PWM');
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    lab.wire('A1.d6', 'BB1.a1');
    lab.wire('A1.gnd', 'BB1.a10');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b10');

    const result = await run(lab, 'pwm-d6', 0.0004, 2.5e-7);
    expect(result.result.status, result.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
    const times = result.result.sweep?.values ?? [];
    const pin = result.series('A1.d6');
    const ground = result.series('A1.gnd');
    const signal = pin.map((value, index) => value - (ground[index] ?? 0));
    const edges = crossings(times, signal, 2.5);
    const rising = edges.filter((edge) => edge.rising).map((edge) => edge.time);
    expect(rising.length).toBeGreaterThanOrEqual(10);
    const period = ((rising[rising.length - 1] ?? 0) - (rising[0] ?? 0)) / (rising.length - 1);
    recorder.check({ circuit: 'Arduino Uno R3, program pwm-d6', quantity: 'PWM frequency on D6', unit: 'Hz', reference: '16 MHz / 256 (Timer0, no prescaler)', expected: CLOCK_HZ / 256, actual: 1 / period, tolerance: 2e-3 });

    // Duty cycle from the edge times of whole periods.
    let highTime = 0;
    let periods = 0;
    for (let index = 0; index < edges.length - 2; index += 1) {
      const first = edges[index];
      const second = edges[index + 1];
      const third = edges[index + 2];
      if (!first || !second || !third || !first.rising) continue;
      highTime += second.time - first.time;
      periods += 1;
      void third;
    }
    recorder.check({ circuit: 'Arduino Uno R3, program pwm-d6', quantity: 'duty cycle on D6', unit: '', reference: '(OCR0A + 1) / 256 = 64/256', expected: 0.25, actual: highTime / (periods * period), tolerance: 0.02 });
  });

  for (const position of [0.4, 0.6]) {
    it(`compares A0 with 2.5 V: potentiometer at ${position * 100} % (adc-threshold)`, async () => {
      const lab = await board('Arduino ADC eşiği');
      lab.add('potentiometer-rotary-9mm', { parameters: { resistance: 10_000, position } });
      lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
      lab.wire('A1.5v', 'RV1.p1');
      lab.wire('A1.gnd', 'RV1.p3');
      lab.wire('RV1.p2', 'A1.a0');
      lab.wire('A1.d13', 'R1.1');
      lab.wire('R1.2', 'A1.gnd');

      const result = await run(lab, 'adc-threshold', 0.002, 2e-6);
      expect(result.result.status, result.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
      const input = result.voltageBetween('A1.a0', 'A1.gnd');
      const output = result.voltageBetween('A1.d13', 'A1.gnd');
      const supply = result.voltageBetween('A1.5v', 'A1.gnd');
      // The wiper voltage is what the divider gives (the ADC input does not load it).
      const wiper = input / supply;
      expect(Math.min(Math.abs(wiper - position), Math.abs(wiper - (1 - position)))).toBeLessThan(0.01);
      const above = input >= supply / 2;
      recorder.check({
        circuit: 'Arduino Uno R3, program adc-threshold',
        quantity: `D13 for A0 = ${input.toFixed(2)} V`,
        unit: 'V',
        reference: above ? 'ADCH ≥ 128 → D13 HIGH' : 'ADCH < 128 → D13 LOW',
        expected: above ? supply : 0,
        actual: output,
        tolerance: 0.2,
        absolute: true,
      });
    });
  }

  for (const pressed of [false, true]) {
    it(`reads D4 with the internal pull-up: button ${pressed ? 'pressed' : 'released'} (button-led)`, async () => {
      const lab = await board('Arduino buton girişi');
      lab.add('button-tactile-6mm', { parameters: { pressed } });
      lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
      lab.wire('A1.d4', 'SW1.p1');
      lab.wire('SW1.p3', 'A1.gnd');
      lab.wire('A1.d13', 'R1.1');
      lab.wire('R1.2', 'A1.gnd');

      const result = await run(lab, 'button-led', 0.0005, 2e-6);
      expect(result.result.status, result.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
      const supply = 5;
      recorder.check({
        circuit: 'Arduino Uno R3, program button-led',
        quantity: `D13 with the button ${pressed ? 'pressed' : 'released'}`,
        unit: 'V',
        reference: pressed ? 'D4 pulled to GND → D13 LOW' : 'pull-up holds D4 HIGH → D13 HIGH',
        expected: pressed ? 0 : supply,
        actual: result.voltageBetween('A1.d13', 'A1.gnd'),
        tolerance: 0.2,
        absolute: true,
      });
      recorder.check({
        circuit: 'Arduino Uno R3, program button-led',
        quantity: `level on D4 with the button ${pressed ? 'pressed' : 'released'}`,
        unit: 'V',
        reference: pressed ? '≈ 0 V' : '≈ 5 V through the internal pull-up',
        expected: pressed ? 0 : supply,
        actual: result.voltageBetween('A1.d4', 'A1.gnd'),
        tolerance: 0.2,
        absolute: true,
      });
    });
  }
});
