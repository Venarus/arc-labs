import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';
import { defines, projectRoot } from './vite.shared.ts';

/** The browser version (`npm run build:web`): the same interface over src/web/bridge.ts, for any static web server. */
export default defineConfig({
  root: path.join(projectRoot, 'src/web'),
  base: './',
  publicDir: false,
  plugins: [react()],
  define: defines,
  resolve: { dedupe: ['react', 'react-dom', 'three'] },
  worker: { format: 'es' },
  build: {
    outDir: path.join(projectRoot, 'dist-web'),
    emptyOutDir: true,
    target: 'esnext',
    sourcemap: false,
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 1400,
  },
});
