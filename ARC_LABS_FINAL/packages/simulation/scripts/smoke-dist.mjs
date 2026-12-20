/**
 * Derlenmiş paketin (dist/) tüketici gözüyle duman testi: yalnızca genel giriş
 * noktası içe aktarılır; DC, geçici durum ve işçi (worker_threads) yürütmesi sınanır.
 * Kullanım: npm run build:lib && node scripts/smoke-dist.mjs
 */

import { Worker } from 'node:worker_threads';
import { ProjectBuilder, SCHEMA_VERSION, SimulationWorkerClient, createSimulationEngine, fromNodeWorker, getNodeVoltage, getWaveform, sampleWaveform } from '../dist/index.js';

function check(condition, message) {
  if (!condition) throw new Error(`Duman testi başarısız: ${message}`);
  console.log(`  ✓ ${message}`);
}

const divider = new ProjectBuilder('smoke-divider')
  .add('V1', 'dc-voltage-source', { voltage: 10 })
  .add('R1', 'resistor', { resistance: 1000 })
  .add('R2', 'resistor', { resistance: 3000 })
  .connect('in', ['V1.pos', 'R1.a'])
  .connect('out', ['R1.b', 'R2.a'])
  .ground(['V1.neg', 'R2.b'])
  .build();

const rc = new ProjectBuilder('smoke-rc')
  .add('V1', 'dc-voltage-source', { voltage: 5 })
  .add('R1', 'resistor', { resistance: 10e3 })
  .add('C1', 'capacitor', { capacitance: 100e-9, initialVoltage: 0 })
  .connect('in', ['V1.pos', 'R1.a'])
  .connect('out', ['R1.b', 'C1.pos'])
  .ground(['V1.neg', 'C1.neg'])
  .build();

console.log('dist/index.js — doğrudan motor');
const engine = createSimulationEngine();
check(engine.loadProject(divider).ok, 'proje yüklendi');
const dc = await engine.run({ schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } });
check(dc.status === 'completed' && Math.abs(getNodeVoltage(dc, 'out') - 7.5) < 1e-9, `DC: V(out) = ${getNodeVoltage(dc, 'out')} V (beklenen 7,5 V)`);
engine.dispose();

console.log('dist/workers/simulation.worker.node.js — işçi iş parçacığı');
const worker = new Worker(new URL('../dist/workers/simulation.worker.node.js', import.meta.url));
const client = new SimulationWorkerClient(fromNodeWorker(worker));
await client.ready;
check((await client.loadProject(rc)).ok, 'işçide proje yüklendi');
const transient = await client.run({
  schemaVersion: SCHEMA_VERSION,
  analysis: { type: 'transient', stopTime: 3e-3, maxStep: 5e-6, startMode: 'initial-conditions' },
  probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'vc' }],
});
const wave = getWaveform(transient, 'vc');
const atTau = sampleWaveform(wave.time, wave.signal.values, 1e-3);
check(transient.status === 'completed' && Math.abs(atTau / 5 - (1 - Math.exp(-1))) < 1e-4, `geçici durum (işçi): V(τ)/V = ${(atTau / 5).toFixed(6)} (beklenen 0,632121)`);
check(wave.time instanceof Float64Array, 'dalga biçimi tipli dizi olarak aktarıldı');
await client.terminate();
console.log('Duman testi geçti.');
