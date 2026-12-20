/**
 * Document-level polygon helpers (millimetre Vec2 arrays) built on the
 * integer-nanometre kernel in ./shapes.
 */
import { mmToNm, nmToMm, quantizeMm } from '../shared/units';
import type { Vec2 } from '../shared/types';
import { polygonSelfIntersects, polygonSignedArea, type BBox } from './shapes';

export function toFlatNm(points: readonly Vec2[]): number[] {
  const flat: number[] = [];
  for (const point of points) {
    flat.push(mmToNm(point.x), mmToNm(point.y));
  }
  return flat;
}

export function fromFlatNm(flat: readonly number[]): Vec2[] {
  const points: Vec2[] = [];
  for (let index = 0; index + 1 < flat.length; index += 2) {
    points.push({ x: nmToMm(flat[index] as number), y: nmToMm(flat[index + 1] as number) });
  }
  return points;
}

export function boundsOfPoints(points: readonly Vec2[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, minY, maxX, maxY };
}

/** Area in square millimetres (always positive). */
export function polygonAreaMm2(points: readonly Vec2[]): number {
  return Math.abs(polygonSignedArea(toFlatNm(points))) / 1e12;
}

export function rectangleOutline(x: number, y: number, width: number, height: number): Vec2[] {
  const x2 = quantizeMm(x + width);
  const y2 = quantizeMm(y + height);
  return [
    { x: quantizeMm(x), y: quantizeMm(y) },
    { x: x2, y: quantizeMm(y) },
    { x: x2, y: y2 },
    { x: quantizeMm(x), y: y2 },
  ];
}

/** Removes consecutive duplicate vertices (including last == first). */
export function dedupePolygon(points: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (!last || mmToNm(last.x) !== mmToNm(point.x) || mmToNm(last.y) !== mmToNm(point.y)) {
      out.push({ x: quantizeMm(point.x), y: quantizeMm(point.y) });
    }
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (out.length > 1 && first && last && mmToNm(first.x) === mmToNm(last.x) && mmToNm(first.y) === mmToNm(last.y)) {
    out.pop();
  }
  return out;
}

export type OutlineProblem = 'too_few_points' | 'zero_area' | 'self_intersecting';

/** Structural validity of a closed polygon (board outline, cutout, zone). */
export function outlineProblems(points: readonly Vec2[]): OutlineProblem[] {
  const cleaned = dedupePolygon(points);
  if (cleaned.length < 3) {
    return ['too_few_points'];
  }
  const flat = toFlatNm(cleaned);
  const problems: OutlineProblem[] = [];
  if (polygonSignedArea(flat) === 0) {
    problems.push('zero_area');
  }
  if (polygonSelfIntersects(flat)) {
    problems.push('self_intersecting');
  }
  return problems;
}

/** Translate a polygon, keeping the 1 nm quantisation. */
export function translatePolygon(points: readonly Vec2[], dx: number, dy: number): Vec2[] {
  return points.map((point) => ({ x: quantizeMm(point.x + dx), y: quantizeMm(point.y + dy) }));
}

export function distanceMm(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
