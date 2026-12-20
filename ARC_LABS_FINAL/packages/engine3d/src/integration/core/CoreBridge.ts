import type { Engine3D, EngineMessage } from '../../engine/Engine3D';
import type { SelectionState } from '../../interaction/types';
import type { CameraState, Project } from '../../shared/contract';
import { EngineError } from '../../shared/errors';
import type { IdFactory } from '../../shared/ids';
import type { CommandBatch } from '../commands';
import type { HistoryPort, HistoryState } from '../LocalProjectHost';
import { createEmptyProject } from '../projectDocument';
import { translateBatch } from './commandTranslator';
import type { Translation } from './commandTranslator';
import { DefinitionSync } from './definitionSync';
import type { CoreComponentDefinition, CoreModuleContext, CoreProject, CoreSelection } from './hostTypes';
import { ProjectMapper } from './projectMapper';

/**
 * Connects one engine to the host services of the core application (`ModuleContext`).
 *
 *   core document  --subscribe-->  ProjectMapper  -->  engine.setProject()
 *   engine command --translate-->  context.project.dispatch()  --> (new document, see above)
 *
 * The core owns the project. The engine holds no copy that could drift: it renders the
 * document it is given and asks the core to change it. A rejected command changes nothing
 * and is reported to the user.
 *
 * Also kept in step: the selection (both directions), undo / redo (delegated to the core),
 * the component definitions, the grid settings and the interface language.
 */

/** The camera of each project, remembered while the application runs. */
export interface ViewMemory {
  get(projectId: string): CameraState | undefined;
  set(projectId: string, camera: CameraState): void;
}

export interface CoreBridgeOptions {
  views?: ViewMemory;
  idFactory?: IdFactory;
  /**
   * Keys of diagnostics that were already reported. Shared between the viewports of one
   * module, so that a message about a definition or a model is reported once per session and
   * not every time the 3D workspace is opened.
   */
  reported?: Set<string>;
}

/**
 * The core does not tell a module whether there is something to undo. The port therefore
 * answers "possibly"; `undo()` and `redo()` report what actually happened.
 */
const HISTORY_UNKNOWN: HistoryState = Object.freeze({ canUndo: true, canRedo: true, undoLabel: null, redoLabel: null });

const EMPTY_SELECTION: SelectionState = { components: [], wires: [] };

/** The one object the core's selection can hold for a selection of the engine. */
export function toCoreSelection(selection: SelectionState): CoreSelection {
  const [component] = selection.components;
  const [wire] = selection.wires;
  if (selection.components.length === 1 && selection.wires.length === 0 && component !== undefined) {
    return { kind: 'component', id: component };
  }
  if (selection.wires.length === 1 && selection.components.length === 0 && wire !== undefined) {
    return { kind: 'wire', id: wire };
  }
  // Nothing, or several objects: the shared selection has room for one.
  return null;
}

function sameCoreSelection(a: CoreSelection, b: CoreSelection): boolean {
  return a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);
}

function describe(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300);
}

export class CoreBridge {
  private readonly mapper: ProjectMapper;
  private readonly definitions: DefinitionSync;
  private readonly unsubscribers: Array<() => void> = [];
  private readonly reported: Set<string>;
  private projectId: string | null = null;
  private lastComponents: CoreProject['components'] | null = null;
  private lastEmbedded: CoreProject['definitions'] | null = null;
  private lastGrid: CoreProject['settings']['grid'] | null = null;
  private highlightedNet: string | null = null;
  private applyingSelection = false;
  private connected = false;
  private disposed = false;
  private emptyProject: Project | null = null;

  private readonly history: HistoryPort = {
    getHistoryState: () => HISTORY_UNKNOWN,
    undo: () => this.runHistory('undo'),
    redo: () => this.runHistory('redo'),
  };

  constructor(
    private readonly engine: Engine3D,
    private readonly context: CoreModuleContext,
    private readonly options: CoreBridgeOptions = {},
  ) {
    this.reported = options.reported ?? new Set();
    this.mapper = new ProjectMapper({
      lookup: engine.registry.lookup,
      getLocale: () => this.language(),
      getCamera: (projectId) => options.views?.get(projectId),
    });
    this.definitions = new DefinitionSync(engine.registry, context.definitions, ({ definitionId, error }) => {
      this.reportOnce(`definition:${definitionId}:${error.message}`, 'warning', engine.i18n.errorMessage(error), definitionId);
    });
  }

  /** Renders the current document and starts following the host. */
  connect(): void {
    if (this.connected || this.disposed) {
      return;
    }
    this.connected = true;
    const { engine, context } = this;
    engine.setLocale(this.language());
    engine.setHistoryPort(this.history);
    this.unsubscribers.push(
      engine.on('command', (batch) => this.handleCommand(batch)),
      engine.on('selectionChange', (selection) => this.handleEngineSelection(selection)),
      engine.on('message', (message) => this.handleMessage(message)),
      engine.registry.subscribe(() => this.mapper.invalidateDefinitions()),
      context.project.subscribe((document) => this.syncProject(document)),
      context.selection.subscribe((selection) => this.applyCoreSelection(selection)),
      context.definitions.subscribe(() => this.handleDefinitionsChanged()),
      context.locale.subscribe(() => this.handleLocaleChanged()),
    );
    this.syncProject(context.project.getDocument());
    this.applyCoreSelection(context.selection.get());
  }

  /** Stops following the host. The engine itself is left to its owner. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.rememberView();
    this.disposed = true;
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers.length = 0;
    if (!this.engine.isDisposed) {
      this.engine.setHistoryPort(null);
    }
  }

  /** ID of the project that is shown, or null when none is open. */
  get currentProjectId(): string | null {
    return this.projectId;
  }

  /**
   * Makes a definition of the host (a snapshot in the project or a library definition)
   * available to the engine. Definitions used by the open project are registered by
   * themselves; this is for a definition that is about to be placed.
   * @returns true when the engine can use the definition.
   */
  ensureDefinition(definitionId: string): boolean {
    this.definitions.ensure(definitionId);
    return this.engine.registry.has(definitionId);
  }

  /**
   * Starts placing a component of the given definition with the pointer.
   * @throws Error when the definition is unknown to the host or cannot be used by the engine,
   *         so that the host can add the component in its own way.
   */
  beginPlacement(definitionId: string): void {
    if (!this.context.project.getDocument()) {
      throw new Error(this.engine.i18n.t('message.noProject'));
    }
    if (!this.ensureDefinition(definitionId)) {
      const problem = this.definitions.problemOf(definitionId) ?? new EngineError('DEFINITION_NOT_FOUND', { definitionId });
      throw new Error(this.engine.i18n.errorMessage(problem));
    }
    this.engine.beginPlacement(definitionId);
    this.engine.focus();
  }

  /**
   * Announces that a component of the given definition is being dragged out of the host's library
   * (HTML drag and drop). While the drag is over the viewport the preview follows the pointer;
   * a drop places the component.
   * @returns false when nothing can be placed (no project, or a definition the engine cannot use):
   *          the host then does not start the drag.
   */
  beginDragPlacement(definitionId: string): boolean {
    if (!this.context.project.getDocument() || !this.ensureDefinition(definitionId)) {
      return false;
    }
    return this.engine.beginExternalDrag(definitionId);
  }

  /** The drag ended - with a drop on the viewport, somewhere else, or cancelled. */
  endDragPlacement(): void {
    this.engine.endExternalDrag();
  }

  // -------------------------------------------------------------------------------------------
  // Host -> engine
  // -------------------------------------------------------------------------------------------

  private language(): string {
    try {
      return this.context.locale.getLanguage();
    } catch {
      return 'tr';
    }
  }

  private syncProject(document: CoreProject | null): void {
    if (this.disposed) {
      return;
    }
    const { engine } = this;
    if (!document) {
      if (this.projectId !== null || engine.getProject() !== this.emptyProject) {
        this.rememberView();
        this.projectId = null;
        this.lastComponents = null;
        this.lastEmbedded = null;
        this.lastGrid = null;
        this.mapper.reset();
        this.emptyProject = createEmptyProject({ id: 'no-project', name: '', locale: this.language() });
        this.load(this.emptyProject);
      }
      return;
    }

    this.syncDefinitions(document);
    if (document.id !== this.projectId) {
      this.rememberView();
      this.projectId = document.id;
      this.mapper.reset();
      this.load(this.mapper.toEngineProject(document));
    } else {
      const project = this.mapper.toEngineProject(document);
      if (project !== engine.getProject()) {
        engine.setProject(project);
      }
    }
    this.applyGrid(document);
    if (this.highlightedNet !== null) {
      // The pins of the net may have moved, or the net may be gone.
      engine.highlightNet(this.highlightedNet);
    }
  }

  private load(project: Project): void {
    this.engine.loadProject(project).catch((error: unknown) => {
      if (!this.disposed) {
        this.engine.reportError(error);
      }
    });
  }

  /** Registers the definitions the document uses, as the host resolves them right now. */
  private syncDefinitions(document: CoreProject): void {
    if (document.definitions !== this.lastEmbedded) {
      // Snapshots embedded in the project take precedence over the library.
      this.lastEmbedded = document.definitions;
      this.definitions.refresh();
    }
    if (document.components !== this.lastComponents) {
      this.lastComponents = document.components;
      const used = new Set<string>();
      for (const component of document.components) {
        used.add(component.definitionId);
      }
      this.definitions.ensureAll(used);
    }
  }

  private handleDefinitionsChanged(): void {
    if (this.disposed) {
      return;
    }
    if (this.definitions.refresh()) {
      this.lastComponents = null;
      this.syncProject(this.context.project.getDocument());
    }
  }

  private handleLocaleChanged(): void {
    if (this.disposed) {
      return;
    }
    this.engine.setLocale(this.language());
    this.syncProject(this.context.project.getDocument());
  }

  private applyGrid(document: CoreProject): void {
    const grid = document.settings.grid;
    if (grid === this.lastGrid) {
      return;
    }
    this.lastGrid = grid;
    const current = this.engine.getSettings();
    if (current.gridSnap !== grid.snap || current.gridSize !== grid.size) {
      this.engine.updateSettings({ gridSnap: grid.snap, gridSize: grid.size });
    }
  }

  private rememberView(): void {
    if (this.projectId !== null && this.options.views && !this.engine.isDisposed) {
      this.options.views.set(this.projectId, this.engine.getCameraState());
    }
  }

  // -------------------------------------------------------------------------------------------
  // Engine -> host
  // -------------------------------------------------------------------------------------------

  private resolveDefinition(definitionId: string): CoreComponentDefinition | undefined {
    try {
      return this.context.definitions.resolve(definitionId);
    } catch {
      return undefined;
    }
  }

  private handleCommand(batch: CommandBatch): void {
    const { engine, context } = this;
    const document = context.project.getDocument();
    if (!document) {
      engine.notify('warning', 'message.noProject');
      return;
    }
    let translation: Translation;
    try {
      const translateContext: Parameters<typeof translateBatch>[1] = {
        document,
        lookup: engine.registry.lookup,
        resolveDefinition: (definitionId) => this.resolveDefinition(definitionId),
      };
      if (this.options.idFactory) {
        translateContext.idFactory = this.options.idFactory;
      }
      translation = translateBatch(batch, translateContext);
    } catch (error) {
      engine.reportError(error);
      return;
    }
    if (translation.omitted.length > 0) {
      context.logger.debug('Parts of an edit have no counterpart in the shared contract', {
        action: batch.action,
        omitted: translation.omitted,
      });
    }
    if (!translation.command) {
      return;
    }
    try {
      // A knob that is being turned sends many small changes: the host records them as one step.
      const options = batch.coalesceKey === undefined ? { label: translation.label } : { label: translation.label, coalesceKey: batch.coalesceKey };
      context.project.dispatch(translation.command, options);
    } catch (error) {
      // The core rejected the command; the document is unchanged.
      const reason = describe(error);
      engine.notify('error', 'message.commandRejected', { reason });
      context.logger.warn('The core rejected a command of the 3D engine', { action: batch.action, reason });
    }
  }

  private runHistory(kind: 'undo' | 'redo'): boolean {
    try {
      return kind === 'undo' ? this.context.project.undo() : this.context.project.redo();
    } catch (error) {
      this.engine.notify('error', 'message.commandRejected', { reason: describe(error) });
      return false;
    }
  }

  private handleMessage(message: EngineMessage): void {
    const code = message.code;
    const aboutData = code !== null && (code.startsWith('ASSET_') || code.startsWith('DEFINITION_'));
    if (aboutData) {
      // Problems of definitions and models concern whoever supplies them: once per session.
      this.reportOnce(`${code}:${message.text}`, message.level, message.text, code);
    } else if (message.level === 'error') {
      this.report(message.level, message.text, code ?? undefined);
    }
  }

  private report(severity: 'info' | 'warning' | 'error', message: string, details?: string): void {
    try {
      this.context.diagnostics.report(details === undefined ? { severity, message } : { severity, message, details });
    } catch {
      // A failing diagnostics sink must not break the viewport.
    }
  }

  private reportOnce(key: string, severity: 'info' | 'warning' | 'error', message: string, details?: string): void {
    if (this.reported.has(key)) {
      return;
    }
    this.reported.add(key);
    this.report(severity, message, details);
  }

  // -------------------------------------------------------------------------------------------
  // Selection
  // -------------------------------------------------------------------------------------------

  /**
   * The shared selection for a selection of the engine. A wire with a free end exists only
   * in the 3D view - the core has no such wire - so selecting it selects nothing there.
   */
  private sharedSelectionOf(selection: SelectionState): CoreSelection {
    const mapped = toCoreSelection(selection);
    if (mapped?.kind === 'wire') {
      const wire = this.engine.getProjectIndex().wires.get(mapped.id);
      if (!wire || wire.start.pin === null || wire.end.pin === null) {
        return null;
      }
    }
    return mapped;
  }

  private handleEngineSelection(selection: SelectionState): void {
    if (this.applyingSelection || this.disposed) {
      return;
    }
    const { context } = this;
    const mapped = this.sharedSelectionOf(selection);
    const current = context.selection.get();
    const empty = selection.components.length === 0 && selection.wires.length === 0;
    if (empty && current?.kind === 'net') {
      // The engine has no selection of its own for nets; an empty one does not contradict it.
      return;
    }
    if (!empty && this.highlightedNet !== null) {
      this.highlightedNet = null;
      this.engine.highlightNet(null);
    }
    if (!sameCoreSelection(mapped, current)) {
      context.selection.set(mapped);
    }
  }

  private applyCoreSelection(selection: CoreSelection): void {
    if (this.disposed) {
      return;
    }
    const { engine } = this;
    this.applyingSelection = true;
    try {
      if (selection?.kind === 'net') {
        this.highlightedNet = selection.id;
        engine.setSelection(EMPTY_SELECTION);
        engine.highlightNet(selection.id);
        return;
      }
      if (this.highlightedNet !== null) {
        this.highlightedNet = null;
        engine.highlightNet(null);
      }
      if (sameCoreSelection(selection, this.sharedSelectionOf(engine.getSelection()))) {
        // Also the case when the 3D view has selected what the shared selection cannot name:
        // several objects, or a wire with a free end.
        return;
      }
      if (selection === null) {
        engine.setSelection(EMPTY_SELECTION);
      } else if (selection.kind === 'component') {
        engine.setSelection({ components: [selection.id], wires: [] });
      } else {
        engine.setSelection({ components: [], wires: [selection.id] });
      }
    } finally {
      this.applyingSelection = false;
    }
  }
}
