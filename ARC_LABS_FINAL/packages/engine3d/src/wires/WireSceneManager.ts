import {
  Box3,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector2,
  Vector3,
} from 'three';
import type { BufferGeometry, Object3D, Ray } from 'three';
import type { InstancePose, InstancePoseStore } from '../components/InstancePoseStore';
import type { ResolvedPin } from '../components/resolvedDefinition';
import { wireEndStyleFor } from '../connectivity/compatibility';
import type { WireEndStyle } from '../connectivity/compatibility';
import type { WireEndName } from '../connectivity/ProjectIndex';
import type { QualitySettings } from '../rendering/quality';
import type { PinReference, Vec3, Wire, WireRoute } from '../shared/contract';
import { chooseClipExit, edgeGuidePoint, pathEntersBody, pointInsideBody } from './wireExit';
import { WireObstacles } from './wireObstacles';
import { looseExit, WirePathSampler } from './wirePath';
import { chunkBoxes, pathsCloserThan, WIRE_GAP, WireSeparator } from './wireSeparation';
import type { SeparationObstacle, SeparationPath } from './wireSeparation';
import type { WirePathEnd, WirePathInput } from './wirePath';
import {
  BANANA_PLUG_DIAMETER,
  BANANA_PLUG_LENGTH,
  DEFAULT_WIRE_DIAMETER,
  LOOSE_END_HEIGHT,
  SNAP_CAP_ABOVE,
  SNAP_CAP_BELOW,
  SNAP_CAP_DIAMETER,
  SNAP_LEAD_HEIGHT,
  SNAP_LEAD_OFFSET,
  SNAP_SLEEVE_LENGTH,
  WIRE_CLIP_LENGTH,
  WIRE_HOUSING_LENGTH,
  WIRE_HOUSING_WIDTH,
  WIRE_TIP_LENGTH,
  wireTerminalFor,
} from './wireStyle';
import type { WireTerminalStyle } from './wireStyle';
import { WireTubeGeometry } from './WireTubeGeometry';

/**
 * Scene objects of all wires.
 *
 * Each wire is one mesh with its own small tube geometry; materials are shared per colour and
 * connector housings are drawn with two instanced meshes for the whole scene. A wire is only
 * rebuilt when its own data changes, its endpoints move, or a body enters/leaves its route.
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

/**
 * Kind of contact of a pin as the model of its component names it, or null when the model is
 * not loaded yet or does not say. Decides which connector is drawn at a wire end.
 */
export type ConnectorLookup = (definitionId: string, pinId: string) => string | null;

interface ResolvedEnd extends WirePathEnd {
  style: WireEndStyle;
  /** Dedicated connector of the contact (a snap cap, a banana plug), if it takes one. */
  terminal: WireTerminalStyle | null;
  loose: boolean;
  resolved: boolean;
  /** Storage for the exit direction, reused between rebuilds. */
  exitStore: Vector3;
  /**
   * Where the conductor leaves the connector. The connection point itself (`position`) for
   * every plain end; the side of the cap for a snap connector.
   */
  origin: Vector3;
  /** Direction that leads out of the component at this contact (world space, unit). */
  axis: Vector3;
  /** Component the end is attached to, or null for a loose end. */
  pose: InstancePose | null;
  /** Position of the other stud of the same snap terminal pair, if there is one (world space). */
  neighbour: Vector3;
  hasNeighbour: boolean;
}

/**
 * Connector bodies of one kind (snap caps, banana plugs) for all wires, drawn instanced. The
 * mesh is created when the first connector of the kind appears, so a scene without them pays
 * nothing.
 */
class ConnectorBatch {
  private mesh: InstancedMesh | null = null;
  private count = 0;

  constructor(
    private readonly root: Object3D,
    private readonly geometry: BufferGeometry,
    private readonly material: MeshStandardMaterial,
    private castShadow: boolean,
  ) {}

  /** Starts a new list of instances with room for `needed` connectors. */
  begin(needed: number): void {
    this.count = 0;
    if (needed === 0) {
      return;
    }
    if (!this.mesh || this.mesh.instanceMatrix.count < needed) {
      this.remove();
      const mesh = new InstancedMesh(this.geometry, this.material, Math.max(8, Math.ceil(needed * 1.5)));
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = this.castShadow;
      mesh.receiveShadow = false;
      mesh.count = 0;
      this.root.add(mesh);
      this.mesh = mesh;
    }
  }

  add(matrix: Matrix4, color: Color | null = null): void {
    const mesh = this.mesh;
    if (!mesh || this.count >= mesh.instanceMatrix.count) {
      return;
    }
    mesh.setMatrixAt(this.count, matrix);
    if (color) {
      mesh.setColorAt(this.count, color);
    }
    this.count += 1;
  }

  end(): void {
    const mesh = this.mesh;
    if (!mesh) {
      return;
    }
    mesh.count = this.count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.computeBoundingSphere();
  }

  setCastShadow(castShadow: boolean): void {
    this.castShadow = castShadow;
    if (this.mesh) {
      this.mesh.castShadow = castShadow;
    }
  }

  private remove(): void {
    if (this.mesh) {
      this.root.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = null;
    }
  }

  dispose(): void {
    this.remove();
  }
}

/** Shape of a connector body turned about the Y axis: radius and height, both in 0 .. 1. */
function turnedGeometry(profile: ReadonlyArray<readonly [number, number]>, segments: number): LatheGeometry {
  return new LatheGeometry(
    profile.map(([radius, height]) => new Vector2(radius, height)),
    segments,
  );
}

/** Cap of a battery snap connector: a low cylinder with a rounded upper edge. */
const SNAP_CAP_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.5, 0],
  [0.5, 0.7],
  [0.475, 0.86],
  [0.41, 0.96],
  [0.33, 1],
  [0, 1],
];

/** Sleeve of a 4 mm banana plug: a collar at the socket, the grip and the cable relief. */
const BANANA_PLUG_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.34, 0],
  [0.34, 0.1],
  [0.5, 0.15],
  [0.5, 0.66],
  [0.44, 0.74],
  [0.31, 0.94],
  [0.27, 1],
  [0, 1],
];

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
  /** Envelope of the authored and drawn paths, for third-party obstacle invalidation. */
  routingBounds: Box3;
  obstacleOwners: Set<string>;
  /**
   * Place in the order in which wires give way to each other: a wire keeps clear of every wire
   * with a lower number. Wires are numbered as they appear, so an existing wire stays where it
   * is when a new one is laid across it.
   */
  order: number;
  /** Box around the drawn wire and its plugs, for finding the wires it may touch. */
  separationBounds: Box3;
  /** Wires that pushed this wire aside at its last rebuild. */
  yieldedTo: Set<string>;
  /** The path the wire takes on its own, before it gives way to other wires. */
  routed: Float32Array;
  routedCount: number;
  routedSpans: number[];
  /** Radius the routed path was made for. */
  nextRadius: number;
  /** True when the routed path is up to date but the drawn wire is not. */
  stale: boolean;
  /** The drawn centre line as an obstacle for later wires. */
  lineObstacle: SeparationObstacle;
  /** Rigid connector bodies at the two ends (radius 0: nothing other wires have to avoid). */
  plugs: [SeparationObstacle, SeparationObstacle];
  blocked: boolean;
  state: WireState;
  color: string;
}

const DRAFT_ID = '\u0000draft';
const UP = new Vector3(0, 1, 0);

/** How far a wire keeps away from the edge of a body it is led around, beyond its own radius. */
const GUIDE_CLEARANCE = 1.6;
/** Gap between a wire that lies on the bench and the bench surface (avoids flicker of the two). */
const BENCH_CLEARANCE = 0.05;

function createResolvedEnd(): ResolvedEnd {
  return {
    position: new Vector3(),
    exit: null,
    stub: 0,
    style: 'male',
    terminal: null,
    loose: true,
    resolved: false,
    exitStore: new Vector3(),
    origin: new Vector3(),
    axis: new Vector3(0, 1, 0),
    pose: null,
    neighbour: new Vector3(),
    hasNeighbour: false,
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
  private readonly obstacles = new WireObstacles();
  private readonly separator = new WireSeparator();
  private readonly separationBox = new Box3();
  private nextOrder = 0;
  private separationEnabled = true;
  private readonly housingGeometry: BoxGeometry;
  private readonly tipGeometry: CylinderGeometry;
  private readonly housingMaterial = new MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.55, metalness: 0 });
  private readonly tipMaterial = new MeshStandardMaterial({ color: '#c9a94f', roughness: 0.3, metalness: 1 });
  private readonly snapGeometry = turnedGeometry(SNAP_CAP_PROFILE, 28);
  private readonly bananaGeometry = turnedGeometry(BANANA_PLUG_PROFILE, 20);
  private readonly snapMaterial = new MeshStandardMaterial({ color: '#202226', roughness: 0.46, metalness: 0 });
  /** White: a banana plug takes the colour of its wire per instance. */
  private readonly bananaMaterial = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0 });
  private readonly snaps: ConnectorBatch;
  private readonly bananas: ConnectorBatch;
  private readonly draftSnaps: ConnectorBatch;
  private readonly draftBananas: ConnectorBatch;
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
  private readonly scratchColor = new Color();
  private readonly waypointPool: Vector3[] = [];
  private readonly segmentHit = { rayT: 0, segmentT: 0 };
  /** Ends in the form the path sampler takes them (the conductor starts at `origin`). */
  private readonly pathStart: WirePathEnd = { position: new Vector3(), exit: null, stub: 0 };
  private readonly pathEnd: WirePathEnd = { position: new Vector3(), exit: null, stub: 0 };
  private readonly startGuide = new Vector3();
  private readonly endGuide = new Vector3();
  private readonly scratchGoalA = new Vector3();
  private readonly scratchGoalB = new Vector3();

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
    /** Kind of contact of a pin according to the loaded model; without it every clipped end is a plain clip. */
    private readonly connectorOf: ConnectorLookup | null = null,
  ) {
    this.quality = quality;
    this.castShadows = quality.shadows;
    this.housingGeometry = new BoxGeometry(1, 1, 1);
    this.housingGeometry.translate(0, 0.5, 0);
    this.tipGeometry = new CylinderGeometry(0.32, 0.32, 1, 6);
    this.tipGeometry.translate(0, -0.5, 0);
    this.snaps = new ConnectorBatch(root, this.snapGeometry, this.snapMaterial, this.castShadows);
    this.bananas = new ConnectorBatch(root, this.bananaGeometry, this.bananaMaterial, this.castShadows);
    // Connectors of the wire under construction never cast shadows (see `draftHousings`).
    this.draftSnaps = new ConnectorBatch(root, this.snapGeometry, this.snapMaterial, false);
    this.draftBananas = new ConnectorBatch(root, this.bananaGeometry, this.bananaMaterial, false);
    for (const pose of poses.values()) this.obstacles.replace(pose.id, pose);
    this.unsubscribe = poses.subscribe((componentId) => {
      const changed = this.obstacles.replace(componentId, poses.get(componentId));
      const attached = this.byComponent.get(componentId);
      if (attached) {
        for (const visual of attached) {
          visual.dirty = true;
        }
      }
      if (!changed.isEmpty()) {
        for (const visual of this.visuals.values()) {
          if (visual.dirty) continue;
          if (visual.obstacleOwners.has(componentId)) {
            visual.dirty = true;
          } else if (visual.routingBounds.intersectsBox(changed)) {
            visual.dirty = this.obstacles.intersectsPolyline(componentId, visual.polyline, visual.pointCount, visual.radius) ||
              visual.ends.some((end) => {
                if (!end.loose || !end.exit) return false;
                const tail = this.scratchGoalA.copy(end.position).addScaledVector(end.exit, -WIRE_TIP_LENGTH);
                const nose = this.scratchGoalB.copy(end.position).addScaledVector(end.exit, WIRE_HOUSING_LENGTH);
                return this.obstacles.intersectsSegment(componentId, tail, nose, Math.max(visual.radius, WIRE_HOUSING_WIDTH / Math.SQRT2));
              });
          }
        }
      }
      if (this.draft) this.draft.dirty = true;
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
        this.releaseDependents(visual);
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
      routingBounds: new Box3(),
      obstacleOwners: new Set(),
      order: draft === null ? (this.nextOrder += 1) : Infinity,
      separationBounds: new Box3(),
      yieldedTo: new Set(),
      routed: new Float32Array(0),
      routedCount: 0,
      routedSpans: [],
      nextRadius: DEFAULT_WIRE_DIAMETER / 2,
      stale: false,
      lineObstacle: { id, points: new Float32Array(0), count: 0, radius: DEFAULT_WIRE_DIAMETER / 2 },
      plugs: [
        { id, points: new Float32Array(6), count: 2, radius: 0 },
        { id, points: new Float32Array(6), count: 2, radius: 0 },
      ],
      blocked: false,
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
      // PVC insulation: smooth enough to show a highlight along the wire.
      material = new MeshStandardMaterial({ color, roughness: 0.4, metalness: 0 });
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
    visual.mesh.material = this.materialFor(visual.blocked ? '#cb8036' : color, visual.state, visual.draft !== null);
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
    this.snaps.setCastShadow(this.castShadows);
    this.bananas.setCastShadow(this.castShadows);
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

  /**
   * Marks the wires attached to a component for a rebuild. Used when the model of the component
   * has arrived: only then is it known which connector its contacts take.
   */
  markComponentDirty(componentId: string): void {
    const attached = this.byComponent.get(componentId);
    if (attached) {
      for (const visual of attached) {
        visual.dirty = true;
      }
    }
    if (this.draft?.components.includes(componentId)) {
      this.draft.dirty = true;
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
    target.terminal = null;
    target.pose = null;
    target.hasNeighbour = false;
    target.stub = WIRE_HOUSING_LENGTH - 1;
    if (endpoint?.pin) {
      const resolved = this.poses.resolvePin(endpoint.pin);
      if (resolved) {
        const { pose, pin } = resolved;
        target.position.copy(pin.wireAnchor).applyMatrix4(pose.matrix);
        target.origin.copy(target.position);
        const direction = this.scratchDirection.copy(pin.direction).transformDirection(pose.matrix);
        let style = wireEndStyleFor(pin.definition.contact);
        if (style === 'female' && direction.y < -0.5) {
          // A pin that points at the bench cannot take a jumper housing from below: the wire is
          // clipped to it instead.
          style = 'clip';
        }
        target.style = style;
        target.loose = false;
        target.resolved = true;
        target.pose = pose;
        const exit = target.exitStore;
        target.exit = exit;
        if (style === 'male') {
          exit.copy(direction).negate();
        } else if (style === 'female') {
          exit.copy(direction);
        } else {
          // Nothing fixes the direction of a clipped wire: it leaves the way that is free.
          const inverse = pose.definition ? this.poses.inverseOf(pose.id) : undefined;
          if (pose.definition && inverse) {
            chooseClipExit(pose.definition, pose.matrix, inverse, target.position, direction, exit);
            target.terminal = wireTerminalFor(this.connectorOf?.(pose.definition.id, pin.id));
            if (target.terminal === 'snap') {
              this.findNeighbourStud(pose, pin, target);
            }
          } else {
            exit.copy(direction).negate();
          }
          target.stub = target.terminal === 'banana' ? BANANA_PLUG_LENGTH - 1 : WIRE_CLIP_LENGTH - 0.6;
        }
        target.axis.copy(exit);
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
    target.origin.copy(target.position);
    return target;
  }

  /** The closest other stud of the component that also takes a snap cap (a 9 V battery has two). */
  private findNeighbourStud(pose: InstancePose, pin: ResolvedPin, target: ResolvedEnd): void {
    const definition = pose.definition;
    if (!definition || !this.connectorOf) {
      return;
    }
    let closest = Infinity;
    for (const other of definition.pins) {
      if (other === pin || wireTerminalFor(this.connectorOf(definition.id, other.id)) !== 'snap') {
        continue;
      }
      const distance = other.wireAnchor.distanceToSquared(pin.wireAnchor);
      if (distance < closest) {
        closest = distance;
        target.neighbour.copy(other.wireAnchor).applyMatrix4(pose.matrix);
        target.hasNeighbour = true;
      }
    }
  }

  /**
   * Places the lead of a snap connector.
   *
   * A single stud turns its lead towards the next point of the route. Two studs side by side
   * (a 9 V battery) wear one connector: two caps on a strap. Its leads leave the way the leads
   * of the real part do - at one end of the strap, side by side, or across the strap at the
   * stud - whichever of the four directions is closest to where the wire goes. A lead therefore
   * never runs over the other cap.
   */
  private aimSnapLead(end: ResolvedEnd, towards: Vector3): void {
    if (end.terminal !== 'snap') {
      return;
    }
    const axis = end.axis;
    const side = end.exitStore.subVectors(towards, end.position);
    side.addScaledVector(axis, -side.dot(axis));
    const reach = SNAP_CAP_DIAMETER / 2 - 0.9;
    end.origin.copy(end.position).addScaledVector(axis, SNAP_LEAD_HEIGHT);
    end.stub = SNAP_SLEEVE_LENGTH - 0.7;
    end.exit = side;

    const along = this.scratchPosition;
    if (end.hasNeighbour) {
      along.subVectors(end.neighbour, end.position);
      along.addScaledVector(axis, -along.dot(axis));
    }
    if (end.hasNeighbour && along.lengthSq() > 1e-6) {
      const spacing = along.length();
      along.multiplyScalar(1 / spacing);
      const across = this.scratchScale.crossVectors(axis, along).normalize();
      const forward = side.dot(along);
      const sideways = side.dot(across);
      if (Math.abs(forward) >= Math.abs(sideways)) {
        // Out of an end of the strap; the lead of the far stud runs inside the strap.
        const far = forward > 0;
        end.origin.addScaledVector(along, far ? spacing + reach : -reach).addScaledVector(across, SNAP_LEAD_OFFSET);
        side.copy(along).multiplyScalar(far ? 1 : -1);
      } else {
        side.copy(across).multiplyScalar(sideways < 0 ? -1 : 1);
        end.origin.addScaledVector(side, reach);
      }
      return;
    }
    if (side.lengthSq() < 1e-6) {
      // The route continues straight along the stud: any side will do.
      side.set(1, 0, 0).addScaledVector(axis, -axis.x);
      if (side.lengthSq() < 1e-6) {
        side.set(0, 0, 1);
      }
    }
    side.normalize();
    end.origin.addScaledVector(side, reach);
  }

  /**
   * The point a wire is led towards when it has to go around the body it starts on: the next
   * point of its route, or - for the lead of a snap connector, which leaves the cap sideways -
   * a point straight ahead, so that the lead crosses the nearest edge.
   */
  private guideGoal(end: ResolvedEnd, tip: Vector3, next: Vector3, scratch: Vector3): Vector3 {
    return end.terminal === 'snap' && end.exit ? scratch.copy(tip).addScaledVector(end.exit, 1000) : next;
  }

  /**
   * A point that leads the wire around the edge of the component an end is attached to, when
   * the sampled path runs through the body of that component.
   * @returns true when `target` holds a guide point.
   */
  private guideAroundBody(
    end: ResolvedEnd,
    points: Float32Array,
    count: number,
    tip: Vector3,
    next: Vector3,
    clearance: number,
    target: Vector3,
  ): boolean {
    const pose = end.pose;
    const definition = pose?.definition;
    if (!pose || !definition) {
      return false;
    }
    const inverse = this.poses.inverseOf(pose.id);
    // A wire whose connector itself is inside the body (a contact that has no free side) cannot
    // be led around it; a guide point would only send it through more of the body.
    if (!inverse || pointInsideBody(definition, inverse, tip) || !pathEntersBody(definition, inverse, points, 0, count)) {
      return false;
    }
    return edgeGuidePoint(definition, pose.matrix, inverse, tip, end.axis, next, clearance, target);
  }

  private rebuild(visual: WireVisual): void {
    const source = visual.wire ?? visual.draft;
    if (!source) {
      return;
    }
    const start = this.resolveEnd(visual.startOverride ?? source.start, visual.ends[0]);
    const end = this.resolveEnd(visual.endOverride ?? source.end, visual.ends[1]);
    const route = visual.routeOverride ?? source.route;
    const radius = (source.diameter ?? DEFAULT_WIRE_DIAMETER) / 2;
    visual.obstacleOwners.clear();
    const bounds = visual.routingBounds.makeEmpty();
    bounds.expandByPoint(start.position).expandByPoint(end.position);
    while (this.waypointPool.length < route.points.length) {
      this.waypointPool.push(new Vector3());
    }
    const waypoints = this.waypointPool.slice(0, route.points.length);
    route.points.forEach((point, index) => {
      const p = (waypoints[index] as Vector3).set(point.x, point.y, point.z);
      bounds.expandByPoint(p);
      this.restWaypoint(p, radius, visual.obstacleOwners);
    });
    // A disconnected plug laid on an instrument rests on its case, including the pin and housing.
    ([start, end] as const).forEach((dock, i) => {
      if (!dock.loose || !dock.resolved) return;
      const towards = i === 0 ? (waypoints[0] ?? end.position) : (waypoints.at(-1) ?? start.position);
      const direction = looseExit(dock.position, towards, this.scratchDirection);
      const tail = this.scratchGoalA.copy(dock.position).addScaledVector(direction, -WIRE_TIP_LENGTH);
      const nose = this.scratchGoalB.copy(dock.position).addScaledVector(direction, WIRE_HOUSING_LENGTH);
      bounds.expandByPoint(tail).expandByPoint(nose);
      dock.position.y += this.obstacles.lift(tail, nose, Math.max(radius, WIRE_HOUSING_WIDTH / Math.SQRT2), visual.obstacleOwners);
      const rise = dock.position.y - tail.y;
      tail.y += rise;
      nose.y += rise;
      bounds.expandByPoint(tail).expandByPoint(nose);
      dock.origin.copy(dock.position);
    });

    this.aimSnapLead(start, waypoints[0] ?? end.position);
    this.aimSnapLead(end, waypoints[waypoints.length - 1] ?? start.position);
    const pathStart = this.pathStart;
    const pathEnd = this.pathEnd;
    pathStart.position.copy(start.origin);
    pathStart.exit = start.exit;
    pathStart.stub = start.stub;
    pathEnd.position.copy(end.origin);
    pathEnd.exit = end.exit;
    pathEnd.stub = end.stub;
    const input: WirePathInput = { start: pathStart, end: pathEnd, waypoints, curvature: route.curvature, startGuide: null, endGuide: null };
    const options = { segmentLength: this.quality.wireSegmentLength, maxSegments: this.quality.wireMaxSegments };
    let result = this.sampler.sample(input, options);

    // A wire must not cut through the component it is attached to. Where the direct way does,
    // it is led around the edge of the body; a wider berth is tried once when that is not enough.
    for (const clearance of [radius + GUIDE_CLEARANCE, radius + GUIDE_CLEARANCE * 3, radius + GUIDE_CLEARANCE * 6]) {
      const first = this.guideGoal(start, result.startTip, waypoints[0] ?? result.endTip, this.scratchGoalA);
      const last = this.guideGoal(end, result.endTip, waypoints[waypoints.length - 1] ?? result.startTip, this.scratchGoalB);
      const guidedStart = this.guideAroundBody(start, result.points, result.count, result.startTip, first, clearance, this.startGuide);
      const guidedEnd = this.guideAroundBody(end, result.points, result.count, result.endTip, last, clearance, this.endGuide);
      if (!guidedStart && !guidedEnd) {
        break;
      }
      if (guidedStart) {
        input.startGuide = this.startGuide;
      }
      if (guidedEnd) {
        input.endGuide = this.endGuide;
      }
      result = this.sampler.sample(input, options);
    }

    // Loose ends take their direction from the route.
    if (start.loose) {
      start.exit = start.exitStore.copy(result.startExit);
    }
    if (end.loose) {
      end.exit = end.exitStore.copy(result.endExit);
    }

    // A slack wire comes to rest on the bench; it does not sink into it.
    const floor = radius + BENCH_CLEARANCE;
    for (let index = 0; index < result.count; index += 1) {
      const offset = index * 3 + 1;
      if ((result.points[offset] as number) < floor) {
        result.points[offset] = floor;
      }
    }

    for (let i = 0; i < result.count; i += 1) bounds.expandByPoint(this.scratchPosition.fromArray(result.points, 3 * i));
    bounds.expandByScalar(Math.max(radius, WIRE_HOUSING_WIDTH / Math.SQRT2) + 0.4);
    const routed = this.obstacles.route(result, radius, bounds, visual.obstacleOwners, start.pose?.id, end.pose?.id);
    if (routed.points !== result.points) {
      this.scratchGoalA.setScalar(radius + 0.4);
      for (let i = 0; i < routed.count; i += 1) {
        const p = this.scratchPosition.fromArray(routed.points, 3 * i);
        bounds.expandByPoint(this.scratchGoalB.copy(p).sub(this.scratchGoalA));
        bounds.expandByPoint(this.scratchGoalB.copy(p).add(this.scratchGoalA));
      }
    }
    if (visual.blocked !== Boolean(routed.blocked)) {
      visual.blocked = Boolean(routed.blocked);
      this.applyAppearance(visual);
    }
    // The path the wire takes on its own. What other wires make of it is decided in `finish`.
    if (visual.routed.length < routed.count * 3) {
      visual.routed = new Float32Array(Math.ceil(routed.count * 1.25) * 3);
    }
    visual.routed.set(routed.points.subarray(0, routed.count * 3));
    visual.routedCount = routed.count;
    visual.routedSpans = routed.spanStarts.slice();
    visual.nextRadius = radius;
    visual.dirty = false;
    visual.stale = true;
    if (this.updatePlugs(visual, radius) && visual.draft === null) {
      // Every wire keeps clear of a plug, whichever of the two was there first.
      for (const other of this.allVisuals()) {
        if (other === visual || other.dirty || other.stale || other.pointCount === 0) {
          continue;
        }
        other.stale =
          other.yieldedTo.has(visual.id) ||
          visual.plugs.some(
            (plug) =>
              plug.radius > 0 &&
              other.separationBounds.distanceToPoint(this.scratchPosition.fromArray(plug.points, 0)) < BANANA_PLUG_LENGTH + plug.radius &&
              pathsCloserThan(other.polyline, other.pointCount, plug.points, 2, other.radius + plug.radius + WIRE_GAP, other.lineObstacle.chunks),
          );
      }
    }
  }

  /**
   * Second half of a rebuild: moves the routed wire out of the wires that were there before it
   * and out of every plug, and writes its geometry. Repeated without a new routing when only
   * the wires around this one have changed.
   */
  private finish(visual: WireVisual): void {
    const radius = visual.nextRadius;
    const floor = radius + BENCH_CLEARANCE;
    const routed: SeparationPath = { points: visual.routed, count: visual.routedCount, spanStarts: visual.routedSpans };
    const drawn = this.separate(visual, routed, radius, floor);
    let lineChanged = visual.pointCount !== drawn.count || visual.radius !== radius;
    if (!lineChanged) {
      for (let i = 0; i < drawn.count * 3; i += 1) {
        if (visual.polyline[i] !== drawn.points[i]) {
          lineChanged = true;
          break;
        }
      }
    }
    if (visual.polyline.length < drawn.count * 3) {
      visual.polyline = new Float32Array(Math.ceil(drawn.count * 1.25) * 3);
    }
    visual.polyline.set(drawn.points.subarray(0, drawn.count * 3));
    visual.pointCount = drawn.count;
    visual.spanStarts = drawn.spanStarts.slice();
    visual.radius = radius;
    visual.tube.update(visual.polyline, visual.pointCount, visual.radius);
    visual.stale = false;
    this.capsDirty = true;
    if (visual.draft === null) {
      this.castersDirty = true;
    }

    visual.lineObstacle.points = visual.polyline;
    visual.lineObstacle.count = visual.pointCount;
    visual.lineObstacle.radius = radius;
    visual.lineObstacle.chunks = chunkBoxes(visual.polyline, visual.pointCount, visual.lineObstacle.chunks);
    const reach = visual.separationBounds.makeEmpty();
    for (let i = 0; i < visual.pointCount; i += 1) {
      reach.expandByPoint(this.scratchPosition.fromArray(visual.polyline, 3 * i));
    }
    reach.expandByScalar(radius + WIRE_GAP);
    for (const plug of visual.plugs) {
      if (plug.radius > 0) {
        for (let i = 0; i < 2; i += 1) {
          const p = this.scratchPosition.fromArray(plug.points, 3 * i);
          this.scratchGoalA.setScalar(plug.radius + WIRE_GAP);
          reach.expandByPoint(this.scratchGoalB.copy(p).sub(this.scratchGoalA));
          reach.expandByPoint(this.scratchGoalB.copy(p).add(this.scratchGoalA));
        }
      }
    }
    if (drawn !== routed) {
      // Bodies that come near the displaced stretch must wake this wire as well.
      visual.routingBounds.union(reach);
    }
    if (visual.draft === null && lineChanged) {
      // The wires that come after this one: those that gave way to it, and those it now touches.
      for (const other of this.allVisuals()) {
        if (other.order <= visual.order || other.dirty || other.stale || other.pointCount === 0) {
          continue;
        }
        other.stale =
          other.yieldedTo.has(visual.id) ||
          (other.separationBounds.intersectsBox(reach) &&
            pathsCloserThan(
              other.polyline,
              other.pointCount,
              visual.polyline,
              visual.pointCount,
              other.radius + radius + WIRE_GAP,
              other.lineObstacle.chunks,
              visual.lineObstacle.chunks,
            ));
      }
    }
  }

  /**
   * Describes the rigid connector bodies of a wire for the other wires: a banana plug, the
   * housing of a jumper. Clips and snap caps lie on their component and are left out.
   * @returns true when a body appeared, disappeared or moved.
   */
  private updatePlugs(visual: WireVisual, radius: number): boolean {
    let changed = false;
    visual.ends.forEach((end, index) => {
      const plug = visual.plugs[index] as SeparationObstacle;
      let size = 0;
      let length = 0;
      let base = end.position;
      if (end.resolved && end.exit) {
        if (end.terminal === 'banana') {
          size = BANANA_PLUG_DIAMETER / 2;
          length = BANANA_PLUG_LENGTH;
          base = end.origin;
        } else if (end.terminal === null && end.style !== 'clip') {
          size = Math.max(WIRE_HOUSING_WIDTH * 0.6, radius);
          length = WIRE_HOUSING_LENGTH;
        }
      }
      const points = plug.points;
      if (size > 0 && end.exit) {
        // A capsule that reaches from one end of the body to the other.
        const inset = Math.min(size * 0.8, length / 2 - 0.1);
        const from = this.scratchGoalA.copy(base).addScaledVector(end.exit, inset);
        const to = this.scratchGoalB.copy(base).addScaledVector(end.exit, length - inset);
        if (
          plug.radius !== size ||
          from.distanceToSquared(this.scratchPosition.fromArray(points, 0)) > 1e-10 ||
          to.distanceToSquared(this.scratchPosition.fromArray(points, 3)) > 1e-10
        ) {
          changed = true;
          from.toArray(points, 0);
          to.toArray(points, 3);
          plug.radius = size;
        }
      } else if (plug.radius !== 0) {
        plug.radius = 0;
        changed = true;
      }
    });
    return changed;
  }

  /**
   * Turns the mutual avoidance of wires on or off (on by default). With it off every wire takes
   * its own path and wires may run through each other; used to compare the two in tests.
   */
  setSeparation(enabled: boolean): void {
    if (this.separationEnabled !== enabled) {
      this.separationEnabled = enabled;
      for (const visual of this.allVisuals()) {
        visual.stale = visual.routedCount > 0;
      }
    }
  }

  /** Moves a routed wire out of the wires that were there before it and out of every plug. */
  private separate(visual: WireVisual, routed: SeparationPath, radius: number, floor: number): SeparationPath {
    visual.yieldedTo.clear();
    if (!this.separationEnabled || routed.count < 2) {
      return routed;
    }
    const box = this.separationBox.makeEmpty();
    for (let i = 0; i < routed.count; i += 1) {
      box.expandByPoint(this.scratchPosition.fromArray(routed.points, 3 * i));
    }
    box.expandByScalar(radius + 9);
    const others: SeparationObstacle[] = [];
    for (const other of this.visuals.values()) {
      if (other === visual || other.pointCount === 0 || !other.separationBounds.intersectsBox(box)) {
        continue;
      }
      if (other.order < visual.order) {
        others.push(other.lineObstacle);
      }
      for (const plug of other.plugs) {
        if (plug.radius > 0) {
          others.push(plug);
        }
      }
    }
    if (others.length === 0) {
      return routed;
    }
    const result = this.separator.separate(routed, radius, others, floor);
    if (!result) {
      return routed;
    }
    for (const id of result.yieldedTo) {
      visual.yieldedTo.add(id);
    }
    return result;
  }

  /** Before a wire is removed: the wires that gave way to it may take their own path again. */
  private releaseDependents(removed: WireVisual): void {
    for (const visual of this.allVisuals()) {
      if (visual.yieldedTo.has(removed.id)) {
        visual.stale = true;
      }
    }
  }

  /**
   * Brings every wire up to date. First each dirty wire is routed on its own, which also fixes
   * where its plugs are; then the wires are finished in the order in which they give way to
   * each other, so that each one sees the final shape of the wires before it.
   * @returns the number of wires whose geometry was rebuilt.
   */
  private settle(): number {
    let pending = false;
    for (const visual of this.allVisuals()) {
      if (visual.dirty) {
        this.rebuild(visual);
      }
      pending = pending || visual.stale;
    }
    if (!pending) {
      return 0;
    }
    let rebuilt = 0;
    for (const visual of this.allVisuals()) {
      if (visual.stale) {
        this.finish(visual);
        rebuilt += 1;
      }
    }
    return rebuilt;
  }

  /** Rebuilds dirty wires and connector housings. Returns true when anything changed. */
  flush(): boolean {
    const rebuilt = this.settle();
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

  /**
   * Writes the connectors of some wires into instanced meshes: the housings of plugged and
   * clipped ends, the bare tips of loose ends, the caps of snap connectors and banana plugs.
   */
  private writeCaps(
    visuals: readonly WireVisual[],
    housings: InstancedMesh,
    tips: InstancedMesh,
    snaps: ConnectorBatch,
    bananas: ConnectorBatch,
  ): void {
    let snapCount = 0;
    let bananaCount = 0;
    for (const visual of visuals) {
      for (const end of visual.ends) {
        if (end.resolved && end.exit) {
          // The connector of a pair of studs has two caps, whichever of them the wire is on.
          snapCount += end.terminal === 'snap' ? (end.hasNeighbour ? 2 : 1) : 0;
          bananaCount += end.terminal === 'banana' ? 1 : 0;
        }
      }
    }
    snaps.begin(snapCount);
    bananas.begin(bananaCount);

    let housingIndex = 0;
    let tipIndex = 0;
    for (const visual of visuals) {
      for (const end of visual.ends) {
        if (!end.resolved || !end.exit) {
          continue;
        }
        this.scratchQuaternion.setFromUnitVectors(UP, end.exit);
        if (end.terminal === 'banana') {
          // The plug stands in the socket; it has the colour of its wire.
          this.scratchScale.set(BANANA_PLUG_DIAMETER, BANANA_PLUG_LENGTH, BANANA_PLUG_DIAMETER);
          this.scratchMatrix.compose(end.origin, this.scratchQuaternion, this.scratchScale);
          bananas.add(this.scratchMatrix, this.scratchColor.set(visual.color));
          continue;
        }
        if (end.terminal === 'snap') {
          // The sleeve through which the lead leaves the cap...
          const sleeve = Math.max(visual.radius * 2 + 1, 2.2);
          this.scratchScale.set(sleeve, SNAP_SLEEVE_LENGTH, sleeve);
          this.scratchPosition.copy(end.origin).addScaledVector(end.exit, -0.9);
          this.scratchMatrix.compose(this.scratchPosition, this.scratchQuaternion, this.scratchScale);
          housings.setMatrixAt(housingIndex, this.scratchMatrix);
          housingIndex += 1;
          // ...and the cap itself, pressed over the stud.
          this.scratchQuaternion.setFromUnitVectors(UP, end.axis);
          this.scratchScale.set(SNAP_CAP_DIAMETER, SNAP_CAP_BELOW + SNAP_CAP_ABOVE, SNAP_CAP_DIAMETER);
          this.scratchPosition.copy(end.position).addScaledVector(end.axis, -SNAP_CAP_BELOW);
          this.scratchMatrix.compose(this.scratchPosition, this.scratchQuaternion, this.scratchScale);
          snaps.add(this.scratchMatrix);
          if (end.hasNeighbour) {
            // Two studs wear one connector: the second cap and the strap that joins the two.
            this.scratchPosition.copy(end.neighbour).addScaledVector(end.axis, -SNAP_CAP_BELOW);
            this.scratchMatrix.compose(this.scratchPosition, this.scratchQuaternion, this.scratchScale);
            snaps.add(this.scratchMatrix);
            const along = this.scratchDirection.subVectors(end.neighbour, end.position);
            const spacing = along.length();
            if (spacing > 1e-3) {
              along.multiplyScalar(1 / spacing);
              const across = this.scratchScale.crossVectors(end.axis, along).normalize();
              const thickness = (SNAP_CAP_BELOW + SNAP_CAP_ABOVE) * 0.8;
              // The housing box is one unit long along its Y axis, which is laid along the strap.
              // (The width axis is negated to keep the basis right-handed.)
              this.scratchMatrix.makeBasis(
                across.multiplyScalar(-SNAP_CAP_DIAMETER * 0.88),
                along.multiplyScalar(spacing),
                this.scratchPosition.copy(end.axis).multiplyScalar(thickness),
              );
              this.scratchPosition.copy(end.position).addScaledVector(end.axis, thickness / 2 - SNAP_CAP_BELOW);
              this.scratchMatrix.setPosition(this.scratchPosition);
              housings.setMatrixAt(housingIndex, this.scratchMatrix);
              housingIndex += 1;
            }
          }
          continue;
        }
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
    snaps.end();
    bananas.end();
  }

  private updateCaps(): void {
    let snapEnds = 0;
    for (const visual of this.visuals.values()) {
      for (const end of visual.ends) {
        snapEnds += end.terminal === 'snap' ? 1 : 0;
      }
    }
    this.ensureCapMeshes(this.visuals.size * 2 + snapEnds);
    this.writeCaps(Array.from(this.visuals.values()), this.housings as InstancedMesh, this.tips as InstancedMesh, this.snaps, this.bananas);

    if (this.draft && !this.draftHousings) {
      // Two ends, each with at most a sleeve and a strap.
      this.draftHousings = new InstancedMesh(this.housingGeometry, this.housingMaterial, 4);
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
      this.writeCaps(this.draft ? [this.draft] : [], this.draftHousings, this.draftTips, this.draftSnaps, this.draftBananas);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------------------------

  /** Put a waypoint resting inside a solid or below the workbench on the first free surface. */
  restWaypoint(point: Vector3, radius: number, affected?: Set<string>): Vector3 {
    point.y = Math.max(point.y, radius + BENCH_CLEARANCE);
    point.y += this.obstacles.lift(point, point, radius, affected);
    return point;
  }

  /** A covered waypoint is drawn on the body until it is uncovered; do not alter its saved position. */
  getRoutePoint(wireId: string, index: number): Vector3 | null {
    const line = this.getPolyline(wireId);
    if (!line || index < 0 || index >= line.spanStarts.length - 2) return null;
    return new Vector3().fromArray(line.points, 3 * line.spanStarts[index + 1]!);
  }

  isRouteBlocked(wireId: string): boolean {
    const visual = this.visuals.get(wireId);
    this.settle();
    return visual?.blocked ?? false;
  }

  /** Sampled centre line of a wire (valid until the next flush). */
  getPolyline(wireId: string): { points: Float32Array; count: number; spanStarts: readonly number[] } | null {
    const visual = this.visuals.get(wireId);
    if (!visual) {
      return null;
    }
    this.settle();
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
    this.settle();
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
    this.settle();
    let best: WirePickResult | null = null;
    const hit = this.segmentHit;
    const point = this.scratchPosition;
    for (const visual of this.visuals.values()) {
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
    for (const batch of [this.snaps, this.bananas, this.draftSnaps, this.draftBananas]) {
      batch.dispose();
    }
    this.housingGeometry.dispose();
    this.tipGeometry.dispose();
    this.snapGeometry.dispose();
    this.bananaGeometry.dispose();
    this.housingMaterial.dispose();
    this.tipMaterial.dispose();
    this.snapMaterial.dispose();
    this.bananaMaterial.dispose();
    this.byComponent.clear();
    this.obstacles.clear();
  }
}
