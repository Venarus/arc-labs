/**
 * Arc Labs — Electron main process entry point.
 */
import { app, Menu, protocol, safeStorage, session, type BrowserWindow } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createI18n } from '@notreda/core/src/locales/index';
import { codeIn, SHARE_SCHEME } from '@notreda/core/src/core/project/shareCode';
import { IPC_EVENTS } from '@notreda/core/src/shared/ipc';
import { fetchGallery, readGallery } from '../integration/gallery/gallery';
import { resolveAppPaths } from './appPaths';
import { registerIpcHandlers, requestOpenFile, requestSharedCircuit, type IpcDependencies, type MainState } from './ipc';
import { adoptLegacyProfile, type LegacyProfileResult } from './legacyProfile';
import { handleAppProtocol, registerAppScheme } from './protocol';
import { APP_ENTRY_URL, buildContentSecurityPolicy, hardenSession, hardenWebContents, parseDevServerUrl, type HardeningOptions } from './security';
import { ArduinoTools } from './services/arduinoTools';
import { AssistantService } from './services/assistant';
import { BOARD_SCHEME, BoardWeb } from './services/boardWeb';
import { CollabService } from './services/collab';
import { DocumentHandles } from './services/documentHandles';
import { FileLogger } from './services/logger';
import { ProjectFileService } from './services/projectFileService';
import { RecentProjectsStore } from './services/recentProjects';
import { RecoveryStore } from './services/recoveryStore';
import { CircuitLibraryStore } from './services/circuitLibraryStore';
import { SampleStore } from './services/sampleStore';
import { SerialPorts } from './services/serialPorts';
import { SettingsStore } from './services/settingsStore';
import { SimulationHistoryStore } from './services/simulationHistoryStore';
import { createMainWindow } from './window';

declare const __NOTREDA_E2E__: boolean;
declare const __APP_VERSION__: string;

/** Version from package.json, fixed at build time (independent of how Electron was launched). */
const appVersion = __APP_VERSION__;

function readProcessStart(): number | null {
  try {
    return process.getCreationTime();
  } catch {
    return null;
  }
}

const processStartMs = readProcessStart();
const sinceStart = (): number | null => (processStartMs === null ? null : Math.round(Date.now() - processStartMs));

app.setName('Arc Labs');
const paths = resolveAppPaths();
// Test builds only: the tests of the shell bring their own sample projects.
if (__NOTREDA_E2E__ && process.env.NOTREDA_E2E_SAMPLES_DIR && path.isAbsolute(process.env.NOTREDA_E2E_SAMPLES_DIR)) {
  paths.samplesDir = path.normalize(process.env.NOTREDA_E2E_SAMPLES_DIR);
}
mkdirSync(paths.userData, { recursive: true });
// The installed product only: the first start under the new name takes over the profile of the old one.
const usesStandardProfile = app.isPackaged && !(process.env.NOTREDA_USER_DATA_DIR && path.isAbsolute(process.env.NOTREDA_USER_DATA_DIR));
const legacyProfile: LegacyProfileResult | null = usesStandardProfile ? adoptLegacyProfile(paths.userData, app.getPath('appData')) : null;
app.setPath('userData', paths.userData);
app.setPath('sessionData', path.join(paths.userData, 'session'));

const e2e = __NOTREDA_E2E__;
// Automated tests on a developer machine keep the window off-screen and unfocused (never in packaged builds).
const offscreenTest = !app.isPackaged && process.env.NOTREDA_E2E_OFFSCREEN === '1';
const devServer = app.isPackaged ? null : parseDevServerUrl(process.env.NOTREDA_DEV_SERVER_URL);
const devServerOrigin = devServer?.origin;

const logger = new FileLogger({
  directory: paths.logs,
  mirrorToConsole: !app.isPackaged,
  minLevel: app.isPackaged ? 'info' : 'debug',
});

process.on('uncaughtException', (error) => {
  logger.error('main', `Uncaught exception: ${error.stack ?? error.message}`);
});
process.on('unhandledRejection', (reason) => {
  logger.error('main', `Unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`);
});

if (legacyProfile?.source) {
  logger.info('main', `Settings of the earlier installation were taken over from ${legacyProfile.source}: ${legacyProfile.copied.join(', ') || 'nothing'}`);
  for (const problem of legacyProfile.problems) logger.warn('main', `Not taken over from the earlier installation: ${problem}`);
}

const settingsStore = new SettingsStore(paths.settingsFile);
const loadedSettings = settingsStore.loadSync();
if (loadedSettings.corruptBackupPath) {
  logger.warn('settings', `The settings file was unreadable and has been moved to ${path.basename(loadedSettings.corruptBackupPath)}; defaults are used`);
}
const hardwareAcceleration = loadedSettings.settings.performance.hardwareAcceleration;
if (!hardwareAcceleration) app.disableHardwareAcceleration();

// Offline by design: no background network activity of the embedded browser engine.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
if (offscreenTest) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

registerAppScheme();
app.enableSandbox();

const state: MainState = {
  dirty: false,
  closeConfirmed: false,
  rendererReady: false,
  pendingOpen: new Map(),
  pendingShared: null,
  startup: { processStartMs, appReadyMs: null, windowReadyMs: null },
};

let mainWindow: BrowserWindow | null = null;
let lastRendererRestart = 0;
let logsFlushed = false;

const hardening: HardeningOptions = {
  ...(devServerOrigin ? { devServerOrigin } : {}),
  onBlocked: (kind, detail) => logger.warn('security', `Blocked ${kind}: ${detail}`),
};

/** The frame with the page of a simulated board asks the window, which runs the simulation. */
const boardWeb = new BoardWeb((request) => {
  if (!mainWindow || !state.rendererReady) return false;
  mainWindow.webContents.send(IPC_EVENTS.boardWebRequest, request);
  return true;
});

// Test builds only: a script in place of the tools of Arduino, which are not on every computer.
const actedTools = __NOTREDA_E2E__ ? process.env.NOTREDA_E2E_ARDUINO_CLI : undefined;
const arduino = actedTools
  ? new ArduinoTools(
      paths.boardBuilds,
      () => actedTools,
      ((script: string, args: string[], options: object) => spawn(process.execPath, [script, ...args], { ...options, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })) as typeof spawn,
    )
  : new ArduinoTools(paths.boardBuilds);
const actedGallery = __NOTREDA_E2E__ ? process.env.NOTREDA_E2E_GALLERY : undefined;
const collab = new CollabService((event) => mainWindow?.webContents.send(IPC_EVENTS.collab, event), undefined, offscreenTest ? '127.0.0.1' : undefined);
const serialPorts = new SerialPorts((ports) => mainWindow?.webContents.send(IPC_EVENTS.serialPorts, ports));

const dependencies: IpcDependencies = {
  getWindow: () => mainWindow,
  boardWeb,
  assistant: new AssistantService(paths.assistantFile, safeStorage),
  arduino,
  serialPorts,
  collab,
  gallery: async () => (actedGallery ? readGallery(JSON.parse(readFileSync(actedGallery, 'utf8'))) : fetchGallery()),
  paths,
  logger,
  settings: settingsStore,
  recents: new RecentProjectsStore(paths.recentFile),
  recovery: new RecoveryStore(paths.recovery),
  history: new SimulationHistoryStore(paths.simulationHistory),
  samples: new SampleStore(paths.samplesDir),
  circuits: new CircuitLibraryStore(paths.circuitsDir),
  projectFiles: new ProjectFileService(appVersion),
  appVersion,
  handles: new DocumentHandles(),
  i18n: createI18n(loadedSettings.settings.language),
  state,
  ...(devServerOrigin ? { devServerOrigin } : {}),
  e2e,
  offscreenTest,
  hardwareAcceleration,
};

/** Finds a project file passed on a command line (file association, drag onto the executable). */
function findProjectArgument(argv: readonly string[], workingDirectory: string): string | null {
  for (const argument of argv.slice(1).reverse()) {
    if (argument.startsWith('-') || !ProjectFileService.hasProjectExtension(argument)) continue;
    const candidate = path.resolve(workingDirectory, argument);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** The circuit of an `arclabs://` link on a command line: Windows starts the application with it. */
function findSharedCircuit(argv: readonly string[]): string | null {
  const link = argv.slice(1).find((argument) => argument.startsWith(`${SHARE_SCHEME}://`));
  return link ? codeIn(link) : null;
}

function openMainWindow(): void {
  const window = createMainWindow({
    preloadFile: paths.preloadFile,
    iconFile: paths.iconFile,
    stateFile: paths.windowStateFile,
    offscreenTest,
    allowDevTools: !app.isPackaged,
  });
  mainWindow = window;

  window.once('ready-to-show', () => {
    state.startup.windowReadyMs = sinceStart();
    logger.info('startup', `Window ready after ${state.startup.windowReadyMs ?? '?'} ms (app ready after ${state.startup.appReadyMs ?? '?'} ms)`);
  });

  // Unsaved work: ask the renderer first; it answers with `confirmClose`.
  window.on('close', (event) => {
    if (state.closeConfirmed || !state.dirty || !state.rendererReady) return;
    event.preventDefault();
    window.webContents.send(IPC_EVENTS.closeRequested);
  });
  window.on('closed', () => {
    mainWindow = null;
  });
  window.on('enter-full-screen', () => window.webContents.send(IPC_EVENTS.fullScreenChanged, true));
  window.on('leave-full-screen', () => window.webContents.send(IPC_EVENTS.fullScreenChanged, false));
  window.on('unresponsive', () => {
    logger.warn('main', 'The window became unresponsive');
    state.rendererReady = false;
  });
  window.on('responsive', () => {
    state.rendererReady = true;
  });

  window.webContents.on('render-process-gone', (_event, details) => {
    logger.error('main', `Renderer process gone: ${details.reason} (exit code ${details.exitCode})`);
    state.rendererReady = false;
    state.dirty = false;
    const now = Date.now();
    if (details.reason !== 'clean-exit' && now - lastRendererRestart > 60_000 && !window.isDestroyed()) {
      // Reload once; unsaved work is offered again through the recovery snapshot.
      lastRendererRestart = now;
      window.reload();
    }
  });
  window.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame) logger.error('main', `Failed to load ${url}: ${description} (${code})`);
  });

  // Test builds only: the tests of the shell start it without the adapters of the modules.
  const entry = e2e && process.env.NOTREDA_E2E_SHELL_ONLY === '1' ? `${APP_ENTRY_URL}?shell-only=1` : APP_ENTRY_URL;
  void window.loadURL(devServer ? devServer.toString() : entry);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv, workingDirectory) => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!offscreenTest) mainWindow.focus();
    const file = findProjectArgument(argv, workingDirectory);
    if (file) requestOpenFile(dependencies, file);
    const code = findSharedCircuit(argv);
    if (code) requestSharedCircuit(dependencies, code);
  });

  app.on('web-contents-created', (_event, contents) => hardenWebContents(contents, hardening));

  app.on('child-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') logger.error('main', `Child process gone: ${details.type} ${details.reason}`);
  });

  app.on('window-all-closed', () => {
    collab.leave();
    app.quit();
  });

  app.on('will-quit', (event) => {
    if (logsFlushed) return;
    event.preventDefault();
    logsFlushed = true;
    logger.info('main', 'Application exiting');
    void logger.flush().finally(() => app.quit());
  });

  void app.whenReady().then(() => {
    state.startup.appReadyMs = sinceStart();
    logger.info(
      'startup',
      `Arc Labs ${appVersion} — Electron ${process.versions.electron ?? '?'}, Chromium ${process.versions.chrome ?? '?'}, Node ${process.versions.node}; ` +
        `packaged=${app.isPackaged}, gpu=${hardwareAcceleration}, data=${paths.userData}`,
    );
    Menu.setApplicationMenu(null);
    handleAppProtocol({
      rendererDir: paths.rendererDir,
      moduleAssetsDir: paths.moduleAssetsDir,
      contentSecurityPolicy: buildContentSecurityPolicy(),
      onRejected: (url, status) => logger.warn('protocol', `Rejected ${url} (${status})`),
    });
    protocol.handle(BOARD_SCHEME, (request) => boardWeb.handle(request));
    hardenSession(session.defaultSession, hardening);
    serialPorts.attach(session.defaultSession);
    registerIpcHandlers(dependencies);
    openMainWindow();
    const file = findProjectArgument(process.argv, process.cwd());
    if (file) requestOpenFile(dependencies, file);
    const code = findSharedCircuit(process.argv);
    if (code) requestSharedCircuit(dependencies, code);
    // Links with a circuit open the installed application; a development run leaves the system as it is.
    if (app.isPackaged) app.setAsDefaultProtocolClient(SHARE_SCHEME);
    // The circuit library is read once, in the background (the welcome screen asks for the same
    // index): the log then says what this installation carries, and a package that lost the
    // library is noticed instead of showing an empty browser without a word.
    void dependencies.circuits.index().then((index) => {
      if (index.circuits.length > 0) logger.info('circuits', `Circuit library: ${index.circuits.length} circuits in ${index.categories.length} categories`);
      else logger.warn('circuits', `Circuit library: not found or not in the expected form (${paths.circuitsDir})`);
    });
  });
}
