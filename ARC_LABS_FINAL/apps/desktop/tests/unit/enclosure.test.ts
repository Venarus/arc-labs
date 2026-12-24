/** The box for a board: closed bodies, room for everything, openings where they are needed. */
import { describe, expect, it } from 'vitest';
import type { BoardInfo } from '../../src/integration/eda/boardInfo';
import { buildEnclosure, DEFAULT_ENCLOSURE, prism, volumeOf, writeStl, type Mesh } from '../../src/renderer/tools/make/enclosure';

const board: BoardInfo = {
  name: 'Deneme',
  x: 10,
  y: 20,
  width: 60,
  length: 40,
  thickness: 1.6,
  holes: [{ x: 13, y: 23, diameter: 3.2 }, { x: 67, y: 57, diameter: 3.2 }],
  parts: [
    { reference: 'J1', x: 14, y: 40, width: 8, length: 10, height: 10, top: true, access: 'side' },
    { reference: 'D1', x: 40, y: 40, width: 5.8, length: 5.8, height: 9, top: true, access: 'light' },
    { reference: 'R1', x: 50, y: 30, width: 6, length: 2.5, height: 2.5, top: true, access: null },
  ],
};

/** Every edge of a closed body is used once in each direction, body by body. */
function openEdges(mesh: Mesh): number {
  const edges = new Map<string, number>();
  const key = (at: number): string => mesh.slice(at, at + 3).map((value) => value.toFixed(4)).join(',');
  for (let at = 0; at < mesh.length; at += 9) {
    const corners = [key(at), key(at + 3), key(at + 6)];
    corners.forEach((from, index) => {
      const to = corners[(index + 1) % 3] as string;
      edges.set(`${from}>${to}`, (edges.get(`${from}>${to}`) ?? 0) + 1);
    });
  }
  return [...edges].filter(([edge, count]) => edges.get(edge.split('>').reverse().join('>')) !== count).length;
}
const bounds = (mesh: Mesh, axis: number): [number, number] => {
  const values = mesh.filter((_, index) => index % 3 === axis);
  return [Math.min(...values), Math.max(...values)];
};

describe('enclosure', () => {
  const box = buildEnclosure(board);

  it('makes solid plates with holes', () => {
    const plate = prism([[0, 0], [10, 0], [10, 10], [0, 10]], [[[2, 2], [4, 2], [4, 4], [2, 4]]], 0, 3);
    expect(volumeOf(plate)).toBeCloseTo((100 - 4) * 3, 6);
    expect(openEdges(plate)).toBe(0);
    // A wall that is turned upright keeps its outside outside.
    expect(volumeOf(prism([[0, 0], [10, 0], [10, 5], [0, 5]], [], 0, 2, (along, up, across) => [across, along, up]))).toBeCloseTo(100, 6);
  });

  it('leaves room for the board and its tallest part', () => {
    const { wall, gap, lift, headroom } = DEFAULT_ENCLOSURE;
    expect(bounds(box.base, 0)).toEqual([0, 60 + 2 * (gap + wall)]);
    expect(bounds(box.base, 1)).toEqual([0, 40 + 2 * (gap + wall)]);
    expect(bounds(box.base, 2)[1]).toBeCloseTo(wall + lift + 1.6 + 10 + headroom + 3, 9);
    expect(bounds(box.lid, 0)).toEqual(bounds(box.base, 0));
    expect(box.size.height).toBeCloseTo(bounds(box.base, 2)[1] + wall, 9);
  });

  it('is closed and has its openings', () => {
    expect(openEdges(box.base)).toBe(0);
    expect(openEdges(box.lid)).toBe(0);
    expect(box).toMatchObject({ openings: 1, lidHoles: 1, spacers: 2 });
    const plain = buildEnclosure(board, { ...DEFAULT_ENCLOSURE, lightHoles: false, sideOpenings: false });
    expect(plain).toMatchObject({ openings: 0, lidHoles: 0 });
    expect(volumeOf(plain.base) - volumeOf(box.base)).toBeCloseTo(2 * (10 + 1.5) * (10 + 1.25), 3);
    // Without holes in the board four feet at the corners carry it.
    expect(buildEnclosure({ ...board, holes: [] }).spacers).toBe(4);
  });

  it('puts the hole of a lamp above it when the lid is turned over', () => {
    // The lamp is in the middle of the length: its hole stays in the middle.
    const radius = 5.8 / 2 + 0.4;
    const hole = box.lid.filter((_, index) => index % 3 === 0).filter((x) => Math.abs(x - (30 + 3)) <= radius + 1e-6);
    expect(hole.length).toBeGreaterThan(30);
  });

  it('writes binary STL', () => {
    const stl = writeStl(box.lid, 'Kapak – Deneme');
    const count = new DataView(stl.buffer).getUint32(80, true);
    expect(count).toBe(box.lid.length / 9);
    expect(stl.byteLength).toBe(84 + count * 50);
  });
});
