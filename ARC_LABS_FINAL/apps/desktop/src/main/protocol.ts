import { protocol } from 'electron';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { resolveExistingInside } from './services/safePath';
import { APP_SCHEME } from './security';
import { BOARD_SCHEME } from './services/boardWeb';
import { PRINT_SCHEME } from './services/printDocument';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.txt': 'text/plain; charset=utf-8',
  // Example firmware of the simulation workspace: Intel HEX and its assembly source, read as text.
  '.hex': 'text/plain; charset=utf-8',
  '.asm': 'text/plain; charset=utf-8',
};

/** Must run before the application is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
    },
    // Drawings printed to PDF are served from memory under this scheme, in their own session only.
    { scheme: PRINT_SCHEME, privileges: { standard: true, secure: true } },
    // The pages of simulated boards, answered by the simulation (see services/boardWeb.ts).
    { scheme: BOARD_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

export interface AppProtocolOptions {
  rendererDir: string;
  /** Served under `notreda://app/module-assets/...`. */
  moduleAssetsDir: string;
  contentSecurityPolicy: string;
  onRejected?(url: string, status: number): void;
}

const MODULE_ASSET_PREFIX = 'module-assets/';

function plainResponse(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' } });
}

/**
 * Serves the renderer from `notreda://app/` instead of `file://`.
 * Only GET requests for existing files inside the renderer folder (or the
 * module asset folder) are answered; every path is normalized and checked
 * against directory traversal, and every response carries the CSP.
 */
export function handleAppProtocol(options: AppProtocolOptions): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const reject = (status: number, text: string): Response => {
      options.onRejected?.(request.url.slice(0, 200), status);
      return plainResponse(status, text);
    };
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return reject(400, 'Bad request');
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return reject(405, 'Method not allowed');
    if (url.host !== 'app') return reject(404, 'Not found');

    let relative: string;
    try {
      relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    } catch {
      return reject(400, 'Bad request');
    }
    if (relative === '') relative = 'index.html';

    const isModuleAsset = relative.startsWith(MODULE_ASSET_PREFIX);
    const root = isModuleAsset ? options.moduleAssetsDir : options.rendererDir;
    const filePath = await resolveExistingInside(root, isModuleAsset ? relative.slice(MODULE_ASSET_PREFIX.length) : relative);
    if (!filePath) return reject(404, 'Not found');
    const mimeType = MIME_TYPES[path.extname(filePath).toLowerCase()];
    if (!mimeType) return reject(415, 'Unsupported media type');

    // The file is read directly from disk: no request leaves the process and
    // nothing passes through the network layer that the offline guard watches.
    let size: number;
    try {
      const info = await stat(filePath);
      if (!info.isFile()) return reject(404, 'Not found');
      size = info.size;
    } catch {
      return reject(404, 'Not found');
    }
    const headers = new Headers({
      'Content-Type': mimeType,
      'Content-Length': String(size),
      'Content-Security-Policy': options.contentSecurityPolicy,
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    });
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    const body = Readable.toWeb(createReadStream(filePath)) as unknown as ReadableStream<Uint8Array>;
    return new Response(body, { status: 200, headers });
  });
}
