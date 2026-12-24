/**
 * Runs of a circuit nobody sees: the check of a puzzle or of homework, hundreds of runs with other part
 * values. They use the same plan, the same engine and the same translation as the run on the bench, in a
 * worker of their own, and never touch the project or what is shown.
 */
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import type { ComponentDefinition, ParameterValue, Project, SimulationResult } from '@notreda/shared';
import type { SimulationResult as EngineResult } from '@notreda/simulation';
import { applyFaults, NO_FAULTS, type CircuitFaults } from './faults';
import { toContractResult } from './resultTranslator';
import { planRun } from './runPlan';
import { strainsOf } from './service';
import { readSimulationSettings } from './settings';
import type { Strain } from './strain';

/** The part of the engine (or of the client of its worker) a run needs. */
export interface HeadlessEngine {
  loadProject(snapshot: unknown): Promise<{ ok: boolean }> | { ok: boolean };
  start(request: never): { result: Promise<EngineResult>; cancel(): void };
}

export interface HeadlessOptions {
  resolve(definitionId: string): ComponentDefinition | undefined;
  /** Parameter values that differ from the project, by reference designator: a pressed button, a colder room. */
  state?: Readonly<Record<string, Readonly<Record<string, ParameterValue>>>>;
  /** Seconds the circuit runs before it is looked at; without it the steady state is computed. */
  after?: number;
  timeStep?: number;
  faults?: CircuitFaults;
}

export interface HeadlessRun {
  project: Project;
  result: SimulationResult;
  strain: Readonly<Record<string, Strain>>;
  /** Text every board sent, by component id. */
  serial: Readonly<Record<string, string>>;
}

/** The project with other parameter values; the given one is not changed. */
export function withState(project: Project, state: HeadlessOptions['state']): Project {
  if (!state || Object.keys(state).length === 0) return project;
  return { ...project, components: project.components.map((component) => (state[component.reference] ? { ...component, parameters: { ...component.parameters, ...state[component.reference] } } : component)) };
}

export async function runHeadless(engine: HeadlessEngine, original: Project, options: HeadlessOptions): Promise<HeadlessRun> {
  const project = withState(original, options.state);
  const own = readSimulationSettings(project);
  const settings =
    options.after === undefined
      ? own
      : { ...own, analysis: { ...own.analysis, transient: { ...own.analysis.transient, stopTime: options.after, timeStep: options.timeStep ?? Math.max(1e-5, options.after / 2000), start: 'operating-point' as const } } };
  const type = options.after === undefined ? 'dc-operating-point' : 'transient';
  const asked = { ...project, settings: { ...project.settings, simulation: { ...project.settings.simulation, analysis: type as Project['settings']['simulation']['analysis'] } } };
  const { request } = buildSimulationRequest(asked, options.resolve);
  const circuit = applyFaults(request.circuit, options.faults ?? NO_FAULTS, project, options.resolve);
  const plan = planRun(circuit === request.circuit ? request : { ...request, circuit }, settings, type);
  const loaded = await engine.loadProject(plan.circuit.project);
  if (!loaded.ok) throw new Error('The circuit cannot be loaded');
  const native = await engine.start(plan.circuit.request as never).result;
  const { components } = native;
  const serial = Object.fromEntries(
    Object.entries(components ?? {}).flatMap(([id, { state }]) => {
      const text = (state as Record<string, unknown> | undefined)?.serialOutput;
      return typeof text === 'string' ? [[id, text]] : [];
    }),
  );
  return { project, result: toContractResult(native, plan.request, plan.circuit), strain: strainsOf(components, plan), serial };
}
