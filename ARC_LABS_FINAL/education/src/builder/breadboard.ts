/**
 * A breadboard as the layout sees it: holes with their positions, the strips that join them and
 * the power rails. Read from the definition of the board in the component library.
 */
import { electricalPinOf } from '@notreda/components';
import type { ComponentDefinition } from '@notreda/shared';
import type { Box } from './geometry';

export type RailId = 'tp' | 'tn' | 'bp' | 'bn';

export interface Hole {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Identifier of the strip (the electrical pin of the board the hole belongs to). */
  strip: string;
  /** Rail the hole belongs to, or null for a hole of a terminal strip. */
  rail: RailId | null;
  /** Row letter (a-j) and column number of a terminal hole. */
  row: string;
  column: number;
}

const TERMINAL = /^([a-j])(\d+)$/;
const RAIL = /^(tp|tn|bp|bn)(\d+)$/;
const CELL = 2.54;

export class BoardModel {
  readonly holes = new Map<string, Hole>();
  readonly strips = new Map<string, Hole[]>();
  readonly terminalHoles: Hole[] = [];
  readonly columns: number;
  /** Height of the surface the parts sit on. */
  readonly surfaceY: number;
  readonly bounds: Box;
  private readonly cells = new Map<string, Hole[]>();

  constructor(readonly definition: ComponentDefinition) {
    let columns = 0;
    let surface = 0;
    for (const pin of definition.pins) {
      const position = pin.position;
      if (!position) continue;
      const terminal = TERMINAL.exec(pin.id);
      const rail = RAIL.exec(pin.id);
      if (!terminal && !rail) continue;
      const hole: Hole = {
        id: pin.id,
        x: position.x,
        y: position.y,
        z: position.z,
        strip: electricalPinOf(definition, pin.id),
        rail: rail ? (rail[1] as RailId) : null,
        row: terminal ? (terminal[1] as string) : '',
        column: Number((terminal ?? rail)?.[2] ?? 0),
      };
      this.holes.set(hole.id, hole);
      const strip = this.strips.get(hole.strip);
      if (strip) strip.push(hole);
      else this.strips.set(hole.strip, [hole]);
      if (terminal) {
        this.terminalHoles.push(hole);
        columns = Math.max(columns, hole.column);
      }
      surface = position.y;
      const key = BoardModel.cell(hole.x, hole.z);
      const cell = this.cells.get(key);
      if (cell) cell.push(hole);
      else this.cells.set(key, [hole]);
    }
    if (this.terminalHoles.length === 0) throw new Error(`${definition.id} has no terminal holes`);
    this.columns = columns;
    this.surfaceY = surface;
    const engine = definition.extensions?.['@notreda/engine3d'] as { bounds?: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } } | undefined;
    const min = engine?.bounds?.min ?? { x: -42, y: 0, z: -28 };
    const max = engine?.bounds?.max ?? { x: 42, y: 8.5, z: 28 };
    this.bounds = { minX: min.x, maxX: max.x, minY: min.y, maxY: max.y, minZ: min.z, maxZ: max.z };
    // Left to right, and within a column from the front row to the back row.
    this.terminalHoles.sort((first, second) => first.column - second.column || second.z - first.z);
  }

  private static cell(x: number, z: number): string {
    return `${Math.round(x / CELL)}:${Math.round(z / CELL)}`;
  }

  hole(id: string): Hole {
    const hole = this.holes.get(id);
    if (!hole) throw new Error(`The breadboard has no hole "${id}"`);
    return hole;
  }

  /** The hole nearest to a point, when one lies within `tolerance` millimetres. */
  nearest(x: number, z: number, tolerance: number): Hole | undefined {
    const column = Math.round(x / CELL);
    const row = Math.round(z / CELL);
    let best: Hole | undefined;
    let bestDistance = tolerance;
    for (let dc = -1; dc <= 1; dc += 1) {
      for (let dr = -1; dr <= 1; dr += 1) {
        for (const hole of this.cells.get(`${column + dc}:${row + dr}`) ?? []) {
          const distance = Math.hypot(hole.x - x, hole.z - z);
          if (distance <= bestDistance) {
            best = hole;
            bestDistance = distance;
          }
        }
      }
    }
    return best;
  }

  holesOfStrip(strip: string): Hole[] {
    return this.strips.get(strip) ?? [];
  }

  /** The holes of a rail, left to right. */
  rail(rail: RailId): Hole[] {
    return [...this.holes.values()].filter((hole) => hole.rail === rail).sort((first, second) => first.x - second.x);
  }
}
