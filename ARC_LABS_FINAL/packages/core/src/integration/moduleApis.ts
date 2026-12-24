/**
 * Expected public APIs of the four independently developed modules.
 *
 * A module registers itself with the host by exporting a `NotredaModule`
 * (see `moduleTypes.ts`). Its `activate()` function returns the API object
 * described here. Only DOM elements, plain data and the shared contract
 * types cross this boundary — no Three.js, React or Electron objects.
 */
import type {
  ComponentDefinition,
  Id,
  PinReference,
  Project,
  SimulationAnalysisType,
  SimulationRequest,
  SimulationResult,
  Vec2,
} from '@notreda/shared';
import type { GraphicsQuality } from '../shared/settings';

export type Unsubscribe = () => void;

/** Performance figures measured by a view. The host never invents these values. */
export interface ViewStats {
  fps?: number;
  frameTimeMs?: number;
  drawCalls?: number;
  triangles?: number;
}

/** A view mounted by a module into a container element owned by the host. */
export interface MountedView {
  /** Releases every resource (GPU memory, listeners, workers). Called exactly once. */
  dispose(): void;
  /** Pauses/resumes rendering when the view is hidden/shown. */
  setActive?(active: boolean): void;
  /** Returns measured figures, or null when nothing has been measured yet. */
  getStats?(): ViewStats | null;
}

/* ------------------------------------------------------------------ */
/* PC 2 — @notreda/engine3d                                            */
/* ------------------------------------------------------------------ */

export const VIEW_ORIENTATIONS = ['isometric', 'top', 'front', 'right', 'back', 'left', 'bottom'] as const;
export type ViewOrientation = (typeof VIEW_ORIENTATIONS)[number];

export const VIEWPORT_TOOLS = ['select', 'move', 'rotate', 'wire', 'pan', 'orbit'] as const;
export type ViewportTool = (typeof VIEWPORT_TOOLS)[number];

export interface Engine3DViewportOptions {
  gridVisible: boolean;
  /** Grid pitch in millimeters (project setting). */
  gridSize: number;
  tool: ViewportTool;
  orientation: ViewOrientation;
  /** WebGL power preference chosen in the application settings. */
  powerPreference: 'default' | 'high-performance' | 'low-power';
  /** Upper bound for `devicePixelRatio` to limit GPU load. */
  maxPixelRatio: number;
  /** Graphics quality chosen in the application settings (Düşük / Orta / Yüksek). */
  quality?: GraphicsQuality;
}

/** What a 3D view shows of a simulation result. The view displays values; it never computes any. */
export interface SimulationDisplayOptions {
  /** Label every net with its voltage. */
  netVoltages?: boolean;
  /** Label every reported pin with its current. */
  pinCurrents?: boolean;
  /** Point of a series to show (time step, sweep point). Defaults to the last one. */
  sampleIndex?: number;
}

/** What a running circuit does to the bench besides lighting it. The host works it out; the view draws it. */
export interface BenchEffects {
  /** Amperes by wire id, positive from the start to the end of the wire: arrows move along the wires. */
  wireCurrents?: ReadonlyMap<Id, number>;
  /** Degrees Celsius by component id: warm parts change colour. */
  temperatures?: ReadonlyMap<Id, number>;
  /** Destroyed components: black, with smoke at first. */
  burnt?: ReadonlySet<Id>;
  /** False while the circuit stands still. */
  moving?: boolean;
  /** Short texts above components. */
  labels?: readonly { componentId: Id; text: string; tone: 'info' | 'warning' | 'error' }[];
}

/** Something that stands around the circuit and is no part of it: sensors react to it, the user moves it. */
export interface BenchProp {
  id: Id;
  kind: 'lamp' | 'candle' | 'mug' | 'box' | 'hand' | 'magnet';
  /** Millimetres; y is the height of its lowest point above the bench. */
  position: { x: number; y: number; z: number };
  /** 0 … 1: brightness of a lamp or a flame, warmth of the mug. The sign of a magnet is its pole. */
  strength: number;
  selected?: boolean;
}

export interface BenchPropHandlers {
  move(id: Id, position: { x: number; y: number; z: number }, done: boolean): void;
  select(id: Id | null): void;
}

/** What was clicked with the secondary button, and where in the view (pixels from its top left corner). */
export interface ViewMenuRequest {
  target: { kind: 'component'; componentId: Id } | { kind: 'wire'; wireId: Id } | { kind: 'prop'; propId: Id } | null;
  x: number;
  y: number;
}

export interface Engine3DViewport extends MountedView {
  setView(orientation: ViewOrientation): void;
  zoom(direction: 'in' | 'out'): void;
  zoomToFit(): void;
  setTool(tool: ViewportTool): void;
  setGridVisible(visible: boolean): void;
  /** Starts interactive placement of a library component (capability `engine3d.placement`). */
  beginPlacement?(definitionId: Id): void;
  /**
   * A library component is dragged towards the view (HTML drag and drop): the view shows its
   * preview under the drag and places the component where it is dropped. Returns false when
   * the component cannot be placed; `endDragPlacement` is called when the drag ends, wherever.
   */
  beginDragPlacement?(definitionId: Id): boolean;
  endDragPlacement?(): void;
  /** Changes the graphics quality of the running view. */
  setQuality?(quality: GraphicsQuality): void;
  /** Duplicates the selected components next to the originals; a seated one goes into the next free holes. */
  duplicateSelection?(): boolean;
  /** Turns the selected components by one rotation step about the vertical axis, seen from above. */
  rotateSelection?(direction: 'clockwise' | 'counter-clockwise'): boolean;
  /** Selects every component and wire of the bench. */
  selectAll?(): void;
  /**
   * Shows a result of the simulation module on the components (LED brightness, motor shaft,
   * indicator states) or, with `null`, returns them to their neutral look. Returns false when
   * the result is not displayed (failed or cancelled runs are never shown).
   */
  applySimulationResult?(result: SimulationResult | null, options?: SimulationDisplayOptions): boolean;
  setEffects?(effects: BenchEffects | null): void;
  /** Lamp, candle, obstacle … around the circuit, and the brightness of the room (0 … 1). */
  setSurroundings?(props: readonly BenchProp[], daylight?: number, handlers?: BenchPropHandlers | null): void;
  /** Called for a click of the secondary button; the component or wire is selected already. */
  onMenuRequest?(listener: (request: ViewMenuRequest) => void): Unsubscribe;
  /** Draws the present picture of the view into a canvas of the host (for a poster or a video). */
  drawFrame?(target: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): boolean;
  /** Turns the camera around the middle of the picture. */
  orbitBy?(degrees: number): void;
  /**
   * Shows a canvas of the host on the screen of a component - the reading of a multimeter, the
   * trace of an oscilloscope, the characters of an LCD - or removes it with `null`. The host
   * draws the canvas from simulation results and calls `refreshComponentDisplay` after each
   * repaint. Returns false when the component has no screen.
   */
  setComponentDisplay?(componentId: Id, canvas: HTMLCanvasElement | null): boolean;
  refreshComponentDisplay?(componentId: Id): boolean;
  /**
   * Chooses the colour ("#rrggbb") of the jumper wires drawn from now on; with
   * `applyToSelection` the selected wires take it as well, as one undo step.
   */
  setWireColor?(color: string, options?: { applyToSelection?: boolean }): boolean;
  /**
   * Makes a connection between two pins on the bench with a jumper wire the way it is done by
   * hand: at the pins themselves, or - for a lead that sits in a breadboard - in free holes of
   * the strips they sit in. Returns false, with a message to the user, when an end has no room for
   * a wire; nothing is drawn in that case.
   */
  connectPins?(from: PinReference, to: PinReference): boolean;
}

export interface Engine3DApi {
  /**
   * Creates the interactive 3D viewport inside `container`. The engine reads
   * the project and the selection through its `ModuleContext` and changes the
   * project exclusively by dispatching commands.
   */
  createViewport(container: HTMLElement, options: Engine3DViewportOptions): Engine3DViewport | Promise<Engine3DViewport>;
}

/* ------------------------------------------------------------------ */
/* PC 3 — @notreda/components                                          */
/* ------------------------------------------------------------------ */

export interface ComponentLibraryApi {
  /** Every available definition. Each one is validated against the contract schema by the host. */
  listDefinitions(): readonly ComponentDefinition[] | Promise<readonly ComponentDefinition[]>;
  /**
   * Maps a relative asset path (`ComponentAssets`) to a URL the renderer can
   * load. When omitted the host serves the path from its asset root.
   */
  resolveAssetUrl?(relativePath: string): string;
  /** Notifies the host when the set of definitions changes. */
  onDidChange?(listener: () => void): Unsubscribe;
}

/* ------------------------------------------------------------------ */
/* PC 4 — @notreda/simulation                                          */
/* ------------------------------------------------------------------ */

export type SimulationSessionState = 'running' | 'paused' | 'stopped' | 'completed' | 'failed';

export interface SimulationObserver {
  onStateChange?(state: SimulationSessionState): void;
  /** `fraction` in [0, 1] for bounded analyses; `simulatedTime` in seconds. */
  onProgress?(progress: { fraction?: number; simulatedTime?: number }): void;
  /** Final result, or successive results for the `interactive` analysis. */
  onResult(result: SimulationResult): void;
  onError(error: { code: string; message: string }): void;
}

export interface SimulationSession {
  pause(): void;
  resume(): void;
  stop(): void;
  getState(): SimulationSessionState;
}

export interface SimulationApi {
  getSupportedAnalyses(): readonly SimulationAnalysisType[];
  /** Starts a simulation off the UI thread and reports through the observer. */
  start(request: SimulationRequest, observer: SimulationObserver): SimulationSession;
  /** Optional instrument/plot workbench for the "Simülasyon" workspace (capability `simulation.workbench`). */
  createWorkbench?(container: HTMLElement): MountedView | Promise<MountedView>;
}

/* ------------------------------------------------------------------ */
/* PC 5 — @notreda/pcb-schematic                                       */
/* ------------------------------------------------------------------ */

export interface DesignRuleViolation {
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  netId?: Id;
  componentId?: Id;
  /** Board position in millimeters. */
  position?: Vec2;
}

/** Paper of a drawing; "auto" is a page just large enough for the drawing at its scale. */
export const DRAWING_PAPERS = ['A4', 'A3', 'A2', 'Letter', 'Tabloid', 'auto'] as const;
export type DrawingPaper = (typeof DRAWING_PAPERS)[number];
export type DrawingKind = 'schematic' | 'pcb';

/** A vector drawing of the schematic or of the board (capability `pcb.drawing-export`). Lengths in millimetres. */
export interface DrawingRequest {
  kind: DrawingKind;
  paper: DrawingPaper;
  orientation: 'landscape' | 'portrait';
  /** Distance of the frame from the paper edge. */
  margin: number;
  /** "fit", or paper millimetres per drawn millimetre (1 = 1:1). A scale that does not fit is reduced and reported. */
  scale: 'fit' | number;
  colorMode: 'color' | 'monochrome';
  titleBlock: boolean;
  /** Schematic: the sheets to draw, one page each (all when omitted). */
  sheetIds?: readonly string[];
  /** Board: the layers to draw (identifiers from `describeDrawing`). */
  layers?: readonly string[];
  /** Board: seen from the bottom side, mirrored. */
  mirror?: boolean;
  drillTable?: boolean;
  padNumbers?: boolean;
  title?: string;
  /** YYYY-MM-DD; today when omitted. */
  date?: string;
}

export interface DrawingPageOutput {
  name: string;
  /** A complete SVG document whose width and height are given in millimetres. */
  svg: string;
  width: number;
  height: number;
  /** Paper millimetres per drawn millimetre. */
  scale: number;
}

export interface DrawingOutput {
  kind: DrawingKind;
  pages: DrawingPageOutput[];
  warnings: string[];
}

/** What can be drawn now. */
export interface DrawingSources {
  sheets: { id: string; name: string; symbols: number }[];
  layers: { id: string; name: string; kind: string; defaultOn: boolean }[];
  /** Size of the board outline, null without an outline. */
  board: { width: number; height: number; thickness: number } | null;
  footprints: number;
}

export interface PcbSchematicApi {
  createSchematicEditor?(container: HTMLElement): MountedView | Promise<MountedView>;
  createPcbEditor?(container: HTMLElement): MountedView | Promise<MountedView>;
  createPcb3DView?(container: HTMLElement): MountedView | Promise<MountedView>;
  runDesignRuleCheck?(project: Project): DesignRuleViolation[] | Promise<DesignRuleViolation[]>;
  /** Sheets, layers and board of the open project that a drawing can show; null without a project. */
  describeDrawing?(): DrawingSources | null;
  /** Vector drawing pages of the open project, drawn by the module's own renderers. */
  exportDrawing?(request: DrawingRequest): DrawingOutput | Promise<DrawingOutput>;
}

export interface ModuleApiMap {
  '@notreda/engine3d': Engine3DApi;
  '@notreda/components': ComponentLibraryApi;
  '@notreda/simulation': SimulationApi;
  '@notreda/pcb-schematic': PcbSchematicApi;
}
