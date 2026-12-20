/**
 * Reference reducer for EditCommand.
 *
 * Pure: the input project is never mutated; untouched branches are shared with
 * the result (structural sharing), which is what lets the renderers and the 3D
 * viewer skip work for parts of the project that did not change.
 *
 * Returns the inverse command so the host can implement undo/redo.
 */
import type { EditCommand, PcbItemKind, SchematicItemKind } from './commands';
import { ModuleError } from './errors';
import type { PcbDocument, Project, SchematicDocument, SchematicSheet } from './types';

export interface ApplyResult {
  project: Project;
  inverse: EditCommand;
}

interface Identified {
  id: string;
}

type SheetCollectionKey = 'symbols' | 'wires' | 'junctions' | 'labels' | 'powerPorts' | 'texts' | 'noConnects';
type PcbCollectionKey = 'footprints' | 'tracks' | 'vias' | 'zones' | 'holes' | 'texts' | 'graphics';

export const SHEET_COLLECTION: Record<SchematicItemKind, SheetCollectionKey> = {
  symbol: 'symbols',
  wire: 'wires',
  junction: 'junctions',
  label: 'labels',
  port: 'powerPorts',
  text: 'texts',
  noConnect: 'noConnects',
};

export const PCB_COLLECTION: Record<Exclude<PcbItemKind, 'cutout'>, PcbCollectionKey> = {
  footprint: 'footprints',
  track: 'tracks',
  via: 'vias',
  zone: 'zones',
  hole: 'holes',
  pcbText: 'texts',
  graphic: 'graphics',
};

function fail(message: string, details?: unknown): never {
  throw new ModuleError('INVALID_COMMAND', message, details);
}

/** Mutable working copy with copy-on-first-write bookkeeping. */
class Draft {
  project: Project;
  private readonly owned = new WeakSet<object>();

  constructor(project: Project) {
    this.project = { ...project };
    this.owned.add(this.project);
  }

  private own<T extends object>(value: T): { value: T; copied: boolean } {
    if (this.owned.has(value)) {
      return { value, copied: false };
    }
    const copy = (Array.isArray(value) ? value.slice() : { ...value }) as T;
    this.owned.add(copy);
    return { value: copy, copied: true };
  }

  components(): Project['components'] {
    const result = this.own(this.project.components);
    this.project.components = result.value;
    return result.value;
  }

  schematic(): SchematicDocument {
    const result = this.own(this.project.schematic);
    this.project.schematic = result.value;
    return result.value;
  }

  sheets(): SchematicSheet[] {
    const schematic = this.schematic();
    const result = this.own(schematic.sheets);
    schematic.sheets = result.value;
    return result.value;
  }

  sheet(sheetId: string): SchematicSheet {
    const sheets = this.sheets();
    const index = sheets.findIndex((sheet) => sheet.id === sheetId);
    const found = sheets[index];
    if (!found) {
      return fail(`Unknown schematic sheet "${sheetId}"`);
    }
    const result = this.own(found);
    sheets[index] = result.value;
    return result.value;
  }

  sheetCollection(sheetId: string, kind: SchematicItemKind): Identified[] {
    const sheet = this.sheet(sheetId);
    const key = SHEET_COLLECTION[kind];
    const result = this.own(sheet[key] as Identified[]);
    (sheet as unknown as Record<string, Identified[]>)[key] = result.value;
    return result.value;
  }

  pcb(): PcbDocument {
    const result = this.own(this.project.pcb);
    this.project.pcb = result.value;
    return result.value;
  }

  pcbCollection(kind: PcbItemKind): Identified[] {
    const pcb = this.pcb();
    if (kind === 'cutout') {
      const board = this.own(pcb.board);
      pcb.board = board.value;
      const cutouts = this.own(board.value.cutouts);
      board.value.cutouts = cutouts.value;
      return cutouts.value;
    }
    const key = PCB_COLLECTION[kind];
    const result = this.own(pcb[key] as Identified[]);
    (pcb as unknown as Record<string, Identified[]>)[key] = result.value;
    return result.value;
  }
}

function insertItem(list: Identified[], item: Identified, index: number | undefined, what: string): void {
  if (!item || typeof item.id !== 'string' || item.id === '') {
    fail(`${what}: item has no id`);
  }
  if (list.some((entry) => entry.id === item.id)) {
    fail(`${what}: duplicate id "${item.id}"`);
  }
  if (index === undefined || index < 0 || index >= list.length) {
    list.push(item);
  } else {
    list.splice(index, 0, item);
  }
}

function removeItem(list: Identified[], id: string, what: string): { item: Identified; index: number } {
  const index = list.findIndex((entry) => entry.id === id);
  const item = list[index];
  if (!item) {
    return fail(`${what}: unknown id "${id}"`);
  }
  list.splice(index, 1);
  return { item, index };
}

function updateItem(
  list: Identified[],
  id: string,
  changes: Record<string, unknown>,
  unset: string[] | undefined,
  what: string,
): { changes: Record<string, unknown>; unset: string[] } {
  const index = list.findIndex((entry) => entry.id === id);
  const current = list[index] as (Identified & Record<string, unknown>) | undefined;
  if (!current) {
    return fail(`${what}: unknown id "${id}"`);
  }
  if ('id' in changes && changes.id !== id) {
    fail(`${what}: the id of "${id}" cannot be changed`);
  }
  const previousChanges: Record<string, unknown> = {};
  const previousUnset: string[] = [];
  const next: Identified & Record<string, unknown> = { ...current };
  for (const key of Object.keys(changes)) {
    if (key in current && current[key] !== undefined) {
      previousChanges[key] = current[key];
    } else {
      previousUnset.push(key);
    }
    next[key] = changes[key];
  }
  for (const key of unset ?? []) {
    if (key === 'id') {
      fail(`${what}: the id of "${id}" cannot be removed`);
    }
    if (key in current && current[key] !== undefined) {
      previousChanges[key] = current[key];
    }
    delete next[key];
  }
  list[index] = next;
  return { changes: previousChanges, unset: previousUnset };
}

function applyLeaf(draft: Draft, command: EditCommand): EditCommand {
  switch (command.type) {
    case 'batch': {
      const inverses: EditCommand[] = [];
      for (const child of command.commands) {
        inverses.push(applyLeaf(draft, child));
      }
      inverses.reverse();
      return { type: 'batch', label: command.label, commands: inverses };
    }
    case 'project.rename': {
      const previous = draft.project.name;
      draft.project.name = command.name;
      return { type: 'project.rename', name: previous };
    }
    case 'component.add': {
      insertItem(draft.components(), command.component, command.index, 'component.add');
      return { type: 'component.remove', componentId: command.component.id };
    }
    case 'component.remove': {
      const removed = removeItem(draft.components(), command.componentId, 'component.remove');
      return {
        type: 'component.add',
        component: removed.item as Project['components'][number],
        index: removed.index,
      };
    }
    case 'component.update': {
      const previous = updateItem(
        draft.components(),
        command.componentId,
        command.changes as Record<string, unknown>,
        command.unset,
        'component.update',
      );
      return {
        type: 'component.update',
        componentId: command.componentId,
        changes: previous.changes,
        unset: previous.unset,
      };
    }
    case 'nets.replace': {
      const previous = draft.project.nets;
      draft.project.nets = command.nets;
      return { type: 'nets.replace', nets: previous };
    }
    case 'schematic.sheet.add': {
      insertItem(draft.sheets(), command.sheet, command.index, 'schematic.sheet.add');
      return { type: 'schematic.sheet.remove', sheetId: command.sheet.id };
    }
    case 'schematic.sheet.remove': {
      const sheets = draft.sheets();
      if (sheets.length <= 1) {
        fail('schematic.sheet.remove: a schematic needs at least one sheet');
      }
      const removed = removeItem(sheets, command.sheetId, 'schematic.sheet.remove');
      return { type: 'schematic.sheet.add', sheet: removed.item as SchematicSheet, index: removed.index };
    }
    case 'schematic.sheet.update': {
      const previous = updateItem(
        draft.sheets(),
        command.sheetId,
        command.changes as Record<string, unknown>,
        undefined,
        'schematic.sheet.update',
      );
      return { type: 'schematic.sheet.update', sheetId: command.sheetId, changes: previous.changes };
    }
    case 'schematic.settings.set': {
      const schematic = draft.schematic();
      const previous = schematic.settings;
      schematic.settings = command.settings;
      return { type: 'schematic.settings.set', settings: previous };
    }
    case 'schematic.item.add': {
      insertItem(
        draft.sheetCollection(command.sheetId, command.kind),
        command.item,
        command.index,
        `schematic.item.add(${command.kind})`,
      );
      return { type: 'schematic.item.remove', sheetId: command.sheetId, kind: command.kind, id: command.item.id };
    }
    case 'schematic.item.remove': {
      const removed = removeItem(
        draft.sheetCollection(command.sheetId, command.kind),
        command.id,
        `schematic.item.remove(${command.kind})`,
      );
      return {
        type: 'schematic.item.add',
        sheetId: command.sheetId,
        kind: command.kind,
        item: removed.item,
        index: removed.index,
      } as EditCommand;
    }
    case 'schematic.item.update': {
      const previous = updateItem(
        draft.sheetCollection(command.sheetId, command.kind),
        command.id,
        command.changes as Record<string, unknown>,
        command.unset,
        `schematic.item.update(${command.kind})`,
      );
      return {
        type: 'schematic.item.update',
        sheetId: command.sheetId,
        kind: command.kind,
        id: command.id,
        changes: previous.changes,
        unset: previous.unset,
      } as EditCommand;
    }
    case 'pcb.board.set': {
      const pcb = draft.pcb();
      const previous = pcb.board;
      pcb.board = command.board;
      return { type: 'pcb.board.set', board: previous };
    }
    case 'pcb.rules.set': {
      const pcb = draft.pcb();
      const previous = pcb.rules;
      pcb.rules = command.rules;
      return { type: 'pcb.rules.set', rules: previous };
    }
    case 'pcb.stackup.set': {
      const pcb = draft.pcb();
      const previous = pcb.stackup;
      pcb.stackup = command.stackup;
      return { type: 'pcb.stackup.set', stackup: previous };
    }
    case 'pcb.sync.set': {
      const pcb = draft.pcb();
      const previous = pcb.sync ?? null;
      if (command.sync === null) {
        delete pcb.sync;
      } else {
        pcb.sync = command.sync;
      }
      return { type: 'pcb.sync.set', sync: previous };
    }
    case 'pcb.item.add': {
      insertItem(draft.pcbCollection(command.kind), command.item, command.index, `pcb.item.add(${command.kind})`);
      return { type: 'pcb.item.remove', kind: command.kind, id: command.item.id };
    }
    case 'pcb.item.remove': {
      const removed = removeItem(draft.pcbCollection(command.kind), command.id, `pcb.item.remove(${command.kind})`);
      return { type: 'pcb.item.add', kind: command.kind, item: removed.item, index: removed.index } as EditCommand;
    }
    case 'pcb.item.update': {
      const previous = updateItem(
        draft.pcbCollection(command.kind),
        command.id,
        command.changes as Record<string, unknown>,
        command.unset,
        `pcb.item.update(${command.kind})`,
      );
      return {
        type: 'pcb.item.update',
        kind: command.kind,
        id: command.id,
        changes: previous.changes,
        unset: previous.unset,
      } as EditCommand;
    }
    default: {
      const unknown = command as { type?: unknown };
      return fail(`Unknown command type "${String(unknown.type)}"`);
    }
  }
}

/**
 * Applies a command to a project snapshot.
 * Throws ModuleError('INVALID_COMMAND') and leaves the input untouched when the
 * command references unknown objects or would create duplicate identifiers.
 */
export function applyCommand(project: Project, command: EditCommand): ApplyResult {
  const draft = new Draft(project);
  const inverse = applyLeaf(draft, command);
  return { project: draft.project, inverse };
}

/** Applies several commands in order and returns only the resulting project. */
export function applyCommands(project: Project, commands: readonly EditCommand[]): Project {
  let current = project;
  for (const command of commands) {
    current = applyCommand(current, command).project;
  }
  return current;
}
