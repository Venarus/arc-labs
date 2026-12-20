/**
 * Unit conversions and deterministic numeric precision.
 *
 * Documents store millimetres quantised to 1 nm (6 decimals). Geometry engines
 * (DRC, routing, export) convert to INTEGER NANOMETRES first, so repeated edits
 * never accumulate floating point error: every stored value is `n / 1e6` for an
 * integer `n`, and `mmToNm` recovers exactly that integer.
 */

export const NM_PER_MM = 1_000_000;
export const MM_PER_INCH = 25.4;
export const MM_PER_MIL = 0.0254;
export const MM_PER_METER = 1000;

/** Millimetres -> integer nanometres. */
export function mmToNm(mm: number): number {
  return Math.round(mm * NM_PER_MM);
}

/** Integer nanometres -> millimetres (exactly representable 6 decimal value). */
export function nmToMm(nm: number): number {
  return Math.round(nm) / NM_PER_MM;
}

/** Snap a millimetre value to the 1 nm document resolution. */
export function quantizeMm(mm: number): number {
  const value = Math.round(mm * NM_PER_MM) / NM_PER_MM;
  return value === 0 ? 0 : value;
}

export function mmToMeters(mm: number): number {
  return mm / MM_PER_METER;
}

export function metersToMm(m: number): number {
  return m * MM_PER_METER;
}

export function mmToInch(mm: number): number {
  return mm / MM_PER_INCH;
}

export function inchToMm(inch: number): number {
  return quantizeMm(inch * MM_PER_INCH);
}

export function mmToMil(mm: number): number {
  return mm / MM_PER_MIL;
}

export function milToMm(mil: number): number {
  return quantizeMm(mil * MM_PER_MIL);
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Normalise an angle to [0, 360). */
export function normalizeDegrees(deg: number): number {
  const value = deg % 360;
  const positive = value < 0 ? value + 360 : value;
  return positive === 0 ? 0 : positive;
}

/**
 * Exact sine / cosine for multiples of 90 degrees (no 6.1e-17 residue), so
 * right-angle rotations of integer coordinates stay integer.
 */
export function sinCosDeg(deg: number): { sin: number; cos: number } {
  const angle = normalizeDegrees(deg);
  if (angle === 0) {
    return { sin: 0, cos: 1 };
  }
  if (angle === 90) {
    return { sin: 1, cos: 0 };
  }
  if (angle === 180) {
    return { sin: 0, cos: -1 };
  }
  if (angle === 270) {
    return { sin: -1, cos: 0 };
  }
  const rad = degToRad(angle);
  return { sin: Math.sin(rad), cos: Math.cos(rad) };
}

/** Snap a value to a grid pitch (both in the same unit). */
export function snapToGrid(value: number, pitch: number): number {
  if (!(pitch > 0)) {
    return value;
  }
  return quantizeMm(Math.round(value / pitch) * pitch);
}

/** Format millimetres with a fixed number of decimals and no trailing zeros. */
export function formatMm(mm: number, decimals = 3): string {
  const text = mm.toFixed(decimals);
  if (!text.includes('.')) {
    return text;
  }
  const trimmed = text.replace(/0+$/, '').replace(/\.$/, '');
  return trimmed === '-0' ? '0' : trimmed;
}

/**
 * Format integer nanometres as a decimal millimetre string with exactly
 * `decimals` fractional digits, using integer arithmetic only.
 */
export function formatNmAsMm(nm: number, decimals = 6): string {
  const rounded = Math.round(nm);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const whole = Math.floor(abs / NM_PER_MM);
  const fraction = abs - whole * NM_PER_MM;
  let fractionText = String(fraction).padStart(6, '0');
  if (decimals < 6) {
    const divisor = 10 ** (6 - decimals);
    const scaled = Math.round(abs / divisor);
    const scale = 10 ** decimals;
    const scaledWhole = Math.floor(scaled / scale);
    const scaledFraction = scaled - scaledWhole * scale;
    fractionText = decimals === 0 ? '' : String(scaledFraction).padStart(decimals, '0');
    const sign = negative && scaled !== 0 ? '-' : '';
    return decimals === 0 ? `${sign}${scaledWhole}` : `${sign}${scaledWhole}.${fractionText}`;
  }
  const sign = negative && abs !== 0 ? '-' : '';
  return `${sign}${whole}.${fractionText}`;
}

/** Engineering notation for electrical values, for example 4700 -> "4.7k". */
export function formatEngineering(value: number, unit = ''): string {
  if (!Number.isFinite(value)) {
    return `${value}${unit}`;
  }
  if (value === 0) {
    return `0${unit}`;
  }
  const prefixes: Array<[number, string]> = [
    [1e9, 'G'],
    [1e6, 'M'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'µ'],
    [1e-9, 'n'],
    [1e-12, 'p'],
  ];
  const abs = Math.abs(value);
  for (const [factor, prefix] of prefixes) {
    if (abs >= factor * 0.9999999) {
      const scaled = value / factor;
      const text = Number(scaled.toPrecision(4)).toString();
      return `${text}${prefix}${unit}`;
    }
  }
  return `${value.toExponential(3)}${unit}`;
}

/**
 * Parse an engineering value such as "4k7", "330", "10uF", "100n", "2.2M".
 * Returns NaN when the text is not a recognisable number.
 */
export function parseEngineering(text: string): number {
  const cleaned = text.trim().replace(/\s+/g, '').replace(',', '.');
  if (cleaned === '') {
    return Number.NaN;
  }
  const multipliers: Record<string, number> = {
    G: 1e9,
    M: 1e6,
    k: 1e3,
    K: 1e3,
    R: 1,
    m: 1e-3,
    u: 1e-6,
    'µ': 1e-6,
    'μ': 1e-6,
    n: 1e-9,
    p: 1e-12,
  };
  // Infix notation: 4k7 -> 4.7k, 2R2 -> 2.2
  const infix = /^(\d+)([GMkKRmuµμnp])(\d+)/.exec(cleaned);
  if (infix) {
    const whole = infix[1] ?? '0';
    const symbol = infix[2] ?? 'R';
    const fraction = infix[3] ?? '0';
    return Number(`${whole}.${fraction}`) * (multipliers[symbol] ?? 1);
  }
  const match = /^([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)([GMkKRmuµμnp]?)/.exec(cleaned);
  if (!match) {
    return Number.NaN;
  }
  const base = Number(match[1]);
  const symbol = match[2] ?? '';
  return base * (symbol === '' ? 1 : (multipliers[symbol] ?? 1));
}
