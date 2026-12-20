/**
 * Parametric footprint generators. They are used for the built-in library and
 * are also the "custom footprint" entry point: the same functions build a
 * footprint from user supplied dimensions.
 *
 * Hole sizing rule used throughout (IPC-2222 level B style):
 *   finished hole = maximum lead diagonal + 0.2 ... 0.3 mm, rounded to 0.1 mm
 *   pad diameter  = hole + 2 x annular ring (>= 0.3 mm)
 */
import { quantizeMm } from '../shared/units';
import type { LocalizedText } from '../shared/types';
import type {
  FootprintBody,
  FootprintDefinition,
  FootprintGraphic,
  FootprintPad,
  FootprintVerification,
  PadShape,
} from './types';

export const SILK_WIDTH = 0.15;
export const COURTYARD_MARGIN = 0.25;

export function thtPad(
  number: string,
  x: number,
  y: number,
  drill: number,
  width: number,
  shape: PadShape = 'circle',
  height: number = width,
): FootprintPad {
  return { number, type: 'through_hole', shape, x: quantizeMm(x), y: quantizeMm(y), width, height, drill: { diameter: drill } };
}

export function smdPad(number: string, x: number, y: number, width: number, height: number, shape: PadShape = 'roundrect'): FootprintPad {
  const pad: FootprintPad = { number, type: 'smd', shape, x: quantizeMm(x), y: quantizeMm(y), width, height };
  if (shape === 'roundrect') {
    pad.cornerRatio = 0.2;
  }
  return pad;
}

export function npthPad(x: number, y: number, drill: number): FootprintPad {
  return { number: '', type: 'npth', shape: 'circle', x: quantizeMm(x), y: quantizeMm(y), width: drill, height: drill, drill: { diameter: drill } };
}

export function silkLine(x1: number, y1: number, x2: number, y2: number): FootprintGraphic {
  return { type: 'line', layer: 'silk', x1, y1, x2, y2, width: SILK_WIDTH };
}

export function silkRect(minX: number, minY: number, maxX: number, maxY: number): FootprintGraphic {
  return { type: 'polygon', layer: 'silk', points: [minX, minY, maxX, minY, maxX, maxY, minX, maxY], width: SILK_WIDTH };
}

export function silkCircle(cx: number, cy: number, r: number): FootprintGraphic {
  return { type: 'circle', layer: 'silk', cx, cy, r, width: SILK_WIDTH };
}

export function fabRect(minX: number, minY: number, maxX: number, maxY: number): FootprintGraphic {
  return { type: 'polygon', layer: 'fab', points: [minX, minY, maxX, minY, maxX, maxY, minX, maxY], width: 0.1 };
}

export interface FootprintSpec {
  id: string;
  name: LocalizedText;
  packageName: string;
  compatibleComponents?: string[];
  pads: FootprintPad[];
  graphics?: FootprintGraphic[];
  body: FootprintBody;
  orientation?: string;
  internallyConnectedPads?: boolean;
  verification: FootprintVerification;
  keywords?: string[];
}

/** Completes a footprint: mounting type, courtyard and defaults. */
export function defineFootprint(spec: FootprintSpec): FootprintDefinition {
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
  for (const pad of spec.pads) {
    const reach = Math.hypot(pad.width, pad.height) / 2;
    const rotated = (pad.rotation ?? 0) % 90 !== 0;
    const halfWidth = rotated ? reach : ((pad.rotation ?? 0) % 180 === 0 ? pad.width : pad.height) / 2;
    const halfHeight = rotated ? reach : ((pad.rotation ?? 0) % 180 === 0 ? pad.height : pad.width) / 2;
    include(pad.x - halfWidth, pad.y - halfHeight);
    include(pad.x + halfWidth, pad.y + halfHeight);
  }
  if (spec.body.shape !== 'none') {
    const cx = spec.body.offsetX ?? 0;
    const cy = spec.body.offsetY ?? 0;
    include(cx - spec.body.width / 2, cy - spec.body.length / 2);
    include(cx + spec.body.width / 2, cy + spec.body.length / 2);
  }
  if (!Number.isFinite(minX)) {
    minX = -1;
    minY = -1;
    maxX = 1;
    maxY = 1;
  }
  const hasThrough = spec.pads.some((pad) => pad.type === 'through_hole');
  const hasSmd = spec.pads.some((pad) => pad.type === 'smd');
  const definition: FootprintDefinition = {
    id: spec.id,
    name: spec.name,
    packageName: spec.packageName,
    mounting: hasThrough && hasSmd ? 'mixed' : hasSmd ? 'smd' : 'through_hole',
    compatibleComponents: spec.compatibleComponents ?? [],
    pads: spec.pads,
    graphics: spec.graphics ?? [],
    courtyard: {
      minX: quantizeMm(minX - COURTYARD_MARGIN),
      minY: quantizeMm(minY - COURTYARD_MARGIN),
      maxX: quantizeMm(maxX + COURTYARD_MARGIN),
      maxY: quantizeMm(maxY + COURTYARD_MARGIN),
    },
    origin: 'centre',
    orientation: spec.orientation ?? 'Pin 1 at the left (two-pin and in-line parts) or top-left (dual row parts).',
    body: spec.body,
    verification: spec.verification,
    keywords: spec.keywords ?? [],
  };
  if (spec.internallyConnectedPads) {
    definition.internallyConnectedPads = true;
  }
  return definition;
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

export interface TwoPinThtParams {
  id: string;
  name: LocalizedText;
  packageName: string;
  pitch: number;
  drill: number;
  pad: number;
  /** Body size for silkscreen and the 3D placeholder. */
  bodyLength: number;
  bodyWidth: number;
  bodyHeight: number;
  bodyShape: FootprintBody['shape'];
  /** Square pad 1 and a polarity mark (diode cathode / capacitor plus / LED cathode). */
  polarized?: boolean;
  verification: FootprintVerification;
  compatibleComponents?: string[];
  keywords?: string[];
}

export function twoPinThroughHole(params: TwoPinThtParams): FootprintDefinition {
  const half = params.pitch / 2;
  const pads = [
    thtPad('1', -half, 0, params.drill, params.pad, params.polarized ? 'rect' : 'circle'),
    thtPad('2', half, 0, params.drill, params.pad),
  ];
  const graphics: FootprintGraphic[] = [];
  const padReach = params.pad / 2 + 0.2;
  if (params.bodyShape === 'cylinder_vertical' || params.bodyShape === 'led') {
    graphics.push(silkCircle(0, 0, params.bodyLength / 2));
  } else {
    const hx = params.bodyLength / 2;
    const hy = params.bodyWidth / 2;
    graphics.push(silkRect(-hx, -hy, hx, hy));
    if (half - padReach > hx) {
      graphics.push(silkLine(-half + padReach, 0, -hx, 0), silkLine(hx, 0, half - padReach, 0));
    }
  }
  if (params.polarized) {
    const markX = -Math.max(half + params.pad / 2 + 0.6, params.bodyLength / 2 + 0.6);
    graphics.push(silkLine(markX - 0.4, -1.2, markX + 0.4, -1.2));
    if (params.bodyShape === 'cylinder_vertical') {
      graphics.push(silkLine(markX, -1.6, markX, -0.8));
    }
  }
  return defineFootprint({
    id: params.id,
    name: params.name,
    packageName: params.packageName,
    compatibleComponents: params.compatibleComponents,
    pads,
    graphics,
    body: {
      shape: params.bodyShape,
      width: params.bodyLength,
      length: params.bodyShape === 'cylinder_vertical' || params.bodyShape === 'led' ? params.bodyLength : params.bodyWidth,
      height: params.bodyHeight,
    },
    verification: params.verification,
    keywords: params.keywords,
  });
}

export interface ChipParams {
  id: string;
  name: LocalizedText;
  packageName: string;
  /** Gap between the two pads (Vishay "G"). */
  gap: number;
  /** Pad size along the component axis (Vishay "Y"). */
  padLength: number;
  /** Pad size across the component (Vishay "X"). */
  padWidth: number;
  bodyLength: number;
  bodyWidth: number;
  bodyHeight: number;
  polarized?: boolean;
  verification: FootprintVerification;
  compatibleComponents?: string[];
}

export function chipFootprint(params: ChipParams): FootprintDefinition {
  const centre = params.gap / 2 + params.padLength / 2;
  const pads = [
    smdPad('1', -centre, 0, params.padLength, params.padWidth),
    smdPad('2', centre, 0, params.padLength, params.padWidth),
  ];
  const edge = params.padWidth / 2 + 0.25;
  const reach = params.gap / 2 - 0.15;
  const graphics: FootprintGraphic[] = reach > 0.1 ? [silkLine(-reach, -edge, reach, -edge), silkLine(-reach, edge, reach, edge)] : [];
  if (params.polarized) {
    const x = -(centre + params.padLength / 2 + 0.3);
    graphics.push(silkLine(x, -edge, x, edge));
  }
  return defineFootprint({
    id: params.id,
    name: params.name,
    packageName: params.packageName,
    compatibleComponents: params.compatibleComponents,
    pads,
    graphics,
    body: { shape: 'box', width: params.bodyLength, length: params.bodyWidth, height: params.bodyHeight },
    verification: params.verification,
    keywords: ['smd', 'chip'],
  });
}

export interface DualRowParams {
  id: string;
  name: LocalizedText;
  packageName: string;
  pins: number;
  pitch: number;
  rowSpacing: number;
  bodyWidth: number;
  bodyLength: number;
  bodyHeight: number;
  verification: FootprintVerification;
  compatibleComponents?: string[];
}

/** DIP: pins 1..n/2 run down the left row, n/2+1..n run up the right row. */
export function dipFootprint(params: DualRowParams & { drill: number; pad: number }): FootprintDefinition {
  const perRow = params.pins / 2;
  const top = -((perRow - 1) * params.pitch) / 2;
  const pads: FootprintPad[] = [];
  for (let index = 0; index < perRow; index += 1) {
    pads.push(
      thtPad(String(index + 1), -params.rowSpacing / 2, top + index * params.pitch, params.drill, params.pad, index === 0 ? 'rect' : 'circle'),
    );
  }
  for (let index = 0; index < perRow; index += 1) {
    pads.push(
      thtPad(String(params.pins - index), params.rowSpacing / 2, top + index * params.pitch, params.drill, params.pad),
    );
  }
  const hx = params.rowSpacing / 2 - params.pad / 2 - 0.3;
  const hy = params.bodyLength / 2;
  const graphics: FootprintGraphic[] = [
    silkLine(-hx, -hy, -0.8, -hy),
    silkLine(0.8, -hy, hx, -hy),
    silkLine(hx, -hy, hx, hy),
    silkLine(hx, hy, -hx, hy),
    silkLine(-hx, hy, -hx, -hy),
    { type: 'arc', layer: 'silk', cx: 0, cy: -hy, r: 0.8, startDeg: 0, endDeg: 180, width: SILK_WIDTH },
  ];
  return defineFootprint({
    id: params.id,
    name: params.name,
    packageName: params.packageName,
    compatibleComponents: params.compatibleComponents,
    pads,
    graphics,
    body: { shape: 'box', width: params.bodyWidth, length: params.bodyLength, height: params.bodyHeight, standoff: 0.5 },
    orientation: 'Pin 1 top-left; pins count down the left row and up the right row. Notch at the top.',
    verification: params.verification,
    keywords: ['dip', 'tht'],
  });
}

/** SOIC and similar gull-wing packages with the same numbering as DIP. */
export function soicFootprint(params: DualRowParams & { padLength: number; padWidth: number }): FootprintDefinition {
  const perRow = params.pins / 2;
  const top = -((perRow - 1) * params.pitch) / 2;
  const pads: FootprintPad[] = [];
  for (let index = 0; index < perRow; index += 1) {
    pads.push(smdPad(String(index + 1), -params.rowSpacing / 2, top + index * params.pitch, params.padLength, params.padWidth));
  }
  for (let index = 0; index < perRow; index += 1) {
    pads.push(smdPad(String(params.pins - index), params.rowSpacing / 2, top + index * params.pitch, params.padLength, params.padWidth));
  }
  const hx = params.bodyWidth / 2;
  const hy = params.bodyLength / 2;
  const innerX = Math.min(hx, params.rowSpacing / 2 - params.padLength / 2 - 0.2);
  const graphics: FootprintGraphic[] = [
    silkLine(-innerX, -hy - 0.1, innerX, -hy - 0.1),
    silkLine(-innerX, hy + 0.1, innerX, hy + 0.1),
    silkCircle(-params.rowSpacing / 2 - params.padLength / 2 - 0.4, top, 0.15),
  ];
  return defineFootprint({
    id: params.id,
    name: params.name,
    packageName: params.packageName,
    compatibleComponents: params.compatibleComponents,
    pads,
    graphics,
    body: { shape: 'box', width: params.bodyWidth, length: params.bodyLength, height: params.bodyHeight, standoff: 0.1 },
    orientation: 'Pin 1 top-left (marked with a dot); pins count down the left row and up the right row.',
    verification: params.verification,
    keywords: ['soic', 'smd'],
  });
}

export interface HeaderParams {
  id: string;
  name: LocalizedText;
  pins: number;
  pitch: number;
  drill: number;
  pad: number;
  /** Pad labels; defaults to "1".."n". */
  labels?: string[];
  bodyDepth: number;
  bodyHeight: number;
  packageName: string;
  verification: FootprintVerification;
  compatibleComponents?: string[];
}

/** Single row of through-hole pins along X, pin 1 at the left. */
export function singleRowFootprint(params: HeaderParams): FootprintDefinition {
  const left = -((params.pins - 1) * params.pitch) / 2;
  const pads: FootprintPad[] = [];
  for (let index = 0; index < params.pins; index += 1) {
    pads.push(
      thtPad(params.labels?.[index] ?? String(index + 1), left + index * params.pitch, 0, params.drill, params.pad, index === 0 ? 'rect' : 'circle'),
    );
  }
  const hx = (params.pins * params.pitch) / 2;
  const hy = params.bodyDepth / 2;
  return defineFootprint({
    id: params.id,
    name: params.name,
    packageName: params.packageName,
    compatibleComponents: params.compatibleComponents,
    pads,
    graphics: [silkRect(-hx, -hy, hx, hy), silkLine(-hx - 0.4, -hy, -hx - 0.4, hy)],
    body: { shape: 'header', width: params.pins * params.pitch, length: params.bodyDepth, height: params.bodyHeight },
    orientation: 'Pins in a row along X; pin 1 at the left (square pad, marked with a bar).',
    verification: params.verification,
    keywords: ['header', 'tht', 'connector'],
  });
}

export interface ModuleSocketParams {
  id: string;
  name: LocalizedText;
  packageName: string;
  /** Labels from top to bottom. */
  left: string[];
  right: string[];
  rowSpacing: number;
  pitch: number;
  drill: number;
  pad: number;
  boardWidth: number;
  boardLength: number;
  /** The end of the module the USB connector is at; it is marked on the silkscreen. Default: the top (-Y). */
  usbEnd?: 'top' | 'bottom';
  /**
   * A part of the module that reaches beyond its board at the top end - the antenna of a radio
   * module - as length and width in millimetres. It is drawn and it is part of the courtyard.
   */
  overhangTop?: { length: number; width: number };
  verification: FootprintVerification;
  compatibleComponents?: string[];
}

/** Two rows of header sockets for a plug-in module (Nano, ESP32 dev kit, Blue Pill ...). */
export function moduleSocketFootprint(params: ModuleSocketParams): FootprintDefinition {
  const rows = Math.max(params.left.length, params.right.length);
  const top = -((rows - 1) * params.pitch) / 2;
  const pads: FootprintPad[] = [];
  params.left.forEach((label, index) => {
    pads.push(thtPad(label, -params.rowSpacing / 2, top + index * params.pitch, params.drill, params.pad, index === 0 ? 'rect' : 'circle'));
  });
  params.right.forEach((label, index) => {
    pads.push(thtPad(label, params.rowSpacing / 2, top + index * params.pitch, params.drill, params.pad));
  });
  const hx = params.boardWidth / 2;
  const hy = params.boardLength / 2;
  const usbAtTop = params.usbEnd !== 'bottom';
  // Two short lines mark the edge the USB connector is at.
  const usbY = usbAtTop ? -hy : hy;
  const graphics: FootprintGraphic[] = [silkRect(-hx, -hy, hx, hy), silkLine(-2, usbY, 2, usbY), silkLine(-2, usbY + (usbAtTop ? 1 : -1), 2, usbY + (usbAtTop ? 1 : -1))];
  const overhang = params.overhangTop;
  if (overhang) {
    const half = overhang.width / 2;
    graphics.push(silkLine(-half, -hy, -half, -hy - overhang.length), silkLine(-half, -hy - overhang.length, half, -hy - overhang.length), silkLine(half, -hy - overhang.length, half, -hy));
  }
  const body: FootprintBody = { shape: 'box', width: params.boardWidth, length: params.boardLength + (overhang?.length ?? 0), height: 12, standoff: 8.5 };
  if (overhang) {
    body.offsetY = -overhang.length / 2;
  }
  return defineFootprint({
    id: params.id,
    name: params.name,
    packageName: params.packageName,
    compatibleComponents: params.compatibleComponents,
    pads,
    graphics,
    body,
    orientation: `Module seen from above, USB connector at the ${usbAtTop ? 'top (-Y)' : 'bottom (+Y)'}${overhang ? ', antenna at the top (-Y)' : ''}. Left row listed top to bottom.`,
    internallyConnectedPads: true,
    verification: params.verification,
    keywords: ['module', 'socket', 'tht'],
  });
}
