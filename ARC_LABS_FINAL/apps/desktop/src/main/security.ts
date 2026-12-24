/**
 * Electron hardening: Content Security Policy, navigation and window-open
 * restrictions, permission denial, offline network guard and IPC sender
 * verification.
 */
import type { IpcMainEvent, IpcMainInvokeEvent, Session, WebContents } from 'electron';
import { BOARD_HOST, BOARD_SCHEME } from './services/boardWeb';

export const APP_SCHEME = 'notreda';
export const APP_ORIGIN = `${APP_SCHEME}://app`;
export const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`;

/**
 * Production policy. Everything is loaded from the application origin.
 * - no inline or remote scripts, no `eval`; `'wasm-unsafe-eval'` only permits
 *   WebAssembly compilation, which the 3D asset decoders and the simulation
 *   engine are expected to need,
 * - `blob:`/`data:` only for images, fetches and workers created by modules
 *   (textures embedded in GLB files, decoder workers).
 */
export function buildContentSecurityPolicy(devServerOrigin?: string): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'none'"],
    'script-src': ["'self'", "'wasm-unsafe-eval'"],
    'style-src': ["'self'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", 'blob:', 'data:'],
    'worker-src': ["'self'", 'blob:'],
    'media-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    // The only frame of the application is the page of a simulated board.
    'frame-src': [`${BOARD_SCHEME}:`],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'frame-ancestors': ["'none'"],
  };
  if (devServerOrigin) {
    // Development only: the Vite dev server needs an inline React-refresh preamble, injected styles and a WebSocket.
    directives['script-src']?.push("'unsafe-inline'");
    directives['style-src']?.push("'unsafe-inline'");
    directives['connect-src']?.push(devServerOrigin.replace(/^http/, 'ws'));
  }
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

/** Accepts only a loopback http URL for the development server. */
export function parseDevServerUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    return url.protocol === 'http:' && loopback ? url : null;
  } catch {
    return null;
  }
}

export function isAllowedAppUrl(value: string, devServerOrigin?: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol === `${APP_SCHEME}:` && url.host === 'app') return true;
    return devServerOrigin !== undefined && url.origin === devServerOrigin;
  } catch {
    return false;
  }
}

/** Decides whether an outgoing request may leave the renderer. The application is offline by design. */
export function isRequestAllowed(value: string, devServerOrigin?: string): boolean {
  try {
    const url = new URL(value);
    if (['data:', 'blob:', 'devtools:', 'chrome-devtools:'].includes(url.protocol)) return true;
    if (url.protocol === `${APP_SCHEME}:`) return url.host === 'app';
    if (url.protocol === `${BOARD_SCHEME}:`) return url.host === BOARD_HOST;
    if (devServerOrigin) {
      const dev = new URL(devServerOrigin);
      const sameHost = url.hostname === dev.hostname && url.port === dev.port;
      return sameHost && ['http:', 'ws:'].includes(url.protocol);
    }
    return false;
  } catch {
    return false;
  }
}

export interface HardeningOptions {
  devServerOrigin?: string;
  onBlocked?(kind: 'request' | 'navigation' | 'window' | 'permission', detail: string): void;
}

/** Session-wide rules: deny all permissions but the serial ports the user chooses, block every non-application request, attach the CSP in development. */
export function hardenSession(session: Session, options: HardeningOptions): void {
  session.setPermissionRequestHandler((_contents, permission, callback) => {
    options.onBlocked?.('permission', permission);
    callback(false);
  });
  session.setPermissionCheckHandler((_contents, permission, origin) => permission === 'serial' && isAllowedAppUrl(origin, options.devServerOrigin));
  session.setSpellCheckerEnabled(false);

  session.webRequest.onBeforeRequest((details, callback) => {
    if (isRequestAllowed(details.url, options.devServerOrigin)) {
      callback({});
      return;
    }
    options.onBlocked?.('request', details.url.slice(0, 200));
    callback({ cancel: true });
  });

  if (options.devServerOrigin) {
    const policy = buildContentSecurityPolicy(options.devServerOrigin);
    session.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [policy],
          'X-Content-Type-Options': ['nosniff'],
        },
      });
    });
  }
}

/** Per-webContents rules: no navigation away from the app, no new windows, no webviews. */
export function hardenWebContents(contents: WebContents, options: HardeningOptions): void {
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedAppUrl(url, options.devServerOrigin)) {
      event.preventDefault();
      options.onBlocked?.('navigation', url.slice(0, 200));
    }
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAllowedAppUrl(url, options.devServerOrigin)) {
      event.preventDefault();
      options.onBlocked?.('navigation', url.slice(0, 200));
    }
  });
  contents.setWindowOpenHandler(({ url }) => {
    options.onBlocked?.('window', url.slice(0, 200));
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    options.onBlocked?.('window', 'webview');
  });
}

/**
 * IPC sender verification: the message must come from the main frame of the
 * application window and that frame must display the application itself.
 * `senderFrame` is read synchronously, as required by Electron.
 */
export function isTrustedSender(
  event: IpcMainInvokeEvent | IpcMainEvent,
  trusted: WebContents | undefined,
  devServerOrigin?: string,
): boolean {
  const frame = event.senderFrame;
  if (!frame || !trusted || event.sender !== trusted) return false;
  if (frame !== trusted.mainFrame) return false;
  return isAllowedAppUrl(frame.url, devServerOrigin);
}
