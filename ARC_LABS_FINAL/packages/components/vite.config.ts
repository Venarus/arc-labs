import { cpSync, createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const LIBRARY_PREFIX = '/library/';
const LIBRARY_FOLDERS = ['assets/models', 'assets/thumbnails', 'assets/metadata', 'assets/materials', 'assets/connectors', 'assets/breadboards'];
const MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png',
};

/**
 * Makes the generated library (catalog + assets) available to the standalone viewer under ./library/
 * without copying it during development: served straight from the project root, restricted to the
 * catalog file and the asset folders. On build the same files are copied next to the bundle.
 */
function serveComponentLibrary(): Plugin {
  const allowed = (relative: string): boolean =>
    relative === 'COMPONENT_CATALOG.json' || LIBRARY_FOLDERS.some((folder) => relative.startsWith(`${folder}/`));
  const middleware = (request: { url?: string }, response: import('node:http').ServerResponse, next: () => void): void => {
    const url = (request.url ?? '').split('?')[0] ?? '';
    if (!url.startsWith(LIBRARY_PREFIX)) {
      next();
      return;
    }
    const relative = decodeURIComponent(url.slice(LIBRARY_PREFIX.length));
    const absolute = resolve(projectRoot, normalize(relative));
    if (!allowed(relative.replace(/\\/g, '/')) || !absolute.startsWith(resolve(projectRoot) + sep) || !existsSync(absolute)
      || !statSync(absolute).isFile()) {
      response.statusCode = 404;
      response.end('Bulunamadı');
      return;
    }
    response.setHeader('Content-Type', MIME[extname(absolute)] ?? 'application/octet-stream');
    response.setHeader('Cache-Control', 'no-cache');
    createReadStream(absolute).pipe(response);
  };
  let outDir = '';
  return {
    name: 'notreda-serve-component-library',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    closeBundle() {
      if (!outDir || !existsSync(outDir)) {
        return;
      }
      const target = join(outDir, 'library');
      mkdirSync(target, { recursive: true });
      cpSync(join(projectRoot, 'COMPONENT_CATALOG.json'), join(target, 'COMPONENT_CATALOG.json'));
      for (const folder of LIBRARY_FOLDERS) {
        cpSync(join(projectRoot, folder), join(target, folder), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  root: join(projectRoot, 'src', 'viewer'),
  base: './',
  plugins: [react(), serveComponentLibrary()],
  resolve: {
    alias: { '@notreda/components': join(projectRoot, 'src', 'index.ts') },
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: false, open: false },
  preview: { host: '127.0.0.1', port: 4173, strictPort: false, open: false },
  build: {
    outDir: join(projectRoot, 'dist-viewer'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
});
