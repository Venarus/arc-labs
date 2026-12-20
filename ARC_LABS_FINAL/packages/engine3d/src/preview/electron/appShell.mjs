// @ts-check
/**
 * Shared Electron shell code of the standalone preview, the end-to-end tests, the screenshot
 * script and the benchmark runner.
 *
 * Security posture
 * - The renderer is sandboxed, context isolated and has no Node.js integration.
 * - The application is served from the local `dist-preview` folder through a private
 *   `notreda://app/` scheme with path containment. No file:// access from the renderer.
 * - All http(s) / ws(s) requests are cancelled: the preview needs no network and contains no
 *   telemetry.
 * - Navigation, new windows and permission requests are denied.
 */
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, protocol, session } from 'electron';

export const APP_SCHEME = 'notreda';
export const APP_ORIGIN = `${APP_SCHEME}://app`;
export const PROJECT_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
export const PREVIEW_DIST = join(PROJECT_ROOT, 'dist-preview');

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
};

/** Must be called before `app.whenReady()`. */
export function registerAppScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true },
    },
  ]);
}

/**
 * Maps a request URL to a file inside `rootDir`, or returns null when the URL is not allowed.
 * @param {string} requestUrl
 * @param {string} rootDir
 * @returns {string | null}
 */
export function resolveAppFile(requestUrl, rootDir) {
  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== 'app') {
    return null;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) {
    return null;
  }
  const relative = normalize(pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''));
  if (relative.startsWith('..') || relative.includes(`..${sep}`) || /^[a-zA-Z]:/.test(relative)) {
    return null;
  }
  const filePath = resolve(rootDir, relative);
  if (filePath !== rootDir && !filePath.startsWith(rootDir + sep)) {
    return null;
  }
  return filePath;
}

/**
 * Serves the built preview from `rootDir` under notreda://app/.
 * @param {string} [rootDir]
 * @param {Record<string, string>} [extraHeaders] sent with every response (for example a Content-Security-Policy)
 */
export function serveApp(rootDir = PREVIEW_DIST, extraHeaders = {}) {
  const root = resolve(rootDir);
  protocol.handle(APP_SCHEME, async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    const filePath = resolveAppFile(request.url, root);
    if (!filePath) {
      return new Response('Forbidden', { status: 403 });
    }
    try {
      const info = await stat(filePath);
      if (!info.isFile()) {
        return new Response('Not Found', { status: 404 });
      }
      const body = await readFile(filePath);
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
          'content-length': String(body.byteLength),
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          ...extraHeaders,
        },
      });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });
}

/**
 * Cancels every request that would leave the machine and denies all permission requests.
 * @param {{ allowDevServer?: string | null }} [options]
 */
export function hardenSession(options = {}) {
  const allowed = options.allowDevServer ?? null;
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'ftp://*/*'] },
    (details, callback) => {
      const permitted =
        allowed !== null && (details.url.startsWith(allowed) || details.url.startsWith(allowed.replace(/^http/, 'ws')));
      callback({ cancel: !permitted });
    },
  );
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

/**
 * Creates the application window.
 *
 * `ignoreRealMouse` is for automated runs (end-to-end tests, screenshots): the window lets the
 * physical mouse pass through to whatever is behind it, so that a pointer resting on the window
 * cannot disturb a scripted run. Input injected with `webContents.sendInputEvent` still arrives.
 * `alwaysOnTop` keeps a benchmark window from being covered (covered windows may stop presenting).
 *
 * @param {{ width?: number, height?: number, show?: boolean, preload?: string | null, url?: string, query?: string, title?: string, ignoreRealMouse?: boolean, alwaysOnTop?: boolean }} [options]
 * @returns {BrowserWindow}
 */
export function createAppWindow(options = {}) {
  const preload = options.preload === undefined ? fileURLToPath(new URL('./preload.cjs', import.meta.url)) : options.preload;
  const window = new BrowserWindow({
    width: options.width ?? 1440,
    height: options.height ?? 900,
    minWidth: 960,
    minHeight: 600,
    show: options.show ?? true,
    useContentSize: true,
    backgroundColor: '#101114',
    title: options.title ?? 'NOTREDA Labs - 3B Elektronik Motoru Önizleme',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
      spellcheck: false,
      ...(preload ? { preload } : {}),
    },
  });
  const baseUrl = options.url ?? `${APP_ORIGIN}/index.html`;
  const targetUrl = options.query ? `${baseUrl}?${options.query}` : baseUrl;
  const allowedOrigin = new URL(baseUrl).origin === 'null' ? APP_ORIGIN : new URL(baseUrl).origin;

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(allowedOrigin) && !url.startsWith(APP_ORIGIN)) {
      event.preventDefault();
    }
  });
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  if (options.ignoreRealMouse) {
    window.setIgnoreMouseEvents(true);
  }
  if (options.alwaysOnTop) {
    window.setAlwaysOnTop(true);
  }
  void window.loadURL(targetUrl);
  return window;
}

/**
 * Common application setup. Resolves when Electron is ready and the app scheme is served.
 * @param {{ allowDevServer?: string | null, rootDir?: string, headers?: Record<string, string>, buildHint?: string }} [options]
 *        `rootDir` serves another build than the preview; `headers` are sent with every response.
 */
export async function prepareApp(options = {}) {
  Menu.setApplicationMenu(null);
  await app.whenReady();
  const rootDir = options.rootDir ?? PREVIEW_DIST;
  if (!existsSync(join(rootDir, 'index.html')) && !options.allowDevServer) {
    throw new Error(`Build not found in ${rootDir}. Run "${options.buildHint ?? 'npm run build:preview'}" first.`);
  }
  serveApp(rootDir, options.headers);
  hardenSession(options);
}

/**
 * Waits until the automation API of the preview is available in a window.
 * @param {BrowserWindow} window
 * @param {number} [timeoutMs]
 */
export async function waitForAutomation(window, timeoutMs = 60000) {
  const startedAt = Date.now();
  for (;;) {
    const state = await window.webContents
      .executeJavaScript(
        `(() => ({ ready: Boolean(window.__NOTREDA_AUTOMATION__ && window.__NOTREDA_AUTOMATION__.ready), failed: document.querySelector('.preview-fatal')?.textContent ?? null }))()`,
      )
      .catch(() => ({ ready: false, failed: null }));
    if (state.ready) {
      return;
    }
    if (state.failed) {
      throw new Error(`Preview failed to start: ${state.failed}`);
    }
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for the preview automation API');
    }
    await new Promise((done) => setTimeout(done, 100));
  }
}

/**
 * Evaluates an expression in the renderer and returns its JSON-serializable result.
 * @param {BrowserWindow} window
 * @param {string} expression
 */
export function evaluate(window, expression) {
  return window.webContents.executeJavaScript(`(async () => (${expression}))()`, true);
}
