#!/usr/bin/env node
/**
 * Visual evidence for the motor driver models (development increment 1).
 *
 * Runs two transient simulations with the BUILT simulation engine (packages/simulation/dist, run
 * `npm run build` first) and writes the raw waveforms to docs/development/driver-evidence.json:
 *
 *   A. L293D channel 1 drives an RL load (10 mH, 20 Ω) from VCC2 = 12 V; the enable goes low at 2 ms.
 *      The coil current then flows through the internal lower clamp diode: the output goes about one
 *      diode drop (−1.3 V at 0.6 A per SLRS008D) below ground while the current decays.
 *   B. L298 full bridge drives the library DC motor model from VS = 12 V with the four external
 *      recirculation diodes the ST datasheet asks for (§5.3, Figure 8); IN1/IN2 swap at 100 ms, so
 *      the motor reverses.
 *
 * Nothing here is drawn by hand: every sample is a result of the engine.
 *   node docs/development/driver-evidence.mjs
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProjectBuilder, SCHEMA_VERSION, createSimulationEngine } from '../../packages/simulation/dist/index.js';

const here = dirname(fileURLToPath(import.meta.url));

async function run(project, analysis, probes) {
  const engine = createSimulationEngine();
  try {
    const loaded = engine.loadProject(project);
    if (!loaded.ok) throw new Error(loaded.diagnostics.map((entry) => entry.message).join(' | '));
    const result = await engine.run({ schemaVersion: SCHEMA_VERSION, analysis, probes });
    if (result.status !== 'completed') throw new Error(`simulation ${result.status}: ${result.diagnostics.map((entry) => entry.message).join(' | ')}`);
    const waveforms = result.waveforms;
    const series = Object.fromEntries(waveforms.signals.map((signal) => [signal.id, Array.from(signal.values)]));
    return { time: Array.from(waveforms.time), series, diagnostics: result.diagnostics.map((entry) => `${entry.code}: ${entry.message}`) };
  } finally {
    engine.dispose();
  }
}

/* A. L293D, inductive load switched off by the enable */
const l293d = new ProjectBuilder('l293d-inductive')
  .add('VL', 'dc-voltage-source', { voltage: 5 })
  .add('VS', 'dc-voltage-source', { voltage: 12 })
  .add('VEN', 'dc-voltage-source', { voltage: 5, waveform: 'pulse', low: 5, high: 0, delay: 2e-3, riseTime: 1e-7, fallTime: 1e-7, width: 1, period: 2 })
  .add('U1', 'l293d', {})
  .add('L1', 'inductor', { inductance: 10e-3 })
  .add('RL', 'resistor', { resistance: 20 })
  .connect('vcc1', ['VL.pos', 'U1.vcc1', 'U1.in1'])
  .connect('vcc2', ['VS.pos', 'U1.vcc2'])
  .connect('en', ['VEN.pos', 'U1.en12'])
  .connect('y1', ['U1.out1', 'L1.a'])
  .connect('m', ['L1.b', 'RL.a'])
  .ground(['VL.neg', 'VS.neg', 'VEN.neg', 'U1.gnd1', 'RL.b'])
  .build();
const a = await run(l293d, { type: 'transient', stopTime: 4e-3, maxStep: 2e-6 }, [
  { kind: 'node-voltage', id: 'y1', nodeId: 'y1' },
  { kind: 'node-voltage', id: 'en', nodeId: 'en' },
  { kind: 'component-current', id: 'iL', componentId: 'L1', pinId: 'a' },
]);

/* B. L298 full bridge reversing a DC motor */
const l298 = new ProjectBuilder('l298-motor')
  .add('VL', 'dc-voltage-source', { voltage: 5 })
  .add('VS', 'dc-voltage-source', { voltage: 12 })
  .add('VI1', 'dc-voltage-source', { voltage: 5, waveform: 'pulse', low: 5, high: 0, delay: 0.1, riseTime: 1e-6, fallTime: 1e-6, width: 10, period: 20 })
  .add('VI2', 'dc-voltage-source', { voltage: 0, waveform: 'pulse', low: 0, high: 5, delay: 0.1, riseTime: 1e-6, fallTime: 1e-6, width: 10, period: 20 })
  .add('U1', 'l298', {})
  .add('M1', 'dc-motor', {})
  .add('D1', 'diode', {})
  .add('D2', 'diode', {})
  .add('D3', 'diode', {})
  .add('D4', 'diode', {})
  .connect('vss', ['VL.pos', 'U1.vss', 'U1.ena'])
  .connect('vs', ['VS.pos', 'U1.vs', 'D1.cathode', 'D2.cathode'])
  .connect('in1', ['VI1.pos', 'U1.in1'])
  .connect('in2', ['VI2.pos', 'U1.in2'])
  .connect('o1', ['U1.out1', 'M1.pos', 'D1.anode', 'D3.cathode'])
  .connect('o2', ['U1.out2', 'M1.neg', 'D2.anode', 'D4.cathode'])
  .ground(['VL.neg', 'VS.neg', 'VI1.neg', 'VI2.neg', 'U1.gnd', 'U1.sensea', 'D3.anode', 'D4.anode'])
  .build();
const b = await run(l298, { type: 'transient', stopTime: 0.25, maxStep: 2e-4 }, [
  { kind: 'node-voltage', id: 'o1', nodeId: 'o1' },
  { kind: 'node-voltage', id: 'o2', nodeId: 'o2' },
  { kind: 'component-current', id: 'iM', componentId: 'M1', pinId: 'pos' },
]);

const output = join(here, 'driver-evidence.json');
writeFileSync(output, `${JSON.stringify({ generatedBy: 'docs/development/driver-evidence.mjs', l293dInductive: a, l298Motor: b }, null, 0)}\n`);
console.log(`wrote ${output}: A ${a.time.length} points, B ${b.time.length} points`);
console.log('A diagnostics:', a.diagnostics.join(' / ') || 'none');
console.log('B diagnostics:', b.diagnostics.join(' / ') || 'none');
