#!/usr/bin/env node
/**
 * Runs a TypeScript script of this package with Vite's module runner, so that
 * build-time scripts can import engine sources (src/**) without a separate
 * compilation step.
 *
 * Usage: node scripts/run-ts.mjs scripts/<script>.ts [args...]
 */
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer, createServerModuleRunner } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const [, , scriptArgument, ...scriptArguments] = process.argv;

if (!scriptArgument) {
  console.error('Usage: node scripts/run-ts.mjs <script.ts> [args...]');
  process.exit(2);
}

const scriptPath = resolve(projectRoot, scriptArgument);
process.argv = [process.argv[0], scriptPath, ...scriptArguments];

const server = await createServer({
  root: projectRoot,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});

let exitCode = 0;
try {
  const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
  const scriptModule = await runner.import(pathToFileURL(scriptPath).href);
  if (typeof scriptModule.main === 'function') {
    await scriptModule.main(scriptArguments);
  }
  await runner.close();
} catch (error) {
  console.error(error);
  exitCode = 1;
} finally {
  await server.close();
}
process.exit(exitCode);
