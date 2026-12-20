/**
 * Browser / Electron-renderer resource loader based on fetch(). Works offline with file-backed or
 * custom-protocol base URLs; it never contacts any other origin than the given base.
 */
import { assertSafeRelativePath } from '../validation/index.js';
import type { ResourceLoader } from './library.js';

export interface FetchLoaderOptions {
  /** Custom fetch implementation (tests, Electron protocol handlers). */
  fetch?: typeof fetch;
}

/** Create a loader that resolves portable relative paths against `baseUrl`. */
export function createFetchLoader(baseUrl: string | URL, options: FetchLoaderOptions = {}): ResourceLoader {
  const base = new URL(String(baseUrl).endsWith('/') ? String(baseUrl) : `${String(baseUrl)}/`);
  const fetchImplementation = options.fetch ?? globalThis.fetch.bind(globalThis);
  const resolve = (relativePath: string): string => new URL(assertSafeRelativePath(relativePath), base).toString();
  return {
    resolve,
    async readJson(relativePath: string): Promise<unknown> {
      const response = await fetchImplementation(resolve(relativePath));
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return response.json();
    },
  };
}

/** Loader over an in-memory map of already parsed documents (unit tests, bundled catalogs). */
export function createMemoryLoader(documents: Record<string, unknown>): ResourceLoader {
  return {
    resolve: (relativePath: string): string => assertSafeRelativePath(relativePath),
    async readJson(relativePath: string): Promise<unknown> {
      const key = assertSafeRelativePath(relativePath);
      if (!(key in documents)) {
        throw new Error('not found');
      }
      return documents[key];
    },
  };
}
