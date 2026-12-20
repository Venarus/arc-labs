/**
 * Serves the built preview application (dist-preview) through the privileged
 * custom scheme notreda://app/. Compared with file:// this gives the page a
 * real origin (ES modules, module workers and fetch work) and lets the main
 * process refuse every path outside the build directory.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SCHEME = 'notreda';
const HOST = 'app';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
};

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
  "form-action 'none'",
].join('; ');

/** Must run before app "ready". */
function registerScheme(protocol) {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  ]);
}

/** Maps a request URL to a file inside `root`, or null when it is not allowed. */
function resolveRequest(root, requestUrl) {
  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${SCHEME}:` || url.host !== HOST) {
    return null;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0')) {
    return null;
  }
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const base = path.resolve(root);
  const target = path.resolve(base, relative);
  const back = path.relative(base, target);
  if (back === '' || back.startsWith('..') || path.isAbsolute(back)) {
    return null;
  }
  return target;
}

/**
 * Must run after app "ready". `observe` (optional) is called with the path of
 * every file that is about to be served; the automated tests use it to see
 * when a chunk is actually requested.
 */
function handleScheme(protocol, root, observe) {
  protocol.handle(SCHEME, async (request) => {
    const file = resolveRequest(root, request.url);
    if (!file) {
      return new Response('Forbidden', { status: 403 });
    }
    if (typeof observe === 'function') {
      observe(file);
    }
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
          'Content-Security-Policy': CONTENT_SECURITY_POLICY,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

module.exports = { SCHEME, HOST, CONTENT_SECURITY_POLICY, registerScheme, handleScheme, resolveRequest, APP_URL: `${SCHEME}://${HOST}/index.html` };
