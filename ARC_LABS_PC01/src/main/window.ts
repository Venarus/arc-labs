import { BrowserWindow, screen } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Height of the custom title/menu bar in CSS pixels (must match `--nl-titlebar-height`). */
export const TITLE_BAR_HEIGHT = 36;
export const WINDOW_BACKGROUND = '#0b0b0c';

export interface MainWindowOptions {
  preloadFile: string;
  iconFile: string;
  stateFile: string;
  /** Keep the window off-screen and never focus it (automated tests on a developer machine). */
  offscreenTest: boolean;
  allowDevTools: boolean;
}

interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

const DEFAULT_STATE: WindowState = { width: 1440, height: 900, maximized: false };

function readWindowState(stateFile: string): WindowState {
  try {
    const parsed = JSON.parse(readFileSync(stateFile, 'utf8')) as Partial<WindowState>;
    const width = Number(parsed.width);
    const height = Number(parsed.height);
    if (!Number.isFinite(width) || !Number.isFinite(height)) return DEFAULT_STATE;
    const state: WindowState = {
      width: Math.max(1024, Math.round(width)),
      height: Math.max(640, Math.round(height)),
      maximized: parsed.maximized === true,
    };
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      const centerX = parsed.x + state.width / 2;
      const centerY = parsed.y + state.height / 2;
      const visible = screen.getAllDisplays().some(({ workArea }) => {
        return centerX >= workArea.x && centerX <= workArea.x + workArea.width && centerY >= workArea.y && centerY <= workArea.y + workArea.height;
      });
      if (visible) {
        state.x = Math.round(parsed.x);
        state.y = Math.round(parsed.y);
      }
    }
    return state;
  } catch {
    return DEFAULT_STATE;
  }
}

function writeWindowState(stateFile: string, window: BrowserWindow): void {
  try {
    const bounds = window.getNormalBounds();
    const state: WindowState = { ...bounds, maximized: window.isMaximized() };
    mkdirSync(path.dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, JSON.stringify(state), 'utf8');
  } catch {
    /* Window geometry is a convenience; failing to store it is harmless. */
  }
}

/** Creates the single application window with a locked-down renderer. */
export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const state = options.offscreenTest ? DEFAULT_STATE : readWindowState(options.stateFile);
  const window = new BrowserWindow({
    width: state.width,
    height: state.height,
    ...(options.offscreenTest ? { x: -16000, y: -16000 } : state.x !== undefined && state.y !== undefined ? { x: state.x, y: state.y } : {}),
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: WINDOW_BACKGROUND,
    title: 'NOTREDA Labs',
    ...(existsSync(options.iconFile) ? { icon: options.iconFile } : {}),
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: WINDOW_BACKGROUND, symbolColor: '#b4b6bc', height: TITLE_BAR_HEIGHT },
    ...(options.offscreenTest ? { skipTaskbar: true, focusable: false } : {}),
    webPreferences: {
      preload: options.preloadFile,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      navigateOnDragDrop: false,
      devTools: options.allowDevTools,
      backgroundThrottling: !options.offscreenTest,
    },
  });

  window.once('ready-to-show', () => {
    if (options.offscreenTest) {
      window.showInactive();
      return;
    }
    if (state.maximized) window.maximize();
    window.show();
  });

  if (!options.offscreenTest) {
    window.on('close', () => writeWindowState(options.stateFile, window));
  }

  if (options.allowDevTools) {
    window.webContents.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') window.webContents.toggleDevTools();
    });
  }
  return window;
}
