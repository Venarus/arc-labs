/**
 * Yoğun LU ayrıştırması (kısmi pivotlama), gerçek ve karmaşık.
 *
 * Küçük sistemlerde (varsayılan n <= 40) kullanılır ve seyrek çözücünün
 * bağımsız çapraz doğrulaması için ikinci bir uygulama sağlar.
 */

export interface FactorStatus {
  ok: boolean;
  /** Tekillik algılanan sütun (yoksa -1). */
  singularColumn: number;
  /** En küçük/en büyük pivot büyüklüğü oranı (koşul göstergesi, kaba). */
  pivotRatio: number;
}

export class DenseLU {
  readonly n: number;
  /** Satır-öncelikli LU çarpanları (L birim köşegenli). */
  readonly lu: Float64Array;
  readonly perm: Int32Array;
  private readonly work: Float64Array;

  constructor(n: number) {
    this.n = n;
    this.lu = new Float64Array(n * n);
    this.perm = new Int32Array(n);
    this.work = new Float64Array(n);
  }

  /** `a` (n·n, satır-öncelikli) kopyalanır; girdi değişmez. */
  factor(a: ArrayLike<number>, pivotAbsoluteTolerance: number): FactorStatus {
    const n = this.n;
    const lu = this.lu;
    for (let i = 0; i < n * n; i++) lu[i] = a[i] as number;
    const perm = this.perm;
    for (let i = 0; i < n; i++) perm[i] = i;
    let minPivot = Number.POSITIVE_INFINITY;
    let maxPivot = 0;

    for (let k = 0; k < n; k++) {
      // Sütunda en büyük mutlak değerli öğeyi bul.
      let pivotRow = k;
      let pivotMagnitude = Math.abs(lu[k * n + k] as number);
      for (let i = k + 1; i < n; i++) {
        const magnitude = Math.abs(lu[i * n + k] as number);
        if (magnitude > pivotMagnitude) {
          pivotMagnitude = magnitude;
          pivotRow = i;
        }
      }
      if (!(pivotMagnitude > pivotAbsoluteTolerance)) {
        return { ok: false, singularColumn: k, pivotRatio: 0 };
      }
      if (pivotRow !== k) {
        const rowK = k * n;
        const rowP = pivotRow * n;
        for (let j = 0; j < n; j++) {
          const tmp = lu[rowK + j] as number;
          lu[rowK + j] = lu[rowP + j] as number;
          lu[rowP + j] = tmp;
        }
        const tmpIndex = perm[k] as number;
        perm[k] = perm[pivotRow] as number;
        perm[pivotRow] = tmpIndex;
      }
      if (pivotMagnitude < minPivot) minPivot = pivotMagnitude;
      if (pivotMagnitude > maxPivot) maxPivot = pivotMagnitude;
      const pivot = lu[k * n + k] as number;
      for (let i = k + 1; i < n; i++) {
        const rowI = i * n;
        const factor = (lu[rowI + k] as number) / pivot;
        if (factor === 0) continue;
        lu[rowI + k] = factor;
        const rowK = k * n;
        for (let j = k + 1; j < n; j++) {
          lu[rowI + j] = (lu[rowI + j] as number) - factor * (lu[rowK + j] as number);
        }
      }
    }
    return { ok: true, singularColumn: -1, pivotRatio: maxPivot > 0 ? minPivot / maxPivot : 0 };
  }

  /** A·x = b çözümü. `b` ve `x` aynı dizi olabilir. */
  solve(b: ArrayLike<number>, x: Float64Array): void {
    const n = this.n;
    const lu = this.lu;
    const y = this.work;
    for (let i = 0; i < n; i++) {
      let sum = b[this.perm[i] as number] as number;
      const row = i * n;
      for (let j = 0; j < i; j++) sum -= (lu[row + j] as number) * (y[j] as number);
      y[i] = sum;
    }
    for (let i = n - 1; i >= 0; i--) {
      let sum = y[i] as number;
      const row = i * n;
      for (let j = i + 1; j < n; j++) sum -= (lu[row + j] as number) * (y[j] as number);
      y[i] = sum / (lu[row + i] as number);
    }
    for (let i = 0; i < n; i++) x[i] = y[i] as number;
  }
}

export class ComplexDenseLU {
  readonly n: number;
  readonly re: Float64Array;
  readonly im: Float64Array;
  readonly perm: Int32Array;
  private readonly workRe: Float64Array;
  private readonly workIm: Float64Array;

  constructor(n: number) {
    this.n = n;
    this.re = new Float64Array(n * n);
    this.im = new Float64Array(n * n);
    this.perm = new Int32Array(n);
    this.workRe = new Float64Array(n);
    this.workIm = new Float64Array(n);
  }

  factor(aRe: ArrayLike<number>, aIm: ArrayLike<number>, pivotAbsoluteTolerance: number): FactorStatus {
    const n = this.n;
    const re = this.re;
    const im = this.im;
    for (let i = 0; i < n * n; i++) {
      re[i] = aRe[i] as number;
      im[i] = aIm[i] as number;
    }
    const perm = this.perm;
    for (let i = 0; i < n; i++) perm[i] = i;
    let minPivot = Number.POSITIVE_INFINITY;
    let maxPivot = 0;

    for (let k = 0; k < n; k++) {
      let pivotRow = k;
      let pivotMagnitude = Math.hypot(re[k * n + k] as number, im[k * n + k] as number);
      for (let i = k + 1; i < n; i++) {
        const magnitude = Math.hypot(re[i * n + k] as number, im[i * n + k] as number);
        if (magnitude > pivotMagnitude) {
          pivotMagnitude = magnitude;
          pivotRow = i;
        }
      }
      if (!(pivotMagnitude > pivotAbsoluteTolerance)) {
        return { ok: false, singularColumn: k, pivotRatio: 0 };
      }
      if (pivotRow !== k) {
        const rowK = k * n;
        const rowP = pivotRow * n;
        for (let j = 0; j < n; j++) {
          let tmp = re[rowK + j] as number;
          re[rowK + j] = re[rowP + j] as number;
          re[rowP + j] = tmp;
          tmp = im[rowK + j] as number;
          im[rowK + j] = im[rowP + j] as number;
          im[rowP + j] = tmp;
        }
        const tmpIndex = perm[k] as number;
        perm[k] = perm[pivotRow] as number;
        perm[pivotRow] = tmpIndex;
      }
      if (pivotMagnitude < minPivot) minPivot = pivotMagnitude;
      if (pivotMagnitude > maxPivot) maxPivot = pivotMagnitude;
      const pr = re[k * n + k] as number;
      const pi = im[k * n + k] as number;
      const pivotNorm = pr * pr + pi * pi;
      for (let i = k + 1; i < n; i++) {
        const rowI = i * n;
        const ar = re[rowI + k] as number;
        const ai = im[rowI + k] as number;
        if (ar === 0 && ai === 0) continue;
        // factor = a / pivot
        const fr = (ar * pr + ai * pi) / pivotNorm;
        const fi = (ai * pr - ar * pi) / pivotNorm;
        re[rowI + k] = fr;
        im[rowI + k] = fi;
        const rowK = k * n;
        for (let j = k + 1; j < n; j++) {
          const ur = re[rowK + j] as number;
          const ui = im[rowK + j] as number;
          re[rowI + j] = (re[rowI + j] as number) - (fr * ur - fi * ui);
          im[rowI + j] = (im[rowI + j] as number) - (fr * ui + fi * ur);
        }
      }
    }
    return { ok: true, singularColumn: -1, pivotRatio: maxPivot > 0 ? minPivot / maxPivot : 0 };
  }

  solve(bRe: ArrayLike<number>, bIm: ArrayLike<number>, xRe: Float64Array, xIm: Float64Array): void {
    const n = this.n;
    const re = this.re;
    const im = this.im;
    const yr = this.workRe;
    const yi = this.workIm;
    for (let i = 0; i < n; i++) {
      const source = this.perm[i] as number;
      let sr = bRe[source] as number;
      let si = bIm[source] as number;
      const row = i * n;
      for (let j = 0; j < i; j++) {
        const lr = re[row + j] as number;
        const li = im[row + j] as number;
        sr -= lr * (yr[j] as number) - li * (yi[j] as number);
        si -= lr * (yi[j] as number) + li * (yr[j] as number);
      }
      yr[i] = sr;
      yi[i] = si;
    }
    for (let i = n - 1; i >= 0; i--) {
      let sr = yr[i] as number;
      let si = yi[i] as number;
      const row = i * n;
      for (let j = i + 1; j < n; j++) {
        const ur = re[row + j] as number;
        const ui = im[row + j] as number;
        sr -= ur * (yr[j] as number) - ui * (yi[j] as number);
        si -= ur * (yi[j] as number) + ui * (yr[j] as number);
      }
      const dr = re[row + i] as number;
      const di = im[row + i] as number;
      const norm = dr * dr + di * di;
      yr[i] = (sr * dr + si * di) / norm;
      yi[i] = (si * dr - sr * di) / norm;
    }
    for (let i = 0; i < n; i++) {
      xRe[i] = yr[i] as number;
      xIm[i] = yi[i] as number;
    }
  }
}
