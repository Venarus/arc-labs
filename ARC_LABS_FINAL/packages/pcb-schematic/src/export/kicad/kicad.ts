/**
 * The project as KiCad files: project settings, schematic and board (format of KiCad 7, which every later
 * version opens). Symbols and footprints are written into the files, so no library has to be installed.
 *
 * The sheet is scaled by 2.54 / 2.5: the symbols here sit on a 2.5 mm module, those of KiCad on 100 mil.
 */
import { zipSync, strToU8 } from 'fflate';
import type { FootprintLibrary } from '../../footprints/registry';
import { pinIdForPad } from '../../footprints/registry';
import type { FootprintDefinition, FootprintPad } from '../../footprints/types';
import { footprintToBoard } from '../../geometry/transform';
import { indexSheet, resolveWireEnd, wirePolyline } from '../../schematic/model';
import type { CopperLayerId, PcbLayerId, Project, SchematicSheet } from '../../shared/types';
import type { SymbolLibrary } from '../../symbols/registry';
import type { SymbolDefinition, SymbolGraphic, SymbolPin } from '../../symbols/types';
import { quote, stableUuid, write, type Expression } from './sexpr';

const SCALE = 2.54 / 2.5;
/** Space between two sheets that are written side by side. */
const SHEET_GAP = 25.4;
const LIBRARY = 'ArcLabs';

export interface KicadFile {
  name: string;
  content: string;
}

export interface KicadExport {
  files: KicadFile[];
  /** What the files do not hold, ready to be shown. */
  notes: string[];
}

export interface KicadOptions {
  locale?: 'tr' | 'en';
}

const PIN_TYPES: Readonly<Record<string, string>> = {
  input: 'input',
  output: 'output',
  bidirectional: 'bidirectional',
  'tri-state': 'tri_state',
  'open-collector': 'open_collector',
  'open-emitter': 'open_emitter',
  'no-connect': 'no_connect',
};

const LAYERS: Readonly<Partial<Record<PcbLayerId, string>>> = {
  top_copper: 'F.Cu',
  inner1_copper: 'In1.Cu',
  inner2_copper: 'In2.Cu',
  bottom_copper: 'B.Cu',
  top_mask: 'F.Mask',
  bottom_mask: 'B.Mask',
  top_silk: 'F.SilkS',
  bottom_silk: 'B.SilkS',
  top_paste: 'F.Paste',
  bottom_paste: 'B.Paste',
  outline: 'Edge.Cuts',
};

const effects = (size: number, ...more: Expression[]): Expression => ['effects', ['font', ['size', size, size]], ...more];
const safe = (text: string): string => text.replace(/[\s/"\\:]+/g, '_').replace(/^_+|_+$/g, '') || 'X';
const stem = (name: string): string => safe(name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/İ/g, 'I')).replace(/[^A-Za-z0-9_.-]+/g, '_').slice(0, 60) || 'arc-labs';

/* ------------------------------------------------------------------ */
/* Names of the nets                                                   */
/* ------------------------------------------------------------------ */

interface NetNames {
  /** Name as KiCad has it: a global label gives "GND", a local one "/OUT". */
  full: ReadonlyMap<string, string>;
  bare: ReadonlyMap<string, string>;
  global: ReadonlySet<string>;
}

function nameNets(project: Project): NetNames {
  const shared = new Set<string>();
  for (const sheet of project.schematic.sheets) {
    for (const port of sheet.powerPorts) shared.add(port.netName);
    for (const label of sheet.labels) if (label.scope === 'global') shared.add(label.name);
  }
  // With several sheets on one page a local name would meet the same name of another sheet: all are global then.
  const several = project.schematic.sheets.filter((sheet) => sheet.symbols.length > 0).length > 1;
  const taken = new Set<string>();
  const bare = new Map<string, string>();
  const full = new Map<string, string>();
  const global = new Set<string>();
  for (const net of project.nets) {
    const base = safe(net.name || net.id);
    let name = base;
    for (let copy = 2; taken.has(name); copy += 1) name = `${base}_${copy}`;
    taken.add(name);
    bare.set(net.id, name);
    if (several || shared.has(net.name)) global.add(net.id);
    full.set(net.id, global.has(net.id) ? name : `/${name}`);
  }
  return { bare, full, global };
}

/* ------------------------------------------------------------------ */
/* Symbols                                                             */
/* ------------------------------------------------------------------ */

const point = (keyword: string, x: number, y: number): Expression => [keyword, x * SCALE, -y * SCALE];
const STROKE: Expression = ['stroke', ['width', 0.254], ['type', 'default']];
const fillOf = (fill: string | undefined): Expression => ['fill', ['type', fill === 'body' ? 'background' : fill === 'solid' ? 'outline' : 'none']];

function graphic(shape: SymbolGraphic): Expression {
  switch (shape.type) {
    case 'line':
      return ['polyline', ['pts', point('xy', shape.x1, shape.y1), point('xy', shape.x2, shape.y2)], STROKE, fillOf('none')];
    case 'polyline': {
      const points: Expression[] = [];
      for (let index = 0; index + 1 < shape.points.length; index += 2) points.push(point('xy', shape.points[index] as number, shape.points[index + 1] as number));
      if (shape.closed && points[0]) points.push(points[0]);
      return ['polyline', ['pts', ...points], STROKE, fillOf(shape.fill)];
    }
    case 'rect':
      return ['rectangle', point('start', shape.x, shape.y), point('end', shape.x + shape.width, shape.y + shape.height), STROKE, fillOf(shape.fill)];
    case 'circle':
      return ['circle', point('center', shape.cx, shape.cy), ['radius', shape.r * SCALE], STROKE, fillOf(shape.fill)];
    case 'arc': {
      const at = (degrees: number): [number, number] => [shape.cx + shape.r * Math.cos((degrees * Math.PI) / 180), shape.cy + shape.r * Math.sin((degrees * Math.PI) / 180)];
      return ['arc', point('start', ...at(shape.startDeg)), point('mid', ...at((shape.startDeg + shape.endDeg) / 2)), point('end', ...at(shape.endDeg)), STROKE, fillOf('none')];
    }
    case 'text':
      return ['text', quote(shape.text), ['at', shape.x * SCALE, -shape.y * SCALE, 0], effects(shape.size * SCALE)];
  }
}

/** Angle of a pin: from its connection point towards the body. */
const PIN_ANGLE = { left: 0, down: 90, right: 180, up: 270 } as const;

function pin(entry: SymbolPin): Expression {
  const shape = entry.decoration === 'invert' ? 'inverted' : entry.decoration === 'clock' ? 'clock' : 'line';
  return [
    'pin',
    PIN_TYPES[entry.electricalType] ?? 'passive',
    shape,
    ['at', entry.x * SCALE, -entry.y * SCALE, PIN_ANGLE[entry.side]],
    ['length', entry.length * SCALE],
    ['name', quote(entry.hideName ? '~' : entry.name || '~'), effects(1.27)],
    ['number', quote(entry.number || entry.id), effects(1.27)],
  ];
}

const property = (name: string, value: string, x: number, y: number, hidden: boolean, angle = 0): Expression => ['property', quote(name), quote(value), ['at', x, y, angle], effects(1.27, ...(hidden ? [['hide'] as Expression] : []))];

function librarySymbol(symbol: SymbolDefinition, footprint: string, inLibrary = false): Expression {
  const id = safe(symbol.id);
  const numbersHidden = symbol.units.every((unit) => unit.pins.every((entry) => entry.hideNumber));
  return [
    'symbol',
    quote(inLibrary ? id : `${LIBRARY}:${id}`),
    ...(numbersHidden ? [['pin_numbers', 'hide'] as Expression] : []),
    ['pin_names', ['offset', 0.508]],
    ['in_bom', 'yes'],
    ['on_board', 'yes'],
    property('Reference', symbol.referencePrefix, 0, 5.08, false),
    property('Value', symbol.defaultValue || symbol.name.en, 0, -5.08, false),
    property('Footprint', footprint, 0, 0, true),
    property('Datasheet', symbol.verification.sources[0]?.url ?? '~', 0, 0, true),
    ...symbol.units.map((unit, index): Expression => ['symbol', quote(`${id}_${index + 1}_1`), ...unit.graphics.map(graphic), ...unit.pins.map(pin)]),
  ];
}

/* ------------------------------------------------------------------ */
/* Schematic                                                           */
/* ------------------------------------------------------------------ */

function sheetItems(project: Project, sheet: SchematicSheet, symbols: SymbolLibrary, names: NetNames, offset: number, context: { root: string; project: string; footprintOf(componentId: string): string }): Expression[] {
  const items: Expression[] = [];
  const index = indexSheet(sheet, symbols);
  const x = (value: number): number => value * SCALE + offset;
  const y = (value: number): number => value * SCALE;
  const netOfPin = new Map<string, string>(project.nets.flatMap((net) => net.pins.map((entry) => [`${entry.componentId}\u0000${entry.pinId}`, net.id] as const)));
  const components = new Map(project.components.map((component) => [component.id, component]));

  for (const junction of sheet.junctions) items.push(['junction', ['at', x(junction.x), y(junction.y)], ['diameter', 0], ['color', 0, 0, 0, 0], ['uuid', stableUuid(`junction:${junction.id}`)]]);

  // A label for every net on this sheet that has none, so that the board and the sheet use the same names.
  const labelled = new Set<string>();
  const label = (netId: string, at: { x: number; y: number }, angle: number, id: string): void => {
    const name = names.bare.get(netId);
    if (name === undefined) return;
    const justify: Expression = ['justify', angle === 180 ? 'right' : 'left', ...(names.global.has(netId) ? [] : ['bottom'])];
    items.push(
      names.global.has(netId)
        ? ['global_label', quote(name), ['shape', 'passive'], ['at', x(at.x), y(at.y), angle], effects(1.27, justify), ['uuid', stableUuid(`label:${id}`)]]
        : ['label', quote(name), ['at', x(at.x), y(at.y), angle], effects(1.27, justify), ['uuid', stableUuid(`label:${id}`)]],
    );
    labelled.add(netId);
  };
  const netByName = new Map(project.nets.map((net) => [net.name, net.id]));
  for (const port of sheet.powerPorts) {
    const netId = netByName.get(port.netName);
    if (netId !== undefined) label(netId, port, port.style === 'ground' ? 270 : 90, port.id);
  }
  for (const entry of sheet.labels) {
    const netId = netByName.get(entry.name);
    if (netId !== undefined) label(netId, entry, entry.rotation, entry.id);
  }

  const wired = new Set<string>();
  for (const wire of sheet.wires) {
    const line = wirePolyline(index, wire);
    if (!line) continue;
    for (let at = 1; at < line.length; at += 1) {
      const from = line[at - 1] as { x: number; y: number };
      const to = line[at] as { x: number; y: number };
      if (from.x === to.x && from.y === to.y) continue;
      items.push(['wire', ['pts', ['xy', x(from.x), y(from.y)], ['xy', x(to.x), y(to.y)]], ['stroke', ['width', 0], ['type', 'default']], ['uuid', stableUuid(`wire:${wire.id}:${at}`)]]);
    }
    for (const end of [wire.start, wire.end]) {
      if (end.kind !== 'pin') continue;
      wired.add(`${end.componentId}\u0000${end.pinId}`);
      const netId = netOfPin.get(`${end.componentId}\u0000${end.pinId}`);
      const position = resolveWireEnd(index, end);
      if (netId !== undefined && position && !labelled.has(netId)) label(netId, position, 0, `auto:${sheet.id}:${netId}`);
    }
  }

  const free = new Set<string>(sheet.noConnects.map((marker) => `${marker.componentId}\u0000${marker.pinId}`));
  for (const placed of index.pins.values()) {
    const key = `${placed.componentId}\u0000${placed.pinId}`;
    const netId = netOfPin.get(key);
    const members = netId === undefined ? 0 : (project.nets.find((net) => net.id === netId)?.pins.length ?? 0);
    if (members < 2 || free.has(key)) {
      if (!wired.has(key)) items.push(['no_connect', ['at', x(placed.x), y(placed.y)], ['uuid', stableUuid(`free:${key}`)]]);
    } else if (!wired.has(key) && netId !== undefined) {
      // The connection exists but was not drawn: the label at the pin makes it.
      label(netId, placed, { right: 0, up: 90, left: 180, down: 270 }[placed.side], `pin:${key}`);
    }
  }

  for (const text of sheet.texts) items.push(['text', quote(text.text), ['at', x(text.x), y(text.y), text.rotation], effects(text.size * SCALE, ['justify', 'left', 'bottom']), ['uuid', stableUuid(`text:${text.id}`)]]);

  for (const instance of sheet.symbols) {
    const definition = symbols.getSymbol(instance.symbolId);
    const component = components.get(instance.componentId);
    if (!definition || !component) continue;
    const at: Expression = ['at', x(instance.x), y(instance.y), instance.rotation];
    items.push([
      'symbol',
      ['lib_id', quote(`${LIBRARY}:${safe(definition.id)}`)],
      at,
      ...(instance.mirror ? [['mirror', instance.rotation % 180 === 0 ? 'y' : 'x'] as Expression] : []),
      ['unit', instance.unit + 1],
      ['in_bom', 'yes'],
      ['on_board', 'yes'],
      ['dnp', 'no'],
      ['uuid', stableUuid(`symbol:${instance.id}`)],
      property('Reference', component.reference, x(instance.x), y(instance.y) - 6.35, false),
      property('Value', component.value || definition.name.en, x(instance.x), y(instance.y) + 6.35, false),
      property('Footprint', context.footprintOf(component.id), x(instance.x), y(instance.y), true),
      property('Datasheet', definition.verification.sources[0]?.url ?? '~', x(instance.x), y(instance.y), true),
      ...(definition.units[instance.unit]?.pins ?? []).map((entry): Expression => ['pin', quote(entry.number || entry.id), ['uuid', stableUuid(`pin:${instance.id}:${entry.id}`)]]),
      ['instances', ['project', quote(context.project), ['path', quote(`/${context.root}`), ['reference', quote(component.reference)], ['unit', instance.unit + 1]]]],
    ]);
  }
  return items;
}

function schematicFile(project: Project, symbols: SymbolLibrary, footprints: FootprintLibrary, names: NetNames, name: string): string {
  const root = stableUuid(`sheet:${project.id}`);
  const placed = new Map(project.pcb.footprints.flatMap((entry) => (entry.componentId ? [[entry.componentId, entry.footprintId] as const] : [])));
  const footprintOf = (componentId: string): string => {
    const id = placed.get(componentId);
    return id && footprints.get(id) ? `${LIBRARY}:${safe(id)}` : '';
  };
  const sheets = project.schematic.sheets.filter((sheet) => sheet.symbols.length > 0);
  const used = new Map<string, Expression>();
  const items: Expression[] = [];
  let offset = 0;
  let height = 210;
  for (const sheet of sheets) {
    for (const instance of sheet.symbols) {
      const definition = symbols.getSymbol(instance.symbolId);
      if (definition && !used.has(definition.id)) used.set(definition.id, librarySymbol(definition, footprintOf(instance.componentId)));
    }
    items.push(...sheetItems(project, sheet, symbols, names, offset, { root, project: name, footprintOf }));
    // The next sheet begins on the grid of 1.27 mm.
    offset = Math.ceil((offset + sheet.width * SCALE + SHEET_GAP) / 1.27) * 1.27;
    height = Math.max(height, sheet.height * SCALE);
  }
  const width = Math.max(297, offset - SHEET_GAP);
  const paper: Expression = width <= 297.01 && height <= 210.01 ? ['paper', quote('A4')] : width <= 420 && height <= 297 ? ['paper', quote('A3')] : ['paper', quote('User'), Math.ceil(width), Math.ceil(height)];
  return `${write(['kicad_sch', ['version', 20230121], ['generator', 'arclabs'], ['uuid', root], paper, ['title_block', ['title', quote(project.name)]], ['lib_symbols', ...used.values()], ...items, ['sheet_instances', ['path', quote('/'), ['page', quote('1')]]]])}\n`;
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

const LAYER_TABLE: readonly (readonly [number, string, string, string?])[] = [
  [32, 'B.Adhes', 'user', 'B.Adhesive'],
  [33, 'F.Adhes', 'user', 'F.Adhesive'],
  [34, 'B.Paste', 'user'],
  [35, 'F.Paste', 'user'],
  [36, 'B.SilkS', 'user', 'B.Silkscreen'],
  [37, 'F.SilkS', 'user', 'F.Silkscreen'],
  [38, 'B.Mask', 'user'],
  [39, 'F.Mask', 'user'],
  [44, 'Edge.Cuts', 'user'],
  [45, 'Margin', 'user'],
  [46, 'B.CrtYd', 'user', 'B.Courtyard'],
  [47, 'F.CrtYd', 'user', 'F.Courtyard'],
  [48, 'B.Fab', 'user'],
  [49, 'F.Fab', 'user'],
];

const line = (width: number): Expression => ['stroke', ['width', width], ['type', 'solid']];

function boardFile(project: Project, symbols: SymbolLibrary, footprints: FootprintLibrary, names: NetNames): string {
  const { pcb } = project;
  const copper = pcb.stackup.copperLayers;
  const netIds = project.nets.filter((net) => net.pins.length > 1);
  const netNumber = new Map(netIds.map((net, index) => [net.id, index + 1]));
  const netOf = (netId: string | null | undefined): Expression[] => (netId && netNumber.has(netId) ? [['net', netNumber.get(netId) as number, quote(names.full.get(netId) ?? '')]] : []);
  const netOfPin = new Map<string, string>(project.nets.flatMap((net) => net.pins.map((entry) => [`${entry.componentId}\u0000${entry.pinId}`, net.id] as const)));
  const layer = (id: CopperLayerId | PcbLayerId): string => LAYERS[id] ?? 'F.Cu';
  const open = new Map<string, number>();
  const openNets: Expression[] = [];
  /** KiCad gives every pin that is left open a net of its own; the same name keeps sheet and board in step. */
  const openNet = (reference: string, pinName: string, pinNumber: string): Expression => {
    const named = pinName !== '' && pinName !== '~' && pinName !== pinNumber ? `${pinName.replace(/\//g, '{slash}')}-` : '';
    const full = `unconnected-(${reference}-${named}Pad${pinNumber})`;
    let id = open.get(full);
    if (id === undefined) {
      id = netIds.length + open.size + 1;
      open.set(full, id);
      openNets.push(['net', id, quote(full)]);
    }
    return ['net', id, quote(full)];
  };
  const symbolInstance = new Map(project.schematic.sheets.flatMap((sheet) => sheet.symbols.map((instance) => [instance.componentId, instance.id] as const)).reverse());
  const items: Expression[] = [];

  for (const placement of pcb.footprints) {
    const definition = footprints.get(placement.footprintId);
    if (!definition) continue;
    const component = project.components.find((entry) => entry.id === placement.componentId);
    const top = placement.side === 'top';
    const mirrored = (id: string): string => (top ? id : id.replace(/^F\./, 'B.'));
    // On the bottom the coordinates of KiCad are those seen on the board: they are written as they lie there.
    const local = (px: number, py: number): readonly [number, number] => {
      if (top) return [px, py];
      const on = footprintToBoard(px, py, placement);
      return [on.x - placement.x, on.y - placement.y];
    };
    const turn = top ? placement.rotation : 0;
    const definitionOf = component ? symbols.getComponentDefinition(component.definitionId) : undefined;
    const symbol = component ? symbols.symbolForComponent(component) : undefined;
    const pinOf = (pinId: string | null): SymbolPin | undefined => (pinId === null ? undefined : symbol?.units.flatMap((unit) => unit.pins).find((entry) => entry.id === pinId));
    const numberOf = (pinId: string | null, pad: FootprintPad): string => {
      const own = pinOf(pinId);
      return own ? own.number || own.id : pad.number;
    };
    const graphics = definition.graphics.map((shape): Expression => {
      const on = mirrored(shape.layer === 'silk' ? 'F.SilkS' : shape.layer === 'fab' ? 'F.Fab' : 'F.CrtYd');
      const id = stableUuid(`graphic:${placement.id}:${definition.graphics.indexOf(shape)}`);
      if (shape.type === 'line') return ['fp_line', ['start', ...local(shape.x1, shape.y1)], ['end', ...local(shape.x2, shape.y2)], line(shape.width), ['layer', quote(on)], ['tstamp', id]];
      if (shape.type === 'circle') return ['fp_circle', ['center', ...local(shape.cx, shape.cy)], ['end', ...local(shape.cx + shape.r, shape.cy)], line(shape.width), ['fill', 'none'], ['layer', quote(on)], ['tstamp', id]];
      if (shape.type === 'arc') {
        const at = (degrees: number): readonly [number, number] => local(shape.cx + shape.r * Math.cos((degrees * Math.PI) / 180), shape.cy + shape.r * Math.sin((degrees * Math.PI) / 180));
        return ['fp_arc', ['start', ...at(shape.startDeg)], ['mid', ...at((shape.startDeg + shape.endDeg) / 2)], ['end', ...at(shape.endDeg)], line(shape.width), ['layer', quote(on)], ['tstamp', id]];
      }
      const points: Expression[] = [];
      for (let index = 0; index + 1 < shape.points.length; index += 2) points.push(['xy', ...local(shape.points[index] as number, shape.points[index + 1] as number)]);
      return ['fp_poly', ['pts', ...points], line(shape.width), ['fill', 'none'], ['layer', quote(on)], ['tstamp', id]];
    });
    const { courtyard } = definition;
    const corner = (cx: number, cy: number): Expression => ['xy', ...local(cx, cy)];
    items.push([
      'footprint',
      quote(`${LIBRARY}:${safe(definition.id)}`),
      ['layer', quote(top ? 'F.Cu' : 'B.Cu')],
      ['tstamp', stableUuid(`footprint:${placement.id}`)],
      ['at', placement.x, placement.y, turn],
      ...(component && symbolInstance.has(component.id) ? [['path', quote(`/${stableUuid(`symbol:${symbolInstance.get(component.id) as string}`)}`)] as Expression] : []),
      ['attr', definition.mounting === 'smd' ? 'smd' : 'through_hole'],
      ['fp_text', 'reference', quote(component?.reference ?? 'REF**'), ['at', ...local(0, courtyard.minY - 1), turn], ['layer', quote(mirrored('F.SilkS'))], effects(1, ...(top ? [] : [['justify', 'mirror'] as Expression])), ['tstamp', stableUuid(`reference:${placement.id}`)]],
      ['fp_text', 'value', quote(component?.value || definition.name.en), ['at', ...local(0, courtyard.maxY + 1), turn], ['layer', quote(mirrored('F.Fab'))], effects(1, ...(top ? [] : [['justify', 'mirror'] as Expression])), ['tstamp', stableUuid(`value:${placement.id}`)]],
      ...graphics,
      ...(definition.graphics.some((shape) => shape.layer === 'courtyard')
        ? []
        : [['fp_poly', ['pts', corner(courtyard.minX, courtyard.minY), corner(courtyard.maxX, courtyard.minY), corner(courtyard.maxX, courtyard.maxY), corner(courtyard.minX, courtyard.maxY)], line(0.05), ['fill', 'none'], ['layer', quote(mirrored('F.CrtYd'))], ['tstamp', stableUuid(`courtyard:${placement.id}`)]] as Expression]),
      ...definition.pads.map((pad, index) => padExpression(pad, index, definition)),
    ]);

    function padExpression(pad: FootprintPad, index: number, footprint: FootprintDefinition): Expression {
      const pinId = component && definitionOf ? pinIdForPad(component, definitionOf, pad) : null;
      const netId = pinId === null || !component ? undefined : netOfPin.get(`${component.id}\u0000${pinId}`);
      const angle = top ? (pad.rotation ?? 0) + placement.rotation : placement.rotation - (pad.rotation ?? 0);
      const through = pad.type !== 'smd';
      const drill: Expression[] = pad.drill ? [pad.drill.slotLength ? ['drill', 'oval', pad.drill.slotLength, pad.drill.diameter] : ['drill', pad.drill.diameter]] : [];
      return [
        'pad',
        quote(pad.type === 'npth' ? '' : numberOf(pinId, pad)),
        pad.type === 'npth' ? 'np_thru_hole' : through ? 'thru_hole' : 'smd',
        pad.shape,
        ['at', ...local(pad.x, pad.y), ((angle % 360) + 360) % 360],
        ['size', pad.width, pad.height],
        ...drill,
        through ? ['layers', quote('*.Cu'), quote('*.Mask')] : ['layers', quote(mirrored('F.Cu')), quote(mirrored('F.Paste')), quote(mirrored('F.Mask'))],
        ...(pad.shape === 'roundrect' ? [['roundrect_rratio', pad.cornerRatio ?? 0.25] as Expression] : []),
        ...(netOf(netId).length > 0 || !component || pinId === null || !symbolInstance.has(component.id) ? netOf(netId) : [openNet(component.reference, pinOf(pinId)?.hideName ? '' : (pinOf(pinId)?.name ?? ''), numberOf(pinId, pad))]),
        ...(pad.maskMargin === undefined ? [] : [['solder_mask_margin', pad.maskMargin] as Expression]),
        ['tstamp', stableUuid(`pad:${placement.id}:${footprint.id}:${index}`)],
      ];
    }
  }

  const { outline, cutouts } = pcb.board;
  const contour = (points: readonly { x: number; y: number }[], id: string): void =>
    points.forEach((from, index) => {
      const to = points[(index + 1) % points.length] as { x: number; y: number };
      items.push(['gr_line', ['start', from.x, from.y], ['end', to.x, to.y], line(0.1), ['layer', quote('Edge.Cuts')], ['tstamp', stableUuid(`edge:${id}:${index}`)]]);
    });
  contour(outline, 'board');
  cutouts.forEach((cutout, index) => contour(cutout.points, `cutout${index}`));
  for (const graphicLine of pcb.graphics) if (LAYERS[graphicLine.layer]) items.push(['gr_line', ['start', graphicLine.x1, graphicLine.y1], ['end', graphicLine.x2, graphicLine.y2], line(graphicLine.width), ['layer', quote(layer(graphicLine.layer))], ['tstamp', stableUuid(`line:${graphicLine.id}`)]]);
  for (const text of pcb.texts) if (LAYERS[text.layer]) items.push(['gr_text', quote(text.text), ['at', text.x, text.y, text.rotation], ['layer', quote(layer(text.layer))], ['tstamp', stableUuid(`text:${text.id}`)], effects(text.size, ...(text.layer.startsWith('bottom') ? [['justify', 'mirror'] as Expression] : []))]);
  for (const hole of pcb.holes) {
    items.push([
      'footprint',
      quote(`${LIBRARY}:Hole_${hole.diameter}mm`),
      ['layer', quote('F.Cu')],
      ['tstamp', stableUuid(`hole:${hole.id}`)],
      ['at', hole.x, hole.y],
      ['attr', 'exclude_from_pos_files', 'exclude_from_bom'],
      hole.plated && hole.padDiameter > hole.diameter
        ? ['pad', quote(''), 'thru_hole', 'circle', ['at', 0, 0], ['size', hole.padDiameter, hole.padDiameter], ['drill', hole.diameter], ['layers', quote('*.Cu'), quote('*.Mask')], ['tstamp', stableUuid(`holepad:${hole.id}`)]]
        : ['pad', quote(''), 'np_thru_hole', 'circle', ['at', 0, 0], ['size', hole.diameter, hole.diameter], ['drill', hole.diameter], ['layers', quote('*.Cu'), quote('*.Mask')], ['tstamp', stableUuid(`holepad:${hole.id}`)]],
    ]);
  }
  for (const track of pcb.tracks) items.push(['segment', ['start', track.x1, track.y1], ['end', track.x2, track.y2], ['width', track.width], ['layer', quote(layer(track.layer))], ['net', netNumber.get(track.netId) ?? 0], ['tstamp', stableUuid(`track:${track.id}`)]]);
  for (const via of pcb.vias) items.push(['via', ['at', via.x, via.y], ['size', via.diameter], ['drill', via.drill], ['layers', quote('F.Cu'), quote('B.Cu')], ['net', netNumber.get(via.netId) ?? 0], ['tstamp', stableUuid(`via:${via.id}`)]]);
  for (const zone of pcb.zones) {
    items.push([
      'zone',
      ['net', (zone.netId && netNumber.get(zone.netId)) || 0],
      ['net_name', quote((zone.netId && names.full.get(zone.netId)) || '')],
      ['layer', quote(layer(zone.layer))],
      ['tstamp', stableUuid(`zone:${zone.id}`)],
      ['hatch', 'edge', 0.5],
      ['priority', zone.priority],
      ['connect_pads', ...(zone.thermalRelief.enabled ? [] : ['yes']), ['clearance', zone.clearance]],
      ['min_thickness', zone.minWidth],
      ['fill', 'yes', ['thermal_gap', zone.thermalRelief.gap], ['thermal_bridge_width', Math.max(zone.thermalRelief.spokeWidth, zone.minWidth)]],
      ['polygon', ['pts', ...zone.outline.map((corner): Expression => ['xy', corner.x, corner.y])]],
      ...(zone.fill?.polygons ?? []).filter((polygon) => polygon.holes.length === 0).map((polygon): Expression => ['filled_polygon', ['layer', quote(layer(zone.layer))], ['pts', ...polygon.outer.map((corner): Expression => ['xy', corner.x, corner.y])]]),
    ]);
  }

  const copperTable: Expression[] = [
    [0, quote('F.Cu'), 'signal'],
    ...(copper.includes('inner1_copper') ? [[1, quote('In1.Cu'), 'signal'] as Expression] : []),
    ...(copper.includes('inner2_copper') ? [[2, quote('In2.Cu'), 'signal'] as Expression] : []),
    [31, quote('B.Cu'), 'signal'],
  ];
  return `${write([
    'kicad_pcb',
    ['version', 20221018],
    ['generator', 'arclabs'],
    ['general', ['thickness', pcb.board.thickness]],
    ['paper', quote('A4')],
    ['title_block', ['title', quote(project.name)]],
    ['layers', ...copperTable, ...LAYER_TABLE.map(([id, name, kind, alias]): Expression => [id, quote(name), kind, ...(alias ? [quote(alias)] : [])])],
    ['setup', ['pad_to_mask_clearance', 0.05]],
    ['net', 0, quote('')],
    ...netIds.map((net): Expression => ['net', netNumber.get(net.id) as number, quote(names.full.get(net.id) ?? '')]),
    ...openNets,
    ...items,
  ])}\n`;
}

/* ------------------------------------------------------------------ */
/* Project                                                             */
/* ------------------------------------------------------------------ */

function projectFile(project: Project, name: string): string {
  const { rules } = project.pcb;
  return `${JSON.stringify(
    {
      board: {
        design_settings: {
          defaults: {},
          rules: {
            min_clearance: rules.minClearance,
            min_copper_edge_clearance: rules.minCopperToEdge,
            min_hole_to_hole: rules.minHoleToHole,
            min_through_hole_diameter: rules.minHoleDiameter,
            min_track_width: rules.minTrackWidth,
            min_via_annular_width: rules.minAnnularRing,
            min_via_diameter: rules.minViaDiameter,
          },
        },
      },
      meta: { filename: `${name}.kicad_pro`, version: 1 },
      net_settings: {
        classes: [{ name: 'Default', clearance: rules.minClearance, track_width: rules.defaultTrackWidth, via_diameter: rules.defaultViaDiameter, via_drill: rules.defaultViaDrill, wire_width: 6, bus_width: 12, line_style: 0 }],
        meta: { version: 3 },
      },
      sheets: [[stableUuid(`sheet:${project.id}`), '']],
    },
    null,
    2,
  )}\n`;
}

/** A footprint as a file of its own, as it is before anything is placed. */
function libraryFootprint(definition: FootprintDefinition, numbers: ReadonlyMap<string, string>): string {
  const graphics = definition.graphics.map((shape, index): Expression => {
    const layer: Expression = ['layer', quote(shape.layer === 'silk' ? 'F.SilkS' : shape.layer === 'fab' ? 'F.Fab' : 'F.CrtYd')];
    const id: Expression = ['tstamp', stableUuid(`library:${definition.id}:${index}`)];
    if (shape.type === 'line') return ['fp_line', ['start', shape.x1, shape.y1], ['end', shape.x2, shape.y2], line(shape.width), layer, id];
    if (shape.type === 'circle') return ['fp_circle', ['center', shape.cx, shape.cy], ['end', shape.cx + shape.r, shape.cy], line(shape.width), ['fill', 'none'], layer, id];
    if (shape.type === 'arc') {
      const at = (degrees: number): readonly [number, number] => [shape.cx + shape.r * Math.cos((degrees * Math.PI) / 180), shape.cy + shape.r * Math.sin((degrees * Math.PI) / 180)];
      return ['fp_arc', ['start', ...at(shape.startDeg)], ['mid', ...at((shape.startDeg + shape.endDeg) / 2)], ['end', ...at(shape.endDeg)], line(shape.width), layer, id];
    }
    const points: Expression[] = [];
    for (let at = 0; at + 1 < shape.points.length; at += 2) points.push(['xy', shape.points[at] as number, shape.points[at + 1] as number]);
    return ['fp_poly', ['pts', ...points], line(shape.width), ['fill', 'none'], layer, id];
  });
  const { courtyard } = definition;
  return `${write([
    'footprint',
    quote(safe(definition.id)),
    ['version', 20221018],
    ['generator', 'arclabs'],
    ['layer', quote('F.Cu')],
    ['descr', quote(definition.name.en)],
    ['attr', definition.mounting === 'smd' ? 'smd' : 'through_hole'],
    ['fp_text', 'reference', quote('REF**'), ['at', 0, courtyard.minY - 1], ['layer', quote('F.SilkS')], effects(1)],
    ['fp_text', 'value', quote(safe(definition.id)), ['at', 0, courtyard.maxY + 1], ['layer', quote('F.Fab')], effects(1)],
    ...graphics,
    ...(definition.graphics.some((shape) => shape.layer === 'courtyard')
      ? []
      : [['fp_poly', ['pts', ['xy', courtyard.minX, courtyard.minY], ['xy', courtyard.maxX, courtyard.minY], ['xy', courtyard.maxX, courtyard.maxY], ['xy', courtyard.minX, courtyard.maxY]], line(0.05), ['fill', 'none'], ['layer', quote('F.CrtYd')]] as Expression]),
    ...definition.pads.map((pad): Expression => [
      'pad',
      quote(pad.type === 'npth' ? '' : (numbers.get(pad.number) ?? pad.number)),
      pad.type === 'npth' ? 'np_thru_hole' : pad.type === 'smd' ? 'smd' : 'thru_hole',
      pad.shape,
      ['at', pad.x, pad.y, pad.rotation ?? 0],
      ['size', pad.width, pad.height],
      ...(pad.drill ? [(pad.drill.slotLength ? ['drill', 'oval', pad.drill.slotLength, pad.drill.diameter] : ['drill', pad.drill.diameter]) as Expression] : []),
      pad.type === 'smd' ? ['layers', quote('F.Cu'), quote('F.Paste'), quote('F.Mask')] : ['layers', quote('*.Cu'), quote('*.Mask')],
      ...(pad.shape === 'roundrect' ? [['roundrect_rratio', pad.cornerRatio ?? 0.25] as Expression] : []),
      ...(pad.maskMargin === undefined ? [] : [['solder_mask_margin', pad.maskMargin] as Expression]),
    ]),
  ])}\n`;
}

/** The symbols and footprints of the project as libraries beside it, with the tables that announce them. */
function libraryFiles(project: Project, footprints: FootprintLibrary, symbols: SymbolLibrary): KicadFile[] {
  const used = new Map<string, SymbolDefinition>();
  const landOf = new Map<string, string>();
  const placed = new Map(project.pcb.footprints.flatMap((entry) => (entry.componentId && footprints.get(entry.footprintId) ? [[entry.componentId, `${LIBRARY}:${safe(entry.footprintId)}`] as const] : [])));
  for (const sheet of project.schematic.sheets) {
    for (const instance of sheet.symbols) {
      const definition = symbols.getSymbol(instance.symbolId);
      if (!definition || used.has(definition.id)) continue;
      used.set(definition.id, definition);
      landOf.set(definition.id, placed.get(instance.componentId) ?? '');
    }
  }
  const lands = new Map(project.pcb.footprints.flatMap((entry) => {
    const definition = footprints.get(entry.footprintId);
    return definition ? [[definition.id, definition] as const] : [];
  }));
  const table = (keyword: string, uri: string): string => `${write([keyword, ['version', 7], ['lib', ['name', quote(LIBRARY)], ['type', quote('KiCad')], ['uri', quote(uri)], ['options', quote('')], ['descr', quote('Arc Labs')]]])}\n`;
  return [
    { name: `${LIBRARY}.kicad_sym`, content: `${write(['kicad_symbol_lib', ['version', 20220914], ['generator', 'arclabs'], ...[...used].map(([id, definition]) => librarySymbol(definition, landOf.get(id) ?? '', true))])}\n` },
    { name: 'sym-lib-table', content: table('sym_lib_table', `\${KIPRJMOD}/${LIBRARY}.kicad_sym`) },
    ...[...lands.values()].map((definition) => ({ name: `${LIBRARY}.pretty/${safe(definition.id)}.kicad_mod`, content: libraryFootprint(definition, new Map()) })),
    { name: 'fp-lib-table', content: table('fp_lib_table', `\${KIPRJMOD}/${LIBRARY}.pretty`) },
  ];
}

export function exportKicad(project: Project, footprints: FootprintLibrary, symbols: SymbolLibrary, { locale = 'tr' }: KicadOptions = {}): KicadExport {
  const name = stem(project.name);
  const names = nameNets(project);
  const say = (turkish: string, english: string): string => (locale === 'en' ? english : turkish);
  const notes: string[] = [];
  const drawn = new Set(project.schematic.sheets.flatMap((sheet) => sheet.symbols.map((instance) => instance.componentId)));
  const joined = project.pcb.footprints.filter((entry) => footprints.get(entry.footprintId)?.internallyConnectedPads);
  if (joined.length > 0) notes.push(say('Buton gibi içten bağlı bacaklar KiCad’de bağlanmamış çizgiyle görünebilir; kartta kablo gerekmez.', 'Legs that are joined inside a part, as those of a button, may show an open connection in KiCad; the board needs no track there.'));
  const missing = project.components.filter((component) => !drawn.has(component.id) && symbols.symbolForComponent(component)).map((component) => component.reference);
  if (missing.length > 0) notes.push(say(`Şemaya çizilmemiş parçalar dosyada yok: ${missing.join(', ')}`, `Parts that are not drawn in the schematic are not in the file: ${missing.join(', ')}`));
  const files: KicadFile[] = [
    { name: `${name}.kicad_pro`, content: projectFile(project, name) },
    { name: `${name}.kicad_sch`, content: schematicFile(project, symbols, footprints, names, name) },
  ];
  if (project.pcb.footprints.length > 0 || project.pcb.board.outline.length > 0) files.push({ name: `${name}.kicad_pcb`, content: boardFile(project, symbols, footprints, names) });
  files.push(...libraryFiles(project, footprints, symbols));
  if (project.pcb.footprints.length === 0) notes.push(say('Kart henüz yerleştirilmediği için PCB dosyası yok; KiCad’de “Şemadan güncelle” ile başlayın.', 'There is no board file because nothing is placed yet; begin with “Update PCB from schematic” in KiCad.'));
  return { files, notes };
}

/** The files in one folder of a ZIP archive, ready to be unpacked and opened. */
export function kicadArchive(result: KicadExport): Uint8Array {
  const folder = (result.files[0]?.name ?? 'arc-labs.kicad_pro').replace(/\.kicad_pro$/, '');
  return zipSync(Object.fromEntries(result.files.map((file) => [`${folder}/${file.name}`, strToU8(file.content)])), { level: 6 });
}
