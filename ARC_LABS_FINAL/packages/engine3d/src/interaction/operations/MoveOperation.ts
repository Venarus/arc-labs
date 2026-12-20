import { Vector3 } from 'three';
import type { MemberGroup } from '../groupCommands';
import type { PlacementRequest, PlacementResult } from '../placementResolver';
import type { OperationHost, PointerInfo } from '../types';
import { GroupTransformOperation } from './GroupTransformOperation';

const HEIGHT_TOLERANCE_MM = 0.01;

/**
 * Dragging components across the work surface ("Taşı").
 *
 * - The group follows the pointer on the horizontal plane through the grab point. When the
 *   group is lifted (onto a breadboard) or lowered (back to the bench) while it is dragged,
 *   the plane moves with it, so that the grabbed spot stays under the pointer.
 * - Pins snap into compatible free sockets; otherwise the grid applies and the group rests on
 *   the bench or on a support surface.
 * - Alt disables snapping. With `allowVertical`, Shift moves the group along the vertical axis.
 */
export class MoveOperation extends GroupTransformOperation {
  readonly kind = 'move' as const;
  private readonly grab: Vector3;
  private readonly origin = new Vector3();
  /** Height of the primary component's origin when the drag started. */
  private readonly startHeight: number;
  /** Vertical offset of the group in the latest preview, relative to where the drag started. */
  private lift = 0;

  constructor(
    host: OperationHost,
    group: MemberGroup,
    startPointer: PointerInfo,
    grabPoint: Vector3,
    private readonly allowVertical: boolean,
  ) {
    super(host, group, startPointer, 'moveComponents');
    this.grab = grabPoint.clone();
    const primary = group.members.find((member) => member.id === group.primaryId);
    this.startHeight = primary ? (primary.startMatrix.elements[13] as number) : 0;
  }

  protected computeRequest(pointer: PointerInfo): Omit<PlacementRequest, 'members' | 'primaryId'> | null {
    const ctx = this.host.ctx;
    if (this.allowVertical && pointer.shiftKey) {
      if (!ctx.picker.pickVerticalPlane(this.ray, this.grab, this.hit)) {
        return null;
      }
      let lift = this.hit.y - this.grab.y;
      this.desired.makeTranslation(0, lift, 0);
      const lowest = ctx.resolver.lowestPoint(this.group.members, this.desired);
      if (Number.isFinite(lowest) && lowest < 0) {
        lift -= lowest;
        this.desired.makeTranslation(0, lift, 0);
      }
      return { desired: this.desired, snapPins: false, alignToHost: false, gridStep: null, settle: false };
    }
    return this.planarRequest(pointer);
  }

  private planarRequest(pointer: PointerInfo): Omit<PlacementRequest, 'members' | 'primaryId'> | null {
    const ctx = this.host.ctx;
    const settings = ctx.settings;
    if (!ctx.picker.pickHorizontalPlane(this.ray, this.grab.y + this.lift, this.hit)) {
      return null;
    }
    this.desired.makeTranslation(this.hit.x - this.grab.x, 0, this.hit.z - this.grab.z);
    const free = pointer.altKey;
    return {
      desired: this.desired,
      snapPins: settings.pinSnap && !free,
      alignToHost: true,
      gridStep: settings.gridSnap && !free ? settings.gridSize : null,
      settle: true,
    };
  }

  protected override refineRequest(
    pointer: PointerInfo,
    result: PlacementResult,
  ): Omit<PlacementRequest, 'members' | 'primaryId'> | null {
    if (this.allowVertical && pointer.shiftKey) {
      return null;
    }
    const matrix = result.matrices.get(this.group.primaryId);
    if (!matrix) {
      return null;
    }
    const lift = (matrix.elements[13] as number) - this.startHeight;
    if (Math.abs(lift - this.lift) < HEIGHT_TOLERANCE_MM) {
      return null;
    }
    this.lift = lift;
    return this.planarRequest(pointer);
  }

  protected describe(result: PlacementResult): string | null {
    const matrix = result.matrices.get(this.group.primaryId);
    if (!matrix) {
      return null;
    }
    this.origin.setFromMatrixPosition(matrix);
    const format = (value: number): string => this.host.ctx.i18n.number(value);
    return this.host.ctx.i18n.t('readout.position', {
      x: format(this.origin.x),
      y: format(this.origin.y),
      z: format(this.origin.z),
    });
  }
}
