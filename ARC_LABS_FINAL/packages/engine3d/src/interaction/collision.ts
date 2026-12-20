import { Box3, Vector3 } from 'three';
import type { Matrix4 } from 'three';
import type { InstancePoseStore } from '../components/InstancePoseStore';
import type { ResolvedCollisionBox, ResolvedDefinition } from '../components/resolvedDefinition';

/**
 * Geometric collision detection between component instances.
 *
 * Components are approximated by oriented boxes taken from the definition metadata
 * (`collision`, falling back to `bounds`). Two kinds of overlap are distinguished:
 *
 * - blocking collision: two "body" volumes interpenetrate by more than a small tolerance,
 * - intentional contact: a "pin" volume enters the host it is being plugged into, or two
 *   surfaces merely touch (penetration within the tolerance).
 *
 * Collision results only gate placement. They never create or remove electrical connections.
 */

export interface OrientedBox {
  readonly center: Vector3;
  /** Unit axes of the box in world space. */
  readonly axes: [Vector3, Vector3, Vector3];
  /** Half extents along the axes in millimetres. */
  readonly half: [number, number, number];
  role: 'body' | 'pin';
}

/** Default interpenetration in millimetres that is still treated as surfaces touching. */
export const CONTACT_TOLERANCE_MM = 0.12;

const scratchT = new Vector3();
const scratchAxis = new Vector3();
const EPSILON = 1e-9;

export function createOrientedBox(): OrientedBox {
  return {
    center: new Vector3(),
    axes: [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)],
    half: [0, 0, 0],
    role: 'body',
  };
}

/** Builds the world-space oriented box of a local collision box under an instance matrix. */
export function orientedBoxFrom(matrix: Matrix4, box: ResolvedCollisionBox, target: OrientedBox = createOrientedBox()): OrientedBox {
  target.center.copy(box.center).applyMatrix4(matrix);
  const elements = matrix.elements;
  const halfLocal = [box.halfSize.x, box.halfSize.y, box.halfSize.z];
  for (let axis = 0; axis < 3; axis += 1) {
    const vector = target.axes[axis] as Vector3;
    vector.set(elements[axis * 4] as number, elements[axis * 4 + 1] as number, elements[axis * 4 + 2] as number);
    const scale = vector.length();
    if (scale > EPSILON) {
      vector.multiplyScalar(1 / scale);
    }
    target.half[axis] = (halfLocal[axis] as number) * scale;
  }
  target.role = box.role;
  return target;
}

function projectedRadius(box: OrientedBox, axis: Vector3): number {
  return (
    box.half[0] * Math.abs(axis.dot(box.axes[0])) +
    box.half[1] * Math.abs(axis.dot(box.axes[1])) +
    box.half[2] * Math.abs(axis.dot(box.axes[2]))
  );
}

/**
 * Separating axis test for two oriented boxes.
 * @returns the penetration depth in millimetres (positive = overlapping by at least that much
 *          along every axis) or a negative value (-gap) when the boxes are separated.
 */
export function orientedBoxPenetration(a: OrientedBox, b: OrientedBox): number {
  scratchT.subVectors(b.center, a.center);
  let minimumOverlap = Infinity;

  const testAxis = (axis: Vector3): boolean => {
    const overlap = projectedRadius(a, axis) + projectedRadius(b, axis) - Math.abs(scratchT.dot(axis));
    if (overlap < minimumOverlap) {
      minimumOverlap = overlap;
    }
    return overlap >= 0;
  };

  for (let index = 0; index < 3; index += 1) {
    if (!testAxis(a.axes[index] as Vector3)) {
      return minimumOverlap;
    }
  }
  for (let index = 0; index < 3; index += 1) {
    if (!testAxis(b.axes[index] as Vector3)) {
      return minimumOverlap;
    }
  }
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      scratchAxis.crossVectors(a.axes[i] as Vector3, b.axes[j] as Vector3);
      const lengthSquared = scratchAxis.lengthSq();
      if (lengthSquared < 1e-8) {
        continue;
      }
      scratchAxis.multiplyScalar(1 / Math.sqrt(lengthSquared));
      if (!testAxis(scratchAxis)) {
        return minimumOverlap;
      }
    }
  }
  return minimumOverlap;
}

const scratchCorner = new Vector3();

/** World-space axis aligned bounds of a definition's local bounds under a matrix. */
export function worldBoundsOf(definition: ResolvedDefinition, matrix: Matrix4, target: Box3 = new Box3()): Box3 {
  const local = definition.localBounds;
  target.makeEmpty();
  for (let index = 0; index < 8; index += 1) {
    scratchCorner
      .set(
        index & 1 ? local.max.x : local.min.x,
        index & 2 ? local.max.y : local.min.y,
        index & 4 ? local.max.z : local.min.z,
      )
      .applyMatrix4(matrix);
    target.expandByPoint(scratchCorner);
  }
  return target;
}

export interface MovingBody {
  id: string;
  definition: ResolvedDefinition;
  /** Proposed world matrix. */
  matrix: Matrix4;
}

export interface CollisionHit {
  movingId: string;
  otherId: string;
  /** Penetration depth in millimetres. */
  depth: number;
}

export interface CollisionQuery {
  moving: readonly MovingBody[];
  /**
   * Pairs "plugId|hostId" that are (about to be) mated. Pin volumes of the plug are allowed
   * to enter the host.
   */
  mates?: ReadonlySet<string>;
  tolerance?: number;
}

export function matePairKey(plugId: string, hostId: string): string {
  return `${plugId}|${hostId}`;
}

interface CachedBody {
  version: number;
  bounds: Box3;
  boxes: OrientedBox[];
}

/** Collision queries of proposed poses against the current poses of all other instances. */
export class CollisionWorld {
  private readonly cache = new Map<string, CachedBody>();
  private readonly movingBounds = new Box3();
  private readonly movingBoxes: OrientedBox[] = [];
  /** Number of oriented box pair tests performed by the last query (diagnostics). */
  lastPairTests = 0;

  constructor(private readonly poses: InstancePoseStore) {
    poses.subscribe((id, reason) => {
      if (reason === 'remove') {
        this.cache.delete(id);
      }
    });
  }

  private staticBody(id: string): CachedBody | null {
    const pose = this.poses.get(id);
    if (!pose || !pose.definition) {
      return null;
    }
    let cached = this.cache.get(id);
    if (!cached) {
      cached = { version: -1, bounds: new Box3(), boxes: [] };
      this.cache.set(id, cached);
    }
    if (cached.version !== pose.version) {
      const definition = pose.definition;
      worldBoundsOf(definition, pose.matrix, cached.bounds);
      cached.boxes.length = definition.collisionBoxes.length;
      definition.collisionBoxes.forEach((box, index) => {
        cached.boxes[index] = orientedBoxFrom(pose.matrix, box, cached.boxes[index] ?? createOrientedBox());
      });
      cached.version = pose.version;
    }
    return cached;
  }

  /** Returns the first blocking collision of the proposed poses, or null when the placement is free. */
  findBlocking(query: CollisionQuery): CollisionHit | null {
    const tolerance = query.tolerance ?? CONTACT_TOLERANCE_MM;
    const movingIds = new Set(query.moving.map((body) => body.id));
    const mates = query.mates;
    this.lastPairTests = 0;

    for (const body of query.moving) {
      const bounds = worldBoundsOf(body.definition, body.matrix, this.movingBounds);
      const collisionBoxes = body.definition.collisionBoxes;
      let movingReady = false;

      for (const pose of this.poses.values()) {
        if (movingIds.has(pose.id)) {
          continue;
        }
        const other = this.staticBody(pose.id);
        if (!other || !bounds.intersectsBox(other.bounds)) {
          continue;
        }
        if (!movingReady) {
          this.movingBoxes.length = collisionBoxes.length;
          collisionBoxes.forEach((box, index) => {
            this.movingBoxes[index] = orientedBoxFrom(body.matrix, box, this.movingBoxes[index] ?? createOrientedBox());
          });
          movingReady = true;
        }
        const movingIsPlug = mates?.has(matePairKey(body.id, pose.id)) ?? false;
        const otherIsPlug = mates?.has(matePairKey(pose.id, body.id)) ?? false;
        for (let i = 0; i < collisionBoxes.length; i += 1) {
          const movingBox = this.movingBoxes[i] as OrientedBox;
          if (movingIsPlug && movingBox.role === 'pin') {
            continue;
          }
          for (const otherBox of other.boxes) {
            if (otherIsPlug && otherBox.role === 'pin') {
              continue;
            }
            this.lastPairTests += 1;
            const depth = orientedBoxPenetration(movingBox, otherBox);
            if (depth > tolerance) {
              return { movingId: body.id, otherId: pose.id, depth };
            }
          }
        }
      }
    }
    return null;
  }

  clear(): void {
    this.cache.clear();
  }
}
