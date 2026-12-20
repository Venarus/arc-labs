import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Root of the workspace (ARC_LABS_FINAL). */
const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Cross-module tests. They run in Node against the built packages (`npm run build:packages`)
 * and the unified asset folder (`npm run assets:sync`), i.e. against the same code and the
 * same files the application loads.
 */
export default defineConfig({
  root: workspaceRoot,
  define: { __NOTREDA_E2E__: 'false', __APP_VERSION__: JSON.stringify('0.0.0-test') },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/accuracy/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
