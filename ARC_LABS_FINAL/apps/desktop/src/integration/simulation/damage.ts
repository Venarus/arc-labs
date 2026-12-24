/**
 * Parts that burnt because they carried more than they may, and the faults of the fault-finding exercise.
 * Both live as long as the application runs and never enter the project: a new run starts with new parts.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import { NO_FAULTS, type CircuitFaults } from './faults';
import { damageRate, type LimitKind, type Strain } from './strain';

export interface BurntPart {
  componentId: string;
  kind: LimitKind;
  /** What the part carried when it gave up, and what it may carry (A, V or W). */
  value: number;
  limit: number;
  /** Simulated time (s); null for an analysis without a course in time. */
  time: number | null;
}

export interface DamageState {
  burnt: ReadonlyMap<string, BurntPart>;
  /** Hidden faults of the exercise; null while none is running. */
  exercise: CircuitFaults | null;
}

export const damageStore = createStore<DamageState>({ burnt: new Map(), exercise: null });

/** Damage so far by component, 0..1. */
const worn = new Map<string, number>();
let lastTime: number | null = null;

let cached: { state: DamageState; faults: CircuitFaults } | null = null;

/** Everything that is broken at the moment, as the engine has to see it. */
export function currentFaults(): CircuitFaults {
  const state = damageStore.getState();
  if (cached?.state === state) return cached.faults;
  const exercise = state.exercise ?? NO_FAULTS;
  const faults = state.burnt.size === 0 ? exercise : { ...exercise, open: new Set([...exercise.open, ...state.burnt.keys()]) };
  cached = { state, faults };
  return faults;
}

/** A single longest step: after a pause or a slow frame a part does not take the damage of the whole gap. */
const LONGEST_STEP_S = 0.25;

/**
 * Takes in how hard the parts work at a moment of the run.
 * @param time simulated time in seconds; null when the analysis has no course in time (its state lasts)
 */
export function observeStrain(strain: Readonly<Record<string, Strain>>, time: number | null): void {
  const step = time === null ? 1 : lastTime === null || time <= lastTime ? 0 : Math.min(LONGEST_STEP_S, time - lastTime);
  lastTime = time;
  if (step === 0) return;
  const { burnt } = damageStore.getState();
  // One part at a time: when the weakest gives up the circuit is open, and what becomes of the others is computed anew.
  let worst: { part: BurntPart; damage: number } | null = null;
  for (const [componentId, { load, toughness }] of Object.entries(strain)) {
    if (!load || burnt.has(componentId)) continue;
    const rate = damageRate(load.ratio / toughness, load.kind);
    if (rate === 0) {
      // A part that cools down recovers from a short overload.
      if (worn.has(componentId)) worn.set(componentId, Math.max(0, (worn.get(componentId) ?? 0) - step * 0.5));
      continue;
    }
    const damage = (worn.get(componentId) ?? 0) + rate * step;
    worn.set(componentId, damage);
    if (damage < 1 || (worst && worst.damage >= damage)) continue;
    worst = { part: { componentId, kind: load.kind, value: load.value, limit: load.limit, time }, damage };
  }
  if (worst) damageStore.setState({ burnt: new Map(burnt).set(worst.part.componentId, worst.part) });
}

/** New parts for all that burnt (a run starts), or for one of them. */
export function repair(componentId?: string): void {
  const { burnt } = damageStore.getState();
  if (componentId === undefined) {
    worn.clear();
    lastTime = null;
    if (burnt.size > 0) damageStore.setState({ burnt: new Map() });
    return;
  }
  worn.delete(componentId);
  if (!burnt.has(componentId)) return;
  const next = new Map(burnt);
  next.delete(componentId);
  damageStore.setState({ burnt: next });
}

export function setExercise(faults: CircuitFaults | null): void {
  damageStore.setState({ exercise: faults });
}
