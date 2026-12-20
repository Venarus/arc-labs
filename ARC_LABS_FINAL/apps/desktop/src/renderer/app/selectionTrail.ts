/**
 * The trail of selections: the parts, nets and connections the user looked at, in order, so that
 * "back" and "forward" (Alt+← / Alt+→) return to them. Like the history of a browser: a new
 * selection after going back drops what lay ahead. Entries whose object is gone are skipped.
 *
 * Pure (no stores, no DOM), so it is tested in Node.
 */
export interface Trail<Entry> {
  readonly entries: readonly Entry[];
  /** Position of the entry the user is at; -1 for an empty trail. */
  readonly index: number;
}

export const TRAIL_LIMIT = 50;

export function emptyTrail<Entry>(): Trail<Entry> {
  return { entries: [], index: -1 };
}

/** The trail after `entry` was selected. Selecting the entry the trail is at changes nothing. */
export function visit<Entry>(trail: Trail<Entry>, entry: Entry, same: (a: Entry, b: Entry) => boolean, limit: number = TRAIL_LIMIT): Trail<Entry> {
  const current = trail.entries[trail.index];
  if (current !== undefined && same(current, entry)) return trail;
  const entries = [...trail.entries.slice(0, trail.index + 1), entry].slice(-Math.max(1, limit));
  return { entries, index: entries.length - 1 };
}

/**
 * One step back (-1) or forward (+1) to the nearest entry that still exists. With `atCurrent`
 * false (nothing, or something else, is selected now) a step back returns to the entry the trail
 * is at. Null when there is nowhere to go.
 */
export function step<Entry>(trail: Trail<Entry>, direction: -1 | 1, exists: (entry: Entry) => boolean, atCurrent = true): { trail: Trail<Entry>; entry: Entry } | null {
  const start = !atCurrent && direction === -1 ? trail.index : trail.index + direction;
  for (let index = start; index >= 0 && index < trail.entries.length; index += direction) {
    const entry = trail.entries[index] as Entry;
    if (exists(entry)) return { trail: { entries: trail.entries, index }, entry };
  }
  return null;
}
