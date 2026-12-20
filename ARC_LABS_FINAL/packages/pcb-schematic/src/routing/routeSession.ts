/**
 * Interactive manual routing as a pure state machine (no DOM).
 *
 * A session starts on copper that belongs to a net (pad, via or track), follows
 * the cursor in 45 degree, 90 degree or free-angle segments, validates every
 * candidate against the design rules and refuses to commit copper that would
 * touch or crowd another net. Finishing yields plain track / via records that
 * the editor turns into one undoable command.
 */
import { pointSegmentClosest, shapeContainsPoint } from '../geometry/shapes';
import { copperLayerBit, nextCopperLayer } from '../layers/layers';
import type { FlatItem, FlatPcb } from '../pcb/flatten';
import { mmToNm, nmToMm, quantizeMm, snapToGrid } from '../shared/units';
import type { CopperLayerId, DesignRules, Id, PcbStackup, Vec2 } from '../shared/types';
import { checkTrack, checkVia, viaRuleProblems, type ClearanceHit, type NewTrack, type NewVia } from './clearance';

export type RouteMode = '45' | '90' | 'free';

export interface RouteStart {
  netId: Id;
  x: number;
  y: number;
  layer: CopperLayerId;
  /** Item the route starts on. */
  itemId: string;
}

export interface RouteSnap {
  x: number;
  y: number;
  /** Same-net copper under the cursor, if any (finishing there completes the route). */
  target: FlatItem | null;
}

export interface RoutePreview {
  segments: NewTrack[];
  hits: ClearanceHit[];
  /** True when committing is refused. */
  blocked: boolean;
  snap: RouteSnap;
}

export interface RouteSessionOptions {
  width: number;
  viaDiameter: number;
  viaDrill: number;
  mode: RouteMode;
  /** Grid in millimetres; 0 disables grid snapping. */
  grid: number;
  /** Allow committing copper that violates rules (off by default). */
  allowViolations?: boolean;
}

function layersOf(item: FlatItem): number {
  return item.layerMask;
}

/** Copper with a net under `point` that a route can start from, preferring the active layer. */
export function findRouteStart(flat: FlatPcb, point: Vec2, activeLayer: CopperLayerId, toleranceMm: number): RouteStart | null {
  const x = mmToNm(point.x);
  const y = mmToNm(point.y);
  const tolerance = mmToNm(toleranceMm);
  const activeBit = copperLayerBit(activeLayer);
  let best: { item: FlatItem; score: number } | null = null;
  for (const index of flat.spatial.queryPoint(x, y, tolerance)) {
    const item = flat.items[index] as FlatItem;
    if (item.netId === null || item.kind === 'zone' || item.kind === 'hole' || !item.shape || item.layerMask === 0) {
      continue;
    }
    if (!shapeContainsPoint({ pts: item.shape.pts, r: item.shape.r + tolerance }, x, y)) {
      continue;
    }
    const onActive = (layersOf(item) & activeBit) !== 0;
    const score = (onActive ? 0 : 10) + (item.kind === 'pad' ? 0 : item.kind === 'via' ? 1 : 2);
    if (!best || score < best.score) {
      best = { item, score };
    }
  }
  if (!best) {
    return null;
  }
  const item = best.item;
  const layer = (layersOf(item) & activeBit) !== 0 ? activeLayer : firstLayer(flat, item);
  if (item.kind === 'pad') {
    return { netId: item.netId as Id, x: nmToMm(item.x), y: nmToMm(item.y), layer, itemId: item.id };
  }
  if (item.kind === 'via') {
    return { netId: item.netId as Id, x: item.via.x, y: item.via.y, layer, itemId: item.id };
  }
  if (item.kind === 'track') {
    const track = item.track;
    const closest = pointSegmentClosest(point.x, point.y, track.x1, track.y1, track.x2, track.y2);
    const nearStart = Math.hypot(point.x - track.x1, point.y - track.y1) <= Math.max(toleranceMm, track.width / 2);
    const nearEnd = Math.hypot(point.x - track.x2, point.y - track.y2) <= Math.max(toleranceMm, track.width / 2);
    const at = nearStart ? { x: track.x1, y: track.y1 } : nearEnd ? { x: track.x2, y: track.y2 } : { x: quantizeMm(closest.x), y: quantizeMm(closest.y) };
    return { netId: track.netId, x: at.x, y: at.y, layer: track.layer, itemId: item.id };
  }
  return null;
}

function firstLayer(flat: FlatPcb, item: FlatItem): CopperLayerId {
  return flat.copperLayers.find((layer) => (item.layerMask & copperLayerBit(layer)) !== 0) ?? (flat.copperLayers[0] as CopperLayerId);
}

/** Snap the cursor: same-net copper first (pad / via centres, track ends), then the grid. */
export function snapRoutePoint(flat: FlatPcb, netId: Id, layer: CopperLayerId, point: Vec2, toleranceMm: number, grid: number): RouteSnap {
  const x = mmToNm(point.x);
  const y = mmToNm(point.y);
  const tolerance = mmToNm(toleranceMm);
  const bit = copperLayerBit(layer);
  let best: { item: FlatItem; x: number; y: number; distance: number } | null = null;
  for (const index of flat.spatial.queryPoint(x, y, tolerance)) {
    const item = flat.items[index] as FlatItem;
    if (item.netId !== netId || (item.layerMask & bit) === 0 || item.kind === 'zone' || item.kind === 'hole' || !item.shape) {
      continue;
    }
    if (!shapeContainsPoint({ pts: item.shape.pts, r: item.shape.r + tolerance }, x, y)) {
      continue;
    }
    let sx = point.x;
    let sy = point.y;
    if (item.kind === 'pad') {
      sx = nmToMm(item.x);
      sy = nmToMm(item.y);
    } else if (item.kind === 'via') {
      sx = item.via.x;
      sy = item.via.y;
    } else if (item.kind === 'track') {
      const track = item.track;
      const d1 = Math.hypot(point.x - track.x1, point.y - track.y1);
      const d2 = Math.hypot(point.x - track.x2, point.y - track.y2);
      const reach = Math.max(toleranceMm, track.width);
      if (d1 <= reach && d1 <= d2) {
        sx = track.x1;
        sy = track.y1;
      } else if (d2 <= reach) {
        sx = track.x2;
        sy = track.y2;
      } else {
        const closest = pointSegmentClosest(point.x, point.y, track.x1, track.y1, track.x2, track.y2);
        sx = quantizeMm(closest.x);
        sy = quantizeMm(closest.y);
      }
    }
    const distance = Math.hypot(sx - point.x, sy - point.y) + (item.kind === 'pad' ? 0 : item.kind === 'via' ? 0.01 : 0.02);
    if (!best || distance < best.distance) {
      best = { item, x: sx, y: sy, distance };
    }
  }
  if (best) {
    return { x: best.x, y: best.y, target: best.item };
  }
  return {
    x: grid > 0 ? snapToGrid(point.x, grid) : quantizeMm(point.x),
    y: grid > 0 ? snapToGrid(point.y, grid) : quantizeMm(point.y),
    target: null,
  };
}

/** Segments from `from` to `to` for a routing mode. `flip` selects the other corner. */
export function routeCorner(from: Vec2, to: Vec2, mode: RouteMode, flip: boolean): Vec2[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (mode === 'free' || dx === 0 || dy === 0) {
    return [from, to];
  }
  if (mode === '90') {
    const corner = flip ? { x: from.x, y: to.y } : { x: to.x, y: from.y };
    return [from, corner, to];
  }
  const diagonal = Math.min(Math.abs(dx), Math.abs(dy));
  if (Math.abs(Math.abs(dx) - Math.abs(dy)) < 1e-9) {
    return [from, to];
  }
  const stepX = Math.sign(dx) * diagonal;
  const stepY = Math.sign(dy) * diagonal;
  const corner = flip
    ? { x: quantizeMm(to.x - stepX), y: quantizeMm(to.y - stepY) } // straight first, then diagonal
    : { x: quantizeMm(from.x + stepX), y: quantizeMm(from.y + stepY) }; // diagonal first, then straight
  return [from, corner, to];
}

export class RouteSession {
  readonly netId: Id;
  readonly start: RouteStart;
  layer: CopperLayerId;
  width: number;
  mode: RouteMode;
  flip = false;
  finished = false;
  private anchor: Vec2;
  private readonly tracks: NewTrack[] = [];
  private readonly vias: NewVia[] = [];
  /** Number of tracks added by each committed step, for step-wise undo. */
  private readonly steps: Array<{ tracks: number; vias: number; anchor: Vec2; layer: CopperLayerId }> = [];
  private readonly flat: FlatPcb;
  private readonly rules: DesignRules;
  private readonly stackup: PcbStackup;
  private readonly options: RouteSessionOptions;

  constructor(flat: FlatPcb, rules: DesignRules, stackup: PcbStackup, start: RouteStart, options: RouteSessionOptions) {
    this.flat = flat;
    this.rules = rules;
    this.stackup = stackup;
    this.start = start;
    this.netId = start.netId;
    this.layer = start.layer;
    this.width = options.width;
    this.mode = options.mode;
    this.anchor = { x: start.x, y: start.y };
    this.options = options;
  }

  get anchorPoint(): Vec2 {
    return this.anchor;
  }

  get pendingTracks(): readonly NewTrack[] {
    return this.tracks;
  }

  get pendingVias(): readonly NewVia[] {
    return this.vias;
  }

  /** Candidate segments from the last corner to the cursor, with rule feedback. */
  preview(cursor: Vec2, toleranceMm: number): RoutePreview {
    const snap = snapRoutePoint(this.flat, this.netId, this.layer, cursor, toleranceMm, this.options.grid);
    const points = routeCorner(this.anchor, { x: snap.x, y: snap.y }, this.mode, this.flip);
    const segments: NewTrack[] = [];
    const hits: ClearanceHit[] = [];
    for (let index = 0; index + 1 < points.length; index += 1) {
      const a = points[index] as Vec2;
      const b = points[index + 1] as Vec2;
      if (a.x === b.x && a.y === b.y) {
        continue;
      }
      const track: NewTrack = { netId: this.netId, layer: this.layer, width: this.width, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
      segments.push(track);
      hits.push(...checkTrack(this.flat, this.rules, track));
    }
    const tooThin = this.width < this.rules.minTrackWidth;
    return { segments, hits, blocked: (hits.length > 0 || tooThin) && !this.options.allowViolations, snap };
  }

  /**
   * Commits the previewed segments as a new corner. Returns false when the
   * step is refused (rule violation) or nothing would be added.
   */
  addCorner(cursor: Vec2, toleranceMm: number): boolean {
    if (this.finished) {
      return false;
    }
    const preview = this.preview(cursor, toleranceMm);
    if (preview.blocked) {
      return false;
    }
    if (preview.segments.length === 0) {
      // Clicking the anchor again on a target simply ends the route.
      if (preview.snap.target && this.tracks.length > 0) {
        this.finished = true;
        return true;
      }
      return false;
    }
    this.steps.push({ tracks: preview.segments.length, vias: 0, anchor: this.anchor, layer: this.layer });
    this.tracks.push(...preview.segments);
    this.anchor = { x: preview.snap.x, y: preview.snap.y };
    if (preview.snap.target && preview.snap.target.id !== this.start.itemId) {
      this.finished = true;
    }
    return true;
  }

  /** Places a via at the last corner and continues on the next copper layer. */
  addVia(): { ok: boolean; hits: ClearanceHit[]; problems: string[] } {
    if (this.stackup.copperLayers.length < 2) {
      return { ok: false, hits: [], problems: ['single_layer_board'] };
    }
    const via: NewVia = {
      netId: this.netId,
      x: this.anchor.x,
      y: this.anchor.y,
      diameter: this.options.viaDiameter,
      drill: this.options.viaDrill,
    };
    const problems = viaRuleProblems(this.rules, via);
    const hits = checkVia(this.flat, this.rules, via);
    // A via on top of own-net through-hole copper is not needed: just change layer.
    const onThroughCopper = this.flat.items.some(
      (item) =>
        item.netId === this.netId &&
        (item.kind === 'via' || (item.kind === 'pad' && !item.smd)) &&
        item.shape !== null &&
        shapeContainsPoint(item.shape, mmToNm(via.x), mmToNm(via.y)),
    );
    const next = nextCopperLayer(this.stackup, this.layer);
    if (onThroughCopper) {
      this.steps.push({ tracks: 0, vias: 0, anchor: this.anchor, layer: this.layer });
      this.layer = next;
      return { ok: true, hits: [], problems: [] };
    }
    if ((hits.length > 0 || problems.length > 0) && !this.options.allowViolations) {
      return { ok: false, hits, problems };
    }
    this.steps.push({ tracks: 0, vias: 1, anchor: this.anchor, layer: this.layer });
    this.vias.push(via);
    this.layer = next;
    return { ok: true, hits, problems };
  }

  /** Removes the last committed corner or via. Returns false when nothing is left. */
  undoStep(): boolean {
    const step = this.steps.pop();
    if (!step) {
      return false;
    }
    this.tracks.length -= step.tracks;
    this.vias.length -= step.vias;
    this.anchor = step.anchor;
    this.layer = step.layer;
    this.finished = false;
    return true;
  }

  setWidth(width: number): void {
    this.width = quantizeMm(width);
  }

  toggleCorner(): void {
    this.flip = !this.flip;
  }

  hasCopper(): boolean {
    return this.tracks.length > 0 || this.vias.length > 0;
  }

  /** Copper to add to the board. */
  result(): { tracks: NewTrack[]; vias: NewVia[] } {
    return { tracks: this.tracks.slice(), vias: this.vias.slice() };
  }
}
