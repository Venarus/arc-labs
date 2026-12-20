/**
 * Adapters that isolate this module's assumptions about the shared contract.
 *
 * PC 1 defines the final Project / ComponentDefinition / Net interfaces. Until
 * then the functions below are the ONLY place where foreign snapshots are
 * interpreted. Each documented assumption (see SHARED_CONTRACT.md) maps to one
 * function here, so a contract difference is fixed in one spot.
 *
 * Nothing in this file has been verified against the real @notreda/core,
 * @notreda/engine3d, @notreda/components or @notreda/simulation packages.
 */
import { UnionFind } from '../connectivity/unionFind';
import { createEmptyPcb } from '../pcb/model';
import { createEmptySchematic } from '../schematic/model';
import type { ValidationIssue } from '../shared/errors';
import { parsePinKey, pinKey, randomIdGenerator, type IdGenerator } from '../shared/ids';
import { SCHEMA_VERSION, type ComponentDefinition, type ComponentInstance, type Net, type PinReference, type Project } from '../shared/types';
import { validateProject } from '../shared/validate';
import type { SymbolLibrary } from '../symbols/registry';

export interface AdaptedSnapshot {
  project: Project | null;
  issues: ValidationIssue[];
  /** Human readable notes about what the adapter had to assume or repair. */
  notes: string[];
}

/** Resolves a pin identifier from another module: by id, then by number, then by name. */
export function resolvePinId(definition: ComponentDefinition, externalPinId: string): string | null {
  const exact = definition.pins.find((pin) => pin.id === externalPinId);
  if (exact) {
    return exact.id;
  }
  const byNumber = definition.pins.filter((pin) => pin.number === externalPinId);
  if (byNumber.length === 1) {
    return (byNumber[0] as { id: string }).id;
  }
  const wanted = externalPinId.toLowerCase();
  const byName = definition.pins.filter((pin) => pin.id.toLowerCase() === wanted || pin.name.toLowerCase() === wanted);
  return byName.length === 1 ? (byName[0] as { id: string }).id : null;
}

/**
 * Accepts a project snapshot from the host. Missing schematic / pcb documents
 * are created empty, component definition aliases and foreign pin ids are
 * mapped to this module's identifiers, and the result is validated.
 *
 * The input is never modified. When nothing had to be completed or mapped the
 * returned project IS the input object; otherwise it is a copy that shares
 * every untouched branch with the input (`notes` says what was done).
 */
export function adaptProjectSnapshot(input: unknown, library: SymbolLibrary, idGenerator: IdGenerator = randomIdGenerator): AdaptedSnapshot {
  const notes: string[] = [];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { project: null, issues: [{ path: 'project', message: 'must be an object' }], notes };
  }
  const draft: Record<string, unknown> = { ...(input as Record<string, unknown>) };
  // Becomes true as soon as the snapshot had to be completed or repaired.
  let repaired = false;
  if (draft.schemaVersion === undefined) {
    draft.schemaVersion = SCHEMA_VERSION;
    repaired = true;
    notes.push('schemaVersion was missing; assumed "1.0.0".');
  }
  for (const key of ['components', 'nets', 'wires']) {
    if (draft[key] === undefined) {
      draft[key] = [];
      repaired = true;
      notes.push(`"${key}" was missing; started with an empty list.`);
    }
  }
  if (draft.schematic === undefined || draft.schematic === null) {
    draft.schematic = createEmptySchematic(idGenerator);
    repaired = true;
    notes.push('No schematic document in the snapshot; created an empty one.');
  }
  if (draft.pcb === undefined || draft.pcb === null) {
    draft.pcb = createEmptyPcb(idGenerator);
    repaired = true;
    notes.push('No PCB document in the snapshot; created an empty one.');
  }
  if (draft.settings === undefined) {
    draft.settings = { language: 'tr', units: 'mm' };
    repaired = true;
  }
  if (Array.isArray(draft.components)) {
    let completed = 0;
    const components = draft.components.map((entry) => {
      if (typeof entry !== 'object' || entry === null) {
        return entry;
      }
      const source = entry as Record<string, unknown>;
      if (typeof source.value === 'string' && typeof source.reference === 'string') {
        return entry; // complete: keep the object itself
      }
      completed += 1;
      const component = { ...source };
      if (typeof component.value !== 'string') {
        component.value = component.value === undefined || component.value === null ? '' : String(component.value);
      }
      if (typeof component.reference !== 'string') {
        component.reference = '?';
      }
      return component;
    });
    if (completed > 0) {
      draft.components = components;
      repaired = true;
      notes.push(`${completed} component(s) had no text value or no reference; defaults were filled in.`);
    }
  }
  // A snapshot that needed nothing is passed on as the very same object, with
  // the very same branches: the host keeps structural sharing between two
  // snapshots, and every cache that is keyed by a document object stays warm.
  const validation = validateProject(repaired ? draft : input);
  if (!validation.ok || !validation.value) {
    return { project: null, issues: validation.issues, notes };
  }
  let project = validation.value;
  // Map foreign pin ids in nets to this module's pin ids where the definition is known.
  const definitions = new Map<string, ComponentDefinition>();
  for (const component of project.components) {
    const definition = library.getComponentDefinition(component.definitionId);
    if (definition) {
      definitions.set(component.id, definition);
    }
  }
  let remapped = 0;
  const nets: Net[] = project.nets.map((net) => ({
    ...net,
    pins: net.pins.map((pin) => {
      const definition = definitions.get(pin.componentId);
      if (!definition || definition.pins.length === 0) {
        return pin;
      }
      const resolved = resolvePinId(definition, pin.pinId);
      if (resolved && resolved !== pin.pinId) {
        remapped += 1;
        return { componentId: pin.componentId, pinId: resolved };
      }
      return pin;
    }),
  }));
  if (remapped > 0) {
    project = { ...project, nets };
    notes.push(`${remapped} pin reference(s) were mapped from pin numbers / names to pin ids.`);
  }
  return { project, issues: [], notes };
}

/**
 * Folds connectivity that exists only as 3D-workspace wiring into the nets:
 *  - project.wires (jumper wires between two pins) join the nets of their ends;
 *  - ComponentDefinition.internalConnections (breadboard rows, power rails)
 *    join the pins of each group.
 * The result contains the same electrical connectivity expressed purely as
 * nets of pins. Net ids are kept where possible (the larger net wins a merge).
 * Pins of prototyping components stay in the nets; netlist and PCB generation
 * skip them, so breadboards and jumpers never become footprints.
 */
export function mergeWorkspaceConnectivity(project: Project, library: SymbolLibrary, idGenerator: IdGenerator = randomIdGenerator): Net[] {
  const unionFind = new UnionFind();
  const netOfPin = new Map<string, Net>();
  for (const net of project.nets) {
    const first = net.pins[0];
    for (const pin of net.pins) {
      const key = pinKey(pin.componentId, pin.pinId);
      netOfPin.set(key, net);
      unionFind.add(key);
      if (first) {
        unionFind.union(pinKey(first.componentId, first.pinId), key);
      }
    }
  }
  for (const wire of project.wires) {
    if (wire.from && wire.to) {
      unionFind.union(pinKey(wire.from.componentId, wire.from.pinId), pinKey(wire.to.componentId, wire.to.pinId));
    }
  }
  const components = new Map<string, ComponentInstance>(project.components.map((component) => [component.id, component]));
  for (const component of components.values()) {
    const definition = library.getComponentDefinition(component.definitionId);
    for (const group of definition?.internalConnections ?? []) {
      const first = group[0];
      if (first === undefined) {
        continue;
      }
      // Only pins that take part in some connection matter; untouched rows stay out.
      const used = group.filter((pinId) => unionFind.has(pinKey(component.id, pinId)));
      for (const pinId of used) {
        unionFind.union(pinKey(component.id, used[0] as string), pinKey(component.id, pinId));
      }
    }
  }
  const result: Net[] = [];
  const usedIds = new Set<string>();
  for (const members of unionFind.groups().values()) {
    const pins: PinReference[] = members.map((key) => parsePinKey(key)).filter((pin) => components.has(pin.componentId));
    if (pins.length === 0) {
      continue;
    }
    // Keep the identity (id, name, kind) of the largest contributing net.
    const candidates = new Map<Net, number>();
    for (const key of members) {
      const net = netOfPin.get(key);
      if (net) {
        candidates.set(net, (candidates.get(net) ?? 0) + 1);
      }
    }
    const ranked = [...candidates.entries()].sort((a, b) => b[1] - a[1] || (a[0].id < b[0].id ? -1 : 1));
    const base = ranked.find(([net]) => !usedIds.has(net.id))?.[0];
    const id = base ? base.id : idGenerator('net');
    usedIds.add(id);
    const named = ranked.map(([net]) => net).find((net) => net.kind === 'ground') ?? ranked.map(([net]) => net).find((net) => net.kind === 'power') ?? base;
    const merged: Net = {
      id,
      name: named?.name ?? base?.name ?? `N$${result.length + 1}`,
      pins: pins.sort((a, b) => (a.componentId === b.componentId ? (a.pinId < b.pinId ? -1 : 1) : a.componentId < b.componentId ? -1 : 1)),
      kind: named?.kind ?? base?.kind ?? 'signal',
    };
    const source = named?.nameSource ?? base?.nameSource;
    if (source) {
      merged.nameSource = source;
    }
    result.push(merged);
  }
  return result;
}
