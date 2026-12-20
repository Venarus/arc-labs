import type { DefinitionLookup } from '../components/resolvedDefinition';
import type { ComponentInstance, Net, PinReference, Project, Wire } from '../shared/contract';
import { createId, pinKey } from '../shared/ids';
import type { IdFactory } from '../shared/ids';
import { UnionFind } from './unionFind';

/**
 * Derivation of nets from explicit connection records.
 *
 * The electrical graph has exactly four sources of edges, all of them identifier based:
 *   1. wires whose two ends are attached to pins,
 *   2. pin contacts (a pin of one instance seated in a pin of another instance),
 *   3. connection groups / enabled configurable links declared in component definitions,
 *   4. optional external links supplied by another editor (e.g. the schematic).
 *
 * Geometry is never consulted: two wires that cross in 3D stay electrically separate.
 */

export type PinLink = readonly [PinReference, PinReference];

export interface NetBuildOptions {
  /** Nets of the previous snapshot. Used to keep net IDs and names stable. */
  previousNets?: readonly Net[];
  idFactory?: IdFactory;
  /** Additional pin-to-pin links owned by other modules. */
  externalLinks?: readonly PinLink[];
}

export interface NetBuildResult {
  nets: Net[];
  /** pinKey -> net ID for every pin that belongs to a net. */
  netIdByPin: Map<string, string>;
}

const GROUP_NODE_PREFIX = '\u0001group\u0001';
const AUTO_NAME_PATTERN = /^NET(\d+)$/;

function comparePins(a: PinReference, b: PinReference): number {
  if (a.componentId !== b.componentId) {
    return a.componentId < b.componentId ? -1 : 1;
  }
  if (a.pinId !== b.pinId) {
    return a.pinId < b.pinId ? -1 : 1;
  }
  return 0;
}

/** Computes the partition of all explicitly referenced pins into electrically common sets. */
export function computePinPartition(
  project: Pick<Project, 'components' | 'wires'>,
  lookup: DefinitionLookup,
  externalLinks: readonly PinLink[] = [],
): PinReference[][] {
  const unionFind = new UnionFind();
  const explicitPins = new Map<string, PinReference>();
  const componentsById = new Map<string, ComponentInstance>();
  for (const component of project.components) {
    componentsById.set(component.id, component);
  }

  const groupNode = (componentId: string, groupId: string): string =>
    `${GROUP_NODE_PREFIX}${componentId}\u0001${groupId}`;

  const nodeOf = (pin: PinReference): string | null => {
    const component = componentsById.get(pin.componentId);
    if (!component) {
      return null;
    }
    const key = pinKey(pin.componentId, pin.pinId);
    if (!explicitPins.has(key)) {
      explicitPins.set(key, { componentId: pin.componentId, pinId: pin.pinId });
      unionFind.add(key);
      const groupId = lookup(component.definitionId)?.pinById.get(pin.pinId)?.groupId;
      if (groupId) {
        unionFind.union(key, groupNode(component.id, groupId));
      }
    }
    return key;
  };

  const link = (a: PinReference, b: PinReference): void => {
    const nodeA = nodeOf(a);
    const nodeB = nodeOf(b);
    if (nodeA !== null && nodeB !== null) {
      unionFind.union(nodeA, nodeB);
    }
  };

  // Configurable links bridge whole connection groups of one instance.
  for (const component of project.components) {
    const links = lookup(component.definitionId)?.definition.configurableLinks;
    if (!links) {
      continue;
    }
    for (const configurable of links) {
      const enabled = component.links?.[configurable.id] ?? configurable.defaultEnabled;
      if (!enabled) {
        continue;
      }
      const [first, ...rest] = configurable.groupIds;
      if (first === undefined) {
        continue;
      }
      for (const other of rest) {
        unionFind.union(groupNode(component.id, first), groupNode(component.id, other));
      }
    }
  }

  for (const component of project.components) {
    for (const contact of component.contacts ?? []) {
      link({ componentId: component.id, pinId: contact.pinId }, contact.target);
    }
  }
  for (const wire of project.wires) {
    if (wire.start.pin && wire.end.pin) {
      link(wire.start.pin, wire.end.pin);
    } else if (wire.start.pin) {
      nodeOf(wire.start.pin);
    } else if (wire.end.pin) {
      nodeOf(wire.end.pin);
    }
  }
  for (const [a, b] of externalLinks) {
    link(a, b);
  }

  const partition = new Map<string, PinReference[]>();
  for (const [key, pin] of explicitPins) {
    const root = unionFind.find(key);
    const members = partition.get(root);
    if (members) {
      members.push(pin);
    } else {
      partition.set(root, [pin]);
    }
  }

  const groups: PinReference[][] = [];
  for (const members of partition.values()) {
    if (members.length >= 2) {
      members.sort(comparePins);
      groups.push(members);
    }
  }
  groups.sort((a, b) => comparePins(a[0] as PinReference, b[0] as PinReference));
  return groups;
}

function pinsEqual(a: readonly PinReference[], b: readonly PinReference[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index] as PinReference;
    const right = b[index] as PinReference;
    if (left.componentId !== right.componentId || left.pinId !== right.pinId) {
      return false;
    }
  }
  return true;
}

/**
 * Builds the net list for a project and keeps identifiers stable:
 * a new net inherits the ID and name of the previous net with which it shares the most pins.
 * When a net splits, the largest part keeps the identity; when nets merge, the identity of the
 * net contributing the most pins survives.
 */
export function buildNets(
  project: Pick<Project, 'components' | 'wires'>,
  lookup: DefinitionLookup,
  options: NetBuildOptions = {},
): NetBuildResult {
  const idFactory = options.idFactory ?? createId;
  const previousNets = options.previousNets ?? [];
  const groups = computePinPartition(project, lookup, options.externalLinks);

  const previousIndexById = new Map<string, number>();
  const previousNetByPin = new Map<string, string>();
  previousNets.forEach((net, index) => {
    previousIndexById.set(net.id, index);
    for (const pin of net.pins) {
      previousNetByPin.set(pinKey(pin.componentId, pin.pinId), net.id);
    }
  });

  interface Candidate {
    groupIndex: number;
    previousId: string;
    overlap: number;
  }
  const candidates: Candidate[] = [];
  groups.forEach((members, groupIndex) => {
    const overlapByNet = new Map<string, number>();
    for (const pin of members) {
      const previousId = previousNetByPin.get(pinKey(pin.componentId, pin.pinId));
      if (previousId !== undefined) {
        overlapByNet.set(previousId, (overlapByNet.get(previousId) ?? 0) + 1);
      }
    }
    for (const [previousId, overlap] of overlapByNet) {
      candidates.push({ groupIndex, previousId, overlap });
    }
  });
  candidates.sort((a, b) => {
    if (a.overlap !== b.overlap) {
      return b.overlap - a.overlap;
    }
    const orderA = previousIndexById.get(a.previousId) as number;
    const orderB = previousIndexById.get(b.previousId) as number;
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    return a.groupIndex - b.groupIndex;
  });

  const assignedPrevious = new Map<number, string>();
  const takenPrevious = new Set<string>();
  for (const candidate of candidates) {
    if (assignedPrevious.has(candidate.groupIndex) || takenPrevious.has(candidate.previousId)) {
      continue;
    }
    assignedPrevious.set(candidate.groupIndex, candidate.previousId);
    takenPrevious.add(candidate.previousId);
  }

  const usedNames = new Set<string>();
  const usedNumbers = new Set<number>();
  for (const previousId of takenPrevious) {
    const net = previousNets[previousIndexById.get(previousId) as number] as Net;
    usedNames.add(net.name);
    const match = AUTO_NAME_PATTERN.exec(net.name);
    if (match) {
      usedNumbers.add(Number(match[1]));
    }
  }
  let nextNumber = 1;
  const nextAutoName = (): string => {
    while (usedNumbers.has(nextNumber) || usedNames.has(`NET${nextNumber}`)) {
      nextNumber += 1;
    }
    const name = `NET${nextNumber}`;
    usedNumbers.add(nextNumber);
    usedNames.add(name);
    return name;
  };

  const nets: Net[] = [];
  const netIdByPin = new Map<string, string>();
  groups.forEach((members, groupIndex) => {
    const previousId = assignedPrevious.get(groupIndex);
    let net: Net;
    if (previousId !== undefined) {
      const previous = previousNets[previousIndexById.get(previousId) as number] as Net;
      net = pinsEqual(previous.pins, members) ? previous : { id: previous.id, name: previous.name, pins: members };
    } else {
      net = { id: idFactory('net'), name: nextAutoName(), pins: members };
    }
    nets.push(net);
    for (const pin of members) {
      netIdByPin.set(pinKey(pin.componentId, pin.pinId), net.id);
    }
  });

  return { nets, netIdByPin };
}

/** Net a wire belongs to according to a freshly built pin-to-net map. */
export function netIdOfWire(wire: Wire, netIdByPin: ReadonlyMap<string, string>): string | null {
  for (const end of [wire.start, wire.end]) {
    if (end.pin) {
      const netId = netIdByPin.get(pinKey(end.pin.componentId, end.pin.pinId));
      if (netId !== undefined) {
        return netId;
      }
    }
  }
  return null;
}

/**
 * Returns true when two pins are electrically common according to the explicit connection
 * records of the project. Pins that are not referenced by any record are still evaluated
 * through the internal connection groups of their component (e.g. two unused holes of the
 * same breadboard strip are common).
 */
export function arePinsConnected(
  project: Pick<Project, 'components' | 'wires'>,
  lookup: DefinitionLookup,
  a: PinReference,
  b: PinReference,
): boolean {
  const keyA = pinKey(a.componentId, a.pinId);
  const keyB = pinKey(b.componentId, b.pinId);
  if (keyA === keyB) {
    return true;
  }
  // A wire with a single attached end makes its pin an explicit member of the partition
  // without adding any electrical edge, so it can be used as a probe.
  const probe = (id: string, pin: PinReference): Wire => ({
    id,
    start: { pin },
    end: { pin: null },
    netId: null,
    color: '#000000',
    route: { points: [], curvature: 0 },
  });
  const groups = computePinPartition(
    {
      components: project.components,
      wires: [...project.wires, probe('\u0002probe-a', a), probe('\u0002probe-b', b)],
    },
    lookup,
  );
  for (const members of groups) {
    let hasA = false;
    let hasB = false;
    for (const pin of members) {
      const key = pinKey(pin.componentId, pin.pinId);
      hasA ||= key === keyA;
      hasB ||= key === keyB;
    }
    if (hasA && hasB) {
      return true;
    }
  }
  return false;
}
