/**
 * Copper connectivity of a flattened PCB.
 *
 * Two copper items are electrically joined when their exact shapes touch on a
 * common copper layer (distance <= 0 in integer nanometres) – this is geometry
 * of the real copper, not of the rendered picture. The same pass collects every
 * pair of different-net items that come closer than a given clearance, which is
 * what DRC and the routers use.
 */
import { IntUnionFind } from '../connectivity/unionFind';
import { polyShapeClosest, shapeClosest, segmentSegmentClosest, pointInPolyShape, type ClosestResult, type PolyShape } from '../geometry/shapes';
import type { TaskContext } from '../shared/errors';
import { nmToMm } from '../shared/units';
import type { Id } from '../shared/types';
import type { FlatItem, FlatPad, FlatPcb } from './flatten';

function polyPolyClosest(a: PolyShape, b: PolyShape): ClosestResult {
  let bestSq = Infinity;
  let result: ClosestResult = { distance: Infinity, ax: 0, ay: 0, bx: 0, by: 0 };
  const ringsA = [a.outer, ...a.holes];
  const ringsB = [b.outer, ...b.holes];
  for (const ringA of ringsA) {
    const countA = ringA.length >> 1;
    for (let i = 0; i < countA; i += 1) {
      const i2 = (i + 1) % countA;
      const ax1 = ringA[i * 2] as number;
      const ay1 = ringA[i * 2 + 1] as number;
      const ax2 = ringA[i2 * 2] as number;
      const ay2 = ringA[i2 * 2 + 1] as number;
      for (const ringB of ringsB) {
        const countB = ringB.length >> 1;
        for (let j = 0; j < countB; j += 1) {
          const j2 = (j + 1) % countB;
          const closest = segmentSegmentClosest(
            ax1,
            ay1,
            ax2,
            ay2,
            ringB[j * 2] as number,
            ringB[j * 2 + 1] as number,
            ringB[j2 * 2] as number,
            ringB[j2 * 2 + 1] as number,
          );
          if (closest.distSq < bestSq) {
            bestSq = closest.distSq;
            result = { distance: 0, ax: closest.ax, ay: closest.ay, bx: closest.bx, by: closest.by };
            if (bestSq === 0) {
              return result;
            }
          }
        }
      }
    }
  }
  if (pointInPolyShape(a, b.outer[0] as number, b.outer[1] as number) || pointInPolyShape(b, a.outer[0] as number, a.outer[1] as number)) {
    return { distance: 0, ax: b.outer[0] as number, ay: b.outer[1] as number, bx: b.outer[0] as number, by: b.outer[1] as number };
  }
  result.distance = Math.sqrt(bestSq);
  return result;
}

/**
 * Boundary-to-boundary distance of two copper items (nm); <= 0 when they touch.
 * Null if either has no copper. `limit` is the largest distance the caller
 * cares about: larger distances may be reported as any value above it.
 */
export function itemClosest(a: FlatItem, b: FlatItem, limit = Infinity): ClosestResult | null {
  if (a.kind === 'zone' && b.kind === 'zone') {
    return polyPolyClosest(a.poly, b.poly);
  }
  if (a.kind === 'zone') {
    const shape = b.kind === 'zone' ? null : b.shape;
    return shape ? polyShapeClosest(a.poly, shape, limit) : null;
  }
  if (b.kind === 'zone') {
    if (!a.shape) {
      return null;
    }
    const result = polyShapeClosest(b.poly, a.shape, limit);
    return { distance: result.distance, ax: result.bx, ay: result.by, bx: result.ax, by: result.ay };
  }
  if (!a.shape || !b.shape) {
    return null;
  }
  return shapeClosest(a.shape, b.shape);
}

export interface NearPair {
  a: number;
  b: number;
  /** Boundary distance in nanometres (<= 0: touching / overlapping). */
  distance: number;
  /** Midpoint of the closest approach, nanometres. */
  x: number;
  y: number;
}

export interface RatsnestLine {
  netId: Id;
  fromPadId: string;
  toPadId: string;
  /** Millimetres. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CopperAnalysis {
  /** item index -> representative item index of its connected copper group. */
  cluster: Int32Array;
  /** Different-net (or net vs. no-net) pairs closer than the requested clearance. */
  nearPairs: NearPair[];
  ratsnest: RatsnestLine[];
  /** netId -> number of separate copper groups that contain its pads (1 = fully routed). */
  fragments: Map<Id, number>;
}

export function* analyzeSteps(flat: FlatPcb, clearanceNm: number): Generator<number, CopperAnalysis, void> {
  const count = flat.items.length;
  const unionFind = new IntUnionFind(count);
  const nearPairs: NearPair[] = [];
  for (let index = 0; index < count; index += 1) {
    if (index % 64 === 0) {
      yield index;
    }
    const item = flat.items[index] as FlatItem;
    if (item.layerMask === 0) {
      continue;
    }
    for (const otherIndex of flat.spatial.query(item.bbox, clearanceNm)) {
      if (otherIndex <= index) {
        continue;
      }
      const other = flat.items[otherIndex] as FlatItem;
      if ((item.layerMask & other.layerMask) === 0) {
        continue;
      }
      const sameNet = item.netId !== null && item.netId === other.netId;
      const samePart =
        item.kind === 'pad' && other.kind === 'pad' && item.footprintInstanceId === other.footprintInstanceId && item.netId === other.netId;
      if (!sameNet && samePart) {
        continue; // unconnected pads of one footprint: spacing is the footprint's own geometry
      }
      const closest = itemClosest(item, other, clearanceNm);
      if (!closest) {
        continue;
      }
      if (sameNet) {
        if (closest.distance <= 0) {
          unionFind.union(index, otherIndex);
        }
        continue;
      }
      if (item.netId === null && other.netId === null) {
        continue;
      }
      if (closest.distance < clearanceNm || closest.distance <= 0) {
        nearPairs.push({
          a: index,
          b: otherIndex,
          distance: closest.distance,
          x: Math.round((closest.ax + closest.bx) / 2),
          y: Math.round((closest.ay + closest.by) / 2),
        });
      }
    }
  }

  // Pads joined inside a part (tactile switch legs, duplicated module pins).
  const internal = new Map<string, number>();
  for (const pad of flat.pads) {
    if (pad.internalGroup === null) {
      continue;
    }
    const first = internal.get(pad.internalGroup);
    if (first === undefined) {
      internal.set(pad.internalGroup, pad.index);
    } else {
      unionFind.union(first, pad.index);
    }
  }

  const cluster = new Int32Array(count);
  for (let index = 0; index < count; index += 1) {
    cluster[index] = unionFind.find(index);
  }

  // Ratsnest: minimum spanning tree over the copper groups of each net.
  const padsByNet = new Map<Id, FlatPad[]>();
  for (const pad of flat.pads) {
    if (pad.netId === null || pad.layerMask === 0) {
      continue;
    }
    const list = padsByNet.get(pad.netId);
    if (list) {
      list.push(pad);
    } else {
      padsByNet.set(pad.netId, [pad]);
    }
  }
  const ratsnest: RatsnestLine[] = [];
  const fragments = new Map<Id, number>();
  const netIds = [...padsByNet.keys()].sort();
  for (const netId of netIds) {
    yield count;
    const pads = padsByNet.get(netId) as FlatPad[];
    const groups = new Map<number, FlatPad[]>();
    for (const pad of pads) {
      const root = cluster[pad.index] as number;
      const list = groups.get(root);
      if (list) {
        list.push(pad);
      } else {
        groups.set(root, [pad]);
      }
    }
    fragments.set(netId, groups.size);
    if (groups.size < 2) {
      continue;
    }
    // Prim's algorithm over copper groups; edge weight = closest pad centres.
    const groupList = [...groups.values()];
    const inTree: boolean[] = groupList.map(() => false);
    const best: Array<{ distSq: number; from: FlatPad; to: FlatPad } | null> = groupList.map(() => null);
    const relax = (source: FlatPad[]): void => {
      for (let groupIndex = 0; groupIndex < groupList.length; groupIndex += 1) {
        if (inTree[groupIndex]) {
          continue;
        }
        let current = best[groupIndex] ?? null;
        for (const to of groupList[groupIndex] as FlatPad[]) {
          for (const from of source) {
            const dx = from.x - to.x;
            const dy = from.y - to.y;
            const distSq = dx * dx + dy * dy;
            if (!current || distSq < current.distSq || (distSq === current.distSq && to.id < current.to.id)) {
              current = { distSq, from, to };
            }
          }
        }
        best[groupIndex] = current;
      }
    };
    inTree[0] = true;
    relax(groupList[0] as FlatPad[]);
    for (let added = 1; added < groupList.length; added += 1) {
      let pick = -1;
      for (let groupIndex = 0; groupIndex < groupList.length; groupIndex += 1) {
        const candidate = best[groupIndex];
        if (inTree[groupIndex] || !candidate) {
          continue;
        }
        const chosenSoFar = pick >= 0 ? best[pick] : null;
        if (!chosenSoFar || candidate.distSq < chosenSoFar.distSq) {
          pick = groupIndex;
        }
      }
      const chosen = pick >= 0 ? best[pick] : null;
      if (!chosen) {
        break;
      }
      ratsnest.push({
        netId,
        fromPadId: chosen.from.id,
        toPadId: chosen.to.id,
        x1: nmToMm(chosen.from.x),
        y1: nmToMm(chosen.from.y),
        x2: nmToMm(chosen.to.x),
        y2: nmToMm(chosen.to.y),
      });
      inTree[pick] = true;
      relax(groupList[pick] as FlatPad[]);
    }
  }
  return { cluster, nearPairs, ratsnest, fragments };
}

/** Synchronous analysis (editor ratsnest, tests, small boards). */
export function analyzeCopper(flat: FlatPcb, clearanceNm = 0): CopperAnalysis {
  const steps = analyzeSteps(flat, clearanceNm);
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
  }
}

/** Cancellable analysis for workers: yields to the event loop between chunks. */
export async function analyzeCopperAsync(flat: FlatPcb, clearanceNm: number, context: TaskContext): Promise<CopperAnalysis> {
  const steps = analyzeSteps(flat, clearanceNm);
  const total = flat.items.length || 1;
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
    context.reportProgress(Math.min(step.value, total), total, 'copper');
    await context.checkpoint();
  }
}

const ratsnestCache = new WeakMap<FlatPcb, CopperAnalysis>();

/** Cached zero-clearance analysis used by the editor for ratsnest display. */
export function copperConnectivity(flat: FlatPcb): CopperAnalysis {
  const cached = ratsnestCache.get(flat);
  if (cached) {
    return cached;
  }
  const analysis = analyzeCopper(flat, 0);
  ratsnestCache.set(flat, analysis);
  return analysis;
}
