import { sideVector, symbolToSheet, transformPinSide, type PinSide } from '../geometry/transform';
import { LIMITS } from '../shared/limits';
import type { ValidationIssue } from '../shared/errors';
import type {
  ComponentDefinition,
  ComponentInstance,
  Id,
  LocaleCode,
  SchematicSymbolInstance,
} from '../shared/types';
import type { DefinedPart } from './builders';
import { DISCRETE_PARTS } from './library/discretes';
import { ELECTROMECHANICAL_PARTS } from './library/electromechanical';
import { IC_PARTS } from './library/ics';
import { MODULE_PARTS } from './library/modules';
import type { SymbolBounds, SymbolDefinition, SymbolGraphic, SymbolPin, SymbolUnit } from './types';
import { SYMBOL_VERIFICATION } from './verification';

export interface PlacedPin {
  componentId: Id;
  pinId: string;
  /** Symbol instance that draws the pin. */
  symbolInstanceId: Id;
  /** Connection point on the sheet. */
  x: number;
  y: number;
  /** Direction pointing away from the symbol body, on the sheet. */
  side: PinSide;
  pin: SymbolPin;
}

const PIN_TYPES = new Set([
  'input',
  'output',
  'bidirectional',
  'tri_state',
  'passive',
  'power_in',
  'power_out',
  'open_collector',
  'open_emitter',
  'no_connect',
  'unspecified',
]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= LIMITS.maxCoordinateMm;
}

/** Structural validation of a (possibly imported) symbol definition. */
export function validateSymbolDefinition(definition: SymbolDefinition): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string): void => {
    issues.push({ path, message });
  };
  if (!definition || typeof definition !== 'object') {
    return [{ path: '', message: 'symbol definition must be an object' }];
  }
  if (typeof definition.id !== 'string' || definition.id === '' || definition.id.length > LIMITS.maxNameLength) {
    add('id', 'missing or invalid symbol id');
  }
  if (typeof definition.componentDefinitionId !== 'string' || definition.componentDefinitionId === '') {
    add('componentDefinitionId', 'missing component definition reference');
  }
  if (!definition.name || typeof definition.name.tr !== 'string' || typeof definition.name.en !== 'string') {
    add('name', 'Turkish and English display names are required');
  }
  if (typeof definition.referencePrefix !== 'string' || !/^[A-Za-z]{1,4}$/.test(definition.referencePrefix)) {
    add('referencePrefix', 'reference prefix must be 1-4 letters');
  }
  if (!Array.isArray(definition.units) || definition.units.length === 0) {
    add('units', 'a symbol needs at least one unit');
    return issues;
  }
  const pinIds = new Set<string>();
  let pinCount = 0;
  let graphicCount = 0;
  definition.units.forEach((unit, unitIndex) => {
    if (!Array.isArray(unit.pins) || !Array.isArray(unit.graphics)) {
      add(`units[${unitIndex}]`, 'unit needs pins and graphics arrays');
      return;
    }
    graphicCount += unit.graphics.length;
    unit.graphics.forEach((graphic, graphicIndex) => {
      const problem = graphicProblem(graphic);
      if (problem) {
        add(`units[${unitIndex}].graphics[${graphicIndex}]`, problem);
      }
    });
    unit.pins.forEach((pin, pinIndex) => {
      const path = `units[${unitIndex}].pins[${pinIndex}]`;
      pinCount += 1;
      if (typeof pin.id !== 'string' || pin.id === '') {
        add(`${path}.id`, 'missing pin id');
      } else if (pinIds.has(pin.id)) {
        add(`${path}.id`, `duplicate pin id "${pin.id}"`);
      } else {
        pinIds.add(pin.id);
      }
      if (typeof pin.number !== 'string' || pin.number === '') {
        add(`${path}.number`, 'missing pin number');
      }
      if (typeof pin.name !== 'string') {
        add(`${path}.name`, 'missing pin name');
      }
      if (!isFiniteNumber(pin.x) || !isFiniteNumber(pin.y)) {
        add(`${path}`, 'pin position must be finite');
      } else if (!isOnModule(pin.x) || !isOnModule(pin.y)) {
        add(`${path}`, 'pin connection point must sit on the 2.5 mm module');
      }
      if (!['left', 'right', 'up', 'down'].includes(pin.side)) {
        add(`${path}.side`, 'invalid pin side');
      }
      if (!isFiniteNumber(pin.length) || pin.length < 0) {
        add(`${path}.length`, 'invalid pin length');
      }
      if (!PIN_TYPES.has(pin.electricalType)) {
        add(`${path}.electricalType`, 'invalid electrical pin type');
      }
    });
  });
  if (pinCount > LIMITS.maxSymbolPins) {
    add('units', 'too many pins');
  }
  if (graphicCount > LIMITS.maxSymbolGraphics) {
    add('units', 'too many graphic primitives');
  }
  const verification = definition.verification;
  if (!verification || !VERIFICATION_STATES.has(verification.status) || !Array.isArray(verification.sources)) {
    add('verification', 'verification needs a status (generic, datasheet, unverified) and a list of sources');
  }
  return issues;
}

const VERIFICATION_STATES: ReadonlySet<string> = new Set(['generic', 'datasheet', 'unverified']);
const GRAPHIC_FILLS: ReadonlySet<string> = new Set(['none', 'body', 'solid']);
const TEXT_ANCHORS: ReadonlySet<string> = new Set(['start', 'middle', 'end']);
/** Largest coordinate a symbol primitive may use (mm); keeps imported symbols drawable. */
const MAX_SYMBOL_EXTENT_MM = 1000;

function isSymbolCoordinate(value: unknown): value is number {
  return isFiniteNumber(value) && Math.abs(value) <= MAX_SYMBOL_EXTENT_MM;
}

/**
 * Checks one graphic primitive of an imported symbol. The renderer and the
 * bounds code read these fields without further checks, so a primitive that
 * is not exactly one of the known shapes is rejected here.
 */
function graphicProblem(graphic: SymbolGraphic): string | null {
  if (!graphic || typeof graphic !== 'object') {
    return 'graphic primitive must be an object';
  }
  const raw = graphic as unknown as Record<string, unknown>;
  const numbers = (...keys: string[]): boolean => keys.every((key) => isSymbolCoordinate(raw[key]));
  const fillOk = raw.fill === undefined || (typeof raw.fill === 'string' && GRAPHIC_FILLS.has(raw.fill));
  switch (raw.type) {
    case 'line':
      return numbers('x1', 'y1', 'x2', 'y2') ? null : 'line needs finite x1, y1, x2, y2';
    case 'polyline': {
      const points = raw.points;
      if (!Array.isArray(points) || points.length < 4 || points.length % 2 !== 0 || points.length > 2 * LIMITS.maxSymbolGraphics) {
        return 'polyline needs an even number of coordinates (at least two points)';
      }
      if (!points.every((value) => isSymbolCoordinate(value))) {
        return 'polyline coordinates must be finite';
      }
      if (raw.closed !== undefined && typeof raw.closed !== 'boolean') {
        return 'polyline "closed" must be a boolean';
      }
      return fillOk ? null : 'unknown fill';
    }
    case 'rect':
      if (!numbers('x', 'y', 'width', 'height') || (raw.width as number) < 0 || (raw.height as number) < 0) {
        return 'rect needs finite x, y and a non-negative width and height';
      }
      return fillOk ? null : 'unknown fill';
    case 'circle':
      if (!numbers('cx', 'cy', 'r') || (raw.r as number) <= 0) {
        return 'circle needs finite cx, cy and a positive radius';
      }
      return fillOk ? null : 'unknown fill';
    case 'arc':
      if (!numbers('cx', 'cy', 'r') || (raw.r as number) <= 0 || !isFiniteNumber(raw.startDeg) || !isFiniteNumber(raw.endDeg)) {
        return 'arc needs finite cx, cy, a positive radius and start/end angles';
      }
      return null;
    case 'text':
      if (!numbers('x', 'y', 'size') || (raw.size as number) <= 0) {
        return 'text needs finite x, y and a positive size';
      }
      if (typeof raw.text !== 'string' || raw.text.length > LIMITS.maxTextLength) {
        return 'text content must be a string of bounded length';
      }
      if (raw.anchor !== undefined && !(typeof raw.anchor === 'string' && TEXT_ANCHORS.has(raw.anchor))) {
        return 'unknown text anchor';
      }
      return null;
    default:
      return 'unknown graphic primitive type';
  }
}

function isOnModule(value: number): boolean {
  const steps = value / 2.5;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
}

function graphicBounds(graphic: SymbolGraphic, bounds: SymbolBounds): void {
  const include = (x: number, y: number): void => {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
  };
  switch (graphic.type) {
    case 'line':
      include(graphic.x1, graphic.y1);
      include(graphic.x2, graphic.y2);
      break;
    case 'polyline':
      for (let index = 0; index + 1 < graphic.points.length; index += 2) {
        include(graphic.points[index] as number, graphic.points[index + 1] as number);
      }
      break;
    case 'rect':
      include(graphic.x, graphic.y);
      include(graphic.x + graphic.width, graphic.y + graphic.height);
      break;
    case 'circle':
    case 'arc':
      include(graphic.cx - graphic.r, graphic.cy - graphic.r);
      include(graphic.cx + graphic.r, graphic.cy + graphic.r);
      break;
    case 'text': {
      const half = (graphic.text.length * graphic.size * 0.6) / 2;
      include(graphic.x - half, graphic.y - graphic.size / 2);
      include(graphic.x + half, graphic.y + graphic.size / 2);
      break;
    }
    default:
      break;
  }
}

const boundsCache = new WeakMap<SymbolUnit, { body: SymbolBounds; full: SymbolBounds }>();

/** Bounds of a unit in symbol-local coordinates: body only, and body + pins. */
export function unitBounds(unit: SymbolUnit): { body: SymbolBounds; full: SymbolBounds } {
  const cached = boundsCache.get(unit);
  if (cached) {
    return cached;
  }
  const body: SymbolBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const graphic of unit.graphics) {
    graphicBounds(graphic, body);
  }
  if (!Number.isFinite(body.minX)) {
    body.minX = -2.5;
    body.minY = -2.5;
    body.maxX = 2.5;
    body.maxY = 2.5;
  }
  const full: SymbolBounds = { ...body };
  for (const pin of unit.pins) {
    full.minX = Math.min(full.minX, pin.x);
    full.minY = Math.min(full.minY, pin.y);
    full.maxX = Math.max(full.maxX, pin.x);
    full.maxY = Math.max(full.maxY, pin.y);
  }
  const result = { body, full };
  boundsCache.set(unit, result);
  return result;
}

/** Sheet-space bounding box of a placed symbol unit. */
export function placedBounds(instance: SchematicSymbolInstance, unit: SymbolUnit, bodyOnly = false): SymbolBounds {
  const local = bodyOnly ? unitBounds(unit).body : unitBounds(unit).full;
  const corners = [
    symbolToSheet(local.minX, local.minY, instance),
    symbolToSheet(local.maxX, local.minY, instance),
    symbolToSheet(local.maxX, local.maxY, instance),
    symbolToSheet(local.minX, local.maxY, instance),
  ];
  return {
    minX: Math.min(...corners.map((corner) => corner.x)),
    minY: Math.min(...corners.map((corner) => corner.y)),
    maxX: Math.max(...corners.map((corner) => corner.x)),
    maxY: Math.max(...corners.map((corner) => corner.y)),
  };
}

/** Pins of a placed symbol unit with their sheet positions. */
export function placedPins(instance: SchematicSymbolInstance, definition: SymbolDefinition): PlacedPin[] {
  const unit = definition.units[instance.unit];
  if (!unit) {
    return [];
  }
  return unit.pins.map((pin) => {
    const position = symbolToSheet(pin.x, pin.y, instance);
    return {
      componentId: instance.componentId,
      pinId: pin.id,
      symbolInstanceId: instance.id,
      x: position.x,
      y: position.y,
      side: transformPinSide(pin.side, instance),
      pin,
    };
  });
}

/** Inner end of a placed pin (where it meets the body). */
export function pinInnerEnd(placed: PlacedPin): { x: number; y: number } {
  const direction = sideVector(placed.side);
  return { x: placed.x - direction.x * placed.pin.length, y: placed.y - direction.y * placed.pin.length };
}

function normalise(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Registry of symbol and component definitions.
 * The built-in library can be extended (or overridden) by the host with
 * definitions from @notreda/components.
 */
export class SymbolLibrary {
  private readonly symbols = new Map<string, SymbolDefinition>();
  private readonly components = new Map<string, ComponentDefinition>();
  private readonly aliases = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private registrations = 0;

  /** Changes with every registration: a view that lists the library reads it to notice new parts. */
  get revision(): number {
    return this.registrations;
  }

  /** Calls `listener` after every registration; returns the function that ends the subscription. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private changed(): void {
    this.registrations += 1;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  registerPart(part: DefinedPart): void {
    const override = SYMBOL_VERIFICATION[part.symbol.id];
    const symbol = override ? { ...part.symbol, verification: override } : part.symbol;
    this.registerSymbol(symbol);
    this.registerComponentDefinition(part.component);
    for (const alias of part.aliases) {
      this.registerAlias(alias, part.component.id);
    }
  }

  /** Throws when the definition is structurally invalid. */
  registerSymbol(definition: SymbolDefinition): void {
    const issues = validateSymbolDefinition(definition);
    if (issues.length > 0) {
      const first = issues[0];
      throw new Error(`Invalid symbol "${String(definition?.id)}": ${first?.path} ${first?.message}`);
    }
    this.symbols.set(definition.id, definition);
    this.changed();
  }

  registerComponentDefinition(definition: ComponentDefinition): void {
    if (!definition || typeof definition.id !== 'string' || definition.id === '' || !Array.isArray(definition.pins)) {
      throw new Error('Invalid component definition');
    }
    this.components.set(definition.id, definition);
    this.changed();
  }

  /** Makes `alias` resolve to an existing component definition id. */
  registerAlias(alias: string, definitionId: string): void {
    if (alias !== definitionId) {
      this.aliases.set(alias, definitionId);
    }
  }

  resolveDefinitionId(definitionId: string): string | undefined {
    if (this.components.has(definitionId)) {
      return definitionId;
    }
    const alias = this.aliases.get(definitionId);
    return alias && this.components.has(alias) ? alias : undefined;
  }

  getComponentDefinition(definitionId: string): ComponentDefinition | undefined {
    const resolved = this.resolveDefinitionId(definitionId);
    return resolved ? this.components.get(resolved) : undefined;
  }

  getSymbol(symbolId: string): SymbolDefinition | undefined {
    return this.symbols.get(symbolId);
  }

  symbolForDefinition(definitionId: string): SymbolDefinition | undefined {
    const definition = this.getComponentDefinition(definitionId);
    if (!definition) {
      return undefined;
    }
    return this.symbols.get(definition.symbolId ?? definition.id);
  }

  symbolForComponent(component: ComponentInstance): SymbolDefinition | undefined {
    return this.symbolForDefinition(component.definitionId);
  }

  listSymbols(): SymbolDefinition[] {
    return [...this.symbols.values()];
  }

  listComponentDefinitions(): ComponentDefinition[] {
    return [...this.components.values()];
  }

  listAliases(): Array<{ alias: string; definitionId: string }> {
    return [...this.aliases.entries()].map(([alias, definitionId]) => ({ alias, definitionId }));
  }

  categories(): string[] {
    const seen = new Set<string>();
    for (const symbol of this.symbols.values()) {
      seen.add(symbol.category);
    }
    return [...seen];
  }

  /**
   * Case and diacritic insensitive search over names, ids and keywords, best match first.
   *
   * Without a query every symbol is listed: everyday parts (higher `priority`) before variants,
   * then by name. With a query a whole word of the name counts most, then the beginning of a
   * word, its end ("555" in "NE555") and a match inside a word ("555" in "2N5551"); matches in
   * identifiers and keywords count less. Parts of equal relevance keep the order of the list.
   */
  search(query: string, locale: LocaleCode = 'tr'): SymbolDefinition[] {
    const needle = normalise(query);
    const all = this.listSymbols();
    const listOrder = (a: SymbolDefinition, b: SymbolDefinition): number => (b.priority ?? 0) - (a.priority ?? 0) || a.name[locale].localeCompare(b.name[locale], locale);
    if (needle === '') {
      return all.sort(listOrder);
    }
    const terms = needle.split(' ');
    const scored: Array<{ symbol: SymbolDefinition; score: number }> = [];
    for (const symbol of all) {
      const score = searchScore(this.searchEntryOf(symbol), terms);
      if (score > 0) {
        scored.push({ symbol, score: score + (symbol.priority ?? 0) * 8 });
      }
    }
    // Equal matches keep the order in which the parts were registered: a library lists the common form of a kind first.
    return scored.sort((a, b) => b.score - a.score).map((entry) => entry.symbol);
  }

  private readonly searchEntries = new WeakMap<SymbolDefinition, SymbolSearchEntry>();

  private searchEntryOf(symbol: SymbolDefinition): SymbolSearchEntry {
    let entry = this.searchEntries.get(symbol);
    if (!entry) {
      const name = normalise(symbol.name.tr);
      const names = `${name} ${normalise(symbol.name.en)}`;
      const other = normalise([symbol.id, symbol.category, ...symbol.keywords].join(' '));
      entry = { name, nameWords: [...new Set(names.split(' '))], otherWords: [...new Set(other.split(' '))], haystack: `${names} ${other}` };
      this.searchEntries.set(symbol, entry);
    }
    return entry;
  }
}

interface SymbolSearchEntry {
  name: string;
  nameWords: string[];
  otherWords: string[];
  haystack: string;
}

function wordScore(words: readonly string[], term: string, exact: number, start: number, end: number, inside: number): number {
  let best = 0;
  for (const word of words) {
    if (word === term) {
      return exact;
    }
    if (word.startsWith(term)) {
      best = Math.max(best, start);
    } else if (word.endsWith(term)) {
      best = Math.max(best, end);
    } else if (word.includes(term)) {
      best = Math.max(best, inside);
    }
  }
  return best;
}

/** 0 when a term is missing; otherwise the weakest of the term scores, plus a bonus for a name that is or begins with the query. */
function searchScore(entry: SymbolSearchEntry, terms: readonly string[]): number {
  let weakest = Number.POSITIVE_INFINITY;
  for (const term of terms) {
    if (!entry.haystack.includes(term)) {
      return 0;
    }
    weakest = Math.min(weakest, Math.max(wordScore(entry.nameWords, term, 70, 60, 52, 40), wordScore(entry.otherWords, term, 50, 42, 38, 25), 20));
  }
  const whole = terms.join(' ');
  const phrase = entry.name === whole ? 30 : entry.name.startsWith(whole) ? 3 : 0;
  return weakest + phrase;
}

export const BUILTIN_PARTS: readonly DefinedPart[] = [
  ...DISCRETE_PARTS,
  ...ELECTROMECHANICAL_PARTS,
  ...IC_PARTS,
  ...MODULE_PARTS,
];

/**
 * Definitions of 3D-workspace infrastructure. They are never drawn as schematic
 * symbols and never become PCB footprints; only the connectivity they provide
 * is carried over.
 */
export const PROTOTYPING_DEFINITIONS: readonly ComponentDefinition[] = [
  'breadboard',
  'breadboard_full',
  'breadboard_half',
  'breadboard_mini',
  'jumper_wire',
  'power_rail',
].map((id) => ({
  id,
  name: { tr: id, en: id },
  category: 'prototyping',
  role: 'prototyping' as const,
  referencePrefix: 'BB',
  pins: [],
}));

/** Library with every built-in symbol registered. */
export function createDefaultSymbolLibrary(): SymbolLibrary {
  const library = new SymbolLibrary();
  for (const part of BUILTIN_PARTS) {
    library.registerPart(part);
  }
  for (const definition of PROTOTYPING_DEFINITIONS) {
    library.registerComponentDefinition(definition);
  }
  return library;
}
