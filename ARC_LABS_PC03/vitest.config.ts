import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
    fileParallelism: false, // one worker: keeps memory low on the 8 GB target machine
  },
});
