/**
 * Seyrek doğrusal cebir: CSC yapı kurulumu, en küçük derece sıralaması ve
 * eşik kısmi pivotlamalı sol-bakışlı (Gilbert–Peierls) LU ayrıştırması.
 *
 * Tasarım notları
 * - Sıralama: A + Aᵀ deseni üzerinde en küçük derece (MNA matrisleri yapısal
 *   olarak simetriğe yakındır). Doldurmayı azaltır.
 * - Pivotlama: sütundaki en büyük öğeye göre `pivotRelativeTolerance` eşiğini
 *   sağlıyorsa köşegen tercih edilir (seyrekliği korur), aksi halde en büyük öğe.
 * - `refactor`: aynı desen ve pivot sırası ile yalnızca sayısal yeniden
 *   ayrıştırma; Newton yinelemeleri ve zaman adımları arasında matris yeniden
 *   kullanımı sağlar. Pivot bozulursa `false` döner ve çağıran tam ayrıştırma yapar.
 *
 * Algoritma: J. R. Gilbert, T. Peierls, "Sparse partial pivoting in time
 * proportional to arithmetic operations", SIAM J. Sci. Stat. Comput. 9 (1988).
 * Bu dosya yayımlanmış algoritmanın özgün bir uygulamasıdır.
 */

import type { FactorStatus } from './dense.ts';

export interface CscPattern {
  n: number;
  colPtr: Int32Array;
  rowIdx: Int32Array;
  /** Üçlü (triplet) sırası -> CSC konumu. */
  tripletToCsc: Int32Array;
}

/** Benzersiz (satır, sütun) üçlülerinden CSC deseni kurar. */
export function buildCscPattern(n: number, rows: ArrayLike<number>, cols: ArrayLike<number>): CscPattern {
  const nnz = rows.length;
  const colPtr = new Int32Array(n + 1);
  for (let k = 0; k < nnz; k++) {
    const col = cols[k] as number;
    colPtr[col + 1] = (colPtr[col + 1] as number) + 1;
  }
  for (let j = 0; j < n; j++) colPtr[j + 1] = (colPtr[j + 1] as number) + (colPtr[j] as number);
  const next = colPtr.slice(0, n);
  const rowIdx = new Int32Array(nnz);
  const tripletToCsc = new Int32Array(nnz);
  for (let k = 0; k < nnz; k++) {
    const col = cols[k] as number;
    const position = next[col] as number;
    next[col] = position + 1;
    rowIdx[position] = rows[k] as number;
    tripletToCsc[k] = position;
  }
  return { n, colPtr, rowIdx, tripletToCsc };
}

/** İkili en küçük yığın: (anahtar, değer) çiftleri; eşitlikte küçük değer önce (belirlenimci). */
class MinHeap {
  private keys: number[] = [];
  private values: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push(key: number, value: number): void {
    const keys = this.keys;
    const values = this.values;
    let index = keys.length;
    keys.push(key);
    values.push(value);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      const pk = keys[parent] as number;
      const pv = values[parent] as number;
      if (pk < key || (pk === key && pv <= value)) break;
      keys[index] = pk;
      values[index] = pv;
      index = parent;
    }
    keys[index] = key;
    values[index] = value;
  }

  /** En küçük öğeyi çıkarır; `out[0]` anahtar, `out[1]` değer. */
  pop(out: [number, number]): boolean {
    const keys = this.keys;
    const values = this.values;
    const count = keys.length;
    if (count === 0) return false;
    out[0] = keys[0] as number;
    out[1] = values[0] as number;
    const lastKey = keys.pop() as number;
    const lastValue = values.pop() as number;
    const size = count - 1;
    if (size > 0) {
      let index = 0;
      for (;;) {
        const left = 2 * index + 1;
        if (left >= size) break;
        const right = left + 1;
        let child = left;
        if (right < size) {
          const lk = keys[left] as number;
          const rk = keys[right] as number;
          if (rk < lk || (rk === lk && (values[right] as number) < (values[left] as number))) child = right;
        }
        const ck = keys[child] as number;
        const cv = values[child] as number;
        if (lastKey < ck || (lastKey === ck && lastValue <= cv)) break;
        keys[index] = ck;
        values[index] = cv;
        index = child;
      }
      keys[index] = lastKey;
      values[index] = lastValue;
    }
    return true;
  }
}

/**
 * A + Aᵀ deseni üzerinde en küçük derece sıralaması.
 * Dönen dizi `order[k]` = k. adımda elenen özgün sütun/satır indeksi.
 * İş bütçesi aşılırsa kalan düğümler doğal sırada eklenir (her zaman geçerli bir permütasyon döner).
 */
export function minimumDegreeOrdering(n: number, colPtr: Int32Array, rowIdx: Int32Array): Int32Array {
  const order = new Int32Array(n);
  if (n === 0) return order;
  const adjacency: Set<number>[] = new Array<Set<number>>(n);
  for (let i = 0; i < n; i++) adjacency[i] = new Set<number>();
  for (let j = 0; j < n; j++) {
    for (let p = colPtr[j] as number; p < (colPtr[j + 1] as number); p++) {
      const i = rowIdx[p] as number;
      if (i !== j) {
        (adjacency[i] as Set<number>).add(j);
        (adjacency[j] as Set<number>).add(i);
      }
    }
  }
  const eliminated = new Uint8Array(n);
  const heap = new MinHeap();
  for (let i = 0; i < n; i++) heap.push((adjacency[i] as Set<number>).size, i);

  const popped: [number, number] = [0, 0];
  let budget = 40_000_000;
  let count = 0;
  while (count < n && heap.pop(popped)) {
    const node = popped[1];
    if (eliminated[node] === 1) continue;
    const neighbours = adjacency[node] as Set<number>;
    if (neighbours.size !== popped[0]) continue; // eskimiş kayıt
    eliminated[node] = 1;
    order[count++] = node;
    const list = Array.from(neighbours);
    budget -= list.length * list.length;
    for (const neighbour of list) (adjacency[neighbour] as Set<number>).delete(node);
    if (budget > 0) {
      for (let a = 0; a < list.length; a++) {
        const setA = adjacency[list[a] as number] as Set<number>;
        for (let b = a + 1; b < list.length; b++) {
          const nodeB = list[b] as number;
          if (!setA.has(nodeB)) {
            setA.add(nodeB);
            (adjacency[nodeB] as Set<number>).add(list[a] as number);
          }
        }
      }
    }
    neighbours.clear();
    for (const neighbour of list) heap.push((adjacency[neighbour] as Set<number>).size, neighbour);
    if (budget <= 0) break;
  }
  // Bütçe bittiyse veya yığın tükendiyse kalanları doğal sırada ekle.
  if (count < n) {
    for (let i = 0; i < n; i++) {
      if (eliminated[i] === 0) order[count++] = i;
    }
  }
  return order;
}

export interface SparseLUOptions {
  pivotAbsoluteTolerance: number;
  pivotRelativeTolerance: number;
  /** `refactor` sırasında pivot/sütun en büyüğü oranı bunun altına düşerse tam ayrıştırma istenir. */
  refactorPivotRatio?: number;
}

export class SparseLU {
  readonly n: number;
  private readonly colPtr: Int32Array;
  private readonly rowIdx: Int32Array;
  private readonly order: Int32Array;
  private readonly options: Required<SparseLUOptions>;

  // L: sütun başına ilk öğe pivot satırıdır (değer 1). Satır indeksleri özgün satır numarasıdır.
  private lp: Int32Array;
  private li: Int32Array;
  private lx: Float64Array;
  // U: satır indeksleri pivot uzayındadır; sütunun son öğesi köşegendir.
  private up: Int32Array;
  private ui: Int32Array;
  private ux: Float64Array;

  private readonly pinv: Int32Array;
  private readonly x: Float64Array;
  private readonly xi: Int32Array;
  private readonly stack: Int32Array;
  private readonly cursor: Int32Array;
  private readonly mark: Int32Array;
  private readonly work: Float64Array;
  private factored = false;

  /** İstatistikler (performans raporu için). */
  nnzL = 0;
  nnzU = 0;
  fullFactorizations = 0;
  refactorizations = 0;

  constructor(pattern: { n: number; colPtr: Int32Array; rowIdx: Int32Array }, options: SparseLUOptions) {
    const n = pattern.n;
    this.n = n;
    this.colPtr = pattern.colPtr;
    this.rowIdx = pattern.rowIdx;
    this.options = {
      pivotAbsoluteTolerance: options.pivotAbsoluteTolerance,
      pivotRelativeTolerance: options.pivotRelativeTolerance,
      refactorPivotRatio: options.refactorPivotRatio ?? 1e-6,
    };
    this.order = minimumDegreeOrdering(n, pattern.colPtr, pattern.rowIdx);
    const initial = Math.max(16, 4 * pattern.rowIdx.length + n);
    this.lp = new Int32Array(n + 1);
    this.li = new Int32Array(initial);
    this.lx = new Float64Array(initial);
    this.up = new Int32Array(n + 1);
    this.ui = new Int32Array(initial);
    this.ux = new Float64Array(initial);
    this.pinv = new Int32Array(n);
    this.x = new Float64Array(n);
    this.xi = new Int32Array(n);
    this.stack = new Int32Array(n);
    this.cursor = new Int32Array(n);
    this.mark = new Int32Array(n);
    this.work = new Float64Array(n);
  }

  get isFactored(): boolean {
    return this.factored;
  }

  private growL(minimum: number): void {
    let capacity = this.li.length;
    if (capacity >= minimum) return;
    while (capacity < minimum) capacity *= 2;
    const li = new Int32Array(capacity);
    li.set(this.li);
    const lx = new Float64Array(capacity);
    lx.set(this.lx);
    this.li = li;
    this.lx = lx;
  }

  private growU(minimum: number): void {
    let capacity = this.ui.length;
    if (capacity >= minimum) return;
    while (capacity < minimum) capacity *= 2;
    const ui = new Int32Array(capacity);
    ui.set(this.ui);
    const ux = new Float64Array(capacity);
    ux.set(this.ux);
    this.ui = ui;
    this.ux = ux;
  }

  /** Pivotlamalı tam ayrıştırma. `values` CSC sırasındadır. */
  factor(values: ArrayLike<number>): FactorStatus {
    const n = this.n;
    const colPtr = this.colPtr;
    const rowIdx = this.rowIdx;
    const pinv = this.pinv;
    const x = this.x;
    const xi = this.xi;
    const stack = this.stack;
    const cursor = this.cursor;
    const mark = this.mark;
    const lp = this.lp;
    const up = this.up;
    const absTol = this.options.pivotAbsoluteTolerance;
    const relTol = this.options.pivotRelativeTolerance;

    this.factored = false;
    pinv.fill(-1);
    mark.fill(-1);
    x.fill(0);
    let lnz = 0;
    let unz = 0;
    let minPivot = Number.POSITIVE_INFINITY;
    let maxPivot = 0;

    for (let k = 0; k < n; k++) {
      const col = this.order[k] as number;
      lp[k] = lnz;
      up[k] = unz;

      // --- Simgesel aşama: L grafiğinde derinlik öncelikli erişim (ters son-sıra = topolojik sıra)
      let top = n;
      for (let p = colPtr[col] as number; p < (colPtr[col + 1] as number); p++) {
        const start = rowIdx[p] as number;
        if (mark[start] === k) continue;
        let head = 0;
        stack[0] = start;
        mark[start] = k;
        const startColumn = pinv[start] as number;
        cursor[0] = startColumn < 0 ? 0 : (lp[startColumn] as number) + 1;
        while (head >= 0) {
          const node = stack[head] as number;
          const column = pinv[node] as number;
          let descended = false;
          if (column >= 0) {
            // column < k olduğundan lp[column + 1] bu sütunun başında (lp[k] = lnz) tanımlıdır.
            const end = lp[column + 1] as number;
            let q = cursor[head] as number;
            while (q < end) {
              const child = this.li[q] as number;
              q++;
              if (mark[child] !== k) {
                mark[child] = k;
                cursor[head] = q;
                head++;
                stack[head] = child;
                const childColumn = pinv[child] as number;
                cursor[head] = childColumn < 0 ? 0 : (lp[childColumn] as number) + 1;
                descended = true;
                break;
              }
            }
            if (!descended) cursor[head] = q;
          }
          if (!descended) {
            head--;
            top--;
            xi[top] = node;
          }
        }
      }

      // --- Sayısal aşama: x = L \ A(:, col)
      for (let p = colPtr[col] as number; p < (colPtr[col + 1] as number); p++) {
        const row = rowIdx[p] as number;
        x[row] = (x[row] as number) + (values[p] as number);
      }
      const reach = n - top;
      this.growU(unz + reach + 1);
      this.growL(lnz + reach + 1);
      const li = this.li;
      const lx = this.lx;
      const ui = this.ui;
      const ux = this.ux;

      for (let p = top; p < n; p++) {
        const row = xi[p] as number;
        const column = pinv[row] as number;
        if (column < 0) continue;
        const value = x[row] as number;
        ui[unz] = column;
        ux[unz] = value;
        unz++;
        if (value !== 0) {
          const end = lp[column + 1] as number;
          for (let q = (lp[column] as number) + 1; q < end; q++) {
            const target = li[q] as number;
            x[target] = (x[target] as number) - (lx[q] as number) * value;
          }
        }
      }

      // --- Pivot seçimi
      let pivotRow = -1;
      let largest = 0;
      for (let p = top; p < n; p++) {
        const row = xi[p] as number;
        if ((pinv[row] as number) >= 0) continue;
        const magnitude = Math.abs(x[row] as number);
        if (magnitude > largest) {
          largest = magnitude;
          pivotRow = row;
        }
      }
      if (pivotRow < 0 || !(largest > absTol)) {
        for (let p = top; p < n; p++) x[xi[p] as number] = 0;
        return { ok: false, singularColumn: col, pivotRatio: 0 };
      }
      if (mark[col] === k && (pinv[col] as number) < 0 && Math.abs(x[col] as number) >= relTol * largest) {
        pivotRow = col; // köşegen tercihi
      }
      const pivot = x[pivotRow] as number;
      const pivotMagnitude = Math.abs(pivot);
      if (pivotMagnitude < minPivot) minPivot = pivotMagnitude;
      if (pivotMagnitude > maxPivot) maxPivot = pivotMagnitude;

      ui[unz] = k;
      ux[unz] = pivot;
      unz++;
      li[lnz] = pivotRow;
      lx[lnz] = 1;
      lnz++;
      for (let p = top; p < n; p++) {
        const row = xi[p] as number;
        if ((pinv[row] as number) < 0 && row !== pivotRow) {
          li[lnz] = row;
          lx[lnz] = (x[row] as number) / pivot;
          lnz++;
        }
        x[row] = 0;
      }
      pinv[pivotRow] = k;
    }
    lp[n] = lnz;
    up[n] = unz;
    this.nnzL = lnz;
    this.nnzU = unz;
    this.factored = true;
    this.fullFactorizations++;
    return { ok: true, singularColumn: -1, pivotRatio: maxPivot > 0 ? minPivot / maxPivot : 0 };
  }

  /**
   * Aynı desen ve pivot sırasıyla sayısal yeniden ayrıştırma.
   * Pivot kabul edilemez ölçüde küçülürse `false` döner (çarpanlar geçersizdir; `factor` çağrılmalıdır).
   */
  refactor(values: ArrayLike<number>): boolean {
    if (!this.factored) return false;
    const n = this.n;
    const colPtr = this.colPtr;
    const rowIdx = this.rowIdx;
    const x = this.x;
    const lp = this.lp;
    const li = this.li;
    const lx = this.lx;
    const up = this.up;
    const ui = this.ui;
    const ux = this.ux;
    const absTol = this.options.pivotAbsoluteTolerance;
    const ratioTol = this.options.refactorPivotRatio;

    for (let k = 0; k < n; k++) {
      const col = this.order[k] as number;
      for (let p = colPtr[col] as number; p < (colPtr[col + 1] as number); p++) {
        const row = rowIdx[p] as number;
        x[row] = (x[row] as number) + (values[p] as number);
      }
      const uEnd = (up[k + 1] as number) - 1;
      for (let p = up[k] as number; p < uEnd; p++) {
        const column = ui[p] as number;
        const start = lp[column] as number;
        const pivotRowOfColumn = li[start] as number;
        const value = x[pivotRowOfColumn] as number;
        ux[p] = value;
        x[pivotRowOfColumn] = 0;
        if (value !== 0) {
          const end = lp[column + 1] as number;
          for (let q = start + 1; q < end; q++) {
            const target = li[q] as number;
            x[target] = (x[target] as number) - (lx[q] as number) * value;
          }
        }
      }
      const lStart = lp[k] as number;
      const lEnd = lp[k + 1] as number;
      const pivotRow = li[lStart] as number;
      const pivot = x[pivotRow] as number;
      x[pivotRow] = 0;
      let largest = Math.abs(pivot);
      for (let q = lStart + 1; q < lEnd; q++) {
        const magnitude = Math.abs(x[li[q] as number] as number);
        if (magnitude > largest) largest = magnitude;
      }
      const pivotMagnitude = Math.abs(pivot);
      if (!(pivotMagnitude > absTol) || pivotMagnitude < ratioTol * largest) {
        for (let q = lStart + 1; q < lEnd; q++) x[li[q] as number] = 0;
        // Sonraki sütunlara ait kalıntı olmadığından x temizdir.
        this.factored = false;
        return false;
      }
      ux[uEnd] = pivot;
      for (let q = lStart + 1; q < lEnd; q++) {
        const row = li[q] as number;
        lx[q] = (x[row] as number) / pivot;
        x[row] = 0;
      }
    }
    this.refactorizations++;
    return true;
  }

  /** A·x = b çözümü. `b` değişmez; `out` ile aynı dizi olabilir. */
  solve(b: ArrayLike<number>, out: Float64Array): void {
    const n = this.n;
    const lp = this.lp;
    const li = this.li;
    const lx = this.lx;
    const up = this.up;
    const ui = this.ui;
    const ux = this.ux;
    const x = this.x;
    const y = this.work;
    for (let i = 0; i < n; i++) x[i] = b[i] as number;
    // L·y = P·b (özgün satır uzayında ileri yerine koyma)
    for (let k = 0; k < n; k++) {
      const start = lp[k] as number;
      const value = x[li[start] as number] as number;
      y[k] = value;
      if (value !== 0) {
        const end = lp[k + 1] as number;
        for (let q = start + 1; q < end; q++) {
          const target = li[q] as number;
          x[target] = (x[target] as number) - (lx[q] as number) * value;
        }
      }
    }
    // U·z = y (geri yerine koyma)
    for (let k = n - 1; k >= 0; k--) {
      const end = (up[k + 1] as number) - 1;
      const value = (y[k] as number) / (ux[end] as number);
      y[k] = value;
      if (value !== 0) {
        for (let p = up[k] as number; p < end; p++) {
          const target = ui[p] as number;
          y[target] = (y[target] as number) - (ux[p] as number) * value;
        }
      }
    }
    x.fill(0);
    for (let k = 0; k < n; k++) out[this.order[k] as number] = y[k] as number;
  }
}
