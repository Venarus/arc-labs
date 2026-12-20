import { defineConfig } from 'vitest/config';

/**
 * Test yapılandırması. Bu geliştirme makinesi 7,3 GB RAM'e sahip olduğundan
 * eşzamanlı çalışan sayısı sınırlıdır; sonuçlar raporlama betikleri için JSON
 * olarak da yazılır.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    pool: 'forks',
    maxWorkers: 3,
    reporters: ['default', 'json'],
    outputFile: { json: 'reports/test-results.json' },
  },
});
