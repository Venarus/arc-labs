import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
// The Content-Security-Policy of the application's production build, from the application's own source.
import { buildContentSecurityPolicy } from '../../apps/desktop/src/main/security.ts';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const coreRoot = join(projectRoot, '..', 'core');
const outDir = join(projectRoot, 'dist-corehost');

/**
 * Integration trial build: the real core of NOTREDA Labs (`@notreda/core` and `@notreda/shared`
 * of this workspace, from their source files) with the 3D engine, for `npm run test:e2e:core`.
 *
 * Not part of `npm run build`: the engine package must build without the core. This
 * configuration fails to load outside the NOTREDA Labs workspace.
 *
 * Besides the page it writes into `dist-corehost/`:
 * - `module-assets/`  the engine's `assets/` folder, at the place the core serves module
 *                     assets from (`notreda://app/module-assets/...`),
 * - `core-csp.txt`    the production Content-Security-Policy of the core. The test runner
 *                     sends it as a response header, the way the core's protocol handler does,
 * - `core-info.json`  which core was built against.
 */
function coreHostFiles(): Plugin {
  return {
    name: 'notreda-core-host-files',
    apply: 'build',
    async closeBundle() {
      await cp(join(projectRoot, 'assets'), join(outDir, 'module-assets'), { recursive: true });
      await writeFile(join(outDir, 'core-csp.txt'), buildContentSecurityPolicy(), 'utf8');
      const corePackage = JSON.parse(await readFile(join(coreRoot, 'package.json'), 'utf8')) as { name: string; version: string };
      const enginePackage = JSON.parse(await readFile(join(projectRoot, 'package.json'), 'utf8')) as { name: string; version: string };
      await writeFile(
        join(outDir, 'core-info.json'),
        `${JSON.stringify(
          {
            core: { name: corePackage.name, version: corePackage.version, folder: 'packages/core' },
            engine: { name: enginePackage.name, version: enginePackage.version },
            builtAt: new Date().toISOString(),
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
    },
  };
}

export default defineConfig({
  root: join(projectRoot, 'integration-kit', 'core-host'),
  base: './',
  publicDir: false,
  plugins: [coreHostFiles()],
  build: {
    outDir,
    emptyOutDir: true,
    assetsDir: 'bundle',
    sourcemap: true,
    target: 'es2022',
    // As in the core's renderer build: the policy forbids data: fonts, nothing is inlined.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 1500,
  },
});
