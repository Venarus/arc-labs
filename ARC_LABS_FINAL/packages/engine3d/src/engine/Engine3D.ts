import { Box3, Vector3 } from 'three';
import { AssetManager } from '../assets/AssetManager';
import type { AssetManagerOptions, AssetStats } from '../assets/AssetManager';
import { CameraController } from '../camera/CameraController';
import type { AnimateOptions, CameraSensitivity, ProjectionMode, ViewPreset } from '../camera/CameraController';
import { ComponentRegistry } from '../components/ComponentRegistry';
import { checkWireEndpoint } from '../connectivity/connectionValidation';
import { ProjectIndex } from '../connectivity/ProjectIndex';
import type { WireEndName } from '../connectivity/ProjectIndex';
import { ENGINE3D_MODULE_ID } from '../integration/commands';
import type { CommandAction, CommandBatch, EngineCommand } from '../integration/commands';
import type { HistoryPort, HistoryState } from '../integration/LocalProjectHost';
import { createEmptyProject, validateProjectDocument } from '../integration/projectDocument';
import {
  buildSimulationRequest,
  formatMeasurement,
  frameFromSimulationResult,
  SIMULATION_UNAVAILABLE,
  validateSimulationFrame,
} from '../integration/simulation';
import type { SimulationStatus, SimulationVisualFrame } from '../integration/simulation';
import { CollisionWorld } from '../interaction/collision';
import { InputManager } from '../interaction/InputManager';
import { InteractionController } from '../interaction/InteractionController';
import { Picker } from '../interaction/Picker';
import { PlacementResolver } from '../interaction/placementResolver';
import { isNavigationTool } from '../interaction/types';
import type {
  HoverLabel,
  HoverTarget,
  InteractionContext,
  InteractionSettings,
  KeyInfo,
  MessageLevel,
  OperationKind,
  PointerInfo,
  SelectionState,
  ToolId,
  WireDraftState,
} from '../interaction/types';
import { I18n } from '../locales/I18n';
import type { MessageKey } from '../locales/I18n';
import type { BenchEffects } from '../rendering/EffectsLayer';
import type { BenchProp } from '../rendering/PropsLayer';
import type { PropHandlers } from '../interaction/operations/PropOperation';
import type { ContextMenuRequest } from '../interaction/types';
import type { Marker } from '../rendering/MarkerLayer';
import { OverlayLayer } from '../rendering/OverlayLayer';
import type { LabelTone, OverlayLabel } from '../rendering/OverlayLayer';
import { isQualityLevel, QUALITY_PRESETS } from '../rendering/quality';
import type { QualityLevel } from '../rendering/quality';
import { RenderSystem } from '../rendering/RenderSystem';
import type { RenderStats } from '../rendering/RenderSystem';
import type {
  CameraState,
  ComponentDefinition,
  PinReference,
  Project,
  SimulationRequest,
  SimulationResult,
  Transform3D,
  Vec3,
} from '../shared/contract';
import { EngineError, hasErrors, isEngineError } from '../shared/errors';
import type { EngineErrorCode, MessageParams, ValidationIssue } from '../shared/errors';
import { createId } from '../shared/ids';
import type { IdFactory } from '../shared/ids';
import { DEFAULT_WIRE_COLOR, DEFAULT_WIRE_CURVATURE, DEFAULT_WIRE_DIAMETER } from '../wires/wireStyle';
import { SceneController } from './SceneController';
import type { DisplaySource, SceneStats, SyncStats } from './SceneController';
import { TypedEmitter } from './TypedEmitter';

export interface Engine3DOptions {
  /** Interface language. Defaults to Turkish ("tr"). */
  locale?: string;
  /** Graphics quality preset. Defaults to "medium". */
  quality?: QualityLevel;
  /** Draw component parts through GPU instancing. Defaults to true. */
  instancing?: boolean;
  /** Base location for the relative asset paths of component definitions. */
  assetBaseUrl?: string;
  /** Custom loader for asset files (Electron IPC, bundled resources, tests). */
  fetchAsset?: AssetManagerOptions['fetchBinary'];
  /** "strict" (default) or "lenient" handling of NOTREDA asset metadata. */
  assetValidation?: AssetManagerOptions['validation'];
  idFactory?: IdFactory;
  /** Undo / redo provider of the host application. */
  history?: HistoryPort | null;
  powerPreference?: WebGLPowerPreference;
  /** Upper bound of the device pixel ratio, applied on top of the quality preset. */
  maxPixelRatio?: number;
  /** Initial interaction settings (grid, snapping, wire defaults). */
  settings?: Partial<InteractionSettings>;
  /** Validate every snapshot handed to `setProject` (useful during integration). */
  validateSnapshots?: boolean;
}

export interface EngineMessage {
  level: MessageLevel;
  /** Stable machine readable code, when the message describes an engine error. */
  code: EngineErrorCode | null;
  /** Message key the text was produced from. */
  key: MessageKey;
  /** Localized text in the current engine language. */
  text: string;
  timestamp: number;
}

export interface ProjectChangeEvent {
  project: Project;
  /** What the engine had to update in the scene for this snapshot. */
  stats: SyncStats;
}

/** Events emitted by the engine. Subscribe with `engine.on(name, listener)`. */
export interface EngineEventMap {
  /** A user edit, to be validated and applied by the owner of the project. */
  command: CommandBatch;
  selectionChange: SelectionState;
  hoverChange: HoverTarget;
  /** A click of the secondary button without dragging; the host may open a menu there. */
  menuRequest: ContextMenuRequest;
  toolChange: ToolId;
  operationChange: OperationKind | null;
  wireDraftChange: WireDraftState | null;
  cameraChange: CameraState;
  /** A new project snapshot was rendered (scene update). */
  projectChange: ProjectChangeEvent;
  /** A complete project was loaded with `loadProject`. */
  projectLoad: Project;
  message: EngineMessage;
  /** The user asked for undo / redo and no history port is attached. */
  historyRequest: 'undo' | 'redo';
  historyChange: HistoryState;
  qualityChange: QualityLevel;
  simulationChange: SimulationStatus;
  localeChange: string;
  settingsChange: InteractionSettings;
  mount: HTMLElement;
  unmount: null;
  dispose: null;
}

export interface EngineStats {
  /** Renderer statistics, or null when the engine is not mounted. */
  render: RenderStats | null;
  scene: SceneStats;
  assets: AssetStats;
}

export interface AssetPreloadResult {
  definitionId: string;
  ok: boolean;
  loadTimeMs: number;
  warnings: ValidationIssue[];
  error: EngineError | null;
}

const DEFAULT_SETTINGS: InteractionSettings = {
  gridSnap: true,
  gridSize: 2.54,
  pinSnap: true,
  rotationDragStep: 15,
  wireColor: DEFAULT_WIRE_COLOR,
  wireCurvature: DEFAULT_WIRE_CURVATURE,
  wireDiameter: DEFAULT_WIRE_DIAMETER,
  routingHeight: 18,
  toolShortcuts: true,
};

const NO_HISTORY: HistoryState = { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null };
const KEYBOARD_PAN_PX = 48;
const KEYBOARD_ORBIT_RAD = Math.PI / 12;

/**
 * Public facade of @notreda/engine3d.
 *
 * Lifecycle: construct -> register component definitions -> `mount(container)` ->
 * `loadProject(project)` -> ... `setProject(snapshot)` for every change -> `dispose()`.
 *
 * The engine renders the project snapshot it is given and reports user edits as command
 * batches (`command` event). It keeps no project state of its own beyond the reference to the
 * last snapshot.
 */
export class Engine3D {
  readonly i18n: I18n;
  readonly registry = new ComponentRegistry();
  readonly assets: AssetManager;
  readonly camera = new CameraController();
  /** Programmatic access to tools and selection actions (also used by automated tests). */
  readonly interaction: InteractionController;

  private readonly emitter = new TypedEmitter<EngineEventMap>();
  private readonly scene: SceneController;
  private readonly render: RenderSystem;
  private readonly picker: Picker;
  private readonly collision: CollisionWorld;
  private readonly resolver: PlacementResolver;
  private readonly settings: InteractionSettings;
  private readonly idFactory: IdFactory;
  private readonly validateSnapshots: boolean;
  private readonly unsubscribers: Array<() => void> = [];
  private history: HistoryPort | null;
  private project: Project;
  private index: ProjectIndex;
  private container: HTMLElement | null = null;
  private input: InputManager | null = null;
  private overlay: OverlayLayer | null = null;
  private hoverLabel: HoverLabel | null = null;
  private quality: QualityLevel;
  private emitting = false;
  private disposed = false;
  private externalDrag = false;
  private simulationFrame: SimulationVisualFrame | null = null;
  /** What the last simulation frame put on screen, as text: an identical frame is not drawn again. */
  private simulationSignature = '';
  private simulationStatus: SimulationStatus = SIMULATION_UNAVAILABLE;
  private previousPosition = '';
  private readonly scratchBox = new Box3();

  constructor(options: Engine3DOptions = {}) {
    this.i18n = new I18n(options.locale ?? 'tr');
    this.idFactory = options.idFactory ?? createId;
    this.history = options.history ?? null;
    this.validateSnapshots = options.validateSnapshots ?? false;
    this.quality = isQualityLevel(options.quality) ? options.quality : 'medium';
    this.settings = { ...DEFAULT_SETTINGS, ...options.settings };

    const assetOptions: AssetManagerOptions = {
      maxTextureSize: QUALITY_PRESETS[this.quality].maxTextureSize,
    };
    if (options.assetBaseUrl !== undefined) {
      assetOptions.baseUrl = options.assetBaseUrl;
    }
    if (options.fetchAsset) {
      assetOptions.fetchBinary = options.fetchAsset;
    }
    if (options.assetValidation) {
      assetOptions.validation = options.assetValidation;
    }
    this.assets = new AssetManager(assetOptions);

    this.project = createEmptyProject({ name: '', idFactory: this.idFactory, locale: this.i18n.locale });
    this.index = new ProjectIndex(this.project);

    this.scene = new SceneController({
      registry: this.registry,
      assets: this.assets,
      quality: QUALITY_PRESETS[this.quality],
      instancing: options.instancing ?? true,
      requestRender: () => this.invalidate(),
      onAssetError: (definitionId, error) => {
        this.report('error', `error.${error.code}`, { ...error.params, definitionId }, error.code);
      },
      onAssetWarnings: (_definitionId, warnings) => {
        for (const warning of warnings) {
          this.report('warning', `error.${warning.code}`, warning.params, warning.code);
        }
      },
    });
    this.scene.sync(this.project);

    const renderOptions: ConstructorParameters<typeof RenderSystem>[2] = { quality: this.quality };
    if (options.powerPreference) {
      renderOptions.powerPreference = options.powerPreference;
    }
    if (options.maxPixelRatio !== undefined) {
      renderOptions.maxPixelRatio = options.maxPixelRatio;
    }
    this.render = new RenderSystem(this.scene.scene, this.camera, renderOptions);
    this.render.onRendererChanged = (renderer, quality) => {
      this.scene.attachRenderer(renderer, quality);
      if (this.container && renderer.domElement.parentElement !== this.container) {
        this.container.insertBefore(renderer.domElement, this.container.firstChild);
      }
    };
    this.render.onRendererDisposing = () => this.scene.detachRenderer();
    this.render.onContextLost = () => this.report('warning', 'message.contextLost');
    this.render.onContextRestored = () => {
      // three.js uploads geometry, materials and textures again by itself. Render targets have
      // no copy in main memory, so the lighting environment has to be generated once more.
      const renderer = this.render.renderer;
      if (renderer) {
        this.scene.restoreRenderer(renderer, QUALITY_PRESETS[this.quality]);
      }
      this.report('info', 'message.contextRestored');
    };
    this.render.addFrameHook((timeMs) => {
      if (this.scene.prepareFrame(this.camera)) {
        this.render.flagShadows();
      }
      return this.scene.effects.update(timeMs);
    });
    this.render.addPostFrameHook(() => this.overlay?.update(this.camera));

    this.picker = new Picker(this.scene.poses, this.camera);
    this.collision = new CollisionWorld(this.scene.poses);
    this.resolver = new PlacementResolver(this.scene.poses, this.collision, () => this.index);

    const context: InteractionContext = {
      camera: this.camera,
      poses: this.scene.poses,
      registry: this.registry,
      scene: this.scene,
      picker: this.picker,
      resolver: this.resolver,
      i18n: this.i18n,
      settings: this.settings,
      idFactory: this.idFactory,
      events: {
        selectionChanged: (selection) => this.emitter.emit('selectionChange', selection),
        hoverChanged: (hover) => this.emitter.emit('hoverChange', hover),
        toolChanged: (tool) => {
          this.input?.setPrimaryNavigation(isNavigationTool(tool) ? tool : null);
          this.emitter.emit('toolChange', tool);
        },
        operationChanged: (kind) => this.emitter.emit('operationChange', kind),
        wireDraftChanged: (draft) => this.emitter.emit('wireDraftChange', draft),
        menuRequested: (request) => this.emitter.emit('menuRequest', request),
      },
      getProject: () => this.project,
      getIndex: () => this.index,
      emitBatch: (action, commands, options) => this.emitBatch(action, commands, true, options?.coalesceKey),
      notify: (level, key, params, code) => this.report(level, key, params, code),
      requestRender: () => this.invalidate(),
      requestHistory: (kind) => {
        if (kind === 'undo') {
          this.undo();
        } else {
          this.redo();
        }
      },
      setCursor: (cursor) => {
        if (this.container) {
          this.container.style.cursor = cursor;
        }
      },
      setMarquee: (rect) => this.overlay?.setMarquee(rect),
      setHoverLabel: (label) => this.setHoverLabel(label),
    };
    this.interaction = new InteractionController(context);

    this.unsubscribers.push(
      this.camera.subscribe(() => {
        this.scene.markCameraChanged();
        this.invalidate();
        this.emitter.emit('cameraChange', this.camera.getState());
      }),
      this.registry.subscribe((change) => {
        if (change.type === 'registered') {
          this.scene.refreshDefinition(change.definitionId);
        } else {
          this.assets.release(change.definitionId);
          this.scene.refreshDefinition(change.definitionId);
        }
        this.invalidate();
      }),
      this.i18n.subscribe((locale) => this.emitter.emit('localeChange', locale)),
    );
  }

  // -------------------------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------------------------

  get isMounted(): boolean {
    return this.container !== null;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  private assertAlive(): void {
    if (this.disposed) {
      throw new EngineError('ENGINE_DISPOSED');
    }
  }

  /**
   * Attaches the viewport to a DOM element. The canvas fills the element and follows its size.
   * @throws EngineError WEBGL_UNAVAILABLE when no WebGL 2 context can be created.
   */
  mount(container: HTMLElement): void {
    this.assertAlive();
    if (this.container) {
      this.unmount();
    }
    this.container = container;
    this.previousPosition = container.style.position;
    if (typeof getComputedStyle === 'function' && getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }
    try {
      this.render.mount(container);
    } catch (error) {
      container.style.position = this.previousPosition;
      this.container = null;
      throw error;
    }
    this.overlay = new OverlayLayer(container);
    this.input = new InputManager(container, this.camera, {
      pointerDown: (pointer) => this.interaction.pointerDown(pointer),
      pointerMove: (pointer) => this.interaction.pointerMove(pointer),
      pointerUp: (pointer) => this.interaction.pointerUp(pointer),
      pointerCancel: () => this.interaction.cancelOperation(),
      pointerLeave: () => this.interaction.pointerLeave(),
      doubleClick: (pointer) => this.interaction.doubleClick(pointer),
      contextClick: (pointer) => this.interaction.contextClick(pointer),
      keyDown: (key) => this.handleKey(key),
      hasExternalDrag: () => this.externalDrag,
      externalDragMove: (pointer) => this.interaction.externalDragMove(pointer),
      externalDrop: (pointer) => {
        this.externalDrag = false;
        this.interaction.externalDrop(pointer);
      },
      externalDragLeave: () => this.interaction.pointerLeave(),
    });
    this.input.attach();
    const activeTool = this.interaction.getTool();
    this.input.setPrimaryNavigation(isNavigationTool(activeTool) ? activeTool : null);
    this.refreshOverlayLabels();
    this.invalidate();
    this.emitter.emit('mount', container);
  }

  /**
   * Moves the keyboard focus to the viewport, so that the shortcuts (tools, Delete, Escape,
   * camera keys) act on the 3D workspace. Does nothing when the engine is not mounted.
   */
  focus(): void {
    this.container?.focus({ preventScroll: true });
  }

  /** Detaches the viewport from the DOM. The project, selection and camera are kept. */
  unmount(): void {
    const container = this.container;
    if (!container) {
      return;
    }
    this.interaction.cancelOperation();
    this.input?.dispose();
    this.input = null;
    this.overlay?.dispose();
    this.overlay = null;
    this.render.unmount();
    container.style.cursor = '';
    container.style.position = this.previousPosition;
    this.container = null;
    this.emitter.emit('unmount', null);
  }

  /** Releases every resource held by the engine. The instance cannot be used afterwards. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.interaction.dispose();
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers.length = 0;
    // Geometries, materials and textures are released while the WebGL context still exists,
    // so the driver frees them deterministically. The context itself is torn down last.
    this.scene.dispose();
    this.assets.dispose();
    this.unmount();
    this.render.dispose();
    this.registry.clear();
    this.disposed = true;
    this.emitter.emit('dispose', null);
    this.emitter.clear();
  }

  // -------------------------------------------------------------------------------------------
  // Events and messages
  // -------------------------------------------------------------------------------------------

  /** Subscribes to an engine event. Returns a function that removes the subscription. */
  on<K extends keyof EngineEventMap>(event: K, listener: (payload: EngineEventMap[K]) => void): () => void {
    return this.emitter.on(event, listener);
  }

  off<K extends keyof EngineEventMap>(event: K, listener: (payload: EngineEventMap[K]) => void): void {
    this.emitter.off(event, listener);
  }

  private report(level: MessageLevel, key: MessageKey, params?: MessageParams, code?: EngineErrorCode): void {
    this.emitter.emit('message', {
      level,
      code: code ?? null,
      key,
      text: this.i18n.t(key, params),
      timestamp: Date.now(),
    });
  }

  /**
   * Publishes a message of the host application or of an adapter through the engine's message
   * channel, in the engine's language (`message` event).
   */
  notify(level: MessageLevel, key: MessageKey, params?: MessageParams): void {
    this.report(level, key, params);
  }

  /** Publishes a host-side error (for example a rejected command batch) as an engine message. */
  reportError(error: unknown): void {
    if (isEngineError(error)) {
      this.report('error', `error.${error.code}`, this.namedParams(error.params), error.code);
    } else {
      this.report('error', 'message.unexpectedError', {
        detail: error instanceof Error ? error.message.slice(0, 160) : String(error).slice(0, 160),
      });
    }
  }

  private namedParams(params: MessageParams): MessageParams {
    const result: MessageParams = { ...params };
    for (const key of ['componentId', 'otherId']) {
      const id = result[key];
      if (typeof id === 'string') {
        result[key] = this.index.components.get(id)?.name ?? id;
      }
    }
    return result;
  }

  private emitBatch(action: CommandAction, commands: EngineCommand[], undoable = true, coalesceKey?: string): boolean {
    if (this.disposed || commands.length === 0) {
      return false;
    }
    const batch: CommandBatch = {
      id: this.idFactory('batch'),
      origin: ENGINE3D_MODULE_ID,
      action,
      label: this.i18n.t(`action.${action}`),
      commands,
      undoable,
      timestamp: Date.now(),
    };
    if (coalesceKey !== undefined) {
      batch.coalesceKey = coalesceKey;
    }
    const before = this.project;
    this.emitting = true;
    try {
      this.emitter.emit('command', batch);
    } finally {
      this.emitting = false;
    }
    return this.project !== before;
  }

  // -------------------------------------------------------------------------------------------
  // Component definitions and assets
  // -------------------------------------------------------------------------------------------

  /**
   * Registers a component definition. Instances that reference it are (re)built.
   * @throws EngineError when the definition is invalid.
   */
  registerComponentDefinition(definition: ComponentDefinition): void {
    this.assertAlive();
    this.registry.register(definition);
  }

  /** Registers several definitions and reports the invalid ones instead of throwing. */
  registerComponentDefinitions(definitions: readonly ComponentDefinition[]): ReturnType<ComponentRegistry['registerAll']> {
    this.assertAlive();
    return this.registry.registerAll(definitions);
  }

  unregisterComponentDefinition(definitionId: string): boolean {
    this.assertAlive();
    return this.registry.unregister(definitionId);
  }

  getComponentDefinitions(): ComponentDefinition[] {
    return this.registry.list();
  }

  /** Loads the assets of the given (default: all registered) definitions ahead of use. */
  async preloadAssets(definitionIds?: readonly string[]): Promise<AssetPreloadResult[]> {
    this.assertAlive();
    const ids = definitionIds ?? this.registry.list().map((definition) => definition.id);
    const results = await Promise.all(
      ids.map(async (definitionId): Promise<AssetPreloadResult> => {
        const definition = this.registry.get(definitionId);
        if (!definition) {
          return {
            definitionId,
            ok: false,
            loadTimeMs: 0,
            warnings: [],
            error: new EngineError('DEFINITION_NOT_FOUND', { definitionId }),
          };
        }
        if (!definition.definition.asset) {
          // No model: the component is drawn as a box and nothing has to be loaded.
          return { definitionId, ok: true, loadTimeMs: 0, warnings: [], error: null };
        }
        try {
          const asset = await this.scene.preloadAsset(definition);
          return { definitionId, ok: true, loadTimeMs: asset.loadTimeMs, warnings: asset.warnings, error: null };
        } catch (error) {
          const engineError = isEngineError(error)
            ? error
            : new EngineError('ASSET_LOAD_FAILED', { uri: definition.definition.asset.uri, reason: 'unknown' });
          return { definitionId, ok: false, loadTimeMs: 0, warnings: [], error: engineError };
        }
      }),
    );
    this.invalidate();
    return results;
  }

  // -------------------------------------------------------------------------------------------
  // Project
  // -------------------------------------------------------------------------------------------

  /** The last project snapshot that was handed to the engine. */
  getProject(): Project {
    return this.project;
  }

  /** Lookup tables for the current snapshot (pins in use, nets by pin, wires by component). */
  getProjectIndex(): ProjectIndex {
    return this.index;
  }

  /**
   * Renders a new authoritative snapshot of the project (scene update). Only the entities
   * that differ from the previous snapshot are touched.
   * @throws EngineError when `validateSnapshots` is enabled and the snapshot is invalid.
   */
  setProject(project: Project): SyncStats {
    this.assertAlive();
    if (this.validateSnapshots) {
      const issues = validateProjectDocument(project, this.registry.lookup);
      if (hasErrors(issues)) {
        throw EngineError.fromIssues(issues);
      }
    }
    // An edit from outside ends what is being done to the circuit. A thing around the circuit is no part of it,
    // and its host writes what the sensors measure while it is dragged.
    if (!this.emitting && this.interaction.getOperationKind() !== 'prop') {
      this.interaction.cancelOperation();
    }
    this.project = project;
    this.index = new ProjectIndex(project);
    const stats = this.scene.sync(project);
    this.interaction.onProjectChanged();
    this.refreshOverlayLabels();
    this.render.invalidateShadows();
    if (this.history) {
      this.emitter.emit('historyChange', this.history.getHistoryState());
    }
    this.emitter.emit('projectChange', { project, stats });
    return stats;
  }

  /**
   * Loads a complete project: clears selection and simulation display, applies the 3D
   * settings stored in the project and resolves when all required assets are ready.
   */
  async loadProject(project: Project): Promise<void> {
    this.assertAlive();
    this.interaction.cancelOperation();
    this.interaction.clearSelection();
    this.clearSimulationState();
    this.setProject(project);

    const stored = project.settings.engine3d;
    if (stored) {
      if (typeof stored.gridSnap === 'boolean') {
        this.settings.gridSnap = stored.gridSnap;
      }
      if (typeof stored.gridSize === 'number' && stored.gridSize > 0) {
        this.settings.gridSize = stored.gridSize;
      }
      this.emitter.emit('settingsChange', { ...this.settings });
    }
    await this.scene.whenAssetsSettled();
    if (this.disposed) {
      return;
    }
    if (stored?.camera) {
      this.camera.setState(stored.camera, { animate: false });
    } else if (project.components.length > 0) {
      this.fitAll({ animate: false });
    } else {
      this.camera.reset({ animate: false });
    }
    this.invalidate();
    this.emitter.emit('projectLoad', project);
  }

  /** Emits a non-undoable `settings.update` batch with the current camera and grid settings. */
  commitViewSettings(): boolean {
    return this.emitBatch(
      'updateSettings',
      [
        {
          type: 'settings.update',
          patch: {
            camera: this.camera.getState(),
            gridSnap: this.settings.gridSnap,
            gridSize: this.settings.gridSize,
          },
        },
      ],
      false,
    );
  }

  // -------------------------------------------------------------------------------------------
  // History boundary
  // -------------------------------------------------------------------------------------------

  /** Attaches the undo / redo provider of the host (or detaches it with null). */
  setHistoryPort(history: HistoryPort | null): void {
    this.history = history;
    this.emitter.emit('historyChange', this.getHistoryState());
  }

  getHistoryState(): HistoryState {
    return this.history ? this.history.getHistoryState() : NO_HISTORY;
  }

  /** Asks the host to undo the last batch. Returns true when something was undone. */
  undo(): boolean {
    return this.runHistory('undo');
  }

  redo(): boolean {
    return this.runHistory('redo');
  }

  private runHistory(kind: 'undo' | 'redo'): boolean {
    this.interaction.cancelOperation();
    if (!this.history) {
      this.emitter.emit('historyRequest', kind);
      return false;
    }
    const done = kind === 'undo' ? this.history.undo() : this.history.redo();
    this.emitter.emit('historyChange', this.history.getHistoryState());
    return done;
  }

  // -------------------------------------------------------------------------------------------
  // Tools, selection and edit actions
  // -------------------------------------------------------------------------------------------

  getTool(): ToolId {
    return this.interaction.getTool();
  }

  /**
   * Activates a tool: "select" (Seç), "move" (Taşı), "rotate" (Döndür), "wire" (Kablo Bağla), or
   * one of the navigation tools "pan" (Kaydır) and "orbit" (Yörünge), with which the primary
   * mouse button moves the camera.
   */
  setTool(tool: ToolId): void {
    this.interaction.setTool(tool);
  }

  getSelection(): SelectionState {
    return this.interaction.getSelection();
  }

  setSelection(selection: SelectionState): void {
    this.interaction.setSelection(selection);
  }

  /** Starts placing a new component with the pointer ("Bileşen Ekle"). */
  beginPlacement(definitionId: string): boolean {
    this.externalDrag = false;
    return this.interaction.beginPlacement(definitionId);
  }

  /**
   * Announces that a component is being dragged into the viewport from outside (for example
   * from a palette, using HTML drag and drop). Dropping it on the viewport places it.
   */
  beginExternalDrag(definitionId: string): boolean {
    const started = this.interaction.beginPlacement(definitionId);
    this.externalDrag = started;
    return started;
  }

  endExternalDrag(): void {
    if (this.externalDrag) {
      this.externalDrag = false;
      this.interaction.cancelOperation();
    }
  }

  /**
   * Adds a component at a requested position without pointer interaction. The usual snapping,
   * resting and collision rules apply. Returns the new instance ID or null when rejected.
   *
   * `rotationY` is the heading in degrees. With `'auto'` the engine chooses it the way the
   * placement tool does while the user has not turned the preview: the heading of the model,
   * or a quarter turn of it where only that seats the component without joining its pins
   * through the host.
   */
  placeComponent(definitionId: string, position: Vec3, rotationY: number | 'auto' = 0): string | null {
    if (!this.interaction.beginPlacement(definitionId)) {
      return null;
    }
    return this.interaction.placeAt(position, rotationY);
  }

  /** Cancels the operation in progress ("Bağlantıyı İptal Et" for wires). */
  cancelOperation(): boolean {
    this.externalDrag = false;
    return this.interaction.cancelOperation();
  }

  deleteSelection(): boolean {
    return this.interaction.deleteSelection();
  }

  duplicateSelection(): boolean {
    return this.interaction.duplicateSelection();
  }

  /**
   * Rotates the selected components about the vertical axis. Positive angles increase
   * `rotation.y`, which is counter-clockwise when seen from above.
   */
  rotateSelection(degrees: number): boolean {
    return this.interaction.rotateSelection(degrees);
  }

  /** Turns the selected components by one rotation step, clockwise as seen from above or the other way (the R key). */
  rotateSelectionByStep(clockwise: boolean): boolean {
    return this.interaction.rotateSelectionByStep(clockwise);
  }

  /** Selects every component and every wire of the bench (Ctrl + A). */
  selectAll(): void {
    this.interaction.selectAll();
  }

  transformComponent(componentId: string, transform: Transform3D): boolean {
    return this.interaction.transformComponent(componentId, transform);
  }

  /** Creates a wire between two connection points after validating both. */
  connectPins(start: PinReference, end: PinReference): string | null {
    if (!this.interaction.beginWire(start)) {
      return null;
    }
    return this.interaction.completeWire(end);
  }

  /**
   * Where a wire that is meant for a pin is attached on the bench. For a lead that sits in a
   * socket (a hole of a breadboard) that is the nearest free socket the host joins to it - another
   * hole of the same strip, the way a circuit is wired on a breadboard; otherwise, and when the
   * strip is full, the pin itself while it has room for a wire end. Null when there is no room.
   * The choice follows the declared connections of the host, never the look of the model.
   */
  wireTargetFor(pin: PinReference, taken?: PinReference): PinReference | null {
    const lookup = this.registry.lookup;
    const free = (candidate: PinReference): boolean =>
      checkWireEndpoint(this.index, lookup, candidate) === null && !(taken && taken.componentId === candidate.componentId && taken.pinId === candidate.pinId);
    const seat = this.index.pinUsage(pin).seatedIn;
    const host = seat ? this.index.components.get(seat.componentId) : undefined;
    const definition = host ? lookup(host.definitionId) : undefined;
    const socket = seat ? definition?.pinById.get(seat.pinId) : undefined;
    const group = socket?.groupId ? definition?.groupById.get(socket.groupId) : undefined;
    if (seat && definition && socket && group) {
      let best: { pin: PinReference; distance: number } | null = null;
      for (const pinId of group.pinIds) {
        const candidate = { componentId: seat.componentId, pinId };
        const other = definition.pinById.get(pinId);
        if (!other || pinId === seat.pinId || !free(candidate)) {
          continue;
        }
        const distance = other.position.distanceTo(socket.position);
        if (!best || distance < best.distance) {
          best = { pin: candidate, distance };
        }
      }
      if (best) {
        return best.pin;
      }
    }
    return free(pin) ? pin : null;
  }

  /**
   * Makes a connection between two pins with a jumper wire the way it is done by hand: each end
   * goes to the pin, or - for a lead in a breadboard - into a free hole of its strip
   * (`wireTargetFor`). When an end has no room for a wire nothing is drawn and the user is told
   * which one; a connection is never made up in another place.
   * @returns the ID of the new wire, or null.
   */
  connectPinsPhysically(start: PinReference, end: PinReference): string | null {
    const from = this.wireTargetFor(start);
    const to = from ? this.wireTargetFor(end, from) : null;
    if (!from || !to) {
      const blocked = from ? end : start;
      const component = this.index.components.get(blocked.componentId);
      const pinName = component ? this.registry.get(component.definitionId)?.pinById.get(blocked.pinId)?.definition.name : undefined;
      this.report('warning', 'message.noRoomForWire', { component: component?.name ?? blocked.componentId, pin: pinName ?? blocked.pinId });
      return null;
    }
    return this.connectPins(from, to);
  }

  /**
   * Chooses the colour of the wires drawn from now on (and of the one being drawn). With
   * `applyToSelection` (the default) the selected wires are recoloured too, as one undo step.
   */
  setWireColor(color: string, applyToSelection = true): boolean {
    const changed = this.interaction.setWireColor(color, applyToSelection);
    if (changed) {
      this.emitter.emit('settingsChange', { ...this.settings });
    }
    return changed;
  }

  setWireCurvature(wireId: string, curvature: number): boolean {
    return this.interaction.setWireCurvature(wireId, curvature);
  }

  disconnectWireEnd(wireId: string, end: WireEndName): boolean {
    return this.interaction.disconnectWireEnd(wireId, end);
  }

  /**
   * Shows a picture of the host on the screen of a component - the display of a multimeter, the
   * trace of an oscilloscope - or removes it with null. The host owns the canvas and repaints it;
   * `refreshComponentDisplay` tells the engine that it changed. The engine draws no value of its own.
   * @returns false when the component does not exist or its model has no screen.
   */
  setComponentDisplay(componentId: string, source: DisplaySource | null): boolean {
    this.assertAlive();
    const shown = this.scene.setComponentDisplay(componentId, source);
    this.invalidate();
    return shown;
  }

  /** The picture of a component's screen was repainted: it is shown with the next frame. */
  refreshComponentDisplay(componentId: string): boolean {
    if (this.disposed || !this.scene.refreshComponentDisplay(componentId)) {
      return false;
    }
    this.invalidate();
    return true;
  }

  /** IDs of the components that have a screen the host can draw on. */
  getDisplayComponents(): string[] {
    return this.scene.displayComponents();
  }

  /**
   * Sets a property of a component the way an operated control does: one command to the host,
   * with consecutive changes of the same property recorded as one undo step.
   */
  setComponentProperty(componentId: string, property: string, value: string | number | boolean): boolean {
    return this.emitBatch(
      'operateControl',
      [{ type: 'component.update', componentId, patch: { properties: { [property]: value } } }],
      true,
      `control:${componentId}:${property}`,
    );
  }

  /** Emits a command that enables or disables a configurable link of a component. */
  setComponentLink(componentId: string, linkId: string, enabled: boolean): boolean {
    return this.emitBatch('updateComponent', [
      { type: 'component.update', componentId, patch: { links: { [linkId]: enabled } } },
    ]);
  }

  getSettings(): InteractionSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<InteractionSettings>): void {
    const next = { ...this.settings, ...patch };
    if (!(next.gridSize > 0) || !Number.isFinite(next.gridSize)) {
      next.gridSize = this.settings.gridSize;
    }
    next.wireCurvature = Math.min(1, Math.max(0, next.wireCurvature));
    Object.assign(this.settings, next);
    this.emitter.emit('settingsChange', { ...this.settings });
  }

  /** Marks all pins of a net in the 3D view (null removes the marking). */
  highlightNet(netId: string | null): void {
    const markers: Marker[] = [];
    const net = netId ? this.index.nets.get(netId) : undefined;
    if (net) {
      for (const pin of net.pins) {
        const position = this.scene.poses.wireAnchorWorldPosition(pin);
        const normal = this.scene.poses.pinWorldDirection(pin);
        if (position) {
          const marker: Marker = { position, tone: 'accent', shape: 'ring', radiusPx: 7, minRadius: 1.2 };
          if (normal) {
            marker.normal = normal;
          }
          markers.push(marker);
        }
      }
    }
    this.interaction.setMarkers('net', markers);
  }

  // -------------------------------------------------------------------------------------------
  // Camera
  // -------------------------------------------------------------------------------------------

  /**
   * Standard views: "top" (Üst), "front" (Ön), "side" or "right" (Yan), "back", "left",
   * "isometric" (İzometrik), "perspective" (Perspektif).
   */
  setView(preset: ViewPreset, options?: AnimateOptions): void {
    this.camera.setView(preset, options ?? { animate: this.isMounted });
  }

  /**
   * Scales the distance between the camera and its target around the centre of the view:
   * a factor below 1 moves closer, a factor above 1 moves away. The distance limits apply.
   */
  zoomBy(factor: number): void {
    this.camera.zoomByFactor(factor);
  }

  /** Shows or hides the grid lines of the work surface. Snapping to the grid is a separate setting. */
  setGridVisible(visible: boolean): void {
    if (this.scene.environment.gridVisible !== visible) {
      this.scene.environment.setGridVisible(visible);
      this.invalidate();
    }
  }

  isGridVisible(): boolean {
    return this.scene.environment.gridVisible;
  }

  setProjection(projection: ProjectionMode): void {
    this.camera.setProjection(projection);
  }

  /** "Seçilene Odaklan": frames the selected components (or everything when nothing is selected). */
  focusSelection(options?: AnimateOptions): boolean {
    const selection = this.interaction.getSelection();
    if (selection.components.length === 0 && selection.wires.length === 0) {
      return this.fitAll(options);
    }
    const bounds = this.scene.getBoundsOf(selection.components, this.scratchBox);
    const point = new Vector3();
    for (const wireId of selection.wires) {
      const polyline = this.scene.wires.getPolyline(wireId);
      if (!polyline) {
        continue;
      }
      for (let index = 0; index < polyline.count; index += 1) {
        bounds.expandByPoint(point.fromArray(polyline.points, index * 3));
      }
    }
    if (bounds.isEmpty()) {
      return false;
    }
    this.camera.fitBox(bounds, options ?? { animate: this.isMounted });
    return true;
  }

  focusComponents(componentIds: string[], options?: AnimateOptions): boolean {
    const bounds = this.scene.getBoundsOf(componentIds, this.scratchBox);
    if (bounds.isEmpty()) {
      return false;
    }
    this.camera.fitBox(bounds, options ?? { animate: this.isMounted });
    return true;
  }

  /** Frames all components of the project. */
  fitAll(options?: AnimateOptions): boolean {
    const bounds = this.scene.getSceneBounds();
    if (bounds.isEmpty()) {
      this.camera.reset(options ?? { animate: this.isMounted });
      return false;
    }
    this.camera.fitBox(bounds, options ?? { animate: this.isMounted });
    return true;
  }

  /** "Kamerayı Sıfırla". */
  resetCamera(options?: AnimateOptions): void {
    this.camera.reset(options ?? { animate: this.isMounted });
  }

  setCameraSensitivity(sensitivity: Partial<CameraSensitivity>): void {
    this.camera.setSensitivity(sensitivity);
  }

  getCameraState(): CameraState {
    return this.camera.getState();
  }

  setCameraState(state: CameraState, options?: AnimateOptions): void {
    this.camera.setState(state, options ?? { animate: false });
  }

  private handleKey(key: KeyInfo): boolean {
    if (this.interaction.keyDown(key)) {
      return true;
    }
    if (key.ctrlKey || key.altKey) {
      return false;
    }
    const name = key.key.length === 1 ? key.key.toLowerCase() : key.key;
    switch (name) {
      case 'f':
        this.focusSelection();
        return true;
      case 'h':
      case 'Home':
        this.fitAll();
        return true;
      case '0':
        this.resetCamera();
        return true;
      case '7':
        this.setView('top');
        return true;
      case '1':
        this.setView('front');
        return true;
      case '3':
        this.setView('side');
        return true;
      case '9':
        this.setView('isometric');
        return true;
      case '5':
        this.setProjection(this.camera.projection === 'perspective' ? 'orthographic' : 'perspective');
        return true;
      case '+':
      case '=':
        this.camera.zoomByFactor(0.85);
        return true;
      case '-':
      case '_':
        this.camera.zoomByFactor(1 / 0.85);
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        const horizontal = name === 'ArrowLeft' ? -1 : name === 'ArrowRight' ? 1 : 0;
        const vertical = name === 'ArrowUp' ? -1 : name === 'ArrowDown' ? 1 : 0;
        if (key.shiftKey) {
          this.camera.orbitByAngles(-horizontal * KEYBOARD_ORBIT_RAD, vertical * KEYBOARD_ORBIT_RAD);
        } else {
          this.camera.panByPixels(-horizontal * KEYBOARD_PAN_PX, -vertical * KEYBOARD_PAN_PX);
        }
        return true;
      }
      default:
        return false;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Rendering, quality and localisation
  // -------------------------------------------------------------------------------------------

  /** Requests a redraw. The engine renders on demand, so idle viewports cost nothing. */
  invalidate(): void {
    this.render.invalidate();
  }

  getQuality(): QualityLevel {
    return this.quality;
  }

  /** Graphics quality: "low" (Düşük), "medium" (Orta) or "high" (Yüksek). Never affects project data. */
  setQuality(level: QualityLevel): void {
    this.assertAlive();
    if (!isQualityLevel(level) || level === this.quality) {
      return;
    }
    this.quality = level;
    const settings = QUALITY_PRESETS[level];
    this.assets.setMaxTextureSize(settings.maxTextureSize);
    this.scene.setQuality(settings);
    this.render.setQuality(level);
    this.invalidate();
    this.emitter.emit('qualityChange', level);
  }

  /** Additional scale of the render resolution (0.25 .. 2), independent of the quality preset. */
  setResolutionScale(scale: number): void {
    this.render.setResolutionScale(scale);
  }

  /** Renders every display frame instead of on demand. Intended for benchmarks. */
  setContinuousRendering(enabled: boolean): void {
    this.render.setContinuous(enabled);
  }

  /**
   * Stops drawing while the viewport is hidden (`true`) and draws the current state again
   * when it is shown (`false`). The project keeps being followed in the meantime. An
   * operation in progress is cancelled when the viewport is hidden.
   */
  setRenderingSuspended(suspended: boolean): void {
    if (suspended) {
      this.cancelOperation();
    }
    this.render.setSuspended(suspended);
  }

  isRenderingSuspended(): boolean {
    return this.render.isSuspended;
  }

  setLocale(locale: string): boolean {
    return this.i18n.setLocale(locale);
  }

  getStats(): EngineStats {
    return {
      render: this.render.isMounted ? this.render.getStats() : null,
      scene: this.scene.getStats(),
      assets: this.assets.getStats(),
    };
  }

  /** Renders a frame and returns the viewport as a PNG / JPEG data URL (null when unmounted). */
  captureImage(type: 'image/png' | 'image/jpeg' = 'image/png', quality?: number): string | null {
    return this.render.capture(type, quality);
  }

  /** Renders one frame synchronously (automation and tests). */
  renderNow(): void {
    if (this.render.isMounted) {
      this.render.renderFrame();
    } else {
      this.scene.prepareFrame(this.camera);
    }
  }

  /**
   * Renders a frame and draws it into another canvas, filling the given area (what does not fit its shape
   * is cut off evenly). For pictures and videos that are put together by the host.
   */
  drawFrame(target: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): boolean {
    const source = this.render.renderer?.domElement;
    if (!source || source.width === 0 || source.height === 0) {
      return false;
    }
    this.renderNow();
    const scale = Math.max(width / source.width, height / source.height);
    const [cutWidth, cutHeight] = [width / scale, height / scale];
    target.drawImage(source, (source.width - cutWidth) / 2, (source.height - cutHeight) / 2, cutWidth, cutHeight, x, y, width, height);
    return true;
  }

  /** Turns the camera around the middle of the picture. */
  orbitBy(degrees: number): void {
    this.camera.orbitByAngles((degrees * Math.PI) / 180, 0);
    this.invalidate();
  }

  // -------------------------------------------------------------------------------------------
  // Simulation display
  // -------------------------------------------------------------------------------------------

  getSimulationStatus(): SimulationStatus {
    return this.simulationStatus;
  }

  /**
   * Displays states computed by the simulation module. The engine only visualises them:
   * LED brightness / colour, switch and relay positions, shaft angles, warnings and
   * measurement labels.
   * @throws EngineError SIMULATION_STATE_INVALID when the frame is malformed.
   */
  applySimulationState(frame: SimulationVisualFrame): void {
    this.assertAlive();
    const issues = validateSimulationFrame(frame);
    if (hasErrors(issues)) {
      throw EngineError.fromIssues(issues);
    }
    // A running simulation reports many times per second, and for a circuit at rest every report
    // says the same. Only a report that changes what is on screen - a state of a component, a
    // label - is applied and drawn; the others just move the clock of the status on.
    const signature = `${this.scene.simulationSignature(frame.componentStates)}#${JSON.stringify([frame.warnings ?? null, frame.measurements ?? null])}`;
    const changed = this.simulationFrame === null || signature !== this.simulationSignature;
    this.simulationFrame = frame;
    this.simulationSignature = signature;
    if (changed) {
      this.scene.applySimulationStates(frame.componentStates);
    }
    this.simulationStatus = {
      available: true,
      source: frame.source,
      time: frame.time ?? null,
      componentCount: Object.keys(frame.componentStates).length,
      warningCount: frame.warnings?.length ?? 0,
      measurementCount: frame.measurements?.length ?? 0,
    };
    if (changed) {
      this.refreshOverlayLabels();
      this.invalidate();
    }
    this.emitter.emit('simulationChange', this.simulationStatus);
  }

  /** Displays a `SimulationResult` entity of the shared contract. */
  applySimulationResult(result: SimulationResult, source: string): void {
    this.applySimulationState(frameFromSimulationResult(result, source));
  }

  /** Shows what a running circuit does to the bench (currents, heat, destroyed parts), or removes it with null. */
  setEffects(effects: BenchEffects | null, labels: readonly { componentId: string; text: string; tone: LabelTone }[] = []): void {
    this.scene.setEffects(effects);
    this.overlay?.setLabels(
      'effects',
      labels.flatMap((label) => {
        const position = this.anchorOf({ componentId: label.componentId });
        return position ? [{ id: `effect-${label.componentId}`, text: label.text, position, tone: label.tone, offsetPx: 14 }] : [];
      }),
    );
    this.invalidate();
  }

  /** Shows what stands around the circuit; the user moves the things through the handlers. */
  setSurroundings(props: readonly BenchProp[], daylight = 1, handlers: PropHandlers | null = null): void {
    const added = props.filter((prop) => this.scene.props.get(prop.id) === null);
    this.scene.setSurroundings(props, daylight);
    this.interaction.setPropHandlers(handlers);
    // What was just put on the bench is never out of the picture.
    const { clientWidth = 0, clientHeight = 0 } = this.container ?? {};
    const margin = 60;
    const outside = added.some((prop) => {
      const place = this.worldToViewport(prop.position);
      return !place.visible || place.x < margin || place.y < margin || place.x > clientWidth - margin || place.y > clientHeight - margin;
    });
    if (outside && clientWidth > 0) {
      this.fitAll({ animate: true });
    }
    this.invalidate();
  }

  /** Removes every simulation-driven appearance. The workspace reports "simulation unavailable". */
  clearSimulationState(): void {
    if (!this.simulationFrame && !this.simulationStatus.available) {
      return;
    }
    this.simulationFrame = null;
    this.simulationSignature = '';
    this.scene.applySimulationStates(null);
    this.simulationStatus = SIMULATION_UNAVAILABLE;
    this.refreshOverlayLabels();
    this.invalidate();
    this.emitter.emit('simulationChange', this.simulationStatus);
  }

  /** Describes the project's connectivity for the simulation module (no results are produced). */
  buildSimulationRequest(analysis?: Record<string, unknown>): SimulationRequest {
    const options: Parameters<typeof buildSimulationRequest>[2] = { idFactory: this.idFactory };
    if (analysis) {
      options.analysis = analysis;
    }
    return buildSimulationRequest(this.project, this.registry.lookup, options);
  }

  // -------------------------------------------------------------------------------------------
  // Overlay labels
  // -------------------------------------------------------------------------------------------

  /** Tooltip currently shown next to the pointer (also available when not mounted). */
  getHoverLabel(): { text: string; tone: LabelTone } | null {
    return this.hoverLabel ? { text: this.hoverLabel.text, tone: this.hoverLabel.tone } : null;
  }

  private setHoverLabel(label: HoverLabel | null): void {
    this.hoverLabel = label;
    this.overlay?.setLabels(
      'hover',
      label ? [{ id: 'hover', text: label.text, position: label.position, tone: label.tone, offsetPx: 16 }] : [],
    );
    this.invalidate();
  }

  private anchorOf(target: { componentId?: string; pin?: PinReference; netId?: string }): Vector3 | null {
    const poses = this.scene.poses;
    if (target.pin) {
      return poses.wireAnchorWorldPosition(target.pin);
    }
    if (target.componentId) {
      const bounds = poses.worldBounds(target.componentId, this.scratchBox);
      if (bounds) {
        const center = bounds.getCenter(new Vector3());
        center.y = bounds.max.y;
        return center;
      }
      return null;
    }
    if (target.netId) {
      const pin = this.index.nets.get(target.netId)?.pins[0];
      return pin ? poses.wireAnchorWorldPosition(pin) : null;
    }
    return null;
  }

  private refreshOverlayLabels(): void {
    const overlay = this.overlay;
    if (!overlay) {
      return;
    }
    const labels: OverlayLabel[] = [];
    const frame = this.simulationFrame;
    if (frame) {
      for (const warning of frame.warnings ?? []) {
        const position = this.anchorOf(warning);
        if (position) {
          labels.push({
            id: `warning:${warning.id}`,
            text: warning.message,
            position,
            tone: warning.severity === 'info' ? 'info' : warning.severity,
            offsetPx: 22,
          });
        }
      }
      for (const measurement of frame.measurements ?? []) {
        const position = this.anchorOf(measurement);
        if (position) {
          labels.push({
            id: `measurement:${measurement.id}`,
            text: formatMeasurement(measurement.value, measurement.unit, this.i18n.locale),
            position,
            tone: 'neutral',
            offsetPx: 10,
          });
        }
      }
    }
    overlay.setLabels('simulation', labels);
  }

  /** Number of DOM overlay labels currently shown (diagnostics). */
  getOverlayLabelCount(): number {
    return this.overlay?.labelCount ?? 0;
  }

  // -------------------------------------------------------------------------------------------
  // Automation helpers
  // -------------------------------------------------------------------------------------------

  /** Converts a world position (millimetres) to viewport pixels. */
  worldToViewport(position: Vec3): { x: number; y: number; visible: boolean } {
    return this.camera.projectToViewport(new Vector3(position.x, position.y, position.z), { x: 0, y: 0, visible: false });
  }

  /** World position of a pin's wire anchor, or null when the pin cannot be resolved. */
  getPinWorldPosition(pin: PinReference): Vec3 | null {
    const position = this.scene.poses.wireAnchorWorldPosition(pin);
    return position ? { x: position.x, y: position.y, z: position.z } : null;
  }

  /** Builds a pointer description for viewport pixel coordinates (automation and tests). */
  pointerAt(x: number, y: number, modifiers: Partial<Pick<PointerInfo, 'button' | 'shiftKey' | 'ctrlKey' | 'altKey'>> = {}): PointerInfo {
    const width = this.camera.viewportWidth;
    const height = this.camera.viewportHeight;
    return {
      x,
      y,
      ndcX: (x / width) * 2 - 1,
      ndcY: -(y / height) * 2 + 1,
      button: modifiers.button ?? 0,
      shiftKey: modifiers.shiftKey ?? false,
      ctrlKey: modifiers.ctrlKey ?? false,
      altKey: modifiers.altKey ?? false,
    };
  }

  /** Sets the logical viewport size when the engine runs without a DOM (tests). */
  setHeadlessViewport(width: number, height: number): void {
    if (!this.isMounted) {
      this.camera.setViewport(width, height);
    }
  }

  /** Internal services exposed for diagnostics, benchmarks and tests. Not a stable API. */
  get debug(): {
    scene: SceneController;
    collision: CollisionWorld;
    resolver: PlacementResolver;
    picker: Picker;
    render: RenderSystem;
  } {
    return {
      scene: this.scene,
      collision: this.collision,
      resolver: this.resolver,
      picker: this.picker,
      render: this.render,
    };
  }
}

/** Creates an engine instance. Equivalent to `new Engine3D(options)`. */
export function createEngine(options: Engine3DOptions = {}): Engine3D {
  return new Engine3D(options);
}
