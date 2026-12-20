/**
 * The project of the application in the form @notreda/pcb-schematic works with.
 *
 * The core document is the only source: components, nets and the two documents of the editors
 * (stored inside `schematic.extensions` and `pcb.extensions`) are read from it, nothing is kept
 * on the side. The projection is a pure function of the core document and of the component
 * library, and it shares every unchanged part with its previous result, so the editors see a
 * "new project" only where something really changed.
 *
 *   core                                             editors
 *   ------------------------------------------------ ------------------------------------------
 *   component of a real part                         component (same ID, same definition ID)
 *   breadboard, jumper wire, header                  component of role "prototyping" (never drawn,
 *                                                    never a footprint)
 *   net: contacts of parts, breadboard holes, ...    net of the same ID: the electrical pins the
 *                                                    symbols draw; nets that join fewer than two
 *                                                    such pins are left out
 *   schematic.extensions[module].document            schematic document
 *   pcb.extensions[module].document                  PCB document
 *   component.extensions[module]                     value text, footprint, pad map, PCB policy
 */
import { electricalPinOf } from '@notreda/components';
import {
  createEmptyPcb,
  createEmptySchematic,
  createSequentialIdGenerator,
  type ComponentInstance as EdaComponent,
  type Net as EdaNet,
  type PcbDocument,
  type PinReference as EdaPin,
  type Project as EdaProject,
  type SchematicDocument,
} from '@notreda/pcb-schematic';
import type { ComponentDefinition, ComponentInstance, Net, PcbDocument as PcbEnvelope, Project, SchematicDocument as SchematicEnvelope } from '@notreda/shared';
import { EDA_MODULE_ID, valueText, type EdaLibrary, type EdaPart } from './library';

export const EDA_FORMAT_VERSION = '1.0.0';

/** What a component instance stores for the schematic and the PCB (`ComponentInstance.extensions`). */
export interface InstanceData {
  /** Value text entered by the user for a part whose value is not one of its parameters. */
  value?: string;
  /** Assigned footprint; null = deliberately none. Absent = the footprint the library binds. */
  footprintId?: string | null;
  padMap?: Record<string, string>;
  pcbPolicy?: 'include' | 'exclude';
  /** The component was added in the schematic and still waits to be placed in the 3D workspace. */
  placement?: 'unresolved';
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads the stored data of an instance; anything malformed is ignored. */
export function readInstanceData(component: Pick<ComponentInstance, 'extensions'>): InstanceData {
  const raw = component.extensions?.[EDA_MODULE_ID];
  if (!isRecord(raw)) return {};
  const data: InstanceData = {};
  if (typeof raw.value === 'string' && raw.value.length <= 256) data.value = raw.value;
  if (raw.footprintId === null || (typeof raw.footprintId === 'string' && raw.footprintId.length <= 128)) data.footprintId = raw.footprintId;
  if (isRecord(raw.padMap)) {
    const entries = Object.entries(raw.padMap).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[0].length <= 32 && entry[1].length <= 64);
    if (entries.length > 0 && entries.length <= 2000) data.padMap = Object.fromEntries(entries);
  }
  if (raw.pcbPolicy === 'include' || raw.pcbPolicy === 'exclude') data.pcbPolicy = raw.pcbPolicy;
  if (raw.placement === 'unresolved') data.placement = 'unresolved';
  return data;
}

function storedDocument<Document>(extensions: Record<string, unknown> | undefined): Document | null {
  const raw = extensions?.[EDA_MODULE_ID];
  if (!isRecord(raw) || !isRecord(raw.document)) return null;
  return raw.document as Document;
}

export const storedSchematic = (project: Pick<Project, 'schematic'>): SchematicDocument | null => storedDocument<SchematicDocument>(project.schematic.extensions);
export const storedPcb = (project: Pick<Project, 'pcb'>): PcbDocument | null => storedDocument<PcbDocument>(project.pcb.extensions);

export interface ProjectionNote {
  code: 'DEFINITION_MISSING' | 'PIN_NOT_DRAWN';
  componentId: string;
  reference: string;
  pinId?: string;
}

export interface Projection {
  /** The core document this projection was made from. */
  source: Project;
  project: EdaProject;
  /** Component ID -> what is registered with the editors for it. */
  parts: ReadonlyMap<string, EdaPart>;
  /** True while the project has no stored document of that kind (the one in `project` is a default). */
  defaultSchematic: boolean;
  defaultPcb: boolean;
  notes: readonly ProjectionNote[];
}

const AUTOMATIC_NET_NAME = /^NET\d+$/;
const comparePins = (a: EdaPin, b: EdaPin): number => (a.componentId === b.componentId ? (a.pinId < b.pinId ? -1 : a.pinId > b.pinId ? 1 : 0) : a.componentId < b.componentId ? -1 : 1);

function sameNet(a: EdaNet, b: EdaNet): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.kind === b.kind &&
    a.nameSource === b.nameSource &&
    a.pins.length === b.pins.length &&
    a.pins.every((pin, index) => pin.componentId === b.pins[index]?.componentId && pin.pinId === b.pins[index]?.pinId)
  );
}

/** Copper keeps the net the core gives it: when two nets were joined, the core retargets the envelope. */
function withEnvelopeNets(document: PcbDocument, envelope: PcbEnvelope): PcbDocument {
  const traceNets = new Map(envelope.traces.map((trace) => [trace.id, trace.netId]));
  const viaNets = new Map(envelope.vias.map((via) => [via.id, via.netId]));
  const zoneNets = new Map((envelope.zones ?? []).map((zone) => [zone.id, zone.netId]));
  const retarget = <Item extends { id: string; netId: string | null }>(items: Item[], nets: ReadonlyMap<string, string>): Item[] => {
    let changed = false;
    const next = items.map((item) => {
      const netId = nets.get(item.id);
      if (netId === undefined || netId === item.netId) return item;
      changed = true;
      return { ...item, netId };
    });
    return changed ? next : items;
  };
  const tracks = retarget(document.tracks, traceNets);
  const vias = retarget(document.vias, viaNets);
  const zones = retarget(document.zones, zoneNets);
  return tracks === document.tracks && vias === document.vias && zones === document.zones ? document : { ...document, tracks, vias, zones };
}

/**
 * Projects core documents. One instance belongs to one instance of the editors (the parts are
 * registered with it) and remembers its previous result to share unchanged parts.
 */
export class Projector {
  private readonly components = new WeakMap<ComponentInstance, { part: EdaPart; component: EdaComponent }>();
  /** Last projection of every component by ID: a moved component is a new core object but the same component to the editors. */
  private readonly byId = new Map<string, { part: EdaPart; component: EdaComponent }>();
  private readonly defaults = new Map<string, { schematic: SchematicDocument; pcb: PcbDocument }>();
  private readonly retargeted = new WeakMap<PcbDocument, { envelope: PcbEnvelope; document: PcbDocument }>();
  private last: Projection | null = null;
  private lastNets: { nets: readonly Net[]; components: readonly ComponentInstance[]; result: EdaNet[] } | null = null;

  constructor(
    private readonly library: EdaLibrary,
    private readonly resolve: (definitionId: string) => ComponentDefinition | undefined,
  ) {}

  /** What the editors know a definition as; registered with them when it is first needed. */
  partFor(definition: ComponentDefinition): EdaPart {
    return this.library.register(definition);
  }

  /** The documents a project starts with (used when stored ones cannot be read). */
  defaultsOf(projectId: string): { schematic: SchematicDocument; pcb: PcbDocument } {
    return this.defaultsFor(projectId);
  }

  /** Documents of a project that has none stored yet. Deterministic, so the same project always gets the same ones. */
  private defaultsFor(projectId: string): { schematic: SchematicDocument; pcb: PcbDocument } {
    let documents = this.defaults.get(projectId);
    if (!documents) {
      const ids = createSequentialIdGenerator(projectId);
      documents = { schematic: createEmptySchematic(ids), pcb: createEmptyPcb(ids) };
      this.defaults.set(projectId, documents);
      // A session rarely holds more than a few projects; old defaults are dropped.
      if (this.defaults.size > 16) this.defaults.delete(this.defaults.keys().next().value as string);
    }
    return documents;
  }

  project(core: Project): Projection {
    if (this.last?.source === core) return this.last;
    const previous = this.last;
    const notes: ProjectionNote[] = [];
    const parts = new Map<string, EdaPart>();

    // Components -------------------------------------------------------------------------
    let components: EdaComponent[];
    if (previous && previous.source.components === core.components && previous.source.definitions === core.definitions) {
      components = previous.project.components;
      for (const [componentId, part] of previous.parts) parts.set(componentId, part);
      notes.push(...previous.notes.filter((note) => note.code === 'DEFINITION_MISSING'));
    } else {
      components = [];
      for (const component of core.components) {
        const definition = this.resolve(component.definitionId);
        if (!definition) {
          notes.push({ code: 'DEFINITION_MISSING', componentId: component.id, reference: component.reference });
          continue;
        }
        const part = this.library.register(definition);
        parts.set(component.id, part);
        const cached = this.components.get(component);
        if (cached && cached.part === part) {
          components.push(cached.component);
          continue;
        }
        const data = part.role === 'part' ? readInstanceData(component) : {};
        const projected: EdaComponent = {
          id: component.id,
          definitionId: component.definitionId,
          reference: component.reference,
          value: part.role === 'part' ? (data.value ?? valueText(part, component.parameters)) : '',
          parameters: component.parameters,
        };
        if (part.role === 'part') {
          projected.footprintId = data.footprintId !== undefined ? data.footprintId : (part.definition.defaultFootprintId ?? null);
          if (data.padMap) projected.padMap = data.padMap;
          if (data.pcbPolicy) projected.pcbPolicy = data.pcbPolicy;
        }
        // Moving a component in the 3D workspace changes nothing the editors look at.
        const known = this.byId.get(component.id);
        const same =
          known !== undefined &&
          known.part === part &&
          known.component.reference === projected.reference &&
          known.component.value === projected.value &&
          known.component.parameters === projected.parameters &&
          known.component.definitionId === projected.definitionId &&
          (known.component.footprintId ?? null) === (projected.footprintId ?? null) &&
          known.component.pcbPolicy === projected.pcbPolicy &&
          JSON.stringify(known.component.padMap ?? null) === JSON.stringify(projected.padMap ?? null);
        const result = same ? (known as { component: EdaComponent }).component : projected;
        this.components.set(component, { part, component: result });
        this.byId.set(component.id, { part, component: result });
        components.push(result);
      }
      if (this.byId.size > core.components.length * 2 + 64) {
        const alive = new Set(core.components.map((component) => component.id));
        for (const id of [...this.byId.keys()]) if (!alive.has(id)) this.byId.delete(id);
      }
      const unchanged = previous && components.length === previous.project.components.length && components.every((component, index) => component === previous.project.components[index]);
      if (unchanged && previous) components = previous.project.components;
    }

    // Nets -------------------------------------------------------------------------------
    let nets: EdaNet[];
    if (this.lastNets && this.lastNets.nets === core.nets && this.lastNets.components === core.components) {
      nets = this.lastNets.result;
    } else {
      nets = [];
      const reported = new Set<string>();
      for (const net of core.nets) {
        const pins = new Map<string, EdaPin>();
        for (const pin of net.pins) {
          const part = parts.get(pin.componentId);
          if (!part || part.role !== 'part') continue;
          const electrical = electricalPinOf(part.core, pin.pinId);
          const drawn = part.drawnPinOf.get(electrical);
          if (drawn === undefined) {
            const key = `${pin.componentId}.${electrical}`;
            if (!reported.has(key)) {
              reported.add(key);
              const reference = core.components.find((component) => component.id === pin.componentId)?.reference ?? pin.componentId;
              notes.push({ code: 'PIN_NOT_DRAWN', componentId: pin.componentId, reference, pinId: electrical });
            }
            continue;
          }
          pins.set(`${pin.componentId}\u0000${drawn}`, { componentId: pin.componentId, pinId: drawn });
        }
        // A net that joins fewer than two drawn pins says nothing about the circuit of the parts.
        if (pins.size < 2) continue;
        nets.push({
          id: net.id,
          name: net.name,
          pins: [...pins.values()].sort(comparePins),
          kind: net.class,
          nameSource: AUTOMATIC_NET_NAME.test(net.name) ? 'auto' : 'user',
        });
      }
      // The same connectivity as before is the same array as before.
      const previousNets = this.lastNets?.result;
      if (previousNets && previousNets.length === nets.length && nets.every((net, index) => sameNet(net, previousNets[index] as EdaNet))) nets = previousNets;
      this.lastNets = { nets: core.nets, components: core.components, result: nets };
    }
    if (previous && previous.source.nets === core.nets && previous.source.components === core.components) {
      notes.push(...previous.notes.filter((note) => note.code === 'PIN_NOT_DRAWN' && !notes.includes(note)));
    }

    // Documents --------------------------------------------------------------------------
    const defaults = this.defaultsFor(core.id);
    const schematic = storedSchematic(core);
    const pcb = storedPcb(core);
    let pcbDocument = pcb ?? defaults.pcb;
    if (pcb) {
      const cached = this.retargeted.get(pcb);
      if (cached && cached.envelope === core.pcb) pcbDocument = cached.document;
      else {
        pcbDocument = withEnvelopeNets(pcb, core.pcb);
        this.retargeted.set(pcb, { envelope: core.pcb, document: pcbDocument });
      }
    }

    const project: EdaProject = {
      schemaVersion: '1.0.0',
      id: core.id,
      name: core.name,
      components,
      nets,
      wires: previous?.project.wires ?? [],
      schematic: schematic ?? defaults.schematic,
      pcb: pcbDocument,
      settings: previous?.project.settings ?? { language: 'tr', units: 'mm' },
    };
    this.last = { source: core, project, parts, defaultSchematic: schematic === null, defaultPcb: pcb === null, notes };
    return this.last;
  }
}

/* ------------------------------------------------------------------ */
/* Envelopes of the shared contract                                    */
/* ------------------------------------------------------------------ */

const COPPER_LAYER_NAMES: Readonly<Record<string, { name: string; side: 'top' | 'bottom' | 'inner' }>> = {
  top_copper: { name: 'Üst bakır', side: 'top' },
  inner1_copper: { name: 'İç bakır 1', side: 'inner' },
  inner2_copper: { name: 'İç bakır 2', side: 'inner' },
  bottom_copper: { name: 'Alt bakır', side: 'bottom' },
};

/**
 * The schematic document of the contract: the sheets with the symbols and the component each
 * one stands for. The drawing itself — wires, junctions, labels — is in the extension document:
 * its wire ends are explicit references to pins and junctions, which the envelope cannot carry.
 */
export function toSchematicEnvelope(document: SchematicDocument, previous: SchematicEnvelope, componentIds: ReadonlySet<string>): SchematicEnvelope {
  return {
    schemaVersion: '1.0.0',
    sheets: document.sheets.map((sheet) => ({
      id: sheet.id,
      name: sheet.name,
      size: { width: sheet.width, height: sheet.height },
      symbols: sheet.symbols
        .filter((symbol) => componentIds.has(symbol.componentId))
        .map((symbol) => ({
          id: symbol.id,
          componentId: symbol.componentId,
          symbolId: symbol.symbolId,
          position: { x: symbol.x, y: symbol.y },
          rotation: symbol.rotation,
          ...(symbol.mirror ? { mirrored: true } : {}),
        })),
      wires: [],
      labels: [],
    })),
    extensions: { ...previous.extensions, [EDA_MODULE_ID]: { formatVersion: EDA_FORMAT_VERSION, document } },
  };
}

/** The PCB document of the contract: board, layers, footprints and copper with the nets they belong to. */
export function toPcbEnvelope(document: PcbDocument, previous: PcbEnvelope, componentIds: ReadonlySet<string>, netIds: ReadonlySet<string>): PcbEnvelope {
  const layers: PcbEnvelope['layers'] = [
    ...document.stackup.copperLayers.map((id) => ({ id, name: COPPER_LAYER_NAMES[id]?.name ?? id, type: 'copper' as const, side: COPPER_LAYER_NAMES[id]?.side ?? ('inner' as const) })),
    { id: 'top_silk', name: 'Üst serigrafi', type: 'silkscreen', side: 'top' },
    { id: 'bottom_silk', name: 'Alt serigrafi', type: 'silkscreen', side: 'bottom' },
    { id: 'top_mask', name: 'Üst lehim maskesi', type: 'soldermask', side: 'top' },
    { id: 'bottom_mask', name: 'Alt lehim maskesi', type: 'soldermask', side: 'bottom' },
    { id: 'outline', name: 'Kart kenarı', type: 'edge-cuts' },
  ];
  const zones = document.zones.filter((zone): zone is typeof zone & { netId: string } => zone.netId !== null && netIds.has(zone.netId));
  return {
    schemaVersion: '1.0.0',
    board: { outline: document.board.outline.map((point) => ({ x: point.x, y: point.y })), thickness: document.board.thickness, copperLayers: document.stackup.copperLayers.length },
    layers,
    footprints: document.footprints
      .filter((footprint): footprint is typeof footprint & { componentId: string } => footprint.componentId !== null && componentIds.has(footprint.componentId))
      .map((footprint) => ({
        id: footprint.id,
        componentId: footprint.componentId,
        footprintId: footprint.footprintId,
        position: { x: footprint.x, y: footprint.y },
        rotation: footprint.rotation,
        side: footprint.side,
        ...(footprint.locked ? { locked: true } : {}),
      })),
    // Copper of a net that no longer exists stays in the editors' document, where the reviewed
    // update lists it for removal; the envelope names only copper of nets of the project.
    traces: document.tracks
      .filter((track) => netIds.has(track.netId))
      .map((track) => ({ id: track.id, netId: track.netId, layerId: track.layer, width: track.width, points: [{ x: track.x1, y: track.y1 }, { x: track.x2, y: track.y2 }] })),
    vias: document.vias.filter((via) => netIds.has(via.netId)).map((via) => ({ id: via.id, netId: via.netId, position: { x: via.x, y: via.y }, diameter: via.diameter, drill: via.drill })),
    ...(zones.length > 0 ? { zones: zones.map((zone) => ({ id: zone.id, netId: zone.netId, layerId: zone.layer, outline: zone.outline.map((point) => ({ x: point.x, y: point.y })) })) } : {}),
    designRules: {
      minTraceWidth: document.rules.minTrackWidth,
      minClearance: document.rules.minClearance,
      minViaDiameter: document.rules.minViaDiameter,
      minViaDrill: document.rules.minViaDrill,
    },
    extensions: { ...previous.extensions, [EDA_MODULE_ID]: { formatVersion: EDA_FORMAT_VERSION, document } },
  };
}
