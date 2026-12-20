import type { DefinitionLookup } from '../components/resolvedDefinition';
import { SCHEMA_VERSION } from '../shared/contract';
import type { Project } from '../shared/contract';
import { EngineError, hasErrors, issue } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { createId, isValidId } from '../shared/ids';
import type { IdFactory } from '../shared/ids';
import {
  isValidTransform,
  isValidWireEndpoint,
  isValidWireRoute,
  MAX_WIRE_DIAMETER,
  MIN_WIRE_DIAMETER,
  WIRE_COLOR_PATTERN,
} from './projectReducer';

/**
 * Creation, validation and (de)serialization of project documents (schemaVersion 1.0.0).
 *
 * Documents coming from files are untrusted input: they are size limited, structurally
 * validated and checked for keys that could be abused for prototype pollution. Nothing in a
 * project document is ever executed.
 */

export const MAX_PROJECT_JSON_BYTES = 64 * 1024 * 1024;
export const MAX_COMPONENTS = 20000;
export const MAX_WIRES = 50000;
export const MAX_NETS = 50000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const MAX_DEPTH = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function findForbiddenKey(value: unknown, depth = 0): string | null {
  if (depth > MAX_DEPTH) {
    return '(too deep)';
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findForbiddenKey(entry, depth + 1);
      if (found) {
        return found;
      }
    }
    return null;
  }
  if (isRecord(value)) {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) {
        return key;
      }
      const found = findForbiddenKey(value[key], depth + 1);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

/** True when a document with this schema version can be read by this module. */
export function isSupportedSchemaVersion(version: unknown): boolean {
  if (typeof version !== 'string') {
    return false;
  }
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  const expected = SCHEMA_VERSION.split('.');
  return match !== null && match[1] === expected[0] && match[2] === expected[1];
}

export interface CreateProjectOptions {
  id?: string;
  name: string;
  locale?: string;
  idFactory?: IdFactory;
}

export function createEmptyProject(options: CreateProjectOptions): Project {
  const idFactory = options.idFactory ?? createId;
  return {
    schemaVersion: SCHEMA_VERSION,
    id: options.id ?? idFactory('prj'),
    name: options.name,
    components: [],
    nets: [],
    wires: [],
    schematic: {},
    pcb: {},
    settings: {
      lengthUnit: 'mm',
      angleUnit: 'deg',
      locale: options.locale ?? 'tr',
      engine3d: { gridSnap: true, gridSize: 2.54 },
    },
  };
}

/** Next free reference designator for a prefix, e.g. "R3". */
export function nextDesignator(project: Pick<Project, 'components'>, prefix: string, reserved: Iterable<string> = []): string {
  const used = new Set<string>(reserved);
  for (const component of project.components) {
    used.add(component.name);
  }
  let number = 1;
  while (used.has(`${prefix}${number}`)) {
    number += 1;
  }
  return `${prefix}${number}`;
}

/**
 * Validates a project document.
 * When `lookup` is given, definitions and pin IDs are verified as well.
 */
export function validateProjectDocument(input: unknown, lookup?: DefinitionLookup): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const invalid = (reason: string, path: string): void => {
    issues.push(issue('PROJECT_INVALID', { reason }, { path }));
  };

  if (!isRecord(input)) {
    invalid('not-an-object', '');
    return issues;
  }
  const forbidden = findForbiddenKey(input);
  if (forbidden) {
    invalid(`forbidden-key:${forbidden}`, '');
    return issues;
  }
  if (!isSupportedSchemaVersion(input.schemaVersion)) {
    issues.push(
      issue(
        'SCHEMA_VERSION_UNSUPPORTED',
        { version: String(input.schemaVersion).slice(0, 32), supported: SCHEMA_VERSION },
        { path: '/schemaVersion' },
      ),
    );
    return issues;
  }
  if (!isValidId(input.id)) {
    issues.push(issue('ID_INVALID', { kind: 'project', id: String(input.id).slice(0, 64) }, { path: '/id' }));
  }
  if (typeof input.name !== 'string') {
    invalid('name', '/name');
  }
  for (const key of ['components', 'nets', 'wires'] as const) {
    if (!Array.isArray(input[key])) {
      invalid(key, `/${key}`);
    }
  }
  for (const key of ['schematic', 'pcb', 'settings'] as const) {
    if (!isRecord(input[key])) {
      invalid(key, `/${key}`);
    }
  }
  if (hasErrors(issues)) {
    return issues;
  }

  const settings = input.settings as Record<string, unknown>;
  if (settings.lengthUnit !== 'mm') {
    invalid('settings.lengthUnit', '/settings/lengthUnit');
  }
  if (settings.angleUnit !== 'deg') {
    invalid('settings.angleUnit', '/settings/angleUnit');
  }
  if (typeof settings.locale !== 'string') {
    invalid('settings.locale', '/settings/locale');
  }
  if (settings.engine3d !== undefined && !isRecord(settings.engine3d)) {
    invalid('settings.engine3d', '/settings/engine3d');
  }

  const components = input.components as unknown[];
  const wires = input.wires as unknown[];
  const nets = input.nets as unknown[];
  if (components.length > MAX_COMPONENTS || wires.length > MAX_WIRES || nets.length > MAX_NETS) {
    invalid('too-large', '');
    return issues;
  }

  // Components ----------------------------------------------------------------------------
  const definitionByComponent = new Map<string, string>();
  components.forEach((component, index) => {
    const path = `/components/${index}`;
    if (!isRecord(component)) {
      invalid('component', path);
      return;
    }
    if (!isValidId(component.id)) {
      issues.push(issue('ID_INVALID', { kind: 'component', id: String(component.id).slice(0, 64) }, { path }));
      return;
    }
    if (definitionByComponent.has(component.id)) {
      issues.push(issue('ID_DUPLICATE', { kind: 'component', id: component.id }, { path }));
      return;
    }
    if (typeof component.definitionId !== 'string' || component.definitionId.length === 0) {
      invalid('component.definitionId', `${path}/definitionId`);
      return;
    }
    definitionByComponent.set(component.id, component.definitionId);
    if (typeof component.name !== 'string') {
      invalid('component.name', `${path}/name`);
    }
    if (!isValidTransform(component.transform)) {
      issues.push(issue('TRANSFORM_INVALID', { componentId: component.id }, { path: `${path}/transform` }));
    }
    if (component.properties !== undefined && !isRecord(component.properties)) {
      invalid('component.properties', `${path}/properties`);
    }
    if (component.links !== undefined) {
      const links = component.links;
      if (!isRecord(links) || Object.values(links).some((value) => typeof value !== 'boolean')) {
        invalid('component.links', `${path}/links`);
      }
    }
    if (lookup && !lookup(component.definitionId)) {
      issues.push(
        issue('DEFINITION_NOT_FOUND', { definitionId: component.definitionId }, { severity: 'warning', path }),
      );
    }
  });

  const checkPin = (pin: unknown, path: string): void => {
    if (!isRecord(pin) || !isValidId(pin.componentId) || !isValidId(pin.pinId)) {
      invalid('pin-reference', path);
      return;
    }
    const definitionId = definitionByComponent.get(pin.componentId);
    if (definitionId === undefined) {
      issues.push(issue('COMPONENT_NOT_FOUND', { componentId: pin.componentId }, { path }));
      return;
    }
    const definition = lookup?.(definitionId);
    if (definition && !definition.pinById.has(pin.pinId)) {
      issues.push(issue('PIN_NOT_FOUND', { componentId: pin.componentId, pinId: pin.pinId }, { path }));
    }
  };

  components.forEach((component, index) => {
    if (!isRecord(component) || component.contacts === undefined) {
      return;
    }
    const path = `/components/${index}/contacts`;
    if (!Array.isArray(component.contacts)) {
      invalid('component.contacts', path);
      return;
    }
    component.contacts.forEach((contact, contactIndex) => {
      if (!isRecord(contact) || !isValidId(contact.pinId)) {
        invalid('contact', `${path}/${contactIndex}`);
        return;
      }
      checkPin({ componentId: component.id, pinId: contact.pinId }, `${path}/${contactIndex}/pinId`);
      checkPin(contact.target, `${path}/${contactIndex}/target`);
    });
  });

  // Wires ---------------------------------------------------------------------------------
  const wireIds = new Set<string>();
  wires.forEach((wire, index) => {
    const path = `/wires/${index}`;
    if (!isRecord(wire)) {
      invalid('wire', path);
      return;
    }
    if (!isValidId(wire.id)) {
      issues.push(issue('ID_INVALID', { kind: 'wire', id: String(wire.id).slice(0, 64) }, { path }));
      return;
    }
    if (wireIds.has(wire.id)) {
      issues.push(issue('ID_DUPLICATE', { kind: 'wire', id: wire.id }, { path }));
      return;
    }
    wireIds.add(wire.id);
    if (!isValidWireEndpoint(wire.start) || !isValidWireEndpoint(wire.end)) {
      issues.push(issue('WIRE_ENDPOINT_INVALID', { wireId: wire.id }, { path }));
    } else {
      if (wire.start.pin) {
        checkPin(wire.start.pin, `${path}/start/pin`);
      }
      if (wire.end.pin) {
        checkPin(wire.end.pin, `${path}/end/pin`);
      }
    }
    if (!isValidWireRoute(wire.route)) {
      issues.push(issue('WIRE_ROUTE_INVALID', { wireId: wire.id }, { path: `${path}/route` }));
    }
    if (typeof wire.color !== 'string' || !WIRE_COLOR_PATTERN.test(wire.color)) {
      issues.push(
        issue('WIRE_COLOR_INVALID', { wireId: wire.id, color: String(wire.color).slice(0, 16) }, { path: `${path}/color` }),
      );
    }
    if (wire.netId !== null && typeof wire.netId !== 'string') {
      invalid('wire.netId', `${path}/netId`);
    }
    if (
      wire.diameter !== undefined &&
      !(typeof wire.diameter === 'number' && wire.diameter >= MIN_WIRE_DIAMETER && wire.diameter <= MAX_WIRE_DIAMETER)
    ) {
      issues.push(issue('WIRE_ROUTE_INVALID', { wireId: wire.id }, { path: `${path}/diameter` }));
    }
  });

  // Nets ----------------------------------------------------------------------------------
  const netIds = new Set<string>();
  nets.forEach((net, index) => {
    const path = `/nets/${index}`;
    if (!isRecord(net)) {
      invalid('net', path);
      return;
    }
    if (!isValidId(net.id)) {
      issues.push(issue('ID_INVALID', { kind: 'net', id: String(net.id).slice(0, 64) }, { path }));
      return;
    }
    if (netIds.has(net.id)) {
      issues.push(issue('ID_DUPLICATE', { kind: 'net', id: net.id }, { path }));
      return;
    }
    netIds.add(net.id);
    if (typeof net.name !== 'string') {
      invalid('net.name', `${path}/name`);
    }
    if (!Array.isArray(net.pins)) {
      invalid('net.pins', `${path}/pins`);
      return;
    }
    net.pins.forEach((pin, pinIndex) => checkPin(pin, `${path}/pins/${pinIndex}`));
  });

  return issues;
}

export interface ImportResult {
  project: Project;
  /** Non-fatal findings (severity "warning"). */
  warnings: ValidationIssue[];
}

/**
 * Validates an untrusted document and returns it typed as a project.
 * @throws EngineError when the document is not a valid project.
 */
export function importProjectDocument(input: unknown, lookup?: DefinitionLookup): ImportResult {
  const issues = validateProjectDocument(input, lookup);
  if (hasErrors(issues)) {
    throw EngineError.fromIssues(issues);
  }
  return { project: input as Project, warnings: issues };
}

/** Parses and validates project JSON text. */
export function parseProjectJson(text: string, lookup?: DefinitionLookup): ImportResult {
  if (typeof text !== 'string' || text.length > MAX_PROJECT_JSON_BYTES) {
    throw new EngineError('PROJECT_INVALID', { reason: 'too-large' });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new EngineError('PROJECT_INVALID', { reason: 'json-syntax' });
  }
  return importProjectDocument(parsed, lookup);
}

const ROOT_KEY_ORDER = ['schemaVersion', 'id', 'name', 'components', 'nets', 'wires', 'schematic', 'pcb', 'settings'];

/** Serializes a project as UTF-8 JSON text with a stable top-level key order. */
export function serializeProject(project: Project, options: { pretty?: boolean } = {}): string {
  const source = project as unknown as Record<string, unknown>;
  const ordered: Record<string, unknown> = {};
  for (const key of ROOT_KEY_ORDER) {
    ordered[key] = source[key];
  }
  for (const key of Object.keys(source)) {
    if (!(key in ordered)) {
      ordered[key] = source[key];
    }
  }
  return JSON.stringify(ordered, null, options.pretty === false ? undefined : 2);
}
