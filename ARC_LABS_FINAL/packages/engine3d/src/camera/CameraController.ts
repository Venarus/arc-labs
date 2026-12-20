import { MathUtils, OrthographicCamera, PerspectiveCamera, Quaternion, Ray, Sphere, Vector3 } from 'three';
import type { Box3, Camera } from 'three';
import type { CameraState } from '../shared/contract';

/**
 * Orbit camera of the engineering viewport.
 *
 * The camera is fully described by an orbit state (target, distance, azimuth, polar angle,
 * projection). All navigation operations edit that state, which is then sanitized and clamped
 * before it is applied, so invalid or unstable camera poses cannot occur:
 * no NaN values, no flipping over the pole, no travelling below the work surface and no
 * unlimited zoom or pan.
 */

export type ProjectionMode = 'perspective' | 'orthographic';
/**
 * Standard views. "side" and "right" are the same view (from +X); "back" and "left" look from
 * -Z and -X. A view from below does not exist: the camera never goes under the work surface.
 */
export type ViewPreset = 'top' | 'front' | 'side' | 'right' | 'back' | 'left' | 'isometric' | 'perspective';

export interface CameraLimits {
  minDistance: number;
  maxDistance: number;
  /** Largest polar angle in radians. PI / 2 keeps the camera at or above the work surface. */
  maxPolar: number;
  /** Largest horizontal distance of the orbit target from the workspace origin. */
  targetRadius: number;
  minTargetY: number;
  maxTargetY: number;
}

export interface CameraSensitivity {
  orbit: number;
  pan: number;
  zoom: number;
}

export interface AnimateOptions {
  animate?: boolean;
  /** Animation duration in milliseconds. */
  duration?: number;
}

export const CAMERA_FOV_DEGREES = 38;
export const MIN_SENSITIVITY = 0.2;
export const MAX_SENSITIVITY = 3;

export const DEFAULT_CAMERA_STATE: Readonly<CameraState> = Object.freeze({
  projection: 'perspective',
  target: Object.freeze({ x: 0, y: 8, z: 0 }),
  distance: 430,
  azimuth: 28,
  polar: 54,
});

export const DEFAULT_CAMERA_LIMITS: Readonly<CameraLimits> = Object.freeze({
  minDistance: 12,
  maxDistance: 6000,
  maxPolar: Math.PI / 2,
  targetRadius: 3000,
  minTargetY: 0,
  maxTargetY: 800,
});

const ISOMETRIC_POLAR = Math.acos(1 / Math.sqrt(3));
const VIEW_ANGLES: Readonly<Record<ViewPreset, { azimuth: number; polar: number }>> = {
  top: { azimuth: 0, polar: 0 },
  front: { azimuth: 0, polar: Math.PI / 2 },
  side: { azimuth: Math.PI / 2, polar: Math.PI / 2 },
  right: { azimuth: Math.PI / 2, polar: Math.PI / 2 },
  back: { azimuth: Math.PI, polar: Math.PI / 2 },
  left: { azimuth: -Math.PI / 2, polar: Math.PI / 2 },
  isometric: { azimuth: Math.PI / 4, polar: ISOMETRIC_POLAR },
  perspective: {
    azimuth: MathUtils.degToRad(DEFAULT_CAMERA_STATE.azimuth),
    polar: MathUtils.degToRad(DEFAULT_CAMERA_STATE.polar),
  },
};

/** Angle above which panning moves in the screen plane instead of along the work surface. */
const GROUND_PAN_MAX_POLAR = MathUtils.degToRad(78);
const ORBIT_RADIANS_PER_VIEWPORT = Math.PI * 1.2;

interface OrbitState {
  projection: ProjectionMode;
  target: Vector3;
  distance: number;
  azimuth: number;
  polar: number;
}

interface Animation {
  from: OrbitState;
  to: OrbitState;
  startedAt: number | null;
  duration: number;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function wrapAngle(angle: number): number {
  let wrapped = angle % (Math.PI * 2);
  if (wrapped > Math.PI) {
    wrapped -= Math.PI * 2;
  } else if (wrapped <= -Math.PI) {
    wrapped += Math.PI * 2;
  }
  return wrapped;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function cloneState(state: OrbitState): OrbitState {
  return { ...state, target: state.target.clone() };
}

export type CameraListener = () => void;

export class CameraController {
  readonly perspective = new PerspectiveCamera(CAMERA_FOV_DEGREES, 1, 1, 20000);
  readonly orthographic = new OrthographicCamera(-1, 1, 1, -1, -20000, 40000);
  readonly limits: CameraLimits = { ...DEFAULT_CAMERA_LIMITS };
  readonly sensitivity: CameraSensitivity = { orbit: 1, pan: 1, zoom: 1 };

  private state: OrbitState;
  private home: CameraState = { ...DEFAULT_CAMERA_STATE, target: { ...DEFAULT_CAMERA_STATE.target } };
  private animation: Animation | null = null;
  private width = 1;
  private height = 1;
  private readonly listeners = new Set<CameraListener>();

  private readonly offset = new Vector3();
  private readonly yaw = new Quaternion();
  private readonly pitch = new Quaternion();
  private readonly orientation = new Quaternion();
  private readonly scratchA = new Vector3();
  private readonly scratchB = new Vector3();
  private readonly scratchC = new Vector3();
  private readonly sphere = new Sphere();
  private readonly zoomRay = new Ray();

  constructor(initial: CameraState = DEFAULT_CAMERA_STATE) {
    this.state = this.sanitize(this.fromSerialized(initial));
    this.apply();
  }

  /** The camera that matches the current projection mode. */
  get camera(): Camera {
    return this.state.projection === 'perspective' ? this.perspective : this.orthographic;
  }

  get projection(): ProjectionMode {
    return this.state.projection;
  }

  get distance(): number {
    return this.state.distance;
  }

  get target(): Vector3 {
    return this.state.target;
  }

  get isAnimating(): boolean {
    return this.animation !== null;
  }

  get viewportWidth(): number {
    return this.width;
  }

  get viewportHeight(): number {
    return this.height;
  }

  subscribe(listener: CameraListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setViewport(width: number, height: number): void {
    const nextWidth = Math.max(1, Math.floor(finiteOr(width, 1)));
    const nextHeight = Math.max(1, Math.floor(finiteOr(height, 1)));
    if (nextWidth === this.width && nextHeight === this.height) {
      return;
    }
    this.width = nextWidth;
    this.height = nextHeight;
    this.apply();
  }

  /** Serializable camera state (millimetres and degrees). */
  getState(): CameraState {
    const state = this.animation ? this.animation.to : this.state;
    return {
      projection: state.projection,
      target: {
        x: Math.round(state.target.x * 1000) / 1000,
        y: Math.round(state.target.y * 1000) / 1000,
        z: Math.round(state.target.z * 1000) / 1000,
      },
      distance: Math.round(state.distance * 1000) / 1000,
      azimuth: Math.round(MathUtils.radToDeg(state.azimuth) * 1000) / 1000,
      polar: Math.round(MathUtils.radToDeg(state.polar) * 1000) / 1000,
    };
  }

  setState(state: CameraState, options: AnimateOptions = {}): void {
    this.transitionTo(this.sanitize(this.fromSerialized(state)), options);
  }

  /** Defines the pose used by {@link reset}. */
  setHome(state: CameraState): void {
    const sanitized = this.sanitize(this.fromSerialized(state));
    this.home = {
      projection: sanitized.projection,
      target: { x: sanitized.target.x, y: sanitized.target.y, z: sanitized.target.z },
      distance: sanitized.distance,
      azimuth: MathUtils.radToDeg(sanitized.azimuth),
      polar: MathUtils.radToDeg(sanitized.polar),
    };
  }

  reset(options: AnimateOptions = { animate: true }): void {
    this.setState(this.home, options);
  }

  setSensitivity(sensitivity: Partial<CameraSensitivity>): void {
    for (const key of ['orbit', 'pan', 'zoom'] as const) {
      const value = sensitivity[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        this.sensitivity[key] = MathUtils.clamp(value, MIN_SENSITIVITY, MAX_SENSITIVITY);
      }
    }
  }

  setProjection(projection: ProjectionMode): void {
    if (projection !== 'perspective' && projection !== 'orthographic') {
      return;
    }
    const base = this.animation ? this.animation.to : this.state;
    if (base.projection === projection) {
      return;
    }
    if (this.animation) {
      // A view change that is still running carries on; only the projection switches.
      this.animation.from.projection = projection;
      this.animation.to.projection = projection;
    }
    this.state.projection = projection;
    this.commit();
  }

  /** Turns the camera to a standard view. The isometric view also switches to orthographic projection. */
  setView(preset: ViewPreset, options: AnimateOptions = { animate: true }): void {
    const angles = VIEW_ANGLES[preset];
    if (!angles) {
      return;
    }
    const next = cloneState(this.animation ? this.animation.to : this.state);
    next.azimuth = angles.azimuth;
    next.polar = angles.polar;
    if (preset === 'isometric') {
      next.projection = 'orthographic';
    } else if (preset === 'perspective') {
      next.projection = 'perspective';
    }
    this.transitionTo(this.sanitize(next), options);
  }

  /** Rotates around the target. Positive `dx` drags the scene to the right. */
  orbitByPixels(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      return;
    }
    this.cancelAnimation();
    const scale = (ORBIT_RADIANS_PER_VIEWPORT / this.height) * this.sensitivity.orbit;
    this.state.azimuth -= dx * scale;
    this.state.polar -= dy * scale;
    this.commit();
  }

  orbitByAngles(azimuthDelta: number, polarDelta: number): void {
    if (!Number.isFinite(azimuthDelta) || !Number.isFinite(polarDelta)) {
      return;
    }
    this.cancelAnimation();
    this.state.azimuth += azimuthDelta;
    this.state.polar += polarDelta;
    this.commit();
  }

  /** Moves the target so that the scene follows the pointer by (dx, dy) pixels. */
  panByPixels(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      return;
    }
    this.cancelAnimation();
    const unitsPerPixel = this.worldUnitsPerPixel(this.state.target) * this.sensitivity.pan;
    // The camera never rolls, so its right vector is horizontal and known analytically.
    const right = this.scratchA.set(Math.cos(this.state.azimuth), 0, -Math.sin(this.state.azimuth));
    this.state.target.addScaledVector(right, -dx * unitsPerPixel);
    if (this.state.polar <= GROUND_PAN_MAX_POLAR) {
      // Slide along the work surface so that the orbit target stays at its height.
      const forward = this.scratchB.set(-Math.sin(this.state.azimuth), 0, -Math.cos(this.state.azimuth));
      const stretch = 1 / Math.max(Math.cos(this.state.polar), 0.3);
      this.state.target.addScaledVector(forward, dy * unitsPerPixel * stretch);
    } else {
      const up = this.scratchB.set(0, 1, 0).applyQuaternion(this.orientation);
      this.state.target.addScaledVector(up, dy * unitsPerPixel);
    }
    this.commit();
  }

  /**
   * Scales the distance to the target. `factor` < 1 zooms in. When `ndc` is given the point
   * under that normalized device coordinate stays under the pointer.
   */
  zoomByFactor(factor: number, ndc?: { x: number; y: number }): void {
    if (!Number.isFinite(factor) || factor <= 0) {
      return;
    }
    const animation = this.animation;
    if (animation) {
      // A zoom while a view change is still moving ("Üst" followed quickly by "Yakınlaştır")
      // applies to the view the change leads to: the turn must not stop halfway.
      animation.to.distance = MathUtils.clamp(animation.to.distance * factor, this.limits.minDistance, this.limits.maxDistance);
      this.notify();
      return;
    }
    const previous = this.state.distance;
    const next = MathUtils.clamp(previous * factor, this.limits.minDistance, this.limits.maxDistance);
    const applied = next / previous;
    if (applied === 1) {
      return;
    }
    if (ndc && Number.isFinite(ndc.x) && Number.isFinite(ndc.y)) {
      const x = MathUtils.clamp(ndc.x, -1, 1);
      const y = MathUtils.clamp(ndc.y, -1, 1);
      const anchor = this.scratchC;
      // Preferred anchor: the point under the pointer on the horizontal plane through the
      // target. Scaling around it keeps the target at its height above the work surface.
      const ray = this.getRay(x, y, this.zoomRay);
      const travel = Math.abs(ray.direction.y) > 1e-4 ? (this.state.target.y - ray.origin.y) / ray.direction.y : -1;
      anchor.copy(ray.direction).multiplyScalar(travel).add(ray.origin);
      if (!(travel > 0) || anchor.distanceTo(this.state.target) > previous * 4) {
        // Fallback (side views, pointer near the horizon): point of the focal plane.
        const halfHeight = previous * Math.tan(MathUtils.degToRad(CAMERA_FOV_DEGREES) / 2);
        const halfWidth = halfHeight * (this.width / this.height);
        const right = this.scratchA.set(1, 0, 0).applyQuaternion(this.orientation);
        const up = this.scratchB.set(0, 1, 0).applyQuaternion(this.orientation);
        anchor.copy(this.state.target).addScaledVector(right, x * halfWidth).addScaledVector(up, y * halfHeight);
      }
      this.state.target.sub(anchor).multiplyScalar(applied).add(anchor);
    }
    this.state.distance = next;
    this.commit();
  }

  /** Mouse wheel zoom. Positive `deltaY` zooms out. */
  zoomByWheel(deltaY: number, ndc?: { x: number; y: number }): void {
    if (!Number.isFinite(deltaY)) {
      return;
    }
    const clamped = MathUtils.clamp(deltaY, -600, 600);
    this.zoomByFactor(Math.exp(clamped * 0.0012 * this.sensitivity.zoom), ndc);
  }

  /** Frames a box: the target moves to its centre and the distance is chosen so that it fits. */
  fitBox(box: Box3, options: AnimateOptions & { padding?: number } = { animate: true }): void {
    if (box.isEmpty()) {
      return;
    }
    box.getBoundingSphere(this.sphere);
    if (!Number.isFinite(this.sphere.radius)) {
      return;
    }
    const radius = Math.max(this.sphere.radius, 12) * (options.padding ?? 1.2);
    const verticalHalf = MathUtils.degToRad(CAMERA_FOV_DEGREES) / 2;
    const horizontalHalf = Math.atan(Math.tan(verticalHalf) * (this.width / this.height));
    const next = cloneState(this.animation ? this.animation.to : this.state);
    next.target.copy(this.sphere.center);
    next.distance = radius / Math.sin(Math.min(verticalHalf, horizontalHalf));
    this.transitionTo(this.sanitize(next), options);
  }

  /**
   * Advances a running camera animation.
   * @returns true while an animation is in progress (another frame is needed).
   */
  update(nowMs: number): boolean {
    const animation = this.animation;
    if (!animation) {
      return false;
    }
    if (animation.startedAt === null) {
      animation.startedAt = nowMs;
    }
    const progress = animation.duration <= 0 ? 1 : MathUtils.clamp((nowMs - animation.startedAt) / animation.duration, 0, 1);
    const eased = easeInOutCubic(progress);
    const { from, to } = animation;
    this.state.projection = to.projection;
    this.state.target.lerpVectors(from.target, to.target, eased);
    this.state.distance = MathUtils.lerp(from.distance, to.distance, eased);
    this.state.azimuth = from.azimuth + wrapAngle(to.azimuth - from.azimuth) * eased;
    this.state.polar = MathUtils.lerp(from.polar, to.polar, eased);
    if (progress >= 1) {
      this.state = cloneState(to);
      this.animation = null;
    }
    this.apply();
    this.notify();
    return this.animation !== null;
  }

  /** Finishes a running animation immediately. */
  finishAnimation(): void {
    if (this.animation) {
      this.state = cloneState(this.animation.to);
      this.animation = null;
      this.apply();
      this.notify();
    }
  }

  /** Builds the pick ray through a normalized device coordinate. */
  getRay(ndcX: number, ndcY: number, target: Ray): Ray {
    if (this.state.projection === 'perspective') {
      target.origin.copy(this.perspective.position);
      target.direction.set(ndcX, ndcY, 0.5).unproject(this.perspective).sub(target.origin).normalize();
    } else {
      target.origin.set(ndcX, ndcY, -1).unproject(this.orthographic);
      target.direction.set(0, 0, -1).applyQuaternion(this.orientation).normalize();
    }
    return target;
  }

  /** Size in millimetres that one CSS pixel covers at a world position. */
  worldUnitsPerPixel(point: Vector3): number {
    const tangent = Math.tan(MathUtils.degToRad(CAMERA_FOV_DEGREES) / 2);
    if (this.state.projection === 'orthographic') {
      return (2 * this.state.distance * tangent) / this.height;
    }
    const forward = this.scratchC.set(0, 0, -1).applyQuaternion(this.orientation);
    const depth = Math.max(this.scratchB.subVectors(point, this.perspective.position).dot(forward), 0.01);
    return (2 * depth * tangent) / this.height;
  }

  /**
   * Projects a world position to viewport pixels (origin top-left).
   * `visible` is false when the point lies behind the camera or outside the depth range.
   */
  projectToViewport(point: Vector3, target: { x: number; y: number; visible: boolean }): { x: number; y: number; visible: boolean } {
    const projected = this.scratchA.copy(point).project(this.camera);
    target.x = (projected.x * 0.5 + 0.5) * this.width;
    target.y = (-projected.y * 0.5 + 0.5) * this.height;
    target.visible = projected.z >= -1 && projected.z <= 1;
    return target;
  }

  /** Unit vector pointing from the camera into the scene. */
  getViewDirection(target: Vector3): Vector3 {
    return target.set(0, 0, -1).applyQuaternion(this.orientation);
  }

  private fromSerialized(state: CameraState): OrbitState {
    const fallback = DEFAULT_CAMERA_STATE;
    const target = state?.target;
    return {
      projection: state?.projection === 'orthographic' ? 'orthographic' : 'perspective',
      target: new Vector3(
        finiteOr(target?.x, fallback.target.x),
        finiteOr(target?.y, fallback.target.y),
        finiteOr(target?.z, fallback.target.z),
      ),
      distance: finiteOr(state?.distance, fallback.distance),
      azimuth: MathUtils.degToRad(finiteOr(state?.azimuth, fallback.azimuth)),
      polar: MathUtils.degToRad(finiteOr(state?.polar, fallback.polar)),
    };
  }

  private sanitize(state: OrbitState): OrbitState {
    const limits = this.limits;
    const fallback = DEFAULT_CAMERA_STATE;
    state.distance = MathUtils.clamp(finiteOr(state.distance, fallback.distance), limits.minDistance, limits.maxDistance);
    state.azimuth = wrapAngle(finiteOr(state.azimuth, 0));
    state.polar = MathUtils.clamp(finiteOr(state.polar, MathUtils.degToRad(fallback.polar)), 0, limits.maxPolar);
    const target = state.target;
    target.set(finiteOr(target.x, 0), finiteOr(target.y, 0), finiteOr(target.z, 0));
    const horizontal = Math.hypot(target.x, target.z);
    if (horizontal > limits.targetRadius) {
      const scale = limits.targetRadius / horizontal;
      target.x *= scale;
      target.z *= scale;
    }
    target.y = MathUtils.clamp(target.y, limits.minTargetY, limits.maxTargetY);
    return state;
  }

  private transitionTo(next: OrbitState, options: AnimateOptions): void {
    if (options.animate) {
      this.animation = {
        from: cloneState(this.state),
        to: next,
        startedAt: null,
        duration: options.duration ?? 280,
      };
      this.notify();
      return;
    }
    this.animation = null;
    this.state = next;
    this.apply();
    this.notify();
  }

  private cancelAnimation(): void {
    this.animation = null;
  }

  private commit(): void {
    this.sanitize(this.state);
    this.apply();
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** Writes the orbit state into both three.js cameras. */
  private apply(): void {
    const state = this.state;
    const sinPolar = Math.sin(state.polar);
    this.offset
      .set(sinPolar * Math.sin(state.azimuth), Math.cos(state.polar), sinPolar * Math.cos(state.azimuth))
      .multiplyScalar(state.distance);
    this.yaw.setFromAxisAngle(this.scratchA.set(0, 1, 0), state.azimuth);
    this.pitch.setFromAxisAngle(this.scratchA.set(1, 0, 0), state.polar - Math.PI / 2);
    this.orientation.copy(this.yaw).multiply(this.pitch);

    const aspect = this.width / this.height;
    const perspective = this.perspective;
    perspective.position.copy(state.target).add(this.offset);
    perspective.quaternion.copy(this.orientation);
    perspective.aspect = aspect;
    perspective.near = MathUtils.clamp(state.distance * 0.02, 0.5, 60);
    perspective.far = state.distance * 6 + 9000;
    perspective.updateProjectionMatrix();
    perspective.updateMatrixWorld(true);

    const orthographic = this.orthographic;
    const halfHeight = state.distance * Math.tan(MathUtils.degToRad(CAMERA_FOV_DEGREES) / 2);
    orthographic.position.copy(perspective.position);
    orthographic.quaternion.copy(this.orientation);
    orthographic.left = -halfHeight * aspect;
    orthographic.right = halfHeight * aspect;
    orthographic.top = halfHeight;
    orthographic.bottom = -halfHeight;
    orthographic.near = -20000;
    orthographic.far = state.distance + 20000;
    orthographic.updateProjectionMatrix();
    orthographic.updateMatrixWorld(true);
  }
}
