import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv/dist/2020.js';
import { afterEach, describe, expect, it } from 'vitest';
import { generateBenchmarkProject } from '../../benchmarks/sceneGenerator';
import { readGltfJson } from '../../src/assets/AssetManager';
import { describeUnsafePath } from '../../src/assets/pathSafety';
import { validateComponentDefinition } from '../../src/components/definitionValidation';
import type { CommandBatch } from '../../src/integration/commands';
import { validateProjectDocument } from '../../src/integration/projectDocument';
import { validateSimulationFrame } from '../../src/integration/simulation';
import { hasErrors } from '../../src/shared/errors';
import { ASSETS_ROOT, buildBlinkCircuit, column830, connect, createTestRegistry, createWorkspace, DEF, modelOf, place, rowZ, testDefinitions } from '../helpers/workspace';
import type { Workspace } from '../helpers/workspace';

/**
 * The JSON Schemas in contracts/ describe the documents this module exchanges with the other
 * NOTREDA Labs modules. These tests keep three things in agreement: the schemas, the run-time
 * validators of the engine, and the documents the engine really produces.
 */

const CONTRACTS = fileURLToPath(new URL('../../contracts', import.meta.url));

function readJson(...segments: string[]): unknown {
  return JSON.parse(readFileSync(join(CONTRACTS, ...segments), 'utf8')) as unknown;
}

const schemaFiles = readdirSync(CONTRACTS).filter((name) => name.endsWith('.schema.json'));
const ajv = new Ajv2020({ strict: true, allErrors: true });
for (const file of schemaFiles) {
  ajv.addSchema(readJson(file) as object);
}

function validator(id: string): ValidateFunction {
  const validate = ajv.getSchema(id);
  if (!validate) {
    throw new Error(`Schema ${id} is not registered`);
  }
  return validate;
}

/** Fails with the schema errors in the message when `document` does not satisfy the schema. */
function expectValid(id: string, document: unknown): void {
  const validate = validator(id);
  const valid = validate(document);
  expect(valid ? [] : (validate.errors ?? []).map((error) => `${error.instancePath} ${error.message ?? ''}`)).toEqual([]);
}

function isValid(id: string, document: unknown): boolean {
  return validator(id)(document) === true;
}

let workspace: Workspace | null = null;

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

describe('contract schemas', () => {
  it('are well-formed JSON Schema 2020-12 documents with local references only', () => {
    expect(schemaFiles.sort()).toEqual([
      'asset-manifest.schema.json',
      'asset-metadata.schema.json',
      'common.schema.json',
      'component-definition.schema.json',
      'engine-commands.schema.json',
      'project.schema.json',
      'simulation-request.schema.json',
      'simulation-result.schema.json',
      'simulation-visual-frame.schema.json',
    ]);
    for (const file of schemaFiles) {
      const text = readFileSync(join(CONTRACTS, file), 'utf8');
      const schema = JSON.parse(text) as { $id: string; $schema: string };
      expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(schema.$id).toBe(file);
      // Compiling resolves every $ref; a dangling reference throws here.
      expect(typeof validator(file)).toBe('function');
      // Nothing may point to a network location (the application works offline).
      const references = Array.from(text.matchAll(/"\$ref":\s*"([^"]+)"/g), (match) => match[1] as string);
      expect(references.filter((reference) => /^[a-z]+:\/\//i.test(reference))).toEqual([]);
    }
  });
});

describe('component definitions and assets', () => {
  it('accepts every temporary test definition, in agreement with the run-time validator', () => {
    const definitions = testDefinitions();
    expect(definitions).toHaveLength(9);
    for (const definition of definitions) {
      expectValid('component-definition.schema.json', definition);
      expect(hasErrors(validateComponentDefinition(definition))).toBe(false);
    }
  });

  it('accepts the definition files and the manifest on disk', () => {
    const manifest = JSON.parse(readFileSync(join(ASSETS_ROOT, 'test', 'manifest.json'), 'utf8')) as { definitions: string[] };
    expectValid('asset-manifest.schema.json', manifest);
    expect(manifest.definitions).toHaveLength(9);
    for (const relative of manifest.definitions) {
      const definition = JSON.parse(readFileSync(join(ASSETS_ROOT, 'test', ...relative.split('/')), 'utf8')) as unknown;
      expectValid('component-definition.schema.json', definition);
    }
  });

  it('finds valid NOTREDA metadata in every generated GLB file', () => {
    for (const definition of testDefinitions()) {
      const model = modelOf(definition);
      const file = readFileSync(join(ASSETS_ROOT, ...model.uri.split('/')));
      const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
      const gltf = readGltfJson(buffer, 'glb', model.uri) as {
        asset: { version: string };
        scene?: number;
        scenes: Array<{ extras?: { notreda?: Record<string, unknown> } }>;
      };
      expect(gltf.asset.version).toBe('2.0');
      const metadata = gltf.scenes[gltf.scene ?? 0]?.extras?.notreda;
      expectValid('asset-metadata.schema.json', metadata);
      expect(metadata?.componentDefinitionId).toBe(definition.id);
      expect(metadata?.temporaryTestAsset).toBe(true);
    }
  });

  it('rejects unsafe asset paths and wrong units exactly like the run-time validator', () => {
    const [base] = testDefinitions();
    const withAsset = (asset: Record<string, unknown>): unknown => ({ ...base, asset: { ...base?.asset, ...asset } });
    const unsafe = [
      '/absolute/model.glb',
      'C:/models/model.glb',
      '../outside/model.glb',
      'models/../../outside.glb',
      'https://example.invalid/model.glb',
      'models\\model.glb',
      'models/%2e%2e/model.glb',
      '~/model.glb',
      'models//model.glb',
      '',
    ];
    for (const uri of unsafe) {
      expect(describeUnsafePath(uri), uri).not.toBeNull();
      expect(isValid('component-definition.schema.json', withAsset({ uri })), uri).toBe(false);
      expect(hasErrors(validateComponentDefinition(withAsset({ uri }))), uri).toBe(true);
    }
    for (const uri of ['models/resistor.glb', './models/resistor.glb', 'test/models/led-5mm-red.glb']) {
      expect(describeUnsafePath(uri), uri).toBeNull();
      expect(isValid('component-definition.schema.json', withAsset({ uri })), uri).toBe(true);
    }
    for (const patch of [{ units: 'mm' }, { format: 'obj' }]) {
      expect(isValid('component-definition.schema.json', withAsset(patch))).toBe(false);
      expect(hasErrors(validateComponentDefinition(withAsset(patch)))).toBe(true);
    }
    const broken = [
      { ...base, pins: [{ id: 'A', name: 'A', contact: 'magnet', position: { x: 0, y: 0, z: 0 } }] },
      { ...base, placement: { mounting: 'floating' } },
      { ...base, dimensions: { x: 0, y: 1, z: 1 } },
      { ...base, id: 'has spaces' },
    ];
    for (const definition of broken) {
      expect(isValid('component-definition.schema.json', definition)).toBe(false);
      expect(hasErrors(validateComponentDefinition(definition))).toBe(true);
    }
  });
});

describe('project documents', () => {
  it('accepts the projects the engine produces', () => {
    workspace = createWorkspace();
    buildBlinkCircuit(workspace);
    const project = JSON.parse(JSON.stringify(workspace.project())) as unknown;
    expectValid('project.schema.json', project);
    expect(hasErrors(validateProjectDocument(project, workspace.engine.registry.lookup))).toBe(false);

    const registry = createTestRegistry();
    const scene = generateBenchmarkProject(100, registry.lookup);
    expectValid('project.schema.json', JSON.parse(JSON.stringify(scene.project)));
  });

  it('accepts the example project of the contracts folder', () => {
    const project = readJson('examples', 'project.blink-circuit.json') as { schemaVersion: string };
    expectValid('project.schema.json', project);
    expect(project.schemaVersion).toBe('1.0.0');
    expect(hasErrors(validateProjectDocument(project, createTestRegistry().lookup))).toBe(false);
  });

  it('rejects malformed projects exactly like the run-time validator', () => {
    workspace = createWorkspace();
    buildBlinkCircuit(workspace);
    const project = JSON.parse(JSON.stringify(workspace.project())) as {
      schemaVersion: string;
      components: Array<Record<string, unknown>>;
      wires: Array<Record<string, unknown>>;
      nets: Array<Record<string, unknown>>;
      settings: Record<string, unknown>;
    };
    const mutations: Array<[string, (draft: typeof project) => void]> = [
      ['unsupported schema version', (draft) => void (draft.schemaVersion = '2.0.0')],
      ['missing wires array', (draft) => void delete (draft as Partial<typeof project>).wires],
      ['wire colour', (draft) => void ((draft.wires[0] as Record<string, unknown>).color = 'red')],
      ['pin reference without pin ID', (draft) => void ((draft.wires[0] as Record<string, unknown>).start = { pin: { componentId: 'cmp_1' } })],
      ['loose wire end without a position', (draft) => void ((draft.wires[0] as Record<string, unknown>).end = { pin: null })],
      ['route curvature out of range', (draft) => void ((draft.wires[0] as Record<string, unknown>).route = { points: [], curvature: 2 })],
      ['transform without rotation', (draft) => void ((draft.components[0] as Record<string, unknown>).transform = { position: { x: 0, y: 0, z: 0 } })],
      ['non-numeric coordinate', (draft) => void ((draft.components[0] as Record<string, unknown>).transform = { position: { x: '0', y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } })],
      ['component ID with spaces', (draft) => void ((draft.components[1] as Record<string, unknown>).id = 'not a valid id')],
      ['length unit', (draft) => void (draft.settings.lengthUnit = 'inch')],
      ['net without pins', (draft) => void delete (draft.nets[0] as Record<string, unknown>).pins],
    ];
    for (const [name, mutate] of mutations) {
      const draft = JSON.parse(JSON.stringify(project)) as typeof project;
      mutate(draft);
      expect(isValid('project.schema.json', draft), name).toBe(false);
      expect(hasErrors(validateProjectDocument(draft)), name).toBe(true);
    }
  });
});

describe('engine commands', () => {
  it('describes every command batch the engine emits in an editing session', () => {
    workspace = createWorkspace();
    const ws = workspace;
    const circuit = buildBlinkCircuit(ws);
    const { engine } = ws;
    // Moving, rotating, duplicating, deleting.
    engine.setSelection({ components: [circuit.resistor], wires: [] });
    expect(engine.interaction.nudgeSelection(2.54 * 20, 0)).toBe(true);
    engine.setSelection({ components: [circuit.arduino], wires: [] });
    expect(engine.rotateSelection(90)).toBe(true);
    expect(engine.duplicateSelection()).toBe(true);
    expect(engine.deleteSelection()).toBe(true);
    expect(engine.transformComponent(circuit.arduino, { position: { x: 10.16, y: 0, z: -120 }, rotation: { x: 0, y: 0, z: 0 } })).toBe(true);
    // Wires: route, colour, curvature, loose end, removal.
    expect(engine.interaction.insertRoutePoint(circuit.wireSignal, 0, { x: 0, y: 25, z: -40 })).toBe(true);
    expect(engine.interaction.removeRoutePoint(circuit.wireSignal, 0)).toBe(true);
    expect(engine.setWireCurvature(circuit.wireSignal, 0.7)).toBe(true);
    engine.setSelection({ components: [], wires: [circuit.wireSignal] });
    expect(engine.setWireColor('#8a4fd3')).toBe(true);
    expect(engine.disconnectWireEnd(circuit.wireSignal, 'end')).toBe(true);
    expect(engine.deleteSelection()).toBe(true);
    const extra = place(ws, DEF.capacitor, (column830(50) + column830(51)) / 2, rowZ('B'));
    connect(ws, { componentId: circuit.breadboard, pinId: 'A50' }, { componentId: circuit.breadboard, pinId: 'TN40' });
    engine.setSelection({ components: [extra], wires: [] });
    expect(engine.deleteSelection()).toBe(true);
    // Configurable links and view settings.
    expect(engine.setComponentLink(circuit.breadboard, 'bridge-BN', false)).toBe(true);
    expect(engine.commitViewSettings()).toBe(true);
    expect(engine.undo()).toBe(true);

    const batches = JSON.parse(JSON.stringify(ws.batches)) as CommandBatch[];
    expect(batches.length).toBeGreaterThan(18);
    for (const batch of batches) {
      expectValid('engine-commands.schema.json', batch);
    }
    const emitted = new Set(batches.flatMap((batch) => batch.commands.map((command) => command.type)));
    expect(Array.from(emitted).sort()).toEqual([
      'component.add',
      'component.remove',
      'component.transform',
      'component.update',
      'pin.connect',
      'pin.disconnect',
      'settings.update',
      'wire.add',
      'wire.remove',
      'wire.update',
    ]);
    expect(ws.messages.filter((message) => message.level === 'error')).toEqual([]);
  });

  it('accepts the example batches and a net rename, and rejects malformed batches', () => {
    const batches = readJson('examples', 'command-batches.blink-circuit.json') as CommandBatch[];
    expect(batches.length).toBeGreaterThan(10);
    for (const batch of batches) {
      expectValid('engine-commands.schema.json', batch);
    }
    const template = batches[0] as CommandBatch;
    expectValid('engine-commands.schema.json', {
      ...template,
      action: 'renameNet',
      commands: [{ type: 'net.rename', netId: 'net_000009', name: 'VCC' }],
    });
    const malformed: unknown[] = [
      { ...template, commands: [] },
      { ...template, commands: [{ type: 'component.explode', componentId: 'cmp_1' }] },
      { ...template, commands: [{ type: 'component.remove' }] },
      { ...template, commands: [{ type: 'wire.remove', wireId: 'wire_1', extra: true }] },
      { ...template, action: 'formatDisk' },
      { ...template, origin: '@somewhere/else' },
      { ...template, undoable: 'yes' },
      { ...template, commands: [{ type: 'pin.connect', pin: { componentId: 'a', pinId: '1' } }] },
      { ...template, commands: [{ type: 'wire.update', wireId: 'wire_1', patch: { color: 'blue' } }] },
    ];
    for (const batch of malformed) {
      expect(isValid('engine-commands.schema.json', batch)).toBe(false);
    }
  });
});

describe('simulation documents', () => {
  it('describes the request the engine builds and the frames it accepts', () => {
    workspace = createWorkspace();
    const circuit = buildBlinkCircuit(workspace);
    const request = JSON.parse(JSON.stringify(workspace.engine.buildSimulationRequest({ type: 'transient' }))) as unknown;
    expectValid('simulation-request.schema.json', request);
    expectValid('simulation-request.schema.json', readJson('examples', 'simulation-request.blink-circuit.json'));

    const example = readJson('examples', 'simulation-visual-frame.example.json') as { source: string };
    expectValid('simulation-visual-frame.schema.json', example);
    expect(validateSimulationFrame(example)).toEqual([]);
    // The example is a format illustration and says so itself.
    expect(example.source).toContain('not a simulation result');

    const frame = {
      source: '@notreda/simulation',
      time: 0.25,
      componentStates: { [circuit.led]: { brightness: 0.5, color: '#ff2a1a' }, [circuit.resistor]: { channels: { heat: 0.1 } } },
      warnings: [{ id: 'w1', severity: 'warning', message: 'text supplied by the simulation module', pin: { componentId: circuit.led, pinId: 'A' } }],
      measurements: [{ id: 'm1', quantity: 'current', value: 0.0153, unit: 'A', componentId: circuit.led }],
    };
    expectValid('simulation-visual-frame.schema.json', frame);
    expect(validateSimulationFrame(frame)).toEqual([]);
    expectValid('simulation-result.schema.json', {
      schemaVersion: '1.0.0',
      requestId: 'sim_000001',
      status: 'ok',
      time: frame.time,
      componentStates: frame.componentStates,
      warnings: frame.warnings,
      measurements: frame.measurements,
    });
  });

  it('rejects malformed frames exactly like the run-time validator', () => {
    const base = { source: '@notreda/simulation', componentStates: {} };
    const malformed: unknown[] = [
      { componentStates: {} },
      { ...base, source: '   ' },
      { ...base, componentStates: { cmp_1: { brightness: 'high' } } },
      { ...base, componentStates: { cmp_1: { color: 'red' } } },
      { ...base, componentStates: { cmp_1: { closed: 1 } } },
      { ...base, componentStates: { cmp_1: { displayText: 'one line' } } },
      { ...base, warnings: [{ id: 'w', severity: 'fatal', message: 'x' }] },
      { ...base, measurements: [{ id: 'm', quantity: 'voltage', value: '5', unit: 'V' }] },
      { ...base, time: 'now' },
    ];
    for (const frame of malformed) {
      expect(isValid('simulation-visual-frame.schema.json', frame), JSON.stringify(frame)).toBe(false);
      expect(validateSimulationFrame(frame).length, JSON.stringify(frame)).toBeGreaterThan(0);
    }
  });
});
