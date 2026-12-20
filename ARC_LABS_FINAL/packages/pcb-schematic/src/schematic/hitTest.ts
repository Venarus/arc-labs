/**
 * Hit testing for the schematic editor. Purely geometric and only used for
 * picking and snapping – it never decides electrical connectivity.
 */
import { pointSegmentClosest } from '../geometry/shapes';
import { pinKey } from '../shared/ids';
import type { SelectionItem, Vec2 } from '../shared/types';
import { placedBounds, type PlacedPin, type SymbolLibrary } from '../symbols/registry';
import { wirePolyline, type SheetIndex } from './model';

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function inside(rect: Rect, point: Vec2, margin = 0): boolean {
  return (
    point.x >= rect.minX - margin &&
    point.x <= rect.maxX + margin &&
    point.y >= rect.minY - margin &&
    point.y <= rect.maxY + margin
  );
}

export function textBounds(item: { x: number; y: number; text: string; size: number }): Rect {
  const lines = item.text.split('\n');
  const longest = Math.max(1, ...lines.map((line) => line.length));
  return {
    minX: item.x,
    minY: item.y - item.size,
    maxX: item.x + longest * item.size * 0.6,
    maxY: item.y + (lines.length - 1) * item.size * 1.3 + item.size * 0.3,
  };
}

export function labelBounds(label: { x: number; y: number; name: string }): Rect {
  const width = Math.max(2, label.name.length * 1.1 + 2.5);
  return { minX: label.x - 0.8, minY: label.y - 2.6, maxX: label.x + width, maxY: label.y + 0.8 };
}

export function portBounds(port: { x: number; y: number }): Rect {
  return { minX: port.x - 2.6, minY: port.y - 4.2, maxX: port.x + 2.6, maxY: port.y + 4.2 };
}

/** Topmost selectable object under `point`, or null. Small objects win over large ones. */
export function hitTestSheet(index: SheetIndex, library: SymbolLibrary, point: Vec2, tolerance: number): SelectionItem | null {
  const { sheet } = index;
  for (const junction of sheet.junctions) {
    if (Math.hypot(junction.x - point.x, junction.y - point.y) <= Math.max(tolerance, 0.9)) {
      return { kind: 'junction', id: junction.id };
    }
  }
  for (const marker of sheet.noConnects) {
    const placed = index.pins.get(pinKey(marker.componentId, marker.pinId));
    if (placed && Math.hypot(placed.x - point.x, placed.y - point.y) <= Math.max(tolerance, 1)) {
      return { kind: 'noConnect', id: marker.id };
    }
  }
  for (const port of sheet.powerPorts) {
    if (inside(portBounds(port), point, tolerance * 0.5)) {
      return { kind: 'port', id: port.id };
    }
  }
  for (const label of sheet.labels) {
    if (inside(labelBounds(label), point, tolerance * 0.5)) {
      return { kind: 'label', id: label.id };
    }
  }
  let bestWire: { id: string; distance: number } | null = null;
  for (const wire of sheet.wires) {
    const polyline = wirePolyline(index, wire);
    if (!polyline) {
      continue;
    }
    for (let segment = 0; segment + 1 < polyline.length; segment += 1) {
      const a = polyline[segment] as Vec2;
      const b = polyline[segment + 1] as Vec2;
      const distance = Math.sqrt(pointSegmentClosest(point.x, point.y, a.x, a.y, b.x, b.y).distSq);
      if (distance <= tolerance && (!bestWire || distance < bestWire.distance)) {
        bestWire = { id: wire.id, distance };
      }
    }
  }
  if (bestWire) {
    return { kind: 'wire', id: bestWire.id };
  }
  for (const text of sheet.texts) {
    if (inside(textBounds(text), point, tolerance * 0.5)) {
      return { kind: 'text', id: text.id };
    }
  }
  // Symbols: prefer the smallest body that contains the point.
  let bestSymbol: { id: string; area: number } | null = null;
  for (const symbol of sheet.symbols) {
    const definition = library.getSymbol(symbol.symbolId);
    const unit = definition?.units[symbol.unit];
    if (!unit) {
      continue;
    }
    const bounds = placedBounds(symbol, unit, false);
    if (inside(bounds, point, tolerance * 0.5)) {
      const area = (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
      if (!bestSymbol || area < bestSymbol.area) {
        bestSymbol = { id: symbol.id, area };
      }
    }
  }
  return bestSymbol ? { kind: 'symbol', id: bestSymbol.id } : null;
}

/** Objects fully inside (contain) or touching (touch) a rectangle. */
export function itemsInRect(index: SheetIndex, library: SymbolLibrary, rect: Rect, mode: 'contain' | 'touch'): SelectionItem[] {
  const { sheet } = index;
  const result: SelectionItem[] = [];
  const accept = (bounds: Rect): boolean =>
    mode === 'contain'
      ? bounds.minX >= rect.minX && bounds.maxX <= rect.maxX && bounds.minY >= rect.minY && bounds.maxY <= rect.maxY
      : bounds.minX <= rect.maxX && bounds.maxX >= rect.minX && bounds.minY <= rect.maxY && bounds.maxY >= rect.minY;
  for (const symbol of sheet.symbols) {
    const unit = library.getSymbol(symbol.symbolId)?.units[symbol.unit];
    if (unit && accept(placedBounds(symbol, unit, true))) {
      result.push({ kind: 'symbol', id: symbol.id });
    }
  }
  for (const wire of sheet.wires) {
    const polyline = wirePolyline(index, wire);
    if (!polyline) {
      continue;
    }
    const bounds: Rect = {
      minX: Math.min(...polyline.map((point) => point.x)),
      minY: Math.min(...polyline.map((point) => point.y)),
      maxX: Math.max(...polyline.map((point) => point.x)),
      maxY: Math.max(...polyline.map((point) => point.y)),
    };
    if (accept(bounds)) {
      result.push({ kind: 'wire', id: wire.id });
    }
  }
  for (const junction of sheet.junctions) {
    if (inside(rect, junction)) {
      result.push({ kind: 'junction', id: junction.id });
    }
  }
  for (const label of sheet.labels) {
    if (accept(labelBounds(label))) {
      result.push({ kind: 'label', id: label.id });
    }
  }
  for (const port of sheet.powerPorts) {
    if (accept(portBounds(port))) {
      result.push({ kind: 'port', id: port.id });
    }
  }
  for (const text of sheet.texts) {
    if (accept(textBounds(text))) {
      result.push({ kind: 'text', id: text.id });
    }
  }
  return result;
}

export function findPinAt(index: SheetIndex, point: Vec2, tolerance: number): PlacedPin | null {
  let best: PlacedPin | null = null;
  let bestDistance = tolerance;
  for (const placed of index.pins.values()) {
    const distance = Math.hypot(placed.x - point.x, placed.y - point.y);
    if (distance <= bestDistance) {
      best = placed;
      bestDistance = distance;
    }
  }
  return best;
}

export interface SnapResult {
  point: Vec2;
  /** What the point snapped onto; 'grid' when nothing electrical is nearby. */
  target: 'pin' | 'junction' | 'port' | 'label' | 'wire_end' | 'wire' | 'grid';
}

/**
 * Snap position for the wire tool: connection points first, then wire bodies
 * (projected onto the segment and the grid), then the grid.
 */
export function snapForWire(index: SheetIndex, point: Vec2, tolerance: number, grid: number): SnapResult {
  const pin = findPinAt(index, point, tolerance);
  if (pin) {
    return { point: { x: pin.x, y: pin.y }, target: 'pin' };
  }
  for (const junction of index.sheet.junctions) {
    if (Math.hypot(junction.x - point.x, junction.y - point.y) <= tolerance) {
      return { point: { x: junction.x, y: junction.y }, target: 'junction' };
    }
  }
  for (const port of index.sheet.powerPorts) {
    if (Math.hypot(port.x - point.x, port.y - point.y) <= tolerance) {
      return { point: { x: port.x, y: port.y }, target: 'port' };
    }
  }
  for (const label of index.sheet.labels) {
    if (Math.hypot(label.x - point.x, label.y - point.y) <= tolerance) {
      return { point: { x: label.x, y: label.y }, target: 'label' };
    }
  }
  for (const wire of index.sheet.wires) {
    for (const end of [wire.start, wire.end]) {
      if (end.kind === 'free' && Math.hypot(end.x - point.x, end.y - point.y) <= tolerance) {
        return { point: { x: end.x, y: end.y }, target: 'wire_end' };
      }
    }
  }
  const snapped = { x: Math.round(point.x / grid) * grid, y: Math.round(point.y / grid) * grid };
  for (const wire of index.sheet.wires) {
    const polyline = wirePolyline(index, wire);
    if (!polyline) {
      continue;
    }
    for (let segment = 0; segment + 1 < polyline.length; segment += 1) {
      const a = polyline[segment] as Vec2;
      const b = polyline[segment + 1] as Vec2;
      const closest = pointSegmentClosest(point.x, point.y, a.x, a.y, b.x, b.y);
      if (closest.distSq <= tolerance * tolerance) {
        // Keep the grid coordinate along the wire, project the other one onto it.
        const horizontal = a.y === b.y;
        const vertical = a.x === b.x;
        if (horizontal) {
          const x = Math.min(Math.max(snapped.x, Math.min(a.x, b.x)), Math.max(a.x, b.x));
          return { point: { x, y: a.y }, target: 'wire' };
        }
        if (vertical) {
          const y = Math.min(Math.max(snapped.y, Math.min(a.y, b.y)), Math.max(a.y, b.y));
          return { point: { x: a.x, y }, target: 'wire' };
        }
        return { point: { x: closest.x, y: closest.y }, target: 'wire' };
      }
    }
  }
  return { point: snapped, target: 'grid' };
}
