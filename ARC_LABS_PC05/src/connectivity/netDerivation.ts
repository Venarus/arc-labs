/**
 * Derives the project's nets from the schematic while keeping net identifiers
 * stable.
 *
 * The schematic only governs pins it actually draws. Pins of components that
 * are not on any sheet (for example parts that exist only in the 3D workspace)
 * keep the net membership they had in the previous snapshot, so editing the
 * schematic never silently destroys connectivity owned by another workspace.
 */
import { pinKey, pinRefKey, stableStringify, type IdGenerator } from '../shared/ids';
import type { Id, Net, NetKind, PinReference, Project } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';
import { analyzeSchematic, type ConnectivityGroup } from './schematicConnectivity';

export interface NetNameConflict {
  netId: Id;
  chosen: string;
  names: string[];
}

export interface DerivedNets {
  nets: Net[];
  /** True when the result differs from project.nets. */
  changed: boolean;
  nameConflicts: NetNameConflict[];
  /** group index -> net id, for groups that became nets. */
  netOfGroup: Map<number, Id>;
}

const GROUND_NAME = /^(?:[ADP]?GND\d*|VSS|0V|GROUND|EARTH|TOPRAK)$/i;
const POWER_NAME = /^(?:[+-]?\d+(?:[.,]\d+)?V\d*|[+-].+|V(?:CC|DD|EE|IN|BAT|BUS|PP|REF)\w*|\d+V\d+|VBAT|VBUS)$/i;
const AUTO_NAME = /^N\$(\d+)$/;

export function classifyNetName(name: string): NetKind {
  const trimmed = name.trim();
  if (GROUND_NAME.test(trimmed)) {
    return 'ground';
  }
  if (POWER_NAME.test(trimmed)) {
    return 'power';
  }
  return 'signal';
}

function comparePins(a: PinReference, b: PinReference): number {
  if (a.componentId !== b.componentId) {
    return a.componentId < b.componentId ? -1 : 1;
  }
  return a.pinId < b.pinId ? -1 : a.pinId > b.pinId ? 1 : 0;
}

interface GroupName {
  name: string;
  source: 'power' | 'label';
  all: string[];
  ground: boolean;
  supply: boolean;
}

function nameOfGroup(group: ConnectivityGroup): GroupName | null {
  const portNames = [...new Set(group.ports.map((port) => port.netName.trim()).filter((name) => name !== ''))].sort();
  const globalNames = [
    ...new Set(group.labels.filter((label) => label.scope === 'global').map((label) => label.name.trim()).filter((name) => name !== '')),
  ].sort();
  const localNames = [
    ...new Set(group.labels.filter((label) => label.scope === 'local').map((label) => label.name.trim()).filter((name) => name !== '')),
  ].sort();
  const all = [...new Set([...portNames, ...globalNames, ...localNames])];
  const ground = group.ports.some((port) => port.style === 'ground');
  const supply = group.ports.some((port) => port.style === 'supply');
  if (portNames[0] !== undefined) {
    return { name: portNames[0], source: 'power', all, ground, supply };
  }
  if (globalNames[0] !== undefined) {
    return { name: globalNames[0], source: 'label', all, ground, supply };
  }
  if (localNames[0] !== undefined) {
    return { name: localNames[0], source: 'label', all, ground, supply };
  }
  return null;
}

export function deriveNets(project: Project, library: SymbolLibrary, idGenerator: IdGenerator): DerivedNets {
  const connectivity = analyzeSchematic(project, library);
  const componentIds = new Set(project.components.map((component) => component.id));
  const previous = project.nets;

  // Which previous net does each schematic pin belong to?
  const previousNetOfPin = new Map<string, number>();
  const externalPins: PinReference[][] = previous.map(() => []);
  previous.forEach((net, netIndex) => {
    for (const pin of net.pins) {
      if (!componentIds.has(pin.componentId)) {
        continue; // the component was removed
      }
      const key = pinRefKey(pin);
      if (connectivity.placedPins.has(key)) {
        previousNetOfPin.set(key, netIndex);
      } else {
        (externalPins[netIndex] as PinReference[]).push(pin);
      }
    }
  });

  const groups = connectivity.groups
    .map((group) => ({
      group,
      pins: group.pins.filter((pin) => componentIds.has(pin.componentId)),
    }))
    .filter((entry) => entry.pins.length > 0);

  // Greedy one-to-one matching by pin overlap keeps identifiers stable.
  const candidates: Array<{ overlap: number; netIndex: number; groupSlot: number }> = [];
  groups.forEach((entry, groupSlot) => {
    const overlaps = new Map<number, number>();
    for (const pin of entry.pins) {
      const netIndex = previousNetOfPin.get(pinRefKey(pin));
      if (netIndex !== undefined) {
        overlaps.set(netIndex, (overlaps.get(netIndex) ?? 0) + 1);
      }
    }
    for (const [netIndex, overlap] of overlaps) {
      candidates.push({ overlap, netIndex, groupSlot });
    }
  });
  candidates.sort((a, b) => b.overlap - a.overlap || a.netIndex - b.netIndex || a.groupSlot - b.groupSlot);
  const groupOfNet = new Map<number, number>();
  const netOfGroupSlot = new Map<number, number>();
  for (const candidate of candidates) {
    if (groupOfNet.has(candidate.netIndex) || netOfGroupSlot.has(candidate.groupSlot)) {
      continue;
    }
    groupOfNet.set(candidate.netIndex, candidate.groupSlot);
    netOfGroupSlot.set(candidate.groupSlot, candidate.netIndex);
  }

  interface Draft {
    id: Id;
    pins: PinReference[];
    explicit: GroupName | null;
    previous: Net | null;
    groupIndex: number | null;
  }
  const drafts: Draft[] = [];
  previous.forEach((net, netIndex) => {
    const groupSlot = groupOfNet.get(netIndex);
    const external = externalPins[netIndex] as PinReference[];
    if (groupSlot !== undefined) {
      const entry = groups[groupSlot] as (typeof groups)[number];
      drafts.push({
        id: net.id,
        pins: [...entry.pins, ...external],
        explicit: nameOfGroup(entry.group),
        previous: net,
        groupIndex: entry.group.index,
      });
    } else if (external.length > 0) {
      drafts.push({ id: net.id, pins: external, explicit: null, previous: net, groupIndex: null });
    }
  });
  groups.forEach((entry, groupSlot) => {
    if (!netOfGroupSlot.has(groupSlot)) {
      drafts.push({
        id: idGenerator('net'),
        pins: entry.pins,
        explicit: nameOfGroup(entry.group),
        previous: null,
        groupIndex: entry.group.index,
      });
    }
  });

  // Names: explicit names first, then kept names, then fresh automatic names.
  const used = new Set<string>();
  const nameConflicts: NetNameConflict[] = [];
  const names = new Map<Draft, { name: string; source: Net['nameSource'] }>();
  for (const draft of drafts) {
    if (draft.explicit) {
      let name = draft.explicit.name;
      let suffix = 2;
      while (used.has(name)) {
        name = `${draft.explicit.name}_${suffix}`;
        suffix += 1;
      }
      used.add(name);
      names.set(draft, { name, source: draft.explicit.source });
      if (draft.explicit.all.length > 1) {
        nameConflicts.push({ netId: draft.id, chosen: name, names: draft.explicit.all });
      }
    }
  }
  for (const draft of drafts) {
    if (names.has(draft) || !draft.previous) {
      continue;
    }
    const source = draft.previous.nameSource;
    const keep = source !== 'label' && source !== 'power' && draft.previous.name.trim() !== '' && !used.has(draft.previous.name);
    if (keep) {
      used.add(draft.previous.name);
      names.set(draft, { name: draft.previous.name, source: source ?? (AUTO_NAME.test(draft.previous.name) ? 'auto' : 'user') });
    }
  }
  let counter = 1;
  for (const draft of drafts) {
    if (names.has(draft)) {
      continue;
    }
    while (used.has(`N$${counter}`)) {
      counter += 1;
    }
    const name = `N$${counter}`;
    used.add(name);
    names.set(draft, { name, source: 'auto' });
  }

  const netOfGroup = new Map<number, Id>();
  const nets: Net[] = drafts.map((draft) => {
    const chosen = names.get(draft) as { name: string; source: Net['nameSource'] };
    let kind: NetKind = classifyNetName(chosen.name);
    if (draft.explicit?.ground) {
      kind = 'ground';
    } else if (draft.explicit?.supply && kind === 'signal') {
      kind = 'power';
    } else if (!draft.explicit && draft.previous?.kind && draft.previous.name === chosen.name) {
      kind = draft.previous.kind;
    }
    if (draft.groupIndex !== null) {
      netOfGroup.set(draft.groupIndex, draft.id);
    }
    const unique = new Map<string, PinReference>();
    for (const pin of draft.pins) {
      unique.set(pinRefKey(pin), { componentId: pin.componentId, pinId: pin.pinId });
    }
    const net: Net = {
      id: draft.id,
      name: chosen.name,
      pins: [...unique.values()].sort(comparePins),
      kind,
    };
    if (chosen.source) {
      net.nameSource = chosen.source;
    }
    return net;
  });

  const changed = stableStringify(nets) !== stableStringify(previous);
  return { nets, changed, nameConflicts, netOfGroup };
}

/** pinKey -> net, built once per nets array. */
const netIndexCache = new WeakMap<readonly Net[], Map<string, Net>>();

export function netOfPinIndex(nets: readonly Net[]): Map<string, Net> {
  const cached = netIndexCache.get(nets);
  if (cached) {
    return cached;
  }
  const index = new Map<string, Net>();
  for (const net of nets) {
    for (const pin of net.pins) {
      index.set(pinKey(pin.componentId, pin.pinId), net);
    }
  }
  netIndexCache.set(nets, index);
  return index;
}

export function netById(nets: readonly Net[], netId: Id): Net | undefined {
  return nets.find((net) => net.id === netId);
}

/** Order-independent fingerprint of components + nets, used for change detection. */
export function connectivityFingerprint(project: Project): string {
  const components = project.components
    .map((component) => ({
      id: component.id,
      definitionId: component.definitionId,
      footprintId: component.footprintId ?? null,
      pcbPolicy: component.pcbPolicy ?? null,
      padMap: component.padMap ?? null,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const nets = project.nets
    .map((net) => ({ id: net.id, pins: net.pins.map((pin) => pinRefKey(pin)).sort() }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  return stableStringify({ components, nets });
}
