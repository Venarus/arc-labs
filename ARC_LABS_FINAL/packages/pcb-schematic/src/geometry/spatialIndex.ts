import type { BBox } from './shapes';

/**
 * Uniform grid spatial index for axis-aligned boxes.
 * Items are addressed by a caller-supplied integer handle. Queries return each
 * candidate once; the caller performs the exact test.
 */
export class GridIndex {
  private readonly cellSize: number;
  private readonly cells = new Map<number, number[]>();
  private readonly boxes: BBox[] = [];
  private stamps: Uint32Array = new Uint32Array(64);
  private stamp = 0;

  constructor(cellSize: number) {
    if (!(cellSize > 0)) {
      throw new Error('GridIndex cell size must be positive');
    }
    this.cellSize = cellSize;
  }

  get size(): number {
    return this.boxes.length;
  }

  private key(cellX: number, cellY: number): number {
    // 2^21 cells per axis around the origin; far beyond any supported board.
    return (cellX + 1048576) * 2097152 + (cellY + 1048576);
  }

  insert(handle: number, box: BBox): void {
    this.boxes[handle] = box;
    if (handle >= this.stamps.length) {
      const grown = new Uint32Array(Math.max(handle + 1, this.stamps.length * 2));
      grown.set(this.stamps);
      this.stamps = grown;
    }
    const x0 = Math.floor(box.minX / this.cellSize);
    const x1 = Math.floor(box.maxX / this.cellSize);
    const y0 = Math.floor(box.minY / this.cellSize);
    const y1 = Math.floor(box.maxY / this.cellSize);
    for (let cellX = x0; cellX <= x1; cellX += 1) {
      for (let cellY = y0; cellY <= y1; cellY += 1) {
        const key = this.key(cellX, cellY);
        const bucket = this.cells.get(key);
        if (bucket) {
          bucket.push(handle);
        } else {
          this.cells.set(key, [handle]);
        }
      }
    }
  }

  /** Handles whose boxes overlap the query box grown by `margin`. */
  query(box: BBox, margin = 0): number[] {
    const minX = box.minX - margin;
    const minY = box.minY - margin;
    const maxX = box.maxX + margin;
    const maxY = box.maxY + margin;
    this.stamp += 1;
    if (this.stamp === 0xffffffff) {
      this.stamps.fill(0);
      this.stamp = 1;
    }
    const result: number[] = [];
    const x0 = Math.floor(minX / this.cellSize);
    const x1 = Math.floor(maxX / this.cellSize);
    const y0 = Math.floor(minY / this.cellSize);
    const y1 = Math.floor(maxY / this.cellSize);
    for (let cellX = x0; cellX <= x1; cellX += 1) {
      for (let cellY = y0; cellY <= y1; cellY += 1) {
        const bucket = this.cells.get(this.key(cellX, cellY));
        if (!bucket) {
          continue;
        }
        for (const handle of bucket) {
          if (this.stamps[handle] === this.stamp) {
            continue;
          }
          this.stamps[handle] = this.stamp;
          const candidate = this.boxes[handle];
          if (
            candidate &&
            candidate.minX <= maxX &&
            candidate.maxX >= minX &&
            candidate.minY <= maxY &&
            candidate.maxY >= minY
          ) {
            result.push(handle);
          }
        }
      }
    }
    return result;
  }

  queryPoint(x: number, y: number, margin = 0): number[] {
    return this.query({ minX: x, minY: y, maxX: x, maxY: y }, margin);
  }
}
