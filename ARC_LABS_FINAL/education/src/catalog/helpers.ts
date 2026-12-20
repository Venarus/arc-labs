/**
 * Short forms for the expected results of a recipe, and the hand calculations they use.
 * Nothing here calls the simulation engine.
 */
import type { AnalysisChoice, Check, StateOverride, TimedAction } from '../builder/types';

import { bisect, saturationCurrent, thermalVoltage } from '../../../tests/support/analytic';

export { bisect, diodeLoopCurrent, thermalVoltage } from '../../../tests/support/analytic';

type Extra = Partial<Pick<Check, 'tolerance' | 'absolute' | 'when' | 'analysis'>> & { minus?: string; at?: number };

/** Voltage of a pin against another pin (default: the ground pin of the recipe). */
export const volt = (label: string, plus: string, expected: number, formula: string, extra: Extra = {}): Check => ({ kind: 'voltage', label, plus, expected, formula, ...extra });
/** Magnitude of the current into a pin. */
export const amp = (label: string, pin: string, expected: number, formula: string, extra: Extra = {}): Check => {
  const { minus: _minus, ...rest } = extra;
  return { kind: 'current', label, pin, expected, formula, ...rest };
};
/** Logic level of a pin. */
export const level = (label: string, pin: string, expected: 0 | 1, formula: string, extra: Extra = {}): Check => {
  const { minus: _minus, ...rest } = extra;
  return { kind: 'logic', label, pin, expected, formula, ...rest };
};
/** A quantity a part reports. */
export const reports = (label: string, part: string, quantity: string, expected: number | boolean | string, formula: string, extra: Extra = {}): Check => {
  const { minus: _minus, at: _at, ...rest } = extra;
  return { kind: 'quantity', label, part, quantity, expected, formula, ...rest };
};
/** The state a check applies to: `when('buton basılıyken', { SW1: { pressed: true } })`. */
export const when = (text: string, state: StateOverride): { when: { text: string; state: StateOverride } } => ({ when: { text, state } });

/** One step of a sequence: `act(0.05, { SW1: { pressed: true } })`. */
export const act = (at: number, set: StateOverride): TimedAction => ({ at, set });

/**
 * A check after a sequence of actions ("START’a basılıp bırakıldıktan sonra"): a transient run that
 * starts from the operating point of the circuit as it is drawn, with the actions applied at their
 * moments. A check without `at` reads the end of the run.
 */
export const sequence = (text: string, stopTime: number, timeStep: number, actions: TimedAction[]): { when: { text: string; state: StateOverride }; analysis: AnalysisChoice } => ({
  when: { text, state: {} },
  analysis: { type: 'transient', stopTime, timeStep, start: 'operating-point', actions },
});

type WaveExtra = Partial<Pick<Check, 'tolerance' | 'absolute' | 'when' | 'analysis'>> & { minus?: string; from?: number; level?: number };

/** Largest, smallest or mean value of a waveform, or its peak-to-peak swing, after `from` seconds. */
export const extreme = (label: string, of: 'max' | 'min' | 'mean' | 'peak-to-peak', plus: string, expected: number, formula: string, extra: WaveExtra = {}): Check => {
  const { level: _level, ...rest } = extra;
  return { kind: 'extreme', of, label, plus, expected, formula, ...rest };
};
/** Frequency of a waveform from its rising crossings of a level (default: the middle of its swing). */
export const frequency = (label: string, plus: string, expected: number, formula: string, extra: WaveExtra = {}): Check => ({ kind: 'frequency', label, plus, expected, formula, ...extra });
/** Share of a period a waveform spends above the level. */
export const duty = (label: string, plus: string, expected: number, formula: string, extra: WaveExtra = {}): Check => ({ kind: 'duty', label, plus, expected, formula, ...extra });
/** First moment a voltage reaches a level. */
export const timeTo = (label: string, plus: string, level: number, expected: number, formula: string, extra: WaveExtra = {}): Check => {
  const { level: _level, ...rest } = extra;
  return { kind: 'time-to', label, plus, level, expected, formula, ...rest };
};

/** Parallel connection of resistances. */
export const par = (...values: number[]): number => 1 / values.reduce((sum, value) => sum + 1 / value, 0);

/* ------------------------------------------------------------------ phasors for the AC circuits */

/** A complex number as [real, imaginary]. */
export type Complex = readonly [number, number];
export const cx = {
  of: (real: number, imaginary = 0): Complex => [real, imaginary],
  add: (...values: Complex[]): Complex => values.reduce<Complex>((sum, value) => [sum[0] + value[0], sum[1] + value[1]], [0, 0]),
  mul: (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
  div: (a: Complex, b: Complex): Complex => {
    const d = b[0] * b[0] + b[1] * b[1];
    return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
  },
  /** Parallel connection of impedances. */
  par: (...values: Complex[]): Complex => cx.div([1, 0], values.reduce<Complex>((sum, value) => cx.add(sum, cx.div([1, 0], value)), [0, 0])),
  abs: (value: Complex): number => Math.hypot(value[0], value[1]),
};
/** Impedance of a capacitor at a frequency. */
export const zc = (frequency: number, capacitance: number): Complex => [0, -1 / (2 * Math.PI * frequency * capacitance)];
/** Impedance of an inductor with its winding resistance at a frequency. */
export const zl = (frequency: number, inductance: number, windingResistance = 0): Complex => [windingResistance, 2 * Math.PI * frequency * inductance];
/** Magnitude of the divider Z2 / (Z1 + Z2). */
export const divider = (z1: Complex, z2: Complex): number => cx.abs(cx.div(z2, cx.add(z1, z2)));

/** Gain of an AC sweep at one frequency. */
export const gain = (label: string, frequency: number, expected: number, formula: string, tolerance = 0.02): Check => ({ kind: 'gain', label, frequency, expected, formula, tolerance });

/* ------------------------------------------------------------------ junctions (the diode equation) */

/** Temperature of the hand calculations: the one a circuit of the library is simulated at. */
export const CELSIUS = 27;

/** A junction as the diode equation describes it: saturation current, emission coefficient, series resistance. */
export interface Junction {
  is: number;
  n: number;
  rs: number;
}

/** Typical constants of the diodes of the library (the values their descriptions give). */
export const JUNCTION = {
  '1n4007': { is: 3.05e-8, n: 1.9, rs: 0.085 },
  '1n4148': { is: 3.5e-9, n: 1.85, rs: 0.6 },
  '1n5819': { is: 1.48e-6, n: 1.05, rs: 0.09 },
  /** Forward direction of the zener diode. */
  zener: { is: 1e-14, n: 1, rs: 0 },
} as const satisfies Record<string, Junction>;

/** A junction given by a rated point (forward voltage at a current), as LEDs and bridge rectifiers are. */
export const ratedJunction = (forwardVoltage: number, forwardCurrent: number, n: number, rs: number): Junction => ({
  is: saturationCurrent({ forwardVoltage, forwardCurrent, n, rs }, 25),
  n,
  rs,
});

/**
 * Saturation current at a temperature. The constants are given at 25 °C; a junction of silicon
 * (E_g = 1,11 eV) follows I_S(T) = I_S(T₀) · (T / T₀)^(3/n) · e^((E_g / (n·V_T)) · (T / T₀ − 1)).
 */
export const saturationAt = (is: number, n = 1, celsius = CELSIUS): number => {
  const ratio = (celsius + 273.15) / 298.15;
  return is * ratio ** (3 / n) * Math.exp((1.11 / (n * thermalVoltage(celsius))) * (ratio - 1));
};

/** The LEDs of the library: rated at 20 mA, with the emission coefficient and series resistance of their colour. */
export const LED_JUNCTION = {
  red: ratedJunction(2.0, 0.02, 2.0, 8),
  orange: ratedJunction(2.05, 0.02, 2.0, 8),
  yellow: ratedJunction(2.1, 0.02, 2.0, 8),
  green: ratedJunction(2.2, 0.02, 2.0, 10),
  blue: ratedJunction(3.2, 0.02, 2.5, 12),
  white: ratedJunction(3.2, 0.02, 2.5, 12),
} as const satisfies Record<string, Junction>;

/** Forward voltage of a junction at a current: V = n·V_T·ln(I / I_S + 1) + I·r_s. */
export const junctionVoltage = (current: number, junction: Junction, celsius = CELSIUS): number =>
  junction.n * thermalVoltage(celsius) * Math.log1p(current / saturationAt(junction.is, junction.n, celsius)) + current * junction.rs;

/** Current of a source through a resistance and `count` equal junctions in series: V = I·R + count·V_D(I). */
export const junctionLoopCurrent = (voltage: number, resistance: number, junction: Junction, count = 1, celsius = CELSIUS): number =>
  bisect((current) => current * resistance + count * junctionVoltage(current, junction, celsius) - voltage, 0, voltage / resistance);

/** Reverse voltage of the zener diode of the library at a current: V = V_Z + V_T·ln(I / I_ZT). */
export const zenerVoltageAt = (current: number, zenerVoltage = 5.1, testCurrent = 0.049, celsius = 25): number => zenerVoltage + thermalVoltage(celsius) * Math.log(current / testCurrent);

/* ------------------------------------------------------------------ transistors (the transport model) */

/** A bipolar transistor of the library: saturation current, Early voltage, knee current of the gain. */
export interface Transistor {
  is: number;
  vaf: number;
  ikf: number;
}

export const TRANSISTOR = {
  /** 2N3904 */
  npn: { is: 7e-15, vaf: 100, ikf: 0.07 },
  /** 2N3906 */
  pnp: { is: 1.4e-14, vaf: 60, ikf: 0.08 },
} as const satisfies Record<string, Transistor>;

/**
 * A transistor in the active region at a collector current (magnitudes for a PNP):
 *   q_b = q₁ · (1 + q₁ · I_C / I_KF), q₁ = 1 / (1 + V_CB / V_A)   (Early effect, fall of the gain at high current)
 *   I_B = I_C · q_b / β,   V_BE = V_T · ln(I_C · q_b / I_S)
 */
export function activeRegion(ic: number, vcb: number, beta = 150, device: Transistor = TRANSISTOR.npn, celsius = CELSIUS): { ib: number; ie: number; vbe: number; gain: number } {
  const q1 = 1 / (1 + Math.max(vcb, 0) / device.vaf);
  const qb = q1 * (1 + (q1 * ic) / device.ikf);
  const ib = (ic * qb) / beta;
  return { ib, ie: ic + ib, vbe: thermalVoltage(celsius) * Math.log((ic * qb) / saturationAt(device.is, 1, celsius)), gain: beta / qb };
}

/** Collector current that satisfies a circuit equation `residual(I_C) = 0` (positive below the solution). */
export const solveCurrent = (residual: (ic: number) => number, highest: number): number => bisect((ic) => -residual(ic), 1e-12, highest);
