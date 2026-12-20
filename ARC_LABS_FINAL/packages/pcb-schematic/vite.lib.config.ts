import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Library build of @notreda/pcb-schematic.
 *
 *   dist/index.js                  headless engines and the integration API
 *   dist/react.js                  React editors, workspaces, panels and mount helpers
 *   dist/viewer3d.js               Three.js scene builder and viewer
 *   dist/workers/engine.worker.js  worker entry (DRC, autorouter, zone fill, export)
 *   dist/style.css                 stylesheet of the React components
 *
 * react, react-dom and three are peer dependencies and stay external, so the
 * host application provides exactly one copy of each.
 */
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
    minify: false,
    lib: {
      entry: {
        index: resolve(import.meta.dirname, 'src/index.ts'),
        react: resolve(import.meta.dirname, 'src/react.ts'),
        viewer3d: resolve(import.meta.dirname, 'src/viewer3d/index.ts'),
        'workers/engine.worker': resolve(import.meta.dirname, 'src/workers/engine.worker.ts'),
      },
      formats: ['es'],
      cssFileName: 'style',
    },
    rolldownOptions: {
      external: [/^react(\/.*)?$/, /^react-dom(\/.*)?$/, /^three(\/.*)?$/],
      output: {
        chunkFileNames: 'chunks/[name]-[hash].js',
      },
    },
  },
});
