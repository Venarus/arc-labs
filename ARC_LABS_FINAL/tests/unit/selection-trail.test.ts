/**
 * The trail of selections (apps/desktop/src/renderer/app/selectionTrail): back and forward through
 * the parts, nets and connections that were looked at.
 */
import { describe, expect, it } from 'vitest';
import { emptyTrail, step, visit, type Trail } from '../../apps/desktop/src/renderer/app/selectionTrail';

const same = (a: string, b: string): boolean => a === b;
const all = (): boolean => true;
const walk = (...entries: string[]): Trail<string> => entries.reduce((trail, entry) => visit(trail, entry, same), emptyTrail<string>());

describe('selection trail', () => {
  it('records what is selected, once in a row', () => {
    const trail = walk('R1', 'R1', 'D1', 'NET1');
    expect(trail.entries).toEqual(['R1', 'D1', 'NET1']);
    expect(trail.index).toBe(2);
    expect(visit(trail, 'NET1', same)).toBe(trail);
  });

  it('goes back and forward; a new selection after going back drops what lay ahead', () => {
    const trail = walk('R1', 'D1', 'NET1');
    const back = step(trail, -1, all);
    expect(back?.entry).toBe('D1');
    const further = step(back?.trail as Trail<string>, -1, all);
    expect(further?.entry).toBe('R1');
    expect(step(further?.trail as Trail<string>, -1, all)).toBeNull();
    expect(step(further?.trail as Trail<string>, 1, all)?.entry).toBe('D1');
    expect(step(trail, 1, all)).toBeNull();
    const branched = visit(back?.trail as Trail<string>, 'SW1', same);
    expect(branched.entries).toEqual(['R1', 'D1', 'SW1']);
    expect(step(branched, 1, all)).toBeNull();
  });

  it('skips objects that no longer exist', () => {
    const trail = walk('R1', 'D1', 'NET1', 'SW1');
    const exists = (entry: string): boolean => entry !== 'D1' && entry !== 'NET1';
    expect(step(trail, -1, exists)?.entry).toBe('R1');
    expect(step(walk('D1', 'SW1'), -1, exists)).toBeNull();
  });

  it('returns to the last object when nothing is selected now', () => {
    const trail = walk('R1', 'D1');
    // The selection was cleared: "back" selects D1 again instead of jumping over it.
    expect(step(trail, -1, all, false)?.entry).toBe('D1');
    expect(step(trail, -1, all, false)?.trail.index).toBe(1);
    expect(step(trail, 1, all, false)).toBeNull();
    expect(step(emptyTrail<string>(), -1, all, false)).toBeNull();
  });

  it('keeps the most recent entries within the limit', () => {
    let trail = emptyTrail<string>();
    for (let index = 0; index < 60; index += 1) trail = visit(trail, `C${index}`, same, 50);
    expect(trail.entries).toHaveLength(50);
    expect(trail.entries[0]).toBe('C10');
    expect(trail.index).toBe(49);
  });
});
