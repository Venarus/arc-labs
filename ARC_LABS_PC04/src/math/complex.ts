/**
 * Karmaşık sayı yardımcıları. Çözücü iç döngüleri ayrı gerçek/sanal Float64Array
 * dizileri kullanır; bu modül sonuç işleme ve analitik referans hesapları içindir.
 */
export interface Complex {
  re: number;
  im: number;
}

export function complex(re: number, im = 0): Complex {
  return { re, im };
}

export const COMPLEX_ZERO: Readonly<Complex> = Object.freeze({ re: 0, im: 0 });
export const COMPLEX_ONE: Readonly<Complex> = Object.freeze({ re: 1, im: 0 });
export const COMPLEX_J: Readonly<Complex> = Object.freeze({ re: 0, im: 1 });

export function cadd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function csub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function cmul(a: Complex, b: Complex): Complex {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

export function cscale(a: Complex, factor: number): Complex {
  return { re: a.re * factor, im: a.im * factor };
}

/** Taşma/alt taşmaya dayanıklı karmaşık bölme (Smith algoritması). */
export function cdiv(a: Complex, b: Complex): Complex {
  if (Math.abs(b.re) >= Math.abs(b.im)) {
    if (b.re === 0) return { re: Number.NaN, im: Number.NaN };
    const ratio = b.im / b.re;
    const denominator = b.re + b.im * ratio;
    return { re: (a.re + a.im * ratio) / denominator, im: (a.im - a.re * ratio) / denominator };
  }
  const ratio = b.re / b.im;
  const denominator = b.re * ratio + b.im;
  return { re: (a.re * ratio + a.im) / denominator, im: (a.im * ratio - a.re) / denominator };
}

export function creciprocal(a: Complex): Complex {
  return cdiv(COMPLEX_ONE, a);
}

export function cconj(a: Complex): Complex {
  return { re: a.re, im: -a.im };
}

export function cneg(a: Complex): Complex {
  return { re: -a.re, im: -a.im };
}

export function cabs(a: Complex): number {
  return Math.hypot(a.re, a.im);
}

/** Açı (radyan), (-π, π]. */
export function carg(a: Complex): number {
  return Math.atan2(a.im, a.re);
}

export function cexp(a: Complex): Complex {
  const magnitude = Math.exp(a.re);
  return { re: magnitude * Math.cos(a.im), im: magnitude * Math.sin(a.im) };
}

export function csqrt(a: Complex): Complex {
  const magnitude = cabs(a);
  if (magnitude === 0) return { re: 0, im: 0 };
  const re = Math.sqrt((magnitude + Math.abs(a.re)) / 2);
  const im = a.im / (2 * re);
  return a.re >= 0 ? { re, im } : { re: Math.abs(im), im: a.im >= 0 ? re : -re };
}

export function fromPolar(magnitude: number, phaseRadians: number): Complex {
  return { re: magnitude * Math.cos(phaseRadians), im: magnitude * Math.sin(phaseRadians) };
}

/** Paralel empedans: (a·b)/(a+b). */
export function cparallel(a: Complex, b: Complex): Complex {
  return cdiv(cmul(a, b), cadd(a, b));
}

export function radToDeg(radians: number): number {
  return (radians * 180) / Math.PI;
}

export function degToRad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Genlik -> desibel (20·log10). Sıfır genlik için -Infinity döner. */
export function magnitudeToDb(magnitude: number): number {
  return magnitude > 0 ? 20 * Math.log10(magnitude) : Number.NEGATIVE_INFINITY;
}

/** Faz dizisini (derece) 360° sıçramalarını gidererek açar. Girdi değiştirilmez. */
export function unwrapPhaseDeg(phases: ArrayLike<number>): Float64Array {
  const result = new Float64Array(phases.length);
  let offset = 0;
  for (let i = 0; i < phases.length; i++) {
    const current = phases[i] as number;
    if (i > 0) {
      const delta = current - (phases[i - 1] as number);
      if (delta > 180) offset -= 360;
      else if (delta < -180) offset += 360;
    }
    result[i] = current + offset;
  }
  return result;
}
