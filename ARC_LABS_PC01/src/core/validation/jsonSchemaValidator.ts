/**
 * Minimal JSON Schema (draft 2020-12 subset) validator.
 *
 * Why a custom validator: it runs unchanged in the Electron main process, in
 * the sandboxed renderer and in web workers without `eval`/`new Function`, so
 * the renderer can keep a strict Content Security Policy. The unit tests
 * cross-check its verdicts against Ajv (a reference implementation) on every
 * fixture, and the schemas themselves are compiled by Ajv in strict mode.
 *
 * Supported keywords: $ref (local `#/$defs/...`), type, const, enum,
 * properties, required, additionalProperties, propertyNames, items, minItems,
 * maxItems, minLength, maxLength, pattern, minimum, maximum, exclusiveMinimum,
 * exclusiveMaximum, oneOf, anyOf, allOf. Annotations are ignored.
 */
import type { JsonSchema, JsonType } from '../../shared/contract/schemas';

export interface SchemaIssue {
  /** JSON Pointer to the offending value ("" is the document root). */
  path: string;
  keyword: string;
  message: string;
}

export interface SchemaValidationResult {
  valid: boolean;
  issues: SchemaIssue[];
  /** True when more issues exist than were collected. */
  truncated: boolean;
}

export interface SchemaValidationOptions {
  /** Maximum number of collected issues (default 100). */
  maxIssues?: number;
}

const MAX_DEPTH = 96;
const patternCache = new Map<string, RegExp>();

interface Context {
  root: JsonSchema;
  issues: SchemaIssue[];
  maxIssues: number;
  truncated: boolean;
}

function compilePattern(pattern: string): RegExp {
  let compiled = patternCache.get(pattern);
  if (!compiled) {
    compiled = new RegExp(pattern, 'u');
    patternCache.set(pattern, compiled);
  }
  return compiled;
}

function matchesType(type: JsonType, value: unknown): boolean {
  switch (type) {
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
  }
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/** Number of Unicode code points, as required by JSON Schema. */
function codePointLength(value: string): number {
  let count = 0;
  for (const _ of value) count += 1;
  return count;
}

function escapePointer(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

function resolveRef(root: JsonSchema, reference: string): JsonSchema | undefined {
  const prefix = '#/$defs/';
  if (!reference.startsWith(prefix)) return undefined;
  return root.$defs?.[reference.slice(prefix.length)];
}

function add(ctx: Context, path: string, keyword: string, message: string): void {
  if (ctx.issues.length >= ctx.maxIssues) {
    ctx.truncated = true;
    return;
  }
  ctx.issues.push({ path, keyword, message });
}

function check(schema: JsonSchema, value: unknown, path: string, depth: number, ctx: Context): boolean {
  if (depth > MAX_DEPTH) {
    add(ctx, path, 'depth', 'Maximum nesting depth exceeded');
    return false;
  }
  let valid = true;
  const failWith = (keyword: string, message: string): void => {
    valid = false;
    add(ctx, path, keyword, message);
  };

  if (schema.$ref !== undefined) {
    const target = resolveRef(ctx.root, schema.$ref);
    if (!target) failWith('$ref', `Unresolvable reference ${schema.$ref}`);
    else if (!check(target, value, path, depth + 1, ctx)) valid = false;
  }

  if (schema.type !== undefined) {
    const types: readonly JsonType[] = typeof schema.type === 'string' ? [schema.type] : schema.type;
    if (!types.some((type) => matchesType(type, value))) {
      failWith('type', `Expected ${types.join(' | ')}, found ${describe(value)}`);
      return false;
    }
  }

  if (schema.const !== undefined && value !== schema.const) {
    failWith('const', `Expected the constant ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum !== undefined && !schema.enum.includes(value as string | number | boolean | null)) {
    failWith('enum', `Expected one of: ${schema.enum.map((entry) => JSON.stringify(entry)).join(', ')}`);
  }

  if (typeof value === 'string') {
    if (schema.maxLength !== undefined && value.length > schema.maxLength && codePointLength(value) > schema.maxLength) {
      failWith('maxLength', `Must be at most ${schema.maxLength} characters long`);
    }
    if (schema.minLength !== undefined && codePointLength(value) < schema.minLength) {
      failWith('minLength', `Must be at least ${schema.minLength} characters long`);
    }
    if (schema.pattern !== undefined && !compilePattern(schema.pattern).test(value)) {
      failWith('pattern', `Does not match the required pattern ${schema.pattern}`);
    }
  } else if (typeof value === 'number') {
    if (schema.minimum !== undefined && !(value >= schema.minimum)) failWith('minimum', `Must be >= ${schema.minimum}`);
    if (schema.maximum !== undefined && !(value <= schema.maximum)) failWith('maximum', `Must be <= ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && !(value > schema.exclusiveMinimum)) {
      failWith('exclusiveMinimum', `Must be > ${schema.exclusiveMinimum}`);
    }
    if (schema.exclusiveMaximum !== undefined && !(value < schema.exclusiveMaximum)) {
      failWith('exclusiveMaximum', `Must be < ${schema.exclusiveMaximum}`);
    }
  } else if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      failWith('minItems', `Must contain at least ${schema.minItems} items`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      failWith('maxItems', `Must contain at most ${schema.maxItems} items`);
    }
    if (schema.items !== undefined) {
      for (let index = 0; index < value.length; index += 1) {
        if (!check(schema.items, value[index], `${path}/${index}`, depth + 1, ctx)) valid = false;
        if (ctx.truncated) break;
      }
    }
  } else if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    // Properties holding `undefined` are treated as absent, exactly like JSON.stringify does.
    const keys = Object.keys(record).filter((key) => record[key] !== undefined);
    if (schema.required !== undefined) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(record, key) || record[key] === undefined) {
          failWith('required', `Missing required property "${key}"`);
        }
      }
    }
    const properties = schema.properties;
    for (const key of keys) {
      const childPath = `${path}/${escapePointer(key)}`;
      if (schema.propertyNames !== undefined && !check(schema.propertyNames, key, childPath, depth + 1, ctx)) {
        valid = false;
      }
      const propertySchema =
        properties !== undefined && Object.prototype.hasOwnProperty.call(properties, key) ? properties[key] : undefined;
      if (propertySchema !== undefined) {
        if (!check(propertySchema, record[key], childPath, depth + 1, ctx)) valid = false;
      } else if (schema.additionalProperties === false) {
        valid = false;
        add(ctx, childPath, 'additionalProperties', `Unknown property "${key}"`);
      } else if (typeof schema.additionalProperties === 'object') {
        if (!check(schema.additionalProperties, record[key], childPath, depth + 1, ctx)) valid = false;
      }
      if (ctx.truncated) break;
    }
  }

  if (schema.allOf !== undefined) {
    for (const branch of schema.allOf) {
      if (!check(branch, value, path, depth + 1, ctx)) valid = false;
    }
  }

  if (schema.anyOf !== undefined || schema.oneOf !== undefined) {
    const branches = schema.oneOf ?? schema.anyOf ?? [];
    const keyword = schema.oneOf !== undefined ? 'oneOf' : 'anyOf';
    let matches = 0;
    let closest: SchemaIssue[] | undefined;
    for (const branch of branches) {
      const probe: Context = { root: ctx.root, issues: [], maxIssues: 8, truncated: false };
      if (check(branch, value, path, depth + 1, probe)) matches += 1;
      else if (!closest || probe.issues.length < closest.length) closest = probe.issues;
    }
    if (matches === 0) {
      failWith(keyword, 'Value matches none of the allowed variants');
      for (const issue of closest ?? []) add(ctx, issue.path, issue.keyword, issue.message);
    } else if (keyword === 'oneOf' && matches > 1) {
      failWith(keyword, 'Value matches more than one variant');
    }
  }

  return valid;
}

/** Validates `value` against `schema`. `$ref`s are resolved against `schema.$defs`. */
export function validateAgainstSchema(
  schema: JsonSchema,
  value: unknown,
  options: SchemaValidationOptions = {},
): SchemaValidationResult {
  const ctx: Context = { root: schema, issues: [], maxIssues: options.maxIssues ?? 100, truncated: false };
  const valid = check(schema, value, '', 0, ctx);
  return { valid, issues: ctx.issues, truncated: ctx.truncated };
}

export function formatSchemaIssue(issue: SchemaIssue): string {
  return `${issue.path === '' ? '/' : issue.path}: ${issue.message}`;
}
