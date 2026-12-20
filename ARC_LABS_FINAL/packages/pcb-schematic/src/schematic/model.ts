/**
 * Read-side helpers for schematic documents: factories, indexes and the
 * resolution of explicit wire-end references to sheet positions.
 */
import { pinKey, type IdGenerator } from '../shared/ids';
import { quantizeMm } from '../shared/units';
import {
  SCHEMA_VERSION,
  type Id,
  type Project,
  type SchematicDocument,
  type SchematicJunction,
  type SchematicNetLabel,
  type SchematicPowerPort,
  type SchematicSheet,
  type SchematicSymbolInstance,
  type SchematicWire,
  type SchematicWireEnd,
  type Vec2,
} from '../shared/types';
import { placedPins, type PlacedPin, type SymbolLibrary } from '../symbols/registry';

export const DEFAULT_SHEET_WIDTH = 297;
export const DEFAULT_SHEET_HEIGHT = 210;
export const SCHEMATIC_GRID = 2.5;

export function createSheet(id: Id, name: string): SchematicSheet {
  return {
    id,
    name,
    width: DEFAULT_SHEET_WIDTH,
    height: DEFAULT_SHEET_HEIGHT,
    symbols: [],
    wires: [],
    junctions: [],
    labels: [],
    powerPorts: [],
    texts: [],
    noConnects: [],
  };
}

export function createEmptySchematic(idGenerator: IdGenerator): SchematicDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: idGenerator('sch'),
    sheets: [createSheet(idGenerator('sheet'), 'Sayfa 1')],
    settings: { gridSize: SCHEMATIC_GRID, snapToGrid: true, showGrid: true },
  };
}

/** Per-sheet lookup tables. Cached by sheet object identity (documents are immutable). */
export interface SheetIndex {
  sheet: SchematicSheet;
  symbols: Map<Id, SchematicSymbolInstance>;
  /** Placed pins keyed by pinKey(componentId, pinId). */
  pins: Map<string, PlacedPin>;
  junctions: Map<Id, SchematicJunction>;
  ports: Map<Id, SchematicPowerPort>;
  labels: Map<Id, SchematicNetLabel>;
  wires: Map<Id, SchematicWire>;
}

const sheetIndexCache = new WeakMap<SchematicSheet, { library: SymbolLibrary; index: SheetIndex }>();

/** Cached index for immutable sheets that are part of a project snapshot. */
export function indexSheet(sheet: SchematicSheet, library: SymbolLibrary): SheetIndex {
  const cached = sheetIndexCache.get(sheet);
  if (cached && cached.library === library) {
    return cached.index;
  }
  const index = buildSheetIndex(sheet, library);
  sheetIndexCache.set(sheet, { library, index });
  return index;
}

/** Uncached index; use for mutable working copies. */
export function buildSheetIndex(sheet: SchematicSheet, library: SymbolLibrary): SheetIndex {
  const index: SheetIndex = {
    sheet,
    symbols: new Map(),
    pins: new Map(),
    junctions: new Map(),
    ports: new Map(),
    labels: new Map(),
    wires: new Map(),
  };
  for (const symbol of sheet.symbols) {
    index.symbols.set(symbol.id, symbol);
    const definition = library.getSymbol(symbol.symbolId);
    if (!definition) {
      continue;
    }
    for (const placed of placedPins(symbol, definition)) {
      index.pins.set(pinKey(placed.componentId, placed.pinId), placed);
    }
  }
  for (const junction of sheet.junctions) {
    index.junctions.set(junction.id, junction);
  }
  for (const port of sheet.powerPorts) {
    index.ports.set(port.id, port);
  }
  for (const label of sheet.labels) {
    index.labels.set(label.id, label);
  }
  for (const wire of sheet.wires) {
    index.wires.set(wire.id, wire);
  }
  return index;
}

/** Sheet position of a wire end, or null when the reference cannot be resolved. */
export function resolveWireEnd(index: SheetIndex, end: SchematicWireEnd): Vec2 | null {
  switch (end.kind) {
    case 'pin': {
      const placed = index.pins.get(pinKey(end.componentId, end.pinId));
      return placed ? { x: placed.x, y: placed.y } : null;
    }
    case 'junction': {
      const junction = index.junctions.get(end.junctionId);
      return junction ? { x: junction.x, y: junction.y } : null;
    }
    case 'port': {
      const port = index.ports.get(end.portId);
      return port ? { x: port.x, y: port.y } : null;
    }
    case 'label': {
      const label = index.labels.get(end.labelId);
      return label ? { x: label.x, y: label.y } : null;
    }
    default:
      return { x: end.x, y: end.y };
  }
}

/** Full polyline of a wire including both resolved ends; null if an end is unresolved. */
export function wirePolyline(index: SheetIndex, wire: SchematicWire): Vec2[] | null {
  const start = resolveWireEnd(index, wire.start);
  const end = resolveWireEnd(index, wire.end);
  if (!start || !end) {
    return null;
  }
  return [start, ...wire.points, end];
}

export function sameWireEnd(a: SchematicWireEnd, b: SchematicWireEnd): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  switch (a.kind) {
    case 'pin':
      return b.kind === 'pin' && a.componentId === b.componentId && a.pinId === b.pinId;
    case 'junction':
      return b.kind === 'junction' && a.junctionId === b.junctionId;
    case 'port':
      return b.kind === 'port' && a.portId === b.portId;
    case 'label':
      return b.kind === 'label' && a.labelId === b.labelId;
    default:
      return b.kind === 'free' && a.x === b.x && a.y === b.y;
  }
}

export function findSheet(project: Project, sheetId: Id): SchematicSheet | undefined {
  return project.schematic.sheets.find((sheet) => sheet.id === sheetId);
}

/** Symbol instances (units) that draw a component, across all sheets. */
export function symbolsOfComponent(
  project: Project,
  componentId: Id,
): Array<{ sheet: SchematicSheet; symbol: SchematicSymbolInstance }> {
  const result: Array<{ sheet: SchematicSheet; symbol: SchematicSymbolInstance }> = [];
  for (const sheet of project.schematic.sheets) {
    for (const symbol of sheet.symbols) {
      if (symbol.componentId === componentId) {
        result.push({ sheet, symbol });
      }
    }
  }
  return result;
}

/** Removes duplicate consecutive points and collinear interior points. */
export function simplifyPolyline(points: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && last.x === point.x && last.y === point.y) {
      continue;
    }
    out.push({ x: quantizeMm(point.x), y: quantizeMm(point.y) });
  }
  let changed = true;
  while (changed && out.length > 2) {
    changed = false;
    for (let index = 1; index < out.length - 1; index += 1) {
      const a = out[index - 1] as Vec2;
      const b = out[index] as Vec2;
      const c = out[index + 1] as Vec2;
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
      if (Math.abs(cross) < 1e-9 && dot >= 0) {
        out.splice(index, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/**
 * Orthogonal connection between two points: straight when aligned, otherwise an
 * L (one bend) or Z (two bends) path. `horizontalFirst` chooses the first leg.
 * Returns only the intermediate bend points.
 */
export function orthogonalBends(start: Vec2, end: Vec2, horizontalFirst: boolean, zShape = false): Vec2[] {
  if (start.x === end.x || start.y === end.y) {
    return [];
  }
  if (!zShape) {
    return horizontalFirst ? [{ x: end.x, y: start.y }] : [{ x: start.x, y: end.y }];
  }
  if (horizontalFirst) {
    const midX = quantizeMm(Math.round((start.x + end.x) / 2 / SCHEMATIC_GRID) * SCHEMATIC_GRID);
    return [
      { x: midX, y: start.y },
      { x: midX, y: end.y },
    ];
  }
  const midY = quantizeMm(Math.round((start.y + end.y) / 2 / SCHEMATIC_GRID) * SCHEMATIC_GRID);
  return [
    { x: start.x, y: midY },
    { x: end.x, y: midY },
  ];
}

/** Bounding box of everything on a sheet (symbols by their placed pins and origins). */
export function sheetContentBounds(
  index: SheetIndex,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (x: number, y: number): void => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const symbol of index.sheet.symbols) {
    include(symbol.x - 7.5, symbol.y - 7.5);
    include(symbol.x + 7.5, symbol.y + 7.5);
  }
  for (const placed of index.pins.values()) {
    include(placed.x, placed.y);
  }
  for (const wire of index.sheet.wires) {
    const polyline = wirePolyline(index, wire);
    for (const point of polyline ?? []) {
      include(point.x, point.y);
    }
  }
  for (const item of [...index.sheet.junctions, ...index.sheet.labels, ...index.sheet.powerPorts, ...index.sheet.texts]) {
    include(item.x - 5, item.y - 5);
    include(item.x + 5, item.y + 5);
  }
  if (!Number.isFinite(minX)) {
    return null;
  }
  return { minX, minY, maxX, maxY };
}
