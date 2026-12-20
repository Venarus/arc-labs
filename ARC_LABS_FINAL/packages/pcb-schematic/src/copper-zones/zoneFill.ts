/**
 * Copper zone filling (ground / power planes).
 *
 * fill = (zone outline ∩ board inset by the edge clearance)
 *        − thermal-relief gaps around same-net pads  + thermal spokes
 *        − every foreign copper shape grown by the zone clearance
 *        − slivers narrower than the minimum width
 *        − islands that touch no copper of the zone's net
 *
 * All boolean operations and offsets run on integers through Clipper. Obstacle
 * polygons are circumscribed (they contain the exact grown shape), so polygon
 * approximation can only make clearances larger. The result is still checked
 * independently by DRC, which measures against the exact shapes.
 *
 * Unsupported (reported, not silently ignored): zones without a net, hatched
 * fills, per-pad connection overrides, keep-out zones, teardrops.
 */
import type { FootprintLibrary } from '../footprints/registry';
import {
  booleanPaths,
  cleanPaths,
  dilatePaths,
  offsetPaths,
  pathsToPolyShapes,
  ringToPath,
  unionPaths,
  type ClipperPaths,
} from '../geometry/clipper';
import { fromFlatNm, outlineProblems, toFlatNm } from '../geometry/polygon';
import { circleShape, inflateShape, polyShapeClosest, rectShape, shapeToPolygon, type PolyShape, type RShape } from '../geometry/shapes';
import { copperLayerBit } from '../layers/layers';
import { flattenPcb, type FlatItem, type FlatPcb } from '../pcb/flatten';
import type { BatchCommand, EditCommand } from '../shared/commands';
import { NULL_TASK_CONTEXT, type TaskContext } from '../shared/errors';
import { hashString, stableStringify } from '../shared/ids';
import { LIMITS } from '../shared/limits';
import { mmToNm } from '../shared/units';
import type { Id, PcbZone, Project, ZoneFill } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';

/** Extra growth of obstacles that absorbs integer rounding of the polygon maths. */
const SAFETY_NM = 2_000;
/** Maximum deviation of approximated arcs. */
const ARC_ERROR_NM = 5_000;

const signatureCache = new WeakMap<FlatPcb, Map<number, string>>();

/** Geometry signature of all non-zone copper and drills on a layer. */
function layerSignature(flat: FlatPcb, bit: number): string {
  let perLayer = signatureCache.get(flat);
  if (!perLayer) {
    perLayer = new Map();
    signatureCache.set(flat, perLayer);
  }
  const cached = perLayer.get(bit);
  if (cached !== undefined) {
    return cached;
  }
  const parts: string[] = [];
  for (const item of flat.items) {
    if (item.kind === 'zone') {
      continue;
    }
    const onLayer = (item.layerMask & bit) !== 0;
    const drill = item.kind === 'track' ? null : item.drill;
    if (!onLayer && !drill) {
      continue;
    }
    const shape = item.shape ? `${item.shape.pts.join(',')}r${item.shape.r}` : '-';
    const hole = drill ? `d${drill.x},${drill.y},${drill.diameter}` : '';
    parts.push(`${item.kind}|${item.netId ?? ''}|${onLayer ? shape : '-'}|${hole}`);
  }
  const signature = hashString(parts.join(';'));
  perLayer.set(bit, signature);
  return signature;
}

/** Fingerprint of everything a zone fill depends on. A stored fill with another hash is stale. */
export function zoneInputHash(project: Project, zone: PcbZone, footprints: FootprintLibrary, symbols: SymbolLibrary): string {
  const flat = flattenPcb(project, footprints, symbols);
  const { pcb } = project;
  const stronger = pcb.zones
    .filter((other) => other.id !== zone.id && other.layer === zone.layer && isStronger(other, zone))
    .map((other) => ({
      id: other.id,
      netId: other.netId,
      outline: other.outline,
      clearance: other.clearance,
      minWidth: other.minWidth,
      thermalRelief: other.thermalRelief,
      priority: other.priority,
    }));
  return hashString(
    stableStringify({
      zone: {
        netId: zone.netId,
        layer: zone.layer,
        outline: zone.outline,
        clearance: zone.clearance,
        minWidth: zone.minWidth,
        thermalRelief: zone.thermalRelief,
        priority: zone.priority,
      },
      board: { outline: pcb.board.outline, cutouts: pcb.board.cutouts.map((cutout) => cutout.points) },
      rules: { minClearance: pcb.rules.minClearance, minCopperToEdge: pcb.rules.minCopperToEdge },
      copper: layerSignature(flat, copperLayerBit(zone.layer)),
      stronger,
    }),
  );
}

/** Fill order: higher priority first, ties broken by id for determinism. */
function isStronger(a: PcbZone, b: PcbZone): boolean {
  return a.priority > b.priority || (a.priority === b.priority && a.id < b.id);
}

export interface ZoneFillReport {
  zoneId: Id;
  filled: boolean;
  islands: number;
  removedIslands: number;
  /** Reason when the zone was not filled. */
  skipped?: 'no_net' | 'invalid_outline' | 'layer_not_in_stackup' | 'too_complex';
}

function obstaclePolygon(shape: RShape, growNm: number): number[] {
  return shapeToPolygon(inflateShape(shape, growNm + SAFETY_NM), ARC_ERROR_NM, 'outside');
}

function fillOne(
  project: Project,
  flat: FlatPcb,
  zone: PcbZone,
  strongerFills: Array<{ netId: Id | null; shapes: PolyShape[] }>,
): { polygons: PolyShape[]; removedIslands: number; skipped?: ZoneFillReport['skipped'] } {
  const { pcb } = project;
  if (zone.netId === null) {
    return { polygons: [], removedIslands: 0, skipped: 'no_net' };
  }
  if (!pcb.stackup.copperLayers.includes(zone.layer)) {
    return { polygons: [], removedIslands: 0, skipped: 'layer_not_in_stackup' };
  }
  if (outlineProblems(zone.outline).length > 0 || outlineProblems(pcb.board.outline).length > 0) {
    return { polygons: [], removedIslands: 0, skipped: 'invalid_outline' };
  }
  const bit = copperLayerBit(zone.layer);
  const clearance = mmToNm(Math.max(zone.clearance, pcb.rules.minClearance));
  const edge = mmToNm(pcb.rules.minCopperToEdge) + SAFETY_NM;
  const minWidth = mmToNm(Math.max(zone.minWidth, pcb.rules.minTrackWidth));

  // 1. usable board area
  let board: ClipperPaths = offsetPaths([ringToPath(flat.outline)], -edge, ARC_ERROR_NM / 2);
  if (flat.cutouts.length > 0) {
    const cutouts = offsetPaths(
      flat.cutouts.map((cutout) => ringToPath(cutout.ring)),
      edge + ARC_ERROR_NM,
      ARC_ERROR_NM / 2,
    );
    board = booleanPaths('difference', board, cutouts);
  }
  const available = booleanPaths('intersection', [ringToPath(toFlatNm(zone.outline))], board);
  if (available.length === 0) {
    return { polygons: [], removedIslands: 0 };
  }

  // 2. obstacles and thermal reliefs
  const obstacles: ClipperPaths = [];
  const reliefGaps: ClipperPaths = [];
  const spokes: ClipperPaths = [];
  const sameNet: FlatItem[] = [];
  const thermal = zone.thermalRelief;
  for (const item of flat.items) {
    if (item.kind === 'zone') {
      continue;
    }
    const onLayer = (item.layerMask & bit) !== 0;
    const drill = item.kind === 'track' ? null : item.drill;
    const foreign = item.netId !== zone.netId;
    if (onLayer && item.shape) {
      if (foreign) {
        obstacles.push(ringToPath(obstaclePolygon(item.shape, clearance)));
      } else {
        sameNet.push(item);
        if (item.kind === 'pad' && thermal.enabled) {
          const gap = mmToNm(thermal.gap);
          const spokeWidth = Math.max(mmToNm(thermal.spokeWidth), minWidth + 20_000);
          reliefGaps.push(ringToPath(shapeToPolygon(inflateShape(item.shape, gap), ARC_ERROR_NM, 'outside')));
          const reach = Math.max(item.bbox.maxX - item.bbox.minX, item.bbox.maxY - item.bbox.minY) / 2 + gap + spokeWidth;
          spokes.push(ringToPath(shapeToPolygon(rectShape(item.x, item.y, reach * 2, spokeWidth), 1, 'inside')));
          spokes.push(ringToPath(shapeToPolygon(rectShape(item.x, item.y, spokeWidth, reach * 2), 1, 'inside')));
        }
      }
    }
    // Holes always need clearance on layers where their copper is foreign or absent.
    if (drill && (foreign || !onLayer)) {
      obstacles.push(ringToPath(obstaclePolygon(circleShape(drill.x, drill.y, drill.diameter / 2), clearance)));
      if (drill.slot) {
        obstacles.push(
          ringToPath(
            obstaclePolygon({ pts: [drill.slot.x1, drill.slot.y1, drill.slot.x2, drill.slot.y2], r: drill.diameter / 2 }, clearance),
          ),
        );
      }
    }
    if (obstacles.length > LIMITS.maxZoneObstacles) {
      return { polygons: [], removedIslands: 0, skipped: 'too_complex' };
    }
  }
  for (const stronger of strongerFills) {
    if (stronger.netId === zone.netId) {
      continue;
    }
    for (const shape of stronger.shapes) {
      const grown = offsetPaths([ringToPath(shape.outer)], clearance + SAFETY_NM + ARC_ERROR_NM, ARC_ERROR_NM / 2);
      obstacles.push(...grown);
    }
  }

  // 3. boolean pipeline
  let area = available;
  if (reliefGaps.length > 0) {
    area = booleanPaths('difference', area, unionPaths(reliefGaps));
    const clippedSpokes = booleanPaths('intersection', unionPaths(spokes), available);
    area = booleanPaths('union', area, clippedSpokes);
  }
  if (obstacles.length > 0) {
    area = booleanPaths('difference', area, unionPaths(obstacles));
  }
  if (area.length === 0) {
    return { polygons: [], removedIslands: 0 };
  }
  // 4. remove slivers thinner than the minimum width (morphological opening)
  const half = Math.floor(minWidth / 2);
  const eroded = offsetPaths(area, -half, ARC_ERROR_NM / 4);
  if (eroded.length === 0) {
    return { polygons: [], removedIslands: 0 };
  }
  const opened = cleanPaths(dilatePaths(eroded, half, ARC_ERROR_NM / 4), 30);

  // 5. islands
  const islands = pathsToPolyShapes(opened);
  const kept: PolyShape[] = [];
  let removedIslands = 0;
  for (const island of islands) {
    let connected = false;
    for (const item of sameNet) {
      if (item.kind === 'zone' || !item.shape) {
        continue;
      }
      if (polyShapeClosest(island, item.shape, 0).distance <= 0) {
        connected = true;
        break;
      }
    }
    if (connected) {
      kept.push(island);
    } else {
      removedIslands += 1;
    }
  }
  kept.sort((a, b) => (a.outer[0] as number) - (b.outer[0] as number) || (a.outer[1] as number) - (b.outer[1] as number));
  return { polygons: kept, removedIslands };
}

export interface ZoneFillOutcome {
  fills: Record<Id, ZoneFill>;
  reports: ZoneFillReport[];
}

/**
 * Regenerates the fills of all zones (or of `zoneIds`). Zones are processed in
 * priority order so that a weaker zone keeps clear of stronger zones of other nets.
 */
export async function fillZones(
  project: Project,
  footprints: FootprintLibrary,
  symbols: SymbolLibrary,
  options: { zoneIds?: readonly Id[]; context?: TaskContext } = {},
): Promise<ZoneFillOutcome> {
  const context = options.context ?? NULL_TASK_CONTEXT;
  const outcome: ZoneFillOutcome = { fills: {}, reports: [] };
  const steps = fillZoneSteps(project, footprints, symbols, options.zoneIds);
  for (;;) {
    const step = steps.next();
    if (step.done) {
      Object.assign(outcome, step.value);
      return outcome;
    }
    context.reportProgress(step.value.done, step.value.total, 'zones');
    await context.checkpoint();
  }
}

/** Synchronous variant for scripts and tests. */
export function fillZonesSync(
  project: Project,
  footprints: FootprintLibrary,
  symbols: SymbolLibrary,
  zoneIds?: readonly Id[],
): ZoneFillOutcome {
  const steps = fillZoneSteps(project, footprints, symbols, zoneIds);
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
  }
}

function* fillZoneSteps(
  project: Project,
  footprints: FootprintLibrary,
  symbols: SymbolLibrary,
  zoneIds?: readonly Id[],
): Generator<{ done: number; total: number }, ZoneFillOutcome, void> {
  const flat = flattenPcb(project, footprints, symbols);
  const wanted = zoneIds ? new Set(zoneIds) : null;
  const ordered = project.pcb.zones.slice().sort((a, b) => (isStronger(a, b) ? -1 : 1));
  const fills: Record<Id, ZoneFill> = {};
  const reports: ZoneFillReport[] = [];
  const computed: Array<{ zone: PcbZone; shapes: PolyShape[] }> = [];
  let done = 0;
  for (const zone of ordered) {
    yield { done, total: ordered.length };
    done += 1;
    const stronger = computed
      .filter((entry) => entry.zone.layer === zone.layer)
      .map((entry) => ({ netId: entry.zone.netId, shapes: entry.shapes }));
    const recompute = !wanted || wanted.has(zone.id);
    if (!recompute && zone.fill) {
      // Keep the stored fill but still use it as an obstacle for weaker zones.
      computed.push({
        zone,
        shapes: zone.fill.polygons.map((polygon) => ({ outer: toFlatNm(polygon.outer), holes: polygon.holes.map((hole) => toFlatNm(hole)) })),
      });
      continue;
    }
    const result = fillOne(project, flat, zone, stronger);
    computed.push({ zone, shapes: result.polygons });
    const report: ZoneFillReport = {
      zoneId: zone.id,
      filled: result.polygons.length > 0,
      islands: result.polygons.length,
      removedIslands: result.removedIslands,
    };
    if (result.skipped) {
      report.skipped = result.skipped;
    }
    reports.push(report);
    fills[zone.id] = {
      polygons: result.polygons.map((polygon) => ({
        outer: fromFlatNm(polygon.outer),
        holes: polygon.holes.map((hole) => fromFlatNm(hole)),
      })),
      inputHash: zoneInputHash(project, zone, footprints, symbols),
      removedIslands: result.removedIslands,
    };
  }
  return { fills, reports };
}

/** Command that stores freshly computed fills in the PCB document. */
export function buildZoneFillCommand(project: Project, fills: Record<Id, ZoneFill>): BatchCommand {
  const commands: EditCommand[] = [];
  for (const zone of project.pcb.zones) {
    const fill = fills[zone.id];
    if (fill && stableStringify(fill) !== stableStringify(zone.fill ?? null)) {
      commands.push({ type: 'pcb.item.update', kind: 'zone', id: zone.id, changes: { fill } });
    }
  }
  return { type: 'batch', label: 'Bölgeleri yeniden doldur', commands };
}

/** True when at least one zone has no fill or a fill computed from other inputs. */
export function hasStaleZones(project: Project, footprints: FootprintLibrary, symbols: SymbolLibrary): boolean {
  return project.pcb.zones.some(
    (zone) => zone.netId !== null && (!zone.fill || zone.fill.inputHash !== zoneInputHash(project, zone, footprints, symbols)),
  );
}
