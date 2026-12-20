/**
 * Validation of imported project documents.
 *
 * Imported JSON is untrusted: every field is type-checked, sizes and
 * coordinates are bounded (see limits.ts) and nothing from the document is ever
 * executed. The JSON Schemas in /contracts describe the same structure for
 * other tools; this hand-written validator is what runs inside the application
 * (no code generation, safe under a strict Content-Security-Policy).
 */
import type { ValidationIssue, ValidationResult } from './errors';
import { isValidId } from './ids';
import { LIMITS } from './limits';
import { SCHEMA_VERSION, type Project } from './types';

const COPPER_LAYERS = new Set(['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper']);
const ALL_LAYERS = new Set([
  ...COPPER_LAYERS,
  'top_mask',
  'bottom_mask',
  'top_silk',
  'bottom_silk',
  'top_paste',
  'bottom_paste',
  'outline',
  'mechanical',
  'top_courtyard',
  'bottom_courtyard',
]);
const RULE_KEYS = [
  'minTrackWidth',
  'minClearance',
  'minViaDiameter',
  'minViaDrill',
  'minAnnularRing',
  'minHoleDiameter',
  'minCopperToEdge',
  'minHoleToHole',
  'defaultTrackWidth',
  'defaultViaDiameter',
  'defaultViaDrill',
];

class Checker {
  readonly issues: ValidationIssue[] = [];

  fail(path: string, message: string): false {
    if (this.issues.length < 200) {
      this.issues.push({ path, message });
    }
    return false;
  }

  object(value: unknown, path: string): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return this.fail(path, 'must be an object');
    }
    return true;
  }

  array(value: unknown, path: string, max: number): value is unknown[] {
    if (!Array.isArray(value)) {
      return this.fail(path, 'must be an array');
    }
    if (value.length > max) {
      return this.fail(path, `has more than ${max} entries`);
    }
    return true;
  }

  id(value: unknown, path: string): value is string {
    return isValidId(value) ? true : this.fail(path, 'must be a valid identifier');
  }

  text(value: unknown, path: string, max: number = LIMITS.maxNameLength): value is string {
    if (typeof value !== 'string') {
      return this.fail(path, 'must be a string');
    }
    if (value.length > max) {
      return this.fail(path, `is longer than ${max} characters`);
    }
    return true;
  }

  coordinate(value: unknown, path: string): value is number {
    if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > LIMITS.maxCoordinateMm) {
      return this.fail(path, 'must be a finite coordinate in millimetres');
    }
    return true;
  }

  positive(value: unknown, path: string, max: number = LIMITS.maxCoordinateMm): value is number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > max) {
      return this.fail(path, 'must be a positive number');
    }
    return true;
  }

  nonNegative(value: unknown, path: string): value is number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > LIMITS.maxCoordinateMm) {
      return this.fail(path, 'must be a non-negative number');
    }
    return true;
  }

  oneOf(value: unknown, allowed: ReadonlySet<unknown> | readonly unknown[], path: string): boolean {
    const ok = Array.isArray(allowed) ? allowed.includes(value) : (allowed as ReadonlySet<unknown>).has(value);
    return ok ? true : this.fail(path, 'has an unsupported value');
  }

  points(value: unknown, path: string, max: number): boolean {
    if (!this.array(value, path, max)) {
      return false;
    }
    let ok = true;
    value.forEach((point, index) => {
      if (!this.object(point, `${path}[${index}]`)) {
        ok = false;
        return;
      }
      ok = this.coordinate(point.x, `${path}[${index}].x`) && ok;
      ok = this.coordinate(point.y, `${path}[${index}].y`) && ok;
    });
    return ok;
  }

  uniqueIds(items: unknown[], path: string): void {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      if (this.object(item, `${path}[${index}]`) && this.id(item.id, `${path}[${index}].id`)) {
        if (seen.has(item.id)) {
          this.fail(`${path}[${index}].id`, `duplicate identifier "${item.id}"`);
        }
        seen.add(item.id);
      }
    });
  }
}

function checkWireEnd(c: Checker, end: unknown, path: string): void {
  if (!c.object(end, path)) {
    return;
  }
  switch (end.kind) {
    case 'pin':
      c.id(end.componentId, `${path}.componentId`);
      c.text(end.pinId, `${path}.pinId`, 64);
      break;
    case 'junction':
      c.id(end.junctionId, `${path}.junctionId`);
      break;
    case 'port':
      c.id(end.portId, `${path}.portId`);
      break;
    case 'label':
      c.id(end.labelId, `${path}.labelId`);
      break;
    case 'free':
      c.coordinate(end.x, `${path}.x`);
      c.coordinate(end.y, `${path}.y`);
      break;
    default:
      c.fail(`${path}.kind`, 'unknown wire end kind');
  }
}

function checkSchematic(c: Checker, schematic: unknown, path: string): void {
  if (!c.object(schematic, path)) {
    return;
  }
  c.id(schematic.id, `${path}.id`);
  if (schematic.schemaVersion !== SCHEMA_VERSION) {
    c.fail(`${path}.schemaVersion`, `must be "${SCHEMA_VERSION}"`);
  }
  if (c.object(schematic.settings, `${path}.settings`)) {
    c.positive(schematic.settings.gridSize, `${path}.settings.gridSize`, 100);
  }
  if (!c.array(schematic.sheets, `${path}.sheets`, LIMITS.maxSheets)) {
    return;
  }
  if (schematic.sheets.length === 0) {
    c.fail(`${path}.sheets`, 'needs at least one sheet');
  }
  c.uniqueIds(schematic.sheets, `${path}.sheets`);
  schematic.sheets.forEach((sheet, sheetIndex) => {
    const sp = `${path}.sheets[${sheetIndex}]`;
    if (!c.object(sheet, sp)) {
      return;
    }
    c.text(sheet.name, `${sp}.name`);
    c.positive(sheet.width, `${sp}.width`);
    c.positive(sheet.height, `${sp}.height`);
    const collections = ['symbols', 'wires', 'junctions', 'labels', 'powerPorts', 'texts', 'noConnects'];
    for (const key of collections) {
      if (c.array(sheet[key], `${sp}.${key}`, LIMITS.maxItemsPerSheet)) {
        c.uniqueIds(sheet[key] as unknown[], `${sp}.${key}`);
      }
    }
    const each = (key: string, check: (item: Record<string, unknown>, itemPath: string) => void): void => {
      const list = sheet[key];
      if (Array.isArray(list)) {
        list.forEach((item, index) => {
          if (typeof item === 'object' && item !== null) {
            check(item as Record<string, unknown>, `${sp}.${key}[${index}]`);
          }
        });
      }
    };
    each('symbols', (item, ip) => {
      c.id(item.componentId, `${ip}.componentId`);
      c.text(item.symbolId, `${ip}.symbolId`);
      if (typeof item.unit !== 'number' || !Number.isInteger(item.unit) || item.unit < 0 || item.unit > 256) {
        c.fail(`${ip}.unit`, 'must be a small non-negative integer');
      }
      c.coordinate(item.x, `${ip}.x`);
      c.coordinate(item.y, `${ip}.y`);
      c.oneOf(item.rotation, [0, 90, 180, 270], `${ip}.rotation`);
      if (typeof item.mirror !== 'boolean') {
        c.fail(`${ip}.mirror`, 'must be a boolean');
      }
    });
    each('wires', (item, ip) => {
      checkWireEnd(c, item.start, `${ip}.start`);
      checkWireEnd(c, item.end, `${ip}.end`);
      c.points(item.points, `${ip}.points`, LIMITS.maxWirePoints);
    });
    each('junctions', (item, ip) => {
      c.coordinate(item.x, `${ip}.x`);
      c.coordinate(item.y, `${ip}.y`);
    });
    each('labels', (item, ip) => {
      c.text(item.name, `${ip}.name`);
      c.oneOf(item.scope, ['local', 'global'], `${ip}.scope`);
      c.coordinate(item.x, `${ip}.x`);
      c.coordinate(item.y, `${ip}.y`);
      c.oneOf(item.rotation, [0, 90, 180, 270], `${ip}.rotation`);
    });
    each('powerPorts', (item, ip) => {
      c.text(item.netName, `${ip}.netName`);
      c.oneOf(item.style, ['ground', 'supply'], `${ip}.style`);
      c.coordinate(item.x, `${ip}.x`);
      c.coordinate(item.y, `${ip}.y`);
      c.oneOf(item.rotation, [0, 90, 180, 270], `${ip}.rotation`);
    });
    each('texts', (item, ip) => {
      c.text(item.text, `${ip}.text`, LIMITS.maxTextLength);
      c.coordinate(item.x, `${ip}.x`);
      c.coordinate(item.y, `${ip}.y`);
      c.positive(item.size, `${ip}.size`, 100);
      c.oneOf(item.rotation, [0, 90, 180, 270], `${ip}.rotation`);
    });
    each('noConnects', (item, ip) => {
      c.id(item.componentId, `${ip}.componentId`);
      c.text(item.pinId, `${ip}.pinId`, 64);
    });
  });
}

function checkPcb(c: Checker, pcb: unknown, path: string): void {
  if (!c.object(pcb, path)) {
    return;
  }
  c.id(pcb.id, `${path}.id`);
  if (pcb.schemaVersion !== SCHEMA_VERSION) {
    c.fail(`${path}.schemaVersion`, `must be "${SCHEMA_VERSION}"`);
  }
  if (c.object(pcb.board, `${path}.board`)) {
    c.points(pcb.board.outline, `${path}.board.outline`, LIMITS.maxOutlinePoints);
    c.positive(pcb.board.thickness, `${path}.board.thickness`, 20);
    if (c.array(pcb.board.cutouts, `${path}.board.cutouts`, 5000)) {
      c.uniqueIds(pcb.board.cutouts, `${path}.board.cutouts`);
      pcb.board.cutouts.forEach((cutout, index) => {
        if (typeof cutout === 'object' && cutout !== null) {
          c.points((cutout as Record<string, unknown>).points, `${path}.board.cutouts[${index}].points`, LIMITS.maxOutlinePoints);
        }
      });
    }
  }
  if (c.object(pcb.stackup, `${path}.stackup`)) {
    if (c.array(pcb.stackup.copperLayers, `${path}.stackup.copperLayers`, 32)) {
      pcb.stackup.copperLayers.forEach((layer, index) => {
        c.oneOf(layer, COPPER_LAYERS, `${path}.stackup.copperLayers[${index}]`);
      });
      if (pcb.stackup.copperLayers.length === 0) {
        c.fail(`${path}.stackup.copperLayers`, 'needs at least one copper layer');
      }
    }
    c.positive(pcb.stackup.copperThickness, `${path}.stackup.copperThickness`, 1);
  }
  if (c.object(pcb.rules, `${path}.rules`)) {
    for (const key of RULE_KEYS) {
      c.positive(pcb.rules[key], `${path}.rules.${key}`, 100);
    }
  }
  const collections = ['footprints', 'tracks', 'vias', 'zones', 'holes', 'texts', 'graphics'];
  let total = 0;
  for (const key of collections) {
    if (c.array(pcb[key], `${path}.${key}`, LIMITS.maxPcbObjects)) {
      total += (pcb[key] as unknown[]).length;
      c.uniqueIds(pcb[key] as unknown[], `${path}.${key}`);
    }
  }
  if (total > LIMITS.maxPcbObjects) {
    c.fail(path, 'has too many objects');
  }
  const each = (key: string, check: (item: Record<string, unknown>, itemPath: string) => void): void => {
    const list = pcb[key];
    if (Array.isArray(list)) {
      list.forEach((item, index) => {
        if (typeof item === 'object' && item !== null) {
          check(item as Record<string, unknown>, `${path}.${key}[${index}]`);
        }
      });
    }
  };
  each('footprints', (item, ip) => {
    if (item.componentId !== null) {
      c.id(item.componentId, `${ip}.componentId`);
    }
    c.text(item.footprintId, `${ip}.footprintId`);
    c.coordinate(item.x, `${ip}.x`);
    c.coordinate(item.y, `${ip}.y`);
    c.coordinate(item.rotation, `${ip}.rotation`);
    c.oneOf(item.side, ['top', 'bottom'], `${ip}.side`);
  });
  each('tracks', (item, ip) => {
    c.id(item.netId, `${ip}.netId`);
    c.oneOf(item.layer, COPPER_LAYERS, `${ip}.layer`);
    c.positive(item.width, `${ip}.width`, 100);
    for (const key of ['x1', 'y1', 'x2', 'y2']) {
      c.coordinate(item[key], `${ip}.${key}`);
    }
  });
  each('vias', (item, ip) => {
    c.id(item.netId, `${ip}.netId`);
    c.coordinate(item.x, `${ip}.x`);
    c.coordinate(item.y, `${ip}.y`);
    c.positive(item.diameter, `${ip}.diameter`, 100);
    c.positive(item.drill, `${ip}.drill`, 100);
  });
  each('zones', (item, ip) => {
    if (item.netId !== null) {
      c.id(item.netId, `${ip}.netId`);
    }
    c.oneOf(item.layer, COPPER_LAYERS, `${ip}.layer`);
    c.points(item.outline, `${ip}.outline`, LIMITS.maxZoneOutlinePoints);
    c.nonNegative(item.clearance, `${ip}.clearance`);
    c.nonNegative(item.minWidth, `${ip}.minWidth`);
    if (typeof item.priority !== 'number' || !Number.isFinite(item.priority)) {
      c.fail(`${ip}.priority`, 'must be a number');
    }
    if (c.object(item.thermalRelief, `${ip}.thermalRelief`)) {
      c.nonNegative(item.thermalRelief.gap, `${ip}.thermalRelief.gap`);
      c.nonNegative(item.thermalRelief.spokeWidth, `${ip}.thermalRelief.spokeWidth`);
    }
    if (item.fill !== undefined && c.object(item.fill, `${ip}.fill`)) {
      c.text(item.fill.inputHash, `${ip}.fill.inputHash`, 64);
      if (c.array(item.fill.polygons, `${ip}.fill.polygons`, 100_000)) {
        item.fill.polygons.forEach((polygon, index) => {
          if (c.object(polygon, `${ip}.fill.polygons[${index}]`)) {
            c.points(polygon.outer, `${ip}.fill.polygons[${index}].outer`, 2_000_000);
            if (c.array(polygon.holes, `${ip}.fill.polygons[${index}].holes`, 100_000)) {
              polygon.holes.forEach((hole, holeIndex) => {
                c.points(hole, `${ip}.fill.polygons[${index}].holes[${holeIndex}]`, 2_000_000);
              });
            }
          }
        });
      }
    }
  });
  each('holes', (item, ip) => {
    c.coordinate(item.x, `${ip}.x`);
    c.coordinate(item.y, `${ip}.y`);
    c.positive(item.diameter, `${ip}.diameter`, 100);
    c.nonNegative(item.padDiameter, `${ip}.padDiameter`);
    if (typeof item.plated !== 'boolean') {
      c.fail(`${ip}.plated`, 'must be a boolean');
    }
  });
  each('texts', (item, ip) => {
    c.oneOf(item.layer, ALL_LAYERS, `${ip}.layer`);
    c.text(item.text, `${ip}.text`, LIMITS.maxTextLength);
    c.coordinate(item.x, `${ip}.x`);
    c.coordinate(item.y, `${ip}.y`);
    c.positive(item.size, `${ip}.size`, 100);
    c.coordinate(item.rotation, `${ip}.rotation`);
  });
  each('graphics', (item, ip) => {
    c.oneOf(item.layer, ALL_LAYERS, `${ip}.layer`);
    c.positive(item.width, `${ip}.width`, 100);
    for (const key of ['x1', 'y1', 'x2', 'y2']) {
      c.coordinate(item[key], `${ip}.${key}`);
    }
  });
}

/** Validates an untrusted value as a schemaVersion 1.0.0 project. */
export function validateProject(input: unknown): ValidationResult<Project> {
  const c = new Checker();
  if (!c.object(input, 'project')) {
    return { ok: false, issues: c.issues };
  }
  if (input.schemaVersion !== SCHEMA_VERSION) {
    c.fail('schemaVersion', `unsupported schema version "${String(input.schemaVersion)}" (expected "${SCHEMA_VERSION}")`);
    return { ok: false, issues: c.issues };
  }
  c.id(input.id, 'id');
  c.text(input.name, 'name');
  if (c.array(input.components, 'components', LIMITS.maxComponents)) {
    c.uniqueIds(input.components, 'components');
    input.components.forEach((component, index) => {
      if (typeof component !== 'object' || component === null) {
        return;
      }
      const item = component as Record<string, unknown>;
      c.text(item.definitionId, `components[${index}].definitionId`);
      c.text(item.reference, `components[${index}].reference`, 64);
      c.text(item.value, `components[${index}].value`);
      if (item.footprintId !== undefined && item.footprintId !== null) {
        c.text(item.footprintId, `components[${index}].footprintId`);
      }
      if (item.pcbPolicy !== undefined) {
        c.oneOf(item.pcbPolicy, ['include', 'exclude'], `components[${index}].pcbPolicy`);
      }
      if (item.parameters !== undefined) {
        c.object(item.parameters, `components[${index}].parameters`);
      }
      if (item.padMap !== undefined && c.object(item.padMap, `components[${index}].padMap`)) {
        for (const [key, value] of Object.entries(item.padMap)) {
          c.text(value, `components[${index}].padMap.${key}`, 64);
        }
      }
    });
  }
  if (c.array(input.nets, 'nets', LIMITS.maxNets)) {
    c.uniqueIds(input.nets, 'nets');
    input.nets.forEach((net, index) => {
      if (typeof net !== 'object' || net === null) {
        return;
      }
      const item = net as Record<string, unknown>;
      c.text(item.name, `nets[${index}].name`);
      if (item.kind !== undefined) {
        c.oneOf(item.kind, ['signal', 'power', 'ground'], `nets[${index}].kind`);
      }
      if (c.array(item.pins, `nets[${index}].pins`, LIMITS.maxPinsPerNet)) {
        item.pins.forEach((pin, pinIndex) => {
          if (c.object(pin, `nets[${index}].pins[${pinIndex}]`)) {
            c.id(pin.componentId, `nets[${index}].pins[${pinIndex}].componentId`);
            c.text(pin.pinId, `nets[${index}].pins[${pinIndex}].pinId`, 64);
          }
        });
      }
    });
  }
  c.array(input.wires, 'wires', LIMITS.maxPcbObjects);
  checkSchematic(c, input.schematic, 'schematic');
  checkPcb(c, input.pcb, 'pcb');
  c.object(input.settings, 'settings');
  if (c.issues.length > 0) {
    return { ok: false, issues: c.issues };
  }
  return { ok: true, value: input as unknown as Project, issues: [] };
}

/** Parses and validates project JSON text. Never throws. */
export function parseProjectJson(text: string): ValidationResult<Project> {
  if (typeof text !== 'string') {
    return { ok: false, issues: [{ path: '', message: 'input must be text' }] };
  }
  if (text.length > LIMITS.maxDocumentChars) {
    return { ok: false, issues: [{ path: '', message: 'document is too large' }] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, issues: [{ path: '', message: `not valid JSON: ${error instanceof Error ? error.message : 'parse error'}` }] };
  }
  return validateProject(parsed);
}

/** Canonical JSON text of a project (stable 2-space formatting). */
export function serializeProject(project: Project): string {
  return `${JSON.stringify(project, null, 2)}\n`;
}
