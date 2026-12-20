import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { rotationToCore, rotationToEngine, transformToCore, transformToEngine } from '../../src/integration/core/transforms';
import { ROTATION_ORDER } from '../../src/shared/contract';
import type { Vec3 } from '../../src/shared/contract';
import { composeTransform } from '../../src/shared/math';
import { CONVENTIONS } from '../../src/integration/core/contract/version';

/**
 * The shared contract stores rotations as Euler angles in the order X, Y, Z; the engine uses
 * Y, X, Z. Both must describe the same orientation of a component.
 */

function matrixOf(rotation: Vec3, order: 'XYZ' | 'YXZ'): Matrix4 {
  const euler = new Euler(
    MathUtils.degToRad(rotation.x),
    MathUtils.degToRad(rotation.y),
    MathUtils.degToRad(rotation.z),
    order,
  );
  return new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromEuler(euler));
}

function expectSameMatrix(actual: Matrix4, expected: Matrix4): void {
  for (let index = 0; index < 16; index += 1) {
    expect(actual.elements[index]).toBeCloseTo(expected.elements[index] as number, 7);
  }
}

const ROTATIONS: Vec3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 90, z: 0 },
  { x: 0, y: -135, z: 0 },
  { x: 90, y: 0, z: 0 },
  { x: 0, y: 0, z: 90 },
  { x: 30, y: 45, z: 60 },
  { x: -20, y: 170, z: 15 },
  { x: 12.5, y: -77.25, z: -143 },
  { x: 180, y: 30, z: 0 },
  { x: 89, y: 10, z: 20 },
];

describe('rotation order of the shared contract and of the engine', () => {
  it('uses the orders the two sides document', () => {
    expect(CONVENTIONS.rotationOrder).toBe('XYZ');
    expect(ROTATION_ORDER).toBe('YXZ');
  });

  it('passes a rotation about the vertical axis through untouched', () => {
    for (const y of [0, 90, 180, -90, 37.5, 270, -0.001]) {
      expect(rotationToEngine({ x: 0, y, z: 0 })).toEqual({ x: 0, y, z: 0 });
      expect(rotationToCore({ x: 0, y, z: 0 })).toEqual({ x: 0, y, z: 0 });
    }
  });

  it('describes the same orientation in both orders', () => {
    for (const rotation of ROTATIONS) {
      expectSameMatrix(matrixOf(rotationToEngine(rotation), 'YXZ'), matrixOf(rotation, 'XYZ'));
      expectSameMatrix(matrixOf(rotationToCore(rotation), 'XYZ'), matrixOf(rotation, 'YXZ'));
    }
  });

  it('returns to the same orientation after a round trip', () => {
    for (const rotation of ROTATIONS) {
      expectSameMatrix(matrixOf(rotationToCore(rotationToEngine(rotation)), 'XYZ'), matrixOf(rotation, 'XYZ'));
      expectSameMatrix(matrixOf(rotationToEngine(rotationToCore(rotation)), 'YXZ'), matrixOf(rotation, 'YXZ'));
    }
  });

  it('produces tidy numbers: no negative zero and no rounding noise', () => {
    const converted = rotationToEngine({ x: 90, y: 0, z: 0 });
    expect(Object.is(converted.y, -0)).toBe(false);
    expect(Object.is(converted.z, -0)).toBe(false);
    expect(converted.x).toBe(90);
    for (const value of Object.values(rotationToEngine({ x: 30, y: 45, z: 60 }))) {
      expect(Number.isFinite(value)).toBe(true);
      expect(Math.abs(value * 1e9 - Math.round(value * 1e9))).toBeLessThan(1e-3);
    }
  });
});

describe('transforms', () => {
  it('places a point of a component at the same spot of the bench in both forms', () => {
    const core = { position: { x: 12.7, y: 8.5, z: -40 }, rotation: { x: 30, y: 45, z: 60 }, scale: { x: 1, y: 2, z: 1 } };
    const expected = new Matrix4().compose(
      new Vector3(12.7, 8.5, -40),
      new Quaternion().setFromEuler(
        new Euler(MathUtils.degToRad(30), MathUtils.degToRad(45), MathUtils.degToRad(60), 'XYZ'),
      ),
      new Vector3(1, 2, 1),
    );
    expectSameMatrix(composeTransform(transformToEngine(core)), expected);
    const pin = new Vector3(5.08, 0, 1.27);
    const viaEngine = pin.clone().applyMatrix4(composeTransform(transformToEngine(core)));
    const viaContract = pin.clone().applyMatrix4(expected);
    expect(viaEngine.distanceTo(viaContract)).toBeLessThan(1e-9);
  });

  it('copies positions instead of sharing them', () => {
    const core = { position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 90, z: 0 } };
    const engine = transformToEngine(core);
    expect(engine).toEqual({ position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 90, z: 0 } });
    expect(engine.position).not.toBe(core.position);
    const back = transformToCore(engine);
    expect(back).toEqual(core);
    expect(back.position).not.toBe(engine.position);
  });

  it('leaves out a scale of one and keeps any other scale', () => {
    const base = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } };
    expect(transformToCore({ ...base, scale: { x: 1, y: 1, z: 1 } })).toEqual(base);
    expect(transformToCore({ ...base, scale: { x: 1, y: 1.5, z: 1 } }).scale).toEqual({ x: 1, y: 1.5, z: 1 });
    expect(transformToEngine({ ...base, scale: { x: 2, y: 2, z: 2 } }).scale).toEqual({ x: 2, y: 2, z: 2 });
  });
});
