/** Disjoint-set forest over string keys with path compression and union by size. */
export class UnionFind {
  private readonly parent = new Map<string, string>();
  private readonly size = new Map<string, number>();

  add(key: string): void {
    if (!this.parent.has(key)) {
      this.parent.set(key, key);
      this.size.set(key, 1);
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

  union(a: string, b: string): string {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA === rootB) {
      return rootA;
    }
    const sizeA = this.size.get(rootA) as number;
    const sizeB = this.size.get(rootB) as number;
    const [large, small] = sizeA >= sizeB ? [rootA, rootB] : [rootB, rootA];
    this.parent.set(small, large);
    this.size.set(large, sizeA + sizeB);
    return large;
  }

  connected(a: string, b: string): boolean {
    return this.find(a) === this.find(b);
  }
}
