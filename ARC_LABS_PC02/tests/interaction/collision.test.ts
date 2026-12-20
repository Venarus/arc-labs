import { Box3, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { InstancePoseStore } from '../../src/components/InstancePoseStore';
import type { ResolvedCollisionBox } from '../../src/components/resolvedDefinition';
import {
  CollisionWorld,
  CONTACT_TOLERANCE_MM,
  matePairKey,
  orientedBoxFrom,
  orientedBoxPenetration,
} from '../../src/interaction/collision';
import type { Transform3D } from '../../src/shared/contract';
import { composeTransform } from '../../src/shared/math';
import { column830, createTestRegistry, DEF, rowZ } from '../helpers/workspace';

const registry = createTestRegistry();

function box(min: [number, number, number], max: [number, number, number], role: 'body' | 'pin' = 'body'): ResolvedCollisionBox {
  const bounds = new Box3(new Vector3(...min), new Vector3(...max));
  return { role, box: bounds, center: bounds.getCenter(new Vector3()), halfSize: bounds.getSize(new Vector3()).multiplyScalar(0.5) };
}

function at(x: number, y: number, z: number, rotationY = 0): Transform3D {
  return { position: { x, y, z }, rotation: { x: 0, y: rotationY, z: 0 } };
}

describe('oriented box overlap', () => {
  const unit = box([-1, -1, -1], [1, 1, 1]);

  it('measures separation and penetration of axis aligned boxes', () => {
    const a = orientedBoxFrom(new Matrix4(), unit);
    expect(orientedBoxPenetration(a, orientedBoxFrom(new Matrix4().makeTranslation(3, 0, 0), unit))).toBeCloseTo(-1, 9);
    expect(orientedBoxPenetration(a, orientedBoxFrom(new Matrix4().makeTranslation(2, 0, 0), unit))).toBeCloseTo(0, 9);
    expect(orientedBoxPenetration(a, orientedBoxFrom(new Matrix4().makeTranslation(1.5, 0, 0), unit))).toBeCloseTo(0.5, 9);
    expect(orientedBoxPenetration(a, orientedBoxFrom(new Matrix4().makeTranslation(0.5, 0.25, 0), unit))).toBeCloseTo(1.5, 9);
  });

  it('handles rotated boxes', () => {
    const a = orientedBoxFrom(new Matrix4(), unit);
    const rotated = new Matrix4().makeRotationY(Math.PI / 4);
    // A cube turned by 45 degrees reaches sqrt(2) along X.
    const touching = rotated.clone().setPosition(1 + Math.SQRT2, 0, 0);
    expect(orientedBoxPenetration(a, orientedBoxFrom(touching, unit))).toBeCloseTo(0, 6);
    const apart = rotated.clone().setPosition(1 + Math.SQRT2 + 0.3, 0, 0);
    expect(orientedBoxPenetration(a, orientedBoxFrom(apart, unit))).toBeLessThan(0);
    const overlapping = rotated.clone().setPosition(2, 0, 0);
    expect(orientedBoxPenetration(a, orientedBoxFrom(overlapping, unit))).toBeGreaterThan(0.3);
    // Boxes that only overlap in their axis aligned bounds are separated by an edge axis.
    const corner = rotated.clone().setPosition(2.25, 0, 2.25);
    expect(orientedBoxPenetration(a, orientedBoxFrom(corner, unit))).toBeLessThan(0);
  });

  it('takes scale from the instance matrix', () => {
    const a = orientedBoxFrom(new Matrix4(), unit);
    const scaled = new Matrix4().makeScale(2, 1, 1).setPosition(3.5, 0, 0);
    expect(orientedBoxPenetration(a, orientedBoxFrom(scaled, unit))).toBeCloseTo(-0.5, 9);
  });
});

describe('collision world', () => {
  function world(): { poses: InstancePoseStore; collision: CollisionWorld } {
    const poses = new InstancePoseStore();
    poses.set('bb', registry.require(DEF.breadboard830), at(0, 0, 0));
    poses.set('r1', registry.require(DEF.resistor), at(column830(12), 8.5, rowZ('A')));
    return { poses, collision: new CollisionWorld(poses) };
  }

  it('blocks bodies that interpenetrate', () => {
    const { collision } = world();
    const led = registry.require(DEF.ledRed);
    // Hovering inside the board body.
    const inside = collision.findBlocking({ moving: [{ id: 'd1', definition: led, matrix: composeTransform(at(0, 2, 0)) }] });
    expect(inside?.otherId).toBe('bb');
    expect(inside?.depth).toBeGreaterThan(CONTACT_TOLERANCE_MM);
    // Next to the board on the bench.
    expect(collision.findBlocking({ moving: [{ id: 'd1', definition: led, matrix: composeTransform(at(0, 6, 60)) }] })).toBeNull();
    // On top of the seated resistor.
    const onResistor = collision.findBlocking({
      moving: [{ id: 'd1', definition: led, matrix: composeTransform(at(column830(12), 8.5, rowZ('A'))) }],
      mates: new Set([matePairKey('d1', 'bb')]),
    });
    expect(onResistor?.otherId).toBe('r1');
  });

  it('treats pins entering their host as intentional contact', () => {
    const { collision } = world();
    const led = registry.require(DEF.ledRed);
    const seatedMatrix = composeTransform(at((column830(30) + column830(31)) / 2, 8.5, rowZ('D')));
    // Without a mate relation the leads would be inside the board: blocked.
    expect(collision.findBlocking({ moving: [{ id: 'd1', definition: led, matrix: seatedMatrix }] })?.otherId).toBe('bb');
    // Declared as being plugged into the board: allowed.
    expect(
      collision.findBlocking({
        moving: [{ id: 'd1', definition: led, matrix: seatedMatrix }],
        mates: new Set([matePairKey('d1', 'bb')]),
      }),
    ).toBeNull();
    // The mate relation only exempts the pins. A body sunk into the board is still blocked.
    const sunk = composeTransform(at((column830(30) + column830(31)) / 2, 6, rowZ('D')));
    expect(
      collision.findBlocking({
        moving: [{ id: 'd1', definition: led, matrix: sunk }],
        mates: new Set([matePairKey('d1', 'bb')]),
      })?.otherId,
    ).toBe('bb');
  });

  it('allows surfaces that merely touch', () => {
    const { collision } = world();
    const button = registry.require(DEF.button);
    // The button body sits exactly on the board surface.
    const seated = composeTransform(at(column830(41), 8.5, 0));
    expect(
      collision.findBlocking({
        moving: [{ id: 'sw1', definition: button, matrix: seated }],
        mates: new Set([matePairKey('sw1', 'bb')]),
      }),
    ).toBeNull();
    // Two boards side by side with touching long edges.
    const board = registry.require(DEF.breadboard830);
    expect(collision.findBlocking({ moving: [{ id: 'bb2', definition: board, matrix: composeTransform(at(0, 0, 54.6)) }] })).toBeNull();
    expect(collision.findBlocking({ moving: [{ id: 'bb2', definition: board, matrix: composeTransform(at(0, 0, 54)) }] })?.otherId).toBe('bb');
  });

  it('ignores members of the moving group and follows pose overrides', () => {
    const { poses, collision } = world();
    const board = registry.require(DEF.breadboard830);
    const resistor = registry.require(DEF.resistor);
    // Board and seated resistor move together: no collision between them.
    const shift = new Matrix4().makeTranslation(40, 0, 0);
    expect(
      collision.findBlocking({
        moving: [
          { id: 'bb', definition: board, matrix: shift.clone().multiply(composeTransform(at(0, 0, 0))) },
          { id: 'r1', definition: resistor, matrix: shift.clone().multiply(composeTransform(at(column830(12), 8.5, rowZ('A')))) },
        ],
      }),
    ).toBeNull();

    // A preview override of another instance is what collisions are tested against.
    const led = registry.require(DEF.ledRed);
    const ledMatrix = composeTransform(at(200, 6, 0));
    expect(collision.findBlocking({ moving: [{ id: 'd1', definition: led, matrix: ledMatrix }] })).toBeNull();
    poses.setOverride('bb', new Matrix4().makeTranslation(200, 0, 0));
    expect(collision.findBlocking({ moving: [{ id: 'd1', definition: led, matrix: ledMatrix }] })?.otherId).toBe('bb');
    poses.clearOverride('bb');
    expect(collision.findBlocking({ moving: [{ id: 'd1', definition: led, matrix: ledMatrix }] })).toBeNull();
  });
});
