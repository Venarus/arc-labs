import { Ray, Vector3 } from 'three';
import type { PropPick } from '../../rendering/PropsLayer';
import { DRAG_THRESHOLD_PX } from '../types';
import type { Operation, OperationHost, PointerInfo } from '../types';

/** What the host does with a thing of the surroundings that the user takes hold of. */
export interface PropHandlers {
  /** The thing is dragged; `done` with the last position. Nothing is stored by the engine. */
  move(id: string, position: { x: number; y: number; z: number }, done: boolean): void;
  select(id: string | null): void;
}

const MAX_HEIGHT = 300;

/** Dragging a lamp, a hand or an obstacle over the bench; with Shift it is lifted and lowered. */
export class PropOperation implements Operation {
  readonly kind = 'prop' as const;
  readonly modal = false;
  finished = false;
  started = false;
  private readonly ray = new Ray();
  private readonly hit = new Vector3();
  private readonly offset = new Vector3();
  private readonly start: { x: number; y: number; z: number };
  private position: { x: number; y: number; z: number };
  private lifting = false;

  constructor(
    private readonly host: OperationHost,
    private readonly pick: PropPick,
    private readonly startPointer: PointerInfo,
    private readonly handlers: PropHandlers,
  ) {
    const prop = host.ctx.scene.props.get(pick.id);
    this.start = prop ? { ...prop.position } : { x: 0, y: 0, z: 0 };
    this.position = { ...this.start };
    this.offset.set(this.start.x - pick.point.x, this.start.y - pick.point.y, this.start.z - pick.point.z);
    handlers.select(pick.id);
  }

  pointerMove(pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    const { ctx } = this.host;
    if (!this.started) {
      if (Math.hypot(pointer.x - this.startPointer.x, pointer.y - this.startPointer.y) < DRAG_THRESHOLD_PX) {
        return;
      }
      this.started = true;
      ctx.setCursor('grabbing');
    }
    ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    const grabbed = new Vector3(this.position.x - this.offset.x, this.position.y - this.offset.y, this.position.z - this.offset.z);
    if (pointer.shiftKey !== this.lifting) {
      // Changing between sliding and lifting starts from where the thing is now.
      this.lifting = pointer.shiftKey;
      const through = this.lifting ? ctx.picker.pickVerticalPlane(this.ray, grabbed, this.hit) : ctx.picker.pickHorizontalPlane(this.ray, grabbed.y, this.hit);
      if (through) {
        this.offset.set(this.position.x - this.hit.x, this.position.y - this.hit.y, this.position.z - this.hit.z);
      }
      return;
    }
    if (this.lifting) {
      if (ctx.picker.pickVerticalPlane(this.ray, grabbed, this.hit)) {
        this.position = { ...this.position, y: Math.round(Math.min(MAX_HEIGHT, Math.max(0, this.hit.y + this.offset.y))) };
      }
    } else if (ctx.picker.pickHorizontalPlane(this.ray, grabbed.y, this.hit)) {
      this.position = { ...this.position, x: Math.round(this.hit.x + this.offset.x), z: Math.round(this.hit.z + this.offset.z) };
    }
    this.handlers.move(this.pick.id, this.position, false);
  }

  pointerUp(_pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.host.ctx.setCursor('');
    if (this.started) {
      this.handlers.move(this.pick.id, this.position, true);
    }
  }

  cancel(): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.host.ctx.setCursor('');
    if (this.started) {
      this.handlers.move(this.pick.id, this.start, true);
    }
  }
}
