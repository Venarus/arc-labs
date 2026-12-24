/**
 * How long a circuit runs on its batteries. The circuit is computed at several states of discharge - a battery
 * loses voltage and gains internal resistance while it empties - and the time between them is added up.
 */
import { readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition, ComponentInstance, ParameterValue, Project, SimulationResult } from '@notreda/shared';
import type { HeadlessRun } from './headless';
import type { Strain } from './strain';

type Resolve = (definitionId: string) => ComponentDefinition | undefined;
type State = Record<string, Record<string, ParameterValue>>;

/** Voltage of a cell under light load over the used share of its charge, relative to the nominal voltage. */
const ALKALINE: readonly (readonly [used: number, voltage: number])[] = [[0, 1.03], [0.1, 0.96], [0.3, 0.88], [0.5, 0.82], [0.7, 0.77], [0.9, 0.68], [1, 0.6]];
const LITHIUM: typeof ALKALINE = [[0, 1.02], [0.1, 0.99], [0.5, 0.97], [0.8, 0.94], [0.9, 0.88], [1, 0.67]];

export function cellVoltage(used: number, lithium: boolean): number {
  const curve = lithium ? LITHIUM : ALKALINE;
  for (let index = 1; index < curve.length; index += 1) {
    const [x0, y0] = curve[index - 1] as readonly [number, number];
    const [x1, y1] = curve[index] as readonly [number, number];
    if (used <= x1) return y0 + ((y1 - y0) * (used - x0)) / (x1 - x0);
  }
  return curve[curve.length - 1]?.[1] ?? 1;
}

export interface Cell {
  component: ComponentInstance;
  voltage: number;
  capacity: number;
  resistance: number;
  lithium: boolean;
}

export function cellsOf(project: Project, resolve: Resolve): Cell[] {
  return project.components.flatMap((component) => {
    const definition = resolve(component.definitionId);
    const binding = definition ? readSimulationExtension(definition) : null;
    if (!definition || definition.category !== 'power-sources' || binding?.kind !== 'model' || !/battery/.test(`${binding.modelId} ${definition.id}`)) return [];
    const read = (id: string, fallback: number): number => {
      const value = component.parameters[id] ?? definition.parameters.find((parameter) => parameter.id === id)?.default;
      return typeof value === 'number' && value > 0 ? value : fallback;
    };
    return [{ component, voltage: read('voltage', 1.5), capacity: read('capacity', 1), resistance: read('internalResistance', 0.1), lithium: /cr\d|coin|li/i.test(definition.id) }];
  });
}

/** The batteries of the circuit with a share of their charge used. */
export function dischargedState(cells: readonly Cell[], used: number): State {
  return Object.fromEntries(cells.map((cell) => [cell.component.reference, { voltage: cell.voltage * cellVoltage(used, cell.lithium), internalResistance: cell.resistance * (1 + 2 * used * used), stateOfCharge: 1 }]));
}

/** Mean current a battery delivers over a run (A). */
export function meanCurrent(result: SimulationResult, componentId: string): number {
  const entry = (result.pinCurrents ?? []).find((candidate) => candidate.pin.componentId === componentId);
  if (!entry || entry.values.length === 0) return 0;
  const times = result.sweep?.values ?? [];
  if (entry.values.length === 1 || times.length !== entry.values.length) return Math.abs(entry.values[entry.values.length - 1] ?? 0);
  let charge = 0;
  for (let index = 1; index < times.length; index += 1) charge += ((Math.abs(entry.values[index] ?? 0) + Math.abs(entry.values[index - 1] ?? 0)) / 2) * ((times[index] ?? 0) - (times[index - 1] ?? 0));
  return charge / Math.max(1e-12, (times[times.length - 1] ?? 0) - (times[0] ?? 0));
}

/** Used shares the circuit is computed at. */
export const DISCHARGE_STEPS: readonly number[] = [0.02, 0.2, 0.4, 0.6, 0.8, 0.95];
/** A battery empties by itself: longer than this (hours) nothing runs on it. */
const SHELF_HOURS = 5 * 365 * 24;

export interface BatteryLife {
  /** The battery that is empty first. */
  reference: string;
  hours: number;
  /** The circuit draws so little that the battery ages before it is empty. */
  shelf: boolean;
  capacity: number;
  /** Current with a fresh battery (A). */
  current: number;
  course: { hours: number; voltage: number }[];
  /** The parts that use the most (W), fresh battery. */
  consumers: { reference: string; power: number }[];
}

export function lifeOf(cells: readonly Cell[], runs: readonly { used: number; run: HeadlessRun }[]): BatteryLife | null {
  const first = runs[0];
  if (cells.length === 0 || !first) return null;
  const lives = cells.map((cell) => {
    const course: { hours: number; voltage: number }[] = [];
    let hours = 0;
    let previous = 0;
    runs.forEach(({ used, run }, index) => {
      const current = meanCurrent(run.result, cell.component.id);
      const until = index === runs.length - 1 ? 1 : (used + (runs[index + 1]?.used ?? 1)) / 2;
      course.push({ hours, voltage: cell.voltage * cellVoltage(previous, cell.lithium) });
      hours += current < 1e-9 ? SHELF_HOURS : (cell.capacity * (until - previous)) / current;
      previous = until;
    });
    course.push({ hours, voltage: cell.voltage * cellVoltage(1, cell.lithium) });
    return { cell, hours, course };
  });
  const shortest = lives.reduce((least, life) => (life.hours < least.hours ? life : least));
  const own = new Set(cells.map((cell) => cell.component.id));
  const name = (id: string): string => first.run.project.components.find((component) => component.id === id)?.reference ?? '?';
  const consumers = Object.entries(first.run.strain as Readonly<Record<string, Strain>>)
    .filter(([id, { power }]) => !own.has(id) && power > 1e-6)
    .sort((a, b) => b[1].power - a[1].power)
    .slice(0, 4)
    .map(([id, { power }]) => ({ reference: name(id), power }));
  const shelf = shortest.hours > SHELF_HOURS;
  return {
    reference: shortest.cell.component.reference,
    hours: Math.min(shortest.hours, SHELF_HOURS),
    shelf,
    capacity: shortest.cell.capacity,
    current: meanCurrent(first.run.result, shortest.cell.component.id),
    course: shelf ? [] : shortest.course,
    consumers,
  };
}

/** Packs of the same voltage a circuit could run on instead, with their capacity (Ah). */
export function alternatives(voltage: number): { name: readonly [string, string]; capacity: number }[] {
  if (Math.abs(voltage - 9) < 0.6) return [{ name: ['6 kalem pil (AA)', '6 AA cells'], capacity: 2.5 }, { name: ['9 V lityum pil', '9 V lithium battery'], capacity: 1.2 }, { name: ['Şarjlı 9 V (NiMH)', 'Rechargeable 9 V (NiMH)'], capacity: 0.2 }];
  if (Math.abs(voltage - 1.5) < 0.2) return [{ name: ['İnce kalem pil (AAA)', 'AAA cell'], capacity: 1.2 }, { name: ['Büyük pil (D)', 'D cell'], capacity: 12 }];
  if (Math.abs(voltage - 3) < 0.3) return [{ name: ['2 kalem pil (AA)', '2 AA cells'], capacity: 2.5 }, { name: ['CR2450 düğme pil', 'CR2450 coin cell'], capacity: 0.6 }];
  return [];
}
