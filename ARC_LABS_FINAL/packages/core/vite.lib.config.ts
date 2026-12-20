import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));

/** Public entry point of @notreda/core: one ES module with the contract, validators, commands and registry. */
export default defineConfig({
  root: packageRoot,
  publicDir: false,
  build: {
    outDir: path.join(packageRoot, 'dist/lib'),
    emptyOutDir: true,
    target: 'esnext',
    minify: false,
    sourcemap: true,
    lib: { entry: path.join(packageRoot, 'src/index.ts'), formats: ['es'], fileName: () => 'notreda-core.js' },
  },
});
