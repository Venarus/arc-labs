import { describe, expect, it } from 'vitest';
import { edgeCurrents } from '../../src/core/simulation/wireCurrents';

const injected = (entries: Record<string, number>): Map<string, number> => new Map(Object.entries(entries));

describe('currents of the wires of a net', () => {
  it('follows Kirchhoff exactly where the wires form no loop', () => {
    // A supply feeds two loads over a common wire: 30 mA divide into 10 mA and 20 mA.
    const currents = edgeCurrents(
      [
        { id: 'feed', from: 'supply', to: 'node' },
        { id: 'a', from: 'node', to: 'loadA' },
        { id: 'b', from: 'loadB', to: 'node' },
      ],
      injected({ supply: 0.03, loadA: -0.01, loadB: -0.02 }),
    );
    expect(currents.get('feed')).toBeCloseTo(0.03, 12);
    expect(currents.get('a')).toBeCloseTo(0.01, 12);
    // Drawn from the load to the node, the current runs against the wire.
    expect(currents.get('b')).toBeCloseTo(-0.02, 12);
  });

  it('divides over parallel wires as over equal resistances', () => {
    // Two wires side by side, and a detour of two wires: 1/1, 1/1 and 1/2 of a conductance.
    const currents = edgeCurrents(
      [
        { id: 'one', from: 'a', to: 'b' },
        { id: 'two', from: 'a', to: 'b' },
        { id: 'detour1', from: 'a', to: 'c' },
        { id: 'detour2', from: 'c', to: 'b' },
      ],
      injected({ a: 1, b: -1 }),
    );
    expect(currents.get('one')).toBeCloseTo(0.4, 9);
    expect(currents.get('two')).toBeCloseTo(0.4, 9);
    expect(currents.get('detour1')).toBeCloseTo(0.2, 9);
    expect(currents.get('detour2')).toBeCloseTo(0.2, 9);
  });

  it('leaves separate groups, open ends and wires within one place without current', () => {
    const currents = edgeCurrents(
      [
        { id: 'open', from: 'a', to: 'nowhere' },
        { id: 'inside', from: 'b', to: 'b' },
        { id: 'other', from: 'x', to: 'y' },
      ],
      injected({ x: 0.5, y: -0.5 }),
    );
    expect(currents.get('open')).toBe(0);
    expect(currents.get('inside')).toBe(0);
    expect(currents.get('other')).toBeCloseTo(0.5, 12);
  });

  it('keeps the balance in every place of a large net with loops', () => {
    const size = 12;
    const edges = [];
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        if (column + 1 < size) edges.push({ id: `h${row}-${column}`, from: `${row},${column}`, to: `${row},${column + 1}` });
        if (row + 1 < size) edges.push({ id: `v${row}-${column}`, from: `${row},${column}`, to: `${row + 1},${column}` });
      }
    }
    const currents = edgeCurrents(edges, injected({ '0,0': 1, '11,11': -1 }));
    const balance = new Map<string, number>([['0,0', 1], ['11,11', -1]]);
    for (const edge of edges) {
      const current = currents.get(edge.id) ?? 0;
      balance.set(edge.from, (balance.get(edge.from) ?? 0) - current);
      balance.set(edge.to, (balance.get(edge.to) ?? 0) + current);
    }
    for (const [place, rest] of balance) expect(Math.abs(rest), place).toBeLessThan(1e-7);
    // The grid is symmetric: both ways out of the corner carry the same.
    expect(currents.get('h0-0')).toBeCloseTo(currents.get('v0-0') ?? 0, 8);
  });
});
