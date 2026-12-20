import { Matrix4, Ray, Vector3 } from 'three';
import type { CommandAction } from '../../integration/commands';
import type { Marker } from '../../rendering/MarkerLayer';
import { buildPlacementCommands } from '../groupCommands';
import type { MemberGroup } from '../groupCommands';
import type { PlacementRequest, PlacementResult } from '../placementResolver';
import { DRAG_THRESHOLD_PX } from '../types';
import type { Operation, OperationHost, OperationKind, PointerInfo } from '../types';

const UP = new Vector3(0, 1, 0);
/** Upper bound of corrective passes per pointer event (see `refineRequest`). */
const MAX_REFINEMENTS = 2;

/**
 * Base of the drag operations that move a rigid group of components.
 *
 * While dragging, the group is previewed through pose overrides: instance matrices, attached
 * wires and highlights all follow live, but the project is untouched. Releasing the pointer
 * emits one command batch; an invalid placement or a cancel simply drops the overrides.
 */
export abstract class GroupTransformOperation implements Operation {
  abstract readonly kind: OperationKind;
  readonly modal = false;
  finished = false;
  /** True once the pointer moved far enough to count as a drag. */
  started = false;
  protected result: PlacementResult | null = null;
  protected readonly ray = new Ray();
  protected readonly hit = new Vector3();
  protected readonly desired = new Matrix4();
  private readonly position = new Vector3();

  constructor(
    protected readonly host: OperationHost,
    protected readonly group: MemberGroup,
    protected readonly startPointer: PointerInfo,
    protected readonly action: CommandAction,
  ) {}

  /** Computes the requested rigid motion for the pointer, or null when it cannot be determined. */
  protected abstract computeRequest(pointer: PointerInfo): Omit<PlacementRequest, 'members' | 'primaryId'> | null;

  /** Text shown next to the group while dragging. */
  protected abstract describe(result: PlacementResult): string | null;

  /**
   * Lets an operation correct its request after seeing where the group actually ended up
   * (for example when it was lifted onto a breadboard). Return null to accept the result.
   */
  protected refineRequest(
    _pointer: PointerInfo,
    _result: PlacementResult,
  ): Omit<PlacementRequest, 'members' | 'primaryId'> | null {
    return null;
  }

  pointerMove(pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    if (!this.started) {
      const distance = Math.hypot(pointer.x - this.startPointer.x, pointer.y - this.startPointer.y);
      if (distance < DRAG_THRESHOLD_PX) {
        return;
      }
      this.started = true;
      this.host.ctx.setCursor('grabbing');
    }
    const ctx = this.host.ctx;
    ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    const request = this.computeRequest(pointer);
    if (!request) {
      return;
    }
    let result = ctx.resolver.resolve({ ...request, members: this.group.members, primaryId: this.group.primaryId });
    for (let pass = 0; pass < MAX_REFINEMENTS; pass += 1) {
      const refined = this.refineRequest(pointer, result);
      if (!refined) {
        break;
      }
      result = ctx.resolver.resolve({ ...refined, members: this.group.members, primaryId: this.group.primaryId });
    }
    this.result = result;
    this.applyPreview(result);
  }

  protected applyPreview(result: PlacementResult): void {
    const ctx = this.host.ctx;
    for (const member of this.group.members) {
      const matrix = result.matrices.get(member.id);
      if (matrix) {
        ctx.poses.setOverride(member.id, matrix);
      }
    }
    this.host.setInvalidComponents(result.valid ? null : this.group.memberIds);
    const markers: Marker[] = [];
    for (const contact of result.contacts) {
      const position = ctx.poses.pinWorldPosition(contact.target);
      if (position) {
        markers.push({ position, normal: UP, tone: 'ok', shape: 'ring', radiusPx: 7, minRadius: 1.25 });
      }
    }
    this.host.setMarkers('snap', markers);

    const text = this.describe(result);
    const primaryMatrix = result.matrices.get(this.group.primaryId);
    if (text && primaryMatrix) {
      this.position.setFromMatrixPosition(primaryMatrix);
      ctx.setHoverLabel({ text, position: this.position.clone(), tone: result.valid ? 'neutral' : 'error', });
    }
    ctx.requestRender();
  }

  protected clearPreview(): void {
    const ctx = this.host.ctx;
    for (const member of this.group.members) {
      ctx.poses.clearOverride(member.id);
    }
    this.host.setInvalidComponents(null);
    this.host.setMarkers('snap', []);
    ctx.setHoverLabel(null);
    ctx.setCursor('');
    ctx.requestRender();
  }

  pointerUp(_pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    if (!this.started) {
      return;
    }
    const result = this.result;
    this.clearPreview();
    if (!result) {
      return;
    }
    const ctx = this.host.ctx;
    if (!result.valid) {
      if (result.problem) {
        ctx.notify('warning', `error.${result.problem.code}`, this.problemParams(result), result.problem.code);
      }
      return;
    }
    const commands = buildPlacementCommands(ctx, this.group, result);
    if (commands.length > 0) {
      ctx.emitBatch(this.action, commands);
    }
  }

  /** Message parameters with component names instead of raw IDs. */
  protected problemParams(result: PlacementResult): Record<string, string | number> {
    const params: Record<string, string | number> = { ...(result.problem?.params ?? {}) };
    const index = this.host.ctx.getIndex();
    for (const key of ['componentId', 'otherId']) {
      const id = params[key];
      if (typeof id === 'string') {
        params[key] = index.components.get(id)?.name ?? id;
      }
    }
    return params;
  }

  cancel(): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.clearPreview();
  }
}
