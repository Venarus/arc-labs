/**
 * Keeps wires out of each other.
 *
 * A wire that would run through another wire, or through the plug of another wire, is moved
 * aside: it lies next to the other one where the two run along each other and climbs over it
 * where they cross. The wire that was there first keeps its place; the later one gives way.
 *
 * This module is pure geometry. It works on sampled centre lines and never has any influence on
 * electrical connectivity: two wires that touch are not connected, two wires that are kept apart
 * are not disconnected.
 */

/** Sampled centre line of a wire: XYZ triplets, the first `count` points are valid. */
export interface SeparationPath {
  points: Float32Array;
  count: number;
  /** For every span of the route the index of its first sample, plus the index of the last sample. */
  spanStarts: readonly number[];
}

/** Something a wire must keep clear of: the centre line of another wire or of a plug body. */
export interface SeparationObstacle {
  /** Wire the obstacle belongs to. */
  id: string;
  points: Float32Array;
  count: number;
  radius: number;
  /**
   * Boxes around every {@link CHUNK} segments of the centre line, as made by {@link chunkBoxes}
   * (optional; they only make the search faster). Must be renewed when the points change.
   */
  chunks?: Float32Array;
}

export interface SeparationResult extends SeparationPath {
  /** Wires that actually pushed this wire aside. */
  yieldedTo: string[];
  /**
   * Deepest remaining overlap of the two insulations in millimetres, outside the stretches next
   * to the connectors (which cannot move). Zero or negative when the wire is clear. Only
   * measured on request (NaN otherwise).
   */
  penetration: number;
}

/** Air between two insulations that lie against each other. */
export const WIRE_GAP = 0.15;
/**
 * Width of the zone in which a wire bends towards its place beside or above another one. Kept
 * below the pitch of a breadboard, so that jumpers in neighbouring rows do not concern each other.
 */
const SOFT_ZONE = 0.9;
/** Length next to a connector over which a wire gradually becomes free to move. */
const END_FADE = 5;
/** Upper limit of samples of a wire after refinement (keeps the tube within 16-bit indices). */
const MAX_POINTS = 256;
/** Finest sample spacing used where wires meet. */
const MIN_STEP = 0.8;
const PASSES = 2;
const CLEANUP_PASSES = 4;
/** Distance by which a displaced wire may come to lie within reach of a further obstacle. */
const REACH = 3;

/** Number of segments that share one box in the coarse search. */
export const CHUNK = 8;

const TWO_PI = Math.PI * 2;

/**
 * Boxes around every {@link CHUNK} consecutive segments of a centre line: min XYZ and max XYZ
 * per chunk. They let two wires be compared chunk by chunk before any segment is looked at.
 */
export function chunkBoxes(points: Float32Array, count: number, target?: Float32Array): Float32Array {
  const chunks = Math.max(1, Math.ceil((count - 1) / CHUNK));
  const boxes = target && target.length >= chunks * 6 ? target : new Float32Array(chunks * 6);
  for (let chunk = 0; chunk < chunks; chunk += 1) {
    const first = chunk * CHUNK;
    const last = Math.min(first + CHUNK, count - 1);
    for (let axis = 0; axis < 3; axis += 1) {
      let min = Infinity;
      let max = -Infinity;
      for (let i = first; i <= last; i += 1) {
        const value = points[3 * i + axis] as number;
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
      // Rounded outwards: the boxes are stored in single precision.
      boxes[chunk * 6 + axis] = min - 1e-3;
      boxes[chunk * 6 + 3 + axis] = max + 1e-3;
    }
  }
  return boxes;
}

function wrapAngle(angle: number): number {
  let value = angle % TWO_PI;
  if (value > Math.PI) {
    value -= TWO_PI;
  } else if (value <= -Math.PI) {
    value += TWO_PI;
  }
  return value;
}

function smooth(value: number): number {
  const t = value <= 0 ? 0 : value >= 1 ? 1 : value;
  return t * t * (3 - 2 * t);
}

/** Squared distance between the segments p1-q1 and p2-q2. */
export function segmentDistanceSquared(
  p1x: number,
  p1y: number,
  p1z: number,
  q1x: number,
  q1y: number,
  q1z: number,
  p2x: number,
  p2y: number,
  p2z: number,
  q2x: number,
  q2y: number,
  q2z: number,
): number {
  const d1x = q1x - p1x;
  const d1y = q1y - p1y;
  const d1z = q1z - p1z;
  const d2x = q2x - p2x;
  const d2y = q2y - p2y;
  const d2z = q2z - p2z;
  const rx = p1x - p2x;
  const ry = p1y - p2y;
  const rz = p1z - p2z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0;
  let t = 0;
  if (a <= 1e-12 && e <= 1e-12) {
    return rx * rx + ry * ry + rz * rz;
  }
  if (a <= 1e-12) {
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-12) {
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denominator = a * e - b * b;
      s = denominator > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / denominator)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  const x = rx + d1x * s - d2x * t;
  const y = ry + d1y * s - d2y * t;
  const z = rz + d1z * s - d2z * t;
  return x * x + y * y + z * z;
}

/**
 * True when two sampled centre lines come closer to each other than `distance`.
 * @param aChunks, bChunks Boxes of the two lines as made by {@link chunkBoxes}, when at hand.
 */
export function pathsCloserThan(
  a: Float32Array,
  aCount: number,
  b: Float32Array,
  bCount: number,
  distance: number,
  aChunks?: Float32Array,
  bChunks?: Float32Array,
): boolean {
  if (aCount < 2 || bCount < 2) {
    return false;
  }
  const aBoxes = aChunks ?? chunkBoxes(a, aCount);
  const bBoxes = bChunks ?? chunkBoxes(b, bCount);
  const aTotal = Math.max(1, Math.ceil((aCount - 1) / CHUNK));
  const bTotal = Math.max(1, Math.ceil((bCount - 1) / CHUNK));
  const limit = distance * distance;
  for (let own = 0; own < aTotal; own += 1) {
    const o = own * 6;
    for (let chunk = 0; chunk < bTotal; chunk += 1) {
      const c = chunk * 6;
      if (
        (aBoxes[o + 3] as number) < (bBoxes[c] as number) - distance ||
        (aBoxes[o] as number) > (bBoxes[c + 3] as number) + distance ||
        (aBoxes[o + 4] as number) < (bBoxes[c + 1] as number) - distance ||
        (aBoxes[o + 1] as number) > (bBoxes[c + 4] as number) + distance ||
        (aBoxes[o + 5] as number) < (bBoxes[c + 2] as number) - distance ||
        (aBoxes[o + 2] as number) > (bBoxes[c + 5] as number) + distance
      ) {
        continue;
      }
      const lastOwn = Math.min((own + 1) * CHUNK, aCount - 1);
      const lastOther = Math.min((chunk + 1) * CHUNK, bCount - 1);
      for (let i = own * CHUNK; i < lastOwn; i += 1) {
        for (let j = chunk * CHUNK; j < lastOther; j += 1) {
          const d = segmentDistanceSquared(
            a[3 * i] as number,
            a[3 * i + 1] as number,
            a[3 * i + 2] as number,
            a[3 * i + 3] as number,
            a[3 * i + 4] as number,
            a[3 * i + 5] as number,
            b[3 * j] as number,
            b[3 * j + 1] as number,
            b[3 * j + 2] as number,
            b[3 * j + 3] as number,
            b[3 * j + 4] as number,
            b[3 * j + 5] as number,
          );
          if (d < limit) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/** Smallest distance between two sampled centre lines (for diagnostics and tests). */
export function pathDistance(a: Float32Array, aCount: number, b: Float32Array, bCount: number): number {
  let best = Infinity;
  for (let i = 0; i < aCount - 1; i += 1) {
    for (let j = 0; j < bCount - 1; j += 1) {
      best = Math.min(
        best,
        segmentDistanceSquared(
          a[3 * i] as number,
          a[3 * i + 1] as number,
          a[3 * i + 2] as number,
          a[3 * i + 3] as number,
          a[3 * i + 4] as number,
          a[3 * i + 5] as number,
          b[3 * j] as number,
          b[3 * j + 1] as number,
          b[3 * j + 2] as number,
          b[3 * j + 3] as number,
          b[3 * j + 4] as number,
          b[3 * j + 5] as number,
        ),
      );
    }
  }
  return Math.sqrt(best);
}

/** An obstacle with the box of its centre line. */
interface Active {
  obstacle: SeparationObstacle;
  min: [number, number, number];
  max: [number, number, number];
  hard: number;
  soft: number;
  /** First and last segment of the obstacle that the wire can reach. */
  from: number;
  to: number;
  /** First and last sample of the wire that can reach the obstacle. */
  first: number;
  last: number;
  /**
   * For every segment of the given path the first and the last segment of the obstacle within
   * its reach (-1: none). A sample looks for the closest point of the obstacle among these only.
   */
  low: Int16Array;
  high: Int16Array;
  /** True when the wire comes into the zone in which it bends about this obstacle. */
  engaged: boolean;
  pushed: boolean;
}

/** Closest point of an obstacle to a sample, and the direction of the obstacle there. */
interface Foot {
  x: number;
  y: number;
  z: number;
  ux: number;
  uy: number;
  uz: number;
  distance: number;
}

/** Offset of a sample from an obstacle, in the frame across the obstacle. */
interface Frame {
  lx: number;
  ly: number;
  lz: number;
  vx: number;
  vy: number;
  vz: number;
  /** Offset along the obstacle (non-zero only beyond its ends). */
  axial: number;
  /** Offset across the obstacle and its angle (NaN when the sample is on the centre line). */
  radial: number;
  angle: number;
}

export class WireSeparator {
  private points = new Float32Array(3 * MAX_POINTS);
  private arc = new Float32Array(MAX_POINTS);
  private weight = new Float32Array(MAX_POINTS);
  private distance = new Float32Array(MAX_POINTS);
  private flags = new Uint8Array(MAX_POINTS);
  /** Segment of the given path on which every refined sample lies. */
  private baseOf = new Uint16Array(MAX_POINTS);
  private baseSegments = 0;
  private ownBoxes = new Float32Array(6 * 16);
  /** Box of an obstacle that brings none of its own (a plug: one segment). */
  private plugBoxes = new Float32Array(6);
  private count = 0;
  /** Index of every sample of the given path among the refined samples. */
  private readonly map: number[] = [];
  private readonly foot: Foot = { x: 0, y: 0, z: 0, ux: 1, uy: 0, uz: 0, distance: Infinity };
  private readonly frame: Frame = { lx: 1, ly: 0, lz: 0, vx: 0, vy: 1, vz: 0, axial: 0, radial: 0, angle: NaN };

  /**
   * Moves a wire clear of the given obstacles.
   * @param floor Lowest height the centre line may take (the wire rests on the bench there).
   * @param measurePenetration Also reports how deep the wire still overlaps an obstacle.
   * @returns null when the wire touches none of the obstacles (the path is left as it is);
   *   otherwise a refined path. Its arrays are reused by the next call.
   */
  separate(
    base: SeparationPath,
    radius: number,
    obstacles: readonly SeparationObstacle[],
    floor: number,
    measurePenetration = false,
  ): SeparationResult | null {
    const baseCount = base.count;
    if (baseCount < 2 || obstacles.length === 0) {
      return null;
    }
    const source = base.points;
    // Which segments of the wire come near an obstacle, and does any of them actually touch one?
    if (this.flags.length < baseCount + 2) {
      this.flags = new Uint8Array(baseCount + 2);
    }
    const flags = this.flags.fill(0, 0, baseCount + 2);
    const ownChunks = Math.max(1, Math.ceil((baseCount - 1) / CHUNK));
    if (this.ownBoxes.length < ownChunks * 6) {
      this.ownBoxes = new Float32Array(ownChunks * 12);
    }
    const ownBoxes = chunkBoxes(source, baseCount, this.ownBoxes);
    const active: Active[] = [];
    let touching = false;
    for (const obstacle of obstacles) {
      if (obstacle.count < 2) {
        continue;
      }
      const hard = radius + obstacle.radius + WIRE_GAP;
      const soft = hard + SOFT_ZONE;
      const reach = soft + REACH;
      // Segments of the obstacle that the wire can reach at all. Everything that follows looks
      // at these only: a crossing involves a handful of them, however long the other wire is.
      const reachSquared = reach * reach;
      const softSquared = soft * soft;
      const hardSquared = hard * hard;
      const other = obstacle.points;
      let from = Infinity;
      let to = -1;
      let first = Infinity;
      let last = -1;
      let low: Int16Array | null = null;
      let high: Int16Array | null = null;
      let engaged = false;
      const otherBoxes = obstacle.chunks ?? chunkBoxes(other, obstacle.count, this.plugBoxes);
      const otherChunks = Math.max(1, Math.ceil((obstacle.count - 1) / CHUNK));
      for (let own = 0; own < ownChunks; own += 1) {
        const o = own * 6;
        for (let chunk = 0; chunk < otherChunks; chunk += 1) {
          const c = chunk * 6;
          if (
            (ownBoxes[o + 3] as number) < (otherBoxes[c] as number) - reach ||
            (ownBoxes[o] as number) > (otherBoxes[c + 3] as number) + reach ||
            (ownBoxes[o + 4] as number) < (otherBoxes[c + 1] as number) - reach ||
            (ownBoxes[o + 1] as number) > (otherBoxes[c + 4] as number) + reach ||
            (ownBoxes[o + 5] as number) < (otherBoxes[c + 2] as number) - reach ||
            (ownBoxes[o + 2] as number) > (otherBoxes[c + 5] as number) + reach
          ) {
            continue;
          }
          const lastOwn = Math.min((own + 1) * CHUNK, baseCount - 1);
          const lastOther = Math.min((chunk + 1) * CHUNK, obstacle.count - 1);
          for (let i = own * CHUNK; i < lastOwn; i += 1) {
            const ax = source[3 * i] as number;
            const ay = source[3 * i + 1] as number;
            const az = source[3 * i + 2] as number;
            const bx = source[3 * i + 3] as number;
            const by = source[3 * i + 4] as number;
            const bz = source[3 * i + 5] as number;
            const mx = (ax + bx) / 2;
            const my = (ay + by) / 2;
            const mz = (az + bz) / 2;
            const half = Math.hypot(bx - ax, by - ay, bz - az) / 2;
            for (let j = chunk * CHUNK; j < lastOther; j += 1) {
              const cx = other[3 * j] as number;
              const cy = other[3 * j + 1] as number;
              const cz = other[3 * j + 2] as number;
              const ex = other[3 * j + 3] as number;
              const ey = other[3 * j + 4] as number;
              const ez = other[3 * j + 5] as number;
              // Cheap rejection: the two segments lie in balls that are too far apart.
              const gx = (cx + ex) / 2 - mx;
              const gy = (cy + ey) / 2 - my;
              const gz = (cz + ez) / 2 - mz;
              const far = half + reach + Math.max(Math.abs(ex - cx), Math.abs(ey - cy), Math.abs(ez - cz));
              if (gx * gx + gy * gy + gz * gz > far * far) {
                continue;
              }
              const d = segmentDistanceSquared(ax, ay, az, bx, by, bz, cx, cy, cz, ex, ey, ez);
              if (d < reachSquared) {
                from = Math.min(from, j);
                to = Math.max(to, j);
                first = Math.min(first, i);
                last = Math.max(last, i + 1);
                if (!low || !high) {
                  low = new Int16Array(baseCount).fill(-1);
                  high = new Int16Array(baseCount).fill(-1);
                }
                if (low[i] === -1 || j < (low[i] as number)) {
                  low[i] = j;
                }
                if (j > (high[i] as number)) {
                  high[i] = j;
                }
                if (d < softSquared) {
                  flags[i] = 1;
                  engaged = true;
                  if (d < hardSquared) {
                    touching = true;
                  }
                }
              }
            }
          }
        }
      }
      if (to < 0 || !low || !high) {
        continue;
      }
      // The box of the part of the obstacle that can be reached.
      const min: [number, number, number] = [Infinity, Infinity, Infinity];
      const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      for (let j = from; j <= to + 1; j += 1) {
        for (let axis = 0; axis < 3; axis += 1) {
          const value = other[3 * j + axis] as number;
          min[axis] = Math.min(min[axis] as number, value);
          max[axis] = Math.max(max[axis] as number, value);
        }
      }
      active.push({ obstacle, min, max, hard, soft, from, to, first, last, low, high, engaged, pushed: false });
    }
    if (!touching) {
      return null;
    }

    const spanStarts = this.refine(base, flags);
    this.measure();
    for (const entry of active) {
      // One sample to either side: the turn about an obstacle looks at the neighbours of a run.
      entry.first = Math.max((this.map[entry.first] as number) - 1, 0);
      entry.last = Math.min((this.map[entry.last] as number) + 1, this.count - 1);
    }

    for (let pass = 0; pass < PASSES; pass += 1) {
      let moved = false;
      for (const entry of active) {
        // An obstacle that is merely close by is only looked at again in the clean-up below.
        if (entry.engaged) {
          moved = this.giveWay(entry, floor) || moved;
        }
      }
      this.rest(floor);
      if (!moved) {
        break;
      }
    }
    for (let pass = 0; pass < CLEANUP_PASSES; pass += 1) {
      let moved = false;
      for (const entry of active) {
        moved = this.pushOut(entry, floor) || moved;
      }
      this.rest(floor);
      if (!moved) {
        break;
      }
    }

    let penetration = measurePenetration ? -Infinity : NaN;
    for (const entry of measurePenetration ? active : []) {
      for (let i = entry.first; i <= entry.last; i += 1) {
        if ((this.weight[i] as number) < 0.999 || !this.near(entry, i, entry.hard)) {
          continue;
        }
        this.closest(entry, i);
        if (this.foot.distance < Infinity) {
          penetration = Math.max(penetration, entry.hard - WIRE_GAP - this.foot.distance);
        }
      }
    }
    return {
      points: this.points,
      count: this.count,
      spanStarts,
      yieldedTo: Array.from(new Set(active.filter((entry) => entry.pushed).map((entry) => entry.obstacle.id))),
      penetration: penetration === -Infinity ? 0 : penetration,
    };
  }

  /**
   * Copies the path and adds samples where it comes near an obstacle, so that a short crossing is
   * not lost between two samples. The added samples lie on the existing segments: the shape of
   * the wire does not change here.
   */
  private refine(base: SeparationPath, flags: Uint8Array): number[] {
    const source = base.points;
    const baseCount = base.count;
    const lengths: number[] = [];
    let flaggedLength = 0;
    const wanted = (i: number): boolean =>
      flags[i] === 1 || (i > 0 && flags[i - 1] === 1) || (i < baseCount - 2 && flags[i + 1] === 1);
    for (let i = 0; i < baseCount - 1; i += 1) {
      const length = Math.hypot(
        (source[3 * i + 3] as number) - (source[3 * i] as number),
        (source[3 * i + 4] as number) - (source[3 * i + 1] as number),
        (source[3 * i + 5] as number) - (source[3 * i + 2] as number),
      );
      lengths.push(length);
      if (wanted(i)) {
        flaggedLength += length;
      }
    }
    const budget = Math.max(1, MAX_POINTS - baseCount - 8);
    const step = Math.max(MIN_STEP, flaggedLength / budget);
    const pieces: number[] = [];
    let total = 1;
    for (let i = 0; i < baseCount - 1; i += 1) {
      const count = wanted(i) ? Math.max(1, Math.ceil((lengths[i] as number) / step)) : 1;
      pieces.push(count);
      total += count;
    }
    if (this.points.length < total * 3) {
      this.points = new Float32Array(total * 3);
      this.arc = new Float32Array(total);
      this.weight = new Float32Array(total);
      this.distance = new Float32Array(total);
      this.baseOf = new Uint16Array(total);
    }
    const target = this.points;
    const map = this.map;
    map.length = 0;
    this.baseSegments = baseCount - 1;
    let at = 0;
    for (let i = 0; i < baseCount - 1; i += 1) {
      map.push(at);
      const count = pieces[i] as number;
      for (let k = 0; k < count; k += 1) {
        this.baseOf[at] = i;
        const t = k / count;
        for (let axis = 0; axis < 3; axis += 1) {
          const from = source[3 * i + axis] as number;
          const to = source[3 * i + 3 + axis] as number;
          target[3 * at + axis] = from + (to - from) * t;
        }
        at += 1;
      }
    }
    map.push(at);
    this.baseOf[at] = baseCount - 2;
    for (let axis = 0; axis < 3; axis += 1) {
      target[3 * at + axis] = source[3 * (baseCount - 1) + axis] as number;
    }
    this.count = at + 1;
    return base.spanStarts.map((index) => map[Math.min(Math.max(index, 0), baseCount - 1)] as number);
  }

  /** Length along the wire and, from it, how free every sample is to move. */
  private measure(): void {
    const points = this.points;
    this.arc[0] = 0;
    for (let i = 1; i < this.count; i += 1) {
      this.arc[i] =
        (this.arc[i - 1] as number) +
        Math.hypot(
          (points[3 * i] as number) - (points[3 * i - 3] as number),
          (points[3 * i + 1] as number) - (points[3 * i - 2] as number),
          (points[3 * i + 2] as number) - (points[3 * i - 1] as number),
        );
    }
    const total = this.arc[this.count - 1] as number;
    const fade = Math.min(END_FADE, total / 3);
    for (let i = 0; i < this.count; i += 1) {
      const fromEnd = Math.min(this.arc[i] as number, total - (this.arc[i] as number));
      this.weight[i] = fade > 1e-6 ? smooth(fromEnd / fade) : 0;
    }
  }

  private rest(floor: number): void {
    for (let i = 1; i < this.count - 1; i += 1) {
      if ((this.points[3 * i + 1] as number) < floor) {
        this.points[3 * i + 1] = floor;
      }
    }
  }

  private near(entry: Active, index: number, pad: number): boolean {
    const x = this.points[3 * index] as number;
    const y = this.points[3 * index + 1] as number;
    const z = this.points[3 * index + 2] as number;
    return !(
      x < entry.min[0] - pad ||
      x > entry.max[0] + pad ||
      y < entry.min[1] - pad ||
      y > entry.max[1] + pad ||
      z < entry.min[2] - pad ||
      z > entry.max[2] + pad
    );
  }

  /**
   * Closest point of an obstacle to sample `index`; the result is left in `this.foot`. Only the
   * part of the obstacle near the sample is searched (distance Infinity when there is none),
   * unless `everywhere` asks for all of the part the wire can reach.
   */
  private closest(entry: Active, index: number, everywhere = false): void {
    const obstacle = entry.obstacle;
    const foot = this.foot;
    let from = entry.from;
    let to = entry.to;
    if (!everywhere) {
      // The neighbouring segments as well: the sample may have been moved along the obstacle.
      const base = this.baseOf[index] as number;
      from = Infinity;
      to = -1;
      for (let b = Math.max(base - 1, 0); b <= Math.min(base + 1, this.baseSegments - 1); b += 1) {
        const low = entry.low[b] as number;
        if (low >= 0) {
          from = Math.min(from, low);
          to = Math.max(to, entry.high[b] as number);
        }
      }
      if (to < 0) {
        foot.distance = Infinity;
        return;
      }
    }
    const px = this.points[3 * index] as number;
    const py = this.points[3 * index + 1] as number;
    const pz = this.points[3 * index + 2] as number;
    const other = obstacle.points;
    let best = Infinity;
    for (let j = from; j <= to; j += 1) {
      const ax = other[3 * j] as number;
      const ay = other[3 * j + 1] as number;
      const az = other[3 * j + 2] as number;
      const dx = (other[3 * j + 3] as number) - ax;
      const dy = (other[3 * j + 4] as number) - ay;
      const dz = (other[3 * j + 5] as number) - az;
      const lengthSquared = dx * dx + dy * dy + dz * dz;
      if (lengthSquared < 1e-12) {
        continue;
      }
      const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / lengthSquared));
      const qx = ax + dx * t;
      const qy = ay + dy * t;
      const qz = az + dz * t;
      const d = (px - qx) * (px - qx) + (py - qy) * (py - qy) + (pz - qz) * (pz - qz);
      if (d < best) {
        best = d;
        const inverse = 1 / Math.sqrt(lengthSquared);
        foot.x = qx;
        foot.y = qy;
        foot.z = qz;
        foot.ux = dx * inverse;
        foot.uy = dy * inverse;
        foot.uz = dz * inverse;
      }
    }
    foot.distance = Math.sqrt(best);
  }

  /**
   * Describes where a sample is relative to the obstacle point in `this.foot`: sideways (angle 0
   * or pi), above (pi / 2) or below. The result is left in `this.frame`.
   */
  private across(index: number): void {
    const foot = this.foot;
    const frame = this.frame;
    const { ux, uy, uz } = foot;
    // "Sideways" is horizontal; an upright obstacle (a plug that stands in its socket) has no
    // above and below, every direction across it is sideways.
    let lx = uz;
    let ly = 0;
    let lz = -ux;
    if (Math.abs(uy) > 0.999) {
      lx = 1 - ux * ux;
      ly = -ux * uy;
      lz = -ux * uz;
    }
    const norm = 1 / Math.hypot(lx, ly, lz);
    lx *= norm;
    ly *= norm;
    lz *= norm;
    frame.lx = lx;
    frame.ly = ly;
    frame.lz = lz;
    frame.vx = uy * lz - uz * ly;
    frame.vy = uz * lx - ux * lz;
    frame.vz = ux * ly - uy * lx;
    const ex = (this.points[3 * index] as number) - foot.x;
    const ey = (this.points[3 * index + 1] as number) - foot.y;
    const ez = (this.points[3 * index + 2] as number) - foot.z;
    frame.axial = ex * ux + ey * uy + ez * uz;
    const side = ex * lx + ey * ly + ez * lz;
    const rise = ex * frame.vx + ey * frame.vy + ez * frame.vz;
    frame.radial = Math.hypot(side, rise);
    frame.angle = frame.radial > 1e-4 ? Math.atan2(rise, side) : NaN;
  }

  /**
   * Leads the wire around one obstacle. Every stretch that touches the obstacle is turned about
   * it from the side on which the wire arrives to the side on which it leaves: a wire that stays
   * on one side comes to lie next to the obstacle, a wire that changes sides climbs over it.
   */
  private giveWay(entry: Active, floor: number): boolean {
    const { hard, soft } = entry;
    const distance = this.distance;
    for (let i = entry.first; i <= entry.last; i += 1) {
      if (!this.near(entry, i, soft)) {
        distance[i] = Infinity;
        continue;
      }
      this.closest(entry, i);
      distance[i] = this.foot.distance;
    }
    let moved = false;
    let i = entry.first;
    const count = entry.last + 1;
    while (i < count) {
      if ((distance[i] as number) >= soft) {
        i += 1;
        continue;
      }
      const first = i;
      let last = i;
      let deepest = i;
      while (last + 1 < count && (distance[last + 1] as number) < soft) {
        last += 1;
        if ((distance[last] as number) < (distance[deepest] as number)) {
          deepest = last;
        }
      }
      i = last + 1;
      if ((distance[deepest] as number) < hard - 1e-3) {
        moved = this.turn(entry, first, last, deepest, floor) || moved;
      }
    }
    return moved;
  }

  private turn(entry: Active, first: number, last: number, deepest: number, floor: number): boolean {
    const { hard, soft } = entry;
    const points = this.points;
    const frame = this.frame;
    const foot = this.foot;
    const before = Math.max(first - 1, 0);
    const after = Math.min(last + 1, this.count - 1);
    this.closest(entry, before, true);
    this.across(before);
    let arriving = frame.angle;
    this.closest(entry, after, true);
    this.across(after);
    let leaving = frame.angle;
    if (Number.isNaN(arriving)) {
      arriving = leaving;
    }
    if (Number.isNaN(leaving)) {
      leaving = arriving;
    }
    if (Number.isNaN(arriving)) {
      arriving = 0;
      leaving = 0;
    }

    // The short way round, unless it leads through the bench; a wire that changes sides goes
    // over the obstacle rather than under it.
    this.closest(entry, deepest, true);
    this.across(deepest);
    const axisHeight = foot.y;
    const lift = frame.vy;
    const sideLift = frame.ly;
    const clear = (sweep: number): boolean => {
      for (let k = 0; k <= 8; k += 1) {
        const angle = arriving + (sweep * k) / 8;
        if (axisHeight + hard * (Math.cos(angle) * sideLift + Math.sin(angle) * lift) < floor - 0.05) {
          return false;
        }
      }
      return true;
    };
    let sweep = wrapAngle(leaving - arriving);
    const other = sweep > 0 ? sweep - TWO_PI : sweep + TWO_PI;
    if (!clear(sweep)) {
      if (clear(other)) {
        sweep = other;
      }
    } else if (Math.abs(sweep) > 0.95 * Math.PI && clear(other)) {
      const height = (value: number): number => Math.sin(arriving + value / 2) * lift + Math.cos(arriving + value / 2) * sideLift;
      if (height(other) > height(sweep)) {
        sweep = other;
      }
    }

    const from = this.arc[before] as number;
    const length = Math.max((this.arc[after] as number) - from, 1e-6);
    let moved = false;
    for (let index = first; index <= last; index += 1) {
      const weight = this.weight[index] as number;
      if (weight <= 0) {
        continue;
      }
      this.closest(entry, index);
      this.across(index);
      const blend = smooth((soft - foot.distance) / (soft - hard));
      if (blend <= 0) {
        continue;
      }
      const ideal = arriving + (sweep * ((this.arc[index] as number) - from)) / length;
      const needed = Math.sqrt(Math.max(0, hard * hard - frame.axial * frame.axial));
      const radial = frame.radial + blend * Math.max(0, needed - frame.radial);
      const angle = Number.isNaN(frame.angle) ? ideal : frame.angle + blend * wrapAngle(ideal - frame.angle);
      const cos = Math.cos(angle) * radial;
      const sin = Math.sin(angle) * radial;
      const tx = foot.x + foot.ux * frame.axial + frame.lx * cos + frame.vx * sin;
      const ty = foot.y + foot.uy * frame.axial + frame.ly * cos + frame.vy * sin;
      const tz = foot.z + foot.uz * frame.axial + frame.lz * cos + frame.vz * sin;
      const dx = (tx - (points[3 * index] as number)) * weight;
      const dy = (ty - (points[3 * index + 1] as number)) * weight;
      const dz = (tz - (points[3 * index + 2] as number)) * weight;
      if (dx * dx + dy * dy + dz * dz > 1e-6) {
        points[3 * index] = (points[3 * index] as number) + dx;
        points[3 * index + 1] = (points[3 * index + 1] as number) + dy;
        points[3 * index + 2] = (points[3 * index + 2] as number) + dz;
        moved = true;
      }
    }
    if (moved) {
      entry.pushed = true;
    }
    return moved;
  }

  /** Pushes samples that still touch an obstacle straight out of it. */
  private pushOut(entry: Active, floor: number): boolean {
    const { hard } = entry;
    const points = this.points;
    const frame = this.frame;
    const foot = this.foot;
    let moved = false;
    for (let index = Math.max(entry.first, 1); index <= Math.min(entry.last, this.count - 2); index += 1) {
      const weight = this.weight[index] as number;
      if (weight <= 0 || !this.near(entry, index, hard)) {
        continue;
      }
      this.closest(entry, index);
      if (foot.distance >= hard - 0.02) {
        continue;
      }
      this.across(index);
      const needed = Math.sqrt(Math.max(0, hard * hard - frame.axial * frame.axial));
      const push = (needed - frame.radial) * weight;
      if (push <= 1e-4) {
        continue;
      }
      let dx: number;
      let dy: number;
      let dz: number;
      if (Number.isNaN(frame.angle)) {
        // On the centre line: upwards, or sideways off an upright obstacle.
        const upright = frame.vy < 0.2;
        dx = upright ? frame.lx : frame.vx;
        dy = upright ? frame.ly : frame.vy;
        dz = upright ? frame.lz : frame.vz;
      } else {
        const cos = Math.cos(frame.angle);
        const sin = Math.sin(frame.angle);
        dx = frame.lx * cos + frame.vx * sin;
        dy = frame.ly * cos + frame.vy * sin;
        dz = frame.lz * cos + frame.vz * sin;
      }
      if (dy < 0 && (points[3 * index + 1] as number) + dy * push < floor) {
        // The bench is in the way: sideways instead.
        dy = 0;
        const flat = Math.hypot(dx, dz);
        if (flat < 1e-3) {
          dx = frame.lx;
          dz = frame.lz;
        } else {
          dx /= flat;
          dz /= flat;
        }
      }
      points[3 * index] = (points[3 * index] as number) + dx * push;
      points[3 * index + 1] = (points[3 * index + 1] as number) + dy * push;
      points[3 * index + 2] = (points[3 * index + 2] as number) + dz * push;
      moved = true;
    }
    if (moved) {
      entry.pushed = true;
    }
    return moved;
  }
}
