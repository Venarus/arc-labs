/**
 * PCB editing operations: pure functions (project snapshot, arguments) -> EditCommand.
 * Like the schematic operations they edit a private working copy and diff it
 * against the snapshot, so every user action becomes one undoable command.
 */
import type { AutorouteResult } from '../autorouting/autorouter';
import type { FootprintLibrary } from '../footprints/registry';
import { dedupePolygon, outlineProblems, rectangleOutline } from '../geometry/polygon';
import { isSupportedStackup } from '../layers/layers';
import type { NewTrack, NewVia } from '../routing/clearance';
import { diffById } from '../schematic/operations';
import { batch, type BatchCommand, type EditCommand, type PcbItemKind } from '../shared/commands';
import { ModuleError } from '../shared/errors';
import type { IdGenerator } from '../shared/ids';
import { normalizeDegrees, quantizeMm } from '../shared/units';
import type {
  BoardSide,
  CopperLayerId,
  DesignRules,
  Id,
  PcbBoardCutout,
  PcbDocument,
  PcbFootprintInstance,
  PcbGraphicLine,
  PcbHole,
  PcbLayerId,
  PcbText,
  PcbTrack,
  PcbVia,
  PcbZone,
  Project,
  SelectionItem,
  Vec2,
} from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';
import { defaultZone } from './model';

export interface PcbContext {
  symbols: SymbolLibrary;
  footprints: FootprintLibrary;
  idGenerator: IdGenerator;
}

export interface PcbOperationResult {
  command: BatchCommand;
  created: SelectionItem[];
}

interface Identified {
  id: string;
}

class PcbDraft {
  readonly original: PcbDocument;
  footprints: PcbFootprintInstance[];
  tracks: PcbTrack[];
  vias: PcbVia[];
  zones: PcbZone[];
  holes: PcbHole[];
  texts: PcbText[];
  graphics: PcbGraphicLine[];
  cutouts: PcbBoardCutout[];

  constructor(project: Project) {
    const { pcb } = project;
    this.original = pcb;
    this.footprints = pcb.footprints.slice();
    this.tracks = pcb.tracks.slice();
    this.vias = pcb.vias.slice();
    this.zones = pcb.zones.slice();
    this.holes = pcb.holes.slice();
    this.texts = pcb.texts.slice();
    this.graphics = pcb.graphics.slice();
    this.cutouts = pcb.board.cutouts.slice();
  }

  commit(label: string, extra: EditCommand[] = []): BatchCommand {
    const commands: EditCommand[] = [...extra];
    const collections: Array<[PcbItemKind, readonly Identified[], readonly Identified[]]> = [
      ['footprint', this.original.footprints, this.footprints],
      ['track', this.original.tracks, this.tracks],
      ['via', this.original.vias, this.vias],
      ['zone', this.original.zones, this.zones],
      ['hole', this.original.holes, this.holes],
      ['pcbText', this.original.texts, this.texts],
      ['graphic', this.original.graphics, this.graphics],
      ['cutout', this.original.board.cutouts, this.cutouts],
    ];
    for (const [kind, before, after] of collections) {
      commands.push(
        ...diffById<Identified>(
          before,
          after,
          (item) => ({ type: 'pcb.item.add', kind, item }) as EditCommand,
          (id) => ({ type: 'pcb.item.remove', kind, id }),
          (id, changes, unset) =>
            (unset.length > 0
              ? { type: 'pcb.item.update', kind, id, changes, unset }
              : { type: 'pcb.item.update', kind, id, changes }) as EditCommand,
        ),
      );
    }
    return batch(label, commands);
  }
}

function sets(items: readonly SelectionItem[]): Record<string, Set<Id>> {
  const result: Record<string, Set<Id>> = {
    footprint: new Set(),
    track: new Set(),
    via: new Set(),
    zone: new Set(),
    hole: new Set(),
    pcbText: new Set(),
    graphic: new Set(),
    cutout: new Set(),
  };
  for (const item of items) {
    result[item.kind]?.add(item.id);
  }
  return result;
}

function has(set: Set<Id> | undefined, id: Id): boolean {
  return set !== undefined && set.has(id);
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

export function setBoardOutline(project: Project, outline: readonly Vec2[]): BatchCommand {
  const cleaned = dedupePolygon(outline);
  if (outlineProblems(cleaned).length > 0) {
    throw new ModuleError('INVALID_COMMAND', 'Board outline must be a simple polygon with at least three corners');
  }
  return batch('Kart sınırını değiştir', [{ type: 'pcb.board.set', board: { ...project.pcb.board, outline: cleaned } }]);
}

export function setBoardRectangle(project: Project, x: number, y: number, width: number, height: number): BatchCommand {
  if (!(width > 0) || !(height > 0)) {
    throw new ModuleError('INVALID_COMMAND', 'Board width and height must be positive');
  }
  return setBoardOutline(project, rectangleOutline(x, y, width, height));
}

export function setBoardThickness(project: Project, thickness: number): BatchCommand {
  if (!(thickness > 0)) {
    throw new ModuleError('INVALID_COMMAND', 'Board thickness must be positive');
  }
  return batch('Kart kalınlığını değiştir', [{ type: 'pcb.board.set', board: { ...project.pcb.board, thickness: quantizeMm(thickness) } }]);
}

export function addCutout(project: Project, context: PcbContext, points: readonly Vec2[]): PcbOperationResult {
  const cleaned = dedupePolygon(points);
  if (outlineProblems(cleaned).length > 0) {
    throw new ModuleError('INVALID_COMMAND', 'A cutout must be a simple polygon with at least three corners');
  }
  const draft = new PcbDraft(project);
  const cutout: PcbBoardCutout = { id: context.idGenerator('cutout'), points: cleaned };
  draft.cutouts.push(cutout);
  return { command: draft.commit('Kart boşluğu ekle'), created: [{ kind: 'cutout', id: cutout.id }] };
}

export function setDesignRules(project: Project, rules: DesignRules): BatchCommand {
  for (const [key, value] of Object.entries(rules)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new ModuleError('INVALID_COMMAND', `Design rule "${key}" must be a positive number`);
    }
  }
  return batch('Tasarım kurallarını değiştir', [{ type: 'pcb.rules.set', rules: { ...rules } }]);
}

/** Changes the copper stackup. Copper on layers that disappear is NOT deleted; DRC reports it. */
export function setStackup(project: Project, copperLayers: CopperLayerId[]): BatchCommand {
  const stackup = { ...project.pcb.stackup, copperLayers: copperLayers.slice() };
  if (!isSupportedStackup(stackup)) {
    throw new ModuleError('INVALID_COMMAND', 'Unsupported copper stackup');
  }
  return batch('Katman yapısını değiştir', [{ type: 'pcb.stackup.set', stackup }]);
}

// ---------------------------------------------------------------------------
// Footprints
// ---------------------------------------------------------------------------

export interface PlaceFootprintArgs {
  componentId: Id | null;
  footprintId?: string;
  x: number;
  y: number;
  rotation?: number;
  side?: BoardSide;
}

export function placeFootprint(project: Project, context: PcbContext, args: PlaceFootprintArgs): PcbOperationResult {
  const component = args.componentId ? project.components.find((entry) => entry.id === args.componentId) : undefined;
  if (args.componentId && !component) {
    throw new ModuleError('UNKNOWN_COMPONENT', `Unknown component "${args.componentId}"`);
  }
  const footprintId = args.footprintId ?? component?.footprintId ?? undefined;
  if (!footprintId || !context.footprints.has(footprintId)) {
    throw new ModuleError('UNKNOWN_FOOTPRINT', `Unknown footprint "${String(footprintId)}"`);
  }
  if (args.componentId && project.pcb.footprints.some((entry) => entry.componentId === args.componentId)) {
    throw new ModuleError('INVALID_COMMAND', 'This component already has a footprint on the board');
  }
  const draft = new PcbDraft(project);
  const instance: PcbFootprintInstance = {
    id: context.idGenerator('fp'),
    componentId: args.componentId,
    footprintId,
    x: quantizeMm(args.x),
    y: quantizeMm(args.y),
    rotation: normalizeDegrees(args.rotation ?? 0),
    side: args.side ?? 'top',
  };
  draft.footprints.push(instance);
  return { command: draft.commit('Ayak izi yerleştir'), created: [{ kind: 'footprint', id: instance.id }] };
}

function shift<T extends { x: number; y: number }>(item: T, dx: number, dy: number): T {
  return { ...item, x: quantizeMm(item.x + dx), y: quantizeMm(item.y + dy) };
}

export function movePcbItems(
  project: Project,
  _context: PcbContext,
  args: { items: readonly SelectionItem[]; dx: number; dy: number },
): PcbOperationResult {
  const dx = quantizeMm(args.dx);
  const dy = quantizeMm(args.dy);
  if ((dx === 0 && dy === 0) || args.items.length === 0) {
    return { command: batch('Taşı', []), created: [] };
  }
  const selected = sets(args.items);
  const draft = new PcbDraft(project);
  draft.footprints = draft.footprints.map((item) => (has(selected.footprint, item.id) && !item.locked ? shift(item, dx, dy) : item));
  draft.vias = draft.vias.map((item) => (has(selected.via, item.id) ? shift(item, dx, dy) : item));
  draft.holes = draft.holes.map((item) => (has(selected.hole, item.id) ? shift(item, dx, dy) : item));
  draft.texts = draft.texts.map((item) => (has(selected.pcbText, item.id) ? shift(item, dx, dy) : item));
  draft.tracks = draft.tracks.map((item) =>
    has(selected.track, item.id)
      ? { ...item, x1: quantizeMm(item.x1 + dx), y1: quantizeMm(item.y1 + dy), x2: quantizeMm(item.x2 + dx), y2: quantizeMm(item.y2 + dy) }
      : item,
  );
  draft.graphics = draft.graphics.map((item) =>
    has(selected.graphic, item.id)
      ? { ...item, x1: quantizeMm(item.x1 + dx), y1: quantizeMm(item.y1 + dy), x2: quantizeMm(item.x2 + dx), y2: quantizeMm(item.y2 + dy) }
      : item,
  );
  draft.zones = draft.zones.map((item) => {
    if (!has(selected.zone, item.id)) {
      return item;
    }
    const moved: PcbZone = { ...item, outline: item.outline.map((point) => ({ x: quantizeMm(point.x + dx), y: quantizeMm(point.y + dy) })) };
    delete moved.fill;
    return moved;
  });
  draft.cutouts = draft.cutouts.map((item) =>
    has(selected.cutout, item.id)
      ? { ...item, points: item.points.map((point) => ({ x: quantizeMm(point.x + dx), y: quantizeMm(point.y + dy) })) }
      : item,
  );
  return { command: draft.commit('Taşı'), created: [] };
}

export function rotateFootprints(
  project: Project,
  _context: PcbContext,
  args: { ids: readonly Id[]; delta: number },
): PcbOperationResult {
  const ids = new Set(args.ids);
  const draft = new PcbDraft(project);
  draft.footprints = draft.footprints.map((item) =>
    ids.has(item.id) && !item.locked ? { ...item, rotation: normalizeDegrees(item.rotation + args.delta) } : item,
  );
  return { command: draft.commit('Döndür'), created: [] };
}

/** Moves footprints to the other side of the board (top <-> bottom). */
export function flipFootprints(project: Project, _context: PcbContext, args: { ids: readonly Id[] }): PcbOperationResult {
  const ids = new Set(args.ids);
  const draft = new PcbDraft(project);
  draft.footprints = draft.footprints.map((item) =>
    ids.has(item.id) && !item.locked ? { ...item, side: item.side === 'top' ? 'bottom' : 'top' } : item,
  );
  return { command: draft.commit('Diğer yüze al'), created: [] };
}

export function setFootprintPlacement(
  project: Project,
  _context: PcbContext,
  args: { id: Id; changes: Partial<Pick<PcbFootprintInstance, 'x' | 'y' | 'rotation' | 'side' | 'locked'>> },
): PcbOperationResult {
  const draft = new PcbDraft(project);
  draft.footprints = draft.footprints.map((item) => {
    if (item.id !== args.id) {
      return item;
    }
    const next = { ...item, ...args.changes };
    next.x = quantizeMm(next.x);
    next.y = quantizeMm(next.y);
    next.rotation = normalizeDegrees(next.rotation);
    return next;
  });
  return { command: draft.commit('Ayak izi yerleşimini değiştir'), created: [] };
}

export type AlignMode = 'left' | 'right' | 'top' | 'bottom' | 'centre_x' | 'centre_y' | 'distribute_x' | 'distribute_y';

/** Aligns or evenly distributes footprint origins. */
export function alignFootprints(
  project: Project,
  _context: PcbContext,
  args: { ids: readonly Id[]; mode: AlignMode },
): PcbOperationResult {
  const ids = new Set(args.ids);
  const draft = new PcbDraft(project);
  const chosen = draft.footprints.filter((item) => ids.has(item.id) && !item.locked);
  if (chosen.length < 2) {
    return { command: batch('Hizala', []), created: [] };
  }
  const xs = chosen.map((item) => item.x);
  const ys = chosen.map((item) => item.y);
  const target = new Map<Id, Vec2>();
  switch (args.mode) {
    case 'left':
      chosen.forEach((item) => target.set(item.id, { x: Math.min(...xs), y: item.y }));
      break;
    case 'right':
      chosen.forEach((item) => target.set(item.id, { x: Math.max(...xs), y: item.y }));
      break;
    case 'top':
      chosen.forEach((item) => target.set(item.id, { x: item.x, y: Math.min(...ys) }));
      break;
    case 'bottom':
      chosen.forEach((item) => target.set(item.id, { x: item.x, y: Math.max(...ys) }));
      break;
    case 'centre_x':
      chosen.forEach((item) => target.set(item.id, { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: item.y }));
      break;
    case 'centre_y':
      chosen.forEach((item) => target.set(item.id, { x: item.x, y: (Math.min(...ys) + Math.max(...ys)) / 2 }));
      break;
    case 'distribute_x': {
      const sorted = chosen.slice().sort((a, b) => a.x - b.x);
      const step = (Math.max(...xs) - Math.min(...xs)) / (sorted.length - 1);
      sorted.forEach((item, index) => target.set(item.id, { x: Math.min(...xs) + index * step, y: item.y }));
      break;
    }
    default: {
      const sorted = chosen.slice().sort((a, b) => a.y - b.y);
      const step = (Math.max(...ys) - Math.min(...ys)) / (sorted.length - 1);
      sorted.forEach((item, index) => target.set(item.id, { x: item.x, y: Math.min(...ys) + index * step }));
      break;
    }
  }
  draft.footprints = draft.footprints.map((item) => {
    const position = target.get(item.id);
    return position ? { ...item, x: quantizeMm(position.x), y: quantizeMm(position.y) } : item;
  });
  return { command: draft.commit('Hizala'), created: [] };
}

// ---------------------------------------------------------------------------
// Copper
// ---------------------------------------------------------------------------

/** Adds tracks and vias (manual routing result, autorouter result, scripted routes). */
export function addCopper(
  project: Project,
  context: PcbContext,
  args: { tracks: readonly NewTrack[]; vias: readonly NewVia[] },
  label = 'Bakır yol ekle',
): PcbOperationResult {
  const draft = new PcbDraft(project);
  const created: SelectionItem[] = [];
  for (const track of args.tracks) {
    if (track.x1 === track.x2 && track.y1 === track.y2) {
      continue;
    }
    if (!(track.width > 0)) {
      throw new ModuleError('INVALID_COMMAND', 'Track width must be positive');
    }
    const item: PcbTrack = {
      id: context.idGenerator('trk'),
      netId: track.netId,
      layer: track.layer,
      width: quantizeMm(track.width),
      x1: quantizeMm(track.x1),
      y1: quantizeMm(track.y1),
      x2: quantizeMm(track.x2),
      y2: quantizeMm(track.y2),
    };
    draft.tracks.push(item);
    created.push({ kind: 'track', id: item.id });
  }
  for (const via of args.vias) {
    if (!(via.diameter > via.drill) || !(via.drill > 0)) {
      throw new ModuleError('INVALID_COMMAND', 'Via diameter must be larger than its drill');
    }
    const item: PcbVia = {
      id: context.idGenerator('via'),
      netId: via.netId,
      x: quantizeMm(via.x),
      y: quantizeMm(via.y),
      diameter: quantizeMm(via.diameter),
      drill: quantizeMm(via.drill),
    };
    draft.vias.push(item);
    created.push({ kind: 'via', id: item.id });
  }
  return { command: draft.commit(label), created };
}

/** Command that adds everything the autorouter managed to route (nothing for failed connections). */
export function buildAutorouteCommand(project: Project, context: PcbContext, result: AutorouteResult): PcbOperationResult {
  return addCopper(project, context, { tracks: result.tracks, vias: result.vias }, 'Otomatik yönlendirme');
}

export function setTrackWidth(project: Project, _context: PcbContext, args: { ids: readonly Id[]; width: number }): PcbOperationResult {
  if (!(args.width > 0)) {
    throw new ModuleError('INVALID_COMMAND', 'Track width must be positive');
  }
  const ids = new Set(args.ids);
  const draft = new PcbDraft(project);
  draft.tracks = draft.tracks.map((item) => (ids.has(item.id) ? { ...item, width: quantizeMm(args.width) } : item));
  return { command: draft.commit('Yol genişliğini değiştir'), created: [] };
}

/**
 * Moves one end of a track. Ends of other tracks of the same net and layer
 * that sit on the same point (and a via there) follow, so corners stay joined.
 */
export function moveTrackEnd(
  project: Project,
  _context: PcbContext,
  args: { trackId: Id; end: 'start' | 'end'; x: number; y: number; dragConnected?: boolean },
): PcbOperationResult {
  const draft = new PcbDraft(project);
  const track = draft.tracks.find((item) => item.id === args.trackId);
  if (!track) {
    return { command: batch('Yolu düzenle', []), created: [] };
  }
  const fromX = args.end === 'start' ? track.x1 : track.x2;
  const fromY = args.end === 'start' ? track.y1 : track.y2;
  const toX = quantizeMm(args.x);
  const toY = quantizeMm(args.y);
  const follow = args.dragConnected ?? true;
  draft.tracks = draft.tracks.map((item) => {
    const related = item.id === track.id || (follow && item.netId === track.netId);
    if (!related) {
      return item;
    }
    let next = item;
    const mine = item.id === track.id;
    if ((mine ? args.end === 'start' : true) && item.x1 === fromX && item.y1 === fromY) {
      next = { ...next, x1: toX, y1: toY };
    }
    if ((mine ? args.end === 'end' : true) && item.x2 === fromX && item.y2 === fromY) {
      next = { ...next, x2: toX, y2: toY };
    }
    return next;
  });
  if (follow) {
    draft.vias = draft.vias.map((item) =>
      item.netId === track.netId && item.x === fromX && item.y === fromY ? { ...item, x: toX, y: toY } : item,
    );
  }
  draft.tracks = draft.tracks.filter((item) => !(item.x1 === item.x2 && item.y1 === item.y2));
  return { command: draft.commit('Yolu düzenle'), created: [] };
}

export function addVia(
  project: Project,
  context: PcbContext,
  args: { netId: Id; x: number; y: number; diameter?: number; drill?: number },
): PcbOperationResult {
  const { rules } = project.pcb;
  return addCopper(
    project,
    context,
    {
      tracks: [],
      vias: [
        {
          netId: args.netId,
          x: args.x,
          y: args.y,
          diameter: args.diameter ?? rules.defaultViaDiameter,
          drill: args.drill ?? rules.defaultViaDrill,
        },
      ],
    },
    'Geçiş deliği ekle',
  );
}

// ---------------------------------------------------------------------------
// Zones, holes, text
// ---------------------------------------------------------------------------

export function addZone(
  project: Project,
  context: PcbContext,
  args: { netId: Id | null; layer: CopperLayerId; outline: readonly Vec2[]; name?: string; clearance?: number; thermalRelief?: boolean; priority?: number },
): PcbOperationResult {
  const outline = dedupePolygon(args.outline);
  if (outlineProblems(outline).length > 0) {
    throw new ModuleError('INVALID_COMMAND', 'A zone outline must be a simple polygon with at least three corners');
  }
  const draft = new PcbDraft(project);
  const zone = defaultZone(context.idGenerator, { netId: args.netId, layer: args.layer, outline });
  zone.name = args.name ?? '';
  if (args.clearance !== undefined) {
    zone.clearance = args.clearance;
  }
  if (args.thermalRelief !== undefined) {
    zone.thermalRelief = { ...zone.thermalRelief, enabled: args.thermalRelief };
  }
  if (args.priority !== undefined) {
    zone.priority = args.priority;
  }
  draft.zones.push(zone);
  return { command: draft.commit('Bakır bölge ekle'), created: [{ kind: 'zone', id: zone.id }] };
}

export function updateZone(
  project: Project,
  _context: PcbContext,
  args: { id: Id; changes: Partial<Pick<PcbZone, 'netId' | 'layer' | 'clearance' | 'minWidth' | 'thermalRelief' | 'priority' | 'name' | 'outline'>> },
): PcbOperationResult {
  const draft = new PcbDraft(project);
  draft.zones = draft.zones.map((item) => {
    if (item.id !== args.id) {
      return item;
    }
    const next: PcbZone = { ...item, ...args.changes };
    delete next.fill;
    return next;
  });
  return { command: draft.commit('Bakır bölgeyi değiştir'), created: [] };
}

export function addHole(
  project: Project,
  context: PcbContext,
  args: { x: number; y: number; diameter: number; plated?: boolean; padDiameter?: number },
): PcbOperationResult {
  if (!(args.diameter > 0)) {
    throw new ModuleError('INVALID_COMMAND', 'Hole diameter must be positive');
  }
  const draft = new PcbDraft(project);
  const hole: PcbHole = {
    id: context.idGenerator('hole'),
    x: quantizeMm(args.x),
    y: quantizeMm(args.y),
    diameter: quantizeMm(args.diameter),
    plated: args.plated ?? false,
    padDiameter: quantizeMm(args.padDiameter ?? 0),
  };
  draft.holes.push(hole);
  return { command: draft.commit('Montaj deliği ekle'), created: [{ kind: 'hole', id: hole.id }] };
}

export function addPcbText(
  project: Project,
  context: PcbContext,
  args: { layer: PcbLayerId; text: string; x: number; y: number; size?: number; rotation?: number },
): PcbOperationResult {
  const draft = new PcbDraft(project);
  const text: PcbText = {
    id: context.idGenerator('ptext'),
    layer: args.layer,
    text: args.text,
    x: quantizeMm(args.x),
    y: quantizeMm(args.y),
    size: args.size ?? 1.2,
    rotation: normalizeDegrees(args.rotation ?? 0),
  };
  draft.texts.push(text);
  return { command: draft.commit('Serigrafi metni ekle'), created: [{ kind: 'pcbText', id: text.id }] };
}

export function updatePcbText(
  project: Project,
  _context: PcbContext,
  args: { id: Id; changes: Partial<Pick<PcbText, 'text' | 'size' | 'rotation' | 'layer'>> },
): PcbOperationResult {
  const draft = new PcbDraft(project);
  draft.texts = draft.texts.map((item) => (item.id === args.id ? { ...item, ...args.changes } : item));
  return { command: draft.commit('Metni değiştir'), created: [] };
}

// ---------------------------------------------------------------------------
// Delete / duplicate
// ---------------------------------------------------------------------------

export function deletePcbItems(project: Project, _context: PcbContext, args: { items: readonly SelectionItem[] }): PcbOperationResult {
  if (args.items.length === 0) {
    return { command: batch('Sil', []), created: [] };
  }
  const selected = sets(args.items);
  const draft = new PcbDraft(project);
  draft.footprints = draft.footprints.filter((item) => !has(selected.footprint, item.id));
  draft.tracks = draft.tracks.filter((item) => !has(selected.track, item.id));
  draft.vias = draft.vias.filter((item) => !has(selected.via, item.id));
  draft.zones = draft.zones.filter((item) => !has(selected.zone, item.id));
  draft.holes = draft.holes.filter((item) => !has(selected.hole, item.id));
  draft.texts = draft.texts.filter((item) => !has(selected.pcbText, item.id));
  draft.graphics = draft.graphics.filter((item) => !has(selected.graphic, item.id));
  draft.cutouts = draft.cutouts.filter((item) => !has(selected.cutout, item.id));
  return { command: draft.commit('Sil'), created: [] };
}

/**
 * Duplicates copper and mechanical objects. Footprints are skipped on purpose:
 * a footprint stands for a component, and a new component can only be created
 * in the schematic (or the 3D workspace), never as an electrically undefined copy.
 */
export function duplicatePcbItems(
  project: Project,
  context: PcbContext,
  args: { items: readonly SelectionItem[]; dx: number; dy: number },
): PcbOperationResult & { skippedFootprints: number } {
  const selected = sets(args.items);
  const draft = new PcbDraft(project);
  const created: SelectionItem[] = [];
  const dx = quantizeMm(args.dx);
  const dy = quantizeMm(args.dy);
  for (const track of project.pcb.tracks) {
    if (has(selected.track, track.id)) {
      const copy: PcbTrack = {
        ...track,
        id: context.idGenerator('trk'),
        x1: quantizeMm(track.x1 + dx),
        y1: quantizeMm(track.y1 + dy),
        x2: quantizeMm(track.x2 + dx),
        y2: quantizeMm(track.y2 + dy),
      };
      draft.tracks.push(copy);
      created.push({ kind: 'track', id: copy.id });
    }
  }
  for (const via of project.pcb.vias) {
    if (has(selected.via, via.id)) {
      const copy = { ...shift(via, dx, dy), id: context.idGenerator('via') };
      draft.vias.push(copy);
      created.push({ kind: 'via', id: copy.id });
    }
  }
  for (const hole of project.pcb.holes) {
    if (has(selected.hole, hole.id)) {
      const copy = { ...shift(hole, dx, dy), id: context.idGenerator('hole') };
      draft.holes.push(copy);
      created.push({ kind: 'hole', id: copy.id });
    }
  }
  for (const text of project.pcb.texts) {
    if (has(selected.pcbText, text.id)) {
      const copy = { ...shift(text, dx, dy), id: context.idGenerator('ptext') };
      draft.texts.push(copy);
      created.push({ kind: 'pcbText', id: copy.id });
    }
  }
  const skippedFootprints = args.items.filter((item) => item.kind === 'footprint').length;
  return { command: draft.commit('Çoğalt'), created, skippedFootprints };
}

export function addGraphicLine(
  project: Project,
  context: PcbContext,
  args: { layer: PcbLayerId; x1: number; y1: number; x2: number; y2: number; width?: number },
): PcbOperationResult {
  const draft = new PcbDraft(project);
  const line: PcbGraphicLine = {
    id: context.idGenerator('gfx'),
    layer: args.layer,
    x1: quantizeMm(args.x1),
    y1: quantizeMm(args.y1),
    x2: quantizeMm(args.x2),
    y2: quantizeMm(args.y2),
    width: args.width ?? 0.15,
  };
  draft.graphics.push(line);
  return { command: draft.commit('Çizgi ekle'), created: [{ kind: 'graphic', id: line.id }] };
}
