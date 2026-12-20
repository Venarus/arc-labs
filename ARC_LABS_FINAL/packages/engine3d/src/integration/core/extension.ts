import type { Wire } from '../../shared/contract';
import { isValidId } from '../../shared/ids';
import {
  isValidWireEndpoint,
  isValidWireRoute,
  MAX_WIRE_DIAMETER,
  MIN_WIRE_DIAMETER,
  WIRE_COLOR_PATTERN,
} from '../projectReducer';
import { DEFAULT_WIRE_COLOR, DEFAULT_WIRE_CURVATURE } from '../../wires/wireStyle';
import type { CoreProject } from './hostTypes';
import { ENGINE3D_MODULE_ID } from './hostTypes';

/**
 * Data of the 3D engine inside a project of the shared contract.
 *
 * The contract reserves `Project.extensions['@notreda/engine3d']` for this module and the core
 * keeps it untouched through load, save, undo and redo. The engine stores two things there,
 * both purely visual:
 *
 * - `wires`: how slack and how thick a jumper wire is drawn. The contract wire has a colour
 *   and a path but no field for these two.
 * - `looseWires`: wires of which an end is not attached to a pin. A contract wire connects
 *   exactly two pins, so a wire with a free end cannot be one - and it should not be one,
 *   because it connects nothing. It becomes a contract wire the moment both ends sit on pins.
 *
 * Nothing in here is electrical. Connectivity lives only in the nets and wires of the core.
 */

export const PROJECT_EXTENSION_VERSION = '1.0.0';

/** Appearance of one jumper wire. A missing value means "the default of the engine". */
export interface WireStyle {
  /** 0 = taut, 1 = very slack. */
  curvature?: number;
  /** Outer diameter in millimetres. */
  diameter?: number;
}

export interface EngineProjectExtension {
  formatVersion: string;
  /** By wire ID. Only wires that differ from the defaults have an entry. */
  wires?: Record<string, WireStyle>;
  looseWires?: Wire[];
}

export const EMPTY_PROJECT_EXTENSION: Readonly<EngineProjectExtension> = Object.freeze({
  formatVersion: PROJECT_EXTENSION_VERSION,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keeps the valid parts of a wire style; returns undefined when nothing valid is left. */
export function sanitizeWireStyle(value: unknown): WireStyle | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const style: WireStyle = {};
  const { curvature, diameter } = value;
  if (typeof curvature === 'number' && curvature >= 0 && curvature <= 1) {
    style.curvature = curvature;
  }
  if (typeof diameter === 'number' && diameter >= MIN_WIRE_DIAMETER && diameter <= MAX_WIRE_DIAMETER) {
    style.diameter = diameter;
  }
  return style.curvature === undefined && style.diameter === undefined ? undefined : style;
}

/** A stored loose wire as an engine wire, or null when the entry is not usable. */
function sanitizeLooseWire(value: unknown): Wire | null {
  if (!isRecord(value) || !isValidId(value.id)) {
    return null;
  }
  const { start, end } = value;
  if (!isValidWireEndpoint(start) || !isValidWireEndpoint(end)) {
    return null;
  }
  if (start.pin !== null && end.pin !== null) {
    // Attached at both ends: that is a connection, and connections live in the core.
    return null;
  }
  const wire: Wire = {
    id: value.id,
    start: start.pin ? { pin: { componentId: start.pin.componentId, pinId: start.pin.pinId } } : { pin: null },
    end: end.pin ? { pin: { componentId: end.pin.componentId, pinId: end.pin.pinId } } : { pin: null },
    netId: null,
    color: typeof value.color === 'string' && WIRE_COLOR_PATTERN.test(value.color) ? value.color : DEFAULT_WIRE_COLOR,
    route: isValidWireRoute(value.route)
      ? { points: value.route.points.map((point) => ({ x: point.x, y: point.y, z: point.z })), curvature: value.route.curvature }
      : { points: [], curvature: DEFAULT_WIRE_CURVATURE },
  };
  if (start.position) {
    wire.start.position = { x: start.position.x, y: start.position.y, z: start.position.z };
  }
  if (end.position) {
    wire.end.position = { x: end.position.x, y: end.position.y, z: end.position.z };
  }
  const style = sanitizeWireStyle({ diameter: value.diameter });
  if (style?.diameter !== undefined) {
    wire.diameter = style.diameter;
  }
  return wire;
}

const sanitized = new WeakMap<object, EngineProjectExtension>();

/**
 * Reads the engine's extension of a project. The data is untrusted (it comes from a file):
 * malformed parts are dropped. The result for one stored object is always the same object,
 * so wires read from it keep their identity from snapshot to snapshot.
 */
export function readProjectExtension(project: Pick<CoreProject, 'extensions'>): EngineProjectExtension {
  const raw = project.extensions?.[ENGINE3D_MODULE_ID];
  if (!isRecord(raw)) {
    return EMPTY_PROJECT_EXTENSION;
  }
  const known = sanitized.get(raw);
  if (known) {
    return known;
  }
  const result: EngineProjectExtension = { formatVersion: PROJECT_EXTENSION_VERSION };
  const sameMajor =
    typeof raw.formatVersion === 'string' && raw.formatVersion.split('.')[0] === PROJECT_EXTENSION_VERSION.split('.')[0];
  if (sameMajor) {
    if (isRecord(raw.wires)) {
      const wires: Record<string, WireStyle> = {};
      for (const [wireId, value] of Object.entries(raw.wires)) {
        const style = isValidId(wireId) ? sanitizeWireStyle(value) : undefined;
        if (style) {
          wires[wireId] = style;
        }
      }
      if (Object.keys(wires).length > 0) {
        result.wires = wires;
      }
    }
    if (Array.isArray(raw.looseWires)) {
      const seen = new Set<string>();
      const looseWires: Wire[] = [];
      for (const entry of raw.looseWires) {
        const wire = sanitizeLooseWire(entry);
        if (wire && !seen.has(wire.id)) {
          seen.add(wire.id);
          looseWires.push(wire);
        }
      }
      if (looseWires.length > 0) {
        result.looseWires = looseWires;
      }
    }
  }
  sanitized.set(raw, result);
  return result;
}

/** True when the extension holds nothing and can be removed from the project. */
export function isEmptyProjectExtension(extension: EngineProjectExtension): boolean {
  return (
    (extension.wires === undefined || Object.keys(extension.wires).length === 0) &&
    (extension.looseWires === undefined || extension.looseWires.length === 0)
  );
}

/**
 * The value to store for an extension: a plain JSON object, or `undefined` when there is
 * nothing to store (the core then removes the key).
 */
export function serializeProjectExtension(extension: EngineProjectExtension): EngineProjectExtension | undefined {
  if (isEmptyProjectExtension(extension)) {
    return undefined;
  }
  const result: EngineProjectExtension = { formatVersion: PROJECT_EXTENSION_VERSION };
  if (extension.wires && Object.keys(extension.wires).length > 0) {
    result.wires = extension.wires;
  }
  if (extension.looseWires && extension.looseWires.length > 0) {
    result.looseWires = extension.looseWires;
  }
  return result;
}
