/** The parts the user has made: kept in the profile of the application and, with every project that uses them, in its file. */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { ComponentDefinition } from '@notreda/shared';
import { definitionOf, footprintIdOf, footprintOf, ownPartOf, stemOf } from './definition';
import { newId, readOwnPart, type OwnPart } from './spec';

const KEY = 'arc-labs.own-parts';
const LIMIT = 200;

function load(): OwnPart[] {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]') as unknown;
    return (Array.isArray(raw) ? raw : []).slice(0, LIMIT).flatMap((entry) => readOwnPart(entry) ?? []);
  } catch {
    return [];
  }
}

export const ownPartsStore = createStore<{ parts: readonly OwnPart[] }>({ parts: load() });

function keep(parts: readonly OwnPart[]): void {
  ownPartsStore.setState({ parts });
  globalThis.localStorage?.setItem(KEY, JSON.stringify(parts));
}

/** Stores a part; one that was there already becomes its next revision. Returns what was stored. */
export function saveOwnPart(part: OwnPart): OwnPart {
  const { parts } = ownPartsStore.getState();
  const earlier = parts.find((entry) => entry.id === part.id);
  const same = earlier !== undefined && JSON.stringify({ ...earlier, revision: 0 }) === JSON.stringify({ ...part, revision: 0 });
  if (same) return earlier;
  const stored: OwnPart = { ...part, revision: earlier ? earlier.revision + 1 : part.revision };
  keep(earlier ? parts.map((entry) => (entry === earlier ? stored : entry)) : [...parts, stored].slice(-LIMIT));
  return stored;
}

export const removeOwnPart = (id: string): void => keep(ownPartsStore.getState().parts.filter((part) => part.id !== id));

/** Reads a part from a file; one that is there already gets a name of its own and does not replace it. */
export function importOwnPart(text: string): OwnPart | null {
  let part: OwnPart | null = null;
  try {
    part = readOwnPart(JSON.parse(text));
  } catch {
    return null;
  }
  if (!part) return null;
  const known = ownPartsStore.getState().parts.some((entry) => entry.id === part?.id);
  return saveOwnPart(known ? { ...part, id: newId(), revision: 1 } : part);
}

/* The library checks every definition object once and keeps the verdict: the same part gives the same object. */
const made = new WeakMap<OwnPart, ComponentDefinition>();
export function definitionFor(part: OwnPart): ComponentDefinition {
  let definition = made.get(part);
  if (!definition) {
    definition = definitionOf(part);
    made.set(part, definition);
  }
  return definition;
}

/** A part by what files are named after, from the library of the user or from an open project. */
export function findOwnPart(stem: string, inProject: readonly ComponentDefinition[] = []): OwnPart | null {
  const own = ownPartsStore.getState().parts.find((part) => stemOf(part) === stem);
  return own ?? ownPartOf(inProject.find((definition) => definition.id === `own.${stem}`));
}

export function ownFootprint(id: string, inProject: readonly ComponentDefinition[] = []): { id: string; [key: string]: unknown } | undefined {
  const stem = /^own\.fp\.(.+)$/.exec(id)?.[1];
  const part = stem ? findOwnPart(stem, inProject) : null;
  return part && footprintIdOf(part) === id ? footprintOf(part) : undefined;
}
