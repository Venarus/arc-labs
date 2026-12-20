/**
 * A bench for the family models of the expansion packages.
 *
 * A part of an expansion package is simulated by the generic model of its family, with the values
 * the package gives (packages/components/src/expansions/families.ts). The tests put every such part
 * into the reference circuit of its family, built from the real library with the core's commands
 * and solved by the real engine. This module holds what those circuits share: reading the binding
 * a definition carries, a supply, resistors with running reference designators and the two kinds of
 * runs.
 */
import { readSimulationExtension, type SimulationExtension } from '@notreda/components';
import type { ComponentDefinition, ParameterValue, SimulationAnalysis } from '@notreda/shared';
import { createDefaultRegistry } from '@notreda/simulation';
import { expect } from 'vitest';
import { Lab, simulate, type LabRun } from './lab';
import { accuracyResultsDir } from './record';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type ModelBinding = Extract<SimulationExtension, { kind: 'model' }>;

const registry = createDefaultRegistry();

/** 25 °C: the temperature the parameters of the engine's models are defined at. */
export const REFERENCE_KELVIN = 298.15;

/** The model of the engine a binding names; fails the test when the engine does not have it. */
export function engineModel(modelId: string) {
  const model = registry.get(modelId);
  if (!model) throw new Error(`The engine has no model "${modelId}"`);
  return model;
}

/** A part of an expansion package together with the model binding its definition carries. */
export class FamilyPart {
  readonly binding: ModelBinding;

  constructor(readonly definition: ComponentDefinition) {
    const extension = readSimulationExtension(definition);
    if (extension?.kind !== 'model') throw new Error(`${definition.id} is not bound to a simulation model`);
    this.binding = extension;
  }

  get id(): string {
    return this.definition.id;
  }

  get modelId(): string {
    return this.binding.modelId;
  }

  /** True when the pin of the model is a pin of this part. */
  has(modelPin: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.binding.pinMap, modelPin);
  }

  /** The pin of the part behind a pin of the model, written for the bench ("DUT.p3"). */
  pin(modelPin: string): string {
    const pinId = this.binding.pinMap[modelPin];
    if (pinId === undefined) throw new Error(`${this.id}: the binding maps no pin to "${modelPin}" of "${this.modelId}"`);
    return `DUT.${pinId}`;
  }

  /** The parameter of the part that feeds a parameter of the model, when the user can edit it. */
  parameterFor(modelParameter: string): string | undefined {
    return Object.entries(this.binding.parameterMap).find(([, target]) => target === modelParameter)?.[0];
  }

  /**
   * The value a parameter of the model has for this part: the value set on the bench, the default of
   * the editable parameter, the fixed value of the binding or the default of the model - in the
   * order the circuit translator and the engine apply them.
   */
  value(modelParameter: string, overrides: Readonly<Record<string, ParameterValue>> = {}): ParameterValue | undefined {
    const source = this.parameterFor(modelParameter);
    if (source !== undefined) {
      if (Object.prototype.hasOwnProperty.call(overrides, source)) return overrides[source];
      const parameter = this.definition.parameters.find((candidate) => candidate.id === source);
      if (parameter !== undefined && parameter.default !== undefined && parameter.default !== null) return parameter.default;
    }
    if (Object.prototype.hasOwnProperty.call(this.binding.fixed, modelParameter)) return this.binding.fixed[modelParameter] as ParameterValue;
    return engineModel(this.modelId).parameters.find((candidate) => candidate.name === modelParameter)?.default as ParameterValue | undefined;
  }
}

export interface BenchOptions {
  /** Voltage of the laboratory supply PS1 (0 to 30 V); `null` for a bench without a supply. */
  supply: number | null;
  /** Parameters of the part under test, by the names of the model. */
  set?: Readonly<Record<string, ParameterValue>>;
}

/** The part under test (DUT) next to a laboratory supply (PS1), with helpers for the wiring. */
export class Bench {
  readonly high = 'PS1.pos';
  readonly low = 'PS1.neg';
  private resistors = 0;
  private capacitors = 0;
  private readonly wires = new Set<string>();
  private readonly overrides: Record<string, ParameterValue> = {};

  private constructor(
    readonly lab: Lab,
    readonly part: FamilyPart,
  ) {}

  static async create(part: FamilyPart, options: BenchOptions): Promise<Bench> {
    const lab = await Lab.create(part.id, { expansions: true });
    // The parameters of the models are defined at 25 °C; a new project is at 27 °C.
    lab.session.dispatch({ type: 'project/update-settings', simulation: { temperature: REFERENCE_KELVIN } });
    if (options.supply !== null) lab.add('power-supply-lab', { reference: 'PS1', parameters: { voltage: options.supply, currentLimit: 5, outputEnabled: true } });
    lab.add(part.id, { reference: 'DUT' });
    const bench = new Bench(lab, part);
    for (const [modelParameter, value] of Object.entries(options.set ?? {})) bench.set(modelParameter, value);
    return bench;
  }

  /** Sets a parameter of the part by the name the model gives it; the part must offer it for editing. */
  set(modelParameter: string, value: ParameterValue): void {
    const parameterId = this.part.parameterFor(modelParameter);
    if (parameterId === undefined) throw new Error(`${this.part.id}: "${modelParameter}" of "${this.part.modelId}" is not editable on this part`);
    this.lab.setParameter('DUT', parameterId, value);
    this.overrides[parameterId] = value;
  }

  /** Effective value of a parameter of the model as a number. */
  number(modelParameter: string): number {
    const value = this.part.value(modelParameter, this.overrides);
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${this.part.id}: "${modelParameter}" of "${this.part.modelId}" has no numeric value (${String(value)})`);
    return value;
  }

  /** Effective value of a parameter of the model, whatever its type. */
  value(modelParameter: string): ParameterValue | undefined {
    return this.part.value(modelParameter, this.overrides);
  }

  /** The pin of the part behind a pin of the model. */
  pin(modelPin: string): string {
    return this.part.pin(modelPin);
  }

  /** A wire between two pins; a second wire between the same two pins is left out. */
  wire(from: string, to: string): void {
    if (from === to) return;
    const key = [from, to].sort().join(' = ');
    if (this.wires.has(key)) return;
    this.wires.add(key);
    this.lab.wire(from, to);
  }

  /** Wires every listed pin to one pin. */
  tie(pins: readonly string[], to: string): void {
    for (const pin of pins) this.wire(pin, to);
  }

  /** A resistor of the core library between two pins; returns its reference designator. */
  resistor(from: string, to: string, ohms: number): string {
    if (!(ohms >= 0.1 && ohms <= 10e6)) throw new Error(`${this.part.id}: a resistor of ${ohms} Ω is outside the range of the library part`);
    this.resistors += 1;
    const reference = `R${this.resistors}`;
    this.lab.add('resistor-axial', { reference, parameters: { resistance: ohms } });
    this.wire(from, `${reference}.1`);
    this.wire(`${reference}.2`, to);
    return reference;
  }

  /**
   * Resistors in series from one pin to another; returns the taps between them, top to bottom
   * (one tap less than there are resistors).
   */
  chain(top: string, bottom: string, ohms: readonly number[]): string[] {
    const taps: string[] = [];
    let from = top;
    ohms.forEach((value, index) => {
      this.resistors += 1;
      const reference = `R${this.resistors}`;
      this.lab.add('resistor-axial', { reference, parameters: { resistance: value } });
      this.wire(from, `${reference}.1`);
      if (index === ohms.length - 1) this.wire(`${reference}.2`, bottom);
      else taps.push(`${reference}.2`);
      from = `${reference}.2`;
    });
    return taps;
  }

  /** A ceramic capacitor of the core library between two pins; returns its reference designator. */
  capacitor(from: string, to: string, farads: number): string {
    this.capacitors += 1;
    const reference = `C${this.capacitors}`;
    this.lab.add('capacitor-ceramic-disc', { reference, parameters: { capacitance: farads } });
    this.wire(from, `${reference}.1`);
    this.wire(`${reference}.2`, to);
    return reference;
  }

  /**
   * A square wave between 0 V and 5 V from the function generator FG1 (50 Ω) on the listed pins.
   * The frequency is dial × range of the instrument.
   */
  clock(pins: readonly string[], dial = 1, range = '1000'): void {
    this.lab.add('instrument-function-generator', { reference: 'FG1', parameters: { waveform: 'square', dial, range, amplitude: 2.5, offset: 2.5 } });
    this.wire('FG1.gnd', this.low);
    this.tie(pins, 'FG1.out');
  }

  /** DC operating point. */
  async dc(): Promise<LabRun> {
    return checked(this.part, await simulate(this.lab));
  }

  /** Transient analysis; `zeroState` starts with discharged capacitors and currentless inductors. */
  async transient(stopTime: number, timeStep: number, zeroState = false): Promise<LabRun> {
    const analysis: SimulationAnalysis = { type: 'transient', stopTime, timeStep };
    return checked(this.part, await simulate(this.lab, analysis, zeroState ? { transientStart: 'zero-state' } : {}));
  }
}

/**
 * Diagnostics that mean the part was not simulated as its family model: no model, a parameter or a
 * pin the model does not know, a configuration the engine ignores, or no solution.
 */
const FORBIDDEN_CODES = /^(MODEL_|PARAM_|ENV_INPUT_MISSING|CONN_INVALID_PIN|CONN_UNKNOWN_COMPONENT|NUM_NO_CONVERGENCE|NUM_SINGULAR_MATRIX|NUM_TIMESTEP_TOO_SMALL|DIG_UNSUPPORTED_CONFIGURATION|DIG_COMPONENT_IGNORED|LIMIT_EXCEEDED)/;

function checked(part: FamilyPart, run: LabRun): LabRun {
  const problems = run.result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error' || FORBIDDEN_CODES.test(diagnostic.code));
  expect(
    problems.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`),
    `${part.id} (${part.modelId})`,
  ).toEqual([]);
  expect(run.result.status, `${part.id} (${part.modelId})`).toBe('completed');
  return run;
}

/** Index of the first sample of a series at or after a moment. */
export function sampleAt(run: LabRun, moment: number): number {
  const times = run.result.sweep?.values ?? [];
  const index = times.findIndex((time) => time >= moment * (1 - 1e-9));
  if (index < 0) throw new Error(`The run has no sample at ${moment} s (it ends at ${times[times.length - 1]} s)`);
  return index;
}

/** Moments at which a series crosses a level upwards, interpolated between its samples. */
export function risingCrossings(times: readonly number[], values: readonly number[], level: number): number[] {
  const crossings: number[] = [];
  for (let index = 1; index < values.length; index += 1) {
    const before = values[index - 1] as number;
    const after = values[index] as number;
    if (before < level && after >= level) {
      const t0 = times[index - 1] as number;
      const t1 = times[index] as number;
      crossings.push(t0 + ((level - before) / (after - before)) * (t1 - t0));
    }
  }
  return crossings;
}

/* ------------------------------------------------------------------------------------------- */
/* Records                                                                                       */
/* ------------------------------------------------------------------------------------------- */

interface FamilyCheck {
  /** Family circuit, e.g. "NPN transistör: ortak emetör". */
  circuit: string;
  quantity: string;
  unit: string;
  /** Where the expected value comes from. */
  reference: string;
  part: string;
  expected: number;
  actual: number;
  tolerance: number;
  absolute?: boolean;
}

interface FamilyTotal {
  circuit: string;
  quantity: string;
  unit: string;
  reference: string;
  tolerance: number;
  absolute: boolean;
  parts: Set<string>;
  comparisons: number;
  worst: { part: string; expected: number; actual: number; error: number };
}

export interface FamilyRecorder {
  /** Compares one value of one part with its expectation and fails the test outside the tolerance. */
  check(entry: FamilyCheck): void;
  /** Writes `tests/accuracy/results/<suite>.json`: one line per circuit and quantity, with its worst part. */
  flush(): void;
}

/**
 * Like the recorder of the accuracy tests, for comparisons that are repeated over hundreds of
 * parts: every comparison is enforced, and the report gets one line per family circuit and
 * quantity that names the number of parts and the part with the largest error.
 */
export function createFamilyRecorder(suite: string, title: string): FamilyRecorder {
  const totals = new Map<string, FamilyTotal>();
  /** Every part the suite compared at least once, whatever the circuit and the quantity. */
  const measuredParts = new Set<string>();
  let comparisons = 0;
  return {
    check(entry) {
      measuredParts.add(entry.part);
      comparisons += 1;
      const absolute = entry.absolute === true;
      const absoluteError = Math.abs(entry.actual - entry.expected);
      const error = absolute || entry.expected === 0 ? absoluteError : absoluteError / Math.abs(entry.expected);
      const key = `${entry.circuit}\u0000${entry.quantity}`;
      const total = totals.get(key);
      if (!total) {
        totals.set(key, {
          circuit: entry.circuit,
          quantity: entry.quantity,
          unit: entry.unit,
          reference: entry.reference,
          tolerance: entry.tolerance,
          absolute,
          parts: new Set([entry.part]),
          comparisons: 1,
          worst: { part: entry.part, expected: entry.expected, actual: entry.actual, error },
        });
      } else {
        total.parts.add(entry.part);
        total.comparisons += 1;
        total.tolerance = Math.max(total.tolerance, entry.tolerance);
        if (!Number.isFinite(error) || error > total.worst.error) total.worst = { part: entry.part, expected: entry.expected, actual: entry.actual, error };
      }
      expect(error, `${entry.part} — ${entry.circuit} — ${entry.quantity}: expected ${entry.expected} ${entry.unit}, simulated ${entry.actual} ${entry.unit}`).toBeLessThanOrEqual(entry.tolerance);
    },
    flush() {
      const records = [...totals.values()].map((total) => {
        const absoluteError = Math.abs(total.worst.actual - total.worst.expected);
        return {
          circuit: `${total.circuit} — ${total.parts.size} parça, ${total.comparisons} karşılaştırma`,
          quantity: `${total.quantity} (en büyük hata: ${total.worst.part})`,
          unit: total.unit,
          reference: total.reference,
          expected: total.worst.expected,
          actual: total.worst.actual,
          absoluteError,
          relativeError: total.worst.expected === 0 ? absoluteError : absoluteError / Math.abs(total.worst.expected),
          tolerance: total.tolerance,
          absolute: total.absolute,
          parts: total.parts.size,
          comparisons: total.comparisons,
        };
      });
      mkdirSync(accuracyResultsDir, { recursive: true });
      const document = { suite, title, recordedAt: new Date().toISOString(), node: process.version, parts: measuredParts.size, comparisons, records };
      writeFileSync(path.join(accuracyResultsDir, `${suite}.json`), `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    },
  };
}
