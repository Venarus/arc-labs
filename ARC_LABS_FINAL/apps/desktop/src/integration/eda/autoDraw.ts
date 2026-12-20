/**
 * The automatic drawing of a schematic: where the symbols of a circuit go and how its wires run.
 *
 * A circuit that was built on the bench has no drawing. The one that is made for it should read
 * like a drawing a person would make: the source at the left, the parts in the order the current
 * meets them, connected parts side by side, wires that run straight where they can, cross as
 * little as possible and never run over a symbol.
 *
 * Two steps, both pure functions with deterministic results:
 *
 * 1. `layoutNodes` puts the symbols into columns by their distance from the source (along the
 *    nets, the ground net aside) and, inside a column, at the height of the pin they are fed
 *    from. A symbol whose feeding pin would point away from the source is mirrored.
 * 2. `routeNets` connects the pins of every net on the 2.5 mm grid of the sheet with a shortest
 *    path search that goes around symbols, leaves a pin in the direction it points, may cross
 *    another wire at a right angle but never runs along one, and prefers few bends. Where three
 *    branches of a net meet, a junction is set, so the drawing shows what is connected.
 *
 * Nothing electrical is decided here: the nets are given, the drawing shows them.
 */
import { unitBounds, type PlacedPin, type SymbolUnit, type Vec2 } from '@notreda/pcb-schematic';

export const DRAW_GRID = 2.5;

type PinSide = PlacedPin['side'];

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const snap = (value: number): number => {
  const snapped = Math.round(value / DRAW_GRID) * DRAW_GRID;
  return snapped === 0 ? 0 : snapped;
};

/* ------------------------------------------------------------------------------------------ */
/* Placement                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** One unit of a symbol that has to be placed. */
export interface LayoutNode {
  key: string;
  unit: SymbolUnit;
  /** A source starts the reading order: it stands in the first column. */
  source: boolean;
}

export interface LayoutNet {
  id: string;
  /** A ground net touches almost everything: it does not say what follows what. */
  rail: boolean;
  ends: readonly { node: string; pinId: string }[];
}

export interface NodePlacement {
  x: number;
  y: number;
  mirror: boolean;
}

export interface LayoutResult {
  placements: Map<string, NodePlacement>;
  /** Columns in which two symbols wanted the same place; `flips` of `layoutNodes` turns their order around. */
  ties: string[];
  /** Extent of everything that was placed. */
  bounds: Box | null;
}

/**
 * Free space kept above and below a symbol: room for its texts and for wires between two symbols.
 * Small symbols all take the same height, so that the rows of neighbouring columns line up and
 * a resistor is level with the LED it feeds.
 */
const VERTICAL_PAD = 5;
const ROW_HALF_HEIGHT = 7.5;
/** Width of the channel between two columns, and what every net that passes through it adds. */
const CHANNEL = 15;
const CHANNEL_PER_NET = 2.5;
const CHANNEL_MAX_NETS = 10;
/** Distance between two groups of symbols that are not connected with each other. */
const BLOCK_GAP = 15;
/** How far a symbol is put above or below a pin that points up or down, so the wire needs one bend only. */
const VERTICAL_PIN_OFFSET = 2 * DRAW_GRID;

interface LocalPin {
  x: number;
  y: number;
  side: PinSide;
  /** A supply pin: it does not say in which direction the signals of the symbol run. */
  supply: boolean;
}

function localPin(unit: SymbolUnit, pinId: string, mirror: boolean): LocalPin | null {
  const pin = unit.pins.find((candidate) => candidate.id === pinId);
  if (!pin) return null;
  const supply = pin.electricalType === 'power_in' || pin.electricalType === 'power_out';
  if (!mirror) return { x: pin.x, y: pin.y, side: pin.side, supply };
  return { x: pin.x === 0 ? 0 : -pin.x, y: pin.y, side: pin.side === 'left' ? 'right' : pin.side === 'right' ? 'left' : pin.side, supply };
}

function extentOf(unit: SymbolUnit, mirror: boolean): Box {
  const full = unitBounds(unit).full;
  const minY = Math.min(full.minY, -ROW_HALF_HEIGHT);
  const maxY = Math.max(full.maxY, ROW_HALF_HEIGHT);
  return mirror ? { minX: -full.maxX, maxX: -full.minX, minY, maxY } : { minX: full.minX, maxX: full.maxX, minY, maxY };
}

/**
 * Places the nodes. `origin` is the upper left corner of the area they may use; `flips` names the
 * columns (see `LayoutResult.ties`) whose symbols with equal wishes are placed in reverse order.
 */
export function layoutNodes(nodes: readonly LayoutNode[], nets: readonly LayoutNet[], origin: Vec2, flips: ReadonlySet<string> = new Set()): LayoutResult {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const order = new Map(nodes.map((node, index) => [node.key, index]));
  const netsOfNode = new Map<string, LayoutNet[]>();
  const neighbours = new Map<string, Set<string>>();
  for (const net of nets) {
    const members = [...new Set(net.ends.map((end) => end.node))].filter((key) => byKey.has(key));
    for (const key of members) {
      const list = netsOfNode.get(key);
      if (list) list.push(net);
      else netsOfNode.set(key, [net]);
    }
    if (net.rail) continue;
    for (const a of members) {
      for (const b of members) {
        if (a === b) continue;
        let set = neighbours.get(a);
        if (!set) neighbours.set(a, (set = new Set()));
        set.add(b);
      }
    }
  }
  const byOrder = (a: string, b: string): number => (order.get(a) ?? 0) - (order.get(b) ?? 0);

  // Groups of nodes that are connected with each other (the ground net aside), sources first.
  const seen = new Set<string>();
  const blocks: string[][] = [];
  const starts = [...nodes].sort((a, b) => Number(b.source) - Number(a.source) || byOrder(a.key, b.key));
  for (const start of starts) {
    if (seen.has(start.key)) continue;
    const block: string[] = [];
    const queue = [start.key];
    seen.add(start.key);
    while (queue.length > 0) {
      const current = queue.shift() as string;
      block.push(current);
      for (const next of [...(neighbours.get(current) ?? [])].sort(byOrder)) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    blocks.push(block);
  }

  const placements = new Map<string, NodePlacement>();
  const ties: string[] = [];
  const blockBoxes: { keys: string[]; box: Box }[] = [];

  blocks.forEach((block, blockIndex) => {
    const members = new Set(block);
    const unitOf = (key: string): SymbolUnit => (byKey.get(key) as LayoutNode).unit;

    // Columns: one step away from the symbol a part is reached from, on the side the pin points to.
    const column = new Map<string, number>();
    const level = new Map<string, number>();
    const mirrored = new Map<string, boolean>();
    const sources = block.filter((key) => byKey.get(key)?.source);
    const roots = sources.length > 0 ? sources : [block[0] as string];
    for (const key of roots) {
      // A symbol that feeds the others turns the pins it drives them from to the right; where its
      // supply pins are does not count (a board has them opposite its outputs).
      let left = 0;
      let right = 0;
      for (const net of netsOfNode.get(key) ?? []) {
        if (net.rail || !net.ends.some((end) => end.node !== key && members.has(end.node))) continue;
        for (const end of net.ends) {
          if (end.node !== key) continue;
          const pin = localPin(unitOf(key), end.pinId, false);
          if (!pin || pin.supply) continue;
          if (pin.side === 'left') left += 1;
          else if (pin.side === 'right') right += 1;
        }
      }
      column.set(key, 0);
      level.set(key, 0);
      mirrored.set(key, left > right);
    }
    const queue = [...roots];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      const found: { key: string; direction: number; pinId: string }[] = [];
      for (const net of netsOfNode.get(current) ?? []) {
        if (net.rail) continue;
        const own = net.ends.filter((end) => end.node === current).flatMap((end) => localPin(unitOf(current), end.pinId, mirrored.get(current) ?? false) ?? []);
        if (own.length === 0) continue;
        // What hangs on a pin that points to the left goes to the left of the symbol.
        const direction = own.every((pin) => pin.side === 'left') ? -1 : 1;
        for (const end of net.ends) {
          if (end.node !== current && members.has(end.node)) found.push({ key: end.node, direction, pinId: end.pinId });
        }
      }
      for (const next of found.sort((a, b) => byOrder(a.key, b.key))) {
        if (column.has(next.key)) continue;
        column.set(next.key, (column.get(current) as number) + next.direction);
        level.set(next.key, (level.get(current) as number) + 1);
        // The pin it was reached through faces the symbol it was reached from.
        const side = localPin(unitOf(next.key), next.pinId, false)?.side;
        mirrored.set(next.key, next.direction === 1 ? side === 'right' : side === 'left');
        queue.push(next.key);
      }
    }

    // Where the columns stand: as wide as their widest symbol, with a channel for the wires between them.
    const columnIndices = [...new Set(block.map((key) => column.get(key) ?? 0))].sort((a, b) => a - b);
    const halfWidth = new Map<number, number>();
    for (const key of block) {
      const index = column.get(key) ?? 0;
      const extent = extentOf(unitOf(key), mirrored.get(key) ?? false);
      halfWidth.set(index, Math.max(halfWidth.get(index) ?? 0, -extent.minX, extent.maxX));
    }
    const columnX = new Map<number, number>();
    let previousRight: number | null = null;
    for (const index of columnIndices) {
      const half = halfWidth.get(index) as number;
      let passing = 0;
      for (const net of nets) {
        if (net.rail) continue;
        const indices = net.ends.filter((end) => members.has(end.node)).map((end) => column.get(end.node) ?? 0);
        if (indices.some((value) => value < index) && indices.some((value) => value >= index)) passing += 1;
      }
      const x: number = previousRight === null ? snap(half) : snap(previousRight + CHANNEL + CHANNEL_PER_NET * Math.min(passing, CHANNEL_MAX_NETS) + half);
      columnX.set(index, x);
      previousRight = x + half;
    }

    // Heights, in the order the parts were reached: level with the pin that feeds them.
    const local = new Map<string, NodePlacement>();
    const taken = new Map<number, { top: number; bottom: number }[]>();
    const lowest = new Map<number, number>();
    const levels = Math.max(0, ...block.map((key) => level.get(key) ?? 0));
    for (let depth = 0; depth <= levels; depth += 1) {
      const groups = new Map<number, string[]>();
      for (const key of block) {
        if ((level.get(key) ?? 0) !== depth) continue;
        const index = column.get(key) ?? 0;
        const list = groups.get(index);
        if (list) list.push(key);
        else groups.set(index, [key]);
      }
      for (const index of [...groups.keys()].sort((a, b) => a - b)) {
        const x = columnX.get(index) as number;
        const wishes = (groups.get(index) as string[]).map((key) => {
          const mirror = mirrored.get(key) ?? false;
          const facing: number[] = [];
          const any: number[] = [];
          // A part that hangs on a pin pointing up or down must stay on that side of the pin.
          let anchored = false;
          for (const net of netsOfNode.get(key) ?? []) {
            if (net.rail) continue;
            for (const other of net.ends) {
              const placed = local.get(other.node);
              if (other.node === key || !placed) continue;
              const feeding = localPin(unitOf(other.node), other.pinId, placed.mirror);
              if (!feeding) continue;
              const offset = feeding.side === 'up' ? -VERTICAL_PIN_OFFSET : feeding.side === 'down' ? VERTICAL_PIN_OFFSET : 0;
              if (offset !== 0) anchored = true;
              for (const end of net.ends) {
                if (end.node !== key) continue;
                const pin = localPin(unitOf(key), end.pinId, mirror);
                if (!pin) continue;
                const y = placed.y + feeding.y + offset - pin.y;
                any.push(y);
                if ((placed.x < x && pin.side === 'left') || (placed.x > x && pin.side === 'right')) facing.push(y);
              }
            }
          }
          const wanted = facing.length > 0 ? facing : any;
          return { key, mirror, anchored, y: wanted.length > 0 ? snap(wanted.reduce((sum, value) => sum + value, 0) / wanted.length) : null };
        });

        const tieKey = `${blockIndex}:${depth}:${index}`;
        if (wishes.some((wish, position) => wish.y !== null && wishes.findIndex((other) => other.y === wish.y) !== position)) ties.push(tieKey);
        const flipped = flips.has(tieKey);
        wishes.sort((a, b) => {
          if (a.y === null || b.y === null) return a.y === b.y ? byOrder(a.key, b.key) : a.y === null ? 1 : -1;
          return a.y - b.y || (flipped ? byOrder(b.key, a.key) : byOrder(a.key, b.key));
        });

        const intervals = taken.get(index) ?? [];
        taken.set(index, intervals);
        const extents = wishes.map((wish) => extentOf(unitOf(wish.key), wish.mirror));
        const free = (y: number, extent: Box): boolean => intervals.every((interval) => y + extent.maxY + VERTICAL_PAD <= interval.top || y + extent.minY - VERTICAL_PAD >= interval.bottom);

        // Below each other in the order of the pins that feed them: their wires fan out without crossing.
        const stacked: number[] = [];
        let bottom = lowest.get(index) ?? 0;
        let stackBottom: number | null = null;
        wishes.forEach((wish, position) => {
          const extent = extents[position] as Box;
          const under: number = snap((stackBottom ?? bottom) - extent.minY + VERTICAL_PAD);
          const y: number = wish.y === null ? under : stackBottom === null ? wish.y : Math.max(wish.y, under);
          stacked.push(y);
          stackBottom = y + extent.maxY + VERTICAL_PAD;
        });
        // The stack as a whole moves up until its middle part is level with the pin it hangs on:
        // one straight wire in the middle, the others fan out above and below it.
        const wished = wishes.flatMap((wish, position) => (wish.y === null ? [] : [wish.y - (stacked[position] as number)]));
        const centring = wishes.some((wish) => wish.anchored) || wished.length === 0 ? 0 : snap(wished[Math.floor((wished.length - 1) / 2)] as number);
        let positions = stacked.map((y) => snap(y + centring));
        if (!positions.every((y, position) => free(y, extents[position] as Box))) positions = stacked;

        wishes.forEach((wish, position) => {
          const extent = extents[position] as Box;
          let y = positions[position] as number;
          if (!free(y, extent)) {
            // Taken by a part that was placed before: the nearest free place, below first.
            for (let step = 1; step < 4000; step += 1) {
              if (free(y + step * DRAW_GRID, extent)) {
                y += step * DRAW_GRID;
                break;
              }
              if (free(y - step * DRAW_GRID, extent)) {
                y -= step * DRAW_GRID;
                break;
              }
            }
          }
          y = snap(y);
          const reach: number = y + extent.maxY + VERTICAL_PAD;
          intervals.push({ top: y + extent.minY - VERTICAL_PAD, bottom: reach });
          bottom = Math.max(bottom, reach);
          local.set(wish.key, { x, y, mirror: wish.mirror });
        });
        lowest.set(index, bottom);
      }
    }

    const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const [key, placement] of local) {
      const extent = extentOf(unitOf(key), placement.mirror);
      box.minX = Math.min(box.minX, placement.x + extent.minX);
      box.maxX = Math.max(box.maxX, placement.x + extent.maxX);
      box.minY = Math.min(box.minY, placement.y + extent.minY - VERTICAL_PAD);
      box.maxY = Math.max(box.maxY, placement.y + extent.maxY + VERTICAL_PAD);
      placements.set(key, placement);
    }
    blockBoxes.push({ keys: [...local.keys()], box });
  });

  // The groups below each other; single symbols that are connected to nothing side by side in rows.
  let cursorY = origin.y;
  let rowX = origin.x;
  let rowBottom = cursorY;
  const bounds: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const LOOSE_ROW_WIDTH = 240;
  for (const { keys, box } of blockBoxes) {
    const single = keys.length === 1;
    const width = box.maxX - box.minX;
    if (single) {
      if (rowX > origin.x && rowX + width > origin.x + LOOSE_ROW_WIDTH) {
        rowX = origin.x;
        cursorY = rowBottom + BLOCK_GAP;
      }
    } else {
      // A connected group starts a row of its own.
      if (rowX > origin.x) cursorY = rowBottom + BLOCK_GAP;
      rowX = origin.x;
    }
    const dx = snap(rowX - box.minX);
    const dy = snap(cursorY - box.minY);
    for (const key of keys) {
      const placement = placements.get(key) as NodePlacement;
      placements.set(key, { x: snap(placement.x + dx), y: snap(placement.y + dy), mirror: placement.mirror });
    }
    bounds.minX = Math.min(bounds.minX, box.minX + dx);
    bounds.maxX = Math.max(bounds.maxX, box.maxX + dx);
    bounds.minY = Math.min(bounds.minY, box.minY + dy);
    bounds.maxY = Math.max(bounds.maxY, box.maxY + dy);
    rowBottom = Math.max(rowBottom, box.maxY + dy);
    if (single) {
      rowX = box.maxX + dx + BLOCK_GAP;
    } else {
      cursorY = rowBottom + BLOCK_GAP;
      rowX = origin.x;
    }
  }
  return { placements, ties, bounds: Number.isFinite(bounds.minX) ? bounds : null };
}

/* ------------------------------------------------------------------------------------------ */
/* Routing                                                                                      */
/* ------------------------------------------------------------------------------------------ */

export interface RouterPin {
  componentId: string;
  pinId: string;
  x: number;
  y: number;
  side: PinSide;
}

export interface RouterNet {
  id: string;
  /** Groups of pins the drawing joins already; the router joins the groups with each other. */
  clusters: readonly (readonly RouterPin[])[];
}

export interface RouterInput {
  /** Size of the sheet, millimetres. */
  width: number;
  height: number;
  /** Bodies of the placed symbols: no wire runs over them. */
  bodies: readonly Box[];
  /** Where the texts of the symbols are: a wire avoids them when it can. */
  texts: readonly Box[];
  /** Every placed pin of the sheet, connected or not. */
  pins: readonly RouterPin[];
  /** Wires that are drawn already, as polylines, with the net they belong to when it is one of `nets`. */
  wires: readonly { points: readonly Vec2[]; net: string | null }[];
  /** The nets to complete, in the order they are routed. */
  nets: readonly RouterNet[];
}

export type RouteEnd = { kind: 'pin'; componentId: string; pinId: string } | { kind: 'junction'; x: number; y: number };

export interface RoutedWire {
  start: RouteEnd;
  end: RouteEnd;
  points: Vec2[];
}

export interface RoutedNet {
  id: string;
  wires: RoutedWire[];
  junctions: Vec2[];
  /** Pairs of pins for which no path was found; the caller draws them another way. */
  unrouted: [RouterPin, RouterPin][];
}

export interface RouterOutput {
  nets: RoutedNet[];
  /** Length, bends and crossings of everything that was routed: lower is the tidier drawing. */
  cost: number;
}

const BEND_COST = 3;
const CROSSING_COST = 8;
const NEAR_BODY_COST = 2;
const TEXT_COST = 4;
const UNROUTED_COST = 400;
/** Distance kept between a wire and the body of a symbol, millimetres. */
const BODY_CLEARANCE = 1.25;
/** Marks edges of wires that were drawn before and stubs of pins that belong to no routed net. */
const FOREIGN = 1;
/** The search of a branch is aimed at this many waiting pins at most: those nearest to the connected part of the net. */
const AIMED_SEARCH_TARGETS = 8;
/**
 * Points the searches of one call may visit in total. A circuit of many hundred parts would
 * otherwise take seconds; what is left when the budget is used up is handed back unrouted and
 * drawn the simple way.
 */
const SEARCH_BUDGET = 1_500_000;

const SIDE_STEP: Readonly<Record<PinSide, readonly [number, number]>> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** A binary heap of (cost, value) pairs; equal costs leave in the order they entered. */
class Heap {
  private readonly costs: number[] = [];
  private readonly values: number[] = [];
  private readonly ticks: number[] = [];
  private tick = 0;

  get size(): number {
    return this.costs.length;
  }

  private before(a: number, b: number): boolean {
    return (this.costs[a] as number) < (this.costs[b] as number) || ((this.costs[a] as number) === (this.costs[b] as number) && (this.ticks[a] as number) < (this.ticks[b] as number));
  }

  private swap(a: number, b: number): void {
    [this.costs[a], this.costs[b]] = [this.costs[b] as number, this.costs[a] as number];
    [this.values[a], this.values[b]] = [this.values[b] as number, this.values[a] as number];
    [this.ticks[a], this.ticks[b]] = [this.ticks[b] as number, this.ticks[a] as number];
  }

  push(cost: number, value: number): void {
    this.costs.push(cost);
    this.values.push(value);
    this.ticks.push((this.tick += 1));
    let index = this.costs.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.before(index, parent)) break;
      this.swap(index, parent);
      index = parent;
    }
  }

  pop(): number {
    const top = this.values[0] as number;
    const last = this.costs.length - 1;
    this.swap(0, last);
    this.costs.pop();
    this.values.pop();
    this.ticks.pop();
    let index = 0;
    for (;;) {
      const left = index * 2 + 1;
      const right = left + 1;
      let best = index;
      if (left < this.costs.length && this.before(left, best)) best = left;
      if (right < this.costs.length && this.before(right, best)) best = right;
      if (best === index) break;
      this.swap(index, best);
      index = best;
    }
    return top;
  }
}

/** Connects the clusters of every net with wires on the grid of the sheet. */
export function routeNets(input: RouterInput): RouterOutput {
  const columns = Math.max(4, Math.ceil(input.width / DRAW_GRID) + 1);
  const rows = Math.max(4, Math.ceil(input.height / DRAW_GRID) + 1);
  const size = columns * rows;
  const cell = (value: number): number => Math.round(value / DRAW_GRID);
  const at = (gx: number, gy: number): number => gy * columns + gx;
  const inside = (gx: number, gy: number): boolean => gx >= 1 && gy >= 1 && gx < columns - 1 && gy < rows - 1;

  const blocked = new Uint8Array(size);
  const soft = new Float32Array(size);
  /** Net of the edge from a point to its right neighbour, and to the neighbour below; 0 is free. */
  const horizontal = new Int32Array(size);
  const vertical = new Int32Array(size);

  const mark = (box: Box, margin: number, visit: (index: number) => void): void => {
    const fromX = Math.max(0, Math.ceil((box.minX - margin - 1e-6) / DRAW_GRID));
    const toX = Math.min(columns - 1, Math.floor((box.maxX + margin + 1e-6) / DRAW_GRID));
    const fromY = Math.max(0, Math.ceil((box.minY - margin - 1e-6) / DRAW_GRID));
    const toY = Math.min(rows - 1, Math.floor((box.maxY + margin + 1e-6) / DRAW_GRID));
    for (let gy = fromY; gy <= toY; gy += 1) for (let gx = fromX; gx <= toX; gx += 1) visit(at(gx, gy));
  };
  for (const body of input.bodies) {
    mark(body, BODY_CLEARANCE + DRAW_GRID, (index) => {
      soft[index] = Math.max(soft[index] as number, NEAR_BODY_COST);
    });
  }
  for (const text of input.texts) {
    mark(text, 0, (index) => {
      soft[index] = Math.max(soft[index] as number, TEXT_COST);
    });
  }
  for (const body of input.bodies) {
    mark(body, BODY_CLEARANCE, (index) => {
      blocked[index] = 1;
    });
  }

  const setEdge = (a: number, b: number, net: number): void => {
    const low = Math.min(a, b);
    if (Math.abs(a - b) === 1) horizontal[low] = net;
    else vertical[low] = net;
  };
  const edgeOf = (a: number, b: number): number => (Math.abs(a - b) === 1 ? (horizontal[Math.min(a, b)] as number) : (vertical[Math.min(a, b)] as number));

  // Wires that are drawn already: a new wire may cross those of other nets, never run along one.
  const netIndex = new Map(input.nets.map((net, index) => [net.id, index + 2]));
  /** Points on wires a net had before this run: a new branch that starts in front of such a pin gets a junction there. */
  const drawnBefore = new Map<number, Set<number>>();
  for (const drawnWire of input.wires) {
    const polyline = drawnWire.points;
    const owner = (drawnWire.net === null ? undefined : netIndex.get(drawnWire.net)) ?? FOREIGN;
    let touched = drawnBefore.get(owner);
    if (!touched) drawnBefore.set(owner, (touched = new Set()));
    for (let index = 0; index + 1 < polyline.length; index += 1) {
      const from = polyline[index] as Vec2;
      const to = polyline[index + 1] as Vec2;
      const ax = cell(from.x);
      const ay = cell(from.y);
      const bx = cell(to.x);
      const by = cell(to.y);
      if (ax !== bx && ay !== by) {
        // A slanted piece (a symbol was moved after the wire was drawn): its ends stay clear.
        for (const [gx, gy] of [[ax, ay], [bx, by]] as const) if (gx >= 0 && gy >= 0 && gx < columns && gy < rows) blocked[at(gx, gy)] = 1;
        continue;
      }
      const stepX = Math.sign(bx - ax);
      const stepY = Math.sign(by - ay);
      let gx = ax;
      let gy = ay;
      while (gx !== bx || gy !== by) {
        const nx = gx + stepX;
        const ny = gy + stepY;
        if (gx >= 0 && gy >= 0 && nx >= 0 && ny >= 0 && gx < columns && nx < columns && gy < rows && ny < rows) {
          // Two drawn wires of different nets on one edge: neither may be joined there.
          const taken = edgeOf(at(gx, gy), at(nx, ny));
          setEdge(at(gx, gy), at(nx, ny), taken === 0 || taken === owner ? owner : FOREIGN);
          touched.add(at(gx, gy));
          touched.add(at(nx, ny));
        }
        gx = nx;
        gy = ny;
      }
    }
  }

  // Pins: a wire reaches a pin through the point in front of it, in the direction the pin points.
  interface Stub {
    pin: RouterPin;
    point: number;
    port: number;
    net: number;
    cluster: number;
  }
  const netOfPin = new Map<string, { net: number; cluster: number }>();
  input.nets.forEach((net, netIndex) => {
    net.clusters.forEach((cluster, clusterIndex) => {
      for (const pin of cluster) netOfPin.set(`${pin.componentId}\u0000${pin.pinId}`, { net: netIndex + 2, cluster: clusterIndex });
    });
  });
  const stubsOfNet = new Map<number, Stub[]>();
  const stubsAtPort = new Map<number, Stub[]>();
  const pinAtPoint = new Map<number, RouterPin>();
  for (const pin of input.pins) {
    const gx = cell(pin.x);
    const gy = cell(pin.y);
    if (gx < 0 || gy < 0 || gx >= columns || gy >= rows) continue;
    const point = at(gx, gy);
    blocked[point] = 1;
    pinAtPoint.set(point, pin);
    const [dx, dy] = SIDE_STEP[pin.side];
    const px = gx + dx;
    const py = gy + dy;
    if (px < 0 || py < 0 || px >= columns || py >= rows) continue;
    const port = at(px, py);
    const owner = netOfPin.get(`${pin.componentId}\u0000${pin.pinId}`);
    const stub: Stub = { pin, point, port, net: owner?.net ?? FOREIGN, cluster: owner?.cluster ?? -1 };
    // The piece of wire in front of a pin belongs to that pin: nothing else passes through it.
    const taken = edgeOf(point, port);
    setEdge(point, port, taken === 0 || taken === stub.net ? stub.net : FOREIGN);
    if (owner) {
      const list = stubsOfNet.get(owner.net);
      if (list) list.push(stub);
      else stubsOfNet.set(owner.net, [stub]);
      const sharing = stubsAtPort.get(port);
      if (sharing) sharing.push(stub);
      else stubsAtPort.set(port, [stub]);
    }
  }
  // The point in front of a pin is open even when it lies in the clearance of its own symbol.
  for (const stubs of stubsOfNet.values()) for (const stub of stubs) if (!pinAtPoint.has(stub.port)) blocked[stub.port] = 0;

  /** The nets at a point other than `net`: 0 none, -1 something a wire must not touch, otherwise 1 (crossed along X) or 2 (crossed along Y). */
  const foreignAt = (point: number, net: number): number => {
    const left = point % columns > 0 ? (horizontal[point - 1] as number) : 0;
    const right = horizontal[point] as number;
    const up = point >= columns ? (vertical[point - columns] as number) : 0;
    const down = vertical[point] as number;
    const other = (value: number): boolean => value !== 0 && value !== net;
    const count = Number(other(left)) + Number(other(right)) + Number(other(up)) + Number(other(down));
    if (count === 0) return 0;
    if (count === 2 && other(left) && left === right) return 1;
    if (count === 2 && other(up) && up === down) return 2;
    return -1;
  };
  const ownAt = (point: number, net: number): boolean =>
    (point % columns > 0 && horizontal[point - 1] === net) || horizontal[point] === net || (point >= columns && vertical[point - columns] === net) || vertical[point] === net;

  const cost = new Float64Array(size * 3);
  const parent = new Int32Array(size * 3);
  const stamp = new Int32Array(size * 3);
  const closedAt = new Int32Array(size * 3);
  let generation = 0;
  let totalCost = 0;
  let expansions = 0;
  const STEPS: readonly (readonly [number, number, number])[] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 1],
    [0, -1, 1],
  ];

  const output: RoutedNet[] = [];
  input.nets.forEach((net, netIndex) => {
    const id = netIndex + 2;
    const result: RoutedNet = { id: net.id, wires: [], junctions: [], unrouted: [] };
    output.push(result);
    const stubs = stubsOfNet.get(id) ?? [];
    if (net.clusters.length < 2) return;

    /** Edges this net got in this run, as "low|high" point pairs, and the points they touch. */
    const added = new Set<string>();
    const wired = new Set<number>();
    const addEdge = (a: number, b: number): void => {
      added.add(`${Math.min(a, b)}|${Math.max(a, b)}`);
      wired.add(a);
      wired.add(b);
      setEdge(a, b, id);
    };
    /** Points in front of pins that had a wire before: the branch that joins there is marked with a junction. */
    const before = drawnBefore.get(id) ?? new Set<number>();
    const marked = new Set<number>();
    /** Points a new branch may start from. */
    const tree = new Set<number>();
    const joined = new Set<number>();
    const join = (cluster: number): void => {
      joined.add(cluster);
      for (const stub of stubs) if (stub.cluster === cluster) tree.add(stub.port);
    };
    join(0);

    while (joined.size < net.clusters.length) {
      const targets = stubs.filter((stub) => !joined.has(stub.cluster) && !tree.has(stub.port) && foreignAt(stub.port, id) === 0);
      const sources = [...tree].filter((point) => foreignAt(point, id) === 0);
      let reached = -1;
      if (targets.length > 0 && sources.length > 0 && expansions < SEARCH_BUDGET) {
        generation += 1;
        const heap = new Heap();
        // The search is aimed at the waiting pins. A rail has hundreds of them: it is aimed at the
        // few that lie nearest to what is connected already, and ends at whichever pin it meets first.
        let targetPoints = targets.map((stub) => [stub.port % columns, Math.floor(stub.port / columns)] as const);
        if (targetPoints.length > AIMED_SEARCH_TARGETS) {
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          for (const point of sources) {
            const gx = point % columns;
            const gy = Math.floor(point / columns);
            minX = Math.min(minX, gx);
            maxX = Math.max(maxX, gx);
            minY = Math.min(minY, gy);
            maxY = Math.max(maxY, gy);
          }
          const away = ([tx, ty]: readonly [number, number]): number => Math.max(0, minX - tx, tx - maxX) + Math.max(0, minY - ty, ty - maxY);
          targetPoints = targetPoints
            .map((point, position) => ({ point, position, distance: away(point) }))
            .sort((a, b) => a.distance - b.distance || a.position - b.position)
            .slice(0, AIMED_SEARCH_TARGETS)
            .map((entry) => entry.point);
        }
        const estimate = (point: number): number => {
          const gx = point % columns;
          const gy = Math.floor(point / columns);
          let best = Infinity;
          for (const [tx, ty] of targetPoints) best = Math.min(best, Math.abs(tx - gx) + Math.abs(ty - gy));
          return best;
        };
        // A wire that turns right in front of a pin has a bend there: the pin gives the first direction.
        const targetAxis = new Map(targets.map((stub) => [stub.port, stub.pin.side === 'left' || stub.pin.side === 'right' ? 0 : 1]));
        const isTarget = new Set(targetAxis.keys());
        for (const point of sources.sort((a, b) => a - b)) {
          const bare = wired.has(point) ? undefined : (stubsAtPort.get(point) ?? []).find((stub) => stub.net === id && joined.has(stub.cluster));
          const state = point * 3 + (bare ? (bare.pin.side === 'left' || bare.pin.side === 'right' ? 0 : 1) : 2);
          cost[state] = 0;
          parent[state] = -1;
          stamp[state] = generation;
          heap.push(estimate(point), state);
        }
        const isSource = new Set(sources);
        while (heap.size > 0) {
          const state = heap.pop();
          if (closedAt[state] === generation) continue;
          closedAt[state] = generation;
          expansions += 1;
          const point = Math.floor(state / 3);
          const direction = state % 3;
          if (isTarget.has(point)) {
            reached = state;
            break;
          }
          const gx = point % columns;
          const gy = Math.floor(point / columns);
          const crossing = isSource.has(point) ? 0 : foreignAt(point, id);
          for (const [dx, dy, axis] of STEPS) {
            // Through another wire a wire goes straight on.
            if (crossing > 0 && axis !== direction) continue;
            const nx = gx + dx;
            const ny = gy + dy;
            if (!inside(nx, ny)) continue;
            const next = at(nx, ny);
            if (blocked[next] || edgeOf(point, next) !== 0) continue;
            const foreign = foreignAt(next, id);
            if (foreign < 0) continue;
            // Another wire is crossed at a right angle only.
            if ((foreign === 1 && axis !== 1) || (foreign === 2 && axis !== 0)) continue;
            if (ownAt(next, id)) {
              // A point of this net: the end of the search when it is a pin that waits, otherwise no way through.
              if (!isTarget.has(next) || foreign !== 0) continue;
            }
            const turns = (direction !== 2 && axis !== direction ? 1 : 0) + (isTarget.has(next) && targetAxis.get(next) !== axis ? 1 : 0);
            const step = 1 + (soft[next] as number) + turns * BEND_COST + (foreign > 0 ? CROSSING_COST : 0);
            const nextState = next * 3 + axis;
            const total = (cost[state] as number) + step;
            if (stamp[nextState] === generation && total >= (cost[nextState] as number)) continue;
            cost[nextState] = total;
            parent[nextState] = state;
            stamp[nextState] = generation;
            heap.push(total + estimate(next), nextState);
          }
        }
      }

      if (reached < 0) {
        // No way on the grid: the nearest pins of the two sides are handed back.
        const waiting = net.clusters.findIndex((_, index) => !joined.has(index));
        const from = net.clusters.flatMap((cluster, index) => (joined.has(index) ? [...cluster] : []));
        const to = net.clusters[waiting] ?? [];
        let best: [RouterPin, RouterPin] | null = null;
        let distance = Infinity;
        for (const a of from) {
          for (const b of to) {
            const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
            if (d < distance - 1e-9) {
              distance = d;
              best = [a, b];
            }
          }
        }
        if (best) result.unrouted.push(best);
        totalCost += UNROUTED_COST;
        join(waiting);
        continue;
      }

      totalCost += cost[reached] as number;
      const path: number[] = [];
      for (let state = reached; state >= 0; state = parent[state] as number) path.push(Math.floor(state / 3));
      path.reverse();
      const start = path[0] as number;
      const end = path[path.length - 1] as number;
      // A branch that starts in front of a pin begins at that pin.
      if (!wired.has(start)) {
        for (const stub of stubsAtPort.get(start) ?? []) if (stub.net === id && joined.has(stub.cluster)) addEdge(stub.point, stub.port);
        if (before.has(start)) marked.add(start);
      }
      for (let index = 0; index + 1 < path.length; index += 1) addEdge(path[index] as number, path[index + 1] as number);
      for (const point of path) tree.add(point);
      if (before.has(end)) marked.add(end);
      for (const stub of stubsAtPort.get(end) ?? []) {
        if (stub.net !== id) continue;
        addEdge(stub.point, stub.port);
        if (!joined.has(stub.cluster)) join(stub.cluster);
      }
    }

    // The edges of the net as wires between pins and junctions.
    const links = new Map<number, number[]>();
    for (const edge of [...added].sort()) {
      const [a, b] = edge.split('|').map(Number) as [number, number];
      for (const [from, to] of [[a, b], [b, a]] as const) {
        const list = links.get(from);
        if (list) list.push(to);
        else links.set(from, [to]);
      }
    }
    const isNode = (point: number): boolean => pinAtPoint.has(point) || marked.has(point) || (links.get(point)?.length ?? 0) >= 3;
    const position = (point: number): Vec2 => ({ x: (point % columns) * DRAW_GRID, y: Math.floor(point / columns) * DRAW_GRID });
    const endOf = (point: number): RouteEnd => {
      const pin = pinAtPoint.get(point);
      if (pin) return { kind: 'pin', componentId: pin.componentId, pinId: pin.pinId };
      return { kind: 'junction', ...position(point) };
    };
    const walked = new Set<string>();
    for (const node of [...links.keys()].filter(isNode).sort((a, b) => a - b)) {
      if (!pinAtPoint.has(node)) result.junctions.push(position(node));
      for (const first of [...(links.get(node) ?? [])].sort((a, b) => a - b)) {
        const firstKey = `${Math.min(node, first)}|${Math.max(node, first)}`;
        if (walked.has(firstKey)) continue;
        walked.add(firstKey);
        const points: Vec2[] = [];
        let previous = node;
        let current = first;
        while (!isNode(current)) {
          const onward = (links.get(current) ?? []).find((candidate) => candidate !== previous);
          if (onward === undefined) break;
          walked.add(`${Math.min(current, onward)}|${Math.max(current, onward)}`);
          // A bend: the wire leaves the point along the other axis.
          if (Math.abs(current - previous) !== Math.abs(onward - current)) points.push(position(current));
          previous = current;
          current = onward;
        }
        result.wires.push({ start: endOf(node), end: endOf(current), points });
      }
    }
  });
  return { nets: output, cost: totalCost };
}
