import type {
  ComponentInstance,
  Engine3DSettings,
  PinReference,
  Transform3D,
  Wire,
  WireEndpoint,
  WireRoute,
} from '../shared/contract';

/**
 * Typed edit commands emitted by the 3D engine.
 *
 * The engine never mutates the project itself. Every user edit is described by a
 * {@link CommandBatch} that the host (the core application) validates and applies to the
 * authoritative project document, after which it hands the new snapshot back to the engine.
 * One batch is one undo step.
 */

export const ENGINE3D_MODULE_ID = '@notreda/engine3d';

export interface ComponentAddCommand {
  type: 'component.add';
  component: ComponentInstance;
}

/** Removes a component. Wires attached to it and contacts referencing it are removed as well. */
export interface ComponentRemoveCommand {
  type: 'component.remove';
  componentId: string;
}

export interface ComponentTransformCommand {
  type: 'component.transform';
  componentId: string;
  transform: Transform3D;
}

export interface ComponentUpdateCommand {
  type: 'component.update';
  componentId: string;
  patch: {
    name?: string;
    properties?: Record<string, unknown>;
    links?: Record<string, boolean>;
    locked?: boolean;
  };
}

/** Seats pin `pin` (plug side) in pin `target` (socket side). */
export interface PinConnectCommand {
  type: 'pin.connect';
  pin: PinReference;
  target: PinReference;
}

export interface PinDisconnectCommand {
  type: 'pin.disconnect';
  pin: PinReference;
  target: PinReference;
}

export interface WireAddCommand {
  type: 'wire.add';
  wire: Wire;
}

export interface WireRemoveCommand {
  type: 'wire.remove';
  wireId: string;
}

export interface WireUpdateCommand {
  type: 'wire.update';
  wireId: string;
  patch: {
    start?: WireEndpoint;
    end?: WireEndpoint;
    color?: string;
    route?: WireRoute;
    diameter?: number;
    name?: string;
  };
}

export interface NetRenameCommand {
  type: 'net.rename';
  netId: string;
  name: string;
}

/** Updates 3D workspace settings (camera, grid). Usually sent in a non-undoable batch. */
export interface SettingsUpdateCommand {
  type: 'settings.update';
  patch: Engine3DSettings;
}

export type EngineCommand =
  | ComponentAddCommand
  | ComponentRemoveCommand
  | ComponentTransformCommand
  | ComponentUpdateCommand
  | PinConnectCommand
  | PinDisconnectCommand
  | WireAddCommand
  | WireRemoveCommand
  | WireUpdateCommand
  | NetRenameCommand
  | SettingsUpdateCommand;

export type EngineCommandType = EngineCommand['type'];

export const ENGINE_COMMAND_TYPES: readonly EngineCommandType[] = [
  'component.add',
  'component.remove',
  'component.transform',
  'component.update',
  'pin.connect',
  'pin.disconnect',
  'wire.add',
  'wire.remove',
  'wire.update',
  'net.rename',
  'settings.update',
];

/** User action identifiers. Localized through the `action.<name>` message keys. */
export type CommandAction =
  | 'addComponent'
  | 'removeSelection'
  | 'moveComponents'
  | 'rotateComponents'
  | 'duplicateSelection'
  | 'transformComponent'
  | 'updateComponent'
  | 'operateControl'
  | 'addWire'
  | 'removeWire'
  | 'editWireRoute'
  | 'recolorWire'
  | 'reconnectWire'
  | 'disconnectWire'
  | 'renameNet'
  | 'updateSettings';

export interface CommandBatch {
  /** Unique ID of this batch. */
  id: string;
  /** Module that produced the batch. */
  origin: string;
  /** Machine readable description of the user action. */
  action: CommandAction;
  /** Localized description of the user action (current engine locale). */
  label: string;
  /** Commands in the order in which they must be applied. All or nothing. */
  commands: EngineCommand[];
  /** False for view-only changes that must not create an undo step. */
  undoable: boolean;
  /**
   * Batches with the same key that follow each other closely belong to one gesture (a knob that
   * is being turned): a host with an undo history may record them as a single step.
   */
  coalesceKey?: string;
  /** Creation time, milliseconds since the Unix epoch. */
  timestamp: number;
}

/** Commands that can change which pins are electrically common. */
export function affectsConnectivity(command: EngineCommand): boolean {
  switch (command.type) {
    case 'component.add':
      return (command.component.contacts?.length ?? 0) > 0;
    case 'component.remove':
    case 'pin.connect':
    case 'pin.disconnect':
    case 'wire.add':
    case 'wire.remove':
      return true;
    case 'wire.update':
      return command.patch.start !== undefined || command.patch.end !== undefined;
    case 'component.update':
      return command.patch.links !== undefined;
    default:
      return false;
  }
}
