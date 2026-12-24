/**
 * MNA matris yapısı ve doğrusal sistemler.
 *
 * Elemanlar kurulum aşamasında `MatrixStructure.entry(satır, sütun)` ile
 * tutamaç (handle) alır ve yükleme döngüsünde doğrudan `A[tutamaç] += g`
 * yazar (karma tablo araması yok; desen ve tutamaçlar tüm analizlerde yeniden
 * kullanılır). Toprak düğümü `n` indeksindeki kukla bilinmeyene, toprak içeren
 * matris girdileri 0 numaralı kukla tutamaca eşlenir; böylece damgalama dalsızdır.
 */

import { ComplexDenseLU, DenseLU } from '../math/dense.ts';
import type { FactorStatus } from '../math/dense.ts';
import { SparseLU, buildCscPattern } from '../math/sparse.ts';

export class MatrixStructure {
  readonly n: number;
  readonly rows: number[] = [];
  readonly cols: number[] = [];
  private readonly lookup = new Map<number, number>();
  private frozen = false;

  constructor(n: number) {
    this.n = n;
  }

  /** (satır, sütun) için tutamaç döndürür; toprak (n) içeren girdiler kukla tutamaç 0 alır. */
  entry(row: number, col: number): number {
    const n = this.n;
    if (row === n || col === n) return 0;
    if (row < 0 || col < 0 || row > n || col > n || !Number.isInteger(row) || !Number.isInteger(col)) {
      throw new RangeError(`Geçersiz matris indeksi (${row}, ${col}); n = ${n}`);
    }
    const key = row * (n + 1) + col;
    let handle = this.lookup.get(key);
    if (handle === undefined) {
      if (this.frozen) throw new Error('Matris yapısı donduruldu; yeni girdi eklenemez.');
      handle = this.rows.length + 1;
      this.rows.push(row);
      this.cols.push(col);
      this.lookup.set(key, handle);
    }
    return handle;
  }

  freeze(): void {
    this.frozen = true;
  }

  get nnz(): number {
    return this.rows.length;
  }
}

export interface ResidualInfo {
  /** En büyük mutlak artık. */
  maxAbs: number;
  /** En büyük (|r| - mutlakTolerans) / satırÖlçeği oranı; <= reltol ise yakınsamıştır. */
  maxScaled: number;
  worstRow: number;
}

export interface LinearSolverOptions {
  backend: 'dense' | 'sparse';
  pivotAbsoluteTolerance: number;
  pivotRelativeTolerance: number;
}

export interface SolverStatistics {
  factorizations: number;
  refactorizations: number;
  solves: number;
  refactorFallbacks: number;
}

export class RealLinearSystem {
  readonly structure: MatrixStructure;
  readonly n: number;
  readonly backend: 'dense' | 'sparse';
  /** Tutamaçla indekslenen matris değerleri; [0] kukla. */
  readonly A: Float64Array;
  /** Sağ taraf; [n] kukla (toprak). */
  readonly b: Float64Array;
  readonly stats: SolverStatistics = { factorizations: 0, refactorizations: 0, solves: 0, refactorFallbacks: 0 };

  private readonly rows: Int32Array;
  private readonly cols: Int32Array;
  private readonly options: LinearSolverOptions;
  private readonly dense: DenseLU | null;
  private readonly denseMatrix: Float64Array | null;
  private readonly sparse: SparseLU | null;
  private readonly cscValues: Float64Array | null;
  private readonly tripletToCsc: Int32Array | null;
  private readonly rowSum: Float64Array;
  private readonly rowScale: Float64Array;
  private readonly correction: Float64Array;
  /** Son artık hesabında en büyük satır ölçeği: toplanan terimlerin büyüklüğü, yani yuvarlama hatasının kaynağı. */
  largestScale = 0;

  constructor(structure: MatrixStructure, options: LinearSolverOptions) {
    structure.freeze();
    this.structure = structure;
    this.options = options;
    const n = structure.n;
    this.n = n;
    this.backend = options.backend;
    const nnz = structure.nnz;
    this.A = new Float64Array(nnz + 1);
    this.b = new Float64Array(n + 1);
    this.rows = Int32Array.from(structure.rows);
    this.cols = Int32Array.from(structure.cols);
    this.rowSum = new Float64Array(n + 1);
    this.rowScale = new Float64Array(n + 1);
    this.correction = new Float64Array(n + 1);
    if (options.backend === 'dense') {
      this.dense = new DenseLU(n);
      this.denseMatrix = new Float64Array(n * n);
      this.sparse = null;
      this.cscValues = null;
      this.tripletToCsc = null;
    } else {
      const pattern = buildCscPattern(n, this.rows, this.cols);
      this.sparse = new SparseLU(pattern, {
        pivotAbsoluteTolerance: options.pivotAbsoluteTolerance,
        pivotRelativeTolerance: options.pivotRelativeTolerance,
      });
      this.cscValues = new Float64Array(nnz);
      this.tripletToCsc = pattern.tripletToCsc;
      this.dense = null;
      this.denseMatrix = null;
    }
  }

  get nnz(): number {
    return this.rows.length;
  }

  /** L ve U çarpanlarındaki sıfır olmayan sayısı (seyrek arka uçta). */
  get factorNonzeros(): number {
    return this.sparse ? this.sparse.nnzL + this.sparse.nnzU : this.n * this.n;
  }

  clear(): void {
    this.A.fill(0);
    this.b.fill(0);
  }

  /**
   * A·x = b sistemini çözer; sonuç `out[0..n-1]`, `out[n]` = 0.
   * Seyrek arka uçta önce yeniden ayrıştırma (pivot sırası korunur) denenir;
   * sonucun artığı doğrulanır ve gerekirse tam pivotlamalı ayrıştırmaya dönülür.
   */
  solve(out: Float64Array): FactorStatus {
    const n = this.n;
    this.stats.solves++;
    let status: FactorStatus = { ok: true, singularColumn: -1, pivotRatio: 1 };
    if (n === 0) {
      out[0] = 0;
      return status;
    }
    if (this.dense && this.denseMatrix) {
      const matrix = this.denseMatrix;
      matrix.fill(0);
      const rows = this.rows;
      const cols = this.cols;
      const A = this.A;
      for (let k = 0; k < rows.length; k++) {
        const index = (rows[k] as number) * n + (cols[k] as number);
        matrix[index] = (matrix[index] as number) + (A[k + 1] as number);
      }
      status = this.dense.factor(matrix, this.options.pivotAbsoluteTolerance);
      this.stats.factorizations++;
      if (!status.ok) return status;
      this.dense.solve(this.b, out);
      out[n] = 0;
      this.refine(out);
      return status;
    }
    const sparse = this.sparse as SparseLU;
    const values = this.cscValues as Float64Array;
    const map = this.tripletToCsc as Int32Array;
    const A = this.A;
    for (let k = 0; k < map.length; k++) values[map[k] as number] = A[k + 1] as number;

    let reused = false;
    if (sparse.isFactored) {
      reused = sparse.refactor(values);
      if (reused) this.stats.refactorizations++;
    }
    if (!reused) {
      status = sparse.factor(values);
      this.stats.factorizations++;
      if (!status.ok) return status;
    }
    sparse.solve(this.b, out);
    out[n] = 0;
    if (!(this.refine(out) <= 1e-9) && reused) {
      // Eski pivot sırası bu değerler için yeterince kararlı değil: tam ayrıştırma.
      this.stats.refactorFallbacks++;
      status = sparse.factor(values);
      this.stats.factorizations++;
      if (!status.ok) return status;
      sparse.solve(this.b, out);
      out[n] = 0;
      this.refine(out);
    }
    return status;
  }

  /**
   * Çözümü bir adım iyileştirir ve kalan ölçekli artığı döndürür. Bir devrede 10⁶ Ω'luk bir dal denklemi ile
   * 10⁻⁹ S'lik kaçaklarla tutunan (boştaki motorun uçları gibi) düğümler yan yana durabilir; ayrıştırmanın
   * yuvarlama hatası o düğümlerde milivolt eder ve Newton yinelemesi yakınsayamaz. A·d = b − A·x çözülüp x'e
   * eklenince hata makine doğruluğuna iner. İyi çözülmüş sistemde yalnızca artık hesaplanır.
   */
  private refine(x: Float64Array): number {
    const { maxScaled } = this.residual(x, 0, 0);
    if (!(maxScaled > 1e-13) || maxScaled === Number.POSITIVE_INFINITY) return maxScaled;
    const { n, rowSum, correction } = this;
    if (this.dense) this.dense.solve(rowSum, correction);
    else (this.sparse as SparseLU).solve(rowSum, correction);
    for (let i = 0; i < n; i++) if (!Number.isFinite(correction[i] as number)) return maxScaled;
    for (let i = 0; i < n; i++) x[i] = (x[i] as number) - (correction[i] as number);
    return this.residual(x, 0, 0).maxScaled;
  }

  /**
   * r = A·x − b artığını hesaplar.
   * Satır i için ölçek = Σ|A_ij·x_j| + |b_i|; `maxScaled` = max(|r_i| − mutlakTol_i, 0) / ölçek_i.
   * @param nodeAbsTol düğüm (KCL) satırları için mutlak tolerans (A)
   * @param branchAbsTol dal satırları için mutlak tolerans (V)
   * @param nodeUnknowns düğüm bilinmeyeni sayısı (verilmezse tüm satırlar düğüm sayılır)
   */
  residual(x: Float64Array, nodeAbsTol: number, branchAbsTol: number, nodeUnknowns?: number): ResidualInfo {
    const n = this.n;
    const sum = this.rowSum;
    const scale = this.rowScale;
    const rows = this.rows;
    const cols = this.cols;
    const A = this.A;
    const b = this.b;
    for (let i = 0; i < n; i++) {
      const rhs = b[i] as number;
      sum[i] = -rhs;
      scale[i] = Math.abs(rhs);
    }
    for (let k = 0; k < rows.length; k++) {
      const row = rows[k] as number;
      const term = (A[k + 1] as number) * (x[cols[k] as number] as number);
      sum[row] = (sum[row] as number) + term;
      scale[row] = (scale[row] as number) + Math.abs(term);
    }
    const split = nodeUnknowns ?? n;
    let maxAbs = 0;
    let maxScaled = 0;
    let worstRow = -1;
    let largest = 0;
    for (let i = 0; i < n; i++) {
      const magnitude = Math.abs(sum[i] as number);
      if (magnitude > maxAbs) maxAbs = magnitude;
      if ((scale[i] as number) > largest) largest = scale[i] as number;
      const excess = magnitude - (i < split ? nodeAbsTol : branchAbsTol);
      if (excess > 0) {
        const rowScale = scale[i] as number;
        const scaled = rowScale > 0 ? excess / rowScale : Number.POSITIVE_INFINITY;
        if (scaled > maxScaled) {
          maxScaled = scaled;
          worstRow = i;
        }
      } else if (Number.isNaN(magnitude)) {
        maxScaled = Number.POSITIVE_INFINITY;
        worstRow = i;
      }
    }
    this.largestScale = largest;
    return { maxAbs, maxScaled, worstRow };
  }
}

/**
 * Karmaşık doğrusal sistem (AC analizi). Gerçek sistemle aynı yapı ve tutamaçları kullanır.
 *
 * Seyrek arka uç, karmaşık n×n sistemi eşdeğer gerçek 2n×2n sisteme gömer:
 *   [ G  −B ] [xr]   [br]
 *   [ B   G ] [xi] = [bi]
 * Böylece tek bir doğrulanmış seyrek LU çekirdeği kullanılır.
 */
export class ComplexLinearSystem {
  readonly structure: MatrixStructure;
  readonly n: number;
  readonly backend: 'dense' | 'sparse';
  readonly Are: Float64Array;
  readonly Aim: Float64Array;
  readonly bre: Float64Array;
  readonly bim: Float64Array;
  readonly stats: SolverStatistics = { factorizations: 0, refactorizations: 0, solves: 0, refactorFallbacks: 0 };

  private readonly rows: Int32Array;
  private readonly cols: Int32Array;
  private readonly options: LinearSolverOptions;
  private readonly dense: ComplexDenseLU | null;
  private readonly denseRe: Float64Array | null;
  private readonly denseIm: Float64Array | null;
  private readonly sparse: SparseLU | null;
  private readonly embedValues: Float64Array | null;
  private readonly embedMap: Int32Array | null;
  private readonly embedRhs: Float64Array | null;
  private readonly embedSolution: Float64Array | null;

  constructor(structure: MatrixStructure, options: LinearSolverOptions) {
    structure.freeze();
    this.structure = structure;
    this.options = options;
    const n = structure.n;
    this.n = n;
    this.backend = options.backend;
    const nnz = structure.nnz;
    this.Are = new Float64Array(nnz + 1);
    this.Aim = new Float64Array(nnz + 1);
    this.bre = new Float64Array(n + 1);
    this.bim = new Float64Array(n + 1);
    this.rows = Int32Array.from(structure.rows);
    this.cols = Int32Array.from(structure.cols);
    if (options.backend === 'dense') {
      this.dense = new ComplexDenseLU(n);
      this.denseRe = new Float64Array(n * n);
      this.denseIm = new Float64Array(n * n);
      this.sparse = null;
      this.embedValues = null;
      this.embedMap = null;
      this.embedRhs = null;
      this.embedSolution = null;
    } else {
      const embedRows = new Int32Array(4 * nnz);
      const embedCols = new Int32Array(4 * nnz);
      for (let k = 0; k < nnz; k++) {
        const row = this.rows[k] as number;
        const col = this.cols[k] as number;
        embedRows[4 * k] = row;
        embedCols[4 * k] = col;
        embedRows[4 * k + 1] = row + n;
        embedCols[4 * k + 1] = col + n;
        embedRows[4 * k + 2] = row;
        embedCols[4 * k + 2] = col + n;
        embedRows[4 * k + 3] = row + n;
        embedCols[4 * k + 3] = col;
      }
      const pattern = buildCscPattern(2 * n, embedRows, embedCols);
      this.sparse = new SparseLU(pattern, {
        pivotAbsoluteTolerance: options.pivotAbsoluteTolerance,
        pivotRelativeTolerance: options.pivotRelativeTolerance,
      });
      this.embedValues = new Float64Array(4 * nnz);
      this.embedMap = pattern.tripletToCsc;
      this.embedRhs = new Float64Array(2 * n);
      this.embedSolution = new Float64Array(2 * n);
      this.dense = null;
      this.denseRe = null;
      this.denseIm = null;
    }
  }

  clear(): void {
    this.Are.fill(0);
    this.Aim.fill(0);
    this.bre.fill(0);
    this.bim.fill(0);
  }

  solve(outRe: Float64Array, outIm: Float64Array): FactorStatus {
    const n = this.n;
    this.stats.solves++;
    let status: FactorStatus = { ok: true, singularColumn: -1, pivotRatio: 1 };
    if (n === 0) {
      outRe[0] = 0;
      outIm[0] = 0;
      return status;
    }
    const rows = this.rows;
    const cols = this.cols;
    if (this.dense && this.denseRe && this.denseIm) {
      const re = this.denseRe;
      const im = this.denseIm;
      re.fill(0);
      im.fill(0);
      for (let k = 0; k < rows.length; k++) {
        const index = (rows[k] as number) * n + (cols[k] as number);
        re[index] = (re[index] as number) + (this.Are[k + 1] as number);
        im[index] = (im[index] as number) + (this.Aim[k + 1] as number);
      }
      status = this.dense.factor(re, im, this.options.pivotAbsoluteTolerance);
      this.stats.factorizations++;
      if (!status.ok) return status;
      this.dense.solve(this.bre, this.bim, outRe, outIm);
      outRe[n] = 0;
      outIm[n] = 0;
      return status;
    }
    const sparse = this.sparse as SparseLU;
    const values = this.embedValues as Float64Array;
    const map = this.embedMap as Int32Array;
    const rhs = this.embedRhs as Float64Array;
    const solution = this.embedSolution as Float64Array;
    for (let k = 0; k < rows.length; k++) {
      const re = this.Are[k + 1] as number;
      const im = this.Aim[k + 1] as number;
      values[map[4 * k] as number] = re;
      values[map[4 * k + 1] as number] = re;
      values[map[4 * k + 2] as number] = -im;
      values[map[4 * k + 3] as number] = im;
    }
    for (let i = 0; i < n; i++) {
      rhs[i] = this.bre[i] as number;
      rhs[i + n] = this.bim[i] as number;
    }
    let reused = false;
    if (sparse.isFactored) {
      reused = sparse.refactor(values);
      if (reused) this.stats.refactorizations++;
    }
    if (!reused) {
      status = sparse.factor(values);
      this.stats.factorizations++;
      if (!status.ok) {
        return { ok: false, singularColumn: status.singularColumn % n, pivotRatio: 0 };
      }
    }
    sparse.solve(rhs, solution);
    if (reused && !(this.embeddedResidual(solution) <= 1e-9)) {
      this.stats.refactorFallbacks++;
      status = sparse.factor(values);
      this.stats.factorizations++;
      if (!status.ok) {
        return { ok: false, singularColumn: status.singularColumn % n, pivotRatio: 0 };
      }
      sparse.solve(rhs, solution);
    }
    for (let i = 0; i < n; i++) {
      outRe[i] = solution[i] as number;
      outIm[i] = solution[i + n] as number;
    }
    outRe[n] = 0;
    outIm[n] = 0;
    return status;
  }

  /** Karmaşık artığın satır ölçekli en büyük değeri. */
  private embeddedResidual(solution: Float64Array): number {
    const n = this.n;
    const rows = this.rows;
    const cols = this.cols;
    const sumRe = new Float64Array(n);
    const sumIm = new Float64Array(n);
    const scale = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      sumRe[i] = -(this.bre[i] as number);
      sumIm[i] = -(this.bim[i] as number);
      scale[i] = Math.abs(this.bre[i] as number) + Math.abs(this.bim[i] as number);
    }
    for (let k = 0; k < rows.length; k++) {
      const row = rows[k] as number;
      const col = cols[k] as number;
      const ar = this.Are[k + 1] as number;
      const ai = this.Aim[k + 1] as number;
      const xr = solution[col] as number;
      const xi = solution[col + n] as number;
      const tr = ar * xr - ai * xi;
      const ti = ar * xi + ai * xr;
      sumRe[row] = (sumRe[row] as number) + tr;
      sumIm[row] = (sumIm[row] as number) + ti;
      scale[row] = (scale[row] as number) + Math.abs(tr) + Math.abs(ti);
    }
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const magnitude = Math.abs(sumRe[i] as number) + Math.abs(sumIm[i] as number);
      const rowScale = scale[i] as number;
      if (rowScale > 0) {
        const scaled = magnitude / rowScale;
        if (scaled > worst) worst = scaled;
      } else if (magnitude > 0 || Number.isNaN(magnitude)) {
        return Number.POSITIVE_INFINITY;
      }
    }
    return worst;
  }
}

export function chooseBackend(n: number, solver: 'auto' | 'dense' | 'sparse', denseThreshold: number): 'dense' | 'sparse' {
  if (solver === 'dense') return 'dense';
  if (solver === 'sparse') return 'sparse';
  return n <= denseThreshold ? 'dense' : 'sparse';
}
