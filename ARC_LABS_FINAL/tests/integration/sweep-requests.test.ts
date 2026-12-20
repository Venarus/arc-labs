/**
 * What the simulation workspace asks of the engine for the sweep analyses, and what it tells the
 * user when a sweep cannot be run. The requests are built by the code of the application
 * (`planRun`, `translateCircuit`) and solved by the real engine.
 */
import { describe, expect, it } from 'vitest';
import { isBlocked } from '../../apps/desktop/src/integration/simulation/circuitTranslator';
import { FUNCTION_GENERATOR_ID, isAcInput, planRun, POWER_SUPPLY_ID } from '../../apps/desktop/src/integration/simulation/runPlan';
import { defaultSimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { Lab, simulate } from '../support/lab';

const RESISTANCE = 1_000;
const CAPACITANCE = 1e-6;
/** Internal resistance of the 9 V battery of the library. */
const BATTERY_RESISTANCE = 1.7;

/** Battery (or laboratory supply) - resistor - capacitor in one loop; the capacitor is the output. */
async function lowPass(source: 'battery-9v' | 'power-supply-lab' | null): Promise<Lab> {
  const lab = await Lab.create('Alçak geçiren süzgeç');
  lab.add('resistor-axial', { parameters: { resistance: RESISTANCE } });
  lab.add('capacitor-ceramic-disc', { parameters: { capacitance: CAPACITANCE } });
  lab.wire('R1.2', 'C1.1');
  if (source !== null) {
    const added = lab.add(source, source === 'power-supply-lab' ? { parameters: { voltage: 5, outputEnabled: true } } : {});
    lab.wire(`${added.reference}.pos`, 'R1.1');
    lab.wire('C1.2', `${added.reference}.neg`);
  }
  return lab;
}

const sweep = { type: 'ac-sweep', startFrequency: 1, stopFrequency: 100_000, pointsPerDecade: 10 } as const;
const errorsOf = (diagnostics: readonly { severity: string; code: string; message: string }[]): string[] => diagnostics.filter((entry) => entry.severity === 'error').map((entry) => `${entry.code}: ${entry.message}`);

describe('AC sweep', () => {
  it('takes a battery of the circuit as its input and reports the frequency response without a single error', async () => {
    const lab = await lowPass('battery-9v');
    const output = lab.netOf('C1.1');
    const run = await simulate(lab, sweep, { acInputComponentId: lab.component('BT1').id, ...(output ? { acOutputNetId: output.id } : {}) });
    expect(run.result.status).toBe('completed');
    // The sweep asks the engine only for what a small-signal solution has: node voltages.
    expect(errorsOf(run.result.diagnostics)).toEqual([]);
    expect(run.circuit.request.probes?.every((probe) => probe.kind === 'pin-voltage')).toBe(true);
    expect(run.result.pinCurrents).toEqual([]);

    const frequencies = run.result.sweep?.values ?? [];
    expect(run.result.sweep?.quantity).toBe('frequency');
    expect(frequencies.length).toBeGreaterThanOrEqual(50);
    // Amplitude across the capacitor for an input of amplitude 1: |H| = 1 / √(1 + (f/fc)²).
    const corner = 1 / (2 * Math.PI * (RESISTANCE + BATTERY_RESISTANCE) * CAPACITANCE);
    const amplitude = run.series('C1.1');
    const reference = run.series('C1.2');
    for (const [index, frequency] of frequencies.entries()) {
      expect(reference[index]).toBeCloseTo(0, 12);
      expect(amplitude[index]).toBeCloseTo(1 / Math.sqrt(1 + (frequency / corner) ** 2), 9);
    }
  });

  it('is not sent to the engine without an input: the note says what to connect', async () => {
    const lab = await lowPass('battery-9v');
    const run = await simulate(lab, sweep);
    expect(run.result.status).toBe('failed');
    expect(run.native).toBeNull();
    expect(isBlocked(run.circuit)).toBe(true);
    const errors = errorsOf(run.result.diagnostics);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^AC_INPUT_MISSING: AC taraması için giriş kaynağı yok\./);
    // Nothing of the engine's request vocabulary reaches the user.
    expect(run.result.diagnostics.map((entry) => entry.message).join(' ')).not.toMatch(/acMagnitude|inputSourceComponentId/);
  });

  it('accepts batteries and the function generator as the input, not the current-limited laboratory supply', async () => {
    const lab = await lowPass('power-supply-lab');
    const settings = defaultSimulationSettings();
    settings.analysis.ac.inputComponentId = lab.component('PS1').id;
    const refused = planRun(lab.request(sweep), settings);
    expect(isAcInput(refused.circuit.components.get(lab.component('PS1').id))).toBe(false);
    expect(refused.circuit.request.analysis).not.toHaveProperty('inputSourceComponentId');
    expect(refused.circuit.notes.map((note) => note.code)).toContain('AC_INPUT_MISSING');

    // With the function generator connected the sweep has its input, whatever was stored as the choice.
    settings.instruments.functionGenerator = { ...settings.instruments.functionGenerator, enabled: true, positive: lab.pin('R1.1'), negative: lab.pin('C1.2') };
    const driven = planRun(lab.request(sweep), settings);
    expect(driven.circuit.request.analysis).toMatchObject({ type: 'ac', inputSourceComponentId: FUNCTION_GENERATOR_ID });
    expect(isBlocked(driven.circuit)).toBe(false);

    const battery = await lowPass('battery-9v');
    const chosen = defaultSimulationSettings();
    chosen.analysis.ac.inputComponentId = battery.component('BT1').id;
    const plan = planRun(battery.request(sweep), chosen);
    expect(isAcInput(plan.circuit.components.get(battery.component('BT1').id))).toBe(true);
    expect(plan.circuit.request.analysis).toMatchObject({ inputSourceComponentId: battery.component('BT1').id });
    // No output node was chosen: the user is told that only the node voltages are recorded.
    expect(plan.circuit.notes.map((note) => `${note.severity}:${note.code}`)).toEqual(['info:AC_OUTPUT_MISSING']);
  });
});

describe('DC sweep chosen in the project', () => {
  it('is what runs although the host can only ask for an operating point', async () => {
    const lab = await lowPass('battery-9v');
    // The request of the host for a project whose analysis is "dc-sweep": the core does not know
    // the sources of a circuit and describes an operating point (packages/core, buildRequest.ts).
    const hostRequest = lab.request({ type: 'dc-operating-point' });
    const settings = defaultSimulationSettings();

    // No source chosen yet: the sweep is refused with a note; no other analysis runs in its place.
    const unchosen = planRun(hostRequest, settings, 'dc-sweep');
    expect(unchosen.request.analysis.type).toBe('dc-sweep');
    expect(isBlocked(unchosen.circuit)).toBe(true);
    expect(errorsOf(unchosen.circuit.notes)[0]).toMatch(/^SWEEP_SOURCE_MISSING: DC taraması için taranan kaynak seçilmedi/);

    settings.analysis.dcSweep = { sourceComponentId: lab.component('BT1').id, start: 0, stop: 9, step: 3 };
    const plan = planRun(hostRequest, settings, 'dc-sweep');
    expect(plan.request.analysis).toEqual({ type: 'dc-sweep', sourceComponentId: lab.component('BT1').id, parameterId: 'voltage', start: 0, stop: 9, step: 3 });
    expect(plan.circuit.request.analysis).toMatchObject({ type: 'dc-sweep', sourceComponentId: lab.component('BT1').id, start: 0, stop: 9, points: 4 });
    expect(isBlocked(plan.circuit)).toBe(false);

    // Any other choice of the project leaves the request of the host as it is (the multimeter
    // asks for an operating point of its own, whatever analysis is selected).
    expect(planRun(hostRequest, settings).request.analysis).toEqual({ type: 'dc-operating-point' });
    expect(planRun(hostRequest, settings, 'transient').request.analysis).toEqual({ type: 'dc-operating-point' });
  });
});

describe('DC sweep of a virtual source', () => {
  it('is refused with a note while the source is not connected, and runs once it is', async () => {
    const lab = await lowPass(null);
    const settings = defaultSimulationSettings();
    settings.analysis.dcSweep = { sourceComponentId: POWER_SUPPLY_ID, start: 0, stop: 5, step: 1 };
    const analysis = { type: 'dc-sweep', sourceComponentId: POWER_SUPPLY_ID, parameterId: 'voltage', start: 0, stop: 5, step: 1 } as const;

    const open = planRun(lab.request(analysis), settings);
    expect(isBlocked(open.circuit)).toBe(true);
    expect(errorsOf(open.circuit.notes)).toHaveLength(1);
    expect(errorsOf(open.circuit.notes)[0]).toMatch(/^SWEEP_SOURCE_MISSING: DC taraması için taranan kaynak seçilmedi ya da devrede değil\./);

    settings.instruments.powerSupply = { enabled: true, voltage: 5, currentLimit: 1, positive: lab.pin('R1.1'), negative: lab.pin('C1.2') };
    const connected = planRun(lab.request(analysis), settings);
    expect(isBlocked(connected.circuit)).toBe(false);
    expect(connected.circuit.project.components.map((component) => component.id)).toContain(POWER_SUPPLY_ID);
    // The leads of the supply sit on pins that have no other connection; the nets made for the run
    // carry the name of the instrument, which is what a message about them shows.
    expect(connected.circuit.project.nets.filter((net) => net.id.startsWith(POWER_SUPPLY_ID)).map((net) => net.name).sort()).toEqual(['DC güç kaynağı (+)', 'DC güç kaynağı (−)']);
  });
});
