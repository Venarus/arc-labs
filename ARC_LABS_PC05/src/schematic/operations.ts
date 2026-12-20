/**
 * Schematic editing operations.
 *
 * Every operation is a pure function: (project snapshot, arguments) -> EditCommand.
 * Internally an operation edits a private working copy of the affected sheet,
 * normalises it (junction clean-up, explicit re-attachment of wire ends) and
 * then DIFFS the copy against the snapshot to produce the command. The derived
 * nets are appended to the same command, so one command keeps the schematic
 * and the shared connectivity consistent and is undone as one step.
 */
import { deriveNets } from '../connectivity/netDerivation';
import { pointSegmentClosest } from '../geometry/shapes';
import { nextRotation, rotate90 } from '../geometry/transform';
import { applyCommand } from '../shared/applyCommand';
import { batch, type BatchCommand, type EditCommand, type SchematicItemKind } from '../shared/commands';
import { ModuleError } from '../shared/errors';
import { pinKey, stableStringify, type IdGenerator } from '../shared/ids';
import { quantizeMm, snapToGrid } from '../shared/units';
import type {
  ComponentInstance,
  Id,
  ParameterValue,
  Project,
  Rotation90,
  SchematicJunction,
  SchematicNetLabel,
  SchematicPowerPort,
  SchematicSheet,
  SchematicSymbolInstance,
  SchematicText,
  SchematicWire,
  SchematicWireEnd,
  SelectionItem,
  Vec2,
} from '../shared/types';
import { unitBounds, type SymbolLibrary } from '../symbols/registry';
import {
  buildSheetIndex,
  indexSheet,
  orthogonalBends,
  resolveWireEnd,
  sameWireEnd,
  SCHEMATIC_GRID,
  simplifyPolyline,
  wirePolyline,
  type SheetIndex,
} from './model';

export interface EditContext {
  library: SymbolLibrary;
  idGenerator: IdGenerator;
}

export interface OperationResult {
  command: BatchCommand;
  /** Objects created by the operation, ready to become the new selection. */
  created: SelectionItem[];
  componentIds: Id[];
}

const TOLERANCE = 0.01;

function near(a: Vec2, b: Vec2, tolerance = TOLERANCE): boolean {
  return Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance;
}

function q(point: Vec2): Vec2 {
  return { x: quantizeMm(point.x), y: quantizeMm(point.y) };
}

// ---------------------------------------------------------------------------
// Working copy + diff
// ---------------------------------------------------------------------------

type Collection = 'symbols' | 'wires' | 'junctions' | 'labels' | 'powerPorts' | 'texts' | 'noConnects';

const COLLECTIONS: Array<[Collection, SchematicItemKind]> = [
  ['symbols', 'symbol'],
  ['wires', 'wire'],
  ['junctions', 'junction'],
  ['labels', 'label'],
  ['powerPorts', 'port'],
  ['texts', 'text'],
  ['noConnects', 'noConnect'],
];

class Draft {
  readonly original: Project;
  readonly context: EditContext;
  components: ComponentInstance[];
  private readonly sheets = new Map<Id, SchematicSheet>();

  constructor(project: Project, context: EditContext) {
    this.original = project;
    this.context = context;
    this.components = project.components.slice();
  }

  sheet(sheetId: Id): SchematicSheet {
    const existing = this.sheets.get(sheetId);
    if (existing) {
      return existing;
    }
    const source = this.original.schematic.sheets.find((sheet) => sheet.id === sheetId);
    if (!source) {
      throw new ModuleError('INVALID_COMMAND', `Unknown schematic sheet "${sheetId}"`);
    }
    const copy: SchematicSheet = {
      ...source,
      symbols: source.symbols.slice(),
      wires: source.wires.slice(),
      junctions: source.junctions.slice(),
      labels: source.labels.slice(),
      powerPorts: source.powerPorts.slice(),
      texts: source.texts.slice(),
      noConnects: source.noConnects.slice(),
    };
    this.sheets.set(sheetId, copy);
    return copy;
  }

  index(sheetId: Id): SheetIndex {
    return buildSheetIndex(this.sheet(sheetId), this.context.library);
  }

  touchedSheets(): SchematicSheet[] {
    return [...this.sheets.values()];
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }
  return stableStringify(a) === stableStringify(b);
}

interface Identified {
  id: string;
}

export function diffById<T extends Identified>(
  before: readonly T[],
  after: readonly T[],
  add: (item: T) => EditCommand,
  remove: (id: string) => EditCommand,
  update: (id: string, changes: Partial<T>, unset: string[]) => EditCommand,
): EditCommand[] {
  const beforeById = new Map<string, T>();
  for (const item of before) {
    beforeById.set(item.id, item);
  }
  const afterIds = new Set<string>();
  for (const item of after) {
    afterIds.add(item.id);
  }
  const commands: EditCommand[] = [];
  for (const item of before) {
    if (!afterIds.has(item.id)) {
      commands.push(remove(item.id));
    }
  }
  for (const item of after) {
    const previous = beforeById.get(item.id);
    if (!previous) {
      commands.push(add(item));
      continue;
    }
    if (previous === item) {
      continue;
    }
    const changes: Record<string, unknown> = {};
    const unset: string[] = [];
    const next = item as unknown as Record<string, unknown>;
    const prev = previous as unknown as Record<string, unknown>;
    for (const key of Object.keys(next)) {
      if (next[key] !== undefined && !sameValue(prev[key], next[key])) {
        changes[key] = next[key];
      }
    }
    for (const key of Object.keys(prev)) {
      if (prev[key] !== undefined && next[key] === undefined) {
        unset.push(key);
      }
    }
    if (Object.keys(changes).length > 0 || unset.length > 0) {
      commands.push(update(item.id, changes as Partial<T>, unset));
    }
  }
  return commands;
}

function commit(draft: Draft, label: string, extra: EditCommand[] = []): BatchCommand {
  const commands: EditCommand[] = [...extra];
  commands.push(
    ...diffById(
      draft.original.components,
      draft.components,
      (component) => ({ type: 'component.add', component }),
      (componentId) => ({ type: 'component.remove', componentId }),
      (componentId, changes, unset) =>
        unset.length > 0
          ? { type: 'component.update', componentId, changes, unset }
          : { type: 'component.update', componentId, changes },
    ),
  );
  for (const sheet of draft.touchedSheets()) {
    normalizeSheet(sheet, draft.context);
    const source = draft.original.schematic.sheets.find((entry) => entry.id === sheet.id) as SchematicSheet;
    for (const [collection, kind] of COLLECTIONS) {
      commands.push(
        ...diffById<Identified>(
          source[collection] as Identified[],
          sheet[collection] as Identified[],
          (item) => ({ type: 'schematic.item.add', sheetId: sheet.id, kind, item }) as EditCommand,
          (id) => ({ type: 'schematic.item.remove', sheetId: sheet.id, kind, id }),
          (id, changes, unset) =>
            (unset.length > 0
              ? { type: 'schematic.item.update', sheetId: sheet.id, kind, id, changes, unset }
              : { type: 'schematic.item.update', sheetId: sheet.id, kind, id, changes }) as EditCommand,
        ),
      );
    }
  }
  return withNetSync(draft.original, draft.context, label, commands);
}

/**
 * Wraps commands into one batch and appends the derived nets when the
 * connectivity changed. Use for any command list that touches the schematic.
 */
export function withNetSync(project: Project, context: EditContext, label: string, commands: EditCommand[]): BatchCommand {
  if (commands.length === 0) {
    return batch(label, []);
  }
  const next = applyCommand(project, batch(label, commands)).project;
  const derived = deriveNets(next, context.library, context.idGenerator);
  return batch(label, derived.changed ? [...commands, { type: 'nets.replace', nets: derived.nets }] : commands);
}

// ---------------------------------------------------------------------------
// Attachment lookup
// ---------------------------------------------------------------------------

export type Attachment =
  | { kind: 'pin'; componentId: Id; pinId: string }
  | { kind: 'junction'; junctionId: Id }
  | { kind: 'port'; portId: Id }
  | { kind: 'label'; labelId: Id }
  | { kind: 'wireEnd'; wireId: Id; end: 'start' | 'end' }
  | { kind: 'wireBody'; wireId: Id; segment: number }
  | { kind: 'none' };

export interface AttachmentOptions {
  tolerance?: number;
  ignoreWireIds?: ReadonlySet<Id>;
  ignorePortId?: Id;
  ignoreLabelId?: Id;
  ignorePinsOfComponents?: ReadonlySet<Id>;
}

/**
 * What a wire end placed at `point` should connect to. This is an EDITING aid:
 * the result is stored as an explicit reference, the position is never used again.
 */
export function findAttachment(index: SheetIndex, point: Vec2, options: AttachmentOptions = {}): Attachment {
  const tolerance = options.tolerance ?? TOLERANCE;
  for (const placed of index.pins.values()) {
    if (options.ignorePinsOfComponents?.has(placed.componentId)) {
      continue;
    }
    if (near(placed, point, tolerance)) {
      return { kind: 'pin', componentId: placed.componentId, pinId: placed.pinId };
    }
  }
  for (const junction of index.sheet.junctions) {
    if (near(junction, point, tolerance)) {
      return { kind: 'junction', junctionId: junction.id };
    }
  }
  for (const port of index.sheet.powerPorts) {
    if (port.id !== options.ignorePortId && near(port, point, tolerance)) {
      return { kind: 'port', portId: port.id };
    }
  }
  for (const label of index.sheet.labels) {
    if (label.id !== options.ignoreLabelId && near(label, point, tolerance)) {
      return { kind: 'label', labelId: label.id };
    }
  }
  for (const wire of index.sheet.wires) {
    if (options.ignoreWireIds?.has(wire.id)) {
      continue;
    }
    if (wire.start.kind === 'free' && near(wire.start, point, tolerance)) {
      return { kind: 'wireEnd', wireId: wire.id, end: 'start' };
    }
    if (wire.end.kind === 'free' && near(wire.end, point, tolerance)) {
      return { kind: 'wireEnd', wireId: wire.id, end: 'end' };
    }
  }
  for (const wire of index.sheet.wires) {
    if (options.ignoreWireIds?.has(wire.id)) {
      continue;
    }
    const polyline = wirePolyline(index, wire);
    if (!polyline) {
      continue;
    }
    for (let segment = 0; segment + 1 < polyline.length; segment += 1) {
      const a = polyline[segment] as Vec2;
      const b = polyline[segment + 1] as Vec2;
      const closest = pointSegmentClosest(point.x, point.y, a.x, a.y, b.x, b.y);
      if (closest.distSq <= tolerance * tolerance) {
        const first = polyline[0] as Vec2;
        const last = polyline[polyline.length - 1] as Vec2;
        if (near(first, point, tolerance) || near(last, point, tolerance)) {
          continue; // the ends are handled through their own references
        }
        return { kind: 'wireBody', wireId: wire.id, segment };
      }
    }
  }
  return { kind: 'none' };
}

function cleanBends(start: Vec2, points: readonly Vec2[], end: Vec2): Vec2[] {
  const simplified = simplifyPolyline([start, ...points, end]);
  if (simplified.length <= 2) {
    return [];
  }
  let bends = simplified.slice(1, -1);
  // simplifyPolyline may have dropped a coincident end point; guard both ends.
  if (bends.length > 0 && near(bends[0] as Vec2, start)) {
    bends = bends.slice(1);
  }
  if (bends.length > 0 && near(bends[bends.length - 1] as Vec2, end)) {
    bends = bends.slice(0, -1);
  }
  return bends;
}

function replaceWire(sheet: SchematicSheet, wire: SchematicWire): void {
  const index = sheet.wires.findIndex((entry) => entry.id === wire.id);
  if (index >= 0) {
    sheet.wires[index] = wire;
  } else {
    sheet.wires.push(wire);
  }
}

/** Splits a wire at `point`; both halves end at `node`. Returns the two wires. */
function splitWire(
  sheet: SchematicSheet,
  index: SheetIndex,
  wireId: Id,
  segment: number,
  point: Vec2,
  node: SchematicWireEnd,
  context: EditContext,
): void {
  const wire = sheet.wires.find((entry) => entry.id === wireId);
  if (!wire) {
    return;
  }
  const polyline = wirePolyline(index, wire);
  if (!polyline) {
    return;
  }
  const start = polyline[0] as Vec2;
  const end = polyline[polyline.length - 1] as Vec2;
  const before = wire.points.slice(0, segment);
  const after = wire.points.slice(segment);
  replaceWire(sheet, { id: wire.id, start: wire.start, points: cleanBends(start, before, point), end: node });
  sheet.wires.push({
    id: context.idGenerator('wire'),
    start: node,
    points: cleanBends(point, after, end),
    end: wire.end,
  });
}

/** Turns an Attachment into a wire end, creating junctions / splitting wires as needed. */
function attach(
  sheet: SchematicSheet,
  point: Vec2,
  attachment: Attachment,
  context: EditContext,
): SchematicWireEnd {
  switch (attachment.kind) {
    case 'pin':
      return { kind: 'pin', componentId: attachment.componentId, pinId: attachment.pinId };
    case 'junction':
      return { kind: 'junction', junctionId: attachment.junctionId };
    case 'port':
      return { kind: 'port', portId: attachment.portId };
    case 'label':
      return { kind: 'label', labelId: attachment.labelId };
    case 'wireEnd': {
      const junction: SchematicJunction = { id: context.idGenerator('junction'), ...q(point) };
      sheet.junctions.push(junction);
      const wire = sheet.wires.find((entry) => entry.id === attachment.wireId);
      if (wire) {
        replaceWire(sheet, { ...wire, [attachment.end]: { kind: 'junction', junctionId: junction.id } });
      }
      return { kind: 'junction', junctionId: junction.id };
    }
    case 'wireBody': {
      const junction: SchematicJunction = { id: context.idGenerator('junction'), ...q(point) };
      sheet.junctions.push(junction);
      const node: SchematicWireEnd = { kind: 'junction', junctionId: junction.id };
      splitWire(sheet, buildSheetIndex(sheet, context.library), attachment.wireId, attachment.segment, point, node, context);
      return node;
    }
    default:
      return { kind: 'free', ...q(point) };
  }
}

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

/**
 * Brings a working sheet into canonical form:
 *  - free wire ends that sit exactly on a pin / junction / port / label / other
 *    free end become explicit references,
 *  - junctions with fewer than three wire ends are dissolved (two wires through
 *    a junction are merged into one),
 *  - degenerate wires are removed,
 *  - no-connect markers of pins that no longer exist are dropped.
 */
export function normalizeSheet(sheet: SchematicSheet, context: EditContext): void {
  for (let pass = 0; pass < 64; pass += 1) {
    let changed = false;
    let index = buildSheetIndex(sheet, context.library);

    // 1. explicit re-attachment of free ends
    for (const wire of sheet.wires.slice()) {
      for (const which of ['start', 'end'] as const) {
        const current = sheet.wires.find((entry) => entry.id === wire.id);
        const end = current?.[which];
        if (!current || !end || end.kind !== 'free') {
          continue;
        }
        const attachment = findAttachment(index, end, { ignoreWireIds: new Set([current.id]) });
        if (attachment.kind === 'none' || attachment.kind === 'wireBody') {
          continue;
        }
        const reference = attach(sheet, end, attachment, context);
        const refreshed = sheet.wires.find((entry) => entry.id === wire.id);
        if (refreshed) {
          replaceWire(sheet, { ...refreshed, [which]: reference });
        }
        index = buildSheetIndex(sheet, context.library);
        changed = true;
      }
    }

    // 2. degenerate wires
    for (const wire of sheet.wires.slice()) {
      const polyline = wirePolyline(index, wire);
      const zeroLength = polyline !== null && polyline.every((point) => near(point, polyline[0] as Vec2));
      const sameReference = sameWireEnd(wire.start, wire.end);
      const bothFree = wire.start.kind === 'free' && wire.end.kind === 'free';
      if ((sameReference && wire.points.length === 0) || (zeroLength && (bothFree || sameReference))) {
        sheet.wires = sheet.wires.filter((entry) => entry.id !== wire.id);
        changed = true;
      }
    }

    // 3. junction clean-up
    const usage = new Map<Id, Array<{ wireId: Id; end: 'start' | 'end' }>>();
    for (const wire of sheet.wires) {
      for (const which of ['start', 'end'] as const) {
        const end = wire[which];
        if (end.kind === 'junction') {
          const list = usage.get(end.junctionId) ?? [];
          list.push({ wireId: wire.id, end: which });
          usage.set(end.junctionId, list);
        }
      }
    }
    for (const junction of sheet.junctions.slice()) {
      const refs = usage.get(junction.id) ?? [];
      if (refs.length >= 3) {
        continue;
      }
      const position = { x: junction.x, y: junction.y };
      if (refs.length === 2 && (refs[0] as { wireId: Id }).wireId !== (refs[1] as { wireId: Id }).wireId) {
        const first = refs[0] as { wireId: Id; end: 'start' | 'end' };
        const second = refs[1] as { wireId: Id; end: 'start' | 'end' };
        const wireA = sheet.wires.find((entry) => entry.id === first.wireId);
        const wireB = sheet.wires.find((entry) => entry.id === second.wireId);
        if (!wireA || !wireB) {
          continue;
        }
        const index2 = buildSheetIndex(sheet, context.library);
        // Orient A to end at the junction and B to start at it.
        const aStart = first.end === 'end' ? wireA.start : wireA.end;
        const aPoints = first.end === 'end' ? wireA.points : wireA.points.slice().reverse();
        const bEnd = second.end === 'start' ? wireB.end : wireB.start;
        const bPoints = second.end === 'start' ? wireB.points : wireB.points.slice().reverse();
        const startPosition = resolveWireEnd(index2, aStart) ?? position;
        const endPosition = resolveWireEnd(index2, bEnd) ?? position;
        const merged: SchematicWire = {
          id: wireA.id,
          start: aStart,
          points: cleanBends(startPosition, [...aPoints, position, ...bPoints], endPosition),
          end: bEnd,
        };
        sheet.wires = sheet.wires.filter((entry) => entry.id !== wireB.id);
        replaceWire(sheet, merged);
      } else if (refs.length === 2) {
        continue; // one wire looping through the junction – leave it alone
      } else if (refs.length === 1) {
        const only = refs[0] as { wireId: Id; end: 'start' | 'end' };
        const wire = sheet.wires.find((entry) => entry.id === only.wireId);
        if (wire) {
          replaceWire(sheet, { ...wire, [only.end]: { kind: 'free', ...position } });
        }
      }
      sheet.junctions = sheet.junctions.filter((entry) => entry.id !== junction.id);
      changed = true;
      break; // usage table is stale now; start another pass
    }

    if (!changed) {
      break;
    }
  }
  const index = buildSheetIndex(sheet, context.library);
  sheet.noConnects = sheet.noConnects.filter((marker) => index.pins.has(pinKey(marker.componentId, marker.pinId)));
}

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

/** Next unused reference designator for a prefix, for example "R7". */
export function nextReference(components: readonly ComponentInstance[], prefix: string): string {
  let highest = 0;
  const pattern = new RegExp(`^${prefix.replace(/[^A-Za-z]/g, '')}(\\d+)$`);
  for (const component of components) {
    const match = pattern.exec(component.reference);
    if (match) {
      highest = Math.max(highest, Number(match[1]));
    }
  }
  return `${prefix}${highest + 1}`;
}

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

export interface PlaceComponentArgs {
  sheetId: Id;
  definitionId: string;
  x: number;
  y: number;
  rotation?: Rotation90;
  mirror?: boolean;
  reference?: string;
  value?: string;
  footprintId?: string | null;
  parameters?: Record<string, ParameterValue>;
}

/** Adds a new component with all units of its symbol. */
export function placeComponent(project: Project, context: EditContext, args: PlaceComponentArgs): OperationResult {
  const definition = context.library.getComponentDefinition(args.definitionId);
  const symbol = context.library.symbolForDefinition(args.definitionId);
  if (!definition || !symbol) {
    throw new ModuleError('UNKNOWN_SYMBOL', `No schematic symbol for component definition "${args.definitionId}"`);
  }
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const component: ComponentInstance = {
    id: context.idGenerator('cmp'),
    definitionId: definition.id,
    reference: args.reference ?? nextReference(draft.components, definition.referencePrefix),
    value: args.value ?? definition.defaultValue ?? '',
    footprintId: args.footprintId !== undefined ? args.footprintId : (definition.defaultFootprintId ?? null),
  };
  if (args.parameters) {
    component.parameters = args.parameters;
  }
  draft.components.push(component);
  const created: SelectionItem[] = [];
  let cursorX = args.x;
  symbol.units.forEach((unit, unitIndex) => {
    const bounds = unitBounds(unit).full;
    if (unitIndex > 0) {
      cursorX = snapToGrid(cursorX - bounds.minX + SCHEMATIC_GRID * 2, SCHEMATIC_GRID);
    }
    const instance: SchematicSymbolInstance = {
      id: context.idGenerator('sym'),
      componentId: component.id,
      symbolId: symbol.id,
      unit: unitIndex,
      x: quantizeMm(cursorX),
      y: quantizeMm(args.y),
      rotation: args.rotation ?? 0,
      mirror: args.mirror ?? false,
    };
    sheet.symbols.push(instance);
    created.push({ kind: 'symbol', id: instance.id });
    cursorX += bounds.maxX;
  });
  connectCoincidentPins(sheet, context, new Set([component.id]));
  return { command: commit(draft, 'Bileşen ekle'), created, componentIds: [component.id] };
}

/**
 * Pins of the given components that sit exactly on a pin of another component,
 * on a wire body or on a port/label get an explicit zero-length wire (or split
 * the wire). Called for objects the user just placed or moved.
 */
function connectCoincidentPins(sheet: SchematicSheet, context: EditContext, componentIds: ReadonlySet<Id>): void {
  let index = buildSheetIndex(sheet, context.library);
  const connected = new Set<string>();
  for (const wire of sheet.wires) {
    for (const end of [wire.start, wire.end]) {
      if (end.kind === 'pin') {
        connected.add(pinKey(end.componentId, end.pinId));
      }
    }
  }
  for (const placed of [...index.pins.values()]) {
    if (!componentIds.has(placed.componentId) || connected.has(pinKey(placed.componentId, placed.pinId))) {
      continue;
    }
    const attachment = findAttachment(index, placed, { ignorePinsOfComponents: new Set([placed.componentId]) });
    if (attachment.kind === 'none' || attachment.kind === 'wireEnd') {
      continue; // free wire ends are picked up by normalizeSheet
    }
    const reference = attach(sheet, placed, attachment, context);
    sheet.wires.push({
      id: context.idGenerator('wire'),
      start: { kind: 'pin', componentId: placed.componentId, pinId: placed.pinId },
      points: [],
      end: reference,
    });
    index = buildSheetIndex(sheet, context.library);
  }
}

function connectNode(sheet: SchematicSheet, context: EditContext, point: Vec2, node: SchematicWireEnd, options: AttachmentOptions): void {
  const index = buildSheetIndex(sheet, context.library);
  const attachment = findAttachment(index, point, options);
  if (attachment.kind === 'none') {
    return;
  }
  if (attachment.kind === 'wireBody') {
    splitWire(sheet, index, attachment.wireId, attachment.segment, point, node, context);
    return;
  }
  if (attachment.kind === 'wireEnd') {
    const wire = sheet.wires.find((entry) => entry.id === attachment.wireId);
    if (wire) {
      replaceWire(sheet, { ...wire, [attachment.end]: node });
    }
    return;
  }
  sheet.wires.push({
    id: context.idGenerator('wire'),
    start: attach(sheet, point, attachment, context),
    points: [],
    end: node,
  });
}

export function placePowerPort(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; x: number; y: number; netName: string; style: 'ground' | 'supply'; rotation?: Rotation90 },
): OperationResult {
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const port: SchematicPowerPort = {
    id: context.idGenerator('port'),
    netName: args.netName,
    style: args.style,
    x: quantizeMm(args.x),
    y: quantizeMm(args.y),
    rotation: args.rotation ?? 0,
  };
  sheet.powerPorts.push(port);
  connectNode(sheet, context, port, { kind: 'port', portId: port.id }, { ignorePortId: port.id });
  return { command: commit(draft, 'Güç simgesi ekle'), created: [{ kind: 'port', id: port.id }], componentIds: [] };
}

export function placeLabel(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; x: number; y: number; name: string; scope?: 'local' | 'global'; rotation?: Rotation90 },
): OperationResult {
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const label: SchematicNetLabel = {
    id: context.idGenerator('label'),
    name: args.name,
    scope: args.scope ?? 'local',
    x: quantizeMm(args.x),
    y: quantizeMm(args.y),
    rotation: args.rotation ?? 0,
  };
  sheet.labels.push(label);
  connectNode(sheet, context, label, { kind: 'label', labelId: label.id }, { ignoreLabelId: label.id });
  return { command: commit(draft, 'Ağ etiketi ekle'), created: [{ kind: 'label', id: label.id }], componentIds: [] };
}

export function placeText(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; x: number; y: number; text: string; size?: number },
): OperationResult {
  const draft = new Draft(project, context);
  const text: SchematicText = {
    id: context.idGenerator('text'),
    text: args.text,
    x: quantizeMm(args.x),
    y: quantizeMm(args.y),
    size: args.size ?? 2.5,
    rotation: 0,
  };
  draft.sheet(args.sheetId).texts.push(text);
  return { command: commit(draft, 'Metin ekle'), created: [{ kind: 'text', id: text.id }], componentIds: [] };
}

/** Toggles the explicit "not connected" marker of a pin. */
export function toggleNoConnect(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; componentId: Id; pinId: string },
): OperationResult {
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const existing = sheet.noConnects.find(
    (marker) => marker.componentId === args.componentId && marker.pinId === args.pinId,
  );
  if (existing) {
    sheet.noConnects = sheet.noConnects.filter((marker) => marker.id !== existing.id);
    return { command: commit(draft, 'Bağlantısız işaretini kaldır'), created: [], componentIds: [] };
  }
  const marker = { id: context.idGenerator('nc'), componentId: args.componentId, pinId: args.pinId };
  sheet.noConnects.push(marker);
  return { command: commit(draft, 'Bağlantısız işareti ekle'), created: [{ kind: 'noConnect', id: marker.id }], componentIds: [] };
}

// ---------------------------------------------------------------------------
// Wires and junctions
// ---------------------------------------------------------------------------

/**
 * Adds a wire along `points` (start, optional bends, end). Each end becomes an
 * explicit reference to whatever it was drawn onto: a pin, a junction, a power
 * port, a label, another wire (which is split and gets a junction) or nothing.
 * Passing OVER a pin or wire without ending there does not connect.
 */
export function addWire(project: Project, context: EditContext, args: { sheetId: Id; points: Vec2[] }): OperationResult {
  const points = simplifyPolyline(args.points.map(q));
  if (points.length < 2) {
    return { command: batch('Bağlantı oluştur', []), created: [], componentIds: [] };
  }
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const startPoint = points[0] as Vec2;
  const endPoint = points[points.length - 1] as Vec2;
  const start = attach(sheet, startPoint, findAttachment(draft.index(args.sheetId), startPoint), context);
  const end = attach(sheet, endPoint, findAttachment(draft.index(args.sheetId), endPoint), context);
  const wire: SchematicWire = {
    id: context.idGenerator('wire'),
    start,
    points: points.slice(1, -1),
    end,
  };
  if (sameWireEnd(start, end) && wire.points.length === 0) {
    return { command: batch('Bağlantı oluştur', []), created: [], componentIds: [] };
  }
  sheet.wires.push(wire);
  const command = commit(draft, 'Bağlantı oluştur');
  const survived = sheet.wires.some((entry) => entry.id === wire.id);
  return { command, created: survived ? [{ kind: 'wire', id: wire.id }] : [], componentIds: [] };
}

/**
 * Places an explicit junction at `point`, electrically joining every wire that
 * passes through or ends there. This is the only way crossing wires become connected.
 */
export function placeJunction(project: Project, context: EditContext, args: { sheetId: Id; x: number; y: number }): OperationResult {
  const point = q(args);
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  let index = draft.index(args.sheetId);
  const existing = sheet.junctions.find((junction) => near(junction, point));
  const junction: SchematicJunction = existing ?? { id: context.idGenerator('junction'), ...point };
  if (!existing) {
    sheet.junctions.push(junction);
  }
  const node: SchematicWireEnd = { kind: 'junction', junctionId: junction.id };
  let touched = 0;
  for (let guard = 0; guard < 64; guard += 1) {
    index = buildSheetIndex(sheet, context.library);
    let hit: { wireId: Id; segment: number } | null = null;
    for (const wire of sheet.wires) {
      const polyline = wirePolyline(index, wire);
      if (!polyline) {
        continue;
      }
      if (near(polyline[0] as Vec2, point) || near(polyline[polyline.length - 1] as Vec2, point)) {
        continue;
      }
      for (let segment = 0; segment + 1 < polyline.length; segment += 1) {
        const a = polyline[segment] as Vec2;
        const b = polyline[segment + 1] as Vec2;
        if (pointSegmentClosest(point.x, point.y, a.x, a.y, b.x, b.y).distSq <= TOLERANCE * TOLERANCE) {
          hit = { wireId: wire.id, segment };
          break;
        }
      }
      if (hit) {
        break;
      }
    }
    if (!hit) {
      break;
    }
    splitWire(sheet, index, hit.wireId, hit.segment, point, node, context);
    touched += 1;
  }
  for (const wire of sheet.wires.slice()) {
    for (const which of ['start', 'end'] as const) {
      const end = wire[which];
      if (end.kind === 'free' && near(end, point)) {
        const current = sheet.wires.find((entry) => entry.id === wire.id);
        if (current) {
          replaceWire(sheet, { ...current, [which]: node });
          touched += 1;
        }
      }
    }
  }
  if (touched === 0 && !existing) {
    return { command: batch('Bağlantı noktası ekle', []), created: [], componentIds: [] };
  }
  const command = commit(draft, 'Bağlantı noktası ekle');
  const survived = sheet.junctions.some((entry) => entry.id === junction.id);
  return { command, created: survived ? [{ kind: 'junction', id: junction.id }] : [], componentIds: [] };
}

// ---------------------------------------------------------------------------
// Move / rotate / mirror
// ---------------------------------------------------------------------------

function selectionSets(items: readonly SelectionItem[]): Record<string, Set<Id>> {
  const sets: Record<string, Set<Id>> = {
    symbol: new Set(),
    wire: new Set(),
    junction: new Set(),
    label: new Set(),
    port: new Set(),
    text: new Set(),
    noConnect: new Set(),
  };
  for (const item of items) {
    sets[item.kind]?.add(item.id);
  }
  return sets;
}

function adjustBends(oldPolyline: readonly Vec2[], newStart: Vec2, newEnd: Vec2): Vec2[] {
  const oldStart = oldPolyline[0] as Vec2;
  const oldEnd = oldPolyline[oldPolyline.length - 1] as Vec2;
  const bends = oldPolyline.slice(1, -1).map((point) => ({ x: point.x, y: point.y }));
  if (bends.length === 0) {
    if (newStart.x === newEnd.x || newStart.y === newEnd.y) {
      return [];
    }
    const wasHorizontal = oldStart.y === oldEnd.y && oldStart.x !== oldEnd.x;
    const wasVertical = oldStart.x === oldEnd.x && oldStart.y !== oldEnd.y;
    if (wasHorizontal) {
      return orthogonalBends(newStart, newEnd, true, true);
    }
    if (wasVertical) {
      return orthogonalBends(newStart, newEnd, false, true);
    }
    return orthogonalBends(newStart, newEnd, true, false);
  }
  const first = bends[0] as Vec2;
  if (oldStart.y === first.y) {
    first.y = newStart.y;
  } else if (oldStart.x === first.x) {
    first.x = newStart.x;
  }
  const last = bends[bends.length - 1] as Vec2;
  if (oldEnd.y === last.y) {
    last.y = newEnd.y;
  } else if (oldEnd.x === last.x) {
    last.x = newEnd.x;
  }
  return bends;
}

/** Re-shapes wires after the objects their ends refer to have been transformed. */
function followWires(
  sheet: SchematicSheet,
  before: SheetIndex,
  context: EditContext,
  rigidWires: ReadonlySet<Id>,
  transformPoint: (point: Vec2) => Vec2,
): void {
  const after = buildSheetIndex(sheet, context.library);
  sheet.wires = sheet.wires.map((wire) => {
    const original = before.wires.get(wire.id);
    const oldPolyline = original ? wirePolyline(before, original) : null;
    if (rigidWires.has(wire.id)) {
      const moved: SchematicWire = {
        ...wire,
        points: wire.points.map((point) => q(transformPoint(point))),
        start: wire.start.kind === 'free' ? { kind: 'free', ...q(transformPoint(wire.start)) } : wire.start,
        end: wire.end.kind === 'free' ? { kind: 'free', ...q(transformPoint(wire.end)) } : wire.end,
      };
      const newStart = resolveWireEnd(after, moved.start);
      const newEnd = resolveWireEnd(after, moved.end);
      if (newStart && newEnd) {
        moved.points = cleanBends(newStart, moved.points, newEnd);
      }
      return moved;
    }
    if (!oldPolyline) {
      return wire;
    }
    const newStart = resolveWireEnd(after, wire.start);
    const newEnd = resolveWireEnd(after, wire.end);
    if (!newStart || !newEnd) {
      return wire;
    }
    const oldStart = oldPolyline[0] as Vec2;
    const oldEnd = oldPolyline[oldPolyline.length - 1] as Vec2;
    const startMoved = !near(oldStart, newStart, 1e-9);
    const endMoved = !near(oldEnd, newEnd, 1e-9);
    if (!startMoved && !endMoved) {
      return wire;
    }
    if (startMoved && endMoved) {
      const transformedStart = q(transformPoint(oldStart));
      const transformedEnd = q(transformPoint(oldEnd));
      if (near(transformedStart, newStart, 1e-9) && near(transformedEnd, newEnd, 1e-9)) {
        // Both ends followed the same transformation: move the whole wire rigidly.
        return { ...wire, points: cleanBends(newStart, wire.points.map((point) => q(transformPoint(point))), newEnd) };
      }
    }
    return { ...wire, points: cleanBends(newStart, adjustBends(oldPolyline, newStart, newEnd), newEnd) };
  });
}

function movedComponents(sheet: SchematicSheet, symbolIds: ReadonlySet<Id>): Set<Id> {
  const result = new Set<Id>();
  for (const symbol of sheet.symbols) {
    if (symbolIds.has(symbol.id)) {
      result.add(symbol.componentId);
    }
  }
  return result;
}

export function moveItems(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; items: readonly SelectionItem[]; dx: number; dy: number },
): OperationResult {
  const dx = quantizeMm(args.dx);
  const dy = quantizeMm(args.dy);
  if ((dx === 0 && dy === 0) || args.items.length === 0) {
    return { command: batch('Taşı', []), created: [], componentIds: [] };
  }
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const before = indexSheet(project.schematic.sheets.find((entry) => entry.id === args.sheetId) as SchematicSheet, context.library);
  const sets = selectionSets(args.items);
  const translate = <T extends { x: number; y: number }>(item: T): T => ({
    ...item,
    x: quantizeMm(item.x + dx),
    y: quantizeMm(item.y + dy),
  });
  sheet.symbols = sheet.symbols.map((item) => ((sets.symbol as Set<Id>).has(item.id) ? translate(item) : item));
  sheet.junctions = sheet.junctions.map((item) => ((sets.junction as Set<Id>).has(item.id) ? translate(item) : item));
  sheet.labels = sheet.labels.map((item) => ((sets.label as Set<Id>).has(item.id) ? translate(item) : item));
  sheet.powerPorts = sheet.powerPorts.map((item) => ((sets.port as Set<Id>).has(item.id) ? translate(item) : item));
  sheet.texts = sheet.texts.map((item) => ((sets.text as Set<Id>).has(item.id) ? translate(item) : item));
  followWires(sheet, before, context, sets.wire as Set<Id>, (point) => ({ x: point.x + dx, y: point.y + dy }));
  connectCoincidentPins(sheet, context, movedComponents(sheet, sets.symbol as Set<Id>));
  return { command: commit(draft, 'Taşı'), created: [], componentIds: [] };
}

function selectionCentre(sheet: SchematicSheet, sets: Record<string, Set<Id>>): Vec2 | null {
  const points: Vec2[] = [];
  for (const item of sheet.symbols) {
    if ((sets.symbol as Set<Id>).has(item.id)) {
      points.push(item);
    }
  }
  for (const item of sheet.junctions) {
    if ((sets.junction as Set<Id>).has(item.id)) {
      points.push(item);
    }
  }
  for (const item of sheet.labels) {
    if ((sets.label as Set<Id>).has(item.id)) {
      points.push(item);
    }
  }
  for (const item of sheet.powerPorts) {
    if ((sets.port as Set<Id>).has(item.id)) {
      points.push(item);
    }
  }
  for (const item of sheet.texts) {
    if ((sets.text as Set<Id>).has(item.id)) {
      points.push(item);
    }
  }
  for (const wire of sheet.wires) {
    if ((sets.wire as Set<Id>).has(wire.id)) {
      points.push(...wire.points);
      if (wire.start.kind === 'free') {
        points.push(wire.start);
      }
      if (wire.end.kind === 'free') {
        points.push(wire.end);
      }
    }
  }
  if (points.length === 0) {
    return null;
  }
  const minX = Math.min(...points.map((point) => point.x));
  const maxX = Math.max(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxY = Math.max(...points.map((point) => point.y));
  return {
    x: snapToGrid((minX + maxX) / 2, SCHEMATIC_GRID),
    y: snapToGrid((minY + maxY) / 2, SCHEMATIC_GRID),
  };
}

export type TransformKind = 'rotate_ccw' | 'rotate_cw' | 'mirror_x' | 'mirror_y';

/**
 * Rotates (90 degree steps) or mirrors the selection about its centre.
 * mirror_x flips left/right, mirror_y flips up/down.
 */
export function transformItems(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; items: readonly SelectionItem[]; kind: TransformKind },
): OperationResult {
  const label = args.kind.startsWith('rotate') ? 'Döndür' : 'Aynala';
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const sets = selectionSets(args.items);
  const centre = selectionCentre(sheet, sets);
  if (!centre) {
    return { command: batch(label, []), created: [], componentIds: [] };
  }
  const before = indexSheet(project.schematic.sheets.find((entry) => entry.id === args.sheetId) as SchematicSheet, context.library);
  const mapPoint = (point: Vec2): Vec2 => {
    const rx = point.x - centre.x;
    const ry = point.y - centre.y;
    switch (args.kind) {
      case 'rotate_ccw': {
        const rotated = rotate90(rx, ry, 90);
        return { x: centre.x + rotated.x, y: centre.y + rotated.y };
      }
      case 'rotate_cw': {
        const rotated = rotate90(rx, ry, 270);
        return { x: centre.x + rotated.x, y: centre.y + rotated.y };
      }
      case 'mirror_x':
        return { x: centre.x - rx, y: point.y };
      default:
        return { x: point.x, y: centre.y - ry };
    }
  };
  const mapRotation = (rotation: Rotation90): Rotation90 => {
    switch (args.kind) {
      case 'rotate_ccw':
        return nextRotation(rotation, false);
      case 'rotate_cw':
        return nextRotation(rotation, true);
      case 'mirror_x':
        return ((360 - rotation) % 360) as Rotation90;
      default:
        return ((540 - rotation) % 360) as Rotation90;
    }
  };
  const mirroring = args.kind === 'mirror_x' || args.kind === 'mirror_y';
  sheet.symbols = sheet.symbols.map((item) =>
    (sets.symbol as Set<Id>).has(item.id)
      ? { ...item, ...q(mapPoint(item)), rotation: mapRotation(item.rotation), mirror: mirroring ? !item.mirror : item.mirror }
      : item,
  );
  sheet.junctions = sheet.junctions.map((item) => ((sets.junction as Set<Id>).has(item.id) ? { ...item, ...q(mapPoint(item)) } : item));
  sheet.labels = sheet.labels.map((item) =>
    (sets.label as Set<Id>).has(item.id) ? { ...item, ...q(mapPoint(item)), rotation: mirroring ? item.rotation : mapRotation(item.rotation) } : item,
  );
  sheet.powerPorts = sheet.powerPorts.map((item) =>
    (sets.port as Set<Id>).has(item.id) ? { ...item, ...q(mapPoint(item)), rotation: mapRotation(item.rotation) } : item,
  );
  sheet.texts = sheet.texts.map((item) =>
    (sets.text as Set<Id>).has(item.id) ? { ...item, ...q(mapPoint(item)), rotation: mirroring ? item.rotation : mapRotation(item.rotation) } : item,
  );
  followWires(sheet, before, context, sets.wire as Set<Id>, mapPoint);
  connectCoincidentPins(sheet, context, movedComponents(sheet, sets.symbol as Set<Id>));
  return { command: commit(draft, label), created: [], componentIds: [] };
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

function detachReferences(
  sheet: SchematicSheet,
  before: SheetIndex,
  shouldDetach: (end: SchematicWireEnd) => boolean,
): void {
  sheet.wires = sheet.wires.map((wire) => {
    let next = wire;
    for (const which of ['start', 'end'] as const) {
      const end = wire[which];
      if (end.kind !== 'free' && shouldDetach(end)) {
        const position = resolveWireEnd(before, end);
        if (position) {
          next = { ...next, [which]: { kind: 'free', ...q(position) } };
        }
      }
    }
    return next;
  });
}

/**
 * Deletes the selection. Deleting any unit of a component deletes the whole
 * component (all units on all sheets). Wires that were attached to a deleted
 * object stay in place with a free end, so the remaining connectivity is exact.
 */
export function deleteItems(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; items: readonly SelectionItem[] },
): OperationResult {
  if (args.items.length === 0) {
    return { command: batch('Sil', []), created: [], componentIds: [] };
  }
  const draft = new Draft(project, context);
  const sets = selectionSets(args.items);
  const activeSheet = draft.sheet(args.sheetId);
  const removedComponents = movedComponents(activeSheet, sets.symbol as Set<Id>);
  draft.components = draft.components.filter((component) => !removedComponents.has(component.id));
  for (const source of project.schematic.sheets) {
    const involved = source.id === args.sheetId || source.symbols.some((symbol) => removedComponents.has(symbol.componentId));
    if (!involved) {
      continue;
    }
    const sheet = draft.sheet(source.id);
    const before = indexSheet(source, context.library);
    const onActive = source.id === args.sheetId;
    const junctions = onActive ? (sets.junction as Set<Id>) : new Set<Id>();
    const ports = onActive ? (sets.port as Set<Id>) : new Set<Id>();
    const labels = onActive ? (sets.label as Set<Id>) : new Set<Id>();
    detachReferences(sheet, before, (end) => {
      switch (end.kind) {
        case 'pin':
          return removedComponents.has(end.componentId);
        case 'junction':
          return junctions.has(end.junctionId);
        case 'port':
          return ports.has(end.portId);
        case 'label':
          return labels.has(end.labelId);
        default:
          return false;
      }
    });
    sheet.symbols = sheet.symbols.filter((symbol) => !removedComponents.has(symbol.componentId));
    sheet.noConnects = sheet.noConnects.filter((marker) => !removedComponents.has(marker.componentId));
    if (onActive) {
      sheet.wires = sheet.wires.filter((wire) => !(sets.wire as Set<Id>).has(wire.id));
      sheet.junctions = sheet.junctions.filter((item) => !junctions.has(item.id));
      sheet.powerPorts = sheet.powerPorts.filter((item) => !ports.has(item.id));
      sheet.labels = sheet.labels.filter((item) => !labels.has(item.id));
      sheet.texts = sheet.texts.filter((item) => !(sets.text as Set<Id>).has(item.id));
      sheet.noConnects = sheet.noConnects.filter((item) => !(sets.noConnect as Set<Id>).has(item.id));
    }
    // A wire whose both ends lost their object is only clutter: remove it.
    const sourceWires = new Map(source.wires.map((wire) => [wire.id, wire]));
    sheet.wires = sheet.wires.filter((wire) => {
      const original = sourceWires.get(wire.id);
      if (!original) {
        return true;
      }
      const startDetached = original.start.kind !== 'free' && wire.start.kind === 'free';
      const endDetached = original.end.kind !== 'free' && wire.end.kind === 'free';
      const startFree = wire.start.kind === 'free';
      const endFree = wire.end.kind === 'free';
      return !((startDetached || endDetached) && startFree && endFree);
    });
  }
  return { command: commit(draft, 'Sil'), created: [], componentIds: [...removedComponents] };
}

// ---------------------------------------------------------------------------
// Copy / paste / duplicate
// ---------------------------------------------------------------------------

export interface SchematicClipboard {
  kind: 'notreda-schematic-clipboard';
  version: 1;
  origin: Vec2;
  components: ComponentInstance[];
  symbols: SchematicSymbolInstance[];
  wires: SchematicWire[];
  junctions: SchematicJunction[];
  labels: SchematicNetLabel[];
  powerPorts: SchematicPowerPort[];
  texts: SchematicText[];
}

export function copyItems(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; items: readonly SelectionItem[] },
): SchematicClipboard | null {
  const sheet = project.schematic.sheets.find((entry) => entry.id === args.sheetId);
  if (!sheet || args.items.length === 0) {
    return null;
  }
  const index = indexSheet(sheet, context.library);
  const sets = selectionSets(args.items);
  const componentIds = movedComponents(sheet, sets.symbol as Set<Id>);
  const symbols = sheet.symbols.filter((symbol) => componentIds.has(symbol.componentId));
  const junctionIds = sets.junction as Set<Id>;
  const portIds = sets.port as Set<Id>;
  const labelIds = sets.label as Set<Id>;
  const wires = sheet.wires
    .filter((wire) => (sets.wire as Set<Id>).has(wire.id))
    .map((wire) => {
      const keep = (end: SchematicWireEnd): SchematicWireEnd => {
        const inside =
          (end.kind === 'pin' && componentIds.has(end.componentId)) ||
          (end.kind === 'junction' && junctionIds.has(end.junctionId)) ||
          (end.kind === 'port' && portIds.has(end.portId)) ||
          (end.kind === 'label' && labelIds.has(end.labelId)) ||
          end.kind === 'free';
        if (inside) {
          return end;
        }
        const position = resolveWireEnd(index, end) ?? { x: 0, y: 0 };
        return { kind: 'free', ...q(position) };
      };
      return { ...wire, start: keep(wire.start), end: keep(wire.end) };
    });
  const clipboard: SchematicClipboard = {
    kind: 'notreda-schematic-clipboard',
    version: 1,
    origin: { x: 0, y: 0 },
    components: project.components.filter((component) => componentIds.has(component.id)),
    symbols,
    wires,
    junctions: sheet.junctions.filter((item) => junctionIds.has(item.id)),
    labels: sheet.labels.filter((item) => labelIds.has(item.id)),
    powerPorts: sheet.powerPorts.filter((item) => portIds.has(item.id)),
    texts: sheet.texts.filter((item) => (sets.text as Set<Id>).has(item.id)),
  };
  const anchors: Vec2[] = [
    ...clipboard.symbols,
    ...clipboard.junctions,
    ...clipboard.labels,
    ...clipboard.powerPorts,
    ...clipboard.texts,
    ...clipboard.wires.flatMap((wire) => wire.points),
  ];
  if (anchors.length === 0) {
    for (const wire of clipboard.wires) {
      if (wire.start.kind === 'free') {
        anchors.push(wire.start);
      }
      if (wire.end.kind === 'free') {
        anchors.push(wire.end);
      }
    }
  }
  if (anchors.length === 0) {
    return null;
  }
  clipboard.origin = {
    x: snapToGrid(Math.min(...anchors.map((point) => point.x)), SCHEMATIC_GRID),
    y: snapToGrid(Math.min(...anchors.map((point) => point.y)), SCHEMATIC_GRID),
  };
  return clipboard;
}

/** Inserts clipboard content so that its origin lands on `at`. All identifiers are new. */
export function pasteClipboard(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; clipboard: SchematicClipboard; at: Vec2 },
): OperationResult {
  const { clipboard } = args;
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const dx = quantizeMm(args.at.x - clipboard.origin.x);
  const dy = quantizeMm(args.at.y - clipboard.origin.y);
  const componentMap = new Map<Id, Id>();
  const junctionMap = new Map<Id, Id>();
  const portMap = new Map<Id, Id>();
  const labelMap = new Map<Id, Id>();
  const created: SelectionItem[] = [];
  const shift = <T extends { x: number; y: number }>(item: T): T => ({
    ...item,
    x: quantizeMm(item.x + dx),
    y: quantizeMm(item.y + dy),
  });
  for (const component of clipboard.components) {
    const definition = context.library.getComponentDefinition(component.definitionId);
    const prefix = definition?.referencePrefix ?? (component.reference.replace(/\d+$/, '') || 'U');
    const copy: ComponentInstance = {
      ...component,
      id: context.idGenerator('cmp'),
      reference: nextReference(draft.components, prefix),
    };
    delete copy.transform;
    componentMap.set(component.id, copy.id);
    draft.components.push(copy);
  }
  for (const symbol of clipboard.symbols) {
    const componentId = componentMap.get(symbol.componentId);
    if (!componentId) {
      continue;
    }
    const copy = { ...shift(symbol), id: context.idGenerator('sym'), componentId };
    sheet.symbols.push(copy);
    created.push({ kind: 'symbol', id: copy.id });
  }
  for (const junction of clipboard.junctions) {
    const copy = { ...shift(junction), id: context.idGenerator('junction') };
    junctionMap.set(junction.id, copy.id);
    sheet.junctions.push(copy);
    created.push({ kind: 'junction', id: copy.id });
  }
  for (const port of clipboard.powerPorts) {
    const copy = { ...shift(port), id: context.idGenerator('port') };
    portMap.set(port.id, copy.id);
    sheet.powerPorts.push(copy);
    created.push({ kind: 'port', id: copy.id });
  }
  for (const label of clipboard.labels) {
    const copy = { ...shift(label), id: context.idGenerator('label') };
    labelMap.set(label.id, copy.id);
    sheet.labels.push(copy);
    created.push({ kind: 'label', id: copy.id });
  }
  for (const text of clipboard.texts) {
    const copy = { ...shift(text), id: context.idGenerator('text') };
    sheet.texts.push(copy);
    created.push({ kind: 'text', id: copy.id });
  }
  const remap = (end: SchematicWireEnd): SchematicWireEnd => {
    switch (end.kind) {
      case 'pin': {
        const componentId = componentMap.get(end.componentId);
        return componentId ? { kind: 'pin', componentId, pinId: end.pinId } : { kind: 'free', x: 0, y: 0 };
      }
      case 'junction':
        return { kind: 'junction', junctionId: junctionMap.get(end.junctionId) ?? end.junctionId };
      case 'port':
        return { kind: 'port', portId: portMap.get(end.portId) ?? end.portId };
      case 'label':
        return { kind: 'label', labelId: labelMap.get(end.labelId) ?? end.labelId };
      default:
        return { kind: 'free', x: quantizeMm(end.x + dx), y: quantizeMm(end.y + dy) };
    }
  };
  for (const wire of clipboard.wires) {
    const copy: SchematicWire = {
      id: context.idGenerator('wire'),
      start: remap(wire.start),
      points: wire.points.map((point) => ({ x: quantizeMm(point.x + dx), y: quantizeMm(point.y + dy) })),
      end: remap(wire.end),
    };
    sheet.wires.push(copy);
    created.push({ kind: 'wire', id: copy.id });
  }
  const command = commit(draft, 'Yapıştır');
  const alive = new Set<string>();
  for (const [collection, kind] of COLLECTIONS) {
    for (const item of sheet[collection] as Identified[]) {
      alive.add(`${kind}:${item.id}`);
    }
  }
  return {
    command,
    created: created.filter((item) => alive.has(`${item.kind}:${item.id}`)),
    componentIds: [...componentMap.values()],
  };
}

export function duplicateItems(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; items: readonly SelectionItem[]; dx?: number; dy?: number },
): OperationResult {
  const clipboard = copyItems(project, context, args);
  if (!clipboard) {
    return { command: batch('Çoğalt', []), created: [], componentIds: [] };
  }
  const result = pasteClipboard(project, context, {
    sheetId: args.sheetId,
    clipboard,
    at: {
      x: clipboard.origin.x + (args.dx ?? SCHEMATIC_GRID * 4),
      y: clipboard.origin.y + (args.dy ?? SCHEMATIC_GRID * 4),
    },
  });
  return { ...result, command: batch('Çoğalt', result.command.commands) };
}

// ---------------------------------------------------------------------------
// Property edits
// ---------------------------------------------------------------------------

export function updateComponent(
  project: Project,
  context: EditContext,
  args: { componentId: Id; changes: Partial<Pick<ComponentInstance, 'reference' | 'value' | 'footprintId' | 'parameters' | 'pcbPolicy' | 'padMap'>> },
): BatchCommand {
  return withNetSync(project, context, 'Bileşen özelliklerini değiştir', [
    { type: 'component.update', componentId: args.componentId, changes: args.changes },
  ]);
}

export function updateLabel(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; labelId: Id; changes: Partial<Pick<SchematicNetLabel, 'name' | 'scope'>> },
): BatchCommand {
  return withNetSync(project, context, 'Ağ etiketini değiştir', [
    { type: 'schematic.item.update', sheetId: args.sheetId, kind: 'label', id: args.labelId, changes: args.changes },
  ]);
}

export function updatePowerPort(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; portId: Id; changes: Partial<Pick<SchematicPowerPort, 'netName' | 'style'>> },
): BatchCommand {
  return withNetSync(project, context, 'Güç simgesini değiştir', [
    { type: 'schematic.item.update', sheetId: args.sheetId, kind: 'port', id: args.portId, changes: args.changes },
  ]);
}

export function updateText(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; textId: Id; changes: Partial<Pick<SchematicText, 'text' | 'size'>> },
): BatchCommand {
  return batch('Metni değiştir', [
    { type: 'schematic.item.update', sheetId: args.sheetId, kind: 'text', id: args.textId, changes: args.changes },
  ]);
}

/** Replaces the bend points of a wire (interactive wire editing). */
export function reshapeWire(
  project: Project,
  context: EditContext,
  args: { sheetId: Id; wireId: Id; points: Vec2[]; start?: Vec2; end?: Vec2 },
): OperationResult {
  const draft = new Draft(project, context);
  const sheet = draft.sheet(args.sheetId);
  const wire = sheet.wires.find((entry) => entry.id === args.wireId);
  if (!wire) {
    return { command: batch('Bağlantıyı düzenle', []), created: [], componentIds: [] };
  }
  const index = draft.index(args.sheetId);
  let next: SchematicWire = { ...wire };
  if (args.start && wire.start.kind === 'free') {
    next = { ...next, start: { kind: 'free', ...q(args.start) } };
  }
  if (args.end && wire.end.kind === 'free') {
    next = { ...next, end: { kind: 'free', ...q(args.end) } };
  }
  const start = resolveWireEnd(index, next.start);
  const end = resolveWireEnd(index, next.end);
  if (!start || !end) {
    return { command: batch('Bağlantıyı düzenle', []), created: [], componentIds: [] };
  }
  next.points = cleanBends(start, args.points.map(q), end);
  replaceWire(sheet, next);
  return { command: commit(draft, 'Bağlantıyı düzenle'), created: [], componentIds: [] };
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

export function addSheet(project: Project, context: EditContext, name?: string): { command: BatchCommand; sheetId: Id } {
  const sheetId = context.idGenerator('sheet');
  const sheet: SchematicSheet = {
    id: sheetId,
    name: name ?? `Sayfa ${project.schematic.sheets.length + 1}`,
    width: 297,
    height: 210,
    symbols: [],
    wires: [],
    junctions: [],
    labels: [],
    powerPorts: [],
    texts: [],
    noConnects: [],
  };
  return { command: batch('Sayfa ekle', [{ type: 'schematic.sheet.add', sheet }]), sheetId };
}

/** Removes a sheet together with the components that are drawn only on it. */
export function removeSheet(project: Project, context: EditContext, sheetId: Id): BatchCommand {
  const sheet = project.schematic.sheets.find((entry) => entry.id === sheetId);
  if (!sheet || project.schematic.sheets.length <= 1) {
    return batch('Sayfayı sil', []);
  }
  const onSheet = new Set(sheet.symbols.map((symbol) => symbol.componentId));
  const elsewhere = new Set<Id>();
  for (const other of project.schematic.sheets) {
    if (other.id === sheetId) {
      continue;
    }
    for (const symbol of other.symbols) {
      elsewhere.add(symbol.componentId);
    }
  }
  const commands: EditCommand[] = [{ type: 'schematic.sheet.remove', sheetId }];
  for (const componentId of onSheet) {
    if (!elsewhere.has(componentId)) {
      commands.push({ type: 'component.remove', componentId });
    }
  }
  return withNetSync(project, context, 'Sayfayı sil', commands);
}
