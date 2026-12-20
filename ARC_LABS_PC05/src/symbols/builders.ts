/**
 * Small drawing DSL used to author the built-in symbol library.
 * All symbol geometry in this module is ORIGINAL work drawn for NOTREDA Labs,
 * following the usual IEC 60617 / IEEE 315 conventions for recognisability.
 */
import type { PinSide } from '../geometry/transform';
import type {
  ComponentDefinition,
  ComponentRole,
  LocalizedText,
  ParameterDefinition,
  PinDefinition,
  PinElectricalType,
} from '../shared/types';
import type {
  PinDecoration,
  SymbolDefinition,
  SymbolFill,
  SymbolGraphic,
  SymbolPin,
  SymbolUnit,
  SymbolVerification,
} from './types';

/** Schematic module: pin connection points sit on multiples of 2.5 mm. */
export const M = 2.5;
export const PIN_TEXT_SIZE = 1.4;

export const g = {
  line: (x1: number, y1: number, x2: number, y2: number): SymbolGraphic => ({ type: 'line', x1, y1, x2, y2 }),
  poly: (points: number[], closed = false, fill: SymbolFill = 'none'): SymbolGraphic => ({
    type: 'polyline',
    points,
    closed,
    fill,
  }),
  rect: (x: number, y: number, width: number, height: number, fill: SymbolFill = 'body'): SymbolGraphic => ({
    type: 'rect',
    x,
    y,
    width,
    height,
    fill,
  }),
  circle: (cx: number, cy: number, r: number, fill: SymbolFill = 'none'): SymbolGraphic => ({
    type: 'circle',
    cx,
    cy,
    r,
    fill,
  }),
  arc: (cx: number, cy: number, r: number, startDeg: number, endDeg: number): SymbolGraphic => ({
    type: 'arc',
    cx,
    cy,
    r,
    startDeg,
    endDeg,
  }),
  text: (
    x: number,
    y: number,
    text: string,
    size = 1.6,
    anchor: 'start' | 'middle' | 'end' = 'middle',
  ): SymbolGraphic => ({ type: 'text', x, y, text, size, anchor }),
};

export interface PinOptions {
  name?: string;
  length?: number;
  required?: boolean;
  decoration?: PinDecoration;
  hideName?: boolean;
  hideNumber?: boolean;
}

export function pin(
  id: string,
  number: string,
  x: number,
  y: number,
  side: PinSide,
  electricalType: PinElectricalType,
  options: PinOptions = {},
): SymbolPin {
  const result: SymbolPin = {
    id,
    name: options.name ?? id,
    number,
    x,
    y,
    side,
    length: options.length ?? M,
    electricalType,
  };
  if (options.required === false) {
    result.required = false;
  }
  if (options.decoration && options.decoration !== 'none') {
    result.decoration = options.decoration;
  }
  if (options.hideName) {
    result.hideName = true;
  }
  if (options.hideNumber) {
    result.hideNumber = true;
  }
  return result;
}

/** Sample an arc into polyline points (flat array). */
export function arcPoints(cx: number, cy: number, r: number, startDeg: number, endDeg: number, steps = 12): number[] {
  const out: number[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const angle = ((startDeg + ((endDeg - startDeg) * index) / steps) * Math.PI) / 180;
    out.push(round3(cx + r * Math.cos(angle)), round3(cy + r * Math.sin(angle)));
  }
  return out;
}

/** Sample a quadratic Bézier into polyline points (flat array). */
export function quadPoints(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  steps = 10,
): number[] {
  const out: number[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const u = 1 - t;
    out.push(round3(u * u * x0 + 2 * u * t * cx + t * t * x1), round3(u * u * y0 + 2 * u * t * cy + t * t * y1));
  }
  return out;
}

function round3(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

/** Small filled arrow head ending at (x, y), pointing along (dx, dy). */
export function arrowHead(x: number, y: number, dx: number, dy: number, size = 1.2): SymbolGraphic {
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const bx = x - ux * size;
  const by = y - uy * size;
  const half = size * 0.45;
  return g.poly(
    [round3(x), round3(y), round3(bx - uy * half), round3(by + ux * half), round3(bx + uy * half), round3(by - ux * half)],
    true,
    'solid',
  );
}

// ---------------------------------------------------------------------------
// Box (IC / module) symbols
// ---------------------------------------------------------------------------

/**
 * [pin number, pin id, electrical type, display name?, flags?]
 * flags: "o" optional pin, "i" inverted (bubble), "c" clock input.
 */
export type BoxPinSpec = [number: string, id: string, type: PinElectricalType, name?: string, flags?: string];

export interface BoxSpec {
  left?: Array<BoxPinSpec | null>;
  right?: Array<BoxPinSpec | null>;
  top?: Array<BoxPinSpec | null>;
  bottom?: Array<BoxPinSpec | null>;
  /** Text drawn in the middle of the body. */
  label?: string;
  /** Minimum body width in millimetres. */
  minWidth?: number;
}

function boxPin(spec: BoxPinSpec, x: number, y: number, side: PinSide): SymbolPin {
  const [number, id, type, name, flags] = spec;
  const options: PinOptions = { name: name ?? id, length: 2 * M };
  if (flags?.includes('o')) {
    options.required = false;
  }
  if (flags?.includes('i')) {
    options.decoration = 'invert';
  } else if (flags?.includes('c')) {
    options.decoration = 'clock';
  }
  return pin(id, number, x, y, side, type, options);
}

function nameWidth(specs: Array<BoxPinSpec | null> | undefined): number {
  let longest = 0;
  for (const spec of specs ?? []) {
    if (spec) {
      longest = Math.max(longest, (spec[3] ?? spec[1]).length);
    }
  }
  return longest * PIN_TEXT_SIZE * 0.62 + 1;
}

export function boxUnit(spec: BoxSpec, unitName = ''): SymbolUnit {
  const left = spec.left ?? [];
  const right = spec.right ?? [];
  const top = spec.top ?? [];
  const bottom = spec.bottom ?? [];
  const rows = Math.max(left.length, right.length, 1);
  const columns = Math.max(top.length, bottom.length);
  const labelWidth = spec.label ? spec.label.length * 1.1 + 2 : 0;
  const wanted = Math.max(
    nameWidth(left) + nameWidth(right) + (labelWidth > 0 ? labelWidth : 2),
    columns * 2 * M + 2 * M,
    spec.minWidth ?? 0,
    4 * M,
  );
  const halfWidth = Math.ceil(wanted / 2 / M) * M;
  const firstY = -Math.floor((rows - 1) / 2) * M;
  const lastY = firstY + (rows - 1) * M;
  const bodyTop = firstY - (top.length > 0 ? 2 * M : M);
  const bodyBottom = lastY + (bottom.length > 0 ? 2 * M : M);
  const graphics: SymbolGraphic[] = [g.rect(-halfWidth, bodyTop, halfWidth * 2, bodyBottom - bodyTop, 'body')];
  if (spec.label) {
    graphics.push(g.text(0, (bodyTop + bodyBottom) / 2, spec.label, 1.8, 'middle'));
  }
  const pins: SymbolPin[] = [];
  left.forEach((entry, index) => {
    if (entry) {
      pins.push(boxPin(entry, -halfWidth - 2 * M, firstY + index * M, 'left'));
    }
  });
  right.forEach((entry, index) => {
    if (entry) {
      pins.push(boxPin(entry, halfWidth + 2 * M, firstY + index * M, 'right'));
    }
  });
  const columnX = (count: number, index: number): number => (index - Math.floor((count - 1) / 2)) * 2 * M;
  top.forEach((entry, index) => {
    if (entry) {
      pins.push(boxPin(entry, columnX(top.length, index), bodyTop - 2 * M, 'up'));
    }
  });
  bottom.forEach((entry, index) => {
    if (entry) {
      pins.push(boxPin(entry, columnX(bottom.length, index), bodyBottom + 2 * M, 'down'));
    }
  });
  return { name: unitName, graphics, pins };
}

// ---------------------------------------------------------------------------
// Logic gates
// ---------------------------------------------------------------------------

export type GateKind = 'and' | 'nand' | 'or' | 'nor' | 'xor' | 'xnor' | 'not' | 'buffer' | 'schmitt_not';

const OR_BACK = quadPoints(-5, -5, -2, 0, -5, 5, 10);

function orBody(): number[] {
  const topCurve = quadPoints(-5, -5, 1.5, -5, 5, 0, 10);
  const bottomCurve = quadPoints(5, 0, 1.5, 5, -5, 5, 10);
  const back: number[] = [];
  for (let index = OR_BACK.length - 2; index >= 0; index -= 2) {
    back.push(OR_BACK[index] as number, OR_BACK[index + 1] as number);
  }
  return [...topCurve, ...bottomCurve.slice(2), ...back.slice(2, back.length - 2)];
}

export function gateUnit(kind: GateKind, inputs: BoxPinSpec[], output: BoxPinSpec, unitName = ''): SymbolUnit {
  const graphics: SymbolGraphic[] = [];
  const inverted = kind === 'nand' || kind === 'nor' || kind === 'xnor' || kind === 'not' || kind === 'schmitt_not';
  let inputEndX = -5;
  if (kind === 'and' || kind === 'nand') {
    graphics.push(g.poly([0, -5, -5, -5, -5, 5, 0, 5, ...arcPoints(0, 0, 5, 90, -90, 14).slice(2)], true, 'body'));
  } else if (kind === 'or' || kind === 'nor' || kind === 'xor' || kind === 'xnor') {
    graphics.push(g.poly(orBody(), true, 'body'));
    inputEndX = -3.875;
    if (kind === 'xor' || kind === 'xnor') {
      graphics.push(g.poly(quadPoints(-6.25, -5, -3.25, 0, -6.25, 5, 10)));
      inputEndX = -5;
    }
  } else {
    graphics.push(g.poly([-5, -5, -5, 5, 5, 0], true, 'body'));
    if (kind === 'schmitt_not') {
      graphics.push(g.poly([-3.6, 1, -2.6, 1, -2.6, -1, -1.4, -1]));
      graphics.push(g.poly([-3.2, 1, -3.2, -1, -2, -1]));
    }
  }
  if (inverted) {
    graphics.push(g.circle(6, 0, 1, 'body'));
  }
  const pins: SymbolPin[] = [];
  const ys = inputs.length === 1 ? [0] : inputs.length === 2 ? [-M, M] : [-M, 0, M];
  inputs.forEach((entry, index) => {
    const y = ys[index] ?? 0;
    pins.push(pin(entry[1], entry[0], -10, y, 'left', entry[2], { name: entry[3] ?? entry[1], length: 5, hideName: true }));
    if (inputEndX > -5) {
      graphics.push(g.line(-5, y, inputEndX, y));
    }
  });
  pins.push(
    pin(output[1], output[0], 10, 0, 'right', output[2], {
      name: output[3] ?? output[1],
      length: inverted ? 3 : 5,
      hideName: true,
    }),
  );
  return { name: unitName, graphics, pins };
}

// ---------------------------------------------------------------------------
// Operational amplifier / comparator
// ---------------------------------------------------------------------------

export interface OpampPins {
  inP: BoxPinSpec;
  inN: BoxPinSpec;
  out: BoxPinSpec;
  vPos?: BoxPinSpec;
  vNeg?: BoxPinSpec;
  /** Extra pins placed on the lower edge (offset null, etc.). */
  extraBottom?: BoxPinSpec[];
}

export function opampUnit(pins: OpampPins, unitName = ''): SymbolUnit {
  const graphics: SymbolGraphic[] = [
    g.poly([-5, -7.5, -5, 7.5, 7.5, 0], true, 'body'),
    // plus sign (non-inverting input, upper)
    g.line(-4, -2.5, -2.4, -2.5),
    g.line(-3.2, -3.3, -3.2, -1.7),
    // minus sign (inverting input, lower)
    g.line(-4, 2.5, -2.4, 2.5),
  ];
  const result: SymbolPin[] = [
    pin(pins.inP[1], pins.inP[0], -10, -2.5, 'left', pins.inP[2], { name: pins.inP[3] ?? '+', length: 5, hideName: true }),
    pin(pins.inN[1], pins.inN[0], -10, 2.5, 'left', pins.inN[2], { name: pins.inN[3] ?? '-', length: 5, hideName: true }),
    pin(pins.out[1], pins.out[0], 12.5, 0, 'right', pins.out[2], { name: pins.out[3] ?? 'OUT', length: 5, hideName: true }),
  ];
  // Triangle edge: y = +/-(7.5 - 0.6 * (x + 5))
  const edge = (x: number): number => 7.5 - 0.6 * (x + 5);
  if (pins.vPos) {
    result.push(
      pin(pins.vPos[1], pins.vPos[0], -2.5, -10, 'up', pins.vPos[2], {
        name: pins.vPos[3] ?? 'V+',
        length: 10 - edge(-2.5),
        hideName: true,
      }),
    );
  }
  if (pins.vNeg) {
    result.push(
      pin(pins.vNeg[1], pins.vNeg[0], -2.5, 10, 'down', pins.vNeg[2], {
        name: pins.vNeg[3] ?? 'V-',
        length: 10 - edge(-2.5),
        hideName: true,
      }),
    );
  }
  (pins.extraBottom ?? []).forEach((entry, index) => {
    const x = index * M;
    const options: PinOptions = { name: entry[3] ?? entry[1], length: 10 - edge(x), hideName: true };
    if (entry[4]?.includes('o')) {
      options.required = false;
    }
    result.push(pin(entry[1], entry[0], x, 10, 'down', entry[2], options));
  });
  return { name: unitName, graphics, pins: result };
}

/** Power unit of a multi-unit IC: supply on top, ground / negative rail below. */
export function powerUnit(positive: BoxPinSpec, negative: BoxPinSpec, unitName: string): SymbolUnit {
  return {
    name: unitName,
    graphics: [g.rect(-2.5, -5, 5, 10, 'body')],
    pins: [
      pin(positive[1], positive[0], 0, -10, 'up', positive[2], { name: positive[3] ?? positive[1], length: 5 }),
      pin(negative[1], negative[0], 0, 10, 'down', negative[2], { name: negative[3] ?? negative[1], length: 5 }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Part specification -> symbol + component definition
// ---------------------------------------------------------------------------

export interface PartSpec {
  /** Component definition id; also used as the symbol id. */
  id: string;
  name: LocalizedText;
  category: string;
  prefix: string;
  role?: ComponentRole;
  value?: string;
  parameters?: ParameterDefinition[];
  /** Pin compatible footprint ids; the first one is the default. */
  footprints?: string[];
  units: SymbolUnit[];
  /** Pins that exist on the package but are not drawn (for example NC pins). */
  hiddenPins?: PinDefinition[];
  keywords?: string[];
  /** Other component definition ids that should resolve to this part. */
  aliases?: string[];
  verification?: SymbolVerification;
  description?: LocalizedText;
}

export interface DefinedPart {
  symbol: SymbolDefinition;
  component: ComponentDefinition;
  aliases: string[];
}

export const GENERIC: SymbolVerification = { status: 'generic', sources: [] };

export function unverified(note: string): SymbolVerification {
  return { status: 'unverified', sources: [], note };
}

export function definePart(spec: PartSpec): DefinedPart {
  const pins: PinDefinition[] = [];
  const seen = new Set<string>();
  for (const unit of spec.units) {
    for (const symbolPin of unit.pins) {
      if (seen.has(symbolPin.id)) {
        throw new Error(`Symbol "${spec.id}": duplicate pin id "${symbolPin.id}"`);
      }
      seen.add(symbolPin.id);
      const definition: PinDefinition = {
        id: symbolPin.id,
        name: symbolPin.name,
        number: symbolPin.number,
        electricalType: symbolPin.electricalType,
      };
      if (symbolPin.required === false) {
        definition.required = false;
      }
      pins.push(definition);
    }
  }
  for (const hidden of spec.hiddenPins ?? []) {
    if (seen.has(hidden.id)) {
      throw new Error(`Symbol "${spec.id}": duplicate pin id "${hidden.id}"`);
    }
    seen.add(hidden.id);
    pins.push(hidden);
  }
  const parameters = spec.parameters ?? [];
  const verification = spec.verification ?? GENERIC;
  const symbol: SymbolDefinition = {
    id: spec.id,
    componentDefinitionId: spec.id,
    name: spec.name,
    category: spec.category,
    referencePrefix: spec.prefix,
    units: spec.units,
    parameters,
    defaultValue: spec.value ?? '',
    keywords: spec.keywords ?? [],
    verification,
  };
  const component: ComponentDefinition = {
    id: spec.id,
    name: spec.name,
    category: spec.category,
    role: spec.role ?? 'part',
    referencePrefix: spec.prefix,
    pins,
    parameters,
    defaultValue: spec.value ?? '',
    symbolId: spec.id,
    footprintIds: spec.footprints ?? [],
  };
  if (spec.footprints && spec.footprints[0]) {
    component.defaultFootprintId = spec.footprints[0];
  }
  if (spec.description) {
    component.description = spec.description;
  }
  return { symbol, component, aliases: spec.aliases ?? [] };
}

/** Single unit convenience wrapper. */
export function unit(graphics: SymbolGraphic[], pins: SymbolPin[], name = ''): SymbolUnit {
  return { name, graphics, pins };
}

// Frequently used parameter definitions -----------------------------------

export const PARAM = {
  resistance: (value: number): ParameterDefinition => ({
    id: 'resistance',
    name: { tr: 'Direnç', en: 'Resistance' },
    type: 'number',
    unit: 'Ω',
    default: value,
    min: 0,
  }),
  capacitance: (value: number): ParameterDefinition => ({
    id: 'capacitance',
    name: { tr: 'Kapasite', en: 'Capacitance' },
    type: 'number',
    unit: 'F',
    default: value,
    min: 0,
  }),
  inductance: (value: number): ParameterDefinition => ({
    id: 'inductance',
    name: { tr: 'Endüktans', en: 'Inductance' },
    type: 'number',
    unit: 'H',
    default: value,
    min: 0,
  }),
  voltage: (value: number): ParameterDefinition => ({
    id: 'voltage',
    name: { tr: 'Gerilim', en: 'Voltage' },
    type: 'number',
    unit: 'V',
    default: value,
  }),
  frequency: (value: number): ParameterDefinition => ({
    id: 'frequency',
    name: { tr: 'Frekans', en: 'Frequency' },
    type: 'number',
    unit: 'Hz',
    default: value,
    min: 0,
  }),
  current: (value: number): ParameterDefinition => ({
    id: 'current',
    name: { tr: 'Akım', en: 'Current' },
    type: 'number',
    unit: 'A',
    default: value,
  }),
  color: (value: string): ParameterDefinition => ({
    id: 'color',
    name: { tr: 'Renk', en: 'Colour' },
    type: 'enum',
    default: value,
    options: ['red', 'green', 'blue', 'yellow', 'white', 'orange'],
  }),
};
