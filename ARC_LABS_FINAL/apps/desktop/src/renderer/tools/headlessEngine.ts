/** Runs nobody sees, one after the other, in a worker of their own (headless.ts). */
import type { Project } from '@notreda/shared';
import type { SimulationWorkerClient } from '@notreda/simulation';
import { checkGoals, type Goal, type GoalOutcome } from '../../integration/simulation/goals';
import { runHeadless, type HeadlessEngine, type HeadlessOptions, type HeadlessRun } from '../../integration/simulation/headless';
import { browserWorkers } from '../../integration/simulation/workers';
import { i18n, resolveDefinition } from '../app/services';

let client: SimulationWorkerClient | null = null;
let last: Promise<unknown> = Promise.resolve();

export function computeHidden(project: Project, options: Omit<HeadlessOptions, 'resolve'> = {}): Promise<HeadlessRun> {
  const run = last.then(() => {
    client ??= browserWorkers.createClient(i18n.getLanguage());
    return runHeadless(client as unknown as HeadlessEngine, project, { ...options, resolve: resolveDefinition });
  });
  // A failed run does not stop the ones that wait behind it.
  last = run.catch(() => undefined);
  return run;
}

export const checkProject = (project: Project, goals: readonly Goal[]): Promise<GoalOutcome[]> =>
  checkGoals(goals, (state, after) => computeHidden(project, { ...(state ? { state } : {}), ...(after === undefined ? {} : { after }) }), i18n.getLanguage());
