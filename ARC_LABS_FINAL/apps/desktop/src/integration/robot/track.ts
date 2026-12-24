/**
 * The floor a robot drives on: a line of tape, walls, or both. Lengths are millimetres, x to the right and y
 * up on the plan; the 3D scene and the sensors read the same description.
 */
export interface Point {
  x: number;
  y: number;
}

export interface Wall {
  from: Point;
  to: Point;
}

export interface Track {
  id: string;
  name: readonly [turkish: string, english: string];
  /** What the driver has to do. */
  task: readonly [turkish: string, english: string];
  width: number;
  height: number;
  /** Middle line of the tape; closed ones are driven in laps. */
  line: { points: readonly Point[]; closed: boolean } | null;
  walls: readonly Wall[];
  start: Point & { heading: number };
  /** Driving into this circle completes a track that is no lap. */
  goal: (Point & { radius: number }) | null;
}

/** Width of the black tape. */
export const TAPE = 20;
export const WALL_THICKNESS = 12;
export const WALL_HEIGHT = 70;
/** Share of infrared light the floor and the tape send back (%). */
const FLOOR_REFLECTS = 85;
const TAPE_REFLECTS = 5;

/** A smooth curve through points (centripetal Catmull-Rom), as a chain of short straight pieces. */
function smooth(points: readonly (readonly [number, number])[], closed: boolean, pieces = 14): Point[] {
  const at = (index: number): readonly [number, number] => {
    const { length } = points;
    if (closed) return points[((index % length) + length) % length]!;
    return points[Math.min(length - 1, Math.max(0, index))]!;
  };
  const result: Point[] = [];
  const spans = closed ? points.length : points.length - 1;
  for (let span = 0; span < spans; span += 1) {
    const [a, b, c, d] = [at(span - 1), at(span), at(span + 1), at(span + 2)];
    for (let step = 0; step < pieces; step += 1) {
      const t = step / pieces;
      const mix = (axis: 0 | 1): number =>
        0.5 * (2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t * t * t);
      result.push({ x: mix(0), y: mix(1) });
    }
  }
  if (!closed) {
    const last = points[points.length - 1]!;
    result.push({ x: last[0], y: last[1] });
  }
  return result;
}

const box = (width: number, height: number): Wall[] => [
  { from: { x: 0, y: 0 }, to: { x: width, y: 0 } },
  { from: { x: width, y: 0 }, to: { x: width, y: height } },
  { from: { x: width, y: height }, to: { x: 0, y: height } },
  { from: { x: 0, y: height }, to: { x: 0, y: 0 } },
];
const wall = (x1: number, y1: number, x2: number, y2: number): Wall => ({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 } });

/** A car that stands on a closed line and looks along it. */
function startOn(points: readonly Point[], index: number): Point & { heading: number } {
  const [point, next] = [points[index]!, points[(index + 1) % points.length]!];
  return { ...point, heading: Math.atan2(next.y - point.y, next.x - point.x) };
}

const OVAL = smooth([[360, 160], [600, 152], [840, 160], [1030, 430], [840, 700], [600, 708], [360, 700], [170, 430]], true);
const CURVES = smooth([[350, 170], [800, 170], [1300, 160], [1680, 320], [1660, 640], [1330, 720], [1120, 520], [860, 520], [780, 800], [1050, 960], [1040, 1130], [640, 1130], [240, 960], [360, 700], [330, 480], [170, 320]], true);

export const TRACKS: readonly Track[] = [
  {
    id: 'oval',
    name: ['Oval', 'Oval'],
    task: ['Çizgiden çıkmadan tur atın.', 'Drive laps without leaving the line.'],
    width: 1200,
    height: 860,
    line: { points: OVAL, closed: true },
    walls: [],
    start: startOn(OVAL, 8),
    goal: null,
  },
  {
    id: 'curves',
    name: ['Virajlı', 'Winding'],
    task: ['Sert virajlarda hızınızı ayarlayın.', 'Mind your speed in the sharp bends.'],
    width: 1900,
    height: 1300,
    line: { points: CURVES, closed: true },
    walls: [],
    start: startOn(CURVES, 6),
    goal: null,
  },
  {
    id: 'maze',
    name: ['Labirent', 'Maze'],
    task: ['Duvara çarpmadan yeşil daireye ulaşın.', 'Reach the green circle without hitting a wall.'],
    width: 1600,
    height: 1200,
    line: null,
    walls: [...box(1600, 1200), wall(0, 400, 1200, 400), wall(400, 800, 1600, 800)],
    start: { x: 180, y: 200, heading: 0 },
    goal: { x: 1400, y: 1000, radius: 130 },
  },
  {
    id: 'arena',
    name: ['Engelli alan', 'Obstacle arena'],
    task: ['Engellere çarpmadan dolaşın.', 'Roam without hitting the obstacles.'],
    width: 1700,
    height: 1200,
    line: null,
    // Slanted corners and one pillar: no edge hides from the sensor at the front.
    walls: [...box(1700, 1200), wall(0, 260, 260, 0), wall(1440, 0, 1700, 260), wall(1700, 940, 1440, 1200), wall(260, 1200, 0, 940), wall(760, 600, 850, 510), wall(850, 510, 940, 600), wall(940, 600, 850, 690), wall(850, 690, 760, 600)],
    start: { x: 320, y: 300, heading: 0.12 },
    goal: null,
  },
];

export const trackById = (id: string): Track => TRACKS.find((track) => track.id === id) ?? (TRACKS[0] as Track);

function distanceToSegment(point: Point, from: Point, to: Point): number {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = dx * dx + dy * dy;
  const share = length === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - from.x) * dx + (point.y - from.y) * dy) / length));
  return Math.hypot(point.x - from.x - share * dx, point.y - from.y - share * dy);
}

/** Distance from a point to the middle of the tape, and how far along the tape the nearest place is (0 … 1). */
export function alongLine(track: Track, point: Point): { distance: number; share: number } | null {
  if (!track.line) return null;
  const { points, closed } = track.line;
  const pieces = closed ? points.length : points.length - 1;
  let best = { distance: Number.POSITIVE_INFINITY, share: 0 };
  for (let index = 0; index < pieces; index += 1) {
    const distance = distanceToSegment(point, points[index]!, points[(index + 1) % points.length]!);
    if (distance < best.distance) best = { distance, share: index / pieces };
  }
  return best;
}

/**
 * Infrared light a sensor over the floor gets back (%). It looks at a spot of some millimetres, so the value
 * changes gradually while the edge of the tape passes below it.
 */
export function reflectanceAt(track: Track, point: Point, spot = 6): number {
  const line = alongLine(track, point);
  if (!line) return FLOOR_REFLECTS;
  const covered = Math.min(1, Math.max(0, (TAPE / 2 + spot / 2 - line.distance) / spot));
  return Math.round(FLOOR_REFLECTS + (TAPE_REFLECTS - FLOOR_REFLECTS) * covered);
}

/** Distance to the nearest wall along a direction (mm), or null. */
export function rayToWall(track: Track, origin: Point, heading: number): number | null {
  const [dx, dy] = [Math.cos(heading), Math.sin(heading)];
  let nearest: number | null = null;
  for (const { from, to } of track.walls) {
    const [ex, ey] = [to.x - from.x, to.y - from.y];
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const [ox, oy] = [from.x - origin.x, from.y - origin.y];
    const distance = (ox * ey - oy * ex) / cross;
    const share = (ox * dy - oy * dx) / cross;
    if (distance >= 0 && share >= 0 && share <= 1 && (nearest === null || distance < nearest)) nearest = distance;
  }
  return nearest === null ? null : Math.max(0, nearest - WALL_THICKNESS / 2);
}

/** Room between a point and the nearest wall (mm). */
export const clearance = (track: Track, point: Point): number => Math.min(...track.walls.map((entry) => distanceToSegment(point, entry.from, entry.to) - WALL_THICKNESS / 2), Number.POSITIVE_INFINITY);
