import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SHARED_ENTITY_NAMES } from '../../src/integration/core/contract/types';
import { CONTRACT_VERSION, CONVENTIONS, MODULE_IDS, SCHEMA_VERSION } from '../../src/integration/core/contract/version';
import { createEngine3DModule } from '../../src/integration/core/createCoreModule';
import { ENGINE3D_MODULE_ID } from '../../src/integration/core/hostTypes';
import type { CoreProjectCommandType, CoreViewOrientation } from '../../src/integration/core/hostTypes';
import { TOOL_IDS } from '../../src/interaction/types';
import { BUNDLE_PATH } from './contractSchema';
import { CORE_AVAILABLE, CORE_ROOT, SHARED_ROOT } from './coreHost';

/**
 * The package carries a copy of the shared contract as published by @notreda/core, and
 * structural copies of the host interface (src/integration/core/hostTypes.ts). The second half
 * of this file compares them with the core package when it sits next to this one, so that a
 * change on either side shows up here first.
 */

const HEADER_END = '// GENERATED COPY';

function vendored(name: string): string {
  const text = readFileSync(fileURLToPath(new URL(`../../src/integration/core/contract/${name}`, import.meta.url)), 'utf8');
  const start = text.indexOf(HEADER_END);
  expect(start).toBeGreaterThan(0);
  return text.slice(start);
}

/** The command types this package sends to the core (`CoreProjectCommand` in hostTypes.ts). */
const SENT_COMMANDS: readonly CoreProjectCommandType[] = [
  'project/update-settings',
  'component/add',
  'component/remove',
  'component/update',
  'component/set-transform',
  'component/set-parameter',
  'connectivity/connect',
  'connectivity/remove-wire',
  'wire/update',
  'net/update',
  'extensions/set',
  'batch',
];

const ORIENTATIONS: readonly CoreViewOrientation[] = ['isometric', 'top', 'front', 'right', 'back', 'left', 'bottom'];

describe('copy of the shared contract in this package', () => {
  it('is contract 1.0.0 with the conventions the engine is built on', () => {
    expect(CONTRACT_VERSION).toBe('1.0.0');
    expect(SCHEMA_VERSION).toBe('1.0.0');
    expect(MODULE_IDS).toContain(ENGINE3D_MODULE_ID);
    expect(CONVENTIONS).toMatchObject({
      handedness: 'right',
      upAxis: '+Y',
      workingPlane: 'XZ',
      projectLengthUnit: 'mm',
      assetLengthUnit: 'm',
      assetToProjectScale: 1000,
      rotationUnit: 'deg',
      rotationOrder: 'XYZ',
    });
  });

  it('comes with the JSON Schema of the twelve shared entities', () => {
    const bundle = JSON.parse(readFileSync(BUNDLE_PATH, 'utf8')) as { $id: string; $defs: Record<string, unknown> };
    expect(bundle.$id).toBe('urn:notreda:contract:1.0.0:bundle');
    expect(SHARED_ENTITY_NAMES).toHaveLength(12);
    for (const entity of SHARED_ENTITY_NAMES) {
      expect(bundle.$defs[entity]).toBeDefined();
    }
  });

  it('declares a manifest the core can check', () => {
    const { manifest } = createEngine3DModule();
    expect(manifest.id).toBe('@notreda/engine3d');
    expect(manifest.contractVersion).toBe(CONTRACT_VERSION);
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.displayName).toEqual({ tr: '3D Motoru', en: '3D Engine' });
    expect(manifest.capabilities).toEqual(['engine3d.viewport', 'engine3d.placement', 'engine3d.wiring', 'engine3d.breadboard']);
  });
});

describe.skipIf(!CORE_AVAILABLE)('compared with @notreda/core and @notreda/shared of this workspace', () => {
  const core = (...segments: string[]): string => readFileSync(join(segments[0] === 'contracts' ? SHARED_ROOT : CORE_ROOT, ...segments), 'utf8');

  it('types.ts is the file the core publishes', () => {
    expect(vendored('types.ts')).toBe(core('contracts', 'typescript', 'types.ts'));
  });

  it('version.ts is the file the core publishes', () => {
    expect(vendored('version.ts')).toBe(core('contracts', 'typescript', 'version.ts'));
  });

  it('the schema bundle is the file the core publishes', () => {
    expect(readFileSync(BUNDLE_PATH, 'utf8')).toBe(core('contracts', 'schemas', 'notreda-contract.bundle.schema.json'));
  });

  it('every command this package sends is a command the core implements', async () => {
    const source = core('src', 'core', 'project', 'commands.ts');
    const implemented = new Set(Array.from(source.matchAll(/case '([a-z-]+(?:\/[a-z-]+)?)':/g), (match) => match[1]));
    expect(implemented.size).toBeGreaterThan(10);
    for (const type of SENT_COMMANDS) {
      expect(implemented.has(type), `command ${type}`).toBe(true);
    }
  });

  it('the tools and views of the core are the ones the viewport accepts', async () => {
    const apis = (await import(/* @vite-ignore */ join(CORE_ROOT, 'src', 'integration', 'moduleApis.ts'))) as {
      VIEW_ORIENTATIONS: readonly string[];
      VIEWPORT_TOOLS: readonly string[];
    };
    expect([...apis.VIEWPORT_TOOLS].sort()).toEqual([...TOOL_IDS].sort());
    expect([...apis.VIEW_ORIENTATIONS].sort()).toEqual([...ORIENTATIONS].sort());
  });

  it('the declared capabilities belong to the 3D engine and need only createViewport', async () => {
    const capabilities = (await import(/* @vite-ignore */ join(CORE_ROOT, 'src', 'integration', 'capabilities.ts'))) as {
      CAPABILITY_RULES: Record<string, { module: string; requiredApi: readonly string[] }>;
    };
    for (const capability of createEngine3DModule().manifest.capabilities) {
      expect(capabilities.CAPABILITY_RULES[capability]).toEqual({ module: '@notreda/engine3d', requiredApi: ['createViewport'] });
    }
  });
});
