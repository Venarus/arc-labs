/**
 * What a simulation result depends on, as comparable text: the components with their
 * parameters and the nets. Positions, colours, wire routes and the documents of the other
 * editors are not part of it — moving a part does not make a result outdated, changing a value
 * or a connection does.
 *
 * Used on both sides of the module boundary (host controller and simulation adapter), so this
 * file must not import the simulation engine.
 */
import type { ComponentInstance, Net, Project } from '@notreda/shared';

interface CircuitLike {
  components: readonly ComponentInstance[];
  nets: readonly Net[];
}

const sortedEntries = (record: Record<string, unknown>): [string, unknown][] => Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** Components and nets without parameter values: changes here need a new netlist. */
export function topologySignature(circuit: CircuitLike): string {
  const components = circuit.components.map((component) => `${component.id}=${component.definitionId}`).sort();
  const nets = circuit.nets.map((net) => `${net.id}:${net.class}:${net.pins.map((pin) => `${pin.componentId}.${pin.pinId}`).sort().join(',')}`).sort();
  return `${components.join(';')}|${nets.join(';')}`;
}

/** Parameter values of every component. */
export function parameterSignature(circuit: CircuitLike): string {
  return circuit.components
    .map((component) => `${component.id}{${sortedEntries(component.parameters).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(',')}}`)
    .sort()
    .join(';');
}

export function circuitSignature(circuit: CircuitLike): string {
  return `${topologySignature(circuit)}#${parameterSignature(circuit)}`;
}

/**
 * Remembers the signature of the last document it saw, so that the frequent case — a change
 * that did not touch components or nets — costs two identity comparisons.
 */
export function createSignatureTracker(): (project: Project | null) => string {
  let components: readonly ComponentInstance[] | null = null;
  let nets: readonly Net[] | null = null;
  let signature = '';
  return (project) => {
    if (!project) {
      components = null;
      nets = null;
      signature = '';
      return signature;
    }
    if (project.components !== components || project.nets !== nets) {
      components = project.components;
      nets = project.nets;
      signature = circuitSignature(project);
    }
    return signature;
  };
}
