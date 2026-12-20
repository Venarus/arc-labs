/** Ayrık küme (union–find): yol sıkıştırma + boyuta göre birleştirme. */
export class UnionFind {
  private parent: Int32Array;
  private size: Int32Array;
  private count: number;

  constructor(capacity = 16) {
    this.parent = new Int32Array(Math.max(1, capacity));
    this.size = new Int32Array(Math.max(1, capacity));
    this.count = 0;
  }

  /** Yeni bir öğe ekler ve indeksini döndürür. */
  add(): number {
    if (this.count === this.parent.length) {
      const parent = new Int32Array(this.count * 2);
      parent.set(this.parent);
      const size = new Int32Array(this.count * 2);
      size.set(this.size);
      this.parent = parent;
      this.size = size;
    }
    const index = this.count++;
    this.parent[index] = index;
    this.size[index] = 1;
    return index;
  }

  get length(): number {
    return this.count;
  }

  find(index: number): number {
    const parent = this.parent;
    let root = index;
    while ((parent[root] as number) !== root) root = parent[root] as number;
    let current = index;
    while ((parent[current] as number) !== root) {
      const next = parent[current] as number;
      parent[current] = root;
      current = next;
    }
    return root;
  }

  /** İki kümeyi birleştirir; zaten aynı kümedeyseler false döner. */
  union(a: number, b: number): boolean {
    let rootA = this.find(a);
    let rootB = this.find(b);
    if (rootA === rootB) return false;
    if ((this.size[rootA] as number) < (this.size[rootB] as number)) {
      const tmp = rootA;
      rootA = rootB;
      rootB = tmp;
    }
    this.parent[rootB] = rootA;
    this.size[rootA] = (this.size[rootA] as number) + (this.size[rootB] as number);
    return true;
  }

  connected(a: number, b: number): boolean {
    return this.find(a) === this.find(b);
  }
}

/**
 * Ağırlıklı ayrık küme: her öğe için köküne göre potansiyel farkı tutar.
 * İdeal gerilim kaynağı döngülerinin ve çelişkilerinin bulunmasında kullanılır.
 */
export class PotentialUnionFind {
  private readonly parent: Int32Array;
  /** potential[i] = V(i) − V(parent[i]) */
  private readonly potential: Float64Array;

  constructor(size: number) {
    this.parent = new Int32Array(size);
    this.potential = new Float64Array(size);
    for (let i = 0; i < size; i++) this.parent[i] = i;
  }

  /** Kökü döndürür; `offset()` ile öğenin köke göre potansiyeli okunur. */
  find(index: number): number {
    const path: number[] = [];
    let current = index;
    while ((this.parent[current] as number) !== current) {
      path.push(current);
      current = this.parent[current] as number;
    }
    const root = current;
    // Yol sıkıştırma: kökten geriye doğru potansiyelleri biriktir.
    for (let i = path.length - 1; i >= 0; i--) {
      const node = path[i] as number;
      const parent = this.parent[node] as number;
      if (parent !== root) {
        this.potential[node] = (this.potential[node] as number) + (this.potential[parent] as number);
        this.parent[node] = root;
      }
    }
    return root;
  }

  /** V(index) − V(kök). Önce `find` çağrılmış olmalıdır. */
  offset(index: number): number {
    this.find(index);
    return (this.parent[index] as number) === index ? 0 : (this.potential[index] as number);
  }

  /**
   * V(a) − V(b) = voltage kısıtını ekler.
   * Dönüş: 'merged' yeni bağlantı; 'redundant' zaten sağlanan döngü; 'conflict' çelişen döngü.
   */
  constrain(a: number, b: number, voltage: number, tolerance = 1e-9): 'merged' | 'redundant' | 'conflict' {
    const rootA = this.find(a);
    const rootB = this.find(b);
    const offsetA = this.offset(a);
    const offsetB = this.offset(b);
    if (rootA === rootB) {
      const existing = offsetA - offsetB;
      const scale = Math.max(1, Math.abs(existing), Math.abs(voltage));
      return Math.abs(existing - voltage) <= tolerance * scale ? 'redundant' : 'conflict';
    }
    // rootA'yı rootB'ye bağla: V(rootA) − V(rootB) = voltage − offsetA + offsetB
    this.parent[rootA] = rootB;
    this.potential[rootA] = voltage - offsetA + offsetB;
    return 'merged';
  }

  /** Aynı kümedeyseler V(a) − V(b); değilse null. */
  difference(a: number, b: number): number | null {
    if (this.find(a) !== this.find(b)) return null;
    return this.offset(a) - this.offset(b);
  }
}
