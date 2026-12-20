/**
 * Grid-based automatic router (A* maze routing, see ROUTING_ALGORITHMS.md).
 *
 * Guarantees:
 *  - obstacles are grown conservatively, so a path on the grid cannot violate
 *    the clearance rule between grid nodes either;
 *  - every routed connection is re-checked with the exact clearance functions
 *    used by DRC before it is reported as routed;
 *  - connections that cannot be routed are returned with a reason – the result
 *    states "partial" instead of pretending success.
 * It makes no promise of completeness or optimality on dense boards.
 */
import { pointInPolygon, shapeClosest, shapeContainsPoint, type RShape } from '../geometry/shapes';
import { COPPER_ORDER, copperLayerBit } from '../layers/layers';
import type { FootprintLibrary } from '../footprints/registry';
import { analyzeCopper, type RatsnestLine } from '../pcb/connectivity';
import { flattenPcb, type FlatItem, type FlatPad, type FlatPcb } from '../pcb/flatten';
import { checkTrack, checkVia, trackShape, viaRuleProblems, type NewTrack, type NewVia } from '../routing/clearance';
import { CancelledError, NULL_TASK_CONTEXT, type TaskContext } from '../shared/errors';
import { LIMITS } from '../shared/limits';
import { mmToNm, nmToMm } from '../shared/units';
import type { CopperLayerId, Id, Project } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';

export interface AutorouteOptions {
  /** Restrict routing to these nets (default: every unrouted connection). */
  netIds?: readonly Id[];
  /** Routing grid pitch in millimetres (default 0.254). */
  gridMm?: number;
  trackWidth?: number;
  viaDiameter?: number;
  viaDrill?: number;
  allowVias?: boolean;
  /** Layers the router may use (default: all copper layers of the stackup). */
  layers?: readonly CopperLayerId[];
  /** Cost of a via in grid steps (default 20). */
  viaCost?: number;
  /** Node expansions allowed for one connection (default: twice the nodes of the grid on all layers, at least 600 000). */
  maxExpansionsPerConnection?: number;
  /** Number of ordering attempts, 1..3 (default 2). */
  passes?: number;
}

export type RouteFailureReason =
  | 'no_path'
  | 'start_blocked'
  | 'target_blocked'
  | 'expansion_limit'
  | 'validation_failed'
  | 'cancelled'
  | 'no_routing_layer';

export interface RoutedConnection {
  netId: Id;
  fromPadId: string;
  toPadId: string;
  tracks: NewTrack[];
  vias: NewVia[];
  lengthMm: number;
  cost: number;
}

export interface FailedConnection {
  netId: Id;
  fromPadId: string;
  toPadId: string;
  reason: RouteFailureReason;
}

export interface AutorouteResult {
  status: 'complete' | 'partial' | 'failed' | 'cancelled' | 'nothing_to_route';
  routed: RoutedConnection[];
  failed: FailedConnection[];
  tracks: NewTrack[];
  vias: NewVia[];
  stats: {
    connections: number;
    routedCount: number;
    failedCount: number;
    totalLengthMm: number;
    viaCount: number;
    expansions: number;
    elapsedMs: number;
    gridMm: number;
    cells: number;
    passes: number;
  };
}

const SQRT2 = Math.SQRT2;
/** A way to a node replaces the known one when it is shorter by more than this (in grid steps). */
const IMPROVEMENT = 1e-6;
/**
 * A queued entry is out of date when its key exceeds the present key of its node by more than
 * this: a shorter way was found after it was queued.
 */
const STALE_KEY_TOLERANCE = IMPROVEMENT / 2;
/**
 * Among ways of the same cost the one on the routing layer of the lower rank is taken (see
 * `layerRanks`). The preference is far below the smallest difference between two real costs.
 */
const LAYER_PREFERENCE = 1e-7;
const DIRS: Array<[number, number, number]> = [
  [1, 0, 1],
  [1, 1, SQRT2],
  [0, 1, 1],
  [-1, 1, SQRT2],
  [-1, 0, 1],
  [-1, -1, SQRT2],
  [0, -1, 1],
  [1, -1, SQRT2],
];

/** Squared distance from a point to a convex core (0 inside a polygon core). */
function coreDistSq(pts: readonly number[], x: number, y: number): number {
  const count = pts.length >> 1;
  if (count === 1) {
    const dx = x - (pts[0] as number);
    const dy = y - (pts[1] as number);
    return dx * dx + dy * dy;
  }
  let best = Infinity;
  let inside = count >= 3;
  let sign = 0;
  for (let index = 0; index < count; index += 1) {
    const next = (index + 1) % count;
    const ax = pts[index * 2] as number;
    const ay = pts[index * 2 + 1] as number;
    const bx = pts[next * 2] as number;
    const by = pts[next * 2 + 1] as number;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    let t = lengthSq > 0 ? ((x - ax) * dx + (y - ay) * dy) / lengthSq : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - (ax + dx * t);
    const ey = y - (ay + dy * t);
    const distSq = ex * ex + ey * ey;
    if (distSq < best) {
      best = distSq;
    }
    if (inside) {
      const cross = dx * (y - ay) - dy * (x - ax);
      if (cross !== 0) {
        const current = cross > 0 ? 1 : -1;
        if (sign === 0) {
          sign = current;
        } else if (sign !== current) {
          inside = false;
        }
      }
    }
    if (count === 2) {
      break;
    }
  }
  return inside ? 0 : best;
}

class RouterGrid {
  readonly originX: number;
  readonly originY: number;
  readonly pitch: number;
  readonly nx: number;
  readonly ny: number;
  readonly cells: number;
  readonly layers: CopperLayerId[];
  /** Per routing layer: 0 free, n > 0 only passable for net n, -1 blocked. */
  readonly owner: Int32Array[];
  /** Via placement: same encoding, combined over all copper layers. */
  readonly viaOwner: Int32Array;

  constructor(originX: number, originY: number, pitch: number, nx: number, ny: number, layers: CopperLayerId[]) {
    this.originX = originX;
    this.originY = originY;
    this.pitch = pitch;
    this.nx = nx;
    this.ny = ny;
    this.cells = nx * ny;
    this.layers = layers;
    this.owner = layers.map(() => new Int32Array(this.cells));
    this.viaOwner = new Int32Array(this.cells);
  }

  private static mark(target: Int32Array, index: number, net: number): void {
    const current = target[index] as number;
    if (current === 0) {
      target[index] = net;
    } else if (current !== net) {
      target[index] = -1;
    }
  }

  /** Marks every node closer than `radius` to the boundary of `shape`. */
  stampShape(target: Int32Array, shape: RShape, radius: number, net: number): void {
    const reach = shape.r + radius;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let index = 0; index < shape.pts.length; index += 2) {
      minX = Math.min(minX, shape.pts[index] as number);
      maxX = Math.max(maxX, shape.pts[index] as number);
      minY = Math.min(minY, shape.pts[index + 1] as number);
      maxY = Math.max(maxY, shape.pts[index + 1] as number);
    }
    const ix0 = Math.max(0, Math.ceil((minX - reach - this.originX) / this.pitch));
    const ix1 = Math.min(this.nx - 1, Math.floor((maxX + reach - this.originX) / this.pitch));
    const iy0 = Math.max(0, Math.ceil((minY - reach - this.originY) / this.pitch));
    const iy1 = Math.min(this.ny - 1, Math.floor((maxY + reach - this.originY) / this.pitch));
    const reachSq = reach * reach;
    for (let iy = iy0; iy <= iy1; iy += 1) {
      const y = this.originY + iy * this.pitch;
      for (let ix = ix0; ix <= ix1; ix += 1) {
        const x = this.originX + ix * this.pitch;
        if (coreDistSq(shape.pts, x, y) < reachSq) {
          RouterGrid.mark(target, iy * this.nx + ix, net);
        }
      }
    }
  }

  /** 1 for nodes inside the board outline and outside every cutout. */
  insideMask(outline: readonly number[], cutouts: ReadonlyArray<readonly number[]>): Uint8Array {
    const mask = new Uint8Array(this.cells);
    for (let iy = 0; iy < this.ny; iy += 1) {
      const y = this.originY + iy * this.pitch;
      for (let ix = 0; ix < this.nx; ix += 1) {
        const x = this.originX + ix * this.pitch;
        if (pointInPolygon(outline, x, y) && !cutouts.some((ring) => pointInPolygon(ring, x, y))) {
          mask[iy * this.nx + ix] = 1;
        }
      }
    }
    return mask;
  }

  /** Blocks everything outside the board and within `margin` of its boundary. */
  stampBoard(
    target: Int32Array,
    inside: Uint8Array,
    outline: readonly number[],
    cutouts: ReadonlyArray<readonly number[]>,
    margin: number,
  ): void {
    for (let index = 0; index < this.cells; index += 1) {
      if (inside[index] === 0) {
        target[index] = -1;
      }
    }
    for (const ring of [outline, ...cutouts]) {
      const count = ring.length >> 1;
      for (let index = 0; index < count; index += 1) {
        const next = (index + 1) % count;
        this.stampShape(
          target,
          { pts: [ring[index * 2] as number, ring[index * 2 + 1] as number, ring[next * 2] as number, ring[next * 2 + 1] as number], r: 0 },
          margin,
          -1,
        );
      }
    }
  }

  nodeIndex(xNm: number, yNm: number): { ix: number; iy: number } {
    return { ix: Math.round((xNm - this.originX) / this.pitch), iy: Math.round((yNm - this.originY) / this.pitch) };
  }
}

/** Binary min-heap on (priority, value) stored in typed arrays. */
class MinHeap {
  private keys = new Float64Array(1024);
  private values = new Int32Array(1024);
  size = 0;

  push(key: number, value: number): void {
    if (this.size === this.keys.length) {
      const keys = new Float64Array(this.size * 2);
      keys.set(this.keys);
      this.keys = keys;
      const values = new Int32Array(this.size * 2);
      values.set(this.values);
      this.values = values;
    }
    let index = this.size;
    this.size += 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if ((this.keys[parent] as number) <= key) {
        break;
      }
      this.keys[index] = this.keys[parent] as number;
      this.values[index] = this.values[parent] as number;
      index = parent;
    }
    this.keys[index] = key;
    this.values[index] = value;
  }

  /** Key of the entry the last `pop` returned. */
  poppedKey = 0;

  pop(): number {
    const top = this.values[0] as number;
    this.poppedKey = this.keys[0] as number;
    this.size -= 1;
    if (this.size > 0) {
      const key = this.keys[this.size] as number;
      const value = this.values[this.size] as number;
      let index = 0;
      for (;;) {
        let child = index * 2 + 1;
        if (child >= this.size) {
          break;
        }
        if (child + 1 < this.size && (this.keys[child + 1] as number) < (this.keys[child] as number)) {
          child += 1;
        }
        if ((this.keys[child] as number) >= key) {
          break;
        }
        this.keys[index] = this.keys[child] as number;
        this.values[index] = this.values[child] as number;
        index = child;
      }
      this.keys[index] = key;
      this.values[index] = value;
    }
    return top;
  }

  clear(): void {
    this.size = 0;
  }
}

interface Settings {
  pitch: number;
  width: number;
  viaDiameter: number;
  viaDrill: number;
  allowVias: boolean;
  viaCost: number;
  maxExpansions: number;
  layers: CopperLayerId[];
  /** For every routing layer its place among ways of the same cost: the lowest is taken first. */
  layerRank: number[];
  trackReach: number;
  viaReach: number;
}

/**
 * The order of the routing layers for ways of the same cost. A through-hole pad is reached on
 * every layer, a surface-mount pad only on its own side. The outer side with fewer surface-mount
 * pads therefore comes first: connections between through-hole pads go there and the side the
 * surface-mount pads need stays free for them (fewer vias on boards with both kinds of parts).
 * Without such pads, or with as many on both sides, the order of the stack-up holds: the top
 * side first.
 */
function layerRanks(flat: FlatPcb, layers: readonly CopperLayerId[]): number[] {
  const ranks = layers.map((_, index) => index);
  if (layers.length < 2) {
    return ranks;
  }
  const last = layers.length - 1;
  const surfaceMountPads = (layer: CopperLayerId): number => {
    const bit = copperLayerBit(layer);
    let count = 0;
    for (const pad of flat.pads) {
      if (pad.smd && (pad.layerMask & bit) !== 0) {
        count += 1;
      }
    }
    return count;
  };
  if (surfaceMountPads(layers[last] as CopperLayerId) < surfaceMountPads(layers[0] as CopperLayerId)) {
    ranks[0] = last;
    ranks[last] = 0;
  }
  return ranks;
}

interface PassResult {
  routed: RoutedConnection[];
  failed: FailedConnection[];
  expansions: number;
  cancelled: boolean;
}

function buildGrid(flat: FlatPcb, project: Project, settings: Settings, netNumber: Map<Id, number>): RouterGrid | null {
  const box = flat.boardBBox;
  if (!box) {
    return null;
  }
  const { pitch } = settings;
  const originX = Math.floor(box.minX / pitch) * pitch;
  const originY = Math.floor(box.minY / pitch) * pitch;
  const nx = Math.floor((box.maxX - originX) / pitch) + 1;
  const ny = Math.floor((box.maxY - originY) / pitch) + 1;
  const grid = new RouterGrid(originX, originY, pitch, nx, ny, settings.layers);
  const { rules } = project.pcb;
  const clearance = mmToNm(rules.minClearance);
  const edge = mmToNm(rules.minCopperToEdge);
  const cutouts = flat.cutouts.map((cutout) => cutout.ring);
  const diagonal = Math.sqrt(0.5) * pitch;
  const edgeReach = Math.sqrt((settings.width / 2 + edge) ** 2 + diagonal ** 2) + 1000;
  const inside = grid.insideMask(flat.outline, cutouts);
  grid.owner.forEach((owner) => {
    grid.stampBoard(owner, inside, flat.outline, cutouts, edgeReach);
  });
  grid.stampBoard(grid.viaOwner, inside, flat.outline, cutouts, settings.viaDiameter / 2 + edge + 1000);
  const minHoleGap = mmToNm(rules.minHoleToHole);
  for (const item of flat.items) {
    if (item.kind === 'zone') {
      continue; // stored fills are regenerated after routing
    }
    const net = item.netId === null ? -1 : (netNumber.get(item.netId) ?? -1);
    if (item.shape && item.layerMask !== 0) {
      settings.layers.forEach((layer, layerIndex) => {
        if ((item.layerMask & copperLayerBit(layer)) !== 0) {
          grid.stampShape(grid.owner[layerIndex] as Int32Array, item.shape as RShape, settings.trackReach, net);
        }
      });
      grid.stampShape(grid.viaOwner, item.shape, settings.viaReach, net);
    }
    const drill = item.kind === 'track' ? null : item.drill;
    if (drill) {
      grid.stampShape(grid.viaOwner, { pts: [drill.x, drill.y], r: drill.diameter / 2 }, settings.viaDrill / 2 + minHoleGap + 1000, -1);
      if (!item.shape || item.layerMask === 0) {
        // Bare hole: keep tracks away from the hole wall on every layer.
        const reach = Math.sqrt((settings.width / 2 + clearance) ** 2 + diagonal ** 2) + 1000;
        grid.owner.forEach((owner) => {
          grid.stampShape(owner, { pts: [drill.x, drill.y], r: drill.diameter / 2 }, reach, -1);
        });
      }
    }
  }
  return grid;
}

interface Endpoint {
  /** Start / goal states (layerIndex * cells + node). */
  states: number[];
  /** True when the node lies outside the pad copper and needs a stub to the pad centre. */
  needsStub: boolean;
  blocked: boolean;
}

function padEndpoint(grid: RouterGrid, pad: FlatPad, net: number, settings: Settings): Endpoint {
  const states: number[] = [];
  const shape = pad.shape;
  if (!shape) {
    return { states, needsStub: false, blocked: true };
  }
  const layerIndexes: number[] = [];
  settings.layers.forEach((layer, layerIndex) => {
    if ((pad.layerMask & copperLayerBit(layer)) !== 0) {
      layerIndexes.push(layerIndex);
    }
  });
  if (layerIndexes.length === 0) {
    return { states, needsStub: false, blocked: true };
  }
  const passable = (layerIndex: number, node: number): boolean => {
    const value = (grid.owner[layerIndex] as Int32Array)[node] as number;
    return value === 0 || value === net;
  };
  const ix0 = Math.max(0, Math.floor((pad.bbox.minX - grid.originX) / grid.pitch));
  const ix1 = Math.min(grid.nx - 1, Math.ceil((pad.bbox.maxX - grid.originX) / grid.pitch));
  const iy0 = Math.max(0, Math.floor((pad.bbox.minY - grid.originY) / grid.pitch));
  const iy1 = Math.min(grid.ny - 1, Math.ceil((pad.bbox.maxY - grid.originY) / grid.pitch));
  for (let iy = iy0; iy <= iy1; iy += 1) {
    for (let ix = ix0; ix <= ix1; ix += 1) {
      const x = grid.originX + ix * grid.pitch;
      const y = grid.originY + iy * grid.pitch;
      // Keep the track centre inside the pad by half a track width where possible.
      const inner: RShape = { pts: shape.pts, r: Math.max(0, shape.r) };
      if (!shapeContainsPoint(inner, x, y)) {
        continue;
      }
      const node = iy * grid.nx + ix;
      for (const layerIndex of layerIndexes) {
        if (passable(layerIndex, node)) {
          states.push(layerIndex * grid.cells + node);
        }
      }
    }
  }
  if (states.length > 0) {
    return { states, needsStub: false, blocked: false };
  }
  // Pad smaller than the grid: use the nearest free nodes and add a stub.
  const centre = grid.nodeIndex(pad.x, pad.y);
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const ix = centre.ix + dx;
      const iy = centre.iy + dy;
      if (ix < 0 || iy < 0 || ix >= grid.nx || iy >= grid.ny) {
        continue;
      }
      const node = iy * grid.nx + ix;
      for (const layerIndex of layerIndexes) {
        if (passable(layerIndex, node)) {
          states.push(layerIndex * grid.cells + node);
        }
      }
    }
  }
  return { states, needsStub: true, blocked: states.length === 0 };
}

class Searcher {
  private readonly grid: RouterGrid;
  private readonly settings: Settings;
  /**
   * Cost of the best way found to a state. 64-bit: with 32-bit floats two ways of the same length
   * differ by rounding noise larger than the margin an improvement has to exceed, and every such
   * "improvement" queued its node - and then the nodes behind it - once more.
   */
  private readonly gScore: Float64Array;
  private readonly cameFrom: Int32Array;
  private readonly direction: Int8Array;
  private readonly stamp: Uint32Array;
  private readonly goal: Uint32Array;
  private generation = 0;
  private readonly heap = new MinHeap();
  expansions = 0;

  constructor(grid: RouterGrid, settings: Settings) {
    this.grid = grid;
    this.settings = settings;
    const states = grid.cells * grid.layers.length;
    this.gScore = new Float64Array(states);
    this.cameFrom = new Int32Array(states);
    this.direction = new Int8Array(states);
    this.stamp = new Uint32Array(states);
    this.goal = new Uint32Array(states);
  }

  async search(
    net: number,
    sources: readonly number[],
    targets: readonly number[],
    targetX: number,
    targetY: number,
    slack: number,
    context: TaskContext,
  ): Promise<{ path: number[]; cost: number } | { reason: RouteFailureReason }> {
    const { grid, settings } = this;
    const { cells, nx, ny } = grid;
    this.generation += 1;
    const generation = this.generation;
    for (const target of targets) {
      this.goal[target] = generation;
    }
    this.heap.clear();
    const layerBiases = settings.layerRank.map((rank) => rank * LAYER_PREFERENCE);
    const heuristic = (node: number): number => {
      const ix = node % nx;
      const iy = (node - ix) / nx;
      const dx = Math.abs(ix - targetX);
      const dy = Math.abs(iy - targetY);
      const octile = Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy) - slack;
      return octile > 0 ? octile * 1.001 : 0;
    };
    for (const source of sources) {
      this.stamp[source] = generation;
      this.gScore[source] = 0;
      this.cameFrom[source] = -1;
      this.direction[source] = -1;
      this.heap.push(heuristic(source % cells) + (layerBiases[Math.floor(source / cells)] as number), source);
    }
    let localExpansions = 0;
    while (this.heap.size > 0) {
      const state = this.heap.pop();
      const g = this.gScore[state] as number;
      if (this.goal[state] === generation) {
        const path: number[] = [];
        for (let cursor = state; cursor !== -1; cursor = this.cameFrom[cursor] as number) {
          path.push(cursor);
        }
        path.reverse();
        this.expansions += localExpansions;
        return { path, cost: g };
      }
      const layerIndex = Math.floor(state / cells);
      const node = state - layerIndex * cells;
      const layerBias = layerBiases[layerIndex] as number;
      // An entry that was queued before a shorter way to its node was found: the node is expanded
      // from the entry of the shorter way, which is ahead of this one in the queue. Expanding it
      // here as well would only repeat that work.
      if (this.heap.poppedKey > g + heuristic(node) + layerBias + STALE_KEY_TOLERANCE) {
        continue;
      }
      localExpansions += 1;
      if (localExpansions > settings.maxExpansions) {
        this.expansions += localExpansions;
        return { reason: 'expansion_limit' };
      }
      if ((localExpansions & 4095) === 0) {
        if (context.isCancelled()) {
          throw new CancelledError();
        }
        await context.checkpoint();
      }
      const ix = node % nx;
      const iy = (node - ix) / nx;
      const owner = grid.owner[layerIndex] as Int32Array;
      const incoming = this.direction[state] as number;
      for (let dir = 0; dir < 8; dir += 1) {
        const move = DIRS[dir] as [number, number, number];
        const jx = ix + move[0];
        const jy = iy + move[1];
        if (jx < 0 || jy < 0 || jx >= nx || jy >= ny) {
          continue;
        }
        const neighbour = jy * nx + jx;
        const value = owner[neighbour] as number;
        if (value !== 0 && value !== net) {
          continue;
        }
        const next = layerIndex * cells + neighbour;
        const tentative = g + move[2] + (incoming >= 0 && incoming !== dir ? 0.25 : 0);
        if (this.stamp[next] !== generation || tentative < (this.gScore[next] as number) - IMPROVEMENT) {
          this.stamp[next] = generation;
          this.gScore[next] = tentative;
          this.cameFrom[next] = state;
          this.direction[next] = dir;
          this.heap.push(tentative + heuristic(neighbour) + layerBias, next);
        }
      }
      if (settings.allowVias && grid.layers.length > 1) {
        const viaValue = grid.viaOwner[node] as number;
        if (viaValue === 0 || viaValue === net) {
          for (let other = 0; other < grid.layers.length; other += 1) {
            if (other === layerIndex) {
              continue;
            }
            const value = (grid.owner[other] as Int32Array)[node] as number;
            if (value !== 0 && value !== net) {
              continue;
            }
            const next = other * cells + node;
            const tentative = g + settings.viaCost;
            if (this.stamp[next] !== generation || tentative < (this.gScore[next] as number) - IMPROVEMENT) {
              this.stamp[next] = generation;
              this.gScore[next] = tentative;
              this.cameFrom[next] = state;
              this.direction[next] = 8;
              this.heap.push(tentative + heuristic(node) + (layerBiases[other] as number), next);
            }
          }
        }
      }
    }
    this.expansions += localExpansions;
    return { reason: 'no_path' };
  }
}

function pathToCopper(
  grid: RouterGrid,
  settings: Settings,
  netId: Id,
  path: readonly number[],
  from: FlatPad,
  to: FlatPad,
  fromStub: boolean,
  toStub: boolean,
): { tracks: NewTrack[]; vias: NewVia[]; lengthMm: number } {
  const tracks: NewTrack[] = [];
  const vias: NewVia[] = [];
  const width = nmToMm(settings.width);
  const point = (state: number): { x: number; y: number; layerIndex: number } => {
    const layerIndex = Math.floor(state / grid.cells);
    const node = state - layerIndex * grid.cells;
    const ix = node % grid.nx;
    const iy = (node - ix) / grid.nx;
    return { x: nmToMm(grid.originX + ix * grid.pitch), y: nmToMm(grid.originY + iy * grid.pitch), layerIndex };
  };
  const pushTrack = (layerIndex: number, x1: number, y1: number, x2: number, y2: number): void => {
    if (x1 === x2 && y1 === y2) {
      return;
    }
    tracks.push({ netId, layer: grid.layers[layerIndex] as CopperLayerId, width, x1, y1, x2, y2 });
  };
  const first = point(path[0] as number);
  if (fromStub) {
    pushTrack(first.layerIndex, nmToMm(from.x), nmToMm(from.y), first.x, first.y);
  }
  let runStart = first;
  let previous = first;
  let runDx = 0;
  let runDy = 0;
  for (let index = 1; index < path.length; index += 1) {
    const current = point(path[index] as number);
    if (current.layerIndex !== previous.layerIndex) {
      pushTrack(previous.layerIndex, runStart.x, runStart.y, previous.x, previous.y);
      const onOwnThroughPad = [from, to].some(
        (pad) => !pad.smd && pad.shape !== null && shapeContainsPoint(pad.shape, mmToNm(previous.x), mmToNm(previous.y)),
      );
      if (!onOwnThroughPad) {
        vias.push({ netId, x: previous.x, y: previous.y, diameter: nmToMm(settings.viaDiameter), drill: nmToMm(settings.viaDrill) });
      }
      runStart = current;
      runDx = 0;
      runDy = 0;
    } else {
      const dx = Math.sign(current.x - previous.x);
      const dy = Math.sign(current.y - previous.y);
      if ((runDx !== 0 || runDy !== 0) && (dx !== runDx || dy !== runDy)) {
        pushTrack(previous.layerIndex, runStart.x, runStart.y, previous.x, previous.y);
        runStart = previous;
      }
      runDx = dx;
      runDy = dy;
    }
    previous = current;
  }
  pushTrack(previous.layerIndex, runStart.x, runStart.y, previous.x, previous.y);
  if (toStub) {
    pushTrack(previous.layerIndex, previous.x, previous.y, nmToMm(to.x), nmToMm(to.y));
  }
  let lengthMm = 0;
  for (const track of tracks) {
    lengthMm += Math.hypot(track.x2 - track.x1, track.y2 - track.y1);
  }
  return { tracks, vias, lengthMm };
}

async function routePass(
  project: Project,
  flat: FlatPcb,
  settings: Settings,
  connections: readonly RatsnestLine[],
  context: TaskContext,
  progressBase: number,
  progressTotal: number,
): Promise<PassResult> {
  const netNumber = new Map<Id, number>();
  project.nets.forEach((net, index) => {
    netNumber.set(net.id, index + 1);
  });
  const result: PassResult = { routed: [], failed: [], expansions: 0, cancelled: false };
  const grid = buildGrid(flat, project, settings, netNumber);
  if (!grid) {
    for (const connection of connections) {
      result.failed.push({ netId: connection.netId, fromPadId: connection.fromPadId, toPadId: connection.toPadId, reason: 'no_path' });
    }
    return result;
  }
  const searcher = new Searcher(grid, settings);
  const padsById = new Map<string, FlatPad>();
  for (const pad of flat.pads) {
    padsById.set(pad.id, pad);
  }
  const accepted: Array<{ shape: RShape; layerMask: number; netId: Id }> = [];
  const { rules } = project.pcb;
  const clearance = mmToNm(rules.minClearance);

  for (let index = 0; index < connections.length; index += 1) {
    const connection = connections[index] as RatsnestLine;
    const fail = (reason: RouteFailureReason): void => {
      result.failed.push({ netId: connection.netId, fromPadId: connection.fromPadId, toPadId: connection.toPadId, reason });
    };
    if (context.isCancelled()) {
      result.cancelled = true;
      fail('cancelled');
      continue;
    }
    context.reportProgress(progressBase + index, progressTotal, 'routing');
    const from = padsById.get(connection.fromPadId);
    const to = padsById.get(connection.toPadId);
    const net = netNumber.get(connection.netId);
    if (!from || !to || net === undefined) {
      fail('no_path');
      continue;
    }
    const source = padEndpoint(grid, from, net, settings);
    const target = padEndpoint(grid, to, net, settings);
    if (source.blocked) {
      const routingMask = settings.layers.reduce((mask, layer) => mask | copperLayerBit(layer), 0);
      fail((from.layerMask & routingMask) === 0 ? 'no_routing_layer' : 'start_blocked');
      continue;
    }
    if (target.blocked) {
      fail('target_blocked');
      continue;
    }
    const goalNode = grid.nodeIndex(to.x, to.y);
    const slack = Math.max(to.bbox.maxX - to.bbox.minX, to.bbox.maxY - to.bbox.minY) / 2 / grid.pitch + 1.5;
    let found: { path: number[]; cost: number } | { reason: RouteFailureReason };
    try {
      found = await searcher.search(net, source.states, target.states, goalNode.ix, goalNode.iy, slack, context);
    } catch (error) {
      if (error instanceof CancelledError) {
        result.cancelled = true;
        fail('cancelled');
        continue;
      }
      throw error;
    }
    if ('reason' in found) {
      fail(found.reason);
      continue;
    }
    const copper = pathToCopper(grid, settings, connection.netId, found.path, from, to, source.needsStub, target.needsStub);
    // Exact validation: against the board, and against copper routed earlier in this pass.
    let valid = true;
    const shapes: Array<{ shape: RShape; layerMask: number; netId: Id }> = [];
    for (const track of copper.tracks) {
      if (checkTrack(flat, rules, track).length > 0) {
        valid = false;
        break;
      }
      shapes.push({ shape: trackShape(track), layerMask: copperLayerBit(track.layer), netId: track.netId });
    }
    if (valid) {
      for (const via of copper.vias) {
        if (viaRuleProblems(rules, via).length > 0 || checkVia(flat, rules, via).length > 0) {
          valid = false;
          break;
        }
        shapes.push({ shape: { pts: [mmToNm(via.x), mmToNm(via.y)], r: mmToNm(via.diameter) / 2 }, layerMask: flat.stackupMask, netId: via.netId });
      }
    }
    if (valid) {
      outer: for (const candidate of shapes) {
        for (const existing of accepted) {
          if (existing.netId === candidate.netId || (existing.layerMask & candidate.layerMask) === 0) {
            continue;
          }
          if (shapeClosest(existing.shape, candidate.shape).distance < clearance) {
            valid = false;
            break outer;
          }
        }
      }
    }
    if (!valid) {
      fail('validation_failed');
      continue;
    }
    accepted.push(...shapes);
    for (const entry of shapes) {
      settings.layers.forEach((layer, layerIndex) => {
        if ((entry.layerMask & copperLayerBit(layer)) !== 0) {
          grid.stampShape(grid.owner[layerIndex] as Int32Array, entry.shape, settings.trackReach, net);
        }
      });
      grid.stampShape(grid.viaOwner, entry.shape, settings.viaReach, net);
    }
    const minHoleGap = mmToNm(rules.minHoleToHole);
    for (const via of copper.vias) {
      grid.stampShape(grid.viaOwner, { pts: [mmToNm(via.x), mmToNm(via.y)], r: mmToNm(via.drill) / 2 }, settings.viaDrill / 2 + minHoleGap + 1000, -1);
    }
    result.routed.push({
      netId: connection.netId,
      fromPadId: connection.fromPadId,
      toPadId: connection.toPadId,
      tracks: copper.tracks,
      vias: copper.vias,
      lengthMm: copper.lengthMm,
      cost: found.cost,
    });
  }
  result.expansions = searcher.expansions;
  return result;
}

/**
 * Routes the unrouted connections of the board. Never modifies the project:
 * apply the result with `buildAutorouteCommand` (src/pcb/operations.ts).
 */
export async function autoroute(
  project: Project,
  footprints: FootprintLibrary,
  symbols: SymbolLibrary,
  options: AutorouteOptions = {},
  context: TaskContext = NULL_TASK_CONTEXT,
): Promise<AutorouteResult> {
  const started = Date.now();
  const flat = flattenPcb(project, footprints, symbols);
  const { rules, stackup } = project.pcb;
  const analysis = analyzeCopper(flat, 0);
  const wanted = options.netIds ? new Set(options.netIds) : null;
  const connections = analysis.ratsnest
    .filter((line) => !wanted || wanted.has(line.netId))
    // Short connections first. Connections of the same length are taken in the order of their
    // places on the board, not of their identifiers: the same board is always routed the same
    // way, whatever identifiers its footprints happened to receive.
    .sort(
      (a, b) =>
        Math.hypot(a.x2 - a.x1, a.y2 - a.y1) - Math.hypot(b.x2 - b.x1, b.y2 - b.y1) ||
        a.y1 - b.y1 ||
        a.x1 - b.x1 ||
        a.y2 - b.y2 ||
        a.x2 - b.x2 ||
        (a.fromPadId < b.fromPadId ? -1 : a.fromPadId > b.fromPadId ? 1 : 0),
    );
  const layers = COPPER_ORDER.filter((layer) => stackup.copperLayers.includes(layer) && (!options.layers || options.layers.includes(layer)));
  let pitch = mmToNm(options.gridMm ?? 0.254);
  const box = flat.boardBBox;
  const emptyStats = {
    connections: connections.length,
    routedCount: 0,
    failedCount: 0,
    totalLengthMm: 0,
    viaCount: 0,
    expansions: 0,
    elapsedMs: 0,
    gridMm: nmToMm(pitch),
    cells: 0,
    passes: 0,
  };
  if (connections.length === 0) {
    return { status: 'nothing_to_route', routed: [], failed: [], tracks: [], vias: [], stats: emptyStats };
  }
  if (!box || layers.length === 0) {
    return {
      status: 'failed',
      routed: [],
      failed: connections.map((line) => ({ netId: line.netId, fromPadId: line.fromPadId, toPadId: line.toPadId, reason: 'no_routing_layer' as const })),
      tracks: [],
      vias: [],
      stats: { ...emptyStats, failedCount: connections.length },
    };
  }
  let cells = (Math.floor((box.maxX - box.minX) / pitch) + 2) * (Math.floor((box.maxY - box.minY) / pitch) + 2);
  while (cells > LIMITS.maxRouterCells) {
    pitch *= 2;
    cells = (Math.floor((box.maxX - box.minX) / pitch) + 2) * (Math.floor((box.maxY - box.minY) / pitch) + 2);
  }
  const width = mmToNm(Math.max(options.trackWidth ?? rules.defaultTrackWidth, rules.minTrackWidth));
  const viaDiameter = mmToNm(options.viaDiameter ?? rules.defaultViaDiameter);
  const viaDrill = mmToNm(options.viaDrill ?? rules.defaultViaDrill);
  const clearance = mmToNm(rules.minClearance);
  const settings: Settings = {
    pitch,
    width,
    viaDiameter,
    viaDrill,
    allowVias: (options.allowVias ?? true) && layers.length > 1,
    viaCost: options.viaCost ?? 20,
    // By default a search may look at every node of every layer and at some of them again; a
    // connection is then given up because there is no way, not because the board is large.
    maxExpansions: Math.min(options.maxExpansionsPerConnection ?? Math.max(600_000, 2 * cells * layers.length), LIMITS.maxRouterExpansions),
    layers,
    layerRank: layerRanks(flat, layers),
    // Distance from a node to foreign copper below which the node is unusable.
    // The pitch term covers the worst point of a move between two free nodes.
    trackReach: Math.sqrt((width / 2 + clearance) ** 2 + (pitch * pitch) / 2) + 1000,
    viaReach: viaDiameter / 2 + clearance + 1000,
  };

  const passes = Math.max(1, Math.min(3, options.passes ?? 2));
  let best: PassResult | null = null;
  let order = connections.slice();
  let expansions = 0;
  let passesRun = 0;
  for (let pass = 0; pass < passes; pass += 1) {
    passesRun += 1;
    const current = await routePass(project, flat, settings, order, context, pass * connections.length, passes * connections.length);
    expansions += current.expansions;
    if (!best || current.routed.length > best.routed.length) {
      best = current;
    }
    if (current.cancelled || current.failed.length === 0) {
      break;
    }
    // Next attempt: give the connections that failed the first choice of space.
    const failedKeys = new Set(current.failed.map((entry) => `${entry.fromPadId}>${entry.toPadId}`));
    order = [
      ...connections.filter((line) => failedKeys.has(`${line.fromPadId}>${line.toPadId}`)),
      ...connections.filter((line) => !failedKeys.has(`${line.fromPadId}>${line.toPadId}`)),
    ];
  }
  const chosen = best as PassResult;
  const tracks = chosen.routed.flatMap((entry) => entry.tracks);
  const vias = chosen.routed.flatMap((entry) => entry.vias);
  const cancelled = chosen.cancelled || context.isCancelled();
  const status: AutorouteResult['status'] = cancelled
    ? 'cancelled'
    : chosen.failed.length === 0
      ? 'complete'
      : chosen.routed.length === 0
        ? 'failed'
        : 'partial';
  context.reportProgress(connections.length, connections.length, 'done');
  return {
    status,
    routed: chosen.routed,
    failed: chosen.failed,
    tracks,
    vias,
    stats: {
      connections: connections.length,
      routedCount: chosen.routed.length,
      failedCount: chosen.failed.length,
      totalLengthMm: chosen.routed.reduce((sum, entry) => sum + entry.lengthMm, 0),
      viaCount: vias.length,
      expansions,
      elapsedMs: Date.now() - started,
      gridMm: nmToMm(pitch),
      cells,
      passes: passesRun,
    },
  };
}

/** Items of a net that already exist on the board (used by UI summaries). */
export function copperOfNet(flat: FlatPcb, netId: Id): FlatItem[] {
  return flat.items.filter((item) => item.netId === netId);
}
