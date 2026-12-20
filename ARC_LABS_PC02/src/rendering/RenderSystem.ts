import { NeutralToneMapping, PCFShadowMap, SRGBColorSpace, WebGLRenderer } from 'three';
import type { Scene } from 'three';
import type { CameraController } from '../camera/CameraController';
import { EngineError } from '../shared/errors';
import { FrameStatistics } from './FrameStatistics';
import { QUALITY_PRESETS } from './quality';
import type { QualityLevel, QualitySettings } from './quality';

/**
 * Owns the WebGL renderer, the canvas and the frame loop.
 *
 * Rendering is on demand: a frame is drawn only after `invalidate()` was called, while a
 * camera animation runs, while a frame hook asks for another frame, or in continuous mode
 * (used for benchmarks). An idle workspace costs no GPU or CPU time.
 */

export interface RenderStats {
  /**
   * Frames rendered during the last second before the statistics were read. Rendering is on
   * demand: the value is 0 while the picture does not change and stays below the display rate
   * during short redraws. It says how much was drawn, not how fast the renderer could draw.
   */
  fps: number;
  /**
   * Mean time between consecutive frames of that second in milliseconds; pauses between
   * redraws are left out. 0 when fewer than two consecutive frames were drawn.
   */
  frameTimeMs: number;
  /**
   * Mean CPU time of the frames of that second in milliseconds (scene preparation and
   * submission of draw calls). 0 when no frame was drawn.
   */
  cpuTimeMs: number;
  /** Draw calls, triangles and lines of the most recent frame. */
  drawCalls: number;
  triangles: number;
  lines: number;
  geometries: number;
  textures: number;
  programs: number;
  /** Total frames rendered since the renderer was created. */
  frameCount: number;
  pixelRatio: number;
  width: number;
  height: number;
  quality: QualityLevel;
}

/** Called before every rendered frame. Return true to request another frame. */
export type FrameHook = (timeMs: number) => boolean | void;

export interface RenderSystemOptions {
  quality: QualityLevel;
  /** Preference passed to the WebGL context. "default" lets the system pick the GPU. */
  powerPreference?: WebGLPowerPreference;
  /** Upper bound of the device pixel ratio set by the host, on top of the quality preset. */
  maxPixelRatio?: number;
}

/** The clock of `requestAnimationFrame` timestamps. */
function currentTimeMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class RenderSystem {
  renderer: WebGLRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private container: HTMLElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private frameHandle: number | null = null;
  private continuous = false;
  private suspended = false;
  private quality: QualitySettings;
  private resolutionScale = 1;
  private shadowsDirty = true;
  private contextLost = false;
  private readonly hooks = new Set<FrameHook>();
  private readonly postHooks = new Set<() => void>();
  private readonly powerPreference: WebGLPowerPreference;
  private readonly hostMaxPixelRatio: number;

  private readonly frameStatistics = new FrameStatistics();
  private lastInfo = { drawCalls: 0, triangles: 0, lines: 0 };

  /** Invoked when the renderer (and therefore the canvas) was created or replaced. */
  onRendererChanged: ((renderer: WebGLRenderer, quality: QualitySettings) => void) | null = null;
  onRendererDisposing: ((renderer: WebGLRenderer) => void) | null = null;
  onContextLost: (() => void) | null = null;
  onContextRestored: (() => void) | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly cameraController: CameraController,
    options: RenderSystemOptions,
  ) {
    this.quality = QUALITY_PRESETS[options.quality];
    this.powerPreference = options.powerPreference ?? 'default';
    this.hostMaxPixelRatio =
      typeof options.maxPixelRatio === 'number' && Number.isFinite(options.maxPixelRatio) && options.maxPixelRatio > 0
        ? Math.max(0.25, options.maxPixelRatio)
        : Infinity;
  }

  get isMounted(): boolean {
    return this.renderer !== null;
  }

  get domElement(): HTMLCanvasElement | null {
    return this.canvas;
  }

  get qualitySettings(): QualitySettings {
    return this.quality;
  }

  /** Creates the canvas inside `container` and starts rendering. */
  mount(container: HTMLElement): void {
    if (this.renderer) {
      this.unmount();
    }
    this.container = container;
    this.createRenderer();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    }
    this.resize();
    this.invalidate();
  }

  unmount(): void {
    if (this.frameHandle !== null) {
      cancelAnimationFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.destroyRenderer();
    this.container = null;
  }

  private createRenderer(): void {
    const container = this.container;
    if (!container) {
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.outline = 'none';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('data-notreda-engine3d', 'canvas');

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({
        canvas,
        antialias: this.quality.antialias,
        alpha: false,
        powerPreference: this.powerPreference,
        stencil: false,
      });
    } catch (error) {
      throw new EngineError('WEBGL_UNAVAILABLE', {
        reason: error instanceof Error ? error.message.slice(0, 160) : 'context-creation-failed',
      });
    }
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = true;

    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    container.insertBefore(canvas, container.firstChild);

    this.canvas = canvas;
    this.renderer = renderer;
    this.contextLost = false;
    this.applyRendererQuality();
    this.onRendererChanged?.(renderer, this.quality);
  }

  private destroyRenderer(): void {
    const renderer = this.renderer;
    const canvas = this.canvas;
    if (!renderer || !canvas) {
      return;
    }
    this.onRendererDisposing?.(renderer);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    renderer.renderLists.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    this.renderer = null;
    this.canvas = null;
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.onContextLost?.();
  };

  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.shadowsDirty = true;
    this.onContextRestored?.();
    this.invalidate();
  };

  private applyRendererQuality(): void {
    const renderer = this.renderer;
    if (!renderer) {
      return;
    }
    renderer.shadowMap.enabled = this.quality.shadows;
    this.shadowsDirty = true;
    this.resize();
  }

  /** Switches the quality preset. Changing anti-aliasing recreates the WebGL context. */
  setQuality(level: QualityLevel): void {
    const next = QUALITY_PRESETS[level];
    const previous = this.quality;
    this.quality = next;
    if (!this.renderer) {
      return;
    }
    if (next.antialias !== previous.antialias) {
      this.destroyRenderer();
      this.createRenderer();
    } else {
      this.applyRendererQuality();
    }
    this.invalidate();
  }

  /** Additional user scale of the render resolution, 0.25 .. 2. */
  setResolutionScale(scale: number): void {
    if (!Number.isFinite(scale)) {
      return;
    }
    this.resolutionScale = Math.min(2, Math.max(0.25, scale));
    this.resize();
    this.invalidate();
  }

  getResolutionScale(): number {
    return this.resolutionScale;
  }

  private effectivePixelRatio(): number {
    const device = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const bounded = Math.min(device, this.quality.maxPixelRatio, this.hostMaxPixelRatio);
    return Math.max(0.25, bounded * this.quality.resolutionScale * this.resolutionScale);
  }

  /** Reads the container size and resizes canvas and cameras. */
  resize(): void {
    const container = this.container;
    const renderer = this.renderer;
    if (!container || !renderer) {
      return;
    }
    const width = Math.max(1, Math.floor(container.clientWidth));
    const height = Math.max(1, Math.floor(container.clientHeight));
    renderer.setPixelRatio(this.effectivePixelRatio());
    renderer.setSize(width, height, false);
    this.cameraController.setViewport(width, height);
    this.invalidate();
  }

  addFrameHook(hook: FrameHook): () => void {
    this.hooks.add(hook);
    return () => {
      this.hooks.delete(hook);
    };
  }

  /** Called after every rendered frame (DOM overlays, statistics consumers). */
  addPostFrameHook(hook: () => void): () => void {
    this.postHooks.add(hook);
    return () => {
      this.postHooks.delete(hook);
    };
  }

  /** Requests a new frame. Cheap to call repeatedly. */
  invalidate(): void {
    if (this.suspended) {
      // Nothing is drawn while suspended; one frame is drawn when rendering resumes.
      return;
    }
    if (this.frameHandle === null && this.renderer && typeof requestAnimationFrame === 'function') {
      this.frameHandle = requestAnimationFrame(this.tick);
    }
  }

  /** Marks the shadow map as outdated (objects or lights moved) and requests a frame. */
  invalidateShadows(): void {
    this.shadowsDirty = true;
    this.invalidate();
  }

  /** Marks the shadow map as outdated for the frame that is currently being prepared. */
  flagShadows(): void {
    this.shadowsDirty = true;
  }

  /** Continuous mode renders every display frame. Intended for benchmarks only. */
  setContinuous(enabled: boolean): void {
    this.continuous = enabled;
    if (enabled) {
      this.invalidate();
    }
  }

  get isContinuous(): boolean {
    return this.continuous;
  }

  /**
   * Suspends drawing, for a viewport that is not visible. Whatever changes in the meantime is
   * shown by the frame that is drawn when rendering resumes. `renderFrame()` and `capture()`
   * still draw when they are called explicitly.
   */
  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) {
      return;
    }
    this.suspended = suspended;
    if (suspended) {
      if (this.frameHandle !== null) {
        cancelAnimationFrame(this.frameHandle);
        this.frameHandle = null;
      }
    } else {
      this.invalidate();
    }
  }

  get isSuspended(): boolean {
    return this.suspended;
  }

  private readonly tick = (timeMs: number): void => {
    this.frameHandle = null;
    const another = this.renderFrame(timeMs);
    if (another || this.continuous) {
      this.invalidate();
    }
  };

  /** Renders one frame immediately. Returns true when another frame was requested by a hook. */
  renderFrame(timeMs: number = currentTimeMs()): boolean {
    const renderer = this.renderer;
    if (!renderer || this.contextLost) {
      return false;
    }
    const startedAt = performance.now();
    let another = this.cameraController.update(timeMs);
    for (const hook of this.hooks) {
      if (hook(timeMs) === true) {
        another = true;
      }
    }
    if (this.shadowsDirty && this.quality.shadows) {
      renderer.shadowMap.needsUpdate = true;
      this.shadowsDirty = false;
    }
    renderer.render(this.scene, this.cameraController.camera);
    const cpuTime = performance.now() - startedAt;

    this.lastInfo = {
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      lines: renderer.info.render.lines,
    };
    this.frameStatistics.record(timeMs, cpuTime);

    for (const hook of this.postHooks) {
      hook();
    }
    return another;
  }

  /**
   * Statistics of the frames rendered during the last second before `nowMs` (by default: now).
   * An idle viewport reports 0 frames; see `RenderStats`.
   */
  getStats(nowMs: number = currentTimeMs()): RenderStats {
    const renderer = this.renderer;
    const recent = this.frameStatistics.summarize(nowMs);
    return {
      fps: recent.frames,
      frameTimeMs: recent.frameIntervalMs,
      cpuTimeMs: recent.cpuTimeMs,
      drawCalls: this.lastInfo.drawCalls,
      triangles: this.lastInfo.triangles,
      lines: this.lastInfo.lines,
      geometries: renderer?.info.memory.geometries ?? 0,
      textures: renderer?.info.memory.textures ?? 0,
      programs: renderer?.info.programs?.length ?? 0,
      frameCount: this.frameStatistics.totalFrames,
      pixelRatio: renderer?.getPixelRatio() ?? 1,
      width: this.canvas?.width ?? 0,
      height: this.canvas?.height ?? 0,
      quality: this.quality.level,
    };
  }

  /** Renders a frame and returns the canvas content as a data URL. */
  capture(type: 'image/png' | 'image/jpeg' = 'image/png', quality?: number): string | null {
    if (!this.renderer || !this.canvas) {
      return null;
    }
    this.renderFrame();
    return this.canvas.toDataURL(type, quality);
  }

  dispose(): void {
    this.unmount();
    this.hooks.clear();
    this.postHooks.clear();
    this.onRendererChanged = null;
    this.onRendererDisposing = null;
    this.onContextLost = null;
    this.onContextRestored = null;
  }
}
