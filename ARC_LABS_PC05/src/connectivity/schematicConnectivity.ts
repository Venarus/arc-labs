/**
 * Electrical connectivity of a schematic, computed ONLY from explicit references:
 *   wire end -> pin | junction | power port | net label | free
 *   power ports and global labels with the same name are the same net
 *   local labels with the same name on the same sheet are the same net
 * Coordinates are never consulted: two wires that cross without a junction, or
 * a pin lying on top of a wire, are not connected.
 */
import { indexSheet } from '../schematic/model';
import { parsePinKey, pinKey } from '../shared/ids';
import type { Id, PinReference, Project, SchematicWireEnd } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';
import { UnionFind } from './unionFind';

export interface GroupLabel {
  sheetId: Id;
  id: Id;
  name: string;
  scope: 'local' | 'global';
}

export interface GroupPort {
  sheetId: Id;
  id: Id;
  netName: string;
  style: 'ground' | 'supply';
}

export interface GroupFreeEnd {
  sheetId: Id;
  wireId: Id;
  end: 'start' | 'end';
  x: number;
  y: number;
}

export interface ConnectivityGroup {
  index: number;
  pins: PinReference[];
  labels: GroupLabel[];
  ports: GroupPort[];
  wires: Array<{ sheetId: Id; id: Id }>;
  junctions: Array<{ sheetId: Id; id: Id }>;
  freeEnds: GroupFreeEnd[];
}

export interface InvalidReference {
  sheetId: Id;
  wireId: Id;
  end: 'start' | 'end';
  reference: SchematicWireEnd;
  reason: 'unknown_pin' | 'unknown_junction' | 'unknown_port' | 'unknown_label';
}

export interface SchematicConnectivity {
  groups: ConnectivityGroup[];
  /** pinKey -> index into groups, for pins that have at least one wire attached. */
  groupOfPin: Map<string, number>;
  /** Every pin drawn by a placed symbol unit (pinKey). */
  placedPins: Set<string>;
  invalidReferences: InvalidReference[];
  /** Labels and power ports that no wire is attached to. */
  detachedLabels: GroupLabel[];
  detachedPorts: GroupPort[];
}

const SEP = '\u001e';

function nodeForEnd(sheetId: Id, wireId: Id, which: 'start' | 'end', end: SchematicWireEnd): string {
  switch (end.kind) {
    case 'pin':
      return `P${SEP}${pinKey(end.componentId, end.pinId)}`;
    case 'junction':
      return `J${SEP}${sheetId}${SEP}${end.junctionId}`;
    case 'port':
      return `W${SEP}${sheetId}${SEP}${end.portId}`;
    case 'label':
      return `L${SEP}${sheetId}${SEP}${end.labelId}`;
    default:
      return `F${SEP}${sheetId}${SEP}${wireId}${SEP}${which}`;
  }
}

const connectivityCache = new WeakMap<object, { library: SymbolLibrary; result: SchematicConnectivity }>();

export function analyzeSchematic(project: Project, library: SymbolLibrary): SchematicConnectivity {
  const cached = connectivityCache.get(project.schematic);
  if (cached && cached.library === library) {
    return cached.result;
  }
  const unionFind = new UnionFind();
  const invalidReferences: InvalidReference[] = [];
  const placedPins = new Set<string>();
  const attachedLabels = new Set<string>();
  const attachedPorts = new Set<string>();
  const wireNodes: Array<{ sheetId: Id; id: Id; node: string }> = [];
  const freeEnds: Array<GroupFreeEnd & { node: string }> = [];

  for (const sheet of project.schematic.sheets) {
    const index = indexSheet(sheet, library);
    for (const key of index.pins.keys()) {
      placedPins.add(key);
    }
    for (const wire of sheet.wires) {
      const nodes: string[] = [];
      (['start', 'end'] as const).forEach((which) => {
        const end = wire[which];
        let valid = true;
        if (end.kind === 'pin' && !index.pins.has(pinKey(end.componentId, end.pinId))) {
          invalidReferences.push({ sheetId: sheet.id, wireId: wire.id, end: which, reference: end, reason: 'unknown_pin' });
          valid = false;
        } else if (end.kind === 'junction' && !index.junctions.has(end.junctionId)) {
          invalidReferences.push({ sheetId: sheet.id, wireId: wire.id, end: which, reference: end, reason: 'unknown_junction' });
          valid = false;
        } else if (end.kind === 'port' && !index.ports.has(end.portId)) {
          invalidReferences.push({ sheetId: sheet.id, wireId: wire.id, end: which, reference: end, reason: 'unknown_port' });
          valid = false;
        } else if (end.kind === 'label' && !index.labels.has(end.labelId)) {
          invalidReferences.push({ sheetId: sheet.id, wireId: wire.id, end: which, reference: end, reason: 'unknown_label' });
          valid = false;
        }
        // An invalid reference connects nothing: it is treated like a free end.
        const node = valid ? nodeForEnd(sheet.id, wire.id, which, end) : `X${SEP}${sheet.id}${SEP}${wire.id}${SEP}${which}`;
        unionFind.add(node);
        nodes.push(node);
        if (valid && end.kind === 'free') {
          freeEnds.push({ sheetId: sheet.id, wireId: wire.id, end: which, x: end.x, y: end.y, node });
        } else if (valid && end.kind === 'label') {
          attachedLabels.add(`${sheet.id}${SEP}${end.labelId}`);
        } else if (valid && end.kind === 'port') {
          attachedPorts.add(`${sheet.id}${SEP}${end.portId}`);
        }
      });
      unionFind.union(nodes[0] as string, nodes[1] as string);
      wireNodes.push({ sheetId: sheet.id, id: wire.id, node: nodes[0] as string });
    }
  }

  // Names join nets: power ports + global labels by name, local labels per sheet.
  const detachedLabels: GroupLabel[] = [];
  const detachedPorts: GroupPort[] = [];
  const labelNodes: Array<GroupLabel & { node: string }> = [];
  const portNodes: Array<GroupPort & { node: string }> = [];
  for (const sheet of project.schematic.sheets) {
    for (const label of sheet.labels) {
      const info: GroupLabel = { sheetId: sheet.id, id: label.id, name: label.name, scope: label.scope };
      if (!attachedLabels.has(`${sheet.id}${SEP}${label.id}`)) {
        detachedLabels.push(info);
        continue;
      }
      const node = `L${SEP}${sheet.id}${SEP}${label.id}`;
      const name = label.name.trim();
      if (name !== '') {
        unionFind.union(node, label.scope === 'global' ? `GN${SEP}${name}` : `LN${SEP}${sheet.id}${SEP}${name}`);
      }
      labelNodes.push({ ...info, node });
    }
    for (const port of sheet.powerPorts) {
      const info: GroupPort = { sheetId: sheet.id, id: port.id, netName: port.netName, style: port.style };
      if (!attachedPorts.has(`${sheet.id}${SEP}${port.id}`)) {
        detachedPorts.push(info);
        continue;
      }
      const node = `W${SEP}${sheet.id}${SEP}${port.id}`;
      const name = port.netName.trim();
      if (name !== '') {
        unionFind.union(node, `GN${SEP}${name}`);
      }
      portNodes.push({ ...info, node });
    }
  }

  const groupsByRoot = new Map<string, ConnectivityGroup>();
  const groups: ConnectivityGroup[] = [];
  const groupFor = (node: string): ConnectivityGroup => {
    const root = unionFind.find(node);
    let group = groupsByRoot.get(root);
    if (!group) {
      group = { index: groups.length, pins: [], labels: [], ports: [], wires: [], junctions: [], freeEnds: [] };
      groupsByRoot.set(root, group);
      groups.push(group);
    }
    return group;
  };
  const groupOfPin = new Map<string, number>();
  for (const [, members] of unionFind.groups()) {
    for (const member of members) {
      if (member.startsWith(`P${SEP}`)) {
        const key = member.slice(2);
        const group = groupFor(member);
        group.pins.push(parsePinKey(key));
        groupOfPin.set(key, group.index);
      } else if (member.startsWith(`J${SEP}`)) {
        const [, sheetId, id] = member.split(SEP);
        groupFor(member).junctions.push({ sheetId: sheetId as string, id: id as string });
      }
    }
  }
  for (const wire of wireNodes) {
    groupFor(wire.node).wires.push({ sheetId: wire.sheetId, id: wire.id });
  }
  for (const label of labelNodes) {
    const { node, ...info } = label;
    groupFor(node).labels.push(info);
  }
  for (const port of portNodes) {
    const { node, ...info } = port;
    groupFor(node).ports.push(info);
  }
  for (const free of freeEnds) {
    const { node, ...info } = free;
    groupFor(node).freeEnds.push(info);
  }
  for (const group of groups) {
    group.pins.sort((a, b) => (a.componentId === b.componentId ? compare(a.pinId, b.pinId) : compare(a.componentId, b.componentId)));
  }
  const result: SchematicConnectivity = {
    groups,
    groupOfPin,
    placedPins,
    invalidReferences,
    detachedLabels,
    detachedPorts,
  };
  connectivityCache.set(project.schematic, { library, result });
  return result;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
