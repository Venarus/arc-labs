/**
 * Renderer composition root: the long-lived service objects of the
 * application and the glue between them. Nothing here renders UI.
 */
import { embeddedDefinitionResolver, type DefinitionResolver } from '../../core/project/definitions';
import { createDefaultExchangeRegistry } from '../../core/project/exchange';
import { ProjectSession } from '../../core/project/projectSession';
import { validateAgainstSchema } from '../../core/validation/jsonSchemaValidator';
import { CAPABILITIES } from '../../integration/capabilities';
import type { ViewOrientation } from '../../integration/moduleApis';
import { ModuleRegistry } from '../../integration/moduleRegistry';
import type { ModuleContext, ModuleEvent, Selection } from '../../integration/moduleTypes';
import { createI18n } from '../../locales';
import { ASSET_PATH_PATTERN, schemaFor } from '../../shared/contract/schemas';
import type { ComponentDefinition, Id } from '../../shared/contract/types';
import { CONTRACT_VERSION, type ModuleId } from '../../shared/contract/version';
import type { LogLevel, NotredaBridge } from '../../shared/ipc';
import type { ErrorInfo } from '../../shared/result';
import { DEFAULT_SETTINGS, mergeSettings, type AppSettings, type SettingsPatch } from '../../shared/settings';
import {
  appInfoStore,
  catalogStore,
  libraryStore,
  reportDiagnostic,
  settingsStore,
  simulationStore,
  uiStore,
  type DialogState,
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

export function setSelection(selection: Selection): void {
  const current = uiStore.getState().selection;
  if (current?.kind === selection?.kind && current?.id === selection?.id) return;
  uiStore.setState({ selection });
}

export function setWorkspace(workspace: WorkspaceId): void {
  uiStore.setState({ workspace });
}

export type ViewportCommand = { type: 'zoom'; direction: 'in' | 'out' } | { type: 'fit' } | { type: 'view'; orientation: ViewOrientation };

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

/** Asks the 3D engine to place a library component interactively. Returns false when no engine can do it. */
export function requestPlacement(definitionId: Id): boolean {
  return placementHandler ? placementHandler(definitionId) : false;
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
  } else if (panel === 'left') {
    uiStore.setState({ leftPanelOpen: !state.leftPanelOpen });
    void updateSettings({ ui: { leftPanelOpen: !state.leftPanelOpen } });
  } else {
    uiStore.setState({ rightPanelOpen: !state.rightPanelOpen });
    void updateSettings({ ui: { rightPanelOpen: !state.rightPanelOpen } });
  }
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
    host: { name: 'NOTREDA Labs', version: appInfoStore.getState().info?.version ?? __APP_VERSION__, contractVersion: CONTRACT_VERSION },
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
      dispatch: (command, options) => session.dispatch(command, options),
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

/** Loads all definitions from the component library and validates each one against the contract. */
export async function refreshLibrary(): Promise<void> {
  if (!registry.hasCapability(CAPABILITIES.componentsLibrary)) {
    libraryStore.setState({ available: false, definitions: [], byId: new Map(), rejected: 0 });
    return;
  }
  const result = await registry.callAsync('@notreda/components', 'listDefinitions', (api) => api.listDefinitions());
  if (!result.ok) return;
  const schema = schemaFor('ComponentDefinition');
  const accepted: ComponentDefinition[] = [];
  const byId = new Map<string, ComponentDefinition>();
  let rejected = 0;
  for (const candidate of Array.isArray(result.value) ? result.value : []) {
    let plain: unknown;
    try {
      plain = JSON.parse(JSON.stringify(candidate));
    } catch {
      plain = undefined;
    }
    const verdict = validateAgainstSchema(schema, plain, { maxIssues: 3 });
    const definition = plain as ComponentDefinition;
    const uniquePins = verdict.valid && new Set(definition.pins.map((pin) => pin.id)).size === definition.pins.length;
    if (verdict.valid && uniquePins && !byId.has(definition.id)) {
      accepted.push(definition);
      byId.set(definition.id, definition);
    } else {
      rejected += 1;
      if (rejected <= 5) log('warn', 'library', 'Rejected component definition', verdict.issues.map((issue) => `${issue.path}: ${issue.message}`));
    }
  }
  libraryStore.setState({ available: true, definitions: accepted, byId, rejected });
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
