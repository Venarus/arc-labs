/**
 * Dependency-free transform helpers so that any engine (or a test) can turn local connection points
 * into world space. Matrices are column-major like Three.js; Euler order is intrinsic XYZ in degrees.
 */
import type { Transform3D, Vec3 } from './types.js';

export type Matrix4 = Float64Array;

export const IDENTITY_TRANSFORM: Transform3D = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
};

const DEG_TO_RAD = Math.PI / 180;

/** Compose translation * rotation(XYZ) * scale exactly like THREE.Matrix4.compose with Euler 'XYZ'. */
export function matrixFromTransform(transform: Transform3D): Matrix4 {
  const { position, rotation } = transform;
  const scale = transform.scale ?? { x: 1, y: 1, z: 1 };
  const a = Math.cos(rotation.x * DEG_TO_RAD);
  const b = Math.sin(rotation.x * DEG_TO_RAD);
  const c = Math.cos(rotation.y * DEG_TO_RAD);
  const d = Math.sin(rotation.y * DEG_TO_RAD);
  const e = Math.cos(rotation.z * DEG_TO_RAD);
  const f = Math.sin(rotation.z * DEG_TO_RAD);
  const m = new Float64Array(16);
  m[0] = c * e * scale.x;
  m[1] = (a * f + b * e * d) * scale.x;
  m[2] = (b * f - a * e * d) * scale.x;
  m[3] = 0;
  m[4] = -c * f * scale.y;
  m[5] = (a * e - b * f * d) * scale.y;
  m[6] = (b * e + a * f * d) * scale.y;
  m[7] = 0;
  m[8] = d * scale.z;
  m[9] = -b * c * scale.z;
  m[10] = a * c * scale.z;
  m[11] = 0;
  m[12] = position.x;
  m[13] = position.y;
  m[14] = position.z;
  m[15] = 1;
  return m;
}

export function multiplyMatrices(left: Matrix4, right: Matrix4): Matrix4 {
  const out = new Float64Array(16);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        sum += (left[k * 4 + row] as number) * (right[column * 4 + k] as number);
      }
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

export function transformPoint(matrix: Matrix4, point: Vec3): Vec3 {
  const [x, y, z] = point;
  return [
    (matrix[0] as number) * x + (matrix[4] as number) * y + (matrix[8] as number) * z + (matrix[12] as number),
    (matrix[1] as number) * x + (matrix[5] as number) * y + (matrix[9] as number) * z + (matrix[13] as number),
    (matrix[2] as number) * x + (matrix[6] as number) * y + (matrix[10] as number) * z + (matrix[14] as number),
  ];
}

/** Rotate (and scale) a direction, then normalise it. */
export function transformDirection(matrix: Matrix4, direction: Vec3): Vec3 {
  const [x, y, z] = direction;
  const out: Vec3 = [
    (matrix[0] as number) * x + (matrix[4] as number) * y + (matrix[8] as number) * z,
    (matrix[1] as number) * x + (matrix[5] as number) * y + (matrix[9] as number) * z,
    (matrix[2] as number) * x + (matrix[6] as number) * y + (matrix[10] as number) * z,
  ];
  const length = Math.hypot(out[0], out[1], out[2]) || 1;
  return [out[0] / length, out[1] / length, out[2] / length];
}

export function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Millimetres (project) to metres (glTF) and back; the only two unit conversions in the library. */
export const mmToMetres = (value: number): number => value / 1000;
export const metresToMm = (value: number): number => value * 1000;
