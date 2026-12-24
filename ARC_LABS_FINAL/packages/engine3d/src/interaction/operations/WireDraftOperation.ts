import { Ray, Vector3 } from 'three';
import { checkWireConnection } from '../../connectivity/connectionValidation';
import { MAX_ROUTE_POINTS } from '../../integration/projectReducer';
import type { Marker } from '../../rendering/MarkerLayer';
import type { PinReference, Vec3, Wire } from '../../shared/contract';
import type { ValidationIssue } from '../../shared/errors';
import { roundLength } from '../../shared/math';
import { AUTOMATIC_WIRE_COLOR, automaticWireColor } from '../../wires/wireAutoColor';
import type { PinHit } from '../Picker';
import type { KeyInfo, Operation, OperationHost, PointerInfo } from '../types';

export const PIN_PICK_TOLERANCE_PX = 11;
export const PIN_PICK_MIN_TOLERANCE_MM = 1.1;

/**
 * Interactive construction of a wire ("Kablo Bağla").
 *
 * The operation starts on a connection point that was already validated. While the pointer
 * moves, a preview wire follows it. Clicking empty space adds a routing point, clicking a
 * compatible connection point completes the wire. Nothing electrical changes until that
 * final click emits a `wire.add` command; cancelling leaves the project untouched.
 */
export class WireDraftOperation implements Operation {
  readonly kind = 'wire-draft' as const;
  readonly modal = true;
  finished = false;
  private readonly routePoints: Vec3[] = [];
  private readonly ray = new Ray();
  private readonly cursor = new Vector3();
  private hover: PinHit | null = null;
  private hoverProblem: ValidationIssue | null = null;
  private lastPointer: PointerInfo | null = null;

  constructor(
    private readonly host: OperationHost,
    readonly start: PinReference,
    private color: string,
  ) {
    const position = host.ctx.poses.wireAnchorWorldPosition(start);
    if (position) {
      this.cursor.copy(position);
      this.cursor.y = host.ctx.settings.routingHeight;
    }
    this.publish();
    this.refresh();
  }

  get routePointCount(): number {
    return this.routePoints.length;
  }

  setColor(color: string): void {
    this.color = color;
    this.publish();
    this.refresh();
  }

  /** The colour the wire has with this end; the automatic colour depends on what the wire joins. */
  private colorTo(end: PinReference | null): string {
    const { ctx } = this.host;
    return this.color === AUTOMATIC_WIRE_COLOR ? automaticWireColor(ctx.getIndex(), ctx.registry.lookup, this.start, end) : this.color;
  }

  private publish(): void {
    this.host.ctx.events.wireDraftChanged({
      start: this.start,
      routePointCount: this.routePoints.length,
      color: this.colorTo(null),
    });
  }

  private pinLabel(pin: PinReference): string {
    const ctx = this.host.ctx;
    const component = ctx.getIndex().components.get(pin.componentId);
    const resolved = ctx.poses.resolvePin(pin);
    return ctx.i18n.t('hover.pin', {
      component: component?.name ?? pin.componentId,
      pin: resolved?.pin.definition.name ?? pin.pinId,
    });
  }

  /** Updates preview wire, markers and tooltip from the current state. */
  private refresh(): void {
    const ctx = this.host.ctx;
    const hover = this.hover;
    const snapped = hover !== null && this.hoverProblem === null;
    ctx.scene.wires.setDraft({
      start: { pin: this.start },
      end: snapped
        ? { pin: hover.pin }
        : { pin: null, position: { x: this.cursor.x, y: this.cursor.y, z: this.cursor.z } },
      route: { points: this.routePoints, curvature: ctx.settings.wireCurvature },
      color: this.colorTo(snapped ? hover.pin : null),
      diameter: ctx.settings.wireDiameter,
    });

    const markers: Marker[] = [];
    const startPosition = ctx.poses.wireAnchorWorldPosition(this.start);
    const startDirection = ctx.poses.pinWorldDirection(this.start);
    if (startPosition) {
      markers.push({
        position: startPosition,
        normal: startDirection ?? undefined,
        tone: 'accent',
        shape: 'ring',
        radiusPx: 8,
        minRadius: 1.3,
      } as Marker);
    }
    for (const point of this.routePoints) {
      markers.push({
        position: new Vector3(point.x, point.y, point.z),
        tone: 'neutral',
        shape: 'dot',
        radiusPx: 3.5,
      });
    }
    if (hover) {
      markers.push({
        position: hover.position,
        normal: hover.direction,
        tone: snapped ? 'ok' : 'bad',
        shape: 'ring',
        radiusPx: 8,
        minRadius: 1.3,
      });
    }
    this.host.setMarkers('wire', markers);

    if (hover) {
      const label = this.pinLabel(hover.pin);
      ctx.setHoverLabel({
        text: this.hoverProblem
          ? `${label} - ${ctx.i18n.t(`error.${this.hoverProblem.code}`, this.namedParams(this.hoverProblem))}`
          : label,
        position: hover.position.clone(),
        tone: snapped ? 'ok' : 'error',
      });
      this.host.setHover({
        kind: 'pin',
        pin: hover.pin,
        compatible: snapped,
        reason: this.hoverProblem?.code ?? null,
      });
    } else {
      ctx.setHoverLabel(null);
      this.host.setHover(null);
    }
    ctx.requestRender();
  }

  private namedParams(problem: ValidationIssue): Record<string, string | number> {
    const params: Record<string, string | number> = { ...problem.params };
    const id = params.componentId;
    if (typeof id === 'string') {
      params.componentId = this.host.ctx.getIndex().components.get(id)?.name ?? id;
    }
    return params;
  }

  pointerMove(pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    this.lastPointer = pointer;
    const ctx = this.host.ctx;
    ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    const occluder = ctx.picker.pickComponent(this.ray);
    this.hover = ctx.picker.pickPin(this.ray, {
      tolerancePx: PIN_PICK_TOLERANCE_PX,
      minTolerance: PIN_PICK_MIN_TOLERANCE_MM,
      occluder,
    });
    this.hoverProblem = this.hover
      ? checkWireConnection(ctx.getIndex(), ctx.registry.lookup, this.start, this.hover.pin)
      : null;
    if (!this.hover || this.hoverProblem) {
      const planeHeight =
        this.routePoints.length > 0
          ? (this.routePoints[this.routePoints.length - 1] as Vec3).y
          : ctx.settings.routingHeight;
      ctx.picker.pickHorizontalPlane(this.ray, planeHeight, this.cursor);
      ctx.scene.wires.restWaypoint(this.cursor, ctx.settings.wireDiameter / 2);
    }
    ctx.setCursor(this.hover ? (this.hoverProblem ? 'not-allowed' : 'pointer') : 'crosshair');
    this.refresh();
  }

  pointerDown(pointer: PointerInfo): void {
    if (this.finished || pointer.button !== 0) {
      return;
    }
    this.pointerMove(pointer);
    const ctx = this.host.ctx;
    if (this.hover) {
      if (this.hoverProblem) {
        ctx.notify('warning', `error.${this.hoverProblem.code}`, this.namedParams(this.hoverProblem), this.hoverProblem.code);
        return;
      }
      this.complete(this.hover.pin);
      return;
    }
    if (this.routePoints.length >= MAX_ROUTE_POINTS) {
      ctx.notify('warning', 'message.routePointLimit', { limit: MAX_ROUTE_POINTS });
      return;
    }
    this.routePoints.push({
      x: roundLength(this.cursor.x),
      y: roundLength(this.cursor.y),
      z: roundLength(this.cursor.z),
    });
    this.publish();
    this.refresh();
  }

  pointerUp(_pointer: PointerInfo): void {
    // Wire construction reacts to pointer down only.
  }

  /** Completes the wire at a connection point. Returns the new wire ID or null when rejected. */
  complete(end: PinReference): string | null {
    const ctx = this.host.ctx;
    const problem = checkWireConnection(ctx.getIndex(), ctx.registry.lookup, this.start, end);
    if (problem) {
      ctx.notify('warning', `error.${problem.code}`, this.namedParams(problem), problem.code);
      return null;
    }
    const wire: Wire = {
      id: ctx.idFactory('wire'),
      start: { pin: { ...this.start } },
      end: { pin: { ...end } },
      netId: null,
      color: this.colorTo(end),
      route: { points: this.routePoints.map((point) => ({ ...point })), curvature: ctx.settings.wireCurvature },
      diameter: ctx.settings.wireDiameter,
    };
    const applied = ctx.emitBatch('addWire', [{ type: 'wire.add', wire }]);
    this.cancel();
    if (!applied) {
      return null;
    }
    this.host.setSelection({ components: [], wires: [wire.id] });
    return wire.id;
  }

  /** Removes the most recently added routing point. */
  removeLastRoutePoint(): boolean {
    if (this.routePoints.length === 0) {
      return false;
    }
    this.routePoints.pop();
    this.publish();
    if (this.lastPointer) {
      this.pointerMove(this.lastPointer);
    } else {
      this.refresh();
    }
    return true;
  }

  keyDown(key: KeyInfo): boolean {
    if (key.key === 'Escape') {
      this.cancel();
      return true;
    }
    if (key.key === 'Backspace' || key.key === 'Delete') {
      if (!this.removeLastRoutePoint()) {
        this.cancel();
      }
      return true;
    }
    return false;
  }

  contextClick(): boolean {
    this.cancel();
    return true;
  }

  /** "Bağlantıyı İptal Et": discards the unfinished wire without touching the project. */
  cancel(): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    const ctx = this.host.ctx;
    ctx.scene.wires.setDraft(null);
    this.host.setMarkers('wire', []);
    ctx.setHoverLabel(null);
    ctx.setCursor('');
    ctx.events.wireDraftChanged(null);
    this.host.setHover(null);
    ctx.requestRender();
  }
}
