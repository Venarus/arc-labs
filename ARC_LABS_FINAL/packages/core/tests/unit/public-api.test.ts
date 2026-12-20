import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as core from '../../src/index';
import type { ModuleContext, NotredaModule, Project } from '../../src/index';
import { projectRoot, workspaceRoot } from './helpers';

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

  it('declares exact dependency versions, a workspace lockfile and a documented package entry', () => {
    const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as {
      name: string;
      exports: Record<string, unknown>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(manifest.name).toBe('@notreda/core');
    // The library entry for other modules, and the source entry the desktop shell is built from.
    expect(manifest.exports['.']).toEqual({ types: './dist/lib/types/index.d.ts', import: './dist/lib/notreda-core.js' });
    expect(manifest.exports['./src/*']).toBe('./src/*.ts');
    for (const group of ['dependencies', 'devDependencies'] as const) {
      for (const [name, version] of Object.entries(manifest[group])) {
        expect(version, `${name} is pinned exactly`).toMatch(/^\d+\.\d+\.\d+$/);
      }
    }
    // One lockfile for the whole workspace: every package resolves the same versions.
    expect(existsSync(path.join(workspaceRoot, 'package-lock.json'))).toBe(true);
    expect(existsSync(path.join(projectRoot, 'package-lock.json'))).toBe(false);
    const lock = JSON.parse(readFileSync(path.join(workspaceRoot, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string }> };
    for (const [name, version] of Object.entries(manifest.devDependencies)) {
      expect(lock.packages[`node_modules/${name}`]?.version, name).toBe(version);
    }
    expect(lock.packages['packages/shared']?.version).toBe(manifest.dependencies['@notreda/shared']);
  });
});
