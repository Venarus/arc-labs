/**
 * Exact 2D shape kernel used by DRC, routing, zones, hit testing and export.
 *
 * All coordinates are INTEGER NANOMETRES stored in JS numbers.
 *
 * A copper shape is a "rounded convex polygon" (RShape): the Minkowski sum of a
 * convex core (point, segment or convex polygon) and a disc of radius `r`.
 *   circle pad / via      -> point  + r
 *   track, oval pad       -> segment + r
 *   rectangular pad       -> 4-gon  + 0
 *   rounded rectangle pad -> 4-gon  + corner radius
 * The clearance between two such shapes is  dist(coreA, coreB) - rA - rB,
 * which is computed analytically (no rasterisation, no polygon approximation).
 */
import { sinCosDeg } from '../shared/units';

export interface RShape {
  /** Convex core as a flat array [x0, y0, x1, y1, ...]; 1, 2 or >= 3 vertices. */
  pts: number[];
  /** Radius of the disc swept around the core. */
  r: number;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PolyShape {
  outer: number[];
  holes: number[][];
}

export interface ClosestResult {
  /** Distance between the two copper boundaries; <= 0 means touching or overlapping. */
  distance: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

// ---------------------------------------------------------------------------
// Primitive distances
// ---------------------------------------------------------------------------

export function pointSegmentClosest(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { x: number; y: number; distSq: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  let t = 0;
  if (lengthSq > 0) {
    t = ((px - ax) * dx + (py - ay) * dy) / lengthSq;
    if (t < 0) {
      t = 0;
    } else if (t > 1) {
      t = 1;
    }
  }
  const x = ax + dx * t;
  const y = ay + dy * t;
  const ex = px - x;
  const ey = py - y;
  return { x, y, distSq: ex * ex + ey * ey };
}

export function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  return Math.sqrt(pointSegmentClosest(px, py, ax, ay, bx, by).distSq);
}

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

/** Intersection point of two segments, or null when they do not touch. Collinear overlaps return an overlap point. */
export function segmentIntersection(
  a1x: number,
  a1y: number,
  a2x: number,
  a2y: number,
  b1x: number,
  b1y: number,
  b2x: number,
  b2y: number,
): { x: number; y: number } | null {
  const rx = a2x - a1x;
  const ry = a2y - a1y;
  const sx = b2x - b1x;
  const sy = b2y - b1y;
  const denominator = cross(rx, ry, sx, sy);
  const qpx = b1x - a1x;
  const qpy = b1y - a1y;
  if (denominator === 0) {
    if (cross(qpx, qpy, rx, ry) !== 0) {
      return null; // parallel, not collinear
    }
    const lengthSq = rx * rx + ry * ry;
    if (lengthSq === 0) {
      const closest = pointSegmentClosest(a1x, a1y, b1x, b1y, b2x, b2y);
      return closest.distSq === 0 ? { x: a1x, y: a1y } : null;
    }
    let t0 = (qpx * rx + qpy * ry) / lengthSq;
    let t1 = t0 + (sx * rx + sy * ry) / lengthSq;
    if (t0 > t1) {
      const swap = t0;
      t0 = t1;
      t1 = swap;
    }
    const lo = Math.max(0, t0);
    const hi = Math.min(1, t1);
    if (lo > hi) {
      return null;
    }
    const t = (lo + hi) / 2;
    return { x: a1x + rx * t, y: a1y + ry * t };
  }
  const t = cross(qpx, qpy, sx, sy) / denominator;
  const u = cross(qpx, qpy, rx, ry) / denominator;
  if (t < 0 || t > 1 || u < 0 || u > 1) {
    return null;
  }
  return { x: a1x + rx * t, y: a1y + ry * t };
}

/** Closest points between two segments (either may be degenerate). */
export function segmentSegmentClosest(
  a1x: number,
  a1y: number,
  a2x: number,
  a2y: number,
  b1x: number,
  b1y: number,
  b2x: number,
  b2y: number,
): { distSq: number; ax: number; ay: number; bx: number; by: number } {
  const hit = segmentIntersection(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y);
  if (hit) {
    return { distSq: 0, ax: hit.x, ay: hit.y, bx: hit.x, by: hit.y };
  }
  let best = pointSegmentClosest(a1x, a1y, b1x, b1y, b2x, b2y);
  let result = { distSq: best.distSq, ax: a1x, ay: a1y, bx: best.x, by: best.y };
  best = pointSegmentClosest(a2x, a2y, b1x, b1y, b2x, b2y);
  if (best.distSq < result.distSq) {
    result = { distSq: best.distSq, ax: a2x, ay: a2y, bx: best.x, by: best.y };
  }
  best = pointSegmentClosest(b1x, b1y, a1x, a1y, a2x, a2y);
  if (best.distSq < result.distSq) {
    result = { distSq: best.distSq, ax: best.x, ay: best.y, bx: b1x, by: b1y };
  }
  best = pointSegmentClosest(b2x, b2y, a1x, a1y, a2x, a2y);
  if (best.distSq < result.distSq) {
    result = { distSq: best.distSq, ax: best.x, ay: best.y, bx: b2x, by: b2y };
  }
  return result;
}

// ---------------------------------------------------------------------------
// Polygons (flat arrays)
// ---------------------------------------------------------------------------

/** Signed area by the shoelace formula (positive = "positive orientation"). */
export function polygonSignedArea(flat: readonly number[]): number {
  const count = flat.length >> 1;
  if (count < 3) {
    return 0;
  }
  // Translate to the first vertex to keep the products small and exact.
  const ox = flat[0] as number;
  const oy = flat[1] as number;
  let sum = 0;
  for (let index = 0; index < count; index += 1) {
    const next = (index + 1) % count;
    const x1 = (flat[index * 2] as number) - ox;
    const y1 = (flat[index * 2 + 1] as number) - oy;
    const x2 = (flat[next * 2] as number) - ox;
    const y2 = (flat[next * 2 + 1] as number) - oy;
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** Even-odd point in polygon test; points exactly on an edge count as inside. */
export function pointInPolygon(flat: readonly number[], px: number, py: number): boolean {
  const count = flat.length >> 1;
  if (count < 3) {
    return false;
  }
  let inside = false;
  for (let index = 0, previous = count - 1; index < count; previous = index, index += 1) {
    const xi = flat[index * 2] as number;
    const yi = flat[index * 2 + 1] as number;
    const xj = flat[previous * 2] as number;
    const yj = flat[previous * 2 + 1] as number;
    if (pointSegmentClosest(px, py, xi, yi, xj, yj).distSq === 0) {
      return true;
    }
    if (yi > py !== yj > py) {
      const xAtY = xi + ((py - yi) * (xj - xi)) / (yj - yi);
      if (px < xAtY) {
        inside = !inside;
      }
    }
  }
  return inside;
}

export function pointInPolyShape(poly: PolyShape, px: number, py: number): boolean {
  if (!pointInPolygon(poly.outer, px, py)) {
    return false;
  }
  for (const hole of poly.holes) {
    if (strictlyInside(hole, px, py)) {
      return false;
    }
  }
  return true;
}

/** Inside and not on the boundary. */
function strictlyInside(flat: readonly number[], px: number, py: number): boolean {
  const count = flat.length >> 1;
  for (let index = 0, previous = count - 1; index < count; previous = index, index += 1) {
    const closest = pointSegmentClosest(
      px,
      py,
      flat[index * 2] as number,
      flat[index * 2 + 1] as number,
      flat[previous * 2] as number,
      flat[previous * 2 + 1] as number,
    );
    if (closest.distSq === 0) {
      return false;
    }
  }
  return pointInPolygon(flat, px, py);
}

/** True when two non-adjacent edges of the polygon touch or cross. */
export function polygonSelfIntersects(flat: readonly number[]): boolean {
  const count = flat.length >> 1;
  if (count < 4) {
    return false;
  }
  for (let i = 0; i < count; i += 1) {
    const i2 = (i + 1) % count;
    for (let j = i + 1; j < count; j += 1) {
      const j2 = (j + 1) % count;
      if (i === j2 || i2 === j) {
        continue; // adjacent edges share a vertex
      }
      const hit = segmentIntersection(
        flat[i * 2] as number,
        flat[i * 2 + 1] as number,
        flat[i2 * 2] as number,
        flat[i2 * 2 + 1] as number,
        flat[j * 2] as number,
        flat[j * 2 + 1] as number,
        flat[j2 * 2] as number,
        flat[j2 * 2 + 1] as number,
      );
      if (hit) {
        return true;
      }
    }
  }
  return false;
}

export function polygonBBox(flat: readonly number[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let index = 0; index < flat.length; index += 2) {
    const x = flat[index] as number;
    const y = flat[index + 1] as number;
    if (x < minX) {
      minX = x;
    }
    if (x > maxX) {
      maxX = x;
    }
    if (y < minY) {
      minY = y;
    }
    if (y > maxY) {
      maxY = y;
    }
  }
  return { minX, minY, maxX, maxY };
}

export function bboxOverlaps(a: BBox, b: BBox, margin = 0): boolean {
  return a.minX - margin <= b.maxX && a.maxX + margin >= b.minX && a.minY - margin <= b.maxY && a.maxY + margin >= b.minY;
}

export function bboxUnion(a: BBox, b: BBox): BBox {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export function emptyBBox(): BBox {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

export function isEmptyBBox(box: BBox): boolean {
  return !(box.minX <= box.maxX && box.minY <= box.maxY);
}

export function expandBBox(box: BBox, x: number, y: number): void {
  if (x < box.minX) {
    box.minX = x;
  }
  if (x > box.maxX) {
    box.maxX = x;
  }
  if (y < box.minY) {
    box.minY = y;
  }
  if (y > box.maxY) {
    box.maxY = y;
  }
}

// ---------------------------------------------------------------------------
// RShape construction
// ---------------------------------------------------------------------------

export function circleShape(cx: number, cy: number, radius: number): RShape {
  return { pts: [cx, cy], r: radius };
}

export function capsuleShape(x1: number, y1: number, x2: number, y2: number, radius: number): RShape {
  if (x1 === x2 && y1 === y2) {
    return { pts: [x1, y1], r: radius };
  }
  return { pts: [x1, y1, x2, y2], r: radius };
}

/**
 * Rectangle centred on (cx, cy) with full size (width, height), rotated
 * counter-clockwise (top view, +Y down) by `rotationDeg`, with optional corner radius.
 */
export function rectShape(
  cx: number,
  cy: number,
  width: number,
  height: number,
  rotationDeg = 0,
  cornerRadius = 0,
): RShape {
  const radius = Math.max(0, Math.min(cornerRadius, width / 2, height / 2));
  const hw = width / 2 - radius;
  const hh = height / 2 - radius;
  const { sin, cos } = sinCosDeg(rotationDeg);
  const place = (lx: number, ly: number): [number, number] => [
    Math.round(cx + lx * cos + ly * sin),
    Math.round(cy - lx * sin + ly * cos),
  ];
  if (hw <= 0 && hh <= 0) {
    return { pts: [cx, cy], r: radius };
  }
  if (hh <= 0) {
    return { pts: [...place(-hw, 0), ...place(hw, 0)], r: radius };
  }
  if (hw <= 0) {
    return { pts: [...place(0, -hh), ...place(0, hh)], r: radius };
  }
  return {
    pts: [...place(-hw, -hh), ...place(hw, -hh), ...place(hw, hh), ...place(-hw, hh)],
    r: radius,
  };
}

/** Oval (stadium) of full size (width, height). */
export function ovalShape(cx: number, cy: number, width: number, height: number, rotationDeg = 0): RShape {
  return rectShape(cx, cy, width, height, rotationDeg, Math.min(width, height) / 2);
}

export function inflateShape(shape: RShape, delta: number): RShape {
  return { pts: shape.pts, r: shape.r + delta };
}

export function shapeBBox(shape: RShape): BBox {
  const box = polygonBBox(shape.pts);
  return { minX: box.minX - shape.r, minY: box.minY - shape.r, maxX: box.maxX + shape.r, maxY: box.maxY + shape.r };
}

export function shapeCentre(shape: RShape): { x: number; y: number } {
  const count = shape.pts.length >> 1;
  let sumX = 0;
  let sumY = 0;
  for (let index = 0; index < count; index += 1) {
    sumX += shape.pts[index * 2] as number;
    sumY += shape.pts[index * 2 + 1] as number;
  }
  return { x: sumX / count, y: sumY / count };
}

// ---------------------------------------------------------------------------
// Distances between shapes
// ---------------------------------------------------------------------------

function edgeCount(pts: readonly number[]): number {
  const count = pts.length >> 1;
  return count <= 2 ? 1 : count;
}

function edgeAt(pts: readonly number[], index: number): [number, number, number, number] {
  const count = pts.length >> 1;
  if (count === 1) {
    return [pts[0] as number, pts[1] as number, pts[0] as number, pts[1] as number];
  }
  const next = (index + 1) % count;
  return [pts[index * 2] as number, pts[index * 2 + 1] as number, pts[next * 2] as number, pts[next * 2 + 1] as number];
}

/** Closest points between two convex cores. Distance 0 when they touch or overlap. */
export function coreClosest(a: readonly number[], b: readonly number[]): ClosestResult {
  const countA = a.length >> 1;
  const countB = b.length >> 1;
  if (countA >= 3 && pointInPolygon(a, b[0] as number, b[1] as number)) {
    return { distance: 0, ax: b[0] as number, ay: b[1] as number, bx: b[0] as number, by: b[1] as number };
  }
  if (countB >= 3 && pointInPolygon(b, a[0] as number, a[1] as number)) {
    return { distance: 0, ax: a[0] as number, ay: a[1] as number, bx: a[0] as number, by: a[1] as number };
  }
  let bestSq = Infinity;
  let result: ClosestResult = { distance: Infinity, ax: 0, ay: 0, bx: 0, by: 0 };
  const edgesA = edgeCount(a);
  const edgesB = edgeCount(b);
  for (let i = 0; i < edgesA; i += 1) {
    const ea = edgeAt(a, i);
    for (let j = 0; j < edgesB; j += 1) {
      const eb = edgeAt(b, j);
      const closest = segmentSegmentClosest(ea[0], ea[1], ea[2], ea[3], eb[0], eb[1], eb[2], eb[3]);
      if (closest.distSq < bestSq) {
        bestSq = closest.distSq;
        result = { distance: 0, ax: closest.ax, ay: closest.ay, bx: closest.bx, by: closest.by };
        if (bestSq === 0) {
          return result;
        }
      }
    }
  }
  result.distance = Math.sqrt(bestSq);
  return result;
}

/**
 * Clearance between two rounded shapes: boundary-to-boundary distance.
 * The returned points lie on the two boundaries (or on the cores when overlapping).
 */
export function shapeClosest(a: RShape, b: RShape): ClosestResult {
  const core = coreClosest(a.pts, b.pts);
  const distance = core.distance - a.r - b.r;
  if (core.distance > 0) {
    const ux = (core.bx - core.ax) / core.distance;
    const uy = (core.by - core.ay) / core.distance;
    return {
      distance,
      ax: core.ax + ux * Math.min(a.r, core.distance),
      ay: core.ay + uy * Math.min(a.r, core.distance),
      bx: core.bx - ux * Math.min(b.r, core.distance),
      by: core.by - uy * Math.min(b.r, core.distance),
    };
  }
  return { distance, ax: core.ax, ay: core.ay, bx: core.bx, by: core.by };
}

export function shapeDistance(a: RShape, b: RShape): number {
  return coreClosest(a.pts, b.pts).distance - a.r - b.r;
}

export function shapeContainsPoint(shape: RShape, px: number, py: number): boolean {
  return coreClosest(shape.pts, [px, py]).distance <= shape.r;
}

/** Distance from a point to the boundary of a shape (0 inside). */
export function pointShapeDistance(shape: RShape, px: number, py: number): number {
  return Math.max(0, coreClosest(shape.pts, [px, py]).distance - shape.r);
}

// ---------------------------------------------------------------------------
// Edge index of large polygons (zone fills)
// ---------------------------------------------------------------------------

/**
 * Uniform grid over the edges of a PolyShape. Zone fills can have tens of
 * thousands of edges; without the index every clearance query would visit all
 * of them. Built lazily, once per polygon object.
 */
interface PolyEdgeIndex {
  /** x1, y1, x2, y2 per edge. */
  edges: Float64Array;
  minX: number;
  minY: number;
  cell: number;
  columns: number;
  rows: number;
  /** Edge indices per grid cell (row * columns + column). */
  cells: Array<number[] | undefined>;
  /** Edge indices per grid row, for the point-in-polygon ray test. */
  rowEdges: number[][];
}

const polyIndexCache = new WeakMap<PolyShape, PolyEdgeIndex>();
/** Polygons with fewer edges than this are scanned directly. */
const POLY_INDEX_MIN_EDGES = 64;

function polyEdgeTotal(poly: PolyShape): number {
  let total = poly.outer.length >> 1;
  for (const hole of poly.holes) {
    total += hole.length >> 1;
  }
  return total;
}

function buildPolyIndex(poly: PolyShape): PolyEdgeIndex {
  const total = polyEdgeTotal(poly);
  const edges = new Float64Array(total * 4);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let cursor = 0;
  for (const ring of [poly.outer, ...poly.holes]) {
    const count = ring.length >> 1;
    for (let index = 0; index < count; index += 1) {
      const next = (index + 1) % count;
      const x1 = ring[index * 2] as number;
      const y1 = ring[index * 2 + 1] as number;
      edges[cursor] = x1;
      edges[cursor + 1] = y1;
      edges[cursor + 2] = ring[next * 2] as number;
      edges[cursor + 3] = ring[next * 2 + 1] as number;
      cursor += 4;
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x1);
      maxY = Math.max(maxY, y1);
    }
  }
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  // About two edges per cell on average, at most 512 cells per axis.
  const cell = Math.max(Math.sqrt((width * height * 2) / Math.max(1, total)), width / 512, height / 512, 1);
  const columns = Math.max(1, Math.ceil(width / cell) + 1);
  const rows = Math.max(1, Math.ceil(height / cell) + 1);
  const cells: Array<number[] | undefined> = new Array<number[] | undefined>(columns * rows);
  const rowEdges: number[][] = Array.from({ length: rows }, () => []);
  for (let edge = 0; edge < total; edge += 1) {
    const x1 = edges[edge * 4] as number;
    const y1 = edges[edge * 4 + 1] as number;
    const x2 = edges[edge * 4 + 2] as number;
    const y2 = edges[edge * 4 + 3] as number;
    const c0 = Math.floor((Math.min(x1, x2) - minX) / cell);
    const c1 = Math.floor((Math.max(x1, x2) - minX) / cell);
    const r0 = Math.floor((Math.min(y1, y2) - minY) / cell);
    const r1 = Math.floor((Math.max(y1, y2) - minY) / cell);
    for (let row = r0; row <= r1; row += 1) {
      (rowEdges[row] as number[]).push(edge);
      for (let column = c0; column <= c1; column += 1) {
        const key = row * columns + column;
        const list = cells[key];
        if (list) {
          list.push(edge);
        } else {
          cells[key] = [edge];
        }
      }
    }
  }
  return { edges, minX, minY, cell, columns, rows, cells, rowEdges };
}

function polyIndexOf(poly: PolyShape): PolyEdgeIndex {
  let index = polyIndexCache.get(poly);
  if (!index) {
    index = buildPolyIndex(poly);
    polyIndexCache.set(poly, index);
  }
  return index;
}

/** Even-odd test over all rings with the row buckets of the index. The point must not lie on an edge. */
function pointInIndexedPoly(index: PolyEdgeIndex, px: number, py: number): boolean {
  const row = Math.floor((py - index.minY) / index.cell);
  if (row < 0 || row >= index.rows) {
    return false;
  }
  let inside = false;
  const { edges } = index;
  for (const edge of index.rowEdges[row] as number[]) {
    const xi = edges[edge * 4] as number;
    const yi = edges[edge * 4 + 1] as number;
    const xj = edges[edge * 4 + 2] as number;
    const yj = edges[edge * 4 + 3] as number;
    if (yi > py !== yj > py) {
      const xAtY = xi + ((py - yi) * (xj - xi)) / (yj - yi);
      if (px < xAtY) {
        inside = !inside;
      }
    }
  }
  return inside;
}

function polyShapeClosestIndexed(poly: PolyShape, shape: RShape, limit: number): ClosestResult {
  const index = polyIndexOf(poly);
  const px = shape.pts[0] as number;
  const py = shape.pts[1] as number;
  const box = polygonBBox(shape.pts);
  const reach = Math.max(0, limit) + shape.r;
  const c0 = Math.max(0, Math.floor((box.minX - reach - index.minX) / index.cell));
  const c1 = Math.min(index.columns - 1, Math.floor((box.maxX + reach - index.minX) / index.cell));
  const r0 = Math.max(0, Math.floor((box.minY - reach - index.minY) / index.cell));
  const r1 = Math.min(index.rows - 1, Math.floor((box.maxY + reach - index.minY) / index.cell));
  const shapeEdges = edgeCount(shape.pts);
  const { edges } = index;
  let bestSq = Infinity;
  let result: ClosestResult = { distance: Infinity, ax: px, ay: py, bx: px, by: py };
  const seen = new Set<number>();
  for (let row = r0; row <= r1; row += 1) {
    for (let column = c0; column <= c1; column += 1) {
      const list = index.cells[row * index.columns + column];
      if (!list) {
        continue;
      }
      for (const edge of list) {
        if (seen.has(edge)) {
          continue;
        }
        seen.add(edge);
        const x1 = edges[edge * 4] as number;
        const y1 = edges[edge * 4 + 1] as number;
        const x2 = edges[edge * 4 + 2] as number;
        const y2 = edges[edge * 4 + 3] as number;
        for (let shapeEdge = 0; shapeEdge < shapeEdges; shapeEdge += 1) {
          const se = edgeAt(shape.pts, shapeEdge);
          const closest = segmentSegmentClosest(x1, y1, x2, y2, se[0], se[1], se[2], se[3]);
          if (closest.distSq < bestSq) {
            bestSq = closest.distSq;
            result = { distance: 0, ax: closest.ax, ay: closest.ay, bx: closest.bx, by: closest.by };
          }
        }
      }
    }
  }
  if (bestSq > 0 && pointInIndexedPoly(index, px, py)) {
    // The core lies completely inside the filled area.
    return { distance: -shape.r, ax: px, ay: py, bx: px, by: py };
  }
  result.distance = bestSq === Infinity ? Infinity : Math.sqrt(bestSq) - shape.r;
  return result;
}

/**
 * Clearance between a filled polygon with holes (a zone island) and a rounded shape.
 * <= 0 when the shape touches or overlaps the filled area.
 *
 * `limit` is the largest distance the caller cares about (for example the
 * required clearance). Distances up to `limit` are exact; a larger distance
 * may be reported as any value greater than `limit` (including Infinity),
 * which lets large polygons be searched through their edge index.
 */
export function polyShapeClosest(poly: PolyShape, shape: RShape, limit = Infinity): ClosestResult {
  if (Number.isFinite(limit) && polyEdgeTotal(poly) >= POLY_INDEX_MIN_EDGES) {
    return polyShapeClosestIndexed(poly, shape, limit);
  }
  const px = shape.pts[0] as number;
  const py = shape.pts[1] as number;
  let bestSq = Infinity;
  let result: ClosestResult = { distance: Infinity, ax: px, ay: py, bx: px, by: py };
  const rings = [poly.outer, ...poly.holes];
  const shapeEdges = edgeCount(shape.pts);
  for (const ring of rings) {
    const count = ring.length >> 1;
    for (let index = 0; index < count; index += 1) {
      const next = (index + 1) % count;
      const x1 = ring[index * 2] as number;
      const y1 = ring[index * 2 + 1] as number;
      const x2 = ring[next * 2] as number;
      const y2 = ring[next * 2 + 1] as number;
      for (let edge = 0; edge < shapeEdges; edge += 1) {
        const se = edgeAt(shape.pts, edge);
        const closest = segmentSegmentClosest(x1, y1, x2, y2, se[0], se[1], se[2], se[3]);
        if (closest.distSq < bestSq) {
          bestSq = closest.distSq;
          result = { distance: 0, ax: closest.ax, ay: closest.ay, bx: closest.bx, by: closest.by };
        }
      }
    }
  }
  if (bestSq > 0 && pointInPolyShape(poly, px, py)) {
    // The core lies completely inside the filled area.
    return { distance: -shape.r, ax: px, ay: py, bx: px, by: py };
  }
  result.distance = Math.sqrt(bestSq) - shape.r;
  return result;
}

// ---------------------------------------------------------------------------
// Polygonisation
// ---------------------------------------------------------------------------

/**
 * Converts a rounded shape to a polygon (flat array, positive orientation).
 *
 * `mode = 'outside'` returns a polygon that CONTAINS the true shape (arcs are
 * circumscribed) – used for clearance obstacles so that approximation error can
 * only increase the clearance. `mode = 'inside'` returns a polygon contained in
 * the true shape – used for copper that is exported or rendered.
 */
export function shapeToPolygon(shape: RShape, maxError: number, mode: 'inside' | 'outside' = 'inside'): number[] {
  let core = shape.pts;
  const count = core.length >> 1;
  if (count >= 3 && polygonSignedArea(core) < 0) {
    const reversed: number[] = [];
    for (let index = count - 1; index >= 0; index -= 1) {
      reversed.push(core[index * 2] as number, core[index * 2 + 1] as number);
    }
    core = reversed;
  }
  const radius = shape.r;
  if (radius <= 0) {
    return count >= 3 ? core.slice() : [];
  }
  // Angular step so that the chord error stays below maxError.
  const ratio = Math.min(1, Math.max(1e-9, maxError / radius));
  const maxStep = mode === 'outside' ? 2 * Math.acos(1 / (1 + ratio)) : 2 * Math.acos(1 - ratio);
  const step = Math.min(Math.PI / 4, Math.max(maxStep, Math.PI / 180));
  const arcRadius = (stepAngle: number): number => (mode === 'outside' ? radius / Math.cos(stepAngle / 2) : radius);
  const out: number[] = [];
  const addArc = (cx: number, cy: number, from: number, sweep: number): void => {
    const segments = Math.max(1, Math.ceil(sweep / step - 1e-9));
    const actual = sweep / segments;
    const r = arcRadius(actual);
    if (mode === 'outside') {
      // Circumscribed: vertices sit at the middle of each angular step.
      for (let index = 0; index < segments; index += 1) {
        const angle = from + actual * (index + 0.5);
        out.push(Math.round(cx + r * Math.cos(angle)), Math.round(cy + r * Math.sin(angle)));
      }
      // Tangent start/end points keep straight flanks exactly on the true boundary.
      return;
    }
    for (let index = 0; index <= segments; index += 1) {
      const angle = from + actual * index;
      out.push(Math.round(cx + r * Math.cos(angle)), Math.round(cy + r * Math.sin(angle)));
    }
  };
  if (count === 1) {
    addArc(core[0] as number, core[1] as number, 0, Math.PI * 2);
    if (mode === 'inside') {
      out.length -= 2; // last point duplicates the first
    }
    return out;
  }
  const vertices = count;
  for (let index = 0; index < vertices; index += 1) {
    const previous = (index + vertices - 1) % vertices;
    const next = (index + 1) % vertices;
    const x = core[index * 2] as number;
    const y = core[index * 2 + 1] as number;
    const inX = x - (core[previous * 2] as number);
    const inY = y - (core[previous * 2 + 1] as number);
    const outX = (core[next * 2] as number) - x;
    const outY = (core[next * 2 + 1] as number) - y;
    // Outward normal of an edge (dx, dy) of a positively oriented polygon is (dy, -dx).
    const fromAngle = Math.atan2(-inX, inY);
    const toAngle = Math.atan2(-outX, outY);
    let sweep = toAngle - fromAngle;
    while (sweep <= 1e-12) {
      sweep += Math.PI * 2;
    }
    if (mode === 'outside') {
      out.push(Math.round(x + radius * Math.cos(fromAngle)), Math.round(y + radius * Math.sin(fromAngle)));
      addArc(x, y, fromAngle, sweep);
      out.push(Math.round(x + radius * Math.cos(toAngle)), Math.round(y + radius * Math.sin(toAngle)));
    } else {
      addArc(x, y, fromAngle, sweep);
    }
  }
  return out;
}

/** Circle polygon with a fixed number of segments (positive orientation). */
export function circlePolygon(cx: number, cy: number, radius: number, segments: number): number[] {
  const out: number[] = [];
  for (let index = 0; index < segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    out.push(Math.round(cx + radius * Math.cos(angle)), Math.round(cy + radius * Math.sin(angle)));
  }
  return out;
}
