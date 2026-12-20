import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONTRACT_VERSION } from '../../src/integration/core/contract/version';
import { ENGINE3D_MODULE_ID } from '../../src/integration/core/hostTypes';
import { isValidId } from '../../src/shared/ids';
import { ENGINE_VERSION } from '../../src/shared/version';

const packageJson = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as {
  version: string;
  exports: Record<string, unknown>;
  files: string[];
  notreda: { moduleId: string; contractVersion: string };
};

describe('package identity', () => {
  it('reports the version of package.json', () => {
    expect(ENGINE_VERSION).toBe(packageJson.version);
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('has an entry point for the core application next to the engine itself', () => {
    expect(Object.keys(packageJson.exports)).toEqual(
      expect.arrayContaining(['.', './react', './core', './style.css']),
    );
  });
});

describe('what the package says about itself to the core application', () => {
  it('names the module and the contract version the adapter is written for', () => {
    // scripts/install-into-core.mjs reads these two values; the installed package has no src/.
    expect(packageJson.notreda).toEqual({ moduleId: ENGINE3D_MODULE_ID, contractVersion: CONTRACT_VERSION });
  });

  it('ships the adapter files and the install script with the built library', () => {
    expect(packageJson.files).toEqual(
      expect.arrayContaining([
        'dist',
        'assets',
        'contracts',
        'integration-kit/core',
        'integration-kit/optional-test-library',
        'scripts/install-into-core.mjs',
      ]),
    );
  });
});

describe('identifiers of the shared contract', () => {
  it('are all valid for the engine, a leading underscore included', () => {
    // Pattern of the contract: ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$
    for (const id of ['_internal', '_', 'cmp_3f2b', 'net-1', 'A.1', '9lives', 'a'.repeat(128)]) {
      expect(isValidId(id)).toBe(true);
    }
    for (const id of ['', '-leading', '.leading', 'a b', 'a/b', 'ç', 'a'.repeat(129)]) {
      expect(isValidId(id)).toBe(false);
    }
  });
});
