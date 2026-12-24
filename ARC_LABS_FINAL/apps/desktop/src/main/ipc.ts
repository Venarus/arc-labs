/**
 * IPC handlers. Every handler
 *   1. verifies the sender (main frame of the application window),
 *   2. validates its payload (the renderer is treated as untrusted),
 *   3. returns a structured `Result` — exceptions never cross the boundary.
 * File system paths are chosen in native dialogs or come from main-owned
 * lists; the renderer only passes opaque handles and ids.
 */
import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { isValidId } from '@notreda/core/src/core/ids';
import type { CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import { loadProjectFromValue, MAX_PROJECT_FILE_BYTES } from '@notreda/core/src/core/project/serialization';
import type { AppI18n } from '@notreda/core/src/locales/index';
import { CONTRACT_VERSION, LEGACY_PROJECT_FILE_EXTENSIONS, PROJECT_FILE_EXTENSION } from '@notreda/shared';
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  LOG_LEVELS,
  type AppInfo,
  type AppMetrics,
  type AssistantProvider,
  type ExportedDrawing,
  type ExportedFile,
  type GalleryEntry,
  type ImportedFile,
  type LogLevel,
  type OpenedProject,
  type RecentProject,
  type RecoveryEntry,
  type SampleInfo,
  type SavedProject,
} from '@notreda/core/src/shared/ipc';
import { AppError, fail, ok, toErrorInfo, type Result } from '@notreda/core/src/shared/result';
import type { AppSettings } from '@notreda/core/src/shared/settings';
import type { AppPaths } from './appPaths';
import { isTrustedSender } from './security';
import { writeFileAtomic } from './services/atomicFile';
import { DrawingPdfRenderer, validatePdfPages, type PdfPage } from './services/drawingPdf';
import { isHandle, type DocumentHandles } from './services/documentHandles';
import type { ArduinoTools } from './services/arduinoTools';
import { AssistantError, type AssistantService } from './services/assistant';
import type { BoardWeb } from './services/boardWeb';
import { CollabError, type CollabService } from './services/collab';
import type { FileLogger } from './services/logger';
import { ProjectFileService, readTextFileLimited } from './services/projectFileService';
import type { RecentProjectsStore } from './services/recentProjects';
import type { RecoveryStore } from './services/recoveryStore';
import type { CircuitLibraryStore } from './services/circuitLibraryStore';
import type { SampleStore } from './services/sampleStore';
import { shopSearchUrl } from '@notreda/core/src/shared/shops';
import { sanitizeFileName } from './services/safePath';
import { GalleryError, isSubmissionUrl } from '../integration/gallery/gallery';
import type { SerialPorts } from './services/serialPorts';
import type { SettingsStore } from './services/settingsStore';
import type { SimulationHistoryStore } from './services/simulationHistoryStore';
import type { SimulationRunRecord } from '@notreda/core/src/core/simulation/history';

declare const __NOTREDA_E2E__: boolean;

export interface MainState {
  dirty: boolean;
  closeConfirmed: boolean;
  rendererReady: boolean;
  /** Files passed on the command line / by a second instance, waiting for the renderer. */
  pendingOpen: Map<string, string>;
  /** The circuit of a link that started the application. */
  pendingShared: string | null;
  startup: { processStartMs: number | null; appReadyMs: number | null; windowReadyMs: number | null };
}

export interface IpcDependencies {
  getWindow(): BrowserWindow | null;
  appVersion: string;
  paths: AppPaths;
  logger: FileLogger;
  settings: SettingsStore;
  recents: RecentProjectsStore;
  recovery: RecoveryStore;
  history: SimulationHistoryStore;
  samples: SampleStore;
  circuits: CircuitLibraryStore;
  projectFiles: ProjectFileService;
  handles: DocumentHandles;
  i18n: AppI18n;
  boardWeb: BoardWeb;
  assistant: AssistantService;
  arduino: ArduinoTools;
  serialPorts: SerialPorts;
  collab: CollabService;
  gallery(): Promise<GalleryEntry[]>;
  state: MainState;
  devServerOrigin?: string;
  e2e: boolean;
  offscreenTest: boolean;
  hardwareAcceleration: boolean;
}

const MAX_EXPORT_BYTES = 256 * 1024 * 1024;
const EXTENSION_EXPRESSION = /^[a-z0-9]{1,10}$/;

const invalid = (message: string): AppError => new AppError('INVALID_ARGUMENT', message);

function asRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid(`${what} must be an object`);
  return value as Record<string, unknown>;
}

function projectNameOf(document: unknown): string {
  const name = (document as { name?: unknown } | null)?.name;
  return typeof name === 'string' ? name : '';
}

/** Queues a project file for the renderer and notifies it when it is ready. */
export function requestOpenFile(deps: IpcDependencies, filePath: string): void {
  if (!ProjectFileService.hasProjectExtension(filePath) || !path.isAbsolute(filePath) || !existsSync(filePath)) return;
  const token = randomBytes(12).toString('hex');
  deps.state.pendingOpen.set(token, filePath);
  if (deps.state.rendererReady) deps.getWindow()?.webContents.send(IPC_EVENTS.openFileRequested, token);
}

/** Hands the circuit of a link to the window, or keeps it until the window is there. */
export function requestSharedCircuit(deps: IpcDependencies, code: string): void {
  if (deps.state.rendererReady) deps.getWindow()?.webContents.send(IPC_EVENTS.sharedCircuit, code);
  else deps.state.pendingShared = code;
}

export function registerIpcHandlers(deps: IpcDependencies): void {
  const { logger, state } = deps;
  let lastDirectory: string | null = null;
  let logWindowStart = 0;
  let logWindowCount = 0;

  const trusted = (event: IpcMainInvokeEvent | IpcMainEvent): boolean =>
    isTrustedSender(event, deps.getWindow()?.webContents, deps.devServerOrigin);

  const handle = <T>(channel: string, handler: (payload: unknown) => Promise<T> | T): void => {
    ipcMain.handle(channel, async (event, payload: unknown): Promise<Result<T>> => {
      if (!trusted(event)) {
        logger.warn('ipc', `Rejected ${channel}: untrusted sender`);
        return fail('IPC_FORBIDDEN', 'The sender is not the application window');
      }
      try {
        return ok(await handler(payload));
      } catch (error) {
        const info = toErrorInfo(error);
        logger[info.code === 'UNKNOWN' ? 'error' : 'warn']('ipc', `${channel} failed: ${info.code} ${info.message}`);
        return { ok: false, error: info };
      }
    });
  };

  const listen = (channel: string, handler: (payload: unknown) => void): void => {
    ipcMain.on(channel, (event, payload: unknown) => {
      if (!trusted(event)) {
        logger.warn('ipc', `Rejected ${channel}: untrusted sender`);
        return;
      }
      try {
        handler(payload);
      } catch (error) {
        logger.warn('ipc', `${channel} failed: ${toErrorInfo(error).message}`);
      }
    });
  };

  const requireWindow = (): BrowserWindow => {
    const window = deps.getWindow();
    if (!window) throw new AppError('UNKNOWN', 'The application window is not available');
    return window;
  };

  const dialogDirectory = (): string => (lastDirectory && existsSync(lastDirectory) ? lastDirectory : app.getPath('documents'));
  const projectFilters = (): Electron.FileFilter[] => [
    { name: deps.i18n.t('dialogs.projectFileFilter'), extensions: [PROJECT_FILE_EXTENSION, ...LEGACY_PROJECT_FILE_EXTENSIONS] },
    { name: deps.i18n.t('dialogs.allFilesFilter'), extensions: ['*'] },
  ];

  const openProjectFile = async (filePath: string): Promise<OpenedProject> => {
    const loaded = await deps.projectFiles.read(filePath);
    lastDirectory = path.dirname(filePath);
    await deps.recents.add(filePath, loaded.project.name).catch((error: unknown) => {
      logger.warn('recent', `Could not update the recent list: ${toErrorInfo(error).message}`);
    });
    logger.info('project', `Opened ${path.basename(filePath)} (${loaded.bytes} bytes, ${loaded.report.integrityIssues.length} finding(s))`);
    return {
      handle: deps.handles.create(filePath),
      document: loaded.project,
      filePath,
      fileName: path.basename(filePath),
      issues: loaded.report.integrityIssues,
      ...(loaded.migratedFrom ? { migratedFrom: loaded.migratedFrom } : {}),
    };
  };

  /* ---------------------------- application ---------------------------- */

  handle<AppInfo>(IPC_CHANNELS.appGetInfo, () => ({
    name: app.getName(),
    version: deps.appVersion,
    contractVersion: CONTRACT_VERSION,
    isPackaged: app.isPackaged,
    e2e: deps.e2e,
    platform: process.platform,
    arch: process.arch,
    osVersion: process.getSystemVersion(),
    versions: {
      electron: process.versions.electron ?? '',
      chrome: process.versions.chrome ?? '',
      node: process.versions.node,
      v8: process.versions.v8,
    },
    systemLocale: app.getLocale(),
    hardwareAcceleration: deps.hardwareAcceleration,
    userDataPath: deps.paths.userData,
    startup: { appReadyMs: state.startup.appReadyMs, windowReadyMs: state.startup.windowReadyMs },
  }));

  handle<AppMetrics>(IPC_CHANNELS.appGetMetrics, () => {
    const metrics = app.getAppMetrics();
    let memoryKilobytes = 0;
    let cpuPercent = 0;
    for (const metric of metrics) {
      memoryKilobytes += metric.memory.workingSetSize;
      cpuPercent += metric.cpu.percentCPUUsage;
    }
    return { timestamp: Date.now(), memoryBytes: memoryKilobytes * 1024, cpuPercent, processCount: metrics.length };
  });

  listen(IPC_CHANNELS.appRendererReady, (payload) => {
    // A window that was loaded anew has forgotten who it worked with.
    deps.collab.leave();
    const firstRenderMs = Number(asRecord(payload, 'report').firstRenderMs);
    if (!state.rendererReady) {
      state.rendererReady = true;
      logger.info('startup', `Renderer ready (first render at ${Number.isFinite(firstRenderMs) ? Math.round(firstRenderMs) : '?'} ms of page time)`);
      for (const token of state.pendingOpen.keys()) deps.getWindow()?.webContents.send(IPC_EVENTS.openFileRequested, token);
      if (state.pendingShared) deps.getWindow()?.webContents.send(IPC_EVENTS.sharedCircuit, state.pendingShared);
      state.pendingShared = null;
    }
  });

  listen(IPC_CHANNELS.appSetDocumentState, (payload) => {
    const record = asRecord(payload, 'state');
    state.dirty = record.dirty === true;
    const title = typeof record.title === 'string' ? record.title.slice(0, 200) : '';
    deps.getWindow()?.setTitle(title ? `${title}${state.dirty ? ' •' : ''} — Arc Labs` : 'Arc Labs');
  });

  listen(IPC_CHANNELS.appConfirmClose, () => {
    state.closeConfirmed = true;
    deps.getWindow()?.close();
  });

  listen(IPC_CHANNELS.appQuit, () => {
    deps.getWindow()?.close();
  });

  listen(IPC_CHANNELS.boardWebAnswer, (payload) => deps.boardWeb.answer(payload));

  /* ---------------------------- others ---------------------------- */

  const shared = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (error) {
      if (error instanceof CollabError || error instanceof GalleryError) throw new AppError('SHARING_FAILED', error.message, [error.code]);
      throw error;
    }
  };
  handle(IPC_CHANNELS.galleryList, () => shared(deps.gallery()));
  handle(IPC_CHANNELS.gallerySubmit, async (payload) => {
    if (!isSubmissionUrl(payload)) throw invalid('Not the form of the gallery');
    if (!__NOTREDA_E2E__) await shell.openExternal(payload);
    return true;
  });
  handle(IPC_CHANNELS.collabOpen, () => shared(deps.collab.open()));
  handle(IPC_CHANNELS.collabJoin, async (payload) => {
    const { address, code } = asRecord(payload, 'invitation');
    if (typeof address !== 'string' || typeof code !== 'string') throw invalid('Incomplete invitation');
    await shared(deps.collab.join(address, code));
    return true;
  });
  listen(IPC_CHANNELS.collabSend, (payload) => {
    const { text, to, except } = asRecord(payload, 'message');
    if (typeof text === 'string') deps.collab.send(text, typeof to === 'number' ? to : null, typeof except === 'number' ? except : null);
  });
  listen(IPC_CHANNELS.collabLeave, () => deps.collab.leave());

  /* ---------------------------- real boards ---------------------------- */

  const tell = (text: string): void => deps.getWindow()?.webContents.send(IPC_EVENTS.boardOutput, text);
  handle(IPC_CHANNELS.boardTools, () => deps.arduino.state());
  handle(IPC_CHANNELS.boardBuild, (payload) => {
    const { board, source, headers, offset, port } = asRecord(payload, 'build');
    if (typeof board !== 'string' || typeof source !== 'string' || (port !== null && typeof port !== 'string')) throw invalid('Incomplete build');
    const files = Object.entries(asRecord(headers, 'headers')).map(([name, text]) => [name, String(text)] as const);
    return deps.arduino.build({ board, source, port, headers: Object.fromEntries(files), offset: typeof offset === 'number' ? offset : 0 }, tell);
  });
  handle(IPC_CHANNELS.boardInstall, (payload) => {
    const { kind, name } = asRecord(payload, 'package');
    if ((kind !== 'library' && kind !== 'core') || typeof name !== 'string') throw invalid('Unknown package');
    return deps.arduino.install(kind, name, tell);
  });
  listen(IPC_CHANNELS.boardStop, () => deps.arduino.stop());
  listen(IPC_CHANNELS.boardChoosePort, (payload) => deps.serialPorts.choose(payload));

  /* ---------------------------- assistant ---------------------------- */

  const withReason = async <T>(work: Promise<T> | T): Promise<T> => {
    try {
      return await work;
    } catch (error) {
      if (error instanceof AssistantError) throw new AppError('ASSISTANT_FAILED', error.message, [error.code]);
      throw error;
    }
  };
  handle(IPC_CHANNELS.assistantState, () => deps.assistant.state());
  handle(IPC_CHANNELS.assistantSave, (payload) => {
    const { enabled, provider, baseUrl, model, key } = asRecord(payload, 'settings');
    if (typeof baseUrl !== 'string' || typeof model !== 'string' || (key !== undefined && typeof key !== 'string')) throw invalid('Incomplete settings');
    return withReason(deps.assistant.save({ enabled: enabled === true, provider: provider as AssistantProvider, baseUrl, model, ...(key === undefined ? {} : { key }) }));
  });
  handle(IPC_CHANNELS.assistantModels, () => withReason(deps.assistant.models()));
  handle(IPC_CHANNELS.assistantAsk, (payload) => {
    const { system, text, image } = asRecord(payload, 'question');
    if (typeof system !== 'string' || typeof text !== 'string') throw invalid('Incomplete question');
    const picture = image === undefined ? null : asRecord(image, 'image');
    return withReason(deps.assistant.ask({ system, text, ...(picture ? { image: { type: String(picture.type), data: String(picture.data) } } : {}) }));
  });
  listen(IPC_CHANNELS.assistantStop, () => deps.assistant.stop());

  handle<boolean>(IPC_CHANNELS.appSearchShop, async (payload) => {
    const request = (payload ?? {}) as { shop?: unknown; query?: unknown };
    const url = shopSearchUrl(request.shop, request.query);
    if (!url) throw invalid('Unknown shop or empty query');
    // Automated tests must not open the browser of the developer.
    if (!__NOTREDA_E2E__) await shell.openExternal(url);
    return true;
  });

  handle<boolean>(IPC_CHANNELS.windowSetFullScreen, (payload) => {
    if (typeof payload !== 'boolean') throw invalid('fullScreen must be a boolean');
    const window = requireWindow();
    // Automated tests keep the window off-screen; real fullscreen would cover the developer's monitor.
    if (!deps.offscreenTest) window.setFullScreen(payload);
    return window.isFullScreen();
  });

  /* ------------------------------ projects ------------------------------ */

  handle<OpenedProject | null>(IPC_CHANNELS.projectOpen, async () => {
    const result = await dialog.showOpenDialog(requireWindow(), {
      title: deps.i18n.t('dialogs.openTitle'),
      defaultPath: dialogDirectory(),
      properties: ['openFile'],
      filters: projectFilters(),
    });
    const filePath = result.filePaths[0];
    if (result.canceled || !filePath) return null;
    return openProjectFile(filePath);
  });

  handle<OpenedProject>(IPC_CHANNELS.projectOpenRecent, async (payload) => {
    if (typeof payload !== 'string' || !/^[0-9a-f]{20}$/.test(payload)) throw invalid('Invalid recent project id');
    const filePath = await deps.recents.pathFor(payload);
    if (!filePath) throw new AppError('RECENT_NOT_FOUND', 'The entry is not in the recent projects list');
    return openProjectFile(filePath);
  });

  handle<OpenedProject>(IPC_CHANNELS.projectOpenPending, async (payload) => {
    if (typeof payload !== 'string' || !/^[0-9a-f]{24}$/.test(payload)) throw invalid('Invalid open token');
    const filePath = state.pendingOpen.get(payload);
    state.pendingOpen.delete(payload);
    if (!filePath) throw new AppError('FILE_NOT_FOUND', 'The requested file is no longer pending');
    return openProjectFile(filePath);
  });

  handle<SavedProject | null>(IPC_CHANNELS.projectSave, async (payload) => {
    const request = asRecord(payload, 'request');
    if (request.handle !== null && !isHandle(request.handle)) throw invalid('Invalid document handle');
    if (typeof request.saveAs !== 'boolean') throw invalid('saveAs must be a boolean');
    if (typeof request.document !== 'object' || request.document === null) throw invalid('document must be an object');
    const silent = request.silent === true;
    const known = request.handle ? deps.handles.resolve(request.handle) : undefined;
    if (request.handle && !known && !request.saveAs) {
      throw new AppError('PROJECT_HANDLE_UNKNOWN', 'The document handle is not known to the main process');
    }

    let filePath = known;
    let handleId = known ? (request.handle as string) : null;
    if (request.saveAs || !filePath) {
      if (silent) throw new AppError('PROJECT_HANDLE_UNKNOWN', 'The project has no file yet');
      const suggested = `${sanitizeFileName(projectNameOf(request.document))}.${PROJECT_FILE_EXTENSION}`;
      const result = await dialog.showSaveDialog(requireWindow(), {
        title: deps.i18n.t('dialogs.saveTitle'),
        defaultPath: path.join(known ? path.dirname(known) : dialogDirectory(), suggested),
        filters: projectFilters(),
      });
      if (result.canceled || !result.filePath) return null;
      filePath = ProjectFileService.withProjectExtension(result.filePath);
      handleId = null;
    }

    const settings: AppSettings = deps.settings.get();
    const outcome = await deps.projectFiles.write(filePath, request.document, { backup: settings.backupOnSave });
    lastDirectory = path.dirname(filePath);
    handleId ??= deps.handles.create(filePath);
    const document = request.document as { id?: unknown; name?: unknown };
    await deps.recents.add(filePath, projectNameOf(document)).catch(() => undefined);
    if (isValidId(document.id)) await deps.recovery.discard(document.id);
    logger.info('project', `Saved ${path.basename(filePath)} (${outcome.bytes} bytes${silent ? ', autosave' : ''})`);
    return { handle: handleId, filePath, fileName: path.basename(filePath), savedAt: outcome.savedAt, bytes: outcome.bytes };
  });

  listen(IPC_CHANNELS.projectRelease, (payload) => {
    if (isHandle(payload)) deps.handles.release(payload);
  });

  handle<ImportedFile | null>(IPC_CHANNELS.projectImport, async (payload) => {
    if (!Array.isArray(payload) || payload.length === 0 || payload.length > 20 || !payload.every((entry) => typeof entry === 'string' && EXTENSION_EXPRESSION.test(entry))) {
      throw invalid('extensions must be a list of file extensions');
    }
    const result = await dialog.showOpenDialog(requireWindow(), {
      title: deps.i18n.t('dialogs.importTitle'),
      defaultPath: dialogDirectory(),
      properties: ['openFile'],
      filters: [{ name: deps.i18n.t('dialogs.importTitle'), extensions: payload as string[] }],
    });
    const filePath = result.filePaths[0];
    if (result.canceled || !filePath) return null;
    const extension = path.extname(filePath).slice(1).toLowerCase();
    if (!(payload as string[]).includes(extension)) throw new AppError('FILE_TYPE_UNSUPPORTED', `.${extension} files cannot be imported`);
    const { text } = await readTextFileLimited(filePath);
    lastDirectory = path.dirname(filePath);
    logger.info('project', `Read ${path.basename(filePath)} for import`);
    return { fileName: path.basename(filePath), extension, text };
  });

  // A project file chosen for comparison is read, never opened: the open project stays as it is.
  handle<ImportedFile | null>(IPC_CHANNELS.projectCompareRead, async () => {
    const result = await dialog.showOpenDialog(requireWindow(), {
      title: deps.i18n.t('dialogs.compareTitle'),
      defaultPath: dialogDirectory(),
      properties: ['openFile'],
      filters: projectFilters(),
    });
    const filePath = result.filePaths[0];
    if (result.canceled || !filePath) return null;
    if (!ProjectFileService.hasProjectExtension(filePath)) throw new AppError('FILE_TYPE_UNSUPPORTED', `${path.basename(filePath)} is not a project file`);
    const { text } = await readTextFileLimited(filePath);
    lastDirectory = path.dirname(filePath);
    logger.info('project', `Read ${path.basename(filePath)} for comparison`);
    return { fileName: path.basename(filePath), extension: path.extname(filePath).slice(1).toLowerCase(), text };
  });

  handle<ExportedFile | null>(IPC_CHANNELS.projectExport, async (payload) => {
    const request = asRecord(payload, 'request');
    const { suggestedName, extension, formatLabel, content } = request;
    if (typeof suggestedName !== 'string' || typeof formatLabel !== 'string') throw invalid('suggestedName and formatLabel must be strings');
    if (typeof extension !== 'string' || !EXTENSION_EXPRESSION.test(extension)) throw invalid('Invalid file extension');
    if (typeof content !== 'string' && !(content instanceof Uint8Array)) throw invalid('content must be text or bytes');
    const size = typeof content === 'string' ? Buffer.byteLength(content, 'utf8') : content.byteLength;
    if (size > MAX_EXPORT_BYTES) throw new AppError('FILE_TOO_LARGE', 'The export exceeds the maximum size');
    const result = await dialog.showSaveDialog(requireWindow(), {
      title: deps.i18n.t('dialogs.exportTitle'),
      defaultPath: path.join(dialogDirectory(), `${sanitizeFileName(suggestedName, 'disa-aktarim')}.${extension}`),
      filters: [{ name: formatLabel.slice(0, 100), extensions: [extension] }],
    });
    if (result.canceled || !result.filePath) return null;
    const filePath = path.extname(result.filePath).toLowerCase() === `.${extension}` ? result.filePath : `${result.filePath}.${extension}`;
    const { bytes } = await writeFileAtomic(filePath, content);
    lastDirectory = path.dirname(filePath);
    logger.info('project', `Exported ${path.basename(filePath)} (${bytes} bytes)`);
    return { filePath, bytes };
  });

  /* ------------------------------ drawings ------------------------------ */

  const pdfRenderer = new DrawingPdfRenderer((url) => logger.warn('security', `Blocked request of the drawing printer: ${url}`));
  handle<ExportedDrawing | null>(IPC_CHANNELS.drawingExportPdf, async (payload) => {
    const request = asRecord(payload, 'request');
    const { suggestedName, title } = request;
    if (typeof suggestedName !== 'string' || typeof title !== 'string') throw invalid('suggestedName and title must be strings');
    let pages: PdfPage[];
    try {
      pages = validatePdfPages(request.pages);
    } catch (error) {
      throw invalid(error instanceof Error ? error.message : 'Invalid drawing');
    }
    const result = await dialog.showSaveDialog(requireWindow(), {
      title: deps.i18n.t('dialogs.exportTitle'),
      defaultPath: path.join(dialogDirectory(), `${sanitizeFileName(suggestedName, 'cizim')}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const filePath = path.extname(result.filePath).toLowerCase() === '.pdf' ? result.filePath : `${result.filePath}.pdf`;
    const started = Date.now();
    const pdf = await pdfRenderer.render(pages, title.slice(0, 200));
    if (pdf.byteLength > MAX_EXPORT_BYTES) throw new AppError('FILE_TOO_LARGE', 'The export exceeds the maximum size');
    const { bytes } = await writeFileAtomic(filePath, pdf);
    lastDirectory = path.dirname(filePath);
    logger.info('project', `Exported drawing ${path.basename(filePath)} (${pages.length} page(s), ${bytes} bytes, ${Date.now() - started} ms)`);
    return { filePath, bytes, pages: pages.length };
  });

  /* -------------------------- simulation history -------------------------- */

  handle<SimulationRunRecord[]>(IPC_CHANNELS.historyList, (payload) => deps.history.list(payload));
  handle<SimulationRunRecord[]>(IPC_CHANNELS.historyAppend, (payload) => {
    const request = asRecord(payload, 'request');
    return deps.history.append(request.projectId, request.run);
  });
  handle<SimulationRunRecord[]>(IPC_CHANNELS.historyClear, (payload) => deps.history.clear(payload));

  /* --------------------------- recent projects --------------------------- */

  handle<RecentProject[]>(IPC_CHANNELS.recentList, () => deps.recents.list());
  handle<RecentProject[]>(IPC_CHANNELS.recentRemove, async (payload) => {
    if (typeof payload !== 'string' || !/^[0-9a-f]{20}$/.test(payload)) throw invalid('Invalid recent project id');
    await deps.recents.remove(payload);
    return deps.recents.list();
  });
  handle<RecentProject[]>(IPC_CHANNELS.recentClear, async () => {
    await deps.recents.clear();
    return deps.recents.list();
  });

  /* ------------------------------ recovery ------------------------------ */

  handle<RecoveryEntry[]>(IPC_CHANNELS.recoveryList, () => deps.recovery.list());

  handle<RecoveryEntry>(IPC_CHANNELS.recoveryWrite, async (payload) => {
    const request = asRecord(payload, 'request');
    if (request.handle !== null && !isHandle(request.handle)) throw invalid('Invalid document handle');
    const { project } = loadProjectFromValue(request.document);
    const originalPath = request.handle ? (deps.handles.resolve(request.handle) ?? null) : null;
    return deps.recovery.write(project, originalPath);
  });

  handle<OpenedProject>(IPC_CHANNELS.recoveryRead, async (payload) => {
    if (!isValidId(payload)) throw invalid('Invalid recovery id');
    const recovered = await deps.recovery.read(payload);
    const original = recovered.originalPath && existsSync(recovered.originalPath) ? recovered.originalPath : null;
    logger.info('recovery', `Recovered snapshot of project ${payload}`);
    return {
      handle: original ? deps.handles.create(original) : null,
      document: recovered.project,
      filePath: original,
      fileName: original ? path.basename(original) : null,
      issues: recovered.report.integrityIssues,
    };
  });

  handle<boolean>(IPC_CHANNELS.recoveryDiscard, async (payload) => {
    if (!isValidId(payload)) throw invalid('Invalid recovery id');
    return deps.recovery.discard(payload);
  });

  /* ------------------------------ settings ------------------------------ */

  const applySettings = (settings: AppSettings): AppSettings => {
    deps.i18n.setLanguage(settings.language);
    return settings;
  };
  handle<AppSettings>(IPC_CHANNELS.settingsGet, () => deps.settings.get());
  handle<AppSettings>(IPC_CHANNELS.settingsUpdate, async (payload) => applySettings(await deps.settings.update(asRecord(payload, 'patch'))));
  handle<AppSettings>(IPC_CHANNELS.settingsReset, async () => applySettings(await deps.settings.reset()));

  /* ------------------------------- samples ------------------------------- */

  handle<SampleInfo[]>(IPC_CHANNELS.samplesList, () => deps.samples.list());
  handle<OpenedProject>(IPC_CHANNELS.samplesOpen, async (payload) => {
    if (!isValidId(payload)) throw invalid('Invalid sample id');
    const loaded = await deps.samples.open(payload);
    logger.info('project', `Opened sample ${payload}`);
    return { handle: null, document: loaded.project, filePath: null, fileName: null, issues: loaded.report.integrityIssues };
  });

  /* --------------------------- circuit library --------------------------- */

  handle<CircuitLibraryIndex>(IPC_CHANNELS.circuitsIndex, () => deps.circuits.index());
  handle<OpenedProject>(IPC_CHANNELS.circuitsOpen, async (payload) => {
    if (typeof payload !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(payload) || payload.length > 80) throw invalid('Invalid circuit id');
    const loaded = await deps.circuits.open(payload);
    logger.info('project', `Opened library circuit ${payload}`);
    return { handle: null, document: loaded.project, filePath: null, fileName: null, issues: loaded.report.integrityIssues };
  });

  /* --------------------------- logs and notices --------------------------- */

  listen(IPC_CHANNELS.logWrite, (payload) => {
    const now = Date.now();
    if (now - logWindowStart > 10_000) {
      logWindowStart = now;
      logWindowCount = 0;
    }
    logWindowCount += 1;
    if (logWindowCount > 200) return;
    const entry = asRecord(payload, 'entry');
    const level = LOG_LEVELS.find((candidate) => candidate === entry.level) as LogLevel | undefined;
    if (!level || typeof entry.scope !== 'string' || typeof entry.message !== 'string') return;
    logger.log(level, `renderer:${entry.scope.slice(0, 32)}`, entry.message.slice(0, 2000), typeof entry.data === 'string' ? entry.data.slice(0, 2000) : undefined);
  });

  handle<boolean>(IPC_CHANNELS.logOpenFolder, async () => {
    if (deps.offscreenTest) return false;
    return (await shell.openPath(deps.paths.logs)) === '';
  });

  handle<string | null>(IPC_CHANNELS.licensesGet, async () => {
    try {
      const info = await stat(deps.paths.licensesFile);
      if (!info.isFile() || info.size > MAX_PROJECT_FILE_BYTES) return null;
      return await readFile(deps.paths.licensesFile, 'utf8');
    } catch {
      return null;
    }
  });
}
