/**
 * Independent reference calculations for the accuracy tests. Nothing here uses the simulation
 * engine: the expected values come from closed formulas or from a plain bisection of the
 * circuit equation.
 */

/** Boltzmann constant over elementary charge, V/K. */
const K_OVER_Q = 8.617333262e-5;

/** Thermal voltage at a temperature in degrees Celsius. */
export const thermalVoltage = (celsius = 25): number => K_OVER_Q * (celsius + 273.15);

/** Root of a monotonic function on [low, high] by bisection. */
export function bisect(f: (x: number) => number, low: number, high: number, iterations = 200): number {
  let a = low;
  let b = high;
  let fa = f(a);
  for (let step = 0; step < iterations; step += 1) {
    const middle = 0.5 * (a + b);
    const fm = f(middle);
    if (fm === 0) return middle;
    if (fa < 0 === fm < 0) {
      a = middle;
      fa = fm;
    } else {
      b = middle;
    }
  }
  return 0.5 * (a + b);
}

export interface DiodePoint {
  /** Forward voltage at the rated current, volts. */
  forwardVoltage: number;
  /** Rated current, amperes. */
  forwardCurrent: number;
  /** Emission coefficient. */
  n: number;
  /** Series resistance, ohms. */
  rs: number;
}

/** Saturation current of a Shockley junction that passes through the rated point. */
export function saturationCurrent(point: DiodePoint, celsius = 25): number {
  const junction = point.forwardVoltage - point.forwardCurrent * point.rs;
  return point.forwardCurrent / Math.expm1(junction / (point.n * thermalVoltage(celsius)));
}

/**
 * Current of a source `voltage` with series resistance `resistance` through a diode given by
 * its rated point: solves V = I·(R + rs) + n·Vt·ln(I/Is + 1).
 */
export function diodeLoopCurrent(voltage: number, resistance: number, point: DiodePoint, celsius = 25): number {
  const vt = thermalVoltage(celsius);
  const is = saturationCurrent(point, celsius);
  const equation = (current: number): number => current * (resistance + point.rs) + point.n * vt * Math.log1p(current / is) - voltage;
  return bisect(equation, 0, voltage / (resistance + point.rs));
}

export const relativeError = (actual: number, expected: number): number => (expected === 0 ? Math.abs(actual) : Math.abs((actual - expected) / expected));
