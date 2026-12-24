/**
 * A program of blocks: two lists of steps, `setup` and `loop`. Steps carry their gaps and, some of them, lists of
 * steps of their own. Everything here makes a new program and leaves the old one as it is.
 */
import type { Project } from '@notreda/shared';
import { BLOCKS, isBlockType, specOf, type BlockType, type Slot } from './spec';

export interface Block {
  readonly id: string;
  readonly type: BlockType;
  /** Typed or chosen text, or the block that fills the gap. */
  readonly slots: Readonly<Record<string, string | Block>>;
  readonly body?: readonly Block[];
  readonly other?: readonly Block[];
}

export interface BlockProgram {
  readonly setup: readonly Block[];
  readonly loop: readonly Block[];
}

export const EMPTY_PROGRAM: BlockProgram = { setup: [], loop: [] };
export const MAX_BLOCKS = 400;
const MAX_DEPTH = 24;
const MAX_TEXT = 120;

/** Where a step goes: a list, and the step it goes in front of (the end without one). */
export interface ListPlace {
  kind: 'list';
  /** `setup`, `loop`, `<block>.body` or `<block>.other`. */
  list: string;
  before: string | null;
}
export interface SlotPlace {
  kind: 'slot';
  block: string;
  slot: string;
}
export type Place = ListPlace | SlotPlace;

let counter = 0;
/** Unique within the program is enough; the time keeps blocks of two sessions apart. */
export const newId = (): string => `b${Date.now().toString(36)}${(counter++).toString(36)}`;

/** A gap as the palette shows it; pins are chosen by whoever knows the board. */
export const startOf = (slot: Slot): string => (slot.kind === 'test' || slot.kind === 'pin' ? '' : slot.start);

export function makeBlock(type: BlockType, slots: Readonly<Record<string, string | Block>> = {}, body: readonly Block[] = [], other: readonly Block[] = []): Block {
  const spec = specOf(type);
  return {
    id: newId(),
    type,
    slots: Object.fromEntries(Object.entries(spec.slots).map(([name, slot]) => [name, slots[name] ?? startOf(slot)])),
    ...(spec.shape === 'step' && spec.body ? { body } : {}),
    ...(spec.shape === 'step' && spec.other ? { other } : {}),
  };
}

/** Goes through every block; the change may give another block, several or none. */
function mapList(list: readonly Block[], change: (block: Block) => readonly Block[]): readonly Block[] {
  let same = true;
  const next = list.flatMap((block) => {
    const after = change(within(block, change));
    if (after.length !== 1 || after[0] !== block) same = false;
    return after;
  });
  return same ? list : next;
}

function within(block: Block, change: (block: Block) => readonly Block[]): Block {
  let slots: Record<string, string | Block> | null = null;
  for (const [name, value] of Object.entries(block.slots)) {
    if (typeof value === 'string') continue;
    const [after] = mapList([value], change);
    if (after !== value) (slots ??= { ...block.slots })[name] = after ?? startOf((specOf(block.type).slots as Record<string, Slot>)[name] as Slot);
  }
  const body = block.body && mapList(block.body, change);
  const other = block.other && mapList(block.other, change);
  if (!slots && body === block.body && other === block.other) return block;
  return { ...block, slots: slots ?? block.slots, ...(body ? { body } : {}), ...(other ? { other } : {}) };
}

export function mapProgram(program: BlockProgram, change: (block: Block) => readonly Block[]): BlockProgram {
  const setup = mapList(program.setup, change);
  const loop = mapList(program.loop, change);
  return setup === program.setup && loop === program.loop ? program : { setup, loop };
}

export function eachBlock(program: BlockProgram, visit: (block: Block, depth: number) => void): void {
  const walk = (block: Block, depth: number): void => {
    visit(block, depth);
    for (const value of Object.values(block.slots)) if (typeof value !== 'string') walk(value, depth + 1);
    for (const inner of [...(block.body ?? []), ...(block.other ?? [])]) walk(inner, depth + 1);
  };
  for (const block of [...program.setup, ...program.loop]) walk(block, 0);
}

export function findBlock(program: BlockProgram, id: string): Block | null {
  let found: Block | null = null;
  eachBlock(program, (block) => {
    if (block.id === id) found = block;
  });
  return found;
}

export function countBlocks(program: BlockProgram): number {
  let count = 0;
  eachBlock(program, () => (count += 1));
  return count;
}

export const removeBlock = (program: BlockProgram, id: string): BlockProgram => mapProgram(program, (block) => (block.id === id ? [] : [block]));

export const setSlot = (program: BlockProgram, id: string, name: string, value: string | Block): BlockProgram =>
  mapProgram(program, (block) => (block.id === id && block.slots[name] !== value && name in block.slots ? [{ ...block, slots: { ...block.slots, [name]: value } }] : [block]));

const put = (list: readonly Block[], before: string | null, block: Block): readonly Block[] => {
  const at = before === null ? -1 : list.findIndex((entry) => entry.id === before);
  return at < 0 ? [...list, block] : [...list.slice(0, at), block, ...list.slice(at)];
};

/** Whether the shape of a block fits a gap: tests into tests, values into numbers and texts, text into texts only. */
export function fits(type: BlockType, slot: Slot | undefined): boolean {
  const spec = specOf(type);
  if (!slot || spec.shape === 'step') return false;
  if (slot.kind === 'test') return spec.shape === 'test';
  return spec.shape === 'value' && (slot.kind === 'text' || (slot.kind === 'number' && !spec.isText));
}

export function insertBlock(program: BlockProgram, block: Block, place: Place): BlockProgram {
  if (place.kind === 'slot') {
    const target = findBlock(program, place.block);
    return target && fits(block.type, (specOf(target.type).slots as Record<string, Slot>)[place.slot]) ? setSlot(program, place.block, place.slot, block) : program;
  }
  if (specOf(block.type).shape !== 'step') return program;
  if (place.list === 'setup' || place.list === 'loop') return { ...program, [place.list]: put(program[place.list], place.before, block) };
  const [owner, part] = place.list.split('.') as [string, 'body' | 'other'];
  return mapProgram(program, (entry) => (entry.id === owner && entry[part] ? [{ ...entry, [part]: put(entry[part], place.before, block) }] : [entry]));
}

const holds = (block: Block, id: string): boolean => findBlock({ setup: [block], loop: [] }, id) !== null;

/** Takes a block out and puts it elsewhere; into itself it cannot go. */
export function moveBlock(program: BlockProgram, id: string, place: Place): BlockProgram {
  const block = findBlock(program, id);
  if (!block) return program;
  const target = place.kind === 'slot' ? place.block : (place.list.split('.')[0] as string);
  if (holds(block, target) || (place.kind === 'list' && place.before === id)) return program;
  const moved = insertBlock(removeBlock(program, id), block, place);
  return findBlock(moved, id) ? moved : program;
}

/** The same block with new names all the way down. */
export function copyBlock(block: Block): Block {
  return {
    ...block,
    id: newId(),
    slots: Object.fromEntries(Object.entries(block.slots).map(([name, value]) => [name, typeof value === 'string' ? value : copyBlock(value)])),
    ...(block.body ? { body: block.body.map(copyBlock) } : {}),
    ...(block.other ? { other: block.other.map(copyBlock) } : {}),
  };
}

/** Puts a copy behind a step. */
export function duplicateBlock(program: BlockProgram, id: string): { program: BlockProgram; copy: string | null } {
  const block = findBlock(program, id);
  if (!block || specOf(block.type).shape !== 'step') return { program, copy: null };
  const copy = copyBlock(block);
  return { program: mapProgram(program, (entry) => (entry.id === id ? [entry, copy] : [entry])), copy: copy.id };
}

/* ------------------------------------------------------------------ */
/* In the project                                                      */
/* ------------------------------------------------------------------ */

export const BLOCKS_EXTENSION = '@notreda/blocks';

export interface StoredProgram {
  program: BlockProgram;
  /** The code that was written from it: another text on the board was changed by hand. */
  code: string;
}

/** Reads a block whatever the file says; what is unknown is left out. */
function readBlock(value: unknown, depth: number, budget: { left: number }): Block | null {
  if (typeof value !== 'object' || value === null || depth > MAX_DEPTH || budget.left <= 0) return null;
  const { type, slots, body, other } = value as Partial<Record<'type' | 'slots' | 'body' | 'other', unknown>>;
  if (!isBlockType(type)) return null;
  budget.left -= 1;
  const spec = specOf(type);
  const given = (typeof slots === 'object' && slots !== null ? slots : {}) as Record<string, unknown>;
  const filled = Object.fromEntries(
    Object.entries(spec.slots).map(([name, slot]) => {
      const content = given[name];
      if (typeof content === 'string') return [name, content.slice(0, MAX_TEXT)];
      const block = readBlock(content, depth + 1, budget);
      return [name, block && fits(block.type, slot) ? block : startOf(slot)];
    }),
  );
  const steps = (list: unknown): readonly Block[] => readList(list, depth + 1, budget);
  return { ...makeBlock(type, filled, steps(body), steps(other)) };
}

function readList(value: unknown, depth: number, budget: { left: number }): readonly Block[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const block = readBlock(entry, depth, budget);
    return block && BLOCKS[block.type].shape === 'step' ? [block] : [];
  });
}

export function readProgram(value: unknown): BlockProgram {
  const { setup, loop } = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<'setup' | 'loop', unknown>>;
  const budget = { left: MAX_BLOCKS };
  return { setup: readList(setup, 0, budget), loop: readList(loop, 0, budget) };
}

const plain = (block: Block): object => ({
  type: block.type,
  slots: Object.fromEntries(Object.entries(block.slots).map(([name, value]) => [name, typeof value === 'string' ? value : plain(value)])),
  ...(block.body ? { body: block.body.map(plain) } : {}),
  ...(block.other ? { other: block.other.map(plain) } : {}),
});

/** The names of blocks are not stored: they are given again when a project is read. */
export const storedForm = ({ program, code }: StoredProgram): object => ({ program: { setup: program.setup.map(plain), loop: program.loop.map(plain) }, code });

export function readStored(project: Project | null, boardId: string): { program: unknown; code: string } | null {
  const extension = project?.extensions?.[BLOCKS_EXTENSION] as { boards?: Record<string, unknown> } | undefined;
  const entry = extension?.boards?.[boardId] as { program?: unknown; code?: unknown } | undefined;
  return entry && typeof entry.program === 'object' ? { program: entry.program, code: typeof entry.code === 'string' ? entry.code : '' } : null;
}
