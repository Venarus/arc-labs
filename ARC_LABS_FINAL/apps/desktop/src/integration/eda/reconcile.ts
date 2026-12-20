/**
 * Keeps the schematic drawing in step with the circuit.
 *
 * In the schematic editor a net is what the drawing connects: wires between pins, junctions,
 * labels. In the application the circuit is the core's — a connection may have been made in the
 * 3D workspace, where no schematic wire was drawn for it. Before the editors receive a project,
 * this step completes the drawing, so that what it connects is exactly the nets of the project:
 *
 * 1. every part of the circuit has its symbol (all units) on a sheet; symbols of parts that are
 *    gone are removed together with the wires that ended on them;
 * 2. where the drawing joins pins that are not on one net (a connection was removed elsewhere),
 *    the wires of that part of the drawing are taken out;
 * 3. where pins of one net are not joined in the drawing (a connection was made elsewhere), a
 *    wire is added between them — on another sheet a global label with the name of the net.
 *
 * Nothing electrical is decided here: the nets are given. The step is a pure function with
 * deterministic identifiers and positions, so the same project always yields the same drawing
 * and nothing has to be stored until the user edits the schematic.
 *
 * How the result looks is the business of autoDraw.ts: a circuit without a drawing gets its
 * symbols in columns, in the order the current meets them, and every wire that is added is led
 * around the symbols on the grid of the sheet, with a junction where branches of a net meet.
 */
import {
  analyzeSchematic,
  classifyNetName,
  hashString,
  indexSheet,
  pinKey,
  placedBounds,
  placedPins,
  wirePolyline,
  type Net as EdaNet,
  type PlacedPin,
  type Project as EdaProject,
  type SchematicDocument,
  type SchematicNetLabel,
  type SchematicSheet,
  type SchematicSymbolInstance,
  type SchematicWireEnd,
  type SymbolLibrary,
  type SymbolUnit,
  type Vec2,
} from '@notreda/pcb-schematic';
import { layoutNodes, routeNets, type Box as DrawBox, type LayoutNet, type LayoutNode, type NodePlacement, type RouteEnd, type RouterNet } from './autoDraw';
import type { EdaPart } from './library';

const GRID = 2.5;
const MARGIN = 30;
/** Free space kept around the pins of a symbol when symbols are placed and wires are routed. */
const CLEARANCE = 7.5;
const STUB = 5;

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ReconcileResult {
  schematic: SchematicDocument;
  /** False when the drawing already matched the circuit (the input document is returned). */
  changed: boolean;
  addedSymbols: number;
  removedSymbols: number;
  addedWires: number;
  removedWires: number;
}

const snap = (value: number): number => Math.round(value / GRID) * GRID;

/** Extent of a unit around the origin of its symbol, from its pins (bodies lie between their pins). */
function unitExtent(unit: SymbolUnit): Box {
  const box: Box = { minX: -5, minY: -5, maxX: 5, maxY: 5 };
  for (const pin of unit.pins) {
    box.minX = Math.min(box.minX, pin.x);
    box.maxX = Math.max(box.maxX, pin.x);
    box.minY = Math.min(box.minY, pin.y);
    box.maxY = Math.max(box.maxY, pin.y);
  }
  return { minX: box.minX - CLEARANCE, minY: box.minY - CLEARANCE, maxX: box.maxX + CLEARANCE, maxY: box.maxY + CLEARANCE };
}

const intersects = (a: Box, b: Box): boolean => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

/** Area a placed symbol occupies, from the pins as they are placed (rotation and mirroring included). */
function placedBox(pins: readonly PlacedPin[], symbol: SchematicSymbolInstance): Box {
  const box: Box = { minX: symbol.x - 5, minY: symbol.y - 5, maxX: symbol.x + 5, maxY: symbol.y + 5 };
  for (const pin of pins) {
    box.minX = Math.min(box.minX, pin.x);
    box.maxX = Math.max(box.maxX, pin.x);
    box.minY = Math.min(box.minY, pin.y);
    box.maxY = Math.max(box.maxY, pin.y);
  }
  return { minX: box.minX - CLEARANCE / 2, minY: box.minY - CLEARANCE / 2, maxX: box.maxX + CLEARANCE / 2, maxY: box.maxY + CLEARANCE / 2 };
}

/** Components in the order a reader follows a circuit: from a source along the nets. */
function readingOrder(project: EdaProject, parts: ReadonlyMap<string, EdaPart>, ids: readonly string[]): string[] {
  const wanted = new Set(ids);
  const neighbours = new Map<string, Set<string>>();
  for (const net of project.nets) {
    const members = [...new Set(net.pins.map((pin) => pin.componentId))];
    // A supply or ground net touches almost everything; it does not say what follows what.
    if (members.length > 6) continue;
    for (const a of members) {
      for (const b of members) {
        if (a === b) continue;
        let set = neighbours.get(a);
        if (!set) neighbours.set(a, (set = new Set()));
        set.add(b);
      }
    }
  }
  const index = new Map(project.components.map((component, position) => [component.id, position]));
  const byPosition = (a: string, b: string): number => (index.get(a) ?? 0) - (index.get(b) ?? 0);
  const rank = (id: string): number => {
    const category = parts.get(id)?.core.category;
    return isSourceCategory(category) ? 2 : isControllerCategory(category) ? 1 : 0;
  };
  const starts = [...ids].sort((a, b) => rank(b) - rank(a) || byPosition(a, b));
  const order: string[] = [];
  const seen = new Set<string>();
  for (const start of starts) {
    if (seen.has(start)) continue;
    const queue = [start];
    seen.add(start);
    while (queue.length > 0) {
      const current = queue.shift() as string;
      if (wanted.has(current)) order.push(current);
      for (const next of [...(neighbours.get(current) ?? [])].sort(byPosition)) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
  }
  return order;
}

const sideVector = (side: PlacedPin['side']): Vec2 => (side === 'left' ? { x: -1, y: 0 } : side === 'right' ? { x: 1, y: 0 } : side === 'up' ? { x: 0, y: -1 } : { x: 0, y: 1 });

function segmentHits(a: Vec2, b: Vec2, boxes: readonly Box[]): boolean {
  const box: Box = { minX: Math.min(a.x, b.x) - 0.1, maxX: Math.max(a.x, b.x) + 0.1, minY: Math.min(a.y, b.y) - 0.1, maxY: Math.max(a.y, b.y) + 0.1 };
  return boxes.some((candidate) => intersects(box, candidate));
}

function withoutCollinear(points: Vec2[], start: Vec2, end: Vec2): Vec2[] {
  const all = [start, ...points, end];
  const kept: Vec2[] = [];
  for (let index = 1; index < all.length - 1; index += 1) {
    const before = kept.length > 0 ? (kept[kept.length - 1] as Vec2) : start;
    const here = all[index] as Vec2;
    const after = all[index + 1] as Vec2;
    if (Math.abs(here.x - before.x) < 1e-6 && Math.abs(here.y - before.y) < 1e-6) continue;
    const straight = (Math.abs(before.x - here.x) < 1e-6 && Math.abs(here.x - after.x) < 1e-6) || (Math.abs(before.y - here.y) < 1e-6 && Math.abs(here.y - after.y) < 1e-6);
    if (!straight) kept.push(here);
  }
  return kept;
}

/** Bend points of a wire between two pins: out of both pins, then around the symbols when the direct way is blocked. */
function routeWire(a: PlacedPin, b: PlacedPin, obstacles: readonly Box[], lane: number, lowest: number): Vec2[] {
  const exitA = { x: snap(a.x + sideVector(a.side).x * STUB), y: snap(a.y + sideVector(a.side).y * STUB) };
  const exitB = { x: snap(b.x + sideVector(b.side).x * STUB), y: snap(b.y + sideVector(b.side).y * STUB) };
  const candidates: Vec2[][] = [
    [exitA, { x: exitA.x, y: exitB.y }, exitB],
    [exitA, { x: exitB.x, y: exitA.y }, exitB],
  ];
  for (const candidate of candidates) {
    let blocked = false;
    for (let index = 0; index < candidate.length - 1; index += 1) {
      if (segmentHits(candidate[index] as Vec2, candidate[index + 1] as Vec2, obstacles)) blocked = true;
    }
    if (!blocked) return withoutCollinear(candidate, a, b);
  }
  // Around: down to a free lane below the symbols, along it, and up again. A circuit of many
  // hundred parts has more such wires than lanes fit into the range of coordinates: the last lane is shared.
  const laneY = snap(Math.min(lowest + CLEARANCE + lane * GRID * 2, SHEET_LIMIT + 50));
  return withoutCollinear([exitA, { x: exitA.x, y: laneY }, { x: exitB.x, y: laneY }, exitB], a, b);
}

/** Largest sheet the step makes, millimetres: inside the range of coordinates the editors accept (2 m). */
const SHEET_LIMIT = 1900;
/** Up to this many symbols a circuit without a drawing is laid out in columns; larger ones are packed in rows. */
const COLUMN_LAYOUT_LIMIT = 80;
/** How many orders of symbols that compete for a place are tried; the tidiest drawing is kept. */
const LAYOUT_VARIANTS = 8;

/** What a drawing starts with at its left: a battery, a supply or an instrument. */
const isSourceCategory = (category: string | undefined): boolean => category === 'power-sources' || category === 'instruments';
/** A controller board drives the rest of a circuit that has no source of its own, and then stands at the left. */
const isControllerCategory = (category: string | undefined): boolean => category === 'microcontrollers';

/**
 * The net the drawing treats as the common return: the one named like a ground, else the net of
 * the negative terminal of the first source. It says nothing about what follows what, so it does
 * not order the symbols, and it is drawn after the other nets.
 */
function returnNetOf(project: EdaProject, parts: ReadonlyMap<string, EdaPart>): string | null {
  const named = project.nets.find((net) => classifyNetName(net.name) === 'ground');
  if (named) return named.id;
  for (const component of project.components) {
    const part = parts.get(component.id);
    if (!part || !(isSourceCategory(part.core.category) || isControllerCategory(part.core.category))) continue;
    for (const pattern of [/^(gnd|ground|vss|0v)\d*$/i, /^neg$/i]) {
      const net = project.nets.find((candidate) => candidate.pins.some((pin) => pin.componentId === component.id && pattern.test(pin.pinId)));
      if (net) return net.id;
    }
  }
  return null;
}

/**
 * The order in which nets get their wires: nets of few pins first (they take the straight ways),
 * the common return last (it goes around what is there). Nets of the same size keep the order of
 * the project, which is the order they were wired in: the identifier of a net is a random string,
 * and the drawing of a circuit must not depend on which strings its nets happened to get.
 */
function routingOrder(nets: readonly EdaNet[], returnNet: string | null): EdaNet[] {
  const position = new Map(nets.map((net, index) => [net.id, index]));
  return [...nets].sort(
    (a, b) => Number(a.id === returnNet) - Number(b.id === returnNet) || a.pins.length - b.pins.length || (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0),
  );
}

/** Where the texts of a placed symbol are drawn (see the renderer of the editors): a wire keeps away when it can. */
function textZones(body: DrawBox, pins: readonly PlacedPin[], valueLength: number): DrawBox[] {
  const centreX = (body.minX + body.maxX) / 2;
  const centreY = (body.minY + body.maxY) / 2;
  // Reference and value stand beside a symbol whose pins leave upwards or downwards.
  if (pins.some((pin) => pin.side === 'up' || pin.side === 'down')) {
    const width = Math.min(25, Math.max(8, valueLength * 1.1));
    const leftSide = pins.some((pin) => pin.side === 'right') && !pins.some((pin) => pin.side === 'left');
    return [leftSide ? { minX: body.minX - width, maxX: body.minX, minY: centreY - 3, maxY: centreY + 3 } : { minX: body.maxX, maxX: body.maxX + width, minY: centreY - 3, maxY: centreY + 3 }];
  }
  const half = Math.min(20, Math.max(5, valueLength * 0.55));
  return [
    { minX: centreX - 5, maxX: centreX + 5, minY: body.minY - 4, maxY: body.minY },
    { minX: centreX - half, maxX: centreX + half, minY: body.maxY, maxY: body.maxY + 4 },
  ];
}

/** Makes the drawing of `project.schematic` connect exactly the nets of `project`. */
export function reconcileSchematic(project: EdaProject, parts: ReadonlyMap<string, EdaPart>, library: SymbolLibrary): ReconcileResult {
  const original = project.schematic;
  const result: ReconcileResult = { schematic: original, changed: false, addedSymbols: 0, removedSymbols: 0, addedWires: 0, removedWires: 0 };
  if (original.sheets.length === 0) return result;

  const drawable = new Map<string, EdaPart>();
  for (const component of project.components) {
    const part = parts.get(component.id);
    if (part?.role === 'part' && part.symbol) drawable.set(component.id, part);
  }

  // Working copies of the sheets; a sheet object is replaced only when it changes.
  const sheets: SchematicSheet[] = [...original.sheets];
  const mutable = new Set<number>();
  const edit = (sheetIndex: number): SchematicSheet => {
    if (!mutable.has(sheetIndex)) {
      const sheet = sheets[sheetIndex] as SchematicSheet;
      sheets[sheetIndex] = { ...sheet, symbols: [...sheet.symbols], wires: [...sheet.wires], junctions: [...sheet.junctions], labels: [...sheet.labels], powerPorts: [...sheet.powerPorts] };
      mutable.add(sheetIndex);
    }
    return sheets[sheetIndex] as SchematicSheet;
  };

  // 1. Symbols of components that are gone, or drawn with a symbol the part does not have ----------
  const placedUnits = new Map<string, Set<number>>();
  sheets.forEach((sheet, sheetIndex) => {
    const stale = sheet.symbols.filter((symbol) => drawable.get(symbol.componentId)?.symbol?.id !== symbol.symbolId);
    if (stale.length > 0) {
      const staleIds = new Set(stale.map((symbol) => symbol.id));
      const target = edit(sheetIndex);
      target.symbols = target.symbols.filter((symbol) => !staleIds.has(symbol.id));
      result.removedSymbols += stale.length;
    }
    for (const symbol of (sheets[sheetIndex] as SchematicSheet).symbols) {
      let units = placedUnits.get(symbol.componentId);
      if (!units) placedUnits.set(symbol.componentId, (units = new Set()));
      units.add(symbol.unit);
    }
  });
  // The editors cache what they derive from a sheet by the sheet object. A working copy changes
  // while this step runs, so it is never handed to them: they get a fresh copy of it.
  const current = (sheetIndex: number): SchematicSheet => {
    const sheet = sheets[sheetIndex] as SchematicSheet;
    return mutable.has(sheetIndex) ? { ...sheet } : sheet;
  };

  // Wires that ended on a pin that is no longer drawn connect nothing.
  sheets.forEach((sheet, sheetIndex) => {
    const pins = indexSheet(current(sheetIndex), library).pins;
    const dangling = sheet.wires.filter((wire) => [wire.start, wire.end].some((end) => end.kind === 'pin' && !pins.has(pinKey(end.componentId, end.pinId))));
    if (dangling.length === 0) return;
    const ids = new Set(dangling.map((wire) => wire.id));
    const target = edit(sheetIndex);
    target.wires = target.wires.filter((wire) => !ids.has(wire.id));
    result.removedWires += dangling.length;
  });
  /**
   * A junction this step once set and that holds fewer than two wires together any more is
   * taken out, with the wire that still hangs on it; what the user drew is left alone.
   */
  const prune = (): void => {
    sheets.forEach((_, sheetIndex) => {
      for (;;) {
        const sheet = sheets[sheetIndex] as SchematicSheet;
        const wiresAt = new Map<string, string[]>();
        for (const wire of sheet.wires) {
          for (const end of [wire.start, wire.end]) {
            if (end.kind !== 'junction') continue;
            const list = wiresAt.get(end.junctionId);
            if (list) list.push(wire.id);
            else wiresAt.set(end.junctionId, [wire.id]);
          }
        }
        const loose = sheet.junctions.filter((junction) => junction.id.startsWith('aj.') && (wiresAt.get(junction.id)?.length ?? 0) < 2);
        if (loose.length === 0) return;
        const junctionIds = new Set(loose.map((junction) => junction.id));
        const wireIds = new Set(loose.flatMap((junction) => wiresAt.get(junction.id) ?? []));
        const target = edit(sheetIndex);
        result.removedWires += target.wires.filter((wire) => wireIds.has(wire.id)).length;
        target.wires = target.wires.filter((wire) => !wireIds.has(wire.id));
        target.junctions = target.junctions.filter((junction) => !junctionIds.has(junction.id));
      }
    });
  };
  prune();

  // 2. Missing symbols -----------------------------------------------------------------------------
  const missing = [...drawable.keys()].filter((componentId) => {
    const units = placedUnits.get(componentId);
    const count = drawable.get(componentId)?.symbol?.units.length ?? 0;
    return !units || units.size < count;
  });
  const returnNet = returnNetOf(project, drawable);
  // The nets as the drawing reads them: the pins of a net in the order of the components of the
  // project. The project keeps them sorted by component identifier, which is a random string; a
  // drawing that followed that order came out differently from one build of a circuit to the next.
  const componentOrder = new Map(project.components.map((component, position) => [component.id, position]));
  const drawingNets: EdaNet[] = project.nets.map((net) => ({
    ...net,
    pins: [...net.pins].sort(
      (a, b) => (componentOrder.get(a.componentId) ?? 0) - (componentOrder.get(b.componentId) ?? 0) || (a.pinId < b.pinId ? -1 : a.pinId > b.pinId ? 1 : 0),
    ),
  }));
  const valueOf = new Map(project.components.map((component) => [component.id, component.value ?? '']));
  /** Bodies, texts and pins of placed symbols, as the wire router needs them. */
  const describe = (symbols: readonly SchematicSymbolInstance[]): { bodies: DrawBox[]; texts: DrawBox[]; pins: PlacedPin[] } => {
    const bodies: DrawBox[] = [];
    const texts: DrawBox[] = [];
    const pins: PlacedPin[] = [];
    for (const symbol of symbols) {
      const definition = library.getSymbol(symbol.symbolId);
      const unit = definition?.units[symbol.unit];
      if (!definition || !unit) continue;
      const body = placedBounds(symbol, unit, true);
      const placed = placedPins(symbol, definition);
      bodies.push(body);
      texts.push(...textZones(body, placed, symbol.unit === 0 ? (valueOf.get(symbol.componentId) ?? '').length : 0));
      pins.push(...placed);
    }
    return { bodies, texts, pins };
  };
  if (missing.length > 0) {
    const sheet = edit(0);
    const usedIds = new Set(sheet.symbols.map((symbol) => symbol.id));
    const wanted: { componentId: string; unitIndex: number; unit: SymbolUnit; symbolId: string }[] = [];
    for (const componentId of readingOrder(project, drawable, missing)) {
      const symbol = (drawable.get(componentId) as EdaPart).symbol as NonNullable<EdaPart['symbol']>;
      symbol.units.forEach((unit, unitIndex) => {
        if (!placedUnits.get(componentId)?.has(unitIndex)) wanted.push({ componentId, unitIndex, unit, symbolId: symbol.id });
      });
    }
    const instanceOf = (entry: (typeof wanted)[number], placement: { x: number; y: number; mirror: boolean }, id: string): SchematicSymbolInstance => ({
      id,
      componentId: entry.componentId,
      symbolId: entry.symbolId,
      unit: entry.unitIndex,
      x: placement.x,
      y: placement.y,
      rotation: 0,
      mirror: placement.mirror,
    });
    const symbolId = (entry: (typeof wanted)[number]): string => {
      let id = `sym.${entry.componentId}.${entry.unitIndex}`;
      while (usedIds.has(id)) id = `${id}_`;
      usedIds.add(id);
      return id;
    };

    const blank = sheet.symbols.length === 0 && sheet.wires.length === 0;
    if (blank && wanted.length <= COLUMN_LAYOUT_LIMIT) {
      // A circuit without a drawing: columns in the order the current meets the parts.
      const keyOf = (entry: (typeof wanted)[number]): string => `${entry.componentId}#${entry.unitIndex}`;
      const categoryOf = (entry: (typeof wanted)[number]): string | undefined => drawable.get(entry.componentId)?.core.category;
      const powered = wanted.some((entry) => isSourceCategory(categoryOf(entry)));
      const nodes: LayoutNode[] = wanted.map((entry) => ({
        key: keyOf(entry),
        unit: entry.unit,
        source: entry.unitIndex === 0 && (isSourceCategory(categoryOf(entry)) || (!powered && isControllerCategory(categoryOf(entry)))),
      }));
      const nodeOfPin = new Map<string, string>();
      for (const entry of wanted) for (const pin of entry.unit.pins) nodeOfPin.set(pinKey(entry.componentId, pin.id), keyOf(entry));
      const layoutNets: LayoutNet[] = drawingNets.map((net) => ({
        id: net.id,
        rail: net.id === returnNet,
        ends: net.pins.flatMap((pin) => {
          const node = nodeOfPin.get(pinKey(pin.componentId, pin.pinId));
          return node ? [{ node, pinId: pin.pinId }] : [];
        }),
      }));
      const origin = { x: MARGIN, y: MARGIN };
      const instancesOf = (placements: ReadonlyMap<string, NodePlacement>): SchematicSymbolInstance[] =>
        wanted.flatMap((entry) => {
          const placement = placements.get(keyOf(entry));
          return placement ? [instanceOf(entry, placement, `sym.${entry.componentId}.${entry.unitIndex}`)] : [];
        });
      /** How tidy the drawing of a placement becomes: the cost of routing all its nets. */
      const drawingCost = (placements: ReadonlyMap<string, NodePlacement>, extent: DrawBox | null): number => {
        const described = describe(instancesOf(placements));
        const pinAt = new Map(described.pins.map((pin) => [pinKey(pin.componentId, pin.pinId), pin]));
        return routeNets({
          width: Math.max(sheet.width, (extent?.maxX ?? 0) + MARGIN),
          height: Math.max(sheet.height, (extent?.maxY ?? 0) + MARGIN),
          bodies: described.bodies,
          texts: described.texts,
          pins: described.pins,
          wires: [],
          nets: routingOrder(drawingNets, returnNet).map((net) => ({
            id: net.id,
            clusters: net.pins.flatMap((pin) => {
              const placed = pinAt.get(pinKey(pin.componentId, pin.pinId));
              return placed ? [[placed]] : [];
            }),
          })),
        }).cost;
      };
      let best = layoutNodes(nodes, layoutNets, origin);
      const ties = best.ties.slice(0, Math.round(Math.log2(LAYOUT_VARIANTS)));
      if (ties.length > 0) {
        let bestCost = drawingCost(best.placements, best.bounds);
        for (let mask = 1; mask < 1 << ties.length; mask += 1) {
          const candidate = layoutNodes(nodes, layoutNets, origin, new Set(ties.filter((_, bit) => (mask & (1 << bit)) !== 0)));
          const cost = drawingCost(candidate.placements, candidate.bounds);
          if (cost < bestCost - 1e-9) {
            best = candidate;
            bestCost = cost;
          }
        }
      }
      for (const entry of wanted) {
        const placement = best.placements.get(keyOf(entry));
        if (!placement) continue;
        sheet.symbols.push(instanceOf(entry, placement, symbolId(entry)));
        result.addedSymbols += 1;
      }
      if (best.bounds) {
        if (best.bounds.maxX + MARGIN > sheet.width) sheet.width = Math.ceil((best.bounds.maxX + MARGIN) / 10) * 10;
        if (best.bounds.maxY + MARGIN > sheet.height) sheet.height = Math.ceil((best.bounds.maxY + MARGIN) / 10) * 10;
      }
    } else {
      // Symbols that join an existing drawing take the first free cells, row by row; the sheet grows downwards when it is full.
      const occupied: Box[] = [];
      for (const symbol of sheet.symbols) {
        const definition = library.getSymbol(symbol.symbolId);
        if (definition) occupied.push(placedBox(placedPins(symbol, definition), symbol));
      }
      // Neither on a wire: a pin that lies on a wire of another net looks connected to it.
      const drawn = indexSheet(current(0), library);
      for (const wire of sheet.wires) {
        const polyline = wirePolyline(drawn, wire) ?? [];
        for (let position = 0; position + 1 < polyline.length; position += 1) {
          const from = polyline[position] as Vec2;
          const to = polyline[position + 1] as Vec2;
          occupied.push({ minX: Math.min(from.x, to.x) - GRID, minY: Math.min(from.y, to.y) - GRID, maxX: Math.max(from.x, to.x) + GRID, maxY: Math.max(from.y, to.y) + GRID });
        }
      }
      for (const item of [...sheet.junctions, ...sheet.labels, ...sheet.powerPorts]) occupied.push({ minX: item.x - GRID * 2, minY: item.y - GRID * 2, maxX: item.x + GRID * 2, maxY: item.y + GRID * 2 });
      // A large circuit gets a sheet wide enough for rows of about the square root of its symbols:
      // rows of the standard width would carry it out of the range of coordinates a document may use.
      if (blank) {
        const wide = MARGIN * 2 + Math.ceil(Math.sqrt(wanted.length * 1.5)) * 40;
        if (wide > sheet.width) sheet.width = Math.min(SHEET_LIMIT, Math.ceil(wide / 10) * 10);
      }
      let cursorX = MARGIN;
      let cursorY = MARGIN + 10;
      let rowHeight = 0;
      for (const entry of wanted) {
        const extent = unitExtent(entry.unit);
        const width = extent.maxX - extent.minX;
        const height = extent.maxY - extent.minY;
        let position: Vec2 | null = null;
        for (let attempt = 0; attempt < 5000 && position === null; attempt += 1) {
          if (cursorX + width > sheet.width - MARGIN && cursorX > MARGIN) {
            cursorX = MARGIN;
            cursorY += Math.max(rowHeight, 30) + GRID * 4;
            rowHeight = 0;
          }
          const x = snap(cursorX - extent.minX);
          const y = snap(cursorY - extent.minY);
          const box: Box = { minX: x + extent.minX, minY: y + extent.minY, maxX: x + extent.maxX, maxY: y + extent.maxY };
          // Beyond the range a document may use: the symbol stays off the sheet rather than making the drawing unreadable for the editors.
          if (box.maxY + MARGIN > SHEET_LIMIT) break;
          if (occupied.some((candidate) => intersects(candidate, box))) {
            cursorX += GRID * 4;
            continue;
          }
          position = { x, y };
          occupied.push(box);
          cursorX = box.maxX + GRID * 4;
          rowHeight = Math.max(rowHeight, height);
        }
        if (position === null) continue;
        sheet.symbols.push(instanceOf(entry, { ...position, mirror: false }, symbolId(entry)));
        result.addedSymbols += 1;
      }
      const bottom = occupied.reduce((lowest, box) => Math.max(lowest, box.maxY), 0);
      if (bottom + MARGIN > sheet.height) sheet.height = Math.ceil((bottom + MARGIN) / 10) * 10;
    }
  }

  // 3. Connectivity of the drawing against the nets ------------------------------------------------
  const working = (): EdaProject => ({ ...project, schematic: { ...original, sheets: sheets.map((_, sheetIndex) => current(sheetIndex)) } });
  const netOfPin = new Map<string, EdaNet>();
  for (const net of project.nets) for (const pin of net.pins) netOfPin.set(pinKey(pin.componentId, pin.pinId), net);

  // 3a. A part of the drawing that joins pins of different nets (or a pin that is on no net) is taken apart.
  let connectivity = analyzeSchematic(working(), library);
  const wiresToRemove = new Map<string, Set<string>>();
  const labelsToRemove = new Map<string, Set<string>>();
  const portsToRemove = new Map<string, Set<string>>();
  const junctionsToRemove = new Map<string, Set<string>>();
  const mark = (map: Map<string, Set<string>>, sheetId: string, id: string): void => {
    let set = map.get(sheetId);
    if (!set) map.set(sheetId, (set = new Set()));
    set.add(id);
  };
  for (const group of connectivity.groups) {
    const pins = group.pins.filter((pin) => drawable.has(pin.componentId));
    if (pins.length < 2) continue;
    const owners = new Set(pins.map((pin) => netOfPin.get(pinKey(pin.componentId, pin.pinId))?.id ?? `\u0000${pin.componentId}.${pin.pinId}`));
    if (owners.size <= 1) continue;
    for (const wire of group.wires) mark(wiresToRemove, wire.sheetId, wire.id);
    for (const label of group.labels) mark(labelsToRemove, label.sheetId, label.id);
    for (const port of group.ports) mark(portsToRemove, port.sheetId, port.id);
    for (const junction of group.junctions) mark(junctionsToRemove, junction.sheetId, junction.id);
  }
  if (wiresToRemove.size > 0) {
    sheets.forEach((sheet, sheetIndex) => {
      const wires = wiresToRemove.get(sheet.id);
      if (!wires) return;
      const target = edit(sheetIndex);
      result.removedWires += target.wires.filter((wire) => wires.has(wire.id)).length;
      target.wires = target.wires.filter((wire) => !wires.has(wire.id));
      const labels = labelsToRemove.get(sheet.id);
      if (labels) target.labels = target.labels.filter((label) => !labels.has(label.id));
      const ports = portsToRemove.get(sheet.id);
      if (ports) target.powerPorts = target.powerPorts.filter((port) => !ports.has(port.id));
      const junctions = junctionsToRemove.get(sheet.id);
      if (junctions) target.junctions = target.junctions.filter((junction) => !junctions.has(junction.id));
    });
    prune();
    connectivity = analyzeSchematic(working(), library);
  }

  // 3b. Pins of one net that the drawing does not join get wires (or a label across sheets).
  interface Located {
    pin: PlacedPin;
    sheetIndex: number;
    cluster: string;
  }
  const locate = new Map<string, { pin: PlacedPin; sheetIndex: number }>();
  const obstaclesOfSheet: Box[][] = sheets.map(() => []);
  const lowestOfSheet: number[] = sheets.map(() => 0);
  sheets.forEach((sheet, sheetIndex) => {
    const index = indexSheet(current(sheetIndex), library);
    for (const [key, pin] of index.pins) locate.set(key, { pin, sheetIndex });
    for (const symbol of sheet.symbols) {
      const definition = library.getSymbol(symbol.symbolId);
      if (!definition) continue;
      const box = placedBox(placedPins(symbol, definition), symbol);
      // Wires may run along the pin ends: the obstacle is the body, a little inside the pin ends.
      const body: Box = { minX: box.minX + CLEARANCE, minY: box.minY + CLEARANCE / 2, maxX: box.maxX - CLEARANCE, maxY: box.maxY - CLEARANCE / 2 };
      if (body.maxX > body.minX && body.maxY > body.minY) (obstaclesOfSheet[sheetIndex] as Box[]).push(body);
      lowestOfSheet[sheetIndex] = Math.max(lowestOfSheet[sheetIndex] as number, box.maxY);
    }
  });
  const usedWireIds = sheets.map((sheet) => new Set(sheet.wires.map((wire) => wire.id)));
  const usedLabelIds = sheets.map((sheet) => new Set(sheet.labels.map((label) => label.id)));
  const usedJunctionIds = sheets.map((sheet) => new Set(sheet.junctions.map((junction) => junction.id)));
  const lanes = sheets.map(() => 0);
  const uniqueId = (used: Set<string>, base: string): string => {
    let id = base;
    for (let suffix = 2; used.has(id); suffix += 1) id = `${base}.${suffix}`;
    used.add(id);
    return id;
  };

  // The parts of every net the drawing holds together already; `group` merges them as they are joined.
  interface NetWork {
    net: EdaNet;
    clusters: Located[][];
    group: number[];
  }
  const work: NetWork[] = [];
  for (const net of routingOrder(drawingNets, returnNet)) {
    const clusters = new Map<string, Located[]>();
    for (const pin of net.pins) {
      const key = pinKey(pin.componentId, pin.pinId);
      const place = locate.get(key);
      if (!place) continue;
      const group = connectivity.groupOfPin.get(key);
      const cluster = group === undefined ? `pin:${key}` : `group:${group}`;
      const list = clusters.get(cluster);
      if (list) list.push({ ...place, cluster });
      else clusters.set(cluster, [{ ...place, cluster }]);
    }
    if (clusters.size >= 2) work.push({ net, clusters: [...clusters.values()], group: [...clusters.keys()].map((_, index) => index) });
  }
  const rootOf = (entry: NetWork, index: number): number => {
    let root = index;
    while (entry.group[root] !== root) root = entry.group[root] as number;
    return root;
  };
  const merge = (entry: NetWork, a: number, b: number): void => {
    const rootA = rootOf(entry, a);
    const rootB = rootOf(entry, b);
    if (rootA !== rootB) entry.group[Math.max(rootA, rootB)] = Math.min(rootA, rootB);
  };

  // The net of every wire that is drawn already: a new branch may join it in front of its pins.
  const netOfWire = new Map<string, string>();
  for (const group of connectivity.groups) {
    const owner = group.pins.map((pin) => netOfPin.get(pinKey(pin.componentId, pin.pinId))?.id).find((id) => id !== undefined);
    if (owner === undefined) continue;
    for (const wire of group.wires) netOfWire.set(`${wire.sheetId}\u0000${wire.id}`, owner);
  }

  // Sheet by sheet: the parts of a net that have pins on the sheet are joined with wires that go around the symbols.
  sheets.forEach((_, sheetIndex) => {
    const requests: { entry: NetWork; roots: number[]; pins: Map<number, PlacedPin[]> }[] = [];
    for (const entry of work) {
      const pins = new Map<number, PlacedPin[]>();
      entry.clusters.forEach((cluster, clusterIndex) => {
        const here = cluster.filter((located) => located.sheetIndex === sheetIndex).map((located) => located.pin);
        if (here.length === 0) return;
        const root = rootOf(entry, clusterIndex);
        const list = pins.get(root);
        if (list) list.push(...here);
        else pins.set(root, [...here]);
      });
      if (pins.size >= 2) requests.push({ entry, roots: [...pins.keys()], pins });
    }
    if (requests.length === 0) return;
    const sheet = edit(sheetIndex);
    const drawn = indexSheet(current(sheetIndex), library);
    const described = describe(sheet.symbols);
    const routed = routeNets({
      width: sheet.width,
      height: sheet.height,
      bodies: described.bodies,
      texts: described.texts,
      pins: described.pins,
      wires: sheet.wires.flatMap((wire) => {
        const polyline = wirePolyline(drawn, wire);
        return polyline ? [{ points: polyline, net: netOfWire.get(`${sheet.id}\u0000${wire.id}`) ?? null }] : [];
      }),
      nets: requests.map((request): RouterNet => ({ id: request.entry.net.id, clusters: request.roots.map((root) => request.pins.get(root) as PlacedPin[]) })),
    });
    routed.nets.forEach((net, position) => {
      const request = requests[position] as (typeof requests)[number];
      const junctionAt = new Map<string, string>();
      for (const point of net.junctions) {
        const id = uniqueId(usedJunctionIds[sheetIndex] as Set<string>, `aj.${hashString(`${net.id}|${point.x}|${point.y}`)}`);
        junctionAt.set(`${point.x}|${point.y}`, id);
        sheet.junctions.push({ id, x: point.x, y: point.y });
      }
      const endOf = (end: RouteEnd): { reference: SchematicWireEnd; key: string } => {
        if (end.kind === 'pin') return { reference: { kind: 'pin', componentId: end.componentId, pinId: end.pinId }, key: `${end.componentId}.${end.pinId}` };
        const junctionId = junctionAt.get(`${end.x}|${end.y}`) as string;
        return { reference: { kind: 'junction', junctionId }, key: junctionId };
      };
      for (const wire of net.wires) {
        // The end with the smaller name comes first, so the same connection always gets the same identifier.
        let first = endOf(wire.start);
        let second = endOf(wire.end);
        let points = wire.points;
        if (second.key < first.key) {
          [first, second] = [second, first];
          points = [...points].reverse();
        }
        sheet.wires.push({ id: uniqueId(usedWireIds[sheetIndex] as Set<string>, `aw.${hashString(`${first.key}|${second.key}`)}`), start: first.reference, end: second.reference, points });
        result.addedWires += 1;
      }
      // Where the grid offered no way (a pin that is walled in), the wire is led around below the symbols.
      for (const [from, to] of net.unrouted) {
        const [first, second] = pinKey(from.componentId, from.pinId) < pinKey(to.componentId, to.pinId) ? [from as PlacedPin, to as PlacedPin] : [to as PlacedPin, from as PlacedPin];
        const obstacles = obstaclesOfSheet[sheetIndex] as Box[];
        const direct = routeWire(first, second, obstacles, 0, lowestOfSheet[sheetIndex] as number);
        const lane = direct.length > 3 ? (lanes[sheetIndex] = (lanes[sheetIndex] as number) + 1) : 0;
        const points = lane > 0 ? routeWire(first, second, obstacles, lane, lowestOfSheet[sheetIndex] as number) : direct;
        sheet.wires.push({
          id: uniqueId(usedWireIds[sheetIndex] as Set<string>, `aw.${hashString(`${first.componentId}.${first.pinId}|${second.componentId}.${second.pinId}`)}`),
          start: { kind: 'pin', componentId: first.componentId, pinId: first.pinId },
          end: { kind: 'pin', componentId: second.componentId, pinId: second.pinId },
          points,
        });
        result.addedWires += 1;
      }
      for (const root of request.roots.slice(1)) merge(request.entry, request.roots[0] as number, root);
    });
  });

  // What is still apart lies on different sheets: a global label with the name of the net on each side.
  for (const entry of work) {
    const anchors = new Map<number, Located>();
    entry.clusters.forEach((cluster, clusterIndex) => {
      const root = rootOf(entry, clusterIndex);
      if (!anchors.has(root) && cluster[0]) anchors.set(root, cluster[0]);
    });
    if (anchors.size < 2) continue;
    const labelledSheets = new Set<number>();
    for (const anchor of anchors.values()) {
      if (labelledSheets.has(anchor.sheetIndex)) continue;
      labelledSheets.add(anchor.sheetIndex);
      const sheet = edit(anchor.sheetIndex);
      const direction = sideVector(anchor.pin.side);
      const label: SchematicNetLabel = {
        id: uniqueId(usedLabelIds[anchor.sheetIndex] as Set<string>, `al.${hashString(`${entry.net.id}|${anchor.sheetIndex}`)}`),
        name: entry.net.name,
        scope: 'global',
        x: snap(anchor.pin.x + direction.x * STUB * 2),
        y: snap(anchor.pin.y + direction.y * STUB * 2),
        rotation: 0,
      };
      sheet.labels.push(label);
      sheet.wires.push({
        id: uniqueId(usedWireIds[anchor.sheetIndex] as Set<string>, `aw.${hashString(`${anchor.pin.componentId}.${anchor.pin.pinId}|label:${label.id}`)}`),
        start: { kind: 'pin', componentId: anchor.pin.componentId, pinId: anchor.pin.pinId },
        end: { kind: 'label', labelId: label.id },
        points: [],
      });
      result.addedWires += 1;
    }
  }

  if (mutable.size === 0) return result;
  result.schematic = { ...original, sheets: sheets.map((_, sheetIndex) => current(sheetIndex)) };
  result.changed = true;
  return result;
}
