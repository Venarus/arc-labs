import { describe, expect, it } from 'vitest';
import * as coreEntry from '../../src/integration/core';
import { toCoreSelection } from '../../src/integration/core/CoreBridge';

/** Parts of the bridge that need no host: the selection mapping and the public entry point. */

describe('selection of the engine -> shared selection of the core', () => {
  it('is the one selected object, or nothing', () => {
    expect(toCoreSelection({ components: [], wires: [] })).toBeNull();
    expect(toCoreSelection({ components: ['cmp_1'], wires: [] })).toEqual({ kind: 'component', id: 'cmp_1' });
    expect(toCoreSelection({ components: [], wires: ['wire_1'] })).toEqual({ kind: 'wire', id: 'wire_1' });
  });

  it('is nothing when several objects are selected: the core has room for one', () => {
    expect(toCoreSelection({ components: ['cmp_1', 'cmp_2'], wires: [] })).toBeNull();
    expect(toCoreSelection({ components: ['cmp_1'], wires: ['wire_1'] })).toBeNull();
    expect(toCoreSelection({ components: [], wires: ['wire_1', 'wire_2'] })).toBeNull();
  });
});

describe('entry point @notreda/engine3d/core', () => {
  it('exports the module factory and the parts it is built from', () => {
    for (const name of [
      'createEngine3DModule',
      'createTestLibraryModule',
      'CoreBridge',
      'DefinitionSync',
      'ProjectMapper',
      'toEngineProject',
      'translateBatch',
      'toEngineDefinition',
      'toCoreDefinition',
      'readProjectExtension',
      'rotationToCore',
      'rotationToEngine',
      'transformToCore',
      'transformToEngine',
      'frameFromCoreSimulationResult',
    ] as const) {
      expect(typeof coreEntry[name], name).toBe('function');
    }
    expect(coreEntry.ENGINE3D_MODULE_ID).toBe('@notreda/engine3d');
    expect(coreEntry.CONTRACT_VERSION).toBe('1.0.0');
    expect(coreEntry.DEFINITION_EXTENSION_VERSION).toBe('1.0.0');
    expect(coreEntry.PROJECT_EXTENSION_VERSION).toBe('1.0.0');
  });
});
