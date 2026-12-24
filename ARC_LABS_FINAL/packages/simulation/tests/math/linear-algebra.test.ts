import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cabs,
  carg,
  cadd,
  cdiv,
  cexp,
  cmul,
  complex,
  cparallel,
  csqrt,
  csub,
  fromPolar,
  magnitudeToDb,
  unwrapPhaseDeg,
} from '../../src/math/complex.ts';
import { ComplexDenseLU, DenseLU } from '../../src/math/dense.ts';
import { SparseLU, buildCscPattern, minimumDegreeOrdering } from '../../src/math/sparse.ts';
import { ComplexLinearSystem, MatrixStructure, RealLinearSystem } from '../../src/solver/matrix.ts';
import { recordAccuracy } from '../helpers/harness.ts';

const SUITE = 'math-linear-algebra';

/** Belirlenimci sözde rastgele üreteç (mulberry32). */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function denseResidual(a: Float64Array, n: number, x: Float64Array, b: Float64Array): number {
  let worst = 0;
  let scale = 0;
  for (let i = 0; i < n; i++) {
    let sum = -(b[i] as number);
    for (let j = 0; j < n; j++) sum += (a[i * n + j] as number) * (x[j] as number);
    worst = Math.max(worst, Math.abs(sum));
    scale = Math.max(scale, Math.abs(b[i] as number));
  }
  return worst / Math.max(scale, 1e-300);
}

describe('karmaşık sayılar', () => {
  it('temel işlemler kapalı biçimli değerlerle uyuşur', () => {
    const a = complex(3, 4);
    const b = complex(1, -2);
    expect(cadd(a, b)).toEqual({ re: 4, im: 2 });
    expect(csub(a, b)).toEqual({ re: 2, im: 6 });
    // (3+4j)(1−2j) = 3 − 6j + 4j + 8 = 11 − 2j
    expect(cmul(a, b)).toEqual({ re: 11, im: -2 });
    // (3+4j)/(1−2j) = (3+4j)(1+2j)/5 = (3 + 6j + 4j − 8)/5 = −1 + 2j
    const q = cdiv(a, b);
    recordAccuracy(SUITE, 'karmaşık bölme gerçek kısım', -1, q.re, { absolute: 1e-15, source: 'elle hesap' });
    recordAccuracy(SUITE, 'karmaşık bölme sanal kısım', 2, q.im, { absolute: 1e-15, source: 'elle hesap' });
    recordAccuracy(SUITE, '|3+4j|', 5, cabs(a), { relative: 1e-15, source: 'Pisagor üçlüsü' });
    recordAccuracy(SUITE, 'arg(1+j)', Math.PI / 4, carg(complex(1, 1)), { relative: 1e-15, source: 'atan(1)' });
  });

  it('Euler özdeşliği, karekök, kutupsal biçim ve paralel empedans', () => {
    const euler = cexp(complex(0, Math.PI));
    recordAccuracy(SUITE, 'exp(jπ) gerçek', -1, euler.re, { absolute: 1e-15, source: 'Euler özdeşliği' });
    recordAccuracy(SUITE, 'exp(jπ) sanal', 0, euler.im, { absolute: 2e-16, source: 'Euler özdeşliği' });
    const root = csqrt(complex(-4, 0));
    expect(root.re).toBeCloseTo(0, 15);
    expect(root.im).toBeCloseTo(2, 15);
    const rootJ = csqrt(complex(0, 2));
    expect(rootJ.re).toBeCloseTo(1, 14);
    expect(rootJ.im).toBeCloseTo(1, 14);
    const polar = fromPolar(2, Math.PI / 3);
    expect(polar.re).toBeCloseTo(1, 14);
    expect(polar.im).toBeCloseTo(Math.sqrt(3), 14);
    // 100 Ω ∥ j100 Ω = 50 + j50
    const parallel = cparallel(complex(100, 0), complex(0, 100));
    expect(parallel.re).toBeCloseTo(50, 12);
    expect(parallel.im).toBeCloseTo(50, 12);
  });

  it('büyük ve küçük ölçeklerde bölme taşmaz', () => {
    const big = cdiv(complex(1e300, 1e300), complex(1e300, -1e300));
    expect(big.re).toBeCloseTo(0, 12);
    expect(big.im).toBeCloseTo(1, 12);
    expect(Number.isNaN(cdiv(complex(1, 0), complex(0, 0)).re)).toBe(true);
  });

  it('desibel ve faz açma', () => {
    expect(magnitudeToDb(10)).toBeCloseTo(20, 12);
    expect(magnitudeToDb(Math.SQRT1_2)).toBeCloseTo(-3.0102999566398, 10);
    expect(magnitudeToDb(0)).toBe(Number.NEGATIVE_INFINITY);
    const unwrapped = unwrapPhaseDeg([170, -170, -150, 170, 150]);
    expect(Array.from(unwrapped)).toEqual([170, 190, 210, 170, 150]);
  });
});

describe('yoğun LU', () => {
  it('3×3 sistemi kesin çözümle uyuşur', () => {
    // 2x + y − z = 8; −3x − y + 2z = −11; −2x + y + 2z = −3  →  (2, 3, −1)
    const a = Float64Array.from([2, 1, -1, -3, -1, 2, -2, 1, 2]);
    const b = Float64Array.from([8, -11, -3]);
    const lu = new DenseLU(3);
    expect(lu.factor(a, 1e-13).ok).toBe(true);
    const x = new Float64Array(3);
    lu.solve(b, x);
    recordAccuracy(SUITE, 'yoğun 3×3 x', 2, x[0] as number, { relative: 1e-14, source: 'elle çözüm' });
    recordAccuracy(SUITE, 'yoğun 3×3 y', 3, x[1] as number, { relative: 1e-14, source: 'elle çözüm' });
    recordAccuracy(SUITE, 'yoğun 3×3 z', -1, x[2] as number, { relative: 1e-14, source: 'elle çözüm' });
  });

  it('sıfır köşegenli sistemde pivotlama yapar', () => {
    // [0 1; 1 0] x = [3; 7] → x = (7, 3)
    const lu = new DenseLU(2);
    expect(lu.factor(Float64Array.from([0, 1, 1, 0]), 1e-13).ok).toBe(true);
    const x = new Float64Array(2);
    lu.solve(Float64Array.from([3, 7]), x);
    expect(Array.from(x)).toEqual([7, 3]);
  });

  it('tekil matrisi algılar', () => {
    const lu = new DenseLU(3);
    const status = lu.factor(Float64Array.from([1, 2, 3, 2, 4, 6, 1, 0, 1]), 1e-13);
    expect(status.ok).toBe(false);
    expect(status.singularColumn).toBeGreaterThanOrEqual(0);
  });

  it('rastgele sistemlerde artık makine duyarlığı düzeyindedir', () => {
    const random = rng(12345);
    let worst = 0;
    for (const n of [5, 20, 60]) {
      const a = new Float64Array(n * n);
      const b = new Float64Array(n);
      for (let i = 0; i < n * n; i++) a[i] = random() * 2 - 1;
      for (let i = 0; i < n; i++) {
        a[i * n + i] = (a[i * n + i] as number) + 3;
        b[i] = random() * 2 - 1;
      }
      const lu = new DenseLU(n);
      expect(lu.factor(a, 1e-13).ok).toBe(true);
      const x = new Float64Array(n);
      lu.solve(b, x);
      worst = Math.max(worst, denseResidual(a, n, x, b));
    }
    recordAccuracy(SUITE, 'yoğun LU göreli artık (n=5,20,60)', 0, worst, { absolute: 1e-12, source: '‖Ax−b‖∞/‖b‖∞' });
  });

  it('karmaşık sistem: (1+j)x = 2 ve rastgele sistem artığı', () => {
    const single = new ComplexDenseLU(1);
    expect(single.factor([1], [1], 1e-13).ok).toBe(true);
    const xr = new Float64Array(1);
    const xi = new Float64Array(1);
    single.solve([2], [0], xr, xi);
    // 2/(1+j) = 1 − j
    expect(xr[0]).toBeCloseTo(1, 14);
    expect(xi[0]).toBeCloseTo(-1, 14);

    const n = 12;
    const random = rng(777);
    const are = new Float64Array(n * n);
    const aim = new Float64Array(n * n);
    const bre = new Float64Array(n);
    const bim = new Float64Array(n);
    for (let i = 0; i < n * n; i++) {
      are[i] = random() - 0.5;
      aim[i] = random() - 0.5;
    }
    for (let i = 0; i < n; i++) {
      are[i * n + i] = (are[i * n + i] as number) + 2;
      bre[i] = random() - 0.5;
      bim[i] = random() - 0.5;
    }
    const lu = new ComplexDenseLU(n);
    expect(lu.factor(are, aim, 1e-13).ok).toBe(true);
    const sr = new Float64Array(n);
    const si = new Float64Array(n);
    lu.solve(bre, bim, sr, si);
    let worst = 0;
    for (let i = 0; i < n; i++) {
      let rr = -(bre[i] as number);
      let ri = -(bim[i] as number);
      for (let j = 0; j < n; j++) {
        rr += (are[i * n + j] as number) * (sr[j] as number) - (aim[i * n + j] as number) * (si[j] as number);
        ri += (are[i * n + j] as number) * (si[j] as number) + (aim[i * n + j] as number) * (sr[j] as number);
      }
      worst = Math.max(worst, Math.hypot(rr, ri));
    }
    recordAccuracy(SUITE, 'karmaşık yoğun LU artığı (n=12)', 0, worst, { absolute: 1e-13, source: '‖Ax−b‖∞' });
  });
});

interface Triplets {
  n: number;
  rows: number[];
  cols: number[];
  values: number[];
}

function randomSparse(n: number, perRow: number, seed: number, zeroDiagonalEvery = 0): Triplets {
  const random = rng(seed);
  const map = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const diagonalZero = zeroDiagonalEvery > 0 && i % zeroDiagonalEvery === 0 && i + 1 < n;
    if (!diagonalZero) map.set(i * n + i, 4 + random());
    else {
      // Köşegen yapısal olarak sıfır: pivotlama gerektirir (MNA gerilim kaynağı satırları gibi).
      map.set(i * n + (i + 1), 1 + random());
      map.set((i + 1) * n + i, 1 + random());
    }
    for (let k = 0; k < perRow; k++) {
      const j = Math.floor(random() * n);
      if (j === i) continue;
      map.set(i * n + j, (map.get(i * n + j) ?? 0) + random() - 0.5);
    }
  }
  const rows: number[] = [];
  const cols: number[] = [];
  const values: number[] = [];
  for (const [key, value] of map) {
    rows.push(Math.floor(key / n));
    cols.push(key % n);
    values.push(value);
  }
  return { n, rows, cols, values };
}

function toDense(t: Triplets): Float64Array {
  const a = new Float64Array(t.n * t.n);
  for (let k = 0; k < t.rows.length; k++) {
    a[(t.rows[k] as number) * t.n + (t.cols[k] as number)] = t.values[k] as number;
  }
  return a;
}

function solveSparse(t: Triplets, b: Float64Array): { x: Float64Array; lu: SparseLU; cscValues: Float64Array; map: Int32Array } {
  const pattern = buildCscPattern(t.n, t.rows, t.cols);
  const cscValues = new Float64Array(t.values.length);
  for (let k = 0; k < t.values.length; k++) cscValues[pattern.tripletToCsc[k] as number] = t.values[k] as number;
  const lu = new SparseLU(pattern, { pivotAbsoluteTolerance: 1e-13, pivotRelativeTolerance: 1e-3 });
  const status = lu.factor(cscValues);
  expect(status.ok).toBe(true);
  const x = new Float64Array(t.n);
  lu.solve(b, x);
  return { x, lu, cscValues, map: pattern.tripletToCsc };
}

describe('seyrek LU (Gilbert–Peierls)', () => {
  it('en küçük derece sıralaması geçerli bir permütasyondur', () => {
    const t = randomSparse(80, 3, 4242);
    const pattern = buildCscPattern(t.n, t.rows, t.cols);
    const order = minimumDegreeOrdering(t.n, pattern.colPtr, pattern.rowIdx);
    expect(Array.from(order).sort((a, b) => a - b)).toEqual(Array.from({ length: t.n }, (_, i) => i));
  });

  it('üç köşegenli Poisson sisteminin analitik çözümünü verir', () => {
    // −u″ = 1, u(0) = u(1) = 0  →  ayrık çözüm tam olarak u_i = x_i(1 − x_i)/2
    const n = 200;
    const h = 1 / (n + 1);
    const rows: number[] = [];
    const cols: number[] = [];
    const values: number[] = [];
    for (let i = 0; i < n; i++) {
      rows.push(i);
      cols.push(i);
      values.push(2);
      if (i > 0) {
        rows.push(i);
        cols.push(i - 1);
        values.push(-1);
      }
      if (i < n - 1) {
        rows.push(i);
        cols.push(i + 1);
        values.push(-1);
      }
    }
    const b = new Float64Array(n).fill(h * h);
    const { x } = solveSparse({ n, rows, cols, values }, b);
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const xi = (i + 1) * h;
      worst = Math.max(worst, Math.abs((x[i] as number) - (xi * (1 - xi)) / 2));
    }
    recordAccuracy(SUITE, 'seyrek LU Poisson (n=200) en büyük hata', 0, worst, {
      absolute: 1e-12,
      source: 'analitik u = x(1−x)/2',
    });
  });

  it('rastgele seyrek sistemlerde yoğun LU ile uyuşur (sıfır köşegen dahil)', () => {
    let worst = 0;
    for (const [n, seed, zeroEvery] of [
      [50, 1, 0],
      [120, 2, 7],
      [400, 3, 11],
    ] as const) {
      const t = randomSparse(n, 3, seed, zeroEvery);
      const random = rng(seed + 100);
      const b = new Float64Array(n);
      for (let i = 0; i < n; i++) b[i] = random() - 0.5;
      const { x } = solveSparse(t, b);
      const dense = toDense(t);
      const reference = new Float64Array(n);
      const lu = new DenseLU(n);
      expect(lu.factor(dense, 1e-13).ok).toBe(true);
      lu.solve(b, reference);
      for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs((x[i] as number) - (reference[i] as number)));
      expect(denseResidual(dense, n, x, b)).toBeLessThan(1e-10);
    }
    recordAccuracy(SUITE, 'seyrek LU − yoğun LU en büyük fark', 0, worst, {
      absolute: 1e-9,
      source: 'bağımsız yoğun LU uygulaması',
    });
  });

  it('yeniden ayrıştırma aynı desende yeni değerleri doğru çözer', () => {
    const t = randomSparse(150, 3, 99, 9);
    const random = rng(5);
    const b = new Float64Array(t.n);
    for (let i = 0; i < t.n; i++) b[i] = random() - 0.5;
    const first = solveSparse(t, b);
    // Değerleri %20'ye kadar değiştir (desen aynı).
    const changed = { ...t, values: t.values.map((value) => value * (1 + 0.2 * (random() - 0.5))) };
    const cscValues = new Float64Array(changed.values.length);
    for (let k = 0; k < changed.values.length; k++) cscValues[first.map[k] as number] = changed.values[k] as number;
    expect(first.lu.refactor(cscValues)).toBe(true);
    const x = new Float64Array(t.n);
    first.lu.solve(b, x);
    const residual = denseResidual(toDense(changed), t.n, x, b);
    recordAccuracy(SUITE, 'seyrek yeniden ayrıştırma göreli artığı', 0, residual, {
      absolute: 1e-10,
      source: '‖Ax−b‖∞/‖b‖∞',
    });
    expect(first.lu.refactorizations).toBe(1);
  });

  it('pivot bozulduğunda yeniden ayrıştırmayı reddeder, tam ayrıştırma başarılı olur', () => {
    // [[4, 1], [1, 3]] → sonra [[0, 1], [1, 3]]: eski köşegen pivot sıfır olur.
    const rows = [0, 0, 1, 1];
    const cols = [0, 1, 0, 1];
    const pattern = buildCscPattern(2, rows, cols);
    const lu = new SparseLU(pattern, { pivotAbsoluteTolerance: 1e-13, pivotRelativeTolerance: 1e-3 });
    const place = (values: number[]): Float64Array => {
      const csc = new Float64Array(4);
      for (let k = 0; k < 4; k++) csc[pattern.tripletToCsc[k] as number] = values[k] as number;
      return csc;
    };
    expect(lu.factor(place([4, 1, 1, 3])).ok).toBe(true);
    const next = place([0, 1, 1, 3]);
    expect(lu.refactor(next)).toBe(false);
    expect(lu.factor(next).ok).toBe(true);
    const x = new Float64Array(2);
    lu.solve(Float64Array.from([2, 5]), x);
    // y = 2, x + 3y = 5 → x = −1
    expect(x[0]).toBeCloseTo(-1, 14);
    expect(x[1]).toBeCloseTo(2, 14);
  });

  it('tekil ve yapısal olarak eksik matrisleri algılar', () => {
    // İkinci satır birincinin katı.
    const rows = [0, 0, 1, 1];
    const cols = [0, 1, 0, 1];
    const pattern = buildCscPattern(2, rows, cols);
    const lu = new SparseLU(pattern, { pivotAbsoluteTolerance: 1e-13, pivotRelativeTolerance: 1e-3 });
    const csc = new Float64Array(4);
    const values = [1, 2, 2, 4];
    for (let k = 0; k < 4; k++) csc[pattern.tripletToCsc[k] as number] = values[k] as number;
    expect(lu.factor(csc).ok).toBe(false);
    // Boş sütun.
    const empty = buildCscPattern(2, [0], [0]);
    const lu2 = new SparseLU(empty, { pivotAbsoluteTolerance: 1e-13, pivotRelativeTolerance: 1e-3 });
    expect(lu2.factor(Float64Array.from([1])).ok).toBe(false);
  });
});

describe('MNA doğrusal sistem sarmalayıcıları', () => {
  function build(backend: 'dense' | 'sparse'): { system: RealLinearSystem; x: Float64Array } {
    // Gerilim bölücü MNA'sı: düğüm 0 = Vin, düğüm 1 = Vout, bilinmeyen 2 = kaynak akımı.
    const structure = new MatrixStructure(3);
    const g1 = 1 / 1000;
    const g2 = 1 / 3000;
    const h = {
      aa: structure.entry(0, 0),
      ab: structure.entry(0, 1),
      ba: structure.entry(1, 0),
      bb: structure.entry(1, 1),
      ground: structure.entry(1, 3), // toprak sütunu: kukla
      ar: structure.entry(0, 2),
      ra: structure.entry(2, 0),
    };
    expect(h.ground).toBe(0);
    const system = new RealLinearSystem(structure, {
      backend,
      pivotAbsoluteTolerance: 1e-13,
      pivotRelativeTolerance: 1e-3,
    });
    const A = system.A;
    A[h.aa] = g1;
    A[h.ab] = -g1;
    A[h.ba] = -g1;
    A[h.bb] = g1 + g2;
    A[h.ar] = 1;
    A[h.ra] = 1;
    system.b[2] = 12;
    const x = new Float64Array(4);
    expect(system.solve(x).ok).toBe(true);
    return { system, x };
  }

  it('yalnızca kaçaklarla tutunan düğümlerde de yuvarlama hatası bırakmaz', () => {
    // L298N ile iki motor süren kartın gerçek bir adımı: bir motorun uçları boşta. İyileştirme olmadan bu
    // düğümler milivoltlarca kayar ve Newton yinelemesi yakınsayamaz (canlı çalıştırma dururdu).
    const { n, entries, b, x: expected } = JSON.parse(readFileSync(new URL('./floating-motor.json', import.meta.url), 'utf8')) as { n: number; entries: [number, number, number][]; b: number[]; x: number[] };
    for (const backend of ['dense', 'sparse'] as const) {
      const structure = new MatrixStructure(n);
      const handles = entries.map(([row, column]) => structure.entry(row, column));
      const system = new RealLinearSystem(structure, { backend, pivotAbsoluteTolerance: 1e-13, pivotRelativeTolerance: 1e-3 });
      entries.forEach(([, , value], index) => {
        system.A[handles[index] as number] = value;
      });
      system.b.set(b);
      const x = new Float64Array(n + 1);
      expect(system.solve(x).ok).toBe(true);
      const worst = Math.max(...expected.map((value, index) => Math.abs((x[index] as number) - value)));
      expect(worst, backend).toBeLessThan(1e-8);
    }
  });

  it('yoğun ve seyrek arka uçlar aynı MNA çözümünü verir', () => {
    const dense = build('dense');
    const sparse = build('sparse');
    for (const [label, result] of [
      ['yoğun', dense],
      ['seyrek', sparse],
    ] as const) {
      recordAccuracy(SUITE, `MNA bölücü Vout (${label})`, 9, result.x[1] as number, {
        relative: 1e-13,
        unit: 'V',
        source: '12·3k/(1k+3k)',
      });
      recordAccuracy(SUITE, `MNA bölücü kaynak akımı (${label})`, -0.003, result.x[2] as number, {
        relative: 1e-13,
        unit: 'A',
        source: '−12/(4k)',
      });
      expect(result.x[3]).toBe(0);
      expect(result.system.residual(result.x, 0, 0).maxScaled).toBeLessThan(1e-12);
    }
  });

  it('karmaşık sistem yoğun ve seyrek (gerçek gömme) arka uçlarda uyuşur', () => {
    // RC alçak geçiren: (G + jωC)·Vout − G·Vin = 0, Vin = 1 → Vout = 1/(1 + jωRC)
    const omega = 2 * Math.PI * 1000;
    const resistance = 1000;
    const capacitance = 159.154943e-9;
    const expected = cdiv(complex(1, 0), complex(1, omega * resistance * capacitance));
    for (const backend of ['dense', 'sparse'] as const) {
      const structure = new MatrixStructure(3);
      const aa = structure.entry(0, 0);
      const ab = structure.entry(0, 1);
      const ba = structure.entry(1, 0);
      const bb = structure.entry(1, 1);
      const ar = structure.entry(0, 2);
      const ra = structure.entry(2, 0);
      const system = new ComplexLinearSystem(structure, {
        backend,
        pivotAbsoluteTolerance: 1e-13,
        pivotRelativeTolerance: 1e-3,
      });
      const g = 1 / resistance;
      system.Are[aa] = g;
      system.Are[ab] = -g;
      system.Are[ba] = -g;
      system.Are[bb] = g;
      system.Aim[bb] = omega * capacitance;
      system.Are[ar] = 1;
      system.Are[ra] = 1;
      system.bre[2] = 1;
      const re = new Float64Array(4);
      const im = new Float64Array(4);
      expect(system.solve(re, im).ok).toBe(true);
      recordAccuracy(SUITE, `karmaşık RC Vout gerçek (${backend})`, expected.re, re[1] as number, {
        relative: 1e-12,
        source: '1/(1+jωRC)',
      });
      recordAccuracy(SUITE, `karmaşık RC Vout sanal (${backend})`, expected.im, im[1] as number, {
        relative: 1e-12,
        source: '1/(1+jωRC)',
      });
      // Aynı desenle ikinci frekans: yeniden ayrıştırma yolu.
      system.clear();
      system.Are[aa] = g;
      system.Are[ab] = -g;
      system.Are[ba] = -g;
      system.Are[bb] = g;
      system.Aim[bb] = 10 * omega * capacitance;
      system.Are[ar] = 1;
      system.Are[ra] = 1;
      system.bre[2] = 1;
      expect(system.solve(re, im).ok).toBe(true);
      const second = cdiv(complex(1, 0), complex(1, 10 * omega * resistance * capacitance));
      expect(re[1]).toBeCloseTo(second.re, 12);
      expect(im[1]).toBeCloseTo(second.im, 12);
    }
  });

  it('geçersiz indeksleri reddeder ve dondurulmuş yapıya ekleme yaptırmaz', () => {
    const structure = new MatrixStructure(2);
    expect(() => structure.entry(-1, 0)).toThrow(RangeError);
    expect(() => structure.entry(0, 5)).toThrow(RangeError);
    structure.entry(0, 0);
    structure.freeze();
    expect(structure.entry(0, 0)).toBe(1);
    expect(() => structure.entry(1, 1)).toThrow();
  });
});
