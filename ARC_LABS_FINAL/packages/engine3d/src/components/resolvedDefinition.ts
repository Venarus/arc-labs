import { Box3, Vector3 } from 'three';
import { isPlugContact, isSocketContact, pinCapacity } from '../connectivity/compatibility';
import type {
  ComponentDefinition,
  ConnectionGroup,
  PartControl,
  PinDefinition,
  SupportSurface,
} from '../shared/contract';

/** Pin metadata prepared for fast geometric and connectivity queries. */
export interface ResolvedPin {
  readonly definition: PinDefinition;
  readonly id: string;
  readonly index: number;
  /** Mating point in component-local millimetres. */
  readonly position: Vector3;
  /** Unit insertion direction in component-local space. */
  readonly direction: Vector3;
  /** Wire attachment point in component-local millimetres. */
  readonly wireAnchor: Vector3;
  readonly capacity: number;
  readonly isPlug: boolean;
  readonly isSocket: boolean;
  /** ID of the internal connection group this pin belongs to, if any. */
  readonly groupId: string | null;
}

export interface ResolvedCollisionBox {
  readonly role: 'body' | 'pin';
  readonly box: Box3;
  readonly center: Vector3;
  readonly halfSize: Vector3;
}

/** Uniform grid over the socket pins of one definition, in component-local space. */
export class SocketGrid {
  private readonly cells = new Map<string, ResolvedPin[]>();

  constructor(
    pins: readonly ResolvedPin[],
    private readonly cellSize: number,
  ) {
    for (const pin of pins) {
      const key = this.keyFor(pin.position.x, pin.position.y, pin.position.z);
      const bucket = this.cells.get(key);
      if (bucket) {
        bucket.push(pin);
      } else {
        this.cells.set(key, [pin]);
      }
    }
  }

  private keyFor(x: number, y: number, z: number): string {
    const size = this.cellSize;
    return `${Math.floor(x / size)},${Math.floor(y / size)},${Math.floor(z / size)}`;
  }

  /** Collects socket pins whose mating point lies within `radius` of `point` (local space). */
  query(point: Vector3, radius: number, out: ResolvedPin[] = []): ResolvedPin[] {
    const size = this.cellSize;
    const minX = Math.floor((point.x - radius) / size);
    const maxX = Math.floor((point.x + radius) / size);
    const minY = Math.floor((point.y - radius) / size);
    const maxY = Math.floor((point.y + radius) / size);
    const minZ = Math.floor((point.z - radius) / size);
    const maxZ = Math.floor((point.z + radius) / size);
    const radiusSquared = radius * radius;
    for (let ix = minX; ix <= maxX; ix += 1) {
      for (let iy = minY; iy <= maxY; iy += 1) {
        for (let iz = minZ; iz <= maxZ; iz += 1) {
          const bucket = this.cells.get(`${ix},${iy},${iz}`);
          if (!bucket) {
            continue;
          }
          for (const pin of bucket) {
            if (pin.position.distanceToSquared(point) <= radiusSquared) {
              out.push(pin);
            }
          }
        }
      }
    }
    return out;
  }
}

/** A validated component definition with derived lookup structures. */
export interface ResolvedDefinition {
  readonly definition: ComponentDefinition;
  readonly id: string;
  readonly pins: readonly ResolvedPin[];
  readonly pinById: ReadonlyMap<string, ResolvedPin>;
  /** Pins that must be seated together when the component is plugged into a host. */
  readonly insertionPins: readonly ResolvedPin[];
  readonly socketPins: readonly ResolvedPin[];
  readonly groupById: ReadonlyMap<string, ConnectionGroup>;
  readonly localBounds: Box3;
  readonly collisionBoxes: readonly ResolvedCollisionBox[];
  /** Radius of a sphere around the component origin that encloses the local bounds. */
  readonly boundingRadius: number;
  readonly socketGrid: SocketGrid | null;
  readonly supportSurfaces: readonly SupportSurface[];
  /** Names of asset nodes that are driven by visual bindings. */
  readonly bindingNodes: ReadonlySet<string>;
  /** Parts the user operates with the pointer. */
  readonly controls: readonly PartControl[];
  /** The controls of every node that carries at least one. */
  readonly controlsByNode: ReadonlyMap<string, readonly PartControl[]>;
  /** Nodes that show a picture supplied by the host (the screen of an instrument). */
  readonly displayNodes: readonly string[];
  /** Those of them whose picture is the light of separate lamps (see `VisualBinding.surface`). */
  readonly lampNodes: ReadonlySet<string>;
}

const DEFAULT_DIRECTION = new Vector3(0, -1, 0);
const SOCKET_GRID_CELL_MM = 3;

function resolvePin(pin: PinDefinition, index: number, groupId: string | null): ResolvedPin {
  const direction = pin.direction
    ? new Vector3(pin.direction.x, pin.direction.y, pin.direction.z).normalize()
    : DEFAULT_DIRECTION.clone();
  const position = new Vector3(pin.position.x, pin.position.y, pin.position.z);
  const wireAnchor = pin.wireAnchor
    ? new Vector3(pin.wireAnchor.x, pin.wireAnchor.y, pin.wireAnchor.z)
    : position.clone();
  return {
    definition: pin,
    id: pin.id,
    index,
    position,
    direction,
    wireAnchor,
    capacity: pinCapacity(pin),
    isPlug: isPlugContact(pin.contact),
    isSocket: isSocketContact(pin.contact),
    groupId,
  };
}

function resolveBox(min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }): Box3 {
  return new Box3(new Vector3(min.x, min.y, min.z), new Vector3(max.x, max.y, max.z));
}

/** Builds the derived lookup structures. The definition must already be validated. */
export function resolveDefinition(definition: ComponentDefinition): ResolvedDefinition {
  const groupByPin = new Map<string, string>();
  const groupById = new Map<string, ConnectionGroup>();
  for (const group of definition.connectionGroups ?? []) {
    groupById.set(group.id, group);
    for (const pinId of group.pinIds) {
      groupByPin.set(pinId, group.id);
    }
  }

  const pins = definition.pins.map((pin, index) => resolvePin(pin, index, groupByPin.get(pin.id) ?? null));
  const pinById = new Map<string, ResolvedPin>();
  for (const pin of pins) {
    pinById.set(pin.id, pin);
  }

  const explicitInsertion = definition.placement.insertionPins;
  const insertionPins = explicitInsertion
    ? explicitInsertion.map((pinId) => pinById.get(pinId)).filter((pin): pin is ResolvedPin => pin !== undefined)
    : pins.filter((pin) => pin.isPlug);
  const socketPins = pins.filter((pin) => pin.isSocket);

  const localBounds = resolveBox(definition.bounds.min, definition.bounds.max);
  const collisionSource =
    definition.collision && definition.collision.length > 0
      ? definition.collision
      : [{ role: 'body' as const, min: definition.bounds.min, max: definition.bounds.max }];
  const collisionBoxes = collisionSource.map((entry) => {
    const box = resolveBox(entry.min, entry.max);
    return {
      role: entry.role,
      box,
      center: box.getCenter(new Vector3()),
      halfSize: box.getSize(new Vector3()).multiplyScalar(0.5),
    };
  });

  const corner = new Vector3();
  let boundingRadius = 0;
  for (let index = 0; index < 8; index += 1) {
    corner.set(
      index & 1 ? localBounds.max.x : localBounds.min.x,
      index & 2 ? localBounds.max.y : localBounds.min.y,
      index & 4 ? localBounds.max.z : localBounds.min.z,
    );
    boundingRadius = Math.max(boundingRadius, corner.length());
  }

  const controls = definition.controls ?? [];
  const controlsByNode = new Map<string, PartControl[]>();
  for (const control of controls) {
    const list = controlsByNode.get(control.node);
    if (list) {
      list.push(control);
    } else {
      controlsByNode.set(control.node, [control]);
    }
  }
  const displays = (definition.visualBindings ?? []).filter((binding) => binding.kind === 'display');

  return {
    definition,
    id: definition.id,
    pins,
    pinById,
    insertionPins,
    socketPins,
    groupById,
    localBounds,
    collisionBoxes,
    boundingRadius,
    socketGrid: socketPins.length > 0 ? new SocketGrid(socketPins, SOCKET_GRID_CELL_MM) : null,
    supportSurfaces: definition.placement.supportSurfaces ?? [],
    bindingNodes: new Set((definition.visualBindings ?? []).map((binding) => binding.node)),
    controls,
    controlsByNode,
    displayNodes: Array.from(new Set(displays.map((binding) => binding.node))),
    lampNodes: new Set(displays.filter((binding) => binding.surface === 'lamps').map((binding) => binding.node)),
  };
}

/** Resolves a definition ID to its prepared definition, or undefined when it is not registered. */
export type DefinitionLookup = (definitionId: string) => ResolvedDefinition | undefined;
