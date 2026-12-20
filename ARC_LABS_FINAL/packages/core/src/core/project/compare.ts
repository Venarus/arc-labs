/**
 * What changed between two versions of a project, in the terms of the circuit: parts added,
 * removed or changed (reference, part, values, place on the bench), physical connections made or
 * removed, the electrical consequence of all of it (which pins share a net in one version and
 * not in the other), and the settings, module data and layouts that differ.
 *
 * Both documents are read as they are stored; nothing is looked up in a library or recomputed.
 * Components are matched by their identity, which every version of the same project keeps. Two
 * different projects (another identity) are matched by reference designator and part instead.
 * Nets are compared by the pins they contain, not by their names or identities: a renamed net or
 * a connection drawn again leaves the circuit as it was and is no electrical change.
 */
import type { ComponentInstance, ParameterValue, PinReference, Project, Wire } from '@notreda/shared';

export interface ComparedComponent {
  reference: string;
  definitionId: string;
}

export interface ParameterChange {
  parameterId: string;
  /** null: the value of the definition was used (no override). */
  before: ParameterValue | null;
  after: ParameterValue | null;
}

export interface ComponentDifference {
  before: ComparedComponent;
  after: ComparedComponent;
  /** The reference designator changed. */
  renamed: boolean;
  /** Another part, or another version of the part. */
  replaced: boolean;
  parameters: ParameterChange[];
  /** Moved or turned on the bench (more than 1 µm or 0.001°). */
  moved: boolean;
  /** The free-text label changed. */
  relabelled: boolean;
}

export interface NetDifference {
  /** Name of the net in the earlier version; null for a net that did not exist. */
  before: string | null;
  /** Name in the later version; null for a net that no longer exists. */
  after: string | null;
  /** Pins ("R1.2") on the net now that were not on it before. */
  joined: string[];
  /** Pins on the net before that are not on it now. */
  left: string[];
}

export interface WireSummary {
  kind: Wire['kind'];
  from: string;
  to: string;
}

export interface ValueChange {
  /** Dotted path, e.g. "simulation.temperature". */
  path: string;
  before: unknown;
  after: unknown;
}

export interface LayoutDifference {
  /** What is counted: "symbols", "traces", "vias", ... */
  item: string;
  before: number;
  after: number;
}

export interface ProjectComparison {
  /** Nothing of the circuit, its settings, module data or layouts differs. */
  identical: boolean;
  /** Both documents are versions of the same project (same identity). */
  sameProject: boolean;
  name: { before: string; after: string };
  components: { added: ComparedComponent[]; removed: ComparedComponent[]; changed: ComponentDifference[] };
  /** Electrical connectivity, compared on the pins of both versions. */
  nets: { added: NetDifference[]; removed: NetDifference[]; changed: NetDifference[]; renamed: { before: string; after: string }[] };
  /** Physical connections (wires and contacts), by their end points. */
  wires: { added: WireSummary[]; removed: WireSummary[] };
  /** Project settings (grid, analysis, temperature). */
  settings: ValueChange[];
  /** Module data stored in the project whose content differs (simulation settings, firmware, editor state). */
  extensions: string[];
  /** Schematic and board: item counts that differ, and whether anything else of them changed. */
  layout: { schematic: LayoutDifference[]; schematicChanged: boolean; pcb: LayoutDifference[]; pcbChanged: boolean };
}

const POSITION_TOLERANCE_MM = 1e-3;
const ROTATION_TOLERANCE_DEG = 1e-3;

/** JSON with sorted object keys, so that the order in which a file stored them does not matter. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const sameValue = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/**
 * Pairs the components of the later version with those of the earlier one: by identity, and for
 * two different projects also by reference designator and part.
 */
function matchComponents(before: Project, after: Project, sameProject: boolean): Map<string, ComponentInstance> {
  const beforeById = new Map(before.components.map((component) => [component.id, component]));
  const matched = new Map<string, ComponentInstance>();
  const used = new Set<string>();
  for (const component of after.components) {
    const earlier = beforeById.get(component.id);
    if (earlier) {
      matched.set(component.id, earlier);
      used.add(earlier.id);
    }
  }
  if (!sameProject) {
    const byReference = new Map<string, ComponentInstance>();
    for (const component of before.components) if (!used.has(component.id)) byReference.set(`${component.reference}\u0000${component.definitionId}`, component);
    for (const component of after.components) {
      if (matched.has(component.id)) continue;
      const earlier = byReference.get(`${component.reference}\u0000${component.definitionId}`);
      if (earlier && !used.has(earlier.id)) {
        matched.set(component.id, earlier);
        used.add(earlier.id);
      }
    }
  }
  return matched;
}

/** How a pin is named in the comparison: one key per pin of both versions, and its display name. */
interface PinNames {
  key(version: 'before' | 'after', pin: PinReference): string;
  display(key: string): string;
}

function pinNames(before: Project, after: Project, matched: Map<string, ComponentInstance>): PinNames {
  const matchedBefore = new Map<string, string>();
  for (const [afterId, earlier] of matched) matchedBefore.set(earlier.id, afterId);
  const reference = new Map<string, string>();
  for (const component of after.components) reference.set(`a:${component.id}`, component.reference);
  for (const component of before.components) if (!matchedBefore.has(component.id)) reference.set(`b:${component.id}`, component.reference);
  const componentKey = (version: 'before' | 'after', componentId: string): string => {
    if (version === 'after') return `a:${componentId}`;
    const afterId = matchedBefore.get(componentId);
    return afterId !== undefined ? `a:${afterId}` : `b:${componentId}`;
  };
  return {
    key: (version, pin) => `${componentKey(version, pin.componentId)}\u0000${pin.pinId}`,
    display: (key) => {
      const [component = '', pinId = ''] = key.split('\u0000');
      return `${reference.get(component) ?? '?'}.${pinId}`;
    },
  };
}

interface NetSet {
  name: string;
  pins: Set<string>;
}

const netSets = (project: Project, version: 'before' | 'after', names: PinNames): NetSet[] =>
  project.nets.map((net) => ({ name: net.name, pins: new Set(net.pins.map((pin) => names.key(version, pin))) }));

const sortedNames = (keys: Iterable<string>, names: PinNames): string[] => [...keys].map(names.display).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

function compareNets(before: Project, after: Project, names: PinNames): ProjectComparison['nets'] {
  const earlier = netSets(before, 'before', names);
  const later = netSets(after, 'after', names);
  const netOfPin = new Map<string, number>();
  earlier.forEach((net, index) => {
    for (const pin of net.pins) netOfPin.set(pin, index);
  });
  // Every pair of nets that share pins, largest overlap first: each net is paired at most once.
  const pairs: { later: number; earlier: number; overlap: number }[] = [];
  later.forEach((net, index) => {
    const overlaps = new Map<number, number>();
    for (const pin of net.pins) {
      const other = netOfPin.get(pin);
      if (other !== undefined) overlaps.set(other, (overlaps.get(other) ?? 0) + 1);
    }
    for (const [other, overlap] of overlaps) pairs.push({ later: index, earlier: other, overlap });
  });
  pairs.sort((a, b) => b.overlap - a.overlap || Number(later[b.later]?.name === earlier[b.earlier]?.name) - Number(later[a.later]?.name === earlier[a.earlier]?.name) || a.later - b.later || a.earlier - b.earlier);
  const laterPaired = new Map<number, number>();
  const earlierPaired = new Set<number>();
  for (const pair of pairs) {
    if (laterPaired.has(pair.later) || earlierPaired.has(pair.earlier)) continue;
    laterPaired.set(pair.later, pair.earlier);
    earlierPaired.add(pair.earlier);
  }

  const result: ProjectComparison['nets'] = { added: [], removed: [], changed: [], renamed: [] };
  later.forEach((net, index) => {
    const partner = laterPaired.get(index);
    if (partner === undefined) {
      result.added.push({ before: null, after: net.name, joined: sortedNames(net.pins, names), left: [] });
      return;
    }
    const old = earlier[partner] as NetSet;
    const joined = [...net.pins].filter((pin) => !old.pins.has(pin));
    const left = [...old.pins].filter((pin) => !net.pins.has(pin));
    if (joined.length > 0 || left.length > 0) result.changed.push({ before: old.name, after: net.name, joined: sortedNames(joined, names), left: sortedNames(left, names) });
    else if (old.name !== net.name) result.renamed.push({ before: old.name, after: net.name });
  });
  earlier.forEach((net, index) => {
    if (!earlierPaired.has(index)) result.removed.push({ before: net.name, after: null, joined: [], left: sortedNames(net.pins, names) });
  });
  return result;
}

function compareWires(before: Project, after: Project, names: PinNames): ProjectComparison['wires'] {
  const wiresOf = (project: Project, version: 'before' | 'after'): Map<string, WireSummary> => {
    const wires = new Map<string, WireSummary>();
    for (const wire of project.wires) {
      // A connection has no direction: its ends are keyed in a fixed order and shown alphabetically.
      const [first = '', second = ''] = [names.key(version, wire.from), names.key(version, wire.to)].sort();
      const [from = '', to = ''] = [names.display(first), names.display(second)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      wires.set(`${wire.kind}\u0001${first}\u0001${second}`, { kind: wire.kind, from, to });
    }
    return wires;
  };
  const earlier = wiresOf(before, 'before');
  const later = wiresOf(after, 'after');
  const byEnds = (a: WireSummary, b: WireSummary): number => a.from.localeCompare(b.from, 'en', { numeric: true }) || a.to.localeCompare(b.to, 'en', { numeric: true });
  return {
    added: [...later].filter(([key]) => !earlier.has(key)).map(([, wire]) => wire).sort(byEnds),
    removed: [...earlier].filter(([key]) => !later.has(key)).map(([, wire]) => wire).sort(byEnds),
  };
}

function compareComponent(before: ComponentInstance, after: ComponentInstance): ComponentDifference | null {
  const parameters: ParameterChange[] = [];
  const ids = new Set([...Object.keys(before.parameters ?? {}), ...Object.keys(after.parameters ?? {})]);
  for (const parameterId of [...ids].sort()) {
    const old = before.parameters?.[parameterId];
    const now = after.parameters?.[parameterId];
    if (!sameValue(old, now)) parameters.push({ parameterId, before: old ?? null, after: now ?? null });
  }
  const differs = (a: { x: number; y: number; z: number } | undefined, b: { x: number; y: number; z: number } | undefined, tolerance: number): boolean =>
    !a || !b ? a !== b : Math.abs(a.x - b.x) > tolerance || Math.abs(a.y - b.y) > tolerance || Math.abs(a.z - b.z) > tolerance;
  const moved = differs(before.transform?.position, after.transform?.position, POSITION_TOLERANCE_MM) || differs(before.transform?.rotation, after.transform?.rotation, ROTATION_TOLERANCE_DEG);
  const renamed = before.reference !== after.reference;
  const replaced = before.definitionId !== after.definitionId || (before.definitionVersion ?? null) !== (after.definitionVersion ?? null);
  const relabelled = (before.label ?? '') !== (after.label ?? '');
  if (!moved && !renamed && !replaced && !relabelled && parameters.length === 0) return null;
  return {
    before: { reference: before.reference, definitionId: before.definitionId },
    after: { reference: after.reference, definitionId: after.definitionId },
    renamed,
    replaced,
    parameters,
    moved,
    relabelled,
  };
}

/** Changed leaves of two plain values, as dotted paths (arrays are compared whole). */
function valueChanges(before: unknown, after: unknown, path: string, out: ValueChange[]): void {
  const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (isObject(before) && isObject(after)) {
    for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
      valueChanges(before[key], after[key], path ? `${path}.${key}` : key, out);
    }
    return;
  }
  if (!sameValue(before, after)) out.push({ path, before: before ?? null, after: after ?? null });
}

function countDifferences(counts: [string, number, number][]): LayoutDifference[] {
  return counts.filter(([, before, after]) => before !== after).map(([item, before, after]) => ({ item, before, after }));
}

function compareLayout(before: Project, after: Project): ProjectComparison['layout'] {
  const sheetCount = (project: Project, key: 'symbols' | 'wires' | 'labels'): number => (project.schematic?.sheets ?? []).reduce((sum, sheet) => sum + (sheet[key]?.length ?? 0), 0);
  const schematic = countDifferences(
    (['symbols', 'wires', 'labels'] as const).map((key) => [key, sheetCount(before, key), sheetCount(after, key)]),
  );
  const pcbCount = (project: Project, key: 'footprints' | 'traces' | 'vias' | 'zones'): number => project.pcb?.[key]?.length ?? 0;
  const pcb = countDifferences((['footprints', 'traces', 'vias', 'zones'] as const).map((key) => [key, pcbCount(before, key), pcbCount(after, key)]));
  return {
    schematic,
    schematicChanged: !sameValue(before.schematic, after.schematic),
    pcb,
    pcbChanged: !sameValue(before.pcb, after.pcb),
  };
}

/** What changed from `before` to `after`. */
export function compareProjects(before: Project, after: Project): ProjectComparison {
  const sameProject = before.id === after.id;
  const matched = matchComponents(before, after, sameProject);
  const names = pinNames(before, after, matched);
  const matchedBefore = new Set([...matched.values()].map((component) => component.id));

  const summary = (component: ComponentInstance): ComparedComponent => ({ reference: component.reference, definitionId: component.definitionId });
  const byReference = (a: ComparedComponent, b: ComparedComponent): number => a.reference.localeCompare(b.reference, 'en', { numeric: true });
  const components: ProjectComparison['components'] = {
    added: after.components.filter((component) => !matched.has(component.id)).map(summary).sort(byReference),
    removed: before.components.filter((component) => !matchedBefore.has(component.id)).map(summary).sort(byReference),
    changed: [],
  };
  for (const component of after.components) {
    const earlier = matched.get(component.id);
    const difference = earlier ? compareComponent(earlier, component) : null;
    if (difference) components.changed.push(difference);
  }
  components.changed.sort((a, b) => byReference(a.after, b.after));

  const settings: ValueChange[] = [];
  valueChanges(before.settings, after.settings, '', settings);
  const extensionKeys = [...new Set([...Object.keys(before.extensions ?? {}), ...Object.keys(after.extensions ?? {})])].sort();
  const extensions = extensionKeys.filter((key) => !sameValue(before.extensions?.[key], after.extensions?.[key]));

  const comparison: ProjectComparison = {
    identical: false,
    sameProject,
    name: { before: before.name, after: after.name },
    components,
    nets: compareNets(before, after, names),
    wires: compareWires(before, after, names),
    settings,
    extensions,
    layout: compareLayout(before, after),
  };
  comparison.identical =
    before.name === after.name &&
    components.added.length === 0 &&
    components.removed.length === 0 &&
    components.changed.length === 0 &&
    comparison.nets.added.length === 0 &&
    comparison.nets.removed.length === 0 &&
    comparison.nets.changed.length === 0 &&
    comparison.nets.renamed.length === 0 &&
    comparison.wires.added.length === 0 &&
    comparison.wires.removed.length === 0 &&
    settings.length === 0 &&
    extensions.length === 0 &&
    !comparison.layout.schematicChanged &&
    !comparison.layout.pcbChanged;
  return comparison;
}

/** True when the electrical circuit is the same: same parts with the same values, same nets. */
export function sameCircuit(comparison: ProjectComparison): boolean {
  return (
    comparison.components.added.length === 0 &&
    comparison.components.removed.length === 0 &&
    comparison.components.changed.every((change) => !change.replaced && change.parameters.length === 0) &&
    comparison.nets.added.length === 0 &&
    comparison.nets.removed.length === 0 &&
    comparison.nets.changed.length === 0
  );
}
