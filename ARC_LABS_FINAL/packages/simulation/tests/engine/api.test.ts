/**
 * Genel API davranışı: proje yükleme/doğrulama, analizler, duraklatma,
 * sürdürme, iptal, ilerleme, eskimiş sonuç koruması, sınırlar ve kapatma.
 */

import { describe, expect, it } from 'vitest';
import {
  EngineDisposedError,
  ProjectBuilder,
  SCHEMA_VERSION,
  createSimulationEngine,
  deserializeResult,
  getComponentResult,
  getDiagnostics,
  getNodeVoltage,
  getPinCurrent,
  getPinVoltage,
  getVoltageBetween,
  getWaveform,
  hasErrors,
  resultToJson,
  sampleWaveform,
} from '../../src/index.ts';
import type { ComponentSimulationModel, SimulationProgress, SimulationRequest } from '../../src/index.ts';
import { Resistor } from '../../src/models/elements/passive.ts';

function divider(revision = 1) {
  return new ProjectBuilder('api-divider', 'API bölücü')
    .add('V1', 'dc-voltage-source', { voltage: 10 })
    .add('R1', 'resistor', { resistance: 1000 })
    .add('R2', 'resistor', { resistance: 3000 })
    .connect('in', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'R2.a'])
    .ground(['V1.neg', 'R2.b'])
    .withRevision(revision)
    .build();
}

function rcCircuit() {
  return new ProjectBuilder('api-rc')
    .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 1, frequency: 1000 })
    .add('R1', 'resistor', { resistance: 1000 })
    .add('C1', 'capacitor', { capacitance: 1e-7 })
    .connect('in', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'C1.pos'])
    .ground(['V1.neg', 'C1.neg'])
    .build();
}

const dcRequest: SimulationRequest = { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } };

describe('proje yükleme ve doğrulama', () => {
  it('geçerli projeyi yükler; anlık görüntü özeti içerik değişince değişir', () => {
    const engine = createSimulationEngine();
    const first = engine.loadProject(divider());
    expect(first.ok).toBe(true);
    expect(first.projectId).toBe('api-divider');
    expect(first.projectRevision).toBe(1);
    expect(first.snapshotId).toMatch(/^[0-9a-f]{28}$/);
    const same = engine.loadProject(divider());
    expect(same.snapshotId).toBe(first.snapshotId);
    const changed = divider();
    (changed.components[1]?.parameters as Record<string, number>).resistance = 2000;
    expect(engine.loadProject(changed).snapshotId).not.toBe(first.snapshotId);
    engine.dispose();
  });

  it.each([
    ['null', null],
    ['dizi', []],
    ['eksik alan', { schemaVersion: '1.0.0', id: 'x' }],
    ['yanlış sürüm', { ...divider(), schemaVersion: '2.0.0' }],
    ['boş kimlik', { ...divider(), id: '' }],
    ['bileşen dizi değil', { ...divider(), components: {} }],
    ['bileşen kimliksiz', { ...divider(), components: [{ definitionId: 'resistor' }] }],
    ['NaN parametre', { ...divider(), components: [{ id: 'R', definitionId: 'resistor', parameters: { resistance: Number.NaN } }] }],
    ['işlev değeri', { ...divider(), components: [{ id: 'R', definitionId: 'resistor', parameters: { resistance: () => 1 } }] }],
  ])('geçersiz proje reddedilir: %s', (_label, snapshot) => {
    const engine = createSimulationEngine();
    const loaded = engine.loadProject(snapshot);
    expect(loaded.ok).toBe(false);
    expect(loaded.snapshotId).toBeNull();
    expect(loaded.diagnostics.length).toBeGreaterThan(0);
    expect(loaded.diagnostics[0]?.severity).toBe('error');
    expect(['PROJECT_INVALID', 'PROJECT_SCHEMA_VERSION']).toContain(loaded.diagnostics[0]?.code);
    engine.dispose();
  });

  it('__proto__ anahtarı içeren veri reddedilir (prototip kirliliği koruması)', () => {
    const engine = createSimulationEngine();
    const snapshot = JSON.parse(
      '{"schemaVersion":"1.0.0","id":"p","name":"p","components":[{"id":"R1","definitionId":"resistor","parameters":{"__proto__":{"polluted":true}}}],"nets":[],"wires":[],"schematic":null,"pcb":null,"settings":{}}',
    ) as unknown;
    expect(engine.loadProject(snapshot).ok).toBe(false);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    engine.dispose();
  });

  it('yüklenen proje kopyadır: çağıranın nesnesi sonradan değişse de motor etkilenmez', async () => {
    const engine = createSimulationEngine();
    const project = divider();
    engine.loadProject(project);
    (project.components[1]?.parameters as Record<string, number>).resistance = 1;
    const result = await engine.run(dcRequest);
    expect(getNodeVoltage(result, 'out')).toBeCloseTo(7.5, 12);
    engine.dispose();
  });

  it('validateProject bağlantı ve model tanılamalarını döndürür, simülasyon çalıştırmaz', () => {
    const engine = createSimulationEngine();
    engine.loadProject(divider());
    const valid = engine.validateProject();
    expect(valid.ok).toBe(true);
    expect(valid.activeComponents).toBe(3);
    expect(valid.circuitCount).toBe(1);
    const broken = new ProjectBuilder('broken')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: -10 })
      .connect('n', ['V1.pos', 'R1.zz'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const invalid = engine.validateProject(broken);
    expect(invalid.ok).toBe(false);
    const found = invalid.diagnostics.map((entry) => entry.code);
    expect(found).toContain('PARAM_INVALID');
    expect(found).toContain('CONN_INVALID_PIN');
    // Geçici doğrulama yüklü projeyi değiştirmez.
    expect(engine.currentProjectId).toBe('api-divider');
    engine.dispose();
  });

  it('buildNetlist düğümleri ve ilkel elemanları kararlı kimliklerle listeler', () => {
    const engine = createSimulationEngine();
    engine.loadProject(divider());
    const netlist = engine.buildNetlist();
    expect(netlist.ok).toBe(true);
    expect(netlist.nodes.map((node) => node.id).sort()).toEqual(['gnd', 'in', 'out']);
    expect(netlist.nodes.find((node) => node.id === 'gnd')?.isGround).toBe(true);
    expect(netlist.elements.map((element) => `${element.id}:${element.kind}`).sort()).toEqual([
      'R1:resistor',
      'R2:resistor',
      'V1:voltage-source',
    ]);
    expect(netlist.elements.find((element) => element.id === 'R1')?.nodes).toEqual(['in', 'out']);
    expect(netlist.unknowns).toBe(3);
    engine.dispose();
  });
});

describe('analizler ve sonuç zarfı', () => {
  it('DC sonucu tüm zorunlu alanları içerir', async () => {
    const engine = createSimulationEngine();
    const loaded = engine.loadProject(divider(7));
    const result = await engine.run({ ...dcRequest, requestId: 'istek-1' });
    expect(result.status).toBe('completed');
    expect(result.schemaVersion).toBe('1.0.0');
    expect(result.analysis).toBe('dc');
    expect(result.requestId).toBe('istek-1');
    expect(result.simulationId).toMatch(/^sim-/);
    expect(result.projectId).toBe('api-divider');
    expect(result.projectRevision).toBe(7);
    expect(result.snapshotId).toBe(loaded.snapshotId);
    expect(result.simulationTime).toBe(0);
    expect(result.convergence.converged).toBe(true);
    expect(result.convergence.method).toBe('linear');
    expect(result.convergence.unknowns).toBe(3);
    expect(result.executionDurationMs).toBeGreaterThanOrEqual(0);
    expect(Date.parse(result.finishedAt)).toBeGreaterThanOrEqual(Date.parse(result.startedAt));
    expect(result.performance.elementCount).toBe(3);
    expect(getNodeVoltage(result, 'out')).toBeCloseTo(7.5, 12);
    expect(getPinVoltage(result, { componentId: 'R1', pinId: 'a' })).toBeCloseTo(10, 12);
    expect(getVoltageBetween(result, { componentId: 'R1', pinId: 'a' }, { componentId: 'R1', pinId: 'b' })).toBeCloseTo(2.5, 12);
    expect(getPinCurrent(result, { componentId: 'R1', pinId: 'a' })).toBeCloseTo(2.5e-3, 14);
    expect(getComponentResult(result, 'R2')?.power).toBeCloseTo(0.01875, 14);
    expect(result.totalPowerDissipated).toBeCloseTo(0.025, 14);
    expect(result.totalPowerDelivered).toBeCloseTo(0.025, 14);
    expect(result.sources[0]?.equivalentResistance).toBeCloseTo(4000, 9);
    expect(hasErrors(result)).toBe(false);
    expect(engine.isResultCurrent(result)).toBe(true);
    expect(engine.getResult(result.simulationId)).toBe(result);
    engine.dispose();
  });

  it('DC tarama, AC ve geçici durum istekleri motor üzerinden çalışır', async () => {
    const engine = createSimulationEngine();
    engine.loadProject(divider());
    const sweep = await engine.run({
      schemaVersion: SCHEMA_VERSION,
      analysis: { type: 'dc-sweep', sourceComponentId: 'V1', start: 0, stop: 10, points: 11 },
      probes: [{ kind: 'node-voltage', nodeId: 'out' }],
    });
    expect(sweep.status).toBe('completed');
    expect(sweep.sweep?.values.length).toBe(11);
    expect(sweep.sweep?.signals[0]?.values[4]).toBeCloseTo(3, 12);

    engine.loadProject(rcCircuit());
    const ac = await engine.run({
      schemaVersion: SCHEMA_VERSION,
      analysis: {
        type: 'ac',
        sweep: 'decade',
        startFrequency: 10,
        stopFrequency: 1e5,
        points: 10,
        inputSourceComponentId: 'V1',
        output: { pin: { componentId: 'C1', pinId: 'pos' } },
      },
    });
    expect(ac.status).toBe('completed');
    expect(ac.frequencyResponse?.cutoffFrequencies?.[0]).toBeCloseTo(1 / (2 * Math.PI * 1e-4), 3);

    const transient = await engine.run({
      schemaVersion: SCHEMA_VERSION,
      analysis: { type: 'transient', stopTime: 5e-3 },
      probes: [{ kind: 'node-voltage', nodeId: 'out' }],
    });
    expect(transient.status).toBe('completed');
    expect(transient.analysis).toBe('transient');
    expect(transient.simulationTime).toBeCloseTo(5e-3, 12);
    const wave = getWaveform(transient, 'v(out)');
    expect(wave?.time.length).toBeGreaterThan(50);
    expect(sampleWaveform(wave?.time ?? [], wave?.signal.values ?? [], 0)).toBeCloseTo(0, 9);
    expect(transient.convergence.acceptedSteps).toBeGreaterThan(50);
    engine.dispose();
  });

  it('sonuç JSON a serileştirilir ve tipli dizilerle geri yüklenir', async () => {
    const engine = createSimulationEngine();
    engine.loadProject(rcCircuit());
    const result = await engine.run({
      schemaVersion: SCHEMA_VERSION,
      analysis: { type: 'transient', stopTime: 2e-3 },
      probes: [{ kind: 'node-voltage', nodeId: 'out' }],
    });
    const json = resultToJson(result);
    const revived = deserializeResult(JSON.parse(json));
    expect(revived.waveforms?.time).toBeInstanceOf(Float64Array);
    expect(Array.from(revived.waveforms?.time ?? [])).toEqual(Array.from(result.waveforms?.time ?? []));
    expect(Array.from(revived.waveforms?.signals[0]?.values ?? [])).toEqual(Array.from(result.waveforms?.signals[0]?.values ?? []));
    expect(revived.simulationId).toBe(result.simulationId);
    engine.dispose();
  });

  it('hatalı devrede durum "failed" olur ve tanılama eyleme dönüktür; sonuç uydurulmaz', async () => {
    const engine = createSimulationEngine();
    const project = new ProjectBuilder('singular')
      .add('I1', 'dc-current-source', { current: 1e-3 })
      .add('C1', 'capacitor', { capacitance: 1e-6 })
      .connect('n', ['I1.pos', 'C1.pos'])
      .ground(['I1.neg', 'C1.neg'])
      .build();
    engine.loadProject(project);
    const result = await engine.run({ ...dcRequest, options: { floatingNodeConductance: 0 } });
    expect(result.status).toBe('failed');
    expect(result.convergence.converged).toBe(false);
    expect(Object.keys(result.nodeVoltages)).toEqual([]);
    expect(Object.keys(result.components)).toEqual([]);
    const errors = getDiagnostics(result, { severity: 'error' });
    expect(errors.map((entry) => entry.code)).toContain('NUM_SINGULAR_MATRIX');
    expect(errors[0]?.kind).toBe('simulation-error');
    expect(errors[0]?.hint).toBeTruthy();
    expect(getDiagnostics(result, { code: 'CONN_FLOATING_NODE' }).length).toBe(1);
    engine.dispose();
  });

  it('yakınsama başarısızlığı açıkça bildirilir: "Simülasyon yakınsamadı"', async () => {
    const engine = createSimulationEngine();
    const project = new ProjectBuilder('no-converge')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('D1', 'diode')
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('d', ['R1.b', 'D1.anode'])
      .ground(['V1.neg', 'D1.cathode'])
      .build();
    engine.loadProject(project);
    const result = await engine.run({
      ...dcRequest,
      options: { maxDcIterations: 2, gminStepping: false, sourceStepping: false },
    });
    expect(result.status).toBe('failed');
    const entry = getDiagnostics(result, { code: 'NUM_NO_CONVERGENCE' })[0];
    expect(entry?.message.startsWith('Simülasyon yakınsamadı')).toBe(true);
    expect(entry?.severity).toBe('error');
    expect(result.convergence.converged).toBe(false);
    expect(result.convergence.iterations).toBeGreaterThan(0);
    // Varsayılan seçeneklerle aynı devre çözülür.
    const ok = await engine.run(dcRequest);
    expect(ok.status).toBe('completed');
    engine.dispose();
  });

  it.each([
    ['şema sürümü', { schemaVersion: '9.0.0', analysis: { type: 'dc' } }],
    ['analiz yok', { schemaVersion: '1.0.0' }],
    ['bilinmeyen analiz', { schemaVersion: '1.0.0', analysis: { type: 'noise' } }],
    ['geçersiz tolerans', { schemaVersion: '1.0.0', analysis: { type: 'dc' }, options: { reltol: -1 } }],
    ['geçersiz sınır', { schemaVersion: '1.0.0', analysis: { type: 'dc' }, limits: { maxTimeSteps: 0 } }],
    ['sonda dizi değil', { schemaVersion: '1.0.0', analysis: { type: 'dc' }, probes: 'x' }],
  ])('geçersiz istek reddedilir: %s', async (_label, request) => {
    const engine = createSimulationEngine();
    engine.loadProject(divider());
    const result = await engine.run(request as unknown as SimulationRequest);
    expect(result.status).toBe('failed');
    expect(getDiagnostics(result, { code: 'REQUEST_INVALID' }).length).toBeGreaterThan(0);
    engine.dispose();
  });

  it('proje yüklenmeden çalıştırma açık hata verir', async () => {
    const engine = createSimulationEngine();
    const result = await engine.run(dcRequest);
    expect(result.status).toBe('failed');
    expect(getDiagnostics(result, { code: 'REQUEST_INVALID' })[0]?.message).toContain('proje');
    engine.dispose();
  });

  it('İngilizce yerel ayar tanılama iletilerini çevirir', async () => {
    const engine = createSimulationEngine({ locale: 'en' });
    const project = new ProjectBuilder('en')
      .add('V1', 'battery', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 100 })
      .connect('p', ['V1.pos', 'R1.a'])
      .connect('m', ['V1.neg', 'R1.b'])
      .build();
    engine.loadProject(project);
    const result = await engine.run(dcRequest);
    expect(getDiagnostics(result, { code: 'CONN_NO_GROUND' })[0]?.message).toBe('No ground connection was found in the circuit.');
    engine.dispose();
  });
});

describe('yürütme denetimi', () => {
  const longTransient: SimulationRequest = {
    schemaVersion: SCHEMA_VERSION,
    analysis: { type: 'transient', stopTime: 2, maxStep: 2e-6 },
    probes: [{ kind: 'node-voltage', nodeId: 'out' }],
    progressIntervalMs: 5,
  };

  it('iptal: çalışan simülasyon hızla durur ve o ana kadarki dalga biçimi döner', async () => {
    const engine = createSimulationEngine({ sliceMs: 5 });
    engine.loadProject(rcCircuit());
    const handle = engine.start(longTransient);
    const updates: SimulationProgress[] = [];
    handle.onProgress((progress) => updates.push({ ...progress }));
    await new Promise((resolve) => setTimeout(resolve, 60));
    const cancelAt = performance.now();
    handle.cancel();
    const result = await handle.result;
    const latency = performance.now() - cancelAt;
    expect(result.status).toBe('cancelled');
    expect(latency).toBeLessThan(250);
    expect(result.simulationTime).toBeGreaterThan(0);
    expect(result.simulationTime).toBeLessThan(2);
    expect(result.waveforms?.time.length ?? 0).toBeGreaterThan(10);
    expect(getDiagnostics(result, { code: 'SIM_CANCELLED' }).length).toBe(1);
    expect(handle.status).toBe('cancelled');
    expect(updates.some((update) => update.status === 'running' && update.fraction > 0)).toBe(true);
    expect(updates[updates.length - 1]?.status).toBe('cancelled');
    expect(engine.activeSimulations).toBe(0);
    engine.dispose();
  });

  it('duraklat / sürdür: duraklatılmışken simülasyon zamanı ilerlemez', async () => {
    const engine = createSimulationEngine({ sliceMs: 5 });
    engine.loadProject(rcCircuit());
    const handle = engine.start(longTransient);
    await new Promise((resolve) => setTimeout(resolve, 40));
    handle.pause();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(handle.status).toBe('paused');
    const frozen = handle.progress.simulationTime;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(handle.progress.simulationTime).toBe(frozen);
    expect(handle.progress.status).toBe('paused');
    handle.resume();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(handle.status).toBe('running');
    expect(handle.progress.simulationTime).toBeGreaterThan(frozen);
    handle.cancel();
    const result = await handle.result;
    expect(result.status).toBe('cancelled');
    engine.dispose();
  });

  it('duraklatılmış simülasyon iptal edilebilir', async () => {
    const engine = createSimulationEngine({ sliceMs: 5 });
    engine.loadProject(rcCircuit());
    const handle = engine.start(longTransient);
    handle.pause();
    await new Promise((resolve) => setTimeout(resolve, 30));
    handle.cancel();
    const result = await handle.result;
    expect(result.status).toBe('cancelled');
    engine.dispose();
  });

  it('farklı bir proje yüklenince çalışan simülasyon iptal edilir ve sonuç eskimiş sayılır', async () => {
    const engine = createSimulationEngine({ sliceMs: 5 });
    engine.loadProject(rcCircuit());
    const handle = engine.start(longTransient);
    await new Promise((resolve) => setTimeout(resolve, 30));
    engine.loadProject(divider());
    const result = await handle.result;
    expect(result.status).toBe('cancelled');
    expect(getDiagnostics(result, { code: 'STALE_SNAPSHOT' }).length).toBe(1);
    expect(engine.isResultCurrent(result)).toBe(false);
    const fresh = await engine.run(dcRequest);
    expect(engine.isResultCurrent(fresh)).toBe(true);
    engine.dispose();
  });

  it('duvar saati sınırı aşılırsa kısmi sonuç ve LIMIT_EXCEEDED döner', async () => {
    const engine = createSimulationEngine({ sliceMs: 5 });
    engine.loadProject(rcCircuit());
    const result = await engine.run({ ...longTransient, limits: { maxWallTimeMs: 40 } });
    expect(result.status).toBe('partial');
    expect(getDiagnostics(result, { code: 'LIMIT_EXCEEDED' })[0]?.params.limit).toBe('maxWallTimeMs');
    expect(result.simulationTime).toBeGreaterThan(0);
    expect(result.simulationTime).toBeLessThan(2);
    engine.dispose();
  });

  it('çalışan simülasyona etkileşimli durum değişikliği uygulanır (canlı anahtar)', async () => {
    const engine = createSimulationEngine({ sliceMs: 2 });
    const project = new ProjectBuilder('live-switch')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('S1', 'switch-spst', { closed: false })
      .add('R1', 'resistor', { resistance: 1000 })
      .connect('in', ['V1.pos', 'S1.a'])
      .connect('out', ['S1.b', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    engine.loadProject(project);
    const handle = engine.start({
      schemaVersion: SCHEMA_VERSION,
      analysis: { type: 'transient', stopTime: 0.5, maxStep: 2e-6 },
      probes: [{ kind: 'node-voltage', nodeId: 'out' }],
      progressIntervalMs: 2,
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const before = handle.progress.nodeVoltages?.out ?? Number.NaN;
    expect(before).toBeLessThan(0.01);
    expect(engine.setComponentState('S1', { closed: true })).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    const after = handle.progress.nodeVoltages?.out ?? Number.NaN;
    expect(after).toBeGreaterThan(4.9);
    expect(handle.progress.components?.S1?.visual?.switchClosed).toBe(true);
    handle.cancel();
    const result = await handle.result;
    const values = result.waveforms?.signals[0]?.values ?? new Float64Array(0);
    expect(values[0]).toBeLessThan(0.01);
    expect(values[values.length - 1]).toBeGreaterThan(4.9);
    engine.dispose();
  });

  it('gerçek zaman ölçeği: simülasyon zamanı duvar saatini aşmaz', async () => {
    const engine = createSimulationEngine({ sliceMs: 2 });
    engine.loadProject(rcCircuit());
    const started = performance.now();
    const result = await engine.run({
      schemaVersion: SCHEMA_VERSION,
      analysis: { type: 'transient', stopTime: 0.12, realTimeFactor: 1 },
      probes: [{ kind: 'node-voltage', nodeId: 'out' }],
    });
    const elapsed = (performance.now() - started) / 1000;
    expect(result.status).toBe('completed');
    expect(elapsed).toBeGreaterThan(0.1);
    engine.dispose();
  });

  it('gerçek zaman ölçeği: kaba adımlı uzun (canlı) çalışmada da simülasyon zamanı duvar saatini izler', async () => {
    // Doğrusal bölücü, 1 saatlik pencere, 0,1 ms adım: bir dilimde saniyelerce devre zamanı
    // hesaplanabilir. Eşleme, hesabı duvar saatinin bir dilim ötesinde durdurmalıdır.
    for (const realTimeFactor of [1, 0.25]) {
      const engine = createSimulationEngine();
      engine.loadProject(divider());
      const handle = engine.start({
        schemaVersion: SCHEMA_VERSION,
        analysis: { type: 'transient', stopTime: 3600, timeStep: 1e-4, storage: 'ring', maxPoints: 200, realTimeFactor },
        limits: { maxTimeSteps: Number.MAX_SAFE_INTEGER },
      });
      const started = performance.now();
      let ahead = 0;
      const stop = handle.onProgress((progress) => {
        const wall = (performance.now() - started) / 1000;
        ahead = Math.max(ahead, progress.simulationTime - wall * realTimeFactor);
      });
      await new Promise((resolve) => setTimeout(resolve, 400));
      const wall = (performance.now() - started) / 1000;
      handle.cancel();
      const result = await handle.result;
      stop();
      expect(result.status).toBe('cancelled');
      // Hiçbir bildirimde bir dilimden (12 ms) fazla önde değil; pay: zamanlayıcı gecikmesi.
      expect(ahead).toBeLessThan(0.05);
      expect(result.simulationTime).toBeLessThan((wall + 0.05) * realTimeFactor);
      // ... ve geride de kalmaz (bu devre gerçek zamandan çok daha hızlı çözülür).
      expect(result.simulationTime).toBeGreaterThan(wall * realTimeFactor * 0.6);
      engine.dispose();
    }
  });

  it('reset çalışan işleri iptal eder ve saklanan sonuçları temizler; dispose sonrası çağrılar hata verir', async () => {
    const engine = createSimulationEngine({ sliceMs: 5 });
    engine.loadProject(rcCircuit());
    const done = await engine.run({ schemaVersion: SCHEMA_VERSION, analysis: { type: 'transient', stopTime: 1e-3 } });
    expect(engine.getResult(done.simulationId)).toBeDefined();
    const handle = engine.start(longTransient);
    await new Promise((resolve) => setTimeout(resolve, 20));
    engine.reset();
    expect((await handle.result).status).toBe('cancelled');
    expect(engine.getResult(done.simulationId)).toBeUndefined();
    expect(engine.currentProjectId).toBe('api-rc');

    const pending = engine.start(longTransient);
    await new Promise((resolve) => setTimeout(resolve, 20));
    engine.dispose();
    expect((await pending.result).status).toBe('cancelled');
    expect(engine.isDisposed).toBe(true);
    expect(engine.activeSimulations).toBe(0);
    expect(() => engine.loadProject(divider())).toThrow(EngineDisposedError);
    expect(() => engine.start(dcRequest)).toThrow(EngineDisposedError);
    engine.dispose(); // ikinci çağrı zararsızdır
  });

  it('sonuç geçmişi sınırlıdır (bellek büyümez)', async () => {
    const engine = createSimulationEngine({ resultHistory: 3 });
    engine.loadProject(divider());
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await engine.run(dcRequest)).simulationId);
    expect(ids.slice(0, 3).every((id) => engine.getResult(id) === undefined)).toBe(true);
    expect(ids.slice(3).every((id) => engine.getResult(id) !== undefined)).toBe(true);
    engine.dispose();
  });
});

describe('model kaydı', () => {
  it('özel model kaydedilir ve simülasyonda kullanılır; çakışan kimlik reddedilir', async () => {
    const thermistorLike: ComponentSimulationModel = {
      modelId: 'test-fixed-load',
      displayName: { tr: 'Test yükü', en: 'Test load' },
      category: 'test',
      domain: 'analog',
      capability: 'experimental',
      fidelity: 'ideal',
      pins: [{ id: 'p' }, { id: 'n' }],
      parameters: [{ name: 'ohms', type: 'number', unit: 'Ω', default: 50, min: 0, exclusiveMin: true, description: 'Direnç' }],
      limitations: ['Yalnızca test amaçlıdır.'],
      buildAnalog(ctx) {
        ctx.add(new Resistor(ctx.elementId(), ctx.componentId, ctx.node('p'), ctx.node('n'), ctx.params.num('ohms'), ['p', 'n']));
      },
    };
    const engine = createSimulationEngine();
    engine.registerModel(thermistorLike);
    expect(() => engine.registerModel(thermistorLike)).toThrow();
    engine.registerModel(thermistorLike, { replace: true });
    const project = new ProjectBuilder('custom')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('X1', 'test-fixed-load', { ohms: 250 })
      .connect('n1', ['V1.pos', 'X1.p'])
      .ground(['V1.neg', 'X1.n'])
      .build();
    engine.loadProject(project);
    const result = await engine.run(dcRequest);
    expect(getPinCurrent(result, { componentId: 'X1', pinId: 'p' })).toBeCloseTo(0.02, 14);
    expect(getDiagnostics(result, { code: 'MODEL_EXPERIMENTAL' })[0]?.componentIds).toEqual(['X1']);
    // Bir motorun kaydı diğerini etkilemez.
    const other = createSimulationEngine();
    expect(other.registry.has('test-fixed-load')).toBe(false);
    other.dispose();
    engine.dispose();
  });

  it('doğrulama kaydı olmayan model "doğrulanmış" olarak kaydedilemez', () => {
    const engine = createSimulationEngine();
    expect(() =>
      engine.registerModel({
        modelId: 'fake-validated',
        displayName: { tr: 'x', en: 'x' },
        category: 'test',
        domain: 'analog',
        capability: 'validated-full',
        fidelity: 'ideal',
        pins: [{ id: 'a' }],
        parameters: [],
        limitations: [],
        buildAnalog() {
          /* boş */
        },
      }),
    ).toThrow(/doğrulama kaydı/);
    expect(() =>
      engine.registerModel({
        modelId: 'fake-implemented',
        displayName: { tr: 'x', en: 'x' },
        category: 'test',
        domain: 'analog',
        capability: 'experimental',
        fidelity: 'ideal',
        pins: [{ id: 'a' }],
        parameters: [],
        limitations: [],
      }),
    ).toThrow(/davranış uygulaması yok/);
    engine.dispose();
  });
});
