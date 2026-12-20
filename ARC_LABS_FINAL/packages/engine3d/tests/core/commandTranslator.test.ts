import { describe, expect, it } from 'vitest';
import type { EngineCommand } from '../../src/integration/commands';
import { translateBatch } from '../../src/integration/core/commandTranslator';
import type { Translation } from '../../src/integration/core/commandTranslator';
import { toCoreDefinition } from '../../src/integration/core/definitions';
import { ENGINE3D_MODULE_ID } from '../../src/integration/core/hostTypes';
import type { CoreComponentDefinition, CoreProject, CoreProjectCommand } from '../../src/integration/core/hostTypes';
import type { ComponentInstance, Wire } from '../../src/shared/contract';
import { isEngineError } from '../../src/shared/errors';
import { createSequentialIdFactory } from '../../src/shared/ids';
import { createTestRegistry, DEF, testDefinitions } from '../helpers/workspace';
import { expectContractValid } from './contractSchema';
import { contact, coreComponent, coreProject, jumper, net, pin } from './fixtures';

/**
 * Edit commands of the engine, rewritten as commands of the core (`ProjectCommand`).
 * What the core does with them is covered by tests/core/coreIntegration.test.ts, which runs
 * them through the core's own reducer.
 */

const registry = createTestRegistry();
const library = new Map<string, CoreComponentDefinition>(
  testDefinitions().map((definition) => [definition.id, toCoreDefinition(definition)]),
);

function translate(document: CoreProject, commands: EngineCommand[], label = 'Test'): Translation {
  return translateBatch(
    { commands, label },
    {
      document,
      lookup: registry.lookup,
      resolveDefinition: (definitionId) => library.get(definitionId),
      idFactory: createSequentialIdFactory(),
    },
  );
}

/** The commands of a translation as a flat list. */
function flat(translation: Translation): CoreProjectCommand[] {
  const command = translation.command;
  if (!command) {
    return [];
  }
  return command.type === 'batch' ? command.commands : [command];
}

function types(translation: Translation): string[] {
  return flat(translation).map((command) => command.type);
}

function engineExtension(translation: Translation): unknown {
  const command = flat(translation).find((entry) => entry.type === 'extensions/set');
  return command && command.type === 'extensions/set' ? command.value : 'no extensions/set command';
}

function document(): CoreProject {
  return coreProject({
    components: [
      coreComponent('cmp_bb', DEF.breadboard830, 'BB1'),
      coreComponent('cmp_u', DEF.arduino, 'U1', { x: 0, z: -78.74 }),
      coreComponent('cmp_r', DEF.resistor, 'R1', { x: -50.8, y: 8.5, z: 13.97 }, { parameters: { resistance: 220 } }),
    ],
    wires: [
      contact('w_r1', 'net_a', pin('cmp_r', '1'), pin('cmp_bb', 'A10')),
      contact('w_r2', 'net_b', pin('cmp_bb', 'A14'), pin('cmp_r', '2')),
      contact('w_tp', 'net_tp', pin('cmp_bb', 'TP1'), pin('cmp_bb', 'TP26')),
      jumper('w_sig', 'net_b', pin('cmp_u', 'D13'), pin('cmp_bb', 'C14'), { color: '#B03A2E', path: [{ x: -20, y: 18, z: -30 }] }),
    ],
    nets: [
      net('net_a', 'NET1', [pin('cmp_r', '1'), pin('cmp_bb', 'A10')]),
      net('net_b', 'D13', [pin('cmp_bb', 'A14'), pin('cmp_r', '2'), pin('cmp_u', 'D13'), pin('cmp_bb', 'C14')]),
      net('net_tp', 'NET2', [pin('cmp_bb', 'TP1'), pin('cmp_bb', 'TP26')]),
    ],
  });
}

const led = (overrides: Partial<ComponentInstance> = {}): ComponentInstance => ({
  id: 'cmp_new',
  definitionId: DEF.ledRed,
  name: 'D1',
  transform: { position: { x: -54.61, y: 8.5, z: 6.35 }, rotation: { x: 0, y: 90, z: 0 } },
  properties: { color: 'red', forwardVoltage: 2 },
  ...overrides,
});

const wire = (overrides: Partial<Wire> = {}): Wire => ({
  id: 'w_new',
  start: { pin: pin('cmp_u', 'GND1') },
  end: { pin: pin('cmp_bb', 'C11') },
  netId: null,
  color: '#26272a',
  route: { points: [], curvature: 0.45 },
  ...overrides,
});

describe('components', () => {
  it('adds a component with its definition snapshot and seats it', () => {
    const translation = translate(document(), [
      {
        type: 'component.add',
        component: led({
          contacts: [
            { pinId: 'A', target: pin('cmp_bb', 'D10') },
            { pinId: 'K', target: pin('cmp_bb', 'D11') },
          ],
        }),
      },
    ]);
    expect(translation.command?.type).toBe('batch');
    expect(translation.label).toBe('Test');
    const [add, seatA, seatK] = flat(translation);
    expect(types(translation)).toEqual(['component/add', 'connectivity/connect', 'connectivity/connect']);
    if (add?.type !== 'component/add') {
      throw new Error('expected component/add');
    }
    expect(add.component).toEqual({
      id: 'cmp_new',
      definitionId: DEF.ledRed,
      definitionVersion: '1.0.0',
      reference: 'D1',
      transform: { position: { x: -54.61, y: 8.5, z: 6.35 }, rotation: { x: 0, y: 90, z: 0 } },
      parameters: { color: 'red', forwardVoltage: 2 },
    });
    expectContractValid('ComponentInstance', add.component);
    expect(add.definition).toBe(library.get(DEF.ledRed));
    expect(seatA).toEqual({
      type: 'connectivity/connect',
      from: pin('cmp_new', 'A'),
      to: pin('cmp_bb', 'D10'),
      kind: 'contact',
      wireId: 'wire_000001',
    });
    expect(seatK).toMatchObject({ from: pin('cmp_new', 'K'), to: pin('cmp_bb', 'D11'), kind: 'contact', wireId: 'wire_000002' });
    expect(translation.omitted).toEqual([]);
  });

  it('closes the default-enabled links of a new component with contact wires', () => {
    const board: ComponentInstance = {
      id: 'cmp_bb2',
      definitionId: DEF.breadboard830,
      name: 'BB2',
      transform: { position: { x: 0, y: 0, z: 80 }, rotation: { x: 0, y: 0, z: 0 } },
    };
    const all = translate(document(), [{ type: 'component.add', component: board }]);
    expect(flat(all).slice(1)).toEqual([
      { type: 'connectivity/connect', from: pin('cmp_bb2', 'TP1'), to: pin('cmp_bb2', 'TP26'), kind: 'contact', wireId: 'wire_000001' },
      { type: 'connectivity/connect', from: pin('cmp_bb2', 'TN1'), to: pin('cmp_bb2', 'TN26'), kind: 'contact', wireId: 'wire_000002' },
      { type: 'connectivity/connect', from: pin('cmp_bb2', 'BP1'), to: pin('cmp_bb2', 'BP26'), kind: 'contact', wireId: 'wire_000003' },
      { type: 'connectivity/connect', from: pin('cmp_bb2', 'BN1'), to: pin('cmp_bb2', 'BN26'), kind: 'contact', wireId: 'wire_000004' },
    ]);
    const split = translate(document(), [
      { type: 'component.add', component: { ...board, links: { 'bridge-TP': false, 'bridge-BN': false } } },
    ]);
    expect(flat(split).slice(1).map((command) => (command.type === 'connectivity/connect' ? command.from.pinId : ''))).toEqual(['TN1', 'BP1']);
  });

  it('gives a new component a free, valid reference designator', () => {
    const reference = (name: string): string => {
      const [add] = flat(translate(document(), [{ type: 'component.add', component: led({ name }) }]));
      return add?.type === 'component/add' ? add.component.reference : '';
    };
    expect(reference('D1')).toBe('D1');
    expect(reference('LED_7')).toBe('LED_7');
    // Taken, or not a designator of the contract (`^[A-Za-z][A-Za-z0-9_]{0,23}$`).
    expect(reference('R1')).toBe('D1');
    expect(reference('Durum LED')).toBe('D1');
    expect(reference('1D')).toBe('D1');
    expect(reference('')).toBe('D1');
  });

  it('keeps parameters the definition declares and reports the rest as left out', () => {
    const translation = translate(document(), [
      {
        type: 'component.add',
        component: led({ properties: { color: 'green', forwardVoltage: 2.1, note: 'x', nested: { a: 1 }, bad: Number.NaN } }),
      },
    ]);
    const [add] = flat(translation);
    expect(add?.type === 'component/add' && add.component.parameters).toEqual({ color: 'green', forwardVoltage: 2.1 });
    expect(translation.omitted).toEqual(['parameter:cmp_new.note', 'parameter:cmp_new.nested', 'parameter:cmp_new.bad']);
  });

  it('refuses a component of a definition nobody knows', () => {
    let caught: unknown;
    try {
      translate(document(), [{ type: 'component.add', component: led({ definitionId: 'unknown.part' }) }]);
    } catch (error) {
      caught = error;
    }
    expect(isEngineError(caught) && caught.code).toBe('DEFINITION_NOT_FOUND');
  });

  it('removes a component with one command; the core removes its connections', () => {
    const translation = translate(document(), [{ type: 'component.remove', componentId: 'cmp_r' }]);
    expect(translation.command).toEqual({ type: 'component/remove', componentId: 'cmp_r' });
  });

  it('writes a transform with the rotation order of the contract', () => {
    const upright = translate(document(), [
      { type: 'component.transform', componentId: 'cmp_u', transform: { position: { x: 5.08, y: 0, z: -78.74 }, rotation: { x: 0, y: -90, z: 0 } } },
    ]);
    expect(upright.command).toEqual({
      type: 'component/set-transform',
      componentId: 'cmp_u',
      transform: { position: { x: 5.08, y: 0, z: -78.74 }, rotation: { x: 0, y: -90, z: 0 } },
    });
    const tilted = translate(document(), [
      { type: 'component.transform', componentId: 'cmp_r', transform: { position: { x: 0, y: 10, z: 0 }, rotation: { x: 30, y: 45, z: 60 } } },
    ]);
    const command = tilted.command;
    if (command?.type !== 'component/set-transform') {
      throw new Error('expected component/set-transform');
    }
    expect(command.transform.rotation).not.toEqual({ x: 30, y: 45, z: 60 });
    expectContractValid('Transform3D', command.transform);
  });

  it('splits an update into reference, lock, parameters and links', () => {
    const translation = translate(document(), [
      {
        type: 'component.update',
        componentId: 'cmp_r',
        patch: { name: 'R5', locked: true, properties: { resistance: 470, unknown: 1 } },
      },
      { type: 'component.update', componentId: 'cmp_bb', patch: { links: { 'bridge-TP': false, 'bridge-BN': true } } },
    ]);
    expect(flat(translation)).toEqual([
      { type: 'component/update', componentId: 'cmp_r', patch: { reference: 'R5', locked: true } },
      { type: 'component/set-parameter', componentId: 'cmp_r', parameterId: 'resistance', value: 470 },
      { type: 'connectivity/remove-wire', wireId: 'w_tp' },
      { type: 'connectivity/connect', from: pin('cmp_bb', 'BN1'), to: pin('cmp_bb', 'BN26'), kind: 'contact', wireId: 'wire_000001' },
    ]);
    expect(translation.omitted).toEqual(['parameter:cmp_r.unknown']);
  });

  it('does nothing for a link that is already in the requested state', () => {
    const translation = translate(document(), [
      { type: 'component.update', componentId: 'cmp_bb', patch: { links: { 'bridge-TP': true, 'bridge-TN': false } } },
      { type: 'component.update', componentId: 'cmp_r', patch: { name: 'R1' } },
    ]);
    expect(translation.command).toBeNull();
  });

  it('rejects a link the definition does not have', () => {
    expect(() => translate(document(), [{ type: 'component.update', componentId: 'cmp_r', patch: { links: { nope: true } } }])).toThrow(
      /COMMAND_INVALID/,
    );
  });
});

describe('seats', () => {
  it('plugs a pin in with a contact wire and pulls it out by removing that wire', () => {
    const plugged = translate(document(), [{ type: 'pin.connect', pin: pin('cmp_r', '2'), target: pin('cmp_bb', 'A20') }]);
    expect(plugged.command).toEqual({
      type: 'connectivity/connect',
      from: pin('cmp_r', '2'),
      to: pin('cmp_bb', 'A20'),
      kind: 'contact',
      wireId: 'wire_000001',
    });
    const pulled = translate(document(), [
      { type: 'pin.disconnect', pin: pin('cmp_r', '1'), target: pin('cmp_bb', 'A10') },
      // This contact is stored socket first in the document.
      { type: 'pin.disconnect', pin: pin('cmp_r', '2'), target: pin('cmp_bb', 'A14') },
    ]);
    expect(flat(pulled)).toEqual([
      { type: 'connectivity/remove-wire', wireId: 'w_r1' },
      { type: 'connectivity/remove-wire', wireId: 'w_r2' },
    ]);
  });

  it('does not seat a pin twice and has nothing to undo for a pin that is not seated', () => {
    const again = translate(document(), [{ type: 'pin.connect', pin: pin('cmp_r', '1'), target: pin('cmp_bb', 'A10') }]);
    expect(again.command).toBeNull();
    const missing = translate(document(), [{ type: 'pin.disconnect', pin: pin('cmp_r', '1'), target: pin('cmp_bb', 'A11') }]);
    expect(missing.command).toBeNull();
    expect(missing.omitted).toEqual(['pin.disconnect:cmp_r.1']);
  });

  it('moves a seated component in one batch: out, transform, in', () => {
    const translation = translate(
      document(),
      [
        { type: 'pin.disconnect', pin: pin('cmp_r', '1'), target: pin('cmp_bb', 'A10') },
        { type: 'pin.disconnect', pin: pin('cmp_r', '2'), target: pin('cmp_bb', 'A14') },
        { type: 'component.transform', componentId: 'cmp_r', transform: { position: { x: -25.4, y: 8.5, z: 13.97 }, rotation: { x: 0, y: 0, z: 0 } } },
        { type: 'pin.connect', pin: pin('cmp_r', '1'), target: pin('cmp_bb', 'A20') },
        { type: 'pin.connect', pin: pin('cmp_r', '2'), target: pin('cmp_bb', 'A24') },
      ],
      'Bileşenleri taşı',
    );
    expect(translation.command?.type === 'batch' && translation.command.label).toBe('Bileşenleri taşı');
    expect(types(translation)).toEqual([
      'connectivity/remove-wire',
      'connectivity/remove-wire',
      'component/set-transform',
      'connectivity/connect',
      'connectivity/connect',
    ]);
  });
});

describe('wires', () => {
  it('connects two pins with a jumper wire that keeps the ID the engine gave it', () => {
    const translation = translate(document(), [
      { type: 'wire.add', wire: wire({ route: { points: [{ x: 1, y: 18, z: 2 }], curvature: 0.45 } }) },
    ]);
    expect(translation.command).toEqual({
      type: 'connectivity/connect',
      from: pin('cmp_u', 'GND1'),
      to: pin('cmp_bb', 'C11'),
      kind: 'jumper',
      wireId: 'w_new',
      color: '#26272a',
      path: [{ x: 1, y: 18, z: 2 }],
    });
  });

  it('stores slack and thickness in the project extension only when they are not the defaults', () => {
    const translation = translate(document(), [
      { type: 'wire.add', wire: wire({ route: { points: [], curvature: 0.8 }, diameter: 2 }) },
      { type: 'wire.add', wire: wire({ id: 'w_plain' , start: { pin: pin('cmp_u', 'D12') }, end: { pin: pin('cmp_bb', 'C20') } }) },
    ]);
    expect(types(translation)).toEqual(['connectivity/connect', 'connectivity/connect', 'extensions/set']);
    expect(flat(translation)[2]).toEqual({
      type: 'extensions/set',
      key: ENGINE3D_MODULE_ID,
      value: { formatVersion: '1.0.0', wires: { w_new: { curvature: 0.8, diameter: 2 } } },
    });
  });

  it('keeps a wire with a free end out of the connectivity of the core', () => {
    const loose = wire({ end: { pin: null, position: { x: 40, y: 1.3, z: 20 } } });
    const translation = translate(document(), [{ type: 'wire.add', wire: loose }]);
    expect(types(translation)).toEqual(['extensions/set']);
    expect(engineExtension(translation)).toEqual({
      formatVersion: '1.0.0',
      looseWires: [
        {
          id: 'w_new',
          start: { pin: pin('cmp_u', 'GND1') },
          end: { pin: null, position: { x: 40, y: 1.3, z: 20 } },
          netId: null,
          color: '#26272a',
          route: { points: [], curvature: 0.45 },
        },
      ],
    });
  });

  it('refuses a wire ID that is in use', () => {
    expect(() => translate(document(), [{ type: 'wire.add', wire: wire({ id: 'w_sig' }) }])).toThrow(/ID_DUPLICATE/);
    expect(() => translate(document(), [{ type: 'wire.add', wire: wire({ id: 'w_r1' }) }])).toThrow(/ID_DUPLICATE/);
  });

  it('removes a wire and forgets its appearance', () => {
    const styled: CoreProject = {
      ...document(),
      extensions: { [ENGINE3D_MODULE_ID]: { formatVersion: '1.0.0', wires: { w_sig: { curvature: 0.9 }, w_gone_long_ago: { curvature: 0.1 } } } },
    };
    const translation = translate(styled, [{ type: 'wire.remove', wireId: 'w_sig' }]);
    expect(flat(translation)).toEqual([
      { type: 'connectivity/remove-wire', wireId: 'w_sig' },
      // Nothing is left to store: the key is removed from the project.
      { type: 'extensions/set', key: ENGINE3D_MODULE_ID, value: undefined },
    ]);
    expect(() => translate(styled, [{ type: 'wire.remove', wireId: 'w_none' }])).toThrow(/WIRE_NOT_FOUND/);
  });

  it('changes colour and path with wire/update', () => {
    const recolour = translate(document(), [{ type: 'wire.update', wireId: 'w_sig', patch: { color: '#2e9e4f' } }]);
    expect(recolour.command).toEqual({ type: 'wire/update', wireId: 'w_sig', patch: { color: '#2e9e4f' } });

    const reroute = translate(document(), [
      { type: 'wire.update', wireId: 'w_sig', patch: { route: { points: [], curvature: 0.45 } } },
    ]);
    expect(reroute.command).toEqual({ type: 'wire/update', wireId: 'w_sig', patch: { path: [] } });

    const unchanged = translate(document(), [
      { type: 'wire.update', wireId: 'w_sig', patch: { color: '#B03A2E', route: { points: [{ x: -20, y: 18, z: -30 }], curvature: 0.45 } } },
    ]);
    expect(unchanged.command).toBeNull();
  });

  it('changes slack and thickness in the extension without touching the wire of the core', () => {
    const translation = translate(document(), [
      { type: 'wire.update', wireId: 'w_sig', patch: { route: { points: [{ x: -20, y: 18, z: -30 }], curvature: 0.1 }, diameter: 2.5 } },
    ]);
    expect(translation.command).toEqual({
      type: 'extensions/set',
      key: ENGINE3D_MODULE_ID,
      value: { formatVersion: '1.0.0', wires: { w_sig: { curvature: 0.1, diameter: 2.5 } } },
    });
  });

  it('moves a wire end by taking the wire out and in again under its ID, with a helper holding the net', () => {
    const translation = translate(document(), [
      { type: 'wire.update', wireId: 'w_sig', patch: { end: { pin: pin('cmp_bb', 'C30') } } },
    ]);
    expect(flat(translation)).toEqual([
      { type: 'connectivity/connect', from: pin('cmp_u', 'D13'), to: pin('cmp_bb', 'C30'), kind: 'logical', wireId: 'wire_000001' },
      { type: 'connectivity/remove-wire', wireId: 'w_sig' },
      {
        type: 'connectivity/connect',
        from: pin('cmp_u', 'D13'),
        to: pin('cmp_bb', 'C30'),
        kind: 'jumper',
        wireId: 'w_sig',
        color: '#B03A2E',
        path: [{ x: -20, y: 18, z: -30 }],
      },
      { type: 'connectivity/remove-wire', wireId: 'wire_000001' },
    ]);
  });

  it('turns a wire whose end was pulled off into a loose wire', () => {
    const translation = translate(document(), [
      { type: 'wire.update', wireId: 'w_sig', patch: { end: { pin: null, position: { x: 30, y: 1.3, z: 40 } } } },
    ]);
    expect(types(translation)).toEqual(['connectivity/remove-wire', 'extensions/set']);
    expect(engineExtension(translation)).toEqual({
      formatVersion: '1.0.0',
      looseWires: [
        {
          id: 'w_sig',
          start: { pin: pin('cmp_u', 'D13') },
          end: { pin: null, position: { x: 30, y: 1.3, z: 40 } },
          netId: null,
          color: '#B03A2E',
          route: { points: [{ x: -20, y: 18, z: -30 }], curvature: 0.45 },
        },
      ],
    });
  });

  const withLoose = (): CoreProject => ({
    ...document(),
    extensions: {
      [ENGINE3D_MODULE_ID]: {
        formatVersion: '1.0.0',
        looseWires: [
          {
            id: 'w_loose',
            start: { pin: pin('cmp_u', 'D12') },
            end: { pin: null, position: { x: 30, y: 1.3, z: 40 } },
            netId: null,
            color: '#2e9e4f',
            route: { points: [], curvature: 0.7 },
          },
        ],
      },
    },
  });

  it('turns a loose wire into a connection when its free end is plugged in', () => {
    const translation = translate(withLoose(), [
      { type: 'wire.update', wireId: 'w_loose', patch: { end: { pin: pin('cmp_bb', 'C40') } } },
    ]);
    expect(flat(translation)).toEqual([
      { type: 'connectivity/connect', from: pin('cmp_u', 'D12'), to: pin('cmp_bb', 'C40'), kind: 'jumper', wireId: 'w_loose', color: '#2e9e4f' },
      // The wire left the loose list; its slack stays, now by wire ID.
      { type: 'extensions/set', key: ENGINE3D_MODULE_ID, value: { formatVersion: '1.0.0', wires: { w_loose: { curvature: 0.7 } } } },
    ]);
  });

  it('edits and removes a loose wire in the extension alone', () => {
    const moved = translate(withLoose(), [
      { type: 'wire.update', wireId: 'w_loose', patch: { end: { pin: null, position: { x: 0, y: 1.3, z: 0 } }, color: '#d0312d' } },
    ]);
    expect(types(moved)).toEqual(['extensions/set']);
    expect((engineExtension(moved) as { looseWires: Wire[] }).looseWires[0]).toMatchObject({
      end: { pin: null, position: { x: 0, y: 1.3, z: 0 } },
      color: '#d0312d',
    });
    const removed = translate(withLoose(), [{ type: 'wire.remove', wireId: 'w_loose' }]);
    expect(flat(removed)).toEqual([{ type: 'extensions/set', key: ENGINE3D_MODULE_ID, value: undefined }]);
  });

  it('drops loose wires and appearance entries of a component that is removed', () => {
    const styled: CoreProject = {
      ...withLoose(),
      extensions: {
        [ENGINE3D_MODULE_ID]: {
          ...(withLoose().extensions?.[ENGINE3D_MODULE_ID] as object),
          wires: { w_sig: { curvature: 0.9 } },
        },
      },
    };
    const translation = translate(styled, [{ type: 'component.remove', componentId: 'cmp_u' }]);
    expect(flat(translation)).toEqual([
      { type: 'component/remove', componentId: 'cmp_u' },
      { type: 'extensions/set', key: ENGINE3D_MODULE_ID, value: undefined },
    ]);
  });

  it('reports a wire name as left out: the contract has no field for it', () => {
    const translation = translate(document(), [{ type: 'wire.update', wireId: 'w_sig', patch: { name: 'Sinyal', color: '#26272a' } }]);
    expect(translation.omitted).toEqual(['wire.name:w_sig']);
    expect(types(translation)).toEqual(['wire/update']);
  });
});

describe('nets and settings', () => {
  it('renames a net', () => {
    expect(translate(document(), [{ type: 'net.rename', netId: 'net_b', name: 'LED_SURUCU' }]).command).toEqual({
      type: 'net/update',
      netId: 'net_b',
      patch: { name: 'LED_SURUCU' },
    });
  });

  it('writes changed grid settings and leaves the camera out of the project', () => {
    const camera = { projection: 'perspective' as const, target: { x: 0, y: 0, z: 0 }, distance: 300, azimuth: 0, polar: 50 };
    const changed = translate(document(), [{ type: 'settings.update', patch: { gridSnap: false, gridSize: 2.54, camera } }]);
    expect(changed.command).toEqual({ type: 'project/update-settings', grid: { snap: false } });
    expect(changed.omitted).toEqual(['settings.camera']);
    const same = translate(document(), [{ type: 'settings.update', patch: { gridSnap: true, gridSize: 2.54 } }]);
    expect(same.command).toBeNull();
  });

  it('rejects a command it does not know', () => {
    expect(() => translate(document(), [{ type: 'component.explode' } as unknown as EngineCommand])).toThrow(/COMMAND_INVALID/);
  });
});
