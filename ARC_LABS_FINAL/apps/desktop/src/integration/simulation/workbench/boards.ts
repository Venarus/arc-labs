/**
 * The parts of a project that carry a program or stored bytes, and what their pins are wired to. The
 * answer comes from the simulation model a part is bound to: a board added to the library appears in the
 * code editor, the serial monitor and the pin list without a change here.
 */
import { electricalPinOf, readSimulationExtension } from '@notreda/components';
import type { ComponentInstance, Net, PinReference, Project } from '@notreda/shared';
import type { SketchBoardInfo } from '@notreda/simulation';
import { programmablePart } from '../programmable';
import { definitionOf } from './environment';

export interface BoardPart {
  id: string;
  reference: string;
  name: string;
  modelId: string;
  info: SketchBoardInfo;
}

export interface MemoryPart {
  id: string;
  reference: string;
  name: string;
  modelId: string;
}

/** Boards and controllers of the circuit that run a program. */
export function boardsOf(project: Project): BoardPart[] {
  return project.components.flatMap((component) => {
    const definition = definitionOf(component);
    const part = programmablePart(definition);
    if (!definition || part?.kind !== 'board') return [];
    return [{ id: component.id, reference: component.reference, name: definition.name.tr, modelId: part.modelId, info: part.info }];
  });
}

/** Memory chips of the circuit that can be filled before the simulation starts. */
export function memoriesOf(project: Project): MemoryPart[] {
  return project.components.flatMap((component) => {
    const definition = definitionOf(component);
    const part = programmablePart(definition);
    if (!definition || part?.kind !== 'memory') return [];
    return [{ id: component.id, reference: component.reference, name: definition.name.tr, modelId: part.modelId }];
  });
}

/** A part at the other end of a pin; `through` is the series resistor between the two. */
export interface WiredPart {
  component: ComponentInstance;
  modelId: string;
  /** Pin of the model of the part (as the simulation names it), when the part has one. */
  modelPin: string | null;
  pinId: string;
  through: ComponentInstance | null;
}

export type Rail = 'ground' | 'supply';

export interface PinWiring {
  parts: WiredPart[];
  /** Set when the pin is wired straight to a supply rail of the board. */
  rail: Rail | null;
}

export interface BoardWiring {
  /** By the pin ID of the simulation model of the board. Unwired pins are absent. */
  pins: ReadonlyMap<string, PinWiring>;
  /** Supply rail of the board a pin of another part is on. */
  railAt(componentId: string, pinId: string): Rail | null;
}

/** Parts between a pin and what it really drives. */
const SERIES_MODELS = new Set(['resistor']);
const GROUND_PIN = /^(?:[adp]?gnd\d*|vss\d*|0v)$/i;
const SUPPLY_PIN = /^(?:5v|3v3|3_3v|vin|vbus|vsys|raw|vcc\d*|vdd\d*|avcc|ioref)$/i;

function modelOf(component: ComponentInstance): { modelId: string; pinMap: Readonly<Record<string, string>> } | null {
  const definition = definitionOf(component);
  const binding = definition ? readSimulationExtension(definition) : null;
  return binding?.kind === 'model' ? { modelId: binding.modelId, pinMap: binding.pinMap } : null;
}

/** What the pins of a board are wired to. */
export function wiringOf(project: Project, boardId: string): BoardWiring {
  const components = new Map(project.components.map((component) => [component.id, component]));
  const electrical = (pin: PinReference): string => {
    const component = components.get(pin.componentId);
    const definition = component ? definitionOf(component) : undefined;
    return definition ? electricalPinOf(definition, pin.pinId) : pin.pinId;
  };
  const netOf = new Map<string, Net>();
  for (const net of project.nets) for (const pin of net.pins) netOf.set(`${pin.componentId}:${electrical(pin)}`, net);

  const board = components.get(boardId);
  const model = board ? modelOf(board) : null;
  const pins = new Map<string, PinWiring>();

  // The rails are the nets of the supply pins of the board itself: a net has no such property of its own.
  const rails = new Map<string, Rail>();
  for (const [modelPin, pinId] of Object.entries(model?.pinMap ?? {})) {
    const net = netOf.get(`${boardId}:${pinId}`);
    if (!net) continue;
    if (GROUND_PIN.test(modelPin)) rails.set(net.id, 'ground');
    else if (SUPPLY_PIN.test(modelPin) && !rails.has(net.id)) rails.set(net.id, 'supply');
  }

  const partsOn = (net: Net, from: string, through: ComponentInstance | null): WiredPart[] => {
    const parts: WiredPart[] = [];
    const seen = new Set<string>();
    for (const pin of net.pins) {
      const component = components.get(pin.componentId);
      if (!component || pin.componentId === from || pin.componentId === boardId) continue;
      const other = modelOf(component);
      // Breadboards, headers and plain wires join pins; they are not what the pin drives.
      if (!other) continue;
      const pinId = electrical(pin);
      const key = `${component.id}:${pinId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (through === null && SERIES_MODELS.has(other.modelId)) {
        const far = Object.values(other.pinMap).find((candidate) => candidate !== pinId);
        const beyond = far === undefined ? undefined : netOf.get(`${component.id}:${far}`);
        // A resistor to a rail is a pull-up or a divider, not a way to another part.
        const behind = beyond && beyond !== net && !rails.has(beyond.id) ? partsOn(beyond, component.id, component) : [];
        if (behind.length > 0 && behind.length <= 4) {
          parts.push(...behind);
          continue;
        }
      }
      const modelPin = Object.entries(other.pinMap).find(([, library]) => library === pinId)?.[0] ?? null;
      parts.push({ component, modelId: other.modelId, modelPin, pinId, through });
    }
    return parts;
  };

  for (const [modelPin, pinId] of Object.entries(model?.pinMap ?? {})) {
    const net = netOf.get(`${boardId}:${pinId}`);
    if (!net) continue;
    const rail = rails.get(net.id) ?? null;
    pins.set(modelPin, { rail, parts: rail ? [] : partsOn(net, boardId, null) });
  }
  return {
    pins,
    railAt: (componentId, pinId) => {
      const net = netOf.get(`${componentId}:${pinId}`);
      return net ? (rails.get(net.id) ?? null) : null;
    },
  };
}

/** Pins of the simulation model of a part, by model pin; empty for a part without a model. */
export function modelPinsOf(component: ComponentInstance): Readonly<Record<string, string>> {
  return modelOf(component)?.pinMap ?? {};
}

/** "R1 → LED1", "DHT1.data": how the pin list names what is at the other end. */
export function wiredLabel(part: WiredPart): string {
  const target = Object.keys(modelPinsOf(part.component)).length > 2 ? `${part.component.reference}.${part.pinId}` : part.component.reference;
  return part.through ? `${part.through.reference} → ${target}` : target;
}
