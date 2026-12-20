/**
 * Corrections to what an expansion package states about its parts.
 *
 * `internalConnections` of a definition lists pins that are ONE electrical node inside the body:
 * the two legs on each side of a tactile switch, the doubled supply pads of a module, the clamps of
 * a splicing connector. The application joins such pins into one net, and the simulation, the
 * schematic and the PCB all work with that net.
 *
 * A package may also use the field for the two ends of an ELEMENT inside the body - the resistors
 * of an isolated array ("R1A" with "R1B"), the windings of a choke ("L1_IN" with "L1_OUT"). Taken
 * literally that shorts every resistor of the array: its two ends become one net, no current flows
 * through it in the simulation, and the PCB router may connect anything to either pad. For the part
 * groups below such pairs are therefore not conductors: they are removed from the definition, and
 * what was removed is reported so that the build can list it.
 *
 * The files of the package are not changed; the correction is applied where they are read.
 */
import type { ComponentDefinition } from '../shared/types.js';

/** Part groups whose bodies hold separate two-terminal elements, by the group IDs packages use. */
const ELEMENT_GROUPS: ReadonlySet<string> = new Set(['resistor-arrays', 'resistor-networks', 'common-mode-chokes']);

export interface DefinitionCorrection {
  componentId: string;
  /** What was wrong with the definition. */
  kind: 'element-ends-joined';
  /** The pin groups that were removed from `internalConnections`, as pin names. */
  removed: string[][];
}

/**
 * The definition as the application must read it, and what had to be corrected. Returns the same
 * object when nothing was wrong.
 */
export function correctExpansionDefinition(definition: ComponentDefinition): { definition: ComponentDefinition; corrections: DefinitionCorrection[] } {
  const groups = definition.internalConnections;
  if (!Array.isArray(groups) || groups.length === 0 || !ELEMENT_GROUPS.has(definition.classification?.group?.id ?? '')) {
    return { definition, corrections: [] };
  }
  const nameOf = new Map(definition.pins.map((pin) => [pin.id, pin.name] as const));
  // Pads that carry the same name are the same node (a doubled common pin); pins with different
  // names in one of these parts are the two ends of an element.
  const isNode = (group: readonly string[]): boolean => new Set(group.map((pinId) => nameOf.get(pinId) ?? pinId)).size === 1;
  const kept = groups.filter(isNode);
  if (kept.length === groups.length) return { definition, corrections: [] };
  const removed = groups.filter((group) => !isNode(group)).map((group) => group.map((pinId) => nameOf.get(pinId) ?? pinId));
  return {
    definition: { ...definition, internalConnections: kept },
    corrections: [{ componentId: definition.id, kind: 'element-ends-joined', removed }],
  };
}
