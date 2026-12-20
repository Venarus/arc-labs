import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const fromRoot = (relativePath: string): string =>
  fileURLToPath(new URL(relativePath, import.meta.url));

/**
 * Library build for @notreda/engine3d.
 *
 * Only the reusable engine is bundled here. The standalone preview shell
 * (src/preview) is intentionally NOT part of this build.
 */
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2022',
    minify: false,
    lib: {
      entry: {
        index: fromRoot('./src/index.ts'),
        react: fromRoot('./src/integration/react/index.ts'),
        core: fromRoot('./src/integration/core/index.ts'),
      },
      formats: ['es'],
    },
    rolldownOptions: {
      external: [/^three($|\/)/, /^react($|\/)/, /^react-dom($|\/)/],
      output: {
        // Code shared by the entry points: the engine itself (used by all three), and the
        // camera and interaction constants the React bindings share with it.
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) => id.replace(/\\/g, '/').endsWith('/src/engine/Engine3D.ts'))
            ? 'engine-[hash].js'
            : 'shared-[hash].js',
      },
    },
  },
});
