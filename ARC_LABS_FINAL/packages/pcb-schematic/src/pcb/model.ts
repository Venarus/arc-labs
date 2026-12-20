import { boundsOfPoints, rectangleOutline } from '../geometry/polygon';
import type { BBox } from '../geometry/shapes';
import type { IdGenerator } from '../shared/ids';
import {
  SCHEMA_VERSION,
  type DesignRules,
  type PcbDocument,
  type PcbStackup,
  type PcbZone,
  type Project,
  type ProjectSettings,
} from '../shared/types';
import { createEmptySchematic } from '../schematic/model';

/**
 * Conservative default rules that common low-cost fabricators accept
 * (they are a starting point, not a statement about any specific fabricator).
 */
export const DEFAULT_DESIGN_RULES: DesignRules = {
  minTrackWidth: 0.2,
  minClearance: 0.2,
  minViaDiameter: 0.6,
  minViaDrill: 0.3,
  minAnnularRing: 0.13,
  minHoleDiameter: 0.3,
  minCopperToEdge: 0.3,
  minHoleToHole: 0.5,
  defaultTrackWidth: 0.4,
  defaultViaDiameter: 0.8,
  defaultViaDrill: 0.4,
};

export const TWO_LAYER_STACKUP: PcbStackup = { copperLayers: ['top_copper', 'bottom_copper'], copperThickness: 0.035 };
export const FOUR_LAYER_STACKUP: PcbStackup = {
  copperLayers: ['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper'],
  copperThickness: 0.035,
};

export function createEmptyPcb(idGenerator: IdGenerator, width = 50, height = 40): PcbDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: idGenerator('pcb'),
    board: { outline: rectangleOutline(0, 0, width, height), cutouts: [], thickness: 1.6 },
    stackup: { copperLayers: [...TWO_LAYER_STACKUP.copperLayers], copperThickness: TWO_LAYER_STACKUP.copperThickness },
    rules: { ...DEFAULT_DESIGN_RULES },
    footprints: [],
    tracks: [],
    vias: [],
    zones: [],
    holes: [],
    texts: [],
    graphics: [],
  };
}

export function createEmptyProject(idGenerator: IdGenerator, name = 'Yeni Proje'): Project {
  const settings: ProjectSettings = { language: 'tr', units: 'mm' };
  return {
    schemaVersion: SCHEMA_VERSION,
    id: idGenerator('project'),
    name,
    components: [],
    nets: [],
    wires: [],
    schematic: createEmptySchematic(idGenerator),
    pcb: createEmptyPcb(idGenerator),
    settings,
    revision: 0,
  };
}

/** Bounding box of the board outline in millimetres; null when there is no outline. */
export function boardBounds(pcb: PcbDocument): BBox | null {
  if (pcb.board.outline.length < 3) {
    return null;
  }
  return boundsOfPoints(pcb.board.outline);
}

export function defaultZone(idGenerator: IdGenerator, partial: Pick<PcbZone, 'netId' | 'layer' | 'outline'>): PcbZone {
  return {
    id: idGenerator('zone'),
    name: '',
    netId: partial.netId,
    layer: partial.layer,
    outline: partial.outline,
    clearance: 0.3,
    minWidth: 0.25,
    thermalRelief: { enabled: true, gap: 0.3, spokeWidth: 0.4 },
    priority: 0,
  };
}
