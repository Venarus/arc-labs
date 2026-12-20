/**
 * The single authoritative electrical connectivity model.
 *
 * - A `Net` is the set of pins that share one electrical node.
 * - A `Wire` is one connection between exactly two pins of the same net
 *   (physical jumper, direct contact, or logical connection).
 * - Nets always equal the connected components of the wire graph, extended
 *   by the internal connections declared by component definitions
 *   (e.g. breadboard strips).
 *
 * All functions are pure: they return a new project document and never
 * mutate their input. Visual coordinates are never consulted.
 */
import type {
  ComponentInstance,
  Id,
  Net,
  NetClass,
  PinReference,
  Project,
  Vec3,
  Wire,
  WireKind,
} from '../../shared/contract/types';
import { AppError } from '../../shared/result';
import { createId } from '../ids';
import { internalGroupOf, type DefinitionResolver } from './definitions';

export const pinKey = (pin: PinReference): string => `${pin.componentId}#${pin.pinId}`;

export const samePin = (a: PinReference, b: PinReference): boolean =>
  a.componentId === b.componentId && a.pinId === b.pinId;

export interface ConnectivityIndex {
  componentById: ReadonlyMap<Id, ComponentInstance>;
  netById: ReadonlyMap<Id, Net>;
  netByPin: ReadonlyMap<string, Net>;
  wiresByPin: ReadonlyMap<string, readonly Wire[]>;
  wiresByNet: ReadonlyMap<Id, readonly Wire[]>;
}

const indexCache = new WeakMap<Project, ConnectivityIndex>();

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const bucket = map.get(key);
  if (bucket) bucket.push(value);
  else map.set(key, [value]);
}

/** Builds (and caches per immutable document) lookup tables for connectivity queries. */
export function buildConnectivityIndex(project: Project): ConnectivityIndex {
  const cached = indexCache.get(project);
  if (cached) return cached;
  const componentById = new Map<Id, ComponentInstance>();
  for (const component of project.components) componentById.set(component.id, component);
  const netById = new Map<Id, Net>();
  const netByPin = new Map<string, Net>();
  for (const net of project.nets) {
    netById.set(net.id, net);
    for (const pin of net.pins) {
      const key = pinKey(pin);
      if (!netByPin.has(key)) netByPin.set(key, net);
    }
  }
  const wiresByPin = new Map<string, Wire[]>();
  const wiresByNet = new Map<Id, Wire[]>();
  for (const wire of project.wires) {
    pushTo(wiresByPin, pinKey(wire.from), wire);
    pushTo(wiresByPin, pinKey(wire.to), wire);
    pushTo(wiresByNet, wire.netId, wire);
  }
  const index: ConnectivityIndex = { componentById, netById, netByPin, wiresByPin, wiresByNet };
  indexCache.set(project, index);
  return index;
}

/**
 * Returns the net a pin belongs to. With a resolver, pins that are internally
 * bridged to a net member (same breadboard strip) are found as well.
 */
export function findNetForPin(project: Project, pin: PinReference, resolver?: DefinitionResolver): Net | undefined {
  const index = buildConnectivityIndex(project);
  const direct = index.netByPin.get(pinKey(pin));
  if (direct || !resolver) return direct;
  const component = index.componentById.get(pin.componentId);
  if (!component) return undefined;
  const group = internalGroupOf(resolver(component.definitionId), pin.pinId);
  if (!group) return undefined;
  for (const sibling of group) {
    const net = index.netByPin.get(pinKey({ componentId: pin.componentId, pinId: sibling }));
    if (net) return net;
  }
  return undefined;
}

/** Smallest unused automatic net name ("NET1", "NET2", ...). */
export function nextNetName(nets: readonly Net[]): string {
  let highest = 0;
  for (const net of nets) {
    const match = /^NET(\d+)$/.exec(net.name);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `NET${highest + 1}`;
}

/** Next free reference designator for a prefix ("R" -> "R3"). */
export function nextReference(components: readonly ComponentInstance[], prefix: string): string {
  let highest = 0;
  for (const component of components) {
    if (!component.reference.startsWith(prefix)) continue;
    const suffix = component.reference.slice(prefix.length);
    if (/^\d+$/.test(suffix)) highest = Math.max(highest, Number(suffix));
  }
  return `${prefix}${highest + 1}`;
}

function requireComponent(project: Project, pin: PinReference, resolver?: DefinitionResolver): void {
  const component = buildConnectivityIndex(project).componentById.get(pin.componentId);
  if (!component) throw new AppError('COMMAND_INVALID', `Unknown component "${pin.componentId}"`);
  const definition = resolver?.(component.definitionId);
  if (definition && !definition.pins.some((candidate) => candidate.id === pin.pinId)) {
    throw new AppError('COMMAND_INVALID', `Component "${component.reference}" has no pin "${pin.pinId}"`);
  }
}

function mergePins(target: readonly PinReference[], additions: readonly PinReference[]): PinReference[] {
  const seen = new Set(target.map(pinKey));
  const merged = [...target];
  for (const pin of additions) {
    const key = pinKey(pin);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push({ componentId: pin.componentId, pinId: pin.pinId });
    }
  }
  return merged;
}

const CLASS_PRIORITY: Record<NetClass, number> = { ground: 2, power: 1, signal: 0 };

/** Decides which net keeps its identity when two nets are merged. */
function pickSurvivor(a: Net, b: Net): [keep: Net, drop: Net] {
  const priority = CLASS_PRIORITY[b.class] - CLASS_PRIORITY[a.class];
  if (priority > 0) return [b, a];
  if (priority === 0 && b.pins.length > a.pins.length) return [b, a];
  return [a, b];
}

/** Rewrites schematic and PCB items that reference a merged-away net. */
function retargetNetReferences(project: Project, fromNetId: Id, toNetId: Id): Pick<Project, 'schematic' | 'pcb'> {
  const swap = <T extends { netId: Id }>(items: T[]): T[] =>
    items.some((item) => item.netId === fromNetId)
      ? items.map((item) => (item.netId === fromNetId ? { ...item, netId: toNetId } : item))
      : items;
  let schematic = project.schematic;
  const sheets = schematic.sheets.map((sheet) => {
    const wires = swap(sheet.wires);
    const labels = swap(sheet.labels);
    return wires === sheet.wires && labels === sheet.labels ? sheet : { ...sheet, wires, labels };
  });
  if (sheets.some((sheet, index) => sheet !== schematic.sheets[index])) schematic = { ...schematic, sheets };
  let pcb = project.pcb;
  const traces = swap(pcb.traces);
  const vias = swap(pcb.vias);
  const zones = pcb.zones ? swap(pcb.zones) : undefined;
  if (traces !== pcb.traces || vias !== pcb.vias || zones !== pcb.zones) {
    pcb = { ...pcb, traces, vias, ...(zones ? { zones } : {}) };
  }
  return { schematic, pcb };
}

export interface ConnectOptions {
  kind?: WireKind;
  /** Explicit ids make the operation reproducible (tests, collaborative replay). */
  wireId?: Id;
  netId?: Id;
  /** Name for a newly created net. */
  netName?: string;
  color?: string;
  path?: Vec3[];
  resolver?: DefinitionResolver;
}

export interface ConnectResult {
  project: Project;
  netId: Id;
  wireId: Id;
}

/**
 * Connects two pins with a wire. Creates a net, extends an existing net or
 * merges two nets as required, so the net list always mirrors the wire graph.
 */
export function connectPins(project: Project, from: PinReference, to: PinReference, options: ConnectOptions = {}): ConnectResult {
  if (samePin(from, to)) throw new AppError('COMMAND_INVALID', 'A pin cannot be connected to itself');
  requireComponent(project, from, options.resolver);
  requireComponent(project, to, options.resolver);
  const wireId = options.wireId ?? createId('wire');
  if (project.wires.some((wire) => wire.id === wireId)) {
    throw new AppError('COMMAND_INVALID', `Wire id "${wireId}" is already in use`);
  }

  const netA = findNetForPin(project, from, options.resolver);
  const netB = findNetForPin(project, to, options.resolver);
  let nets = project.nets;
  let wires = project.wires;
  let documents: Pick<Project, 'schematic' | 'pcb'> = { schematic: project.schematic, pcb: project.pcb };
  let target: Net;

  if (netA && netB && netA.id !== netB.id) {
    const [keep, drop] = pickSurvivor(netA, netB);
    target = { ...keep, pins: mergePins(keep.pins, drop.pins) };
    nets = nets.filter((net) => net.id !== drop.id);
    wires = wires.map((wire) => (wire.netId === drop.id ? { ...wire, netId: keep.id } : wire));
    documents = retargetNetReferences(project, drop.id, keep.id);
  } else if (netA ?? netB) {
    target = (netA ?? netB) as Net;
  } else {
    const netId = options.netId ?? createId('net');
    if (nets.some((net) => net.id === netId)) throw new AppError('COMMAND_INVALID', `Net id "${netId}" is already in use`);
    target = { id: netId, name: options.netName?.trim() || nextNetName(nets), class: 'signal', pins: [] };
    nets = [...nets, target];
  }

  const updated: Net = { ...target, pins: mergePins(target.pins, [from, to]) };
  nets = nets.map((net) => (net.id === updated.id ? updated : net));

  const wire: Wire = {
    id: wireId,
    netId: updated.id,
    kind: options.kind ?? 'jumper',
    from: { componentId: from.componentId, pinId: from.pinId },
    to: { componentId: to.componentId, pinId: to.pinId },
    ...(options.color ? { color: options.color } : {}),
    ...(options.path && options.path.length > 0 ? { path: options.path } : {}),
  };
  return { project: { ...project, ...documents, nets, wires: [...wires, wire] }, netId: updated.id, wireId };
}

class UnionFind {
  private readonly parent = new Map<string, string>();

  add(key: string): void {
    if (!this.parent.has(key)) this.parent.set(key, key);
  }

  find(key: string): string {
    let root = key;
    for (;;) {
      const parent = this.parent.get(root);
      if (parent === undefined || parent === root) break;
      root = parent;
    }
    let current = key;
    while (current !== root) {
      const parent = this.parent.get(current) ?? root;
      this.parent.set(current, root);
      current = parent;
    }
    return root;
  }

  union(a: string, b: string): void {
    this.add(a);
    this.add(b);
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent.set(rootB, rootA);
  }
}

/**
 * Splits the pins of a net into electrically connected groups using the
 * net's wires and the internal connections of the involved components.
 */
export function partitionNet(project: Project, net: Net, resolver?: DefinitionResolver): PinReference[][] {
  const index = buildConnectivityIndex(project);
  const sets = new UnionFind();
  for (const pin of net.pins) sets.add(pinKey(pin));
  for (const wire of index.wiresByNet.get(net.id) ?? []) sets.union(pinKey(wire.from), pinKey(wire.to));

  if (resolver) {
    const pinsByComponent = new Map<Id, Id[]>();
    for (const pin of net.pins) pushTo(pinsByComponent, pin.componentId, pin.pinId);
    for (const [componentId, pinIds] of pinsByComponent) {
      if (pinIds.length < 2) continue;
      const component = index.componentById.get(componentId);
      const groups = component ? resolver(component.definitionId)?.internalConnections : undefined;
      if (!groups) continue;
      for (const group of groups) {
        const members = pinIds.filter((pinId) => group.includes(pinId));
        for (let position = 1; position < members.length; position += 1) {
          sets.union(`${componentId}#${members[0]}`, `${componentId}#${members[position]}`);
        }
      }
    }
  }

  const groups = new Map<string, PinReference[]>();
  for (const pin of net.pins) pushTo(groups, sets.find(pinKey(pin)), pin);
  return [...groups.values()];
}

/**
 * Re-derives a net after wires were removed: isolated pins leave the net,
 * disconnected groups become separate nets and empty nets are deleted. The
 * largest group keeps the identity (id, name, class) of the original net.
 */
function repartitionNet(project: Project, netId: Id, resolver?: DefinitionResolver): Project {
  const net = project.nets.find((candidate) => candidate.id === netId);
  if (!net) return project;
  const groups = partitionNet(project, net, resolver).filter((group) => group.length >= 2);
  if (groups.length === 0) {
    return {
      ...project,
      nets: project.nets.filter((candidate) => candidate.id !== netId),
      wires: project.wires.filter((wire) => wire.netId !== netId),
    };
  }
  let primary = groups[0] as PinReference[];
  for (const group of groups) if (group.length > primary.length) primary = group;
  if (groups.length === 1 && primary.length === net.pins.length) return project;

  const netIdByPin = new Map<string, Id>();
  const created: Net[] = [];
  let nets = project.nets.map((candidate) => (candidate.id === netId ? { ...net, pins: primary } : candidate));
  for (const pin of primary) netIdByPin.set(pinKey(pin), netId);
  for (const group of groups) {
    if (group === primary) continue;
    const split: Net = { id: createId('net'), name: nextNetName([...nets, ...created]), class: 'signal', pins: group };
    created.push(split);
    for (const pin of group) netIdByPin.set(pinKey(pin), split.id);
  }
  nets = [...nets, ...created];
  const wires = project.wires.map((wire) => {
    if (wire.netId !== netId) return wire;
    const owner = netIdByPin.get(pinKey(wire.from)) ?? netId;
    return owner === wire.netId ? wire : { ...wire, netId: owner };
  });
  return { ...project, nets, wires };
}

/** Removes one wire and re-derives the affected net. */
export function removeWire(project: Project, wireId: Id, resolver?: DefinitionResolver): Project {
  const wire = project.wires.find((candidate) => candidate.id === wireId);
  if (!wire) throw new AppError('COMMAND_INVALID', `Unknown wire "${wireId}"`);
  const next: Project = { ...project, wires: project.wires.filter((candidate) => candidate.id !== wireId) };
  return repartitionNet(next, wire.netId, resolver);
}

function detachPins(project: Project, shouldDetach: (pin: PinReference) => boolean, resolver?: DefinitionResolver): Project {
  const affected = new Set<Id>();
  const wires = project.wires.filter((wire) => {
    if (shouldDetach(wire.from) || shouldDetach(wire.to)) {
      affected.add(wire.netId);
      return false;
    }
    return true;
  });
  const nets = project.nets.map((net) => {
    if (!net.pins.some(shouldDetach)) return net;
    affected.add(net.id);
    return { ...net, pins: net.pins.filter((pin) => !shouldDetach(pin)) };
  });
  if (affected.size === 0) return project;
  let next: Project = { ...project, nets, wires };
  for (const netId of affected) next = repartitionNet(next, netId, resolver);
  return next;
}

/** Removes every connection of one pin. */
export function disconnectPin(project: Project, pin: PinReference, resolver?: DefinitionResolver): Project {
  return detachPins(project, (candidate) => samePin(candidate, pin), resolver);
}

/**
 * Removes a component instance together with its connections and the
 * schematic symbols / PCB footprints that represent it.
 */
export function removeComponent(project: Project, componentId: Id, resolver?: DefinitionResolver): Project {
  if (!project.components.some((component) => component.id === componentId)) {
    throw new AppError('COMMAND_INVALID', `Unknown component "${componentId}"`);
  }
  const detached = detachPins(project, (pin) => pin.componentId === componentId, resolver);
  const sheets = detached.schematic.sheets.map((sheet) =>
    sheet.symbols.some((symbol) => symbol.componentId === componentId)
      ? { ...sheet, symbols: sheet.symbols.filter((symbol) => symbol.componentId !== componentId) }
      : sheet,
  );
  const footprints = detached.pcb.footprints.filter((footprint) => footprint.componentId !== componentId);
  return {
    ...detached,
    components: detached.components.filter((component) => component.id !== componentId),
    schematic: { ...detached.schematic, sheets },
    pcb: footprints.length === detached.pcb.footprints.length ? detached.pcb : { ...detached.pcb, footprints },
  };
}

export interface PinConnection {
  pin: PinReference;
  net: Net | undefined;
  /** Wires attached directly to this pin. */
  wires: readonly Wire[];
  /** The opposite endpoints of those wires. */
  peers: PinReference[];
}

/** Connection summary of one component, pin by pin (for the properties panel). */
export function describeComponentConnections(
  project: Project,
  componentId: Id,
  pinIds: readonly Id[],
  resolver?: DefinitionResolver,
): PinConnection[] {
  const index = buildConnectivityIndex(project);
  return pinIds.map((pinId) => {
    const pin: PinReference = { componentId, pinId };
    const wires = index.wiresByPin.get(pinKey(pin)) ?? [];
    return {
      pin,
      net: findNetForPin(project, pin, resolver),
      wires,
      peers: wires.map((wire) => (samePin(wire.from, pin) ? wire.to : wire.from)),
    };
  });
}

/** Pin ids of a component that are known from nets and wires (used when the definition is unavailable). */
export function referencedPinIds(project: Project, componentId: Id): Id[] {
  const seen = new Set<Id>();
  for (const net of project.nets) {
    for (const pin of net.pins) if (pin.componentId === componentId) seen.add(pin.pinId);
  }
  for (const wire of project.wires) {
    if (wire.from.componentId === componentId) seen.add(wire.from.pinId);
    if (wire.to.componentId === componentId) seen.add(wire.to.pinId);
  }
  return [...seen];
}
