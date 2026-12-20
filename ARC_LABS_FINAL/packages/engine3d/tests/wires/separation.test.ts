import { describe, expect, it } from 'vitest';
import { pathDistance, segmentDistanceSquared, WIRE_GAP, WireSeparator } from '../../src/wires/wireSeparation';
import type { SeparationObstacle, SeparationPath } from '../../src/wires/wireSeparation';

const RADIUS = 0.7;
const FLOOR = RADIUS + 0.05;

/** A straight sampled line from `a` to `b`. */
function line(a: [number, number, number], b: [number, number, number], count = 21): SeparationPath {
  const points = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    for (let axis = 0; axis < 3; axis += 1) {
      points[3 * i + axis] = a[axis]! + (b[axis]! - a[axis]!) * t;
    }
  }
  return { points, count, spanStarts: [0, count - 1] };
}

function obstacle(id: string, path: SeparationPath, radius = RADIUS): SeparationObstacle {
  return { id, points: path.points, count: path.count, radius };
}

/** Smallest distance between a result and an obstacle, leaving out `margin` mm at both ends of the result. */
function clearance(result: SeparationPath, other: SeparationPath, margin: number): number {
  const lengths = [0];
  for (let i = 1; i < result.count; i += 1) {
    lengths.push(
      lengths[i - 1]! +
        Math.hypot(
          result.points[3 * i]! - result.points[3 * i - 3]!,
          result.points[3 * i + 1]! - result.points[3 * i - 2]!,
          result.points[3 * i + 2]! - result.points[3 * i - 1]!,
        ),
    );
  }
  const total = lengths[result.count - 1]!;
  let best = Infinity;
  for (let i = 0; i < result.count - 1; i += 1) {
    if (lengths[i]! < margin || total - lengths[i + 1]! < margin) {
      continue;
    }
    for (let j = 0; j < other.count - 1; j += 1) {
      best = Math.min(
        best,
        segmentDistanceSquared(
          result.points[3 * i]!,
          result.points[3 * i + 1]!,
          result.points[3 * i + 2]!,
          result.points[3 * i + 3]!,
          result.points[3 * i + 4]!,
          result.points[3 * i + 5]!,
          other.points[3 * j]!,
          other.points[3 * j + 1]!,
          other.points[3 * j + 2]!,
          other.points[3 * j + 3]!,
          other.points[3 * j + 4]!,
          other.points[3 * j + 5]!,
        ),
      );
    }
  }
  return Math.sqrt(best);
}

function heights(path: SeparationPath): number[] {
  return Array.from({ length: path.count }, (_, i) => path.points[3 * i + 1]!);
}

describe('wire separation', () => {
  it('measures the distance between two segments', () => {
    expect(Math.sqrt(segmentDistanceSquared(0, 0, 0, 10, 0, 0, 5, 3, -4, 5, 3, 4))).toBeCloseTo(3, 9);
    expect(Math.sqrt(segmentDistanceSquared(0, 0, 0, 10, 0, 0, 12, 0, 0, 20, 0, 0))).toBeCloseTo(2, 9);
    expect(Math.sqrt(segmentDistanceSquared(0, 0, 0, 10, 0, 0, 0, 2, 0, 10, 2, 0))).toBeCloseTo(2, 9);
    expect(pathDistance(line([0, 0, 0], [10, 0, 0]).points, 21, line([5, 4, -5], [5, 4, 5]).points, 21)).toBeCloseTo(4, 6);
  });

  it('leaves a wire alone that touches nothing', () => {
    const separator = new WireSeparator();
    const first = line([0, FLOOR, 0], [100, FLOOR, 0]);
    // 2.54 mm apart, the pitch of a breadboard: close, but not touching.
    const second = line([0, FLOOR, 2.54], [100, FLOOR, 2.54]);
    expect(separator.separate(second, RADIUS, [obstacle('a', first)], FLOOR)).toBeNull();
    expect(separator.separate(second, RADIUS, [], FLOOR)).toBeNull();
  });

  it('lays a wire next to the wire it would run through', () => {
    const separator = new WireSeparator();
    const first = line([0, FLOOR, 0], [100, FLOOR, 0]);
    // Starts and ends a little to one side and runs inside the first wire in between.
    const second: SeparationPath = {
      points: new Float32Array([0, FLOOR, 6, 10, FLOOR, 0.2, 30, FLOOR, 0.1, 50, FLOOR, 0.1, 70, FLOOR, 0.1, 90, FLOOR, 0.2, 100, FLOOR, 6]),
      count: 7,
      spanStarts: [0, 6],
    };
    const result = separator.separate(second, RADIUS, [obstacle('a', first)], FLOOR, true);
    expect(result).not.toBeNull();
    expect(result!.yieldedTo).toEqual(['a']);
    expect(clearance(result!, first, 0)).toBeGreaterThanOrEqual(2 * RADIUS);
    expect(result!.penetration).toBeLessThanOrEqual(0);
    // It stays on the bench, on the side it came from: beside the other wire, not on top of it.
    expect(Math.max(...heights(result!))).toBeLessThan(FLOOR + 0.3);
    for (let i = 0; i < result!.count; i += 1) {
      expect(result!.points[3 * i + 2]!).toBeGreaterThan(0);
    }
    // The ends have not moved.
    expect(Array.from(result!.points.subarray(0, 3))).toEqual([0, FLOOR, 6].map(Math.fround));
    expect(Array.from(result!.points.subarray(3 * result!.count - 3, 3 * result!.count))).toEqual([100, FLOOR, 6].map(Math.fround));
  });

  it('lifts a wire over the wire it crosses, and never pushes it into the bench', () => {
    const separator = new WireSeparator();
    const first = line([0, FLOOR, 0], [100, FLOOR, 0]);
    for (const angle of [90, 60, 30, 12]) {
      const radians = (angle * Math.PI) / 180;
      const dx = Math.cos(radians) * 40;
      const dz = Math.sin(radians) * 40;
      const second = line([50 - dx, FLOOR, -dz], [50 + dx, FLOOR, dz], 14);
      const result = separator.separate(second, RADIUS, [obstacle('a', first)], FLOOR);
      expect(result, `${angle} degrees`).not.toBeNull();
      expect(clearance(result!, first, 0), `${angle} degrees`).toBeGreaterThanOrEqual(2 * RADIUS);
      const ys = heights(result!);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(FLOOR - 1e-6);
      // Over the top: one wire diameter plus the gap above the wire on the bench.
      expect(Math.max(...ys)).toBeGreaterThan(FLOOR + 2 * RADIUS);
      expect(Math.max(...ys)).toBeLessThan(FLOOR + 2 * RADIUS + WIRE_GAP + 0.4);
      // A gentle hump: no sample jumps.
      for (let i = 1; i < result!.count; i += 1) {
        const step = Math.hypot(
          result!.points[3 * i]! - result!.points[3 * i - 3]!,
          result!.points[3 * i + 1]! - result!.points[3 * i - 2]!,
          result!.points[3 * i + 2]! - result!.points[3 * i - 1]!,
        );
        expect(Math.abs(ys[i]! - ys[i - 1]!)).toBeLessThanOrEqual(step * 0.95 + 1e-6);
      }
    }
  });

  it('passes under a wire that is high enough above the bench', () => {
    const separator = new WireSeparator();
    const high = line([0, 3.3, 0], [100, 3.3, 0]);
    // 2.2 mm below the centre of the upper wire: the two would overlap a little.
    const low = line([50, 1.1, -40], [50, 1.1, 40], 14);
    const result = separator.separate(low, RADIUS, [obstacle('a', high)], FLOOR);
    expect(result).toBeNull();
    const touching = line([50, 2.2, -40], [50, 2.2, 40], 14);
    const moved = separator.separate(touching, RADIUS, [obstacle('a', high)], FLOOR);
    expect(moved).not.toBeNull();
    expect(clearance(moved!, high, 0)).toBeGreaterThanOrEqual(2 * RADIUS);
    expect(Math.max(...heights(moved!))).toBeLessThanOrEqual(2.2 + 1e-6);
  });

  it('goes around an upright plug instead of through it', () => {
    const separator = new WireSeparator();
    const plug: SeparationObstacle = { id: 'p', points: new Float32Array([50, 4, 0, 50, 20, 0]), count: 2, radius: 4.2 };
    const wire = line([0, 10, 0.6], [100, 10, 0.6], 18);
    const result = separator.separate(wire, RADIUS, [plug], FLOOR);
    expect(result).not.toBeNull();
    expect(clearance(result!, { points: plug.points, count: 2, spanStarts: [0, 1] }, 0)).toBeGreaterThanOrEqual(4.2 + RADIUS);
    // Sideways, on the side the wire was already on, at its own height.
    for (let i = 0; i < result!.count; i += 1) {
      expect(result!.points[3 * i + 1]!).toBeCloseTo(10, 3);
      expect(result!.points[3 * i + 2]!).toBeGreaterThan(0);
    }
  });

  it('keeps the routing points of the wire', () => {
    const separator = new WireSeparator();
    const first = line([0, FLOOR, 0], [100, FLOOR, 0]);
    const base = line([20, FLOOR, -30], [80, FLOOR, 30], 13);
    const second: SeparationPath = { ...base, spanStarts: [0, 3, 12] };
    const result = separator.separate(second, RADIUS, [obstacle('a', first)], FLOOR)!;
    expect(result.spanStarts.length).toBe(3);
    expect(result.spanStarts[0]).toBe(0);
    expect(result.spanStarts[2]).toBe(result.count - 1);
    // The routing point is far from the crossing: it is exactly where it was.
    const at = result.spanStarts[1]!;
    expect(result.points[3 * at]).toBeCloseTo(second.points[9]!, 5);
    expect(result.points[3 * at + 2]).toBeCloseTo(second.points[11]!, 5);
    expect(result.count).toBeLessThanOrEqual(256);
  });

  it('finds room among several wires', () => {
    const separator = new WireSeparator();
    const placed: SeparationPath[] = [line([0, FLOOR, 0], [100, FLOOR, 0])];
    // Four more wires along the same line, each starting and ending a little further out.
    for (let k = 1; k <= 4; k += 1) {
      const path: SeparationPath = {
        points: new Float32Array([0, FLOOR, 4 * k, 12, FLOOR, 0.05 * k, 50, FLOOR, 0, 88, FLOOR, 0.05 * k, 100, FLOOR, 4 * k]),
        count: 5,
        spanStarts: [0, 4],
      };
      const result = separator.separate(path, RADIUS, placed.map((p, i) => obstacle(`w${i}`, p)), FLOOR);
      expect(result).not.toBeNull();
      const copy: SeparationPath = { points: result!.points.slice(0, result!.count * 3), count: result!.count, spanStarts: result!.spanStarts };
      for (const other of placed) {
        expect(clearance(copy, other, 0)).toBeGreaterThanOrEqual(2 * RADIUS - 0.05);
      }
      placed.push(copy);
    }
  });
});
