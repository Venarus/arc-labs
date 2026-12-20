/**
 * Node.js / Electron-main entry point: file-system loader. Kept separate from the main entry so that
 * browser bundles never pull in `node:fs`.
 */
import { readFile } from 'node:fs/promises';
import { resolve as resolvePath, sep } from 'node:path';

import type { ResourceLoader } from './catalog/library.js';
import { assertSafeRelativePath, ComponentLibraryError } from './validation/index.js';

/** Create a loader that reads below `rootDirectory` and refuses to leave it. */
export function createNodeFsLoader(rootDirectory: string): ResourceLoader {
  const root = resolvePath(rootDirectory);
  const resolve = (relativePath: string): string => {
    const absolute = resolvePath(root, assertSafeRelativePath(relativePath));
    if (absolute !== root && !absolute.startsWith(root + sep)) {
      throw new ComponentLibraryError('INVALID_PATH', { path: relativePath });
    }
    return absolute;
  };
  return {
    resolve,
    async readJson(relativePath: string): Promise<unknown> {
      const text = await readFile(resolve(relativePath), 'utf8');
      return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as unknown;
    },
  };
}

export * from './index.js';
