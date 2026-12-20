import { Ray, Vector3 } from 'three';
import { checkWireConnection, checkWireEndpoint } from '../../connectivity/connectionValidation';
import type { WireEndName } from '../../connectivity/ProjectIndex';
import { MAX_ROUTE_POINTS } from '../../integration/projectReducer';
import type { Marker } from '../../rendering/MarkerLayer';
import type { PinReference, Vec3, Wire, WireEndpoint } from '../../shared/contract';
import type { ValidationIssue } from '../../shared/errors';
import { roundLength } from '../../shared/math';
import { DEFAULT_WIRE_DIAMETER, LOOSE_END_HEIGHT } from '../../wires/wireStyle';
import type { PinHit } from '../Picker';
import { DRAG_THRESHOLD_PX } from '../types';
import type { Operation, OperationHost, PointerInfo } from '../types';
import { PIN_PICK_MIN_TOLERANCE_MM, PIN_PICK_TOLERANCE_PX } from './WireDraftOperation';

export type WireHandle =
  /** Existing routing point. */
  | { kind: 'route-point'; index: number; position: Vector3 }
  /** Middle of a route span: dragging it inserts a new routing point at `index`. */
  | { kind: 'insert'; index: number; position: Vector3 }
  /** One end of the wire. */
  | { kind: 'endpoint'; end: WireEndName; position: Vector3 };

const MIN_ROUTE_HEIGHT = 1.5;

/**
 * Editing an existing wire by dragging one of its handles:
 * move a routing point, insert a routing point, or pull an end off its connection point and
 * drop it on another one. Until the pointer is released everything is a preview.
 */
export class WireHandleOperation implements Operation {
  readonly kind = 'wire-handle' as const;
  readonly modal = false;
  finished = false;
  started = false;
  private readonly ray = new Ray();
  private readonly hit = new Vector3();
  private readonly points: Vec3[];
  private pointIndex = -1;
  private hover: PinHit | null = null;
  private hoverProblem: ValidationIssue | null = null;
  private loosePosition: Vec3 | null = null;

  constructor(
    private readonly host: OperationHost,
    private readonly wire: Wire,
    private readonly handle: WireHandle,
    private readonly startPointer: PointerInfo,
  ) {
    this.points = wire.route.points.map((point) => ({ ...point }));
    if (handle.kind === 'route-point') {
      this.pointIndex = handle.index;
    }
  }

  pointerMove(pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    const ctx = this.host.ctx;
    if (!this.started) {
      if (Math.hypot(pointer.x - this.startPointer.x, pointer.y - this.startPointer.y) < DRAG_THRESHOLD_PX) {
        return;
      }
      if (this.handle.kind === 'insert') {
        if (this.points.length >= MAX_ROUTE_POINTS) {
          ctx.notify('warning', 'message.routePointLimit', { limit: MAX_ROUTE_POINTS });
          this.cancel();
          return;
        }
        const position = this.handle.position;
        this.points.splice(this.handle.index, 0, { x: position.x, y: position.y, z: position.z });
        this.pointIndex = this.handle.index;
      } else if (this.handle.kind === 'route-point') {
        // Start the drag where the visible handle rests, even when its saved point is covered.
        this.points[this.pointIndex] = { x: this.handle.position.x, y: this.handle.position.y, z: this.handle.position.z };
      }
      this.started = true;
      ctx.setCursor('grabbing');
    }
    ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    if (this.handle.kind === 'endpoint') {
      this.moveEndpoint(this.handle.end);
    } else {
      this.moveRoutePoint(pointer);
    }
    ctx.requestRender();
  }

  private moveRoutePoint(pointer: PointerInfo): void {
    const ctx = this.host.ctx;
    const current = this.points[this.pointIndex] as Vec3;
    if (pointer.shiftKey) {
      const through = new Vector3(current.x, current.y, current.z);
      if (ctx.picker.pickVerticalPlane(this.ray, through, this.hit)) {
        current.y = roundLength(Math.max(MIN_ROUTE_HEIGHT, this.hit.y));
      }
    } else if (ctx.picker.pickHorizontalPlane(this.ray, current.y, this.hit)) {
      current.x = roundLength(this.hit.x);
      current.z = roundLength(this.hit.z);
    }
    const radius = (this.wire.diameter ?? DEFAULT_WIRE_DIAMETER) / 2;
    current.y = roundLength(ctx.scene.wires.restWaypoint(this.hit.set(current.x, current.y, current.z), radius).y);
    ctx.scene.wires.setRouteOverride(this.wire.id, { points: this.points, curvature: this.wire.route.curvature });
    const markers: Marker[] = this.points.map((point, index) => ({
      position: ctx.scene.wires.getRoutePoint(this.wire.id, index) ?? new Vector3(point.x, point.y, point.z),
      tone: index === this.pointIndex ? 'accent' : 'neutral',
      shape: 'dot',
      radiusPx: index === this.pointIndex ? 6 : 4.5,
    }));
    this.host.setMarkers('handles', markers);
    ctx.setHoverLabel({
      text: ctx.i18n.t('readout.position', {
        x: ctx.i18n.number(current.x),
        y: ctx.i18n.number(current.y),
        z: ctx.i18n.number(current.z),
      }),
      position: new Vector3(current.x, current.y, current.z),
      tone: 'neutral',
    });
  }

  private otherPin(end: WireEndName): PinReference | null {
    return end === 'start' ? this.wire.end.pin : this.wire.start.pin;
  }

  private moveEndpoint(end: WireEndName): void {
    const ctx = this.host.ctx;
    const index = ctx.getIndex();
    const other = this.otherPin(end);
    const occluder = ctx.picker.pickComponent(this.ray);
    this.hover = ctx.picker.pickPin(this.ray, {
      tolerancePx: PIN_PICK_TOLERANCE_PX,
      minTolerance: PIN_PICK_MIN_TOLERANCE_MM,
      occluder,
    });
    this.hoverProblem = null;
    if (this.hover) {
      const options = { ignoreWireId: this.wire.id };
      this.hoverProblem = other
        ? checkWireConnection(index, ctx.registry.lookup, other, this.hover.pin, options)
        : checkWireEndpoint(index, ctx.registry.lookup, this.hover.pin, options);
    }
    const snapped = this.hover !== null && this.hoverProblem === null;
    if (snapped && this.hover) {
      this.loosePosition = null;
      ctx.scene.wires.setEndOverride(this.wire.id, end, { pin: this.hover.pin });
    } else {
      // A loose end is laid down on the work surface below the pointer.
      if (ctx.picker.pickHorizontalPlane(this.ray, LOOSE_END_HEIGHT, this.hit)) {
        this.loosePosition = { x: roundLength(this.hit.x), y: roundLength(this.hit.y), z: roundLength(this.hit.z) };
        ctx.scene.wires.setEndOverride(this.wire.id, end, { pin: null, position: this.loosePosition });
      }
    }
    const markers: Marker[] = [];
    if (this.hover) {
      markers.push({
        position: this.hover.position,
        normal: this.hover.direction,
        tone: snapped ? 'ok' : 'bad',
        shape: 'ring',
        radiusPx: 8,
        minRadius: 1.3,
      });
      const component = index.components.get(this.hover.pin.componentId);
      const label = ctx.i18n.t('hover.pin', {
        component: component?.name ?? this.hover.pin.componentId,
        pin: this.hover.resolved.definition.name,
      });
      ctx.setHoverLabel({
        text: this.hoverProblem ? `${label} - ${ctx.i18n.t(`error.${this.hoverProblem.code}`, this.hoverProblem.params)}` : label,
        position: this.hover.position.clone(),
        tone: snapped ? 'ok' : 'error',
      });
    } else {
      ctx.setHoverLabel(null);
    }
    this.host.setHover(
      this.hover
        ? { kind: 'pin', pin: this.hover.pin, compatible: snapped, reason: this.hoverProblem?.code ?? null }
        : null,
    );
    this.host.setMarkers('handles', markers);
  }

  pointerUp(_pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    const ctx = this.host.ctx;
    if (!this.started) {
      // A click on a routing point makes it the active point for keyboard editing.
      this.host.setActiveRoutePoint(this.handle.kind === 'route-point' ? this.handle.index : null);
      return;
    }
    const wires = ctx.scene.wires;
    wires.setRouteOverride(this.wire.id, null);
    wires.setEndOverride(this.wire.id, 'start', null);
    wires.setEndOverride(this.wire.id, 'end', null);
    ctx.setHoverLabel(null);
    ctx.setCursor('');
    this.host.setHover(null);

    if (this.handle.kind !== 'endpoint') {
      const applied = ctx.emitBatch('editWireRoute', [
        {
          type: 'wire.update',
          wireId: this.wire.id,
          patch: { route: { points: this.points, curvature: this.wire.route.curvature } },
        },
      ]);
      this.host.setActiveRoutePoint(applied ? this.pointIndex : null);
      return;
    }

    // Working on an end takes the keyboard focus away from a routing point.
    this.host.setActiveRoutePoint(null);
    const end = this.handle.end;
    const snapped = this.hover !== null && this.hoverProblem === null;
    let endpoint: WireEndpoint | null = null;
    let action: 'reconnectWire' | 'disconnectWire' | 'editWireRoute' = 'reconnectWire';
    if (snapped && this.hover) {
      const previous = this.wire[end].pin;
      if (previous && previous.componentId === this.hover.pin.componentId && previous.pinId === this.hover.pin.pinId) {
        ctx.requestRender();
        return;
      }
      endpoint = { pin: { ...this.hover.pin } };
    } else if (this.loosePosition) {
      if (this.hover && this.hoverProblem) {
        ctx.notify('warning', `error.${this.hoverProblem.code}`, this.hoverProblem.params, this.hoverProblem.code);
      }
      endpoint = { pin: null, position: this.loosePosition };
      action = this.wire[end].pin ? 'disconnectWire' : 'editWireRoute';
    }
    if (endpoint) {
      ctx.emitBatch(action, [
        { type: 'wire.update', wireId: this.wire.id, patch: end === 'start' ? { start: endpoint } : { end: endpoint } },
      ]);
    }
    ctx.requestRender();
  }

  cancel(): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    const ctx = this.host.ctx;
    const wires = ctx.scene.wires;
    wires.setRouteOverride(this.wire.id, null);
    wires.setEndOverride(this.wire.id, 'start', null);
    wires.setEndOverride(this.wire.id, 'end', null);
    ctx.setHoverLabel(null);
    ctx.setCursor('');
    this.host.setHover(null);
    ctx.requestRender();
  }
}
