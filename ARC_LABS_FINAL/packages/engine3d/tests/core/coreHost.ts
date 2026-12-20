import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Vector3 } from 'three';
import { Engine3D } from '../../src/engine/Engine3D';
import type { Engine3DOptions, EngineMessage } from '../../src/engine/Engine3D';
import { CoreBridge } from '../../src/integration/core/CoreBridge';
import { toCoreDefinition } from '../../src/integration/core/definitions';
import type {
  CoreComponentDefinition,
  CoreComponentInstance,
  CoreModuleContext,
  CoreProject,
  CoreProjectCommand,
  CoreSelection,
  CoreWire,
} from '../../src/integration/core/hostTypes';
import type { PointerInfo } from '../../src/interaction/types';
import type { CameraState, PinReference, Vec3 } from '../../src/shared/contract';
import { createSequentialIdFactory } from '../../src/shared/ids';
import { fetchAssetFromDisk, testDefinitions } from '../helpers/workspace';

/**
 * Test host built on the REAL core of NOTREDA Labs.
 *
 * Inside the NOTREDA Labs workspace the tests load the source files of `@notreda/core` and
 * `@notreda/shared` (the former folder of PC 1) directly - the project session with its undo history, the command reducer, the
 * connectivity model, the validators, the module registry - and run the engine against them.
 * Nothing of the core is re-implemented or imitated here.
 *
 * The one part that cannot be loaded is the function that assembles the `ModuleContext`
 * (`createModuleContext` in `src/renderer/app/services.ts` of the core): it needs a browser
 * window and the Electron bridge. `createCoreHarness` assembles the same object around the
 * same `ProjectSession`, line for line where it matters (document and selection listeners,
 * definition resolution order).
 *
 * Without that folder the cross-module tests are skipped and say so.
 */

const PACKAGES_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
/** @notreda/core: project session, reducer, connectivity model, validators, module registry. */
export const CORE_ROOT = resolve(PACKAGES_ROOT, 'core');
/** @notreda/shared: the authoritative contract (TypeScript source and published files). */
export const SHARED_ROOT = resolve(PACKAGES_ROOT, 'shared');
/** The desktop application: sample projects shipped with the product. */
export const DESKTOP_ROOT = resolve(PACKAGES_ROOT, '..', 'apps', 'desktop');
export const CORE_AVAILABLE =
  existsSync(join(CORE_ROOT, 'src', 'core', 'project', 'projectSession.ts')) && existsSync(join(SHARED_ROOT, 'src', 'contract', 'schemas.ts'));

type Resolver = (definitionId: string) => CoreComponentDefinition | undefined;

export interface CoreSession {
  getDocument(): CoreProject | null;
  getState(): {
    document: CoreProject | null;
    revision: number;
    dirty: boolean;
    canUndo: boolean;
    canRedo: boolean;
    undoLabel: string | null;
    redoLabel: string | null;
  };
  subscribe(listener: () => void): () => void;
  load(document: CoreProject, options?: { dirty?: boolean }): void;
  close(): void;
  dispatch(command: unknown, options?: { label?: string; coalesceKey?: string }): boolean;
  undo(): boolean;
  redo(): boolean;
  getHistoryDepth(): { undo: number; redo: number };
}

export interface CoreValidationReport {
  schemaValid: boolean;
  schemaIssues: Array<{ path: string; message: string }>;
  integrityIssues: Array<{ severity: string; code: string; path: string; params: Record<string, string | number> }>;
  loadable: boolean;
  errorCount: number;
  warningCount: number;
}

export interface CoreModuleRecord {
  id: string;
  status: string;
  version: string | null;
  contractVersion: string | null;
  capabilities: readonly string[];
  errorCode: string | null;
  error: string | null;
}

export interface CoreRegistry {
  register(candidate: unknown): { ok: boolean; code?: string; message?: string; moduleId?: string };
  activate(moduleId: string): Promise<CoreModuleRecord>;
  deactivate(moduleId: string): Promise<CoreModuleRecord>;
  getApi(moduleId: string): unknown;
  hasCapability(capability: string): boolean;
  list(): readonly CoreModuleRecord[];
}

/** The parts of the core that the tests use, as exported by its source files. */
export interface CoreSources {
  ProjectSession: new (options?: { context?: () => { resolver?: Resolver } }) => CoreSession;
  createEmptyProject(options: { name: string; appVersion: string; now?: Date }): CoreProject;
  serializeProject(project: CoreProject, options: { appVersion: string; now?: Date }): string;
  loadProjectFromText(text: string, options?: { resolver?: Resolver }): { project: CoreProject; report: CoreValidationReport };
  validateProjectDocument(value: unknown, resolver?: Resolver): CoreValidationReport;
  validateAgainstSchema(
    schema: unknown,
    value: unknown,
    options?: { maxIssues?: number },
  ): { valid: boolean; issues: Array<{ path: string; message: string }> };
  schemaFor(entity: string): unknown;
  embeddedDefinitionResolver(project: CoreProject): Resolver;
  ModuleRegistry: new (options: {
    contractVersion: string;
    createContext(moduleId: string): unknown;
    onEvent?(event: { type: string; moduleId: string; message?: string }): void;
  }) => CoreRegistry;
  CONTRACT_VERSION: string;
}

let loading: Promise<CoreSources> | null = null;

async function importCore<T>(...segments: string[]): Promise<T> {
  // The specifier is computed, so that TypeScript and the bundler leave the sibling packages alone.
  const file =
    segments[0] === 'shared' && segments[1] === 'contract'
      ? join(SHARED_ROOT, 'src', 'contract', ...segments.slice(2))
      : join(CORE_ROOT, 'src', ...segments);
  return (await import(/* @vite-ignore */ file)) as T;
}

/** Loads the source files of the core. Call only when `CORE_AVAILABLE` is true. */
export function loadCore(): Promise<CoreSources> {
  loading ??= (async (): Promise<CoreSources> => {
    const [session, factory, serialization, projectValidator, schemaValidator, schemas, definitions, registry, version] =
      await Promise.all([
        importCore<Pick<CoreSources, 'ProjectSession'>>('core', 'project', 'projectSession.ts'),
        importCore<Pick<CoreSources, 'createEmptyProject'>>('core', 'project', 'factory.ts'),
        importCore<Pick<CoreSources, 'serializeProject' | 'loadProjectFromText'>>('core', 'project', 'serialization.ts'),
        importCore<Pick<CoreSources, 'validateProjectDocument'>>('core', 'validation', 'projectValidator.ts'),
        importCore<Pick<CoreSources, 'validateAgainstSchema'>>('core', 'validation', 'jsonSchemaValidator.ts'),
        importCore<Pick<CoreSources, 'schemaFor'>>('shared', 'contract', 'schemas.ts'),
        importCore<Pick<CoreSources, 'embeddedDefinitionResolver'>>('core', 'project', 'definitions.ts'),
        importCore<Pick<CoreSources, 'ModuleRegistry'>>('integration', 'moduleRegistry.ts'),
        importCore<Pick<CoreSources, 'CONTRACT_VERSION'>>('shared', 'contract', 'version.ts'),
      ]);
    return {
      ProjectSession: session.ProjectSession,
      createEmptyProject: factory.createEmptyProject,
      serializeProject: serialization.serializeProject,
      loadProjectFromText: serialization.loadProjectFromText,
      validateProjectDocument: projectValidator.validateProjectDocument,
      validateAgainstSchema: schemaValidator.validateAgainstSchema,
      schemaFor: schemas.schemaFor,
      embeddedDefinitionResolver: definitions.embeddedDefinitionResolver,
      ModuleRegistry: registry.ModuleRegistry,
      CONTRACT_VERSION: version.CONTRACT_VERSION,
    };
  })();
  return loading;
}

/** The nine temporary test components in the form of the shared contract. */
export function testLibrary(): CoreComponentDefinition[] {
  return testDefinitions().map((definition) => toCoreDefinition(definition));
}

export interface DiagnosticEntry {
  severity: 'info' | 'warning' | 'error';
  message: string;
  details?: string;
}

export interface CoreHarness {
  core: CoreSources;
  session: CoreSession;
  context: CoreModuleContext;
  diagnostics: DiagnosticEntry[];
  logs: Array<{ level: string; message: string; data?: unknown }>;
  /** Definitions of the component library, as the library module would deliver them. */
  library: Map<string, CoreComponentDefinition>;
  setLibrary(definitions: readonly CoreComponentDefinition[]): void;
  setLanguage(language: string): void;
  /** Dispatches a command the way the core's own user interface does. */
  dispatch(command: CoreProjectCommand, label?: string): boolean;
  document(): CoreProject;
  validate(): CoreValidationReport;
}

export interface CoreHarnessOptions {
  library?: readonly CoreComponentDefinition[];
  language?: string;
  /** Document to start with. Defaults to a new empty project; `null` starts without a project. */
  document?: CoreProject | null;
}

export function createCoreHarness(core: CoreSources, options: CoreHarnessOptions = {}): CoreHarness {
  const library = new Map<string, CoreComponentDefinition>();
  for (const definition of options.library ?? []) {
    library.set(definition.id, definition);
  }
  const session = new core.ProjectSession({ context: () => ({ resolver: (definitionId) => library.get(definitionId) }) });
  const initial = options.document === undefined ? core.createEmptyProject({ name: 'Test', appVersion: '0.1.0' }) : options.document;
  if (initial) {
    session.load(initial);
  }

  let selection: CoreSelection = null;
  let language = options.language ?? 'tr';
  const selectionListeners = new Set<(selection: CoreSelection) => void>();
  const definitionListeners = new Set<() => void>();
  const localeListeners = new Set<() => void>();
  const diagnostics: DiagnosticEntry[] = [];
  const logs: CoreHarness['logs'] = [];
  const log =
    (level: string) =>
    (message: string, data?: unknown): void => {
      logs.push({ level, message, data });
    };

  const context: CoreModuleContext = {
    host: { name: 'NOTREDA Labs', version: '0.1.0', contractVersion: core.CONTRACT_VERSION },
    project: {
      getDocument: () => session.getDocument(),
      subscribe: (listener) => {
        let last = session.getDocument();
        return session.subscribe(() => {
          const document = session.getDocument();
          if (document !== last) {
            last = document;
            listener(document);
          }
        });
      },
      dispatch: (command, dispatchOptions) => session.dispatch(command, dispatchOptions),
      undo: () => session.undo(),
      redo: () => session.redo(),
    },
    selection: {
      get: () => selection,
      set: (next) => {
        if (selection?.kind === next?.kind && selection?.id === next?.id) {
          return;
        }
        selection = next === null ? null : { kind: next.kind, id: next.id };
        for (const listener of Array.from(selectionListeners)) {
          listener(selection);
        }
      },
      subscribe: (listener) => {
        selectionListeners.add(listener);
        return () => {
          selectionListeners.delete(listener);
        };
      },
    },
    definitions: {
      resolve: (definitionId) => {
        const document = session.getDocument();
        return (document ? core.embeddedDefinitionResolver(document)(definitionId) : undefined) ?? library.get(definitionId);
      },
      list: () => Array.from(library.values()),
      subscribe: (listener) => {
        definitionListeners.add(listener);
        return () => {
          definitionListeners.delete(listener);
        };
      },
    },
    diagnostics: {
      report: (entry) => {
        diagnostics.push(entry);
      },
    },
    logger: { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') },
    locale: {
      getLanguage: () => language,
      subscribe: (listener) => {
        localeListeners.add(listener);
        return () => {
          localeListeners.delete(listener);
        };
      },
    },
    assets: {
      resolveUrl: (relativePath) => `notreda://app/module-assets/${relativePath}`,
    },
  };

  const document = (): CoreProject => {
    const current = session.getDocument();
    if (!current) {
      throw new Error('No project is open');
    }
    return current;
  };

  return {
    core,
    session,
    context,
    diagnostics,
    logs,
    library,
    setLibrary: (definitions) => {
      library.clear();
      for (const definition of definitions) {
        library.set(definition.id, definition);
      }
      for (const listener of Array.from(definitionListeners)) {
        listener();
      }
    },
    setLanguage: (next) => {
      language = next;
      for (const listener of Array.from(localeListeners)) {
        listener();
      }
    },
    dispatch: (command, label) => session.dispatch(command, label === undefined ? {} : { label }),
    document,
    validate: () => core.validateProjectDocument(document(), (definitionId) => library.get(definitionId)),
  };
}

export interface CoreWorkspace extends CoreHarness {
  engine: Engine3D;
  bridge: CoreBridge;
  messages: EngineMessage[];
  /** Camera per project, as the module keeps it between viewports. */
  views: Map<string, CameraState>;
  /** Component of the core document by its reference designator. */
  component(reference: string): CoreComponentInstance;
  componentById(id: string): CoreComponentInstance;
  wires(kind: CoreWire['kind']): CoreWire[];
  /** Nets of the core as sorted lists of "REFERENCE.pin", sorted by their first entry. */
  nets(): string[][];
  /** Members of the net of a pin as "REFERENCE.pin", or null when the pin is in no net. */
  netOf(pin: PinReference): string[] | null;
  dispose(): void;
}

export interface CoreWorkspaceOptions extends CoreHarnessOptions {
  engine?: Engine3DOptions;
}

/** Headless engine connected to the real core session through `CoreBridge`. */
export function createCoreWorkspace(core: CoreSources, options: CoreWorkspaceOptions = {}): CoreWorkspace {
  const harness = createCoreHarness(core, { library: options.library ?? testLibrary(), ...options });
  const idFactory = createSequentialIdFactory();
  const engine = new Engine3D({
    fetchAsset: fetchAssetFromDisk,
    idFactory,
    settings: { toolShortcuts: false },
    ...options.engine,
  });
  engine.setHeadlessViewport(1280, 720);
  const messages: EngineMessage[] = [];
  engine.on('message', (message) => messages.push(message));
  const views = new Map<string, CameraState>();
  const bridge = new CoreBridge(engine, harness.context, {
    idFactory,
    views: {
      get: (projectId) => views.get(projectId),
      set: (projectId, camera) => {
        views.set(projectId, camera);
      },
    },
  });
  bridge.connect();

  const describePin = (pin: PinReference): string => {
    const component = harness.document().components.find((entry) => entry.id === pin.componentId);
    return `${component?.reference ?? pin.componentId}.${pin.pinId}`;
  };

  return {
    ...harness,
    engine,
    bridge,
    messages,
    views,
    component: (reference) => {
      const component = harness.document().components.find((entry) => entry.reference === reference);
      if (!component) {
        throw new Error(`No component ${reference}`);
      }
      return component;
    },
    componentById: (id) => {
      const component = harness.document().components.find((entry) => entry.id === id);
      if (!component) {
        throw new Error(`No component ${id}`);
      }
      return component;
    },
    wires: (kind) => harness.document().wires.filter((wire) => wire.kind === kind),
    nets: () =>
      harness
        .document()
        .nets.map((net) => net.pins.map(describePin).sort())
        .sort((a, b) => (a[0] as string).localeCompare(b[0] as string)),
    netOf: (pin) => {
      const net = harness
        .document()
        .nets.find((entry) => entry.pins.some((member) => member.componentId === pin.componentId && member.pinId === pin.pinId));
      return net ? net.pins.map(describePin).sort() : null;
    },
    dispose: () => {
      bridge.dispose();
      engine.dispose();
    },
  };
}

/** Places a component through the engine and fails with the engine's message when rejected. */
export function placeIn(workspace: CoreWorkspace, definitionId: string, x: number, z: number, rotationY = 0): string {
  if (!workspace.bridge.ensureDefinition(definitionId)) {
    throw new Error(`The engine cannot use the definition ${definitionId}`);
  }
  const id = workspace.engine.placeComponent(definitionId, { x, y: 0, z }, rotationY);
  if (id === null) {
    const last = workspace.messages[workspace.messages.length - 1];
    throw new Error(`Placement of ${definitionId} at (${x}, ${z}) was rejected: ${last?.text ?? 'no message'}`);
  }
  return id;
}

/** Connects two pins with a jumper wire through the engine. */
export function connectIn(workspace: CoreWorkspace, start: PinReference, end: PinReference): string {
  const id = workspace.engine.connectPins(start, end);
  if (id === null) {
    const last = workspace.messages[workspace.messages.length - 1];
    throw new Error(`Wire ${start.componentId}.${start.pinId} -> ${end.componentId}.${end.pinId} was rejected: ${last?.text ?? 'no message'}`);
  }
  return id;
}

/** A top-down orthographic camera makes world positions map to pixels predictably. */
export function lookFromAbove(engine: Engine3D): void {
  engine.setCameraState({ projection: 'orthographic', target: { x: 0, y: 0, z: 0 }, distance: 400, azimuth: 0, polar: 0 });
}

function pointerAtWorld(engine: Engine3D, world: Vec3 | Vector3): PointerInfo {
  const screen = engine.worldToViewport({ x: world.x, y: world.y, z: world.z });
  return engine.pointerAt(screen.x, screen.y);
}

/** Presses the primary button at `from`, moves to `to` and releases, as the DOM layer reports it. */
export function dragInWorld(engine: Engine3D, from: Vec3 | Vector3, to: Vec3 | Vector3, steps = 6): void {
  const { interaction } = engine;
  const start = pointerAtWorld(engine, from);
  const end = pointerAtWorld(engine, to);
  interaction.pointerMove(start);
  interaction.pointerDown(start);
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    interaction.pointerMove(engine.pointerAt(start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t));
  }
  interaction.pointerUp(end);
}
