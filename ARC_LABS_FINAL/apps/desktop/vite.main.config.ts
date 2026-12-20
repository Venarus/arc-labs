import path from 'node:path';
import { defineConfig } from 'vite';
import { defines, nodeExternals, outputRoot, projectRoot } from './vite.shared.ts';

/** Electron main process: one CommonJS bundle, Node built-ins and Electron stay external. */
export default defineConfig({
  root: projectRoot,
  publicDir: false,
  define: defines,
  build: {
    outDir: path.join(outputRoot, 'main'),
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    sourcemap: true,
    lib: { entry: path.join(projectRoot, 'src/main/main.ts'), formats: ['cjs'], fileName: () => 'main.cjs' },
    rolldownOptions: { external: nodeExternals },
  },
});
