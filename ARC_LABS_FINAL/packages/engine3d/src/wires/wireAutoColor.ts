import { resolvePinReference } from '../connectivity/connectionValidation';
import type { ProjectIndex } from '../connectivity/ProjectIndex';
import type { DefinitionLookup } from '../components/resolvedDefinition';
import type { Net, PinDefinition, PinReference } from '../shared/contract';

/** Wire colour setting that lets the engine choose: supply red, ground black, every signal its own colour. */
export const AUTOMATIC_WIRE_COLOR = 'auto';

const SUPPLY_COLOR = '#d0312d';
const GROUND_COLOR = '#26272a';
/** Colours of signal wires, in the order they are handed out. Red and black stay reserved for the supply. */
export const SIGNAL_COLORS: readonly string[] = ['#2b6fd6', '#2e9e4f', '#f0c22e', '#e8791e', '#8b45c4', '#e9e9e6', '#8c9096', '#7a4a2a'];

/**
 * What a pin says about the wire on it. `plus` and `minus` are polarity marks (battery, polarised
 * capacitor, buzzer): they name the supply only while no signal pin is on the same net.
 */
type PinRole = 'ground' | 'supply' | 'signal' | 'minus' | 'plus' | 'neutral';

const GROUND_MARK = /^([adps]?gnd\d*|vss\w?|vee|0v)$/i;
const SUPPLY_MARK = /^(vcc\w?|vdd\w?|vin|vbat|vbus|vsys|v?\+?5v|v?\+?3[v.]3v?|v\+)$/i;
const MINUS_MARK = /^(-|\u2212|neg|minus|com)$/i;
const PLUS_MARK = /^(\+|pos|plus)$/i;
/** Breadboard rails: hole names (`TP1`, `bn12`) and the rail contacts themselves. */
const MINUS_RAIL = /^([tb]n\d+|rail_[tb]n)$/i;
const PLUS_RAIL = /^([tb]p\d+|rail_[tb]p)$/i;

export function pinRole(pin: PinDefinition): PinRole {
  const marks = [pin.id, pin.name, pin.label ?? ''];
  const marked = (pattern: RegExp): boolean => marks.some((mark) => pattern.test(mark));
  if (pin.contact === 'breadboard-hole') return marked(MINUS_RAIL) ? 'minus' : marked(PLUS_RAIL) ? 'plus' : 'neutral';
  if (pin.electricalType === 'ground' || marked(GROUND_MARK)) return 'ground';
  // A negative supply terminal is typed as a supply pin too; its mark tells it apart.
  if (marked(MINUS_MARK)) return 'minus';
  if (pin.electricalType === 'power' || marked(SUPPLY_MARK)) return 'supply';
  if (marked(PLUS_MARK)) return 'plus';
  if (pin.electricalType === 'input' || pin.electricalType === 'output' || pin.electricalType === 'bidirectional') return 'signal';
  return 'neutral';
}

/**
 * The net a wire joins at a pin. A free hole of a breadboard strip is in no net itself; the strip
 * is, as soon as anything sits in one of its other holes.
 */
function netAt(index: ProjectIndex, lookup: DefinitionLookup, end: PinReference): Net | undefined {
  const own = index.netOfPin(end);
  if (own) return own;
  const definition = lookup(index.components.get(end.componentId)?.definitionId ?? '');
  const group = definition?.groupById.get(definition.pinById.get(end.pinId)?.groupId ?? '');
  for (const pinId of group?.pinIds ?? []) {
    const net = index.netOfPin({ componentId: end.componentId, pinId });
    if (net) return net;
  }
  return undefined;
}

/** The roles met at one end of a wire: the pin itself and everything already joined to it. */
function rolesAt(index: ProjectIndex, lookup: DefinitionLookup, end: PinReference): Set<PinRole> {
  const roles = new Set<PinRole>();
  for (const reference of [end, ...(netAt(index, lookup, end)?.pins ?? [])]) {
    const resolved = resolvePinReference(index, lookup, reference);
    if (!('code' in resolved)) roles.add(pinRole(resolved.pin.definition));
  }
  return roles;
}

/** The colour a signal net already has, so that every wire of the net looks the same. */
function colorOfNet(index: ProjectIndex, lookup: DefinitionLookup, ends: readonly PinReference[]): string | null {
  for (const end of ends) {
    const net = netAt(index, lookup, end);
    if (!net) continue;
    const wire = index.project.wires.find((candidate) => candidate.netId === net.id && SIGNAL_COLORS.includes(candidate.color.toLowerCase()));
    if (wire) return wire.color.toLowerCase();
  }
  return null;
}

/** The signal colour that is used least on the bench; the first of the palette among equals. */
function leastUsed(index: ProjectIndex): string {
  const uses = new Map<string, number>(SIGNAL_COLORS.map((color) => [color, 0]));
  for (const wire of index.project.wires) {
    const color = wire.color.toLowerCase();
    const count = uses.get(color);
    if (count !== undefined) uses.set(color, count + 1);
  }
  return SIGNAL_COLORS.reduce((best, color) => ((uses.get(color) as number) < (uses.get(best) as number) ? color : best));
}

/**
 * Colour of a wire by what it carries. While the wire is being drawn `end` is null and the colour
 * follows from the pin it starts on.
 */
export function automaticWireColor(index: ProjectIndex, lookup: DefinitionLookup, start: PinReference, end: PinReference | null): string {
  const ends = end === null ? [start] : [start, end];
  const roles = new Set(ends.flatMap((reference) => [...rolesAt(index, lookup, reference)]));
  if (roles.has('ground')) return GROUND_COLOR;
  if (roles.has('supply')) return SUPPLY_COLOR;
  if (!roles.has('signal')) {
    if (roles.has('minus')) return GROUND_COLOR;
    if (roles.has('plus')) return SUPPLY_COLOR;
  }
  return colorOfNet(index, lookup, ends) ?? leastUsed(index);
}
