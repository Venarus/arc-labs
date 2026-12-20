import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Application root (the folder that contains this package's package.json). */
export const projectRoot = path.dirname(fileURLToPath(import.meta.url));

/** Root of the npm workspace (ARC_LABS_FINAL). */
export const workspaceRoot = path.resolve(projectRoot, '../..');

/** `NOTREDA_E2E=1` produces the test build in `dist-e2e/` (adds the E2E test hook). */
export const isE2EBuild = process.env.NOTREDA_E2E === '1';
export const outputRoot = path.join(projectRoot, isE2EBuild ? 'dist-e2e' : 'dist');

const packageJson = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as { version: string };

/** Compile-time constants shared by every build target. */
export const defines = {
  __NOTREDA_E2E__: JSON.stringify(isE2EBuild),
  __APP_VERSION__: JSON.stringify(packageJson.version),
};

/** Modules that must stay `require()` calls in the main and preload bundles. */
export const nodeExternals = ['electron', ...builtinModules, ...builtinModules.map((name) => `node:${name}`)];
