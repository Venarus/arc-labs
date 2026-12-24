/**
 * What a circuit shall do, in a form the computer can check: "the LED lights with 5 to 20 mA while the button
 * is pressed". Puzzles and homework are made of such goals. A goal names parts by their reference designator.
 */
import type { ParameterValue, Project, SimulationResult } from '@notreda/shared';
import { formatEngineering } from '@notreda/simulation';
import type { HeadlessRun } from './headless';

export type Localized = readonly [turkish: string, english: string];

interface GoalBase {
  text: Localized;
  /** Values that are set for this goal: a pressed button, a darker room. */
  state?: Record<string, Record<string, ParameterValue>>;
  /** Seconds a circuit with a program needs before it is looked at. */
  after?: number;
}

export type Goal = GoalBase &
  (
    | { kind: 'lit'; part: string; min?: number }
    | { kind: 'dark'; part: string }
    | { kind: 'current'; part: string; min?: number; max?: number }
    | { kind: 'voltage'; plus: string; minus: string; min?: number; max?: number }
    | { kind: 'quantity'; part: string; quantity: string; min?: number; max?: number; magnitude?: boolean }
    | { kind: 'serial'; part: string; contains: string }
    | { kind: 'safe' }
  );

export interface GoalOutcome {
  goal: Goal;
  met: boolean;
  /** What was found, ready to be shown; null when the part or the pin is not in the circuit. */
  found: string | null;
}

const lastOf = (values: readonly (number | null)[] | undefined): number | null => {
  const value = values?.[values.length - 1];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const partOf = (project: Project, reference: string) => project.components.find((component) => component.reference === reference);

/** Largest current through a part (A). */
export function currentOf(project: Project, result: SimulationResult, reference: string): number | null {
  const part = partOf(project, reference);
  if (!part) return null;
  const values = (result.pinCurrents ?? []).filter((entry) => entry.pin.componentId === part.id).flatMap((entry) => lastOf(entry.values) ?? []);
  return values.length > 0 ? Math.max(...values.map(Math.abs)) : null;
}

/** Voltage of a pin "R1.2" against the reference of the circuit (V). */
export function voltageAt(project: Project, result: SimulationResult, pin: string): number | null {
  const dot = pin.indexOf('.');
  const part = partOf(project, pin.slice(0, dot));
  if (!part) return null;
  const net = project.nets.find((candidate) => candidate.pins.some((entry) => entry.componentId === part.id && entry.pinId === pin.slice(dot + 1)));
  return net ? lastOf(result.netVoltages?.find((entry) => entry.netId === net.id)?.values) : null;
}

const quantityOf = (project: Project, result: SimulationResult, reference: string, quantity: string): number | string | boolean | null => {
  const part = partOf(project, reference);
  return (part && result.componentStates?.find((entry) => entry.componentId === part.id)?.quantities[quantity]) ?? null;
};

const inside = (value: number, min: number | undefined, max: number | undefined): boolean => value >= (min ?? Number.NEGATIVE_INFINITY) && value <= (max ?? Number.POSITIVE_INFINITY);

/** From this brightness on (0..1) an LED is seen to be on. */
const SEEN = 0.02;

export function checkGoal(goal: Goal, run: HeadlessRun, locale: 'tr' | 'en'): GoalOutcome {
  const { project, result, strain, serial } = run;
  const format = (value: number, unit: string): string => formatEngineering(value, unit, { locale, digits: 3 });
  const outcome = (met: boolean, found: string | null): GoalOutcome => ({ goal, met: met && result.status === 'completed', found });
  switch (goal.kind) {
    case 'lit':
    case 'dark': {
      const value = quantityOf(project, result, goal.part, 'brightness');
      if (typeof value !== 'number') return outcome(false, null);
      const lit = value >= (goal.kind === 'lit' ? (goal.min ?? SEEN) : SEEN);
      return outcome(goal.kind === 'lit' ? lit : !lit, format(currentOf(project, result, goal.part) ?? 0, 'A'));
    }
    case 'current': {
      const value = currentOf(project, result, goal.part);
      return value === null ? outcome(false, null) : outcome(inside(value, goal.min, goal.max), format(value, 'A'));
    }
    case 'voltage': {
      const plus = voltageAt(project, result, goal.plus);
      const minus = voltageAt(project, result, goal.minus);
      return plus === null || minus === null ? outcome(false, null) : outcome(inside(plus - minus, goal.min, goal.max), format(plus - minus, 'V'));
    }
    case 'quantity': {
      const raw = quantityOf(project, result, goal.part, goal.quantity);
      const value = typeof raw === 'boolean' ? Number(raw) : raw;
      if (typeof value !== 'number') return outcome(false, null);
      return outcome(inside(goal.magnitude ? Math.abs(value) : value, goal.min, goal.max), format(value, ''));
    }
    case 'serial': {
      const part = partOf(project, goal.part);
      const text = part ? serial[part.id] : undefined;
      return text === undefined ? outcome(false, null) : outcome(text.includes(goal.contains), text.trim().split(/\r?\n/).slice(-1)[0]?.slice(0, 40) ?? '');
    }
    case 'safe': {
      const worst = Object.entries(strain).reduce<{ id: string; ratio: number } | null>((found, [id, { load, toughness }]) => (load && load.ratio / toughness > (found?.ratio ?? 1.05) ? { id, ratio: load.ratio / toughness } : found), null);
      const name = worst ? (project.components.find((component) => component.id === worst.id)?.reference ?? '?') : null;
      return outcome(worst === null, name && worst ? `${name}: ${format(worst.ratio, '×')}` : '');
    }
  }
}

/** Goals that are checked in the same state share one run. */
export function groupGoals(goals: readonly Goal[]): { state: GoalBase['state']; after: number | undefined; goals: Goal[] }[] {
  const groups = new Map<string, { state: GoalBase['state']; after: number | undefined; goals: Goal[] }>();
  for (const goal of goals) {
    const key = JSON.stringify([goal.state ?? null, goal.after ?? null]);
    const group = groups.get(key);
    if (group) group.goals.push(goal);
    else groups.set(key, { state: goal.state, after: goal.after, goals: [goal] });
  }
  return [...groups.values()];
}

/** Checks all goals on a circuit; `run` computes it in one state. */
export async function checkGoals(goals: readonly Goal[], run: (state: GoalBase['state'], after: number | undefined) => Promise<HeadlessRun>, locale: 'tr' | 'en'): Promise<GoalOutcome[]> {
  const outcomes = new Map<Goal, GoalOutcome>();
  for (const group of groupGoals(goals)) {
    let done: HeadlessRun | null = null;
    try {
      done = await run(group.state, group.after);
    } catch {
      // A circuit that cannot be computed (nothing is connected) meets no goal.
    }
    for (const goal of group.goals) outcomes.set(goal, done ? checkGoal(goal, done, locale) : { goal, met: false, found: null });
  }
  return goals.map((goal) => outcomes.get(goal) as GoalOutcome);
}
