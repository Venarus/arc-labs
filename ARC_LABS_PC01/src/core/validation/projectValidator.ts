/**
 * Project validation = structural validation (JSON Schema) + integrity
 * validation (identifiers, references and connectivity invariants).
 *
 * Integrity issues carry a machine-readable code and parameters; the user
 * interface localizes them (`validation.<CODE>` message keys).
 */
import { schemaFor } from '../../shared/contract/schemas';
import type { ComponentDefinition, Id, Project } from '../../shared/contract/types';
import { partitionNet, pinKey } from '../project/connectivity';
import { chainResolvers, embeddedDefinitionResolver, type DefinitionResolver } from '../project/definitions';
import { validateAgainstSchema, type SchemaIssue } from './jsonSchemaValidator';

export type IssueSeverity = 'error' | 'warning' | 'info';

export const VALIDATION_CODES = [
  'FORBIDDEN_KEY',
  'DUPLICATE_DEFINITION_ID',
  'DEFINITION_DUPLICATE_PIN',
  'DEFINITION_UNKNOWN_PIN',
  'DUPLICATE_COMPONENT_ID',
  'DUPLICATE_REFERENCE',
  'DEFINITION_UNRESOLVED',
  'PARAMETER_UNKNOWN',
  'PARAMETER_INVALID',
  'DUPLICATE_NET_ID',
  'DUPLICATE_NET_NAME',
  'NET_UNKNOWN_COMPONENT',
  'NET_UNKNOWN_PIN',
  'NET_DUPLICATE_PIN',
  'PIN_IN_MULTIPLE_NETS',
  'NET_NOT_FULLY_WIRED',
  'INTERNAL_CONNECTION_CONFLICT',
  'DUPLICATE_WIRE_ID',
  'WIRE_UNKNOWN_NET',
  'WIRE_UNKNOWN_COMPONENT',
  'WIRE_UNKNOWN_PIN',
  'WIRE_ENDPOINT_NOT_IN_NET',
  'WIRE_SELF_LOOP',
  'SCHEMATIC_UNKNOWN_COMPONENT',
  'SCHEMATIC_UNKNOWN_NET',
  'PCB_UNKNOWN_COMPONENT',
  'PCB_UNKNOWN_NET',
  'PCB_UNKNOWN_LAYER',
] as const;
export type ValidationCode = (typeof VALIDATION_CODES)[number];

/** Issues that make a document unusable for the editor (identity is ambiguous). */
const BLOCKING_CODES: ReadonlySet<ValidationCode> = new Set<ValidationCode>([
  'FORBIDDEN_KEY',
  'DUPLICATE_DEFINITION_ID',
  'DUPLICATE_COMPONENT_ID',
  'DUPLICATE_NET_ID',
  'DUPLICATE_WIRE_ID',
]);

export interface ValidationIssue {
  severity: IssueSeverity;
  code: ValidationCode;
  /** JSON Pointer to the related part of the document. */
  path: string;
  params: Record<string, string | number>;
}

export interface ProjectValidationReport {
  schemaValid: boolean;
  schemaIssues: SchemaIssue[];
  integrityIssues: ValidationIssue[];
  /** True when the document may be opened in the editor. */
  loadable: boolean;
  errorCount: number;
  warningCount: number;
}

const MAX_INTEGRITY_ISSUES = 500;

/** Finds own `__proto__` keys anywhere in a JSON-like value. */
export function findForbiddenKeys(value: unknown, limit = 10): string[] {
  const found: string[] = [];
  const visit = (node: unknown, path: string, depth: number): void => {
    if (found.length >= limit || depth > 96 || typeof node !== 'object' || node === null) return;
    if (Array.isArray(node)) {
      for (let index = 0; index < node.length; index += 1) visit(node[index], `${path}/${index}`, depth + 1);
      return;
    }
    for (const key of Object.getOwnPropertyNames(node)) {
      if (key === '__proto__') found.push(`${path}/${key}`);
      else visit((node as Record<string, unknown>)[key], `${path}/${key}`, depth + 1);
    }
  };
  visit(value, '', 0);
  return found;
}

/** Checks identifiers, references and connectivity invariants of a schema-valid project. */
export function validateProjectIntegrity(project: Project, libraryResolver?: DefinitionResolver): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const report = (severity: IssueSeverity, code: ValidationCode, path: string, params: Record<string, string | number> = {}): void => {
    if (issues.length < MAX_INTEGRITY_ISSUES) issues.push({ severity, code, path, params });
  };
  const resolver = chainResolvers(embeddedDefinitionResolver(project), libraryResolver);

  for (const path of findForbiddenKeys(project)) report('error', 'FORBIDDEN_KEY', path);

  /* Embedded definitions */
  const definitionIds = new Set<Id>();
  (project.definitions ?? []).forEach((definition: ComponentDefinition, index) => {
    const base = `/definitions/${index}`;
    if (definitionIds.has(definition.id)) report('error', 'DUPLICATE_DEFINITION_ID', base, { id: definition.id });
    definitionIds.add(definition.id);
    const pinIds = new Set<Id>();
    for (const pin of definition.pins) {
      if (pinIds.has(pin.id)) report('error', 'DEFINITION_DUPLICATE_PIN', base, { definition: definition.id, pin: pin.id });
      pinIds.add(pin.id);
    }
    for (const group of definition.internalConnections ?? []) {
      for (const pinId of group) {
        if (!pinIds.has(pinId)) report('error', 'DEFINITION_UNKNOWN_PIN', base, { definition: definition.id, pin: pinId });
      }
    }
  });

  /* Components */
  const componentIds = new Set<Id>();
  const references = new Set<string>();
  const definitionByComponent = new Map<Id, ComponentDefinition | undefined>();
  const referenceByComponent = new Map<Id, string>();
  project.components.forEach((component, index) => {
    const base = `/components/${index}`;
    if (componentIds.has(component.id)) report('error', 'DUPLICATE_COMPONENT_ID', base, { id: component.id });
    componentIds.add(component.id);
    referenceByComponent.set(component.id, component.reference);
    if (references.has(component.reference)) report('warning', 'DUPLICATE_REFERENCE', base, { reference: component.reference });
    references.add(component.reference);
    const definition = resolver(component.definitionId);
    definitionByComponent.set(component.id, definition);
    if (!definition) {
      report('warning', 'DEFINITION_UNRESOLVED', base, { reference: component.reference, definition: component.definitionId });
      return;
    }
    for (const [parameterId, value] of Object.entries(component.parameters)) {
      const parameter = definition.parameters.find((candidate) => candidate.id === parameterId);
      if (!parameter) {
        report('warning', 'PARAMETER_UNKNOWN', `${base}/parameters/${parameterId}`, { reference: component.reference, parameter: parameterId });
        continue;
      }
      const numeric = parameter.kind === 'number' || parameter.kind === 'integer';
      const typeMismatch =
        (numeric && typeof value !== 'number') ||
        (parameter.kind === 'integer' && typeof value === 'number' && !Number.isInteger(value)) ||
        (parameter.kind === 'boolean' && typeof value !== 'boolean') ||
        ((parameter.kind === 'string' || parameter.kind === 'enum') && typeof value !== 'string') ||
        (parameter.kind === 'enum' && !(parameter.options ?? []).some((option) => option.value === value));
      const outOfRange =
        typeof value === 'number' &&
        ((parameter.min !== undefined && value < parameter.min) || (parameter.max !== undefined && value > parameter.max));
      if (typeMismatch || outOfRange) {
        report('warning', 'PARAMETER_INVALID', `${base}/parameters/${parameterId}`, { reference: component.reference, parameter: parameterId });
      }
    }
  });

  const pinExists = (componentId: Id, pinId: Id): boolean | undefined => {
    const definition = definitionByComponent.get(componentId);
    return definition ? definition.pins.some((pin) => pin.id === pinId) : undefined;
  };
  const describePin = (componentId: Id, pinId: Id): string => `${referenceByComponent.get(componentId) ?? componentId}.${pinId}`;

  /* Nets */
  const netIds = new Set<Id>();
  const netNames = new Set<string>();
  const netIdByPin = new Map<string, Id>();
  project.nets.forEach((net, index) => {
    const base = `/nets/${index}`;
    if (netIds.has(net.id)) report('error', 'DUPLICATE_NET_ID', base, { id: net.id });
    netIds.add(net.id);
    if (netNames.has(net.name)) report('warning', 'DUPLICATE_NET_NAME', base, { net: net.name });
    netNames.add(net.name);
    const own = new Set<string>();
    net.pins.forEach((pin, pinIndex) => {
      const path = `${base}/pins/${pinIndex}`;
      const key = pinKey(pin);
      if (!componentIds.has(pin.componentId)) {
        report('error', 'NET_UNKNOWN_COMPONENT', path, { net: net.name, component: pin.componentId });
        return;
      }
      if (pinExists(pin.componentId, pin.pinId) === false) {
        report('error', 'NET_UNKNOWN_PIN', path, { net: net.name, pin: describePin(pin.componentId, pin.pinId) });
      }
      if (own.has(key)) {
        report('warning', 'NET_DUPLICATE_PIN', path, { net: net.name, pin: describePin(pin.componentId, pin.pinId) });
        return;
      }
      own.add(key);
      const other = netIdByPin.get(key);
      if (other !== undefined && other !== net.id) {
        report('error', 'PIN_IN_MULTIPLE_NETS', path, { pin: describePin(pin.componentId, pin.pinId) });
      } else {
        netIdByPin.set(key, net.id);
      }
    });
  });

  /* Wires */
  const wireIds = new Set<Id>();
  project.wires.forEach((wire, index) => {
    const base = `/wires/${index}`;
    if (wireIds.has(wire.id)) report('error', 'DUPLICATE_WIRE_ID', base, { id: wire.id });
    wireIds.add(wire.id);
    if (!netIds.has(wire.netId)) report('error', 'WIRE_UNKNOWN_NET', base, { wire: wire.id, net: wire.netId });
    if (pinKey(wire.from) === pinKey(wire.to)) report('warning', 'WIRE_SELF_LOOP', base, { wire: wire.id });
    for (const end of ['from', 'to'] as const) {
      const pin = wire[end];
      if (!componentIds.has(pin.componentId)) {
        report('error', 'WIRE_UNKNOWN_COMPONENT', `${base}/${end}`, { wire: wire.id, component: pin.componentId });
        continue;
      }
      if (pinExists(pin.componentId, pin.pinId) === false) {
        report('error', 'WIRE_UNKNOWN_PIN', `${base}/${end}`, { wire: wire.id, pin: describePin(pin.componentId, pin.pinId) });
      }
      if (netIds.has(wire.netId) && netIdByPin.get(pinKey(pin)) !== wire.netId) {
        report('error', 'WIRE_ENDPOINT_NOT_IN_NET', `${base}/${end}`, { wire: wire.id, pin: describePin(pin.componentId, pin.pinId) });
      }
    }
  });

  /* Net realization and internal connections (only meaningful without identity errors) */
  if (!issues.some((issue) => BLOCKING_CODES.has(issue.code))) {
    project.nets.forEach((net, index) => {
      if (net.pins.length < 2) return;
      const groups = partitionNet(project, net, resolver);
      if (groups.length > 1) report('warning', 'NET_NOT_FULLY_WIRED', `/nets/${index}`, { net: net.name, groups: groups.length });
    });
    project.components.forEach((component, index) => {
      const definition = definitionByComponent.get(component.id);
      for (const group of definition?.internalConnections ?? []) {
        const nets = new Set<Id>();
        for (const pinId of group) {
          const netId = netIdByPin.get(`${component.id}#${pinId}`);
          if (netId !== undefined) nets.add(netId);
        }
        if (nets.size > 1) {
          report('error', 'INTERNAL_CONNECTION_CONFLICT', `/components/${index}`, { reference: component.reference, pins: group.join(', ') });
        }
      }
    });
  }

  /* Schematic references */
  project.schematic.sheets.forEach((sheet, sheetIndex) => {
    const base = `/schematic/sheets/${sheetIndex}`;
    sheet.symbols.forEach((symbol, index) => {
      if (!componentIds.has(symbol.componentId)) {
        report('error', 'SCHEMATIC_UNKNOWN_COMPONENT', `${base}/symbols/${index}`, { component: symbol.componentId });
      }
    });
    sheet.wires.forEach((wire, index) => {
      if (!netIds.has(wire.netId)) report('error', 'SCHEMATIC_UNKNOWN_NET', `${base}/wires/${index}`, { net: wire.netId });
    });
    sheet.labels.forEach((label, index) => {
      if (!netIds.has(label.netId)) report('error', 'SCHEMATIC_UNKNOWN_NET', `${base}/labels/${index}`, { net: label.netId });
    });
  });

  /* PCB references */
  const layerIds = new Set(project.pcb.layers.map((layer) => layer.id));
  project.pcb.footprints.forEach((footprint, index) => {
    if (!componentIds.has(footprint.componentId)) {
      report('error', 'PCB_UNKNOWN_COMPONENT', `/pcb/footprints/${index}`, { component: footprint.componentId });
    }
  });
  const checkNetAndLayer = (collection: string, items: { netId: Id; layerId?: Id }[]): void => {
    items.forEach((item, index) => {
      const path = `/pcb/${collection}/${index}`;
      if (!netIds.has(item.netId)) report('error', 'PCB_UNKNOWN_NET', path, { net: item.netId });
      if (item.layerId !== undefined && !layerIds.has(item.layerId)) report('error', 'PCB_UNKNOWN_LAYER', path, { layer: item.layerId });
    });
  };
  checkNetAndLayer('traces', project.pcb.traces);
  checkNetAndLayer('vias', project.pcb.vias);
  checkNetAndLayer('zones', project.pcb.zones ?? []);

  return issues;
}

/** Full validation of an untrusted value that claims to be a project document. */
export function validateProjectDocument(value: unknown, libraryResolver?: DefinitionResolver): ProjectValidationReport {
  const schemaResult = validateAgainstSchema(schemaFor('Project'), value);
  if (!schemaResult.valid) {
    return {
      schemaValid: false,
      schemaIssues: schemaResult.issues,
      integrityIssues: [],
      loadable: false,
      errorCount: schemaResult.issues.length,
      warningCount: 0,
    };
  }
  const integrityIssues = validateProjectIntegrity(value as Project, libraryResolver);
  return {
    schemaValid: true,
    schemaIssues: [],
    integrityIssues,
    loadable: !integrityIssues.some((issue) => BLOCKING_CODES.has(issue.code)),
    errorCount: integrityIssues.filter((issue) => issue.severity === 'error').length,
    warningCount: integrityIssues.filter((issue) => issue.severity === 'warning').length,
  };
}

export function isBlockingIssue(issue: ValidationIssue): boolean {
  return BLOCKING_CODES.has(issue.code);
}

/** Technical one-line description used in logs and error detail lists. */
export function formatIntegrityIssue(issue: ValidationIssue): string {
  const params = Object.entries(issue.params)
    .map(([key, value]) => `${key}=${value}`)
    .join(', ');
  return `${issue.path}: ${issue.code}${params ? ` (${params})` : ''}`;
}
