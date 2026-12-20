import { BENCHMARK_DEFINITIONS, generateBenchmarkProject } from '../../benchmarks/sceneGenerator';
import { REVISION } from 'three';
import type { EngineStats } from '../engine/Engine3D';
import type { HoverTarget, WireDraftState } from '../interaction/types';
import { isQualityLevel } from '../rendering/quality';
import type { Project, Vec3 } from '../shared/contract';
import type { PreviewWorkspace, PreviewWorkspaceOptions } from './previewWorkspace';

/**
 * Automation hooks of the standalone preview.
 *
 * With `?automation=1` in the URL the preview exposes `window.__NOTREDA_AUTOMATION__`, which
 * the Electron based end-to-end tests, the screenshot script and the benchmark runner use to
 * drive the real application. The hooks only call the public engine API and measure; they
 * do not change how the engine behaves. They are never installed in normal use.
 */

export interface AutomationOptions {
  enabled: boolean;
  /** Start with an empty project instead of the demo circuit. */
  empty: boolean;
  workspace: PreviewWorkspaceOptions;
}

export function readAutomationOptions(): AutomationOptions {
  const params = new URLSearchParams(window.location.search);
  const enabled = params.get('automation') === '1';
  if (!enabled) {
    return { enabled: false, empty: false, workspace: {} };
  }
  const quality = params.get('quality');
  const workspace: PreviewWorkspaceOptions = { ephemeral: true, instancing: params.get('instancing') !== '0' };
  if (isQualityLevel(quality)) {
    workspace.quality = quality;
  }
  return { enabled: true, empty: params.get('empty') === '1', workspace };
}

export interface FrameMeasurement {
  frames: number;
  durationMs: number;
  fps: number;
  frameTimeMs: { mean: number; p50: number; p95: number; p99: number; max: number };
  /** True when the page was hidden at some point, which makes a display measurement invalid. */
  hidden?: boolean;
}

export interface SceneLoadMeasurement {
  requestedComponents: number;
  components: number;
  wires: number;
  nets: number;
  counts: Record<string, number>;
  generateMs: number;
  hostLoadMs: number;
  engineLoadMs: number;
}

export interface RendererResourceInfo {
  /** Geometries, textures and shader programs currently held by the WebGL renderer. */
  geometries: number;
  textures: number;
  programs: number;
  contextLost: boolean;
  /** Canvas elements inside the viewport element. */
  canvases: number;
}

export interface PixelStatistics {
  samples: number;
  /** Number of different colours among the sampled pixels. */
  distinctColors: number;
  meanLuma: number;
  minLuma: number;
  maxLuma: number;
}

export interface DisposalReport {
  /** Which happened first: the viewport was unmounted, or the engine was disposed while mounted. */
  order: DisposalOrder;
  before: RendererResourceInfo | null;
  /** State after the viewport was unmounted (only for the order "unmount-first"). */
  afterUnmount: { mounted: boolean; canvases: number; contextLost: boolean | null } | null;
  afterDispose: {
    disposed: boolean;
    mounted: boolean;
    canvases: number;
    contextLost: boolean | null;
    geometries: number | null;
    textures: number | null;
    cachedAssets: number;
    registeredDefinitions: number;
  };
}

export type DisposalOrder = 'unmount-first' | 'dispose-first';

/** Callbacks into the preview shell that the automation API needs. */
export interface AutomationHooks {
  /** Synchronously removes the workbench (and with it the mounted viewport) from the page. */
  unmountUi(): void;
}

export interface EditMeasurement extends FrameMeasurement {
  /** Edits that were accepted by the project host. */
  applied: number;
  /** Components that move together with the edited breadboard (the board included). */
  movedComponents: number;
  /** Wires with at least one end on a moved component. */
  movedWires: number;
}

export type BenchmarkView = 'overview' | 'closeup';

export interface ClientPoint {
  x: number;
  y: number;
  visible: boolean;
}

export interface AutomationApi {
  readonly ready: true;
  describe(): {
    project: { name: string; components: number; wires: number; nets: number };
    selection: { components: string[]; wires: string[] };
    tool: string;
    quality: string;
    locale: string;
    operation: string | null;
    simulationAvailable: boolean;
    stats: EngineStats;
    history: { canUndo: boolean; canRedo: boolean };
    camera: unknown;
    /** True while a view change is being animated (`camera` already reports the destination). */
    cameraAnimating: boolean;
    hoverLabel: string | null;
    hover: HoverTarget;
    wireDraft: WireDraftState | null;
    activeRoutePoint: number | null;
    /** Number of engine messages recorded so far (see `messages`). */
    messageCount: number;
  };
  /** Engine messages (warnings, errors, information) recorded since start-up, from index `from`. */
  messages(from?: number): Array<{ level: string; code: string | null; text: string }>;
  /** Viewport pixel position (client coordinates) of a world position. */
  worldToClient(position: Vec3): { x: number; y: number; visible: boolean };
  pinToClient(componentId: string, pinId: string): { x: number; y: number; visible: boolean } | null;
  /**
   * World positions of a pin in millimetres: `seat` is the mating point (where a lead sits in
   * its socket), `anchor` the point where a wire attaches.
   */
  pinWorld(componentId: string, pinId: string): { seat: Vec3; anchor: Vec3 } | null;
  componentToClient(componentId: string): { x: number; y: number; visible: boolean } | null;
  /** Client position of a point on a rendered wire, `fraction` 0..1 along its path. */
  wireToClient(wireId: string, fraction: number): { x: number; y: number; visible: boolean } | null;
  /** World positions (millimetres) of the two connection points a wire is drawn to. */
  wireEnds(wireId: string): { start: Vec3; end: Vec3 } | null;
  /** Client positions of the editing handles of a wire (end tips, routing points, span midpoints). */
  wireHandles(wireId: string): {
    start: ClientPoint | null;
    end: ClientPoint | null;
    routePoints: ClientPoint[];
    spanMidpoints: Array<ClientPoint | null>;
  } | null;
  findComponent(name: string): string | null;
  /** The authoritative project of the reference host, without side effects. */
  projectSnapshot(): Project;
  /** Project file content as the "Kaydet" button writes it (stores the current 3D view first). */
  projectJson(): string;
  /** Opens a project from JSON text through the same path as the "Aç" button. */
  openProjectJson(text: string): Promise<{ components: number; wires: number; nets: number }>;
  /** Replaces the project with an empty one ("Yeni"). */
  newProject(): Promise<void>;
  rendererInfo(): RendererResourceInfo | null;
  /** Renders a frame and samples a regular grid of pixels from the drawing buffer. */
  pixelStatistics(columns: number, rows: number): PixelStatistics | null;
  /** Lets the page ignore pointer input (benchmarks must not be disturbed by a resting mouse). */
  setPointerInput(enabled: boolean): void;
  /**
   * Ends the session and reports what was released. "unmount-first" removes the interface
   * (which unmounts the viewport) and then disposes the engine, as a React host does;
   * "dispose-first" calls `dispose()` on the mounted engine directly.
   */
  disposeAndReport(order?: DisposalOrder): DisposalReport;
  loadBenchmarkScene(componentCount: number): Promise<SceneLoadMeasurement>;
  /** "overview": the whole scene fitted into view. "closeup": normal working distance at the first breadboard. */
  setBenchmarkView(view: BenchmarkView): void;
  /**
   * Measures complete edits: a populated breadboard is moved by one grid step through the
   * public API (command -> host reducer -> new snapshot -> scene update -> rendered frame).
   */
  measureEditCost(iterations: number): EditMeasurement | null;
  /** Draw calls and triangles of a frame that also refreshes the shadow map (null when shadows are off). */
  shadowFrameStats(): { drawCalls: number; triangles: number } | null;
  /** Counts the frames rendered while nothing changes (render on demand). */
  measureIdleFrames(durationMs: number): Promise<{ durationMs: number; frames: number }>;
  /** Wall time of loading and preparing all assets of the test library at start-up. */
  assetPreloadWallMs(): number;
  versions(): { three: string; userAgent: string; devicePixelRatio: number };
  /** Measures display-synchronised frames while the camera orbits. */
  measureDisplayFrames(durationMs: number): Promise<FrameMeasurement>;
  /**
   * Measures complete frames without waiting for the display: scene preparation and draw call
   * submission on the main thread plus GPU execution. A one pixel `readPixels` forces the GPU
   * to finish each frame (Chromium implements `gl.finish()` as a flush, so it cannot be used).
   * `cpuMeanMs` is the main-thread part alone.
   */
  measureFrameCost(frames: number): FrameMeasurement & { cpuMeanMs: number };
  memory(): { usedJsHeapBytes: number | null; totalJsHeapBytes: number | null };
  webglInfo(): { vendor: string; renderer: string; version: string; antialias: boolean; maxTextureSize: number } | null;
  assetLoadTimes(): Array<{ definitionId: string; ok: boolean; loadTimeMs: number }>;
}

declare global {
  interface Window {
    __NOTREDA_AUTOMATION__?: AutomationApi;
  }
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index] as number;
}

function summarize(frameTimes: number[], durationMs: number): FrameMeasurement {
  const sorted = [...frameTimes].sort((a, b) => a - b);
  const sum = frameTimes.reduce((total, value) => total + value, 0);
  const mean = frameTimes.length > 0 ? sum / frameTimes.length : 0;
  return {
    frames: frameTimes.length,
    durationMs,
    fps: durationMs > 0 ? (frameTimes.length * 1000) / durationMs : 0,
    frameTimeMs: {
      mean,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      max: sorted[sorted.length - 1] ?? 0,
    },
  };
}

export function installAutomation(workspace: PreviewWorkspace, hooks: AutomationHooks): void {
  const { engine, host } = workspace;
  const syncPixel = new Uint8Array(4);

  /** Blocks until the GPU has executed everything submitted so far. */
  const waitForGpu = (gl: WebGLRenderingContext | WebGL2RenderingContext | null): void => {
    gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, syncPixel);
  };

  const rendererInfo = (): RendererResourceInfo | null => {
    const renderer = engine.debug.render.renderer;
    if (!renderer) {
      return null;
    }
    return {
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      contextLost: renderer.getContext().isContextLost(),
      canvases: document.querySelectorAll('[data-notreda-viewport] canvas').length,
    };
  };

  const messages: Array<{ level: string; code: string | null; text: string }> = [];
  engine.on('message', (message) => {
    messages.push({ level: message.level, code: message.code, text: message.text });
  });
  let wireDraft: WireDraftState | null = null;
  engine.on('wireDraftChange', (draft) => {
    wireDraft = draft;
  });

  const toClient = (position: Vec3): { x: number; y: number; visible: boolean } => {
    const viewport = document.querySelector('[data-notreda-viewport]');
    const rect = viewport?.getBoundingClientRect();
    const screen = engine.worldToViewport(position);
    return { x: (rect?.left ?? 0) + screen.x, y: (rect?.top ?? 0) + screen.y, visible: screen.visible };
  };

  const api: AutomationApi = {
    ready: true,
    describe: () => {
      const project = engine.getProject();
      const history = engine.getHistoryState();
      return {
        project: {
          name: project.name,
          components: project.components.length,
          wires: project.wires.length,
          nets: project.nets.length,
        },
        selection: engine.getSelection(),
        tool: engine.getTool(),
        quality: engine.getQuality(),
        locale: engine.i18n.locale,
        operation: engine.interaction.getOperationKind(),
        simulationAvailable: engine.getSimulationStatus().available,
        stats: engine.getStats(),
        history: { canUndo: history.canUndo, canRedo: history.canRedo },
        camera: engine.getCameraState(),
        cameraAnimating: engine.camera.isAnimating,
        hoverLabel: engine.getHoverLabel()?.text ?? null,
        hover: engine.interaction.getHover(),
        wireDraft,
        activeRoutePoint: engine.interaction.getActiveRoutePoint(),
        messageCount: messages.length,
      };
    },
    messages: (from = 0) => messages.slice(from),
    worldToClient: toClient,
    pinToClient: (componentId, pinId) => {
      const position = engine.getPinWorldPosition({ componentId, pinId });
      return position ? toClient(position) : null;
    },
    pinWorld: (componentId, pinId) => {
      const poses = engine.debug.scene.poses;
      const seat = poses.pinWorldPosition({ componentId, pinId });
      const anchor = poses.wireAnchorWorldPosition({ componentId, pinId });
      if (!seat || !anchor) {
        return null;
      }
      return { seat: { x: seat.x, y: seat.y, z: seat.z }, anchor: { x: anchor.x, y: anchor.y, z: anchor.z } };
    },
    componentToClient: (componentId) => {
      const component = engine.getProject().components.find((entry) => entry.id === componentId);
      return component ? toClient(component.transform.position) : null;
    },
    wireToClient: (wireId, fraction) => {
      engine.renderNow();
      const polyline = engine.debug.scene.wires.getPolyline(wireId);
      if (!polyline || polyline.count === 0) {
        return null;
      }
      const index = Math.min(polyline.count - 1, Math.max(0, Math.round(fraction * (polyline.count - 1))));
      return toClient({
        x: polyline.points[index * 3] as number,
        y: polyline.points[index * 3 + 1] as number,
        z: polyline.points[index * 3 + 2] as number,
      });
    },
    wireEnds: (wireId) => {
      engine.renderNow();
      const wires = engine.debug.scene.wires;
      const start = wires.getEndPosition(wireId, 'start');
      const end = wires.getEndPosition(wireId, 'end');
      if (!start || !end) {
        return null;
      }
      return { start: { x: start.x, y: start.y, z: start.z }, end: { x: end.x, y: end.y, z: end.z } };
    },
    wireHandles: (wireId) => {
      const wire = engine.getProject().wires.find((entry) => entry.id === wireId);
      if (!wire) {
        return null;
      }
      engine.renderNow();
      const wires = engine.debug.scene.wires;
      const start = wires.getEndTip(wireId, 'start');
      const end = wires.getEndTip(wireId, 'end');
      const spanMidpoints: Array<ClientPoint | null> = [];
      for (let span = 0; span <= wire.route.points.length; span += 1) {
        const midpoint = wires.getSpanMidpoint(wireId, span);
        spanMidpoints.push(midpoint ? toClient(midpoint) : null);
      }
      return {
        start: start ? toClient(start) : null,
        end: end ? toClient(end) : null,
        routePoints: wire.route.points.map((point) => toClient(point)),
        spanMidpoints,
      };
    },
    findComponent: (name) => engine.getProject().components.find((entry) => entry.name === name)?.id ?? null,
    projectSnapshot: () => JSON.parse(JSON.stringify(host.project)) as Project,
    projectJson: () => workspace.serialize(),
    openProjectJson: async (text) => {
      await workspace.openProject(text);
      engine.renderNow();
      const project = engine.getProject();
      return { components: project.components.length, wires: project.wires.length, nets: project.nets.length };
    },
    newProject: async () => {
      await workspace.newProject('');
      engine.renderNow();
    },
    rendererInfo,
    pixelStatistics: (columns, rows) => {
      const renderer = engine.debug.render.renderer;
      if (!renderer) {
        return null;
      }
      const gl = renderer.getContext();
      engine.renderNow();
      const width = gl.drawingBufferWidth;
      const height = gl.drawingBufferHeight;
      const pixel = new Uint8Array(4);
      const colors = new Set<number>();
      let sum = 0;
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const x = Math.min(width - 1, Math.floor(((column + 0.5) / columns) * width));
          const y = Math.min(height - 1, Math.floor(((row + 0.5) / rows) * height));
          gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          const [red, green, blue] = [pixel[0] as number, pixel[1] as number, pixel[2] as number];
          colors.add((red << 16) | (green << 8) | blue);
          const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
          sum += luma;
          min = Math.min(min, luma);
          max = Math.max(max, luma);
        }
      }
      const samples = columns * rows;
      return { samples, distinctColors: colors.size, meanLuma: sum / samples, minLuma: min, maxLuma: max };
    },
    setPointerInput: (enabled) => {
      const root = document.getElementById('root');
      if (root) {
        root.style.pointerEvents = enabled ? '' : 'none';
      }
    },
    disposeAndReport: (order = 'unmount-first') => {
      const renderer = engine.debug.render.renderer;
      const gl = renderer?.getContext() ?? null;
      const before = rendererInfo();
      let afterUnmount: DisposalReport['afterUnmount'] = null;
      if (order === 'unmount-first') {
        hooks.unmountUi();
        afterUnmount = {
          mounted: engine.isMounted,
          canvases: document.querySelectorAll('canvas').length,
          contextLost: gl ? gl.isContextLost() : null,
        };
      }
      // The renderer object outlives its context; its counters show what the engine released.
      workspace.dispose();
      const afterDispose: DisposalReport['afterDispose'] = {
        disposed: engine.isDisposed,
        mounted: engine.isMounted,
        canvases: document.querySelectorAll('canvas').length,
        contextLost: gl ? gl.isContextLost() : null,
        geometries: renderer ? renderer.info.memory.geometries : null,
        textures: renderer ? renderer.info.memory.textures : null,
        cachedAssets: engine.assets.getStats().assets,
        registeredDefinitions: engine.getComponentDefinitions().length,
      };
      if (order === 'dispose-first') {
        hooks.unmountUi();
      }
      return { order, before, afterUnmount, afterDispose };
    },
    loadBenchmarkScene: async (componentCount) => {
      const generateStart = performance.now();
      const scene = generateBenchmarkProject(componentCount, engine.registry.lookup);
      const generateMs = performance.now() - generateStart;
      const hostStart = performance.now();
      host.load(scene.project);
      const hostLoadMs = performance.now() - hostStart;
      const engineStart = performance.now();
      await engine.loadProject(host.project);
      engine.renderNow();
      // Include the upload of the new buffers to the GPU in the measured time.
      waitForGpu(engine.debug.render.renderer?.getContext() ?? null);
      const engineLoadMs = performance.now() - engineStart;
      return {
        requestedComponents: componentCount,
        components: scene.componentCount,
        wires: scene.wireCount,
        nets: scene.netCount,
        counts: scene.counts,
        generateMs,
        hostLoadMs,
        engineLoadMs,
      };
    },
    setBenchmarkView: (view) => {
      const angles = { azimuth: 24, polar: 50 };
      if (view === 'overview') {
        engine.setCameraState({ projection: 'perspective', target: { x: 0, y: 8, z: 0 }, distance: 430, ...angles });
        engine.fitAll({ animate: false });
      } else {
        const board = engine.getProject().components.find((entry) => entry.definitionId === BENCHMARK_DEFINITIONS.breadboard);
        const position = board?.transform.position ?? { x: 0, y: 0, z: 0 };
        engine.setCameraState({
          projection: 'perspective',
          target: { x: position.x, y: 8, z: position.z },
          distance: 430,
          ...angles,
        });
      }
      engine.renderNow();
    },
    measureEditCost: (iterations) => {
      const project = engine.getProject();
      const board = project.components.find((entry) => entry.definitionId === BENCHMARK_DEFINITIONS.breadboard);
      if (!board) {
        return null;
      }
      const moved = new Set<string>([board.id]);
      for (const component of project.components) {
        if (component.contacts?.some((contact) => contact.target.componentId === board.id)) {
          moved.add(component.id);
        }
      }
      const movedWires = project.wires.filter(
        (wire) =>
          (wire.start.pin !== null && moved.has(wire.start.pin.componentId)) ||
          (wire.end.pin !== null && moved.has(wire.end.pin.componentId)),
      ).length;
      const gl = engine.debug.render.renderer?.getContext() ?? null;
      const times: number[] = [];
      let applied = 0;
      const started = performance.now();
      for (let iteration = 0; iteration < iterations; iteration += 1) {
        const current = engine.getProject().components.find((entry) => entry.id === board.id);
        if (!current) {
          break;
        }
        const offset = iteration % 2 === 0 ? 2.54 : -2.54;
        const editStart = performance.now();
        const accepted = engine.transformComponent(board.id, {
          position: { ...current.transform.position, x: current.transform.position.x + offset },
          rotation: { ...current.transform.rotation },
        });
        engine.renderNow();
        waitForGpu(gl);
        times.push(performance.now() - editStart);
        if (accepted) {
          applied += 1;
        }
      }
      return { ...summarize(times, performance.now() - started), applied, movedComponents: moved.size, movedWires };
    },
    shadowFrameStats: () => {
      const render = engine.debug.render;
      if (!render.renderer || !render.qualitySettings.shadows) {
        return null;
      }
      render.flagShadows();
      engine.renderNow();
      const stats = render.getStats();
      // Leave a steady frame behind, so later readings describe the normal case again.
      engine.renderNow();
      return { drawCalls: stats.drawCalls, triangles: stats.triangles };
    },
    measureIdleFrames: (durationMs) =>
      new Promise((resolve) => {
        // Let frames that are already scheduled finish before counting.
        window.setTimeout(() => {
          const before = engine.getStats().render?.frameCount ?? 0;
          const startedAt = performance.now();
          window.setTimeout(() => {
            const after = engine.getStats().render?.frameCount ?? 0;
            resolve({ durationMs: performance.now() - startedAt, frames: after - before });
          }, durationMs);
        }, 400);
      }),
    assetPreloadWallMs: () => workspace.assetPreloadWallMs,
    versions: () => ({
      three: REVISION,
      userAgent: navigator.userAgent,
      devicePixelRatio: window.devicePixelRatio,
    }),
    measureDisplayFrames: (durationMs) =>
      new Promise((resolve) => {
        const frameTimes: number[] = [];
        let first = 0;
        let previous = 0;
        let hidden = document.hidden;
        engine.setContinuousRendering(true);
        const step = (time: number): void => {
          if (previous === 0) {
            first = time;
          } else {
            frameTimes.push(time - previous);
          }
          previous = time;
          hidden = hidden || document.hidden;
          engine.camera.orbitByAngles(0.004, 0);
          if (time - first < durationMs) {
            requestAnimationFrame(step);
          } else {
            engine.setContinuousRendering(false);
            resolve({ ...summarize(frameTimes, time - first), hidden });
          }
        };
        requestAnimationFrame(step);
      }),
    measureFrameCost: (frames) => {
      const gl = engine.debug.render.renderer?.getContext() ?? null;
      const frameTimes: number[] = [];
      let cpuSum = 0;
      const start = performance.now();
      for (let frame = 0; frame < frames; frame += 1) {
        const frameStart = performance.now();
        engine.camera.orbitByAngles(0.004, 0);
        engine.renderNow();
        const submitted = performance.now();
        waitForGpu(gl);
        cpuSum += submitted - frameStart;
        frameTimes.push(performance.now() - frameStart);
      }
      return { ...summarize(frameTimes, performance.now() - start), cpuMeanMs: frames > 0 ? cpuSum / frames : 0 };
    },
    memory: () => {
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
      return {
        usedJsHeapBytes: memory?.usedJSHeapSize ?? null,
        totalJsHeapBytes: memory?.totalJSHeapSize ?? null,
      };
    },
    webglInfo: () => {
      const renderer = engine.debug.render.renderer;
      if (!renderer) {
        return null;
      }
      const gl = renderer.getContext();
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        vendor: String(debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
        renderer: String(debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
        version: String(gl.getParameter(gl.VERSION)),
        antialias: gl.getContextAttributes()?.antialias ?? false,
        maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
      };
    },
    assetLoadTimes: () =>
      workspace.assetPreload.map((entry) => ({ definitionId: entry.definitionId, ok: entry.ok, loadTimeMs: entry.loadTimeMs })),
  };
  window.__NOTREDA_AUTOMATION__ = api;
}
