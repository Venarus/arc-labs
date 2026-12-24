/**
 * A box for a board: a base with spacers for the board and openings for its connectors, and a lid with holes
 * for lamps and buttons. Both are made of closed bodies that overlap where they meet, as a slicer expects.
 */
import { ShapeUtils, Vector2 } from 'three';
import type { BoardInfo } from '../../../integration/eda/boardInfo';

export interface EnclosureOptions {
  wall: number;
  /** Room around the board. */
  gap: number;
  /** Height of the spacers under the board. */
  lift: number;
  /** Room above the tallest part. */
  headroom: number;
  lightHoles: boolean;
  sideOpenings: boolean;
}

export const DEFAULT_ENCLOSURE: EnclosureOptions = { wall: 2, gap: 1, lift: 4, headroom: 3, lightHoles: true, sideOpenings: true };

type Point = readonly [number, number];
/** Triangles, nine numbers each. */
export type Mesh = number[];

export interface Enclosure {
  base: Mesh;
  lid: Mesh;
  /** Outer size of the closed box (mm). */
  size: { width: number; length: number; height: number };
  openings: number;
  lidHoles: number;
  spacers: number;
}

const circle = (x: number, y: number, radius: number, steps = 32): Point[] => Array.from({ length: steps }, (_, index) => [x + radius * Math.cos((2 * Math.PI * index) / steps), y + radius * Math.sin((2 * Math.PI * index) / steps)] as const);
const rectangle = (x0: number, y0: number, x1: number, y1: number): Point[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** A plate of any outline with holes, from `z0` to `z1`; `place` turns it into a wall. */
export function prism(outline: readonly Point[], holes: readonly (readonly Point[])[], z0: number, z1: number, place: (x: number, y: number, z: number) => readonly [number, number, number] = (x, y, z) => [x, y, z]): Mesh {
  const wound = (points: readonly Point[], clockwise: boolean): Vector2[] => {
    const list = points.map(([x, y]) => new Vector2(x, y));
    return ShapeUtils.isClockWise(list) === clockwise ? list : list.reverse();
  };
  const contour = wound(outline, false);
  const inner = holes.map((hole) => wound(hole, true));
  const all = [contour, ...inner].flat();
  const mesh: Mesh = [];
  // A placement that mirrors turns the triangles inside out: it is seen from the volume of a small body.
  const [o, a, b, c] = [place(0, 0, 0), place(1, 0, 0), place(0, 1, 0), place(0, 0, 1)];
  const minus = (p: readonly [number, number, number], q: readonly [number, number, number]) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]] as const;
  const [u, v, w] = [minus(a, o), minus(b, o), minus(c, o)];
  const flipped = u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]) < 0;
  const add = (p: readonly [number, number, number], q: readonly [number, number, number], r: readonly [number, number, number]): void => {
    mesh.push(...place(...p), ...(flipped ? [...place(...r), ...place(...q)] : [...place(...q), ...place(...r)]));
  };
  for (const face of ShapeUtils.triangulateShape(contour, inner)) {
    const [p, q, r] = face.map((index) => all[index] as Vector2) as [Vector2, Vector2, Vector2];
    add([p.x, p.y, z1], [q.x, q.y, z1], [r.x, r.y, z1]);
    add([p.x, p.y, z0], [r.x, r.y, z0], [q.x, q.y, z0]);
  }
  for (const ring of [contour, ...inner]) {
    ring.forEach((p, index) => {
      const q = ring[(index + 1) % ring.length] as Vector2;
      add([p.x, p.y, z0], [q.x, q.y, z0], [q.x, q.y, z1]);
      add([p.x, p.y, z0], [q.x, q.y, z1], [p.x, p.y, z1]);
    });
  }
  return mesh;
}

/** Volume of a closed mesh (mm³). */
export function volumeOf(mesh: Mesh): number {
  let sum = 0;
  for (let at = 0; at + 8 < mesh.length; at += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = mesh.slice(at, at + 9) as [number, number, number, number, number, number, number, number, number];
    sum += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return sum;
}

interface Opening {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/** Openings that touch each other become one: the holes of a wall must not overlap. */
function merge(openings: readonly Opening[]): Opening[] {
  const merged: Opening[] = [];
  for (const opening of [...openings].sort((a, b) => a.from - b.from)) {
    const last = merged[merged.length - 1];
    if (last && opening.from <= last.to + 1) Object.assign(last, { to: Math.max(last.to, opening.to), bottom: Math.min(last.bottom, opening.bottom), top: Math.max(last.top, opening.top) });
    else merged.push({ ...opening });
  }
  return merged;
}

/** Length of the bite of the lid into the base and the play it needs there. */
const LIP = 3;
const LIP_WALL = 1.6;
const PLAY = 0.2;
/** A connector further from the edge than this needs no opening. */
const EDGE = 6;

export function buildEnclosure(board: BoardInfo, options: EnclosureOptions = DEFAULT_ENCLOSURE): Enclosure {
  const { wall, gap, lift, headroom } = options;
  const inner = { width: board.width + 2 * gap, length: board.length + 2 * gap };
  const outer = { width: inner.width + 2 * wall, length: inner.length + 2 * wall };
  const below = Math.max(0, ...board.parts.filter((part) => !part.top).map((part) => part.height + 1));
  const deck = wall + Math.max(lift, below);
  const tallest = Math.max(3, ...board.parts.filter((part) => part.top).map((part) => part.height));
  const height = deck + board.thickness + tallest + headroom + LIP;
  // Drawing coordinates of the board become those of the box; Y of a board points down, that of the box up.
  const bx = (x: number): number => x - board.x + gap + wall;
  const by = (y: number): number => board.length - (y - board.y) + gap + wall;

  const base: Mesh = [];
  base.push(...prism(rectangle(0, 0, outer.width, outer.length), [], 0, wall));

  const surface = deck + board.thickness;
  const sides: Record<'front' | 'back' | 'left' | 'right', Opening[]> = { front: [], back: [], left: [], right: [] };
  if (options.sideOpenings) {
    for (const part of board.parts) {
      if (part.access !== 'side' || !part.top) continue;
      const [x, y] = [bx(part.x), by(part.y)];
      const reach = {
        left: x - part.width / 2 - wall - gap,
        right: outer.width - wall - gap - (x + part.width / 2),
        front: y - part.length / 2 - wall - gap,
        back: outer.length - wall - gap - (y + part.length / 2),
      };
      const [side, distance] = (Object.entries(reach) as [keyof typeof sides, number][]).reduce((nearest, entry) => (entry[1] < nearest[1] ? entry : nearest));
      if (distance > EDGE) continue;
      const along = side === 'left' || side === 'right' ? { middle: y, half: part.length / 2, limit: outer.length } : { middle: x, half: part.width / 2, limit: outer.width };
      sides[side].push({ from: Math.max(wall + 1, along.middle - along.half - 0.75), to: Math.min(along.limit - wall - 1, along.middle + along.half + 0.75), bottom: surface - 0.5, top: Math.min(height - LIP - 0.5, surface + part.height + 0.75) });
    }
  }
  let openings = 0;
  const wallOf = (length: number, list: readonly Opening[], place: (along: number, up: number, across: number) => readonly [number, number, number]): void => {
    const holes = merge(list).filter((opening) => opening.to - opening.from > 1 && opening.top - opening.bottom > 1);
    openings += holes.length;
    // Walls begin inside the floor and run into each other at the corners.
    base.push(...prism(rectangle(0, 0, length, height), holes.map((opening) => rectangle(opening.from, opening.bottom, opening.to, opening.top)), 0, wall, place));
  };
  wallOf(outer.width, sides.front, (along, up, across) => [along, across, up]);
  wallOf(outer.width, sides.back, (along, up, across) => [along, outer.length - wall + across, up]);
  wallOf(outer.length, sides.left, (along, up, across) => [across, along, up]);
  wallOf(outer.length, sides.right, (along, up, across) => [outer.width - wall + across, along, up]);

  let spacers = 0;
  if (board.holes.length > 0) {
    for (const hole of board.holes) {
      // The screw cuts its thread into a hole four fifths as wide as the one in the board.
      base.push(...prism(circle(bx(hole.x), by(hole.y), hole.diameter / 2 + 1.8), [circle(bx(hole.x), by(hole.y), hole.diameter * 0.4)], wall / 2, deck));
      spacers += 1;
    }
  } else {
    const foot = Math.min(6, board.width / 4, board.length / 4);
    for (const [x, y] of [[wall, wall], [outer.width - wall - foot - gap, wall], [wall, outer.length - wall - foot - gap], [outer.width - wall - foot - gap, outer.length - wall - foot - gap]] as const) {
      base.push(...prism(rectangle(x - 0.5, y - 0.5, x + foot + gap, y + foot + gap), [], wall / 2, deck));
      spacers += 1;
    }
  }

  // The lid lies on its outer face, as it is printed: seen from inside, so Y runs the other way.
  const holes: Point[][] = [];
  if (options.lightHoles) {
    for (const part of board.parts) {
      if (!part.top || (part.access !== 'light' && part.access !== 'press')) continue;
      const radius = Math.min(12, Math.max(part.width, part.length) / 2) + 0.4;
      const [x, y] = [bx(part.x), outer.length - by(part.y)];
      const edge = wall + PLAY + LIP_WALL + radius + 0.5;
      if (x < edge || y < edge || x > outer.width - edge || y > outer.length - edge) continue;
      if (holes.some((hole) => Math.hypot((hole[0]?.[0] ?? 0) - radius - x, (hole[0]?.[1] ?? 0) - y) < radius * 2 + 1)) continue;
      holes.push(circle(x, y, radius));
    }
  }
  const lid = prism(rectangle(0, 0, outer.width, outer.length), holes, 0, wall);
  const [a, b] = [wall + PLAY, wall + PLAY + LIP_WALL];
  lid.push(...prism(rectangle(a, a, outer.width - a, outer.length - a), [rectangle(b, b, outer.width - b, outer.length - b)], wall / 2, wall + LIP - PLAY));
  return { base, lid, size: { width: outer.width, length: outer.length, height: height + wall }, openings, lidHoles: holes.length, spacers };
}

/** Binary STL. */
export function writeStl(mesh: Mesh, title: string): Uint8Array {
  const count = Math.floor(mesh.length / 9);
  const bytes = new Uint8Array(84 + count * 50);
  const view = new DataView(bytes.buffer);
  const head = title.replace(/[^\x20-\x7e]/g, '_').slice(0, 79);
  for (let index = 0; index < head.length; index += 1) bytes[index] = head.charCodeAt(index);
  view.setUint32(80, count, true);
  for (let triangle = 0; triangle < count; triangle += 1) {
    const at = 84 + triangle * 50;
    const p = mesh.slice(triangle * 9, triangle * 9 + 9) as [number, number, number, number, number, number, number, number, number];
    const u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]] as const;
    const v = [p[6] - p[0], p[7] - p[1], p[8] - p[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const size = Math.hypot(...n) || 1;
    n.forEach((value, index) => view.setFloat32(at + index * 4, value / size, true));
    p.forEach((value, index) => view.setFloat32(at + 12 + index * 4, value, true));
  }
  return bytes;
}
