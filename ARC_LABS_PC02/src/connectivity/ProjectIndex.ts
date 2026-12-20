import type { ComponentInstance, Net, PinReference, Project, Wire } from '../shared/contract';
import { pinKey } from '../shared/ids';

export type WireEndName = 'start' | 'end';

/** Everything that is attached to one pin, derived purely from identifiers in the project. */
export interface PinUsage {
  /** Pins of other instances that are seated in this pin (this pin acts as a socket). */
  readonly seatedBy: PinReference[];
  /** Socket this pin is seated in (this pin acts as a plug), or null. */
  seatedIn: PinReference | null;
  /** Wire ends attached to this pin. */
  readonly wireEnds: Array<{ wireId: string; end: WireEndName }>;
}

const EMPTY_USAGE: PinUsage = Object.freeze({
  seatedBy: Object.freeze([]) as unknown as PinReference[],
  seatedIn: null,
  wireEnds: Object.freeze([]) as unknown as Array<{ wireId: string; end: WireEndName }>,
});

/** Number of connections that occupy a pin, optionally ignoring one wire or one plug component. */
export function usageCount(
  usage: PinUsage,
  ignore: { wireId?: string; componentIds?: ReadonlySet<string> } = {},
): number {
  let count = usage.seatedIn ? 1 : 0;
  for (const plug of usage.seatedBy) {
    if (!ignore.componentIds?.has(plug.componentId)) {
      count += 1;
    }
  }
  for (const wireEnd of usage.wireEnds) {
    if (wireEnd.wireId !== ignore.wireId) {
      count += 1;
    }
  }
  return count;
}

/**
 * Read-only lookup tables for one immutable project snapshot.
 *
 * The index is rebuilt whenever the host supplies a new snapshot. It never stores state of
 * its own, so it cannot diverge from the authoritative project document.
 */
export class ProjectIndex {
  readonly project: Project;
  readonly components = new Map<string, ComponentInstance>();
  readonly wires = new Map<string, Wire>();
  readonly nets = new Map<string, Net>();
  /** pinKey -> net containing the pin. */
  readonly netByPin = new Map<string, Net>();
  /** componentId -> wires with at least one end on that component. */
  readonly wiresByComponent = new Map<string, Wire[]>();
  /** hostId -> IDs of components that have a pin seated in the host. */
  readonly dependents = new Map<string, Set<string>>();
  /** componentId -> IDs of hosts in which the component has a seated pin. */
  readonly hosts = new Map<string, Set<string>>();
  private readonly usage = new Map<string, PinUsage>();

  constructor(project: Project) {
    this.project = project;
    for (const component of project.components) {
      this.components.set(component.id, component);
    }
    for (const component of project.components) {
      for (const contact of component.contacts ?? []) {
        const plugUsage = this.mutableUsage(component.id, contact.pinId);
        plugUsage.seatedIn = contact.target;
        this.mutableUsage(contact.target.componentId, contact.target.pinId).seatedBy.push({
          componentId: component.id,
          pinId: contact.pinId,
        });
        addToSetMap(this.dependents, contact.target.componentId, component.id);
        addToSetMap(this.hosts, component.id, contact.target.componentId);
      }
    }
    for (const wire of project.wires) {
      this.wires.set(wire.id, wire);
      this.indexWireEnd(wire, 'start');
      this.indexWireEnd(wire, 'end');
    }
    for (const net of project.nets) {
      this.nets.set(net.id, net);
      for (const pin of net.pins) {
        this.netByPin.set(pinKey(pin.componentId, pin.pinId), net);
      }
    }
  }

  private indexWireEnd(wire: Wire, end: WireEndName): void {
    const pin = wire[end].pin;
    if (!pin) {
      return;
    }
    this.mutableUsage(pin.componentId, pin.pinId).wireEnds.push({ wireId: wire.id, end });
    const list = this.wiresByComponent.get(pin.componentId);
    if (!list) {
      this.wiresByComponent.set(pin.componentId, [wire]);
    } else if (list[list.length - 1] !== wire) {
      list.push(wire);
    }
  }

  private mutableUsage(componentId: string, pinId: string): PinUsage {
    const key = pinKey(componentId, pinId);
    let entry = this.usage.get(key);
    if (!entry) {
      entry = { seatedBy: [], seatedIn: null, wireEnds: [] };
      this.usage.set(key, entry);
    }
    return entry;
  }

  /** Usage of a pin. Returns a shared empty record for unused pins. */
  pinUsage(pin: PinReference): PinUsage {
    return this.usage.get(pinKey(pin.componentId, pin.pinId)) ?? EMPTY_USAGE;
  }

  netOfPin(pin: PinReference): Net | undefined {
    return this.netByPin.get(pinKey(pin.componentId, pin.pinId));
  }

  wiresOfComponent(componentId: string): readonly Wire[] {
    return this.wiresByComponent.get(componentId) ?? [];
  }

  /**
   * Components that move rigidly together when `rootIds` are moved:
   * the roots, everything plugged into them (transitively) and other hosts that are
   * bridged by one of those plugged components. Hosts of the roots themselves are not
   * included: dragging a seated component pulls it out of its host.
   */
  collectRigidGroup(rootIds: Iterable<string>): Set<string> {
    const group = new Set<string>();
    const queue: string[] = [];
    for (const id of rootIds) {
      if (this.components.has(id) && !group.has(id)) {
        group.add(id);
        queue.push(id);
      }
    }
    while (queue.length > 0) {
      const current = queue.pop() as string;
      for (const dependentId of this.dependents.get(current) ?? []) {
        if (!group.has(dependentId)) {
          group.add(dependentId);
          queue.push(dependentId);
        }
        for (const otherHostId of this.hosts.get(dependentId) ?? []) {
          if (!group.has(otherHostId)) {
            group.add(otherHostId);
            queue.push(otherHostId);
          }
        }
      }
    }
    return group;
  }
}

function addToSetMap(map: Map<string, Set<string>>, key: string, value: string): void {
  const existing = map.get(key);
  if (existing) {
    existing.add(value);
  } else {
    map.set(key, new Set([value]));
  }
}
