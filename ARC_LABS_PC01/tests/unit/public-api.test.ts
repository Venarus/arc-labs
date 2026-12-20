import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as core from '../../src/index';
import type { ModuleContext, NotredaModule, Project } from '../../src/index';
import { projectRoot } from './helpers';

describe('@notreda/core public entry point', () => {
  it('exports the contract, the validators, the connectivity model and the module registry', () => {
    const expected = [
      'CONTRACT_VERSION',
      'SCHEMA_VERSION',
      'MODULE_IDS',
      'CONVENTIONS',
      'SHARED_ENTITY_NAMES',
      'schemaFor',
      'publishedSchemas',
      'contractBundleSchema',
      'validateAgainstSchema',
      'validateProjectDocument',
      'validateProjectIntegrity',
      'createEmptyProject',
      'createComponentInstance',
      'applyCommand',
      'ProjectSession',
      'connectPins',
      'removeWire',
      'disconnectPin',
      'removeComponent',
      'findNetForPin',
      'serializeProject',
      'loadProjectFromText',
      'buildSimulationRequest',
      'ExchangeRegistry',
      'ModuleRegistry',
      'loadAdapters',
      'CAPABILITIES',
      'CAPABILITY_RULES',
      'formatSI',
      'parseSI',
      'createId',
      'isContractCompatible',
    ];
    for (const name of expected) expect(core, name).toHaveProperty(name);
    expect(core.MODULE_IDS).toEqual(['@notreda/engine3d', '@notreda/components', '@notreda/simulation', '@notreda/pcb-schematic']);
    expect(core.CONVENTIONS).toMatchObject({ handedness: 'right', upAxis: '+Y', workingPlane: 'XZ', projectLengthUnit: 'mm', assetLengthUnit: 'm', assetToProjectScale: 1000, rotationUnit: 'deg' });
  });

  it('lets a module be written against the public types only', async () => {
    // Compile-time check: this object must satisfy the published module contract.
    const module: NotredaModule<'@notreda/components'> = {
      manifest: { id: '@notreda/components', version: '1.0.0', contractVersion: core.CONTRACT_VERSION, capabilities: [core.CAPABILITIES.componentsLibrary] },
      activate: (context: ModuleContext) => ({ listDefinitions: () => (context.project.getDocument() as Project | null)?.definitions ?? [] }),
    };
    const registry = new core.ModuleRegistry({ contractVersion: core.CONTRACT_VERSION, createContext: (moduleId) => ({ moduleId, project: { getDocument: () => null } }) as unknown as ModuleContext });
    expect(await registry.registerAndActivate(module)).toEqual({ ok: true, moduleId: '@notreda/components' });
    expect(registry.getApi('@notreda/components')?.listDefinitions()).toEqual([]);
  });

  it('declares exact dependency versions, a lockfile and a documented package entry', () => {
    const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as Record<string, Record<string, string> | string>;
    expect(manifest.name).toBe('@notreda/core');
    expect(manifest.main).toBe('dist/main/main.cjs');
    for (const group of ['dependencies', 'devDependencies'] as const) {
      for (const [name, version] of Object.entries(manifest[group] as Record<string, string>)) {
        expect(version, `${name} is pinned exactly`).toMatch(/^\d+\.\d+\.\d+$/);
      }
    }
    expect(existsSync(path.join(projectRoot, 'package-lock.json'))).toBe(true);
    const lock = JSON.parse(readFileSync(path.join(projectRoot, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string }> };
    for (const [name, version] of Object.entries(manifest.devDependencies as Record<string, string>)) {
      expect(lock.packages[`node_modules/${name}`]?.version, name).toBe(version);
    }
  });
});
