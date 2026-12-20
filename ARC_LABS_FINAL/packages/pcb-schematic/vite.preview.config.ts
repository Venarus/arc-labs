import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');

/** The dev server needs inline scripts for hot reloading, so the policy is only added to production builds. */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'notreda-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        /<!-- notreda:csp[^>]*-->/,
        `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`,
      );
    },
  };
}

/** Standalone development application (src/preview). Not part of the published module. */
export default defineConfig({
  root: resolve(import.meta.dirname, 'src/preview'),
  base: './',
  plugins: [react(), contentSecurityPolicy()],
  server: { port: 5173, strictPort: false, host: '127.0.0.1' },
  preview: { port: 4173, host: '127.0.0.1' },
  worker: { format: 'es' },
  build: {
    outDir: resolve(import.meta.dirname, 'dist-preview'),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
