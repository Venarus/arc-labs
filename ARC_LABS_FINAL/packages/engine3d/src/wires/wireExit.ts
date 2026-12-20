import { Box3, Vector3 } from 'three';
import type { Matrix4 } from 'three';
import type { ResolvedDefinition } from '../components/resolvedDefinition';

/**
 * Keeps a wire out of the body of the component it is attached to.
 *
 * A wire that is clipped or soldered to a contact (a lead, a pad, a terminal) has no connector
 * that fixes its direction. The pin direction of a definition says how the contact is mounted
 * - a pad points at the board below it, the stud of a battery points away from the cell - and
 * is therefore no reliable answer to "which way is free". These functions answer that question
 * from the volume of the component: a wire leaves a contact the way that leads out of the body
 * soonest, and where its path would still cut through the body it is led around the edge.
 *
 * Pure geometry. Nothing here has any influence on electrical connectivity.
 */

/** Body volumes are shrunk by this much, so that a contact on the surface counts as outside. */
const SURFACE_TOLERANCE = 0.05;
/** A wire end never points at the bench more steeply than this (y component of the direction). */
const MIN_EXIT_Y = -0.25;
/** Elevation of the sideways candidates: a wire that leaves a low contact rises off the bench. */
const SIDE_ELEVATION = (35 * Math.PI) / 180;
const SIDE_COUNT = 8;
/** Rays are followed this far; nothing in the library is larger. */
const RAY_LENGTH = 2000;

const scratchBox = new Box3();
const scratchOrigin = new Vector3();
const scratchDirection = new Vector3();
const scratchCandidate = new Vector3();
const scratchCentre = new Vector3();
const scratchOutward = new Vector3();
const scratchPoint = new Vector3();

/** The volumes of a definition a wire must not cut through: its bodies, without the pins. */
function bodyBoxes(definition: ResolvedDefinition): Box3[] {
  const bodies = definition.collisionBoxes.filter((entry) => entry.role === 'body').map((entry) => entry.box);
  return bodies.length > 0 ? bodies : [definition.localBounds];
}

/** Length of the part of a ray that lies inside a box, both in the local space of the box. */
function lengthInside(box: Box3, origin: Vector3, direction: Vector3): number {
  let near = 0;
  let far = RAY_LENGTH;
  for (const axis of ['x', 'y', 'z'] as const) {
    const low = box.min[axis] + SURFACE_TOLERANCE;
    const high = box.max[axis] - SURFACE_TOLERANCE;
    if (low >= high) {
      return 0;
    }
    const from = origin[axis];
    const step = direction[axis];
    if (Math.abs(step) < 1e-9) {
      if (from <= low || from >= high) {
        return 0;
      }
      continue;
    }
    const a = (low - from) / step;
    const b = (high - from) / step;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near >= far) {
      return 0;
    }
  }
  return far - near;
}

/**
 * Length in millimetres of the way a wire would travel through the body of its own component
 * when it left the point `anchor` (world space) in the direction `exit` (world space, unit).
 */
export function travelThroughBody(
  definition: ResolvedDefinition,
  inverse: Matrix4,
  anchor: Vector3,
  exit: Vector3,
): number {
  const origin = scratchOrigin.copy(anchor).applyMatrix4(inverse);
  const direction = scratchDirection.copy(exit).transformDirection(inverse);
  let total = 0;
  for (const box of bodyBoxes(definition)) {
    total += lengthInside(box, origin, direction);
  }
  return total;
}

/**
 * Chooses the direction in which a clipped wire leaves a contact.
 *
 * Candidates are the pin axis in both senses, straight up, and eight sideways directions that
 * rise off the bench. The one with the shortest way through the body wins; a direction that
 * points at the bench is never used. With equal ways the pin axis is preferred, then the
 * direction that points away from the middle of the body.
 *
 * @param anchor World position of the contact.
 * @param pinDirection World direction of the pin (unit).
 * @param target Receives the chosen direction (world space, unit).
 * @returns Length of the way through the body that remains in the chosen direction.
 */
export function chooseClipExit(
  definition: ResolvedDefinition,
  matrix: Matrix4,
  inverse: Matrix4,
  anchor: Vector3,
  pinDirection: Vector3,
  target: Vector3,
): number {
  // Horizontal direction from the middle of the body to the contact, to prefer "outwards".
  const centre = definition.localBounds.getCenter(scratchCentre).applyMatrix4(matrix);
  const outward = scratchOutward.set(anchor.x - centre.x, 0, anchor.z - centre.z);
  const hasOutward = outward.lengthSq() > 1e-4;
  if (hasOutward) {
    outward.normalize();
  }

  let best = Infinity;
  let bestTravel = 0;
  const consider = (candidate: Vector3, bias: number): void => {
    if (candidate.y < MIN_EXIT_Y) {
      return;
    }
    const travel = travelThroughBody(definition, inverse, anchor, candidate);
    const cost = travel + bias;
    if (cost < best - 1e-6) {
      best = cost;
      bestTravel = travel;
      target.copy(candidate);
    }
  };

  consider(scratchCandidate.copy(pinDirection).negate(), 0);
  consider(scratchCandidate.copy(pinDirection), 0.01);
  consider(scratchCandidate.set(0, 1, 0), 0.2);
  const horizontal = Math.cos(SIDE_ELEVATION);
  const vertical = Math.sin(SIDE_ELEVATION);
  for (let index = 0; index < SIDE_COUNT; index += 1) {
    const angle = (index / SIDE_COUNT) * Math.PI * 2;
    scratchCandidate.set(Math.cos(angle) * horizontal, vertical, Math.sin(angle) * horizontal);
    const away = hasOutward ? scratchCandidate.x * outward.x + scratchCandidate.z * outward.z : 0;
    consider(scratchCandidate, 0.5 - 0.3 * away);
  }
  if (best === Infinity) {
    // Every candidate points at the bench (a contact that looks straight down): go up.
    target.set(0, 1, 0);
    bestTravel = travelThroughBody(definition, inverse, anchor, target);
  }
  return bestTravel;
}

function insideAny(boxes: readonly Box3[], point: Vector3): boolean {
  for (const box of boxes) {
    if (
      point.x > box.min.x + SURFACE_TOLERANCE &&
      point.x < box.max.x - SURFACE_TOLERANCE &&
      point.y > box.min.y + SURFACE_TOLERANCE &&
      point.y < box.max.y - SURFACE_TOLERANCE &&
      point.z > box.min.z + SURFACE_TOLERANCE &&
      point.z < box.max.z - SURFACE_TOLERANCE
    ) {
      return true;
    }
  }
  return false;
}

/** True when a point (world space) lies inside the body of a component. */
export function pointInsideBody(definition: ResolvedDefinition, inverse: Matrix4, point: Vector3): boolean {
  return insideAny(bodyBoxes(definition), scratchPoint.copy(point).applyMatrix4(inverse));
}

/**
 * True when a sampled wire path runs through the body of a component.
 *
 * @param points XYZ triplets in world space.
 * @param from Index of the first sample that is tested.
 * @param to Index one past the last sample that is tested.
 */
export function pathEntersBody(
  definition: ResolvedDefinition,
  inverse: Matrix4,
  points: Float32Array,
  from: number,
  to: number,
): boolean {
  const boxes = bodyBoxes(definition);
  for (let index = from; index < to; index += 1) {
    if (insideAny(boxes, scratchPoint.fromArray(points, index * 3).applyMatrix4(inverse))) {
      return true;
    }
  }
  return false;
}

type Axis = 'x' | 'y' | 'z';
const AXES: readonly Axis[] = ['x', 'y', 'z'];

/**
 * A point that leads a wire around the edge of the body it starts on.
 *
 * The wire leaves the face of the body that its exit direction points through. Seen on that
 * face, the guide point lies where the straight way to the next point of the route crosses the
 * edge of the face, a little outside the edge and a little above the face. A wire from the top
 * of a battery to a breadboard next to it runs over the top, drops over the edge and hangs down
 * outside the cell instead of cutting through its corner.
 *
 * @param anchor World position where the wire path starts.
 * @param exit World direction in which the wire leaves (unit).
 * @param next World position of the next point of the route.
 * @param clearance Distance the wire keeps from the edge, in millimetres.
 * @param target Receives the guide point (world space).
 * @returns false when no guide point is needed: the next point lies over the same face.
 */
export function edgeGuidePoint(
  definition: ResolvedDefinition,
  matrix: Matrix4,
  inverse: Matrix4,
  anchor: Vector3,
  exit: Vector3,
  next: Vector3,
  clearance: number,
  target: Vector3,
): boolean {
  const box = scratchBox.makeEmpty();
  for (const body of bodyBoxes(definition)) {
    box.union(body);
  }
  const origin = scratchOrigin.copy(anchor).applyMatrix4(inverse);
  const direction = scratchDirection.copy(exit).transformDirection(inverse);
  const goal = scratchPoint.copy(next).applyMatrix4(inverse);

  // The face the wire leaves through: the axis its exit direction follows most.
  let normal: Axis = 'y';
  for (const axis of AXES) {
    if (Math.abs(direction[axis]) > Math.abs(direction[normal])) {
      normal = axis;
    }
  }
  const sign = direction[normal] >= 0 ? 1 : -1;
  const [u, v] = AXES.filter((axis) => axis !== normal) as [Axis, Axis];

  const du = goal[u] - origin[u];
  const dv = goal[v] - origin[v];
  const distance = Math.hypot(du, dv);
  if (distance < 1e-3) {
    return false;
  }
  const stepU = du / distance;
  const stepV = dv / distance;
  // Where the way to the goal leaves the face, widened by the clearance.
  let reach = Infinity;
  for (const [axis, step] of [
    [u, stepU],
    [v, stepV],
  ] as const) {
    if (Math.abs(step) < 1e-9) {
      continue;
    }
    const edge = step > 0 ? box.max[axis] + clearance : box.min[axis] - clearance;
    reach = Math.min(reach, (edge - origin[axis]) / step);
  }
  if (!Number.isFinite(reach) || reach <= 0 || reach >= distance) {
    return false;
  }
  const face = sign > 0 ? box.max[normal] : box.min[normal];
  target[u] = origin[u] + stepU * reach;
  target[v] = origin[v] + stepV * reach;
  target[normal] = Math.max(sign * origin[normal], sign * face + clearance) * sign;
  target.applyMatrix4(matrix);
  return true;
}
