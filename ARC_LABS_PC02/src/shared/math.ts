import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { ROTATION_ORDER } from './contract';
import type { Box3D, Transform3D, Vec3 } from './contract';

/** Serialized lengths are rounded to 0.1 micrometre to keep project files stable. */
const LENGTH_PRECISION = 1e4;
/** Serialized angles are rounded to 0.0001 degree. */
const ANGLE_PRECISION = 1e4;

const scratchPosition = new Vector3();
const scratchQuaternion = new Quaternion();
const scratchScale = new Vector3();
const scratchEuler = new Euler();

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function cloneVec3(value: Vec3): Vec3 {
  return { x: value.x, y: value.y, z: value.z };
}

export function roundLength(value: number): number {
  const rounded = Math.round(value * LENGTH_PRECISION) / LENGTH_PRECISION;
  return rounded === 0 ? 0 : rounded;
}

export function roundAngle(value: number): number {
  const rounded = Math.round(value * ANGLE_PRECISION) / ANGLE_PRECISION;
  return rounded === 0 ? 0 : rounded;
}

export function toVector3(value: Vec3, target: Vector3 = new Vector3()): Vector3 {
  return target.set(value.x, value.y, value.z);
}

export function fromVector3(value: Vector3): Vec3 {
  return { x: roundLength(value.x), y: roundLength(value.y), z: roundLength(value.z) };
}

export function vec3Equals(a: Vec3, b: Vec3, epsilon = 1e-6): boolean {
  return (
    Math.abs(a.x - b.x) <= epsilon && Math.abs(a.y - b.y) <= epsilon && Math.abs(a.z - b.z) <= epsilon
  );
}

export function isFiniteVec3(value: unknown): value is Vec3 {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.x === 'number' &&
    typeof candidate.y === 'number' &&
    typeof candidate.z === 'number' &&
    Number.isFinite(candidate.x) &&
    Number.isFinite(candidate.y) &&
    Number.isFinite(candidate.z)
  );
}

/** Maps any angle in degrees to the range (-180, 180]. */
export function normalizeAngleDeg(angle: number): number {
  let result = angle % 360;
  if (result > 180) {
    result -= 360;
  } else if (result <= -180) {
    result += 360;
  }
  return result === 0 ? 0 : result;
}

export function snapToStep(value: number, step: number): number {
  if (!(step > 0)) {
    return value;
  }
  return Math.round(value / step) * step;
}

export function identityTransform(): Transform3D {
  return { position: vec3(), rotation: vec3() };
}

export function cloneTransform(transform: Transform3D): Transform3D {
  const copy: Transform3D = {
    position: cloneVec3(transform.position),
    rotation: cloneVec3(transform.rotation),
  };
  if (transform.scale) {
    copy.scale = cloneVec3(transform.scale);
  }
  return copy;
}

export function transformsEqual(a: Transform3D, b: Transform3D, epsilon = 1e-6): boolean {
  if (a === b) {
    return true;
  }
  const scaleA = a.scale ?? { x: 1, y: 1, z: 1 };
  const scaleB = b.scale ?? { x: 1, y: 1, z: 1 };
  return (
    vec3Equals(a.position, b.position, epsilon) &&
    vec3Equals(a.rotation, b.rotation, epsilon) &&
    vec3Equals(scaleA, scaleB, epsilon)
  );
}

/** Builds the world matrix (millimetres) of a serialized transform. */
export function composeTransform(transform: Transform3D, target: Matrix4 = new Matrix4()): Matrix4 {
  scratchEuler.set(
    MathUtils.degToRad(transform.rotation.x),
    MathUtils.degToRad(transform.rotation.y),
    MathUtils.degToRad(transform.rotation.z),
    ROTATION_ORDER,
  );
  scratchQuaternion.setFromEuler(scratchEuler);
  scratchPosition.set(transform.position.x, transform.position.y, transform.position.z);
  const scale = transform.scale;
  scratchScale.set(scale?.x ?? 1, scale?.y ?? 1, scale?.z ?? 1);
  return target.compose(scratchPosition, scratchQuaternion, scratchScale);
}

/** Converts a matrix back to a serialized transform (millimetres, degrees). */
export function decomposeTransform(matrix: Matrix4): Transform3D {
  const position = new Vector3();
  const quaternion = new Quaternion();
  const scale = new Vector3();
  matrix.decompose(position, quaternion, scale);
  const euler = new Euler().setFromQuaternion(quaternion, ROTATION_ORDER);
  const transform: Transform3D = {
    position: fromVector3(position),
    rotation: {
      x: roundAngle(normalizeAngleDeg(MathUtils.radToDeg(euler.x))),
      y: roundAngle(normalizeAngleDeg(MathUtils.radToDeg(euler.y))),
      z: roundAngle(normalizeAngleDeg(MathUtils.radToDeg(euler.z))),
    },
  };
  const isUnitScale =
    Math.abs(scale.x - 1) < 1e-9 && Math.abs(scale.y - 1) < 1e-9 && Math.abs(scale.z - 1) < 1e-9;
  if (!isUnitScale) {
    transform.scale = { x: scale.x, y: scale.y, z: scale.z };
  }
  return transform;
}

export function transformPoint(matrix: Matrix4, point: Vec3, target: Vector3 = new Vector3()): Vector3 {
  return target.set(point.x, point.y, point.z).applyMatrix4(matrix);
}

/** Transforms a direction (ignores translation) and normalizes the result. */
export function transformDirection(
  matrix: Matrix4,
  direction: Vec3,
  target: Vector3 = new Vector3(),
): Vector3 {
  return target.set(direction.x, direction.y, direction.z).transformDirection(matrix);
}

export function boxSize(box: Box3D): Vec3 {
  return {
    x: box.max.x - box.min.x,
    y: box.max.y - box.min.y,
    z: box.max.z - box.min.z,
  };
}

export function boxCenter(box: Box3D): Vec3 {
  return {
    x: (box.max.x + box.min.x) / 2,
    y: (box.max.y + box.min.y) / 2,
    z: (box.max.z + box.min.z) / 2,
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
