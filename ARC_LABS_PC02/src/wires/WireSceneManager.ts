import {
  BoxGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { Object3D, Ray } from 'three';
import type { InstancePoseStore } from '../components/InstancePoseStore';
import { wireEndStyleFor } from '../connectivity/compatibility';
import type { WireEndStyle } from '../connectivity/compatibility';
import type { WireEndName } from '../connectivity/ProjectIndex';
import type { QualitySettings } from '../rendering/quality';
import type { PinReference, Vec3, Wire, WireRoute } from '../shared/contract';
import { WirePathSampler } from './wirePath';
import type { WirePathEnd } from './wirePath';
import {
  DEFAULT_WIRE_DIAMETER,
  LOOSE_END_HEIGHT,
  WIRE_CLIP_LENGTH,
  WIRE_HOUSING_LENGTH,
  WIRE_HOUSING_WIDTH,
  WIRE_TIP_LENGTH,
} from './wireStyle';
import { WireTubeGeometry } from './WireTubeGeometry';

/**
 * Scene objects of all wires.
 *
 * Each wire is one mesh with its own small tube geometry; materials are shared per colour and
 * connector housings are drawn with two instanced meshes for the whole scene. A wire is only
 * rebuilt when its own data changes or when a component it is attached to moves.
 *
 * The manager is strictly visual: it reads endpoints through stable pin references and never
 * decides anything about electrical connectivity. Crossing or touching wires are just
 * geometry.
 */

export interface WireEndOverride {
  pin: PinReference | null;
  position?: Vec3;
}

export interface WireDraft {
  start: WireEndOverride;
  end: WireEndOverride;
  route: WireRoute;
  color: string;
  diameter?: number;
}

export interface WirePickResult {
  wireId: string;
  /** Distance along the pick ray. */
  rayDistance: number;
  /** Shortest distance between the ray and the wire centre line. */
  distance: number;
  /** Index of the route span (between routing points) that was hit. */
  spanIndex: number;
  point: Vector3;
}

interface ResolvedEnd extends WirePathEnd {
  style: WireEndStyle;
  loose: boolean;
  resolved: boolean;
  /** Storage for the exit direction, reused between rebuilds. */
  exitStore: Vector3;
}

type WireState = 'normal' | 'hovered' | 'selected';

interface WireVisual {
  id: string;
  wire: Wire | null;
  draft: WireDraft | null;
  mesh: Mesh;
  tube: WireTubeGeometry;
  polyline: Float32Array;
  pointCount: number;
  spanStarts: number[];
  radius: number;
  dirty: boolean;
  routeOverride: WireRoute | null;
  startOverride: WireEndOverride | null;
  endOverride: WireEndOverride | null;
  ends: [ResolvedEnd, ResolvedEnd];
  components: string[];
  state: WireState;
  color: string;
}

const DRAFT_ID = '\u0000draft';
const UP = new Vector3(0, 1, 0);

function createResolvedEnd(): ResolvedEnd {
  return {
    position: new Vector3(),
    exit: null,
    stub: 0,
    style: 'male',
    loose: true,
    resolved: false,
    exitStore: new Vector3(),
  };
}

function sameEndpoint(a: Wire['start'], b: Wire['start']): boolean {
  if (a === b) {
    return true;
  }
  if (a.pin === null || b.pin === null) {
    if (a.pin !== b.pin) {
      return false;
    }
  } else if (a.pin.componentId !== b.pin.componentId || a.pin.pinId !== b.pin.pinId) {
    return false;
  }
  const pa = a.position;
  const pb = b.position;
  if (!pa || !pb) {
    return pa === pb;
  }
  return pa.x === pb.x && pa.y === pb.y && pa.z === pb.z;
}

/** True when two versions of a wire produce the same geometry (colour and net are ignored). */
function sameWireShape(a: Wire, b: Wire): boolean {
  if (a.diameter !== b.diameter || !sameEndpoint(a.start, b.start) || !sameEndpoint(a.end, b.end)) {
    return false;
  }
  if (a.route === b.route) {
    return true;
  }
  if (a.route.curvature !== b.route.curvature || a.route.points.length !== b.route.points.length) {
    return false;
  }
  return a.route.points.every((point, index) => {
    const other = b.route.points[index] as Vec3;
    return point.x === other.x && point.y === other.y && point.z === other.z;
  });
}

/** Squared distance between a ray and a segment, with the closest points' parameters. */
function raySegmentDistance(
  ray: Ray,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  out: { rayT: number; segmentT: number },
): number {
  const ux = ray.direction.x;
  const uy = ray.direction.y;
  const uz = ray.direction.z;
  const vx = bx - ax;
  const vy = by - ay;
  const vz = bz - az;
  const wx = ray.origin.x - ax;
  const wy = ray.origin.y - ay;
  const wz = ray.origin.z - az;
  const a = ux * ux + uy * uy + uz * uz;
  const b = ux * vx + uy * vy + uz * vz;
  const c = vx * vx + vy * vy + vz * vz;
  const d = ux * wx + uy * wy + uz * wz;
  const e = vx * wx + vy * wy + vz * wz;
  const denominator = a * c - b * b;
  let rayT: number;
  let segmentT: number;
  if (denominator < 1e-9 || c < 1e-12) {
    segmentT = 0;
    rayT = -d / a;
  } else {
    segmentT = (a * e - b * d) / denominator;
    segmentT = Math.min(1, Math.max(0, segmentT));
    rayT = (b * segmentT - d) / a;
  }
  if (rayT < 0) {
    rayT = 0;
    segmentT = c < 1e-12 ? 0 : Math.min(1, Math.max(0, e / c));
  }
  const dx = wx + ux * rayT - vx * segmentT;
  const dy = wy + uy * rayT - vy * segmentT;
  const dz = wz + uz * rayT - vz * segmentT;
  out.rayT = rayT;
  out.segmentT = segmentT;
  return dx * dx + dy * dy + dz * dz;
}

export class WireSceneManager {
  private readonly visuals = new Map<string, WireVisual>();
  private readonly byComponent = new Map<string, Set<WireVisual>>();
  private readonly materials = new Map<string, MeshStandardMaterial>();
  private readonly sampler = new WirePathSampler();
  private readonly housingGeometry: BoxGeometry;
  private readonly tipGeometry: CylinderGeometry;
  private readonly housingMaterial = new MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.55, metalness: 0 });
  private readonly tipMaterial = new MeshStandardMaterial({ color: '#c9a94f', roughness: 0.3, metalness: 1 });
  private housings: InstancedMesh | null = null;
  private tips: InstancedMesh | null = null;
  /**
   * Connector housings of the wire under construction. They are drawn separately and never
   * cast shadows, so that a draft following the pointer does not invalidate the shadow map.
   */
  private draftHousings: InstancedMesh | null = null;
  private draftTips: InstancedMesh | null = null;
  private capsDirty = true;
  /** True when something that casts a shadow changed since the last flush. */
  private castersDirty = true;
  private draft: WireVisual | null = null;
  private quality: QualitySettings;
  private castShadows: boolean;
  private readonly unsubscribe: () => void;

  private readonly scratchMatrix = new Matrix4();
  private readonly scratchQuaternion = new Quaternion();
  private readonly scratchScale = new Vector3();
  private readonly scratchPosition = new Vector3();
  private readonly scratchDirection = new Vector3();
  private readonly waypointPool: Vector3[] = [];
  private readonly segmentHit = { rayT: 0, segmentT: 0 };

  /** Number of wires whose geometry was rebuilt by the last {@link flush}. */
  lastRebuildCount = 0;
  /**
   * True when the last {@link flush} changed geometry that casts shadows (a wire of the
   * project). False when only the wire under construction moved.
   */
  lastFlushMovedShadowCasters = false;

  constructor(
    private readonly root: Object3D,
    private readonly poses: InstancePoseStore,
    quality: QualitySettings,
  ) {
    this.quality = quality;
    this.castShadows = quality.shadows;
    this.housingGeometry = new BoxGeometry(1, 1, 1);
    this.housingGeometry.translate(0, 0.5, 0);
    this.tipGeometry = new CylinderGeometry(0.32, 0.32, 1, 6);
    this.tipGeometry.translate(0, -0.5, 0);
    this.unsubscribe = poses.subscribe((componentId) => {
      const attached = this.byComponent.get(componentId);
      if (attached) {
        for (const visual of attached) {
          visual.dirty = true;
        }
      }
      if (this.draft) {
        this.draft.dirty = true;
      }
    });
  }

  // -------------------------------------------------------------------------------------------
  // Synchronisation with the project snapshot
  // -------------------------------------------------------------------------------------------

  /** Brings the wire meshes in line with a new wire list. Unchanged wires are not touched. */
  sync(next: readonly Wire[]): { added: number; removed: number; updated: number } {
    const stats = { added: 0, removed: 0, updated: 0 };
    const seen = new Set<string>();
    for (const wire of next) {
      seen.add(wire.id);
      const visual = this.visuals.get(wire.id);
      if (!visual) {
        this.visuals.set(wire.id, this.createVisual(wire.id, wire, null));
        stats.added += 1;
      } else if (visual.wire !== wire) {
        const shapeChanged = visual.wire === null || !sameWireShape(visual.wire, wire);
        this.unlinkComponents(visual);
        visual.wire = wire;
        this.linkComponents(visual);
        this.applyAppearance(visual);
        if (shapeChanged) {
          visual.dirty = true;
          stats.updated += 1;
        }
      }
    }
    for (const [id, visual] of this.visuals) {
      if (!seen.has(id)) {
        this.destroyVisual(visual);
        this.visuals.delete(id);
        stats.removed += 1;
      }
    }
    if (stats.added > 0 || stats.removed > 0) {
      this.capsDirty = true;
    }
    return stats;
  }

  has(wireId: string): boolean {
    return this.visuals.has(wireId);
  }

  get wireCount(): number {
    return this.visuals.size;
  }

  private createVisual(id: string, wire: Wire | null, draft: WireDraft | null): WireVisual {
    const tube = new WireTubeGeometry(this.quality.wireRadialSegments);
    const color = wire?.color ?? draft?.color ?? '#888888';
    const mesh = new Mesh(tube.geometry, this.materialFor(color, 'normal', draft !== null));
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = this.castShadows && draft === null;
    mesh.receiveShadow = false;
    mesh.userData.notredaWireId = id;
    this.root.add(mesh);
    const visual: WireVisual = {
      id,
      wire,
      draft,
      mesh,
      tube,
      polyline: new Float32Array(0),
      pointCount: 0,
      spanStarts: [],
      radius: DEFAULT_WIRE_DIAMETER / 2,
      dirty: true,
      routeOverride: null,
      startOverride: null,
      endOverride: null,
      ends: [createResolvedEnd(), createResolvedEnd()],
      components: [],
      state: 'normal',
      color,
    };
    this.linkComponents(visual);
    return visual;
  }

  private destroyVisual(visual: WireVisual): void {
    this.unlinkComponents(visual);
    this.root.remove(visual.mesh);
    visual.tube.dispose();
    this.capsDirty = true;
    if (visual.draft === null) {
      this.castersDirty = true;
    }
  }

  private linkComponents(visual: WireVisual): void {
    const source = visual.wire ?? visual.draft;
    const ids = new Set<string>();
    for (const end of [visual.startOverride ?? source?.start, visual.endOverride ?? source?.end]) {
      if (end?.pin) {
        ids.add(end.pin.componentId);
      }
    }
    visual.components = Array.from(ids);
    for (const componentId of visual.components) {
      const set = this.byComponent.get(componentId);
      if (set) {
        set.add(visual);
      } else {
        this.byComponent.set(componentId, new Set([visual]));
      }
    }
  }

  private unlinkComponents(visual: WireVisual): void {
    for (const componentId of visual.components) {
      const set = this.byComponent.get(componentId);
      if (set) {
        set.delete(visual);
        if (set.size === 0) {
          this.byComponent.delete(componentId);
        }
      }
    }
    visual.components = [];
  }

  // -------------------------------------------------------------------------------------------
  // Appearance
  // -------------------------------------------------------------------------------------------

  private materialFor(color: string, state: WireState, translucent = false): MeshStandardMaterial {
    const key = `${color}|${state}|${translucent ? 'draft' : 'solid'}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new MeshStandardMaterial({ color, roughness: 0.5, metalness: 0 });
      if (state !== 'normal') {
        material.emissive.set(color);
        material.emissiveIntensity = state === 'selected' ? 0.55 : 0.25;
      }
      if (translucent) {
        material.transparent = true;
        material.opacity = 0.78;
        material.depthWrite = false;
      }
      this.materials.set(key, material);
    }
    return material;
  }

  private applyAppearance(visual: WireVisual): void {
    const color = visual.wire?.color ?? visual.draft?.color ?? visual.color;
    visual.color = color;
    visual.mesh.material = this.materialFor(color, visual.state, visual.draft !== null);
  }

  /** Marks wires as selected / hovered. Both sets contain wire IDs. */
  setStates(selected: ReadonlySet<string>, hovered: string | null): void {
    for (const visual of this.visuals.values()) {
      const state: WireState = selected.has(visual.id) ? 'selected' : visual.id === hovered ? 'hovered' : 'normal';
      if (state !== visual.state) {
        visual.state = state;
        this.applyAppearance(visual);
      }
    }
  }

  setQuality(quality: QualitySettings): void {
    this.quality = quality;
    this.castShadows = quality.shadows;
    for (const visual of this.allVisuals()) {
      visual.tube.setRadialSegments(quality.wireRadialSegments);
      visual.mesh.castShadow = this.castShadows && visual.draft === null;
      visual.dirty = true;
    }
    if (this.housings) {
      this.housings.castShadow = this.castShadows;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Interactive previews
  // -------------------------------------------------------------------------------------------

  /** Temporarily replaces the route of a wire while it is being edited. */
  setRouteOverride(wireId: string, route: WireRoute | null): void {
    const visual = this.visuals.get(wireId);
    if (visual) {
      visual.routeOverride = route;
      visual.dirty = true;
    }
  }

  /** Temporarily replaces one endpoint of a wire while it is being dragged. */
  setEndOverride(wireId: string, end: WireEndName, override: WireEndOverride | null): void {
    const visual = this.visuals.get(wireId);
    if (!visual) {
      return;
    }
    this.unlinkComponents(visual);
    if (end === 'start') {
      visual.startOverride = override;
    } else {
      visual.endOverride = override;
    }
    this.linkComponents(visual);
    visual.dirty = true;
  }

  clearOverrides(): void {
    for (const visual of this.visuals.values()) {
      if (visual.routeOverride || visual.startOverride || visual.endOverride) {
        this.unlinkComponents(visual);
        visual.routeOverride = null;
        visual.startOverride = null;
        visual.endOverride = null;
        this.linkComponents(visual);
        visual.dirty = true;
      }
    }
  }

  /** Shows, updates or removes (null) the wire that is currently being constructed. */
  setDraft(draft: WireDraft | null): void {
    if (!draft) {
      if (this.draft) {
        this.destroyVisual(this.draft);
        this.draft = null;
      }
      return;
    }
    if (!this.draft) {
      this.draft = this.createVisual(DRAFT_ID, null, draft);
      this.capsDirty = true;
    } else {
      this.unlinkComponents(this.draft);
      this.draft.draft = draft;
      this.linkComponents(this.draft);
      this.applyAppearance(this.draft);
      this.draft.dirty = true;
    }
  }

  get hasDraft(): boolean {
    return this.draft !== null;
  }

  markAllDirty(): void {
    for (const visual of this.allVisuals()) {
      visual.dirty = true;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Geometry
  // -------------------------------------------------------------------------------------------

  private *allVisuals(): IterableIterator<WireVisual> {
    yield* this.visuals.values();
    if (this.draft) {
      yield this.draft;
    }
  }

  private resolveEnd(endpoint: WireEndOverride | undefined, target: ResolvedEnd): ResolvedEnd {
    target.exit = null;
    target.loose = true;
    target.resolved = false;
    target.style = 'male';
    target.stub = WIRE_HOUSING_LENGTH - 1;
    if (endpoint?.pin) {
      const resolved = this.poses.resolvePin(endpoint.pin);
      if (resolved) {
        const { pose, pin } = resolved;
        target.position.copy(pin.wireAnchor).applyMatrix4(pose.matrix);
        const direction = this.scratchDirection.copy(pin.direction).transformDirection(pose.matrix);
        const style = wireEndStyleFor(pin.definition.contact);
        target.style = style;
        target.loose = false;
        target.resolved = true;
        const exit = target.exitStore;
        target.exit = exit;
        if (style === 'male') {
          exit.copy(direction).negate();
        } else if (style === 'female') {
          exit.copy(direction);
        } else {
          exit.copy(direction).negate();
          target.stub = WIRE_CLIP_LENGTH - 0.6;
        }
        return target;
      }
    }
    const position = endpoint?.position;
    if (position) {
      target.position.set(position.x, Math.max(position.y, LOOSE_END_HEIGHT), position.z);
      target.resolved = true;
    } else {
      target.position.set(0, LOOSE_END_HEIGHT, 0);
    }
    return target;
  }

  private rebuild(visual: WireVisual): void {
    const source = visual.wire ?? visual.draft;
    if (!source) {
      return;
    }
    const start = this.resolveEnd(visual.startOverride ?? source.start, visual.ends[0]);
    const end = this.resolveEnd(visual.endOverride ?? source.end, visual.ends[1]);
    const route = visual.routeOverride ?? source.route;
    while (this.waypointPool.length < route.points.length) {
      this.waypointPool.push(new Vector3());
    }
    const waypoints = this.waypointPool.slice(0, route.points.length);
    route.points.forEach((point, index) => {
      (waypoints[index] as Vector3).set(point.x, point.y, point.z);
    });

    const result = this.sampler.sample(
      { start, end, waypoints, curvature: route.curvature },
      { segmentLength: this.quality.wireSegmentLength, maxSegments: this.quality.wireMaxSegments },
    );
    // Loose ends take their direction from the route.
    if (start.loose) {
      start.exit = start.exitStore.copy(result.startExit);
    }
    if (end.loose) {
      end.exit = end.exitStore.copy(result.endExit);
    }

    if (visual.polyline.length < result.count * 3) {
      visual.polyline = new Float32Array(Math.ceil(result.count * 1.25) * 3);
    }
    visual.polyline.set(result.points.subarray(0, result.count * 3));
    visual.pointCount = result.count;
    visual.spanStarts = result.spanStarts.slice();
    visual.radius = (source.diameter ?? DEFAULT_WIRE_DIAMETER) / 2;
    visual.tube.update(visual.polyline, visual.pointCount, visual.radius);
    visual.dirty = false;
    this.capsDirty = true;
    if (visual.draft === null) {
      this.castersDirty = true;
    }
  }

  /** Rebuilds dirty wires and connector housings. Returns true when anything changed. */
  flush(): boolean {
    let rebuilt = 0;
    for (const visual of this.allVisuals()) {
      if (visual.dirty) {
        this.rebuild(visual);
        rebuilt += 1;
      }
    }
    this.lastRebuildCount = rebuilt;
    this.lastFlushMovedShadowCasters = this.castersDirty;
    this.castersDirty = false;
    if (this.capsDirty) {
      this.updateCaps();
      this.capsDirty = false;
      return true;
    }
    return rebuilt > 0;
  }

  private ensureCapMeshes(endCount: number): void {
    const needed = Math.max(16, endCount);
    if (!this.housings || this.housings.instanceMatrix.count < needed) {
      const capacity = Math.ceil(needed * 1.5);
      if (this.housings) {
        this.root.remove(this.housings);
        this.housings.dispose();
      }
      if (this.tips) {
        this.root.remove(this.tips);
        this.tips.dispose();
      }
      this.housings = new InstancedMesh(this.housingGeometry, this.housingMaterial, capacity);
      this.tips = new InstancedMesh(this.tipGeometry, this.tipMaterial, capacity);
      for (const mesh of [this.housings, this.tips]) {
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.matrixAutoUpdate = false;
        mesh.castShadow = this.castShadows;
        mesh.receiveShadow = false;
        mesh.count = 0;
        this.root.add(mesh);
      }
    }
  }

  /** Writes the connector housings (and bare tips of loose ends) of some wires into two instanced meshes. */
  private writeCaps(visuals: Iterable<WireVisual>, housings: InstancedMesh, tips: InstancedMesh): void {
    let housingIndex = 0;
    let tipIndex = 0;
    for (const visual of visuals) {
      for (const end of visual.ends) {
        if (!end.resolved || !end.exit) {
          continue;
        }
        this.scratchQuaternion.setFromUnitVectors(UP, end.exit);
        const isClip = end.style === 'clip';
        const width = isClip ? Math.max(visual.radius * 2 + 0.5, 1.6) : WIRE_HOUSING_WIDTH;
        const length = isClip ? WIRE_CLIP_LENGTH : WIRE_HOUSING_LENGTH;
        this.scratchScale.set(width, length, width);
        this.scratchMatrix.compose(end.position, this.scratchQuaternion, this.scratchScale);
        housings.setMatrixAt(housingIndex, this.scratchMatrix);
        housingIndex += 1;
        if (end.loose) {
          this.scratchScale.set(1, WIRE_TIP_LENGTH, 1);
          this.scratchMatrix.compose(end.position, this.scratchQuaternion, this.scratchScale);
          tips.setMatrixAt(tipIndex, this.scratchMatrix);
          tipIndex += 1;
        }
      }
    }
    housings.count = housingIndex;
    tips.count = tipIndex;
    housings.instanceMatrix.needsUpdate = true;
    tips.instanceMatrix.needsUpdate = true;
    housings.computeBoundingSphere();
    tips.computeBoundingSphere();
  }

  private updateCaps(): void {
    this.ensureCapMeshes(this.visuals.size * 2);
    this.writeCaps(this.visuals.values(), this.housings as InstancedMesh, this.tips as InstancedMesh);

    if (this.draft && !this.draftHousings) {
      this.draftHousings = new InstancedMesh(this.housingGeometry, this.housingMaterial, 2);
      this.draftTips = new InstancedMesh(this.tipGeometry, this.tipMaterial, 2);
      for (const mesh of [this.draftHousings, this.draftTips]) {
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.matrixAutoUpdate = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.count = 0;
        this.root.add(mesh);
      }
    }
    if (this.draftHousings && this.draftTips) {
      this.writeCaps(this.draft ? [this.draft] : [], this.draftHousings, this.draftTips);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------------------------

  /** Sampled centre line of a wire (valid until the next flush). */
  getPolyline(wireId: string): { points: Float32Array; count: number; spanStarts: readonly number[] } | null {
    const visual = this.visuals.get(wireId);
    if (!visual) {
      return null;
    }
    if (visual.dirty) {
      this.rebuild(visual);
    }
    return { points: visual.polyline, count: visual.pointCount, spanStarts: visual.spanStarts };
  }

  /** World position of the point where the flexible part of a wire leaves its connector. */
  getEndTip(wireId: string, end: WireEndName, target: Vector3 = new Vector3()): Vector3 | null {
    const polyline = this.getPolyline(wireId);
    if (!polyline || polyline.count === 0) {
      return null;
    }
    const index = end === 'start' ? 0 : polyline.count - 1;
    return target.fromArray(polyline.points, index * 3);
  }

  /** World position of the connection point of a wire end. */
  getEndPosition(wireId: string, end: WireEndName, target: Vector3 = new Vector3()): Vector3 | null {
    const visual = this.visuals.get(wireId);
    if (!visual) {
      return null;
    }
    if (visual.dirty) {
      this.rebuild(visual);
    }
    return target.copy(visual.ends[end === 'start' ? 0 : 1].position);
  }

  /** Point in the middle of a route span, used for "insert routing point" handles. */
  getSpanMidpoint(wireId: string, spanIndex: number, target: Vector3 = new Vector3()): Vector3 | null {
    const polyline = this.getPolyline(wireId);
    if (!polyline || spanIndex < 0 || spanIndex >= polyline.spanStarts.length - 1) {
      return null;
    }
    const from = polyline.spanStarts[spanIndex] as number;
    const to = polyline.spanStarts[spanIndex + 1] as number;
    return target.fromArray(polyline.points, Math.floor((from + to) / 2) * 3);
  }

  /**
   * Finds the wire closest to a pick ray.
   * @param tolerance Returns the pick tolerance in millimetres at a world position.
   */
  pick(ray: Ray, tolerance: (point: Vector3) => number): WirePickResult | null {
    let best: WirePickResult | null = null;
    const hit = this.segmentHit;
    const point = this.scratchPosition;
    for (const visual of this.visuals.values()) {
      if (visual.dirty) {
        this.rebuild(visual);
      }
      const sphere = visual.tube.geometry.boundingSphere;
      if (sphere && ray.distanceSqToPoint(sphere.center) > (sphere.radius + 12) * (sphere.radius + 12)) {
        continue;
      }
      const points = visual.polyline;
      for (let index = 0; index < visual.pointCount - 1; index += 1) {
        const offset = index * 3;
        const distanceSquared = raySegmentDistance(
          ray,
          points[offset] as number,
          points[offset + 1] as number,
          points[offset + 2] as number,
          points[offset + 3] as number,
          points[offset + 4] as number,
          points[offset + 5] as number,
          hit,
        );
        const distance = Math.sqrt(distanceSquared);
        point.copy(ray.direction).multiplyScalar(hit.rayT).add(ray.origin);
        const allowed = visual.radius + tolerance(point);
        if (distance > allowed) {
          continue;
        }
        if (!best || hit.rayT < best.rayDistance - 0.5 || (Math.abs(hit.rayT - best.rayDistance) <= 0.5 && distance < best.distance)) {
          let spanIndex = 0;
          for (let span = 0; span < visual.spanStarts.length - 1; span += 1) {
            if (index >= (visual.spanStarts[span] as number)) {
              spanIndex = span;
            }
          }
          best = {
            wireId: visual.id,
            rayDistance: hit.rayT,
            distance,
            spanIndex,
            point: new Vector3(
              (points[offset] as number) + ((points[offset + 3] as number) - (points[offset] as number)) * hit.segmentT,
              (points[offset + 1] as number) + ((points[offset + 4] as number) - (points[offset + 1] as number)) * hit.segmentT,
              (points[offset + 2] as number) + ((points[offset + 5] as number) - (points[offset + 2] as number)) * hit.segmentT,
            ),
          };
        }
      }
    }
    return best;
  }

  /** Geometry statistics for diagnostics, tests and benchmarks. */
  getStats(): { wires: number; triangles: number; materials: number; reallocations: number; updates: number } {
    let triangles = 0;
    let reallocations = 0;
    let updates = 0;
    for (const visual of this.visuals.values()) {
      triangles += visual.tube.triangleCount;
      reallocations += visual.tube.reallocationCount;
      updates += visual.tube.updateCount;
    }
    return { wires: this.visuals.size, triangles, materials: this.materials.size, reallocations, updates };
  }

  /** Per-wire geometry counters (tests verify that unrelated wires are not rebuilt). */
  getUpdateCount(wireId: string): number {
    return this.visuals.get(wireId)?.tube.updateCount ?? 0;
  }

  dispose(): void {
    this.unsubscribe();
    for (const visual of this.visuals.values()) {
      this.destroyVisual(visual);
    }
    this.visuals.clear();
    if (this.draft) {
      this.destroyVisual(this.draft);
      this.draft = null;
    }
    for (const mesh of [this.housings, this.tips, this.draftHousings, this.draftTips]) {
      if (mesh) {
        this.root.remove(mesh);
        mesh.dispose();
      }
    }
    this.housings = null;
    this.tips = null;
    this.draftHousings = null;
    this.draftTips = null;
    for (const material of this.materials.values()) {
      material.dispose();
    }
    this.materials.clear();
    this.housingGeometry.dispose();
    this.tipGeometry.dispose();
    this.housingMaterial.dispose();
    this.tipMaterial.dispose();
    this.byComponent.clear();
  }
}
