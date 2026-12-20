#!/usr/bin/env node
/**
 * Runs a TypeScript module of the workspace in Node with the module resolution of the tests
 * (Vite): workspace packages, sources of the application's integration layer, no build step.
 *
 *   node scripts/run-ts-module.mjs <module.ts> [arguments...]
 *
 * The module exports `main(argv: string[]): Promise<number | void>`; the number it resolves to is
 * the exit code. Used by the generators that need the application's own code outside a test run
 * (`npm run circuits`).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [modulePath, ...argv] = process.argv.slice(2);
if (!modulePath) {
  console.error('usage: node scripts/run-ts-module.mjs <module.ts> [arguments...]');
  process.exit(2);
}

const server = await createServer({
  root,
  configFile: false,
  logLevel: 'warn',
  appType: 'custom',
  // The same compile-time constants the cross-module tests define (tests/vitest.config.ts).
  define: { __NOTREDA_E2E__: 'false', __APP_VERSION__: JSON.stringify('0.0.0-generator') },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});

let exitCode = 0;
try {
  const absolute = path.resolve(root, modulePath);
  const loaded = await server.ssrLoadModule(`/${path.relative(root, absolute).split(path.sep).join('/')}`);
  if (typeof loaded.main !== 'function') throw new Error(`${modulePath} does not export main(argv)`);
  const result = await loaded.main(argv);
  if (typeof result === 'number') exitCode = result;
} catch (error) {
  console.error(error instanceof Error ? (error.stack ?? error.message) : error);
  exitCode = 1;
} finally {
  await server.close();
}
process.exit(exitCode);
