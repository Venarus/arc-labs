import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEmptyProject } from '../../src/core/project/factory';
import type { ComponentDefinition, ComponentInstance, Project } from '@notreda/shared';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Root of the npm workspace (ARC_LABS_FINAL). */
export const workspaceRoot = path.resolve(projectRoot, '../..');

/**
 * Fixtures live where they are owned: the published contract in `packages/shared`, the example
 * projects of the product in `examples/`, the two small sample projects of the shell tests in
 * `tests/e2e/fixtures`. Everything else is relative to this package.
 */
export function resolveFixture(relativePath: string): string {
  if (relativePath.startsWith('contracts/')) return path.join(workspaceRoot, 'packages/shared', relativePath);
  if (relativePath.startsWith('examples/')) return path.join(workspaceRoot, relativePath);
  if (relativePath.startsWith('fixtures/')) return path.join(workspaceRoot, 'tests/e2e', relativePath);
  return path.join(projectRoot, relativePath);
}

export function readJson<T = unknown>(relativePath: string): T {
  return JSON.parse(readFileSync(resolveFixture(relativePath), 'utf8')) as T;
}

export const exampleProject = (): Project => readJson<Project>('contracts/examples/project.example.json');

export async function withTempDir<T>(run: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'notreda-test-'));
  try {
    return await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Generic two-pin part without parameters. */
export function twoPinDefinition(id = 'test.two-pin', prefix = 'X'): ComponentDefinition {
  return {
    schemaVersion: '1.0.0',
    id,
    version: '1.0.0',
    name: { tr: 'İki uçlu eleman', en: 'Two-pin part' },
    category: 'basic',
    referencePrefix: prefix,
    pins: [
      { id: 'p1', name: '1', electricalType: 'passive', position: { x: -2.54, y: 0, z: 0 } },
      { id: 'p2', name: '2', electricalType: 'passive', position: { x: 2.54, y: 0, z: 0 } },
    ],
    parameters: [{ id: 'value', name: { tr: 'Değer' }, kind: 'number', unit: 'Ω', default: 100, min: 1, max: 1_000_000 }],
    dimensions: { width: 5.08, height: 2, depth: 2 },
    assets: {},
  };
}

/** Miniature breadboard: `rows` strips of five internally connected tie points (A..E). */
export function breadboardDefinition(rows = 3): ComponentDefinition {
  const columns = ['A', 'B', 'C', 'D', 'E'];
  const pins: ComponentDefinition['pins'] = [];
  const internalConnections: string[][] = [];
  for (let row = 1; row <= rows; row += 1) {
    const group: string[] = [];
    columns.forEach((column, index) => {
      const id = `${column}${row}`;
      group.push(id);
      pins.push({ id, name: id, electricalType: 'passive', position: { x: index * 2.54, y: 0, z: row * 2.54 } });
    });
    internalConnections.push(group);
  }
  return {
    schemaVersion: '1.0.0',
    id: 'test.breadboard',
    version: '1.0.0',
    name: { tr: 'Deney kartı', en: 'Breadboard' },
    category: 'breadboards',
    referencePrefix: 'BB',
    pins,
    internalConnections,
    parameters: [],
    dimensions: { width: 12.7, height: 8.5, depth: rows * 2.54 },
    assets: {},
  };
}

export function instanceOf(definition: ComponentDefinition, id: string, reference: string): ComponentInstance {
  return {
    id,
    definitionId: definition.id,
    definitionVersion: definition.version,
    reference,
    transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
    parameters: Object.fromEntries(definition.parameters.map((parameter) => [parameter.id, parameter.default])),
  };
}

/** Empty project with `count` two-pin components (c1..cN) and their embedded definition. */
export function projectWithParts(count: number): Project {
  const definition = twoPinDefinition();
  const project = createEmptyProject({ name: 'Test', appVersion: '0.0.0-test', now: new Date('2026-01-01T00:00:00Z') });
  return {
    ...project,
    definitions: [definition],
    components: Array.from({ length: count }, (_, index) => instanceOf(definition, `c${index + 1}`, `X${index + 1}`)),
  };
}

export const pin = (componentId: string, pinId: string): { componentId: string; pinId: string } => ({ componentId, pinId });
