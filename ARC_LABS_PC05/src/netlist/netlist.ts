/**
 * Structured netlist generation.
 *
 * The netlist is a read-only projection of the shared connectivity model
 * (project.components + project.nets). Three purposes are supported:
 *   simulation – real parts and virtual sources/elements, for @notreda/simulation
 *   pcb        – only parts that will be mounted on the board
 *   full       – everything except prototyping infrastructure
 * Breadboards and jumper wires never appear as components: only the
 * connectivity they provide survives, as net membership of real pins.
 */
import { pinKey } from '../shared/ids';
import { parseEngineering } from '../shared/units';
import {
  SCHEMA_VERSION,
  type ComponentDefinition,
  type ComponentInstance,
  type Id,
  type NetKind,
  type ParameterValue,
  type PinElectricalType,
  type PinReference,
  type Project,
  type SimulationRequest,
} from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';

export type NetlistPurpose = 'simulation' | 'pcb' | 'full';

export interface NetlistPin {
  pinId: string;
  name: string;
  number: string;
  electricalType: PinElectricalType;
  netId: Id | null;
}

export interface NetlistComponent {
  id: Id;
  reference: string;
  value: string;
  definitionId: string;
  category: string;
  role: ComponentDefinition['role'];
  footprintId: string | null;
  /** Definition defaults merged with instance parameters; SI units. */
  parameters: Record<string, ParameterValue>;
  pins: NetlistPin[];
}

export interface NetlistNode {
  componentId: Id;
  reference: string;
  pinId: string;
  pinNumber: string;
}

export interface NetlistNet {
  id: Id;
  name: string;
  kind: NetKind;
  nodes: NetlistNode[];
}

export interface NetlistExclusion {
  componentId: Id;
  reference: string;
  reason: 'prototyping' | 'unknown_definition' | 'virtual' | 'excluded_by_user' | 'no_footprint';
}

export interface Netlist {
  schemaVersion: typeof SCHEMA_VERSION;
  format: 'notreda-netlist';
  purpose: NetlistPurpose;
  projectId: Id;
  projectName: string;
  components: NetlistComponent[];
  nets: NetlistNet[];
  /** Pins of included components that are in no net. */
  unconnectedPins: PinReference[];
  /** Reference node for simulation; null when the design has no ground net. */
  groundNetId: Id | null;
  excluded: NetlistExclusion[];
}

const VALUE_PARAMETER: Record<string, string> = {
  resistor: 'resistance',
  potentiometer: 'resistance',
  capacitor: 'capacitance',
  capacitor_polarized: 'capacitance',
  inductor: 'inductance',
  battery: 'voltage',
  dc_source: 'voltage',
};

/** Natural ordering of reference designators: R2 before R10. */
export function compareReferences(a: string, b: string): number {
  const pattern = /^([^\d]*)(\d*)(.*)$/;
  const [, prefixA = '', numberA = '', restA = ''] = pattern.exec(a) ?? [];
  const [, prefixB = '', numberB = '', restB = ''] = pattern.exec(b) ?? [];
  if (prefixA !== prefixB) {
    return prefixA < prefixB ? -1 : 1;
  }
  const na = numberA === '' ? -1 : Number(numberA);
  const nb = numberB === '' ? -1 : Number(numberB);
  if (na !== nb) {
    return na - nb;
  }
  return restA < restB ? -1 : restA > restB ? 1 : 0;
}

export function resolveParameters(component: ComponentInstance, definition: ComponentDefinition): Record<string, ParameterValue> {
  const parameters: Record<string, ParameterValue> = {};
  for (const parameter of definition.parameters ?? []) {
    if (parameter.default !== undefined) {
      parameters[parameter.id] = parameter.default;
    }
  }
  const primary = VALUE_PARAMETER[definition.id];
  if (primary && component.value.trim() !== '') {
    const parsed = parseEngineering(component.value);
    if (Number.isFinite(parsed)) {
      parameters[primary] = parsed;
    }
  }
  Object.assign(parameters, component.parameters ?? {});
  return parameters;
}

export function generateNetlist(project: Project, library: SymbolLibrary, purpose: NetlistPurpose = 'full'): Netlist {
  const excluded: NetlistExclusion[] = [];
  const included = new Map<Id, { component: ComponentInstance; definition: ComponentDefinition }>();
  for (const component of project.components) {
    const definition = library.getComponentDefinition(component.definitionId);
    if (!definition) {
      excluded.push({ componentId: component.id, reference: component.reference, reason: 'unknown_definition' });
      continue;
    }
    if (definition.role === 'prototyping') {
      excluded.push({ componentId: component.id, reference: component.reference, reason: 'prototyping' });
      continue;
    }
    if (purpose === 'pcb') {
      if (component.pcbPolicy === 'exclude') {
        excluded.push({ componentId: component.id, reference: component.reference, reason: 'excluded_by_user' });
        continue;
      }
      if (!component.footprintId) {
        excluded.push({
          componentId: component.id,
          reference: component.reference,
          reason: definition.role === 'virtual' ? 'virtual' : 'no_footprint',
        });
        continue;
      }
    }
    included.set(component.id, { component, definition });
  }

  const netOfPin = new Map<string, Id>();
  const nets: NetlistNet[] = [];
  for (const net of project.nets) {
    const nodes: NetlistNode[] = [];
    for (const pin of net.pins) {
      const entry = included.get(pin.componentId);
      if (!entry) {
        continue;
      }
      const definitionPin = entry.definition.pins.find((candidate) => candidate.id === pin.pinId);
      nodes.push({
        componentId: pin.componentId,
        reference: entry.component.reference,
        pinId: pin.pinId,
        pinNumber: definitionPin?.number ?? '',
      });
    }
    if (nodes.length === 0) {
      continue;
    }
    nodes.sort((a, b) => compareReferences(a.reference, b.reference) || (a.pinId < b.pinId ? -1 : a.pinId > b.pinId ? 1 : 0));
    for (const node of nodes) {
      netOfPin.set(pinKey(node.componentId, node.pinId), net.id);
    }
    nets.push({ id: net.id, name: net.name, kind: net.kind ?? 'signal', nodes });
  }
  nets.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1));

  const unconnectedPins: PinReference[] = [];
  const components: NetlistComponent[] = [...included.values()]
    .sort((a, b) => compareReferences(a.component.reference, b.component.reference) || (a.component.id < b.component.id ? -1 : 1))
    .map(({ component, definition }) => {
      const pins: NetlistPin[] = definition.pins.map((pin) => {
        const netId = netOfPin.get(pinKey(component.id, pin.id)) ?? null;
        if (netId === null && pin.electricalType !== 'no_connect') {
          unconnectedPins.push({ componentId: component.id, pinId: pin.id });
        }
        return { pinId: pin.id, name: pin.name, number: pin.number, electricalType: pin.electricalType, netId };
      });
      return {
        id: component.id,
        reference: component.reference,
        value: component.value,
        definitionId: definition.id,
        category: definition.category,
        role: definition.role,
        footprintId: component.footprintId ?? null,
        parameters: resolveParameters(component, definition),
        pins,
      };
    });

  const ground = nets.find((net) => net.kind === 'ground') ?? null;
  return {
    schemaVersion: SCHEMA_VERSION,
    format: 'notreda-netlist',
    purpose,
    projectId: project.id,
    projectName: project.name,
    components,
    nets,
    unconnectedPins,
    groundNetId: ground ? ground.id : null,
    excluded,
  };
}

/** Wraps a simulation netlist in the request envelope expected by @notreda/simulation. */
export function createSimulationRequest(
  project: Project,
  library: SymbolLibrary,
  analysis: SimulationRequest['analysis'] = { type: 'dc_operating_point' },
): SimulationRequest {
  return {
    schemaVersion: SCHEMA_VERSION,
    projectId: project.id,
    netlist: generateNetlist(project, library, 'simulation'),
    analysis,
  };
}

function spiceNode(net: NetlistNet | undefined, groundId: Id | null): string {
  if (!net) {
    return 'NC';
  }
  if (net.id === groundId) {
    return '0';
  }
  const cleaned = net.name.replace(/[^A-Za-z0-9_+\-$]/g, '_');
  return cleaned === '' || cleaned === '0' ? `N_${net.id.replace(/[^A-Za-z0-9_]/g, '_')}` : cleaned;
}

function spiceNumber(value: ParameterValue | undefined, fallback: number): string {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? String(numeric) : String(fallback);
}

/**
 * EXPERIMENTAL SPICE-style text export for the primitive elements
 * (R, C, L, V, I, D, Q, M). Other parts are listed as comments. It exists for
 * interoperability and inspection only; @notreda/simulation consumes the
 * structured netlist, not this text.
 */
export function toSpiceText(netlist: Netlist): string {
  const netsById = new Map(netlist.nets.map((net) => [net.id, net]));
  const lines: string[] = [`* ${netlist.projectName} - NOTREDA Labs netlist (experimental SPICE export)`];
  let unconnected = 0;
  for (const component of netlist.components) {
    const node = (pinId: string): string => {
      const pin = component.pins.find((candidate) => candidate.pinId === pinId);
      const net = pin?.netId ? netsById.get(pin.netId) : undefined;
      if (!net) {
        unconnected += 1;
        return `NC_${unconnected}`;
      }
      return spiceNode(net, netlist.groundNetId);
    };
    const name = component.reference.replace(/[^A-Za-z0-9_]/g, '_');
    const parameters = component.parameters;
    switch (component.definitionId) {
      case 'resistor':
      case 'ldr':
      case 'thermistor_ntc':
        lines.push(`R${name} ${node('1')} ${node('2')} ${spiceNumber(parameters.resistance, 10_000)}`);
        break;
      case 'capacitor':
      case 'capacitor_polarized':
        lines.push(`C${name} ${node('1')} ${node('2')} ${spiceNumber(parameters.capacitance, 100e-9)}`);
        break;
      case 'inductor':
        lines.push(`L${name} ${node('1')} ${node('2')} ${spiceNumber(parameters.inductance, 100e-6)}`);
        break;
      case 'battery':
      case 'dc_source':
        lines.push(`V${name} ${node('POS')} ${node('NEG')} DC ${spiceNumber(parameters.voltage, 5)}`);
        break;
      case 'ac_source':
        lines.push(
          `V${name} ${node('POS')} ${node('NEG')} SIN(0 ${spiceNumber(parameters.voltage, 1)} ${spiceNumber(parameters.frequency, 1000)})`,
        );
        break;
      case 'current_source':
        lines.push(`I${name} ${node('POS')} ${node('NEG')} DC ${spiceNumber(parameters.current, 0.01)}`);
        break;
      default:
        if (component.category === 'diode' && component.pins.some((pin) => pin.pinId === 'A')) {
          lines.push(`D${name} ${node('A')} ${node('K')} D_${component.definitionId.toUpperCase()}`);
        } else if (component.pins.some((pin) => pin.pinId === 'B') && component.pins.some((pin) => pin.pinId === 'C')) {
          lines.push(`Q${name} ${node('C')} ${node('B')} ${node('E')} Q_${component.definitionId.toUpperCase()}`);
        } else if (component.pins.some((pin) => pin.pinId === 'G') && component.pins.some((pin) => pin.pinId === 'D')) {
          lines.push(`M${name} ${node('D')} ${node('G')} ${node('S')} ${node('S')} M_${component.definitionId.toUpperCase()}`);
        } else {
          const connections = component.pins.map((pin) => `${pin.pinId}=${node(pin.pinId)}`).join(' ');
          lines.push(`* X${name} ${component.definitionId} ${connections}`);
        }
        break;
    }
  }
  lines.push('.end');
  return `${lines.join('\n')}\n`;
}
