/**
 * INTEGRATION TRIAL PAGE - the real core of NOTREDA Labs (PC 1) with the real 3D engine (PC 2).
 *
 * What is real here
 * - From NOTREDA_LABS_PC01, loaded from its source files: the project session with its undo
 *   history, the command reducer and the connectivity model behind it, the project and schema
 *   validators, the serializer, the module registry, the contract constants.
 * - From this package: the module object of `@notreda/engine3d/core`, the engine, WebGL.
 * - The optional temporary test library module, registered in place of `@notreda/components`.
 *
 * What is not PC 1 here
 * - The page itself. The user interface and the Electron shell of the core are not loaded: the
 *   core's renderer needs its own preload bridge and build. The glue between session, registry
 *   and module context is written out below the way the core does it in
 *   `src/renderer/app/services.ts` (`createModuleContext`, `refreshLibrary`) and
 *   `src/renderer/shell/useMountedView.ts` / `Viewport3D.tsx` (how a viewport is requested).
 *
 * The page is driven by `scripts/e2e-core-main.mjs` through `window.__CORE_HOST__`.
 * It is built only on request (`npm run build:corehost`) and needs the folder of PC 1 next to
 * this package.
 */
import { embeddedDefinitionResolver } from '../../../NOTREDA_LABS_PC01/src/core/project/definitions';
import { createDefaultExchangeRegistry } from '../../../NOTREDA_LABS_PC01/src/core/project/exchange';
import { createEmptyProject } from '../../../NOTREDA_LABS_PC01/src/core/project/factory';
import type { ProjectCommand } from '../../../NOTREDA_LABS_PC01/src/core/project/commands';
import { ProjectSession } from '../../../NOTREDA_LABS_PC01/src/core/project/projectSession';
import { loadProjectFromText, serializeProject } from '../../../NOTREDA_LABS_PC01/src/core/project/serialization';
import { validateAgainstSchema } from '../../../NOTREDA_LABS_PC01/src/core/validation/jsonSchemaValidator';
import { validateProjectDocument } from '../../../NOTREDA_LABS_PC01/src/core/validation/projectValidator';
import type {
  Engine3DViewport,
  Engine3DViewportOptions,
  ViewOrientation,
  ViewportTool,
} from '../../../NOTREDA_LABS_PC01/src/integration/moduleApis';
import { ModuleRegistry } from '../../../NOTREDA_LABS_PC01/src/integration/moduleRegistry';
import type { ModuleContext, ModuleEvent, Selection } from '../../../NOTREDA_LABS_PC01/src/integration/moduleTypes';
import { ASSET_PATH_PATTERN, schemaFor } from '../../../NOTREDA_LABS_PC01/src/shared/contract/schemas';
import type { ComponentDefinition, Project, SimulationResult } from '../../../NOTREDA_LABS_PC01/src/shared/contract/types';
import { CONTRACT_VERSION, type ModuleId } from '../../../NOTREDA_LABS_PC01/src/shared/contract/version';
import type { Engine3D, EngineMessage } from '../../src/engine/Engine3D';
import { createEngine3DModule, createTestLibraryModule } from '../../src/integration/core';
import type { CoreEngine3DViewport } from '../../src/integration/core';
import type { Vec3 } from '../../src/shared/contract';
import './host.css';

// ---------------------------------------------------------------------------------------------
// Host state (what the core keeps in its stores)
// ---------------------------------------------------------------------------------------------

interface LibraryState {
  available: boolean;
  definitions: ComponentDefinition[];
  byId: Map<string, ComponentDefinition>;
  rejected: number;
}

interface Diagnostic {
  severity: string;
  message: string;
  details?: string;
}

let library: LibraryState = { available: false, definitions: [], byId: new Map(), rejected: 0 };
const libraryListeners = new Set<() => void>();
let selection: Selection = null;
const selectionListeners = new Set<() => void>();
let language = 'tr';
const localeListeners = new Set<() => void>();
const diagnostics: Diagnostic[] = [];
const moduleEvents: ModuleEvent[] = [];
const cspViolations: string[] = [];
const pageErrors: string[] = [];
const engineMessages: Array<{ level: string; code: string | null; text: string }> = [];

/** What the toolbar of the core holds: tool, view and grid switch (see `uiStore` of the core). */
const ui: { tool: ViewportTool; orientation: ViewOrientation; gridVisible: boolean } = {
  tool: 'select',
  orientation: 'isometric',
  gridVisible: true,
};

document.addEventListener('securitypolicyviolation', (event) => {
  cspViolations.push(`${event.violatedDirective}: ${event.blockedURI || event.sourceFile || 'inline'}`);
});
window.addEventListener('error', (event) => {
  pageErrors.push(String(event.message));
});
window.addEventListener('unhandledrejection', (event) => {
  pageErrors.push(`unhandled rejection: ${String((event.reason as Error | undefined)?.message ?? event.reason)}`);
});

const libraryResolver = (definitionId: string): ComponentDefinition | undefined => library.byId.get(definitionId);

const session = new ProjectSession({ context: () => ({ resolver: libraryResolver }) });
const exchange = createDefaultExchangeRegistry();

function resolveDefinition(definitionId: string): ComponentDefinition | undefined {
  const document = session.getDocument();
  return (document ? embeddedDefinitionResolver(document)(definitionId) : undefined) ?? libraryResolver(definitionId);
}

function setSelection(next: Selection): void {
  if (selection?.kind === next?.kind && selection?.id === next?.id) {
    return;
  }
  selection = next;
  for (const listener of Array.from(selectionListeners)) {
    listener();
  }
}

// ---------------------------------------------------------------------------------------------
// Module context and registry (as in src/renderer/app/services.ts of the core)
// ---------------------------------------------------------------------------------------------

const assetPathExpression = new RegExp(ASSET_PATH_PATTERN, 'u');

function createModuleContext(moduleId: ModuleId): ModuleContext {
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
    host: { name: 'NOTREDA Labs', version: '0.1.0', contractVersion: CONTRACT_VERSION },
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
      get: () => selection,
      set: (next) => {
        if (next === null) {
          setSelection(null);
        } else if (['component', 'wire', 'net'].includes(next.kind) && typeof next.id === 'string') {
          setSelection({ kind: next.kind, id: next.id });
        }
      },
      subscribe: (listener) => {
        let last = selection;
        const guarded = guard('selection listener', listener);
        const notify = (): void => {
          if (selection !== last) {
            last = selection;
            guarded(selection);
          }
        };
        selectionListeners.add(notify);
        return () => {
          selectionListeners.delete(notify);
        };
      },
    },
    definitions: {
      resolve: resolveDefinition,
      list: () => library.definitions,
      subscribe: (listener) => {
        const guarded = guard('definitions listener', listener);
        libraryListeners.add(guarded);
        return () => {
          libraryListeners.delete(guarded);
        };
      },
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
        const diagnostic: Diagnostic = { severity, message: `${moduleId}: ${String(entry.message).slice(0, 2000)}` };
        if (entry.details !== undefined) {
          diagnostic.details = entry.details;
        }
        diagnostics.push(diagnostic);
      },
    },
    logger: {
      debug: () => undefined,
      info: () => undefined,
      warn: (message) => {
        diagnostics.push({ severity: 'log-warn', message: `${moduleId}: ${message}` });
      },
      error: (message) => {
        diagnostics.push({ severity: 'log-error', message: `${moduleId}: ${message}` });
      },
    },
    locale: {
      getLanguage: () => language,
      subscribe: (listener) => {
        const guarded = guard('locale listener', listener);
        localeListeners.add(guarded);
        return () => {
          localeListeners.delete(guarded);
        };
      },
    },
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

const registry = new ModuleRegistry({
  contractVersion: CONTRACT_VERSION,
  createContext: createModuleContext,
  onEvent: (event) => {
    moduleEvents.push(event);
  },
});

/** Loads the definitions of the library module and validates each one, as the core does. */
async function refreshLibrary(): Promise<void> {
  const result = await registry.callAsync('@notreda/components', 'listDefinitions', (api) => api.listDefinitions());
  if (!result.ok) {
    library = { available: false, definitions: [], byId: new Map(), rejected: 0 };
    return;
  }
  const schema = schemaFor('ComponentDefinition');
  const accepted: ComponentDefinition[] = [];
  const byId = new Map<string, ComponentDefinition>();
  let rejected = 0;
  for (const candidate of Array.isArray(result.value) ? result.value : []) {
    const plain = JSON.parse(JSON.stringify(candidate)) as ComponentDefinition;
    const verdict = validateAgainstSchema(schema, plain, { maxIssues: 3 });
    const uniquePins = verdict.valid && new Set(plain.pins.map((pin) => pin.id)).size === plain.pins.length;
    if (verdict.valid && uniquePins && !byId.has(plain.id)) {
      accepted.push(plain);
      byId.set(plain.id, plain);
    } else {
      rejected += 1;
    }
  }
  library = { available: true, definitions: accepted, byId, rejected };
  for (const listener of Array.from(libraryListeners)) {
    listener();
  }
}

// ---------------------------------------------------------------------------------------------
// The 3D workspace (as useMountedView.ts and Viewport3D.tsx of the core request it)
// ---------------------------------------------------------------------------------------------

let engine: Engine3D | null = null;
let view: Engine3DViewport | null = null;
let moduleHost: HTMLDivElement | null = null;

const engineModule = createEngine3DModule({
  onViewportCreated: (created) => {
    engine = created;
    created.on('message', (message: EngineMessage) => {
      engineMessages.push({ level: message.level, code: message.code, text: message.text });
    });
  },
});

function guarded(operation: string, run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    registry.reportFault('@notreda/engine3d', operation, error);
    return error instanceof Error ? error.message : String(error);
  }
}

async function mountViewport(): Promise<string | null> {
  if (view) {
    return 'a viewport is already mounted';
  }
  const container = document.getElementById('engine-container');
  if (!container) {
    return 'container missing';
  }
  const host = document.createElement('div');
  host.className = 'nl-module-host';
  container.appendChild(host);
  const options: Engine3DViewportOptions = {
    gridVisible: ui.gridVisible,
    gridSize: session.getDocument()?.settings.grid.size ?? 2.54,
    tool: ui.tool,
    orientation: ui.orientation,
    powerPreference: 'default',
    maxPixelRatio: 2,
  };
  const result = await registry.callAsync('@notreda/engine3d', 'createViewport', (api) => api.createViewport(host, options));
  if (!result.ok || !result.value) {
    host.remove();
    return result.ok ? 'The module did not return a view' : result.error;
  }
  view = result.value;
  moduleHost = host;
  return null;
}

function unmountViewport(): void {
  const current = view;
  if (current) {
    guarded('createViewport.dispose', () => current.dispose());
  }
  moduleHost?.remove();
  moduleHost = null;
  view = null;
  engine = null;
}

// ---------------------------------------------------------------------------------------------
// Automation API
// ---------------------------------------------------------------------------------------------

function requireEngine(): Engine3D {
  if (!engine) {
    throw new Error('No viewport is mounted');
  }
  return engine;
}

function toPage(position: Vec3): { x: number; y: number; visible: boolean } {
  const rect = (moduleHost as HTMLDivElement).getBoundingClientRect();
  const screen = requireEngine().worldToViewport(position);
  return { x: rect.left + screen.x, y: rect.top + screen.y, visible: screen.visible };
}

function componentByReference(reference: string): Project['components'][number] {
  const component = session.getDocument()?.components.find((entry) => entry.reference === reference);
  if (!component) {
    throw new Error(`No component ${reference}`);
  }
  return component;
}

const describePin = (document: Project, pin: { componentId: string; pinId: string }): string =>
  `${document.components.find((entry) => entry.id === pin.componentId)?.reference ?? pin.componentId}.${pin.pinId}`;

const automation = {
  ready: false,
  error: null as string | null,

  modules: () => registry.list().map((record) => ({ ...record })),
  moduleEvents: () => moduleEvents.map((event) => ({ ...event })),
  library: () => ({ available: library.available, count: library.definitions.length, rejected: library.rejected, ids: library.definitions.map((entry) => entry.id) }),

  mountViewport,
  unmountViewport,
  hasViewport: () => view !== null,

  // What the toolbar and the menus of the core call.
  setTool: (tool: ViewportTool) => {
    ui.tool = tool;
    return view ? guarded('setTool', () => (view as Engine3DViewport).setTool(tool)) : 'no viewport';
  },
  setView: (orientation: ViewOrientation) => {
    ui.orientation = orientation;
    return view ? guarded('setView', () => (view as Engine3DViewport).setView(orientation)) : 'no viewport';
  },
  zoom: (direction: 'in' | 'out') => (view ? guarded('zoom', () => (view as Engine3DViewport).zoom(direction)) : 'no viewport'),
  zoomToFit: () => (view ? guarded('zoomToFit', () => (view as Engine3DViewport).zoomToFit()) : 'no viewport'),
  setGridVisible: (visible: boolean) => {
    ui.gridVisible = visible;
    return view ? guarded('setGridVisible', () => (view as Engine3DViewport).setGridVisible(visible)) : 'no viewport';
  },
  /** The "add to project" button of the library panel: returns null when the engine took over. */
  beginPlacement: (definitionId: string) =>
    view ? guarded('beginPlacement', () => (view as Engine3DViewport).beginPlacement?.(definitionId)) : 'no viewport',
  setActive: (active: boolean) => (view ? guarded('setActive', () => (view as Engine3DViewport).setActive?.(active)) : 'no viewport'),
  getStats: () => view?.getStats?.() ?? null,
  /** What the core would do with a result of the simulation module (see INTEGRATION_GUIDE.md). */
  applySimulationResult: (result: SimulationResult | null) => (view as CoreEngine3DViewport | null)?.applySimulationResult(result) ?? false,

  // Project (the core's own commands).
  document: () => session.getDocument(),
  summary: () => {
    const document = session.getDocument();
    if (!document) {
      return null;
    }
    return {
      id: document.id,
      name: document.name,
      components: document.components.map((component) => component.reference),
      definitions: (document.definitions ?? []).map((definition) => definition.id),
      jumpers: document.wires
        .filter((wire) => wire.kind === 'jumper')
        .map((wire) => ({ id: wire.id, from: describePin(document, wire.from), to: describePin(document, wire.to), color: wire.color ?? null, netId: wire.netId })),
      contacts: document.wires
        .filter((wire) => wire.kind === 'contact')
        .map((wire) => `${describePin(document, wire.from)}>${describePin(document, wire.to)}`),
      nets: document.nets
        .map((net) => ({ id: net.id, name: net.name, class: net.class, pins: net.pins.map((pin) => describePin(document, pin)).sort() }))
        .sort((a, b) => (a.pins[0] ?? '').localeCompare(b.pins[0] ?? '')),
      extensions: document.extensions ?? null,
    };
  },
  component: (reference: string) => componentByReference(reference),
  dispatch: (command: ProjectCommand, label?: string) => {
    try {
      session.dispatch(command, label === undefined ? {} : { label });
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  },
  undo: () => session.undo(),
  redo: () => session.redo(),
  history: () => {
    const state = session.getState();
    return { ...session.getHistoryDepth(), undoLabel: state.undoLabel, redoLabel: state.redoLabel, dirty: state.dirty, revision: state.revision };
  },
  newProject: (name: string) => {
    session.load(createEmptyProject({ name, appVersion: '0.1.0' }));
    setSelection(null);
    return session.getDocument()?.id ?? null;
  },
  closeProject: () => {
    session.close();
    setSelection(null);
  },
  /** Writes the project with the serializer of the core and opens the text again. */
  saveAndReopen: () => {
    const document = session.getDocument();
    if (!document) {
      return null;
    }
    const text = serializeProject(document, { appVersion: '0.1.0' });
    const loaded = loadProjectFromText(text, { resolver: libraryResolver });
    session.load(loaded.project);
    return { bytes: text.length, errors: loaded.report.errorCount, warnings: loaded.report.warningCount };
  },
  validate: () => {
    const document = session.getDocument();
    return document ? validateProjectDocument(document, libraryResolver) : null;
  },

  selection: () => selection,
  select: (next: Selection) => setSelection(next),
  setLanguage: (next: string) => {
    language = next;
    document.documentElement.lang = next;
    for (const listener of Array.from(localeListeners)) {
      listener();
    }
  },

  diagnostics: () => diagnostics.map((entry) => ({ ...entry })),
  cspViolations: () => [...cspViolations],
  pageErrors: () => [...pageErrors],
  engineMessages: () => engineMessages.map((entry) => ({ ...entry })),

  // Probes into the mounted engine (to aim the pointer and to check what is shown).
  pinPage: (reference: string, pinId: string) => {
    const position = requireEngine().getPinWorldPosition({ componentId: componentByReference(reference).id, pinId });
    return position ? toPage(position) : null;
  },
  componentPage: (reference: string, lift = 0) => {
    const position = componentByReference(reference).transform.position;
    return toPage({ x: position.x, y: position.y + lift, z: position.z });
  },
  worldPage: (position: Vec3) => toPage(position),
  wireEndPage: (wireId: string, end: 'start' | 'end') => {
    const tip = requireEngine().debug.scene.wires.getEndTip(wireId, end);
    return tip ? toPage({ x: tip.x, y: tip.y, z: tip.z }) : null;
  },
  viewportRect: () => {
    const rect = (moduleHost as HTMLDivElement).getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  },
  engine: () => {
    const current = requireEngine();
    const stats = current.getStats();
    return {
      project: {
        id: current.getProject().id,
        components: current.getProject().components.map((component) => component.name),
        wires: current.getProject().wires.map((wire) => wire.id),
        nets: current.getProject().nets.length,
      },
      tool: current.getTool(),
      selection: current.getSelection(),
      operation: current.interaction.getOperationKind(),
      placing: current.interaction.getPlacementDefinitionId(),
      camera: current.getCameraState(),
      /** True while a view change is still being animated (`camera` is where it will end). */
      cameraAnimating: current.camera.isAnimating,
      gridVisible: current.isGridVisible(),
      suspended: current.isRenderingSuspended(),
      simulation: current.getSimulationStatus(),
      locale: current.i18n.locale,
      settings: current.getSettings(),
      markers: current.debug.scene.markers.count,
      scene: stats.scene,
      assets: stats.assets,
      render: stats.render,
      definitions: current.getComponentDefinitions().map((definition) => definition.id),
    };
  },
  focusViewport: () => {
    requireEngine().focus();
    return document.activeElement?.getAttribute('data-notreda-engine3d') ?? null;
  },
  whenAssetsReady: async () => {
    const current = requireEngine();
    const results = await current.preloadAssets(Array.from(new Set(current.getProject().components.map((component) => component.definitionId))));
    return results.map((entry) => ({ definitionId: entry.definitionId, ok: entry.ok, error: entry.error?.message ?? null }));
  },
  capture: () => requireEngine().captureImage('image/png'),
  dom: () => {
    const canvases = Array.from(document.querySelectorAll('canvas'));
    const first = canvases[0];
    const context = first ? first.getContext('webgl2') : null;
    return {
      canvases: canvases.length,
      width: first?.width ?? 0,
      height: first?.height ?? 0,
      contextLost: context ? context.isContextLost() : null,
      webgl: context ? String(context.getParameter(context.VERSION)) : null,
      moduleHosts: document.querySelectorAll('.nl-module-host').length,
      engineElements: document.querySelectorAll('[data-notreda-engine3d]').length,
      toast: document.querySelector('[data-notreda-engine3d="message"]')?.textContent ?? null,
      toastVisible: (document.querySelector('[data-notreda-engine3d="message"]') as HTMLElement | null)?.style.display === 'block',
      inlineStyleElements: document.querySelectorAll('style').length,
    };
  },
};

export type CoreHostAutomation = typeof automation;

declare global {
  interface Window {
    __CORE_HOST__?: CoreHostAutomation;
  }
}

async function start(): Promise<void> {
  const state = document.getElementById('host-state');
  window.__CORE_HOST__ = automation;
  try {
    // Activation order of the core: the library first, then the engine.
    await registry.registerAndActivate(createTestLibraryModule());
    await refreshLibrary();
    await registry.registerAndActivate(engineModule);
    session.load(createEmptyProject({ name: 'Entegrasyon denemesi', appVersion: '0.1.0' }));
    const problem = await mountViewport();
    if (problem) {
      throw new Error(problem);
    }
    automation.ready = true;
    if (state) {
      state.textContent = `modüller: ${registry.list().filter((record) => record.status === 'active').length}/4 etkin · sözleşme ${CONTRACT_VERSION}`;
    }
  } catch (error) {
    automation.error = error instanceof Error ? error.message : String(error);
    if (state) {
      state.textContent = `hata: ${automation.error}`;
    }
  }
}

void start();
