/**
 * Component-level helpers: connection points in world space, connector mating rules, resistor colour
 * bands and breadboard tie-point lookups. Pure functions on ComponentDefinition data.
 */
import { distance, dot, matrixFromTransform, multiplyMatrices, transformDirection, transformPoint } from '../shared/math.js';
import type {
  ComponentDefinition, ComponentInstance, ConnectionPoint, ConnectorTypesDocument, PinDefinition, Transform3D, Vec3,
} from '../shared/types.js';
import { ComponentLibraryError } from '../validation/index.js';

export interface ResolvedConnectionPoint {
  pinId: string;
  connectionPointId: string;
  connector: string;
  /** World position in millimetres. */
  position: Vec3;
  /** World-space outward mating direction (unit vector). */
  direction: Vec3;
}

export function findPin(definition: ComponentDefinition, pinId: string): PinDefinition {
  const pin = definition.pins.find((candidate) => candidate.id === pinId);
  if (!pin) {
    throw new ComponentLibraryError('UNKNOWN_PIN', { id: definition.id, pin: pinId });
  }
  return pin;
}

export function findConnectionPoint(definition: ComponentDefinition, pinId: string, connectionPointId?: string): ConnectionPoint {
  const pin = findPin(definition, pinId);
  const point = connectionPointId
    ? pin.connectionPoints.find((candidate) => candidate.id === connectionPointId)
    : pin.connectionPoints[0];
  if (!point) {
    throw new ComponentLibraryError('UNKNOWN_PIN', { id: definition.id, pin: `${pinId}/${connectionPointId ?? ''}` });
  }
  return point;
}

/** Every physical connection point of a component as a flat list. */
export function listConnectionPoints(definition: ComponentDefinition): { pin: PinDefinition; point: ConnectionPoint }[] {
  return definition.pins.flatMap((pin) => pin.connectionPoints.map((point) => ({ pin, point })));
}

/**
 * World-space position and direction of one connection point.
 *
 * `transform` places the component root. Points that belong to an independently movable node
 * (`parentNode`, e.g. a jumper end) additionally use `partTransforms[parentNode]`, which is given
 * relative to the component root and replaces the node's authored pose (its authored pivot is the
 * `pivot` of the matching entry in `interactiveParts`).
 */
export function resolveConnectionPoint(
  definition: ComponentDefinition,
  pinId: string,
  connectionPointId: string | undefined,
  transform: Transform3D,
  partTransforms?: Record<string, Transform3D>,
): ResolvedConnectionPoint {
  const point = findConnectionPoint(definition, pinId, connectionPointId);
  let matrix = matrixFromTransform(transform);
  let local: Vec3 = point.position;
  const partTransform = point.parentNode ? partTransforms?.[point.parentNode] : undefined;
  if (point.parentNode && partTransform) {
    const pivot = definition.interactiveParts.find((part) => part.node === point.parentNode)?.pivot ?? [0, 0, 0];
    local = [point.position[0] - pivot[0], point.position[1] - pivot[1], point.position[2] - pivot[2]];
    matrix = multiplyMatrices(matrix, matrixFromTransform(partTransform));
  }
  return {
    pinId,
    connectionPointId: point.id,
    connector: point.connector,
    position: transformPoint(matrix, local),
    direction: transformDirection(matrix, point.direction),
  };
}

/** World-space connection points of a placed instance. */
export function resolveInstanceConnectionPoints(definition: ComponentDefinition, instance: ComponentInstance): ResolvedConnectionPoint[] {
  return listConnectionPoints(definition).map(({ pin, point }) =>
    resolveConnectionPoint(definition, pin.id, point.id, instance.transform, instance.partTransforms));
}

/** True when the two connector types are declared as mating partners. */
export function areConnectorsCompatible(types: ConnectorTypesDocument, first: string, second: string): boolean {
  const entry = types.types.find((type) => type.id === first);
  return Boolean(entry && entry.matesWith.includes(second));
}

export interface MatingOptions {
  /** Maximum distance between the two anchors in millimetres (default 0.6). */
  positionToleranceMm?: number;
  /** Maximum deviation from exactly opposite directions in degrees (default 20). */
  angleToleranceDeg?: number;
}

/**
 * Geometric mating test for two world-space connection points. This is a *suggestion* helper for
 * snapping; electrical connectivity must always be stored explicitly as PinReferences.
 */
export function canMate(
  types: ConnectorTypesDocument,
  first: ResolvedConnectionPoint,
  second: ResolvedConnectionPoint,
  options: MatingOptions = {},
): boolean {
  if (!areConnectorsCompatible(types, first.connector, second.connector)) {
    return false;
  }
  if (distance(first.position, second.position) > (options.positionToleranceMm ?? 0.6)) {
    return false;
  }
  const limit = Math.cos(((options.angleToleranceDeg ?? 20) * Math.PI) / 180);
  return -dot(first.direction, second.direction) >= limit;
}

/** Nearest connection point of `definition` (placed with `transform`) to a world position. */
export function findNearestConnectionPoint(
  definition: ComponentDefinition,
  transform: Transform3D,
  worldPosition: Vec3,
  maxDistanceMm = Number.POSITIVE_INFINITY,
): (ResolvedConnectionPoint & { distanceMm: number }) | null {
  const matrix = matrixFromTransform(transform);
  let best: (ResolvedConnectionPoint & { distanceMm: number }) | null = null;
  for (const { pin, point } of listConnectionPoints(definition)) {
    const position = transformPoint(matrix, point.position);
    const gap = distance(position, worldPosition);
    if (gap <= maxDistanceMm && (!best || gap < best.distanceMm)) {
      best = {
        pinId: pin.id, connectionPointId: point.id, connector: point.connector, position,
        direction: transformDirection(matrix, point.direction), distanceMm: gap,
      };
    }
  }
  return best;
}

/** Electrical group (pin) of a breadboard tie point such as "e15" or "tp3". */
export function findTiePointPin(breadboard: ComponentDefinition, tiePointId: string): PinDefinition {
  const pin = breadboard.pins.find((candidate) => candidate.connectionPoints.some((point) => point.id === tiePointId));
  if (!pin) {
    throw new ComponentLibraryError('UNKNOWN_PIN', { id: breadboard.id, pin: tiePointId });
  }
  return pin;
}

/** Groups of pins that are permanently connected inside the component (each pin appears once). */
export function internalNetGroups(definition: ComponentDefinition): string[][] {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) {
      root = parent.get(root) as string;
    }
    return root;
  };
  for (const pin of definition.pins) {
    parent.set(pin.id, pin.id);
  }
  for (const group of definition.internalConnections) {
    const [first, ...rest] = group;
    if (first === undefined) {
      continue;
    }
    for (const member of rest) {
      parent.set(find(member), find(first));
    }
  }
  const groups = new Map<string, string[]>();
  for (const pin of definition.pins) {
    const root = find(pin.id);
    groups.set(root, [...(groups.get(root) ?? []), pin.id]);
  }
  return [...groups.values()];
}

/* ------------------------------------------------------------------ resistor colour code */

export interface ColourBand {
  role: 'digit' | 'multiplier' | 'tolerance';
  name: string;
  nameTr: string;
  hex: string;
  /** glTF material that carries this band on the axial resistor / inductor models. */
  material: string;
}

const DIGIT_COLOURS: [string, string, string][] = [
  ['black', 'siyah', '#141414'], ['brown', 'kahverengi', '#6b4423'], ['red', 'kırmızı', '#c22b2e'],
  ['orange', 'turuncu', '#e2731d'], ['yellow', 'sarı', '#e2c21f'], ['green', 'yeşil', '#2e8f4a'],
  ['blue', 'mavi', '#2463c4'], ['violet', 'mor', '#7a3fa0'], ['grey', 'gri', '#8b8d90'], ['white', 'beyaz', '#eceae4'],
];
const GOLD: [string, string, string] = ['gold', 'altın', '#c9a13b'];
const SILVER: [string, string, string] = ['silver', 'gümüş', '#c4c6c8'];
const TOLERANCE_COLOURS: Record<string, [string, string, string]> = {
  '1': DIGIT_COLOURS[1] as [string, string, string],
  '2': DIGIT_COLOURS[2] as [string, string, string],
  '0.5': DIGIT_COLOURS[5] as [string, string, string],
  '0.25': DIGIT_COLOURS[6] as [string, string, string],
  '0.1': DIGIT_COLOURS[7] as [string, string, string],
  '5': GOLD,
  '10': SILVER,
};
const BAND_MATERIALS = ['NL_dyn_band_1', 'NL_dyn_band_2', 'NL_dyn_band_3', 'NL_dyn_band_tolerance'];

/**
 * Four-band colour code (two digits, multiplier, tolerance) for a resistance in ohms - or an
 * inductance in microhenries. Values are rounded to two significant digits (E24 style).
 */
export function resistorColorBands(value: number, tolerancePercent = 5): ColourBand[] {
  if (!Number.isFinite(value) || value < 0.1 || value >= 1e11) {
    throw new RangeError('Renk kodu 0,1 ile 99 GΩ arasındaki değerler için tanımlıdır.');
  }
  let exponent = Math.floor(Math.log10(value)) - 1;
  let digits = Math.round(value / 10 ** exponent);
  if (digits >= 100) {
    digits = Math.round(digits / 10);
    exponent += 1;
  }
  const first = Math.floor(digits / 10);
  const second = digits % 10;
  const multiplier: [string, string, string] =
    exponent === -1 ? GOLD : exponent === -2 ? SILVER : (DIGIT_COLOURS[exponent] as [string, string, string]);
  const tolerance = TOLERANCE_COLOURS[String(tolerancePercent)] ?? GOLD;
  const make = (role: ColourBand['role'], colour: [string, string, string], index: number): ColourBand => ({
    role, name: colour[0], nameTr: colour[1], hex: colour[2], material: BAND_MATERIALS[index] as string,
  });
  return [
    make('digit', DIGIT_COLOURS[first] as [string, string, string], 0),
    make('digit', DIGIT_COLOURS[second] as [string, string, string], 1),
    make('multiplier', multiplier, 2),
    make('tolerance', tolerance, 3),
  ];
}

/** Format an SI value for display, e.g. 4700 ohm -> "4,7 kΩ" (Turkish decimal comma by default). */
export function formatEngineeringValue(value: number, unitSymbol: string, locale: 'tr' | 'en' = 'tr'): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  if (value === 0) {
    return `0 ${unitSymbol}`.trim();
  }
  const prefixes: [number, string][] = [
    [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'],
  ];
  const magnitude = Math.abs(value);
  const [scale, prefix] = prefixes.find(([limit]) => magnitude >= limit) ?? [1e-12, 'p'];
  const scaled = Number((value / scale).toPrecision(4));
  const text = String(scaled);
  return `${locale === 'tr' ? text.replace('.', ',') : text} ${prefix}${unitSymbol}`.trim();
}
