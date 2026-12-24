/**
 * Renderer state. Each store holds one concern so that components subscribe
 * only to what they display.
 */
import type { CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { ViewOrientation, ViewportTool, ViewStats } from '@notreda/core/src/integration/moduleApis';
import type { Selection } from '@notreda/core/src/integration/moduleTypes';
import type { ProjectComparison } from '@notreda/core/src/core/project/compare';
import type { ComponentCategoryId, ComponentDefinition, Project, SimulationResult } from '@notreda/shared';
import type { AppInfo, AppMetrics, RecentProject, RecoveryEntry, SampleInfo } from '@notreda/core/src/shared/ipc';
import type { ErrorInfo } from '@notreda/core/src/shared/result';
import { DEFAULT_SETTINGS, type AppSettings } from '@notreda/core/src/shared/settings';
import { AUTOMATIC_WIRE_COLOR } from '../ui/wireColors';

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
  | { kind: 'circuits' }
  | { kind: 'command-palette' }
  | { kind: 'save-layout' }
  /** Vector drawing of the schematic sheets or of the board (SVG / PDF). */
  | { kind: 'drawing-export'; drawing: 'schematic' | 'pcb' }
  | { kind: 'recovery'; entries: RecoveryEntry[] }
  /** Differences between an earlier version (`before`) and the open project. */
  | { kind: 'compare'; comparison: ProjectComparison; before: Project; beforeLabel: string; afterLabel: string }
  | { kind: 'unsaved'; name: string; resolve: (choice: UnsavedChoice) => void }
  | { kind: 'error'; error: ErrorInfo }
  /** Something the user must know about an action that was not carried out (text already localized). */
  | { kind: 'notice'; title: string; message: string; details?: string };

export type BottomTab = 'messages' | 'errors' | 'warnings' | 'simulation' | 'history';

/** The panels of the simulation workbench, in the order of their tabs. */
export const SIMULATION_PANELS = ['mcu', 'serial', 'controls', 'screens', 'results', 'plot', 'multimeter', 'oscilloscope', 'generator', 'supply', 'logic'] as const;
export type SimulationPanel = (typeof SIMULATION_PANELS)[number];

export interface UiState {
  screen: 'welcome' | 'workspace';
  workspace: WorkspaceId;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  /**
   * The side panels of the shell while a workspace of the schematic and PCB editors is shown.
   * Those workspaces have their own component list and property panels, so the panels of the
   * shell stay folded there until the user opens them.
   */
  editorLeftPanelOpen: boolean;
  editorRightPanelOpen: boolean;
  /** The simple view shows the properties of the selection as a card over the bench; this is a choice for the session. */
  inspectorOpen: boolean;
  /** The card shows the technical details of the part below its values. */
  inspectorDetails: boolean;
  /** The diagnostics panel is collapsed on every start. */
  bottomPanelOpen: boolean;
  leftPanelWidth: number;
  rightPanelWidth: number;
  bottomPanelHeight: number;
  /** Share of the centre the simulation workbench takes below the 3D laboratory (0..1); kept while the application runs. */
  simulationSplit: number;
  /** Where the simulation workbench stands: below the 3D laboratory, or at its right with the full height for code and plots. */
  simulationLayout: 'bottom' | 'side';
  /** The panel of the simulation workbench; null until one is chosen: the circuit decides which one comes first. */
  simulationPanel: SimulationPanel | null;
  leftTab: 'library' | 'project';
  /** Library categories the user expanded; kept while the application runs. */
  libraryExpanded: readonly ComponentCategoryId[];
  bottomTab: BottomTab;
  workspaceFullscreen: boolean;
  selection: Selection;
  tool: ViewportTool;
  /** The named view the camera of the bench is in; null once the user turned the view by hand. */
  orientation: ViewOrientation | null;
  gridVisible: boolean;
  /** Colour ("#rrggbb") of the jumper wires that are drawn next, or "auto": by what the wire carries. */
  wireColor: string;
  dialog: DialogState | null;
  /** The tool that is open over the bench, by its id (`renderer/tools/registry.tsx`). */
  benchCard: string | null;
}

export const uiStore = createStore<UiState>({
  screen: 'welcome',
  workspace: 'design3d',
  leftPanelOpen: DEFAULT_SETTINGS.ui.leftPanelOpen,
  rightPanelOpen: DEFAULT_SETTINGS.ui.rightPanelOpen,
  editorLeftPanelOpen: false,
  editorRightPanelOpen: false,
  inspectorOpen: true,
  inspectorDetails: false,
  bottomPanelOpen: false,
  leftPanelWidth: DEFAULT_SETTINGS.ui.leftPanelWidth,
  rightPanelWidth: DEFAULT_SETTINGS.ui.rightPanelWidth,
  bottomPanelHeight: DEFAULT_SETTINGS.ui.bottomPanelHeight,
  simulationSplit: 0.48,
  simulationLayout: 'bottom',
  simulationPanel: null,
  leftTab: 'library',
  libraryExpanded: [],
  bottomTab: 'messages',
  workspaceFullscreen: false,
  selection: null,
  tool: 'select',
  orientation: 'isometric',
  gridVisible: DEFAULT_SETTINGS.viewport.gridVisible,
  wireColor: AUTOMATIC_WIRE_COLOR,
  dialog: null,
  benchCard: null,
});

/** Workspaces filled by the schematic and PCB editors, which bring their own side panels. */
export const isEditorWorkspace = (workspace: WorkspaceId): boolean => workspace === 'schematic' || workspace === 'pcb' || workspace === 'pcb3d';

/** Whether a side panel of the shell is open in the workspace that is shown. */
export function panelOpen(state: UiState, side: 'left' | 'right'): boolean {
  if (isEditorWorkspace(state.workspace)) return side === 'left' ? state.editorLeftPanelOpen : state.editorRightPanelOpen;
  if (side === 'right' && isSimpleView()) return state.inspectorOpen;
  return side === 'left' ? state.leftPanelOpen : state.rightPanelOpen;
}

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

/**
 * `projectMark` and `runMark` are the number of the first entry after the open project was loaded and
 * after the last run was started: a warning of an earlier project or run is history, not a problem.
 */
export const diagnosticsStore = createStore<{ entries: readonly DiagnosticEntry[]; projectMark: number; runMark: number }>({ entries: [], projectMark: 0, runMark: 0 });

export function markDiagnostics(mark: 'projectMark' | 'runMark'): void {
  diagnosticsStore.setState({ [mark]: nextDiagnosticId });
}

/** How many errors and warnings concern the circuit as it is now. */
export function currentProblems(state: { entries: readonly DiagnosticEntry[]; projectMark: number; runMark: number }, severity: 'warning' | 'error'): number {
  return state.entries.filter((entry) => entry.severity === severity && entry.id >= (entry.source === 'simulation' ? Math.max(state.projectMark, state.runMark) : state.projectMark)).length;
}

export function reportDiagnostic(severity: DiagnosticSeverity, source: DiagnosticSource, text: string, detail?: string): void {
  const entry: DiagnosticEntry = { id: nextDiagnosticId, time: Date.now(), severity, source, text, ...(detail ? { detail } : {}) };
  nextDiagnosticId += 1;
  diagnosticsStore.setState((state) => ({ entries: [...state.entries.slice(-(MAX_DIAGNOSTICS - 1)), entry] }));
}

export function clearDiagnostics(predicate: (entry: DiagnosticEntry) => boolean = () => true): void {
  diagnosticsStore.setState((state) => ({ entries: state.entries.filter((entry) => !predicate(entry)) }));
}

export const settingsStore = createStore<{ settings: AppSettings }>({ settings: DEFAULT_SETTINGS });

/** The interface shows its simple form (Settings, the status bar and the View menu change it). */
export const isSimpleView = (): boolean => settingsStore.getState().settings.ui.mode === 'simple';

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
  /** A component value or a connection changed after the newest result was computed. */
  outdated: boolean;
  /** The newest result is a state of a simulation that is still running. */
  live: boolean;
}

export const simulationStore = createStore<SimulationState>({ status: 'unavailable', results: [], outdated: false, live: false });

/** Real measurements only: operating-system metrics and figures reported by module views. */
export const metricsStore = createStore<{ app: AppMetrics | null; view: ViewStats | null }>({ app: null, view: null });

/** Lists owned by the main process, mirrored for the welcome screen and the file menu. */
export const catalogStore = createStore<{
  recents: readonly RecentProject[];
  samples: readonly SampleInfo[];
  /** The educational circuit library; null until it was read for the first time. */
  circuits: CircuitLibraryIndex | null;
}>({ recents: [], samples: [], circuits: null });
