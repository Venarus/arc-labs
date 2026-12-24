/**
 * Builds a circuit on the bench from a list of parts and nets: parts that fit are seated on a breadboard, the
 * others stand around it, jumper wires join the nets. It is the layout the circuit library is made with; a
 * circuit too large for a breadboard is laid out on the bench with direct wires.
 */
import { electricalPinOf } from '@notreda/components';
import { createComponentInstance, createEmptyProject } from '@notreda/core/src/core/project/factory';
import { ProjectSession } from '@notreda/core/src/core/project/projectSession';
import type { ComponentDefinition, ParameterValue, PinReference, Project, SimulationAnalysisType } from '@notreda/shared';
import { BoardModel } from '../../../../../education/src/builder/breadboard';
import { footprintOf, type PartFootprint } from '../../../../../education/src/builder/geometry';
import { planLayout, WIRE_COLORS, type LayoutPart } from '../../../../../education/src/builder/layout';
import { defaultSimulationSettings, SIMULATION_EXTENSION_KEY, type SimulationSettings } from '../simulation/settings';

export interface PartPlan {
  reference: string;
  definitionId: string;
  parameters?: Record<string, ParameterValue>;
}

export interface CircuitPlan {
  name: string;
  description?: string;
  parts: readonly PartPlan[];
  /** Net name → pins ("R1.1"). */
  nets: Readonly<Record<string, readonly string[]>>;
  /** Nets on the power rails of the breadboard. */
  rails?: { plus?: string; minus?: string };
  /** Arduino source by reference. */
  sketches?: Readonly<Record<string, string>>;
  analysis?: SimulationAnalysisType;
  /** Changes the simulation settings before they are stored; `idOf` gives the component of a reference. */
  configure?(settings: SimulationSettings, idOf: (reference: string) => string | null): void;
}

export interface AssembleContext {
  appVersion: string;
  resolve(definitionId: string): ComponentDefinition | undefined;
}

const BOARDS = ['breadboard-half-400', 'breadboard-full-830'] as const;

const splitPin = (spec: string): [string, string] => [spec.slice(0, spec.indexOf('.')), spec.slice(spec.indexOf('.') + 1)];

/** Which side of the breadboard a part stands at when it does not fit on it: what feeds the circuit at the left. */
function zoneOf(footprint: PartFootprint): LayoutPart['zone'] {
  const { category } = footprint.definition;
  return category === 'power-sources' || category === 'microcontrollers' || category === 'instruments' ? 'left' : 'right';
}

class Bench {
  readonly session: ProjectSession;

  constructor(
    private readonly plan: CircuitPlan,
    context: AssembleContext,
  ) {
    this.session = new ProjectSession({ context: () => ({ resolver: context.resolve }) });
    this.session.load(createEmptyProject({ name: plan.name, description: plan.description ?? '', appVersion: context.appVersion }));
  }

  get project(): Project {
    return this.session.getDocument() as Project;
  }

  add(reference: string, definition: ComponentDefinition, position: { x: number; y: number; z: number }, turn: number, parameters: Record<string, ParameterValue> = {}): void {
    const instance = createComponentInstance(this.project, definition, { position, rotation: { x: 0, y: turn, z: 0 } });
    instance.reference = reference;
    const known = Object.fromEntries(Object.entries(parameters).filter(([id]) => definition.parameters.some((parameter) => parameter.id === id)));
    instance.parameters = { ...instance.parameters, ...known };
    this.session.dispatch({ type: 'component/add', component: instance, definition });
  }

  pin(spec: string): PinReference {
    const [reference, pinId] = splitPin(spec);
    return { componentId: this.idOf(reference) as string, pinId };
  }

  idOf(reference: string): string | null {
    return this.project.components.find((component) => component.reference === reference)?.id ?? null;
  }

  connect(from: string, to: string, kind: 'jumper' | 'contact', color?: string): void {
    this.session.dispatch({ type: 'connectivity/connect', from: this.pin(from), to: this.pin(to), kind, ...(color ? { color } : {}) });
  }

  /**
   * Pins that stand out of the breadboard on a part that is plugged into it (the four of an LCD interface board at
   * its end) are not reached by the layout: they get a wire to a free hole of their net.
   */
  mend(holes: ReadonlySet<string>): void {
    const board = this.idOf('BB1');
    const netOf = (pin: PinReference) => this.project.nets.find((net) => net.pins.some((entry) => entry.componentId === pin.componentId && entry.pinId === pin.pinId));
    for (const pins of Object.values(this.plan.nets)) {
      for (const spec of pins) {
        const own = netOf(this.pin(spec));
        const others = pins.filter((other) => other !== spec).map((other) => ({ spec: other, net: netOf(this.pin(other)) }));
        const target = others.find((other) => other.net && other.net !== own);
        if (!target || (own && others.some((other) => other.net === own))) continue;
        const taken = new Set(this.project.nets.flatMap((net) => net.pins.filter((pin) => pin.componentId === board).map((pin) => pin.pinId)));
        const beside = (target.net?.pins ?? [])
          .filter((pin) => pin.componentId === board)
          .flatMap(({ pinId }) => {
            const strip = /^([a-j])(\d+)$/.exec(pinId);
            if (strip) return [...((strip[1] as string) < 'f' ? 'abcde' : 'fghij')].map((row) => `${row}${strip[2]}`);
            const rail = /^(\D+)(\d+)$/.exec(pinId);
            return rail ? Array.from({ length: 63 }, (_, index) => `${rail[1]}${index + 1}`) : [];
          })
          .find((hole) => holes.has(hole) && !taken.has(hole));
        this.connect(spec, beside ? `BB1.${beside}` : target.spec, 'jumper');
      }
    }
  }

  finish(): Project {
    const { plan, session } = this;
    for (const [name, pins] of Object.entries(plan.nets)) {
      const first = pins[0];
      if (first === undefined) continue;
      const pin = this.pin(first);
      const net = this.project.nets.find((candidate) => candidate.pins.some((entry) => entry.componentId === pin.componentId && entry.pinId === pin.pinId));
      if (net) session.dispatch({ type: 'net/update', netId: net.id, patch: { name, class: name === plan.rails?.minus ? 'ground' : name === plan.rails?.plus ? 'power' : 'signal' } });
    }
    const settings = defaultSimulationSettings();
    for (const [reference, source] of Object.entries(plan.sketches ?? {})) {
      const id = this.idOf(reference);
      if (id) settings.sketches[id] = { name: 'program.ino', source };
    }
    plan.configure?.(settings, (reference) => this.idOf(reference));
    session.dispatch({ type: 'project/update-settings', simulation: { analysis: plan.analysis ?? 'interactive' } });
    session.dispatch({ type: 'extensions/set', key: SIMULATION_EXTENSION_KEY, value: JSON.parse(JSON.stringify(settings)) as never });
    return this.project;
  }
}

/** Joins pins that belong together, inside the parts as well. */
function netLookup(plan: CircuitPlan, footprints: ReadonlyMap<string, PartFootprint>): (reference: string, pin: string) => string {
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    for (let next = parent.get(root); next !== undefined && next !== root; next = parent.get(root)) root = next;
    return root;
  };
  for (const [reference, footprint] of footprints) {
    for (const group of footprint.internalGroups) for (const pin of group.slice(1)) parent.set(find(`${reference}.${pin}`), find(`${reference}.${group[0]}`));
  }
  const names = new Map<string, string>();
  for (const pins of Object.values(plan.nets)) {
    for (const spec of pins.slice(1)) parent.set(find(spec), find(pins[0] as string));
  }
  for (const [name, pins] of Object.entries(plan.nets)) if (pins[0]) names.set(find(pins[0]), name);
  return (reference, pin) => {
    const root = find(`${reference}.${pin}`);
    return names.get(root) ?? `~${root}`;
  };
}

function onBreadboard(plan: CircuitPlan, context: AssembleContext, footprints: ReadonlyMap<string, PartFootprint>, boardId: string): Project | null {
  const boardDefinition = context.resolve(boardId);
  if (!boardDefinition) return null;
  const parts: LayoutPart[] = [...footprints].map(([reference, footprint]) => ({ reference, footprint, onBoard: footprint.boardCompatible, zone: zoneOf(footprint) }));
  const layout = planLayout({ board: new BoardModel(boardDefinition), boardReference: 'BB1', parts, netOf: netLookup(plan, footprints), connected: new Set(Object.keys(plan.nets)), rails: plan.rails ?? {} });
  const bench = new Bench(plan, context);
  bench.add('BB1', boardDefinition, { x: 0, y: 0, z: 0 }, 0);
  for (const part of plan.parts) {
    const seat = layout.seats.find((entry) => entry.reference === part.reference);
    const footprint = footprints.get(part.reference);
    if (!seat || !footprint) return null;
    bench.add(part.reference, footprint.definition, seat.position, seat.rotation, part.parameters);
  }
  for (const seat of layout.seats) for (const contact of seat.contacts) bench.connect(`${seat.reference}.${contact.pinId}`, `BB1.${contact.hole}`, 'contact');
  for (const jumper of layout.jumpers) bench.connect(`${jumper.from.reference}.${jumper.from.pinId}`, `${jumper.to.reference}.${jumper.to.pinId}`, 'jumper', jumper.color);
  bench.mend(new Set(boardDefinition.pins.map((pin) => pin.id)));
  return bench.finish();
}

/** A grid of parts with a wire from pin to pin along every net. */
function onBench(plan: CircuitPlan, context: AssembleContext, footprints: ReadonlyMap<string, PartFootprint>): Project {
  const bench = new Bench(plan, context);
  const columns = Math.max(2, Math.ceil(Math.sqrt(plan.parts.length * 1.6)));
  let x = 0;
  let z = 0;
  let depth = 0;
  plan.parts.forEach((part, index) => {
    const footprint = footprints.get(part.reference);
    if (!footprint) return;
    const { width, depth: own } = footprint.definition.dimensions;
    if (index % columns === 0 && index > 0) {
      x = 0;
      z += depth + 25;
      depth = 0;
    }
    bench.add(part.reference, footprint.definition, { x: Math.round(x + width / 2), y: 0, z: Math.round(z) }, 0, part.parameters);
    x += width + 25;
    depth = Math.max(depth, own);
  });
  const colors = Object.values(WIRE_COLORS as Readonly<Record<string, unknown>>).flat().filter((color): color is string => typeof color === 'string');
  Object.values(plan.nets).forEach((pins, index) => {
    for (let at = 1; at < pins.length; at += 1) bench.connect(pins[at - 1] as string, pins[at] as string, 'jumper', colors[index % Math.max(1, colors.length)]);
  });
  return bench.finish();
}

/** The plan with only what can be built: known parts, existing pins, nets of at least two pins. */
export function checkPlan(plan: CircuitPlan, resolve: AssembleContext['resolve']): { plan: CircuitPlan; footprints: Map<string, PartFootprint>; dropped: string[] } {
  const footprints = new Map<string, PartFootprint>();
  const dropped: string[] = [];
  for (const part of plan.parts) {
    const definition = resolve(part.definitionId);
    if (definition && !footprints.has(part.reference)) footprints.set(part.reference, footprintOf(definition));
    else dropped.push(part.reference);
  }
  const used = new Set<string>();
  const nets: Record<string, string[]> = {};
  for (const [name, pins] of Object.entries(plan.nets)) {
    const kept = pins.flatMap((spec) => {
      const [reference, pinId] = splitPin(spec);
      const footprint = footprints.get(reference);
      const pin = footprint ? electricalPinOf(footprint.definition, pinId) : pinId;
      const full = `${reference}.${pin}`;
      if (!footprint?.electricalPins.includes(pin) || used.has(full)) {
        if (!footprint?.electricalPins.includes(pin)) dropped.push(spec);
        return [];
      }
      used.add(full);
      return [full];
    });
    if (kept.length > 1) nets[name] = kept;
  }
  return { plan: { ...plan, parts: plan.parts.filter((part) => footprints.has(part.reference)), nets }, footprints, dropped };
}

export function assembleCircuit(wanted: CircuitPlan, context: AssembleContext): { project: Project; dropped: string[] } {
  const { plan, footprints, dropped } = checkPlan(wanted, context.resolve);
  if ([...footprints.values()].some((footprint) => footprint.boardCompatible)) {
    for (const board of BOARDS) {
      try {
        const project = onBreadboard(plan, context, footprints, board);
        if (project) return { project, dropped };
      } catch {
        // No room on this board, or no way for a wire: the larger board, then the open bench.
      }
    }
  }
  return { project: onBench(plan, context, footprints), dropped };
}
