import Ajv2020 from 'ajv/dist/2020';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { validateAgainstSchema } from '../../src/core/validation/jsonSchemaValidator';
import { validateProjectDocument } from '../../src/core/validation/projectValidator';
import { createEmptyProject } from '../../src/core/project/factory';
import { contractBundleSchema, entityFileStem, publishedSchemas, schemaFor, type JsonSchema } from '@notreda/shared';
import { SHARED_ENTITY_NAMES } from '@notreda/shared';
import { CONTRACT_VERSION, SCHEMA_VERSION } from '@notreda/shared';
import { projectRoot, readJson, resolveFixture } from './helpers';

const createAjv = (): Ajv2020 => new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: false });

const EXAMPLES: [entity: string, file: string][] = [
  ['Project', 'contracts/examples/project.example.json'],
  ['ComponentDefinition', 'contracts/examples/component-definition.example.json'],
  ['SimulationRequest', 'contracts/examples/simulation-request.example.json'],
  ['SimulationResult', 'contracts/examples/simulation-result.example.json'],
  ['Project', 'fixtures/samples/led-resistor.arclabs'],
  ['Project', 'fixtures/samples/rc-lowpass.arclabs'],
];

/** The example projects that ship with the application (built by the application itself). */
const SHIPPED_EXAMPLES = readJson<{ samples: { id: string; file: string; componentCount: number }[] }>('examples/index.json').samples;

/** Totals of the differential test, written to tests/results for the test report. */
const mutationStatistics: { file: string; mutants: number; rejectedByBoth: number; disagreements: number }[] = [];

type PathSegment = string | number;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function editAt(root: unknown, segments: PathSegment[], edit: (parent: Record<PathSegment, unknown>, key: PathSegment) => void): unknown {
  const clone = structuredClone(root);
  if (segments.length === 0) return clone;
  let parent = clone as Record<PathSegment, unknown>;
  for (const segment of segments.slice(0, -1)) parent = parent[segment] as Record<PathSegment, unknown>;
  edit(parent, segments[segments.length - 1] as PathSegment);
  return clone;
}

function wrongValues(node: unknown): unknown[] {
  if (typeof node === 'string') return [42, '', 'x'.repeat(5000), '../../etc/passwd', 'C:\\Windows\\system32', null];
  if (typeof node === 'number') return ['1', -1e9, 1e12, 0.5, 0, null];
  if (typeof node === 'boolean') return ['true', 0];
  if (Array.isArray(node)) return [{}, 'x', [1, 'two', null]];
  if (isObject(node)) return [[], 'x', null, {}];
  return [];
}

/** Systematically damages a valid document: every node gets wrong values, every key is deleted once, every object gets an unknown key. */
function* mutants(root: unknown): Generator<{ description: string; value: unknown }> {
  function* visit(node: unknown, segments: PathSegment[]): Generator<{ description: string; value: unknown }> {
    const pointer = `/${segments.join('/')}`;
    if (segments.length > 0) {
      for (const replacement of wrongValues(node)) {
        yield {
          description: `${pointer} := ${JSON.stringify(replacement)?.slice(0, 40)}`,
          value: editAt(root, segments, (parent, key) => {
            parent[key] = replacement;
          }),
        };
      }
    }
    if (Array.isArray(node)) {
      for (let index = 0; index < node.length; index += 1) yield* visit(node[index], [...segments, index]);
    } else if (isObject(node)) {
      for (const key of Object.keys(node)) {
        yield {
          description: `delete ${pointer}/${key}`,
          value: editAt(root, [...segments, key], (parent, last) => {
            delete parent[last];
          }),
        };
        yield* visit(node[key], [...segments, key]);
      }
      yield {
        description: `unknown key at ${pointer}`,
        value: editAt(root, [...segments, 'unexpectedProperty'], (parent, last) => {
          parent[last] = 1;
        }),
      };
    }
  }
  yield* visit(root, []);
}

describe('shared contract schemas', () => {
  afterAll(() => {
    const directory = path.join(projectRoot, 'tests', 'results');
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, 'contract-mutation-statistics.json'), `${JSON.stringify(mutationStatistics, null, 2)}\n`);
  });

  it('publishes one schema for each of the twelve shared entities', () => {
    expect(Object.keys(publishedSchemas())).toEqual([...SHARED_ENTITY_NAMES]);
    expect(SHARED_ENTITY_NAMES).toHaveLength(12);
    expect(CONTRACT_VERSION).toBe('1.0.0');
    expect(SCHEMA_VERSION).toBe('1.0.0');
  });

  it('compiles every schema in Ajv strict mode (standards-compliant draft 2020-12)', () => {
    const ajv = createAjv();
    for (const entity of SHARED_ENTITY_NAMES) expect(() => ajv.compile(schemaFor(entity))).not.toThrow();
    expect(() => createAjv().compile(contractBundleSchema)).not.toThrow();
  });

  it.each(EXAMPLES)('accepts the %s example %s with both validators', (entity, file) => {
    const document = readJson(file);
    const schema = schemaFor(entity);
    const own = validateAgainstSchema(schema, document);
    expect(own.issues).toEqual([]);
    expect(own.valid).toBe(true);
    expect(createAjv().validate(schema, document)).toBe(true);
  });

  it.each(SHIPPED_EXAMPLES)('accepts the shipped example project $file with both validators and without integrity issues', ({ file, componentCount }) => {
    const document = readJson<{ components: unknown[] }>(`examples/${file}`);
    const report = validateProjectDocument(document);
    expect(report.schemaIssues).toEqual([]);
    expect(report.integrityIssues).toEqual([]);
    expect(createAjv().validate(schemaFor('Project'), document)).toBe(true);
    expect(document.components).toHaveLength(componentCount);
  });

  it('accepts a freshly created empty project', () => {
    const project = JSON.parse(JSON.stringify(createEmptyProject({ name: 'Boş', appVersion: '0.1.0' })));
    const report = validateProjectDocument(project);
    expect(report.schemaIssues).toEqual([]);
    expect(report.integrityIssues).toEqual([]);
    expect(createAjv().validate(schemaFor('Project'), project)).toBe(true);
  });

  it.each(EXAMPLES)('agrees with Ajv on every systematic mutation of the %s example %s', (entity, file) => {
    const schema = schemaFor(entity);
    const validate = createAjv().compile(schema);
    const document = readJson(file);
    let total = 0;
    let rejected = 0;
    const disagreements: string[] = [];
    for (const mutant of mutants(document)) {
      total += 1;
      const own = validateAgainstSchema(schema, mutant.value).valid;
      const reference = validate(mutant.value) as boolean;
      if (!own) rejected += 1;
      if (own !== reference) disagreements.push(`${mutant.description}: own=${own} ajv=${reference}`);
    }
    mutationStatistics.push({ file, mutants: total, rejectedByBoth: rejected, disagreements: disagreements.length });
    expect(disagreements).toEqual([]);
    expect(total).toBeGreaterThan(50);
    expect(rejected).toBeGreaterThan(total / 2);
  });

  it('rejects unsafe asset paths at schema level', () => {
    const schema = schemaFor('ComponentDefinition');
    const definition = readJson<Record<string, unknown>>('contracts/examples/component-definition.example.json');
    const withModel = (model: string): unknown => ({ ...definition, assets: { model } });
    expect(validateAgainstSchema(schema, withModel('models/resistor/axial.glb')).valid).toBe(true);
    for (const unsafe of ['../secret.glb', '/abs/path.glb', 'C:/x.glb', 'a\\b.glb', 'https://example.com/a.glb', 'models/../../x.glb', './a.glb', 'a//b.glb', '']) {
      expect(validateAgainstSchema(schema, withModel(unsafe)).valid, unsafe).toBe(false);
    }
  });

  it('reports JSON pointers and keywords for violations', () => {
    const project = readJson<Record<string, unknown>>('contracts/examples/project.example.json');
    const broken = { ...project, name: '', components: [{ id: 'x' }] };
    const result = validateAgainstSchema(schemaFor('Project'), broken);
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.path === '/name' && issue.keyword === 'minLength')).toBe(true);
    expect(result.issues.some((issue) => issue.path === '/components/0' && issue.keyword === 'required')).toBe(true);
  });

  it('treats undefined properties as absent and rejects non-finite numbers', () => {
    const project = readJson<Record<string, unknown>>('contracts/examples/project.example.json');
    expect(validateAgainstSchema(schemaFor('Project'), { ...project, extensions: undefined }).valid).toBe(true);
    const schema: JsonSchema = { type: 'number' };
    expect(validateAgainstSchema(schema, Number.NaN).valid).toBe(false);
    expect(validateAgainstSchema(schema, Number.POSITIVE_INFINITY).valid).toBe(false);
  });

  it('keeps contracts/schemas/*.json in sync with the TypeScript source', () => {
    const directory = resolveFixture('contracts/schemas');
    expect(existsSync(directory), 'run "npm run contracts:generate -w @notreda/shared"').toBe(true);
    for (const [entity, schema] of Object.entries(publishedSchemas())) {
      const file = path.join(directory, `${entityFileStem(entity)}.schema.json`);
      expect(JSON.parse(readFileSync(file, 'utf8')), file).toEqual(JSON.parse(JSON.stringify(schema)));
    }
    const bundle = JSON.parse(readFileSync(path.join(directory, 'notreda-contract.bundle.schema.json'), 'utf8'));
    expect(bundle).toEqual(JSON.parse(JSON.stringify(contractBundleSchema)));
    expect(readdirSync(directory)).toHaveLength(SHARED_ENTITY_NAMES.length + 1);
  });
});
