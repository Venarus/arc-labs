import { Euler, MathUtils, Quaternion } from 'three';
import type { Transform3D, Vec3 } from '../../shared/contract';
import type { CoreTransform3D } from './hostTypes';

/**
 * Rotation conventions.
 *
 * The shared contract stores rotations as intrinsic Euler angles in the order X, Y, Z
 * (`CONVENTIONS.rotationOrder` of the core). The engine works with the order Y, X, Z, in which
 * the Y angle is always the heading around the vertical axis - the angle that rotating a
 * component on the bench changes. Both describe the same orientations; the conversion goes
 * through a quaternion and is exact up to floating point rounding.
 *
 * A rotation about the vertical axis only (x = z = 0) has the same three numbers in both
 * orders and is passed through untouched, so the usual case costs nothing and loses nothing.
 */
const CORE_ORDER = 'XYZ';
const ENGINE_ORDER = 'YXZ';

const scratchEuler = new Euler();
const scratchQuaternion = new Quaternion();

/** Angles are written with nine decimals: far below anything visible, and free of noise such as -0. */
function tidy(degrees: number): number {
  const rounded = Math.round(degrees * 1e9) / 1e9;
  return rounded === 0 ? 0 : rounded;
}

function convert(rotation: Vec3, from: 'XYZ' | 'YXZ', to: 'XYZ' | 'YXZ'): Vec3 {
  if (rotation.x === 0 && rotation.z === 0) {
    return { x: 0, y: rotation.y, z: 0 };
  }
  scratchEuler.set(
    MathUtils.degToRad(rotation.x),
    MathUtils.degToRad(rotation.y),
    MathUtils.degToRad(rotation.z),
    from,
  );
  scratchQuaternion.setFromEuler(scratchEuler);
  scratchEuler.setFromQuaternion(scratchQuaternion, to);
  return {
    x: tidy(MathUtils.radToDeg(scratchEuler.x)),
    y: tidy(MathUtils.radToDeg(scratchEuler.y)),
    z: tidy(MathUtils.radToDeg(scratchEuler.z)),
  };
}

/** Euler angles of the shared contract (degrees, order XYZ) -> angles of the engine (order YXZ). */
export function rotationToEngine(rotation: Vec3): Vec3 {
  return convert(rotation, CORE_ORDER, ENGINE_ORDER);
}

/** Euler angles of the engine (degrees, order YXZ) -> angles of the shared contract (order XYZ). */
export function rotationToCore(rotation: Vec3): Vec3 {
  return convert(rotation, ENGINE_ORDER, CORE_ORDER);
}

const cloneVec3 = (value: Vec3): Vec3 => ({ x: value.x, y: value.y, z: value.z });

export function transformToEngine(transform: CoreTransform3D): Transform3D {
  const result: Transform3D = {
    position: cloneVec3(transform.position),
    rotation: rotationToEngine(transform.rotation),
  };
  if (transform.scale) {
    result.scale = cloneVec3(transform.scale);
  }
  return result;
}

export function transformToCore(transform: Transform3D): CoreTransform3D {
  const result: CoreTransform3D = {
    position: cloneVec3(transform.position),
    rotation: rotationToCore(transform.rotation),
  };
  if (transform.scale && (transform.scale.x !== 1 || transform.scale.y !== 1 || transform.scale.z !== 1)) {
    result.scale = cloneVec3(transform.scale);
  }
  return result;
}
