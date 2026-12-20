/**
 * Exact clearance checks for copper that is about to be added (manual routing
 * preview, autorouter validation). Uses the same shape kernel and the same
 * design rules as DRC, so a route accepted here is accepted by DRC.
 */
import {
  capsuleShape,
  circleShape,
  pointInPolygon,
  polyShapeClosest,
  shapeBBox,
  shapeClosest,
  pointSegmentClosest,
  segmentSegmentClosest,
  type RShape,
} from '../geometry/shapes';
import { COPPER_ORDER, copperLayerBit } from '../layers/layers';
import type { FlatItem, FlatPcb } from '../pcb/flatten';
import { mmToNm, nmToMm } from '../shared/units';
import type { CopperLayerId, DesignRules, Id, PcbTrack, PcbVia } from '../shared/types';

export type NewTrack = Omit<PcbTrack, 'id'>;
export type NewVia = Omit<PcbVia, 'id'>;

export interface ClearanceHit {
  /** 'copper' = too close to another net, 'edge' = too close to / outside the board edge, 'hole' = drill spacing. */
  kind: 'copper' | 'edge' | 'hole';
  /** Existing object that is too close (absent for edge hits). */
  item?: FlatItem;
  /** Measured boundary distance in millimetres (0 when touching or overlapping). */
  actual: number;
  required: number;
  /** Location in millimetres. */
  x: number;
  y: number;
}

/** Distance from a rounded shape to the board boundary; negative when the core is outside. */
export function edgeDistance(flat: FlatPcb, shape: RShape): { distance: number; x: number; y: number } {
  const rings = [flat.outline, ...flat.cutouts.map((cutout) => cutout.ring)];
  let bestSq = Infinity;
  let x = shape.pts[0] as number;
  let y = shape.pts[1] as number;
  const points = shape.pts.length >> 1;
  for (const ring of rings) {
    const count = ring.length >> 1;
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
      } else {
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
    }
  }
  const px = shape.pts[0] as number;
  const py = shape.pts[1] as number;
  const inside =
    flat.outline.length >= 6 &&
    pointInPolygon(flat.outline, px, py) &&
    !flat.cutouts.some((cutout) => pointInPolygon(cutout.ring, px, py));
  const distance = Math.sqrt(bestSq) - shape.r;
  return { distance: inside ? distance : -Math.abs(distance) - 1, x, y };
}

export interface ShapeCheck {
  shape: RShape;
  layerMask: number;
  netId: Id;
  /** Drill of the new object (vias), nanometres. */
  drill?: { x: number; y: number; diameter: number };
}

/**
 * All rule violations a new copper shape of net `netId` would create against
 * the existing board. `ignoreZones` skips stored zone fills (they are
 * regenerated after routing).
 */
export function checkShape(flat: FlatPcb, rules: DesignRules, check: ShapeCheck, ignoreZones = true): ClearanceHit[] {
  const hits: ClearanceHit[] = [];
  const clearance = mmToNm(rules.minClearance);
  const box = shapeBBox(check.shape);
  for (const index of flat.spatial.query(box, clearance)) {
    const item = flat.items[index] as FlatItem;
    if (item.netId === check.netId) {
      continue;
    }
    if ((item.layerMask & check.layerMask) !== 0) {
      if (item.kind === 'zone') {
        if (!ignoreZones) {
          const closest = polyShapeClosest(item.poly, check.shape, clearance);
          if (closest.distance < clearance) {
            hits.push({
              kind: 'copper',
              item,
              actual: nmToMm(Math.max(0, Math.round(closest.distance))),
              required: rules.minClearance,
              x: nmToMm(Math.round(closest.ax)),
              y: nmToMm(Math.round(closest.ay)),
            });
          }
        }
      } else if (item.shape) {
        const closest = shapeClosest(item.shape, check.shape);
        if (closest.distance < clearance) {
          hits.push({
            kind: 'copper',
            item,
            actual: nmToMm(Math.max(0, Math.round(closest.distance))),
            required: rules.minClearance,
            x: nmToMm(Math.round((closest.ax + closest.bx) / 2)),
            y: nmToMm(Math.round((closest.ay + closest.by) / 2)),
          });
        }
      }
    }
  }
  if (check.drill) {
    const minGap = mmToNm(rules.minHoleToHole);
    const reach = check.drill.diameter / 2 + minGap;
    const drillBox = {
      minX: check.drill.x - reach,
      minY: check.drill.y - reach,
      maxX: check.drill.x + reach,
      maxY: check.drill.y + reach,
    };
    for (const index of flat.spatial.query(drillBox, mmToNm(2))) {
      const item = flat.items[index] as FlatItem;
      if (item.kind === 'track' || item.kind === 'zone' || !item.drill) {
        continue;
      }
      const gap = Math.hypot(item.drill.x - check.drill.x, item.drill.y - check.drill.y) - item.drill.diameter / 2 - check.drill.diameter / 2;
      if (gap < minGap) {
        hits.push({
          kind: 'hole',
          item,
          actual: nmToMm(Math.max(0, Math.round(gap))),
          required: rules.minHoleToHole,
          x: nmToMm(check.drill.x),
          y: nmToMm(check.drill.y),
        });
      }
    }
  }
  if (flat.outline.length >= 6) {
    const edge = edgeDistance(flat, check.shape);
    const minEdge = mmToNm(rules.minCopperToEdge);
    if (edge.distance < minEdge) {
      hits.push({
        kind: 'edge',
        actual: nmToMm(Math.max(0, Math.round(edge.distance))),
        required: rules.minCopperToEdge,
        x: nmToMm(Math.round(edge.x)),
        y: nmToMm(Math.round(edge.y)),
      });
    }
  }
  return hits;
}

export function trackShape(track: NewTrack): RShape {
  return capsuleShape(mmToNm(track.x1), mmToNm(track.y1), mmToNm(track.x2), mmToNm(track.y2), mmToNm(track.width) / 2);
}

export function checkTrack(flat: FlatPcb, rules: DesignRules, track: NewTrack, ignoreZones = true): ClearanceHit[] {
  return checkShape(flat, rules, { shape: trackShape(track), layerMask: copperLayerBit(track.layer), netId: track.netId }, ignoreZones);
}

export function checkVia(flat: FlatPcb, rules: DesignRules, via: NewVia, ignoreZones = true): ClearanceHit[] {
  const x = mmToNm(via.x);
  const y = mmToNm(via.y);
  return checkShape(
    flat,
    rules,
    {
      shape: circleShape(x, y, mmToNm(via.diameter) / 2),
      layerMask: flat.stackupMask,
      netId: via.netId,
      drill: { x, y, diameter: mmToNm(via.drill) },
    },
    ignoreZones,
  );
}

/** Rule violations of the via's own dimensions. */
export function viaRuleProblems(rules: DesignRules, via: NewVia): string[] {
  const problems: string[] = [];
  if (via.drill >= via.diameter) {
    problems.push('drill_not_smaller_than_pad');
  }
  if (via.diameter < rules.minViaDiameter) {
    problems.push('diameter_below_minimum');
  }
  if (via.drill < rules.minViaDrill) {
    problems.push('drill_below_minimum');
  }
  if ((via.diameter - via.drill) / 2 < rules.minAnnularRing) {
    problems.push('annular_ring_below_minimum');
  }
  return problems;
}

/** Layers a copper item can be entered on when routing its net. */
export function itemLayers(item: FlatItem): CopperLayerId[] {
  return COPPER_ORDER.filter((layer) => (item.layerMask & copperLayerBit(layer)) !== 0);
}
