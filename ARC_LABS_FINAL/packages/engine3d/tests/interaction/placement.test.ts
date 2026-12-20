import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../../src/components/ComponentRegistry';
import { InstancePoseStore } from '../../src/components/InstancePoseStore';
import { ProjectIndex } from '../../src/connectivity/ProjectIndex';
import { createEmptyProject } from '../../src/integration/projectDocument';
import { CollisionWorld } from '../../src/interaction/collision';
import { PlacementResolver } from '../../src/interaction/placementResolver';
import type { PlacementMember, PlacementRequest, PlacementResult } from '../../src/interaction/placementResolver';
import type { ComponentDefinition, ComponentInstance, Transform3D } from '../../src/shared/contract';
import { composeTransform, decomposeTransform } from '../../src/shared/math';
import { column830, DEF, rowZ, testDefinitions } from '../helpers/workspace';

const TRAY: ComponentDefinition = {
  id: 'fixture.tray',
  version: '1.0.0',
  name: 'Tepsi (test)',
  category: 'fixture',
  asset: { uri: 'fixture/tray.glb', format: 'glb', units: 'm' },
  dimensions: { x: 100, y: 10, z: 60 },
  bounds: { min: { x: -50, y: 0, z: -30 }, max: { x: 50, y: 10, z: 30 } },
  pins: [],
  placement: {
    mounting: 'free',
    supportSurfaces: [{ id: 'top', y: 10, min: { x: -50, z: -30 }, max: { x: 50, z: 30 } }],
  },
};

/**
 * A dual in-line IC the way a model library may deliver it: the two rows run front to back
 * (along Z), 7.62 mm apart, with pin 1 at the back left. On a breadboard, whose terminal strips
 * also run front to back, it only seats cleanly after a quarter turn.
 */
function dualInLine(id: string, pinsPerRow: number): ComponentDefinition {
  const pitch = 2.54;
  const half = ((pinsPerRow - 1) * pitch) / 2;
  const pins: ComponentDefinition['pins'] = [];
  const lead = (number: number, x: number, z: number): void => {
    pins.push({
      id: `p${number}`,
      name: `Pin ${number}`,
      label: String(number),
      contact: 'lead',
      electricalType: 'passive',
      position: { x, y: 0, z },
      direction: { x: 0, y: -1, z: 0 },
    });
  };
  // Counter-clockwise seen from above: down the left row, back up the right row.
  for (let index = 0; index < pinsPerRow; index += 1) lead(index + 1, -3.81, -half + index * pitch);
  for (let index = 0; index < pinsPerRow; index += 1) lead(pinsPerRow + index + 1, 3.81, half - index * pitch);
  return {
    id,
    version: '1.0.0',
    name: `DIP-${pinsPerRow * 2} (test)`,
    category: 'fixture',
    dimensions: { x: 8.9, y: 7.2, z: half * 2 + 2 },
    bounds: { min: { x: -4.45, y: -3.3, z: -half - 1 }, max: { x: 4.45, y: 3.9, z: half + 1 } },
    collision: [{ role: 'body', min: { x: -3.2, y: 0.5, z: -half - 1 }, max: { x: 3.2, y: 3.9, z: half + 1 } }],
    pins,
    placement: { mounting: 'through-hole', rotationStep: 90, restHeight: 3.3 },
  };
}

const DIP8 = dualInLine('fixture.dip8-rows-front-to-back', 4);
const DIP14 = dualInLine('fixture.dip14-rows-front-to-back', 7);

function createRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerAll(testDefinitions());
  registry.register(TRAY);
  registry.register(DIP8);
  registry.register(DIP14);
  const led = testDefinitions().find((definition) => definition.id === DEF.ledRed) as ComponentDefinition;
  registry.register({ ...led, id: 'fixture.led-requires-host', placement: { ...led.placement, requiresHost: true } });
  return registry;
}

const registry = createRegistry();

function at(x: number, y: number, z: number, rotationY = 0): Transform3D {
  return { position: { x, y, z }, rotation: { x: 0, y: rotationY, z: 0 } };
}

function instance(id: string, definitionId: string, transform: Transform3D, extra: Partial<ComponentInstance> = {}): ComponentInstance {
  return { id, definitionId, name: id.toUpperCase(), transform, ...extra };
}

function harness(components: ComponentInstance[]): { poses: InstancePoseStore; resolver: PlacementResolver } {
  const poses = new InstancePoseStore();
  for (const component of components) {
    poses.set(component.id, registry.require(component.definitionId), component.transform);
  }
  const index = new ProjectIndex({ ...createEmptyProject({ id: 'prj', name: 'placement' }), components });
  const resolver = new PlacementResolver(poses, new CollisionWorld(poses), () => index);
  return { poses, resolver };
}

function newMember(id: string, definitionId: string, rotationY = 0): PlacementMember {
  return {
    id,
    definition: registry.require(definitionId),
    startMatrix: new Matrix4().makeRotationY((rotationY * Math.PI) / 180),
    isRoot: true,
  };
}

function request(member: PlacementMember, x: number, z: number, overrides: Partial<PlacementRequest> = {}): PlacementRequest {
  return {
    members: [member],
    primaryId: member.id,
    desired: new Matrix4().makeTranslation(x, 0, z),
    snapPins: true,
    alignToHost: true,
    gridStep: null,
    settle: true,
    ...overrides,
  };
}

function seats(result: PlacementResult): string[] {
  return result.contacts.map((contact) => `${contact.pin.pinId}>${contact.target.componentId}.${contact.target.pinId}`);
}

function poseOf(result: PlacementResult, id: string): Transform3D {
  return decomposeTransform(result.matrices.get(id) as Matrix4);
}

const BOARD = instance('bb', DEF.breadboard830, at(0, 0, 0));

describe('pin snapping', () => {
  it('seats all pins of a component in the nearest compatible holes', () => {
    const { resolver } = harness([BOARD]);
    const result = resolver.resolve(request(newMember('new', DEF.resistor), column830(12) + 0.9, rowZ('A') - 0.7));
    expect(result.valid).toBe(true);
    expect(result.snap).toBe('pins');
    expect(seats(result)).toEqual(['1>bb.A10', '2>bb.A14']);
    const pose = poseOf(result, 'new');
    expect(pose.position.x).toBeCloseTo(column830(12), 4);
    expect(pose.position.y).toBeCloseTo(8.5, 4);
    expect(pose.position.z).toBeCloseTo(rowZ('A'), 4);
  });

  it('follows a breadboard that was moved and rotated', () => {
    const boardTransform = at(120, 0, -40, 37);
    const { resolver } = harness([instance('bb', DEF.breadboard830, boardTransform)]);
    const boardMatrix = composeTransform(boardTransform);
    const target = new Vector3(column830(22), 8.5, rowZ('C')).applyMatrix4(boardMatrix);

    // The resistor arrives with a different heading and slightly off the holes.
    const result = resolver.resolve(request(newMember('new', DEF.resistor, 20), target.x + 0.8, target.z - 0.6));
    expect(result.valid).toBe(true);
    expect(seats(result)).toEqual(['1>bb.C20', '2>bb.C24']);
    const pose = poseOf(result, 'new');
    expect(pose.rotation.y).toBeCloseTo(37, 3);
    expect(pose.position.x).toBeCloseTo(target.x, 3);
    expect(pose.position.y).toBeCloseTo(8.5, 3);
    expect(pose.position.z).toBeCloseTo(target.z, 3);
  });

  it('keeps a quarter-turn orientation requested by the user', () => {
    const { resolver } = harness([BOARD]);
    const result = resolver.resolve(request(newMember('new', DEF.resistor, 90), column830(30), rowZ('C')));
    expect(result.valid).toBe(true);
    expect(seats(result)).toEqual(['1>bb.A30', '2>bb.E30']);
    expect(poseOf(result, 'new').rotation.y).toBeCloseTo(90, 3);
  });

  it('skips occupied holes and colliding seats', () => {
    const resistor = instance('r1', DEF.resistor, at(column830(12), 8.5, rowZ('A')), {
      contacts: [
        { pinId: '1', target: { componentId: 'bb', pinId: 'A10' } },
        { pinId: '2', target: { componentId: 'bb', pinId: 'A14' } },
      ],
    });
    const { resolver } = harness([BOARD, resistor]);
    const result = resolver.resolve(request(newMember('new', DEF.resistor), column830(12), rowZ('A')));
    expect(result.valid).toBe(true);
    const holes = result.contacts.map((contact) => contact.target.pinId);
    expect(holes).not.toContain('A10');
    expect(holes).not.toContain('A14');
    // The nearest free, collision-free seat is one row further in.
    expect(seats(result)).toEqual(['1>bb.B10', '2>bb.B14']);
  });

  it('never seats a component partially', () => {
    const { resolver } = harness([BOARD]);
    // One column from the end: the seat shifts so that both leads find a hole.
    const shifted = resolver.resolve(request(newMember('new', DEF.resistor), column830(62), rowZ('A')));
    expect(seats(shifted)).toEqual(['1>bb.A59', '2>bb.A63']);
    // Too far out: no seat exists, and hanging one lead over the board is a collision.
    const outside = resolver.resolve(request(newMember('new', DEF.resistor), column830(65), rowZ('A')));
    expect(outside.contacts).toEqual([]);
    expect(outside.valid).toBe(false);
    expect(outside.problem?.code).toBe('PLACEMENT_COLLISION');
  });

  it('plugs leads into header sockets of other components', () => {
    const { resolver } = harness([instance('u1', DEF.arduino, at(0, 0, 0))]);
    // Digital header: D7 at x = 11.43 mm, D3 at x = 21.59 mm, both at z = -24.13 mm.
    const result = resolver.resolve(request(newMember('new', DEF.resistor), 16.51, -24.13));
    expect(result.valid).toBe(true);
    expect(seats(result)).toEqual(['1>u1.D7', '2>u1.D3']);
    expect(poseOf(result, 'new').position.y).toBeCloseTo(11.9, 4);
  });

  it('can be switched off', () => {
    const { resolver } = harness([BOARD]);
    const free = resolver.resolve(request(newMember('new', DEF.resistor), 0, 80, { snapPins: false }));
    expect(free.contacts).toEqual([]);
    expect(free.snap).toBe('none');
    expect(free.valid).toBe(true);
  });

  it('accepts exact seats only when a small seat radius is requested', () => {
    const { resolver } = harness([BOARD]);
    const exact = resolver.resolve(
      request(newMember('new', DEF.ledRed), (column830(40) + column830(41)) / 2, rowZ('H'), { seatRadius: 0.4, alignToHost: false }),
    );
    expect(seats(exact)).toEqual(['A>bb.H40', 'K>bb.H41']);
    const off = resolver.resolve(
      request(newMember('new', DEF.ledRed), (column830(40) + column830(41)) / 2 + 1, rowZ('H'), { seatRadius: 0.4, alignToHost: false }),
    );
    expect(off.contacts).toEqual([]);
  });
});

describe('quarter turns of a component whose heading the user has not chosen', () => {
  /** Terminal strips the pins of a seat end up in ("bb.A30" and "bb.E30" are the same strip). */
  function strips(result: PlacementResult): string[] {
    const board = registry.require(DEF.breadboard830);
    return result.contacts.map((contact) => board.pinById.get(contact.target.pinId)?.groupId ?? contact.target.pinId);
  }

  it('turns an IC whose rows run along the terminal strips so that it straddles the channel', () => {
    const { resolver } = harness([BOARD]);
    // Without the option the heading of the model is kept: fourteen pins cannot sit along a strip of five.
    const kept = resolver.resolve(request(newMember('new', DIP14.id), column830(30), 0));
    expect(kept.contacts).toEqual([]);
    expect(kept.quarterTurns).toBe(0);

    const result = resolver.resolve(request(newMember('new', DIP14.id), column830(30), 0, { quarterTurns: true }));
    expect(result.valid).toBe(true);
    expect(result.snap).toBe('pins');
    expect(result.quarterTurns).toBe(1);
    expect(result.contacts).toHaveLength(14);
    expect(poseOf(result, 'new').rotation.y).toBeCloseTo(90, 3);
    // Every pin has a strip of its own, and the two rows sit on the two sides of the channel.
    expect(new Set(strips(result)).size).toBe(14);
    expect(resolver.joinedPins(result.contacts, [newMember('new', DIP14.id)])).toBe(0);
    const rows = new Set(result.contacts.map((contact) => contact.target.pinId[0]));
    expect([...rows].sort()).toEqual(['E', 'F']);
    // Pin 1 at the front left, as on every drawing of the package seen from above.
    const pinOne = result.contacts.find((contact) => contact.pin.pinId === 'p1')?.target.pinId as string;
    const pinSeven = result.contacts.find((contact) => contact.pin.pinId === 'p7')?.target.pinId as string;
    expect(pinOne[0]).toBe('E');
    expect(Number(pinSeven.slice(1)) - Number(pinOne.slice(1))).toBe(6);
  });

  it('prefers the turned seat over one that joins the pins of a row in one strip', () => {
    const { resolver } = harness([BOARD]);
    // Eight pins do fit along two strips - with all four pins of each row shorted together.
    const kept = resolver.resolve(request(newMember('new', DIP8.id), column830(20) + 1.27, rowZ('C')));
    expect(kept.contacts).toHaveLength(8);
    expect(resolver.joinedPins(kept.contacts, [newMember('new', DIP8.id)])).toBe(6);

    const result = resolver.resolve(request(newMember('new', DIP8.id), column830(20) + 1.27, 0, { quarterTurns: true }));
    expect(result.valid).toBe(true);
    expect(result.quarterTurns).toBe(1);
    expect(new Set(strips(result)).size).toBe(8);
  });

  it('leaves a component that already seats cleanly at the heading it has', () => {
    const { resolver } = harness([BOARD]);
    const plain = resolver.resolve(request(newMember('new', DEF.resistor), column830(12) + 0.9, rowZ('A') - 0.7));
    const result = resolver.resolve(request(newMember('new', DEF.resistor), column830(12) + 0.9, rowZ('A') - 0.7, { quarterTurns: true }));
    expect(result.quarterTurns).toBe(0);
    expect(seats(result)).toEqual(seats(plain));
    expect(poseOf(result, 'new').rotation.y).toBeCloseTo(0, 6);
  });

  it('turns a two-lead part that would sit with both leads in one strip', () => {
    const { resolver } = harness([BOARD]);
    const along = newMember('new', DEF.resistor, 90);
    expect(resolver.joinedPins(resolver.resolve(request(along, column830(30), rowZ('C'))).contacts, [along])).toBe(1);
    const result = resolver.resolve(request(newMember('new', DEF.resistor, 90), column830(30), rowZ('C'), { quarterTurns: true }));
    expect(result.valid).toBe(true);
    expect(result.quarterTurns).not.toBe(0);
    expect(new Set(strips(result)).size).toBe(2);
  });

  it('is not applied to a component the user moves', () => {
    const { resolver } = harness([BOARD]);
    // A request without the option - every move and rotation of an existing component - keeps the heading.
    const result = resolver.resolve(request(newMember('new', DEF.resistor, 90), column830(30), rowZ('C')));
    expect(seats(result)).toEqual(['1>bb.A30', '2>bb.E30']);
    expect(result.quarterTurns).toBe(0);
  });
});

describe('free placement', () => {
  it('snaps to the grid and rests components on the bench', () => {
    const { resolver } = harness([BOARD]);
    const result = resolver.resolve(request(newMember('new', DEF.ledRed), 10.3, 87.1, { gridStep: 2.54 }));
    expect(result.valid).toBe(true);
    expect(result.snap).toBe('grid');
    const pose = poseOf(result, 'new');
    expect(pose.position.x).toBeCloseTo(10.16, 6);
    expect(pose.position.z).toBeCloseTo(86.36, 6);
    // Standing on its leads: the lead tips are 6 mm below the component origin.
    expect(pose.position.y).toBeCloseTo(6, 6);
  });

  it('rests components on support surfaces declared by other components', () => {
    const { resolver } = harness([instance('tray', TRAY.id, at(200, 0, 0, 30))]);
    const onTray = resolver.resolve(request(newMember('new', DEF.capacitor), 205, 4));
    expect(onTray.valid).toBe(true);
    expect(poseOf(onTray, 'new').position.y).toBeCloseTo(16, 4);
    const beside = resolver.resolve(request(newMember('new', DEF.capacitor), 300, 4));
    expect(poseOf(beside, 'new').position.y).toBeCloseTo(6, 4);
    expect(resolver.surfaceHeightBelow(205, 4, new Set())).toBeCloseTo(10, 6);
    expect(resolver.surfaceHeightBelow(205, 4, new Set(['tray']))).toBe(0);
  });

  it('enforces components that must be plugged into a host', () => {
    const { resolver } = harness([BOARD]);
    const loose = resolver.resolve(request(newMember('new', 'fixture.led-requires-host'), 0, 90));
    expect(loose.valid).toBe(false);
    expect(loose.problem?.code).toBe('PLACEMENT_REQUIRES_HOST');
    const seated = resolver.resolve(request(newMember('new', 'fixture.led-requires-host'), (column830(5) + column830(6)) / 2, rowZ('C')));
    expect(seated.valid).toBe(true);
    expect(seats(seated)).toEqual(['A>bb.C5', 'K>bb.C6']);
  });

  it('reports blocking collisions with the component that is in the way', () => {
    const { resolver } = harness([BOARD, instance('u1', DEF.arduino, at(0, 0, -90))]);
    const result = resolver.resolve(request(newMember('new', DEF.capacitor), 10, -90, { snapPins: false }));
    expect(result.valid).toBe(false);
    expect(result.problem).toMatchObject({ code: 'PLACEMENT_COLLISION', params: { componentId: 'new', otherId: 'u1' } });
    expect(result.hit?.depth).toBeGreaterThan(0.12);
  });
});

describe('rigid groups', () => {
  it('moves a host together with the components seated in it', () => {
    const resistor = instance('r1', DEF.resistor, at(column830(12), 8.5, rowZ('A')), {
      contacts: [
        { pinId: '1', target: { componentId: 'bb', pinId: 'A10' } },
        { pinId: '2', target: { componentId: 'bb', pinId: 'A14' } },
      ],
    });
    const { poses, resolver } = harness([BOARD, resistor]);
    const members: PlacementMember[] = [
      { id: 'bb', definition: registry.require(DEF.breadboard830), startMatrix: (poses.get('bb')?.base as Matrix4).clone(), isRoot: true },
      { id: 'r1', definition: registry.require(DEF.resistor), startMatrix: (poses.get('r1')?.base as Matrix4).clone(), isRoot: false },
    ];
    const result = resolver.resolve({
      members,
      primaryId: 'bb',
      desired: new Matrix4().makeTranslation(33.3, 0, -12.2),
      snapPins: true,
      alignToHost: true,
      gridStep: 2.54,
      settle: true,
    });
    expect(result.valid).toBe(true);
    // The seated resistor is not re-seated; it simply follows.
    expect(result.contacts).toEqual([]);
    const board = poseOf(result, 'bb');
    const follower = poseOf(result, 'r1');
    expect(board.position.x).toBeCloseTo(33.02, 6);
    expect(board.position.z).toBeCloseTo(-12.7, 6);
    expect(board.position.y).toBeCloseTo(0, 6);
    expect(follower.position.x - board.position.x).toBeCloseTo(column830(12), 6);
    expect(follower.position.y).toBeCloseTo(8.5, 6);
  });
});
