import { Box3, Matrix4, Vector3 } from 'three';
import type { PinReference, Transform3D } from '../shared/contract';
import { composeTransform } from '../shared/math';
import type { ResolvedDefinition, ResolvedPin } from './resolvedDefinition';

/**
 * World-space poses of all component instances.
 *
 * Every instance has an authoritative matrix that comes from the project snapshot. During an
 * interactive operation (dragging, rotating, placing) a temporary override matrix can be set;
 * overrides are purely visual and disappear as soon as the operation ends. Everything that
 * depends on poses - pin positions, wire endpoints, collision volumes, highlights - reads the
 * effective matrix from here, so all of them follow a moving component consistently.
 */

export interface InstancePose {
  readonly id: string;
  definition: ResolvedDefinition | undefined;
  /** Matrix from the authoritative project snapshot. */
  readonly base: Matrix4;
  /** Effective matrix (override when present, otherwise base). */
  readonly matrix: Matrix4;
  overridden: boolean;
  /** Incremented whenever the effective matrix changes. */
  version: number;
}

export type PoseListener = (id: string, reason: 'set' | 'override' | 'remove') => void;

const scratchCorner = new Vector3();

export class InstancePoseStore {
  private readonly poses = new Map<string, InstancePose>();
  private readonly inverses = new Map<string, { version: number; matrix: Matrix4 }>();
  private readonly listeners = new Set<PoseListener>();

  /** Sets the authoritative transform of an instance. An active override stays in effect. */
  set(id: string, definition: ResolvedDefinition | undefined, transform: Transform3D): InstancePose {
    let pose = this.poses.get(id);
    if (!pose) {
      pose = { id, definition, base: new Matrix4(), matrix: new Matrix4(), overridden: false, version: 0 };
      this.poses.set(id, pose);
    }
    pose.definition = definition;
    composeTransform(transform, pose.base);
    if (!pose.overridden) {
      pose.matrix.copy(pose.base);
      pose.version += 1;
    }
    this.emit(id, 'set');
    return pose;
  }

  remove(id: string): void {
    if (this.poses.delete(id)) {
      this.inverses.delete(id);
      this.emit(id, 'remove');
    }
  }

  clear(): void {
    const ids = Array.from(this.poses.keys());
    this.poses.clear();
    this.inverses.clear();
    for (const id of ids) {
      this.emit(id, 'remove');
    }
  }

  get(id: string): InstancePose | undefined {
    return this.poses.get(id);
  }

  has(id: string): boolean {
    return this.poses.has(id);
  }

  get size(): number {
    return this.poses.size;
  }

  values(): IterableIterator<InstancePose> {
    return this.poses.values();
  }

  /** Temporarily replaces the effective matrix of an instance. */
  setOverride(id: string, matrix: Matrix4): void {
    const pose = this.poses.get(id);
    if (!pose) {
      return;
    }
    pose.matrix.copy(matrix);
    pose.overridden = true;
    pose.version += 1;
    this.emit(id, 'override');
  }

  clearOverride(id: string): void {
    const pose = this.poses.get(id);
    if (!pose || !pose.overridden) {
      return;
    }
    pose.matrix.copy(pose.base);
    pose.overridden = false;
    pose.version += 1;
    this.emit(id, 'override');
  }

  clearAllOverrides(): void {
    for (const pose of this.poses.values()) {
      if (pose.overridden) {
        this.clearOverride(pose.id);
      }
    }
  }

  hasOverrides(): boolean {
    for (const pose of this.poses.values()) {
      if (pose.overridden) {
        return true;
      }
    }
    return false;
  }

  /** Inverse of the effective matrix, cached per pose version. */
  inverseOf(id: string): Matrix4 | undefined {
    const pose = this.poses.get(id);
    if (!pose) {
      return undefined;
    }
    let cached = this.inverses.get(id);
    if (!cached) {
      cached = { version: -1, matrix: new Matrix4() };
      this.inverses.set(id, cached);
    }
    if (cached.version !== pose.version) {
      cached.matrix.copy(pose.matrix).invert();
      cached.version = pose.version;
    }
    return cached.matrix;
  }

  resolvePin(reference: PinReference): { pose: InstancePose; pin: ResolvedPin } | undefined {
    const pose = this.poses.get(reference.componentId);
    const pin = pose?.definition?.pinById.get(reference.pinId);
    return pose && pin ? { pose, pin } : undefined;
  }

  /** World position of a pin's mating point, or null when the pin cannot be resolved. */
  pinWorldPosition(reference: PinReference, target: Vector3 = new Vector3()): Vector3 | null {
    const resolved = this.resolvePin(reference);
    return resolved ? target.copy(resolved.pin.position).applyMatrix4(resolved.pose.matrix) : null;
  }

  /** World position where a wire attaches to a pin. */
  wireAnchorWorldPosition(reference: PinReference, target: Vector3 = new Vector3()): Vector3 | null {
    const resolved = this.resolvePin(reference);
    return resolved ? target.copy(resolved.pin.wireAnchor).applyMatrix4(resolved.pose.matrix) : null;
  }

  /** World direction of a pin (unit vector). */
  pinWorldDirection(reference: PinReference, target: Vector3 = new Vector3()): Vector3 | null {
    const resolved = this.resolvePin(reference);
    return resolved ? target.copy(resolved.pin.direction).transformDirection(resolved.pose.matrix) : null;
  }

  /** World-space axis aligned bounds of an instance (from the definition's local bounds). */
  worldBounds(id: string, target: Box3 = new Box3()): Box3 | null {
    const pose = this.poses.get(id);
    if (!pose || !pose.definition) {
      return null;
    }
    const local = pose.definition.localBounds;
    target.makeEmpty();
    for (let index = 0; index < 8; index += 1) {
      scratchCorner
        .set(
          index & 1 ? local.max.x : local.min.x,
          index & 2 ? local.max.y : local.min.y,
          index & 4 ? local.max.z : local.min.z,
        )
        .applyMatrix4(pose.matrix);
      target.expandByPoint(scratchCorner);
    }
    return target;
  }

  subscribe(listener: PoseListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(id: string, reason: 'set' | 'override' | 'remove'): void {
    for (const listener of this.listeners) {
      listener(id, reason);
    }
  }
}
