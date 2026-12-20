/**
 * NOTREDA Labs shared data contract — JSON Schema (draft 2020-12).
 *
 * The schemas are authored here as typed constants so that the application,
 * the unit tests and the generated `contracts/schemas/*.schema.json` files all
 * use exactly the same definitions (`npm run contracts:generate`).
 */
import {
  COMPONENT_CATEGORY_IDS,
  NET_CLASSES,
  PCB_LAYER_TYPES,
  PIN_ELECTRICAL_TYPES,
  SHARED_ENTITY_NAMES,
  SIMULATION_ANALYSIS_TYPES,
  WIRE_KINDS,
} from './types.ts';
import { CONTRACT_VERSION, SCHEMA_VERSION } from './version.ts';

export type JsonType = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';

/** The subset of JSON Schema 2020-12 used by the NOTREDA contract. */
export interface JsonSchema {
  $schema?: string;
  $id?: string;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  title?: string;
  description?: string;
  type?: JsonType | readonly JsonType[];
  enum?: readonly (string | number | boolean | null)[];
  const?: string | number | boolean | null;
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: boolean | JsonSchema;
  propertyNames?: JsonSchema;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  oneOf?: readonly JsonSchema[];
  anyOf?: readonly JsonSchema[];
  allOf?: readonly JsonSchema[];
}

export const JSON_SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';
export const CONTRACT_SCHEMA_ID_PREFIX = `urn:notreda:contract:${CONTRACT_VERSION}`;

export const ID_PATTERN = '^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$';
/** Relative, portable path: forward slashes, no empty/"."/".." segments, no drive or URL scheme. */
export const ASSET_PATH_PATTERN = '^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$';
export const COLOR_PATTERN = '^#[0-9A-Fa-f]{6}$';
export const SEMVER_PATTERN = '^[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?(\\+[0-9A-Za-z.-]+)?$';
export const DATETIME_PATTERN =
  '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})$';
export const EXTENSION_KEY_PATTERN = '^[@A-Za-z0-9_][A-Za-z0-9_./@-]{0,127}$';
export const LANGUAGE_PATTERN = '^[a-z]{2}(-[A-Z]{2})?$';

/** Sanity bound for coordinates (millimeters) and angles (degrees). */
const COORDINATE_LIMIT = 1_000_000;

const ref = (name: string): JsonSchema => ({ $ref: `#/$defs/${name}` });
const text = (maxLength: number, minLength = 0): JsonSchema => ({ type: 'string', minLength, maxLength });
const coordinate = (): JsonSchema => ({ type: 'number', minimum: -COORDINATE_LIMIT, maximum: COORDINATE_LIMIT });
const positive = (maximum = COORDINATE_LIMIT): JsonSchema => ({ type: 'number', exclusiveMinimum: 0, maximum });
const nonNegative = (maximum = COORDINATE_LIMIT): JsonSchema => ({ type: 'number', minimum: 0, maximum });
const list = (items: JsonSchema, maxItems: number, minItems = 0): JsonSchema => ({
  type: 'array',
  items,
  minItems,
  maxItems,
});
const object = (
  properties: Record<string, JsonSchema>,
  required: readonly string[],
  description?: string,
): JsonSchema => ({
  type: 'object',
  ...(description ? { description } : {}),
  properties,
  required,
  additionalProperties: false,
});
const schemaVersion = (): JsonSchema => ({ const: SCHEMA_VERSION });
const dateTime = (): JsonSchema => ({ type: 'string', pattern: DATETIME_PATTERN });
const assetPath = (): JsonSchema => ({ type: 'string', pattern: ASSET_PATH_PATTERN, maxLength: 260 });
const scalarValue = (): JsonSchema => ({ type: ['number', 'string', 'boolean'] });

/** Every definition of the contract, keyed by entity name. */
export const contractDefinitions: Record<string, JsonSchema> = {
  Id: { type: 'string', pattern: ID_PATTERN, description: 'Stable identifier.' },

  Vec2: object({ x: coordinate(), y: coordinate() }, ['x', 'y']),

  Vec3: object({ x: coordinate(), y: coordinate(), z: coordinate() }, ['x', 'y', 'z']),

  Transform3D: object(
    {
      position: ref('Vec3'),
      rotation: ref('Vec3'),
      scale: ref('Vec3'),
    },
    ['position', 'rotation'],
    'Position in millimeters, rotation in degrees (intrinsic Euler XYZ), optional unitless scale.',
  ),

  Extensions: {
    type: 'object',
    description: 'Module-owned JSON data keyed by owner namespace.',
    propertyNames: { type: 'string', pattern: EXTENSION_KEY_PATTERN },
  },

  LocalizedText: {
    type: 'object',
    properties: { tr: text(2000, 1), en: text(2000) },
    required: ['tr'],
    propertyNames: { type: 'string', pattern: LANGUAGE_PATTERN },
    additionalProperties: text(2000),
  },

  ParameterValue: scalarValue(),

  PinDefinition: object(
    {
      id: ref('Id'),
      name: text(64, 1),
      number: text(16),
      electricalType: { enum: PIN_ELECTRICAL_TYPES },
      position: ref('Vec3'),
      direction: ref('Vec3'),
      description: ref('LocalizedText'),
      limits: object({ maxVoltage: { type: 'number' }, maxCurrent: { type: 'number' } }, []),
    },
    ['id', 'name', 'electricalType', 'position'],
  ),

  ParameterDefinition: object(
    {
      id: ref('Id'),
      name: ref('LocalizedText'),
      kind: { enum: ['number', 'integer', 'boolean', 'string', 'enum'] },
      unit: text(16),
      default: ref('ParameterValue'),
      min: { type: 'number' },
      max: { type: 'number' },
      options: list(object({ value: text(64, 1), label: ref('LocalizedText') }, ['value', 'label']), 256),
      description: ref('LocalizedText'),
    },
    ['id', 'name', 'kind', 'default'],
  ),

  ComponentAssets: object(
    { model: assetPath(), thumbnail: assetPath(), symbol: assetPath(), footprint: assetPath() },
    [],
    'Relative, portable asset paths.',
  ),

  ComponentDefinition: object(
    {
      schemaVersion: schemaVersion(),
      id: ref('Id'),
      version: { type: 'string', pattern: SEMVER_PATTERN },
      name: ref('LocalizedText'),
      description: ref('LocalizedText'),
      category: { enum: COMPONENT_CATEGORY_IDS },
      tags: list(text(48, 1), 64),
      manufacturer: text(120),
      partNumber: text(120),
      referencePrefix: { type: 'string', pattern: '^[A-Z]{1,4}$' },
      pins: list(ref('PinDefinition'), 8192),
      internalConnections: list(list(ref('Id'), 8192, 2), 8192),
      parameters: list(ref('ParameterDefinition'), 256),
      dimensions: object({ width: nonNegative(), height: nonNegative(), depth: nonNegative() }, [
        'width',
        'height',
        'depth',
      ]),
      assets: ref('ComponentAssets'),
      simulation: object(
        {
          model: text(120, 1),
          parameterMap: { type: 'object', propertyNames: { type: 'string', pattern: ID_PATTERN }, additionalProperties: text(120) },
        },
        ['model'],
      ),
      extensions: ref('Extensions'),
    },
    ['schemaVersion', 'id', 'version', 'name', 'category', 'referencePrefix', 'pins', 'parameters', 'dimensions', 'assets'],
  ),

  ComponentInstance: object(
    {
      id: ref('Id'),
      definitionId: ref('Id'),
      definitionVersion: { type: 'string', pattern: SEMVER_PATTERN },
      reference: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_]{0,23}$' },
      label: text(200),
      transform: ref('Transform3D'),
      parameters: {
        type: 'object',
        propertyNames: { type: 'string', pattern: ID_PATTERN },
        additionalProperties: ref('ParameterValue'),
      },
      locked: { type: 'boolean' },
      extensions: ref('Extensions'),
    },
    ['id', 'definitionId', 'reference', 'transform', 'parameters'],
  ),

  PinReference: object({ componentId: ref('Id'), pinId: ref('Id') }, ['componentId', 'pinId']),

  Net: object(
    {
      id: ref('Id'),
      name: text(64, 1),
      class: { enum: NET_CLASSES },
      pins: list(ref('PinReference'), 100_000),
      extensions: ref('Extensions'),
    },
    ['id', 'name', 'class', 'pins'],
  ),

  Wire: object(
    {
      id: ref('Id'),
      netId: ref('Id'),
      kind: { enum: WIRE_KINDS },
      from: ref('PinReference'),
      to: ref('PinReference'),
      color: { type: 'string', pattern: COLOR_PATTERN },
      path: list(ref('Vec3'), 4096),
      extensions: ref('Extensions'),
    },
    ['id', 'netId', 'kind', 'from', 'to'],
  ),

  SchematicSymbol: object(
    {
      id: ref('Id'),
      componentId: ref('Id'),
      symbolId: text(120),
      position: ref('Vec2'),
      rotation: coordinate(),
      mirrored: { type: 'boolean' },
      extensions: ref('Extensions'),
    },
    ['id', 'componentId', 'position', 'rotation'],
  ),

  SchematicWire: object({ id: ref('Id'), netId: ref('Id'), points: list(ref('Vec2'), 4096, 2) }, ['id', 'netId', 'points']),

  SchematicLabel: object(
    { id: ref('Id'), netId: ref('Id'), position: ref('Vec2'), rotation: coordinate() },
    ['id', 'netId', 'position'],
  ),

  SchematicSheet: object(
    {
      id: ref('Id'),
      name: text(120, 1),
      size: object({ width: positive(), height: positive() }, ['width', 'height']),
      symbols: list(ref('SchematicSymbol'), 100_000),
      wires: list(ref('SchematicWire'), 400_000),
      labels: list(ref('SchematicLabel'), 100_000),
    },
    ['id', 'name', 'size', 'symbols', 'wires', 'labels'],
  ),

  SchematicDocument: object(
    { schemaVersion: schemaVersion(), sheets: list(ref('SchematicSheet'), 256), extensions: ref('Extensions') },
    ['schemaVersion', 'sheets'],
  ),

  PcbLayer: object(
    {
      id: ref('Id'),
      name: text(64, 1),
      type: { enum: PCB_LAYER_TYPES },
      side: { enum: ['top', 'bottom', 'inner'] },
    },
    ['id', 'name', 'type'],
  ),

  PcbFootprint: object(
    {
      id: ref('Id'),
      componentId: ref('Id'),
      footprintId: text(120),
      position: ref('Vec2'),
      rotation: coordinate(),
      side: { enum: ['top', 'bottom'] },
      locked: { type: 'boolean' },
      extensions: ref('Extensions'),
    },
    ['id', 'componentId', 'position', 'rotation', 'side'],
  ),

  PcbTrace: object(
    { id: ref('Id'), netId: ref('Id'), layerId: ref('Id'), width: positive(1000), points: list(ref('Vec2'), 4096, 2) },
    ['id', 'netId', 'layerId', 'width', 'points'],
  ),

  PcbVia: object(
    { id: ref('Id'), netId: ref('Id'), position: ref('Vec2'), diameter: positive(1000), drill: positive(1000) },
    ['id', 'netId', 'position', 'diameter', 'drill'],
  ),

  PcbZone: object(
    { id: ref('Id'), netId: ref('Id'), layerId: ref('Id'), outline: list(ref('Vec2'), 4096, 3) },
    ['id', 'netId', 'layerId', 'outline'],
  ),

  PcbDesignRules: object(
    {
      minTraceWidth: positive(1000),
      minClearance: positive(1000),
      minViaDiameter: positive(1000),
      minViaDrill: positive(1000),
    },
    ['minTraceWidth', 'minClearance', 'minViaDiameter', 'minViaDrill'],
    'All values in millimeters.',
  ),

  PcbDocument: object(
    {
      schemaVersion: schemaVersion(),
      board: object(
        {
          outline: list(ref('Vec2'), 4096),
          thickness: positive(100),
          copperLayers: { type: 'integer', minimum: 1, maximum: 64 },
        },
        ['outline', 'thickness', 'copperLayers'],
      ),
      layers: list(ref('PcbLayer'), 256),
      footprints: list(ref('PcbFootprint'), 100_000),
      traces: list(ref('PcbTrace'), 400_000),
      vias: list(ref('PcbVia'), 400_000),
      zones: list(ref('PcbZone'), 10_000),
      designRules: ref('PcbDesignRules'),
      extensions: ref('Extensions'),
    },
    ['schemaVersion', 'board', 'layers', 'footprints', 'traces', 'vias', 'designRules'],
  ),

  SimulationAnalysis: {
    oneOf: [
      object({ type: { const: 'dc-operating-point' } }, ['type']),
      object(
        { type: { const: 'transient' }, stopTime: positive(1e9), timeStep: positive(1e9), startTime: nonNegative(1e9) },
        ['type', 'stopTime', 'timeStep'],
      ),
      object(
        {
          type: { const: 'dc-sweep' },
          sourceComponentId: ref('Id'),
          parameterId: ref('Id'),
          start: { type: 'number' },
          stop: { type: 'number' },
          step: { type: 'number' },
        },
        ['type', 'sourceComponentId', 'parameterId', 'start', 'stop', 'step'],
      ),
      object(
        {
          type: { const: 'ac-sweep' },
          startFrequency: positive(1e15),
          stopFrequency: positive(1e15),
          pointsPerDecade: { type: 'integer', minimum: 1, maximum: 10_000 },
        },
        ['type', 'startFrequency', 'stopFrequency', 'pointsPerDecade'],
      ),
      object(
        { type: { const: 'interactive' }, timeStep: positive(1e9), realTimeFactor: positive(1e6) },
        ['type', 'timeStep'],
      ),
    ],
  },

  SimulationProbe: {
    oneOf: [
      object(
        { id: ref('Id'), kind: { const: 'voltage' }, netId: ref('Id'), referenceNetId: ref('Id') },
        ['id', 'kind', 'netId'],
      ),
      object({ id: ref('Id'), kind: { const: 'current' }, pin: ref('PinReference') }, ['id', 'kind', 'pin']),
    ],
  },

  SimulationFirmware: object(
    { componentId: ref('Id'), path: assetPath(), format: { enum: ['hex', 'elf', 'bin'] } },
    ['componentId', 'path', 'format'],
  ),

  SimulationRequest: object(
    {
      schemaVersion: schemaVersion(),
      id: ref('Id'),
      projectId: ref('Id'),
      createdAt: dateTime(),
      analysis: ref('SimulationAnalysis'),
      circuit: object(
        {
          components: list(ref('ComponentInstance'), 100_000),
          nets: list(ref('Net'), 200_000),
          definitions: list(ref('ComponentDefinition'), 10_000),
        },
        ['components', 'nets', 'definitions'],
      ),
      groundNetId: ref('Id'),
      probes: list(ref('SimulationProbe'), 10_000),
      firmware: list(ref('SimulationFirmware'), 256),
      options: object(
        {
          temperature: nonNegative(10_000),
          maxIterations: { type: 'integer', minimum: 1, maximum: 100_000_000 },
          relativeTolerance: positive(1),
          absoluteTolerance: positive(1),
        },
        [],
      ),
    },
    ['schemaVersion', 'id', 'projectId', 'createdAt', 'analysis', 'circuit'],
  ),

  SimulationDiagnostic: object(
    {
      severity: { enum: ['info', 'warning', 'error'] },
      code: text(120, 1),
      message: text(4000),
      componentId: ref('Id'),
      netId: ref('Id'),
      pin: ref('PinReference'),
    },
    ['severity', 'code', 'message'],
  ),

  SimulationResult: object(
    {
      schemaVersion: schemaVersion(),
      requestId: ref('Id'),
      status: { enum: ['completed', 'failed', 'cancelled'] },
      analysisType: { enum: SIMULATION_ANALYSIS_TYPES },
      startedAt: dateTime(),
      finishedAt: dateTime(),
      sweep: object(
        {
          quantity: { enum: ['time', 'frequency', 'parameter'] },
          unit: text(16),
          values: list({ type: 'number' }, 10_000_000),
        },
        ['quantity', 'unit', 'values'],
      ),
      netVoltages: list(
        object({ netId: ref('Id'), values: list({ type: 'number' }, 10_000_000) }, ['netId', 'values']),
        200_000,
      ),
      pinCurrents: list(
        object({ pin: ref('PinReference'), values: list({ type: 'number' }, 10_000_000) }, ['pin', 'values']),
        400_000,
      ),
      componentStates: list(
        object(
          {
            componentId: ref('Id'),
            quantities: {
              type: 'object',
              propertyNames: { type: 'string', pattern: ID_PATTERN },
              additionalProperties: scalarValue(),
            },
          },
          ['componentId', 'quantities'],
        ),
        100_000,
      ),
      diagnostics: list(ref('SimulationDiagnostic'), 10_000),
      statistics: object(
        {
          solveTimeMs: nonNegative(1e12),
          iterations: { type: 'integer', minimum: 0 },
          steps: { type: 'integer', minimum: 0 },
        },
        [],
      ),
    },
    ['schemaVersion', 'requestId', 'status', 'analysisType', 'startedAt', 'finishedAt', 'netVoltages', 'pinCurrents', 'diagnostics'],
  ),

  ProjectSettings: object(
    {
      units: object({ length: { const: 'mm' }, angle: { const: 'deg' } }, ['length', 'angle']),
      grid: object({ size: positive(1000), visible: { type: 'boolean' }, snap: { type: 'boolean' } }, [
        'size',
        'visible',
        'snap',
      ]),
      simulation: object(
        { analysis: { enum: SIMULATION_ANALYSIS_TYPES }, temperature: nonNegative(10_000) },
        ['analysis', 'temperature'],
      ),
      extensions: ref('Extensions'),
    },
    ['units', 'grid', 'simulation'],
  ),

  ProjectMetadata: object(
    {
      createdAt: dateTime(),
      modifiedAt: dateTime(),
      description: text(4000),
      generator: object({ name: text(120, 1), version: text(64, 1) }, ['name', 'version']),
    },
    ['createdAt', 'modifiedAt', 'generator'],
  ),

  Project: object(
    {
      schemaVersion: schemaVersion(),
      id: ref('Id'),
      name: text(200, 1),
      metadata: ref('ProjectMetadata'),
      settings: ref('ProjectSettings'),
      definitions: list(ref('ComponentDefinition'), 10_000),
      components: list(ref('ComponentInstance'), 100_000),
      nets: list(ref('Net'), 200_000),
      wires: list(ref('Wire'), 400_000),
      schematic: ref('SchematicDocument'),
      pcb: ref('PcbDocument'),
      extensions: ref('Extensions'),
    },
    ['schemaVersion', 'id', 'name', 'components', 'nets', 'wires', 'schematic', 'pcb', 'settings'],
    'NOTREDA Labs project document (*.arclabs).',
  ),
};

function collectReferencedDefinitions(schema: unknown, found: Set<string>): void {
  if (Array.isArray(schema)) {
    for (const entry of schema) collectReferencedDefinitions(entry, found);
    return;
  }
  if (typeof schema !== 'object' || schema === null) return;
  for (const [key, value] of Object.entries(schema)) {
    if (key === '$ref' && typeof value === 'string') {
      const name = value.replace('#/$defs/', '');
      if (!found.has(name)) {
        found.add(name);
        collectReferencedDefinitions(contractDefinitions[name], found);
      }
    } else {
      collectReferencedDefinitions(value, found);
    }
  }
}

const schemaCache = new Map<string, JsonSchema>();

/** Kebab-case file stem of an entity, e.g. `ComponentDefinition` -> `component-definition`. */
export function entityFileStem(entity: string): string {
  return entity.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/3-D/g, '3d').toLowerCase();
}

/**
 * Returns a self-contained schema for one contract entity. Only the
 * definitions reachable from the entity are embedded in `$defs`.
 */
export function schemaFor(entity: string): JsonSchema {
  const cached = schemaCache.get(entity);
  if (cached) return cached;
  if (!contractDefinitions[entity]) throw new Error(`Unknown contract entity: ${entity}`);
  const reachable = new Set<string>([entity]);
  collectReferencedDefinitions(contractDefinitions[entity], reachable);
  const $defs: Record<string, JsonSchema> = {};
  for (const name of Object.keys(contractDefinitions)) {
    if (reachable.has(name)) $defs[name] = contractDefinitions[name] as JsonSchema;
  }
  const schema: JsonSchema = {
    $schema: JSON_SCHEMA_DIALECT,
    $id: `${CONTRACT_SCHEMA_ID_PREFIX}:${entityFileStem(entity)}`,
    title: `NOTREDA ${entity}`,
    $ref: `#/$defs/${entity}`,
    $defs,
  };
  schemaCache.set(entity, schema);
  return schema;
}

/** One document containing every definition of the contract. */
export const contractBundleSchema: JsonSchema = {
  $schema: JSON_SCHEMA_DIALECT,
  $id: `${CONTRACT_SCHEMA_ID_PREFIX}:bundle`,
  title: 'NOTREDA Labs shared data contract',
  description: `Contract version ${CONTRACT_VERSION}. Lengths in millimeters, angles in degrees, electrical quantities in SI units.`,
  $defs: contractDefinitions,
};

/** The published per-entity schemas, keyed by entity name. */
export function publishedSchemas(): Record<string, JsonSchema> {
  const result: Record<string, JsonSchema> = {};
  for (const entity of SHARED_ENTITY_NAMES) result[entity] = schemaFor(entity);
  return result;
}
