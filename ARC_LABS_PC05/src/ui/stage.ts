/**
 * Framework-neutral contract between the canvas host (React `CanvasStage`)
 * and an editor controller. Controllers contain all interaction logic and can
 * be driven directly in tests without a DOM.
 */
import type { Canvas2D } from '../shared/theme';

export interface StagePointerEvent {
  /** CSS pixels relative to the canvas. */
  x: number;
  y: number;
  /** 0 = primary, 1 = middle, 2 = secondary. */
  button: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

export interface StageWheelEvent {
  x: number;
  y: number;
  deltaY: number;
  ctrlKey: boolean;
}

export interface StageKeyEvent {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

export interface StageViewShift {
  x: number;
  y: number;
}

/** Screen-space description of the document view: screen = document * scale (+ mirror) + offset. */
export interface StageDocumentView {
  scale: number;
  offsetX: number;
  offsetY: number;
  flipped?: boolean;
}

export interface StageController {
  setViewport(width: number, height: number): void;
  pointerDown(event: StagePointerEvent): void;
  pointerMove(event: StagePointerEvent): void;
  pointerUp(event: StagePointerEvent): void;
  doubleClick(event: StagePointerEvent): void;
  wheel(event: StageWheelEvent): void;
  /** Returns true when the key was handled (the host then prevents the default action). */
  keyDown(event: StageKeyEvent): boolean;
  keyUp(event: StageKeyEvent): void;
  /**
   * Draws the document layer into a target of `width` x `height` CSS pixels.
   * `shift` moves the view inside the target (CSS pixels); the host uses it to
   * render a margin around the viewport, so that panning can reuse the frame.
   */
  renderDocument(ctx: Canvas2D, width: number, height: number, pixelRatio: number, shift?: StageViewShift): void;
  /**
   * Current view of the document layer. A host may keep the rendered frame and
   * move it while only the offsets change (see CanvasStage). Optional.
   */
  documentView?(): StageDocumentView;
  renderOverlay(ctx: Canvas2D, width: number, height: number, pixelRatio: number): void;
  /** CSS cursor for the current tool. */
  cursor(): string;
}

/**
 * document – the content of the document layer changed.
 * view     – only pan / zoom changed (the host may reuse its rendered frame).
 * overlay  – only the interaction overlay changed.
 */
export type StageLayer = 'document' | 'view' | 'overlay';

/** What a controller may ask of its host. */
export interface StageHost {
  /** Schedule a redraw. Every request also redraws the (cheap) overlay. */
  requestRender(layer: StageLayer): void;
}
