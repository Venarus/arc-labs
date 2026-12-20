/**
 * Runs a built circuit through the simulation exactly as the application does - the request of
 * the core, the run plan of the simulation workspace with the settings stored in the project,
 * the real engine, the result translator - and compares the checks of the recipe with what the
 * simulation computed.
 */
import type { ParameterValue, SimulationAnalysis, SimulationAnalysisType, SimulationResult } from '@notreda/shared';
import { createSimulationEngine } from '@notreda/simulation';
import { isBlocked } from '../../../apps/desktop/src/integration/simulation/circuitTranslator';
import { createDiagnosticTranslator, failedResult, toContractResult } from '../../../apps/desktop/src/integration/simulation/resultTranslator';
import { liveUpdateFor, planRun, type RunPlan } from '../../../apps/desktop/src/integration/simulation/runPlan';
import type { SimulationSettings } from '../../../apps/desktop/src/integration/simulation/settings';
import { applyAnalysis, type BuiltCircuit } from './project';
import type { AnalysisChoice, Check, StateOverride, TimedAction } from './types';

export interface CheckOutcome {
  check: Check;
  expected: number | boolean | string;
  actual: number | boolean | string;
  unit: string;
  /** Relative error, or the absolute one for a check with an absolute tolerance. */
  error: number;
  tolerance: number;
  passed: boolean;
}

export interface CircuitRun {
  result: SimulationResult;
  times: readonly number[];
  series(plus: string, minus: string): number[];
  currentSeries(pin: string): number[];
  quantities(part: string): Record<string, number | string | boolean>;
}

const HOST_ANALYSIS: Readonly<Record<SimulationAnalysisType, SimulationAnalysis>> = {
  'dc-operating-point': { type: 'dc-operating-point' },
  transient: { type: 'transient', stopTime: 0.01, timeStep: 0.00001 },
  'ac-sweep': { type: 'ac-sweep', startFrequency: 1, stopFrequency: 1_000_000, pointsPerDecade: 20 },
  'dc-sweep': { type: 'dc-operating-point' },
  interactive: { type: 'interactive', timeStep: 0.0001 },
};

const ENGINE_TYPE: Readonly<Record<AnalysisChoice['type'], SimulationAnalysisType>> = {
  dc: 'dc-operating-point',
  // A circuit that is opened for the interactive simulation is checked at its operating point.
  interactive: 'dc-operating-point',
  transient: 'transient',
  ac: 'ac-sweep',
  'dc-sweep': 'dc-sweep',
};

/**
 * The actions of a transient run as the events the engine applies at their moments. Every action
 * is translated the way the application translates a change the user makes while a live simulation
 * runs (`liveUpdateFor`): a value the running simulation cannot take over is an error of the recipe.
 */
function scheduledEvents(built: BuiltCircuit, plan: RunPlan, actions: readonly TimedAction[]): { time: number; componentId: string; state: Record<string, ParameterValue> }[] {
  const { lab, recipe } = built;
  const events: { time: number; componentId: string; state: Record<string, ParameterValue> }[] = [];
  let current = lab.project.components;
  for (const action of [...actions].sort((a, b) => a.at - b.at)) {
    for (const reference of Object.keys(action.set)) lab.component(reference);
    const next = current.map((component) => {
      const values = action.set[component.reference];
      return values ? { ...component, parameters: { ...component.parameters, ...values } } : component;
    });
    const update = liveUpdateFor(current, next, plan.circuit);
    if (update.kind !== 'state') throw new Error(`${recipe.id}: the action at ${action.at} s changes a value a running simulation cannot take over`);
    if (update.updates.length === 0) throw new Error(`${recipe.id}: the action at ${action.at} s changes nothing`);
    for (const entry of update.updates) events.push({ time: action.at, componentId: entry.componentId, state: entry.state as Record<string, ParameterValue> });
    current = next;
  }
  return events;
}

/** One run of the project of a built circuit with the given settings. */
export async function runCircuit(built: BuiltCircuit, settings: SimulationSettings, type: SimulationAnalysisType, actions: readonly TimedAction[] = []): Promise<CircuitRun> {
  const { lab } = built;
  const plan = planRun(lab.request(HOST_ANALYSIS[type]), settings, type);
  let engineRequest = plan.circuit.request;
  if (actions.length > 0) {
    if (engineRequest.analysis.type !== 'transient') throw new Error(`${built.recipe.id}: actions need a transient run`);
    engineRequest = { ...engineRequest, analysis: { ...engineRequest.analysis, events: scheduledEvents(built, plan, actions) } };
  }
  const engine = createSimulationEngine({ locale: 'tr' });
  let result: SimulationResult;
  try {
    const loaded = engine.loadProject(plan.circuit.project);
    if (isBlocked(plan.circuit)) result = failedResult(plan.request, [...plan.circuit.notes], new Date());
    else if (!loaded.ok) result = failedResult(plan.request, [...plan.circuit.notes, ...loaded.diagnostics.map(createDiagnosticTranslator(plan.request, plan.circuit))], new Date());
    else result = toContractResult(await engine.run(engineRequest), plan.request, plan.circuit);
  } finally {
    engine.dispose();
  }
  const netValues = (spec: string): readonly number[] => {
    const net = lab.netOf(built.pin(spec));
    if (!net) throw new Error(`${built.recipe.id}: pin ${spec} is not connected`);
    const entry = result.netVoltages.find((candidate) => candidate.netId === net.id);
    if (!entry) throw new Error(`${built.recipe.id}: the result has no voltage for the net of ${spec}`);
    return entry.values;
  };
  return {
    result,
    times: result.sweep?.values ?? [],
    series(plus, minus) {
      const high = netValues(plus);
      const low = netValues(minus);
      return high.map((value, index) => value - (low[index] ?? 0));
    },
    currentSeries(pin) {
      const reference = built.pin(pin);
      const entry = result.pinCurrents.find((candidate) => candidate.pin.componentId === reference.componentId && candidate.pin.pinId === reference.pinId);
      if (!entry) throw new Error(`${built.recipe.id}: the result has no current for pin ${pin}`);
      return [...entry.values];
    },
    quantities(part) {
      const component = lab.component(part);
      return result.componentStates?.find((state) => state.componentId === component.id)?.quantities ?? {};
    },
  };
}

const last = (values: readonly number[]): number => {
  const value = values[values.length - 1];
  if (value === undefined) throw new Error('The result has no values');
  return value;
};

function indexAt(times: readonly number[], moment: number): number {
  const index = times.findIndex((time) => time >= moment * (1 - 1e-9));
  if (index < 0) throw new Error(`The run has no sample at ${moment} s (it ends at ${times[times.length - 1]} s)`);
  return index;
}

/** Moments at which a series crosses a level upwards (or downwards), interpolated between its samples. */
function crossings(times: readonly number[], values: readonly number[], level: number, rising: boolean): number[] {
  const found: number[] = [];
  for (let index = 1; index < values.length; index += 1) {
    const before = values[index - 1] as number;
    const after = values[index] as number;
    const crossed = rising ? before < level && after >= level : before > level && after <= level;
    if (!crossed) continue;
    const t0 = times[index - 1] as number;
    const t1 = times[index] as number;
    found.push(t0 + ((level - before) / (after - before)) * (t1 - t0));
  }
  return found;
}

function measure(check: Check, run: CircuitRun, built: BuiltCircuit): { actual: number | boolean | string; unit: string } {
  const ground = built.recipe.ground;
  switch (check.kind) {
    case 'voltage': {
      const values = run.series(check.plus, check.minus ?? ground);
      return { actual: check.at === undefined ? last(values) : (values[indexAt(run.times, check.at)] as number), unit: 'V' };
    }
    case 'current': {
      const values = run.currentSeries(check.pin);
      return { actual: Math.abs(check.at === undefined ? last(values) : (values[indexAt(run.times, check.at)] as number)), unit: 'A' };
    }
    case 'quantity': {
      const value = run.quantities(check.part)[check.quantity];
      if (value === undefined) throw new Error(`${built.recipe.id}: ${check.part} reports no "${check.quantity}" (it reports ${Object.keys(run.quantities(check.part)).join(', ') || 'nothing'})`);
      return { actual: value, unit: '' };
    }
    case 'logic': {
      const supply = built.recipe.logicSupply ?? 5;
      const values = run.series(check.pin, ground);
      const voltage = check.at === undefined ? last(values) : (values[indexAt(run.times, check.at)] as number);
      return { actual: voltage > 0.7 * supply ? 1 : voltage < 0.3 * supply ? 0 : Number.NaN, unit: '' };
    }
    case 'frequency':
    case 'duty': {
      const all = run.series(check.plus, check.minus ?? ground);
      const start = check.from === undefined ? 0 : indexAt(run.times, check.from);
      const values = all.slice(start);
      const times = run.times.slice(start);
      const level = check.level ?? (Math.max(...values) + Math.min(...values)) / 2;
      const rising = crossings(times, values, level, true);
      if (rising.length < 3) throw new Error(`${built.recipe.id}: "${check.label}" needs at least three periods in the record (${rising.length} rising edges found)`);
      // The first period may belong to the start-up; the rest is averaged.
      const first = rising[1] as number;
      const final = rising[rising.length - 1] as number;
      const period = (final - first) / (rising.length - 2);
      if (check.kind === 'frequency') return { actual: 1 / period, unit: 'Hz' };
      const falling = crossings(times, values, level, false).filter((time) => time > first && time < final);
      const high = falling.reduce((sum, fall) => sum + (fall - Math.max(...rising.filter((rise) => rise < fall))), 0);
      return { actual: high / (final - first), unit: '' };
    }
    case 'extreme': {
      const values = run.series(check.plus, check.minus ?? ground);
      const start = check.from === undefined ? 0 : indexAt(run.times, check.from);
      const window = values.slice(start);
      const highest = Math.max(...window);
      const lowest = Math.min(...window);
      if (check.of === 'max') return { actual: highest, unit: 'V' };
      if (check.of === 'min') return { actual: lowest, unit: 'V' };
      if (check.of === 'peak-to-peak') return { actual: highest - lowest, unit: 'V' };
      // Mean over time (the samples of a run are not equally spaced).
      let area = 0;
      for (let index = start + 1; index < values.length; index += 1) {
        area += (((values[index] as number) + (values[index - 1] as number)) / 2) * ((run.times[index] as number) - (run.times[index - 1] as number));
      }
      return { actual: area / ((run.times[run.times.length - 1] as number) - (run.times[start] as number)), unit: 'V' };
    }
    case 'gain': {
      const analysis = check.analysis ?? built.recipe.analysis;
      if (analysis.type !== 'ac') throw new Error(`${built.recipe.id}: "${check.label}" needs an AC sweep`);
      const values = run.series(analysis.output, ground);
      const frequencies = run.times;
      // The sweep computes a point every 1/pointsPerDecade of a decade: the value at the frequency of
      // the check is read between its two neighbours, linearly over the logarithm of the frequency.
      const above = frequencies.findIndex((frequency) => frequency >= check.frequency);
      if (above < 0) throw new Error(`${built.recipe.id}: "${check.label}": ${check.frequency} Hz is above the sweep`);
      if (above === 0) {
        if ((frequencies[0] as number) > check.frequency * (1 + 1e-9)) throw new Error(`${built.recipe.id}: "${check.label}": ${check.frequency} Hz is below the sweep`);
        return { actual: Math.abs(values[0] as number), unit: '' };
      }
      const low = frequencies[above - 1] as number;
      const high = frequencies[above] as number;
      const share = Math.log(check.frequency / low) / Math.log(high / low);
      const before = Math.abs(values[above - 1] as number);
      const after = Math.abs(values[above] as number);
      return { actual: before + (after - before) * share, unit: '' };
    }
    case 'time-to': {
      const all = run.series(check.plus, check.minus ?? ground);
      // A run that starts from zero state first brings every node up from 0 V: `from` skips that.
      const start = check.from === undefined ? 0 : indexAt(run.times, check.from);
      const values = all.slice(start);
      const rising = (values[0] as number) < check.level;
      const moment = crossings(run.times.slice(start), values, check.level, rising)[0];
      if (moment === undefined) throw new Error(`${built.recipe.id}: "${check.label}": the voltage never reaches ${check.level} V`);
      return { actual: moment, unit: 's' };
    }
  }
}

/** Diagnostics that always mean a circuit is not what its recipe describes. */
const ALWAYS_FATAL = /^(MODEL_|PARAM_|NUM_NO_CONVERGENCE|NUM_SINGULAR_MATRIX|NUM_TIMESTEP_TOO_SMALL|CONN_INVALID_PIN|CONN_UNKNOWN_COMPONENT|CONN_FLOATING_NODE|CONN_DISCONNECTED_COMPONENT|ELEC_SHORT_CIRCUIT|LIMIT_EXCEEDED)/;

export function assertClean(built: BuiltCircuit, run: CircuitRun, context: string): void {
  const allowed = new Set(built.recipe.allowedDiagnostics ?? []);
  const problems = run.result.diagnostics.filter((diagnostic) => !allowed.has(diagnostic.code) && (diagnostic.severity === 'error' || diagnostic.severity === 'warning' || ALWAYS_FATAL.test(diagnostic.code)));
  if (run.result.status !== 'completed' || problems.length > 0) {
    throw new Error(`${built.recipe.id} (${context}): the simulation ${run.result.status === 'completed' ? 'completed' : 'did not complete'} with ${problems.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`).join(' | ') || 'no diagnostics'}`);
  }
}

export async function runChecks(built: BuiltCircuit): Promise<CheckOutcome[]> {
  const { lab, recipe } = built;
  // Checks that need the same state and the same analysis share one run.
  const groups = new Map<string, { state: StateOverride; analysis: AnalysisChoice; checks: Check[] }>();
  for (const check of recipe.checks) {
    const state = check.when?.state ?? {};
    const analysis = check.analysis ?? recipe.analysis;
    const key = JSON.stringify([state, analysis]);
    const group = groups.get(key);
    if (group) group.checks.push(check);
    else groups.set(key, { state, analysis, checks: [check] });
  }

  const outcomes = new Map<Check, CheckOutcome>();
  for (const group of groups.values()) {
    // The state of the check: set, run, restore.
    const previous: [string, string, ParameterValue][] = [];
    for (const [reference, values] of Object.entries(group.state)) {
      for (const [parameterId, value] of Object.entries(values)) {
        const current = lab.component(reference).parameters[parameterId];
        if (current === undefined) throw new Error(`${recipe.id}: ${reference} has no parameter "${parameterId}"`);
        previous.push([reference, parameterId, current]);
        lab.setParameter(reference, parameterId, value);
      }
    }
    try {
      const settings = JSON.parse(JSON.stringify(built.settings)) as SimulationSettings;
      applyAnalysis(settings, group.analysis, built.pin, (reference) => lab.component(reference).id);
      const run = await runCircuit(built, settings, ENGINE_TYPE[group.analysis.type], group.analysis.type === 'transient' ? group.analysis.actions : undefined);
      assertClean(built, run, group.checks[0]?.when?.text ?? group.analysis.type);
      for (const check of group.checks) {
        const { actual, unit } = measure(check, run, built);
        const expected = check.kind === 'quantity' || check.kind === 'logic' ? check.expected : check.expected;
        let error: number;
        let tolerance: number;
        if (typeof expected === 'number' && typeof actual === 'number') {
          const absolute = check.absolute === true || expected === 0 || check.kind === 'logic';
          tolerance = check.kind === 'logic' ? 0 : (check.tolerance ?? (absolute ? 1e-6 : 0.02));
          error = absolute ? Math.abs(actual - expected) : Math.abs((actual - expected) / expected);
          if (!Number.isFinite(error)) error = Number.POSITIVE_INFINITY;
        } else {
          tolerance = 0;
          error = actual === expected ? 0 : Number.POSITIVE_INFINITY;
        }
        outcomes.set(check, { check, expected, actual, unit, error, tolerance, passed: error <= tolerance });
      }
    } finally {
      for (const [reference, parameterId, value] of previous.reverse()) lab.setParameter(reference, parameterId, value);
    }
  }
  return recipe.checks.map((check) => outcomes.get(check) as CheckOutcome);
}
