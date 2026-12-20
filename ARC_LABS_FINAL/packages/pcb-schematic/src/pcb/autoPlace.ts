/**
 * Automatic placement of footprints.
 *
 * A transfer from the circuit parks the new footprints below the board outline, where they wait
 * to be dragged into place. `autoPlaceFootprints` does that step: it puts the waiting footprints
 * on the board, next to the pads they connect to and clear of everything that is already there.
 *
 * The method is a greedy constructive placement:
 *   1. The footprints are taken in the order of their connections: a connector first (it goes to
 *      the edge of the board), then always the footprint with the strongest ties to what is placed.
 *   2. Every footprint is tried on a grid of positions in four rotations. A place counts when the
 *      courtyard - with the spacing around it - is free and on the board; the best place is the
 *      one with the shortest and straightest connections to the pads that are already placed.
 *   3. A rectangular board grows to the right and downwards when the footprints do not fit.
 *
 * Nothing that is on the board is moved, and a footprint with copper attached stays where it is,
 * so the function never breaks routing. The result is one command, hence one undo step.
 */
import type { FootprintDefinition } from '../footprints/types';
import { rectangleOutline } from '../geometry/polygon';
import { shapeContainsPoint } from '../geometry/shapes';
import { footprintToBoard, type FootprintPlacement } from '../geometry/transform';
import { batch, type BatchCommand, type EditCommand } from '../shared/commands';
import { mmToNm, nmToMm, normalizeDegrees, quantizeMm } from '../shared/units';
import type { Id, PcbFootprintInstance, Project, Vec2 } from '../shared/types';
import { flattenPcb, type FlatPcb } from './flatten';
import { boardBounds } from './model';
import type { PcbContext } from './operations';

export interface AutoPlaceOptions {
  /** Footprints to place. Default: every footprint that waits next to the board. */
  ids?: readonly Id[];
  /** A rectangular board may grow to the right and downwards when the footprints do not fit. Default: true. */
  growBoard?: boolean;
  /** Free space kept between courtyards, millimetres. Default: 2.54. */
  spacing?: number;
}

export interface AutoPlaceResult {
  /** Empty when nothing was placed. */
  command: BatchCommand;
  /** Footprints that were given a place on the board. */
  placed: Id[];
  /** Footprints that found no room: the outline is not a rectangle, or the board reached its largest size. */
  unplaced: Id[];
  /** Footprints that were asked for but stay put: locked ones and ones with tracks attached. */
  skipped: Id[];
  /** Size of the board when it had to grow. */
  board: { width: number; height: number } | null;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Footprint origins are put on this grid: the pitch of a 1.27 mm (50 mil) header. */
const GRID_MM = 1.27;
const DEFAULT_SPACING_MM = 2.54;
/** Distance kept between a courtyard and the edge of the board. */
const EDGE_MARGIN_MM = 1.27;
/** Resolution of the occupancy bitmap. */
const CELL_MM = GRID_MM / 2;
/** Positions tried for one footprint in one rotation; a larger board is scanned with a coarser step. */
const MAX_CANDIDATES = 6000;
/** Pads of one net a new pad is measured against; a supply net with more is sampled. */
const MAX_ANCHORS = 32;
const MAX_BOARD_MM = 500;
/** A board grows in steps of this size. */
const BOARD_STEP_MM = 5;
/** Share of the board the courtyards with their spacing may take before the board grows ahead of placing. */
const FILL_LIMIT = 0.62;
/** What a connection that needs a corner costs more than a straight one, millimetres. */
const BEND_PENALTY_MM = 0.75;
/** Pull of a connector towards the edge of the board, per millimetre of distance. */
const EDGE_PULL = 0.5;
/** Weight of a connection to a net with many pads (a supply), which need not be short. */
const BUS_WEIGHT = 0.5;
const BUS_PADS = 4;
const ROTATIONS = [0, 90, 180, 270] as const;

const inflate = (box: Box, by: number): Box => ({ minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by });
const isConnector = (definition: FootprintDefinition): boolean =>
  definition.body.shape === 'header' || definition.id.startsWith('screw_terminal_') || definition.id.startsWith('pinheader_');

export function courtyardBox(definition: FootprintDefinition, placement: FootprintPlacement): Box {
  const { minX, minY, maxX, maxY } = definition.courtyard;
  const corners = [
    footprintToBoard(minX, minY, placement),
    footprintToBoard(maxX, minY, placement),
    footprintToBoard(maxX, maxY, placement),
    footprintToBoard(minX, maxY, placement),
  ];
  return {
    minX: Math.min(...corners.map((corner) => corner.x)),
    minY: Math.min(...corners.map((corner) => corner.y)),
    maxX: Math.max(...corners.map((corner) => corner.x)),
    maxY: Math.max(...corners.map((corner) => corner.y)),
  };
}

function pointInOutline(outline: readonly Vec2[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const a = outline[i] as Vec2;
    const b = outline[j] as Vec2;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** True when the segment a-b has a point inside the box (Liang-Barsky clipping). */
function segmentHitsBox(a: Vec2, b: Vec2, box: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clips: Array<[number, number]> = [
    [-dx, a.x - box.minX],
    [dx, box.maxX - a.x],
    [-dy, a.y - box.minY],
    [dy, box.maxY - a.y],
  ];
  for (const [p, q] of clips) {
    if (p === 0) {
      if (q < 0) {
        return false;
      }
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) {
        return false;
      }
      t0 = Math.max(t0, r);
    } else {
      if (r < t0) {
        return false;
      }
      t1 = Math.min(t1, r);
    }
  }
  return t0 <= t1;
}

function boxInsideOutline(box: Box, outline: readonly Vec2[]): boolean {
  const corners: Vec2[] = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ];
  if (!corners.every((corner) => pointInOutline(outline, corner.x, corner.y))) {
    return false;
  }
  return !outline.some((point, index) => segmentHitsBox(point, outline[(index + 1) % outline.length] as Vec2, box));
}

/** The outline as a box when it is an axis-parallel rectangle, else null. */
export function rectangleOf(outline: readonly Vec2[]): Box | null {
  if (outline.length !== 4) {
    return null;
  }
  const xs = [...new Set(outline.map((point) => point.x))];
  const ys = [...new Set(outline.map((point) => point.y))];
  if (xs.length !== 2 || ys.length !== 2) {
    return null;
  }
  // Four corners with two distinct x and y values: a rectangle when each corner occurs once.
  if (new Set(outline.map((point) => `${point.x}|${point.y}`)).size !== 4) {
    return null;
  }
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/**
 * Footprints that are not on the board: one of their pads lies outside the outline (what the
 * design rule check reports as "outside the board"). A transfer parks new footprints like that.
 */
export function footprintsOffBoard(project: Project, context: PcbContext): PcbFootprintInstance[] {
  const outline = project.pcb.board.outline;
  if (outline.length < 3) {
    return [];
  }
  return project.pcb.footprints.filter((instance) => {
    const definition = context.footprints.get(instance.footprintId);
    if (!definition) {
      return false;
    }
    const points = definition.pads.length > 0 ? definition.pads.map((pad) => footprintToBoard(pad.x, pad.y, instance)) : [{ x: instance.x, y: instance.y }];
    return points.some((point) => !pointInOutline(outline, point.x, point.y));
  });
}

/** Footprints with a track that ends on one of their pads. */
function footprintsWithCopper(project: Project, flat: FlatPcb, among: ReadonlySet<Id>): Set<Id> {
  const result = new Set<Id>();
  if (project.pcb.tracks.length === 0) {
    return result;
  }
  for (const pad of flat.pads) {
    if (!pad.shape || !among.has(pad.footprintInstanceId) || result.has(pad.footprintInstanceId)) {
      continue;
    }
    const shape = pad.shape;
    const touched = project.pcb.tracks.some(
      (track) => shapeContainsPoint(shape, mmToNm(track.x1), mmToNm(track.y1)) || shapeContainsPoint(shape, mmToNm(track.x2), mmToNm(track.y2)),
    );
    if (touched) {
      result.add(pad.footprintInstanceId);
    }
  }
  return result;
}

/** Which cells of the board are taken, with a summed-area table so that a box is tested in constant time. */
class Occupancy {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: Uint8Array;
  private readonly sums: Int32Array;
  private stale = true;

  constructor(private readonly region: Box) {
    this.cols = Math.max(1, Math.ceil((region.maxX - region.minX) / CELL_MM));
    this.rows = Math.max(1, Math.ceil((region.maxY - region.minY) / CELL_MM));
    this.cells = new Uint8Array(this.cols * this.rows);
    this.sums = new Int32Array((this.cols + 1) * (this.rows + 1));
  }

  private range(box: Box): { c0: number; c1: number; r0: number; r1: number } {
    const epsilon = 1e-6;
    return {
      c0: Math.max(0, Math.floor((box.minX - this.region.minX) / CELL_MM + epsilon)),
      c1: Math.min(this.cols - 1, Math.ceil((box.maxX - this.region.minX) / CELL_MM - epsilon) - 1),
      r0: Math.max(0, Math.floor((box.minY - this.region.minY) / CELL_MM + epsilon)),
      r1: Math.min(this.rows - 1, Math.ceil((box.maxY - this.region.minY) / CELL_MM - epsilon) - 1),
    };
  }

  block(box: Box): void {
    const { c0, c1, r0, r1 } = this.range(box);
    for (let row = r0; row <= r1; row += 1) {
      this.cells.fill(1, row * this.cols + c0, row * this.cols + c1 + 1);
    }
    this.stale = true;
  }

  isFree(box: Box): boolean {
    if (this.stale) {
      const width = this.cols + 1;
      for (let row = 0; row < this.rows; row += 1) {
        let running = 0;
        for (let col = 0; col < this.cols; col += 1) {
          running += this.cells[row * this.cols + col] as number;
          this.sums[(row + 1) * width + col + 1] = (this.sums[row * width + col + 1] as number) + running;
        }
      }
      this.stale = false;
    }
    const { c0, c1, r0, r1 } = this.range(box);
    if (c1 < c0 || r1 < r0) {
      return true;
    }
    const width = this.cols + 1;
    const taken =
      (this.sums[(r1 + 1) * width + c1 + 1] as number) -
      (this.sums[r0 * width + c1 + 1] as number) -
      (this.sums[(r1 + 1) * width + c0] as number) +
      (this.sums[r0 * width + c0] as number);
    return taken === 0;
  }
}

interface Candidate {
  instance: PcbFootprintInstance;
  definition: FootprintDefinition;
  reference: string;
  connector: boolean;
  /** Pads that belong to a net, in footprint coordinates. */
  pads: Array<{ x: number; y: number; netId: Id }>;
}

interface Place {
  x: number;
  y: number;
  rotation: number;
}

interface Layout {
  places: Map<Id, Place>;
  unplaced: Id[];
}

const naturalOrder = new Intl.Collator('en', { numeric: true }).compare;

/** One run of the placement on a board of the given extent. */
function layOut(
  project: Project,
  context: PcbContext,
  flat: FlatPcb,
  candidates: readonly Candidate[],
  region: Box,
  outline: readonly Vec2[] | null,
  spacing: number,
): Layout {
  const moving = new Set(candidates.map((candidate) => candidate.instance.id));
  const occupancy = new Occupancy(region);
  /** Pads that are on the board, by net: what a new pad is drawn towards. */
  const anchors = new Map<Id, Vec2[]>();
  const netSize = new Map<Id, number>();
  for (const pad of flat.pads) {
    if (pad.netId !== null && pad.shape) {
      netSize.set(pad.netId, (netSize.get(pad.netId) ?? 0) + 1);
    }
  }
  const anchor = (netId: Id, point: Vec2): void => {
    const list = anchors.get(netId);
    if (list) {
      list.push(point);
    } else {
      anchors.set(netId, [point]);
    }
  };
  const centres: Vec2[] = [];

  // What is on the board already: footprints, holes, copper and cutouts.
  for (const instance of project.pcb.footprints) {
    if (moving.has(instance.id)) {
      continue;
    }
    const definition = context.footprints.get(instance.footprintId);
    if (!definition) {
      continue;
    }
    occupancy.block(inflate(courtyardBox(definition, instance), spacing));
    centres.push({ x: instance.x, y: instance.y });
  }
  for (const pad of flat.pads) {
    if (pad.netId !== null && pad.shape && !moving.has(pad.footprintInstanceId)) {
      anchor(pad.netId, { x: nmToMm(pad.x), y: nmToMm(pad.y) });
    }
  }
  for (const hole of project.pcb.holes) {
    const radius = Math.max(hole.diameter, hole.padDiameter) / 2 + spacing / 2;
    occupancy.block({ minX: hole.x - radius, minY: hole.y - radius, maxX: hole.x + radius, maxY: hole.y + radius });
  }
  for (const via of project.pcb.vias) {
    const radius = via.diameter / 2 + project.pcb.rules.minClearance + 0.5;
    occupancy.block({ minX: via.x - radius, minY: via.y - radius, maxX: via.x + radius, maxY: via.y + radius });
  }
  for (const track of project.pcb.tracks) {
    const radius = track.width / 2 + project.pcb.rules.minClearance + 0.5;
    const length = Math.hypot(track.x2 - track.x1, track.y2 - track.y1);
    const steps = Math.max(1, Math.ceil(length / CELL_MM));
    for (let step = 0; step <= steps; step += 1) {
      const x = track.x1 + ((track.x2 - track.x1) * step) / steps;
      const y = track.y1 + ((track.y2 - track.y1) * step) / steps;
      occupancy.block({ minX: x - radius, minY: y - radius, maxX: x + radius, maxY: y + radius });
    }
  }
  for (const cutout of project.pcb.board.cutouts) {
    occupancy.block(
      inflate(
        {
          minX: Math.min(...cutout.points.map((point) => point.x)),
          minY: Math.min(...cutout.points.map((point) => point.y)),
          maxX: Math.max(...cutout.points.map((point) => point.x)),
          maxY: Math.max(...cutout.points.map((point) => point.y)),
        },
        EDGE_MARGIN_MM,
      ),
    );
  }

  const usable = inflate(region, -EDGE_MARGIN_MM);
  const columns = Math.floor((usable.maxX - usable.minX) / GRID_MM) + 1;
  const rows = Math.floor((usable.maxY - usable.minY) / GRID_MM) + 1;
  const stride = Math.max(1, Math.ceil(Math.sqrt((columns * rows) / MAX_CANDIDATES)));
  const firstX = Math.ceil(usable.minX / GRID_MM) * GRID_MM;
  const firstY = Math.ceil(usable.minY / GRID_MM) * GRID_MM;
  const boardCentre = { x: (region.minX + region.maxX) / 2, y: (region.minY + region.maxY) / 2 };

  const places = new Map<Id, Place>();
  const unplaced: Id[] = [];
  const waiting = candidates.slice();

  const ties = (candidate: Candidate): number =>
    candidate.pads.reduce((sum, pad) => sum + (anchors.has(pad.netId) ? ((netSize.get(pad.netId) ?? 0) > BUS_PADS ? BUS_WEIGHT : 1) : 0), 0);
  const next = (): Candidate => {
    let best = waiting[0] as Candidate;
    let bestKey: [number, number, number] = [ties(best), best.connector ? 1 : 0, best.pads.length];
    for (const candidate of waiting.slice(1)) {
      const key: [number, number, number] = [ties(candidate), candidate.connector ? 1 : 0, candidate.pads.length];
      const order = key[0] - bestKey[0] || key[1] - bestKey[1] || key[2] - bestKey[2] || naturalOrder(best.reference, candidate.reference);
      if (order > 0) {
        best = candidate;
        bestKey = key;
      }
    }
    waiting.splice(waiting.indexOf(best), 1);
    return best;
  };

  while (waiting.length > 0) {
    const candidate = next();
    const { instance, definition } = candidate;
    const connected = candidate.pads.some((pad) => anchors.has(pad.netId));
    // Where a footprint without a connection to the board goes: next to what is there, a first
    // connector to the middle of the left edge, anything else to the middle of the board.
    const home =
      centres.length > 0
        ? { x: centres.reduce((sum, centre) => sum + centre.x, 0) / centres.length, y: centres.reduce((sum, centre) => sum + centre.y, 0) / centres.length }
        : candidate.connector
          ? { x: usable.minX, y: boardCentre.y }
          : boardCentre;
    let best: (Place & { cost: number; box: Box }) | null = null;
    for (const turn of ROTATIONS) {
      const rotation = normalizeDegrees(instance.rotation + turn);
      const frame: FootprintPlacement = { x: 0, y: 0, rotation, side: instance.side };
      const shape = courtyardBox(definition, frame);
      const pads = candidate.pads
        .map((pad) => {
          const list = anchors.get(pad.netId);
          if (!list) {
            return null;
          }
          const at = footprintToBoard(pad.x, pad.y, frame);
          const skip = Math.max(1, Math.ceil(list.length / MAX_ANCHORS));
          return {
            x: at.x,
            y: at.y,
            weight: (netSize.get(pad.netId) ?? 0) > BUS_PADS ? BUS_WEIGHT : 1,
            targets: skip === 1 ? list : list.filter((_, index) => index % skip === 0),
          };
        })
        .filter((pad): pad is NonNullable<typeof pad> => pad !== null);
      // A turned footprint must be worth it: equal places keep the rotation the footprint has.
      const turnCost = turn === 0 ? 0 : 0.05;
      for (let row = 0; row < rows; row += stride) {
        const y = quantizeMm(firstY + row * GRID_MM);
        if (y + shape.minY < usable.minY || y + shape.maxY > usable.maxY) {
          continue;
        }
        for (let column = 0; column < columns; column += stride) {
          const x = quantizeMm(firstX + column * GRID_MM);
          if (x + shape.minX < usable.minX || x + shape.maxX > usable.maxX) {
            continue;
          }
          const box = { minX: x + shape.minX, minY: y + shape.minY, maxX: x + shape.maxX, maxY: y + shape.maxY };
          if (!occupancy.isFree(box)) {
            continue;
          }
          let cost = turnCost + 1e-4 * (x + y);
          if (connected) {
            for (const pad of pads) {
              let nearest = Infinity;
              for (const target of pad.targets) {
                const dx = Math.abs(x + pad.x - target.x);
                const dy = Math.abs(y + pad.y - target.y);
                const distance = dx + dy + (dx > 0.2 && dy > 0.2 ? BEND_PENALTY_MM : 0);
                if (distance < nearest) {
                  nearest = distance;
                }
              }
              cost += pad.weight * nearest;
            }
          } else {
            cost += Math.abs(x - home.x) + Math.abs(y - home.y);
          }
          if (candidate.connector) {
            cost += EDGE_PULL * Math.min(box.minX - usable.minX, usable.maxX - box.maxX, box.minY - usable.minY, usable.maxY - box.maxY);
          }
          if (best !== null && cost >= best.cost) {
            continue;
          }
          if (outline && !boxInsideOutline(inflate(box, EDGE_MARGIN_MM), outline)) {
            continue;
          }
          best = { x, y, rotation, cost, box };
        }
      }
    }
    if (!best) {
      unplaced.push(instance.id);
      continue;
    }
    places.set(instance.id, { x: best.x, y: best.y, rotation: best.rotation });
    occupancy.block(inflate(best.box, spacing));
    centres.push({ x: best.x, y: best.y });
    const frame: FootprintPlacement = { x: best.x, y: best.y, rotation: best.rotation, side: instance.side };
    for (const pad of candidate.pads) {
      anchor(pad.netId, footprintToBoard(pad.x, pad.y, frame));
    }
  }
  return { places, unplaced };
}

const roundUp = (value: number, step: number): number => Math.ceil(value / step - 1e-9) * step;

/**
 * Puts footprints on the board: the given ones, or all that wait next to it. See the file comment.
 */
export function autoPlaceFootprints(project: Project, context: PcbContext, options: AutoPlaceOptions = {}): AutoPlaceResult {
  const nothing = (skipped: Id[] = [], unplaced: Id[] = []): AutoPlaceResult => ({
    command: batch('Ayak izlerini karta yerleştir', []),
    placed: [],
    unplaced,
    skipped,
    board: null,
  });
  const { pcb } = project;
  const bounds = boardBounds(pcb);
  if (!bounds) {
    return nothing();
  }
  const requested = options.ids ? pcb.footprints.filter((instance) => (options.ids as readonly Id[]).includes(instance.id)) : footprintsOffBoard(project, context);
  if (requested.length === 0) {
    return nothing();
  }
  const flat = flattenPcb(project, context.footprints, context.symbols);
  const withCopper = footprintsWithCopper(project, flat, new Set(requested.map((instance) => instance.id)));
  const skipped: Id[] = [];
  const candidates: Candidate[] = [];
  for (const instance of requested) {
    const definition = context.footprints.get(instance.footprintId);
    if (!definition || instance.locked || withCopper.has(instance.id)) {
      skipped.push(instance.id);
      continue;
    }
    candidates.push({
      instance,
      definition,
      reference: project.components.find((component) => component.id === instance.componentId)?.reference ?? instance.id,
      connector: isConnector(definition),
      pads: flat.pads
        .filter((pad) => pad.footprintInstanceId === instance.id && pad.netId !== null && pad.shape)
        .map((pad) => ({ x: pad.pad.x, y: pad.pad.y, netId: pad.netId as Id })),
    });
  }
  if (candidates.length === 0) {
    return nothing(skipped);
  }

  const spacing = Math.max(0.5, options.spacing ?? DEFAULT_SPACING_MM);
  const rectangle = rectangleOf(pcb.board.outline);
  const mayGrow = options.growBoard !== false && rectangle !== null;
  let region: Box = rectangle ?? bounds;

  if (mayGrow) {
    // Room the courtyards need with their spacing, against the room the board has.
    const area = (definition: FootprintDefinition): number =>
      (definition.courtyard.maxX - definition.courtyard.minX + spacing) * (definition.courtyard.maxY - definition.courtyard.minY + spacing);
    const moving = new Set(candidates.map((candidate) => candidate.instance.id));
    let needed = candidates.reduce((sum, candidate) => sum + area(candidate.definition), 0);
    for (const instance of pcb.footprints) {
      const definition = context.footprints.get(instance.footprintId);
      if (definition && !moving.has(instance.id)) {
        needed += area(definition);
      }
    }
    const widest = Math.max(...candidates.map((candidate) => Math.max(candidate.definition.courtyard.maxX - candidate.definition.courtyard.minX, candidate.definition.courtyard.maxY - candidate.definition.courtyard.minY)));
    let width = region.maxX - region.minX;
    let height = region.maxY - region.minY;
    const room = (): number => Math.max(0, width - 2 * EDGE_MARGIN_MM) * Math.max(0, height - 2 * EDGE_MARGIN_MM);
    if (needed > room() * FILL_LIMIT) {
      const scale = Math.sqrt(needed / FILL_LIMIT / Math.max(1, room()));
      width = roundUp(width * scale, BOARD_STEP_MM);
      height = roundUp(height * scale, BOARD_STEP_MM);
    }
    // The largest footprint must fit in either direction it may be turned to.
    width = Math.max(width, roundUp(widest + 2 * EDGE_MARGIN_MM, BOARD_STEP_MM));
    height = Math.max(height, roundUp(widest + 2 * EDGE_MARGIN_MM, BOARD_STEP_MM));
    region = { minX: region.minX, minY: region.minY, maxX: region.minX + Math.min(width, MAX_BOARD_MM), maxY: region.minY + Math.min(height, MAX_BOARD_MM) };
  }

  let layout = layOut(project, context, flat, candidates, region, rectangle ? null : pcb.board.outline, spacing);
  for (let attempt = 0; attempt < 24 && layout.unplaced.length > 0 && mayGrow; attempt += 1) {
    const width = Math.min(MAX_BOARD_MM, roundUp((region.maxX - region.minX) * 1.2, BOARD_STEP_MM));
    const height = Math.min(MAX_BOARD_MM, roundUp((region.maxY - region.minY) * 1.2, BOARD_STEP_MM));
    if (width === region.maxX - region.minX && height === region.maxY - region.minY) {
      break;
    }
    region = { minX: region.minX, minY: region.minY, maxX: region.minX + width, maxY: region.minY + height };
    layout = layOut(project, context, flat, candidates, region, null, spacing);
  }

  if (rectangle && (region.maxX > rectangle.maxX || region.maxY > rectangle.maxY)) {
    // The board grew in both directions at once. It is cut back to what the footprints take -
    // never below the size it had - so that a long row of parts does not leave an empty half.
    let reachX = rectangle.maxX;
    let reachY = rectangle.maxY;
    for (const candidate of candidates) {
      const place = layout.places.get(candidate.instance.id);
      if (place) {
        const box = courtyardBox(candidate.definition, { ...place, side: candidate.instance.side });
        reachX = Math.max(reachX, box.maxX + EDGE_MARGIN_MM);
        reachY = Math.max(reachY, box.maxY + EDGE_MARGIN_MM);
      }
    }
    region = {
      minX: region.minX,
      minY: region.minY,
      maxX: Math.min(region.maxX, region.minX + roundUp(reachX - region.minX, BOARD_STEP_MM)),
      maxY: Math.min(region.maxY, region.minY + roundUp(reachY - region.minY, BOARD_STEP_MM)),
    };
  }

  const commands: EditCommand[] = [];
  let board: AutoPlaceResult['board'] = null;
  if (rectangle && (region.maxX !== rectangle.maxX || region.maxY !== rectangle.maxY) && layout.places.size > 0) {
    board = { width: quantizeMm(region.maxX - region.minX), height: quantizeMm(region.maxY - region.minY) };
    commands.push({ type: 'pcb.board.set', board: { ...pcb.board, outline: rectangleOutline(region.minX, region.minY, board.width, board.height) } });
  }
  const placed: Id[] = [];
  for (const candidate of candidates) {
    const place = layout.places.get(candidate.instance.id);
    if (!place) {
      continue;
    }
    placed.push(candidate.instance.id);
    const changes: Partial<PcbFootprintInstance> = {};
    if (place.x !== candidate.instance.x) {
      changes.x = place.x;
    }
    if (place.y !== candidate.instance.y) {
      changes.y = place.y;
    }
    if (place.rotation !== candidate.instance.rotation) {
      changes.rotation = place.rotation;
    }
    if (Object.keys(changes).length > 0) {
      commands.push({ type: 'pcb.item.update', kind: 'footprint', id: candidate.instance.id, changes });
    }
  }
  return { command: batch('Ayak izlerini karta yerleştir', commands), placed, unplaced: layout.unplaced, skipped, board };
}
