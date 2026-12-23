/**
 * Table-driven bindings of individual parts.
 *
 * The rules of families.ts recognise parts by their family: every NPN transistor, every quad gate.
 * Modules, special integrated circuits, displays and sensors are no families; each of them is a
 * device of its own. For those this folder holds plain tables: which part (by its name in the
 * package) is simulated by which model, and what the model has to be told about it.
 *
 * How pins are matched: the name of every pin of the part is turned into a key (`pinKey`) and looked
 * up among the pin names of the model (its IDs and aliases). A row only lists the exceptions.
 *
 *   ADDING A PART
 *   1. find or write its model in @notreda/simulation (packages/simulation/src/models/library);
 *   2. add a row to the table of its category: { match, family, model };
 *   3. run `npm run build:packages && npm run matrix`. A pin or value the model does not know stops
 *      the build with a message that names the part, the pin and the model.
 */
import type { ParameterValue } from '../../shared/types.js';

/** A quantity the user sets while the circuit runs: what a sensor measures, a key that is pressed. */
export interface DeviceInput {
  name: { tr: string; en: string };
  unit?: string;
  unitSymbol?: string;
  min?: number;
  max?: number;
  choices?: ParameterValue[];
  note?: string;
  /** Model parameter that receives the value; the ID of the input when omitted. */
  model?: string;
  /** Environment input of the simulation that receives the value instead of a model parameter. */
  environment?: string;
  /** Read once when the circuit starts: changing it during a live run starts the run again. */
  startValue?: true;
}

export interface DeviceRow {
  /** Tested against the name of the part in its package: "ntc.dsc.6n136.dip-8" -> "6n136". */
  match: RegExp;
  family: string;
  model: string;
  /** Pin key of the part -> pin of the model (or several of them). Only what the names do not say. */
  pins?: Readonly<Record<string, string | readonly string[]>>;
  /** Pin keys the model leaves out on purpose; the reason belongs into `detail`. */
  skip?: readonly string[];
  /** Model parameters with a value fixed by the part. */
  fixed?: Readonly<Record<string, string | number | boolean>>;
  /** Fixed model parameters computed from the values the package gives. */
  values?: (value: (id: string) => number | undefined) => Record<string, string | number | boolean>;
  /** Parameter of the part -> parameter of the model. */
  map?: Readonly<Record<string, string>>;
  /** Inputs the part gains (keys of DEVICE_INPUTS) with their start values. */
  inputs?: Readonly<Record<string, ParameterValue>>;
  /** Rating field of the simulation -> parameters of the part that may give it. */
  ratings?: Readonly<Record<string, readonly string[]>>;
  /** What the user should know about the binding (Turkish; shown with the part). */
  detail?: string;
  /** The part gives light: the LED material of its model shines. */
  light?: boolean;
  /** Pins carry several names ("PB5/SCK"): each of them is tried, in the order they are written. */
  tokens?: boolean;
  /** Pins the model does not know stay without a counterpart instead of stopping the build. */
  loose?: boolean;
}

/**
 * The key a pin name is matched by. The simulation engine names the pins of its models by the same
 * convention (tests/integration/device-bindings.test.ts checks that both sides agree):
 * lower case; "~" -> "n", "+" -> "p", "-" -> "n"; anything else that is not a letter or a digit
 * separates words and becomes "_".
 */
export function pinKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/~/g, 'n')
    .replace(/\+/g, 'p')
    .replace(/[-\u2212]/g, 'n')
    .replace(/\u00b5/g, 'u')
    .replace(/\u03bc/g, 'u')
    .replace(/[\u03c9\u2126]/g, 'ohm')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
