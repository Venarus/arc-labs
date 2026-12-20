import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LIBRARY_VERSION } from '../src/index.js';

describe('package version', () => {
  it('is the version the library reports to the application', () => {
    const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as { version: string };
    expect(LIBRARY_VERSION).toBe(manifest.version);
  });
});
