/**
 * Typed editing commands.
 *
 * The editors never mutate a project. Every user action is expressed as an
 * `EditCommand` (usually a `batch`) and emitted to the host application, which
 * owns the authoritative project state and the undo stack. `applyCommand`
 * (see ./applyCommand.ts) is the reference reducer and also returns the inverse
 * command, which is what makes undo/redo integration possible.
 *
 * Commands are plain JSON: they can be logged, sent over IPC and replayed.
 */
import type {
  ComponentInstance,
  DesignRules,
  Id,
  Net,
  PcbBoard,
  PcbBoardCutout,
  PcbFootprintInstance,
  PcbGraphicLine,
  PcbHole,
  PcbStackup,
  PcbSyncState,
  PcbText,
  PcbTrack,
  PcbVia,
  PcbZone,
  SchematicJunction,
  SchematicNetLabel,
  SchematicNoConnect,
  SchematicPowerPort,
  SchematicSettings,
  SchematicSheet,
  SchematicSymbolInstance,
  SchematicText,
  SchematicWire,
} from './types';

export interface SchematicItemMap {
  symbol: SchematicSymbolInstance;
  wire: SchematicWire;
  junction: SchematicJunction;
  label: SchematicNetLabel;
  port: SchematicPowerPort;
  text: SchematicText;
  noConnect: SchematicNoConnect;
}
export type SchematicItemKind = keyof SchematicItemMap;

export interface PcbItemMap {
  footprint: PcbFootprintInstance;
  track: PcbTrack;
  via: PcbVia;
  zone: PcbZone;
  hole: PcbHole;
  pcbText: PcbText;
  graphic: PcbGraphicLine;
  cutout: PcbBoardCutout;
}
export type PcbItemKind = keyof PcbItemMap;

export const SCHEMATIC_ITEM_KINDS: readonly SchematicItemKind[] = [
  'symbol',
  'wire',
  'junction',
  'label',
  'port',
  'text',
  'noConnect',
];

export const PCB_ITEM_KINDS: readonly PcbItemKind[] = [
  'footprint',
  'track',
  'via',
  'zone',
  'hole',
  'pcbText',
  'graphic',
  'cutout',
];

export type SchematicItemAddCommand = {
  [K in SchematicItemKind]: {
    type: 'schematic.item.add';
    sheetId: Id;
    kind: K;
    item: SchematicItemMap[K];
    /** Insert position; appended when omitted. */
    index?: number;
  };
}[SchematicItemKind];

export interface SchematicItemRemoveCommand {
  type: 'schematic.item.remove';
  sheetId: Id;
  kind: SchematicItemKind;
  id: Id;
}

export type SchematicItemUpdateCommand = {
  [K in SchematicItemKind]: {
    type: 'schematic.item.update';
    sheetId: Id;
    kind: K;
    id: Id;
    changes: Partial<SchematicItemMap[K]>;
    /** Optional property names to delete (JSON cannot carry `undefined`). */
    unset?: string[];
  };
}[SchematicItemKind];

export type PcbItemAddCommand = {
  [K in PcbItemKind]: {
    type: 'pcb.item.add';
    kind: K;
    item: PcbItemMap[K];
    index?: number;
  };
}[PcbItemKind];

export interface PcbItemRemoveCommand {
  type: 'pcb.item.remove';
  kind: PcbItemKind;
  id: Id;
}

export type PcbItemUpdateCommand = {
  [K in PcbItemKind]: {
    type: 'pcb.item.update';
    kind: K;
    id: Id;
    changes: Partial<PcbItemMap[K]>;
    unset?: string[];
  };
}[PcbItemKind];

export interface BatchCommand {
  type: 'batch';
  /** Short Turkish description shown in undo/redo menus. */
  label: string;
  commands: EditCommand[];
}

export type EditCommand =
  | { type: 'project.rename'; name: string }
  | { type: 'component.add'; component: ComponentInstance; index?: number }
  | { type: 'component.remove'; componentId: Id }
  | { type: 'component.update'; componentId: Id; changes: Partial<ComponentInstance>; unset?: string[] }
  | { type: 'nets.replace'; nets: Net[] }
  | { type: 'schematic.sheet.add'; sheet: SchematicSheet; index?: number }
  | { type: 'schematic.sheet.remove'; sheetId: Id }
  | { type: 'schematic.sheet.update'; sheetId: Id; changes: Partial<Pick<SchematicSheet, 'name' | 'width' | 'height'>> }
  | { type: 'schematic.settings.set'; settings: SchematicSettings }
  | SchematicItemAddCommand
  | SchematicItemRemoveCommand
  | SchematicItemUpdateCommand
  | { type: 'pcb.board.set'; board: PcbBoard }
  | { type: 'pcb.rules.set'; rules: DesignRules }
  | { type: 'pcb.stackup.set'; stackup: PcbStackup }
  | { type: 'pcb.sync.set'; sync: PcbSyncState | null }
  | PcbItemAddCommand
  | PcbItemRemoveCommand
  | PcbItemUpdateCommand
  | BatchCommand;

export type EditCommandType = EditCommand['type'];

export function batch(label: string, commands: EditCommand[]): BatchCommand {
  return { type: 'batch', label, commands };
}

/** True when the command (or any nested command) would change something. */
export function isEmptyCommand(command: EditCommand): boolean {
  return command.type === 'batch' && command.commands.every((child) => isEmptyCommand(child));
}

/** Depth-first list of the leaf commands of a (possibly nested) command. */
export function flattenCommand(command: EditCommand): EditCommand[] {
  if (command.type !== 'batch') {
    return [command];
  }
  const leaves: EditCommand[] = [];
  for (const child of command.commands) {
    leaves.push(...flattenCommand(child));
  }
  return leaves;
}

/** Whether the command touches the schematic, the PCB or the shared connectivity. */
export function commandScope(command: EditCommand): { schematic: boolean; pcb: boolean; connectivity: boolean } {
  const scope = { schematic: false, pcb: false, connectivity: false };
  for (const leaf of flattenCommand(command)) {
    if (leaf.type.startsWith('schematic.')) {
      scope.schematic = true;
    } else if (leaf.type.startsWith('pcb.')) {
      scope.pcb = true;
    } else if (leaf.type === 'nets.replace' || leaf.type.startsWith('component.')) {
      scope.connectivity = true;
    }
  }
  return scope;
}
