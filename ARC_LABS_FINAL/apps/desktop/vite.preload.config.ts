import path from 'node:path';
import { defineConfig } from 'vite';
import { defines, outputRoot, projectRoot } from './vite.shared.ts';

/** Sandboxed preload script: a single CommonJS file that may only require `electron`. */
export default defineConfig({
  root: projectRoot,
  publicDir: false,
  define: defines,
  build: {
    outDir: path.join(outputRoot, 'preload'),
    emptyOutDir: true,
    target: 'chrome140',
    minify: false,
    sourcemap: true,
    lib: { entry: path.join(projectRoot, 'src/preload/preload.ts'), formats: ['cjs'], fileName: () => 'preload.cjs' },
    rolldownOptions: { external: ['electron'] },
  },
});
