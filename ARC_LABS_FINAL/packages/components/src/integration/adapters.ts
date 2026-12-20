/**
 * Integration adapters - the only place where this module commits to shapes owned by other modules.
 *
 * PC 1 publishes the authoritative shared interfaces later. Until then the entities below follow the
 * assumptions documented in SHARED_CONTRACT.md; when the real contract arrives only this file (and
 * src/shared/types.ts) has to change. Nothing here has been verified against the other modules.
 */
import { internalNetGroups, resolveInstanceConnectionPoints } from '../components/index.js';
import type {
  ComponentDefinition, ComponentInstance, Net, ParameterValue, PinReference, Transform3D,
} from '../shared/types.js';
import { SCHEMA_VERSION } from '../shared/types.js';
import { ComponentLibraryError } from '../validation/index.js';

/** Shape handed to @notreda/core (assumed): identity, pins and parameters without 3D details. */
export interface SharedComponentDefinition {
  schemaVersion: string;
  id: string;
  name: { tr: string; en?: string };
  category: string;
  referenceDesignatorPrefix: string;
  pins: { id: string; number: string; name: string; type: string }[];
  parameters: { id: string; unit: string | null; default: ParameterValue; min: number | null; max: number | null }[];
  modelPath: string;
  simulationModelRef: string | null;
  schematicSymbolRef: string | null;
  pcbFootprintRef: string | null;
}

export function toSharedComponentDefinition(definition: ComponentDefinition): SharedComponentDefinition {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: definition.id,
    name: definition.names,
    category: definition.category,
    referenceDesignatorPrefix: definition.referenceDesignatorPrefix,
    pins: definition.pins.map((pin) => ({ id: pin.id, number: pin.number, name: pin.name, type: pin.electricalType })),
    parameters: definition.electrical.parameters
      .filter((parameter) => parameter.kind === 'configurable')
      .map((parameter) => ({
        id: parameter.id, unit: parameter.unit, default: parameter.default, min: parameter.min, max: parameter.max,
      })),
    modelPath: definition.assets.model,
    simulationModelRef: definition.electrical.simulation.modelRef,
    schematicSymbolRef: definition.schematic.symbolRef,
    pcbFootprintRef: definition.pcb.footprintRef,
  };
}

/** Create a ComponentInstance with default parameter values. */
export function createComponentInstance(
  definition: ComponentDefinition,
  instanceId: string,
  transform: Transform3D,
  overrides: Record<string, ParameterValue> = {},
): ComponentInstance {
  const parameters: Record<string, ParameterValue> = {};
  for (const parameter of definition.electrical.parameters) {
    if (parameter.kind === 'configurable') {
      parameters[parameter.id] = parameter.default;
    }
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in parameters)) {
      throw new ComponentLibraryError('INVALID_DEFINITION', { id: definition.id, detail: `bilinmeyen parametre: ${key}` });
    }
    parameters[key] = value;
  }
  return { id: instanceId, definitionId: definition.id, transform, parameters };
}

export function pinReference(componentInstanceId: string, pinId: string, connectionPointId?: string): PinReference {
  return connectionPointId ? { componentInstanceId, pinId, connectionPointId } : { componentInstanceId, pinId };
}

const key = (reference: PinReference): string => `${reference.componentInstanceId}\u0000${reference.pinId}`;

/**
 * Merge explicit connections into nets.
 *
 * `connections` are pairs of PinReferences (a wire, or a lead inserted into a breadboard tie point);
 * `instances` supplies each instance's definition so that pins which are shorted inside a component
 * (`internalConnections`, e.g. the two halves of a tactile switch) end up in the same net.
 * Connectivity is derived from identifiers only - never from coordinates.
 */
export function buildNets(
  connections: [PinReference, PinReference][],
  instances: { instance: ComponentInstance; definition: ComponentDefinition }[] = [],
): Net[] {
  const parent = new Map<string, string>();
  const first = new Map<string, PinReference>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) {
      root = parent.get(root) as string;
    }
    parent.set(id, root);
    return root;
  };
  const add = (reference: PinReference): string => {
    const id = key(reference);
    if (!parent.has(id)) {
      parent.set(id, id);
      first.set(id, { componentInstanceId: reference.componentInstanceId, pinId: reference.pinId });
    }
    return id;
  };
  const union = (a: PinReference, b: PinReference): void => {
    parent.set(find(add(a)), find(add(b)));
  };
  for (const [a, b] of connections) {
    union(a, b);
  }
  for (const { instance, definition } of instances) {
    for (const group of internalNetGroups(definition)) {
      const [head, ...rest] = group;
      if (head === undefined || rest.length === 0) {
        continue;
      }
      for (const member of rest) {
        union(pinReference(instance.id, head), pinReference(instance.id, member));
      }
    }
  }
  const groups = new Map<string, PinReference[]>();
  for (const id of parent.keys()) {
    const root = find(id);
    groups.set(root, [...(groups.get(root) ?? []), first.get(id) as PinReference]);
  }
  return [...groups.values()]
    .filter((pins) => pins.length > 1)
    .map((pins, index) => ({
      id: `net-${index + 1}`,
      pins: pins.sort((a, b) => key(a).localeCompare(key(b))),
    }));
}

/**
 * Suggest which breadboard tie point each connection point of `instance` is inserted into, based on
 * the current transforms. Returns explicit reference pairs for the caller to store; the caller - not
 * this function - decides whether to accept them.
 */
export function suggestBreadboardConnections(
  instance: { instance: ComponentInstance; definition: ComponentDefinition },
  breadboard: { instance: ComponentInstance; definition: ComponentDefinition },
  toleranceMm = 0.35,
): { component: PinReference; breadboard: PinReference; distanceMm: number }[] {
  const tiePoints = resolveInstanceConnectionPoints(breadboard.definition, breadboard.instance);
  const cellSize = 2.54;
  const buckets = new Map<string, typeof tiePoints>();
  const bucketKey = (x: number, z: number): string => `${Math.round(x / cellSize)}:${Math.round(z / cellSize)}`;
  for (const tiePoint of tiePoints) {
    const id = bucketKey(tiePoint.position[0], tiePoint.position[2]);
    buckets.set(id, [...(buckets.get(id) ?? []), tiePoint]);
  }
  const suggestions: { component: PinReference; breadboard: PinReference; distanceMm: number }[] = [];
  for (const point of resolveInstanceConnectionPoints(instance.definition, instance.instance)) {
    if (point.direction[1] > -0.7) {
      continue; // only contacts that point down into the board
    }
    const cx = Math.round(point.position[0] / cellSize);
    const cz = Math.round(point.position[2] / cellSize);
    let best: { tiePoint: (typeof tiePoints)[number]; gap: number } | null = null;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (const tiePoint of buckets.get(`${cx + dx}:${cz + dz}`) ?? []) {
          const gap = Math.hypot(
            tiePoint.position[0] - point.position[0], tiePoint.position[1] - point.position[1],
            tiePoint.position[2] - point.position[2]);
          if (gap <= toleranceMm && (!best || gap < best.gap)) {
            best = { tiePoint, gap };
          }
        }
      }
    }
    if (best) {
      suggestions.push({
        component: pinReference(instance.instance.id, point.pinId, point.connectionPointId),
        breadboard: pinReference(breadboard.instance.id, best.tiePoint.pinId, best.tiePoint.connectionPointId),
        distanceMm: best.gap,
      });
    }
  }
  return suggestions;
}
