import { useEffect, useImperativeHandle, useRef, forwardRef, type CSSProperties } from 'react';
import type { Canvas2D } from '../shared/theme';
import type { StageController, StageDocumentView, StageHost, StageLayer, StagePointerEvent } from './stage';

/** Fraction of the viewport that the pan cache keeps around the viewport on every side. */
const PAN_CACHE_MARGIN = 0.5;
/** Documents that redraw faster than this (main-thread milliseconds) are simply redrawn while panning. */
const PAN_CACHE_MIN_RENDER_MS = 4;
/** Upper bound of the pan cache in device pixels (4 bytes each), which bounds its memory use. */
const PAN_CACHE_MAX_PIXELS = 12_000_000;

/** How the document layer was produced, for tests and benchmarks. */
export interface StageRenderStats {
  /** Full redraws straight into the visible canvas. */
  directRenders: number;
  /** Full redraws into the pan cache (viewport plus margin). */
  cacheBuilds: number;
  /** Frames that only moved the cached image. */
  cacheBlits: number;
}

export interface CanvasStageHandle {
  /** Redraw request from outside (for example after new props arrived). */
  invalidate(layer?: StageLayer): void;
  focus(): void;
  /** Document canvas, for screenshots and tests. */
  getCanvas(): HTMLCanvasElement | null;
  /** Milliseconds spent in the most recent full document redraw. */
  lastDocumentRenderMs(): number;
  renderStats(): StageRenderStats;
}

/** Overlay canvas with the automation hook used by the end-to-end tests. */
export interface StageElement extends HTMLCanvasElement {
  notredaStage?: { controller: StageController; lastDocumentRenderMs(): number; renderStats(): StageRenderStats };
}

/** Rendered document layer that is larger than the viewport, so that panning only moves it. */
interface PanCache {
  canvas: HTMLCanvasElement;
  valid: boolean;
  scale: number;
  flipped: boolean;
  offsetX: number;
  offsetY: number;
  marginX: number;
  marginY: number;
  width: number;
  height: number;
  ratio: number;
}

export interface CanvasStageProps {
  /** Called once to create the controller; the host lets it request redraws. */
  createController: (host: StageHost) => StageController;
  ariaLabel: string;
  className?: string;
  style?: CSSProperties;
  /** Reported when a 2D context cannot be created. */
  onUnavailable?: () => void;
}

/**
 * Two stacked canvases (document + overlay) driven by a StageController.
 * The document layer is redrawn only when its content or the view changes;
 * pointer movement normally touches the cheap overlay layer only (selective
 * redraw). While a heavy document is panned, the stage keeps a rendered frame
 * that is larger than the viewport and only moves it (pan cache), so the cost
 * of a pan frame does not grow with the size of the document.
 */
export const CanvasStage = forwardRef<CanvasStageHandle, CanvasStageProps>(function CanvasStage(props, ref) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const documentRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<StageController | null>(null);
  const stateRef = useRef({
    width: 0,
    height: 0,
    dirtyDocument: true,
    dirtyView: false,
    dirtyOverlay: true,
    frame: 0,
    lastMs: 0,
    /** Duration of the last redraw straight into the visible canvas; decides whether the pan cache pays off. */
    lastDirectMs: 0,
    lastScale: Number.NaN,
    disposed: false,
    cache: null as PanCache | null,
    stats: { directRenders: 0, cacheBuilds: 0, cacheBlits: 0 } as StageRenderStats,
  });
  const createRef = useRef(props.createController);
  const unavailableRef = useRef(props.onUnavailable);
  unavailableRef.current = props.onUnavailable;

  /** Moves the cached frame into place when it still covers the viewport at this zoom level. */
  const blitFromCache = (ctx: CanvasRenderingContext2D, view: StageDocumentView, ratio: number): boolean => {
    const state = stateRef.current;
    const cache = state.cache;
    if (
      !cache ||
      !cache.valid ||
      cache.scale !== view.scale ||
      cache.flipped !== Boolean(view.flipped) ||
      cache.width !== state.width ||
      cache.height !== state.height ||
      cache.ratio !== ratio
    ) {
      return false;
    }
    const dx = view.offsetX - cache.offsetX;
    const dy = view.offsetY - cache.offsetY;
    if (Math.abs(dx) > cache.marginX || Math.abs(dy) > cache.marginY) {
      return false;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(cache.canvas, Math.round((dx - cache.marginX) * ratio), Math.round((dy - cache.marginY) * ratio));
    state.stats.cacheBlits += 1;
    return true;
  };

  /** Renders the viewport plus a margin into the cache canvas. */
  const buildCache = (controller: StageController, view: StageDocumentView, ratio: number): boolean => {
    const state = stateRef.current;
    const viewportPixels = state.width * state.height * ratio * ratio;
    const fraction = Math.min(PAN_CACHE_MARGIN, (Math.sqrt(PAN_CACHE_MAX_PIXELS / viewportPixels) - 1) / 2);
    if (!(fraction >= 0.1)) {
      return false;
    }
    const marginX = Math.round(state.width * fraction);
    const marginY = Math.round(state.height * fraction);
    let cache = state.cache;
    if (!cache) {
      cache = { canvas: document.createElement('canvas'), valid: false, scale: 0, flipped: false, offsetX: 0, offsetY: 0, marginX: 0, marginY: 0, width: 0, height: 0, ratio: 0 };
      state.cache = cache;
    }
    const pixelWidth = Math.round((state.width + 2 * marginX) * ratio);
    const pixelHeight = Math.round((state.height + 2 * marginY) * ratio);
    if (cache.canvas.width !== pixelWidth || cache.canvas.height !== pixelHeight) {
      cache.canvas.width = pixelWidth;
      cache.canvas.height = pixelHeight;
    }
    const context = cache.canvas.getContext('2d');
    if (!context) {
      cache.valid = false;
      return false;
    }
    const started = performance.now();
    controller.renderDocument(context as unknown as Canvas2D, state.width + 2 * marginX, state.height + 2 * marginY, ratio, { x: marginX, y: marginY });
    state.lastMs = performance.now() - started;
    cache.valid = true;
    cache.scale = view.scale;
    cache.flipped = Boolean(view.flipped);
    cache.offsetX = view.offsetX;
    cache.offsetY = view.offsetY;
    cache.marginX = marginX;
    cache.marginY = marginY;
    cache.width = state.width;
    cache.height = state.height;
    cache.ratio = ratio;
    state.stats.cacheBuilds += 1;
    return true;
  };

  const schedule = (): void => {
    const state = stateRef.current;
    if (state.frame !== 0 || state.disposed) {
      return;
    }
    const run = (): void => {
      state.frame = 0;
      const controller = controllerRef.current;
      const documentCanvas = documentRef.current;
      const overlayCanvas = overlayRef.current;
      if (!controller || !documentCanvas || !overlayCanvas || state.width === 0 || state.height === 0) {
        return;
      }
      const ratio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      if (state.dirtyDocument || state.dirtyView) {
        const contentChanged = state.dirtyDocument;
        state.dirtyDocument = false;
        state.dirtyView = false;
        const ctx = documentCanvas.getContext('2d');
        if (ctx) {
          if (contentChanged && state.cache) {
            state.cache.valid = false;
          }
          const view = controller.documentView ? controller.documentView() : null;
          let drawn = false;
          if (view && !contentChanged) {
            // Pan: reuse the cached frame. A heavy document gets a cache on the first pan frame at a
            // zoom level; while the zoom level itself changes, every frame is drawn directly.
            drawn = blitFromCache(ctx, view, ratio);
            if (!drawn && state.lastDirectMs >= PAN_CACHE_MIN_RENDER_MS && view.scale === state.lastScale) {
              drawn = buildCache(controller, view, ratio) && blitFromCache(ctx, view, ratio);
            }
          }
          if (!drawn) {
            const started = performance.now();
            controller.renderDocument(ctx as unknown as Canvas2D, state.width, state.height, ratio);
            state.lastMs = performance.now() - started;
            state.lastDirectMs = state.lastMs;
            state.stats.directRenders += 1;
          }
          state.lastScale = view ? view.scale : Number.NaN;
        } else {
          unavailableRef.current?.();
        }
      }
      if (state.dirtyOverlay) {
        state.dirtyOverlay = false;
        const ctx = overlayCanvas.getContext('2d');
        if (ctx) {
          controller.renderOverlay(ctx as unknown as Canvas2D, state.width, state.height, ratio);
        }
      }
      overlayCanvas.style.cursor = controller.cursor();
    };
    state.frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : (setTimeout(run, 0) as unknown as number);
  };

  const invalidate = (layer: StageLayer = 'document'): void => {
    const state = stateRef.current;
    if (layer === 'document') {
      state.dirtyDocument = true;
    } else if (layer === 'view') {
      state.dirtyView = true;
    }
    state.dirtyOverlay = true;
    schedule();
  };

  useImperativeHandle(ref, () => ({
    invalidate,
    focus: () => overlayRef.current?.focus(),
    getCanvas: () => documentRef.current,
    lastDocumentRenderMs: () => stateRef.current.lastMs,
    renderStats: () => ({ ...stateRef.current.stats }),
  }));

  useEffect(() => {
    const state = stateRef.current;
    state.disposed = false;
    const controller = createRef.current({ requestRender: invalidate });
    controllerRef.current = controller;
    const container = containerRef.current;
    const overlay = overlayRef.current;
    if (!container || !overlay) {
      return undefined;
    }
    // Automation hook: lets end-to-end tests read the view transform of this stage.
    (overlay as StageElement).notredaStage = {
      controller,
      lastDocumentRenderMs: () => stateRef.current.lastMs,
      renderStats: () => ({ ...stateRef.current.stats }),
    };
    const resize = (): void => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      const ratio = window.devicePixelRatio || 1;
      for (const canvas of [documentRef.current, overlayRef.current]) {
        if (canvas) {
          canvas.width = Math.round(width * ratio);
          canvas.height = Math.round(height * ratio);
          canvas.style.width = `${width}px`;
          canvas.style.height = `${height}px`;
        }
      }
      state.width = width;
      state.height = height;
      controller.setViewport(width, height);
      invalidate('document');
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(container);
    const toEvent = (event: PointerEvent | MouseEvent): StagePointerEvent => {
      const rect = overlay.getBoundingClientRect();
      return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        button: event.button,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey || event.metaKey,
        altKey: event.altKey,
      };
    };
    const onPointerDown = (event: PointerEvent): void => {
      overlay.focus();
      try {
        overlay.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic events used by automated tests have no active pointer.
      }
      controller.pointerDown(toEvent(event));
      event.preventDefault();
    };
    const onPointerMove = (event: PointerEvent): void => {
      controller.pointerMove(toEvent(event));
    };
    const onPointerUp = (event: PointerEvent): void => {
      try {
        overlay.releasePointerCapture(event.pointerId);
      } catch {
        // see above
      }
      controller.pointerUp(toEvent(event));
    };
    const onDoubleClick = (event: MouseEvent): void => {
      controller.doubleClick(toEvent(event));
    };
    const onWheel = (event: WheelEvent): void => {
      const rect = overlay.getBoundingClientRect();
      controller.wheel({ x: event.clientX - rect.left, y: event.clientY - rect.top, deltaY: event.deltaY, ctrlKey: event.ctrlKey });
      event.preventDefault();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      const handled = controller.keyDown({ key: event.key, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey || event.metaKey, altKey: event.altKey });
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      controller.keyUp({ key: event.key, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey || event.metaKey, altKey: event.altKey });
    };
    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };
    overlay.addEventListener('pointerdown', onPointerDown);
    overlay.addEventListener('pointermove', onPointerMove);
    overlay.addEventListener('pointerup', onPointerUp);
    overlay.addEventListener('dblclick', onDoubleClick);
    overlay.addEventListener('wheel', onWheel, { passive: false });
    overlay.addEventListener('keydown', onKeyDown);
    overlay.addEventListener('keyup', onKeyUp);
    overlay.addEventListener('contextmenu', onContextMenu);
    return () => {
      state.disposed = true;
      observer?.disconnect();
      overlay.removeEventListener('pointerdown', onPointerDown);
      overlay.removeEventListener('pointermove', onPointerMove);
      overlay.removeEventListener('pointerup', onPointerUp);
      overlay.removeEventListener('dblclick', onDoubleClick);
      overlay.removeEventListener('wheel', onWheel);
      overlay.removeEventListener('keydown', onKeyDown);
      overlay.removeEventListener('keyup', onKeyUp);
      overlay.removeEventListener('contextmenu', onContextMenu);
      if (state.frame !== 0) {
        if (typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(state.frame);
        }
        clearTimeout(state.frame);
        state.frame = 0;
      }
      if (state.cache) {
        // Release the backing store of the pan cache right away.
        state.cache.canvas.width = 0;
        state.cache.canvas.height = 0;
        state.cache = null;
      }
      controllerRef.current = null;
      delete (overlay as StageElement).notredaStage;
    };
    // The controller is created once per mount; props reach it through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={containerRef} className={`nl-stage ${props.className ?? ''}`} style={props.style}>
      <canvas ref={documentRef} className="nl-stage__canvas" aria-hidden="true" />
      <canvas ref={overlayRef} className="nl-stage__canvas nl-stage__overlay" tabIndex={0} role="application" aria-label={props.ariaLabel} />
    </div>
  );
});
