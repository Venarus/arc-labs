import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

import { PROJECT_ROOT, readJson } from './helpers.js';

const ajv = new Ajv2020({ allErrors: true, strict: false });
ajv.addSchema(readJson<object>('contracts/connection-point.schema.json'));
const validateDefinition = ajv.compile(readJson<object>('contracts/component-definition.schema.json'));
const validateCatalog = ajv.compile(readJson<object>('contracts/component-catalog.schema.json'));

function describeErrors(errors: typeof validateDefinition.errors): string {
  return (errors ?? []).slice(0, 5).map((error) => `${error.instancePath} ${error.message}`).join('; ');
}

describe('JSON şemaları', () => {
  it('katalog şemaya uyar', () => {
    const valid = validateCatalog(readJson('COMPONENT_CATALOG.json'));
    expect(describeErrors(validateCatalog.errors)).toBe('');
    expect(valid).toBe(true);
  });

  it('103 bileşen tanımının tamamı şemaya uyar', () => {
    const files = readdirSync(join(PROJECT_ROOT, 'assets', 'metadata')).filter((name) => name.endsWith('.json'));
    expect(files).toHaveLength(103);
    for (const file of files) {
      const valid = validateDefinition(readJson(`assets/metadata/${file}`));
      expect(`${file}: ${describeErrors(validateDefinition.errors)}`).toBe(`${file}: `);
      expect(valid).toBe(true);
    }
  });

  it('konnektör ucu parçaları da şemaya uyar', () => {
    for (const id of ['dupont-male-end', 'dupont-female-end']) {
      const valid = validateDefinition(readJson(`assets/connectors/${id}.json`));
      expect(`${id}: ${describeErrors(validateDefinition.errors)}`).toBe(`${id}: `);
      expect(valid).toBe(true);
    }
  });

  it('şema bozuk tanımları reddeder', () => {
    const definition = readJson<Record<string, unknown>>('assets/metadata/led-5mm.json');
    expect(validateDefinition({ ...definition, schemaVersion: '9.9.9' })).toBe(false);
    expect(validateDefinition({ ...definition, assets: { model: '../x.glb', thumbnail: null, metadata: 'a.json', blendSource: 'b.blend' } })).toBe(false);
    const withoutPins = { ...definition, pins: [] };
    expect(validateDefinition(withoutPins)).toBe(false);
  });
});
