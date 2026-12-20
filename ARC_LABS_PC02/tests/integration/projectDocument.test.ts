import { describe, expect, it } from 'vitest';
import { createLocalContractAdapter } from '../../src/integration/contractAdapter';
import { LocalProjectHost } from '../../src/integration/LocalProjectHost';
import {
  createEmptyProject,
  importProjectDocument,
  isSupportedSchemaVersion,
  nextDesignator,
  parseProjectJson,
  serializeProject,
  validateProjectDocument,
} from '../../src/integration/projectDocument';
import type { Project } from '../../src/shared/contract';
import { EngineError } from '../../src/shared/errors';
import type { EngineErrorCode } from '../../src/shared/errors';
import { createSequentialIdFactory } from '../../src/shared/ids';
import { column830, createTestRegistry, DEF, rowZ } from '../helpers/workspace';

const registry = createTestRegistry();

function sampleProject(): Project {
  const host = new LocalProjectHost({
    lookup: registry.lookup,
    project: createEmptyProject({ id: 'prj_sample', name: 'Örnek devre' }),
    idFactory: createSequentialIdFactory(),
  });
  const result = host.dispatch([
    {
      type: 'component.add',
      component: {
        id: 'bb',
        definitionId: DEF.breadboard830,
        name: 'BB1',
        transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
      },
    },
    {
      type: 'component.add',
      component: {
        id: 'r1',
        definitionId: DEF.resistor,
        name: 'R1',
        transform: { position: { x: column830(12), y: 8.5, z: rowZ('A') }, rotation: { x: 0, y: 0, z: 0 } },
        properties: { resistance: 220 },
        contacts: [
          { pinId: '1', target: { componentId: 'bb', pinId: 'A10' } },
          { pinId: '2', target: { componentId: 'bb', pinId: 'A14' } },
        ],
      },
    },
    {
      type: 'wire.add',
      wire: {
        id: 'w1',
        start: { pin: { componentId: 'bb', pinId: 'E14' } },
        end: { pin: { componentId: 'bb', pinId: 'J40' } },
        netId: null,
        color: '#d0312d',
        route: { points: [{ x: 10, y: 22, z: 0 }], curvature: 0.5 },
      },
    },
  ]);
  if (!result.ok) {
    throw result.error;
  }
  return host.project;
}

function codesOf(document: unknown): EngineErrorCode[] {
  return validateProjectDocument(document, registry.lookup)
    .filter((entry) => entry.severity === 'error')
    .map((entry) => entry.code);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('project document', () => {
  it('creates an empty project with every field of the shared contract', () => {
    const project = createEmptyProject({ name: 'Yeni proje' });
    expect(Object.keys(project)).toEqual(['schemaVersion', 'id', 'name', 'components', 'nets', 'wires', 'schematic', 'pcb', 'settings']);
    expect(project.schemaVersion).toBe('1.0.0');
    expect(project.settings).toMatchObject({ lengthUnit: 'mm', angleUnit: 'deg', locale: 'tr' });
    expect(validateProjectDocument(project)).toEqual([]);
  });

  it('serializes to stable UTF-8 JSON and restores an equal project', () => {
    const project = sampleProject();
    const json = serializeProject(project);
    expect(json.startsWith('{\n  "schemaVersion": "1.0.0",\n  "id": "prj_sample",\n  "name": "Örnek devre"')).toBe(true);
    const { project: restored, warnings } = parseProjectJson(json, registry.lookup);
    expect(warnings).toEqual([]);
    expect(restored).toEqual(project);
    expect(serializeProject(restored)).toBe(json);
    expect(serializeProject(project, { pretty: false })).not.toContain('\n');
  });

  it('preserves data owned by other modules verbatim', () => {
    const project = sampleProject();
    const document = {
      ...clone(project),
      schematic: { sheets: [{ id: 's1', symbols: [{ ref: 'r1' }] }] },
      pcb: { layers: 2 },
      futureField: { keep: true },
    };
    const restored = parseProjectJson(JSON.stringify(document), registry.lookup).project as unknown as Record<string, unknown>;
    expect(restored.schematic).toEqual(document.schematic);
    expect(restored.pcb).toEqual(document.pcb);
    expect(JSON.parse(serializeProject(restored as unknown as Project)).futureField).toEqual({ keep: true });
  });

  it('checks the schema version', () => {
    expect(isSupportedSchemaVersion('1.0.0')).toBe(true);
    expect(isSupportedSchemaVersion('1.0.7')).toBe(true);
    expect(isSupportedSchemaVersion('1.1.0')).toBe(false);
    expect(isSupportedSchemaVersion('2.0.0')).toBe(false);
    expect(isSupportedSchemaVersion(1)).toBe(false);
    expect(codesOf({ ...clone(sampleProject()), schemaVersion: '2.0.0' })).toEqual(['SCHEMA_VERSION_UNSUPPORTED']);
  });

  it('rejects structurally invalid documents', () => {
    expect(codesOf(null)).toEqual(['PROJECT_INVALID']);
    expect(codesOf([])).toEqual(['PROJECT_INVALID']);
    const missing = clone(sampleProject()) as unknown as Record<string, unknown>;
    delete missing.wires;
    delete missing.pcb;
    expect(codesOf(missing)).toEqual(['PROJECT_INVALID', 'PROJECT_INVALID']);

    const badUnits = clone(sampleProject());
    (badUnits.settings as unknown as Record<string, unknown>).lengthUnit = 'inch';
    expect(codesOf(badUnits)).toEqual(['PROJECT_INVALID']);
  });

  it('rejects duplicate and unsafe identifiers', () => {
    const duplicate = clone(sampleProject());
    duplicate.components.push(clone(duplicate.components[0] as Project['components'][number]));
    expect(codesOf(duplicate)).toContain('ID_DUPLICATE');

    const unsafe = clone(sampleProject());
    (unsafe.components[1] as Project['components'][number]).id = '../../evil';
    expect(codesOf(unsafe)).toContain('ID_INVALID');
  });

  it('rejects connections that reference unknown components or pins', () => {
    const danglingWire = clone(sampleProject());
    (danglingWire.wires[0] as Project['wires'][number]).start = { pin: { componentId: 'ghost', pinId: 'A1' } };
    expect(codesOf(danglingWire)).toContain('COMPONENT_NOT_FOUND');

    const unknownPin = clone(sampleProject());
    (unknownPin.wires[0] as Project['wires'][number]).end = { pin: { componentId: 'bb', pinId: 'Z1' } };
    expect(codesOf(unknownPin)).toContain('PIN_NOT_FOUND');

    const badContact = clone(sampleProject());
    const resistor = badContact.components[1] as Project['components'][number];
    resistor.contacts = [{ pinId: '1', target: { componentId: 'nobody', pinId: 'A1' } }];
    expect(codesOf(badContact)).toContain('COMPONENT_NOT_FOUND');
  });

  it('rejects invalid numbers and colours', () => {
    const badTransform = clone(sampleProject());
    (badTransform.components[0] as Project['components'][number]).transform.position.x = 'left' as unknown as number;
    expect(codesOf(badTransform)).toContain('TRANSFORM_INVALID');

    const badColor = clone(sampleProject());
    (badColor.wires[0] as Project['wires'][number]).color = 'javascript:alert(1)';
    expect(codesOf(badColor)).toContain('WIRE_COLOR_INVALID');

    const badRoute = clone(sampleProject());
    (badRoute.wires[0] as Project['wires'][number]).route.points = [{ x: 0, y: Number.NaN, z: 0 }];
    expect(codesOf(JSON.parse(JSON.stringify(badRoute)))).toContain('WIRE_ROUTE_INVALID');
  });

  it('refuses prototype-polluting keys and malformed JSON', () => {
    const polluted = serializeProject(sampleProject()).replace('"settings": {', '"settings": { "__proto__": { "polluted": true },');
    expect(() => parseProjectJson(polluted, registry.lookup)).toThrowError(EngineError);
    expect(() => parseProjectJson(polluted, registry.lookup)).toThrowError(/PROJECT_INVALID/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(() => parseProjectJson('{ "schemaVersion": ', registry.lookup)).toThrowError(/json-syntax/);
    expect(() => importProjectDocument('not a project')).toThrowError(/PROJECT_INVALID/);
  });

  it('reports unknown component definitions as warnings, not errors', () => {
    const document = clone(sampleProject());
    (document.components[1] as Project['components'][number]).definitionId = 'vendor.future-part';
    const issues = validateProjectDocument(document, registry.lookup);
    expect(issues.filter((entry) => entry.severity === 'error')).toEqual([]);
    expect(issues.map((entry) => entry.code)).toContain('DEFINITION_NOT_FOUND');
  });

  it('numbers reference designators', () => {
    const project = sampleProject();
    expect(nextDesignator(project, 'R')).toBe('R2');
    expect(nextDesignator(project, 'D')).toBe('D1');
    expect(nextDesignator(project, 'R', ['R2', 'R3'])).toBe('R4');
  });

  it('offers a pass-through adapter for hosts using the local contract', () => {
    const adapter = createLocalContractAdapter(registry.lookup);
    const project = sampleProject();
    expect(adapter.contractVersion).toBe('1.0.0');
    expect(adapter.toEngineProject(clone(project))).toEqual(project);
    expect(adapter.fromEngineProject(project)).toBe(project);
    expect(() => adapter.toEngineProject({ schemaVersion: '9.9.9' })).toThrowError(/SCHEMA_VERSION_UNSUPPORTED/);
  });
});

describe('local project host', () => {
  it('normalizes stale nets when a project is loaded', () => {
    const project = clone(sampleProject());
    project.nets = [];
    for (const wire of project.wires) {
      wire.netId = 'net_stale';
    }
    const host = new LocalProjectHost({ lookup: registry.lookup, project, idFactory: createSequentialIdFactory(50) });
    expect(host.project.nets).toHaveLength(2);
    expect(host.project.wires[0]?.netId).toBe(host.project.nets.find((net) => net.pins.some((pin) => pin.pinId === 'J40'))?.id);
  });

  it('keeps a bounded snapshot history and skips non-undoable batches', () => {
    const host = new LocalProjectHost({
      lookup: registry.lookup,
      project: sampleProject(),
      idFactory: createSequentialIdFactory(200),
      maxHistory: 3,
    });
    const initial = host.project;
    expect(host.getHistoryState()).toEqual({ canUndo: false, canRedo: false, undoLabel: null, redoLabel: null });

    host.apply({
      id: 'b0',
      origin: 'test',
      action: 'updateSettings',
      label: 'view',
      commands: [{ type: 'settings.update', patch: { gridSize: 5.08 } }],
      undoable: false,
      timestamp: 0,
    });
    expect(host.project.settings.engine3d?.gridSize).toBe(5.08);
    expect(host.getHistoryState().canUndo).toBe(false);

    for (let step = 1; step <= 5; step += 1) {
      host.dispatch([{ type: 'component.update', componentId: 'r1', patch: { name: `R${step + 10}` } }], 'updateComponent', `rename ${step}`);
    }
    expect(host.getHistoryState().undoLabel).toBe('rename 5');
    let undone = 0;
    while (host.undo()) {
      undone += 1;
    }
    expect(undone).toBe(3);
    expect(host.project.components[1]?.name).toBe('R12');
    expect(host.getHistoryState().redoLabel).toBe('rename 3');
    expect(host.redo()).toBe(true);
    expect(host.project.components[1]?.name).toBe('R13');

    // A new edit discards the redo branch.
    host.dispatch([{ type: 'component.update', componentId: 'r1', patch: { name: 'RX' } }]);
    expect(host.getHistoryState().canRedo).toBe(false);

    host.load(initial);
    expect(host.getHistoryState().canUndo).toBe(false);
    expect(host.project).toBe(initial);
  });

  it('reports rejected batches and leaves the project untouched', () => {
    const host = new LocalProjectHost({ lookup: registry.lookup, project: sampleProject() });
    const before = host.project;
    const rejected: string[] = [];
    host.onRejected((batch, error) => rejected.push(`${batch.action}:${error.code}`));
    const changes: string[] = [];
    host.subscribe((change) => changes.push(change.reason));
    const result = host.dispatch([{ type: 'wire.remove', wireId: 'nope' }], 'removeWire');
    expect(result.ok).toBe(false);
    expect(rejected).toEqual(['removeWire:WIRE_NOT_FOUND']);
    expect(changes).toEqual([]);
    expect(host.project).toBe(before);
    expect(host.getHistoryState().canUndo).toBe(false);
  });
});
