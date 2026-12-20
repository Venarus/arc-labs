/**
 * Makinece okunabilir sözleşmeler (contracts/*.schema.json): gerçek motor
 * istekleri, sonuçları, tanılamaları ve model kataloğu şemalara karşı
 * doğrulanır. Ayrıca dalga biçimi bellek sınırları sınanır.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import type { ValidateFunction } from 'ajv';
import { describe, expect, it } from 'vitest';
import { ProjectBuilder, SCHEMA_VERSION, createSimulationEngine, deserializeResult, resultToJson, serializeResult } from '../../src/index.ts';
import type { Project, SimulationRequest, SimulationResult } from '../../src/index.ts';
import { blinkSource, buildHex } from '../../examples/firmware/sources.ts';
import { buildCatalog } from '../../scripts/generate-catalog.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function load(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(ROOT, 'contracts', name), 'utf8')) as Record<string, unknown>;
}

const ajv = new Ajv({ strict: true, allowUnionTypes: true, allErrors: true });
const diagnosticSchema = load('diagnostic.schema.json');
ajv.addSchema(diagnosticSchema);
const validateDiagnostic = ajv.getSchema(diagnosticSchema.$id as string) as ValidateFunction;
const validateProject = ajv.compile(load('project.schema.json'));
const validateRequest = ajv.compile(load('simulation-request.schema.json'));
const validateResult = ajv.compile(load('simulation-result.schema.json'));
const validateCatalog = ajv.compile(load('component-model.schema.json'));

function expectValid(validate: ValidateFunction, value: unknown): void {
  const ok = validate(value);
  expect(ok, JSON.stringify(validate.errors?.slice(0, 5), null, 1)).toBe(true);
}

function rc(): Project {
  return new ProjectBuilder('contract-rc', 'RC')
    .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 1, frequency: 1000, acMagnitude: 1 })
    .add('R1', 'resistor', { resistance: 1000 })
    .add('C1', 'capacitor', { capacitance: 1e-7 })
    .connect('in', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'C1.pos'])
    .ground(['V1.neg', 'C1.neg'])
    .build();
}

function ledCircuit(): Project {
  return new ProjectBuilder('contract-led')
    .add('V1', 'dc-voltage-source', { voltage: 5 })
    .add('R1', 'resistor', { resistance: 220 })
    .add('D1', 'led', { color: 'red' })
    .connect('a', ['V1.pos', 'R1.a'])
    .connect('b', ['R1.b', 'D1.anode'])
    .ground(['V1.neg', 'D1.cathode'])
    .build();
}

function mixedCircuit(): Project {
  return new ProjectBuilder('contract-mixed')
    .add('U1', 'arduino-uno', { firmware: buildHex(blinkSource(200)) })
    .add('R1', 'resistor', { resistance: 220 })
    .add('D1', 'led', { color: 'green' })
    .connect('d13', ['U1.D13', 'R1.a'])
    .connect('led', ['R1.b', 'D1.anode'])
    .ground(['U1.GND', 'D1.cathode'])
    .build();
}

function digitalCircuit(): Project {
  return new ProjectBuilder('contract-digital')
    .add('A', 'logic-input', { level: 'H' })
    .add('CLK', 'clock-source', { frequency: 1e6 })
    .add('U1', 'logic-and')
    .connect('a', ['A.out', 'U1.a'])
    .connect('clk', ['CLK.out', 'U1.b'])
    .connect('y', ['U1.y'])
    .build();
}

const CASES: [string, () => Project, SimulationRequest][] = [
  ['DC (doğrusal olmayan)', ledCircuit, { schemaVersion: SCHEMA_VERSION, requestId: 'r-dc', analysis: { type: 'dc' } }],
  [
    'DC taraması',
    ledCircuit,
    { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc-sweep', sourceComponentId: 'V1', start: 0, stop: 5, points: 11 }, probes: [{ kind: 'component-current', componentId: 'D1', pinId: 'anode' }] },
  ],
  [
    'AC',
    rc,
    {
      schemaVersion: SCHEMA_VERSION,
      analysis: { type: 'ac', sweep: 'decade', startFrequency: 10, stopFrequency: 1e5, points: 10, inputSourceComponentId: 'V1', output: { pin: { componentId: 'C1', pinId: 'pos' } } },
      probes: [{ kind: 'node-voltage', nodeId: 'out' }],
    },
  ],
  [
    'geçici durum',
    rc,
    {
      schemaVersion: SCHEMA_VERSION,
      analysis: { type: 'transient', stopTime: 2e-3, maxPoints: 500 },
      options: { reltol: 1e-4 },
      limits: { maxTimeSteps: 100_000 },
      environment: { ambientTemperatureC: 25, components: { R1: { temperatureC: 30 } } },
      probes: [
        { kind: 'node-voltage', nodeId: 'out', id: 'vout' },
        { kind: 'pin-voltage', pin: { componentId: 'R1', pinId: 'a' }, reference: { componentId: 'R1', pinId: 'b' } },
        { kind: 'component-power', componentId: 'R1' },
      ],
      progressIntervalMs: 50,
    },
  ],
  ['sayısal', digitalCircuit, { schemaVersion: SCHEMA_VERSION, analysis: { type: 'digital', stopTime: 5e-6, events: [{ time: 2e-6, componentId: 'A', state: { level: 'L' } }] } }],
  ['karma sinyal (Arduino Uno + LED)', mixedCircuit, { schemaVersion: SCHEMA_VERSION, analysis: { type: 'transient', stopTime: 300e-6 }, probes: [{ kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' }] }],
];

async function run(project: Project, request: SimulationRequest): Promise<SimulationResult> {
  const engine = createSimulationEngine();
  try {
    const loaded = engine.loadProject(project);
    expect(loaded.ok).toBe(true);
    return await engine.run(request);
  } finally {
    engine.dispose();
  }
}

describe('JSON şemaları: gerçek istek ve sonuçlar', () => {
  it.each(CASES)('%s: proje, istek, sonuç ve tanılamalar şemaya uyar', async (_name, build, request) => {
    const project = build();
    expectValid(validateProject, JSON.parse(JSON.stringify(project)));
    expectValid(validateRequest, request);
    const result = await run(project, request);
    expect(result.status).toBe('completed');
    const plain = JSON.parse(resultToJson(result)) as Record<string, unknown>;
    expectValid(validateResult, plain);
    for (const diagnostic of plain.diagnostics as unknown[]) expectValid(validateDiagnostic, diagnostic);
    // Gidiş-dönüş: JSON'dan geri yüklenen sonuç aynı düz gösterimi verir.
    expect(serializeResult(deserializeResult(plain))).toEqual(plain);
  });

  it('karma sinyal sonucu "mixed" olarak raporlanır ve sayısal izler içerir', async () => {
    const [, build, request] = CASES[5] as (typeof CASES)[number];
    const result = await run(build(), request);
    expect(result.analysis).toBe('mixed');
    expect(result.waveforms?.digital.length).toBeGreaterThan(0);
    expect(result.components.U1?.state.running).toBe(true);
  });

  it('başarısız sonuç (toprak zorunlu, toprak yok) da şemaya uyar ve hata tanılaması taşır', async () => {
    const project = new ProjectBuilder('no-ground')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .connect('a', ['V1.pos', 'R1.a'])
      .connect('b', ['V1.neg', 'R1.b'])
      .withSettings({ simulation: { groundPolicy: 'require' } })
      .build();
    const result = await run(project, { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } });
    expect(result.status).toBe('failed');
    const plain = JSON.parse(resultToJson(result)) as { diagnostics: { code: string; severity: string; kind: string }[] };
    expectValid(validateResult, plain);
    const ground = plain.diagnostics.find((entry) => entry.code === 'CONN_NO_GROUND_REQUIRED');
    expect(ground?.severity).toBe('error');
    expect(ground?.kind).toBe('simulation-error');
  });

  it.each<[string, unknown]>([
    ['eksik analiz', { schemaVersion: '1.0.0' }],
    ['bilinmeyen analiz türü', { schemaVersion: '1.0.0', analysis: { type: 'noise' } }],
    ['negatif süre', { schemaVersion: '1.0.0', analysis: { type: 'transient', stopTime: -1 } }],
    ['yanlış ana sürüm', { schemaVersion: '2.0.0', analysis: { type: 'dc' } }],
    ['geçersiz sınır', { schemaVersion: '1.0.0', analysis: { type: 'dc' }, limits: { maxTimeSteps: 0 } }],
    ['sıfır frekans', { schemaVersion: '1.0.0', analysis: { type: 'ac', sweep: 'decade', startFrequency: 0, stopFrequency: 10, points: 5 } }],
  ])('geçersiz istek hem şemada hem motorda reddedilir: %s', async (_name, request) => {
    expect(validateRequest(request)).toBe(false);
    const engine = createSimulationEngine();
    engine.loadProject(ledCircuit());
    const result = await engine.run(request as SimulationRequest);
    expect(result.status).toBe('failed');
    expect(result.diagnostics.some((entry) => entry.severity === 'error')).toBe(true);
    expectValid(validateResult, JSON.parse(resultToJson(result)));
    engine.dispose();
  });

  it('çözümlenemeyen sonda analizi durdurmaz: uyarı verilir ve sonda yok sayılır (şema ise reddeder)', async () => {
    const request = {
      schemaVersion: '1.0.0',
      analysis: { type: 'transient', stopTime: 1e-4 },
      probes: [{ kind: 'temperature', nodeId: 'a' }, { kind: 'node-voltage', nodeId: 'YOK' }, { kind: 'node-voltage', nodeId: 'out', id: 'out' }],
    };
    expect(validateRequest(request)).toBe(false);
    const result = await run(rc(), request as unknown as SimulationRequest);
    expect(result.status).toBe('completed');
    const warnings = result.diagnostics.filter((entry) => entry.code === 'PROBE_UNRESOLVED');
    expect(warnings.length).toBe(2);
    expect(warnings.map((entry) => entry.message).join(' ')).toMatch(/bilinmeyen tür "temperature"/);
    expect(warnings.every((entry) => entry.severity === 'warning')).toBe(true);
    expect(result.waveforms?.signals.map((signal) => signal.id)).toEqual(['out']);
  });

  it('model kataloğu şemaya uyar; yetenek sayıları kayıtla tutarlıdır', () => {
    const catalog = buildCatalog() as { summary: { total: number; byCapability: Record<string, number>; simulationReady: number }; models: { modelId: string; capability: string; validation?: { tests: string[] } }[] };
    expectValid(validateCatalog, JSON.parse(JSON.stringify(catalog)));
    expect(catalog.models.length).toBe(catalog.summary.total);
    const counted = Object.values(catalog.summary.byCapability).reduce((sum, value) => sum + value, 0);
    expect(counted).toBe(catalog.summary.total);
    // Doğrulanmış olarak işaretlenen her modelin en az bir otomatik testi olmalı.
    for (const model of catalog.models) {
      if (model.capability === 'validated-full' || model.capability === 'validated-simplified') {
        expect(model.validation?.tests.length ?? 0, model.modelId).toBeGreaterThan(0);
      }
    }
    // Depodaki katalog dosyası güncel kayıtla aynı olmalı (npm run catalog).
    const stored = JSON.parse(readFileSync(join(ROOT, 'SIMULATION_MODEL_CATALOG.json'), 'utf8')) as unknown;
    expect(stored).toEqual(JSON.parse(JSON.stringify(catalog)));
  });

  it('doğrulanmış modellerin test dosyaları gerçekten vardır', () => {
    const catalog = buildCatalog() as { models: { modelId: string; validation?: { tests: string[] } }[] };
    const files = new Set<string>();
    for (const model of catalog.models) for (const file of model.validation?.tests ?? []) files.add(file);
    expect(files.size).toBeGreaterThan(5);
    for (const file of files) expect(() => readFileSync(join(ROOT, file), 'utf8'), file).not.toThrow();
  });
});

describe('bellek sınırları: dalga biçimi kaydı', () => {
  const request = (limits: SimulationRequest['limits'], maxPoints?: number): SimulationRequest => {
    const analysis: SimulationRequest['analysis'] = { type: 'transient', stopTime: 20e-3, timeStep: 2e-6, adaptive: false };
    if (maxPoints !== undefined) analysis.maxPoints = maxPoints;
    const result: SimulationRequest = {
      schemaVersion: SCHEMA_VERSION,
      analysis,
      probes: [
        { kind: 'node-voltage', nodeId: 'out', id: 'out' },
        { kind: 'node-voltage', nodeId: 'in', id: 'in' },
        { kind: 'component-current', componentId: 'R1', id: 'ir' },
      ],
    };
    if (limits !== undefined) result.limits = limits;
    return result;
  };

  it('maxWaveformPoints: 10 000 adımlık koşu en fazla istenen nokta sayısını saklar', async () => {
    const result = await run(rc(), request({ maxWaveformPoints: 300 }));
    expect(result.status).toBe('completed');
    expect(result.convergence.acceptedSteps ?? 0).toBeGreaterThanOrEqual(10_000);
    const set = result.waveforms;
    expect(set?.time.length ?? 0).toBeLessThanOrEqual(300);
    expect(set?.time.length ?? 0).toBeGreaterThan(100);
    expect(set?.decimated).toBe(true);
    expect(set?.storedEvery ?? 0).toBeGreaterThan(1);
    // Azaltılmış kayıt tüm zaman aralığını kapsar ve sinyal genliğini korur.
    const time = set?.time as Float64Array;
    expect(time[time.length - 1] as number).toBeGreaterThan(19e-3);
    const input = set?.signals.find((signal) => signal.id === 'in')?.values as Float64Array;
    expect(Math.max(...input)).toBeGreaterThan(0.95);
  });

  it('maxWaveformBytes: sinyal sayısına bölünerek nokta kapasitesini sınırlar', async () => {
    // 4 dizi (zaman + 3 sinyal) × 8 bayt × N ≤ 16 000 bayt → N ≤ 500
    const result = await run(rc(), request({ maxWaveformBytes: 16_000 }));
    const set = result.waveforms;
    const points = set?.time.length ?? 0;
    expect(points).toBeLessThanOrEqual(500);
    const bytes = (set?.time.byteLength ?? 0) + (set?.signals ?? []).reduce((sum, signal) => sum + signal.values.byteLength, 0);
    expect(bytes).toBeLessThanOrEqual(16_000);
  });

  it('maxWaveformSignals: fazla sondalar kaydedilmez ve uyarı verilir', async () => {
    const result = await run(rc(), request({ maxWaveformSignals: 2 }));
    expect(result.waveforms?.signals.length).toBe(2);
    expect(result.diagnostics.some((entry) => entry.code === 'PROBE_LIMIT_REACHED' && entry.params.dropped === 1 && entry.severity === 'warning')).toBe(true);
  });

  it('halka (ring) saklama yalnızca son pencereyi tutar', async () => {
    const base = request(undefined, 200);
    const result = await run(rc(), { ...base, analysis: { ...base.analysis, storage: 'ring' } as SimulationRequest['analysis'] });
    const time = result.waveforms?.time as Float64Array;
    expect(time.length).toBeLessThanOrEqual(200);
    expect(time[0] as number).toBeGreaterThan(19e-3);
    expect(time[time.length - 1] as number).toBeCloseTo(20e-3, 9);
  });

  it('bileşen ve bilinmeyen sayısı sınırları aşılınca simülasyon başlatılmaz', async () => {
    const tooManyUnknowns = await run(rc(), { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' }, limits: { maxUnknowns: 2 } });
    expect(tooManyUnknowns.status).toBe('failed');
    expect(tooManyUnknowns.diagnostics.some((entry) => entry.code === 'LIMIT_EXCEEDED' && entry.params.limit === 'maxUnknowns')).toBe(true);
    const tooManyComponents = await run(rc(), { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' }, limits: { maxComponents: 2 } });
    expect(tooManyComponents.status).toBe('failed');
    expect(tooManyComponents.diagnostics.some((entry) => entry.code === 'LIMIT_EXCEEDED' && entry.params.limit === 'maxComponents')).toBe(true);
  });

  it('aygıt yazılımı boyut sınırı (maxFirmwareBytes) uygulanır', async () => {
    const result = await run(mixedCircuit(), { schemaVersion: SCHEMA_VERSION, analysis: { type: 'transient', stopTime: 50e-6 }, limits: { maxFirmwareBytes: 16 } });
    const diagnostic = result.diagnostics.find((entry) => entry.code === 'MCU_FIRMWARE_INVALID');
    expect(diagnostic?.message).toMatch(/çok büyük/);
    expect(result.status).toBe('failed');
  });
});
