import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../../src/components/ComponentRegistry';
import { isComponentDefinition, validateComponentDefinition } from '../../src/components/definitionValidation';
import { loadComponentLibrary } from '../../src/components/libraryLoader';
import type { ComponentDefinition } from '../../src/shared/contract';
import { EngineError } from '../../src/shared/errors';
import type { EngineErrorCode } from '../../src/shared/errors';
import { ASSETS_ROOT, DEF, modelOf, testDefinitions } from '../helpers/workspace';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const definitions = testDefinitions();

function byId(id: string): ComponentDefinition {
  const definition = definitions.find((entry) => entry.id === id);
  if (!definition) {
    throw new Error(`Unknown definition ${id}`);
  }
  return JSON.parse(JSON.stringify(definition)) as ComponentDefinition;
}

function errorCodes(definition: unknown): EngineErrorCode[] {
  return validateComponentDefinition(definition)
    .filter((entry) => entry.severity === 'error')
    .map((entry) => entry.code);
}

describe('component definition validation', () => {
  it('accepts all temporary test definitions', () => {
    expect(definitions).toHaveLength(9);
    for (const definition of definitions) {
      expect(validateComponentDefinition(definition), definition.id).toEqual([]);
      expect(definition.temporaryTestAsset).toBe(true);
      expect(isComponentDefinition(definition)).toBe(true);
    }
  });

  it('rejects malformed definitions with a location', () => {
    expect(errorCodes(null)).toEqual(['DEFINITION_INVALID']);
    const noPins = byId(DEF.resistor) as unknown as Record<string, unknown>;
    delete noPins.pins;
    expect(validateComponentDefinition(noPins).map((entry) => entry.path)).toContain('/pins');

    const badDimensions = byId(DEF.resistor);
    badDimensions.dimensions = { x: 0, y: 1, z: 1 };
    expect(validateComponentDefinition(badDimensions)[0]).toMatchObject({ code: 'DEFINITION_INVALID', path: '/dimensions' });

    const emptyBounds = byId(DEF.resistor);
    emptyBounds.bounds = { min: { x: 1, y: 0, z: 0 }, max: { x: 0, y: 1, z: 1 } };
    expect(validateComponentDefinition(emptyBounds)[0]?.path).toBe('/bounds');
  });

  it('requires stable, unique pin identifiers with explicit metadata', () => {
    const duplicate = byId(DEF.resistor);
    (duplicate.pins[1] as ComponentDefinition['pins'][number]).id = '1';
    expect(errorCodes(duplicate)).toContain('ID_DUPLICATE');

    const badContact = byId(DEF.resistor);
    (badContact.pins[0] as unknown as Record<string, unknown>).contact = 'magnet';
    expect(errorCodes(badContact)).toContain('DEFINITION_INVALID');

    const noPosition = byId(DEF.resistor);
    delete (noPosition.pins[0] as unknown as Record<string, unknown>).position;
    expect(validateComponentDefinition(noPosition)[0]?.params.reason).toBe('pin-position:1');

    const zeroDirection = byId(DEF.resistor);
    (zeroDirection.pins[0] as ComponentDefinition['pins'][number]).direction = { x: 0, y: 0, z: 0 };
    expect(validateComponentDefinition(zeroDirection)[0]?.params.reason).toBe('pin-direction:1');
  });

  it('validates internal connection metadata', () => {
    const unknownPin = byId(DEF.button);
    unknownPin.connectionGroups = [{ id: 'A', pinIds: ['1', '7'] }];
    expect(errorCodes(unknownPin)).toContain('PIN_NOT_FOUND');

    const overlapping = byId(DEF.button);
    overlapping.connectionGroups = [
      { id: 'A', pinIds: ['1', '2'] },
      { id: 'B', pinIds: ['2', '3'] },
    ];
    expect(validateComponentDefinition(overlapping).map((entry) => entry.params.reason)).toContain('pin-in-multiple-groups:2');

    const badLink = byId(DEF.breadboard830);
    (badLink.configurableLinks as NonNullable<ComponentDefinition['configurableLinks']>)[0] = {
      id: 'bridge-TP',
      name: '+',
      groupIds: ['rail-TP-L', 'rail-nowhere'],
      defaultEnabled: true,
    };
    expect(validateComponentDefinition(badLink).map((entry) => entry.params.reason)).toContain('link-group:rail-nowhere');
  });

  it('validates asset references', () => {
    const unsafe = byId(DEF.resistor);
    modelOf(unsafe).uri = '../../outside.glb';
    expect(errorCodes(unsafe)).toEqual(['ASSET_PATH_UNSAFE']);

    const units = byId(DEF.resistor);
    (units.asset as unknown as Record<string, unknown>).units = 'mm';
    expect(errorCodes(units)).toEqual(['ASSET_UNITS_UNSUPPORTED']);

    const format = byId(DEF.resistor);
    (format.asset as unknown as Record<string, unknown>).format = 'fbx';
    expect(errorCodes(format)).toEqual(['ASSET_FORMAT_UNSUPPORTED']);

    const lods = byId(DEF.resistor);
    modelOf(lods).lodDistances = [500, 300];
    expect(validateComponentDefinition(lods)[0]?.path).toBe('/asset/lodDistances');

    // A definition may come without a model (it is drawn as a box); a malformed reference may not.
    const { asset: _model, ...withoutModel } = byId(DEF.resistor);
    expect(validateComponentDefinition(withoutModel)).toEqual([]);
    expect(validateComponentDefinition({ ...withoutModel, asset: 'models/r.glb' }).map((entry) => entry.params.reason)).toEqual(['asset']);
  });

  it('validates placement rules and visual bindings', () => {
    const insertion = byId(DEF.resistor);
    insertion.placement.insertionPins = ['1', '5'];
    expect(errorCodes(insertion)).toContain('PIN_NOT_FOUND');

    const mounting = byId(DEF.resistor);
    (mounting.placement as unknown as Record<string, unknown>).mounting = 'glued';
    expect(validateComponentDefinition(mounting)[0]?.path).toBe('/placement');

    const binding = byId(DEF.ledRed);
    (binding.visualBindings as NonNullable<ComponentDefinition['visualBindings']>)[0] = {
      id: 'glow',
      kind: 'emissive',
      node: 'lens',
      channel: 'brightness',
      color: 'red',
    };
    expect(validateComponentDefinition(binding)[0]?.params.reason).toBe('visual-binding-color:glow');
  });
});

describe('component registry', () => {
  it('registers, resolves and unregisters definitions', () => {
    const registry = new ComponentRegistry();
    const events: string[] = [];
    registry.subscribe((change) => events.push(`${change.type}:${change.definitionId}`));
    const resolved = registry.register(byId(DEF.button));
    expect(registry.has(DEF.button)).toBe(true);
    expect(registry.lookup(DEF.button)).toBe(resolved);
    expect(resolved.insertionPins.map((pin) => pin.id)).toEqual(['1', '2', '3', '4']);
    expect(resolved.pinById.get('1')?.groupId).toBe('A');
    expect(resolved.pinById.get('3')?.groupId).toBe('B');
    expect(resolved.collisionBoxes.filter((box) => box.role === 'pin')).toHaveLength(4);
    expect(resolved.bindingNodes.has('plunger')).toBe(true);
    expect(resolved.socketGrid).toBeNull();

    expect(() => registry.require('missing')).toThrowError(/DEFINITION_NOT_FOUND/);
    expect(registry.unregister(DEF.button)).toBe(true);
    expect(registry.unregister(DEF.button)).toBe(false);
    expect(events).toEqual([`registered:${DEF.button}`, `unregistered:${DEF.button}`]);
  });

  it('refuses invalid definitions', () => {
    const registry = new ComponentRegistry();
    const broken = byId(DEF.resistor);
    modelOf(broken).uri = 'C:/models/r.glb';
    expect(() => registry.register(broken)).toThrowError(EngineError);
    const result = registry.registerAll([byId(DEF.ledRed), broken, byId(DEF.capacitor)]);
    expect(result.registered).toEqual([DEF.ledRed, DEF.capacitor]);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.issues[0]?.code).toBe('ASSET_PATH_UNSAFE');
    expect(registry.size).toBe(2);
  });

  it('falls back to the bounds when no collision volumes are given', () => {
    const registry = new ComponentRegistry();
    const definition = byId(DEF.capacitor);
    delete definition.collision;
    const resolved = registry.register(definition);
    expect(resolved.collisionBoxes).toHaveLength(1);
    expect(resolved.collisionBoxes[0]?.role).toBe('body');
    expect(resolved.boundingRadius).toBeGreaterThan(11);
  });
});

describe('component library manifest', () => {
  const fetchText = async (_url: string, relativePath: string): Promise<string> =>
    readFile(join(ASSETS_ROOT, ...relativePath.split('/')), 'utf8');

  it('loads the generated test library from disk', async () => {
    const result = await loadComponentLibrary({ baseUrl: 'assets', manifestPath: 'test/manifest.json', fetchText });
    expect(result.manifest.temporary).toBe(true);
    expect(result.rejected).toEqual([]);
    expect(result.definitions.map((definition) => definition.id)).toEqual(definitions.map((definition) => definition.id));
    // The files on disk are exactly what the generator produces from the sources.
    expect(result.definitions).toEqual(JSON.parse(JSON.stringify(definitions)));
  });

  it('reports broken entries without failing the whole library', async () => {
    const manifest = JSON.stringify({
      formatVersion: '1.0.0',
      name: 'broken',
      definitions: ['definitions/resistor-axial.json', '../escape.json', 'definitions/missing.json', 'definitions/bad.json'],
    });
    const result = await loadComponentLibrary({
      baseUrl: 'assets',
      manifestPath: 'test/manifest.json',
      fetchText: async (url, relativePath) => {
        if (relativePath === 'test/manifest.json') {
          return manifest;
        }
        if (relativePath === 'test/definitions/bad.json') {
          return '{ "id": "bad" }';
        }
        return fetchText(url, relativePath);
      },
    });
    expect(result.definitions.map((definition) => definition.id)).toEqual([DEF.resistor]);
    expect(result.rejected.map((entry) => entry.issues[0]?.code).sort()).toEqual([
      'ASSET_LOAD_FAILED',
      'ASSET_PATH_UNSAFE',
      'DEFINITION_INVALID',
    ]);
  });

  it('rejects unsafe or malformed manifests', async () => {
    await expect(loadComponentLibrary({ baseUrl: 'assets', manifestPath: '../manifest.json', fetchText })).rejects.toMatchObject({
      code: 'ASSET_PATH_UNSAFE',
    });
    await expect(
      loadComponentLibrary({ baseUrl: 'assets', manifestPath: 'test/manifest.json', fetchText: async () => '[]' }),
    ).rejects.toMatchObject({ code: 'ASSET_LOAD_FAILED' });
    await expect(
      loadComponentLibrary({
        baseUrl: 'assets',
        manifestPath: 'test/manifest.json',
        fetchText: async () => JSON.stringify({ formatVersion: '3.0.0', name: 'x', definitions: [] }),
      }),
    ).rejects.toMatchObject({ code: 'ASSET_FORMAT_UNSUPPORTED' });
  });
});
