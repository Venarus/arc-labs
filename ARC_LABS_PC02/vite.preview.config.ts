import { cp, readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const libraryAssetsDir = join(projectRoot, 'assets');
const previewOutDir = join(projectRoot, 'dist-preview');

const CONTENT_TYPES: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.md': 'text/markdown; charset=utf-8',
};

/**
 * Makes the package-level `assets/` folder (temporary engineering test assets)
 * available to the standalone preview under the relative URL `assets/...`,
 * both in the dev server and in the production preview build.
 */
function notredaLibraryAssets(): Plugin {
  return {
    name: 'notreda-library-assets',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const url = (request.url ?? '').split('?')[0] ?? '';
        if (!url.startsWith('/assets/')) {
          next();
          return;
        }
        try {
          const relative = normalize(decodeURIComponent(url.slice('/assets/'.length)));
          if (relative.startsWith('..') || relative.includes(`..${sep}`)) {
            response.statusCode = 403;
            response.end('Forbidden');
            return;
          }
          const filePath = join(libraryAssetsDir, relative);
          const info = await stat(filePath);
          if (!info.isFile()) {
            next();
            return;
          }
          const body = await readFile(filePath);
          response.setHeader(
            'Content-Type',
            CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
          );
          response.setHeader('Cache-Control', 'no-cache');
          response.end(body);
        } catch {
          next();
        }
      });
    },
    async closeBundle() {
      await cp(libraryAssetsDir, join(previewOutDir, 'assets'), { recursive: true });
    },
  };
}

/**
 * The production preview runs fully offline under a strict Content-Security-Policy:
 * no remote origins, no inline scripts, no inline style sheets, no eval.
 * `blob:` is allowed for images and fetches because three.js decodes images that are embedded
 * in GLB files through blob URLs; a blob URL can only refer to data the page already holds.
 * (The dev server needs inline scripts and a websocket for hot reloading, so the policy is
 * only injected into the production build.)
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' blob:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function notredaContentSecurityPolicy(): Plugin {
  return {
    name: 'notreda-content-security-policy',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<!-- notreda:csp -->',
        `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`,
      );
    },
  };
}

/**
 * Standalone engineering preview (development shell around the engine).
 * Output goes to `dist-preview/` and is loaded by the Electron preview shell.
 */
export default defineConfig({
  root: join(projectRoot, 'src', 'preview'),
  base: './',
  publicDir: false,
  plugins: [react(), notredaLibraryAssets(), notredaContentSecurityPolicy()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
  build: {
    outDir: previewOutDir,
    emptyOutDir: true,
    assetsDir: 'bundle',
    sourcemap: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
});
