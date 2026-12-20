import { Matrix4, Vector3 } from 'three';
import type { MemberGroup } from '../groupCommands';
import type { PlacementRequest, PlacementResult } from '../placementResolver';
import type { OperationHost, PointerInfo } from '../types';
import { GroupTransformOperation } from './GroupTransformOperation';

/** Builds the rigid motion "rotate by `angle` radians around the vertical axis through `pivot`". */
export function rotationAboutPivot(pivot: Vector3, angle: number, target: Matrix4 = new Matrix4()): Matrix4 {
  const toPivot = new Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z);
  const fromPivot = new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
  return target.makeRotationY(angle).premultiply(toPivot).multiply(fromPivot);
}

/**
 * Dragging with the rotate tool ("Döndür"): the group turns around the vertical axis through
 * the primary component. The angle snaps to the configured step; Shift gives 1 degree steps
 * and Alt turns snapping off.
 */
export class RotateOperation extends GroupTransformOperation {
  readonly kind = 'rotate' as const;
  private readonly pivot = new Vector3();
  private readonly startAngle: number;
  private angle = 0;

  constructor(host: OperationHost, group: MemberGroup, startPointer: PointerInfo, grabPoint: Vector3) {
    super(host, group, startPointer, 'rotateComponents');
    const primary = group.members.find((member) => member.id === group.primaryId) ?? group.members[0];
    if (primary) {
      this.pivot.setFromMatrixPosition(primary.startMatrix);
    }
    this.startAngle = Math.atan2(grabPoint.x - this.pivot.x, grabPoint.z - this.pivot.z);
  }

  protected computeRequest(pointer: PointerInfo): Omit<PlacementRequest, 'members' | 'primaryId'> | null {
    const ctx = this.host.ctx;
    if (!ctx.picker.pickHorizontalPlane(this.ray, this.pivot.y, this.hit)) {
      return null;
    }
    const dx = this.hit.x - this.pivot.x;
    const dz = this.hit.z - this.pivot.z;
    if (dx * dx + dz * dz < 1e-4) {
      return null;
    }
    let angle = Math.atan2(dx, dz) - this.startAngle;
    if (!pointer.altKey) {
      const stepDegrees = pointer.shiftKey ? 1 : Math.max(ctx.settings.rotationDragStep, 0.1);
      const step = (stepDegrees * Math.PI) / 180;
      angle = Math.round(angle / step) * step;
    }
    this.angle = angle;
    rotationAboutPivot(this.pivot, angle, this.desired);
    return {
      desired: this.desired,
      snapPins: ctx.settings.pinSnap && !pointer.altKey,
      alignToHost: true,
      gridStep: null,
      settle: true,
    };
  }

  protected describe(_result: PlacementResult): string | null {
    let degrees = (this.angle * 180) / Math.PI;
    degrees = ((((degrees + 180) % 360) + 360) % 360) - 180;
    return this.host.ctx.i18n.t('readout.angle', { angle: degrees.toFixed(0) });
  }
}
