import { describe, expect, it } from 'vitest';
import { canSeat, isPlugContact, isSocketContact, pinCapacity, wireEndStyleFor } from '../../src/connectivity/compatibility';
import { checkContact, checkWireConnection, checkWireEndpoint } from '../../src/connectivity/connectionValidation';
import { arePinsConnected, buildNets, computePinPartition } from '../../src/connectivity/netBuilder';
import { ProjectIndex, usageCount } from '../../src/connectivity/ProjectIndex';
import { UnionFind } from '../../src/connectivity/unionFind';
import { createEmptyProject } from '../../src/integration/projectDocument';
import type { ComponentInstance, PinReference, Project, Wire } from '../../src/shared/contract';
import { createSequentialIdFactory } from '../../src/shared/ids';
import { createTestRegistry, DEF } from '../helpers/workspace';

const registry = createTestRegistry();
const lookup = registry.lookup;

function component(id: string, definitionId: string, extra: Partial<ComponentInstance> = {}): ComponentInstance {
  return {
    id,
    definitionId,
    name: id.toUpperCase(),
    transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
    ...extra,
  };
}

function wire(id: string, start: PinReference | null, end: PinReference | null): Wire {
  return {
    id,
    start: start ? { pin: start } : { pin: null, position: { x: 0, y: 2, z: 0 } },
    end: end ? { pin: end } : { pin: null, position: { x: 10, y: 2, z: 0 } },
    netId: null,
    color: '#2b6fd6',
    route: { points: [], curvature: 0.4 },
  };
}

function pin(componentId: string, pinId: string): PinReference {
  return { componentId, pinId };
}

function project(components: ComponentInstance[], wires: Wire[]): Project {
  return { ...createEmptyProject({ id: 'prj_test', name: 'net test' }), components, wires };
}

function describeNets(nets: Array<{ pins: PinReference[] }>): string[][] {
  return nets.map((net) => net.pins.map((entry) => `${entry.componentId}.${entry.pinId}`));
}

describe('UnionFind', () => {
  it('merges and finds sets', () => {
    const sets = new UnionFind();
    sets.union('a', 'b');
    sets.union('c', 'd');
    expect(sets.connected('a', 'b')).toBe(true);
    expect(sets.connected('a', 'c')).toBe(false);
    sets.union('b', 'd');
    expect(sets.connected('a', 'c')).toBe(true);
    expect(sets.find('zzz')).toBe('zzz');
  });
});

describe('mechanical compatibility', () => {
  it('distinguishes plugs from sockets', () => {
    expect(isPlugContact('lead')).toBe(true);
    expect(isPlugContact('male-pin')).toBe(true);
    expect(isSocketContact('breadboard-hole')).toBe(true);
    expect(isSocketContact('female-socket')).toBe(true);
    expect(isSocketContact('pad')).toBe(false);
  });

  it('only seats plugs in sockets', () => {
    expect(canSeat('lead', 'breadboard-hole')).toBe(true);
    expect(canSeat('male-pin', 'female-socket')).toBe(true);
    expect(canSeat('breadboard-hole', 'lead')).toBe(false);
    expect(canSeat('female-socket', 'breadboard-hole')).toBe(false);
    expect(canSeat('pad', 'breadboard-hole')).toBe(false);
  });

  it('limits sockets to one connection and honours explicit capacities', () => {
    expect(pinCapacity({ contact: 'breadboard-hole' })).toBe(1);
    expect(pinCapacity({ contact: 'female-socket' })).toBe(1);
    expect(pinCapacity({ contact: 'lead' })).toBeGreaterThan(1);
    expect(pinCapacity({ contact: 'breadboard-hole', capacity: 3 })).toBe(3);
  });

  it('chooses the wire end style from the target contact', () => {
    expect(wireEndStyleFor('breadboard-hole')).toBe('male');
    expect(wireEndStyleFor('male-pin')).toBe('female');
    expect(wireEndStyleFor('lead')).toBe('clip');
  });
});

describe('net derivation', () => {
  it('uses explicit breadboard strips, never adjacency', () => {
    const board = component('bb', DEF.breadboard830);
    const data = project([board], []);
    // Same strip.
    expect(arePinsConnected(data, lookup, pin('bb', 'A1'), pin('bb', 'E1'))).toBe(true);
    // Neighbouring column: adjacent holes, different strips.
    expect(arePinsConnected(data, lookup, pin('bb', 'A1'), pin('bb', 'A2'))).toBe(false);
    // Across the centre channel.
    expect(arePinsConnected(data, lookup, pin('bb', 'E1'), pin('bb', 'F1'))).toBe(false);
    // Positive and negative rail rows lie next to each other but are separate.
    expect(arePinsConnected(data, lookup, pin('bb', 'TP1'), pin('bb', 'TN1'))).toBe(false);
    // Unused pins never produce nets.
    expect(computePinPartition(data, lookup)).toEqual([]);
  });

  it('merges strips through wires and seated pins', () => {
    const board = component('bb', DEF.breadboard830);
    const resistor = component('r1', DEF.resistor, {
      contacts: [
        { pinId: '1', target: pin('bb', 'B10') },
        { pinId: '2', target: pin('bb', 'B14') },
      ],
    });
    const data = project([board, resistor], [wire('w1', pin('bb', 'E14'), pin('bb', 'J30'))]);
    const { nets } = buildNets(data, lookup, { idFactory: createSequentialIdFactory() });
    expect(describeNets(nets)).toEqual([
      ['bb.B10', 'r1.1'],
      ['bb.B14', 'bb.E14', 'bb.J30', 'r1.2'],
    ]);
    expect(nets.map((net) => net.name)).toEqual(['NET1', 'NET2']);
  });

  it('respects internal connection groups of other components', () => {
    const arduino = component('u1', DEF.arduino);
    const board = component('bb', DEF.breadboard830);
    const data = project(
      [arduino, board],
      [wire('w1', pin('u1', 'GND1'), pin('bb', 'A1')), wire('w2', pin('u1', 'GND3'), pin('bb', 'A20'))],
    );
    const { nets } = buildNets(data, lookup);
    // GND1 and GND3 are common inside the board, so both strips end up in one net.
    expect(describeNets(nets)).toEqual([['bb.A1', 'bb.A20', 'u1.GND1', 'u1.GND3']]);
  });

  it('ignores loose wires and dangling references', () => {
    const board = component('bb', DEF.breadboard830);
    const data = project(
      [board],
      [wire('loose', pin('bb', 'A1'), null), wire('ghost', pin('missing', 'X'), pin('bb', 'A2'))],
    );
    expect(buildNets(data, lookup).nets).toEqual([]);
  });

  it('keeps net IDs and names stable across merges and splits', () => {
    const board = component('bb', DEF.breadboard830);
    const idFactory = createSequentialIdFactory();
    const first = buildNets(
      project([board], [wire('w1', pin('bb', 'A1'), pin('bb', 'A2')), wire('w2', pin('bb', 'A5'), pin('bb', 'A6')), wire('w3', pin('bb', 'A7'), pin('bb', 'A6'))]),
      lookup,
      { idFactory },
    );
    expect(first.nets).toHaveLength(2);
    const [small, large] = first.nets;
    expect(small?.pins).toHaveLength(2);
    expect(large?.pins).toHaveLength(3);
    const renamed = first.nets.map((net) => (net === large ? { ...net, name: 'VCC' } : net));

    // Merge: the net contributing more pins keeps its identity (and its user-defined name).
    const merged = buildNets(
      project([board], [
        wire('w1', pin('bb', 'A1'), pin('bb', 'A2')),
        wire('w2', pin('bb', 'A5'), pin('bb', 'A6')),
        wire('w3', pin('bb', 'A7'), pin('bb', 'A6')),
        wire('w4', pin('bb', 'B2'), pin('bb', 'B5')),
      ]),
      lookup,
      { previousNets: renamed, idFactory },
    );
    expect(merged.nets).toHaveLength(1);
    expect(merged.nets[0]?.id).toBe(large?.id);
    expect(merged.nets[0]?.name).toBe('VCC');

    // Split again: the larger part keeps the identity, the smaller part gets a fresh one.
    const split = buildNets(
      project([board], [
        wire('w1', pin('bb', 'A1'), pin('bb', 'A2')),
        wire('w2', pin('bb', 'A5'), pin('bb', 'A6')),
        wire('w3', pin('bb', 'A7'), pin('bb', 'A6')),
      ]),
      lookup,
      { previousNets: merged.nets, idFactory },
    );
    expect(split.nets).toHaveLength(2);
    const keeper = split.nets.find((net) => net.id === large?.id);
    expect(keeper?.pins).toHaveLength(3);
    expect(keeper?.name).toBe('VCC');
    const fresh = split.nets.find((net) => net.id !== large?.id);
    expect(fresh?.id).not.toBe(small?.id);
    expect(fresh?.name).toMatch(/^NET\d+$/);
  });

  it('returns the identical net objects when nothing changed', () => {
    const board = component('bb', DEF.breadboard830);
    const data = project([board], [wire('w1', pin('bb', 'A1'), pin('bb', 'A2'))]);
    const first = buildNets(data, lookup);
    const second = buildNets(data, lookup, { previousNets: first.nets });
    expect(second.nets[0]).toBe(first.nets[0]);
  });

  it('merges links supplied by another editor', () => {
    const board = component('bb', DEF.breadboard830);
    const data = project([board], []);
    const { nets } = buildNets(data, lookup, { externalLinks: [[pin('bb', 'A1'), pin('bb', 'J63')]] });
    expect(describeNets(nets)).toEqual([['bb.A1', 'bb.J63']]);
  });
});

describe('connection validation', () => {
  const board = component('bb', DEF.breadboard830);
  const second = component('bb2', DEF.breadboard400);
  const resistor = component('r1', DEF.resistor, { contacts: [{ pinId: '1', target: pin('bb', 'B10') }] });
  const led = component('d1', DEF.ledRed);
  const data = project([board, second, resistor, led], [wire('w1', pin('bb', 'A1'), pin('bb', 'A2'))]);
  const index = new ProjectIndex(data);

  it('indexes pin usage by identifier', () => {
    expect(usageCount(index.pinUsage(pin('bb', 'B10')))).toBe(1);
    expect(index.pinUsage(pin('bb', 'B10')).seatedBy).toEqual([pin('r1', '1')]);
    expect(index.pinUsage(pin('r1', '1')).seatedIn).toEqual(pin('bb', 'B10'));
    expect(usageCount(index.pinUsage(pin('bb', 'A1')))).toBe(1);
    expect(usageCount(index.pinUsage(pin('bb', 'J63')))).toBe(0);
    expect(index.wiresOfComponent('bb')).toHaveLength(1);
    expect(Array.from(index.collectRigidGroup(['bb']))).toEqual(['bb', 'r1']);
    expect(Array.from(index.collectRigidGroup(['r1']))).toEqual(['r1']);
  });

  it('rejects invalid wire endpoints with precise reasons', () => {
    expect(checkWireEndpoint(index, lookup, pin('nope', 'A1'))?.code).toBe('COMPONENT_NOT_FOUND');
    expect(checkWireEndpoint(index, lookup, pin('bb', 'A999'))?.code).toBe('PIN_NOT_FOUND');
    expect(checkWireEndpoint(index, lookup, pin('bb', 'B10'))?.code).toBe('CONNECTION_OCCUPIED');
    expect(checkWireEndpoint(index, lookup, pin('bb', 'A1'))?.code).toBe('CONNECTION_OCCUPIED');
    expect(checkWireEndpoint(index, lookup, pin('bb', 'A1'), { ignoreWireId: 'w1' })).toBeNull();
    expect(checkWireEndpoint(index, lookup, pin('bb', 'C10'))).toBeNull();
  });

  it('rejects invalid wires', () => {
    expect(checkWireConnection(index, lookup, pin('bb', 'C1'), pin('bb', 'C1'))?.code).toBe('CONNECTION_SAME_PIN');
    expect(checkWireConnection(index, lookup, pin('bb', 'C1'), pin('bb2', 'C1'))).toBeNull();
    expect(checkWireConnection(index, lookup, pin('bb', 'A2'), pin('bb', 'A1'), { ignoreWireId: 'other' })?.code).toBe(
      'CONNECTION_OCCUPIED',
    );
  });

  it('rejects invalid seats', () => {
    expect(checkContact(index, lookup, pin('d1', 'A'), pin('bb', 'C20'))).toBeNull();
    expect(checkContact(index, lookup, pin('d1', 'A'), pin('bb', 'B10'))?.code).toBe('CONNECTION_OCCUPIED');
    expect(checkContact(index, lookup, pin('d1', 'A'), pin('d1', 'K'))?.code).toBe('CONNECTION_SAME_COMPONENT');
    expect(checkContact(index, lookup, pin('bb', 'A5'), pin('bb2', 'A5'))?.code).toBe('CONNECTION_INCOMPATIBLE');
    expect(checkContact(index, lookup, pin('r1', '1'), pin('bb', 'C30'))?.code).toBe('CONNECTION_OCCUPIED');
    expect(
      checkContact(index, lookup, pin('r1', '1'), pin('bb', 'C30'), { ignoreComponentIds: new Set(['r1']) }),
    ).toBeNull();
  });
});
