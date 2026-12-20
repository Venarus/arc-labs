/**
 * Public integration API of @notreda/pcb-schematic (headless part).
 *
 * The module instance bundles the libraries, the current project snapshot, the
 * engines and the event bus. It works in two modes:
 *   controlled – the host owns the project. Edits are emitted as `command`
 *                events; the host applies them and calls `loadProject` with the
 *                new snapshot. Undo / redo requests of the user are emitted as
 *                `history` events, because the history is the host's as well.
 *   standalone – the module applies commands itself (with undo / redo) and
 *                emits `project` events.
 * Views (React editors, 3D viewer) are mounted through
 * `@notreda/pcb-schematic/react`, which receives this instance.
 */
import type { AutorouteOptions, AutorouteResult } from '../autorouting/autorouter';
import { buildZoneFillCommand, hasStaleZones, type ZoneFillOutcome } from '../copper-zones/zoneFill';
import type { DrcOptions, DrcResult } from '../drc/drc';
import { runErc, type ErcOptions, type ErcResult } from '../erc/erc';
import { MODULE_VERSION, type ManufacturingExportSettings, type ManufacturingPackage } from '../export/manufacturing';
import { createCustomFootprint, createDefaultFootprintLibrary, type CustomFootprintParams, type FootprintLibrary } from '../footprints/registry';
import type { FootprintDefinition } from '../footprints/types';
import { isSupportedStackup } from '../layers/layers';
import { createSimulationRequest, generateNetlist, type Netlist, type NetlistPurpose } from '../netlist/netlist';
import { autoPlaceFootprints, footprintsOffBoard, type AutoPlaceOptions, type AutoPlaceResult } from '../pcb/autoPlace';
import { copperConnectivity, type RatsnestLine } from '../pcb/connectivity';
import { fitBoardToContent, type FitBoardOptions, type FitBoardResult } from '../pcb/fitBoard';
import { flattenPcb } from '../pcb/flatten';
import { createEmptyProject } from '../pcb/model';
import { buildAutorouteCommand, type PcbContext } from '../pcb/operations';
import { applySyncPlan, computeSyncPlan, type ApplySyncOptions, type SyncPlan } from '../pcb/sync';
import { deriveNets } from '../connectivity/netDerivation';
import type { EditContext } from '../schematic/operations';
import type { EditCommand } from '../shared/commands';
import { ModuleError, type ValidationIssue } from '../shared/errors';
import { randomIdGenerator, type IdGenerator } from '../shared/ids';
import {
  EMPTY_SELECTION,
  SCHEMA_VERSION,
  type ComponentDefinition,
  type PcbDocument,
  type Project,
  type SchematicDocument,
  type Selection,
  type SimulationRequest,
} from '../shared/types';
import { createDefaultSymbolLibrary, type SymbolLibrary } from '../symbols/registry';
import type { SymbolDefinition } from '../symbols/types';
import { EngineClient, type EngineJob, type EngineProgress, type WorkerFactory } from '../workers/client';
import { scopeLibraryPayload, type LibraryPayload } from '../workers/protocol';
import { adaptProjectSnapshot } from './adapters';
import { createProjectStore, type ProjectStore } from './store';

export interface ModuleCapabilities {
  schemaVersion: typeof SCHEMA_VERSION;
  moduleVersion: string;
  schematicEditor: boolean;
  pcbEditor: boolean;
  /** WebGL availability is detected when a 3D viewer is mounted; null = not probed yet. */
  viewer3d: boolean | null;
  workers: boolean;
  copperLayers: number[];
  manualRouting: boolean;
  autoRouting: boolean;
  copperZones: boolean;
  multiSheet: boolean;
  exports: string[];
  experimental: string[];
  unsupported: string[];
}

export interface HistoryAvailability {
  canUndo: boolean;
  canRedo: boolean;
}

export interface ModuleEvents {
  /** An edit the user made. In controlled mode the host must apply it. */
  command: EditCommand;
  /** The project snapshot changed (after loadProject, a standalone command, undo or redo). */
  project: Project;
  selection: Selection;
  /**
   * Controlled mode only: the user asked for undo / redo inside an editor
   * (toolbar button, Ctrl+Z / Ctrl+Y). The host performs it on its own history
   * and loads the resulting snapshot.
   */
  history: { action: 'undo' | 'redo' };
  /** Controlled mode only: the availability reported with `setHistoryState` changed. */
  historyState: HistoryAvailability;
  error: ModuleError;
  disposed: undefined;
}

export interface ModuleOptions {
  mode?: 'controlled' | 'standalone';
  locale?: string;
  idGenerator?: IdGenerator;
  /** Creates the engine worker. Without it engines run on the calling thread. */
  workerFactory?: WorkerFactory;
  project?: Project;
  /**
   * Symbol library of this instance; the built-in library by default.
   *
   * A host with a component catalogue of its own passes an empty `SymbolLibrary` and registers
   * its parts with `registerSymbol` / `registerComponentDefinition`: the editors then offer
   * exactly those parts. Registrations made through the module are also handed to the engine
   * worker, which adds them to the built-in library on its side.
   */
  symbols?: SymbolLibrary;
}

export interface LoadResult {
  ok: boolean;
  issues: ValidationIssue[];
  notes: string[];
}

type Listener<K extends keyof ModuleEvents> = (payload: ModuleEvents[K]) => void;

export interface PcbSchematicModule {
  readonly version: string;
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly mode: 'controlled' | 'standalone';
  readonly symbols: SymbolLibrary;
  readonly footprints: FootprintLibrary;
  readonly idGenerator: IdGenerator;
  locale: string;
  getCapabilities(): ModuleCapabilities;
  /** Validates and loads a project snapshot from the host. */
  loadProject(snapshot: unknown): LoadResult;
  getProject(): Project;
  getSchematicDocument(): SchematicDocument;
  getPcbDocument(): PcbDocument;
  registerSymbol(definition: SymbolDefinition): void;
  registerComponentDefinition(definition: ComponentDefinition, aliases?: string[]): void;
  registerFootprint(definition: FootprintDefinition): void;
  createCustomFootprint(params: CustomFootprintParams): FootprintDefinition;
  getSelection(): Selection;
  /** Sets the shared selection (for example from the 3D workspace). */
  setSelection(selection: Selection): void;
  /** Emits an editing command (and applies it in standalone mode). */
  dispatch(command: EditCommand): void;
  /**
   * Standalone mode: undoes / redoes the last command. Controlled mode: emits a
   * `history` request for the host (only while the host reported that it can).
   * Returns false when there is nothing to undo / redo.
   */
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /**
   * Controlled mode: the host reports whether it can undo / redo, which enables
   * the toolbar buttons and shortcuts of the editors. Ignored in standalone
   * mode, where the module keeps the history itself.
   */
  setHistoryState(state: HistoryAvailability): void;
  on<K extends keyof ModuleEvents>(event: K, listener: Listener<K>): () => void;
  generateNetlist(purpose?: NetlistPurpose): Netlist;
  createSimulationRequest(analysis?: SimulationRequest['analysis']): SimulationRequest;
  runErc(options?: Omit<ErcOptions, 'footprints'>): ErcResult;
  runDrc(options?: DrcOptions, onProgress?: (progress: EngineProgress) => void): EngineJob<DrcResult>;
  getRatsnest(): RatsnestLine[];
  computeSyncPlan(): SyncPlan;
  /** Emits the command for the accepted part of a schematic -> PCB update. */
  applySyncPlan(plan: SyncPlan, options?: ApplySyncOptions): void;
  /** Identifiers of the footprints that are not on the board (a transfer parks new ones next to it). */
  footprintsOffBoard(): string[];
  /**
   * Puts footprints on the board - the given ones, or all that wait next to it - and emits the
   * command. A rectangular board grows when they do not fit. Nothing on the board is moved.
   */
  autoPlace(options?: AutoPlaceOptions): AutoPlaceResult;
  /**
   * Sets a rectangular board to the size its content needs - footprints, copper, holes and texts
   * with a margin - and emits the command. Nothing on the board is moved; the result says why
   * nothing changed when that is the case.
   */
  fitBoard(options?: FitBoardOptions): FitBoardResult;
  /** Starts automatic routing. The result is NOT applied; pass it to applyAutoroute. */
  autoRoute(options?: AutorouteOptions, onProgress?: (progress: EngineProgress) => void): EngineJob<AutorouteResult>;
  cancelAutoRoute(): void;
  applyAutoroute(result: AutorouteResult): void;
  /** Recomputes copper zone fills and emits the command that stores them. */
  refillZones(onProgress?: (progress: EngineProgress) => void): EngineJob<ZoneFillOutcome>;
  zonesAreStale(): boolean;
  exportManufacturing(settings?: ManufacturingExportSettings): EngineJob<ManufacturingPackage>;
  /** Contexts for calling the operation builders directly. */
  schematicContext(): EditContext;
  pcbContext(): PcbContext;
  /** Internal: lets the React layer report WebGL availability. */
  reportWebgl(available: boolean): void;
  dispose(): void;
}

export function createPcbSchematicModule(options: ModuleOptions = {}): PcbSchematicModule {
  const mode = options.mode ?? 'standalone';
  const idGenerator = options.idGenerator ?? randomIdGenerator;
  const symbols = options.symbols ?? createDefaultSymbolLibrary();
  const footprints = createDefaultFootprintLibrary();
  // Registrations made through this instance, by identifier: what an engine worker needs besides
  // the built-in libraries. A host may register thousands of parts, so these are maps, and the
  // payload of a task is put together when the task starts.
  const customSymbols = new Map<string, SymbolDefinition>();
  const customComponents = new Map<string, ComponentDefinition>();
  const customAliases = new Map<string, string>();
  const customFootprints = new Map<string, FootprintDefinition>();
  /** A registration that replaces an earlier one moves to the end, as if it had just been made. */
  const record = <T>(map: Map<string, T>, id: string, value: T): void => {
    map.delete(id);
    map.set(id, value);
  };
  const libraryPayload = (): LibraryPayload => ({
    symbols: [...customSymbols.values()],
    components: [...customComponents.values()],
    aliases: [...customAliases].map(([alias, definitionId]) => ({ alias, definitionId })),
    footprints: [...customFootprints.values()],
  });
  const listeners = new Map<keyof ModuleEvents, Set<Listener<keyof ModuleEvents>>>();
  let project: Project = options.project ?? createEmptyProject(idGenerator);
  let store: ProjectStore | null = mode === 'standalone' ? createProjectStore(project) : null;
  let selection: Selection = EMPTY_SELECTION;
  let disposed = false;
  let webgl: boolean | null = null;
  /** Undo / redo availability of the host (controlled mode). */
  let hostHistory: HistoryAvailability = { canUndo: false, canRedo: false };
  let autorouteJob: EngineJob<AutorouteResult> | null = null;
  const jobs = new Set<EngineJob<unknown>>();

  const emit = <K extends keyof ModuleEvents>(event: K, payload: ModuleEvents[K]): void => {
    for (const listener of [...(listeners.get(event) ?? [])]) {
      (listener as Listener<K>)(payload);
    }
  };
  const guard = (): void => {
    if (disposed) {
      throw new ModuleError('DISPOSED', 'The module instance was disposed');
    }
  };
  const engine = new EngineClient({
    workerFactory: options.workerFactory,
    getLibraries: () => ({ symbols, footprints }),
    getLibraryPayload: libraryPayload,
    scopePayload: scopeLibraryPayload,
  });
  const track = <T>(job: EngineJob<T>): EngineJob<T> => {
    jobs.add(job as EngineJob<unknown>);
    const done = (): void => {
      jobs.delete(job as EngineJob<unknown>);
    };
    job.promise.then(done, done);
    return job;
  };
  /** Controlled mode: hands an undo / redo request of the user to the host. */
  const requestHistory = (action: 'undo' | 'redo'): boolean => {
    if (disposed || mode !== 'controlled' || !(action === 'undo' ? hostHistory.canUndo : hostHistory.canRedo)) {
      return false;
    }
    emit('history', { action });
    return true;
  };
  const subscribeStore = (): void => {
    store?.subscribe((next) => {
      project = next;
      emit('project', project);
    });
  };
  subscribeStore();

  const api: PcbSchematicModule = {
    version: MODULE_VERSION,
    schemaVersion: SCHEMA_VERSION,
    mode,
    symbols,
    footprints,
    idGenerator,
    locale: options.locale ?? 'tr',
    getCapabilities() {
      return {
        schemaVersion: SCHEMA_VERSION,
        moduleVersion: MODULE_VERSION,
        schematicEditor: true,
        pcbEditor: true,
        viewer3d: webgl,
        workers: engine.usesWorkers,
        copperLayers: [1, 2, 4],
        manualRouting: true,
        autoRouting: true,
        copperZones: true,
        multiSheet: true,
        exports: ['gerber-x2', 'excellon-xnc', 'bom-csv', 'pick-place-csv', 'zip', 'netlist-json'],
        experimental: ['autorouter', 'copper-zones', 'four-layer-boards', 'spice-text-netlist', 'custom-footprint-templates'],
        unsupported: ['blind-buried-vias', 'differential-pairs', 'length-tuning', 'hierarchical-sheets', 'push-and-shove-routing', 'arc-tracks'],
      };
    },
    loadProject(snapshot) {
      guard();
      const adapted = adaptProjectSnapshot(snapshot, symbols, idGenerator);
      if (!adapted.project) {
        const error = new ModuleError('INVALID_DOCUMENT', 'The project snapshot is not valid', adapted.issues);
        emit('error', error);
        return { ok: false, issues: adapted.issues, notes: adapted.notes };
      }
      if (!isSupportedStackup(adapted.project.pcb.stackup)) {
        adapted.notes.push('The copper stackup is not one of the supported 1 / 2 / 4 layer configurations; DRC will report it.');
      }
      project = adapted.project;
      if (store) {
        store.load(project);
      } else {
        emit('project', project);
      }
      return { ok: true, issues: [], notes: adapted.notes };
    },
    getProject: () => project,
    getSchematicDocument: () => project.schematic,
    getPcbDocument: () => project.pcb,
    registerSymbol(definition) {
      guard();
      symbols.registerSymbol(definition);
      record(customSymbols, definition.id, definition);
    },
    registerComponentDefinition(definition, aliases = []) {
      guard();
      symbols.registerComponentDefinition(definition);
      record(customComponents, definition.id, definition);
      for (const alias of aliases) {
        symbols.registerAlias(alias, definition.id);
        record(customAliases, alias, definition.id);
      }
    },
    registerFootprint(definition) {
      guard();
      footprints.register(definition);
      record(customFootprints, definition.id, definition);
    },
    createCustomFootprint(params) {
      guard();
      const definition = createCustomFootprint(params);
      api.registerFootprint(definition);
      return definition;
    },
    getSelection: () => selection,
    setSelection(next) {
      selection = next;
      emit('selection', selection);
    },
    dispatch(command) {
      guard();
      if (command.type === 'batch' && command.commands.length === 0) {
        return;
      }
      emit('command', command);
      if (store) {
        try {
          store.dispatch(command);
        } catch (error) {
          const wrapped = error instanceof ModuleError ? error : new ModuleError('INVALID_COMMAND', String(error));
          emit('error', wrapped);
          throw wrapped;
        }
      }
    },
    undo: () => (store ? store.undo() : requestHistory('undo')),
    redo: () => (store ? store.redo() : requestHistory('redo')),
    canUndo: () => (store ? store.canUndo() : mode === 'controlled' && hostHistory.canUndo),
    canRedo: () => (store ? store.canRedo() : mode === 'controlled' && hostHistory.canRedo),
    setHistoryState(state) {
      if (disposed || mode !== 'controlled') {
        return;
      }
      const next: HistoryAvailability = { canUndo: state.canUndo === true, canRedo: state.canRedo === true };
      if (next.canUndo !== hostHistory.canUndo || next.canRedo !== hostHistory.canRedo) {
        hostHistory = next;
        emit('historyState', next);
      }
    },
    on(event, listener) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener as Listener<keyof ModuleEvents>);
      return () => {
        listeners.get(event)?.delete(listener as Listener<keyof ModuleEvents>);
      };
    },
    generateNetlist: (purpose = 'full') => generateNetlist(project, symbols, purpose),
    createSimulationRequest: (analysis) => createSimulationRequest(project, symbols, analysis),
    runErc: (ercOptions = {}) => runErc(project, symbols, { locale: api.locale, ...ercOptions, footprints }),
    runDrc(drcOptions = {}, onProgress) {
      guard();
      return track(engine.run('drc', { project, options: { locale: api.locale, ...drcOptions } }, onProgress));
    },
    getRatsnest: () => copperConnectivity(flattenPcb(project, footprints, symbols)).ratsnest,
    computeSyncPlan: () => computeSyncPlan(project, api.pcbContext()),
    applySyncPlan(plan, syncOptions) {
      api.dispatch(applySyncPlan(project, api.pcbContext(), plan, syncOptions));
    },
    footprintsOffBoard: () => footprintsOffBoard(project, api.pcbContext()).map((instance) => instance.id),
    autoPlace(placeOptions) {
      guard();
      const result = autoPlaceFootprints(project, api.pcbContext(), placeOptions);
      if (result.command.commands.length > 0) {
        api.dispatch(result.command);
      }
      return result;
    },
    fitBoard(fitOptions) {
      guard();
      const result = fitBoardToContent(project, api.pcbContext(), fitOptions);
      if (result.command.commands.length > 0) {
        api.dispatch(result.command);
      }
      return result;
    },
    autoRoute(routeOptions = {}, onProgress) {
      guard();
      autorouteJob?.cancel();
      const job = track(engine.run('autoroute', { project, options: routeOptions }, onProgress));
      autorouteJob = job;
      const clear = (): void => {
        if (autorouteJob === job) {
          autorouteJob = null;
        }
      };
      job.promise.then(clear, clear);
      return job;
    },
    cancelAutoRoute() {
      autorouteJob?.cancel();
    },
    applyAutoroute(result) {
      if (result.tracks.length === 0 && result.vias.length === 0) {
        return;
      }
      api.dispatch(buildAutorouteCommand(project, api.pcbContext(), result).command);
    },
    refillZones(onProgress) {
      guard();
      const source = project;
      const job = track(engine.run('zones', { project: source }, onProgress));
      const applied = job.promise.then((outcome) => {
        // Only store the fills when the project did not change meanwhile.
        if (!disposed && project === source) {
          api.dispatch(buildZoneFillCommand(project, outcome.fills));
        }
        return outcome;
      });
      return { promise: applied, cancel: job.cancel };
    },
    zonesAreStale: () => hasStaleZones(project, footprints, symbols),
    exportManufacturing(settings = {}) {
      guard();
      return track(engine.run('export', { project, settings: { locale: api.locale, ...settings } }));
    },
    schematicContext: () => ({ library: symbols, idGenerator }),
    pcbContext: () => ({ symbols, footprints, idGenerator }),
    reportWebgl(available) {
      webgl = available;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const job of [...jobs]) {
        job.cancel();
      }
      jobs.clear();
      engine.dispose();
      store = null;
      emit('disposed', undefined);
      listeners.clear();
    },
  };
  return api;
}

/** Re-derives the nets from the schematic and emits them when they differ (utility for hosts). */
export function syncNetsFromSchematic(module: PcbSchematicModule): void {
  const derived = deriveNets(module.getProject(), module.symbols, module.idGenerator);
  if (derived.changed) {
    module.dispatch({ type: 'batch', label: 'Bağlantıları güncelle', commands: [{ type: 'nets.replace', nets: derived.nets }] });
  }
}
