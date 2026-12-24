/**
 * The complete, typed IPC surface between the sandboxed renderer and the
 * main process. The preload script exposes exactly this interface as
 * `window.notreda`; nothing else from Node.js or Electron reaches the renderer.
 */
import type { CircuitLibraryIndex } from '../core/library/circuitLibrary';
import type { SimulationRunRecord } from '../core/simulation/history';
import type { ValidationIssue } from '../core/validation/projectValidator';
import type { LocalizedText, Project } from '@notreda/shared';
import type { Result } from './result';
import type { AppSettings, SettingsPatch } from './settings';
import type { ShopId } from './shops';

export const IPC_CHANNELS = {
  appGetInfo: 'notreda:app:get-info',
  appGetMetrics: 'notreda:app:get-metrics',
  appRendererReady: 'notreda:app:renderer-ready',
  appSetDocumentState: 'notreda:app:set-document-state',
  appConfirmClose: 'notreda:app:confirm-close',
  appQuit: 'notreda:app:quit',
  appSearchShop: 'notreda:app:search-shop',
  boardWebAnswer: 'notreda:board-web:answer',
  galleryList: 'notreda:gallery:list',
  gallerySubmit: 'notreda:gallery:submit',
  collabOpen: 'notreda:collab:open',
  collabJoin: 'notreda:collab:join',
  collabSend: 'notreda:collab:send',
  collabLeave: 'notreda:collab:leave',
  boardTools: 'notreda:board:tools',
  boardBuild: 'notreda:board:build',
  boardInstall: 'notreda:board:install',
  boardStop: 'notreda:board:stop',
  boardChoosePort: 'notreda:board:choose-port',
  assistantState: 'notreda:assistant:state',
  assistantSave: 'notreda:assistant:save',
  assistantModels: 'notreda:assistant:models',
  assistantAsk: 'notreda:assistant:ask',
  assistantStop: 'notreda:assistant:stop',
  windowSetFullScreen: 'notreda:window:set-fullscreen',
  projectOpen: 'notreda:project:open',
  projectOpenRecent: 'notreda:project:open-recent',
  projectOpenPending: 'notreda:project:open-pending',
  projectSave: 'notreda:project:save',
  projectRelease: 'notreda:project:release',
  projectImport: 'notreda:project:import',
  projectCompareRead: 'notreda:project:compare-read',
  projectExport: 'notreda:project:export',
  drawingExportPdf: 'notreda:drawing:export-pdf',
  historyList: 'notreda:history:list',
  historyAppend: 'notreda:history:append',
  historyClear: 'notreda:history:clear',
  recentList: 'notreda:recent:list',
  recentRemove: 'notreda:recent:remove',
  recentClear: 'notreda:recent:clear',
  recoveryList: 'notreda:recovery:list',
  recoveryWrite: 'notreda:recovery:write',
  recoveryRead: 'notreda:recovery:read',
  recoveryDiscard: 'notreda:recovery:discard',
  settingsGet: 'notreda:settings:get',
  settingsUpdate: 'notreda:settings:update',
  settingsReset: 'notreda:settings:reset',
  samplesList: 'notreda:samples:list',
  samplesOpen: 'notreda:samples:open',
  circuitsIndex: 'notreda:circuits:index',
  circuitsOpen: 'notreda:circuits:open',
  logWrite: 'notreda:log:write',
  logOpenFolder: 'notreda:log:open-folder',
  licensesGet: 'notreda:licenses:get',
} as const;

/** Where questions to a language model go; `local` is a program on this computer (Ollama, LM Studio). */
export type AssistantProvider = 'anthropic' | 'openai' | 'local' | 'other';

export interface AssistantState {
  /** Off unless the user switched it on: nothing leaves the computer before. */
  enabled: boolean;
  provider: AssistantProvider;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  /** The operating system can encrypt the key; otherwise it is kept until the application ends. */
  keepsKey: boolean;
}

export interface AssistantSettings {
  enabled: boolean;
  provider: AssistantProvider;
  baseUrl: string;
  model: string;
  /** A new key; empty removes the stored one, undefined keeps it. */
  key?: string;
}

/** Why a question to a language model has no answer. */
export const ASSISTANT_PROBLEMS = ['off', 'incomplete', 'address', 'key', 'unreachable', 'refused', 'busy', 'stopped', 'empty'] as const;
export type AssistantProblem = (typeof ASSISTANT_PROBLEMS)[number];

export interface AssistantQuestion {
  system: string;
  text: string;
  /** Base64 without a prefix. */
  image?: { type: string; data: string };
}

/** A request of the web page of a simulated board. Text is one character per byte, as on the wire. */
export interface BoardWebRequest {
  id: number;
  method: string;
  /** Path and query: `/led?on=1`. */
  path: string;
  body?: string;
  type?: string;
}

/** Status 0: the board could not be reached; the body then says why. */
export interface BoardWebAnswer {
  id: number;
  status: number;
  type: string;
  body: string;
  location?: string;
}

/** A circuit somebody shared with everybody (see integration/gallery). */
export interface GalleryEntry {
  id: number;
  title: string;
  text: string;
  author: string;
  /** YYYY-MM-DD */
  date: string;
  likes: number;
  /** The project as a code (core/project/shareCode). */
  code: string;
}

/** How others reach this window to work on the same bench. */
export interface CollabInvitation {
  code: string;
  addresses: string[];
}

/** Guests are numbered from 1, the host is 0. */
export type CollabEvent = { kind: 'joined' | 'left'; from: number } | { kind: 'message'; from: number; text: string } | { kind: 'closed' };

/** Why working together or the gallery did not come about; `details[0]` of the error. */
export const SHARING_PROBLEMS = ['busy', 'unreachable', 'code', 'full', 'port', 'address', 'refused'] as const;
export type SharingProblem = (typeof SHARING_PROBLEMS)[number];

/** The tools of Arduino on this computer (part of the Arduino IDE). */
export interface BoardTools {
  found: boolean;
  version: string;
  /** Board packages that are installed: `arduino:avr`. */
  cores: string[];
}

export interface BoardBuild {
  /** Name of the board for the tools; one the application knows. */
  board: string;
  source: string;
  headers: Readonly<Record<string, string>>;
  /** Lines in front of the program of the user. */
  offset: number;
  /** null compiles without uploading. */
  port: string | null;
}

export interface BoardBuildResult {
  ok: boolean;
  stopped: boolean;
  output: string;
  errors: { line: number; message: string }[];
  bytes?: number;
  /** Part of the program memory that is used. */
  share?: number;
  missingHeader?: string;
  missingCore?: string;
  /** The port is taken by another program, or the board does not answer. */
  trouble?: 'port' | 'silent';
}

export interface SerialChoice {
  id: string;
  /** COM3, /dev/ttyACM0 */
  name: string;
  label?: string;
  vendor?: string;
  product?: string;
}

/** Events pushed from the main process to the renderer. */
export const IPC_EVENTS = {
  sharedCircuit: 'notreda:event:shared-circuit',
  collab: 'notreda:event:collab',
  boardOutput: 'notreda:event:board-output',
  serialPorts: 'notreda:event:serial-ports',
  closeRequested: 'notreda:event:close-requested',
  openFileRequested: 'notreda:event:open-file-requested',
  fullScreenChanged: 'notreda:event:fullscreen-changed',
  boardWebRequest: 'notreda:event:board-web-request',
} as const;

export interface AppInfo {
  name: string;
  version: string;
  contractVersion: string;
  isPackaged: boolean;
  /** True only in builds produced for automated end-to-end tests. */
  e2e: boolean;
  platform: string;
  arch: string;
  osVersion: string;
  versions: { electron: string; chrome: string; node: string; v8: string };
  systemLocale: string;
  hardwareAcceleration: boolean;
  userDataPath: string;
  /** Measured startup milestones in milliseconds since process creation (null = not measured). */
  startup: { appReadyMs: number | null; windowReadyMs: number | null };
}

/** Resource usage of all application processes, measured by the operating system. */
export interface AppMetrics {
  timestamp: number;
  /** Sum of the working sets of all application processes, in bytes. */
  memoryBytes: number;
  /** Sum of CPU usage of all application processes since the previous sample, in percent of one core. */
  cpuPercent: number;
  processCount: number;
}

export interface OpenedProject {
  /** Opaque token for later saves. Null for documents without a file (samples, unsaved recoveries). */
  handle: string | null;
  document: Project;
  filePath: string | null;
  fileName: string | null;
  /** Non-blocking integrity findings detected while loading. */
  issues: ValidationIssue[];
  migratedFrom?: string;
}

export interface SaveRequest {
  handle: string | null;
  document: unknown;
  /** Always ask for a destination, even when a handle exists. */
  saveAs: boolean;
  /** Skip the dialog and fail when no handle exists (used by autosave). */
  silent?: boolean;
}

export interface SavedProject {
  handle: string;
  filePath: string;
  fileName: string;
  savedAt: string;
  bytes: number;
}

export interface RecentProject {
  id: string;
  name: string;
  filePath: string;
  fileName: string;
  lastOpenedAt: string;
  exists: boolean;
}

export interface RecoveryEntry {
  /** Project id of the recovered document. */
  id: string;
  projectName: string;
  savedAt: string;
  originalPath: string | null;
}

export interface RecoveryWriteRequest {
  handle: string | null;
  document: unknown;
}

export interface SampleInfo {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
  componentCount: number;
}

export interface ExportRequest {
  suggestedName: string;
  extension: string;
  formatLabel: string;
  content: string | Uint8Array;
}

export interface ExportedFile {
  filePath: string;
  bytes: number;
}

/** Pages of a vector drawing (SVG documents in paper millimetres) to be written as one PDF. */
export interface DrawingPdfRequest {
  suggestedName: string;
  /** Title of the PDF document. */
  title: string;
  pages: { svg: string; width: number; height: number }[];
}

export interface ExportedDrawing extends ExportedFile {
  pages: number;
}

export interface ImportedFile {
  fileName: string;
  extension: string;
  text: string;
}

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface LogEntry {
  level: LogLevel;
  scope: string;
  message: string;
  data?: string;
}

export interface RendererReadyReport {
  /** `performance.now()` of the renderer when the first screen was rendered. */
  firstRenderMs: number;
}

export interface DocumentState {
  dirty: boolean;
  /** Project name shown in the native window title (empty on the welcome screen). */
  title: string;
}

export type Unsubscribe = () => void;

/** The API exposed to the renderer as `window.notreda`. */
export interface NotredaBridge {
  app: {
    getInfo(): Promise<Result<AppInfo>>;
    getMetrics(): Promise<Result<AppMetrics>>;
    reportReady(report: RendererReadyReport): void;
    setDocumentState(state: DocumentState): void;
    /** Confirms a close request previously announced through `onCloseRequested`. */
    confirmClose(): void;
    quit(): void;
    /** Opens the search page of a known shop in the browser of the user, who asked for it with a click. */
    searchShop(shop: ShopId, query: string): Promise<Result<boolean>>;
    /** The page of a simulated board (frame under `arcweb://board/`) asks for something. */
    onBoardWebRequest(listener: (request: BoardWebRequest) => void): Unsubscribe;
    answerBoardWeb(answer: BoardWebAnswer): void;
    onCloseRequested(listener: () => void): Unsubscribe;
    /** A project file was passed to the application (file association, second instance). */
    onOpenFileRequested(listener: (token: string) => void): Unsubscribe;
    /** A link with a circuit in it was opened: its code. */
    onSharedCircuit(listener: (code: string) => void): Unsubscribe;
    /** Opens the filled form of the gallery in the browser of the user, who sends it himself. */
    openGallerySubmission(url: string): Promise<Result<boolean>>;
  };
  window: {
    setFullScreen(fullScreen: boolean): Promise<Result<boolean>>;
    onFullScreenChanged(listener: (fullScreen: boolean) => void): Unsubscribe;
  };
  project: {
    /** Shows the open dialog. Resolves with null when the user cancels. */
    open(): Promise<Result<OpenedProject | null>>;
    openRecent(recentId: string): Promise<Result<OpenedProject>>;
    openPending(token: string): Promise<Result<OpenedProject>>;
    /** Validates and atomically writes the document. Resolves with null when the user cancels. */
    save(request: SaveRequest): Promise<Result<SavedProject | null>>;
    release(handle: string): void;
    importFile(extensions: string[]): Promise<Result<ImportedFile | null>>;
    /** Lets the user choose a project file to compare with the open project; returns its text (null: cancelled). */
    readForCompare(): Promise<Result<ImportedFile | null>>;
    exportFile(request: ExportRequest): Promise<Result<ExportedFile | null>>;
  };
  /** Circuits of the community; asked for only when the user opens the gallery. */
  gallery: {
    list(): Promise<Result<GalleryEntry[]>>;
  };
  /** Other windows on the same bench, over the local network. */
  collab: {
    open(): Promise<Result<CollabInvitation>>;
    join(address: string, code: string): Promise<Result<boolean>>;
    /** To one guest (`to`), or to everybody but one (`except`); a guest reaches the host only. */
    send(text: string, to?: number, except?: number): void;
    leave(): void;
    onEvent(listener: (event: CollabEvent) => void): Unsubscribe;
  };
  /** Real boards at the USB of this computer. */
  board: {
    tools(): Promise<Result<BoardTools>>;
    build(request: BoardBuild): Promise<Result<BoardBuildResult>>;
    /** Lets arduino-cli fetch something a build missed. */
    install(kind: 'library' | 'core', name: string): Promise<Result<{ ok: boolean; output: string }>>;
    stop(): void;
    onOutput(listener: (text: string) => void): Unsubscribe;
    /** The page asked for a serial port: the list to choose from. */
    onPorts(listener: (ports: SerialChoice[]) => void): Unsubscribe;
    choosePort(id: string | null): void;
  };
  /** Questions to a language model the user has chosen; off until the user switches it on. */
  assistant: {
    state(): Promise<Result<AssistantState>>;
    save(settings: AssistantSettings): Promise<Result<AssistantState>>;
    models(): Promise<Result<string[]>>;
    ask(question: AssistantQuestion): Promise<Result<string>>;
    stop(): void;
  };
  drawing: {
    /** Asks for a destination and writes the pages as one vector PDF. Resolves with null when the user cancels. */
    exportPdf(request: DrawingPdfRequest): Promise<Result<ExportedDrawing | null>>;
  };
  /** Summaries of the simulation runs of a project, kept in the profile of the user. */
  history: {
    list(projectId: string): Promise<Result<SimulationRunRecord[]>>;
    append(projectId: string, run: SimulationRunRecord): Promise<Result<SimulationRunRecord[]>>;
    clear(projectId: string): Promise<Result<SimulationRunRecord[]>>;
  };
  recent: {
    list(): Promise<Result<RecentProject[]>>;
    remove(recentId: string): Promise<Result<RecentProject[]>>;
    clear(): Promise<Result<RecentProject[]>>;
  };
  recovery: {
    list(): Promise<Result<RecoveryEntry[]>>;
    write(request: RecoveryWriteRequest): Promise<Result<RecoveryEntry>>;
    read(id: string): Promise<Result<OpenedProject>>;
    discard(id: string): Promise<Result<boolean>>;
  };
  settings: {
    get(): Promise<Result<AppSettings>>;
    update(patch: SettingsPatch): Promise<Result<AppSettings>>;
    reset(): Promise<Result<AppSettings>>;
  };
  samples: {
    list(): Promise<Result<SampleInfo[]>>;
    open(id: string): Promise<Result<OpenedProject>>;
  };
  /** The educational circuit library shipped with the application (read-only). */
  circuits: {
    /** Categories and circuits with their texts and validated results. */
    index(): Promise<Result<CircuitLibraryIndex>>;
    /** Opens a circuit as an unsaved copy. */
    open(id: string): Promise<Result<OpenedProject>>;
  };
  log: {
    write(entry: LogEntry): void;
    openFolder(): Promise<Result<boolean>>;
  };
  licenses: {
    get(): Promise<Result<string | null>>;
  };
}
