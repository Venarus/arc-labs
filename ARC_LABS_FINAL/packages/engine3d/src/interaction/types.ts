import type { Vector3 } from 'three';
import type { CameraController } from '../camera/CameraController';
import type { ComponentRegistry } from '../components/ComponentRegistry';
import type { InstancePoseStore } from '../components/InstancePoseStore';
import type { ProjectIndex } from '../connectivity/ProjectIndex';
import type { SceneController } from '../engine/SceneController';
import type { CommandAction, EngineCommand } from '../integration/commands';
import type { I18n, MessageKey } from '../locales/I18n';
import type { Marker } from '../rendering/MarkerLayer';
import type { LabelTone } from '../rendering/OverlayLayer';
import type { PinReference, Project } from '../shared/contract';
import type { EngineErrorCode, MessageParams } from '../shared/errors';
import type { IdFactory } from '../shared/ids';
import type { Picker } from './Picker';
import type { PlacementResolver } from './placementResolver';

/** Pointer state in viewport coordinates, independent of the DOM. */
export interface PointerInfo {
  /** Position in CSS pixels relative to the top-left corner of the viewport. */
  x: number;
  y: number;
  /** Normalized device coordinates, -1 .. 1, +Y up. */
  ndcX: number;
  ndcY: number;
  /** 0 = primary, 1 = middle, 2 = secondary. */
  button: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

export interface KeyInfo {
  /** `KeyboardEvent.key`. */
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  repeat?: boolean;
}

/**
 * "select", "move", "rotate" and "wire" edit the project. "pan" and "orbit" are navigation
 * tools: while one of them is active the primary mouse button moves the camera (the right and
 * middle buttons navigate with every tool).
 */
export type ToolId = 'select' | 'move' | 'rotate' | 'wire' | 'pan' | 'orbit';

export const TOOL_IDS: readonly ToolId[] = ['select', 'move', 'rotate', 'wire', 'pan', 'orbit'];

export const NAVIGATION_TOOL_IDS: readonly ToolId[] = ['pan', 'orbit'];

export function isNavigationTool(tool: ToolId): tool is 'pan' | 'orbit' {
  return tool === 'pan' || tool === 'orbit';
}

export interface SelectionState {
  components: string[];
  wires: string[];
}

export type HoverTarget =
  | { kind: 'component'; componentId: string }
  | { kind: 'wire'; wireId: string }
  | { kind: 'pin'; pin: PinReference; compatible: boolean; reason: EngineErrorCode | null }
  | null;

/** What was clicked with the secondary button, and where in the view (pixels from its top left corner). */
export interface ContextMenuRequest {
  target: { kind: 'component'; componentId: string } | { kind: 'wire'; wireId: string } | { kind: 'prop'; propId: string } | null;
  x: number;
  y: number;
}

export type OperationKind = 'move' | 'rotate' | 'marquee' | 'placement' | 'wire-draft' | 'wire-handle' | 'control' | 'prop';

/** State of the wire that is currently being constructed, for user interface panels. */
export interface WireDraftState {
  start: PinReference;
  routePointCount: number;
  color: string;
}

export type MessageLevel = 'info' | 'warning' | 'error';

export interface InteractionSettings {
  /** Snap freely placed components to the grid. */
  gridSnap: boolean;
  /** Grid step in millimetres. */
  gridSize: number;
  /** Seat component pins in compatible sockets while dragging. */
  pinSnap: boolean;
  /** Angle step in degrees while dragging with the rotate tool. */
  rotationDragStep: number;
  /** Colour of newly created wires ("#rrggbb"). */
  wireColor: string;
  /** Curvature of newly created wires, 0 .. 1. */
  wireCurvature: number;
  /** Outer diameter of newly created wires in millimetres. */
  wireDiameter: number;
  /** Height above the work surface of routing points added while drawing a wire. */
  routingHeight: number;
  /**
   * Let the keys S, T, D and K switch tools. A host application that shows the active tool in
   * its own toolbar turns this off, so that the tool can only change through `setTool`.
   */
  toolShortcuts: boolean;
}

export interface HoverLabel {
  text: string;
  position: Vector3;
  tone: LabelTone;
}

export interface InteractionEvents {
  selectionChanged(selection: SelectionState): void;
  hoverChanged(hover: HoverTarget): void;
  toolChanged(tool: ToolId): void;
  operationChanged(kind: OperationKind | null): void;
  wireDraftChanged(draft: WireDraftState | null): void;
  /** The secondary button was clicked on something that is not in the middle of an operation. */
  menuRequested(request: ContextMenuRequest): void;
}

/** Services the interaction layer needs from the engine. */
export interface InteractionContext {
  readonly camera: CameraController;
  readonly poses: InstancePoseStore;
  readonly registry: ComponentRegistry;
  readonly scene: SceneController;
  readonly picker: Picker;
  readonly resolver: PlacementResolver;
  readonly i18n: I18n;
  readonly settings: InteractionSettings;
  readonly idFactory: IdFactory;
  readonly events: InteractionEvents;
  getProject(): Project;
  getIndex(): ProjectIndex;
  /**
   * Hands a batch of commands to the host.
   * @returns true when the host applied it synchronously (a new snapshot was rendered).
   */
  emitBatch(action: CommandAction, commands: EngineCommand[], options?: { coalesceKey?: string }): boolean;
  notify(level: MessageLevel, key: MessageKey, params?: MessageParams, code?: EngineErrorCode): void;
  requestRender(): void;
  requestHistory(kind: 'undo' | 'redo'): void;
  setCursor(cursor: string): void;
  setMarquee(rect: { left: number; top: number; right: number; bottom: number } | null): void;
  setHoverLabel(label: HoverLabel | null): void;
}

/** An interactive operation in progress (drag or modal). */
export interface Operation {
  readonly kind: OperationKind;
  /** Modal operations stay active between clicks (placement, wire construction). */
  readonly modal: boolean;
  pointerDown?(pointer: PointerInfo): void;
  pointerMove(pointer: PointerInfo): void;
  pointerUp(pointer: PointerInfo): void;
  /** Returns true when the key was consumed. */
  keyDown?(key: KeyInfo): boolean;
  /** Secondary click. Returns true when it was consumed. */
  contextClick?(pointer: PointerInfo): boolean;
  /** Aborts the operation and removes every preview. Must be idempotent. */
  cancel(): void;
  /** True once the operation has completed or was cancelled. */
  readonly finished: boolean;
}

/** Callbacks an operation uses to give feedback through the interaction controller. */
export interface OperationHost {
  readonly ctx: InteractionContext;
  /** Replaces the markers of one named source ("snap", "pin", "wire-start", "handles"). */
  setMarkers(source: string, markers: readonly Marker[]): void;
  /** Shows components as "cannot be placed here" (null clears the feedback). */
  setInvalidComponents(ids: ReadonlySet<string> | null): void;
  getSelection(): SelectionState;
  setSelection(selection: SelectionState): void;
  /** Index of the routing point that is active for keyboard editing, per selected wire. */
  setActiveRoutePoint(index: number | null): void;
  /** Reports what is under the pointer. Emits `hoverChange` when it differs from the last report. */
  setHover(target: HoverTarget): void;
}

export const DRAG_THRESHOLD_PX = 4;
