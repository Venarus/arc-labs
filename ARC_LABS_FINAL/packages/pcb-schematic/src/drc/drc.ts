/**
 * PCB design rule check (DRC).
 *
 * Every check works on exact copper geometry in integer nanometres (see
 * src/pcb/flatten.ts and src/geometry/shapes.ts) – never on rendered pixels.
 * A clean result means that none of the rules below was violated. It is NOT a
 * guarantee that the board can be manufactured or that it is electrically safe.
 */
import { netById } from '../connectivity/netDerivation';
import type { CheckObjectRef, Severity } from '../erc/erc';
import { validateFootprintDefinition, type FootprintLibrary } from '../footprints/registry';
import { outlineProblems, toFlatNm } from '../geometry/polygon';
import {
  coreClosest,
  pointInPolygon,
  pointSegmentClosest,
  rectShape,
  segmentSegmentClosest,
  shapeContainsPoint,
  type RShape,
} from '../geometry/shapes';
import { GridIndex } from '../geometry/spatialIndex';
import { footprintToBoard } from '../geometry/transform';
import { isSupportedStackup } from '../layers/layers';
import { translate, type MessageParams } from '../locales';
import { analyzeSteps, type CopperAnalysis } from '../pcb/connectivity';
import { describeItem, flattenPcb, type FlatItem, type FlatPcb } from '../pcb/flatten';
import { zoneInputHash } from '../copper-zones/zoneFill';
import type { TaskContext } from '../shared/errors';
import { hashString, stableStringify } from '../shared/ids';
import { mmToNm, nmToMm } from '../shared/units';
import type { Id, PcbLayerId, Project } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';

export type DrcRuleId =
  | 'DRC_SHORT'
  | 'DRC_CLEARANCE'
  | 'DRC_EDGE_CLEARANCE'
  | 'DRC_OUTSIDE_BOARD'
  | 'DRC_TRACK_WIDTH'
  | 'DRC_DRILL_SIZE'
  | 'DRC_ANNULAR_RING'
  | 'DRC_VIA_SIZE'
  | 'DRC_HOLE_TO_HOLE'
  | 'DRC_UNROUTED'
  | 'DRC_INVALID_LAYER'
  | 'DRC_COMPONENT_OVERLAP'
  | 'DRC_INVALID_OUTLINE'
  | 'DRC_INVALID_FOOTPRINT'
  | 'DRC_UNKNOWN_NET'
  | 'DRC_UNSUPPORTED_STACKUP'
  | 'DRC_ZONE_STALE'
  | 'DRC_ZONE_UNFILLED'
  | 'DRC_ZONE_ISLAND'
  | 'DRC_DANGLING_TRACK';

export const DRC_RULES: Record<DrcRuleId, { severity: Severity; messageKey: string }> = {
  DRC_SHORT: { severity: 'error', messageKey: 'drc.short' },
  DRC_CLEARANCE: { severity: 'error', messageKey: 'drc.clearance' },
  DRC_EDGE_CLEARANCE: { severity: 'error', messageKey: 'drc.edgeClearance' },
  DRC_OUTSIDE_BOARD: { severity: 'error', messageKey: 'drc.outsideBoard' },
  DRC_TRACK_WIDTH: { severity: 'error', messageKey: 'drc.trackWidth' },
  DRC_DRILL_SIZE: { severity: 'error', messageKey: 'drc.drillSize' },
  DRC_ANNULAR_RING: { severity: 'error', messageKey: 'drc.annularRing' },
  DRC_VIA_SIZE: { severity: 'error', messageKey: 'drc.viaSize' },
  DRC_HOLE_TO_HOLE: { severity: 'error', messageKey: 'drc.holeToHole' },
  DRC_UNROUTED: { severity: 'error', messageKey: 'drc.unrouted' },
  DRC_INVALID_LAYER: { severity: 'error', messageKey: 'drc.invalidLayer' },
  DRC_COMPONENT_OVERLAP: { severity: 'warning', messageKey: 'drc.componentOverlap' },
  DRC_INVALID_OUTLINE: { severity: 'error', messageKey: 'drc.invalidOutline' },
  DRC_INVALID_FOOTPRINT: { severity: 'error', messageKey: 'drc.invalidFootprint' },
  DRC_UNKNOWN_NET: { severity: 'error', messageKey: 'drc.unknownNet' },
  DRC_UNSUPPORTED_STACKUP: { severity: 'error', messageKey: 'drc.unsupportedStackup' },
  DRC_ZONE_STALE: { severity: 'error', messageKey: 'drc.zoneStale' },
  DRC_ZONE_UNFILLED: { severity: 'warning', messageKey: 'drc.zoneUnfilled' },
  DRC_ZONE_ISLAND: { severity: 'warning', messageKey: 'drc.zoneIsland' },
  DRC_DANGLING_TRACK: { severity: 'warning', messageKey: 'drc.danglingTrack' },
};

export interface DrcViolation {
  id: string;
  ruleId: DrcRuleId;
  severity: Severity;
  message: string;
  messageKey: string;
  params: MessageParams;
  objects: CheckObjectRef[];
  layer?: PcbLayerId;
  /** Millimetres on the board. */
  location?: { x: number; y: number };
  /** Measured value in millimetres. */
  actual?: number;
  /** Required minimum in millimetres. */
  required?: number;
}

export interface DrcResult {
  violations: DrcViolation[];
  errorCount: number;
  warningCount: number;
  unroutedCount: number;
  checkedObjects: number;
  disclaimer: string;
}

export interface DrcOptions {
  locale?: string;
  disabledRules?: readonly DrcRuleId[];
  maxViolations?: number;
}

function objectRef(item: FlatItem): CheckObjectRef {
  switch (item.kind) {
    case 'pad':
      return { kind: 'pad', id: item.footprintInstanceId, pinId: item.padNumber };
    case 'zone':
      return { kind: 'zone', id: item.zoneId };
    default:
      return { kind: item.kind, id: item.id };
  }
}

function layerOf(item: FlatItem): PcbLayerId | undefined {
  if (item.kind === 'track' || item.kind === 'zone') {
    return item.layer;
  }
  if (item.kind === 'pad' && item.smd) {
    return item.side === 'top' ? 'top_copper' : 'bottom_copper';
  }
  return undefined;
}

/** Distance from a rounded shape to a closed ring (boundary only), nanometres. */
function shapeRingDistance(shape: RShape, ring: readonly number[]): { distance: number; x: number; y: number } {
  const count = ring.length >> 1;
  let bestSq = Infinity;
  let x = 0;
  let y = 0;
  const points = shape.pts.length >> 1;
  for (let index = 0; index < count; index += 1) {
    const next = (index + 1) % count;
    const ax = ring[index * 2] as number;
    const ay = ring[index * 2 + 1] as number;
    const bx = ring[next * 2] as number;
    const by = ring[next * 2 + 1] as number;
    if (points === 1) {
      const closest = pointSegmentClosest(shape.pts[0] as number, shape.pts[1] as number, ax, ay, bx, by);
      if (closest.distSq < bestSq) {
        bestSq = closest.distSq;
        x = closest.x;
        y = closest.y;
      }
      continue;
    }
    const edges = points === 2 ? 1 : points;
    for (let edge = 0; edge < edges; edge += 1) {
      const e2 = (edge + 1) % points;
      const closest = segmentSegmentClosest(
        shape.pts[edge * 2] as number,
        shape.pts[edge * 2 + 1] as number,
        shape.pts[e2 * 2] as number,
        shape.pts[e2 * 2 + 1] as number,
        ax,
        ay,
        bx,
        by,
      );
      if (closest.distSq < bestSq) {
        bestSq = closest.distSq;
        x = closest.bx;
        y = closest.by;
      }
    }
  }
  return { distance: Math.sqrt(bestSq) - shape.r, x, y };
}

function ringRingDistance(a: readonly number[], b: readonly number[]): { distance: number; x: number; y: number } {
  let bestSq = Infinity;
  let x = 0;
  let y = 0;
  const countA = a.length >> 1;
  const countB = b.length >> 1;
  for (let i = 0; i < countA; i += 1) {
    const i2 = (i + 1) % countA;
    for (let j = 0; j < countB; j += 1) {
      const j2 = (j + 1) % countB;
      const closest = segmentSegmentClosest(
        a[i * 2] as number,
        a[i * 2 + 1] as number,
        a[i2 * 2] as number,
        a[i2 * 2 + 1] as number,
        b[j * 2] as number,
        b[j * 2 + 1] as number,
        b[j2 * 2] as number,
        b[j2 * 2 + 1] as number,
      );
      if (closest.distSq < bestSq) {
        bestSq = closest.distSq;
        x = closest.ax;
        y = closest.ay;
      }
    }
  }
  return { distance: Math.sqrt(bestSq), x, y };
}

export function* drcSteps(
  project: Project,
  footprints: FootprintLibrary,
  symbols: SymbolLibrary,
  options: DrcOptions = {},
): Generator<{ done: number; total: number; phase: string }, DrcResult, void> {
  const locale = options.locale ?? 'tr';
  const disabled = new Set(options.disabledRules ?? []);
  const limit = options.maxViolations ?? 5000;
  const { pcb } = project;
  const { rules } = pcb;
  const violations: DrcViolation[] = [];

  const report = (
    ruleId: DrcRuleId,
    params: MessageParams,
    objects: CheckObjectRef[],
    extra: { x?: number; y?: number; actualNm?: number; requiredNm?: number; layer?: PcbLayerId; severity?: Severity; messageKey?: string } = {},
  ): void => {
    if (disabled.has(ruleId) || violations.length >= limit) {
      return;
    }
    const rule = DRC_RULES[ruleId];
    const key = extra.messageKey ?? rule.messageKey;
    const fullParams: MessageParams = { ...params };
    if (extra.actualNm !== undefined) {
      fullParams.actual = nmToMm(Math.round(extra.actualNm)).toFixed(3);
    }
    if (extra.requiredNm !== undefined) {
      fullParams.required = nmToMm(Math.round(extra.requiredNm)).toFixed(3);
    }
    const violation: DrcViolation = {
      id: `${ruleId}:${hashString(stableStringify({ key, objects, x: extra.x ?? null, y: extra.y ?? null }))}`,
      ruleId,
      severity: extra.severity ?? rule.severity,
      message: translate(key, fullParams, locale),
      messageKey: key,
      params: fullParams,
      objects,
    };
    if (extra.x !== undefined && extra.y !== undefined) {
      violation.location = { x: nmToMm(Math.round(extra.x)), y: nmToMm(Math.round(extra.y)) };
    }
    if (extra.actualNm !== undefined) {
      violation.actual = nmToMm(Math.round(extra.actualNm));
    }
    if (extra.requiredNm !== undefined) {
      violation.required = nmToMm(Math.round(extra.requiredNm));
    }
    if (extra.layer) {
      violation.layer = extra.layer;
    }
    violations.push(violation);
  };

  // --- board outline and stackup ---------------------------------------------------
  const outlineIssues = outlineProblems(pcb.board.outline);
  for (const problem of outlineIssues) {
    report('DRC_INVALID_OUTLINE', { detail: translate(`drc.detail.${problem}`, {}, locale) }, [{ kind: 'board', id: pcb.id }]);
  }
  const outlineValid = outlineIssues.length === 0;
  if (!isSupportedStackup(pcb.stackup)) {
    report('DRC_UNSUPPORTED_STACKUP', { layers: pcb.stackup.copperLayers.join(', ') }, [{ kind: 'board', id: pcb.id }]);
  }
  if (!(pcb.board.thickness > 0)) {
    report('DRC_INVALID_OUTLINE', { detail: translate('drc.detail.thickness', {}, locale) }, [{ kind: 'board', id: pcb.id }]);
  }

  const flat: FlatPcb = flattenPcb(project, footprints, symbols);
  const total = flat.items.length * 3 + 10;
  yield { done: 1, total, phase: 'outline' };

  for (const cutout of flat.cutouts) {
    const source = pcb.board.cutouts.find((entry) => entry.id === cutout.id);
    const problems = source ? outlineProblems(source.points) : [];
    for (const problem of problems) {
      report('DRC_INVALID_OUTLINE', { detail: translate(`drc.detail.${problem}`, {}, locale) }, [{ kind: 'cutout', id: cutout.id }]);
    }
    if (outlineValid && problems.length === 0) {
      const insideAll = (() => {
        for (let index = 0; index < cutout.ring.length; index += 2) {
          if (!pointInPolygon(flat.outline, cutout.ring[index] as number, cutout.ring[index + 1] as number)) {
            return false;
          }
        }
        return true;
      })();
      if (!insideAll) {
        report('DRC_INVALID_OUTLINE', { detail: translate('drc.detail.cutout_outside', {}, locale) }, [{ kind: 'cutout', id: cutout.id }], {
          x: cutout.ring[0] as number,
          y: cutout.ring[1] as number,
        });
      }
    }
  }

  // --- footprint definitions ---------------------------------------------------------
  for (const issue of flat.issues) {
    report('DRC_INVALID_FOOTPRINT', { detail: translate(`drc.detail.${issue.kind}`, { detail: issue.detail }, locale) }, [
      { kind: 'footprint', id: issue.footprintInstanceId },
    ]);
  }
  const checkedDefinitions = new Set<string>();
  for (const [instanceId, definition] of flat.footprintDefinitions) {
    if (checkedDefinitions.has(definition.id)) {
      continue;
    }
    checkedDefinitions.add(definition.id);
    const issues = validateFootprintDefinition(definition);
    if (issues.length > 0) {
      const first = issues[0];
      report(
        'DRC_INVALID_FOOTPRINT',
        { detail: `${definition.id}: ${first?.path ?? ''} ${first?.message ?? ''}` },
        [{ kind: 'footprint', id: instanceId }],
      );
    }
  }

  // --- single object rules ---------------------------------------------------------------
  const minTrack = mmToNm(rules.minTrackWidth);
  const minClearance = mmToNm(rules.minClearance);
  const minHole = mmToNm(rules.minHoleDiameter);
  const minRing = mmToNm(rules.minAnnularRing);
  const minEdge = mmToNm(rules.minCopperToEdge);
  const netExists = (netId: Id | null): boolean => netId !== null && netById(project.nets, netId) !== undefined;
  const netName = (netId: Id | null): string => (netId ? (netById(project.nets, netId)?.name ?? netId) : '-');

  for (const track of flat.tracks) {
    const midX = (mmToNm(track.track.x1) + mmToNm(track.track.x2)) / 2;
    const midY = (mmToNm(track.track.y1) + mmToNm(track.track.y2)) / 2;
    const width = mmToNm(track.track.width);
    if (width < minTrack) {
      report('DRC_TRACK_WIDTH', {}, [objectRef(track)], { x: midX, y: midY, actualNm: width, requiredNm: minTrack, layer: track.layer });
    }
    if (track.layerMask === 0) {
      report('DRC_INVALID_LAYER', { layer: translate(`layer.${track.layer}`, {}, locale) }, [objectRef(track)], { x: midX, y: midY, layer: track.layer });
    }
    if (!netExists(track.netId)) {
      report('DRC_UNKNOWN_NET', { object: translate('drc.object.track', {}, locale) }, [objectRef(track)], { x: midX, y: midY, layer: track.layer });
    }
  }
  for (const via of flat.vias) {
    const diameter = mmToNm(via.via.diameter);
    const drill = mmToNm(via.via.drill);
    const at = { x: via.drill.x, y: via.drill.y };
    if (drill >= diameter || drill <= 0) {
      report('DRC_VIA_SIZE', {}, [objectRef(via)], { ...at, actualNm: diameter, requiredNm: drill, messageKey: 'drc.viaDrillTooLarge' });
    } else {
      if (diameter < mmToNm(rules.minViaDiameter)) {
        report('DRC_VIA_SIZE', {}, [objectRef(via)], { ...at, actualNm: diameter, requiredNm: mmToNm(rules.minViaDiameter) });
      }
      if (drill < mmToNm(rules.minViaDrill)) {
        report('DRC_DRILL_SIZE', { object: translate('drc.object.via', {}, locale) }, [objectRef(via)], {
          ...at,
          actualNm: drill,
          requiredNm: mmToNm(rules.minViaDrill),
        });
      }
      if ((diameter - drill) / 2 < minRing) {
        report('DRC_ANNULAR_RING', { object: translate('drc.object.via', {}, locale) }, [objectRef(via)], {
          ...at,
          actualNm: (diameter - drill) / 2,
          requiredNm: minRing,
        });
      }
    }
    if (!netExists(via.netId)) {
      report('DRC_UNKNOWN_NET', { object: translate('drc.object.via', {}, locale) }, [objectRef(via)], at);
    }
  }
  for (const pad of flat.pads) {
    const at = { x: pad.x, y: pad.y };
    if (pad.smd && pad.layerMask === 0) {
      report('DRC_INVALID_LAYER', { layer: translate(pad.side === 'top' ? 'layer.top_copper' : 'layer.bottom_copper', {}, locale) }, [objectRef(pad)], at);
    }
    if (pad.drill) {
      if (pad.drill.diameter < minHole) {
        report('DRC_DRILL_SIZE', { object: describeItem(pad) }, [objectRef(pad)], { ...at, actualNm: pad.drill.diameter, requiredNm: minHole });
      }
      if (pad.drill.plated) {
        const ring = (mmToNm(Math.min(pad.pad.width, pad.pad.height)) - pad.drill.diameter) / 2;
        if (ring < minRing) {
          report('DRC_ANNULAR_RING', { object: describeItem(pad) }, [objectRef(pad)], { ...at, actualNm: ring, requiredNm: minRing });
        }
      }
    }
  }
  for (const hole of flat.holes) {
    if (hole.drill.diameter < minHole) {
      report('DRC_DRILL_SIZE', { object: translate('drc.object.hole', {}, locale) }, [objectRef(hole)], {
        x: hole.drill.x,
        y: hole.drill.y,
        actualNm: hole.drill.diameter,
        requiredNm: minHole,
      });
    }
  }
  for (const zone of pcb.zones) {
    const first = zone.outline[0];
    const at = first ? { x: mmToNm(first.x), y: mmToNm(first.y) } : {};
    const ref: CheckObjectRef = { kind: 'zone', id: zone.id };
    if (!pcb.stackup.copperLayers.includes(zone.layer)) {
      report('DRC_INVALID_LAYER', { layer: translate(`layer.${zone.layer}`, {}, locale) }, [ref], { ...at, layer: zone.layer });
      continue;
    }
    if (outlineProblems(zone.outline).length > 0) {
      report('DRC_ZONE_UNFILLED', {}, [ref], { ...at, layer: zone.layer, severity: 'error', messageKey: 'drc.zoneInvalidOutline' });
      continue;
    }
    if (zone.netId === null) {
      report('DRC_ZONE_UNFILLED', {}, [ref], { ...at, layer: zone.layer, messageKey: 'drc.zoneNoNet' });
      continue;
    }
    if (!netExists(zone.netId)) {
      report('DRC_UNKNOWN_NET', { object: translate('drc.object.zone', {}, locale) }, [ref], { ...at, layer: zone.layer });
      continue;
    }
    if (!zone.fill) {
      report('DRC_ZONE_UNFILLED', { net: netName(zone.netId) }, [ref], { ...at, layer: zone.layer });
      continue;
    }
    if (zone.fill.inputHash !== zoneInputHash(project, zone, footprints, symbols)) {
      report('DRC_ZONE_STALE', { net: netName(zone.netId) }, [ref], { ...at, layer: zone.layer });
    }
    if (zone.fill.polygons.length === 0) {
      report('DRC_ZONE_UNFILLED', { net: netName(zone.netId) }, [ref], { ...at, layer: zone.layer, messageKey: 'drc.zoneEmpty' });
    }
    if (zone.fill.removedIslands > 0) {
      report('DRC_ZONE_ISLAND', { count: zone.fill.removedIslands, net: netName(zone.netId) }, [ref], { ...at, layer: zone.layer });
    }
  }
  yield { done: flat.items.length, total, phase: 'objects' };

  // --- board edge -------------------------------------------------------------------------------
  if (outlineValid) {
    const rings = [flat.outline, ...flat.cutouts.map((cutout) => cutout.ring)];
    let processed = 0;
    for (const item of flat.items) {
      processed += 1;
      if (processed % 128 === 0) {
        yield { done: flat.items.length + processed, total, phase: 'edge' };
      }
      if (item.kind === 'zone') {
        let best = { distance: Infinity, x: 0, y: 0 };
        for (const ring of rings) {
          for (const zoneRing of [item.poly.outer, ...item.poly.holes]) {
            const candidate = ringRingDistance(zoneRing, ring);
            if (candidate.distance < best.distance) {
              best = candidate;
            }
          }
        }
        if (best.distance < minEdge - 1) {
          report('DRC_EDGE_CLEARANCE', { object: translate('drc.object.zone', {}, locale) }, [objectRef(item)], {
            x: best.x,
            y: best.y,
            actualNm: best.distance,
            requiredNm: minEdge,
            layer: item.layer,
          });
        }
        continue;
      }
      const shape = item.shape;
      const centreX = item.kind === 'pad' ? item.x : item.kind === 'track' ? (shape?.pts[0] as number) : item.drill.x;
      const centreY = item.kind === 'pad' ? item.y : item.kind === 'track' ? (shape?.pts[1] as number) : item.drill.y;
      const inside =
        pointInPolygon(flat.outline, centreX, centreY) &&
        !flat.cutouts.some((cutout) => pointInPolygon(cutout.ring, centreX, centreY));
      if (!inside) {
        report('DRC_OUTSIDE_BOARD', { object: describeItem(item) }, [objectRef(item)], { x: centreX, y: centreY, layer: layerOf(item) });
        continue;
      }
      if (!shape || item.layerMask === 0) {
        continue;
      }
      let best = { distance: Infinity, x: 0, y: 0 };
      for (const ring of rings) {
        const candidate = shapeRingDistance(shape, ring);
        if (candidate.distance < best.distance) {
          best = candidate;
        }
      }
      if (best.distance < minEdge) {
        report('DRC_EDGE_CLEARANCE', { object: describeItem(item) }, [objectRef(item)], {
          x: best.x,
          y: best.y,
          actualNm: Math.max(0, best.distance),
          requiredNm: minEdge,
          layer: layerOf(item),
        });
      }
    }
  }

  // --- copper to copper -----------------------------------------------------------------------------
  const analysisSteps = analyzeSteps(flat, minClearance);
  let analysis: CopperAnalysis;
  for (;;) {
    const step = analysisSteps.next();
    if (step.done) {
      analysis = step.value;
      break;
    }
    yield { done: flat.items.length * 2 + step.value, total, phase: 'copper' };
  }
  for (const pair of analysis.nearPairs) {
    const a = flat.items[pair.a] as FlatItem;
    const b = flat.items[pair.b] as FlatItem;
    const params = { a: describeItem(a), b: describeItem(b), netA: netName(a.netId), netB: netName(b.netId) };
    const layer = layerOf(a) ?? layerOf(b);
    if (pair.distance <= 0) {
      report('DRC_SHORT', params, [objectRef(a), objectRef(b)], { x: pair.x, y: pair.y, actualNm: 0, requiredNm: minClearance, layer });
    } else {
      report('DRC_CLEARANCE', params, [objectRef(a), objectRef(b)], {
        x: pair.x,
        y: pair.y,
        actualNm: pair.distance,
        requiredNm: minClearance,
        layer,
      });
    }
  }

  // --- unrouted connections ---------------------------------------------------------------------------
  for (const line of analysis.ratsnest) {
    const from = flat.pads.find((pad) => pad.id === line.fromPadId);
    const to = flat.pads.find((pad) => pad.id === line.toPadId);
    report(
      'DRC_UNROUTED',
      { net: netName(line.netId), a: from ? describeItem(from) : '?', b: to ? describeItem(to) : '?' },
      [{ kind: 'net', id: line.netId }, ...(from ? [objectRef(from)] : []), ...(to ? [objectRef(to)] : [])],
      { x: mmToNm((line.x1 + line.x2) / 2), y: mmToNm((line.y1 + line.y2) / 2) },
    );
  }

  // --- dangling track ends ------------------------------------------------------------------------------
  for (const track of flat.tracks) {
    if (track.layerMask === 0) {
      continue;
    }
    const ends: Array<[number, number]> = [
      [mmToNm(track.track.x1), mmToNm(track.track.y1)],
      [mmToNm(track.track.x2), mmToNm(track.track.y2)],
    ];
    for (const [x, y] of ends) {
      let attached = false;
      for (const otherIndex of flat.spatial.queryPoint(x, y, 0)) {
        const other = flat.items[otherIndex] as FlatItem;
        if (other.index === track.index || other.netId !== track.netId || (other.layerMask & track.layerMask) === 0) {
          continue;
        }
        if (other.kind === 'zone') {
          attached = pointInPolygon(other.poly.outer, x, y) && !other.poly.holes.some((hole) => pointInPolygon(hole, x, y));
        } else if (other.shape) {
          attached = shapeContainsPoint(other.shape, x, y);
        }
        if (attached) {
          break;
        }
      }
      if (!attached) {
        report('DRC_DANGLING_TRACK', { net: netName(track.netId) }, [objectRef(track)], { x, y, layer: track.layer });
      }
    }
  }

  // --- hole to hole ----------------------------------------------------------------------------------------
  const minHoleGap = mmToNm(rules.minHoleToHole);
  const drills: Array<{ item: FlatItem; x: number; y: number; r: number }> = [];
  for (const item of flat.items) {
    if (item.kind !== 'track' && item.kind !== 'zone' && item.drill) {
      drills.push({ item, x: item.drill.x, y: item.drill.y, r: item.drill.diameter / 2 });
    }
  }
  const drillIndex = new GridIndex(mmToNm(3));
  drills.forEach((drill, index) => {
    drillIndex.insert(index, { minX: drill.x - drill.r, minY: drill.y - drill.r, maxX: drill.x + drill.r, maxY: drill.y + drill.r });
  });
  drills.forEach((drill, index) => {
    const box = { minX: drill.x - drill.r, minY: drill.y - drill.r, maxX: drill.x + drill.r, maxY: drill.y + drill.r };
    for (const otherIndex of drillIndex.query(box, minHoleGap)) {
      if (otherIndex <= index) {
        continue;
      }
      const other = drills[otherIndex] as (typeof drills)[number];
      const gap = Math.hypot(drill.x - other.x, drill.y - other.y) - drill.r - other.r;
      if (gap < minHoleGap) {
        report('DRC_HOLE_TO_HOLE', { a: describeItem(drill.item), b: describeItem(other.item) }, [objectRef(drill.item), objectRef(other.item)], {
          x: (drill.x + other.x) / 2,
          y: (drill.y + other.y) / 2,
          actualNm: Math.max(0, gap),
          requiredNm: minHoleGap,
        });
      }
    }
  });

  // --- courtyards -----------------------------------------------------------------------------------------------
  const courtyards: Array<{ id: Id; side: string; shape: RShape; reference: string }> = [];
  for (const instance of pcb.footprints) {
    const definition = flat.footprintDefinitions.get(instance.id);
    if (!definition) {
      continue;
    }
    const box = definition.courtyard;
    const centre = footprintToBoard((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, instance);
    const component = project.components.find((entry) => entry.id === instance.componentId);
    courtyards.push({
      id: instance.id,
      side: definition.mounting === 'smd' ? instance.side : 'both',
      shape: rectShape(mmToNm(centre.x), mmToNm(centre.y), mmToNm(box.maxX - box.minX), mmToNm(box.maxY - box.minY), instance.rotation),
      reference: component?.reference ?? '?',
    });
  }
  for (let i = 0; i < courtyards.length; i += 1) {
    const a = courtyards[i] as (typeof courtyards)[number];
    for (let j = i + 1; j < courtyards.length; j += 1) {
      const b = courtyards[j] as (typeof courtyards)[number];
      if (a.side !== 'both' && b.side !== 'both' && a.side !== b.side) {
        continue;
      }
      const closest = coreClosest(a.shape.pts, b.shape.pts);
      if (closest.distance <= 0) {
        report('DRC_COMPONENT_OVERLAP', { a: a.reference, b: b.reference }, [
          { kind: 'footprint', id: a.id },
          { kind: 'footprint', id: b.id },
        ], { x: closest.ax, y: closest.ay });
      }
    }
  }
  yield { done: total, total, phase: 'done' };

  violations.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'error' ? -1 : 1;
    }
    return a.ruleId === b.ruleId ? (a.id < b.id ? -1 : 1) : a.ruleId < b.ruleId ? -1 : 1;
  });
  return {
    violations,
    errorCount: violations.filter((violation) => violation.severity === 'error').length,
    warningCount: violations.filter((violation) => violation.severity === 'warning').length,
    unroutedCount: analysis.ratsnest.length,
    checkedObjects: flat.items.length,
    disclaimer: translate('drc.disclaimer', {}, locale),
  };
}

/** Synchronous DRC. */
export function runDrc(project: Project, footprints: FootprintLibrary, symbols: SymbolLibrary, options: DrcOptions = {}): DrcResult {
  const steps = drcSteps(project, footprints, symbols, options);
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
  }
}

/** Cancellable DRC that reports progress; intended for worker threads. */
export async function runDrcAsync(
  project: Project,
  footprints: FootprintLibrary,
  symbols: SymbolLibrary,
  options: DrcOptions,
  context: TaskContext,
): Promise<DrcResult> {
  const steps = drcSteps(project, footprints, symbols, options);
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
    context.reportProgress(step.value.done, step.value.total, step.value.phase);
    await context.checkpoint();
  }
}

/** Convenience for callers that only have millimetre points (used by tests and the measure tool). */
export function ringFromPoints(points: ReadonlyArray<{ x: number; y: number }>): number[] {
  return toFlatNm(points);
}
