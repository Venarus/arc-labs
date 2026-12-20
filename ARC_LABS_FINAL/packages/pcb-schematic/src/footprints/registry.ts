import { isPortableAssetPath } from '../export/paths';
import type { ValidationIssue } from '../shared/errors';
import { LIMITS } from '../shared/limits';
import type { ComponentDefinition, ComponentInstance, LocalizedText } from '../shared/types';
import {
  chipFootprint,
  dipFootprint,
  singleRowFootprint,
  soicFootprint,
  twoPinThroughHole,
} from './builders';
import { BUILTIN_FOOTPRINTS } from './library';
import type { FootprintDefinition, FootprintPad, FootprintVerification } from './types';

const PAD_TYPES = new Set(['through_hole', 'smd', 'npth']);
const PAD_SHAPES = new Set(['circle', 'rect', 'oval', 'roundrect']);

function finite(value: unknown, limit: number = LIMITS.maxCoordinateMm): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

/** Structural validation of a (possibly imported or user-made) footprint definition. */
export function validateFootprintDefinition(definition: FootprintDefinition): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string): void => {
    issues.push({ path, message });
  };
  if (!definition || typeof definition !== 'object') {
    return [{ path: '', message: 'footprint definition must be an object' }];
  }
  if (typeof definition.id !== 'string' || definition.id === '' || definition.id.length > LIMITS.maxNameLength) {
    add('id', 'missing or invalid footprint id');
  }
  if (!definition.name || typeof definition.name.tr !== 'string' || typeof definition.name.en !== 'string') {
    add('name', 'Turkish and English display names are required');
  }
  if (typeof definition.packageName !== 'string' || definition.packageName === '') {
    add('packageName', 'missing package name');
  }
  if (!Array.isArray(definition.pads) || definition.pads.length === 0) {
    add('pads', 'a footprint needs at least one pad');
    return issues;
  }
  if (definition.pads.length > LIMITS.maxFootprintPads) {
    add('pads', 'too many pads');
    return issues;
  }
  if (!Array.isArray(definition.graphics) || definition.graphics.length > LIMITS.maxFootprintGraphics) {
    add('graphics', 'graphics must be an array within the size limit');
  }
  definition.pads.forEach((pad, index) => {
    const path = `pads[${index}]`;
    if (!pad || typeof pad !== 'object') {
      add(path, 'pad must be an object');
      return;
    }
    if (typeof pad.number !== 'string' || pad.number.length > 32) {
      add(`${path}.number`, 'pad number must be a short string');
    }
    if (!PAD_TYPES.has(pad.type)) {
      add(`${path}.type`, 'invalid pad type');
    }
    if (!PAD_SHAPES.has(pad.shape)) {
      add(`${path}.shape`, 'invalid pad shape');
    }
    if (!finite(pad.x) || !finite(pad.y)) {
      add(path, 'pad position must be finite');
    }
    if (!finite(pad.width, 200) || !finite(pad.height, 200) || pad.width <= 0 || pad.height <= 0) {
      add(path, 'pad size must be positive');
    }
    if (pad.rotation !== undefined && !finite(pad.rotation, 360)) {
      add(`${path}.rotation`, 'invalid pad rotation');
    }
    if (pad.shape === 'roundrect' && pad.cornerRatio !== undefined && !(pad.cornerRatio > 0 && pad.cornerRatio <= 0.5)) {
      add(`${path}.cornerRatio`, 'corner ratio must be in (0, 0.5]');
    }
    if (pad.type === 'smd') {
      if (pad.drill) {
        add(`${path}.drill`, 'surface-mount pads cannot have a drill');
      }
      if (pad.number === '') {
        add(`${path}.number`, 'surface-mount pads need a number');
      }
    } else {
      const diameter = pad.drill?.diameter;
      if (!finite(diameter, 50) || (diameter as number) <= 0) {
        add(`${path}.drill`, 'through-hole and mechanical pads need a positive drill diameter');
      } else if (pad.type === 'through_hole') {
        const smallest = Math.min(pad.width, pad.height);
        if ((smallest - (diameter as number)) / 2 < 0.05) {
          add(`${path}.drill`, 'drill leaves no annular ring');
        }
        if (pad.drill?.slotLength !== undefined && !(pad.drill.slotLength >= (diameter as number))) {
          add(`${path}.drill.slotLength`, 'slot length must not be shorter than the drill diameter');
        }
      }
    }
  });
  const courtyard = definition.courtyard;
  if (
    !courtyard ||
    !finite(courtyard.minX) ||
    !finite(courtyard.minY) ||
    !finite(courtyard.maxX) ||
    !finite(courtyard.maxY) ||
    courtyard.minX >= courtyard.maxX ||
    courtyard.minY >= courtyard.maxY
  ) {
    add('courtyard', 'courtyard must be a non-empty rectangle');
  } else {
    for (const pad of definition.pads) {
      if (pad.x < courtyard.minX || pad.x > courtyard.maxX || pad.y < courtyard.minY || pad.y > courtyard.maxY) {
        add('courtyard', 'courtyard does not enclose all pads');
        break;
      }
    }
  }
  if (!definition.body || !finite(definition.body.width, 500) || !finite(definition.body.length, 500) || !finite(definition.body.height, 200)) {
    add('body', 'body dimensions must be finite');
  }
  if (!definition.verification || (definition.verification.status !== 'verified' && definition.verification.status !== 'unverified')) {
    add('verification', 'verification status is required');
  }
  if (definition.model !== undefined) {
    const { model } = definition;
    if (!model || typeof model !== 'object' || !isPortableAssetPath(model.path)) {
      add('model.path', 'model path must be a relative, portable .glb / .gltf path without ".." segments');
    } else {
      for (const key of ['offset', 'rotation'] as const) {
        const vector = model[key];
        if (vector !== undefined && (!vector || !finite(vector.x, 10_000) || !finite(vector.y, 10_000) || !finite(vector.z, 10_000))) {
          add(`model.${key}`, 'model offset and rotation must be finite vectors');
        }
      }
      if (model.scale !== undefined && (!finite(model.scale, 1_000_000) || model.scale <= 0)) {
        add('model.scale', 'model scale must be a positive number');
      }
    }
  }
  return issues;
}

/** Pin id that a pad of the footprint connects to for a given component, or null. */
export function pinIdForPad(component: ComponentInstance, definition: ComponentDefinition, pad: FootprintPad): string | null {
  if (pad.type === 'npth' || pad.number === '') {
    return null;
  }
  const mapped = component.padMap?.[pad.number];
  if (mapped !== undefined) {
    return definition.pins.some((pin) => pin.id === mapped) ? mapped : null;
  }
  const pin = definition.pins.find((candidate) => candidate.number === pad.number);
  return pin ? pin.id : null;
}

export type CustomFootprintTemplate = 'dip' | 'soic' | 'header' | 'chip' | 'two_pin_tht';

export interface CustomFootprintParams {
  template: CustomFootprintTemplate;
  id: string;
  name: string;
  pins?: number;
  pitch?: number;
  rowSpacing?: number;
  drill?: number;
  padWidth?: number;
  padLength?: number;
  gap?: number;
  bodyWidth?: number;
  bodyLength?: number;
  bodyHeight?: number;
  polarized?: boolean;
}

const CUSTOM: FootprintVerification = {
  status: 'unverified',
  sources: [],
  note: 'User-defined footprint. Dimensions were entered by the user and have not been verified.',
};

/** Builds a footprint from one of the parametric templates ("custom footprint" wizard). */
export function createCustomFootprint(params: CustomFootprintParams): FootprintDefinition {
  const name: LocalizedText = { tr: params.name, en: params.name };
  const pins = Math.max(2, Math.min(200, Math.round(params.pins ?? 2)));
  const pitch = params.pitch ?? 2.54;
  const bodyHeight = params.bodyHeight ?? 3;
  let definition: FootprintDefinition;
  switch (params.template) {
    case 'dip':
      definition = dipFootprint({
        id: params.id,
        name,
        packageName: params.name,
        pins: pins + (pins % 2),
        pitch,
        rowSpacing: params.rowSpacing ?? 7.62,
        drill: params.drill ?? 1.0,
        pad: params.padWidth ?? 1.6,
        bodyWidth: params.bodyWidth ?? (params.rowSpacing ?? 7.62) - 1.3,
        bodyLength: params.bodyLength ?? ((pins + (pins % 2)) / 2) * pitch,
        bodyHeight,
        verification: CUSTOM,
      });
      break;
    case 'soic':
      definition = soicFootprint({
        id: params.id,
        name,
        packageName: params.name,
        pins: pins + (pins % 2),
        pitch: params.pitch ?? 1.27,
        rowSpacing: params.rowSpacing ?? 5.4,
        padLength: params.padLength ?? 1.55,
        padWidth: params.padWidth ?? 0.6,
        bodyWidth: params.bodyWidth ?? 3.9,
        bodyLength: params.bodyLength ?? ((pins + (pins % 2)) / 2) * (params.pitch ?? 1.27),
        bodyHeight,
        verification: CUSTOM,
      });
      break;
    case 'header':
      definition = singleRowFootprint({
        id: params.id,
        name,
        packageName: params.name,
        pins,
        pitch,
        drill: params.drill ?? 1.0,
        pad: params.padWidth ?? 1.7,
        bodyDepth: params.bodyWidth ?? pitch,
        bodyHeight,
        verification: CUSTOM,
      });
      break;
    case 'chip':
      definition = chipFootprint({
        id: params.id,
        name,
        packageName: params.name,
        gap: params.gap ?? 1.0,
        padLength: params.padLength ?? 0.95,
        padWidth: params.padWidth ?? 1.45,
        bodyLength: params.bodyLength ?? 2.0,
        bodyWidth: params.bodyWidth ?? 1.25,
        bodyHeight,
        polarized: params.polarized,
        verification: CUSTOM,
      });
      break;
    default:
      definition = twoPinThroughHole({
        id: params.id,
        name,
        packageName: params.name,
        pitch,
        drill: params.drill ?? 0.9,
        pad: params.padWidth ?? 1.7,
        bodyLength: params.bodyLength ?? pitch * 0.7,
        bodyWidth: params.bodyWidth ?? 2.5,
        bodyHeight,
        bodyShape: 'box',
        polarized: params.polarized,
        verification: CUSTOM,
      });
      break;
  }
  const issues = validateFootprintDefinition(definition);
  if (issues.length > 0) {
    const first = issues[0];
    throw new Error(`Invalid custom footprint: ${first?.path} ${first?.message}`);
  }
  return definition;
}

/** Registry of footprint definitions (built-in library + host/user registrations). */
export class FootprintLibrary {
  private readonly footprints = new Map<string, FootprintDefinition>();

  /** Throws when the definition is structurally invalid. */
  register(definition: FootprintDefinition): void {
    const issues = validateFootprintDefinition(definition);
    if (issues.length > 0) {
      const first = issues[0];
      throw new Error(`Invalid footprint "${String(definition?.id)}": ${first?.path} ${first?.message}`);
    }
    this.footprints.set(definition.id, definition);
  }

  get(footprintId: string): FootprintDefinition | undefined {
    return this.footprints.get(footprintId);
  }

  has(footprintId: string): boolean {
    return this.footprints.has(footprintId);
  }

  list(): FootprintDefinition[] {
    return [...this.footprints.values()];
  }

  padNumbers(footprintId: string): string[] | undefined {
    const footprint = this.footprints.get(footprintId);
    return footprint ? [...new Set(footprint.pads.filter((pad) => pad.number !== '').map((pad) => pad.number))] : undefined;
  }

  /** Footprints listed as compatible by the component definition, in preference order. */
  forDefinition(definition: ComponentDefinition): FootprintDefinition[] {
    const result: FootprintDefinition[] = [];
    for (const footprintId of definition.footprintIds ?? []) {
      const footprint = this.footprints.get(footprintId);
      if (footprint) {
        result.push(footprint);
      }
    }
    return result;
  }

  /**
   * Any footprint whose pad numbers cover all pin numbers of the definition.
   * Used to offer alternatives (for example a pin header for off-board wiring).
   */
  pinCompatible(definition: ComponentDefinition): FootprintDefinition[] {
    const required = definition.pins.filter((pin) => pin.electricalType !== 'no_connect').map((pin) => pin.number);
    if (required.length === 0) {
      return [];
    }
    return this.list().filter((footprint) => {
      const pads = new Set(footprint.pads.map((pad) => pad.number));
      const count = [...pads].filter((number) => number !== '').length;
      return count === new Set(definition.pins.map((pin) => pin.number)).size && required.every((number) => pads.has(number));
    });
  }
}

/** Library with every built-in footprint registered. */
export function createDefaultFootprintLibrary(): FootprintLibrary {
  const library = new FootprintLibrary();
  for (const footprint of BUILTIN_FOOTPRINTS) {
    library.register(footprint);
  }
  return library;
}
