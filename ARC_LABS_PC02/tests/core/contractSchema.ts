import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv/dist/2020.js';
import { expect } from 'vitest';

/**
 * The JSON Schema of the shared contract 1.0.0, as published by @notreda/core
 * (`contracts/schemas/notreda-contract.bundle.schema.json`). A copy is kept in
 * `contracts/core-1.0.0/` so that conformance can be checked without the core package.
 */

export const BUNDLE_PATH = fileURLToPath(
  new URL('../../contracts/core-1.0.0/notreda-contract.bundle.schema.json', import.meta.url),
);
const BUNDLE_ID = 'urn:notreda:contract:1.0.0:bundle';

const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addSchema(JSON.parse(readFileSync(BUNDLE_PATH, 'utf8')) as object);

const validators = new Map<string, ValidateFunction>();

/** Validator for one entity of the contract, e.g. "ComponentDefinition" or "Project". */
export function contractValidator(entity: string): ValidateFunction {
  let validate = validators.get(entity);
  if (!validate) {
    validate = ajv.compile({ $ref: `${BUNDLE_ID}#/$defs/${entity}` });
    validators.set(entity, validate);
  }
  return validate;
}

export function contractErrors(entity: string, value: unknown): string[] {
  const validate = contractValidator(entity);
  return validate(value) ? [] : (validate.errors ?? []).map((error) => `${error.instancePath} ${error.message ?? ''}`.trim());
}

/** Fails with the schema errors in the message when `value` is not a valid `entity`. */
export function expectContractValid(entity: string, value: unknown): void {
  expect(contractErrors(entity, value)).toEqual([]);
}
