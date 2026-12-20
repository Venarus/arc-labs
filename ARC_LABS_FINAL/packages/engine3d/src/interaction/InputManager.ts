import type { CameraController } from '../camera/CameraController';
import type { KeyInfo, PointerInfo } from './types';

/**
 * DOM input of the viewport.
 *
 * Mouse mapping
 *   primary button            tool action (select, drag, place, connect)
 *   secondary button drag     orbit (with Shift: pan)
 *   middle button drag        pan (with Shift: orbit)
 *   wheel                     zoom towards the pointer
 *   secondary click           cancel the operation in progress
 *
 * Everything else is forwarded as DOM-independent pointer / key descriptions.
 */

export interface InputHandlers {
  pointerDown(pointer: PointerInfo): void;
  pointerMove(pointer: PointerInfo): void;
  pointerUp(pointer: PointerInfo): void;
  pointerCancel(): void;
  pointerLeave(): void;
  doubleClick(pointer: PointerInfo): void;
  contextClick(pointer: PointerInfo): boolean;
  /** Returns true when the key was consumed. */
  keyDown(key: KeyInfo): boolean;
  hasExternalDrag(): boolean;
  externalDragMove(pointer: PointerInfo): void;
  externalDrop(pointer: PointerInfo): void;
  externalDragLeave(): void;
}

interface Navigation {
  mode: 'orbit' | 'pan';
  pointerId: number;
  button: number;
  lastX: number;
  lastY: number;
  travelled: number;
}

const CLICK_TRAVEL_PX = 4;
const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 120;

export class InputManager {
  private navigation: Navigation | null = null;
  private primaryPointerId: number | null = null;
  private primaryNavigation: 'orbit' | 'pan' | null = null;
  private attached = false;

  constructor(
    private readonly element: HTMLElement,
    private readonly camera: CameraController,
    private readonly handlers: InputHandlers,
  ) {}

  attach(): void {
    if (this.attached) {
      return;
    }
    this.attached = true;
    const element = this.element;
    if (element.tabIndex < 0) {
      element.tabIndex = 0;
    }
    element.style.outline = 'none';
    element.style.touchAction = 'none';
    element.addEventListener('pointerdown', this.onPointerDown);
    element.addEventListener('pointermove', this.onPointerMove);
    element.addEventListener('pointerup', this.onPointerUp);
    element.addEventListener('pointercancel', this.onPointerCancel);
    element.addEventListener('pointerleave', this.onPointerLeave);
    element.addEventListener('wheel', this.onWheel, { passive: false });
    element.addEventListener('contextmenu', this.onContextMenu);
    element.addEventListener('dblclick', this.onDoubleClick);
    element.addEventListener('keydown', this.onKeyDown);
    element.addEventListener('dragover', this.onDragOver);
    element.addEventListener('drop', this.onDrop);
    element.addEventListener('dragleave', this.onDragLeave);
  }

  dispose(): void {
    if (!this.attached) {
      return;
    }
    this.attached = false;
    const element = this.element;
    element.removeEventListener('pointerdown', this.onPointerDown);
    element.removeEventListener('pointermove', this.onPointerMove);
    element.removeEventListener('pointerup', this.onPointerUp);
    element.removeEventListener('pointercancel', this.onPointerCancel);
    element.removeEventListener('pointerleave', this.onPointerLeave);
    element.removeEventListener('wheel', this.onWheel);
    element.removeEventListener('contextmenu', this.onContextMenu);
    element.removeEventListener('dblclick', this.onDoubleClick);
    element.removeEventListener('keydown', this.onKeyDown);
    element.removeEventListener('dragover', this.onDragOver);
    element.removeEventListener('drop', this.onDrop);
    element.removeEventListener('dragleave', this.onDragLeave);
    this.navigation = null;
    this.primaryPointerId = null;
  }

  /** Converts client coordinates to viewport-relative pointer information. */
  pointerInfo(event: { clientX: number; clientY: number; button?: number; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey?: boolean }): PointerInfo {
    const rect = this.element.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    return {
      x,
      y,
      ndcX: (x / width) * 2 - 1,
      ndcY: -(y / height) * 2 + 1,
      button: event.button ?? 0,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey || event.metaKey === true,
      altKey: event.altKey,
    };
  }

  /**
   * Lets the primary mouse button move the camera ("pan" and "orbit" tools). With `null` the
   * primary button edits again. The right and middle buttons navigate in every mode.
   */
  setPrimaryNavigation(mode: 'orbit' | 'pan' | null): void {
    this.primaryNavigation = mode;
  }

  private capture(pointerId: number): void {
    try {
      this.element.setPointerCapture(pointerId);
    } catch {
      // Synthetic events may not have an active pointer; capture is an optimisation only.
    }
  }

  private release(pointerId: number): void {
    try {
      if (this.element.hasPointerCapture(pointerId)) {
        this.element.releasePointerCapture(pointerId);
      }
    } catch {
      // See capture().
    }
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.element.focus({ preventScroll: true });
    if (event.button === 2 || event.button === 1) {
      if (this.navigation) {
        return;
      }
      const orbit = event.button === 2 ? !event.shiftKey : event.shiftKey;
      this.navigation = {
        mode: orbit ? 'orbit' : 'pan',
        pointerId: event.pointerId,
        button: event.button,
        lastX: event.clientX,
        lastY: event.clientY,
        travelled: 0,
      };
      this.capture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button === 0 && this.primaryNavigation) {
      if (this.navigation) {
        return;
      }
      this.navigation = {
        mode: this.primaryNavigation,
        pointerId: event.pointerId,
        button: 0,
        lastX: event.clientX,
        lastY: event.clientY,
        travelled: 0,
      };
      this.capture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button === 0) {
      this.primaryPointerId = event.pointerId;
      this.capture(event.pointerId);
      this.handlers.pointerDown(this.pointerInfo(event));
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const navigation = this.navigation;
    if (navigation && event.pointerId === navigation.pointerId) {
      const dx = event.clientX - navigation.lastX;
      const dy = event.clientY - navigation.lastY;
      navigation.lastX = event.clientX;
      navigation.lastY = event.clientY;
      navigation.travelled += Math.abs(dx) + Math.abs(dy);
      if (navigation.mode === 'orbit') {
        this.camera.orbitByPixels(dx, dy);
      } else {
        this.camera.panByPixels(dx, dy);
      }
      return;
    }
    this.handlers.pointerMove(this.pointerInfo(event));
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const navigation = this.navigation;
    if (navigation && event.pointerId === navigation.pointerId && event.button === navigation.button) {
      this.navigation = null;
      this.release(event.pointerId);
      if (navigation.button === 2 && navigation.travelled < CLICK_TRAVEL_PX) {
        this.handlers.contextClick(this.pointerInfo(event));
      }
      return;
    }
    if (event.button === 0 && event.pointerId === this.primaryPointerId) {
      this.primaryPointerId = null;
      this.release(event.pointerId);
      this.handlers.pointerUp(this.pointerInfo(event));
    }
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (this.navigation?.pointerId === event.pointerId) {
      this.navigation = null;
    }
    if (this.primaryPointerId === event.pointerId) {
      this.primaryPointerId = null;
      this.handlers.pointerCancel();
    }
  };

  private readonly onPointerLeave = (): void => {
    if (this.primaryPointerId === null && !this.navigation) {
      this.handlers.pointerLeave();
    }
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    let delta = event.deltaY;
    if (event.deltaMode === 1) {
      delta *= LINE_HEIGHT_PX;
    } else if (event.deltaMode === 2) {
      delta *= PAGE_HEIGHT_PX;
    }
    // Pinch gestures on touchpads arrive as ctrl + wheel with small deltas.
    if (event.ctrlKey) {
      delta *= 4;
    }
    const info = this.pointerInfo(event);
    this.camera.zoomByWheel(delta, { x: info.ndcX, y: info.ndcY });
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (event.button === 0) {
      this.handlers.doubleClick(this.pointerInfo(event));
    }
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target && target !== this.element) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
        return;
      }
    }
    const consumed = this.handlers.keyDown({
      key: event.key,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey || event.metaKey,
      altKey: event.altKey,
      repeat: event.repeat,
    });
    if (consumed) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private readonly onDragOver = (event: DragEvent): void => {
    if (!this.handlers.hasExternalDrag()) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
    this.handlers.externalDragMove(this.pointerInfo(event));
  };

  private readonly onDrop = (event: DragEvent): void => {
    if (!this.handlers.hasExternalDrag()) {
      return;
    }
    event.preventDefault();
    this.handlers.externalDrop(this.pointerInfo(event));
  };

  private readonly onDragLeave = (event: DragEvent): void => {
    if (!this.handlers.hasExternalDrag()) {
      return;
    }
    const related = event.relatedTarget as Node | null;
    if (!related || !this.element.contains(related)) {
      this.handlers.externalDragLeave();
    }
  };
}
