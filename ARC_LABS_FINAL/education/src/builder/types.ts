/**
 * The form of a circuit of the educational library before it is built.
 *
 * A recipe says what a circuit consists of and what it is expected to do: parts of the component
 * library, the nets that join their pins, the analysis it is opened with, and checks - values that
 * were calculated by hand, each with the formula it comes from. The builder turns a recipe into a
 * project of the application (parts seated on a breadboard, jumper wires, simulation settings),
 * simulates it and compares every check with the simulation. A circuit whose simulation does not
 * agree with its hand calculation is not written to the library.
 */
import type { ParameterValue } from '@notreda/shared';

/** 1: no prior knowledge, 2: after the basics, 3: needs several earlier subjects. */
export type Level = 1 | 2 | 3;

export interface PartSpec {
  /** Identifier of the component in the library ("resistor-axial", "ntc.ana.lm7805.to-220"). */
  type: string;
  parameters?: Record<string, ParameterValue>;
  /**
   * Where the part goes: by default a part that fits a breadboard is seated on it and every other
   * part stands on the bench. "bench" keeps a breadboard part off the board.
   */
  place?: 'board' | 'bench';
}

/** Parameter values that differ from the recipe for one check: "SW1 pressed", "the wiper at 25 %". */
export type StateOverride = Record<string, Record<string, ParameterValue>>;

/**
 * Something that is done to the circuit while a transient run is recorded: "at 50 ms the button is
 * pressed". The values are handed to the running simulation the way the application hands over a
 * button the user presses during a live simulation.
 */
export interface TimedAction {
  /** Moment of the action in seconds. */
  at: number;
  set: StateOverride;
}

export type AnalysisChoice =
  | { type: 'dc' }
  | { type: 'interactive'; timeStep?: number }
  | { type: 'transient'; stopTime: number; timeStep: number; start?: 'zero-state' | 'operating-point'; actions?: TimedAction[] }
  | { type: 'ac'; from: number; to: number; pointsPerDecade?: number; input: string; output: string }
  | { type: 'dc-sweep'; source: string; from: number; to: number; step: number };

interface CheckBase {
  /** What is measured, in Turkish: "R2 üzerindeki gerilim". */
  label: string;
  /** Where the expected value comes from: "9 V · 4,7 / (10 + 4,7)". */
  formula: string;
  /** The state of the circuit the check applies to; shown as "… iken". */
  when?: { state: StateOverride; text: string };
  /** Relative tolerance (default 0.02); `absolute` makes it a tolerance in the unit of the value. */
  tolerance?: number;
  absolute?: boolean;
  /** Analysis the check needs when it is not the one the circuit opens with. */
  analysis?: AnalysisChoice;
}

export type Check =
  /** Voltage between two pins (the second defaults to the ground pin of the recipe). */
  | (CheckBase & { kind: 'voltage'; plus: string; minus?: string; expected: number; at?: number })
  /** Magnitude of the current into a pin. */
  | (CheckBase & { kind: 'current'; pin: string; expected: number; at?: number })
  /** A quantity a component reports: brightness of an LED, speed of a motor, "lit". */
  | (CheckBase & { kind: 'quantity'; part: string; quantity: string; expected: number | boolean | string })
  /** Logic level of a pin against the supply of the recipe: 1 above 70 %, 0 below 30 % (at a moment of a transient run, or at its end). */
  | (CheckBase & { kind: 'logic'; pin: string; expected: 0 | 1; at?: number })
  /**
   * Frequency of a waveform from its rising crossings of a level (transient). The level is the
   * mean of the extremes unless it is given (a decaying oscillation rings around a known level).
   */
  | (CheckBase & { kind: 'frequency'; plus: string; minus?: string; expected: number; level?: number; from?: number })
  /** Fraction of a period the waveform spends above the level (transient). */
  | (CheckBase & { kind: 'duty'; plus: string; minus?: string; expected: number; level?: number; from?: number })
  /** Largest, smallest or mean value of a waveform after `from` seconds (transient). */
  | (CheckBase & { kind: 'extreme'; of: 'max' | 'min' | 'mean' | 'peak-to-peak'; plus: string; minus?: string; expected: number; from?: number })
  /** Magnitude of the transfer function of an AC sweep at one frequency. */
  | (CheckBase & { kind: 'gain'; frequency: number; expected: number })
  /** First moment the voltage reaches a level, looked for after `from` seconds (transient). */
  | (CheckBase & { kind: 'time-to'; plus: string; minus?: string; level: number; expected: number; from?: number });

/** What the workbench instruments show when the circuit is opened. */
export interface InstrumentChoice {
  multimeter?: { mode: 'dc-voltage' | 'ac-voltage' | 'dc-current' | 'resistance'; plus: string; minus: string };
  /** Pins on the channels of the oscilloscope, in order (at most four). */
  oscilloscope?: string[];
  /** Pins on the channels of the logic analyzer. */
  logicAnalyzer?: string[];
  /** The function generator of the workbench, connected between two pins. */
  functionGenerator?: { waveform: 'sine' | 'square' | 'triangle'; frequency: number; amplitude: number; offset?: number; dutyCycle?: number; plus: string; minus: string };
}

export interface CircuitRecipe {
  /** Stable identifier: lower-case letters, digits and hyphens. */
  id: string;
  title: string;
  category: string;
  level: Level;
  /** Search words besides the title: subjects, part names. */
  topics: string[];
  /** One sentence for the list. */
  summary: string;
  /** Paragraphs: what the circuit shows and how it works. */
  explanation: string[];
  /** Things to try once the circuit is open. */
  tryIt?: string[];
  /** Reference designator -> part. The designator starts with the prefix of the part ("R1"). */
  parts: Record<string, PartSpec>;
  /** Net name -> pins ("R1.1"). A pin that is in no net stays unconnected. */
  nets: Record<string, string[]>;
  /** Pin the voltages of the checks refer to when they name no second pin. */
  ground: string;
  /** Nets that are distributed over the power rails of the breadboard. */
  rails?: { plus?: string; minus?: string };
  /** Supply voltage the logic levels of the checks refer to. */
  logicSupply?: number;
  board?: 'half' | 'full';
  analysis: AnalysisChoice;
  instruments?: InstrumentChoice;
  /** Board reference -> identifier of an example program (examples/firmware). */
  firmware?: Record<string, string>;
  /** Board reference -> Arduino source; the learner can change it in the code tab. */
  sketch?: Record<string, string>;
  /** Ambient temperature in degrees Celsius (default 25). */
  temperature?: number;
  checks: Check[];
  /** Diagnostic codes of the simulation this circuit is expected to report (a floating input shown on purpose). */
  allowedDiagnostics?: string[];
}

export interface CategoryInfo {
  id: string;
  name: string;
  description: string;
}
