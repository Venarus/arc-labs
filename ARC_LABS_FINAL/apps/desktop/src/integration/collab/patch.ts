/**
 * What changed between two states of a project, small enough to send with every edit. A change names the single value
 * that is different - one parameter of one part, one pin of a net - so that two people disturb each other only when
 * they change the very same value; then the later one wins.
 */
import type { Project } from '@notreda/shared';

/** Entities by identifier, whose order means nothing. */
const LISTS = ['components', 'nets', 'wires', 'definitions'] as const;
const KEYS = [...LISTS, 'name', 'settings', 'schematic', 'pcb', 'extensions'] as const;
type Key = (typeof KEYS)[number];
/** What a project may leave out. */
const EMPTY: Partial<Record<Key, unknown>> = { definitions: [], extensions: {} };

type Plain = Readonly<Record<string, unknown>>;
type Entity = Plain & { id: string };

/** `[value]`: this now; `[added, dropped]`: entries of a set; `0`: gone; `{ '#': … }`: entities by identifier; else by key. */
export type Delta = readonly [value: unknown] | readonly [added: readonly unknown[], dropped: readonly unknown[]] | 0 | { readonly [key: string]: Delta } | { readonly '#': Readonly<Record<string, Delta>> };
export type Patch = Partial<Record<Key, Delta>>;

const isPlain = (value: unknown): value is Plain => typeof value === 'object' && value !== null && !Array.isArray(value);
const areEntities = (value: unknown): value is readonly Entity[] => Array.isArray(value) && value.every((entry) => isPlain(entry) && typeof entry.id === 'string') && new Set(value.map((entry: Entity) => entry.id)).size === value.length;
// Unchanged branches are the same object; an equal copy is no change either.
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

type Kind = 'list' | 'net' | 'pins' | null;

function difference(before: unknown, after: unknown, kind: Kind = null): Delta | null {
  if (same(before, after)) return null;
  if (after === undefined) return 0;
  if (kind === 'pins' && Array.isArray(before) && Array.isArray(after)) {
    const missingIn = (list: readonly unknown[]) => {
      const known = new Set(list.map((entry) => JSON.stringify(entry)));
      return (entry: unknown): boolean => !known.has(JSON.stringify(entry));
    };
    return [after.filter(missingIn(before)), before.filter(missingIn(after))];
  }
  if (areEntities(before) && areEntities(after)) {
    const earlier = new Map(before.map((entry) => [entry.id, entry]));
    const changes: Record<string, Delta> = {};
    for (const entry of after) {
      const known = earlier.get(entry.id);
      earlier.delete(entry.id);
      const change = known ? difference(known, entry, kind === 'net' ? 'net' : null) : ([entry] as const);
      if (change) changes[entry.id] = change;
    }
    for (const id of earlier.keys()) changes[id] = 0;
    const byId: Delta = { '#': changes };
    // Where the order may mean something it has to come out right, or the whole list is sent.
    if (kind !== null || same((applied(before, byId) as Entity[]).map((entry) => entry.id), after.map((entry) => entry.id))) return byId;
    return [after];
  }
  if (isPlain(before) && isPlain(after)) {
    const changes: Record<string, Delta> = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const change = difference(before[key], after[key], kind === 'net' && key === 'pins' ? 'pins' : null);
      if (change !== null) changes[key] = change;
    }
    return changes;
  }
  return [after];
}

/** The value after a change; undefined: it is gone. */
function applied(before: unknown, delta: Delta): unknown {
  if (delta === 0) return undefined;
  if (Array.isArray(delta)) {
    if (delta.length === 1) return delta[0];
    const [added, dropped] = delta as readonly [readonly unknown[], readonly unknown[]];
    const gone = new Set([...added, ...dropped].map((entry) => JSON.stringify(entry)));
    return [...(Array.isArray(before) ? before : []).filter((entry) => !gone.has(JSON.stringify(entry))), ...added];
  }
  const changes = delta as { readonly [key: string]: Delta };
  if (isPlain(changes['#'])) {
    const left = new Map(Object.entries(changes['#'] as Readonly<Record<string, Delta>>));
    const list = (areEntities(before) ? before : []).flatMap((entry) => {
      const change = left.get(entry.id);
      if (change === undefined) return [entry];
      left.delete(entry.id);
      const next = applied(entry, change);
      return next === undefined ? [] : [next];
    });
    // Something new is added; a change to what somebody else has deleted meanwhile comes too late.
    for (const change of left.values()) if (Array.isArray(change) && change.length === 1) list.push(change[0] as Entity);
    return list;
  }
  const next: Record<string, unknown> = isPlain(before) ? { ...before } : {};
  for (const [key, change] of Object.entries(changes)) {
    if (key === '__proto__') continue;
    const value = applied(next[key], change);
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next;
}

export function diffProject(before: Project, after: Project): Patch | null {
  if (before === after) return null;
  const patch: Patch = {};
  for (const key of KEYS) {
    const list = (LISTS as readonly string[]).includes(key);
    const change = before[key] === after[key] ? null : difference(before[key] ?? EMPTY[key], after[key] ?? EMPTY[key], key === 'nets' ? 'net' : list ? 'list' : null);
    if (change !== null) patch[key] = change;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/** The project with the changes; nothing in it points at a component that is gone. */
export function applyPatch(project: Project, patch: Patch): Project {
  const next: Record<string, unknown> = { ...project };
  for (const key of KEYS) {
    const change = patch[key];
    if (change === undefined) continue;
    const value = applied(next[key], change);
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return tidy(next as unknown as Project);
}

/** Wires and pins of nets that lead nowhere are taken out: somebody deleted the part while another one wired it. */
function tidy(project: Project): Project {
  const parts = new Set(project.components.map((component) => component.id));
  const nets = project.nets.some((net) => net.pins.some((pin) => !parts.has(pin.componentId)))
    ? project.nets.map((net) => (net.pins.every((pin) => parts.has(pin.componentId)) ? net : { ...net, pins: net.pins.filter((pin) => parts.has(pin.componentId)) })).filter((net) => net.pins.length > 0)
    : project.nets;
  const pinsOf = new Map(nets.map((net) => [net.id, new Set(net.pins.map((pin) => `${pin.componentId} ${pin.pinId}`))]));
  const whole = (wire: Project['wires'][number]): boolean => {
    const pins = pinsOf.get(wire.netId);
    return pins !== undefined && [wire.from, wire.to].every((pin) => pins.has(`${pin.componentId} ${pin.pinId}`));
  };
  const wires = project.wires.every(whole) ? project.wires : project.wires.filter(whole);
  return nets === project.nets && wires === project.wires ? project : { ...project, nets, wires };
}

/** A short sum over what two windows must agree on, whatever order their parts, wires and pins have. */
export function fingerprint(project: Project): string {
  let sum = 0;
  const add = (text: string): void => {
    let hash = 2_166_136_261;
    for (let at = 0; at < text.length; at += 1) hash = Math.imul(hash ^ text.charCodeAt(at), 16_777_619);
    // Adding, not chaining: the order of the entries does not count.
    sum = (sum + (hash >>> 0)) % 0x1_0000_0000;
  };
  for (const key of KEYS) {
    if (key === 'nets') for (const net of project.nets) add(`net${stable({ ...net, pins: net.pins.map(stable).sort() })}`);
    else if ((LISTS as readonly string[]).includes(key)) for (const entry of (project[key] ?? []) as readonly unknown[]) add(`${key}${stable(entry)}`);
    else add(`${key}${stable(project[key] ?? EMPTY[key])}`);
  }
  return sum.toString(36);
}

const stable = (value: unknown): string => JSON.stringify(value, (_key, entry: unknown) => (isPlain(entry) ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1))) : entry)) ?? '';
