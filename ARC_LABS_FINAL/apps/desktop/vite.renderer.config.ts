import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';
import { defines, outputRoot, projectRoot } from './vite.shared.ts';

/** Renderer (React user interface). Served by Vite in development, from `notreda://app/` in production. */
export default defineConfig({
  root: path.join(projectRoot, 'src/renderer'),
  base: './',
  publicDir: false,
  plugins: [react()],
  define: defines,
  resolve: {
    // The five module packages must share the application's single copy of these libraries.
    dedupe: ['react', 'react-dom', 'three'],
  },
  // Simulation and PCB engines run in module workers (the Content Security Policy allows `worker-src 'self' blob:`).
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 5317, strictPort: true },
  build: {
    outDir: path.join(outputRoot, 'renderer'),
    emptyOutDir: true,
    target: 'esnext',
    sourcemap: true,
    // The Content Security Policy forbids data: fonts, so assets are never inlined.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 1400,
  },
});
