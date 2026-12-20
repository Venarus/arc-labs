/**
 * The serial example programs of the product (examples/firmware/serial-*.hex) on an emulated
 * Arduino Uno R3, read the way the serial monitor of the simulation workspace reads them.
 *
 * Independent references:
 * - the text the programs contain (their assembly sources), including UTF-8 Turkish letters;
 * - the ADC of the ATmega328P: code = floor(V_in · 1024 / V_ref) with V_ref = AVCC (datasheet,
 *   "ADC Conversion Result"), for a resistive divider computed by hand;
 * - the bit rate: UBRR0 = 103 at 16 MHz gives 16 MHz / (16 · 104) = 9615.38 bit/s.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readSerialPort, serialLines, absorbSerial, EMPTY_SERIAL_LOG } from '../../apps/desktop/src/integration/simulation/serialLog';
import { Lab, simulate, type LabRun } from '../support/lab';
import { workspaceRoot } from '../support/library';
import { createRecorder } from '../support/record';

const recorder = createRecorder('serial-mcu', 'Serial example programs on the emulated Arduino Uno R3');
afterAll(() => recorder.flush());

const firmware = (id: string): string => readFileSync(path.join(workspaceRoot, 'examples', 'firmware', `${id}.hex`), 'utf8');

async function board(name: string): Promise<Lab> {
  const lab = await Lab.create(name);
  lab.add('breadboard-half-400');
  lab.add('board-arduino-uno-r3');
  return lab;
}

const run = (lab: Lab, program: string, stopTime: number): Promise<LabRun> =>
  simulate(lab, { type: 'transient', stopTime, timeStep: 1e-4 }, { firmware: { [lab.component('A1').id]: firmware(program) } });

/** The lines the serial monitor shows for the board at the end of a run. */
function monitorLines(result: LabRun): string[] {
  const state = result.native?.components[result.lab.component('A1').id]?.state;
  const port = readSerialPort(state);
  if (!port) throw new Error('The board reports no serial port');
  return serialLines(absorbSerial(EMPTY_SERIAL_LOG, port, 0).entries).map((line) => line.text);
}

describe('serial example programs', () => {
  it('serial-hello: greeting in UTF-8, then a counter line about every 0.11 s at 9615 bit/s', async () => {
    const lab = await board('Seri selamlama');
    // A load on D13 gives the circuit a node besides the board's own supply.
    lab.add('resistor-axial', { parameters: { resistance: 1000 } });
    lab.wire('A1.d13', 'R1.1');
    lab.wire('R1.2', 'A1.gnd');
    const result = await run(lab, 'serial-hello', 0.3);
    expect(result.result.status, result.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
    const lines = monitorLines(result);
    expect(lines[0]).toBe('Arc Labs seri port hazır (9600 bit/s, 8N1)');
    // Greeting: 45 bytes ≈ 46.8 ms; a counter line: 11 bytes ≈ 11.4 ms + 100 ms wait.
    // Lines begin at ≈ 47 ms, 158 ms and 270 ms: three within 0.3 s.
    expect(lines.slice(1)).toEqual(['Sayaç: 0', 'Sayaç: 1', 'Sayaç: 2']);
    const state = result.native?.components[lab.component('A1').id]?.state ?? {};
    recorder.check({
      circuit: 'Arduino Uno R3, program serial-hello',
      quantity: 'bit rate the firmware configured',
      unit: 'bit/s',
      reference: '16 MHz / (16 · (UBRR0 + 1)), UBRR0 = 103',
      expected: 16e6 / (16 * 104),
      actual: Number(state.serialBaud),
      tolerance: 1e-9,
    });
    expect(state.serialFormat).toBe('8N1');
  });

  it('serial-adc: writes the 10-bit reading of a 10 kΩ / 4.7 kΩ divider on A0', async () => {
    const lab = await board('Seri analog okuma');
    lab.add('resistor-axial', { reference: 'RT', parameters: { resistance: 10_000 } });
    lab.add('resistor-axial', { reference: 'RB', parameters: { resistance: 4_700 } });
    lab.wire('A1.5v', 'RT.1');
    lab.wire('RT.2', 'A1.a0');
    lab.wire('RB.1', 'A1.a0');
    lab.wire('RB.2', 'A1.gnd');
    const result = await run(lab, 'serial-adc', 0.03);
    expect(result.result.status, result.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
    const lines = monitorLines(result);
    expect(lines[0]).toMatch(/^A0 = \d+$/);
    const code = Number(lines[0]?.slice('A0 = '.length));
    // Ratiometric: the divider and AVCC hang on the same 5 V rail.
    recorder.check({
      circuit: 'Arduino Uno R3, program serial-adc, 10 kΩ / 4.7 kΩ divider from 5V',
      quantity: 'ADC code written to the serial port',
      unit: 'LSB',
      reference: 'floor(1024 · 4.7 / 14.7) = 327 (datasheet: ADC = V_in · 1024 / V_ref)',
      expected: Math.floor((1024 * 4700) / 14700),
      actual: code,
      tolerance: 0,
      absolute: true,
    });
  });
});
