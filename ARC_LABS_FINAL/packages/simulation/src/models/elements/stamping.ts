/**
 * Çok uçlu (doğrusal olmayan) elemanlar için ortak damgalama yardımcısı.
 *
 * Eleman, doğrusallaştırma noktasında her satır için artığı `f` (düğüm
 * satırlarında düğümden elemana doğru akan akım; dal satırlarında denklem
 * artığı) ve Jacobian'ı `j = ∂f/∂x` doldurur. `stamp`, Newton–Raphson eşlik
 * modelini kurar:
 *
 *     A += J,   b_r += Σ_c J_rc · x_c − f_r
 *
 * Böylece A·x_yeni = b çözümü, f(x) + J·(x_yeni − x) = 0 doğrusallaştırmasıdır.
 */

import type { AcLoadContext, LoadContext, SetupContext } from '../../solver/circuit.ts';

export class TerminalStamp {
  readonly size: number;
  /** Satır/sütunların bilinmeyen indeksleri. */
  readonly index: Int32Array;
  /** Artık vektörü (doğrusallaştırma noktasında). */
  readonly f: Float64Array;
  /** Jacobian (satır öncelikli, size × size). */
  readonly j: Float64Array;
  private readonly handles: Int32Array;

  constructor(size: number) {
    this.size = size;
    this.index = new Int32Array(size);
    this.f = new Float64Array(size);
    this.j = new Float64Array(size * size);
    this.handles = new Int32Array(size * size);
  }

  /** Düğüm numaralarından bilinmeyen indekslerini ve matris tutamaçlarını kurar. */
  setupNodes(ctx: SetupContext, nodes: readonly number[]): void {
    const indices: number[] = [];
    for (let k = 0; k < this.size; k++) indices.push(ctx.eq(nodes[k] as number));
    this.setupIndices(ctx, indices);
  }

  /** Bilinmeyen indekslerinden (düğüm veya dal) matris tutamaçlarını kurar. */
  setupIndices(ctx: SetupContext, indices: readonly number[]): void {
    for (let r = 0; r < this.size; r++) this.index[r] = indices[r] as number;
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        this.handles[r * this.size + c] = ctx.entry(this.index[r] as number, this.index[c] as number);
      }
    }
  }

  clear(): void {
    this.f.fill(0);
    this.j.fill(0);
  }

  /** f_r += değer */
  addF(row: number, value: number): void {
    this.f[row] = (this.f[row] as number) + value;
  }

  /** J_rc += değer */
  addJ(row: number, column: number, value: number): void {
    const k = row * this.size + column;
    this.j[k] = (this.j[k] as number) + value;
  }

  /**
   * `from` ucundan `to` ucuna akan `current` akımını ekler; `gains[c]` akımın c. bilinmeyene
   * göre türevidir (verilmeyen sütunlar 0).
   */
  addBranch(from: number, to: number, current: number, columns: readonly number[], gains: readonly number[]): void {
    this.addF(from, current);
    this.addF(to, -current);
    for (let k = 0; k < columns.length; k++) {
      const column = columns[k] as number;
      const gain = gains[k] as number;
      this.addJ(from, column, gain);
      this.addJ(to, column, -gain);
    }
  }

  /** İki uç arasına doğrusal iletkenlik ekler (akım a → b = g·(v_a − v_b)). */
  addConductance(a: number, b: number, g: number, va: number, vb: number): void {
    const current = g * (va - vb);
    this.addF(a, current);
    this.addF(b, -current);
    this.addJ(a, a, g);
    this.addJ(a, b, -g);
    this.addJ(b, a, -g);
    this.addJ(b, b, g);
  }

  /** Doğrusallaştırma noktasındaki bilinmeyen değeri. */
  value(x: Float64Array, row: number): number {
    return x[this.index[row] as number] as number;
  }

  /** Newton eşlik modelini damgalar. `x` doğrusallaştırma noktasıdır. */
  stamp(ctx: LoadContext, x: Float64Array = ctx.x): void {
    const { size, index, f, j, handles } = this;
    const A = ctx.A;
    const b = ctx.b;
    for (let r = 0; r < size; r++) {
      let equivalent = -(f[r] as number);
      for (let c = 0; c < size; c++) {
        const gain = j[r * size + c] as number;
        if (gain === 0) continue;
        const handle = handles[r * size + c] as number;
        A[handle] = (A[handle] as number) + gain;
        equivalent += gain * (x[index[c] as number] as number);
      }
      const row = index[r] as number;
      b[row] = (b[row] as number) + equivalent;
    }
  }

  /** Küçük sinyal: son doğrusallaştırmadaki Jacobian gerçek kısma eklenir. */
  stampAcReal(ctx: AcLoadContext, jacobian: Float64Array = this.j): void {
    const { size, handles } = this;
    const A = ctx.Are;
    for (let k = 0; k < size * size; k++) {
      const gain = jacobian[k] as number;
      if (gain === 0) continue;
      const handle = handles[k] as number;
      A[handle] = (A[handle] as number) + gain;
    }
  }

  /** Küçük sinyal sanal kısım: `value` (ω·C vb.) (satır, sütun) girdisine eklenir. */
  addAcImag(ctx: AcLoadContext, row: number, column: number, value: number): void {
    const handle = this.handles[row * this.size + column] as number;
    ctx.Aim[handle] = (ctx.Aim[handle] as number) + value;
  }
}
