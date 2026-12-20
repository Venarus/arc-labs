import { describe, expect, it } from 'vitest';
import type { EngineCommand } from '../../src/integration/commands';
import { createEmptyProject } from '../../src/integration/projectDocument';
import { applyBatch, applyCommand, MAX_ROUTE_POINTS, tryApplyBatch } from '../../src/integration/projectReducer';
import type { ReducerContext } from '../../src/integration/projectReducer';
import type { ComponentInstance, Project, Transform3D, Wire } from '../../src/shared/contract';
import { EngineError } from '../../src/shared/errors';
import type { EngineErrorCode } from '../../src/shared/errors';
import { createSequentialIdFactory } from '../../src/shared/ids';
import { column830, createTestRegistry, DEF, rowZ } from '../helpers/workspace';

const registry = createTestRegistry();

function context(): ReducerContext {
  return { lookup: registry.lookup, idFactory: createSequentialIdFactory(100) };
}

function at(x: number, y: number, z: number, rotationY = 0): Transform3D {
  return { position: { x, y, z }, rotation: { x: 0, y: rotationY, z: 0 } };
}

function instance(id: string, definitionId: string, transform: Transform3D, extra: Partial<ComponentInstance> = {}): ComponentInstance {
  return { id, definitionId, name: id.toUpperCase(), transform, ...extra };
}

function wire(id: string, startPin: [string, string], endPin: [string, string]): Wire {
  return {
    id,
    start: { pin: { componentId: startPin[0], pinId: startPin[1] } },
    end: { pin: { componentId: endPin[0], pinId: endPin[1] } },
    netId: null,
    color: '#2e9e4f',
    route: { points: [], curvature: 0.4 },
  };
}

/** Board at the origin with a resistor seated in A10 / A14. */
function baseProject(): Project {
  const empty = createEmptyProject({ id: 'prj_reducer', name: 'reducer' });
  return applyBatch(
    empty,
    [
      { type: 'component.add', component: instance('bb', DEF.breadboard830, at(0, 0, 0)) },
      {
        type: 'component.add',
        component: instance('r1', DEF.resistor, at(column830(12), 8.5, rowZ('A')), {
          contacts: [
            { pinId: '1', target: { componentId: 'bb', pinId: 'A10' } },
            { pinId: '2', target: { componentId: 'bb', pinId: 'A14' } },
          ],
        }),
      },
    ],
    context(),
  );
}

function expectRejected(project: Project, commands: EngineCommand[], code: EngineErrorCode): void {
  const result = tryApplyBatch(project, commands, context());
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.error).toBeInstanceOf(EngineError);
    expect(result.error.code).toBe(code);
  }
}

describe('project reducer', () => {
  it('adds components with seats and derives nets', () => {
    const project = baseProject();
    expect(project.components.map((component) => component.id)).toEqual(['bb', 'r1']);
    expect(project.nets).toHaveLength(2);
    expect(project.nets[0]?.pins).toEqual([
      { componentId: 'bb', pinId: 'A10' },
      { componentId: 'r1', pinId: '1' },
    ]);
  });

  it('is pure and preserves the identity of everything that did not change', () => {
    const project = baseProject();
    const frozen = JSON.stringify(project);
    const next = applyCommand(project, { type: 'wire.add', wire: wire('w1', ['bb', 'E10'], ['bb', 'J30']) }, context());
    expect(JSON.stringify(project)).toBe(frozen);
    expect(next).not.toBe(project);
    expect(next.components).toBe(project.components);
    expect(next.settings).toBe(project.settings);
    // The untouched net keeps its object identity, the extended one keeps its ID.
    expect(next.nets[1]).toBe(project.nets[1]);
    expect(next.nets[0]?.id).toBe(project.nets[0]?.id);
    expect(next.nets[0]?.pins).toHaveLength(4);
    expect(next.wires[0]?.netId).toBe(project.nets[0]?.id);
  });

  it('returns the same snapshot for a batch without effect', () => {
    const project = baseProject();
    expect(applyBatch(project, [], context())).toBe(project);
  });

  it('applies batches atomically', () => {
    const project = baseProject();
    expectRejected(
      project,
      [
        { type: 'wire.add', wire: wire('w1', ['bb', 'E10'], ['bb', 'J30']) },
        { type: 'component.remove', componentId: 'does-not-exist' },
      ],
      'COMPONENT_NOT_FOUND',
    );
  });

  it('validates identifiers, definitions and transforms of new components', () => {
    const project = baseProject();
    expectRejected(project, [{ type: 'component.add', component: instance('bb', DEF.ledRed, at(50, 6, 50)) }], 'ID_DUPLICATE');
    expectRejected(project, [{ type: 'component.add', component: instance('../etc', DEF.ledRed, at(50, 6, 50)) }], 'ID_INVALID');
    expectRejected(project, [{ type: 'component.add', component: instance('d1', 'unknown.definition', at(50, 6, 50)) }], 'DEFINITION_NOT_FOUND');
    expectRejected(project, [{ type: 'component.add', component: instance('d1', DEF.ledRed, at(Number.NaN, 6, 50)) }], 'TRANSFORM_INVALID');
    expectRejected(
      project,
      [{ type: 'component.transform', componentId: 'r1', transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: Infinity, z: 0 } } }],
      'TRANSFORM_INVALID',
    );
    expectRejected(project, [{ type: 'unknown.command' } as unknown as EngineCommand], 'COMMAND_INVALID');
  });

  it('only accepts seats between compatible, free and aligned pins', () => {
    const project = baseProject();
    const led = instance('d1', DEF.ledRed, at(100, 6, 100));
    const withLed = applyCommand(project, { type: 'component.add', component: led }, context());

    // The LED is nowhere near hole D20.
    expectRejected(withLed, [{ type: 'pin.connect', pin: { componentId: 'd1', pinId: 'A' }, target: { componentId: 'bb', pinId: 'D20' } }], 'CONNECTION_MISALIGNED');
    // Moving it there in the same batch makes the seat valid.
    const seated = applyBatch(
      withLed,
      [
        { type: 'component.transform', componentId: 'd1', transform: at((column830(20) + column830(21)) / 2, 8.5, rowZ('D')) },
        { type: 'pin.connect', pin: { componentId: 'd1', pinId: 'A' }, target: { componentId: 'bb', pinId: 'D20' } },
        { type: 'pin.connect', pin: { componentId: 'd1', pinId: 'K' }, target: { componentId: 'bb', pinId: 'D21' } },
      ],
      context(),
    );
    expect(seated.components.find((component) => component.id === 'd1')?.contacts).toHaveLength(2);

    expectRejected(seated, [{ type: 'pin.connect', pin: { componentId: 'd1', pinId: 'A' }, target: { componentId: 'bb', pinId: 'D22' } }], 'CONNECTION_OCCUPIED');
    expectRejected(project, [{ type: 'pin.connect', pin: { componentId: 'bb', pinId: 'A1' }, target: { componentId: 'bb', pinId: 'A2' } }], 'CONNECTION_SAME_COMPONENT');
    expectRejected(project, [{ type: 'pin.connect', pin: { componentId: 'r1', pinId: '9' }, target: { componentId: 'bb', pinId: 'A2' } }], 'PIN_NOT_FOUND');
    expectRejected(project, [{ type: 'pin.disconnect', pin: { componentId: 'r1', pinId: '1' }, target: { componentId: 'bb', pinId: 'B10' } }], 'CONTACT_NOT_FOUND');

    // Moving a seated component without releasing its seats is rejected as a whole.
    expectRejected(seated, [{ type: 'component.transform', componentId: 'd1', transform: at(0, 6, 80) }], 'CONNECTION_MISALIGNED');
    // Moving the host without its seated components is rejected too.
    expectRejected(project, [{ type: 'component.transform', componentId: 'bb', transform: at(30, 0, 0) }], 'CONNECTION_MISALIGNED');
  });

  it('removes wires and seats that reference a removed component', () => {
    const project = applyCommand(baseProject(), { type: 'wire.add', wire: wire('w1', ['bb', 'E10'], ['bb', 'J30']) }, context());
    const next = applyCommand(project, { type: 'component.remove', componentId: 'bb' }, context());
    expect(next.components.map((component) => component.id)).toEqual(['r1']);
    expect(next.components[0]?.contacts).toBeUndefined();
    expect(next.wires).toHaveLength(0);
    expect(next.nets).toHaveLength(0);
  });

  it('validates wires', () => {
    const project = baseProject();
    const good = wire('w1', ['bb', 'E10'], ['bb', 'J30']);
    expectRejected(project, [{ type: 'wire.add', wire: { ...good, color: 'blue' } }], 'WIRE_COLOR_INVALID');
    expectRejected(project, [{ type: 'wire.add', wire: { ...good, start: { pin: null } } }], 'WIRE_ENDPOINT_INVALID');
    expectRejected(
      project,
      [{ type: 'wire.add', wire: { ...good, route: { points: Array.from({ length: MAX_ROUTE_POINTS + 1 }, () => ({ x: 0, y: 5, z: 0 })), curvature: 0.5 } } }],
      'WIRE_ROUTE_INVALID',
    );
    expectRejected(project, [{ type: 'wire.add', wire: { ...good, route: { points: [], curvature: 4 } } }], 'WIRE_ROUTE_INVALID');
    expectRejected(project, [{ type: 'wire.add', wire: { ...good, end: { pin: { componentId: 'bb', pinId: 'A10' } } } }], 'CONNECTION_OCCUPIED');
    expectRejected(project, [{ type: 'wire.add', wire: good }, { type: 'wire.add', wire: good }], 'ID_DUPLICATE');
    expectRejected(project, [{ type: 'wire.remove', wireId: 'w404' }], 'WIRE_NOT_FOUND');

    const added = applyCommand(project, { type: 'wire.add', wire: good }, context());
    expectRejected(added, [{ type: 'wire.add', wire: wire('w2', ['bb', 'J30'], ['bb', 'E10']) }], 'CONNECTION_OCCUPIED');
    expectRejected(added, [{ type: 'wire.update', wireId: 'w1', patch: { color: '#12345' } }], 'WIRE_COLOR_INVALID');

    // Re-attaching an end of an existing wire ignores the wire's own occupancy.
    const moved = applyCommand(added, { type: 'wire.update', wireId: 'w1', patch: { end: { pin: { componentId: 'bb', pinId: 'J31' } } } }, context());
    expect(moved.wires[0]?.end.pin?.pinId).toBe('J31');

    // A loose end keeps the wire but removes the electrical connection.
    const loose = applyCommand(added, { type: 'wire.update', wireId: 'w1', patch: { end: { pin: null, position: { x: 5, y: 1.3, z: 40 } } } }, context());
    expect(loose.wires[0]?.end.pin).toBeNull();
    expect(loose.nets.find((net) => net.pins.some((entry) => entry.pinId === 'J30'))).toBeUndefined();
    // The wire still extends the net of its attached end.
    expect(loose.wires[0]?.netId).toBe(loose.nets.find((net) => net.pins.some((entry) => entry.pinId === 'E10'))?.id);
  });

  it('enforces placement restrictions and locks', () => {
    const project = baseProject();
    expectRejected(
      project,
      [{ type: 'component.transform', componentId: 'bb', transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 15, y: 0, z: 0 } } }],
      'PLACEMENT_TILT_NOT_ALLOWED',
    );
    const locked = applyCommand(project, { type: 'component.update', componentId: 'r1', patch: { locked: true } }, context());
    expectRejected(locked, [{ type: 'component.transform', componentId: 'r1', transform: at(0, 6, 90) }], 'COMPONENT_LOCKED');
  });

  it('updates names, properties and configurable links', () => {
    const project = baseProject();
    const next = applyCommand(
      project,
      { type: 'component.update', componentId: 'r1', patch: { name: 'R7', properties: { resistance: 330 } } },
      context(),
    );
    const resistor = next.components.find((component) => component.id === 'r1');
    expect(resistor?.name).toBe('R7');
    expect(resistor?.properties).toEqual({ resistance: 330 });
    expect(next.nets).toBe(project.nets);

    expectRejected(project, [{ type: 'component.update', componentId: 'bb', patch: { links: { 'no-such-link': true } } }], 'COMMAND_INVALID');
    expectRejected(project, [{ type: 'component.update', componentId: 'r1', patch: { name: '' } }], 'COMMAND_INVALID');
  });

  it('renames nets and keeps names unique', () => {
    const project = baseProject();
    const [first, second] = project.nets;
    const renamed = applyCommand(project, { type: 'net.rename', netId: first?.id ?? '', name: 'VCC' }, context());
    expect(renamed.nets[0]?.name).toBe('VCC');
    expectRejected(renamed, [{ type: 'net.rename', netId: second?.id ?? '', name: 'VCC' }], 'COMMAND_INVALID');
    expectRejected(renamed, [{ type: 'net.rename', netId: 'net_missing', name: 'X' }], 'NET_NOT_FOUND');
    // The name survives later connectivity changes.
    const extended = applyCommand(renamed, { type: 'wire.add', wire: wire('w1', ['bb', 'E10'], ['bb', 'J30']) }, context());
    expect(extended.nets.find((net) => net.id === first?.id)?.name).toBe('VCC');
  });

  it('stores 3D workspace settings without touching anything else', () => {
    const project = baseProject();
    const next = applyCommand(
      project,
      { type: 'settings.update', patch: { gridSize: 1.27, camera: { projection: 'orthographic', target: { x: 0, y: 0, z: 0 }, distance: 300, azimuth: 0, polar: 0 } } },
      context(),
    );
    expect(next.settings.engine3d?.gridSize).toBe(1.27);
    expect(next.settings.engine3d?.gridSnap).toBe(true);
    expect(next.settings.engine3d?.camera?.projection).toBe('orthographic');
    expect(next.components).toBe(project.components);
    expect(next.nets).toBe(project.nets);
  });
});
