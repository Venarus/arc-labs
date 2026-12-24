import { Box3, Color, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Ray, Vector3 } from 'three';
import type { BufferGeometry, Material, MeshStandardMaterial, Object3D, Texture } from 'three';
import type { AssetDynamicNode, AssetPart, PreparedAsset } from '../assets/AssetManager';
import type { InstancedPartPool, InstancingManager, SlotHandle } from '../rendering/InstancedPartPool';
import type { ComponentVisualState, VisualBinding } from '../shared/contract';
import type { ResolvedDefinition } from './resolvedDefinition';

/**
 * Visual representation of one component instance.
 *
 * Static parts are drawn through shared GPU instancing pools whenever instancing is enabled.
 * Nodes that are driven by visual bindings stay instanced too, until a binding needs a
 * per-instance material (emissive output); only then that node is drawn as individual meshes
 * with cloned materials. Geometry is always shared with the asset.
 */

export interface VisualContext {
  /** Parent of individually drawn meshes. */
  root: Object3D;
  /** Instancing pools, or null to draw every part as its own mesh. */
  instancing: InstancingManager | null;
  shadows: { cast: boolean; receive: boolean };
  /** Unit cube centred at the origin, used for placeholders. */
  placeholderGeometry: BufferGeometry;
  placeholderMaterial: Material;
}

interface PartSlot {
  part: AssetPart;
  pool: InstancedPartPool | null;
  handle: SlotHandle | null;
  mesh: Mesh | null;
}

interface DynamicState {
  node: AssetDynamicNode;
  slots: PartSlot[];
  /** Additional transform in component-local space produced by translate / rotate bindings. */
  offset: Matrix4;
  hasOffset: boolean;
  visible: boolean;
  /** True while the node is drawn with per-instance materials. */
  promoted: boolean;
  materials: Material[];
  /** Picture the host draws on the node (the screen of an instrument), or null. */
  display: Texture | null;
}

/** Where a ray meets a binding-driven node of a component, in component-local space. */
export interface NodeHit {
  node: string;
  point: Vector3;
  /** Distance from the origin of the ray, in the units of the component (millimetres). */
  distance: number;
}

/** Share of its own colour a lamp shows while it is dark: LED plastic looks dull next to one that shines. */
const DARK_LAMP = 0.3;
/** Where a lamp shines, its light is what is seen of it and not the plastic under it: the colour stays pure. */
const OUTSHINE = `#include <emissivemap_fragment>
	diffuseColor.rgb *= 1.0 - smoothstep( 0.0, 0.2, max( totalEmissiveRadiance.r, max( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) ) );`;

function screenMaterial(picture: Texture): Material {
  const material = new MeshBasicMaterial({ map: picture, toneMapped: false });
  material.name = 'notreda-display';
  return material;
}

const LAMP_MATERIAL = 'notreda-lamps';

/** The material of a lamp, lit by the picture; null for a material that cannot shine. */
function lampMaterial(own: Material, picture: Texture): Material | null {
  if (!(own as MeshStandardMaterial).isMeshStandardMaterial) return null;
  const material = own.clone() as MeshStandardMaterial;
  material.name = LAMP_MATERIAL;
  material.color.multiplyScalar(DARK_LAMP);
  material.emissive.setScalar(1);
  material.emissiveMap = picture;
  material.emissiveIntensity = 1;
  // Tone mapping turns bright colours pale; the colour of a lamp is the one the picture gives it.
  material.toneMapped = false;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', OUTSHINE);
  };
  material.customProgramCacheKey = () => 'notreda-lamps';
  // A clear lens lets the light through to the eye, not the board behind it.
  material.transparent = false;
  material.opacity = 1;
  return material;
}

const WHITE = new Color(1, 1, 1);
const ZERO_SCALE = new Matrix4().makeScale(0, 0, 0);
const scratchMatrix = new Matrix4();
const scratchMatrixB = new Matrix4();
const scratchPivot = new Matrix4();
const scratchAxis = new Vector3();
const scratchQuaternion = new Quaternion();
const scratchRay = new Ray();
const scratchBox = new Box3();
const scratchPoint = new Vector3();

let partCounter = 0;
const partKeys = new WeakMap<AssetPart, string>();

function partKey(definitionId: string, part: AssetPart): string {
  let key = partKeys.get(part);
  if (!key) {
    partCounter += 1;
    key = `${definitionId}|${partCounter}`;
    partKeys.set(part, key);
  }
  return key;
}

/** Numeric value of a state channel, or undefined when the state does not provide it. */
export function channelValue(state: ComponentVisualState, channel: string): number | undefined {
  // The named fields are what the simulation reports; a channel of the same name is where a
  // property puts a control (the cap of a switch that follows "closed") until it does.
  switch (channel) {
    case 'brightness':
      return state.brightness ?? state.channels?.brightness;
    case 'angleDeg':
      return state.angleDeg ?? state.channels?.angleDeg;
    case 'closed':
      return state.closed === undefined ? state.channels?.closed : state.closed ? 1 : 0;
    case 'energized':
      return state.energized === undefined ? state.channels?.energized : state.energized ? 1 : 0;
    default:
      return state.channels?.[channel];
  }
}

export class ComponentVisual {
  readonly instanceId: string;
  readonly hasAsset: boolean;
  private readonly context: VisualContext;
  private readonly definition: ResolvedDefinition | undefined;
  private readonly asset: PreparedAsset | null;
  private readonly matrix = new Matrix4();
  private staticSlots: PartSlot[] = [];
  private readonly dynamic = new Map<string, DynamicState>();
  private placeholder: Mesh | null = null;
  private lodIndex = 0;
  private tint: Color | null = null;
  private disposed = false;

  constructor(
    context: VisualContext,
    instanceId: string,
    definition: ResolvedDefinition | undefined,
    asset: PreparedAsset | null,
  ) {
    this.context = context;
    this.instanceId = instanceId;
    this.definition = definition;
    this.asset = asset;
    this.hasAsset = asset !== null;

    if (asset) {
      this.staticSlots = this.createSlots((asset.lods[0] as { parts: AssetPart[] }).parts);
      for (const node of asset.dynamicNodes.values()) {
        this.dynamic.set(node.name, {
          node,
          slots: this.createSlots(node.parts),
          offset: new Matrix4(),
          hasOffset: false,
          visible: true,
          promoted: false,
          materials: [],
          display: null,
        });
      }
    } else {
      const mesh = new Mesh(context.placeholderGeometry, context.placeholderMaterial);
      mesh.matrixAutoUpdate = false;
      mesh.userData.notredaInstanceId = instanceId;
      context.root.add(mesh);
      this.placeholder = mesh;
    }
  }

  get lodCount(): number {
    return this.asset ? this.asset.lods.length : 1;
  }

  get currentLod(): number {
    return this.lodIndex;
  }

  /** Triangles currently submitted for this instance. */
  get triangleCount(): number {
    if (!this.asset) {
      return 12;
    }
    let triangles = (this.asset.lods[this.lodIndex] as { triangles: number }).triangles;
    for (const state of this.dynamic.values()) {
      for (const slot of state.slots) {
        triangles += slot.part.triangles;
      }
    }
    return triangles;
  }

  private createSlots(parts: readonly AssetPart[]): PartSlot[] {
    return parts.map((part) => this.createSlot(part, part.material));
  }

  private createSlot(part: AssetPart, material: Material, forceMesh = false): PartSlot {
    const instancing = this.context.instancing;
    if (instancing && !forceMesh && this.asset) {
      const pool = instancing.getPool(partKey(this.asset.definitionId, part), part.geometry, part.material, part.matrix);
      const handle = pool.allocate();
      if (this.tint) {
        pool.setTint(handle, this.tint);
      }
      return { part, pool, handle, mesh: null };
    }
    const mesh = new Mesh(part.geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = this.context.shadows.cast;
    mesh.receiveShadow = this.context.shadows.receive;
    mesh.userData.notredaInstanceId = this.instanceId;
    this.context.root.add(mesh);
    return { part, pool: null, handle: null, mesh };
  }

  private destroySlot(slot: PartSlot): void {
    if (slot.pool && slot.handle) {
      slot.pool.release(slot.handle);
    }
    if (slot.mesh) {
      this.context.root.remove(slot.mesh);
    }
    slot.pool = null;
    slot.handle = null;
    slot.mesh = null;
  }

  private writeSlot(slot: PartSlot, instanceMatrix: Matrix4, visible: boolean): void {
    if (slot.pool && slot.handle) {
      if (visible) {
        slot.pool.setInstanceMatrix(slot.handle, instanceMatrix);
      } else {
        slot.pool.setInstanceMatrix(slot.handle, ZERO_SCALE);
      }
    } else if (slot.mesh) {
      slot.mesh.visible = visible;
      slot.mesh.matrix.multiplyMatrices(instanceMatrix, slot.part.matrix);
      slot.mesh.matrixWorldNeedsUpdate = true;
    }
  }

  private writeAll(): void {
    if (this.placeholder) {
      const bounds = this.definition?.localBounds;
      if (bounds) {
        const center = bounds.getCenter(scratchAxis);
        scratchMatrix.makeTranslation(center.x, center.y, center.z);
        const size = bounds.getSize(scratchAxis);
        scratchMatrixB.makeScale(Math.max(size.x, 0.5), Math.max(size.y, 0.5), Math.max(size.z, 0.5));
        scratchMatrix.multiply(scratchMatrixB);
      } else {
        scratchMatrix.makeTranslation(0, 5, 0).multiply(scratchMatrixB.makeScale(10, 10, 10));
      }
      this.placeholder.matrix.multiplyMatrices(this.matrix, scratchMatrix);
      this.placeholder.matrixWorldNeedsUpdate = true;
      return;
    }
    for (const slot of this.staticSlots) {
      this.writeSlot(slot, this.matrix, true);
    }
    for (const state of this.dynamic.values()) {
      this.writeDynamic(state);
    }
  }

  private writeDynamic(state: DynamicState): void {
    const matrix = state.hasOffset ? scratchMatrixB.multiplyMatrices(this.matrix, state.offset) : this.matrix;
    for (const slot of state.slots) {
      this.writeSlot(slot, matrix, state.visible);
    }
  }

  /** Sets the world matrix of the component instance. */
  setMatrix(matrix: Matrix4): void {
    if (this.disposed) {
      return;
    }
    this.matrix.copy(matrix);
    this.writeAll();
  }

  /** Multiplies the instance colour (selection / validity feedback). Null removes the tint. */
  setTint(color: Color | null): void {
    if (this.disposed) {
      return;
    }
    this.tint = color ? (this.tint ?? new Color()).copy(color) : null;
    const applied = this.tint ?? WHITE;
    const apply = (slot: PartSlot): void => {
      if (slot.pool && slot.handle) {
        slot.pool.setTint(slot.handle, applied);
      }
    };
    this.staticSlots.forEach(apply);
    for (const state of this.dynamic.values()) {
      state.slots.forEach(apply);
    }
  }

  /** Switches the level of detail of the static parts. */
  setLod(index: number): void {
    if (this.disposed || !this.asset) {
      return;
    }
    const clamped = Math.max(0, Math.min(this.asset.lods.length - 1, index));
    if (clamped === this.lodIndex) {
      return;
    }
    for (const slot of this.staticSlots) {
      this.destroySlot(slot);
    }
    this.lodIndex = clamped;
    this.staticSlots = this.createSlots((this.asset.lods[clamped] as { parts: AssetPart[] }).parts);
    for (const slot of this.staticSlots) {
      this.writeSlot(slot, this.matrix, true);
    }
  }

  /**
   * Applies an externally supplied simulation state through the definition's visual bindings.
   * Passing null restores the neutral appearance.
   * @returns true when a node moved or changed visibility (its shadow has to be redrawn);
   *          false for changes of appearance only, such as the brightness of an LED.
   */
  applyState(state: ComponentVisualState | null): boolean {
    if (this.disposed || !this.asset) {
      return false;
    }
    const bindings = this.definition?.definition.visualBindings ?? [];
    const touched = new Set<string>();
    const before = new Map<DynamicState, { offset: Matrix4; visible: boolean }>();

    for (const dynamic of this.dynamic.values()) {
      before.set(dynamic, { offset: dynamic.offset.clone(), visible: dynamic.visible });
      dynamic.offset.identity();
      dynamic.hasOffset = false;
      dynamic.visible = true;
    }

    let needsEmissive: Map<string, { binding: VisualBinding; value: number; color: string }> | null = null;
    let needsColor: Map<string, string> | null = null;
    if (state) {
      for (const binding of bindings) {
        const dynamic = this.dynamic.get(binding.node);
        if (binding.kind === 'color') {
          // The colour of a property: the insulation of a jumper wire, the lens of an LED.
          const tint = state.tints?.[binding.channel];
          if (dynamic && tint !== undefined) {
            needsColor ??= new Map();
            needsColor.set(binding.node, tint);
          }
          continue;
        }
        const value = channelValue(state, binding.channel);
        if (!dynamic || value === undefined || !Number.isFinite(value)) {
          continue;
        }
        touched.add(binding.node);
        switch (binding.kind) {
          case 'emissive': {
            needsEmissive ??= new Map();
            needsEmissive.set(binding.node, {
              binding,
              value: Math.min(1, Math.max(0, value)),
              color: state.color ?? binding.color ?? '#ffffff',
            });
            break;
          }
          case 'translate': {
            const axis = binding.axis ?? { x: 0, y: 1, z: 0 };
            const travel = (binding.distance ?? 0) * value;
            scratchAxis.set(axis.x, axis.y, axis.z).normalize().multiplyScalar(travel);
            dynamic.offset.premultiply(scratchMatrix.makeTranslation(scratchAxis.x, scratchAxis.y, scratchAxis.z));
            dynamic.hasOffset = true;
            break;
          }
          case 'rotate': {
            const axis = binding.axis ?? { x: 0, y: 1, z: 0 };
            const pivot = binding.pivot ?? { x: 0, y: 0, z: 0 };
            scratchQuaternion.setFromAxisAngle(scratchAxis.set(axis.x, axis.y, axis.z).normalize(), (value * Math.PI) / 180);
            scratchMatrix.makeRotationFromQuaternion(scratchQuaternion);
            scratchPivot.makeTranslation(pivot.x, pivot.y, pivot.z);
            scratchMatrix.premultiply(scratchPivot);
            scratchMatrix.multiply(scratchPivot.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
            dynamic.offset.premultiply(scratchMatrix);
            dynamic.hasOffset = true;
            break;
          }
          case 'visibility': {
            dynamic.visible = value >= (binding.threshold ?? 0.5);
            break;
          }
          default:
            break;
        }
      }
    }

    for (const dynamic of this.dynamic.values()) {
      const emissive = needsEmissive?.get(dynamic.node.name);
      const tint = needsColor?.get(dynamic.node.name);
      if (dynamic.display) {
        // A screen keeps the picture of the host; brightness channels do not apply to it.
      } else if (emissive || tint !== undefined) {
        this.promote(dynamic);
        for (const [index, material] of dynamic.materials.entries()) {
          const standard = material as MeshStandardMaterial;
          const original = dynamic.node.parts[index]?.material as MeshStandardMaterial | undefined;
          if (standard.color && original?.color) {
            // Painted with the colour of the property, or back to the colour of the model.
            if (tint !== undefined) {
              standard.color.set(tint);
            } else {
              standard.color.copy(original.color);
            }
          }
          if (standard.emissive) {
            if (emissive) {
              standard.emissive.set(emissive.color);
              standard.emissiveIntensity = (emissive.binding.maxIntensity ?? 1) * emissive.value;
            } else if (original?.emissive) {
              standard.emissive.copy(original.emissive);
              standard.emissiveIntensity = original.emissiveIntensity;
            }
          }
        }
      } else if (dynamic.promoted) {
        this.demote(dynamic);
      }
      this.writeDynamic(dynamic);
    }

    for (const [dynamic, previous] of before) {
      if (previous.visible !== dynamic.visible || !previous.offset.equals(dynamic.offset)) {
        return true;
      }
    }
    return false;
  }

  /** Draws a dynamic node with per-instance materials. */
  private promote(state: DynamicState): void {
    if (state.promoted) {
      return;
    }
    const slots: PartSlot[] = [];
    for (const slot of state.slots) {
      this.destroySlot(slot);
      const material = slot.part.material.clone();
      state.materials.push(material);
      slots.push(this.createSlot(slot.part, material, true));
    }
    state.slots = slots;
    state.promoted = true;
  }

  private demote(state: DynamicState): void {
    if (!state.promoted) {
      return;
    }
    for (const slot of state.slots) {
      this.destroySlot(slot);
    }
    for (const material of state.materials) {
      material.dispose();
    }
    state.materials.length = 0;
    state.slots = this.createSlots(state.node.parts);
    state.promoted = false;
  }

  /**
   * Draws a picture on a node of the model (the screen of an instrument) or, with null, returns
   * the node to its own material. The picture is shown as it is: unlit and without tone mapping,
   * the way a lit screen looks. With `lamps` it is the light of the node instead: the lamps keep
   * their material and shine in the colours of the picture. The texture belongs to the caller.
   * @returns false when the model has no such node.
   */
  setDisplay(nodeName: string, texture: Texture | null, lamps = false): boolean {
    const state = this.dynamic.get(nodeName);
    if (this.disposed || !state) {
      return false;
    }
    if (state.display === texture) {
      return true;
    }
    this.demote(state);
    state.display = texture;
    if (texture) {
      const slots: PartSlot[] = [];
      for (const slot of state.slots) {
        const material = (lamps && lampMaterial(slot.part.material, texture)) || screenMaterial(texture);
        state.materials.push(material);
        this.destroySlot(slot);
        slots.push(this.createSlot(slot.part, material, true));
      }
      state.slots = slots;
      state.promoted = true;
    }
    this.writeDynamic(state);
    return true;
  }

  /** True when the model has the node and it is driven by a binding. */
  hasDynamicNode(nodeName: string): boolean {
    return this.dynamic.has(nodeName);
  }

  /** Bounds of a binding-driven node at rest, in component-local millimetres, or null when the model has no such node. */
  getNodeBounds(nodeName: string, target: Box3 = new Box3()): Box3 | null {
    const state = this.dynamic.get(nodeName);
    return state ? target.copy(state.node.bounds) : null;
  }

  /**
   * The nearest of the given nodes that a ray meets, with the nodes where their bindings have
   * moved them. The ray is given in component-local space; nodes are tested as boxes grown by
   * `margin`, which makes small parts (the slider of a DIP switch) easy to take hold of.
   */
  pickNode(localRay: Ray, nodes: Iterable<string>, margin = 0): NodeHit | null {
    if (this.disposed) {
      return null;
    }
    let best: NodeHit | null = null;
    for (const name of nodes) {
      const state = this.dynamic.get(name);
      if (!state || !state.visible || state.node.bounds.isEmpty()) {
        continue;
      }
      scratchRay.copy(localRay);
      if (state.hasOffset) {
        scratchRay.applyMatrix4(scratchMatrix.copy(state.offset).invert());
      }
      scratchBox.copy(state.node.bounds).expandByScalar(margin);
      if (!scratchRay.intersectBox(scratchBox, scratchPoint)) {
        continue;
      }
      if (state.hasOffset) {
        scratchPoint.applyMatrix4(state.offset);
      }
      const distance = scratchPoint.distanceTo(localRay.origin);
      if (!best || distance < best.distance) {
        best = best ?? { node: name, point: new Vector3(), distance };
        best.node = name;
        best.distance = distance;
        best.point.copy(scratchPoint);
      }
    }
    return best;
  }

  /** State of a binding-driven node, for diagnostics and tests. */
  inspectDynamicNode(nodeName: string): {
    promoted: boolean;
    visible: boolean;
    emissiveIntensity: number;
    emissiveHex: string | null;
    offset: { x: number; y: number; z: number };
    /** Rotation of the node about its binding axis, in degrees (0 for a node that only slides). */
    rotationDeg: number;
    display: boolean;
    /** The picture shines through the material of the model instead of covering it. */
    lamps: boolean;
    /** Colour of the per-instance material, when the node is drawn with one. */
    colorHex: string | null;
  } | null {
    const state = this.dynamic.get(nodeName);
    if (!state) {
      return null;
    }
    const material = state.display ? undefined : (state.materials[0] as MeshStandardMaterial | undefined);
    scratchAxis.setFromMatrixPosition(state.offset);
    scratchQuaternion.setFromRotationMatrix(state.offset);
    return {
      promoted: state.promoted,
      visible: state.visible,
      emissiveIntensity: material?.emissiveIntensity ?? 0,
      emissiveHex: material?.emissive ? `#${material.emissive.getHexString()}` : null,
      offset: { x: scratchAxis.x, y: scratchAxis.y, z: scratchAxis.z },
      rotationDeg: (2 * Math.acos(Math.min(1, Math.abs(scratchQuaternion.w))) * 180) / Math.PI,
      display: state.display !== null,
      lamps: state.display !== null && state.materials[0]?.name === LAMP_MATERIAL,
      colorHex: material?.color ? `#${material.color.getHexString()}` : null,
    };
  }

  setShadows(cast: boolean, receive: boolean): void {
    const apply = (slot: PartSlot): void => {
      if (slot.mesh) {
        slot.mesh.castShadow = cast;
        slot.mesh.receiveShadow = receive;
      }
    };
    this.staticSlots.forEach(apply);
    for (const state of this.dynamic.values()) {
      state.slots.forEach(apply);
    }
  }

  /** Releases instancing slots, meshes and per-instance materials. Shared assets are untouched. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const slot of this.staticSlots) {
      this.destroySlot(slot);
    }
    this.staticSlots.length = 0;
    for (const state of this.dynamic.values()) {
      for (const slot of state.slots) {
        this.destroySlot(slot);
      }
      for (const material of state.materials) {
        material.dispose();
      }
      state.materials.length = 0;
    }
    this.dynamic.clear();
    if (this.placeholder) {
      this.context.root.remove(this.placeholder);
      this.placeholder = null;
    }
  }
}
