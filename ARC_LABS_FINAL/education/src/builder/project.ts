/**
 * Recipe -> project of the application.
 *
 * The project is made with the commands of the core, like every project of the application:
 * components of the library with their default parameters, contacts between legs and breadboard
 * holes, jumper wires, the settings of the simulation workspace. Afterwards the nets the core
 * computed are compared with the nets of the recipe - pin for pin. A layout that connects
 * anything else than the recipe says is refused.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { electricalPinOf } from '@notreda/components';
import type { ParameterValue, PinReference, SimulationAnalysisType } from '@notreda/shared';
import { defaultSimulationSettings, SIMULATION_EXTENSION_KEY, type SimulationSettings } from '../../../apps/desktop/src/integration/simulation/settings';
import { Lab } from '../../../tests/support/lab';
import { workspaceRoot } from '../../../tests/support/library';
import { BoardModel } from './breadboard';
import { footprintOf, type PartFootprint } from './geometry';
import { planLayout, type LayoutPart, type LayoutPlan } from './layout';
import type { AnalysisChoice, CircuitRecipe } from './types';

export const BOARD_REFERENCE = 'BB1';
const BOARDS = { half: 'breadboard-half-400', full: 'breadboard-full-830' } as const;
/** Temperature of a new project of the application (27 °C); the hand calculations use the same. */
export const DEFAULT_CELSIUS = 27;

export class RecipeError extends Error {}

export interface BuiltCircuit {
  recipe: CircuitRecipe;
  lab: Lab;
  plan: LayoutPlan;
  footprints: ReadonlyMap<string, PartFootprint>;
  settings: SimulationSettings;
  /** Analysis type the project is saved with. */
  analysisType: SimulationAnalysisType;
  /** A pin of the recipe ("R1.1") as a pin reference of the project. */
  pin(spec: string): PinReference;
}

const ANALYSIS_TYPE: Readonly<Record<AnalysisChoice['type'], SimulationAnalysisType>> = {
  dc: 'dc-operating-point',
  interactive: 'interactive',
  transient: 'transient',
  ac: 'ac-sweep',
  'dc-sweep': 'dc-sweep',
};

function splitPin(spec: string): [string, string] {
  const separator = spec.indexOf('.');
  if (separator <= 0 || separator === spec.length - 1) throw new RecipeError(`Pin "${spec}" must be written as "reference.pin"`);
  return [spec.slice(0, separator), spec.slice(separator + 1)];
}

/** Zone of a bench part by what it is. */
function zoneOf(footprint: PartFootprint): LayoutPart['zone'] {
  const { category, id } = footprint.definition;
  // Bench instruments stand behind the board, their front panels towards it.
  if (category === 'instruments') return 'back';
  if (category === 'power-sources' || category === 'microcontrollers') return 'left';
  // What the hand operates is in front of the board.
  if (/^(switch|potentiometer|encoder|button)-/.test(id) || /\.(mts|kcd|rv|pot)/.test(id)) return 'front';
  return 'right';
}

/** Applies the analysis of a recipe to the settings of the simulation workspace. */
export function applyAnalysis(settings: SimulationSettings, analysis: AnalysisChoice, pin: (spec: string) => PinReference, componentId: (reference: string) => string): void {
  switch (analysis.type) {
    case 'transient':
      settings.analysis.transient = { stopTime: analysis.stopTime, timeStep: analysis.timeStep, start: analysis.start ?? 'operating-point' };
      break;
    case 'ac':
      settings.analysis.ac = {
        startFrequency: analysis.from,
        stopFrequency: analysis.to,
        pointsPerDecade: analysis.pointsPerDecade ?? 20,
        inputComponentId: analysis.input === 'generator' ? null : componentId(analysis.input),
        output: pin(analysis.output),
      };
      break;
    case 'dc-sweep':
      settings.analysis.dcSweep = { sourceComponentId: componentId(analysis.source), start: analysis.from, stop: analysis.to, step: analysis.step };
      break;
    case 'interactive':
      if (analysis.timeStep !== undefined) settings.analysis.interactive = { ...settings.analysis.interactive, timeStep: analysis.timeStep };
      break;
    case 'dc':
      break;
  }
}

export async function buildCircuit(recipe: CircuitRecipe): Promise<BuiltCircuit> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(recipe.id)) throw new RecipeError(`"${recipe.id}" is not a usable identifier`);
  const lab = await Lab.create(recipe.title, { expansions: true });
  const fail = (message: string): never => {
    throw new RecipeError(`${recipe.id}: ${message}`);
  };

  // Parts and their geometry.
  const footprints = new Map<string, PartFootprint>();
  for (const [reference, part] of Object.entries(recipe.parts)) {
    const definition = lab.library.definitions.get(part.type);
    if (!definition) return fail(`the library has no component "${part.type}" (${reference})`);
    if (!new RegExp(`^${definition.referencePrefix}\\d+$`).test(reference)) return fail(`${reference} is a ${part.type}; its designator must be ${definition.referencePrefix}<number>`);
    for (const parameterId of Object.keys(part.parameters ?? {})) {
      if (!definition.parameters.some((parameter) => parameter.id === parameterId)) fail(`${reference} (${part.type}) has no parameter "${parameterId}"`);
    }
    footprints.set(reference, footprintOf(definition));
  }

  // Nets: every pin in at most one net, pins a part joins itself in the same net.
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== undefined && parent.get(root) !== root) root = parent.get(root) as string;
    parent.set(key, root);
    return root;
  };
  const union = (a: string, b: string): void => {
    parent.set(find(a), find(b));
  };
  for (const [reference, footprint] of footprints) {
    for (const pin of footprint.electricalPins) parent.set(`${reference}.${pin}`, `${reference}.${pin}`);
    for (const group of footprint.internalGroups) for (const pin of group.slice(1)) union(`${reference}.${group[0]}`, `${reference}.${pin}`);
  }
  const seen = new Set<string>();
  const nameOfRoot = new Map<string, string>();
  for (const [name, pins] of Object.entries(recipe.nets)) {
    if (pins.length < 2) fail(`net "${name}" joins fewer than two pins`);
    for (const spec of pins) {
      const [reference, pinId] = splitPin(spec);
      const footprint = footprints.get(reference);
      if (!footprint) return fail(`net "${name}" names "${spec}", but there is no part ${reference}`);
      if (!footprint.electricalPins.includes(pinId)) return fail(`net "${name}" names "${spec}"; ${footprint.definition.id} has the pins ${footprint.electricalPins.join(', ')}`);
      if (seen.has(spec)) fail(`pin ${spec} is in two nets`);
      seen.add(spec);
      union(spec, pins[0] as string);
    }
  }
  for (const [name, pins] of Object.entries(recipe.nets)) {
    const root = find(pins[0] as string);
    const known = nameOfRoot.get(root);
    if (known !== undefined && known !== name) fail(`nets "${known}" and "${name}" are joined inside a part`);
    nameOfRoot.set(root, name);
  }
  const netOf = (reference: string, electricalPin: string): string => {
    const root = find(`${reference}.${electricalPin}`);
    return nameOfRoot.get(root) ?? `~${root}`;
  };
  const connected = new Set(Object.keys(recipe.nets));
  for (const railNet of [recipe.rails?.plus, recipe.rails?.minus]) {
    if (railNet !== undefined && !connected.has(railNet)) fail(`the rail net "${railNet}" is not a net of the circuit`);
  }

  // The breadboard in the middle of the bench, the parts on and around it.
  const boardDefinition = lab.library.get(BOARDS[recipe.board ?? 'half']);
  lab.add(boardDefinition.id, { reference: BOARD_REFERENCE, position: { x: 0, y: 0, z: 0 } });
  const board = new BoardModel(boardDefinition);
  const parts: LayoutPart[] = [...footprints].map(([reference, footprint]) => ({
    reference,
    footprint,
    onBoard: footprint.boardCompatible && recipe.parts[reference]?.place !== 'bench',
    zone: zoneOf(footprint),
  }));
  for (const part of parts) {
    if (recipe.parts[part.reference]?.place === 'board' && !part.onBoard) fail(`${part.reference} (${part.footprint.definition.id}) does not fit a breadboard`);
  }
  const plan = planLayout({ board, boardReference: BOARD_REFERENCE, parts, netOf, connected, rails: recipe.rails ?? {} });

  for (const [reference, part] of Object.entries(recipe.parts)) {
    const seat = plan.seats.find((entry) => entry.reference === reference);
    if (!seat) return fail(`${reference} was not placed`);
    lab.add(part.type, {
      reference,
      position: seat.position,
      rotation: { x: 0, y: seat.rotation, z: 0 },
      parameters: part.parameters ?? {},
    });
  }
  for (const seat of plan.seats) {
    for (const contact of seat.contacts) lab.plug(`${seat.reference}.${contact.pinId}`, `${BOARD_REFERENCE}.${contact.hole}`);
  }
  const reference = (endpoint: { reference: string; pinId: string }): PinReference => ({ componentId: lab.component(endpoint.reference).id, pinId: endpoint.pinId });
  for (const jumper of plan.jumpers) {
    lab.session.dispatch({ type: 'connectivity/connect', from: reference(jumper.from), to: reference(jumper.to), kind: 'jumper', color: jumper.color });
  }

  // The nets of the project against the nets of the recipe. Pins a part joins itself (IOREF and
  // 5 V of an Arduino) count as one pin: the project lists only the pin a wire ends at.
  const joined = new Map<string, string>();
  for (const [partReference, footprint] of footprints) {
    for (const group of footprint.internalGroups) for (const pin of group) joined.set(`${partReference}.${pin}`, `${partReference}.${group[0]}`);
  }
  const one = (pin: string): string => joined.get(pin) ?? pin;
  const expected = new Map<string, string[]>();
  for (const [partReference, footprint] of footprints) {
    for (const pin of footprint.electricalPins) {
      const net = netOf(partReference, pin);
      if (!connected.has(net)) continue;
      const list = expected.get(net) ?? [];
      list.push(one(`${partReference}.${pin}`));
      expected.set(net, list);
    }
  }
  const expectedGroups = [...expected.values()].map((pins) => [...new Set(pins)].sort().join(' ')).sort();
  const boardId = lab.component(BOARD_REFERENCE).id;
  const referenceOf = new Map(lab.project.components.map((component) => [component.id, component.reference]));
  // Nets of the project that meet in a part (a wire on IOREF, another on 5 V) are one net.
  const merged: Set<string>[] = [];
  for (const net of lab.project.nets) {
    const pins = new Set<string>();
    for (const pin of net.pins) {
      if (pin.componentId === boardId) continue;
      const partReference = referenceOf.get(pin.componentId) as string;
      const footprint = footprints.get(partReference) as PartFootprint;
      pins.add(one(`${partReference}.${electricalPinOf(footprint.definition, pin.pinId)}`));
    }
    const touching = merged.filter((group) => [...pins].some((pin) => group.has(pin)));
    for (const group of touching) {
      for (const pin of group) pins.add(pin);
      merged.splice(merged.indexOf(group), 1);
    }
    merged.push(pins);
  }
  const actualGroups = merged.filter((pins) => pins.size >= 2).map((pins) => [...pins].sort().join(' '));
  actualGroups.sort();
  if (JSON.stringify(actualGroups) !== JSON.stringify(expectedGroups)) {
    const missing = expectedGroups.filter((group) => !actualGroups.includes(group));
    const extra = actualGroups.filter((group) => !expectedGroups.includes(group));
    fail(`the layout does not realise the nets of the recipe. Expected but not built: ${JSON.stringify(missing)}; built instead: ${JSON.stringify(extra)}`);
  }

  // The nets carry the names of the recipe; the net of the ground pin is the reference of the circuit.
  const [groundReference, groundPin] = splitPin(recipe.ground);
  if (!footprints.has(groundReference)) fail(`the ground pin "${recipe.ground}" names no part of the circuit`);
  const groundNet = netOf(groundReference, groundPin);
  if (!connected.has(groundNet)) fail(`the ground pin "${recipe.ground}" is not connected`);
  for (const net of [...lab.project.nets]) {
    const member = net.pins.find((candidate) => candidate.componentId !== boardId);
    if (!member) continue;
    const partReference = referenceOf.get(member.componentId) as string;
    const name = netOf(partReference, electricalPinOf((footprints.get(partReference) as PartFootprint).definition, member.pinId));
    if (!connected.has(name)) continue;
    const netClass = name === groundNet ? 'ground' : name === recipe.rails?.plus ? 'power' : 'signal';
    lab.session.dispatch({ type: 'net/update', netId: net.id, patch: { name, class: netClass } });
  }

  const pin = (spec: string): PinReference => {
    const [partReference, pinId] = splitPin(spec);
    if (!footprints.has(partReference)) fail(`"${spec}": there is no part ${partReference}`);
    if (!(footprints.get(partReference) as PartFootprint).electricalPins.includes(pinId)) fail(`"${spec}": the part has no such pin`);
    return { componentId: lab.component(partReference).id, pinId };
  };
  const componentId = (partReference: string): string => {
    if (!footprints.has(partReference)) fail(`there is no part ${partReference}`);
    return lab.component(partReference).id;
  };

  // What the simulation workspace is opened with.
  const settings = defaultSimulationSettings();
  applyAnalysis(settings, recipe.analysis, pin, componentId);
  const instruments = recipe.instruments ?? {};
  if (instruments.multimeter) {
    settings.instruments.multimeter = { mode: instruments.multimeter.mode, positive: pin(instruments.multimeter.plus), negative: pin(instruments.multimeter.minus) };
  }
  if (instruments.oscilloscope) {
    if (instruments.oscilloscope.length > settings.instruments.oscilloscope.channels.length) fail('the oscilloscope has four channels');
    settings.instruments.oscilloscope.channels = settings.instruments.oscilloscope.channels.map((channel, index) => {
      const spec = instruments.oscilloscope?.[index];
      return spec ? { ...channel, enabled: true, pin: pin(spec) } : { ...channel, enabled: false };
    });
  }
  if (instruments.logicAnalyzer) settings.instruments.logicAnalyzer = { channels: instruments.logicAnalyzer.map(pin) };
  if (instruments.functionGenerator) {
    const generator = instruments.functionGenerator;
    settings.instruments.functionGenerator = {
      enabled: true,
      waveform: generator.waveform,
      frequency: generator.frequency,
      amplitude: generator.amplitude,
      offset: generator.offset ?? 0,
      dutyCycle: generator.dutyCycle ?? 0.5,
      positive: pin(generator.plus),
      negative: pin(generator.minus),
    };
  }
  for (const [boardReferenceOfProgram, programId] of Object.entries(recipe.firmware ?? {})) {
    if (!/^[a-z0-9-]+$/.test(programId)) fail(`"${programId}" is not a program identifier`);
    const hex = readFileSync(path.join(workspaceRoot, 'examples', 'firmware', `${programId}.hex`), 'utf8');
    settings.firmware[componentId(boardReferenceOfProgram)] = { name: `${programId}.hex`, hex };
  }
  for (const [boardReferenceOfSketch, source] of Object.entries(recipe.sketch ?? {})) {
    settings.sketches[componentId(boardReferenceOfSketch)] = { name: `${recipe.id}.ino`, source };
  }
  const analysisType = ANALYSIS_TYPE[recipe.analysis.type];
  lab.session.dispatch({ type: 'project/update-settings', simulation: { analysis: analysisType, temperature: (recipe.temperature ?? DEFAULT_CELSIUS) + 273.15 } });
  lab.session.dispatch({ type: 'extensions/set', key: SIMULATION_EXTENSION_KEY, value: JSON.parse(JSON.stringify(settings)) as unknown });
  lab.session.dispatch({ type: 'project/set-description', description: recipe.summary });

  // The ground pin of the checks must exist.
  pin(recipe.ground);
  return { recipe, lab, plan, footprints, settings, analysisType, pin };
}

export type { ParameterValue };
