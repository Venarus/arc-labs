/**
 * The educational circuit library as the application reads it (`resources/circuits`).
 *
 *   index.json           categories and, for every circuit, its texts, its materials and the
 *                        results that were checked when the library was built
 *   definitions.json     the component definitions the circuits use, once
 *   projects/<id>.json   the project of a circuit without its definitions
 *
 * The library is built by `npm run circuits` (education/): every circuit is put on a breadboard,
 * simulated and compared with a hand calculation before it is written. The files are read-only
 * resources of the application; they are validated like every other file all the same.
 */
import { ID_PATTERN, JSON_SCHEMA_DIALECT, type ComponentDefinition, type JsonSchema, type Project } from '@notreda/shared';

export const CIRCUIT_LIBRARY_FORMAT_VERSION = 1;
/** Upper bound of circuits an index may list. */
export const CIRCUIT_LIBRARY_MAX_CIRCUITS = 5000;

export interface CircuitCategory {
  id: string;
  name: string;
  description: string;
}

/** One value that was calculated by hand and confirmed by the simulation when the library was built. */
export interface CircuitResultEntry {
  label: string;
  /** State of the circuit the value applies to ("butona basılıyken"). */
  when?: string;
  expected: string;
  simulated: string;
  /** Where the expected value comes from. */
  formula: string;
  /** Tolerance the simulation had to meet ("±% 2"). */
  tolerance: string;
}

export type CircuitAnalysis = 'dc-operating-point' | 'transient' | 'ac-sweep' | 'dc-sweep' | 'interactive';

export interface CircuitEntry {
  id: string;
  /** Project file below the library folder ("projects/<id>.json"). */
  file: string;
  title: string;
  summary: string;
  category: string;
  /** 1: beginner, 2: intermediate, 3: advanced. */
  level: 1 | 2 | 3;
  topics: string[];
  explanation: string[];
  tryIt: string[];
  /** Analysis the circuit is opened with. */
  analysis: CircuitAnalysis;
  componentCount: number;
  materials: { reference: string; name: string; value?: string }[];
  results: CircuitResultEntry[];
}

export interface CircuitLibraryIndex {
  version: number;
  generator: { name: string; version: string };
  categories: CircuitCategory[];
  circuits: CircuitEntry[];
}

export interface CircuitDefinitionsDocument {
  version: number;
  definitions: Record<string, ComponentDefinition>;
}

const text = (maxLength: number): JsonSchema => ({ type: 'string', minLength: 1, maxLength });
const CIRCUIT_ID = '^[a-z0-9]+(-[a-z0-9]+)*$';

export const circuitLibraryIndexSchema: JsonSchema = {
  $schema: JSON_SCHEMA_DIALECT,
  type: 'object',
  properties: {
    version: { const: CIRCUIT_LIBRARY_FORMAT_VERSION },
    generator: {
      type: 'object',
      properties: { name: text(80), version: text(40) },
      required: ['name', 'version'],
      additionalProperties: false,
    },
    categories: {
      type: 'array',
      maxItems: 100,
      items: {
        type: 'object',
        properties: { id: { type: 'string', pattern: CIRCUIT_ID, maxLength: 64 }, name: text(120), description: text(600) },
        required: ['id', 'name', 'description'],
        additionalProperties: false,
      },
    },
    circuits: {
      type: 'array',
      maxItems: CIRCUIT_LIBRARY_MAX_CIRCUITS,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: CIRCUIT_ID, maxLength: 80 },
          file: { type: 'string', pattern: '^projects/[a-z0-9]+(-[a-z0-9]+)*\\.json$', maxLength: 120 },
          title: text(160),
          summary: text(600),
          category: { type: 'string', pattern: CIRCUIT_ID, maxLength: 64 },
          level: { enum: [1, 2, 3] },
          topics: { type: 'array', maxItems: 24, items: text(80) },
          explanation: { type: 'array', maxItems: 12, items: text(2000) },
          tryIt: { type: 'array', maxItems: 12, items: text(600) },
          analysis: { enum: ['dc-operating-point', 'transient', 'ac-sweep', 'dc-sweep', 'interactive'] },
          componentCount: { type: 'integer', minimum: 1, maximum: 10_000 },
          materials: {
            type: 'array',
            maxItems: 400,
            items: {
              type: 'object',
              properties: { reference: { type: 'string', pattern: ID_PATTERN }, name: text(200), value: text(60) },
              required: ['reference', 'name'],
              additionalProperties: false,
            },
          },
          results: {
            type: 'array',
            maxItems: 64,
            items: {
              type: 'object',
              properties: { label: text(200), when: text(200), expected: text(80), simulated: text(80), formula: text(400), tolerance: text(60) },
              required: ['label', 'expected', 'simulated', 'formula', 'tolerance'],
              additionalProperties: false,
            },
          },
        },
        required: ['id', 'file', 'title', 'summary', 'category', 'level', 'topics', 'explanation', 'tryIt', 'analysis', 'componentCount', 'materials', 'results'],
        additionalProperties: false,
      },
    },
  },
  required: ['version', 'generator', 'categories', 'circuits'],
  additionalProperties: false,
};

/**
 * Puts the definitions back into the project of a circuit: the document the application opens.
 * A circuit that names a definition the library does not carry is refused.
 */
export function inflateCircuitProject(project: Project, definitions: Readonly<Record<string, ComponentDefinition>>): Project {
  const used: ComponentDefinition[] = [];
  const seen = new Set<string>();
  for (const component of project.components) {
    if (seen.has(component.definitionId)) continue;
    seen.add(component.definitionId);
    const definition = Object.prototype.hasOwnProperty.call(definitions, component.definitionId) ? definitions[component.definitionId] : undefined;
    if (!definition) throw new Error(`The circuit library has no definition "${component.definitionId}"`);
    used.push(definition);
  }
  const { schemaVersion, id, name, metadata, settings, definitions: _own, ...rest } = project;
  return { schemaVersion, id, name, ...(metadata ? { metadata } : {}), settings, definitions: used, ...rest };
}
