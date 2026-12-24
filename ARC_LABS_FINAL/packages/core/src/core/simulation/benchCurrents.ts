/** The currents of the wires on the bench: jumper wires between parts, breadboard strips and board headers. */
import type { ComponentDefinition, Project, SimulationResult } from '@notreda/shared';
import { edgeCurrents, type CurrentEdge } from './wireCurrents';

const key = (componentId: string, pinId: string): string => `${componentId}\u0000${pinId}`;

/** Last value of a series: the state that is on display. */
const last = (values: readonly number[]): number => values[values.length - 1] ?? 0;

/**
 * Current of every wire of the project, positive from `wire.from` to `wire.to` (A).
 * Pins joined inside a part (the holes of a breadboard strip, the GND pins of a board) are one place.
 */
export function benchCurrents(project: Project, result: SimulationResult, resolve: (definitionId: string) => ComponentDefinition | undefined): Map<string, number> {
  const place = new Map<string, string>();
  for (const component of project.components) {
    const definition = resolve(component.definitionId);
    for (const group of definition?.internalConnections ?? []) {
      const first = group[0];
      if (first === undefined) continue;
      for (const pin of group) place.set(key(component.id, pin), key(component.id, first));
    }
  }
  const at = (componentId: string, pinId: string): string => {
    const pin = key(componentId, pinId);
    return place.get(pin) ?? pin;
  };
  const injected = new Map<string, number>();
  for (const { pin, values } of result.pinCurrents) {
    const where = at(pin.componentId, pin.pinId);
    injected.set(where, (injected.get(where) ?? 0) - last(values));
  }
  const edges: CurrentEdge[] = project.wires.map((wire) => ({ id: wire.id, from: at(wire.from.componentId, wire.from.pinId), to: at(wire.to.componentId, wire.to.pinId) }));
  return edgeCurrents(edges, injected);
}
