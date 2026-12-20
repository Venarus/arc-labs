/**
 * The two capabilities of the simulation workspace that no other test runs through the
 * application's translation layer: the DC sweep of a source, and the logic analyzer on a pin of
 * a running microcontroller. Both are compared with what the circuit and the program define.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { captureLogicAnalyzer } from '@notreda/simulation';
import { afterAll, describe, expect, it } from 'vitest';
import { logicChannelTraces } from '../../apps/desktop/src/integration/simulation/runPlan';
import { Lab, simulate } from '../support/lab';
import { workspaceRoot } from '../support/library';
import { createRecorder } from '../support/record';

const recorder = createRecorder('sweeps-logic', 'DC sweep and logic analyzer');
afterAll(() => recorder.flush());

describe('DC sweep', () => {
  it('sweeps the laboratory supply and gives the divider voltage for every step', async () => {
    const lab = await Lab.create('DC taraması');
    lab.add('power-supply-lab', { parameters: { voltage: 5, outputEnabled: true } });
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    lab.add('resistor-axial', { parameters: { resistance: 4_700 } });
    lab.wire('PS1.pos', 'R1.1');
    lab.wire('R1.2', 'R2.1');
    lab.wire('R2.2', 'PS1.neg');

    const run = await simulate(lab, { type: 'dc-sweep', sourceComponentId: lab.component('PS1').id, parameterId: 'voltage', start: 0, stop: 10, step: 1 });
    expect(run.result.status, run.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
    expect(run.result.sweep?.quantity).toBe('parameter');
    const swept = run.result.sweep?.values ?? [];
    expect(swept).toHaveLength(11);
    const tap = run.series('R2.1');
    const low = run.series('R2.2');
    const high = run.series('R1.1');
    for (const [index, voltage] of swept.entries()) {
      expect(voltage).toBeCloseTo(index, 9);
      recorder.check({ circuit: 'Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply', quantity: `supply voltage at step ${index}`, unit: 'V', reference: 'swept value', expected: voltage, actual: (high[index] ?? 0) - (low[index] ?? 0), tolerance: 1e-9, absolute: true });
      recorder.check({
        circuit: 'Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply',
        quantity: `tap voltage at ${voltage} V`,
        unit: 'V',
        reference: 'V·R2/(R1+R2)',
        expected: (voltage * 4_700) / 14_700,
        actual: (tap[index] ?? 0) - (low[index] ?? 0),
        tolerance: 1e-9,
        absolute: true,
      });
    }
  });
});

describe('logic analyzer', () => {
  it('records the square wave an Arduino program puts on D13', async () => {
    const lab = await Lab.create('Lojik analizör');
    lab.add('breadboard-half-400');
    lab.add('board-arduino-uno-r3');
    lab.add('resistor-axial', { parameters: { resistance: 220 } });
    lab.add('led-5mm');
    lab.wire('A1.d13', 'BB1.a1');
    lab.wire('A1.gnd', 'BB1.a20');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b10');
    lab.plug('D1.anode', 'BB1.c10');
    lab.plug('D1.cathode', 'BB1.c20');

    const firmware = readFileSync(path.join(workspaceRoot, 'examples', 'firmware', 'blink-fast.hex'), 'utf8');
    const run = await simulate(lab, { type: 'transient', stopTime: 0.01, timeStep: 2e-6 }, { firmware: { [lab.component('A1').id]: firmware }, digitalPins: [lab.pin('A1.d13')] });
    expect(run.result.status, run.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
    if (!run.native) throw new Error('The engine returned no result');
    // The workbench finds the recorded trace of a channel by the net of the chosen pin: the pin
    // of the board itself, the lead of the resistor wired to it and the breadboard hole in between
    // all show the level of D13. The LED cathode is on the ground net, which has no logic level.
    const digital = run.native.waveforms?.digital ?? [];
    const byPin = (pin: string) => logicChannelTraces(digital, run.circuit, [lab.pin(pin)]);
    const direct = byPin('A1.d13');
    expect(direct).toHaveLength(1);
    expect(byPin('R1.1')).toEqual([{ pin: lab.pin('R1.1'), traceId: direct[0]?.traceId }]);
    expect(byPin('BB1.b1')).toEqual([{ pin: lab.pin('BB1.b1'), traceId: direct[0]?.traceId }]);
    expect(byPin('D1.anode')).toEqual([]);
    // Two channels on the same net are one trace.
    expect(logicChannelTraces(digital, run.circuit, [lab.pin('A1.d13'), lab.pin('R1.1')])).toHaveLength(1);

    const capture = captureLogicAnalyzer(run.native, { channels: direct.map((entry) => entry.traceId), locale: 'tr' });
    expect(capture.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    const channel = capture.channels[0];
    expect(channel).toBeDefined();
    // The program toggles the pin every 8005 CPU cycles at 16 MHz.
    const expected = 16_000_000 / (2 * 8005);
    recorder.check({ circuit: 'Arduino Uno R3, program blink-fast, logic analyzer on D13', quantity: 'frequency', unit: 'Hz', reference: '16 MHz / (2·8005 cycles)', expected, actual: channel?.frequency ?? 0, tolerance: 1e-3 });
    // Ten milliseconds hold ten periods: ten falling edges, and nine or ten rising ones depending on the start.
    recorder.check({ circuit: 'Arduino Uno R3, program blink-fast, logic analyzer on D13', quantity: 'falling edges in 10 ms', unit: 'count', reference: '10 ms · 999.4 Hz', expected: 10, actual: channel?.fallingEdges ?? 0, tolerance: 1, absolute: true });
    recorder.check({ circuit: 'Arduino Uno R3, program blink-fast, logic analyzer on D13', quantity: 'rising edges in 10 ms', unit: 'count', reference: '10 ms · 999.4 Hz', expected: 10, actual: channel?.risingEdges ?? 0, tolerance: 1, absolute: true });
  });
});
