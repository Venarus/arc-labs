/**
 * Part tolerances: a real resistor of 1 kΩ has 950 to 1050 Ω. The circuit is computed many times with values
 * drawn at random inside the tolerances of its parts; the share of runs that behave like the drawn circuit
 * says how reliable it is.
 */
import { readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition, ParameterValue, Project } from '@notreda/shared';
import { currentOf } from './goals';
import type { HeadlessRun } from './headless';

type Resolve = (definitionId: string) => ComponentDefinition | undefined;

interface Spread {
  parameter: RegExp;
  model?: RegExp;
  /** Share of the value it may be off, e.g. 0.05. */
  share: number;
}

/** What varies besides the parts that state a tolerance: usual spreads of the parts themselves. */
const SPREADS: readonly Spread[] = [
  { parameter: /^resistance$/, share: 0.05 },
  { parameter: /^capacitance$/, share: 0.2 },
  { parameter: /^inductance$/, share: 0.1 },
  { parameter: /^forwardVoltage$/, share: 0.05 },
  { parameter: /^zenerVoltage$/, share: 0.05 },
  { parameter: /^beta$/, share: 0.4 },
  { parameter: /^thresholdVoltage$/, share: 0.25 },
  { parameter: /^voltage$/, model: /battery/, share: 0.05 },
];

/** Every value of the circuit that varies, with its share. */
export function varyingValues(project: Project, resolve: Resolve): { reference: string; parameter: string; value: number; share: number }[] {
  return project.components.flatMap((component) => {
    const definition = resolve(component.definitionId);
    const binding = definition ? readSimulationExtension(definition) : null;
    if (!definition || binding?.kind !== 'model') return [];
    const read = (id: string): ParameterValue | undefined => component.parameters[id] ?? definition.parameters.find((parameter) => parameter.id === id)?.default;
    const stated = read('tolerance');
    return definition.parameters.flatMap((parameter) => {
      const spread = SPREADS.find((entry) => entry.parameter.test(parameter.id) && (!entry.model || entry.model.test(binding.modelId)));
      const value = read(parameter.id);
      if (!spread || typeof value !== 'number' || value === 0) return [];
      const passive = /^(?:resistance|capacitance|inductance)$/.test(parameter.id);
      const share = passive && typeof stated === 'number' && stated > 0 ? stated / 100 : spread.share;
      return [{ reference: component.reference, parameter: parameter.id, value, share }];
    });
  });
}

/** A repeatable random number generator (mulberry32): the same circuit gives the same answer again. */
export function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** One set of values: evenly distributed inside the tolerance, as sorted parts of one tolerance class are. */
export function drawValues(varying: ReturnType<typeof varyingValues>, random: () => number): Record<string, Record<string, number>> {
  const state: Record<string, Record<string, number>> = {};
  for (const { reference, parameter, value, share } of varying) (state[reference] ??= {})[parameter] = value * (1 + share * (2 * random() - 1));
  return state;
}

/** A value of the circuit that is watched over the runs. */
export interface Watched {
  reference: string;
  /** Current through the part (A), or the speed of a motor (rad/s). */
  kind: 'current' | 'speed';
}

export function watchable(run: HeadlessRun): Watched[] {
  const list = run.project.components.flatMap((component): (Watched & { rank: number })[] => {
    const quantities = run.result.componentStates?.find((entry) => entry.componentId === component.id)?.quantities ?? {};
    if (typeof quantities.motorSpeed === 'number') return [{ reference: component.reference, kind: 'speed', rank: 0 }];
    const current = currentOf(run.project, run.result, component.reference);
    if (current === null || current < 1e-9) return [];
    return [{ reference: component.reference, kind: 'current', rank: typeof quantities.brightness === 'number' ? 0 : 1 }];
  });
  return list.sort((a, b) => a.rank - b.rank).map(({ reference, kind }) => ({ reference, kind }));
}

export function watchedValue(run: HeadlessRun, watched: Watched): number | null {
  if (watched.kind === 'current') return currentOf(run.project, run.result, watched.reference);
  const part = run.project.components.find((component) => component.reference === watched.reference);
  const speed = run.result.componentStates?.find((entry) => entry.componentId === part?.id)?.quantities.motorSpeed;
  return typeof speed === 'number' ? speed : null;
}

/** What the circuit does, in yes and no: which lamps are lit, which motors turn. */
function behaviour(run: HeadlessRun): string {
  return (run.result.componentStates ?? [])
    .flatMap(({ componentId, quantities }) => [
      ...(typeof quantities.brightness === 'number' ? [`${componentId}:${quantities.brightness > 0.02}`] : []),
      ...(typeof quantities.motorSpeed === 'number' ? [`${componentId}:${Math.abs(quantities.motorSpeed) > 1}`] : []),
    ])
    .join('|');
}

export interface ToleranceOutcome {
  runs: number;
  /** Runs that behave like the drawn circuit, stay near the watched value and overload nothing. */
  good: number;
  /** Why the others do not count. */
  different: number;
  strayed: number;
  overloaded: number;
  nominal: number;
  values: number[];
}

export function judge(nominal: HeadlessRun, runs: readonly HeadlessRun[], watched: Watched, allowed: number): ToleranceOutcome {
  const expected = watchedValue(nominal, watched) ?? 0;
  const pattern = behaviour(nominal);
  const overload = (run: HeadlessRun): Set<string> => new Set(Object.entries(run.strain).flatMap(([id, { load, toughness }]) => (load && load.ratio / toughness > 1.05 ? [id] : [])));
  // A part that is overloaded in the drawn circuit already is not the fault of its tolerance.
  const known = overload(nominal);
  const outcome: ToleranceOutcome = { runs: runs.length, good: 0, different: 0, strayed: 0, overloaded: 0, nominal: expected, values: [] };
  for (const run of runs) {
    const value = watchedValue(run, watched);
    if (value !== null) outcome.values.push(value);
    if (run.result.status !== 'completed' || value === null || behaviour(run) !== pattern) outcome.different += 1;
    else if ([...overload(run)].some((id) => !known.has(id))) outcome.overloaded += 1;
    else if (Math.abs(value - expected) > Math.abs(expected) * allowed) outcome.strayed += 1;
    else outcome.good += 1;
  }
  return outcome;
}

/** Counts per bar of a histogram between the smallest and the largest value. */
export function histogram(values: readonly number[], bars: number): { from: number; to: number; counts: number[] } {
  const from = Math.min(...values);
  const to = Math.max(...values);
  const counts = new Array<number>(bars).fill(0);
  for (const value of values) {
    const at = to === from ? Math.floor(bars / 2) : Math.min(bars - 1, Math.floor(((value - from) / (to - from)) * bars));
    counts[at] = (counts[at] ?? 0) + 1;
  }
  return { from, to, counts };
}
