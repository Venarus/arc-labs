import path from 'node:path';
import { defineConfig } from 'vite';
import { defines, projectRoot } from './vite.shared.ts';

/** Public entry point of @notreda/core for the other modules (contract types, validators, registry types). */
export default defineConfig({
  root: projectRoot,
  publicDir: false,
  define: defines,
  build: {
    outDir: path.join(projectRoot, 'dist/lib'),
    emptyOutDir: true,
    target: 'esnext',
    minify: false,
    sourcemap: true,
    lib: { entry: path.join(projectRoot, 'src/index.ts'), formats: ['es'], fileName: () => 'notreda-core.js' },
  },
});
