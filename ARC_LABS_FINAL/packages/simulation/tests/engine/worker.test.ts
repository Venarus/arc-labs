/**
 * İşçi iş parçacığı yürütmesi: sonuç aktarımı, ilerleme, duraklatma/iptal,
 * ana iş parçacığının yanıt vermeye devam etmesi ve kaynak temizliği.
 * Gerçek bir Node.js `worker_threads` işçisi kullanılır (taklit değil).
 */

import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectBuilder, SCHEMA_VERSION, SimulationWorkerClient, WorkerClientError, fromNodeWorker } from '../../src/index.ts';
import type { SimulationProgress, SimulationRequest } from '../../src/index.ts';
import { createWorkerHost } from '../../src/workers/workerHost.ts';
import type { WorkerResponse } from '../../src/workers/protocol.ts';

const WORKER_URL = new URL('../../src/workers/simulation.worker.node.ts', import.meta.url);

function rcProject() {
  return new ProjectBuilder('worker-rc')
    .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 1, frequency: 1000 })
    .add('R1', 'resistor', { resistance: 1000 })
    .add('C1', 'capacitor', { capacitance: 1e-7 })
    .connect('in', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'C1.pos'])
    .ground(['V1.neg', 'C1.neg'])
    .build();
}

const longTransient: SimulationRequest = {
  schemaVersion: SCHEMA_VERSION,
  analysis: { type: 'transient', stopTime: 5, maxStep: 2e-6 },
  probes: [{ kind: 'node-voltage', nodeId: 'out' }],
  progressIntervalMs: 10,
};

interface Spawned {
  worker: Worker;
  client: SimulationWorkerClient;
  exited: Promise<number>;
}

const spawned: Spawned[] = [];

function spawn(): Spawned {
  const worker = new Worker(WORKER_URL);
  const exited = new Promise<number>((resolve) => worker.once('exit', resolve));
  const client = new SimulationWorkerClient(fromNodeWorker(worker), { sliceMs: 5 });
  const entry = { worker, client, exited };
  spawned.push(entry);
  return entry;
}

afterEach(async () => {
  for (const entry of spawned.splice(0)) {
    if (!entry.client.isTerminated) await entry.client.terminate();
  }
});

describe('simülasyon işçisi', () => {
  it('projeyi yükler, DC ve geçici durum sonuçlarını tipli dizilerle döndürür', async () => {
    const { client } = spawn();
    const loaded = await client.loadProject(rcProject());
    expect(loaded.ok).toBe(true);
    const validation = await client.validateProject();
    expect(validation.ok).toBe(true);
    const netlist = await client.buildNetlist();
    expect(netlist.elements.length).toBe(3);

    const dc = await client.run({ schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } });
    expect(dc.status).toBe('completed');
    expect(dc.snapshotId).toBe(loaded.snapshotId);

    const transient = await client.run({
      schemaVersion: SCHEMA_VERSION,
      analysis: { type: 'transient', stopTime: 5e-3 },
      probes: [{ kind: 'node-voltage', nodeId: 'out' }],
    });
    expect(transient.status).toBe('completed');
    expect(transient.waveforms?.time).toBeInstanceOf(Float64Array);
    expect(transient.waveforms?.signals[0]?.values).toBeInstanceOf(Float64Array);
    expect(transient.waveforms?.time.length).toBeGreaterThan(50);
    // Kalıcı durumda genlik 1/√(1 + (f/fc)²), fc = 1591,5 Hz
    const values = transient.waveforms?.signals[0]?.values ?? new Float64Array(0);
    const time = transient.waveforms?.time ?? new Float64Array(0);
    let peak = 0;
    for (let k = 0; k < values.length; k++) if ((time[k] as number) > 3e-3) peak = Math.max(peak, Math.abs(values[k] as number));
    expect(peak).toBeCloseTo(1 / Math.sqrt(1 + (1000 / 1591.549) ** 2), 2);
    await client.dispose();
  });

  it('geçersiz proje işçide reddedilir (ok = false), işçi çalışmaya devam eder', async () => {
    const { client } = spawn();
    const loaded = await client.loadProject({ schemaVersion: '1.0.0', id: '' });
    expect(loaded.ok).toBe(false);
    expect(loaded.diagnostics[0]?.code).toBe('PROJECT_INVALID');
    expect((await client.ping()).activeSimulations).toBe(0);
    await client.dispose();
  });

  it('ağır hesaplama sırasında ana iş parçacığı yanıt vermeyi sürdürür; ilerleme, duraklatma ve iptal çalışır', async () => {
    const { client } = spawn();
    await client.loadProject(rcProject());
    const handle = client.start(longTransient);
    const updates: SimulationProgress[] = [];
    handle.onProgress((progress) => updates.push(progress));

    // Ana iş parçacığı zamanlayıcı gecikmesi: işçi çalışırken 5 ms'lik zamanlayıcıların sapması ölçülür.
    let worstDelay = 0;
    for (let i = 0; i < 20; i++) {
      const before = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 5));
      worstDelay = Math.max(worstDelay, performance.now() - before - 5);
    }
    expect(worstDelay).toBeLessThan(100);
    expect(updates.length).toBeGreaterThan(2);
    expect(updates[updates.length - 1]?.fraction).toBeGreaterThan(0);
    expect((await client.ping()).activeSimulations).toBe(1);

    handle.pause();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(handle.status).toBe('paused');
    const frozen = handle.progress?.simulationTime ?? -1;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(handle.progress?.simulationTime).toBe(frozen);

    handle.resume();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(handle.progress?.simulationTime ?? 0).toBeGreaterThan(frozen);

    const cancelAt = performance.now();
    handle.cancel();
    const result = await handle.result;
    expect(performance.now() - cancelAt).toBeLessThan(300);
    expect(result.status).toBe('cancelled');
    expect(result.waveforms?.time.length ?? 0).toBeGreaterThan(10);
    expect(handle.status).toBe('cancelled');
    expect(client.activeSimulations).toBe(0);
    await client.dispose();
  });

  it('dispose: çalışan iş iptal edilir, iş parçacığı sonlanır, sonraki çağrılar reddedilir', async () => {
    const { client, exited } = spawn();
    await client.loadProject(rcProject());
    const handle = client.start(longTransient);
    await new Promise((resolve) => setTimeout(resolve, 40));
    await client.dispose();
    const result = await handle.result;
    expect(result.status).toBe('cancelled');
    const exitCode = await exited;
    expect(typeof exitCode).toBe('number');
    expect(client.isTerminated).toBe(true);
    expect(client.pendingRequests).toBe(0);
    expect(client.activeSimulations).toBe(0);
    await expect(client.loadProject(rcProject())).rejects.toBeInstanceOf(WorkerClientError);
    await client.dispose(); // ikinci çağrı zararsız
  });

  it('terminate: yanıt beklemeden sonlandırma bekleyen sonuçları açık hatayla reddeder', async () => {
    const { client, exited } = spawn();
    await client.loadProject(rcProject());
    const handle = client.start(longTransient);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const rejection = handle.result.then(
      () => null,
      (error: unknown) => error,
    );
    await client.terminate();
    const error = await rejection;
    expect(error).toBeInstanceOf(WorkerClientError);
    expect((error as Error).name).toBe('WorkerTerminated');
    await exited;
    expect(handle.status).toBe('failed');
  });

  it('birden fazla işçi birbirinden yalıtılmıştır', async () => {
    const a = spawn();
    const b = spawn();
    const divider = new ProjectBuilder('worker-div')
      .add('V1', 'dc-voltage-source', { voltage: 8 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('R2', 'resistor', { resistance: 300 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('out', ['R1.b', 'R2.a'])
      .ground(['V1.neg', 'R2.b'])
      .build();
    await a.client.loadProject(rcProject());
    await b.client.loadProject(divider);
    const [first, second] = await Promise.all([
      a.client.run({ schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } }),
      b.client.run({ schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } }),
    ]);
    expect(first.projectId).toBe('worker-rc');
    expect(second.projectId).toBe('worker-div');
    expect(second.nodeVoltages.out).toBeCloseTo(6, 12);
    await Promise.all([a.client.dispose(), b.client.dispose()]);
  });
});

describe('işçi ileti işleyicisi (ortamdan bağımsız)', () => {
  it('bilinmeyen ve bozuk iletiler işçiyi çökertmez', async () => {
    const posted: WorkerResponse[] = [];
    const host = createWorkerHost({ post: (message) => posted.push(message) });
    host.handle(null);
    host.handle(42);
    host.handle({});
    host.handle({ type: 'nope', requestId: 7 });
    host.handle({ type: 'control', simulationKey: 'yok', action: 'cancel' });
    host.handle({ type: 'loadProject', requestId: 8, snapshot: 'bozuk' });
    expect(posted.length).toBe(2);
    expect(posted[0]).toMatchObject({ type: 'response', requestId: 7, ok: false });
    expect(posted[1]).toMatchObject({ type: 'response', requestId: 8, ok: true });
    expect((posted[1] as { value: { ok: boolean } }).value.ok).toBe(false);
    expect(host.activeSimulations).toBe(0);
    // Kapatma: yanıt gönderilir ve port kapatılır.
    let closed = false;
    const closing = createWorkerHost({ post: (message) => posted.push(message), close: () => (closed = true) });
    closing.handle({ type: 'dispose', requestId: 1 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(closed).toBe(true);
  });

  it('başlatmanın hemen ardından yapılan iptal ve durum değişikliği kaybolmaz', async () => {
    const { client } = spawn();
    await client.loadProject(rcProject());
    // Tutamaç döner dönmez yapılan çağrılar: işçi bu işi henüz tanımıyor. İletiler başlatma
    // isteğinden önce giderse yok sayılır ve iptal edildiği sanılan iş çalışmayı sürdürür.
    const cancelled = client.start(longTransient);
    cancelled.cancel();
    const result = await cancelled.result;
    expect(result.status).toBe('cancelled');
    expect((await client.ping()).activeSimulations).toBe(0);

    const paused = client.start(longTransient);
    paused.pause();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(paused.status).toBe('paused');
    paused.cancel();
    expect((await paused.result).status).toBe('cancelled');
    await client.dispose();
  }, 20_000);
});
