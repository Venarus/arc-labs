/** Picking for the PCB editor (geometric; never used to decide connectivity). */
import { pointInPolygon, pointSegmentClosest, pointShapeDistance } from '../geometry/shapes';
import { copperLayerBit, type LayerViewState } from '../layers/layers';
import { mmToNm } from '../shared/units';
import type { PcbDocument, SelectionItem, Vec2 } from '../shared/types';
import type { FlatItem, FlatPcb } from './flatten';

function layerVisible(item: FlatItem, layers: LayerViewState, flat: FlatPcb): boolean {
  return flat.copperLayers.some((layer) => layers.visible[layer] && (item.layerMask & copperLayerBit(layer)) !== 0);
}

/**
 * Object under `point`. Preference: via, track on the active layer, other
 * tracks, footprint (through one of its pads or its courtyard), hole, text,
 * cutout edge, zone edge.
 */
export function hitTestPcb(
  flat: FlatPcb,
  pcb: PcbDocument,
  point: Vec2,
  toleranceMm: number,
  layers: LayerViewState,
): SelectionItem | null {
  const x = mmToNm(point.x);
  const y = mmToNm(point.y);
  const tolerance = mmToNm(toleranceMm);
  const activeBit = copperLayerBit(layers.active);
  let best: { item: SelectionItem; score: number } | null = null;
  const consider = (item: SelectionItem, score: number): void => {
    if (!best || score < best.score) {
      best = { item, score };
    }
  };
  for (const index of flat.spatial.queryPoint(x, y, tolerance)) {
    const item = flat.items[index] as FlatItem;
    if (item.kind === 'zone') {
      continue;
    }
    if (item.kind === 'hole') {
      if (Math.hypot(item.drill.x - x, item.drill.y - y) <= Math.max(item.drill.diameter, mmToNm(item.hole.padDiameter)) / 2 + tolerance) {
        consider({ kind: 'hole', id: item.id }, 3);
      }
      continue;
    }
    if (!item.shape) {
      if (item.kind === 'pad' && item.drill && Math.hypot(item.drill.x - x, item.drill.y - y) <= item.drill.diameter / 2 + tolerance) {
        consider({ kind: 'footprint', id: item.footprintInstanceId }, 4);
      }
      continue;
    }
    const distance = pointShapeDistance(item.shape, x, y);
    if (distance > tolerance) {
      continue;
    }
    if (item.kind === 'via') {
      consider({ kind: 'via', id: item.id }, 0);
    } else if (item.kind === 'track') {
      if (layerVisible(item, layers, flat)) {
        consider({ kind: 'track', id: item.id }, (item.layerMask & activeBit) !== 0 ? 1 : 2);
      }
    } else if (item.kind === 'pad') {
      consider({ kind: 'footprint', id: item.footprintInstanceId }, 4);
    }
  }
  if (best) {
    return (best as { item: SelectionItem }).item;
  }
  // Footprint bodies (courtyard rectangle in footprint space).
  for (const instance of pcb.footprints) {
    const definition = flat.footprintDefinitions.get(instance.id);
    if (!definition) {
      continue;
    }
    const angle = (instance.rotation * Math.PI) / 180;
    const dx = point.x - instance.x;
    const dy = point.y - instance.y;
    let localX = dx * Math.cos(angle) - dy * Math.sin(angle);
    const localY = dx * Math.sin(angle) + dy * Math.cos(angle);
    if (instance.side === 'bottom') {
      localX = -localX;
    }
    const box = definition.courtyard;
    if (localX >= box.minX && localX <= box.maxX && localY >= box.minY && localY <= box.maxY) {
      return { kind: 'footprint', id: instance.id };
    }
  }
  for (const text of pcb.texts) {
    const half = Math.max(1, text.text.length * text.size * 0.5);
    if (Math.abs(point.x - text.x) <= half && Math.abs(point.y - text.y) <= text.size) {
      return { kind: 'pcbText', id: text.id };
    }
  }
  const nearRing = (points: readonly Vec2[]): boolean => {
    for (let index = 0; index < points.length; index += 1) {
      const a = points[index] as Vec2;
      const b = points[(index + 1) % points.length] as Vec2;
      if (Math.sqrt(pointSegmentClosest(point.x, point.y, a.x, a.y, b.x, b.y).distSq) <= toleranceMm) {
        return true;
      }
    }
    return false;
  };
  for (const cutout of pcb.board.cutouts) {
    if (nearRing(cutout.points)) {
      return { kind: 'cutout', id: cutout.id };
    }
  }
  for (const zone of pcb.zones) {
    if (layers.visible[zone.layer] && nearRing(zone.outline)) {
      return { kind: 'zone', id: zone.id };
    }
  }
  return null;
}

/** Objects whose reference point lies inside a rectangle (box selection). */
export function pcbItemsInRect(
  flat: FlatPcb,
  pcb: PcbDocument,
  rect: { minX: number; minY: number; maxX: number; maxY: number },
): SelectionItem[] {
  const inside = (x: number, y: number): boolean => x >= rect.minX && x <= rect.maxX && y >= rect.minY && y <= rect.maxY;
  const result: SelectionItem[] = [];
  for (const instance of pcb.footprints) {
    if (inside(instance.x, instance.y)) {
      result.push({ kind: 'footprint', id: instance.id });
    }
  }
  for (const track of pcb.tracks) {
    if (inside(track.x1, track.y1) && inside(track.x2, track.y2)) {
      result.push({ kind: 'track', id: track.id });
    }
  }
  for (const via of pcb.vias) {
    if (inside(via.x, via.y)) {
      result.push({ kind: 'via', id: via.id });
    }
  }
  for (const hole of pcb.holes) {
    if (inside(hole.x, hole.y)) {
      result.push({ kind: 'hole', id: hole.id });
    }
  }
  for (const text of pcb.texts) {
    if (inside(text.x, text.y)) {
      result.push({ kind: 'pcbText', id: text.id });
    }
  }
  for (const zone of pcb.zones) {
    if (zone.outline.every((point) => inside(point.x, point.y))) {
      result.push({ kind: 'zone', id: zone.id });
    }
  }
  void flat;
  return result;
}

/** True when the point is on the board (inside the outline, outside every cutout). */
export function pointOnBoard(flat: FlatPcb, point: Vec2): boolean {
  const x = mmToNm(point.x);
  const y = mmToNm(point.y);
  return flat.outline.length >= 6 && pointInPolygon(flat.outline, x, y) && !flat.cutouts.some((cutout) => pointInPolygon(cutout.ring, x, y));
}
