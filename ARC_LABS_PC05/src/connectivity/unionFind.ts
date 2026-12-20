/** Union-find over string keys with path compression and deterministic roots. */
export class UnionFind {
  private readonly parent = new Map<string, string>();
  private readonly rank = new Map<string, number>();

  add(key: string): void {
    if (!this.parent.has(key)) {
      this.parent.set(key, key);
      this.rank.set(key, 0);
    }
  }

  has(key: string): boolean {
    return this.parent.has(key);
  }

  find(key: string): string {
    this.add(key);
    let root = key;
    for (;;) {
      const next = this.parent.get(root) as string;
      if (next === root) {
        break;
      }
      root = next;
    }
    let current = key;
    while (current !== root) {
      const next = this.parent.get(current) as string;
      this.parent.set(current, root);
      current = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA === rootB) {
      return;
    }
    const rankA = this.rank.get(rootA) ?? 0;
    const rankB = this.rank.get(rootB) ?? 0;
    if (rankA < rankB) {
      this.parent.set(rootA, rootB);
    } else if (rankA > rankB) {
      this.parent.set(rootB, rootA);
    } else {
      this.parent.set(rootB, rootA);
      this.rank.set(rootA, rankA + 1);
    }
  }

  connected(a: string, b: string): boolean {
    return this.has(a) && this.has(b) && this.find(a) === this.find(b);
  }

  /** Members grouped by root, in insertion order. */
  groups(): Map<string, string[]> {
    const result = new Map<string, string[]>();
    for (const key of this.parent.keys()) {
      const root = this.find(key);
      const members = result.get(root);
      if (members) {
        members.push(key);
      } else {
        result.set(root, [key]);
      }
    }
    return result;
  }
}

/** Union-find over dense integer handles (used by the PCB copper connectivity). */
export class IntUnionFind {
  private readonly parent: Int32Array;

  constructor(size: number) {
    this.parent = new Int32Array(size);
    for (let index = 0; index < size; index += 1) {
      this.parent[index] = index;
    }
  }

  find(value: number): number {
    let root = value;
    while (this.parent[root] !== root) {
      root = this.parent[root] as number;
    }
    let current = value;
    while (current !== root) {
      const next = this.parent[current] as number;
      this.parent[current] = root;
      current = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) {
      // Smaller index becomes the root so results are deterministic.
      if (rootA < rootB) {
        this.parent[rootB] = rootA;
      } else {
        this.parent[rootA] = rootB;
      }
    }
  }
}
