/**
 * The part of the @notreda/core host interface that the engine relies on.
 *
 * These are structural copies of declarations in the core application
 * (`src/integration/moduleTypes.ts`, `src/integration/moduleApis.ts` and
 * `src/core/project/commands.ts` of ARC_LABS_PC01, contract 1.0.0). They are written out
 * here so that this package builds without the core package. Because TypeScript compares
 * shapes, the `ModuleContext` of the real host can be passed where `CoreModuleContext` is
 * expected, and the object returned by `createEngine3DModule()` can be exported from a core
 * adapter file as a `NotredaModule<'@notreda/engine3d'>`.
 *
 * Only what the engine uses is declared. The host offers more (exchange formats, the module
 * registry, further commands); the engine does not touch it.
 */
import type { BenchEffects } from '../../rendering/EffectsLayer';
import type { BenchProp } from '../../rendering/PropsLayer';
import type { PropHandlers } from '../../interaction/operations/PropOperation';
import type { ContextMenuRequest } from '../../interaction/types';
import type {
  ComponentDefinition as CoreComponentDefinition,
  ComponentInstance as CoreComponentInstance,
  Id,
  LocalizedText,
  Net as CoreNet,
  NetClass,
  ParameterValue,
  PinReference as CorePinReference,
  Project as CoreProject,
  SimulationResult as CoreSimulationResult,
  Transform3D as CoreTransform3D,
  Vec3 as CoreVec3,
  Wire as CoreWire,
  WireKind,
} from './contract/types';

export type {
  CoreComponentDefinition,
  CoreComponentInstance,
  CoreNet,
  CorePinReference,
  CoreProject,
  CoreSimulationResult,
  CoreTransform3D,
  CoreVec3,
  CoreWire,
};

/** Namespace of the engine in `extensions` objects of the shared contract, and its module ID. */
export const ENGINE3D_MODULE_ID = '@notreda/engine3d';

/** The commands of the core that the engine sends. A subset of the core's `ProjectCommand`. */
export type CoreProjectCommand =
  | { type: 'project/update-settings'; grid?: { size?: number; visible?: boolean; snap?: boolean } }
  | { type: 'component/add'; component: CoreComponentInstance; definition?: CoreComponentDefinition }
  | { type: 'component/remove'; componentId: Id }
  | { type: 'component/update'; componentId: Id; patch: { reference?: string; label?: string; locked?: boolean } }
  | { type: 'component/set-transform'; componentId: Id; transform: CoreTransform3D }
  | { type: 'component/set-parameter'; componentId: Id; parameterId: Id; value: ParameterValue }
  | {
      type: 'connectivity/connect';
      from: CorePinReference;
      to: CorePinReference;
      kind?: WireKind;
      wireId?: Id;
      netId?: Id;
      netName?: string;
      color?: string;
      path?: CoreVec3[];
    }
  | { type: 'connectivity/remove-wire'; wireId: Id }
  | { type: 'wire/update'; wireId: Id; patch: { color?: string; path?: CoreVec3[]; kind?: WireKind } }
  | { type: 'net/update'; netId: Id; patch: { name?: string; class?: NetClass } }
  | { type: 'extensions/set'; key: string; value: unknown }
  | { type: 'batch'; label: string; commands: CoreProjectCommand[] };

export type CoreProjectCommandType = CoreProjectCommand['type'];

/** Selection shared by all views of the core application: one object or nothing. */
export type CoreSelection = { kind: 'component' | 'wire' | 'net'; id: Id } | null;

export type CoreUnsubscribe = () => void;

export interface CoreProjectAccess {
  getDocument(): CoreProject | null;
  subscribe(listener: (document: CoreProject | null) => void): CoreUnsubscribe;
  /** The only way to change the project. Throws for invalid commands. */
  dispatch(command: CoreProjectCommand, options?: { label?: string; coalesceKey?: string }): boolean;
  undo(): boolean;
  redo(): boolean;
}

/** Host services handed to a module when it is activated (the part the engine uses). */
export interface CoreModuleContext {
  readonly host: { readonly name: string; readonly version: string; readonly contractVersion: string };
  readonly project: CoreProjectAccess;
  readonly selection: {
    get(): CoreSelection;
    set(selection: CoreSelection): void;
    subscribe(listener: (selection: CoreSelection) => void): CoreUnsubscribe;
  };
  readonly definitions: {
    /** Snapshots embedded in the open project first, then the component library. */
    resolve(definitionId: Id): CoreComponentDefinition | undefined;
    list(): readonly CoreComponentDefinition[];
    subscribe(listener: () => void): CoreUnsubscribe;
  };
  readonly diagnostics: {
    report(entry: { severity: 'info' | 'warning' | 'error'; message: string; details?: string }): void;
  };
  readonly logger: {
    debug(message: string, data?: unknown): void;
    info(message: string, data?: unknown): void;
    warn(message: string, data?: unknown): void;
    error(message: string, data?: unknown): void;
  };
  readonly locale: { getLanguage(): string; subscribe(listener: () => void): CoreUnsubscribe };
  readonly assets: {
    /** Maps a relative, portable asset path to a loadable URL. Throws for unsafe paths. */
    resolveUrl(relativePath: string): string;
  };
  /** Access to the other modules. The engine only asks the component library for asset URLs. */
  readonly modules?: {
    getApi(moduleId: '@notreda/components'): CoreComponentLibraryApi | undefined;
  };
}

/** The part of the component library API (`ComponentLibraryApi` of the core) the engine uses. */
export interface CoreComponentLibraryApi {
  /** Maps a relative asset path of a definition to a loadable URL. Optional in the core. */
  resolveAssetUrl?(relativePath: string): string;
}

// ---------------------------------------------------------------------------------------------
// API that the core expects from @notreda/engine3d
// ---------------------------------------------------------------------------------------------

export type CoreViewOrientation = 'isometric' | 'top' | 'front' | 'right' | 'back' | 'left' | 'bottom';

export type CoreViewportTool = 'select' | 'move' | 'rotate' | 'wire' | 'pan' | 'orbit';

export interface CoreViewportOptions {
  gridVisible: boolean;
  /** Grid pitch in millimetres (project setting). */
  gridSize: number;
  tool: CoreViewportTool;
  orientation: CoreViewOrientation;
  powerPreference: 'default' | 'high-performance' | 'low-power';
  /** Upper bound for `devicePixelRatio`. */
  maxPixelRatio: number;
  /** Graphics quality chosen in the application settings. Defaults to the option of the module. */
  quality?: 'low' | 'medium' | 'high';
}

/** How a simulation result is shown (see `simulationAdapter.ts`). */
export interface CoreSimulationDisplayOptions {
  /** Module that computed the result. Defaults to "@notreda/simulation". */
  source?: string;
  /** Label every net with its voltage. Off by default. */
  netVoltages?: boolean;
  /** Label every reported pin with its current. Off by default. */
  pinCurrents?: boolean;
  /** Which point of a series to show. Defaults to the last one. */
  sampleIndex?: number;
}

/** What a running circuit does to the bench (see `rendering/EffectsLayer.ts`). */
export interface CoreBenchEffects extends BenchEffects {
  labels?: readonly { componentId: string; text: string; tone: 'info' | 'warning' | 'error' }[];
}

/** Figures measured by the view. Fields that were not measured are left out. */
export interface CoreViewStats {
  fps?: number;
  frameTimeMs?: number;
  drawCalls?: number;
  triangles?: number;
}

/** The viewport object handed to the core (`Engine3DViewport` of the core). */
export interface CoreEngine3DViewport {
  setView(orientation: CoreViewOrientation): void;
  zoom(direction: 'in' | 'out'): void;
  zoomToFit(): void;
  setTool(tool: CoreViewportTool): void;
  setGridVisible(visible: boolean): void;
  beginPlacement(definitionId: Id): void;
  /**
   * A component is dragged out of the library of the host (HTML drag and drop): the preview
   * follows the drag over the view and a drop places the component. Returns false when the
   * definition cannot be placed. `endDragPlacement` is called when the drag ends, wherever.
   */
  beginDragPlacement(definitionId: Id): boolean;
  endDragPlacement(): void;
  setActive(active: boolean): void;
  getStats(): CoreViewStats | null;
  dispose(): void;
  /** Changes the graphics quality of the running view (Düşük / Orta / Yüksek). */
  setQuality(quality: 'low' | 'medium' | 'high'): void;
  /** Duplicates the selected components next to the originals; a seated one goes into the next free holes. */
  duplicateSelection(): boolean;
  /** Turns the selected components by one rotation step about the vertical axis, seen from above. */
  rotateSelection(direction: 'clockwise' | 'counter-clockwise'): boolean;
  /** Selects every component and wire of the bench. */
  selectAll(): void;
  /**
   * Shows a result of the simulation module on the components. The host calls it when a
   * result arrives while a 3D view is mounted. The engine displays what it is given and
   * computes nothing. Pass `null` to return to the neutral look.
   * @returns true when the result is being displayed (only completed simulations are).
   */
  applySimulationResult(result: CoreSimulationResult | null, options?: CoreSimulationDisplayOptions): boolean;
  /** Arrows on the wires, warm and destroyed parts; null removes them. */
  setEffects(effects: CoreBenchEffects | null): void;
  /** Lamp, candle, obstacle … around the circuit, and the brightness of the room (0 … 1). */
  setSurroundings(props: readonly BenchProp[], daylight?: number, handlers?: PropHandlers | null): void;
  /** Called for a click of the secondary button; returns the function that ends it. */
  onMenuRequest(listener: (request: ContextMenuRequest) => void): () => void;
  /** Draws the present picture of the view into a canvas of the host (for a poster or a video). */
  drawFrame(target: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): boolean;
  /** Turns the camera around the middle of the picture. */
  orbitBy(degrees: number): void;
  /**
   * Shows a canvas of the host on the screen of a component (the display of a multimeter, the
   * trace of an oscilloscope); null removes it. The host owns and repaints the canvas and calls
   * `refreshComponentDisplay` after every repaint. Returns false for a component without a screen.
   */
  setComponentDisplay(componentId: Id, canvas: HTMLCanvasElement | null): boolean;
  refreshComponentDisplay(componentId: Id): boolean;
  /**
   * Chooses the colour ("#rrggbb") of the wires drawn from now on. With `applyToSelection` the
   * selected wires take the colour as well (one undo step). Returns false for an invalid colour.
   */
  setWireColor(color: string, options?: { applyToSelection?: boolean }): boolean;
  /**
   * Makes a connection between two pins with a jumper wire the way it is done by hand: at the
   * pins, or - for a lead in a breadboard - in free holes of their strips. Returns false, with a
   * message to the user, when an end has no room for a wire; nothing is drawn then.
   */
  connectPins(from: CorePinReference, to: CorePinReference): boolean;
}

export interface CoreEngine3DApi {
  createViewport(container: HTMLElement, options: CoreViewportOptions): CoreEngine3DViewport;
}

export interface CoreModuleManifest {
  id: typeof ENGINE3D_MODULE_ID;
  version: string;
  contractVersion: string;
  displayName: LocalizedText;
  capabilities: readonly string[];
}

/** What the core expects a module (or its adapter file) to export. */
export interface CoreEngine3DModule {
  manifest: CoreModuleManifest;
  activate(context: CoreModuleContext): CoreEngine3DApi;
  deactivate(): void;
}

/** A module in the place of the component library (`@notreda/components`). */
export interface CoreComponentLibraryModule {
  manifest: {
    id: '@notreda/components';
    version: string;
    contractVersion: string;
    displayName: LocalizedText;
    capabilities: readonly string[];
  };
  activate(context: CoreModuleContext): Promise<{ listDefinitions(): readonly CoreComponentDefinition[] }>;
  deactivate(): void;
}
