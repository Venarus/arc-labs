/**
 * Flattens a PCB document into exact copper primitives in INTEGER NANOMETRES.
 *
 * DRC, the ratsnest, the manual router's clearance feedback, the autorouter,
 * zone filling, the 3D viewer and the manufacturing exporters all consume this
 * one representation, so they can never disagree about where copper is.
 *
 * Pad nets are NOT stored in the PCB: they are looked up live through
 * component -> pin -> project.nets, the authoritative connectivity.
 */
import { netOfPinIndex } from '../connectivity/netDerivation';
import { pinIdForPad, type FootprintLibrary } from '../footprints/registry';
import type { FootprintDefinition, FootprintPad } from '../footprints/types';
import { toFlatNm } from '../geometry/polygon';
import {
  capsuleShape,
  circleShape,
  ovalShape,
  polygonBBox,
  rectShape,
  shapeBBox,
  type BBox,
  type PolyShape,
  type RShape,
} from '../geometry/shapes';
import { GridIndex } from '../geometry/spatialIndex';
import { footprintToBoard, padRotationOnBoard } from '../geometry/transform';
import { COPPER_ORDER, copperLayerBit, stackupMask } from '../layers/layers';
import { padObjectId, pinKey } from '../shared/ids';
import { mmToNm } from '../shared/units';
import type {
  BoardSide,
  ComponentInstance,
  CopperLayerId,
  Id,
  PcbDocument,
  PcbFootprintInstance,
  PcbHole,
  PcbTrack,
  PcbVia,
  Project,
} from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';

export interface FlatDrill {
  x: number;
  y: number;
  diameter: number;
  /** Oblong hole end points (centres of the end circles); absent for round holes. */
  slot?: { x1: number; y1: number; x2: number; y2: number };
  plated: boolean;
}

interface FlatBase {
  /** Position in FlatPcb.items. */
  index: number;
  id: string;
  netId: Id | null;
  /** Bit mask of copper layers the copper exists on (see copperLayerBit). */
  layerMask: number;
  bbox: BBox;
}

export interface FlatPad extends FlatBase {
  kind: 'pad';
  footprintInstanceId: Id;
  componentId: Id | null;
  reference: string;
  padIndex: number;
  padNumber: string;
  pinId: string | null;
  /** Copper shape; null for non-plated mechanical holes. */
  shape: RShape | null;
  x: number;
  y: number;
  /** Pad rotation on the board in degrees. */
  rotation: number;
  smd: boolean;
  side: BoardSide;
  drill: FlatDrill | null;
  pad: FootprintPad;
  /** Pads with the same key are connected inside the part. */
  internalGroup: string | null;
}

export interface FlatTrack extends FlatBase {
  kind: 'track';
  shape: RShape;
  layer: CopperLayerId;
  track: PcbTrack;
}

export interface FlatVia extends FlatBase {
  kind: 'via';
  shape: RShape;
  drill: FlatDrill;
  via: PcbVia;
}

export interface FlatHole extends FlatBase {
  kind: 'hole';
  shape: RShape | null;
  drill: FlatDrill;
  hole: PcbHole;
}

export interface FlatZoneIsland extends FlatBase {
  kind: 'zone';
  zoneId: Id;
  layer: CopperLayerId;
  poly: PolyShape;
}

export type FlatItem = FlatPad | FlatTrack | FlatVia | FlatHole | FlatZoneIsland;

export interface FlattenIssue {
  kind: 'unknown_footprint' | 'unknown_component' | 'unknown_definition';
  footprintInstanceId: Id;
  detail: string;
}

export interface FlatPcb {
  items: FlatItem[];
  pads: FlatPad[];
  tracks: FlatTrack[];
  vias: FlatVia[];
  holes: FlatHole[];
  zones: FlatZoneIsland[];
  /** Board outline and cutouts as flat nanometre rings. */
  outline: number[];
  cutouts: Array<{ id: Id; ring: number[] }>;
  boardBBox: BBox | null;
  stackupMask: number;
  copperLayers: CopperLayerId[];
  /** Spatial index over item bounding boxes; handles are item indexes. */
  spatial: GridIndex;
  issues: FlattenIssue[];
  footprintDefinitions: Map<Id, FootprintDefinition>;
}

function padCopperShape(pad: FootprintPad, x: number, y: number, rotation: number): RShape {
  const width = mmToNm(pad.width);
  const height = mmToNm(pad.height);
  switch (pad.shape) {
    case 'circle':
      return circleShape(x, y, Math.min(width, height) / 2);
    case 'oval':
      return ovalShape(x, y, width, height, rotation);
    case 'roundrect':
      return rectShape(x, y, width, height, rotation, Math.round(Math.min(width, height) * (pad.cornerRatio ?? 0.25)));
    default:
      return rectShape(x, y, width, height, rotation);
  }
}

/** Copper (or mask / paste) shape of a pad grown by `marginMm` on every side. */
export function padShapeWithMargin(flat: FlatPad, marginMm: number): RShape | null {
  if (!flat.shape) {
    return null;
  }
  if (marginMm === 0) {
    return flat.shape;
  }
  const pad: FootprintPad = {
    ...flat.pad,
    width: Math.max(0.01, flat.pad.width + 2 * marginMm),
    height: Math.max(0.01, flat.pad.height + 2 * marginMm),
  };
  return padCopperShape(pad, flat.x, flat.y, flat.rotation);
}

const flatCache = new WeakMap<
  PcbDocument,
  { nets: Project['nets']; components: Project['components']; footprints: FootprintLibrary; symbols: SymbolLibrary; flat: FlatPcb }
>();

export function flattenPcb(project: Project, footprints: FootprintLibrary, symbols: SymbolLibrary): FlatPcb {
  const cached = flatCache.get(project.pcb);
  if (
    cached &&
    cached.nets === project.nets &&
    cached.components === project.components &&
    cached.footprints === footprints &&
    cached.symbols === symbols
  ) {
    return cached.flat;
  }
  const { pcb } = project;
  const mask = stackupMask(pcb.stackup);
  const items: FlatItem[] = [];
  const issues: FlattenIssue[] = [];
  const footprintDefinitions = new Map<Id, FootprintDefinition>();
  const netOfPin = netOfPinIndex(project.nets);
  const components = new Map<Id, ComponentInstance>();
  for (const component of project.components) {
    components.set(component.id, component);
  }
  const push = <T extends FlatItem>(item: Omit<T, 'index'>): T => {
    const complete = { ...item, index: items.length } as T;
    items.push(complete);
    return complete;
  };

  // --- footprints / pads -------------------------------------------------------
  for (const instance of pcb.footprints) {
    const definition = footprints.get(instance.footprintId);
    if (!definition) {
      issues.push({ kind: 'unknown_footprint', footprintInstanceId: instance.id, detail: instance.footprintId });
      continue;
    }
    footprintDefinitions.set(instance.id, definition);
    const component = instance.componentId ? components.get(instance.componentId) : undefined;
    if (instance.componentId && !component) {
      issues.push({ kind: 'unknown_component', footprintInstanceId: instance.id, detail: instance.componentId });
    }
    const componentDefinition = component ? symbols.getComponentDefinition(component.definitionId) : undefined;
    if (component && !componentDefinition) {
      issues.push({ kind: 'unknown_definition', footprintInstanceId: instance.id, detail: component.definitionId });
    }
    definition.pads.forEach((pad, padIndex) => {
      const position = footprintToBoard(pad.x, pad.y, instance);
      const x = mmToNm(position.x);
      const y = mmToNm(position.y);
      const rotation = padRotationOnBoard(pad.rotation ?? 0, instance);
      const pinId = component && componentDefinition ? pinIdForPad(component, componentDefinition, pad) : null;
      const net = pinId && component ? netOfPin.get(pinKey(component.id, pinId)) : undefined;
      let layerMask = 0;
      let shape: RShape | null = null;
      if (pad.type === 'through_hole') {
        layerMask = mask;
        shape = padCopperShape(pad, x, y, rotation);
      } else if (pad.type === 'smd') {
        layerMask = copperLayerBit(instance.side === 'top' ? 'top_copper' : 'bottom_copper') & mask;
        shape = padCopperShape(pad, x, y, rotation);
      }
      let drill: FlatDrill | null = null;
      if (pad.drill) {
        drill = { x, y, diameter: mmToNm(pad.drill.diameter), plated: pad.type === 'through_hole' };
        if (pad.drill.slotLength !== undefined && pad.drill.slotLength > pad.drill.diameter) {
          const half = (pad.drill.slotLength - pad.drill.diameter) / 2;
          drill.slot = slotEnds(pad, half, instance);
        }
      }
      const bbox = shape ? shapeBBox(shape) : { minX: x - (drill?.diameter ?? 0) / 2, minY: y - (drill?.diameter ?? 0) / 2, maxX: x + (drill?.diameter ?? 0) / 2, maxY: y + (drill?.diameter ?? 0) / 2 };
      push<FlatPad>({
        kind: 'pad',
        id: padObjectId(instance.id, padIndex),
        netId: net ? net.id : null,
        layerMask,
        bbox,
        footprintInstanceId: instance.id,
        componentId: instance.componentId,
        reference: component?.reference ?? '',
        padIndex,
        padNumber: pad.number,
        pinId,
        shape,
        x,
        y,
        rotation,
        smd: pad.type === 'smd',
        side: instance.side,
        drill,
        pad,
        internalGroup:
          definition.internallyConnectedPads && pad.number !== '' && pinId !== null ? `${instance.id}\u001f${pinId}` : null,
      });
    });
  }

  // --- tracks, vias, holes -------------------------------------------------------
  for (const track of pcb.tracks) {
    const shape = capsuleShape(mmToNm(track.x1), mmToNm(track.y1), mmToNm(track.x2), mmToNm(track.y2), mmToNm(track.width) / 2);
    push<FlatTrack>({
      kind: 'track',
      id: track.id,
      netId: track.netId,
      layerMask: copperLayerBit(track.layer) & mask,
      bbox: shapeBBox(shape),
      shape,
      layer: track.layer,
      track,
    });
  }
  for (const via of pcb.vias) {
    const x = mmToNm(via.x);
    const y = mmToNm(via.y);
    const shape = circleShape(x, y, mmToNm(via.diameter) / 2);
    push<FlatVia>({
      kind: 'via',
      id: via.id,
      netId: via.netId,
      layerMask: mask,
      bbox: shapeBBox(shape),
      shape,
      drill: { x, y, diameter: mmToNm(via.drill), plated: true },
      via,
    });
  }
  for (const hole of pcb.holes) {
    const x = mmToNm(hole.x);
    const y = mmToNm(hole.y);
    const hasLand = hole.plated && hole.padDiameter > hole.diameter;
    const shape = hasLand ? circleShape(x, y, mmToNm(hole.padDiameter) / 2) : null;
    const radius = mmToNm(Math.max(hole.diameter, hasLand ? hole.padDiameter : 0)) / 2;
    push<FlatHole>({
      kind: 'hole',
      id: hole.id,
      netId: null,
      layerMask: hasLand ? mask : 0,
      bbox: { minX: x - radius, minY: y - radius, maxX: x + radius, maxY: y + radius },
      shape,
      drill: { x, y, diameter: mmToNm(hole.diameter), plated: hole.plated },
      hole,
    });
  }

  // --- zone fills ------------------------------------------------------------------
  for (const zone of pcb.zones) {
    if (!zone.fill) {
      continue;
    }
    zone.fill.polygons.forEach((polygon, islandIndex) => {
      const poly: PolyShape = { outer: toFlatNm(polygon.outer), holes: polygon.holes.map((hole) => toFlatNm(hole)) };
      if (poly.outer.length < 6) {
        return;
      }
      push<FlatZoneIsland>({
        kind: 'zone',
        id: `${zone.id}~${islandIndex}`,
        netId: zone.netId,
        layerMask: copperLayerBit(zone.layer) & mask,
        bbox: polygonBBox(poly.outer),
        zoneId: zone.id,
        layer: zone.layer,
        poly,
      });
    });
  }

  const spatial = new GridIndex(mmToNm(2));
  for (const item of items) {
    spatial.insert(item.index, item.bbox);
  }
  const outline = toFlatNm(pcb.board.outline);
  const flat: FlatPcb = {
    items,
    pads: items.filter((item): item is FlatPad => item.kind === 'pad'),
    tracks: items.filter((item): item is FlatTrack => item.kind === 'track'),
    vias: items.filter((item): item is FlatVia => item.kind === 'via'),
    holes: items.filter((item): item is FlatHole => item.kind === 'hole'),
    zones: items.filter((item): item is FlatZoneIsland => item.kind === 'zone'),
    outline,
    cutouts: pcb.board.cutouts.map((cutout) => ({ id: cutout.id, ring: toFlatNm(cutout.points) })),
    boardBBox: outline.length >= 6 ? polygonBBox(outline) : null,
    stackupMask: mask,
    copperLayers: COPPER_ORDER.filter((layer) => pcb.stackup.copperLayers.includes(layer)),
    spatial,
    issues,
    footprintDefinitions,
  };
  flatCache.set(pcb, { nets: project.nets, components: project.components, footprints, symbols, flat });
  return flat;
}

function slotEnds(pad: FootprintPad, half: number, instance: PcbFootprintInstance): { x1: number; y1: number; x2: number; y2: number } {
  const angle = ((pad.rotation ?? 0) * Math.PI) / 180;
  const dx = Math.cos(angle) * half;
  const dy = -Math.sin(angle) * half;
  const a = footprintToBoard(pad.x - dx, pad.y - dy, instance);
  const b = footprintToBoard(pad.x + dx, pad.y + dy, instance);
  return { x1: mmToNm(a.x), y1: mmToNm(a.y), x2: mmToNm(b.x), y2: mmToNm(b.y) };
}

/** Copper shape of an item for distance computations; null when the item has no copper. */
export function itemShape(item: FlatItem): RShape | null {
  return item.kind === 'zone' ? null : item.shape;
}

export function describeItem(item: FlatItem): string {
  switch (item.kind) {
    case 'pad':
      return `${item.reference || '?'}-${item.padNumber || '•'}`;
    case 'track':
      return 'track';
    case 'via':
      return 'via';
    case 'hole':
      return 'hole';
    default:
      return 'zone';
  }
}
