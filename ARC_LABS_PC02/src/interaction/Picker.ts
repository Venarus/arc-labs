import { Ray, Vector3 } from 'three';
import type { CameraController } from '../camera/CameraController';
import type { InstancePoseStore } from '../components/InstancePoseStore';
import type { ResolvedPin } from '../components/resolvedDefinition';
import type { PinReference } from '../shared/contract';

/**
 * Ray picking against instance metadata.
 *
 * Picking works on the collision volumes and pin positions of the component definitions,
 * transformed by the effective instance poses. It is independent of how instances are drawn
 * (instanced or individual meshes) and of the graphics quality, and it needs no GPU access.
 * With a few hundred instances a brute-force pass over oriented boxes is far cheaper than a
 * triangle-level raycast, so no acceleration structure is used here.
 */

export interface ComponentHit {
  componentId: string;
  /** Distance from the ray origin in millimetres. */
  distance: number;
  point: Vector3;
}

export interface PinHit {
  pin: PinReference;
  resolved: ResolvedPin;
  /** World position of the pin's wire anchor. */
  position: Vector3;
  /** World direction of the pin. */
  direction: Vector3;
  /** Perpendicular distance between the pick ray and the pin in millimetres. */
  distance: number;
  rayDistance: number;
}

export interface PinPickOptions {
  /** Pick radius in CSS pixels. */
  tolerancePx: number;
  /** Smallest pick radius in millimetres, regardless of zoom. */
  minTolerance: number;
  filter?: (pin: PinReference, resolved: ResolvedPin) => boolean;
  /** Nearest solid surface along the ray; pins far behind it are ignored. */
  occluder?: ComponentHit | null;
}

const OCCLUSION_MARGIN_MM = 4;

export class Picker {
  private readonly localRay = new Ray();
  private readonly point = new Vector3();
  private readonly world = new Vector3();
  private readonly origin = new Vector3();
  private readonly projected = { x: 0, y: 0, visible: false };

  constructor(
    private readonly poses: InstancePoseStore,
    private readonly camera: CameraController,
  ) {}

  /** Builds the pick ray for a normalized device coordinate. */
  rayFromNdc(ndcX: number, ndcY: number, target: Ray = new Ray()): Ray {
    return this.camera.getRay(ndcX, ndcY, target);
  }

  /** Nearest component instance hit by the ray. */
  pickComponent(ray: Ray, ignore?: ReadonlySet<string>): ComponentHit | null {
    let best: ComponentHit | null = null;
    for (const pose of this.poses.values()) {
      const definition = pose.definition;
      if (!definition || ignore?.has(pose.id)) {
        continue;
      }
      this.origin.setFromMatrixPosition(pose.matrix);
      const reach = definition.boundingRadius + 1;
      if (ray.distanceSqToPoint(this.origin) > reach * reach) {
        continue;
      }
      const inverse = this.poses.inverseOf(pose.id);
      if (!inverse) {
        continue;
      }
      this.localRay.copy(ray).applyMatrix4(inverse);
      for (const box of definition.collisionBoxes) {
        if (!this.localRay.intersectBox(box.box, this.point)) {
          continue;
        }
        this.world.copy(this.point).applyMatrix4(pose.matrix);
        const distance = this.world.distanceTo(ray.origin);
        if (!best || distance < best.distance) {
          best = best ?? { componentId: pose.id, distance, point: new Vector3() };
          best.componentId = pose.id;
          best.distance = distance;
          best.point.copy(this.world);
        }
      }
    }
    return best;
  }

  /** Connection point closest to the ray within a screen-space tolerance. */
  pickPin(ray: Ray, options: PinPickOptions): PinHit | null {
    let best: PinHit | null = null;
    let bestScore = Infinity;
    const occluder = options.occluder ?? null;
    for (const pose of this.poses.values()) {
      const definition = pose.definition;
      if (!definition || definition.pins.length === 0) {
        continue;
      }
      this.origin.setFromMatrixPosition(pose.matrix);
      const reach = definition.boundingRadius + 8;
      if (ray.distanceSqToPoint(this.origin) > reach * reach) {
        continue;
      }
      for (const pin of definition.pins) {
        this.world.copy(pin.wireAnchor).applyMatrix4(pose.matrix);
        const rayDistance = this.point.subVectors(this.world, ray.origin).dot(ray.direction);
        if (rayDistance <= 0) {
          continue;
        }
        const distanceSquared = ray.distanceSqToPoint(this.world);
        // Cheap rejection before the per-pin tolerance is computed.
        if (distanceSquared > 400) {
          continue;
        }
        const tolerance = Math.max(options.minTolerance, options.tolerancePx * this.camera.worldUnitsPerPixel(this.world));
        const distance = Math.sqrt(distanceSquared);
        if (distance > tolerance) {
          continue;
        }
        if (occluder && occluder.componentId !== pose.id && rayDistance > occluder.distance + OCCLUSION_MARGIN_MM) {
          continue;
        }
        const reference: PinReference = { componentId: pose.id, pinId: pin.id };
        if (options.filter && !options.filter(reference, pin)) {
          continue;
        }
        // Prefer pins close to the ray; break ties in favour of the one nearer to the camera.
        const score = distance / tolerance + rayDistance * 1e-5;
        if (score < bestScore) {
          bestScore = score;
          best = {
            pin: reference,
            resolved: pin,
            position: this.world.clone(),
            direction: pin.direction.clone().transformDirection(pose.matrix),
            distance,
            rayDistance,
          };
        }
      }
    }
    return best;
  }

  /** Intersection of the ray with the horizontal plane at height `y`. */
  pickHorizontalPlane(ray: Ray, y: number, target: Vector3 = new Vector3()): Vector3 | null {
    const denominator = ray.direction.y;
    if (Math.abs(denominator) < 1e-6) {
      return null;
    }
    const t = (y - ray.origin.y) / denominator;
    if (t < 0 || !Number.isFinite(t)) {
      return null;
    }
    return target.copy(ray.direction).multiplyScalar(t).add(ray.origin);
  }

  /**
   * Intersection of the ray with the vertical plane through `through` that faces the camera.
   * Used for dragging along the vertical axis.
   */
  pickVerticalPlane(ray: Ray, through: Vector3, target: Vector3 = new Vector3()): Vector3 | null {
    const normal = this.camera.getViewDirection(this.point);
    normal.y = 0;
    if (normal.lengthSq() < 1e-6) {
      return null;
    }
    normal.normalize();
    const denominator = ray.direction.dot(normal);
    if (Math.abs(denominator) < 1e-6) {
      return null;
    }
    const t = this.world.subVectors(through, ray.origin).dot(normal) / denominator;
    if (t < 0 || !Number.isFinite(t)) {
      return null;
    }
    return target.copy(ray.direction).multiplyScalar(t).add(ray.origin);
  }

  /** IDs of instances whose bounds centre projects into a viewport rectangle (CSS pixels). */
  componentsInRect(left: number, top: number, right: number, bottom: number): string[] {
    const result: string[] = [];
    for (const pose of this.poses.values()) {
      const definition = pose.definition;
      if (!definition) {
        continue;
      }
      definition.localBounds.getCenter(this.world).applyMatrix4(pose.matrix);
      const screen = this.camera.projectToViewport(this.world, this.projected);
      if (screen.visible && screen.x >= left && screen.x <= right && screen.y >= top && screen.y <= bottom) {
        result.push(pose.id);
      }
    }
    return result;
  }
}
