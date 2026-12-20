import { Vector3 } from 'three';

/**
 * Shape of a flexible jumper wire.
 *
 * The centre line is a C1-continuous chain of cubic Hermite spans that
 *  - leaves each connector straight along its exit direction,
 *  - passes exactly through every user-defined routing point,
 *  - arcs more or less depending on the wire's curvature (slack) value.
 *
 * This module is pure geometry. It knows nothing about pins, nets or rendering, and a wire
 * path never has any influence on electrical connectivity.
 */

export interface WirePathEnd {
  /** Point where the conductor meets the connection point. */
  position: Vector3;
  /** Unit direction in which the wire leaves the connection point, or null for a loose end. */
  exit: Vector3 | null;
  /** Length of the straight, rigid connector part along the exit direction. */
  stub: number;
}

export interface WirePathInput {
  start: WirePathEnd;
  end: WirePathEnd;
  /** Routing points between start and end. */
  waypoints: readonly Vector3[];
  /** 0 = taut, 1 = very slack. */
  curvature: number;
  /**
   * Points the wire is led through right after its start and right before its end, to keep it
   * clear of the component it is attached to. They shape the first and the last span of the
   * route; they are not routing points and never show up in `spanStarts`.
   */
  startGuide?: Vector3 | null;
  endGuide?: Vector3 | null;
}

export interface WirePathOptions {
  /** Target length of one sampled segment. */
  segmentLength: number;
  maxSegments: number;
  minSegmentsPerSpan?: number;
}

export interface WirePathResult {
  /** Sampled centre line, XYZ triplets. Only the first `count` points are valid. */
  points: Float32Array;
  count: number;
  /** For every span the index of its first sample, plus the index of the last sample. */
  spanStarts: number[];
  /** Approximate length of the flexible part in millimetres. */
  length: number;
  /** Resolved exit directions (loose ends get one derived from the route). */
  startExit: Vector3;
  endExit: Vector3;
  /** First and last point of the flexible part (end of the connector stubs). */
  startTip: Vector3;
  endTip: Vector3;
}

const FALLBACK_EXIT = new Vector3(1, 0, 0);
const MIN_TANGENT = 2;
const MAX_TANGENT = 160;

export function looseExit(from: Vector3, towards: Vector3, target: Vector3): Vector3 {
  target.set(towards.x - from.x, 0, towards.z - from.z);
  if (target.lengthSq() < 1e-6) {
    return target.copy(FALLBACK_EXIT);
  }
  return target.normalize();
}

export class WirePathSampler {
  private points = new Float32Array(3 * 65);
  private readonly keys: Vector3[] = [];
  private readonly tangents: Vector3[] = [];
  private readonly startExit = new Vector3();
  private readonly endExit = new Vector3();
  private readonly startTip = new Vector3();
  private readonly endTip = new Vector3();
  private readonly scratch = new Vector3();
  private readonly guideTangentA = new Vector3();
  private readonly guideTangentB = new Vector3();

  /** Samples the wire path. The returned arrays are reused by the next call. */
  sample(input: WirePathInput, options: WirePathOptions): WirePathResult {
    const curvature = Math.min(1, Math.max(0, Number.isFinite(input.curvature) ? input.curvature : 0));
    const waypointCount = input.waypoints.length;
    const firstNeighbour = waypointCount > 0 ? (input.waypoints[0] as Vector3) : input.end.position;
    const lastNeighbour = waypointCount > 0 ? (input.waypoints[waypointCount - 1] as Vector3) : input.start.position;

    if (input.start.exit) {
      this.startExit.copy(input.start.exit);
    } else {
      looseExit(input.start.position, firstNeighbour, this.startExit);
    }
    if (input.end.exit) {
      this.endExit.copy(input.end.exit);
    } else {
      looseExit(input.end.position, lastNeighbour, this.endExit);
    }
    this.startTip.copy(input.start.position).addScaledVector(this.startExit, input.start.stub);
    this.endTip.copy(input.end.position).addScaledVector(this.endExit, input.end.stub);

    // Key points: stub tips, guide points and routing points.
    const startGuide = input.startGuide ?? null;
    const endGuide = input.endGuide ?? null;
    const keyCount = waypointCount + 2 + (startGuide ? 1 : 0) + (endGuide ? 1 : 0);
    while (this.keys.length < keyCount) {
      this.keys.push(new Vector3());
      this.tangents.push(new Vector3());
    }
    // Index of the key at which every span of the route begins, and the keys that are guides.
    const routeKeys: number[] = [0];
    const guideKeys: number[] = [];
    let keyIndex = 0;
    (this.keys[keyIndex] as Vector3).copy(this.startTip);
    if (startGuide) {
      keyIndex += 1;
      (this.keys[keyIndex] as Vector3).copy(startGuide);
      guideKeys.push(keyIndex);
    }
    for (let index = 0; index < waypointCount; index += 1) {
      keyIndex += 1;
      (this.keys[keyIndex] as Vector3).copy(input.waypoints[index] as Vector3);
      routeKeys.push(keyIndex);
    }
    if (endGuide) {
      keyIndex += 1;
      (this.keys[keyIndex] as Vector3).copy(endGuide);
      guideKeys.push(keyIndex);
    }
    (this.keys[keyCount - 1] as Vector3).copy(this.endTip);

    // Tangents.
    const endGain = 0.35 + 0.9 * curvature;
    const innerGain = 0.5 * (0.6 + 0.8 * curvature);
    const firstChord = (this.keys[0] as Vector3).distanceTo(this.keys[1] as Vector3);
    const lastChord = (this.keys[keyCount - 1] as Vector3).distanceTo(this.keys[keyCount - 2] as Vector3);
    (this.tangents[0] as Vector3)
      .copy(this.startExit)
      .multiplyScalar(Math.min(MAX_TANGENT, Math.max(MIN_TANGENT, firstChord * endGain)));
    (this.tangents[keyCount - 1] as Vector3)
      .copy(this.endExit)
      .multiplyScalar(-Math.min(MAX_TANGENT, Math.max(MIN_TANGENT, lastChord * endGain)));
    for (let index = 1; index < keyCount - 1; index += 1) {
      const tangent = (this.tangents[index] as Vector3).subVectors(this.keys[index + 1] as Vector3, this.keys[index - 1] as Vector3);
      if (guideKeys.includes(index)) {
        // A guide point sits close to one end of the wire and far from the other. Its tangent is
        // kept as a direction; each of the two spans it joins scales it to its own length (below).
        if (tangent.lengthSq() > 1e-12) {
          tangent.normalize();
        }
      } else {
        tangent.multiplyScalar(innerGain);
      }
    }
    const guideGain = 0.6 + 0.8 * curvature;

    // Distribute samples over the spans proportionally to their chord length.
    const spanCount = keyCount - 1;
    const minPerSpan = options.minSegmentsPerSpan ?? 4;
    const segmentsPerSpan: number[] = [];
    let totalSegments = 0;
    for (let span = 0; span < spanCount; span += 1) {
      const chord = (this.keys[span] as Vector3).distanceTo(this.keys[span + 1] as Vector3);
      const estimated = chord * (1 + 0.6 * curvature);
      const segments = Math.max(minPerSpan, Math.ceil(estimated / Math.max(options.segmentLength, 0.25)));
      segmentsPerSpan.push(segments);
      totalSegments += segments;
    }
    const budget = Math.max(options.maxSegments, spanCount * minPerSpan);
    if (totalSegments > budget) {
      const scale = budget / totalSegments;
      totalSegments = 0;
      for (let span = 0; span < spanCount; span += 1) {
        const segments = Math.max(minPerSpan, Math.floor((segmentsPerSpan[span] as number) * scale));
        segmentsPerSpan[span] = segments;
        totalSegments += segments;
      }
    }

    const pointCount = totalSegments + 1;
    if (this.points.length < pointCount * 3) {
      this.points = new Float32Array(Math.ceil(pointCount * 1.5) * 3);
    }
    const points = this.points;
    const spanStarts: number[] = [];
    let cursor = 0;
    let length = 0;
    let previousX = 0;
    let previousY = 0;
    let previousZ = 0;

    for (let span = 0; span < spanCount; span += 1) {
      const p0 = this.keys[span] as Vector3;
      const p1 = this.keys[span + 1] as Vector3;
      let m0 = this.tangents[span] as Vector3;
      let m1 = this.tangents[span + 1] as Vector3;
      if (guideKeys.length > 0) {
        const reach = p0.distanceTo(p1) * guideGain;
        if (guideKeys.includes(span)) {
          m0 = this.guideTangentA.copy(m0).multiplyScalar(reach);
        }
        if (guideKeys.includes(span + 1)) {
          m1 = this.guideTangentB.copy(m1).multiplyScalar(reach);
        }
      }
      const segments = segmentsPerSpan[span] as number;
      // Neighbouring spans share the sample at the key point between them. A span of the route
      // begins at the start tip and at every routing point, not at a guide point.
      if (routeKeys.includes(span)) {
        spanStarts.push(span === 0 ? 0 : cursor - 1);
      }
      const firstStep = span === 0 ? 0 : 1;
      for (let step = firstStep; step <= segments; step += 1) {
        const t = step / segments;
        const t2 = t * t;
        const t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1;
        const h10 = t3 - 2 * t2 + t;
        const h01 = -2 * t3 + 3 * t2;
        const h11 = t3 - t2;
        const x = h00 * p0.x + h10 * m0.x + h01 * p1.x + h11 * m1.x;
        const y = h00 * p0.y + h10 * m0.y + h01 * p1.y + h11 * m1.y;
        const z = h00 * p0.z + h10 * m0.z + h01 * p1.z + h11 * m1.z;
        points[cursor * 3] = x;
        points[cursor * 3 + 1] = y;
        points[cursor * 3 + 2] = z;
        if (cursor > 0) {
          length += Math.hypot(x - previousX, y - previousY, z - previousZ);
        }
        previousX = x;
        previousY = y;
        previousZ = z;
        cursor += 1;
      }
    }
    spanStarts.push(cursor - 1);

    return {
      points,
      count: cursor,
      spanStarts,
      length,
      startExit: this.startExit,
      endExit: this.endExit,
      startTip: this.startTip,
      endTip: this.endTip,
    };
  }

  /** Reads sample `index` of the last result into `target`. */
  pointAt(index: number, target: Vector3 = this.scratch): Vector3 {
    return target.set(
      this.points[index * 3] as number,
      this.points[index * 3 + 1] as number,
      this.points[index * 3 + 2] as number,
    );
  }
}
