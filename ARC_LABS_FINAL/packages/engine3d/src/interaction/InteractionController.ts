import { Matrix4, Ray, Vector3 } from 'three';
import { checkWireEndpoint } from '../connectivity/connectionValidation';
import type { WireEndName } from '../connectivity/ProjectIndex';
import { controlValue } from '../components/partControls';
import type { ControlHit } from '../engine/SceneController';
import type { CommandAction, EngineCommand } from '../integration/commands';
import { nextDesignator } from '../integration/projectDocument';
import { MAX_ROUTE_POINTS, WIRE_COLOR_PATTERN } from '../integration/projectReducer';
import type { Marker } from '../rendering/MarkerLayer';
import type { PropPick } from '../rendering/PropsLayer';
import type { ComponentInstance, Transform3D, Vec3, Wire, WireEndpoint } from '../shared/contract';
import type { ValidationIssue } from '../shared/errors';
import { composeTransform, decomposeTransform, roundLength } from '../shared/math';
import { AUTOMATIC_WIRE_COLOR } from '../wires/wireAutoColor';
import { LOOSE_END_HEIGHT } from '../wires/wireStyle';
import { buildMemberGroup, buildPlacementCommands, isGroupProblem } from './groupCommands';
import type { MemberGroup } from './groupCommands';
import { MarqueeOperation } from './operations/MarqueeOperation';
import { MoveOperation } from './operations/MoveOperation';
import { clickControlOf, controlText, dragControlOf, PartControlOperation } from './operations/PartControlOperation';
import { PlacementOperation } from './operations/PlacementOperation';
import { PropOperation, type PropHandlers } from './operations/PropOperation';
import { RotateOperation, rotationAboutPivot } from './operations/RotateOperation';
import { PIN_PICK_MIN_TOLERANCE_MM, PIN_PICK_TOLERANCE_PX, WireDraftOperation } from './operations/WireDraftOperation';
import { WireHandleOperation } from './operations/WireHandleOperation';
import type { WireHandle } from './operations/WireHandleOperation';
import type { PlacementMember, PlacementRequest, PlacementResult } from './placementResolver';
import { isNavigationTool } from './types';
import type {
  HoverTarget,
  InteractionContext,
  KeyInfo,
  Operation,
  OperationHost,
  OperationKind,
  PointerInfo,
  SelectionState,
  ToolId,
} from './types';

const EMPTY_SET: ReadonlySet<string> = new Set();
const WIRE_PICK_TOLERANCE_PX = 5;
/** Keys that switch tools: Seç, Taşı, Döndür, Kablo Bağla. */
const TOOL_SHORTCUTS: Readonly<Record<'s' | 't' | 'd' | 'k', ToolId>> = {
  s: 'select',
  t: 'move',
  d: 'rotate',
  k: 'wire',
};
const HANDLE_PICK_MARGIN_PX = 5;

interface HandleEntry {
  handle: WireHandle;
  radiusPx: number;
}

function sameSelection(a: SelectionState, b: SelectionState): boolean {
  const sameList = (left: readonly string[], right: readonly string[]): boolean =>
    left.length === right.length && left.every((value, index) => value === right[index]);
  return sameList(a.components, b.components) && sameList(a.wires, b.wires);
}

function sameHover(a: HoverTarget, b: HoverTarget): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'component' && b.kind === 'component') {
    return a.componentId === b.componentId;
  }
  if (a.kind === 'wire' && b.kind === 'wire') {
    return a.wireId === b.wireId;
  }
  if (a.kind === 'pin' && b.kind === 'pin') {
    return a.pin.componentId === b.pin.componentId && a.pin.pinId === b.pin.pinId && a.compatible === b.compatible;
  }
  return false;
}

/**
 * Turns pointer and keyboard input into selections, previews and command batches.
 *
 * The controller is independent of the DOM: it receives plain pointer / key descriptions,
 * which is also how the automated tests drive it. It never edits the project. Every edit is
 * emitted as a command batch through the interaction context.
 */
export class InteractionController implements OperationHost {
  readonly ctx: InteractionContext;
  private tool: ToolId = 'select';
  private selection: SelectionState = { components: [], wires: [] };
  private hover: HoverTarget = null;
  private operation: Operation | null = null;
  private invalid: ReadonlySet<string> | null = null;
  private readonly markerSources = new Map<string, readonly Marker[]>();
  private handles: HandleEntry[] = [];
  private activeRoutePoint: number | null = null;
  private pendingClickSelection: string | null = null;
  private lastPointer: PointerInfo | null = null;
  private propHandlers: PropHandlers | null = null;
  private readonly ray = new Ray();
  private readonly projected = { x: 0, y: 0, visible: false };

  constructor(ctx: InteractionContext) {
    this.ctx = ctx;
  }

  // -------------------------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------------------------

  getTool(): ToolId {
    return this.tool;
  }

  getSelection(): SelectionState {
    return { components: [...this.selection.components], wires: [...this.selection.wires] };
  }

  getHover(): HoverTarget {
    return this.hover;
  }

  getOperationKind(): OperationKind | null {
    return this.operation && !this.operation.finished ? this.operation.kind : null;
  }

  getActiveRoutePoint(): number | null {
    return this.activeRoutePoint;
  }

  /** Definition that is currently being placed, if any. */
  getPlacementDefinitionId(): string | null {
    return this.operation instanceof PlacementOperation && !this.operation.finished
      ? this.operation.definitionId
      : null;
  }

  setTool(tool: ToolId): void {
    if (tool === this.tool && !this.operation) {
      return;
    }
    this.cancelOperation();
    this.tool = tool;
    this.setHover(null);
    this.setMarkers('pin', []);
    this.ctx.setHoverLabel(null);
    this.ctx.setCursor(tool === 'wire' ? 'crosshair' : isNavigationTool(tool) ? 'grab' : '');
    this.refreshHandles();
    this.ctx.events.toolChanged(tool);
  }

  setSelection(selection: SelectionState): void {
    const index = this.ctx.getIndex();
    const next: SelectionState = {
      components: Array.from(new Set(selection.components)).filter((id) => index.components.has(id)),
      wires: Array.from(new Set(selection.wires)).filter((id) => index.wires.has(id)),
    };
    if (sameSelection(next, this.selection)) {
      return;
    }
    this.selection = next;
    this.activeRoutePoint = null;
    this.refreshHighlights();
    this.refreshHandles();
    this.ctx.events.selectionChanged(this.getSelection());
  }

  clearSelection(): void {
    this.setSelection({ components: [], wires: [] });
  }

  selectAll(): void {
    const project = this.ctx.getProject();
    this.setSelection({
      components: project.components.map((component) => component.id),
      wires: project.wires.map((wire) => wire.id),
    });
  }

  // -------------------------------------------------------------------------------------------
  // OperationHost
  // -------------------------------------------------------------------------------------------

  setMarkers(source: string, markers: readonly Marker[]): void {
    if (markers.length === 0) {
      if (!this.markerSources.delete(source)) {
        return;
      }
    } else {
      this.markerSources.set(source, markers);
    }
    const all: Marker[] = [];
    for (const list of this.markerSources.values()) {
      all.push(...list);
    }
    this.ctx.scene.markers.setMarkers(all);
    this.ctx.requestRender();
  }

  setInvalidComponents(ids: ReadonlySet<string> | null): void {
    if (ids === this.invalid) {
      return;
    }
    this.invalid = ids;
    this.refreshHighlights();
  }

  setActiveRoutePoint(index: number | null): void {
    this.activeRoutePoint = index;
    this.refreshHandles();
  }

  /** Records what is under the pointer and announces changes (`hoverChange`). */
  setHover(target: HoverTarget): void {
    if (sameHover(target, this.hover)) {
      return;
    }
    this.hover = target;
    this.refreshHighlights();
    this.ctx.events.hoverChanged(target);
  }

  private refreshHighlights(): void {
    this.ctx.scene.setHighlights({
      selectedComponents: new Set(this.selection.components),
      hoveredComponent: this.hover?.kind === 'component' ? this.hover.componentId : null,
      invalidComponents: this.invalid ?? EMPTY_SET,
      selectedWires: new Set(this.selection.wires),
      hoveredWire: this.hover?.kind === 'wire' ? this.hover.wireId : null,
    });
    this.ctx.requestRender();
  }

  // -------------------------------------------------------------------------------------------
  // Wire editing handles
  // -------------------------------------------------------------------------------------------

  private editableWire(): Wire | null {
    if (
      this.tool === 'wire' ||
      isNavigationTool(this.tool) ||
      this.selection.wires.length !== 1 ||
      this.selection.components.length !== 0
    ) {
      return null;
    }
    return this.ctx.getIndex().wires.get(this.selection.wires[0] as string) ?? null;
  }

  /** Rebuilds the handles of the single selected wire. */
  refreshHandles(): void {
    const wire = this.operation ? null : this.editableWire();
    this.handles = [];
    if (!wire) {
      this.setMarkers('handles', []);
      return;
    }
    const wires = this.ctx.scene.wires;
    const markers: Marker[] = [];
    for (const end of ['start', 'end'] as const) {
      const position = wires.getEndTip(wire.id, end);
      if (position) {
        this.handles.push({ handle: { kind: 'endpoint', end, position }, radiusPx: 6 });
        markers.push({ position, tone: 'accent', shape: 'dot', radiusPx: 6 });
      }
    }
    wire.route.points.forEach((point, index) => {
      const position = wires.getRoutePoint(wire.id, index) ?? new Vector3(point.x, point.y, point.z);
      const active = index === this.activeRoutePoint;
      this.handles.push({ handle: { kind: 'route-point', index, position }, radiusPx: active ? 6.5 : 5 });
      markers.push({ position, tone: active ? 'ok' : 'neutral', shape: 'dot', radiusPx: active ? 6.5 : 5 });
    });
    if (wire.route.points.length < MAX_ROUTE_POINTS) {
      for (let span = 0; span <= wire.route.points.length; span += 1) {
        const position = wires.getSpanMidpoint(wire.id, span);
        if (position) {
          this.handles.push({ handle: { kind: 'insert', index: span, position }, radiusPx: 3.5 });
          markers.push({ position, tone: 'muted', shape: 'dot', radiusPx: 3.5 });
        }
      }
    }
    this.setMarkers('handles', markers);
  }

  private pickHandle(pointer: PointerInfo): WireHandle | null {
    let best: WireHandle | null = null;
    let bestScore = Infinity;
    for (const { handle, radiusPx } of this.handles) {
      const screen = this.ctx.camera.projectToViewport(handle.position, this.projected);
      if (!screen.visible) {
        continue;
      }
      const distance = Math.hypot(screen.x - pointer.x, screen.y - pointer.y);
      if (distance > radiusPx + HANDLE_PICK_MARGIN_PX) {
        continue;
      }
      // Insert handles yield to real handles lying close by.
      const score = distance + (handle.kind === 'insert' ? 4 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = handle;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------------------------
  // Picking helpers
  // -------------------------------------------------------------------------------------------

  private readonly wireTolerance = (point: Vector3): number =>
    WIRE_PICK_TOLERANCE_PX * this.ctx.camera.worldUnitsPerPixel(point);

  private pickTarget(ray: Ray):
    | { kind: 'component'; componentId: string; point: Vector3 }
    | { kind: 'wire'; wireId: string; point: Vector3; spanIndex: number }
    | null {
    const componentHit = this.ctx.picker.pickComponent(ray);
    const wireHit = this.ctx.scene.wires.pick(ray, this.wireTolerance);
    if (wireHit && (!componentHit || wireHit.rayDistance <= componentHit.distance + 3)) {
      return { kind: 'wire', wireId: wireHit.wireId, point: wireHit.point, spanIndex: wireHit.spanIndex };
    }
    if (componentHit) {
      return { kind: 'component', componentId: componentHit.componentId, point: componentHit.point };
    }
    return null;
  }

  /**
   * The part under the pointer that can be operated, if it is not hidden behind another
   * component. Parts are operated with the select tool only: with the move and rotate tools a
   * component is taken hold of wherever the pointer meets it.
   */
  private pickControlTarget(ray: Ray): ControlHit | null {
    if (this.tool !== 'select') {
      return null;
    }
    const hit = this.ctx.scene.pickControl(ray);
    if (!hit) {
      return null;
    }
    const occluder = this.ctx.picker.pickComponent(ray);
    if (occluder && occluder.componentId !== hit.componentId && occluder.distance < hit.distance - 0.5) {
      return null;
    }
    return hit;
  }

  /** Things of the surroundings are moved by these; null while the host shows none. */
  setPropHandlers(handlers: PropHandlers | null): void {
    this.propHandlers = handlers;
  }

  /** A thing of the surroundings under the pointer that no component hides. */
  private pickProp(ray: Ray): PropPick | null {
    const hit = this.ctx.scene.props.pick(ray);
    if (!hit) {
      return null;
    }
    const occluder = this.ctx.picker.pickComponent(ray);
    return occluder && occluder.distance < hit.distance ? null : hit;
  }

  /** Name, value and operating hint of the part under the pointer. */
  private controlHoverText(hit: ControlHit): string | null {
    const control = dragControlOf(hit.controls) ?? clickControlOf(hit.controls);
    const component = this.ctx.getIndex().components.get(hit.componentId);
    if (!control || !component) {
      return null;
    }
    const value = controlValue(control, component, this.ctx.registry.get(component.definitionId));
    return controlText(this.ctx, control, value, true);
  }

  private pinLabel(componentId: string, pinName: string): string {
    const component = this.ctx.getIndex().components.get(componentId);
    return this.ctx.i18n.t('hover.pin', { component: component?.name ?? componentId, pin: pinName });
  }

  private namedParams(problem: ValidationIssue): Record<string, string | number> {
    const params: Record<string, string | number> = { ...problem.params };
    const index = this.ctx.getIndex();
    for (const key of ['componentId', 'otherId']) {
      const id = params[key];
      if (typeof id === 'string') {
        params[key] = index.components.get(id)?.name ?? id;
      }
    }
    return params;
  }

  // -------------------------------------------------------------------------------------------
  // Pointer input
  // -------------------------------------------------------------------------------------------

  pointerDown(pointer: PointerInfo): void {
    this.lastPointer = pointer;
    if (pointer.button !== 0) {
      return;
    }
    if (this.operation) {
      if (this.operation.modal) {
        this.operation.pointerDown?.(pointer);
        this.afterOperationEvent();
      }
      return;
    }
    if (isNavigationTool(this.tool)) {
      // The primary button moves the camera (handled by the input manager); nothing is edited.
      return;
    }
    this.ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    if (this.tool === 'wire') {
      this.wireToolPointerDown(pointer);
    } else {
      this.editToolPointerDown(pointer);
    }
  }

  private editToolPointerDown(pointer: PointerInfo): void {
    const additive = pointer.shiftKey || pointer.ctrlKey;
    this.pendingClickSelection = null;

    const handle = this.handles.length > 0 ? this.pickHandle(pointer) : null;
    const wire = handle ? this.editableWire() : null;
    if (handle && wire) {
      this.startOperation(new WireHandleOperation(this, wire, handle, pointer));
      return;
    }

    const prop = this.pickProp(this.ray);
    if (prop && this.propHandlers) {
      this.clearSelection();
      this.startOperation(new PropOperation(this, prop, pointer, this.propHandlers));
      return;
    }

    // A button, a knob or a switch under the pointer is operated; Ctrl keeps the click for the selection.
    const control = pointer.ctrlKey ? null : this.pickControlTarget(this.ray);
    if (control) {
      this.startOperation(new PartControlOperation(this, control, pointer));
      return;
    }

    const target = this.pickTarget(this.ray);
    if (!target) {
      if (this.tool === 'select') {
        this.startOperation(new MarqueeOperation(this, pointer, additive));
      } else if (!additive) {
        this.clearSelection();
      }
      return;
    }

    if (target.kind === 'wire') {
      if (additive) {
        const wires = this.selection.wires.includes(target.wireId)
          ? this.selection.wires.filter((id) => id !== target.wireId)
          : [...this.selection.wires, target.wireId];
        this.setSelection({ components: this.selection.components, wires });
      } else {
        this.setSelection({ components: [], wires: [target.wireId] });
      }
      return;
    }

    const id = target.componentId;
    const isSelected = this.selection.components.includes(id);
    if (additive) {
      const components = isSelected
        ? this.selection.components.filter((entry) => entry !== id)
        : [...this.selection.components, id];
      this.setSelection({ components, wires: this.selection.wires });
      return;
    }
    if (!isSelected) {
      this.setSelection({ components: [id], wires: [] });
    } else if (this.selection.components.length > 1 || this.selection.wires.length > 0) {
      this.pendingClickSelection = id;
    }
    const group = buildMemberGroup(this.ctx, this.selection.components, id);
    if (isGroupProblem(group)) {
      return;
    }
    this.startOperation(
      this.tool === 'rotate'
        ? new RotateOperation(this, group, pointer, target.point)
        : new MoveOperation(this, group, pointer, target.point, this.tool === 'move'),
    );
  }

  private wireToolPointerDown(pointer: PointerInfo): void {
    const ctx = this.ctx;
    const occluder = ctx.picker.pickComponent(this.ray);
    const hit = ctx.picker.pickPin(this.ray, {
      tolerancePx: PIN_PICK_TOLERANCE_PX,
      minTolerance: PIN_PICK_MIN_TOLERANCE_MM,
      occluder,
    });
    if (hit) {
      const problem = checkWireEndpoint(ctx.getIndex(), ctx.registry.lookup, hit.pin);
      if (problem) {
        ctx.notify('warning', `error.${problem.code}`, this.namedParams(problem), problem.code);
        return;
      }
      this.beginWire(hit.pin);
      this.operation?.pointerMove(pointer);
      return;
    }
    const wireHit = ctx.scene.wires.pick(this.ray, this.wireTolerance);
    if (wireHit) {
      this.setSelection({ components: [], wires: [wireHit.wireId] });
    } else if (!pointer.shiftKey) {
      this.clearSelection();
    }
  }

  pointerMove(pointer: PointerInfo): void {
    this.lastPointer = pointer;
    if (this.operation) {
      this.operation.pointerMove(pointer);
      this.afterOperationEvent();
      return;
    }
    if (isNavigationTool(this.tool)) {
      // Nothing can be picked with a navigation tool, so nothing is offered for picking.
      this.setHover(null);
      return;
    }
    this.ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    if (this.tool === 'wire') {
      this.updateWireToolHover();
    } else {
      this.updateEditToolHover(pointer);
    }
  }

  private updateEditToolHover(pointer: PointerInfo): void {
    this.ctx.setHoverLabel(null);
    if (this.handles.length > 0 && this.pickHandle(pointer)) {
      this.setHover(null);
      this.ctx.setCursor('grab');
      return;
    }
    if (this.propHandlers && this.pickProp(this.ray)) {
      this.setHover(null);
      this.ctx.setCursor('grab');
      return;
    }
    const control = this.pickControlTarget(this.ray);
    if (control) {
      const text = this.controlHoverText(control);
      this.setHover({ kind: 'component', componentId: control.componentId });
      if (text !== null) {
        this.ctx.setHoverLabel({ text, position: control.point.clone(), tone: 'info' });
      }
      this.ctx.setCursor(dragControlOf(control.controls) ? 'grab' : 'pointer');
      return;
    }
    const target = this.pickTarget(this.ray);
    if (!target) {
      this.setHover(null);
      this.ctx.setCursor('');
      return;
    }
    this.setHover(
      target.kind === 'wire'
        ? { kind: 'wire', wireId: target.wireId }
        : { kind: 'component', componentId: target.componentId },
    );
    if (target.kind === 'wire' && this.ctx.scene.wires.isRouteBlocked(target.wireId)) {
      this.ctx.setHoverLabel({ text: this.ctx.i18n.t('message.wireRouteBlocked'), position: target.point.clone(), tone: 'error' });
    }
    this.ctx.setCursor('pointer');
  }

  private updateWireToolHover(): void {
    const ctx = this.ctx;
    const occluder = ctx.picker.pickComponent(this.ray);
    const hit = ctx.picker.pickPin(this.ray, {
      tolerancePx: PIN_PICK_TOLERANCE_PX,
      minTolerance: PIN_PICK_MIN_TOLERANCE_MM,
      occluder,
    });
    if (!hit) {
      this.setMarkers('pin', []);
      ctx.setHoverLabel(null);
      ctx.setCursor('crosshair');
      this.setHover(null);
      return;
    }
    const problem = checkWireEndpoint(ctx.getIndex(), ctx.registry.lookup, hit.pin);
    this.setMarkers('pin', [
      {
        position: hit.position,
        normal: hit.direction,
        tone: problem ? 'bad' : 'ok',
        shape: 'ring',
        radiusPx: 8,
        minRadius: 1.3,
      },
    ]);
    const label = this.pinLabel(hit.pin.componentId, hit.resolved.definition.name);
    const net = ctx.getIndex().netOfPin(hit.pin);
    const suffix = problem
      ? ` - ${ctx.i18n.t(`error.${problem.code}`, this.namedParams(problem))}`
      : net
        ? ` - ${net.name}`
        : '';
    ctx.setHoverLabel({ text: `${label}${suffix}`, position: hit.position.clone(), tone: problem ? 'error' : 'ok' });
    ctx.setCursor(problem ? 'not-allowed' : 'pointer');
    this.setHover({ kind: 'pin', pin: hit.pin, compatible: problem === null, reason: problem?.code ?? null });
  }

  pointerUp(pointer: PointerInfo): void {
    this.lastPointer = pointer;
    const operation = this.operation;
    if (operation && !operation.modal) {
      const dragged = (operation as { started?: boolean }).started === true;
      operation.pointerUp(pointer);
      this.afterOperationEvent();
      if (!dragged && this.pendingClickSelection) {
        this.setSelection({ components: [this.pendingClickSelection], wires: [] });
      }
    }
    this.pendingClickSelection = null;
  }

  /** The pointer left the viewport. */
  pointerLeave(): void {
    if (this.operation instanceof PlacementOperation) {
      this.operation.hide();
      return;
    }
    if (!this.operation) {
      this.setHover(null);
      this.setMarkers('pin', []);
      this.ctx.setHoverLabel(null);
    }
  }

  doubleClick(pointer: PointerInfo): void {
    if (this.operation || this.tool === 'wire' || isNavigationTool(this.tool)) {
      return;
    }
    this.ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    const target = this.pickTarget(this.ray);
    if (target?.kind === 'wire') {
      this.setSelection({ components: [], wires: [target.wireId] });
      this.insertRoutePoint(target.wireId, target.spanIndex, {
        x: target.point.x,
        y: target.point.y,
        z: target.point.z,
      });
    }
  }

  /** Secondary click without dragging. Returns true when it was consumed. */
  contextClick(pointer: PointerInfo): boolean {
    if (this.operation?.contextClick?.(pointer)) {
      this.afterOperationEvent();
      return true;
    }
    if (this.operation) {
      return false;
    }
    this.ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    const prop = this.pickProp(this.ray);
    const target = prop ? null : this.pickTarget(this.ray);
    // The menu is about what was clicked; several selected parts stay together.
    if (target?.kind === 'component' && !this.selection.components.includes(target.componentId)) {
      this.setSelection({ components: [target.componentId], wires: [] });
    } else if (target?.kind === 'wire' && !this.selection.wires.includes(target.wireId)) {
      this.setSelection({ components: [], wires: [target.wireId] });
    }
    this.ctx.events.menuRequested({
      target: prop ? { kind: 'prop', propId: prop.id } : target?.kind === 'component' ? { kind: 'component', componentId: target.componentId } : target?.kind === 'wire' ? { kind: 'wire', wireId: target.wireId } : null,
      x: pointer.x,
      y: pointer.y,
    });
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Keyboard input
  // -------------------------------------------------------------------------------------------

  /** Returns true when the key was consumed. */
  keyDown(key: KeyInfo): boolean {
    if (this.operation?.keyDown?.(key)) {
      this.afterOperationEvent();
      return true;
    }
    const name = key.key.length === 1 ? key.key.toLowerCase() : key.key;
    if (name === 'Escape') {
      if (this.operation) {
        this.cancelOperation();
        return true;
      }
      if (this.selection.components.length > 0 || this.selection.wires.length > 0) {
        this.clearSelection();
        return true;
      }
      return false;
    }
    if (key.ctrlKey) {
      switch (name) {
        case 'z':
          this.ctx.requestHistory(key.shiftKey ? 'redo' : 'undo');
          return true;
        case 'y':
          this.ctx.requestHistory('redo');
          return true;
        case 'd':
          this.duplicateSelection();
          return true;
        case 'a':
          this.selectAll();
          return true;
        default:
          return false;
      }
    }
    if (key.altKey) {
      return false;
    }
    switch (name) {
      case 'Delete':
      case 'Backspace':
        return this.deleteActive();
      case 'r': {
        if (this.selection.components.length === 0) {
          return false;
        }
        // R turns clockwise as seen from above (a negative angle about +Y), Shift + R the other way.
        const step = this.rotationStep();
        this.rotateSelection(key.shiftKey ? step : -step);
        return true;
      }
      case 's':
      case 't':
      case 'd':
      case 'k':
        if (!this.ctx.settings.toolShortcuts) {
          return false;
        }
        this.setTool(TOOL_SHORTCUTS[name]);
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (this.selection.components.length === 0 || key.shiftKey) {
          return false;
        }
        const step = this.ctx.settings.gridSize;
        const right = name === 'ArrowRight' ? 1 : name === 'ArrowLeft' ? -1 : 0;
        const forward = name === 'ArrowUp' ? 1 : name === 'ArrowDown' ? -1 : 0;
        // Arrow keys follow the screen: quantize the camera heading to a quarter turn.
        const azimuth = (Math.round(this.ctx.camera.getState().azimuth / 90) * Math.PI) / 2;
        const dx = (right * Math.cos(azimuth) - forward * Math.sin(azimuth)) * step;
        const dz = (-right * Math.sin(azimuth) - forward * Math.cos(azimuth)) * step;
        this.nudgeSelection(dx, dz);
        return true;
      }
      default:
        return false;
    }
  }

  private rotationStep(): number {
    const primary = this.selection.components[0];
    const pose = primary ? this.ctx.poses.get(primary) : undefined;
    return pose?.definition?.definition.placement.rotationStep ?? 90;
  }

  /** Turns the selection by one rotation step of its primary part - what the R key does (Shift + R: the other way). */
  rotateSelectionByStep(clockwise: boolean): boolean {
    if (this.selection.components.length === 0) {
      return false;
    }
    const step = this.rotationStep();
    return this.rotateSelection(clockwise ? -step : step);
  }

  // -------------------------------------------------------------------------------------------
  // Operations
  // -------------------------------------------------------------------------------------------

  private startOperation(operation: Operation): void {
    this.operation = operation;
    this.setHover(null);
    this.setMarkers('pin', []);
    if (operation.kind !== 'marquee') {
      // Handles are hidden while something is being dragged.
      this.handles = [];
      if (operation.kind !== 'wire-handle') {
        this.setMarkers('handles', []);
      }
    }
    this.ctx.events.operationChanged(operation.kind);
  }

  private afterOperationEvent(): void {
    if (this.operation && this.operation.finished) {
      this.operation = null;
      this.setInvalidComponents(null);
      this.ctx.events.operationChanged(null);
      this.refreshHandles();
      if (this.tool === 'wire') {
        this.ctx.setCursor('crosshair');
      }
    }
  }

  /** Aborts the operation in progress, if any. The project is never modified by a cancel. */
  cancelOperation(): boolean {
    const operation = this.operation;
    if (!operation) {
      return false;
    }
    operation.cancel();
    this.afterOperationEvent();
    this.pendingClickSelection = null;
    return true;
  }

  /** Starts placing a new instance of a registered component definition. */
  beginPlacement(definitionId: string): boolean {
    const definition = this.ctx.registry.get(definitionId);
    if (!definition) {
      this.ctx.notify('error', 'error.DEFINITION_NOT_FOUND', { definitionId }, 'DEFINITION_NOT_FOUND');
      return false;
    }
    this.cancelOperation();
    this.startOperation(new PlacementOperation(this, definition));
    if (this.lastPointer) {
      this.operation?.pointerMove(this.lastPointer);
    }
    return true;
  }

  /** Starts a wire at a connection point (also used by "Kablo Bağla" from a context menu). */
  beginWire(start: Wire['start']['pin']): boolean {
    if (!start) {
      return false;
    }
    const problem = checkWireEndpoint(this.ctx.getIndex(), this.ctx.registry.lookup, start);
    if (problem) {
      this.ctx.notify('warning', `error.${problem.code}`, this.namedParams(problem), problem.code);
      return false;
    }
    this.cancelOperation();
    this.setMarkers('pin', []);
    this.startOperation(new WireDraftOperation(this, { ...start }, this.ctx.settings.wireColor));
    return true;
  }

  /** Completes the wire under construction at a connection point. */
  completeWire(end: NonNullable<Wire['end']['pin']>): string | null {
    if (!(this.operation instanceof WireDraftOperation)) {
      return null;
    }
    const wireId = this.operation.complete(end);
    this.afterOperationEvent();
    return wireId;
  }

  /**
   * Places the component of the active placement operation at a world position
   * (programmatic placement). Returns the new instance ID or null when it was rejected.
   */
  placeAt(position: Vec3, rotationDegrees: number | 'auto' = 0): string | null {
    const operation = this.operation;
    if (!(operation instanceof PlacementOperation)) {
      return null;
    }
    const id = operation.placeAtWorld(position.x, position.z, rotationDegrees);
    if (id === null) {
      operation.cancel();
    }
    this.afterOperationEvent();
    return id;
  }

  /** Pointer movement of an external drag (palette drag and drop) over the viewport. */
  externalDragMove(pointer: PointerInfo): void {
    this.lastPointer = pointer;
    if (this.operation instanceof PlacementOperation) {
      this.operation.pointerMove(pointer);
    }
  }

  /** Drop of an external drag. Returns the ID of the placed component or null. */
  externalDrop(pointer: PointerInfo): string | null {
    if (!(this.operation instanceof PlacementOperation)) {
      return null;
    }
    this.operation.pointerMove(pointer);
    const id = this.operation.commit(false);
    if (id === null) {
      this.operation.cancel();
    }
    this.afterOperationEvent();
    return id;
  }

  // -------------------------------------------------------------------------------------------
  // Actions on the selection
  // -------------------------------------------------------------------------------------------

  private deleteActive(): boolean {
    const wire = this.editableWire();
    if (wire && this.activeRoutePoint !== null) {
      return this.removeRoutePoint(wire.id, this.activeRoutePoint);
    }
    return this.deleteSelection();
  }

  /** Deletes the selected wires and components ("Sil"). */
  deleteSelection(): boolean {
    const { components, wires } = this.selection;
    if (components.length === 0 && wires.length === 0) {
      return false;
    }
    this.cancelOperation();
    const index = this.ctx.getIndex();
    const locked = components.find((id) => index.components.get(id)?.locked);
    if (locked) {
      this.ctx.notify('warning', 'error.COMPONENT_LOCKED', { componentId: index.components.get(locked)?.name ?? locked }, 'COMPONENT_LOCKED');
      return false;
    }
    const removedComponents = new Set(components);
    const commands: EngineCommand[] = [];
    for (const wireId of wires) {
      const wire = index.wires.get(wireId);
      if (!wire) {
        continue;
      }
      // Wires attached to a removed component disappear together with it.
      const attached =
        (wire.start.pin && removedComponents.has(wire.start.pin.componentId)) ||
        (wire.end.pin && removedComponents.has(wire.end.pin.componentId));
      if (!attached) {
        commands.push({ type: 'wire.remove', wireId });
      }
    }
    for (const componentId of components) {
      commands.push({ type: 'component.remove', componentId });
    }
    const action: CommandAction = components.length === 0 ? 'removeWire' : 'removeSelection';
    return this.ctx.emitBatch(action, commands);
  }

  private resolveGroup(
    group: MemberGroup,
    request: Omit<PlacementRequest, 'members' | 'primaryId'>,
    action: CommandAction,
  ): boolean {
    const result = this.ctx.resolver.resolve({ ...request, members: group.members, primaryId: group.primaryId });
    return this.commitResult(group, result, action);
  }

  private commitResult(group: MemberGroup, result: PlacementResult, action: CommandAction): boolean {
    if (!result.valid) {
      if (result.problem) {
        this.ctx.notify('warning', `error.${result.problem.code}`, this.namedParams(result.problem), result.problem.code);
      }
      return false;
    }
    const commands = buildPlacementCommands(this.ctx, group, result);
    if (commands.length === 0) {
      return false;
    }
    return this.ctx.emitBatch(action, commands);
  }

  private selectedGroup(): MemberGroup | null {
    const primary = this.selection.components[0];
    if (!primary) {
      return null;
    }
    const group = buildMemberGroup(this.ctx, this.selection.components, primary);
    if (isGroupProblem(group)) {
      const name = this.ctx.getIndex().components.get(group.componentId)?.name ?? group.componentId;
      this.ctx.notify('warning', `error.${group.code}`, { componentId: name, definitionId: name }, group.code);
      return null;
    }
    return group;
  }

  /**
   * Rotates the selected components around the vertical axis ("Döndür").
   * Positive angles increase `rotation.y`: counter-clockwise when seen from above.
   */
  rotateSelection(degrees: number): boolean {
    this.cancelOperation();
    const group = this.selectedGroup();
    if (!group || !Number.isFinite(degrees)) {
      return false;
    }
    const pivot = new Vector3();
    const origin = new Vector3();
    let count = 0;
    for (const member of group.members) {
      if (member.isRoot) {
        pivot.add(origin.setFromMatrixPosition(member.startMatrix));
        count += 1;
      }
    }
    pivot.multiplyScalar(1 / Math.max(count, 1));
    return this.resolveGroup(
      group,
      {
        desired: rotationAboutPivot(pivot, (degrees * Math.PI) / 180),
        snapPins: this.ctx.settings.pinSnap,
        alignToHost: true,
        gridStep: null,
        settle: true,
      },
      'rotateComponents',
    );
  }

  /** Moves the selected components by a world-space offset in millimetres. */
  nudgeSelection(dx: number, dz: number): boolean {
    this.cancelOperation();
    const group = this.selectedGroup();
    if (!group || !Number.isFinite(dx) || !Number.isFinite(dz)) {
      return false;
    }
    return this.resolveGroup(
      group,
      {
        desired: new Matrix4().makeTranslation(dx, 0, dz),
        snapPins: this.ctx.settings.pinSnap,
        alignToHost: false,
        gridStep: null,
        settle: true,
      },
      'moveComponents',
    );
  }

  /**
   * Sets the transform of one component exactly as given (numeric input).
   * Pins stay seated only when the new pose is itself a valid seat.
   */
  transformComponent(componentId: string, transform: Transform3D): boolean {
    this.cancelOperation();
    const ctx = this.ctx;
    const component = ctx.getIndex().components.get(componentId);
    if (!component) {
      ctx.notify('error', 'error.COMPONENT_NOT_FOUND', { componentId }, 'COMPONENT_NOT_FOUND');
      return false;
    }
    const values = [
      transform.position.x,
      transform.position.y,
      transform.position.z,
      transform.rotation.x,
      transform.rotation.y,
      transform.rotation.z,
    ];
    if (!values.every((value) => Number.isFinite(value))) {
      ctx.notify('error', 'error.TRANSFORM_INVALID', { componentId: component.name }, 'TRANSFORM_INVALID');
      return false;
    }
    const definition = ctx.registry.get(component.definitionId);
    if (
      definition?.definition.placement.allowTilt === false &&
      (Math.abs(transform.rotation.x) > 1e-3 || Math.abs(transform.rotation.z) > 1e-3)
    ) {
      ctx.notify('warning', 'error.PLACEMENT_TILT_NOT_ALLOWED', { componentId: component.name }, 'PLACEMENT_TILT_NOT_ALLOWED');
      return false;
    }
    const group = buildMemberGroup(ctx, [componentId], componentId);
    if (isGroupProblem(group)) {
      ctx.notify('warning', `error.${group.code}`, { componentId: component.name, definitionId: component.definitionId }, group.code);
      return false;
    }
    const root = group.members.find((member) => member.id === componentId) as PlacementMember;
    const desired = composeTransform(transform).multiply(root.startMatrix.clone().invert());
    return this.resolveGroup(
      group,
      { desired, snapPins: true, seatRadius: 0.4, alignToHost: false, gridStep: null, settle: false },
      'transformComponent',
    );
  }

  /** Duplicates the selected components (and the wires between them) next to the originals. */
  duplicateSelection(): boolean {
    this.cancelOperation();
    const ctx = this.ctx;
    const index = ctx.getIndex();
    const project = ctx.getProject();
    const sourceIds = this.selection.components.filter((id) => index.components.has(id));
    if (sourceIds.length === 0) {
      return false;
    }
    const sourceSet = new Set(sourceIds);
    const idMap = new Map<string, string>();
    const members: PlacementMember[] = [];
    for (const id of sourceIds) {
      const pose = ctx.poses.get(id);
      if (!pose?.definition) {
        ctx.notify('warning', 'error.DEFINITION_NOT_FOUND', { definitionId: index.components.get(id)?.definitionId ?? id }, 'DEFINITION_NOT_FOUND');
        return false;
      }
      const copyId = ctx.idFactory('cmp');
      idMap.set(id, copyId);
      members.push({ id: copyId, definition: pose.definition, startMatrix: pose.base.clone(), isRoot: true });
    }

    const bounds = ctx.scene.getBoundsOf(sourceIds);
    const size = bounds.getSize(new Vector3());
    let result: PlacementResult | null = null;

    // A part that sits in a socket strip (a breadboard) is copied into the next free holes of
    // that strip: a copy that hovers above the board, connected to nothing, is not what a user
    // who duplicates a seated resistor asks for. The holes are looked for hole by hole (2.54 mm),
    // first along X to both sides, then along Z; only a pose that is a seat counts.
    const seatedOutside = sourceIds.some((id) => (index.components.get(id)?.contacts ?? []).some((contact) => !sourceSet.has(contact.target.componentId)));
    if (seatedOutside) {
      const pitch = 2.54;
      const clearX = Math.max(1, Math.ceil((size.x + 0.6) / pitch));
      const clearZ = Math.max(1, Math.ceil((size.z + 0.6) / pitch));
      const offsets: Array<[number, number]> = [];
      for (let step = 0; step <= 30; step += 1) {
        offsets.push([(clearX + step) * pitch, 0], [-(clearX + step) * pitch, 0]);
      }
      for (let step = 0; step <= 12; step += 1) {
        offsets.push([0, (clearZ + step) * pitch], [0, -(clearZ + step) * pitch]);
      }
      for (const [dx, dz] of offsets) {
        const candidate = ctx.resolver.resolve({
          members,
          primaryId: (members[0] as PlacementMember).id,
          desired: new Matrix4().makeTranslation(dx, 0, dz),
          snapPins: true,
          seatRadius: 0.6,
          alignToHost: false,
          gridStep: null,
          settle: false,
        });
        if (candidate.valid && candidate.snap === 'pins' && candidate.contacts.length > 0) {
          result = candidate;
          break;
        }
      }
    }

    // Otherwise - or when the strip has no free holes left - look for free space next to the
    // selection: first along +X, then in further rows along +Z.
    const stepX = size.x + 10;
    const stepZ = size.z + 10;
    search: for (let row = 0; result === null && row < 6; row += 1) {
      for (let column = row === 0 ? 1 : 0; column <= 8; column += 1) {
        const candidate = ctx.resolver.resolve({
          members,
          primaryId: (members[0] as PlacementMember).id,
          desired: new Matrix4().makeTranslation(column * stepX, 0, row * stepZ),
          snapPins: false,
          alignToHost: false,
          gridStep: ctx.settings.gridSnap ? ctx.settings.gridSize : null,
          settle: true,
        });
        if (candidate.valid) {
          result = candidate;
          break search;
        }
      }
    }
    if (!result) {
      ctx.notify('warning', 'message.noFreeSpace');
      return false;
    }
    const commands: EngineCommand[] = [];
    const reservedNames: string[] = [];
    const internalContacts: EngineCommand[] = [];
    for (const id of sourceIds) {
      const source = index.components.get(id) as ComponentInstance;
      const copyId = idMap.get(id) as string;
      const matrix = result.matrices.get(copyId) as Matrix4;
      const prefix = ctx.registry.get(source.definitionId)?.definition.designatorPrefix ?? 'X';
      const name = nextDesignator(project, prefix, reservedNames);
      reservedNames.push(name);
      const copy: ComponentInstance = {
        id: copyId,
        definitionId: source.definitionId,
        name,
        transform: decomposeTransform(matrix),
      };
      if (source.properties) {
        copy.properties = { ...source.properties };
      }
      if (source.links) {
        copy.links = { ...source.links };
      }
      commands.push({ type: 'component.add', component: copy });
      // Seats between two duplicated components are kept; seats in other hosts are not.
      for (const contact of source.contacts ?? []) {
        const hostCopy = idMap.get(contact.target.componentId);
        if (hostCopy) {
          internalContacts.push({
            type: 'pin.connect',
            pin: { componentId: copyId, pinId: contact.pinId },
            target: { componentId: hostCopy, pinId: contact.target.pinId },
          });
        }
      }
    }
    commands.push(...internalContacts);
    // The seats the copies were put into: their pins are connected to the holes they sit in.
    for (const contact of result.contacts) {
      commands.push({ type: 'pin.connect', pin: contact.pin, target: contact.target });
    }

    const point = new Vector3();
    const wireIds: string[] = [];
    for (const wire of project.wires) {
      const startId = wire.start.pin?.componentId;
      const endId = wire.end.pin?.componentId;
      if (!wire.start.pin || !wire.end.pin || !startId || !endId || !sourceSet.has(startId) || !sourceSet.has(endId)) {
        continue;
      }
      const points: Vec3[] = wire.route.points.map((routePoint) => {
        point.set(routePoint.x, routePoint.y, routePoint.z).applyMatrix4(result.delta);
        return { x: roundLength(point.x), y: roundLength(point.y), z: roundLength(point.z) };
      });
      const copy: Wire = {
        id: ctx.idFactory('wire'),
        start: { pin: { componentId: idMap.get(startId) as string, pinId: wire.start.pin.pinId } },
        end: { pin: { componentId: idMap.get(endId) as string, pinId: wire.end.pin.pinId } },
        netId: null,
        color: wire.color,
        route: { points, curvature: wire.route.curvature },
      };
      if (wire.diameter !== undefined) {
        copy.diameter = wire.diameter;
      }
      wireIds.push(copy.id);
      commands.push({ type: 'wire.add', wire: copy });
    }

    const applied = ctx.emitBatch('duplicateSelection', commands);
    if (applied) {
      this.setSelection({ components: Array.from(idMap.values()), wires: wireIds });
    }
    return applied;
  }

  // -------------------------------------------------------------------------------------------
  // Wire actions
  // -------------------------------------------------------------------------------------------

  /**
   * Sets the wire colour ("Kablo Rengi") for new wires, for the wire under construction and -
   * unless `applyToSelection` is false - for the selected wires. "auto" colours new wires by
   * what they carry: supply red, ground black, every signal its own colour.
   */
  setWireColor(color: string, applyToSelection = true): boolean {
    const automatic = color === AUTOMATIC_WIRE_COLOR;
    if (!automatic && !WIRE_COLOR_PATTERN.test(color)) {
      this.ctx.notify('error', 'error.WIRE_COLOR_INVALID', { wireId: '-', color: String(color).slice(0, 16) }, 'WIRE_COLOR_INVALID');
      return false;
    }
    this.ctx.settings.wireColor = color;
    if (this.operation instanceof WireDraftOperation) {
      this.operation.setColor(color);
    }
    // "auto" describes how the next wires are coloured; wires that exist keep their colour.
    if (!applyToSelection || automatic) {
      return true;
    }
    const index = this.ctx.getIndex();
    const commands: EngineCommand[] = [];
    for (const wireId of this.selection.wires) {
      const wire = index.wires.get(wireId);
      if (wire && wire.color.toLowerCase() !== color.toLowerCase()) {
        commands.push({ type: 'wire.update', wireId, patch: { color } });
      }
    }
    if (commands.length > 0) {
      this.ctx.emitBatch('recolorWire', commands);
    }
    return true;
  }

  /** Changes the curvature (slack) of a wire, 0 .. 1. */
  setWireCurvature(wireId: string, curvature: number): boolean {
    const wire = this.ctx.getIndex().wires.get(wireId);
    if (!wire || !Number.isFinite(curvature)) {
      return false;
    }
    const value = Math.min(1, Math.max(0, curvature));
    if (Math.abs(value - wire.route.curvature) < 1e-6) {
      return false;
    }
    return this.ctx.emitBatch('editWireRoute', [
      { type: 'wire.update', wireId, patch: { route: { ...wire.route, curvature: value } } },
    ]);
  }

  /** Inserts a routing point into span `spanIndex` of a wire. */
  insertRoutePoint(wireId: string, spanIndex: number, position: Vec3): boolean {
    const wire = this.ctx.getIndex().wires.get(wireId);
    if (!wire) {
      return false;
    }
    if (wire.route.points.length >= MAX_ROUTE_POINTS) {
      this.ctx.notify('warning', 'message.routePointLimit', { limit: MAX_ROUTE_POINTS });
      return false;
    }
    const insertAt = Math.min(Math.max(0, Math.floor(spanIndex)), wire.route.points.length);
    const points = wire.route.points.map((point) => ({ ...point }));
    points.splice(insertAt, 0, {
      x: roundLength(position.x),
      y: roundLength(Math.max(position.y, 1.5)),
      z: roundLength(position.z),
    });
    const applied = this.ctx.emitBatch('editWireRoute', [
      { type: 'wire.update', wireId, patch: { route: { ...wire.route, points } } },
    ]);
    if (applied) {
      this.setActiveRoutePoint(insertAt);
    }
    return applied;
  }

  removeRoutePoint(wireId: string, pointIndex: number): boolean {
    const wire = this.ctx.getIndex().wires.get(wireId);
    if (!wire || pointIndex < 0 || pointIndex >= wire.route.points.length) {
      return false;
    }
    const points = wire.route.points.filter((_point, index) => index !== pointIndex);
    this.activeRoutePoint = null;
    return this.ctx.emitBatch('editWireRoute', [
      { type: 'wire.update', wireId, patch: { route: { ...wire.route, points } } },
    ]);
  }

  /** Pulls one end of a wire off its connection point and leaves it lying next to it. */
  disconnectWireEnd(wireId: string, end: WireEndName): boolean {
    const wire = this.ctx.getIndex().wires.get(wireId);
    if (!wire || !wire[end].pin) {
      return false;
    }
    const wires = this.ctx.scene.wires;
    const position = wires.getEndPosition(wireId, end);
    const other = wires.getEndPosition(wireId, end === 'start' ? 'end' : 'start');
    if (!position || !other) {
      return false;
    }
    const away = new Vector3(position.x - other.x, 0, position.z - other.z);
    if (away.lengthSq() < 1e-6) {
      away.set(1, 0, 0);
    }
    away.normalize().multiplyScalar(14);
    this.activeRoutePoint = null;
    const loose: WireEndpoint = {
      pin: null,
      position: {
        x: roundLength(position.x + away.x),
        y: LOOSE_END_HEIGHT,
        z: roundLength(position.z + away.z),
      },
    };
    return this.ctx.emitBatch('disconnectWire', [
      { type: 'wire.update', wireId, patch: end === 'start' ? { start: loose } : { end: loose } },
    ]);
  }

  // -------------------------------------------------------------------------------------------
  // Engine callbacks
  // -------------------------------------------------------------------------------------------

  /** Called after a new project snapshot was rendered. */
  onProjectChanged(): void {
    const index = this.ctx.getIndex();
    const pruned: SelectionState = {
      components: this.selection.components.filter((id) => index.components.has(id)),
      wires: this.selection.wires.filter((id) => index.wires.has(id)),
    };
    if (!sameSelection(pruned, this.selection)) {
      this.selection = pruned;
      this.activeRoutePoint = null;
      this.ctx.events.selectionChanged(this.getSelection());
    }
    const wire = this.editableWire();
    if (this.activeRoutePoint !== null && (!wire || this.activeRoutePoint >= wire.route.points.length)) {
      this.activeRoutePoint = null;
    }
    if (this.hover) {
      const stale =
        (this.hover.kind === 'component' && !index.components.has(this.hover.componentId)) ||
        (this.hover.kind === 'wire' && !index.wires.has(this.hover.wireId)) ||
        (this.hover.kind === 'pin' && !index.components.has(this.hover.pin.componentId));
      if (stale) {
        this.hover = null;
        this.setMarkers('pin', []);
        this.ctx.setHoverLabel(null);
        this.ctx.events.hoverChanged(null);
      }
    }
    this.refreshHighlights();
    this.refreshHandles();
  }

  dispose(): void {
    this.cancelOperation();
    this.markerSources.clear();
    this.handles = [];
  }
}
