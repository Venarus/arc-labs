import { Box3, Vector3 } from 'three';
import type { Matrix4 } from 'three';
import type { InstancePose } from '../components/InstancePoseStore';

/** Mechanical clearance only. Never add a pin, net, or a serialized routing point here. */
const AIR_GAP = 0.2; // mm outside the insulation
const TURN_ROOM = 2.4; // mm for rounding a detour
const AXES = ['x', 'y', 'z'] as const;
const aLocal = new Vector3();
const bLocal = new Vector3();
const aSample = new Vector3();
const bSample = new Vector3();
const range = { enter: 0, leave: 1 };

interface Body {
  owner: string;
  local: Box3;
  world: Box3;
  matrix: Matrix4;
  inverse: Matrix4;
  /** Local displacement equivalent to one world mm normal to each pair of faces. */
  units: Vector3;
}

/** Continuous swept segment test, including end caps; works even for a sub-sample-sized part. */
function touches(body: Body, a: Vector3, b: Vector3, pad: number): boolean {
  for (const axis of AXES) {
    if (Math.max(a[axis], b[axis]) < body.world.min[axis] - pad || Math.min(a[axis], b[axis]) > body.world.max[axis] + pad) return false;
  }
  aLocal.copy(a).applyMatrix4(body.inverse);
  bLocal.copy(b).applyMatrix4(body.inverse);
  let enter = 0;
  let leave = 1;
  for (const axis of AXES) {
    const padding = pad * body.units[axis];
    const lo = body.local.min[axis] - padding;
    const hi = body.local.max[axis] + padding;
    const origin = aLocal[axis];
    const step = bLocal[axis] - origin;
    if (Math.abs(step) < 1e-10) {
      if (origin < lo || origin > hi) return false;
    } else {
      const t0 = (lo - origin) / step;
      const t1 = (hi - origin) / step;
      enter = Math.max(enter, Math.min(t0, t1));
      leave = Math.min(leave, Math.max(t0, t1));
      if (enter > leave) return false;
    }
  }
  range.enter = enter;
  range.leave = leave;
  return true;
}

function clear(bodies: readonly Body[], a: Vector3, b: Vector3, pad: number): boolean {
  return !bodies.some((body) => touches(body, a, b, pad));
}

/** Top/side edge guides in the part's frame, not the corners of its world AABB. */
function addGuides(nodes: Vector3[], body: Body, a: Vector3, b: Vector3, pad: number, floor: number): void {
  const box = body.local.clone();
  const extra = body.units.clone().multiplyScalar(pad + TURN_ROOM);
  box.min.sub(extra);
  box.max.add(extra);
  const probes = [a.clone().applyMatrix4(body.inverse), b.clone().applyMatrix4(body.inverse)];
  if (touches(body, a, b, pad)) {
    probes.push(aLocal.clone().lerp(bLocal, range.enter), aLocal.clone().lerp(bLocal, range.leave));
  }
  const append = (p: Vector3): void => {
    p.applyMatrix4(body.matrix);
    if (p.y >= floor && !nodes.some((q) => q.distanceToSquared(p) < 0.000001)) nodes.push(p);
  };
  for (const probe of probes) {
    probe.clamp(box.min, box.max);
    for (const axis of ['y', 'x', 'z'] as const) {
      for (const face of [box.max, box.min]) {
        const p = probe.clone();
        p[axis] = face[axis];
        append(p);
      }
    }
  }
  for (let mask = 0; mask < 8; mask += 1) {
    append(new Vector3(mask & 1 ? box.max.x : box.min.x, mask & 2 ? box.max.y : box.min.y, mask & 4 ? box.max.z : box.min.z));
  }
}

/** Shortest visible chain through the guide set. Euclidean distance is an admissible A* heuristic. */
function shortestChain(nodes: Vector3[], known: Body[], pad: number): Vector3[] | null {
  const distance = new Float64Array(nodes.length).fill(Infinity);
  const parent = new Int32Array(nodes.length).fill(-1);
  const closed = new Uint8Array(nodes.length);
  const goal = nodes[1]!;
  const heuristic = nodes.map((p) => p.distanceTo(goal));
  distance[0] = 0;
  for (;;) {
    let best = Infinity;
    let index = -1;
    for (let i = 0; i < nodes.length; i += 1) {
      const estimate = distance[i]! + heuristic[i]!;
      if (!closed[i] && estimate < best) {
        best = estimate;
        index = i;
      }
    }
    if (index < 0) return null;
    if (index === 1) {
      const chain: Vector3[] = [];
      for (let at = 1; at !== -1; at = parent[at]!) chain.push(nodes[at]!);
      return chain.reverse();
    }
    closed[index] = 1;
    for (let i = 0; i < nodes.length; i += 1) {
      if (closed[i]) continue;
      const cost = distance[index]! + nodes[index]!.distanceTo(nodes[i]!);
      if (cost + 1e-8 < distance[i]! && clear(known, nodes[index]!, nodes[i]!, pad)) {
        distance[i] = cost;
        parent[i] = index;
      }
    }
  }
}

/** Round bends only when the actual rendered chords still clear every body. */
function rounded(chain: Vector3[], bodies: readonly Body[], pad: number): Vector3[] {
  const path = [chain[0]!];
  for (let i = 1; i < chain.length - 1; i += 1) {
    const corner = chain[i]!;
    const before = chain[i - 1]!;
    const after = chain[i + 1]!;
    const left = corner.distanceTo(before);
    const right = corner.distanceTo(after);
    let trim = Math.min(10, left * 0.4, right * 0.4);
    let accepted = false;
    while (trim >= 0.25 && !accepted) {
      const start = corner.clone().lerp(before, trim / left);
      const end = corner.clone().lerp(after, trim / right);
      const arc = [start];
      for (let step = 1; step <= 4; step += 1) {
        const t = step / 4;
        arc.push(start.clone().multiplyScalar((1 - t) ** 2).addScaledVector(corner, 2 * t * (1 - t)).addScaledVector(end, t * t));
      }
      accepted = arc.every((p, j) => clear(bodies, j === 0 ? path[path.length - 1]! : arc[j - 1]!, p, pad));
      if (accepted) path.push(...arc);
      trim *= 0.5;
    }
    if (!accepted) path.push(corner);
  }
  path.push(chain[chain.length - 1]!);
  return path;
}

/** Only the bodies that actually block a candidate contribute nodes to the search. */
function detour(a: Vector3, b: Vector3, all: readonly Body[], pad: number, floor: number, affected: Set<string>): Vector3[] | null {
  let path: Vector3[] | null = [a, b];
  const known: Body[] = [];
  const nodes = [a, b];
  for (let pass = 0; path && pass < 8; pass += 1) {
    const corridor = new Box3().setFromPoints(path).expandByScalar(pad);
    const near = all.filter((body) => corridor.intersectsBox(body.world));
    const blocked = near.filter((body) => path!.some((p, i) => i > 0 && touches(body, path![i - 1]!, p, pad)));
    for (const body of blocked) affected.add(body.owner);
    if (blocked.length === 0) return path;
    // A sealed fixed contact cannot be moved. Report the unresolved span rather than making up a pin position.
    if (blocked.some((body) => touches(body, a, a, pad) || touches(body, b, b, pad))) return null;
    if (known.length + blocked.length > 8 || blocked.some((body) => known.includes(body))) break;
    for (const body of blocked) {
      known.push(body);
      addGuides(nodes, body, a, b, pad, floor);
    }
    path = shortestChain(nodes, known, pad);
  }
  // Bounded-work fallback for a dense row of parts: clear the entire swept vertical corridor.
  let height = Math.max(a.y, b.y);
  for (const body of all) {
    if (body.world.max.x >= Math.min(a.x, b.x) - pad && body.world.min.x <= Math.max(a.x, b.x) + pad &&
        body.world.max.z >= Math.min(a.z, b.z) - pad && body.world.min.z <= Math.max(a.z, b.z) + pad) {
      height = Math.max(height, body.world.max.y + pad + TURN_ROOM);
      affected.add(body.owner);
    }
  }
  const over = [a, new Vector3(a.x, height, a.z), new Vector3(b.x, height, b.z), b];
  return over.every((p, i) => i === 0 || clear(all, over[i - 1]!, p, pad)) ? over : null;
}

interface RoutedPath {
  points: Float32Array;
  count: number;
  spanStarts: readonly number[];
  blocked?: boolean;
}

/** Scene-local body cache. Changes are processed once per pose, not once per wire per animation frame. */
export class WireObstacles {
  private readonly perInstance = new Map<string, Body[]>();
  private list: Body[] | null = null;

  replace(id: string, pose: InstancePose | undefined): Box3 {
    const changed = new Box3();
    for (const body of this.perInstance.get(id) ?? []) changed.union(body.world);
    this.list = null;
    if (!pose?.definition) {
      this.perInstance.delete(id);
      return changed;
    }
    const matrix = pose.matrix.clone();
    const inverse = matrix.clone().invert();
    const e = inverse.elements;
    const units = new Vector3(Math.hypot(e[0], e[4], e[8]), Math.hypot(e[1], e[5], e[9]), Math.hypot(e[2], e[6], e[10]));
    const solids = pose.definition.collisionBoxes.filter((entry) => entry.role === 'body').map((entry) => entry.box);
    if (!solids.length) solids.push(pose.definition.localBounds);
    this.perInstance.set(id, solids.map((local) => {
      const world = local.clone().applyMatrix4(matrix);
      changed.union(world);
      return { owner: id, local, world, inverse, units, matrix };
    }));
    return changed;
  }

  private get all(): Body[] {
    return this.list ??= Array.from(this.perInstance.values()).flat();
  }

  clear(): void {
    this.perInstance.clear();
    this.list = null;
  }

  intersectsSegment(id: string, a: Vector3, b: Vector3, radius: number): boolean {
    const bodies = this.perInstance.get(id);
    return bodies !== undefined && !clear(bodies, a, b, radius + AIR_GAP);
  }

  intersectsPolyline(id: string, points: Float32Array, count: number, radius: number): boolean {
    const bodies = this.perInstance.get(id);
    if (!bodies) return false;
    for (let i = 1; i < count; i += 1) {
      aSample.fromArray(points, 3 * (i - 1));
      bSample.fromArray(points, 3 * i);
      if (!clear(bodies, aSample, bSample, radius + AIR_GAP)) return true;
    }
    return false;
  }

  /** A loose connector or user waypoint covered by a part rests on it; electrical pins never move. */
  lift(a: Vector3, b: Vector3, radius: number, affected?: Set<string>): number {
    const pad = radius + AIR_GAP;
    const start = a.clone();
    const end = b.clone();
    // Each rise clears at least one body for good, even in a stack of overlapping boxes.
    for (;;) {
      let dy = 0;
      for (const body of this.all) {
        if (touches(body, start, end, pad)) {
          dy = Math.max(dy, body.world.max.y + pad + 0.15 - Math.min(start.y, end.y));
          affected?.add(body.owner);
        }
      }
      if (dy <= 0) return start.y - a.y;
      start.y += dy;
      end.y += dy;
    }
  }

  route(base: RoutedPath, radius: number, searchBounds: Box3, affected: Set<string>, startOwner?: string, endOwner?: string): RoutedPath {
    const pad = radius + AIR_GAP;
    const nearby = this.all.filter((body) => body.world.intersectsBox(searchBounds));
    if (!nearby.length) return base;
    const { points, count, spanStarts } = base;
    const pointAt = (i: number): Vector3 => new Vector3().fromArray(points, 3 * i);
    // Only the initial departure from / final arrival into a recessed *own* contact is exempt.
    // All other bodies and any later re-entry into the host are tested normally.
    const approach = new Map<Body, [number, number]>();
    for (const body of nearby) {
      let prefix = 0;
      let suffix = count - 1;
      if (body.owner === startOwner) {
        while (prefix < spanStarts[1]! && touches(body, aSample.fromArray(points, 3 * prefix), aSample, pad)) prefix += 1;
      }
      if (body.owner === endOwner) {
        while (suffix > spanStarts[spanStarts.length - 2]! && touches(body, aSample.fromArray(points, 3 * suffix), aSample, pad)) suffix -= 1;
      }
      if (prefix || suffix < count - 1) approach.set(body, [prefix, suffix]);
    }
    const replacements: Array<{ first: number; last: number; path: Vector3[] }> = [];
    let blocked = false;
    for (let span = 0; span < spanStarts.length - 1; span += 1) {
      const start = spanStarts[span]!;
      const end = spanStarts[span + 1]!;
      let firstHit = end;
      let lastHit = start;
      for (let i = start; i < end; i += 1) {
        aSample.fromArray(points, 3 * i);
        bSample.fromArray(points, 3 * (i + 1));
        if (nearby.some((body) => {
          const dock = approach.get(body);
          if (dock && (i < dock[0] || i >= dock[1])) return false;
          if (!touches(body, aSample, bSample, pad)) return false;
          affected.add(body.owner);
          return true;
        })) {
          firstHit = Math.min(firstHit, i);
          lastHit = i + 1;
        }
      }
      if (firstHit >= lastHit) continue;
      // Preserve the connector tangents and unaffected cable. Leave room for a gradual bend on both sides.
      let first = firstHit;
      let last = lastHit;
      const leftHit = pointAt(firstHit);
      const rightHit = pointAt(lastHit);
      const runway = Math.min(50, 12 + leftHit.distanceTo(rightHit) * 0.45);
      while (first > start + 1 && pointAt(first).distanceTo(leftHit) < runway) first -= 1;
      while (last < end - 1 && pointAt(last).distanceTo(rightHit) < runway) last += 1;
      for (const [prefix, suffix] of approach.values()) {
        if (first < prefix && prefix <= firstHit) first = prefix;
        if (last > suffix && suffix >= lastHit) last = suffix;
      }
      const path = detour(pointAt(first), pointAt(last), this.all, pad, radius + 0.05, affected);
      if (!path) {
        blocked = true;
        continue;
      }
      // Round both joins to the undisturbed curve too, without consuming an authored waypoint.
      if (first > start && clear(this.all, pointAt(first - 1), path[0]!, pad)) path.unshift(pointAt(--first));
      if (last < end && clear(this.all, path[path.length - 1]!, pointAt(last + 1), pad)) path.push(pointAt(++last));
      const corridor = new Box3().setFromPoints(path).expandByScalar(pad);
      const candidates = this.all.filter((body) => corridor.intersectsBox(body.world));
      replacements.push({ first, last, path: rounded(path, candidates, pad) });
    }
    if (!replacements.length) return blocked ? { ...base, blocked } : base;
    // Remap the user span boundaries so picking/handles refer to the same authored waypoints.
    const out: number[] = [];
    const mapped: number[] = [];
    let cursor = 0;
    let span = 0;
    let replace = 0;
    for (let i = 0; i < count; i += 1) {
      if (spanStarts[span] === i) {
        mapped.push(cursor);
        span += 1;
      }
      const patch = replacements[replace];
      if (patch?.first === i) {
        // Write all but the final point; the next iteration handles a shared span boundary.
        for (const p of patch.path.slice(0, -1)) {
          out.push(p.x, p.y, p.z);
          cursor += 1;
        }
        i = patch.last - 1;
        replace += 1;
      } else {
        out.push(points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!);
        cursor += 1;
      }
    }
    return { points: new Float32Array(out), count: cursor, spanStarts: mapped, blocked };
  }
}
