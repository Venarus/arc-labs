/**
 * Simulation settings of a project (extension "@notreda/simulation"), the signatures that
 * decide whether a result still belongs to the circuit, and the plan of a run.
 */
import { describe, expect, it } from 'vitest';
import { FUNCTION_GENERATOR_ID, instrumentSources, liveUpdateFor, planRun, POWER_SUPPLY_ID } from '../../apps/desktop/src/integration/simulation/runPlan';
import {
  analysisFromSettings,
  defaultSimulationSettings,
  LOGIC_CHANNEL_LIMIT,
  MAX_FIRMWARE_CHARACTERS,
  readSimulationSettings,
  sanitizeSimulationSettings,
  SCOPE_CHANNEL_COUNT,
  SIMULATION_EXTENSION_KEY,
  UNSELECTED_SOURCE_ID,
} from '../../apps/desktop/src/integration/simulation/settings';
import { circuitSignature, createSignatureTracker, parameterSignature, topologySignature } from '../../apps/desktop/src/integration/simulation/signature';
import { buildReferenceCircuit } from '../support/circuits';

describe('simulation settings stored in the project', () => {
  it('returns complete defaults for a project without settings', async () => {
    const lab = await buildReferenceCircuit();
    const settings = readSimulationSettings(lab.project);
    expect(settings).toEqual(defaultSimulationSettings());
    expect(settings.instruments.oscilloscope.channels).toHaveLength(SCOPE_CHANNEL_COUNT);
    expect(readSimulationSettings(null)).toEqual(defaultSimulationSettings());
  });

  it('keeps valid values and replaces everything else by defaults', () => {
    const defaults = defaultSimulationSettings();
    const settings = sanitizeSimulationSettings({
      formatVersion: '1.0.0',
      analysis: {
        transient: { stopTime: 0.25, timeStep: -1, start: 'zero-state' },
        ac: { startFrequency: 'ten', stopFrequency: 1e5, pointsPerDecade: 20 },
      },
      instruments: {
        multimeter: { mode: 'resistance', positive: { componentId: 'cmp_a', pinId: '1' }, negative: { componentId: 42 } },
        functionGenerator: { enabled: true, waveform: 'sawtooth', frequency: Number.POSITIVE_INFINITY, amplitude: 3 },
        logicAnalyzer: { channels: Array.from({ length: 40 }, (_unused, index) => ({ componentId: 'cmp_u', pinId: `p${index}` })) },
      },
      display: { netVoltages: 'yes', pinCurrents: true },
      somethingElse: { nested: true },
    });
    expect(settings.analysis.transient.stopTime).toBe(0.25);
    expect(settings.analysis.transient.start).toBe('zero-state');
    // A negative step, text instead of a number and an unknown waveform are not taken over.
    expect(settings.analysis.transient.timeStep).toBe(defaults.analysis.transient.timeStep);
    expect(settings.analysis.ac.startFrequency).toBe(defaults.analysis.ac.startFrequency);
    expect(settings.analysis.ac.stopFrequency).toBe(1e5);
    expect(settings.instruments.multimeter.mode).toBe('resistance');
    expect(settings.instruments.multimeter.positive).toEqual({ componentId: 'cmp_a', pinId: '1' });
    expect(settings.instruments.multimeter.negative).toBeNull();
    expect(settings.instruments.functionGenerator.waveform).toBe(defaults.instruments.functionGenerator.waveform);
    expect(settings.instruments.functionGenerator.frequency).toBe(defaults.instruments.functionGenerator.frequency);
    expect(settings.instruments.functionGenerator.amplitude).toBe(3);
    expect(settings.instruments.logicAnalyzer.channels).toHaveLength(LOGIC_CHANNEL_LIMIT);
    expect(settings.display).toEqual({ netVoltages: defaults.display.netVoltages, pinCurrents: true });
    expect(Object.keys(settings).sort()).toEqual(Object.keys(defaults).sort());
  });

  it('never returns anything but settings, whatever the file contains', () => {
    for (const raw of [null, undefined, 'text', 12, [], { analysis: [] }, { instruments: 'x', firmware: 'y', display: 3 }]) {
      expect(sanitizeSimulationSettings(raw)).toEqual(defaultSimulationSettings());
    }
  });

  it('accepts firmware as Intel HEX text only, and only up to the size limit', () => {
    const hex = ':020000040000FA\n:00000001FF\n';
    const settings = sanitizeSimulationSettings({
      firmware: {
        cmp_a: { name: 'blink.hex', hex },
        cmp_b: { name: '..\\..\\secret.hex', hex },
        cmp_c: { name: 'big.hex', hex: ':'.padEnd(MAX_FIRMWARE_CHARACTERS + 10, '0') },
        cmp_d: { name: 'script.hex', hex: '<script>alert(1)</script>' },
        cmp_e: 'not an object',
      },
    });
    expect(settings.firmware.cmp_a).toEqual({ name: 'blink.hex', hex });
    // A name is a file name, never a path.
    expect(settings.firmware.cmp_b?.name).not.toMatch(/[\\/]/);
    expect(settings.firmware.cmp_c).toBeUndefined();
    expect(settings.firmware.cmp_d).toBeUndefined();
    expect(settings.firmware.cmp_e).toBeUndefined();
  });

  it('builds the analysis of a run from the stored parameters', () => {
    const settings = defaultSimulationSettings();
    settings.analysis.transient = { stopTime: 0.5, timeStep: 1e-4, start: 'zero-state' };
    expect(analysisFromSettings('transient', settings)).toEqual({ type: 'transient', stopTime: 0.5, timeStep: 1e-4 });
    expect(analysisFromSettings('dc-operating-point', settings)).toEqual({ type: 'dc-operating-point' });
    // A DC sweep stays a DC sweep while its source is not chosen; the translation refuses it then.
    expect(analysisFromSettings('dc-sweep', settings)).toEqual({ type: 'dc-sweep', sourceComponentId: UNSELECTED_SOURCE_ID, parameterId: 'voltage', start: settings.analysis.dcSweep.start, stop: settings.analysis.dcSweep.stop, step: settings.analysis.dcSweep.step });
    settings.analysis.dcSweep = { sourceComponentId: 'cmp_source', start: 1, stop: 3, step: 0.5 };
    expect(analysisFromSettings('dc-sweep', settings)).toEqual({ type: 'dc-sweep', sourceComponentId: 'cmp_source', parameterId: 'voltage', start: 1, stop: 3, step: 0.5 });
  });

  it('is read from the extension of the project', async () => {
    const lab = await buildReferenceCircuit();
    const stored = defaultSimulationSettings();
    stored.analysis.interactive.timeStep = 5e-5;
    stored.display.pinCurrents = true;
    lab.session.dispatch({ type: 'extensions/set', key: SIMULATION_EXTENSION_KEY, value: stored });
    expect(readSimulationSettings(lab.project)).toEqual(stored);
  });
});

describe('signatures of the circuit', () => {
  it('change with connectivity and with parameters, and with nothing else', async () => {
    const lab = await buildReferenceCircuit();
    const tracker = createSignatureTracker();
    const before = tracker(lab.project);
    const request = lab.request();
    const topology = topologySignature(request.circuit);
    const parameters = parameterSignature(request.circuit);
    expect(circuitSignature(request.circuit)).toContain(topology);

    // Moving a component and renaming the project do not concern the simulation.
    const resistor = lab.component('R1');
    lab.session.dispatch({ type: 'component/set-transform', componentId: resistor.id, transform: { position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 90, z: 0 } } });
    lab.session.dispatch({ type: 'project/rename', name: 'Başka ad' });
    expect(tracker(lab.project)).toBe(before);

    // A parameter changes the parameter signature only.
    lab.setParameter('R1', 'resistance', 1_000);
    const changed = lab.request();
    expect(topologySignature(changed.circuit)).toBe(topology);
    expect(parameterSignature(changed.circuit)).not.toBe(parameters);
    expect(tracker(lab.project)).not.toBe(before);

    // A connection changes the topology.
    lab.session.dispatch({ type: 'connectivity/disconnect-pin', pin: lab.pin('D1.cathode') });
    expect(topologySignature(lab.request().circuit)).not.toBe(topology);
    expect(tracker(null)).toBe('');
  });
});

describe('plan of a run', () => {
  it('adds the virtual sources that are switched on and connected with both leads', async () => {
    const lab = await buildReferenceCircuit();
    const settings = defaultSimulationSettings();
    expect(instrumentSources(settings)).toEqual([]);
    settings.instruments.functionGenerator = { ...settings.instruments.functionGenerator, enabled: true, positive: lab.pin('R1.1'), negative: null };
    // One lead only: the generator is not part of the circuit.
    expect(instrumentSources(settings)).toEqual([]);
    settings.instruments.functionGenerator.negative = lab.pin('BT1.neg');
    settings.instruments.powerSupply = { enabled: true, voltage: 3.3, currentLimit: 0.5, positive: lab.pin('R1.2'), negative: lab.pin('BT1.neg') };
    const sources = instrumentSources(settings);
    expect(sources.map((source) => source.id)).toEqual([FUNCTION_GENERATOR_ID, POWER_SUPPLY_ID]);
    expect(sources[1]?.parameters).toMatchObject({ voltage: 3.3, currentLimit: 0.5, enabled: true });

    const plan = planRun(lab.request({ type: 'transient', stopTime: 1, timeStep: 1 }), settings);
    expect(plan.request.analysis).toEqual({ type: 'transient', stopTime: settings.analysis.transient.stopTime, timeStep: settings.analysis.transient.timeStep });
    const ids = plan.circuit.project.components.map((component) => component.id);
    expect(ids).toContain(FUNCTION_GENERATOR_ID);
    expect(ids).toContain(POWER_SUPPLY_ID);
  });

  it('records the oscilloscope channels that are connected', async () => {
    const lab = await buildReferenceCircuit();
    const settings = defaultSimulationSettings();
    const channels = settings.instruments.oscilloscope.channels;
    if (channels[0]) channels[0] = { ...channels[0], enabled: true, pin: lab.pin('D1.anode') };
    if (channels[1]) channels[1] = { ...channels[1], enabled: true, pin: null };
    const plan = planRun(lab.request({ type: 'transient', stopTime: 1, timeStep: 1 }), settings);
    expect([...plan.scopeSignals.keys()]).toEqual([0]);
  });

  it('applies a pressed button to a running simulation and restarts it for anything structural', async () => {
    const lab = await buildReferenceCircuit();
    const plan = planRun(lab.request({ type: 'interactive', timeStep: 1e-4 }), defaultSimulationSettings());
    const before = lab.project.components;
    lab.setParameter('SW1', 'pressed', true);
    const pressed = liveUpdateFor(before, lab.project.components, plan.circuit);
    expect(pressed.kind).toBe('state');
    expect(pressed.kind === 'state' && pressed.updates.map((update) => update.componentId)).toEqual([lab.component('SW1').id]);

    const afterPress = lab.project.components;
    lab.add('resistor-axial', { reference: 'R7' });
    expect(liveUpdateFor(afterPress, lab.project.components, plan.circuit).kind).toBe('restart');
  });
});
