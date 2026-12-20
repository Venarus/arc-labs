import { Vector3 } from 'three';
import { DRAG_THRESHOLD_PX } from '../types';
import type { Operation, OperationHost, PointerInfo, SelectionState } from '../types';

/** Rectangle selection of components and wires in the select tool. */
export class MarqueeOperation implements Operation {
  readonly kind = 'marquee' as const;
  readonly modal = false;
  finished = false;
  started = false;
  private readonly point = new Vector3();
  private readonly projected = { x: 0, y: 0, visible: false };

  constructor(
    private readonly host: OperationHost,
    private readonly startPointer: PointerInfo,
    private readonly additive: boolean,
  ) {}

  pointerMove(pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    if (!this.started) {
      if (Math.hypot(pointer.x - this.startPointer.x, pointer.y - this.startPointer.y) < DRAG_THRESHOLD_PX) {
        return;
      }
      this.started = true;
    }
    this.host.ctx.setMarquee({
      left: this.startPointer.x,
      top: this.startPointer.y,
      right: pointer.x,
      bottom: pointer.y,
    });
  }

  pointerUp(pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    const ctx = this.host.ctx;
    ctx.setMarquee(null);
    if (!this.started) {
      // A plain click on empty space clears the selection.
      if (!this.additive) {
        this.host.setSelection({ components: [], wires: [] });
      }
      return;
    }
    const left = Math.min(this.startPointer.x, pointer.x);
    const right = Math.max(this.startPointer.x, pointer.x);
    const top = Math.min(this.startPointer.y, pointer.y);
    const bottom = Math.max(this.startPointer.y, pointer.y);

    const components = new Set(ctx.picker.componentsInRect(left, top, right, bottom));
    const wires = new Set<string>();
    for (const wire of ctx.getProject().wires) {
      const polyline = ctx.scene.wires.getPolyline(wire.id);
      if (!polyline) {
        continue;
      }
      for (let index = 0; index < polyline.count; index += 1) {
        this.point.fromArray(polyline.points, index * 3);
        const screen = ctx.camera.projectToViewport(this.point, this.projected);
        if (screen.visible && screen.x >= left && screen.x <= right && screen.y >= top && screen.y <= bottom) {
          wires.add(wire.id);
          break;
        }
      }
    }
    const selection: SelectionState = { components: Array.from(components), wires: Array.from(wires) };
    if (this.additive) {
      const previous = this.host.getSelection();
      selection.components = Array.from(new Set([...previous.components, ...selection.components]));
      selection.wires = Array.from(new Set([...previous.wires, ...selection.wires]));
    }
    this.host.setSelection(selection);
  }

  cancel(): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.host.ctx.setMarquee(null);
  }
}
