import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ComponentLibrary, type ComponentDefinition, type ResourceLoader } from '../src/index.js';
import { createNodeFsLoader } from '../src/node.js';

export const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));

export function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8')) as T;
}

/** Loader that counts reads so tests can prove that loading is lazy and cached. */
export function countingLoader(): { loader: ResourceLoader; reads: string[] } {
  const inner = createNodeFsLoader(PROJECT_ROOT);
  const reads: string[] = [];
  return {
    reads,
    loader: {
      resolve: inner.resolve,
      async readJson(path: string): Promise<unknown> {
        reads.push(path);
        return inner.readJson(path);
      },
    },
  };
}

export async function loadLibrary(): Promise<ComponentLibrary> {
  const library = new ComponentLibrary({ loader: createNodeFsLoader(PROJECT_ROOT) });
  await library.load();
  return library;
}

export function definitionOf(id: string): ComponentDefinition {
  return readJson<ComponentDefinition>(`assets/metadata/${id}.json`);
}
