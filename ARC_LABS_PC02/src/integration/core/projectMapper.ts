import type { DefinitionLookup, ResolvedDefinition } from '../../components/resolvedDefinition';
import { SCHEMA_VERSION } from '../../shared/contract';
import type {
  CameraState,
  ComponentInstance,
  ConfigurableLink,
  PinContact,
  PinReference,
  Project,
  ProjectSettings,
  Vec3,
  Wire,
} from '../../shared/contract';
import { DEFAULT_WIRE_COLOR, DEFAULT_WIRE_CURVATURE } from '../../wires/wireStyle';
import { readProjectExtension, sanitizeWireStyle } from './extension';
import type { EngineProjectExtension, WireStyle } from './extension';
import type { CoreComponentInstance, CoreProject, CoreWire } from './hostTypes';
import { ENGINE3D_MODULE_ID } from './hostTypes';
import { transformToEngine } from './transforms';

/**
 * Project of the shared contract -> project as the engine renders it.
 *
 * | shared contract (core)                               | engine                                  |
 * | ---------------------------------------------------- | --------------------------------------- |
 * | `ComponentInstance.reference`, `.parameters`         | `name`, `properties`                    |
 * | `Transform3D.rotation` in the order X, Y, Z          | rotation in the order Y, X, Z           |
 * | `Wire` of kind `jumper`                              | wire that is drawn                      |
 * | `Wire` of kind `contact` between two components      | seat (`contacts`) of the plugged pin    |
 * | `Wire` of kind `contact` inside one component        | state of a configurable link (`links`)  |
 * | `Wire` of kind `logical`                             | not drawn; its pins are in the nets     |
 * | `nets`                                               | `nets`, unchanged                       |
 * | `settings.grid`                                      | `settings.engine3d`                     |
 * | `extensions['@notreda/engine3d']`                    | wire slack / thickness, loose wires     |
 *
 * The core applies every edit and hands out a new immutable document that shares all
 * unchanged parts with the previous one. The mapper does the same on its side: an entity
 * whose source did not change is the same object as before, so the engine touches only what
 * really changed.
 *
 * The mapping never decides anything electrical. Which pins are common is stated by the nets
 * of the core and passed through as they are.
 */

/** A `contact` wire between two pins of one component. */
export interface InternalBridge {
  wireId: string;
  pinA: string;
  pinB: string;
}

/** A `contact` wire between two components, read as "plug sits in socket". */
export interface Seat {
  wireId: string;
  plug: PinReference;
  socket: PinReference;
}

export interface WireClassification {
  /** IDs of all wires of the document, whatever their kind. */
  wireIds: Set<string>;
  /** Physical wires: the ones the engine draws. */
  jumpers: CoreWire[];
  /** Seats by the component that is plugged in. */
  seatsByComponent: Map<string, Seat[]>;
  /** Bridges by component. */
  bridgesByComponent: Map<string, InternalBridge[]>;
}

/**
 * Sorts the wires of a document by what they mean to the 3D engine.
 *
 * A contact wire does not say which of its ends is the plug. The component definitions do:
 * when they state that `from` is a socket and `to` a plug, the wire is read the other way
 * round. In every other case - including unknown definitions - `from` is taken as the plug,
 * which is how the engine itself writes contact wires.
 */
export function classifyWires(document: Pick<CoreProject, 'components' | 'wires'>, lookup: DefinitionLookup): WireClassification {
  const definitionByComponent = new Map<string, ResolvedDefinition | undefined>();
  for (const component of document.components) {
    definitionByComponent.set(component.id, lookup(component.definitionId));
  }
  const result: WireClassification = {
    wireIds: new Set(),
    jumpers: [],
    seatsByComponent: new Map(),
    bridgesByComponent: new Map(),
  };
  for (const wire of document.wires) {
    result.wireIds.add(wire.id);
    if (wire.kind === 'jumper') {
      result.jumpers.push(wire);
      continue;
    }
    if (wire.kind !== 'contact') {
      continue;
    }
    if (wire.from.componentId === wire.to.componentId) {
      const bridge: InternalBridge = { wireId: wire.id, pinA: wire.from.pinId, pinB: wire.to.pinId };
      const list = result.bridgesByComponent.get(wire.from.componentId);
      if (list) {
        list.push(bridge);
      } else {
        result.bridgesByComponent.set(wire.from.componentId, [bridge]);
      }
      continue;
    }
    const fromPin = definitionByComponent.get(wire.from.componentId)?.pinById.get(wire.from.pinId);
    const toPin = definitionByComponent.get(wire.to.componentId)?.pinById.get(wire.to.pinId);
    const reversed = fromPin !== undefined && toPin !== undefined && fromPin.isSocket && toPin.isPlug;
    const seat: Seat = reversed
      ? { wireId: wire.id, plug: wire.to, socket: wire.from }
      : { wireId: wire.id, plug: wire.from, socket: wire.to };
    const list = result.seatsByComponent.get(seat.plug.componentId);
    if (list) {
      list.push(seat);
    } else {
      result.seatsByComponent.set(seat.plug.componentId, [seat]);
    }
  }
  return result;
}

/** True when `bridge` joins two different connection groups that both belong to `link`. */
export function bridgeBelongsToLink(definition: ResolvedDefinition, link: ConfigurableLink, bridge: InternalBridge): boolean {
  const groupA = definition.pinById.get(bridge.pinA)?.groupId;
  const groupB = definition.pinById.get(bridge.pinB)?.groupId;
  return (
    typeof groupA === 'string' &&
    typeof groupB === 'string' &&
    groupA !== groupB &&
    link.groupIds.includes(groupA) &&
    link.groupIds.includes(groupB)
  );
}

/**
 * State of the configurable links of one component, read from its bridges: a link is enabled
 * when the bridges join all of its connection groups. Returns undefined for definitions
 * without configurable links.
 */
export function linkStates(
  definition: ResolvedDefinition,
  bridges: readonly InternalBridge[] | undefined,
): Record<string, boolean> | undefined {
  const links = definition.definition.configurableLinks;
  if (!links || links.length === 0) {
    return undefined;
  }
  const parent = new Map<string, string>();
  const find = (groupId: string): string => {
    let root = groupId;
    for (;;) {
      const next = parent.get(root);
      if (next === undefined || next === root) {
        break;
      }
      root = next;
    }
    return root;
  };
  for (const bridge of bridges ?? []) {
    const groupA = definition.pinById.get(bridge.pinA)?.groupId;
    const groupB = definition.pinById.get(bridge.pinB)?.groupId;
    if (groupA && groupB) {
      const rootA = find(groupA);
      const rootB = find(groupB);
      if (rootA !== rootB) {
        parent.set(rootB, rootA);
      }
    }
  }
  const states: Record<string, boolean> = {};
  for (const link of links) {
    const [first, ...rest] = link.groupIds;
    states[link.id] = first !== undefined && rest.length > 0 && rest.every((groupId) => find(groupId) === find(first));
  }
  return states;
}

/**
 * The pin pairs that have to be joined to enable a link: the first pin of each connection
 * group, chained in the order of the link's groups.
 */
export function linkBridgePins(definition: ResolvedDefinition, link: ConfigurableLink): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  let previous: string | undefined;
  for (const groupId of link.groupIds) {
    const pinId = definition.groupById.get(groupId)?.pinIds[0];
    if (pinId === undefined) {
      continue;
    }
    if (previous !== undefined) {
      pairs.push([previous, pinId]);
    }
    previous = pinId;
  }
  return pairs;
}

export interface ProjectMapperOptions {
  /** Definitions as the engine knows them (`engine.registry.lookup`). */
  lookup: DefinitionLookup;
  /** Interface language, written to `settings.locale`. Defaults to "tr". */
  getLocale?: () => string;
  /** Camera to open a project with. The contract has no place for view state. */
  getCamera?: (projectId: string) => CameraState | undefined;
}

interface ComponentEntry {
  core: CoreComponentInstance;
  contactsKey: string;
  linksKey: string;
  engine: ComponentInstance;
}

interface WireEntry {
  core: CoreWire;
  curvature: number;
  diameter: number | undefined;
  engine: Wire;
}

interface Snapshot {
  document: CoreProject;
  revision: number;
  classification: WireClassification;
  extension: EngineProjectExtension;
  project: Project;
}

const copyPoint = (point: Vec3): Vec3 => ({ x: point.x, y: point.y, z: point.z });

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

/** Appearance stored on the wire itself, for documents written by other tools. */
function ownWireStyle(wire: CoreWire): WireStyle | undefined {
  const raw = wire.extensions?.[ENGINE3D_MODULE_ID];
  return raw === undefined ? undefined : sanitizeWireStyle(raw);
}

export class ProjectMapper {
  private readonly lookup: DefinitionLookup;
  private readonly getLocale: () => string;
  private readonly getCamera: (projectId: string) => CameraState | undefined;
  private componentCache = new Map<string, ComponentEntry>();
  private wireCache = new Map<string, WireEntry>();
  private settingsCache: { source: CoreProject['settings']; locale: string; camera: CameraState | undefined; settings: ProjectSettings } | null = null;
  private last: Snapshot | null = null;
  private revision = 0;

  constructor(options: ProjectMapperOptions) {
    this.lookup = options.lookup;
    this.getLocale = options.getLocale ?? (() => 'tr');
    this.getCamera = options.getCamera ?? (() => undefined);
  }

  /**
   * Tells the mapper that component definitions were registered, replaced or removed. Which
   * end of a contact is the plug and which links exist depends on them.
   */
  invalidateDefinitions(): void {
    this.revision += 1;
  }

  /** Forgets everything (use when another project is opened). */
  reset(): void {
    this.componentCache = new Map();
    this.wireCache = new Map();
    this.settingsCache = null;
    this.last = null;
  }

  /** How the wires of the last mapped document were read, or null before the first mapping. */
  getClassification(): WireClassification | null {
    return this.last?.classification ?? null;
  }

  toEngineProject(document: CoreProject): Project {
    const last = this.last;
    // Language and remembered camera are not part of the document, so they are looked at first.
    const settings = this.mapSettings(document);
    if (last && last.document === document && last.revision === this.revision && last.project.settings === settings) {
      return last.project;
    }
    const sameDefinitions = last !== null && last.revision === this.revision;
    const extension = readProjectExtension(document);
    const classification =
      last && sameDefinitions && last.document.wires === document.wires && last.document.components === document.components
        ? last.classification
        : classifyWires(document, this.lookup);

    let components: ComponentInstance[];
    if (last && sameDefinitions && last.document.components === document.components && last.classification === classification) {
      components = last.project.components;
    } else {
      const cache = new Map<string, ComponentEntry>();
      components = document.components.map((component) => this.mapComponent(component, classification, cache));
      this.componentCache = cache;
      if (last && sameItems(components, last.project.components)) {
        components = last.project.components;
      }
    }

    let wires: Wire[];
    if (
      last &&
      last.classification === classification &&
      last.extension === extension &&
      last.document.components === document.components
    ) {
      wires = last.project.wires;
    } else {
      wires = this.mapWires(document, classification, extension);
      if (last && sameItems(wires, last.project.wires)) {
        wires = last.project.wires;
      }
    }

    if (
      last &&
      last.project.id === document.id &&
      last.project.name === document.name &&
      last.project.components === components &&
      last.project.wires === wires &&
      last.project.nets === document.nets &&
      last.project.settings === settings &&
      last.document.schematic === document.schematic &&
      last.document.pcb === document.pcb
    ) {
      // Something changed that the engine does not look at (metadata, another module's data).
      this.last = { document, revision: this.revision, classification, extension, project: last.project };
      return last.project;
    }

    const project: Project = {
      schemaVersion: SCHEMA_VERSION,
      id: document.id,
      name: document.name,
      components,
      // Nets are owned and computed by the core. They are handed to the engine as they are.
      nets: document.nets,
      wires,
      schematic: document.schematic as unknown as Project['schematic'],
      pcb: document.pcb as unknown as Project['pcb'],
      settings,
    };
    this.last = { document, revision: this.revision, classification, extension, project };
    return project;
  }

  private mapComponent(core: CoreComponentInstance, classification: WireClassification, cache: Map<string, ComponentEntry>): ComponentInstance {
    const seats = classification.seatsByComponent.get(core.id);
    const contactsKey = seats
      ? seats.map((seat) => `${seat.plug.pinId}>${seat.socket.componentId}#${seat.socket.pinId}`).join('|')
      : '';
    const definition = this.lookup(core.definitionId);
    const links = definition ? linkStates(definition, classification.bridgesByComponent.get(core.id)) : undefined;
    const linksKey = links
      ? Object.keys(links)
          .map((linkId) => `${linkId}=${links[linkId] ? 1 : 0}`)
          .join('|')
      : '';

    const cached = this.componentCache.get(core.id);
    if (cached && cached.core === core && cached.contactsKey === contactsKey && cached.linksKey === linksKey) {
      cache.set(core.id, cached);
      return cached.engine;
    }

    const engine: ComponentInstance = {
      id: core.id,
      definitionId: core.definitionId,
      name: core.reference,
      transform: cached && cached.core.transform === core.transform ? cached.engine.transform : transformToEngine(core.transform),
    };
    if (Object.keys(core.parameters).length > 0) {
      engine.properties = core.parameters;
    }
    if (seats && seats.length > 0) {
      const previous = cached?.contactsKey === contactsKey ? cached.engine.contacts : undefined;
      engine.contacts = previous ?? seats.map((seat): PinContact => ({ pinId: seat.plug.pinId, target: seat.socket }));
    }
    if (links) {
      const previous = cached?.linksKey === linksKey ? cached.engine.links : undefined;
      engine.links = previous ?? links;
    }
    if (core.locked) {
      engine.locked = true;
    }
    cache.set(core.id, { core, contactsKey, linksKey, engine });
    return engine;
  }

  private mapWires(document: CoreProject, classification: WireClassification, extension: EngineProjectExtension): Wire[] {
    const cache = new Map<string, WireEntry>();
    const wires: Wire[] = [];
    for (const core of classification.jumpers) {
      const stored = extension.wires?.[core.id];
      const own = stored?.curvature !== undefined && stored.diameter !== undefined ? undefined : ownWireStyle(core);
      const curvature = stored?.curvature ?? own?.curvature ?? DEFAULT_WIRE_CURVATURE;
      const diameter = stored?.diameter ?? own?.diameter;

      const cached = this.wireCache.get(core.id);
      if (cached && cached.core === core && cached.curvature === curvature && cached.diameter === diameter) {
        cache.set(core.id, cached);
        wires.push(cached.engine);
        continue;
      }
      const samePath = cached !== undefined && cached.core.path === core.path;
      const engine: Wire = {
        id: core.id,
        start: cached && cached.core.from === core.from ? cached.engine.start : { pin: core.from },
        end: cached && cached.core.to === core.to ? cached.engine.end : { pin: core.to },
        netId: core.netId,
        color: core.color ?? DEFAULT_WIRE_COLOR,
        route:
          cached && samePath && cached.curvature === curvature
            ? cached.engine.route
            : { points: cached && samePath ? cached.engine.route.points : (core.path ?? []).map(copyPoint), curvature },
      };
      if (diameter !== undefined) {
        engine.diameter = diameter;
      }
      cache.set(core.id, { core, curvature, diameter, engine });
      wires.push(engine);
    }
    this.wireCache = cache;

    if (extension.looseWires) {
      const componentIds = new Set(document.components.map((component) => component.id));
      for (const wire of extension.looseWires) {
        const attached = wire.start.pin ?? wire.end.pin;
        if (classification.wireIds.has(wire.id) || (attached && !componentIds.has(attached.componentId))) {
          // Left over from an edit made elsewhere (the component is gone, or the ID is taken).
          continue;
        }
        wires.push(wire);
      }
    }
    return wires;
  }

  private mapSettings(document: CoreProject): ProjectSettings {
    const locale = this.getLocale();
    const camera = this.getCamera(document.id);
    const cached = this.settingsCache;
    if (cached && cached.source === document.settings && cached.locale === locale && cached.camera === camera) {
      return cached.settings;
    }
    const settings: ProjectSettings = {
      lengthUnit: 'mm',
      angleUnit: 'deg',
      locale,
      engine3d: {
        gridSnap: document.settings.grid.snap,
        gridSize: document.settings.grid.size,
      },
    };
    if (camera && settings.engine3d) {
      settings.engine3d.camera = camera;
    }
    this.settingsCache = { source: document.settings, locale, camera, settings };
    return settings;
  }
}

/** One-off conversion without caches (tests, tools). */
export function toEngineProject(document: CoreProject, lookup: DefinitionLookup): Project {
  return new ProjectMapper({ lookup }).toEngineProject(document);
}
