/**
 * The virtual laboratory instruments, checked against what real instruments would show:
 * the multimeter with its own input and shunt resistance, the function generator through an
 * RC low-pass at its corner frequency, and the adjustable DC supply.
 *
 * The readings are taken the way the workbench takes them: virtual sources are added to the
 * run with `instrumentSources`, probes are given as pins of the circuit and resolved by the
 * circuit translator, and the multimeter of @notreda/simulation computes the reading on a copy
 * of the circuit it has connected itself to.
 */
import { measureWithMultimeter, type MultimeterConfig, type MultimeterReading } from '@notreda/simulation';
import { afterAll, describe, expect, it } from 'vitest';
import { translateCircuit } from '../../apps/desktop/src/integration/simulation/circuitTranslator';
import { FUNCTION_GENERATOR_ID, instrumentSources } from '../../apps/desktop/src/integration/simulation/runPlan';
import { defaultSimulationSettings, type SimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { Lab, simulate, type PinSpec } from '../support/lab';
import { createRecorder } from '../support/record';

const recorder = createRecorder('instruments', 'Virtual instruments: multimeter, function generator, DC supply');
afterAll(() => recorder.flush());

const R_BATTERY = 1.7;
/** Input resistance of the multimeter in the voltage modes and its shunt in the current modes. */
const METER_INPUT = 10e6;
const METER_SHUNT = 0.1;

/** A reading as the multimeter panel of the workbench requests it. */
async function measure(lab: Lab, mode: MultimeterConfig['mode'], positive: PinSpec, negative?: PinSpec, settings: SimulationSettings = defaultSimulationSettings()): Promise<MultimeterReading> {
  const circuit = translateCircuit(lab.request({ type: 'dc-operating-point' }), { sources: instrumentSources(settings) });
  const config: MultimeterConfig = { mode };
  if (mode === 'dc-current' || mode === 'ac-current') {
    const pin = lab.pin(positive);
    const component = circuit.components.get(pin.componentId);
    const modelPin = component?.modelPinsOfElectricalPin.get(pin.pinId)?.[0];
    if (modelPin === undefined) throw new Error('The pin has no model pin');
    config.seriesPin = { componentId: pin.componentId, pinId: modelPin };
  } else {
    const high = circuit.enginePinFor(lab.pin(positive));
    const low = negative ? circuit.enginePinFor(lab.pin(negative)) : undefined;
    if (!high || !low) throw new Error('A probe is not connected');
    config.positive = high;
    config.negative = low;
  }
  const { options, environment } = circuit.request;
  return measureWithMultimeter(circuit.project, config, { locale: 'tr', ...(options ? { engine: { numerical: options } } : {}), ...(environment ? { environment } : {}) });
}

async function divider(): Promise<Lab> {
  const lab = await Lab.create('Ölçüm devresi');
  lab.add('breadboard-half-400');
  lab.add('battery-9v');
  lab.add('resistor-axial', { parameters: { resistance: 100_000 } });
  lab.add('resistor-axial', { parameters: { resistance: 220_000 } });
  lab.wire('BT1.pos', 'BB1.a1');
  lab.wire('BT1.neg', 'BB1.a20');
  lab.plug('R1.1', 'BB1.b1');
  lab.plug('R1.2', 'BB1.b10');
  lab.plug('R2.1', 'BB1.c10');
  lab.plug('R2.2', 'BB1.c20');
  return lab;
}

describe('multimeter', () => {
  it('reads a DC voltage and loads the circuit with its 10 MΩ input', async () => {
    const lab = await divider();
    const reading = await measure(lab, 'dc-voltage', 'R2.1', 'R2.2');
    expect(reading.unit).toBe('V');
    expect(reading.reliable).toBe(true);
    // A high-impedance divider: the meter's input resistance is visible in the reading.
    const loaded = (220_000 * METER_INPUT) / (220_000 + METER_INPUT);
    const expected = (9 * loaded) / (R_BATTERY + 100_000 + loaded);
    const unloaded = (9 * 220_000) / (R_BATTERY + 100_000 + 220_000);
    recorder.check({ circuit: 'Divider 100 kΩ / 220 kΩ on 9 V, multimeter across R2', quantity: 'DC voltage reading', unit: 'V', reference: 'V·(R2∥10 MΩ)/(Ri+R1+R2∥10 MΩ)', expected, actual: reading.value ?? Number.NaN, tolerance: 1e-6 });
    // The reading differs from the unloaded voltage by the loading error a real meter shows.
    expect(unloaded - (reading.value ?? 0)).toBeGreaterThan(0.03);
    expect(reading.display).toMatch(/V$/);
  });

  it('reads a DC current through its 0.1 Ω shunt', async () => {
    const lab = await divider();
    lab.setParameter('R1', 'resistance', 150);
    lab.setParameter('R2', 'resistance', 330);
    const reading = await measure(lab, 'dc-current', 'R1.1');
    expect(reading.unit).toBe('A');
    recorder.check({ circuit: 'Series 150 Ω + 330 Ω on 9 V, multimeter in series', quantity: 'DC current reading (magnitude)', unit: 'A', reference: 'V/(Ri+R1+R2+0.1 Ω)', expected: 9 / (R_BATTERY + 150 + 330 + METER_SHUNT), actual: Math.abs(reading.value ?? Number.NaN), tolerance: 1e-6 });
  });

  it('reads the resistance of a part that is not powered', async () => {
    const lab = await Lab.create('Direnç ölçümü');
    lab.add('breadboard-half-400');
    lab.add('resistor-axial', { parameters: { resistance: 4_700 } });
    lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
    // Two resistors in series on the board, no source.
    lab.plug('R1.1', 'BB1.a1');
    lab.plug('R1.2', 'BB1.a10');
    lab.plug('R2.1', 'BB1.b10');
    lab.plug('R2.2', 'BB1.b20');
    const single = await measure(lab, 'resistance', 'R1.1', 'R1.2');
    expect(single.reliable).toBe(true);
    recorder.check({ circuit: 'Unpowered 4.7 kΩ resistor', quantity: 'resistance reading', unit: 'Ω', reference: 'R', expected: 4_700, actual: single.value ?? Number.NaN, tolerance: 1e-6 });
    const both = await measure(lab, 'resistance', 'R1.1', 'R2.2');
    recorder.check({ circuit: 'Unpowered 4.7 kΩ + 10 kΩ in series', quantity: 'resistance reading', unit: 'Ω', reference: 'R1+R2', expected: 14_700, actual: both.value ?? Number.NaN, tolerance: 1e-6 });
  });

  it('marks a resistance reading on a powered circuit as unreliable', async () => {
    const lab = await divider();
    const reading = await measure(lab, 'resistance', 'R2.1', 'R2.2');
    expect(reading.reliable).toBe(false);
  });
});

describe('function generator and oscilloscope signal', () => {
  const resistance = 1_000;
  const capacitance = 159.154943e-9;
  /** Frequency the generator is set to: the corner of R and C alone (1 kHz). */
  const corner = 1 / (2 * Math.PI * resistance * capacitance);
  /** Like a bench instrument, the virtual generator has 50 Ω output impedance; the set amplitude is the unloaded one. */
  const GENERATOR_IMPEDANCE = 50;
  /** Corner of the circuit the generator actually drives: its 50 Ω are in series with R. */
  const loadedCorner = 1 / (2 * Math.PI * (resistance + GENERATOR_IMPEDANCE) * capacitance);

  async function lowPass(): Promise<{ lab: Lab; settings: SimulationSettings }> {
    const lab = await Lab.create('RC alçak geçiren süzgeç');
    lab.add('breadboard-half-400');
    lab.add('resistor-axial', { parameters: { resistance } });
    lab.add('capacitor-ceramic-disc', { parameters: { capacitance } });
    lab.plug('R1.1', 'BB1.a1');
    lab.plug('R1.2', 'BB1.a10');
    lab.plug('C1.1', 'BB1.b10');
    lab.plug('C1.2', 'BB1.b20');
    const settings = defaultSimulationSettings();
    settings.instruments.functionGenerator = { enabled: true, waveform: 'sine', frequency: corner, amplitude: 2, offset: 0, dutyCycle: 0.5, positive: lab.pin('R1.1'), negative: lab.pin('C1.2') };
    return { lab, settings };
  }

  it('shows the first-order response of an RC low-pass, including the generator impedance (AC sweep)', async () => {
    const { lab, settings } = await lowPass();
    const output = lab.netOf('C1.1');
    if (!output) throw new Error('fixture');
    const run = await simulate(lab, { type: 'ac-sweep', startFrequency: corner / 100, stopFrequency: corner * 100, pointsPerDecade: 20 }, { sources: instrumentSources(settings), acInputComponentId: FUNCTION_GENERATOR_ID, acOutputNetId: output.id });
    expect(run.result.status, run.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
    const response = run.native?.frequencyResponse;
    const transfer = response?.transfer;
    if (!response || !transfer) throw new Error('The sweep has no transfer function');
    const circuit = 'RC low-pass 1 kΩ / 159.15 nF driven by the function generator (50 Ω)';
    const frequencies = Array.from(response.frequencies);
    for (const multiple of [0.1, 1, 10]) {
      let index = 0;
      frequencies.forEach((frequency, position) => {
        if (Math.abs(Math.log(frequency / (multiple * loadedCorner))) < Math.abs(Math.log((frequencies[index] ?? 1) / (multiple * loadedCorner)))) index = position;
      });
      const ratio = (frequencies[index] ?? 0) / loadedCorner;
      recorder.check({ circuit, quantity: `gain near ${multiple}·fc`, unit: 'dB', reference: '−10·log10(1+(f/fc)²), fc = 1/(2π·(R+50 Ω)·C)', expected: -10 * Math.log10(1 + ratio * ratio), actual: transfer.magnitudeDb[index] ?? Number.NaN, tolerance: 1e-3, absolute: true });
      recorder.check({ circuit, quantity: `phase near ${multiple}·fc`, unit: '°', reference: '−atan(f/fc)', expected: (-Math.atan(ratio) * 180) / Math.PI, actual: transfer.phaseDeg[index] ?? Number.NaN, tolerance: 1e-2, absolute: true });
    }
    // The engine reports the −3 dB point it found.
    const cutoff = response.cutoffFrequencies?.[0];
    expect(cutoff).toBeDefined();
    recorder.check({ circuit, quantity: 'corner frequency found by the sweep', unit: 'Hz', reference: '1/(2π·(R+50 Ω)·C)', expected: loadedCorner, actual: cutoff ?? Number.NaN, tolerance: 5e-3 });
  });

  it('shows the attenuated sine on the output in the time domain (transient)', async () => {
    const { lab, settings } = await lowPass();
    const period = 1 / corner;
    const run = await simulate(lab, { type: 'transient', stopTime: 12 * period, timeStep: period / 400 }, { sources: instrumentSources(settings) });
    expect(run.result.status, run.result.diagnostics.map((entry) => entry.message).join(' | ')).toBe('completed');
    const times = run.result.sweep?.values ?? [];
    const output = run.series('C1.1').map((value, index) => value - (run.series('C1.2')[index] ?? 0));
    const input = run.series('R1.1').map((value, index) => value - (run.series('C1.2')[index] ?? 0));
    // Amplitudes over the last four periods, after the start-up transient has decayed.
    const from = times.findIndex((time) => time >= 8 * period);
    const peak = (series: number[]): number => (Math.max(...series.slice(from)) - Math.min(...series.slice(from))) / 2;
    // Phasors at 1 kHz, where |Zc| = R: the generator's 50 Ω, R and C form a divider.
    const total = Math.hypot(resistance + GENERATOR_IMPEDANCE, resistance);
    const circuit = 'RC low-pass at 1 kHz, sine of 2 V unloaded amplitude from the 50 Ω generator';
    recorder.check({ circuit, quantity: 'amplitude at the generator terminals', unit: 'V', reference: 'A·|R+Zc|/|50 Ω+R+Zc|', expected: (2 * Math.hypot(resistance, resistance)) / total, actual: peak(input), tolerance: 2e-3 });
    recorder.check({ circuit, quantity: 'amplitude across the capacitor', unit: 'V', reference: 'A·|Zc|/|50 Ω+R+Zc|', expected: (2 * resistance) / total, actual: peak(output), tolerance: 2e-3 });
  });
});

describe('adjustable DC supply', () => {
  it('delivers the set voltage and the current the load takes', async () => {
    const lab = await Lab.create('DC güç kaynağı');
    lab.add('breadboard-half-400');
    lab.add('resistor-axial', { parameters: { resistance: 470 } });
    lab.plug('R1.1', 'BB1.a1');
    lab.plug('R1.2', 'BB1.a10');
    const settings = defaultSimulationSettings();
    settings.instruments.powerSupply = { enabled: true, voltage: 5, currentLimit: 1, positive: lab.pin('R1.1'), negative: lab.pin('R1.2') };
    const run = await simulate(lab, { type: 'dc-operating-point' }, { sources: instrumentSources(settings) });
    expect(run.result.status).toBe('completed');
    recorder.check({ circuit: 'Virtual DC supply 5 V on 470 Ω', quantity: 'voltage across the load', unit: 'V', reference: 'set voltage', expected: 5, actual: run.voltageBetween('R1.1', 'R1.2'), tolerance: 1e-6 });
    recorder.check({ circuit: 'Virtual DC supply 5 V on 470 Ω', quantity: 'load current', unit: 'A', reference: 'V/R', expected: 5 / 470, actual: run.current('R1.1'), tolerance: 1e-6 });
  });

  it('limits the current when the load would take more', async () => {
    const lab = await Lab.create('Akım sınırı');
    lab.add('breadboard-half-400');
    lab.add('resistor-axial', { parameters: { resistance: 10 } });
    lab.plug('R1.1', 'BB1.a1');
    lab.plug('R1.2', 'BB1.a10');
    const settings = defaultSimulationSettings();
    settings.instruments.powerSupply = { enabled: true, voltage: 5, currentLimit: 0.1, positive: lab.pin('R1.1'), negative: lab.pin('R1.2') };
    const run = await simulate(lab, { type: 'dc-operating-point' }, { sources: instrumentSources(settings) });
    expect(run.result.status).toBe('completed');
    recorder.check({ circuit: 'Virtual DC supply 5 V, limit 100 mA, on 10 Ω', quantity: 'load current', unit: 'A', reference: 'current limit', expected: 0.1, actual: run.current('R1.1'), tolerance: 1e-2 });
    recorder.check({ circuit: 'Virtual DC supply 5 V, limit 100 mA, on 10 Ω', quantity: 'voltage across the load', unit: 'V', reference: 'Ilimit·R', expected: 1, actual: run.voltageBetween('R1.1', 'R1.2'), tolerance: 1e-2 });
  });
});
