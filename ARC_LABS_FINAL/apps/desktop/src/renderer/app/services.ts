/**
 * Renderer composition root: the long-lived service objects of the
 * application and the glue between them. Nothing here renders UI.
 */
import { setTurkishLibrary } from '../../integration/circuitTexts';
import { embeddedDefinitionResolver, type DefinitionResolver } from '@notreda/core/src/core/project/definitions';
import { createDefaultExchangeRegistry } from '@notreda/core/src/core/project/exchange';
import type { ProjectCommand } from '@notreda/core/src/core/project/commands';
import { ProjectSession, type DispatchOptions } from '@notreda/core/src/core/project/projectSession';
import { validateAgainstSchema } from '@notreda/core/src/core/validation/jsonSchemaValidator';
import { CAPABILITIES } from '@notreda/core/src/integration/capabilities';
import type { ViewOrientation } from '@notreda/core/src/integration/moduleApis';
import { ModuleRegistry } from '@notreda/core/src/integration/moduleRegistry';
import type { ModuleContext, ModuleEvent, Selection } from '@notreda/core/src/integration/moduleTypes';
import { createI18n } from '@notreda/core/src/locales/index';
import { ASSET_PATH_PATTERN, schemaFor } from '@notreda/shared';
import type { ComponentDefinition, Id, PinReference } from '@notreda/shared';
import { CONTRACT_VERSION, type ModuleId } from '@notreda/shared';
import type { LogLevel, NotredaBridge } from '@notreda/core/src/shared/ipc';
import type { ErrorInfo } from '@notreda/core/src/shared/result';
import { DEFAULT_SETTINGS, mergeSettings, type AppSettings, type SettingsPatch, type ViewMode } from '@notreda/core/src/shared/settings';
import { withPlacementResolved } from '../../integration/eda/unresolved';
import { emptyTrail, step, visit, type Trail } from './selectionTrail';
import {
  appInfoStore,
  catalogStore,
  isEditorWorkspace,
  isSimpleView,
  libraryStore,
  reportDiagnostic,
  settingsStore,
  simulationStore,
  uiStore,
  type DialogState,
  type SimulationPanel,
  type WorkspaceId,
} from './stores';

export const bridge: NotredaBridge = window.notreda;
export const i18n = createI18n();
export const exchange = createDefaultExchangeRegistry();

/** Writes to the local application log (main process). */
export function log(level: LogLevel, scope: string, message: string, data?: unknown): void {
  let serialized: string | undefined;
  if (data !== undefined) {
    try {
      serialized = typeof data === 'string' ? data : JSON.stringify(data);
    } catch {
      serialized = '[unserializable]';
    }
  }
  bridge.log.write({ level, scope, message, ...(serialized !== undefined ? { data: serialized } : {}) });
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/* ------------------------------------------------------------------ */
/* Definitions and project session                                     */
/* ------------------------------------------------------------------ */

/** Definitions delivered by the component library module. */
export const libraryResolver: DefinitionResolver = (definitionId) => libraryStore.getState().byId.get(definitionId);

export const session = new ProjectSession({
  historyLimit: DEFAULT_SETTINGS.historyLimit,
  context: () => ({ resolver: libraryResolver }),
});

/**
 * Applies an edit that may move components. A component that was added in the schematic and
 * still waits for its place on the bench counts as placed once it is moved; the mark is
 * cleared in the same undo step (integration/eda/unresolved).
 */
export function dispatchEdit(command: ProjectCommand, options?: DispatchOptions): boolean {
  return session.dispatch(withPlacementResolved(session.getDocument(), command), options);
}

/** Snapshot embedded in the open project first (it matches the instances), then the library. */
export function resolveDefinition(definitionId: Id): ComponentDefinition | undefined {
  const document = session.getDocument();
  return (document ? embeddedDefinitionResolver(document)(definitionId) : undefined) ?? libraryResolver(definitionId);
}

/* ------------------------------------------------------------------ */
/* User interface actions                                              */
/* ------------------------------------------------------------------ */

export function openDialog(dialog: DialogState): void {
  uiStore.setState({ dialog });
}

export function closeDialog(): void {
  uiStore.setState({ dialog: null });
}

/** Shows a localized error dialog and records the technical details in the log. */
export function showError(error: ErrorInfo, scope = 'app'): void {
  log('warn', scope, `${error.code}: ${error.message}`, error.details);
  reportDiagnostic('error', 'app', i18n.tx(`errors.${error.code}`, undefined, i18n.t('errors.UNKNOWN')), error.message);
  openDialog({ kind: 'error', error });
}

/**
 * Tells the user that an action was not carried out and why. The text is already localized
 * (it comes from the integration layer of a module); it is also recorded in the diagnostics.
 */
export function showNotice(title: string, message: string, details?: string): void {
  reportDiagnostic('warning', 'module', message, details);
  log('info', 'notice', message, details);
  openDialog({ kind: 'notice', title, message, ...(details ? { details } : {}) });
}

/* The trail of selections of the open project (Alt+← / Alt+→), see selectionTrail.ts. */
type Selected = NonNullable<Selection>;
let selectionTrail: Trail<Selected> = emptyTrail();
let trailProjectId: string | null = null;
const sameSelection = (a: Selected, b: Selected): boolean => a.kind === b.kind && a.id === b.id;

function selectionExists(selection: Selected): boolean {
  const document = session.getDocument();
  if (!document) return false;
  if (selection.kind === 'component') return document.components.some((component) => component.id === selection.id);
  if (selection.kind === 'net') return document.nets.some((net) => net.id === selection.id);
  return document.wires.some((wire) => wire.id === selection.id);
}

/** The trail belongs to one project: another project starts a new one. */
function currentTrail(): Trail<Selected> {
  const projectId = session.getDocument()?.id ?? null;
  if (projectId !== trailProjectId) {
    trailProjectId = projectId;
    selectionTrail = emptyTrail();
  }
  return selectionTrail;
}

export function setSelection(selection: Selection): void {
  const current = uiStore.getState().selection;
  if (current?.kind === selection?.kind && current?.id === selection?.id) return;
  if (selection) selectionTrail = visit(currentTrail(), selection, sameSelection);
  uiStore.setState({ selection });
}

function selectionStep(direction: -1 | 1): { trail: Trail<Selected>; entry: Selected } | null {
  const trail = currentTrail();
  const selected = uiStore.getState().selection;
  const at = trail.entries[trail.index];
  return step(trail, direction, selectionExists, selected !== null && at !== undefined && sameSelection(selected, at));
}

export const canNavigateSelection = (direction: -1 | 1): boolean => selectionStep(direction) !== null;

/** Selects the object looked at before (-1) or after (+1) the current one; false when there is none. */
export function navigateSelection(direction: -1 | 1): boolean {
  const next = selectionStep(direction);
  if (!next) return false;
  selectionTrail = next.trail;
  uiStore.setState({ selection: next.entry });
  return true;
}

export function setWorkspace(workspace: WorkspaceId): void {
  uiStore.setState({ workspace });
}

/** Shows the simulation workspace with one of its panels: the code, the serial port, an instrument … */
export function showSimulationPanel(panel: SimulationPanel): void {
  uiStore.setState({ workspace: 'simulation', simulationPanel: panel });
}

export type ViewportCommand =
  | { type: 'zoom'; direction: 'in' | 'out' }
  | { type: 'fit' }
  | { type: 'view'; orientation: ViewOrientation }
  /** Edits of the selection that only the 3D view can make (the Edit menu). */
  | { type: 'edit'; action: 'duplicate' | 'rotate-clockwise' | 'rotate-counter-clockwise' | 'select-all' }
  /** Connections of the schematic that the user asks to be made on the bench with jumper wires. */
  | { type: 'connect'; connections: readonly { from: PinReference; to: PinReference }[] };

function createEmitter<Event>(): { emit(event: Event): void; subscribe(listener: (event: Event) => void): () => void } {
  const listeners = new Set<(event: Event) => void>();
  return {
    emit: (event) => {
      for (const listener of [...listeners]) listener(event);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Imperative camera commands (menu, toolbar, shortcuts) for the active 3D viewport. */
export const viewportBus = createEmitter<ViewportCommand>();

let placementHandler: ((definitionId: Id) => boolean) | null = null;

/** Registered by the 3D viewport while an engine view with interactive placement is mounted. */
export function setPlacementHandler(handler: ((definitionId: Id) => boolean) | null): void {
  placementHandler = handler;
}

/** True while a 3D view that can place library components is mounted. */
export function canRequestPlacement(): boolean {
  return placementHandler !== null;
}

/** Asks the 3D engine to place a library component interactively. Returns false when no engine can do it. */
export function requestPlacement(definitionId: Id): boolean {
  return placementHandler ? placementHandler(definitionId) : false;
}

/** Drag and drop of a library component onto the 3D view. */
export interface DragPlacementHandler {
  /** The drag starts. False when the view cannot place the component: the drag is not started. */
  begin(definitionId: Id): boolean;
  /** The drag ended, dropped on the view or anywhere else. */
  end(): void;
}

let dragPlacementHandler: DragPlacementHandler | null = null;

/** Registered by the 3D viewport while an engine view that accepts dragged components is mounted. */
export function setDragPlacementHandler(handler: DragPlacementHandler | null): void {
  dragPlacementHandler = handler;
}

/** A library component starts to be dragged. Returns false when no 3D view can take it. */
export function beginLibraryDrag(definitionId: Id): boolean {
  return dragPlacementHandler ? dragPlacementHandler.begin(definitionId) : false;
}

export function endLibraryDrag(): void {
  dragPlacementHandler?.end();
}

export function setOrientation(orientation: ViewOrientation): void {
  uiStore.setState({ orientation });
  viewportBus.emit({ type: 'view', orientation });
}

/** Reloads the recent-projects list from the main process. */
export async function refreshRecents(): Promise<void> {
  const result = await bridge.recent.list();
  if (result.ok) catalogStore.setState({ recents: result.value });
}

export async function refreshSamples(): Promise<void> {
  const result = await bridge.samples.list();
  if (result.ok) catalogStore.setState({ samples: result.value });
}

let circuitsRequest: Promise<void> | null = null;

/** Reads the educational circuit library once; it is a read-only resource of the application. */
export function loadCircuitLibrary(): Promise<void> {
  circuitsRequest ??= (async () => {
    const result = await bridge.circuits.index();
    if (result.ok) {
      setTurkishLibrary(result.value.circuits);
      catalogStore.setState({ circuits: result.value });
    }
    else circuitsRequest = null;
  })();
  return circuitsRequest;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export function applySettings(settings: AppSettings): void {
  settingsStore.setState({ settings });
  i18n.setLanguage(settings.language);
  document.documentElement.lang = settings.language;
  session.setHistoryLimit(settings.historyLimit);
}

/** Applies a settings change immediately and persists it through the main process. */
export async function updateSettings(patch: SettingsPatch): Promise<void> {
  applySettings(mergeSettings(settingsStore.getState().settings, patch));
  const result = await bridge.settings.update(patch);
  if (result.ok) applySettings(result.value);
  else showError(result.error, 'settings');
}

export function togglePanel(panel: 'left' | 'right' | 'bottom'): void {
  const state = uiStore.getState();
  if (panel === 'bottom') {
    uiStore.setState({ bottomPanelOpen: !state.bottomPanelOpen });
  } else if (isEditorWorkspace(state.workspace)) {
    // In the editor workspaces the panels are a choice for the session, not a saved preference.
    if (panel === 'left') uiStore.setState({ editorLeftPanelOpen: !state.editorLeftPanelOpen });
    else uiStore.setState({ editorRightPanelOpen: !state.editorRightPanelOpen });
  } else if (panel === 'left') {
    uiStore.setState({ leftPanelOpen: !state.leftPanelOpen });
    void updateSettings({ ui: { leftPanelOpen: !state.leftPanelOpen } });
  } else if (isSimpleView()) {
    uiStore.setState({ inspectorOpen: !state.inspectorOpen });
  } else {
    uiStore.setState({ rightPanelOpen: !state.rightPanelOpen });
    void updateSettings({ ui: { rightPanelOpen: !state.rightPanelOpen } });
  }
}

/** Changes between the simple and the detailed form of the interface. */
export function setViewMode(mode: ViewMode): void {
  if (settingsStore.getState().settings.ui.mode !== mode) void updateSettings({ ui: { mode } });
}

export function setGridVisible(visible: boolean): void {
  uiStore.setState({ gridVisible: visible });
  void updateSettings({ viewport: { gridVisible: visible } });
}

export function toggleFavorite(definitionId: Id): void {
  const favorites = settingsStore.getState().settings.favorites;
  const next = favorites.includes(definitionId) ? favorites.filter((id) => id !== definitionId) : [...favorites, definitionId];
  void updateSettings({ favorites: next });
}

export async function setWorkspaceFullscreen(fullscreen: boolean): Promise<void> {
  uiStore.setState({ workspaceFullscreen: fullscreen });
  await bridge.window.setFullScreen(fullscreen);
}

/* ------------------------------------------------------------------ */
/* Module registry                                                     */
/* ------------------------------------------------------------------ */

const moduleName = (moduleId: string): string => i18n.tx(`modules.${moduleId}`, undefined, moduleId);
const assetPathExpression = new RegExp(ASSET_PATH_PATTERN, 'u');

function createModuleContext(moduleId: ModuleId): ModuleContext {
  /** Listeners supplied by a module run inside a guard: a throwing listener is a module fault, not a host crash. */
  const guard =
    <Args extends unknown[]>(operation: string, listener: (...args: Args) => void) =>
    (...args: Args): void => {
      try {
        listener(...args);
      } catch (error) {
        registry.reportFault(moduleId, operation, error);
      }
    };

  return {
    moduleId,
    host: { name: 'Arc Labs', version: appInfoStore.getState().info?.version ?? __APP_VERSION__, contractVersion: CONTRACT_VERSION },
    project: {
      getDocument: session.getDocument,
      subscribe: (listener) => {
        let last = session.getDocument();
        const guarded = guard('project listener', listener);
        return session.subscribe(() => {
          const document = session.getDocument();
          if (document !== last) {
            last = document;
            guarded(document);
          }
        });
      },
      dispatch: (command, options) => dispatchEdit(command, options),
      undo: () => session.undo(),
      redo: () => session.redo(),
    },
    selection: {
      get: () => uiStore.getState().selection,
      set: (selection) => {
        if (selection === null) setSelection(null);
        else if (['component', 'wire', 'net'].includes(selection.kind) && typeof selection.id === 'string') {
          setSelection({ kind: selection.kind, id: selection.id });
        }
      },
      subscribe: (listener) => {
        let last = uiStore.getState().selection;
        const guarded = guard('selection listener', listener);
        return uiStore.subscribe(() => {
          const selection = uiStore.getState().selection;
          if (selection !== last) {
            last = selection;
            guarded(selection);
          }
        });
      },
    },
    definitions: {
      resolve: resolveDefinition,
      list: () => libraryStore.getState().definitions,
      subscribe: (listener) => libraryStore.subscribe(guard('definitions listener', listener)),
    },
    modules: {
      isActive: registry.isActive,
      hasCapability: registry.hasCapability,
      getApi: registry.getApi,
      subscribe: (listener) => registry.subscribe(guard('modules listener', listener)),
    },
    diagnostics: {
      report: (entry) => {
        const severity = entry.severity === 'error' || entry.severity === 'warning' ? entry.severity : 'info';
        reportDiagnostic(severity, 'module', `${moduleName(moduleId)}: ${String(entry.message).slice(0, 2000)}`, entry.details);
      },
    },
    logger: {
      debug: (message, data) => log('debug', moduleId, message, data),
      info: (message, data) => log('info', moduleId, message, data),
      warn: (message, data) => log('warn', moduleId, message, data),
      error: (message, data) => log('error', moduleId, message, data),
    },
    locale: { getLanguage: i18n.getLanguage, subscribe: (listener) => i18n.subscribe(guard('locale listener', listener)) },
    assets: {
      resolveUrl: (relativePath) => {
        if (typeof relativePath !== 'string' || relativePath.length > 260 || !assetPathExpression.test(relativePath)) {
          throw new Error(`Unsafe asset path: ${String(relativePath).slice(0, 80)}`);
        }
        return new URL(`module-assets/${relativePath}`, document.baseURI).toString();
      },
    },
    exchange: {
      registerExporter: (format) => {
        exchange.registerExporter({ ...format, source: moduleId });
        return () => exchange.unregisterSource(moduleId);
      },
      registerImporter: (format) => {
        exchange.registerImporter({ ...format, source: moduleId });
        return () => exchange.unregisterSource(moduleId);
      },
    },
  };
}

function handleModuleEvent(event: ModuleEvent): void {
  const name = moduleName(event.moduleId);
  switch (event.type) {
    case 'registered':
      reportDiagnostic('info', 'module', i18n.t('messages.moduleRegistered', { module: name, version: event.version }));
      break;
    case 'activated':
      reportDiagnostic('info', 'module', i18n.t('messages.moduleActivated', { module: name, ms: Math.round(event.activationMs) }));
      break;
    case 'rejected':
      reportDiagnostic('error', 'module', i18n.t('messages.moduleRejected', { module: name, reason: event.code }), event.message);
      break;
    case 'failed':
      reportDiagnostic('error', 'module', i18n.t('messages.moduleFailed', { module: name, reason: event.code }), event.message);
      break;
    case 'deactivated':
      exchange.unregisterSource(event.moduleId);
      reportDiagnostic('info', 'module', i18n.t('messages.moduleDeactivated', { module: name }));
      break;
    case 'fault':
      reportDiagnostic('error', 'module', i18n.t('messages.moduleFault', { module: name, operation: event.operation, reason: event.message }));
      break;
  }
  log(event.type === 'registered' || event.type === 'activated' || event.type === 'deactivated' ? 'info' : 'error', 'modules', JSON.stringify(event));
}

export const registry = new ModuleRegistry({
  contractVersion: CONTRACT_VERSION,
  createContext: createModuleContext,
  onEvent: handleModuleEvent,
});

/* ------------------------------------------------------------------ */
/* State derived from module availability                              */
/* ------------------------------------------------------------------ */

let libraryActive = false;
let libraryChangeSubscription: (() => void) | undefined;
/** Counts the refreshes: a refresh that was overtaken by a later one does not publish its result. */
let libraryRefresh = 0;
/**
 * Verdict on every definition object the library delivered: the accepted copy, or null when
 * it violates the contract. A library that grows (the expansion packages arrive after the core
 * library) is asked for its full list again; what was checked before is not checked twice and
 * keeps its identity, so nothing that depends on a definition is rebuilt for it.
 */
const checkedDefinitions = new WeakMap<object, ComponentDefinition | null>();
/** Time one slice of the validation may take before the interface gets its turn. */
const VALIDATION_SLICE_MS = 10;

/** Resolves in a later task of the event loop (not throttled while the window is in the background). */
const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });

/** Loads all definitions from the component library and validates each one against the contract. */
export async function refreshLibrary(): Promise<void> {
  libraryRefresh += 1;
  const refresh = libraryRefresh;
  if (!registry.hasCapability(CAPABILITIES.componentsLibrary)) {
    libraryStore.setState({ available: false, definitions: [], byId: new Map(), rejected: 0 });
    return;
  }
  const result = await registry.callAsync('@notreda/components', 'listDefinitions', (api) => api.listDefinitions());
  if (!result.ok || refresh !== libraryRefresh) return;
  const schema = schemaFor('ComponentDefinition');
  const accepted: ComponentDefinition[] = [];
  const byId = new Map<string, ComponentDefinition>();
  let rejected = 0;
  let reported = 0;
  let sliceStarted = performance.now();
  for (const candidate of Array.isArray(result.value) ? (result.value as unknown[]) : []) {
    const key = typeof candidate === 'object' && candidate !== null ? candidate : null;
    let definition = key ? checkedDefinitions.get(key) : undefined;
    if (definition === undefined) {
      let plain: unknown;
      try {
        plain = JSON.parse(JSON.stringify(candidate));
      } catch {
        plain = undefined;
      }
      const verdict = validateAgainstSchema(schema, plain, { maxIssues: 3 });
      const checked = plain as ComponentDefinition;
      definition = verdict.valid && new Set(checked.pins.map((pin) => pin.id)).size === checked.pins.length ? checked : null;
      if (key) checkedDefinitions.set(key, definition);
      if (definition === null && reported < 5) {
        reported += 1;
        log('warn', 'library', 'Rejected component definition', verdict.issues.map((issue) => `${issue.path}: ${issue.message}`));
      }
      // Thousands of definitions are checked in slices, so the interface keeps answering.
      if (performance.now() - sliceStarted > VALIDATION_SLICE_MS) {
        await nextTask();
        if (refresh !== libraryRefresh) return;
        sliceStarted = performance.now();
      }
    }
    if (definition && !byId.has(definition.id)) {
      accepted.push(definition);
      byId.set(definition.id, definition);
    } else {
      rejected += 1;
    }
  }
  libraryStore.setState({ available: true, definitions: accepted, byId, rejected });
  log('info', 'library', `Component library: ${accepted.length} definitions accepted, ${rejected} rejected`);
  reportDiagnostic('info', 'module', i18n.t('messages.libraryLoaded', { count: accepted.length }));
  if (rejected > 0) reportDiagnostic('warning', 'module', i18n.t('messages.libraryRejected', { count: rejected }));
}

function syncModuleDerivedState(): void {
  const simulationAvailable = registry.hasCapability(CAPABILITIES.simulationRun);
  const { status } = simulationStore.getState();
  if (!simulationAvailable && status !== 'unavailable') simulationStore.setState({ status: 'unavailable' });
  else if (simulationAvailable && status === 'unavailable') simulationStore.setState({ status: 'ready' });

  const active = registry.hasCapability(CAPABILITIES.componentsLibrary);
  if (active === libraryActive) return;
  libraryActive = active;
  libraryChangeSubscription?.();
  libraryChangeSubscription = undefined;
  if (active) {
    const subscription = registry.call('@notreda/components', 'onDidChange', (api) =>
      api.onDidChange?.(() => {
        void refreshLibrary();
      }),
    );
    if (subscription.ok && typeof subscription.value === 'function') libraryChangeSubscription = subscription.value;
  }
  void refreshLibrary().catch((error: unknown) => log('error', 'library', describe(error)));
}

registry.subscribe(syncModuleDerivedState);
