/**
 * The schematic and PCB editors of @notreda/pcb-schematic as a part of the application.
 *
 * One instance of the editors runs in controlled mode: it holds a projection of the core
 * document and never changes anything itself. This service is its host:
 *
 *   core document changes  ->  projection (projection.ts) -> drawing completed (reconcile.ts)
 *                          ->  module.loadProject(...)
 *   edit in an editor      ->  command of the editors -> commands of the core (commands.ts)
 *                          ->  dispatched to the project session (one undo step)
 *   undo / redo in an editor -> undo / redo of the project session
 *
 * The editors are brought up to date while one of their views is open and whenever an
 * operation (rule check, routing, export) needs the current circuit; a project that is only
 * edited in the 3D workspace costs nothing here.
 *
 * This file has no DOM dependency: the tests drive it in Node with the real editors.
 */
import type { ProjectCommand } from '@notreda/core/src/core/project/commands';
import {
  createPcbSchematicModule,
  describeDrawing,
  exportPcbDrawing,
  exportSchematicDrawing,
  SymbolLibrary,
  type DrawingDescription,
  type DrawingOptions,
  type DrawingResult,
  type PcbLayerId,
  type DrcResult,
  type EditCommand,
  type ErcResult,
  type ManufacturingExportSettings,
  type ManufacturingPackage,
  type PcbSchematicModule,
  type Project as EdaProject,
  type Selection as EdaSelection,
  type WorkerFactory,
  validateProject,
} from '@notreda/pcb-schematic';
import type { ComponentDefinition, Project } from '@notreda/shared';
import { translateEdit, type Refusal } from './commands';
import { EdaLibrary, type EdaPart } from './library';
import { Projector, type Projection, type ProjectionNote } from './projection';
import { reconcileSchematic, type ReconcileResult } from './reconcile';

export type HostSelection = { kind: 'component' | 'wire' | 'net'; id: string } | null;

/** What the service needs from the application. */
export interface EdaHost {
  getDocument(): Project | null;
  /** Called after every change of the document or of the undo / redo availability. */
  subscribe(listener: () => void): () => void;
  dispatch(command: ProjectCommand): boolean;
  undo(): boolean;
  redo(): boolean;
  history(): { canUndo: boolean; canRedo: boolean };
  resolve(definitionId: string): ComponentDefinition | undefined;
  /**
   * Every definition of the component library. The parts among them are offered in the
   * component list of the schematic editor, so a part can be added there as well as on the
   * bench. Without it only the parts the project already uses are offered.
   */
  definitions?(): readonly ComponentDefinition[];
  /**
   * A land pattern the editors do not have themselves: one an expansion package of the component
   * library brings. Undefined when the application knows no such footprint.
   */
  footprint?(footprintId: string): unknown;
  createId(prefix: string): string;
  locale(): string;
  getSelection(): HostSelection;
  setSelection(selection: HostSelection): void;
  subscribeSelection(listener: () => void): () => void;
  /** An edit was refused, or stored data had to be set aside. */
  notify(notice: { severity: 'info' | 'warning' | 'error'; message: string; details?: string }): void;
}

export interface EdaServiceOptions {
  workerFactory?: WorkerFactory;
}

export interface EdaState {
  /** The project the editors hold; null while no project is open. */
  project: EdaProject | null;
  notes: readonly ProjectionNote[];
  /** What was completed in the drawing for the current document. */
  reconcile: Pick<ReconcileResult, 'addedSymbols' | 'removedSymbols' | 'addedWires' | 'removedWires'> | null;
}

const EMPTY_SELECTION: EdaSelection = { componentIds: [], netIds: [], items: [] };

const UNREADABLE_SCHEMATIC = 'Projedeki şematik çizimi okunamadı; şematik devreden yeniden oluşturuldu. Kayıtlı çizim, şematikte bir değişiklik yapılana kadar dosyada kalır.';
const UNREADABLE_PCB = 'Projedeki PCB belgesi okunamadı; boş bir kartla devam ediliyor. Kayıtlı belge, PCB’de bir değişiklik yapılana kadar dosyada kalır.';

export class EdaService {
  readonly module: PcbSchematicModule;
  private readonly library: EdaLibrary;
  private projector: Projector;
  private readonly unsubscribe: (() => void)[] = [];
  private retained = 0;
  private syncedCore: Project | null = null;
  private projection: Projection | null = null;
  private loaded: EdaProject | null = null;
  private reconcileCache: { schematic: unknown; components: unknown; nets: unknown; result: ReconcileResult } | null = null;
  private lastReconcile: EdaState['reconcile'] = null;
  private syncingSelection = false;
  /** The list of library definitions that was registered last (see `offerLibrary`). */
  private offeredDefinitions: readonly ComponentDefinition[] | null = null;
  private refusedDocuments = new WeakSet<object>();
  /** Parts whose land pattern could not be registered, by definition identifier, and what was reported. */
  private readonly unusableFootprints = new Map<string, { definitionId: string; footprintId: string; reason: string }>();
  private readonly reportedFootprints = new Set<string>();
  /** Stored documents of the editors that were checked: document -> issues that make it unusable (empty when it is fine). */
  private readonly checkedDocuments = new WeakMap<object, string>();
  private readonly stateListeners = new Set<() => void>();
  private state: EdaState = { project: null, notes: [], reconcile: null };
  private disposed = false;

  constructor(
    private readonly host: EdaHost,
    options: EdaServiceOptions = {},
  ) {
    this.module = createPcbSchematicModule({
      mode: 'controlled',
      locale: host.locale(),
      // The editors offer the parts of the application's component library and nothing else.
      symbols: new SymbolLibrary(),
      idGenerator: (prefix) => host.createId(prefix),
      ...(options.workerFactory ? { workerFactory: options.workerFactory } : {}),
    });
    this.library = new EdaLibrary(this.module, {
      resolveFootprint: (footprintId) => host.footprint?.(footprintId),
      onUnusableFootprint: (report) => this.reportUnusableFootprint(report),
    });
    this.projector = new Projector(this.library, (definitionId) => host.resolve(definitionId));

    this.unsubscribe.push(
      this.module.on('command', (command) => this.onCommand(command)),
      this.module.on('history', ({ action }) => {
        if (action === 'undo') host.undo();
        else host.redo();
      }),
      this.module.on('selection', (selection) => this.onEditorSelection(selection)),
      host.subscribe(() => {
        if (this.disposed) return;
        this.module.setHistoryState(host.history());
        if (this.retained > 0) this.sync();
      }),
      host.subscribeSelection(() => this.onHostSelection()),
    );
  }

  /** The component library delivered new definitions: parts are registered again when they are next used. */
  libraryChanged(): void {
    this.library.retryFootprints();
    this.unusableFootprints.clear();
    this.reportedFootprints.clear();
    this.projector = new Projector(this.library, (definitionId) => this.host.resolve(definitionId));
    this.syncedCore = null;
    this.offeredDefinitions = null;
    if (this.retained > 0) {
      this.offerLibrary();
      this.sync();
    }
  }

  /** Registers the parts of the component library with the editors, once per state of the library. */
  private offerLibrary(): void {
    const definitions = this.host.definitions?.();
    if (!definitions || definitions === this.offeredDefinitions) return;
    this.offeredDefinitions = definitions;
    for (const definition of definitions) this.library.register(definition, 'offered');
  }

  setLocale(locale: string): void {
    this.module.locale = locale;
  }

  /** A view of the editors is open: the editors follow the project until the returned function is called. */
  retain(): () => void {
    this.retained += 1;
    this.offerLibrary();
    this.sync();
    this.onHostSelection();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.retained -= 1;
    };
  }

  /** A stable snapshot: the same object until something it describes changes. */
  getState = (): EdaState => {
    const notes = this.projection?.notes ?? this.state.notes;
    const reconcile = this.lastReconcile;
    const current = this.state;
    const sameReconcile =
      current.reconcile === reconcile ||
      (current.reconcile !== null &&
        reconcile !== null &&
        current.reconcile.addedSymbols === reconcile.addedSymbols &&
        current.reconcile.removedSymbols === reconcile.removedSymbols &&
        current.reconcile.addedWires === reconcile.addedWires &&
        current.reconcile.removedWires === reconcile.removedWires);
    if (current.project !== this.loaded || current.notes !== notes || !sameReconcile) this.state = { project: this.loaded, notes, reconcile };
    return this.state;
  };

  subscribeState = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  };

  private publish(): void {
    const before = this.state;
    if (this.getState() === before) return;
    for (const listener of [...this.stateListeners]) listener();
  }

  /** The definition of the component library a component of the project was made from. */
  definitionOf(componentId: string): ComponentDefinition | undefined {
    return this.projection?.parts.get(componentId)?.core;
  }

  /** What is registered with the editors for a component of the project. */
  partOf(componentId: string): EdaPart | undefined {
    return this.projection?.parts.get(componentId);
  }

  /** Brings the editors up to date with the core document. Returns the project they hold. */
  sync(): EdaProject | null {
    if (this.disposed) return null;
    const core = this.host.getDocument();
    if (!core) {
      this.syncedCore = null;
      this.projection = null;
      this.loaded = null;
      this.lastReconcile = null;
      this.publish();
      return null;
    }
    if (core === this.syncedCore && this.loaded) return this.loaded;

    const projection = this.projector.project(core);
    this.notifyUnusableFootprints(core);
    let project = this.withReadableDocuments(core, projection);
    const cache = this.reconcileCache;
    let reconciled: ReconcileResult;
    if (cache && cache.schematic === project.schematic && cache.components === project.components && cache.nets === project.nets) {
      reconciled = cache.result;
    } else {
      try {
        reconciled = reconcileSchematic(project, projection.parts, this.module.symbols);
      } catch (error) {
        // A stored drawing that passed the structural check and still cannot be completed is set aside as well.
        this.reportUnreadable(project.schematic, UNREADABLE_SCHEMATIC, error instanceof Error ? error.message : String(error));
        project = { ...project, schematic: this.projector.defaultsOf(core.id).schematic };
        reconciled = reconcileSchematic(project, projection.parts, this.module.symbols);
      }
      this.reconcileCache = { schematic: project.schematic, components: project.components, nets: project.nets, result: reconciled };
    }
    if (reconciled.changed) project = { ...project, schematic: reconciled.schematic };
    this.lastReconcile = { addedSymbols: reconciled.addedSymbols, removedSymbols: reconciled.removedSymbols, addedWires: reconciled.addedWires, removedWires: reconciled.removedWires };
    this.projection = projection;
    this.syncedCore = core;

    const current = this.loaded;
    if (
      current &&
      current.id === project.id &&
      current.name === project.name &&
      current.components === project.components &&
      current.nets === project.nets &&
      current.schematic === project.schematic &&
      current.pcb === project.pcb
    ) {
      this.publish();
      return current;
    }
    this.load(core, project);
    this.publish();
    return this.loaded;
  }

  /**
   * A part names a land pattern that cannot be used. Reported once per footprint and only for
   * parts of the open project: a part that is merely offered in the list is not worth a message.
   */
  private reportUnusableFootprint(report: { definitionId: string; footprintId: string; reason: string }): void {
    this.unusableFootprints.set(report.definitionId, report);
  }

  private notifyUnusableFootprints(core: Project): void {
    if (this.unusableFootprints.size === 0) return;
    for (const component of core.components) {
      const report = this.unusableFootprints.get(component.definitionId);
      if (!report || this.reportedFootprints.has(report.footprintId)) continue;
      this.reportedFootprints.add(report.footprintId);
      this.host.notify({
        severity: 'warning',
        message: `"${component.reference}" için tanımlı ayak izi kullanılamıyor; PCB’de bu parçaya elle bir ayak izi atanmalıdır.`,
        details: `${report.footprintId}: ${report.reason}`,
      });
    }
  }

  /** Tells the application once per document that a stored document of the editors is set aside. */
  private reportUnreadable(document: object, message: string, details: string): void {
    if (this.refusedDocuments.has(document)) return;
    this.refusedDocuments.add(document);
    this.host.notify({ severity: 'warning', message, ...(details ? { details } : {}) });
  }

  /**
   * The projection with stored documents the editors can read. A stored drawing or board that
   * does not have the structure they require (a damaged file, a file of another program) is
   * replaced by an empty one for this session and reported; the stored one stays in the project
   * until the user edits that document.
   */
  private withReadableDocuments(core: Project, projection: Projection): EdaProject {
    let project = projection.project;
    const storedSchematic = !projection.defaultSchematic;
    const storedPcb = !projection.defaultPcb;
    if (!storedSchematic && !storedPcb) return project;

    const schematicIssues = storedSchematic ? this.checkedDocuments.get(project.schematic) : '';
    const pcbIssues = storedPcb ? this.checkedDocuments.get(project.pcb) : '';
    let schematicVerdict = schematicIssues;
    let pcbVerdict = pcbIssues;
    if (schematicVerdict === undefined || pcbVerdict === undefined) {
      const issues: { path: string; message: string }[] = [];
      try {
        const verdict = validateProject(project);
        if (!verdict.ok) issues.push(...verdict.issues);
      } catch (error) {
        // The validator itself could not walk the document: both stored documents are suspect.
        const message = error instanceof Error ? error.message : String(error);
        if (storedSchematic) issues.push({ path: 'schematic', message });
        if (storedPcb) issues.push({ path: 'pcb', message });
      }
      const describe = (prefix: string): string =>
        issues
          .filter((issue) => issue.path.startsWith(prefix))
          .slice(0, 5)
          .map((issue) => `${issue.path}: ${issue.message}`)
          .join('; ');
      schematicVerdict = storedSchematic ? describe('schematic') : '';
      pcbVerdict = storedPcb ? describe('pcb') : '';
      if (storedSchematic) this.checkedDocuments.set(project.schematic, schematicVerdict);
      if (storedPcb) this.checkedDocuments.set(project.pcb, pcbVerdict);
    }
    if (schematicVerdict === '' && pcbVerdict === '') return project;

    const defaults = this.projector.defaultsOf(core.id);
    if (schematicVerdict) {
      this.reportUnreadable(project.schematic, UNREADABLE_SCHEMATIC, schematicVerdict);
      project = { ...project, schematic: defaults.schematic };
    }
    if (pcbVerdict) {
      this.reportUnreadable(project.pcb, UNREADABLE_PCB, pcbVerdict);
      project = { ...project, pcb: defaults.pcb };
    }
    return project;
  }

  /** Hands a project to the editors. Stored documents they refuse are set aside, never repaired silently. */
  private load(core: Project, project: EdaProject): void {
    let candidate = project;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = this.module.loadProject(candidate);
      if (result.ok) {
        this.loaded = this.module.getProject();
        this.module.setHistoryState(this.host.history());
        return;
      }
      // A stored document of the editors that does not validate (a damaged or foreign file).
      const paths = result.issues.map((issue) => issue.path);
      const defaults = this.projector.defaultsOf(core.id);
      const schematicBad = paths.some((path) => path.startsWith('schematic'));
      const pcbBad = paths.some((path) => path.startsWith('pcb'));
      if (!schematicBad && !pcbBad) break;
      const details = result.issues.slice(0, 5).map((issue) => `${issue.path}: ${issue.message}`).join('; ');
      if (schematicBad) {
        this.reportUnreadable(candidate.schematic, UNREADABLE_SCHEMATIC, details);
        const rebuilt = reconcileSchematic({ ...candidate, schematic: defaults.schematic }, this.projection?.parts ?? new Map(), this.module.symbols);
        candidate = { ...candidate, schematic: rebuilt.schematic };
      }
      if (pcbBad) {
        this.reportUnreadable(candidate.pcb, UNREADABLE_PCB, details);
        candidate = { ...candidate, pcb: defaults.pcb };
      }
    }
    if (this.loaded?.id !== project.id) this.loaded = null;
  }

  private onCommand(command: EditCommand): void {
    const core = this.host.getDocument();
    if (!core || this.disposed) return;
    // The command was built on the project the editors hold; that must be the current document.
    const before = this.sync();
    const projection = this.projection;
    if (!before || !projection) return;
    const translation = translateEdit(core, before, projection, command, { resolve: (definitionId) => this.host.resolve(definitionId), projector: this.projector });
    if (!translation.ok) {
      this.refuse(translation.refusal, before);
      return;
    }
    if (translation.command === null) return;
    try {
      this.host.dispatch(translation.command);
    } catch (error) {
      this.refuse({ code: 'INVALID_EDIT', message: 'Düzenleme proje kurallarına uymuyor.', details: error instanceof Error ? error.message : String(error) }, before);
      return;
    }
    // The session notified its listeners; when no view is retained (an operation without a view) follow here.
    this.sync();
  }

  private refuse(refusal: Refusal, before: EdaProject): void {
    this.host.notify({ severity: 'warning', message: refusal.message, ...(refusal.details ? { details: refusal.details } : {}) });
    // The editors get the unchanged project back, so what they show is what is true.
    this.module.loadProject(before);
    this.loaded = this.module.getProject();
  }

  /* ---------------------------------------------------------------- */
  /* Selection                                                        */
  /* ---------------------------------------------------------------- */

  private onEditorSelection(selection: EdaSelection): void {
    if (this.syncingSelection || this.retained === 0) return;
    this.syncingSelection = true;
    try {
      const componentId = selection.componentIds[0];
      const netId = selection.netIds[0];
      if (componentId !== undefined) this.host.setSelection({ kind: 'component', id: componentId });
      else if (netId !== undefined) this.host.setSelection({ kind: 'net', id: netId });
      else if (selection.items.length === 0) this.host.setSelection(null);
    } finally {
      this.syncingSelection = false;
    }
  }

  private onHostSelection(): void {
    if (this.syncingSelection || this.retained === 0 || this.disposed) return;
    const selection = this.host.getSelection();
    const current = this.module.getSelection();
    let next: EdaSelection | null = null;
    if (selection === null) {
      if (current.componentIds.length > 0 || current.netIds.length > 0 || current.items.length > 0) next = EMPTY_SELECTION;
    } else if (selection.kind === 'component') {
      if (!(current.componentIds.length === 1 && current.componentIds[0] === selection.id)) next = { componentIds: [selection.id], netIds: [], items: [] };
    } else if (selection.kind === 'net') {
      if (!(current.netIds.length === 1 && current.netIds[0] === selection.id && current.componentIds.length === 0)) next = { componentIds: [], netIds: [selection.id], items: [] };
    }
    if (!next) return;
    this.syncingSelection = true;
    try {
      this.module.setSelection(next);
    } finally {
      this.syncingSelection = false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Operations on the current circuit                                */
  /* ---------------------------------------------------------------- */

  runErc(): ErcResult | null {
    return this.sync() ? this.module.runErc({ locale: this.module.locale }) : null;
  }

  async runDrc(): Promise<DrcResult | null> {
    if (!this.sync()) return null;
    return this.module.runDrc({ locale: this.module.locale }).promise;
  }

  async exportManufacturing(settings: ManufacturingExportSettings = {}): Promise<ManufacturingPackage | null> {
    if (!this.sync()) return null;
    return this.module.exportManufacturing(settings).promise;
  }

  /** Sheets, layers and board of the current circuit that a drawing can show; null without a project. */
  describeDrawing(): DrawingDescription | null {
    const project = this.sync();
    return project ? describeDrawing(project, this.module.footprints, this.module.symbols, this.module.locale) : null;
  }

  /**
   * Vector drawing of the current circuit: the schematic sheets or the board, drawn by the
   * renderers of the editors. Throws (with a message for the user) when there is nothing to draw.
   */
  exportDrawing(request: DrawingOptions & { kind: 'schematic' | 'pcb'; sheetIds?: readonly string[]; layers?: readonly string[]; mirror?: boolean; drillTable?: boolean; padNumbers?: boolean }): DrawingResult {
    const project = this.sync();
    if (!project) throw new Error(this.module.locale === 'en' ? 'No project is open.' : 'Açık proje yok.');
    const { kind, layers, ...options } = request;
    const common = { ...options, locale: this.module.locale };
    if (kind === 'schematic') return exportSchematicDrawing(project, this.module.symbols, common);
    return exportPcbDrawing(project, this.module.footprints, this.module.symbols, { ...common, ...(layers ? { layers: layers as PcbLayerId[] } : {}) });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.unsubscribe) off();
    this.unsubscribe.length = 0;
    this.module.dispose();
    this.loaded = null;
    this.projection = null;
  }
}
