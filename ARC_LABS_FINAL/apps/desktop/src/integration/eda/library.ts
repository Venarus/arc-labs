/**
 * The component library of the application as @notreda/pcb-schematic sees it.
 *
 * The schematic and PCB editors have their own symbol library with their own pin names. The
 * application has one catalogue for every workspace — the component library with its pin
 * identifiers — so every part of that catalogue is registered here under its own identifier:
 *
 * - A part the library binds to a symbol of the editors gets a copy of that symbol whose pins
 *   carry the pin identifiers of the library (`pinMap` of the binding). Pin numbers stay those
 *   of the symbol: they are what the pads of the bound footprint are numbered with.
 * - A part without a bound symbol gets a generated block symbol with one pin per electrical pin.
 * - Breadboards, jumper wires and headers are registered as prototyping infrastructure: they
 *   are never drawn and never become footprints; what they connect is already in the nets.
 *
 * The result: a component has the same identifier, the same definition identifier and the same
 * pin identifiers in the 3D workspace, the schematic, the simulation and the PCB.
 *
 * Pin numbers
 * -----------
 * A pad of a footprint belongs to the pin with the same number. For the core library the number
 * is that of the bound symbol, whose footprint was drawn to match. A binding that says
 * `numbering: 'part'` (the expansion packages) turns this around: symbol pins - drawn or
 * generated - carry the pin numbers of the part itself, and so do the pads of its footprint.
 * That is what lets one generic transistor symbol serve parts whose emitter is pin 1 and parts
 * whose emitter is pin 3.
 *
 * Land patterns
 * -------------
 * A part may name a footprint the editors do not have: a land pattern its package brings. It
 * is looked up through the resolver the host passes, validated by the editors and registered
 * with them the first time a part that uses it is registered.
 */
import { electricalPinOf, readLibraryExtension, readPcbSchematicExtension, readSimulationExtension } from '@notreda/components';
import {
  boxUnit,
  createDefaultSymbolLibrary,
  validateFootprintDefinition,
  type BoxPinSpec,
  type ComponentDefinition as EdaDefinition,
  type FootprintDefinition,
  type ParameterDefinition as EdaParameter,
  type PcbSchematicModule,
  type PinElectricalType as EdaPinType,
  type SymbolDefinition,
  type SymbolLibrary,
} from '@notreda/pcb-schematic';
import type { ComponentDefinition, ParameterValue, PinElectricalType } from '@notreda/shared';

export { EDA_MODULE_ID } from './ids';

export interface EdaPart {
  /** Definition of the component library (shared contract). */
  core: ComponentDefinition;
  role: 'part' | 'prototyping';
  /** Definition registered with the editors; its identifier is the identifier of the library. */
  definition: EdaDefinition;
  /** Symbol drawn for the part; null for prototyping infrastructure. */
  symbol: SymbolDefinition | null;
  /** The symbol was generated because the library binds no symbol of the editors to this part. */
  generated: boolean;
  /** Pins the symbol draws (electrical pin identifiers of the library). */
  drawnPins: ReadonlySet<string>;
  /**
   * Electrical pin of the library -> the drawn pin that stands for it: the pin itself, or a
   * drawn pin it is permanently joined to inside the part (the second leg of a push button).
   * A pin that is missing here cannot be shown in the schematic.
   */
  drawnPinOf: ReadonlyMap<string, string>;
  /** Identifier of the parameter the value text is written from ("330 Ω"), if the part has one. */
  valueParameter: string | null;
}

const PIN_TYPES: Readonly<Record<PinElectricalType, EdaPinType>> = {
  passive: 'passive',
  input: 'input',
  output: 'output',
  bidirectional: 'bidirectional',
  'power-in': 'power_in',
  'power-out': 'power_out',
  // The editors have no separate ground type: a ground pin is a supply pin that takes its level from the net.
  ground: 'power_in',
  'open-collector': 'open_collector',
  'open-emitter': 'open_emitter',
  'tri-state': 'tri_state',
  analog: 'passive',
  'no-connect': 'no_connect',
};

/** Categories of the generated symbols in terms of the symbol panel of the editors. */
const CATEGORIES: Readonly<Record<string, string>> = {
  basic: 'switch',
  resistors: 'passive',
  capacitors: 'passive',
  diodes: 'diode',
  transistors: 'transistor',
  'integrated-circuits': 'ic',
  microcontrollers: 'mcu_board',
  sensors: 'sensor',
  motors: 'motor',
  displays: 'display',
  'power-sources': 'source',
  instruments: 'source',
  wires: 'connector',
  breadboards: 'prototyping',
};

/**
 * The parameter a schematic prints next to a symbol as "the value" of the part, by category of the
 * library: the resistance of a resistor, the capacitance of a capacitor, the inductance of a coil,
 * the nominal resistance of a thermistor or photoresistor, the voltage of a battery or supply.
 * Secondary quantities that merely carry the same unit - the internal resistance of a battery, the
 * contact resistance of a push button, the winding resistance of a motor, the capacitance of a
 * piezo element - are not the value of a part: such parts print their part number.
 */
const VALUE_PARAMETERS: Readonly<Record<string, readonly (readonly [id: string, unit: string])[]>> = {
  resistors: [['resistance', 'Ω']],
  capacitors: [['capacitance', 'F']],
  basic: [['inductance', 'H']],
  sensors: [
    ['resistanceAt25C', 'Ω'],
    ['resistanceAt10Lux', 'Ω'],
  ],
  'power-sources': [['voltage', 'V']],
  instruments: [['voltage', 'V']],
};
const SI_PREFIXES: readonly (readonly [number, string])[] = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];

/** "4,7 kΩ", "100 nF": the way a value is printed next to a schematic symbol. */
export function formatValue(value: number, unit: string): string {
  if (!Number.isFinite(value)) return '';
  if (value === 0) return `0 ${unit}`;
  const magnitude = Math.abs(value);
  const [factor, prefix] = SI_PREFIXES.find(([candidate]) => magnitude >= candidate * 0.9995) ?? (SI_PREFIXES[SI_PREFIXES.length - 1] as readonly [number, string]);
  const scaled = Number((value / factor).toPrecision(4));
  return `${String(scaled).replace('.', ',')} ${prefix}${unit}`;
}

/** Reads "4.7k", "4,7 kΩ", "100n", "2M2", "9 V"; NaN when the text is not a value. */
export function parseValue(text: string): number {
  const compact = text.trim().replace(/\s+/g, '').replace(/(ohm|Ω|F|H|V)$/i, '');
  const rkm = /^(\d+)([GMkKRmuµnp])(\d+)$/.exec(compact);
  const multiplier = (symbol: string): number => ({ G: 1e9, M: 1e6, k: 1e3, K: 1e3, R: 1, m: 1e-3, u: 1e-6, µ: 1e-6, n: 1e-9, p: 1e-12 })[symbol] ?? Number.NaN;
  if (rkm) return Number(`${rkm[1]}.${rkm[3]}`) * multiplier(rkm[2] as string);
  const plain = /^([+-]?\d*[.,]?\d+(?:e[+-]?\d+)?)([GMkKRmuµnp]?)$/i.exec(compact);
  if (!plain) return Number.NaN;
  const number = Number((plain[1] as string).replace(',', '.'));
  return plain[2] ? number * multiplier(plain[2]) : number;
}

/** The text printed as the value of a component in the schematic and in the bill of materials. */
export function valueText(part: EdaPart, parameters: Readonly<Record<string, ParameterValue>>): string {
  if (part.valueParameter !== null) {
    const parameter = part.core.parameters.find((candidate) => candidate.id === part.valueParameter);
    const value = parameters[part.valueParameter] ?? parameter?.default;
    if (typeof value === 'number') return formatValue(value, parameter?.unit ?? '');
  }
  return part.core.partNumber ?? '';
}

function toEdaParameters(definition: ComponentDefinition): EdaParameter[] {
  return definition.parameters.map((parameter): EdaParameter => {
    const type = parameter.kind === 'integer' ? 'number' : parameter.kind;
    const result: EdaParameter = { id: parameter.id, name: { tr: parameter.name.tr, en: parameter.name.en ?? parameter.name.tr }, type, default: parameter.default };
    if (parameter.unit) result.unit = parameter.unit;
    if (parameter.min !== undefined) result.min = parameter.min;
    if (parameter.max !== undefined) result.max = parameter.max;
    if (parameter.options) {
      result.options = parameter.options.map((option) => option.value);
      // The editors show an option by its name ("Kırmızı"), not by the value it stores ("#e0261c").
      const labels = parameter.options.filter((option) => option.label?.tr).map((option) => [String(option.value), { tr: option.label.tr, en: option.label.en ?? option.label.tr }] as const);
      if (labels.length > 0) result.optionLabels = Object.fromEntries(labels);
    }
    return result;
  });
}

/**
 * How early the lists of the editors show a part: the everyday parts of the core library come
 * before the variants of the expansion packages, parts that can be simulated first among them.
 */
function listPriority(definition: ComponentDefinition): number {
  const core = readLibraryExtension(definition)?.group === undefined;
  if (!core) return 0;
  return readSimulationExtension(definition)?.kind === 'model' ? 2 : 1;
}

interface ElectricalPin {
  id: string;
  name: string;
  /** Pin number of the part (the number printed in its documents). */
  number: string;
  type: EdaPinType;
}

/** Electrical pins of a definition in their order, each once (a pin with several contacts counts once). */
function electricalPins(definition: ComponentDefinition): ElectricalPin[] {
  const seen = new Set<string>();
  const pins: ElectricalPin[] = [];
  for (const pin of definition.pins) {
    const id = electricalPinOf(definition, pin.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const own = definition.pins.find((candidate) => candidate.id === id) ?? pin;
    pins.push({ id, name: own.name || id, number: own.number ?? '', type: PIN_TYPES[own.electricalType] ?? 'passive' });
  }
  return pins;
}

/** Longest pin name a block symbol prints inside its body. */
const BLOCK_PIN_NAME_LENGTH = 14;

/** Groups of electrical pins that are permanently joined inside the part. */
function internalGroups(definition: ComponentDefinition): string[][] {
  return (definition.internalConnections ?? [])
    .map((group) => [...new Set(group.map((pinId) => electricalPinOf(definition, pinId)))])
    .filter((group) => group.length > 1);
}

function drawnPinMap(definition: ComponentDefinition, drawn: ReadonlySet<string>): Map<string, string> {
  const map = new Map<string, string>([...drawn].map((pin) => [pin, pin]));
  for (const group of internalGroups(definition)) {
    const representative = group.find((pin) => drawn.has(pin));
    if (representative === undefined) continue;
    for (const pin of group) if (!map.has(pin)) map.set(pin, representative);
  }
  return map;
}

const localized = (definition: ComponentDefinition): { tr: string; en: string } => ({ tr: definition.name.tr, en: definition.name.en ?? definition.name.tr });
const symbolIdOf = (definitionId: string): string => `nl.${definitionId}`;

function valueParameterOf(definition: ComponentDefinition): string | null {
  for (const [id, unit] of VALUE_PARAMETERS[definition.category] ?? []) {
    if (definition.parameters.some((parameter) => parameter.id === id && parameter.kind === 'number' && parameter.unit === unit)) return id;
  }
  return null;
}

/**
 * A block symbol for a part the library binds no symbol to: one pin per electrical pin, left and right.
 *
 * With the numbers of the symbol the pins are counted in library order. With the numbers of the
 * part every pin carries its own number and the block is laid out like the package seen from
 * above: the first half down the left side, the second half up the right side.
 */
function generateSymbol(definition: ComponentDefinition, numbering: 'symbol' | 'part'): SymbolDefinition {
  const pins = electricalPins(definition);
  const ownNumbers = numbering === 'part';
  const specs = pins.map((pin, index): BoxPinSpec => {
    if (!ownNumbers) return [String(index + 1), pin.id, pin.type, pin.name.length <= BLOCK_PIN_NAME_LENGTH ? pin.name : pin.id];
    // The identifiers of such a part ("p7") say nothing; a long name is shortened instead.
    const name = pin.name.length <= BLOCK_PIN_NAME_LENGTH ? pin.name : `${pin.name.slice(0, BLOCK_PIN_NAME_LENGTH - 1)}…`;
    return [pin.number, pin.id, pin.type, name];
  });
  const half = Math.ceil(specs.length / 2);
  const label = (definition.partNumber ?? definition.name.tr).slice(0, 18);
  return {
    id: symbolIdOf(definition.id),
    componentDefinitionId: definition.id,
    name: localized(definition),
    category: CATEGORIES[definition.category] ?? 'ic',
    referencePrefix: definition.referencePrefix,
    units: [boxUnit({ left: specs.slice(0, half), right: ownNumbers ? specs.slice(half).reverse() : specs.slice(half), label })],
    parameters: toEdaParameters(definition),
    defaultValue: '',
    keywords: [definition.id, ...(definition.tags ?? [])],
    verification: {
      status: 'generic',
      sources: [],
      note: ownNumbers
        ? 'Generated block symbol: pins, pin names and pin numbers come from the component library.'
        : 'Generated block symbol: pins and pin names come from the component library; pin numbers count the pins in library order.',
    },
  };
}

let builtinSymbols: SymbolLibrary | null = null;

/** Builds what is registered with the editors for one definition of the component library. */
export function createEdaPart(definition: ComponentDefinition): EdaPart {
  const extension = readPcbSchematicExtension(definition);
  const valueParameter = valueParameterOf(definition);
  if (extension?.role === 'prototyping') {
    return {
      core: definition,
      role: 'prototyping',
      definition: { id: definition.id, name: localized(definition), category: 'prototyping', role: 'prototyping', referencePrefix: definition.referencePrefix, pins: [] },
      symbol: null,
      generated: false,
      drawnPins: new Set(),
      drawnPinOf: new Map(),
      valueParameter: null,
    };
  }

  builtinSymbols ??= createDefaultSymbolLibrary();
  const source = extension?.symbolId ? builtinSymbols.getSymbol(extension.symbolId) : undefined;
  const numbering = extension?.numbering === 'part' ? 'part' : 'symbol';
  let symbol: SymbolDefinition;
  if (source && extension?.pinMap) {
    const pinMap = extension.pinMap;
    // With the numbers of the part, a pin of the symbol takes the number of the pin it stands for.
    const partNumbers = numbering === 'part' ? new Map(electricalPins(definition).map((pin) => [pin.id, pin.number])) : null;
    symbol = {
      ...source,
      id: symbolIdOf(definition.id),
      componentDefinitionId: definition.id,
      name: localized(definition),
      referencePrefix: definition.referencePrefix,
      parameters: toEdaParameters(definition),
      defaultValue: '',
      keywords: [...new Set([...source.keywords, definition.id, ...(definition.tags ?? [])])],
      units: source.units.map((unit) => ({
        ...unit,
        pins: unit.pins.map((pin) => {
          const id = pinMap[pin.id] ?? pin.id;
          const number = partNumbers?.get(id);
          return { ...pin, id, ...(number ? { number } : {}) };
        }),
      })),
    };
  } else {
    symbol = generateSymbol(definition, numbering);
  }
  const priority = listPriority(definition);
  if (priority > 0) symbol.priority = priority;

  const symbolPins = symbol.units.flatMap((unit) => unit.pins);
  const libraryPins = new Set(electricalPins(definition).map((pin) => pin.id));
  const drawn = new Set(symbolPins.map((pin) => pin.id).filter((id) => libraryPins.has(id)));
  const part: EdaPart = {
    core: definition,
    role: 'part',
    symbol,
    generated: !source,
    drawnPins: drawn,
    drawnPinOf: drawnPinMap(definition, drawn),
    valueParameter,
    definition: {
      id: definition.id,
      name: localized(definition),
      category: symbol.category,
      role: 'part',
      referencePrefix: definition.referencePrefix,
      pins: symbolPins.map((pin) => ({ id: pin.id, name: pin.name, number: pin.number, electricalType: pin.electricalType, ...(pin.required === false ? { required: false } : {}) })),
      parameters: symbol.parameters,
      symbolId: symbol.id,
      footprintIds: extension?.footprintId ? [extension.footprintId] : [],
      ...(extension?.footprintId ? { defaultFootprintId: extension.footprintId } : {}),
      ...(definition.assets.model ? { modelPath: definition.assets.model } : {}),
      ...(definition.description ? { description: { tr: definition.description.tr, en: definition.description.en ?? definition.description.tr } } : {}),
    },
  };
  part.definition.defaultValue = valueText(part, {});
  return part;
}

/** Looks up a land pattern the editors do not have themselves (one an expansion package brings). */
export type FootprintResolver = (footprintId: string) => unknown;

export interface EdaLibraryOptions {
  resolveFootprint?: FootprintResolver;
  /** A land pattern a part names cannot be used: the part is offered without a footprint. */
  onUnusableFootprint?(report: { definitionId: string; footprintId: string; reason: string }): void;
}

/**
 * The parts registered with one instance of the editors. Definitions are registered when they
 * are first needed and again when the library delivers a changed definition.
 */
export class EdaLibrary {
  private readonly parts = new Map<string, EdaPart>();
  /** Parts whose land patterns were looked up and registered. */
  private readonly provided = new Set<string>();
  /** Parts that were registered without a footprint they name. */
  private readonly incomplete = new Set<string>();

  constructor(
    private readonly module: Pick<PcbSchematicModule, 'registerSymbol' | 'registerComponentDefinition'> & Partial<Pick<PcbSchematicModule, 'registerFootprint' | 'footprints'>>,
    private readonly options: EdaLibraryOptions = {},
  ) {}

  /**
   * Registers the definition (once per definition object) and returns what was registered.
   *
   * A part that is `used` by the project also gets the land patterns it names registered. A part
   * that is merely `offered` in the component list does not: the editors would otherwise carry
   * hundreds of land patterns nobody placed, and offer each of them as an alternative footprint
   * for every part with the same pad numbers.
   */
  register(definition: ComponentDefinition, use: 'used' | 'offered' = 'used'): EdaPart {
    let part = this.parts.get(definition.id);
    if (!part || part.core !== definition) {
      part = createEdaPart(definition);
      if (part.symbol) this.module.registerSymbol(part.symbol);
      this.module.registerComponentDefinition(part.definition);
      this.parts.set(definition.id, part);
      this.provided.delete(definition.id);
      this.incomplete.delete(definition.id);
    }
    if (use === 'used' && !this.provided.has(definition.id)) {
      this.provided.add(definition.id);
      this.provideFootprints(part);
    }
    return part;
  }

  /**
   * Makes sure the editors know every footprint the part names. One they do not have is asked
   * for from the resolver and registered; one that cannot be found or does not validate is
   * taken off the part, so the editors ask for a footprint instead of placing a broken one.
   */
  private provideFootprints(part: EdaPart): void {
    const footprints = this.module.footprints;
    const wanted = part.definition.footprintIds ?? [];
    if (!footprints || !this.module.registerFootprint || wanted.length === 0) return;
    const usable: string[] = [];
    for (const footprintId of wanted) {
      if (footprints.has(footprintId)) {
        usable.push(footprintId);
        continue;
      }
      const candidate = this.options.resolveFootprint?.(footprintId) as FootprintDefinition | undefined;
      const problem = candidate === undefined ? 'not found' : validateFootprintDefinition(candidate)[0];
      if (candidate !== undefined && problem === undefined && candidate.id === footprintId) {
        this.module.registerFootprint(candidate);
        usable.push(footprintId);
        continue;
      }
      const reason = typeof problem === 'string' ? problem : problem ? `${problem.path} ${problem.message}`.trim() : 'identifier mismatch';
      this.options.onUnusableFootprint?.({ definitionId: part.core.id, footprintId, reason });
    }
    if (usable.length === wanted.length) return;
    this.incomplete.add(part.core.id);
    part.definition.footprintIds = usable;
    if (part.definition.defaultFootprintId !== undefined && !usable.includes(part.definition.defaultFootprintId)) {
      if (usable[0] !== undefined) part.definition.defaultFootprintId = usable[0];
      else delete part.definition.defaultFootprintId;
    }
  }

  /**
   * The land patterns the host knows may have changed (an expansion package arrived): parts that
   * were registered without their footprint are registered again when they are next used.
   */
  retryFootprints(): void {
    for (const definitionId of this.incomplete) {
      this.parts.delete(definitionId);
      this.provided.delete(definitionId);
    }
    this.incomplete.clear();
  }

  get(definitionId: string): EdaPart | undefined {
    return this.parts.get(definitionId);
  }

  list(): EdaPart[] {
    return [...this.parts.values()];
  }
}
