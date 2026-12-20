/**
 * Renderer state. Each store holds one concern so that components subscribe
 * only to what they display.
 */
import { createStore } from '../../core/store/createStore';
import type { ViewOrientation, ViewportTool, ViewStats } from '../../integration/moduleApis';
import type { Selection } from '../../integration/moduleTypes';
import type { ComponentCategoryId, ComponentDefinition, SimulationResult } from '../../shared/contract/types';
import type { AppInfo, AppMetrics, RecentProject, RecoveryEntry, SampleInfo } from '../../shared/ipc';
import type { ErrorInfo } from '../../shared/result';
import { DEFAULT_SETTINGS, type AppSettings } from '../../shared/settings';

export const WORKSPACES = ['design3d', 'schematic', 'simulation', 'pcb', 'pcb3d'] as const;
export type WorkspaceId = (typeof WORKSPACES)[number];

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export type DialogState =
  | { kind: 'new-project' }
  | { kind: 'rename-project' }
  | { kind: 'settings' }
  | { kind: 'help' }
  | { kind: 'shortcuts' }
  | { kind: 'about' }
  | { kind: 'licenses' }
  | { kind: 'modules' }
  | { kind: 'recovery'; entries: RecoveryEntry[] }
  | { kind: 'unsaved'; name: string; resolve: (choice: UnsavedChoice) => void }
  | { kind: 'error'; error: ErrorInfo };

export type BottomTab = 'messages' | 'errors' | 'warnings' | 'simulation';

export interface UiState {
  screen: 'welcome' | 'workspace';
  workspace: WorkspaceId;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  /** The diagnostics panel is collapsed on every start. */
  bottomPanelOpen: boolean;
  leftPanelWidth: number;
  rightPanelWidth: number;
  bottomPanelHeight: number;
  leftTab: 'library' | 'project';
  /** Library categories the user expanded; kept while the application runs. */
  libraryExpanded: readonly ComponentCategoryId[];
  bottomTab: BottomTab;
  workspaceFullscreen: boolean;
  selection: Selection;
  tool: ViewportTool;
  orientation: ViewOrientation;
  gridVisible: boolean;
  dialog: DialogState | null;
}

export const uiStore = createStore<UiState>({
  screen: 'welcome',
  workspace: 'design3d',
  leftPanelOpen: DEFAULT_SETTINGS.ui.leftPanelOpen,
  rightPanelOpen: DEFAULT_SETTINGS.ui.rightPanelOpen,
  bottomPanelOpen: false,
  leftPanelWidth: DEFAULT_SETTINGS.ui.leftPanelWidth,
  rightPanelWidth: DEFAULT_SETTINGS.ui.rightPanelWidth,
  bottomPanelHeight: DEFAULT_SETTINGS.ui.bottomPanelHeight,
  leftTab: 'library',
  libraryExpanded: [],
  bottomTab: 'messages',
  workspaceFullscreen: false,
  selection: null,
  tool: 'select',
  orientation: 'isometric',
  gridVisible: DEFAULT_SETTINGS.viewport.gridVisible,
  dialog: null,
});

/** Association between the open document and its file on disk. */
export interface FileState {
  handle: string | null;
  filePath: string | null;
  fileName: string | null;
  saveState: 'idle' | 'saving' | 'error';
  lastSavedAt: string | null;
  lastRecoveryAt: string | null;
}

export const EMPTY_FILE_STATE: FileState = {
  handle: null,
  filePath: null,
  fileName: null,
  saveState: 'idle',
  lastSavedAt: null,
  lastRecoveryAt: null,
};

export const fileStore = createStore<FileState>(EMPTY_FILE_STATE);

export type DiagnosticSeverity = 'info' | 'warning' | 'error';
export type DiagnosticSource = 'app' | 'project' | 'validation' | 'module' | 'simulation';

export interface DiagnosticEntry {
  id: number;
  time: number;
  severity: DiagnosticSeverity;
  source: DiagnosticSource;
  text: string;
  detail?: string;
}

const MAX_DIAGNOSTICS = 500;
let nextDiagnosticId = 1;

export const diagnosticsStore = createStore<{ entries: readonly DiagnosticEntry[] }>({ entries: [] });

export function reportDiagnostic(severity: DiagnosticSeverity, source: DiagnosticSource, text: string, detail?: string): void {
  const entry: DiagnosticEntry = { id: nextDiagnosticId, time: Date.now(), severity, source, text, ...(detail ? { detail } : {}) };
  nextDiagnosticId += 1;
  diagnosticsStore.setState((state) => ({ entries: [...state.entries.slice(-(MAX_DIAGNOSTICS - 1)), entry] }));
}

export function clearDiagnostics(predicate: (entry: DiagnosticEntry) => boolean = () => true): void {
  diagnosticsStore.setState((state) => ({ entries: state.entries.filter((entry) => !predicate(entry)) }));
}

export const settingsStore = createStore<{ settings: AppSettings }>({ settings: DEFAULT_SETTINGS });

export const appInfoStore = createStore<{ info: AppInfo | null }>({ info: null });

export interface LibraryState {
  /** False until a component library module delivered its definitions. */
  available: boolean;
  definitions: readonly ComponentDefinition[];
  byId: ReadonlyMap<string, ComponentDefinition>;
  /** Definitions rejected because they violate the contract schema. */
  rejected: number;
}

export const libraryStore = createStore<LibraryState>({ available: false, definitions: [], byId: new Map(), rejected: 0 });

export type SimulationStatus = 'unavailable' | 'ready' | 'running' | 'paused' | 'stopped' | 'completed' | 'failed';

export interface SimulationState {
  status: SimulationStatus;
  /** Most recent results, newest last. Produced exclusively by the simulation module. */
  results: readonly SimulationResult[];
}

export const simulationStore = createStore<SimulationState>({ status: 'unavailable', results: [] });

/** Real measurements only: operating-system metrics and figures reported by module views. */
export const metricsStore = createStore<{ app: AppMetrics | null; view: ViewStats | null }>({ app: null, view: null });

/** Lists owned by the main process, mirrored for the welcome screen and the file menu. */
export const catalogStore = createStore<{ recents: readonly RecentProject[]; samples: readonly SampleInfo[] }>({ recents: [], samples: [] });
