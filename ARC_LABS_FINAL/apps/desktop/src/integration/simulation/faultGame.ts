/** Fault finding: something in the circuit is broken, the learner finds it by measuring. */
import type { ComponentDefinition, Project } from '@notreda/shared';
import { NO_FAULTS, type CircuitFaults } from './faults';
import type { HeadlessRun } from './headless';

type Resolve = (definitionId: string) => ComponentDefinition | undefined;

export interface HiddenFault {
  kind: 'open' | 'shorted' | 'cut';
  /** Component or wire. */
  id: string;
}

export const faultsOf = (fault: HiddenFault): CircuitFaults => ({ ...NO_FAULTS, [fault.kind]: new Set([fault.id]) });

/** Parts that fail in ways that can be measured; sources and boards are not taken away from the learner. */
const FRAGILE: ReadonlySet<string> = new Set(['basic', 'resistors', 'capacitors', 'diodes', 'transistors']);

/** Everything that could be broken in this circuit. */
export function possibleFaults(project: Project, resolve: Resolve): HiddenFault[] {
  const list: HiddenFault[] = [];
  for (const component of project.components) {
    const definition = resolve(component.definitionId);
    if (!definition || !FRAGILE.has(definition.category) || !project.nets.some((net) => net.pins.some((pin) => pin.componentId === component.id))) continue;
    list.push({ kind: 'open', id: component.id });
    if (component.definitionId.includes('resistor') || definition.category === 'diodes' || definition.category === 'capacitors') list.push({ kind: 'shorted', id: component.id });
  }
  for (const wire of project.wires) if (wire.kind !== 'contact') list.push({ kind: 'cut', id: wire.id });
  return list;
}

/** A fault that changes nothing cannot be found: some voltage or lamp has to be clearly different. */
export function isNoticeable(sound: HeadlessRun, broken: HeadlessRun): boolean {
  if (broken.result.status !== 'completed') return false;
  const last = (values: readonly (number | null)[] | undefined): number => values?.[values.length - 1] ?? 0;
  const voltages = new Map((sound.result.netVoltages ?? []).map((entry) => [entry.netId, last(entry.values)]));
  const highest = Math.max(0.5, ...[...voltages.values()].map(Math.abs));
  if ((broken.result.netVoltages ?? []).some((entry) => voltages.has(entry.netId) && Math.abs(last(entry.values) - (voltages.get(entry.netId) ?? 0)) > highest * 0.1)) return true;
  const states = new Map((sound.result.componentStates ?? []).map((entry) => [entry.componentId, entry.quantities]));
  return (broken.result.componentStates ?? []).some(({ componentId, quantities }) => {
    const before = states.get(componentId);
    return (['brightness', 'motorSpeed'] as const).some((key) => typeof quantities[key] === 'number' && typeof before?.[key] === 'number' && Math.abs((quantities[key] as number) - (before[key] as number)) > Math.max(0.05, Math.abs(before[key] as number) * 0.2));
  });
}

/** Whether the part or wire the learner points at is the broken one. */
export const isFound = (fault: HiddenFault, selection: { kind: string; id: string } | null): boolean => selection !== null && selection.id === fault.id && (selection.kind === 'wire') === (fault.kind === 'cut');
