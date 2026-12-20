import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __NOTREDA_E2E__: 'false', __APP_VERSION__: JSON.stringify('0.0.0-test') },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    reporters: ['default', ['json', { outputFile: 'tests/results/unit-results.json' }]],
  },
});
