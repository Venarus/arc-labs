/**
 * Parts that are broken and wires that are cut, without touching the project: the circuit the engine gets
 * differs from the drawn one, as a real circuit with a dead part does. Used by the burning of overloaded
 * parts and by the fault-finding exercise. Pure functions; the state is in `damage.ts`.
 */
import type { ComponentDefinition, Net, PinReference, Project, SimulationRequest } from '@notreda/shared';

export interface CircuitFaults {
  /** Components that conduct nothing any more. */
  open: ReadonlySet<string>;
  /** Components whose pins are all joined. */
  shorted: ReadonlySet<string>;
  /** Wires that look whole and are broken inside. */
  cut: ReadonlySet<string>;
}

export const NO_FAULTS: CircuitFaults = { open: new Set(), shorted: new Set(), cut: new Set() };

export const hasFaults = (faults: CircuitFaults): boolean => faults.open.size + faults.shorted.size + faults.cut.size > 0;

const key = (pin: PinReference): string => `${pin.componentId}\u0000${pin.pinId}`;

class Groups {
  private readonly parent = new Map<string, string>();
  find(item: string): string {
    let root = item;
    for (let next = this.parent.get(root); next !== undefined && next !== root; next = this.parent.get(root)) root = next;
    this.parent.set(item, root);
    return root;
  }
  join(a: string, b: string): void {
    this.parent.set(this.find(a), this.find(b));
  }
}

/** A net falls into its pieces when a wire of it is cut; the piece with the most pins keeps the identity. */
function splitNet(net: Net, project: Pick<Project, 'wires'>, cut: ReadonlySet<string>, internal: (componentId: string) => readonly (readonly string[])[]): Net[] {
  const wires = project.wires.filter((wire) => wire.netId === net.id);
  if (!wires.some((wire) => cut.has(wire.id))) return [net];
  const groups = new Groups();
  for (const wire of wires) if (!cut.has(wire.id)) groups.join(key(wire.from), key(wire.to));
  const pins = new Map(net.pins.map((pin) => [key(pin), pin]));
  for (const componentId of new Set(net.pins.map((pin) => pin.componentId))) {
    for (const group of internal(componentId)) {
      const present = group.map((pinId) => key({ componentId, pinId })).filter((entry) => pins.has(entry));
      for (const pin of present.slice(1)) groups.join(present[0] as string, pin);
    }
  }
  const pieces = new Map<string, PinReference[]>();
  for (const [id, pin] of pins) {
    const root = groups.find(id);
    const piece = pieces.get(root);
    if (piece) piece.push(pin);
    else pieces.set(root, [pin]);
  }
  return [...pieces.values()].sort((a, b) => b.length - a.length).map((piece, index) => (index === 0 ? { ...net, pins: piece } : { ...net, id: `${net.id}-cut${index}`, name: `${net.name}_${index}`, pins: piece }));
}

/** The circuit as it is with its faults. Returns the same object when there are none. */
export function applyFaults(
  circuit: SimulationRequest['circuit'],
  faults: CircuitFaults,
  project: Pick<Project, 'components' | 'wires'>,
  resolve: (definitionId: string) => ComponentDefinition | undefined,
): SimulationRequest['circuit'] {
  if (!hasFaults(faults)) return circuit;
  const definitionIds = new Map(project.components.map((component) => [component.id, component.definitionId]));
  const internal = (componentId: string): readonly (readonly string[])[] => {
    const definitionId = definitionIds.get(componentId);
    return (definitionId === undefined ? undefined : resolve(definitionId)?.internalConnections) ?? [];
  };
  let nets: Net[] = faults.cut.size > 0 ? circuit.nets.flatMap((net) => splitNet(net, project, faults.cut, internal)) : [...circuit.nets];
  if (faults.open.size > 0) nets = nets.map((net) => (net.pins.some((pin) => faults.open.has(pin.componentId)) ? { ...net, pins: net.pins.filter((pin) => !faults.open.has(pin.componentId)) } : net));
  for (const componentId of faults.shorted) {
    const joined = nets.filter((net) => net.pins.some((pin) => pin.componentId === componentId));
    const [first, ...others] = joined;
    if (!first || others.length === 0) continue;
    const gone = new Set(others.map((net) => net.id));
    nets = nets.filter((net) => !gone.has(net.id)).map((net) => (net.id === first.id ? { ...net, pins: joined.flatMap((entry) => entry.pins) } : net));
  }
  return { ...circuit, nets: nets.filter((net) => net.pins.length > 0) };
}
