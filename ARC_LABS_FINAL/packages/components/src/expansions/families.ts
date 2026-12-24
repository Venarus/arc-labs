/**
 * Family models for expansion packages.
 *
 * The core library binds every component to its simulation model by hand. An expansion package brings
 * thousands of parts and no simulation bindings at all; without help each of them would be a part the
 * simulation skips. Most of them, though, belong to families that behave alike: every NPN transistor
 * is the same device with other numbers, every quad two-input gate has the same truth table. This
 * module recognises the family of a part from what the package says about it - its group, its pin
 * names, its part number, its values - and writes the binding the hand-written table would contain.
 *
 * What a derived binding claims is limited on purpose:
 *
 *  - the MODEL is a family model of @notreda/simulation, validated against its own tests;
 *  - the PINS are matched by the pin names of the part (base, emitter, 1A, ~CLR ...). A part whose pin
 *    names do not identify every pin the model needs gets no binding;
 *  - the VALUES (gain, on-resistance, output voltage ...) are those the package gives. The package
 *    marks its technical data as not yet verified, so every derived binding carries that statement
 *    in its note, and the application shows the part as simulated with unverified data.
 *
 * A part the rules do not recognise stays without a model and is reported as unsupported; nothing
 * here turns an unknown part into a wire or an open circuit.
 */
import { MOTOR_DATA, motorConstants } from './motors.js';
import type { LocalizedNote, SimulationBinding, SimulationModelBinding, ValueTransform } from '../bindings/types.js';
import type { ComponentDefinition, ElectricalParameter, ParameterValue } from '../shared/types.js';
import { DEVICE_INPUTS, DEVICE_TABLES, displayFace, pinKey, type DeviceRow, type DisplayFace } from './devices/index.js';

/** What this module needs to know about a model of the simulation engine. */
export interface FamilyModelInfo {
  modelId: string;
  pins: readonly { id: string; aliases?: readonly string[] }[];
  /** Name of every parameter and, where the engine states them, its type and the range it accepts. */
  parameters: readonly { name: string; type?: string; min?: number; max?: number; exclusiveMin?: boolean; values?: readonly string[] }[];
}

/** Looks a model up by its ID (the model registry of @notreda/simulation, or its catalog document). */
export type FamilyModelLookup = (modelId: string) => FamilyModelInfo | undefined;

export interface FamilyDerivation {
  /** Family the part was recognised as: "bjt", "logic-gate", "linear-regulator" ... */
  family: string;
  simulation: SimulationBinding;
  /**
   * Where the values the model receives come from. "package": the package's own (unverified) data,
   * the usual case of a family binding. "datasheet": a part-specific rule whose model values were
   * taken from the manufacturer's datasheet (see the binding's note for the document and for what was
   * and was not compared).
   */
  partData: 'package' | 'datasheet';
  /** Parameters the family adds to the part: the state of a control, the selectable value of a series part. */
  addedParameters: ElectricalParameter[];
  /** Characteristic values of the part the user may edit because the part stands for a series. */
  promotedParameters: string[];
  /**
   * Materials of the model that shine with the brightness the simulation reports (the body of an
   * LED), each with the colour of its light. Empty for a family without light.
   */
  lightEmitters: { material: string; colour: string }[];
  /**
   * Pins that are one node inside the part (the four drain pins of an SO-8 transistor, the ground
   * pins of a module) where the package does not say so. Library pin IDs.
   */
  joinedPins: string[][];
  /** What the 3D model shows of the picture the simulation reports; null for a part that shows none. */
  face: DisplayFace | null;
}

/** A thing the rules got wrong about a part: a programming error, reported by the library tests. */
export class FamilyRuleError extends Error {}

const UNVERIFIED: LocalizedNote = {
  tr: 'Aile modeli: parça, ailesinin genel modeliyle benzetilir. Genişleme paketinin teknik verileri henüz doğrulanmamıştır; değerler paketin verdiği tipik büyüklüklerdir.',
  en: 'Family model: the part is simulated with the generic model of its family. The technical data of the expansion package is not yet verified; values are the typical figures the package gives.',
};

function note(detail?: string): LocalizedNote {
  return detail ? { tr: `${UNVERIFIED.tr} ${detail}`, en: UNVERIFIED.en as string } : UNVERIFIED;
}

/**
 * Note of a part-specific rule whose model values come from the manufacturer's datasheet. States the
 * document, whether the pin mapping was compared with it, and that the rest of the package's data
 * (dimensions, other values) is still unverified.
 */
function datasheetNote(source: string, pinoutVerified: boolean, detail?: string): LocalizedNote {
  const pins = pinoutVerified
    ? 'Bacak işlevleri bu belgenin bacak tablosuyla karşılaştırılmıştır.'
    : 'Bacak numaraları bu belgeyle karşılaştırılamamıştır (bacak çizimi yalnızca resim olarak verilir); model bacakları işlev adlarıyla eşlenir.';
  const pinsEn = pinoutVerified
    ? 'Pin functions were compared with the pin table of that document.'
    : 'Pin numbers could not be compared with that document (its pin drawing is an image only); model pins are matched by function name.';
  return {
    tr: `Parçaya özgü model: modelin değerleri üretici veri sayfasındandır (${source}). ${pins} Genişleme paketinin diğer verileri (ölçüler) doğrulanmamıştır.${detail ? ` ${detail}` : ''}`,
    en: `Part-specific model: the model's values come from the manufacturer's datasheet (${source}). ${pinsEn} The other data of the expansion package (dimensions) is not verified.`,
  };
}

/* ------------------------------------------------------------------ the part as the rules see it */

class Part {
  readonly definition: ComponentDefinition;
  readonly group: string;
  /** Name of the part in its package: "ntc.dsc.6n136.dip-8" -> "6n136". */
  readonly slug: string;
  /** Part number in upper case without spaces ("74HC00", "LM317T"); empty when the package gives none. */
  readonly number: string;
  /** English name in lower case, for the words the package uses ("schmitt", "open-drain"). */
  readonly title: string;
  /** Pins that carry a signal: no-connect pins are left out. */
  readonly pins: readonly { id: string; name: string }[];
  private readonly values = new Map<string, ElectricalParameter>();

  constructor(definition: ComponentDefinition) {
    this.definition = definition;
    this.group = definition.classification?.group?.id ?? '';
    this.slug = definition.id.split('.')[2] ?? '';
    this.number = (definition.variant.partNumber ?? '').toUpperCase().replace(/\s+/g, '');
    this.title = (definition.names.en ?? definition.names.tr).toLowerCase();
    this.pins = definition.pins.filter((pin) => !/^(NC|DNC)(_\d+)?$/i.test(pin.name)).map((pin) => ({ id: pin.id, name: pin.name }));
    for (const parameter of definition.electrical.parameters) this.values.set(parameter.id, parameter);
  }

  /** ID of the pin with exactly this name (the first, when several share it). */
  pin(name: string): string | undefined {
    return this.pins.find((pin) => pin.name === name)?.id;
  }

  /** ID of the first pin whose name is one of the given names. */
  anyPin(...names: string[]): string | undefined {
    for (const name of names) {
      const found = this.pin(name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  has(parameterId: string): boolean {
    return this.values.has(parameterId);
  }

  parameter(parameterId: string): ElectricalParameter | undefined {
    return this.values.get(parameterId);
  }

  /** Numeric default of a parameter of the part; undefined when it has none or it is not a finite number. */
  value(parameterId: string): number | undefined {
    const value = this.values.get(parameterId)?.default;
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }

  /** The names of all signal pins, in pin order, joined by a space. */
  get signature(): string {
    return this.pins.map((pin) => pin.name).join(' ');
  }
}

/** What a rule returns: the model, the pins by NAME of the part's pins (or by ID with `ids`), the values. */
interface Draft {
  family: string;
  modelId: string;
  /** Model pin -> library pin ID. */
  pinMap: Record<string, string>;
  parameters?: Record<string, string>;
  fixed?: Record<string, string | number | boolean>;
  environment?: Record<string, string>;
  /** Library parameter -> 'number' where a choice list ("0.001", "0.002" ...) sets a numeric value of the model. */
  transforms?: Record<string, ValueTransform>;
  ratings?: Record<string, string>;
  detail?: string;
  add?: ElectricalParameter[];
  promote?: string[];
  /** The part gives light: the LED material of its model shines (see `lightEmitters`). */
  light?: boolean;
  /**
   * A part-specific rule: the model's values come from this manufacturer document, not from the
   * package. `pinoutVerified` says whether the pin table of the document was compared.
   */
  datasheet?: { source: string; pinoutVerified: boolean };
  /** Pins of the part that are one node inside the package (library pin IDs). */
  joinedPins?: string[][];
}

type RuleResult = Draft | 'connectivity' | null;
type Rule = (part: Part) => RuleResult;

/** Model pin -> library pin NAME (or alternatives). Returns null when a name is missing on the part. */
function byName(part: Part, names: Record<string, string | readonly string[]>): Record<string, string> | null {
  const pinMap: Record<string, string> = {};
  for (const [modelPin, wanted] of Object.entries(names)) {
    const id = typeof wanted === 'string' ? part.pin(wanted) : part.anyPin(...wanted);
    if (id === undefined) return null;
    pinMap[modelPin] = id;
  }
  return pinMap;
}

/** A parameter the family adds to a part. */
function added(
  id: string,
  name: { tr: string; en: string },
  value: ParameterValue,
  options: { unit?: string; unitSymbol?: string; min?: number; max?: number; choices?: ParameterValue[]; note?: string } = {},
): ElectricalParameter {
  return {
    id,
    name,
    unit: options.unit ?? null,
    unitSymbol: options.unitSymbol ?? '',
    valueType: typeof value === 'boolean' ? 'boolean' : options.choices ? 'enum' : 'number',
    default: value,
    min: options.min ?? null,
    max: options.max ?? null,
    options: options.choices ?? null,
    kind: 'configurable',
    source: 'generic-default',
    editable: true,
    noteTr: options.note ?? null,
  };
}

/** Ratings of the part by the names the package uses, for the limit warnings of the simulation. */
function ratings(part: Part, fields: Record<string, readonly string[]>): Record<string, string> | undefined {
  const result: Record<string, string> = {};
  for (const [field, candidates] of Object.entries(fields)) {
    const found = candidates.find((candidate) => part.value(candidate) !== undefined && (part.value(candidate) as number) > 0);
    if (found !== undefined) result[field] = found;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

const THERMAL_VOLTAGE = 0.025852;

/* ------------------------------------------------------------------ passives */

const CONNECTIVITY_GROUPS = new Set([
  'pin-headers', 'socket-headers', 'wire-to-board-connectors', 'ic-sockets', 'box-headers-idc', 'coaxial-connectors', 'terminal-blocks',
  'splicing-connectors', 'usb-connectors', 'binding-posts', 'fuse-holders', 'jumper-shunts', 'power-jacks', 'antennas', 'heat-sinks',
  'perforated-prototype-boards', 'battery-holders', 'soldering-equipment',
]);

const CAPACITOR_GROUPS = new Set(['ceramic-capacitors', 'film-capacitors', 'safety-x-y-capacitors', 'electrolytic-capacitors', 'tantalum-capacitors', 'polymer-capacitors', 'supercapacitors']);

/** The two pins of a part without polarity, in pin order. */
function twoPins(part: Part, a: string, b: string): Record<string, string> | null {
  if (part.pins.length !== 2) return null;
  return { [a]: (part.pins[0] as { id: string }).id, [b]: (part.pins[1] as { id: string }).id };
}

/** The two pins of a polarised part by the names packages use for them. */
function polarised(part: Part, positive: string, negative: string): Record<string, string> | null {
  if (part.pins.length !== 2) return null;
  return byName(part, { [positive]: ['+', 'POS', 'A', 'ANODE'], [negative]: ['-', 'NEG', 'K', 'CATHODE'] });
}

const passives: Rule = (part): RuleResult => {
  if (CONNECTIVITY_GROUPS.has(part.group)) return 'connectivity';

  if (part.group === 'resistors') {
    const pinMap = twoPins(part, 'a', 'b');
    if (!pinMap) return null;
    const limits = ratings(part, { maxCurrent: ['i_rated'], maxPower: ['p_rated'] });
    if ((part.value('resistance') ?? 0) <= 0) {
      // A zero-ohm link: the resistor model needs a positive value.
      return { family: 'resistor', modelId: 'resistor', pinMap, fixed: { resistance: 1e-3 }, ...(limits ? { ratings: limits } : {}), detail: '0 Ω köprü 1 mΩ direnç olarak modellenir.' };
    }
    return { family: 'resistor', modelId: 'resistor', pinMap, parameters: { resistance: 'resistance' }, ...(limits ? { ratings: limits } : {}) };
  }

  if (CAPACITOR_GROUPS.has(part.group)) {
    const polar = part.pin('+') !== undefined;
    const pinMap = polar ? polarised(part, 'pos', 'neg') : twoPins(part, 'pos', 'neg');
    if (!pinMap || !part.has('capacitance')) return null;
    const limits = ratings(part, { maxVoltage: ['v_rated'] });
    const parameters: Record<string, string> = { capacitance: 'capacitance' };
    if (part.has('esr')) parameters.esr = 'esr';
    return { family: 'capacitor', modelId: 'capacitor', pinMap, parameters, ...(polar ? { fixed: { polarized: true } } : {}), ...(limits ? { ratings: limits } : {}) };
  }

  if (part.group === 'inductors') {
    const pinMap = twoPins(part, 'a', 'b');
    if (!pinMap || !part.has('inductance')) return null;
    const limits = ratings(part, { maxCurrent: ['i_rated'] });
    return { family: 'inductor', modelId: 'inductor', pinMap, parameters: { inductance: 'inductance' }, ...(limits ? { ratings: limits } : {}) };
  }

  if (part.group === 'ferrite-beads') {
    const pinMap = twoPins(part, 'a', 'b');
    const impedance = part.value('impedance');
    if (!pinMap || impedance === undefined) return null;
    const limits = ratings(part, { maxCurrent: ['i_rated'] });
    return {
      family: 'ferrite-bead',
      modelId: 'inductor',
      pinMap,
      // |Z| at 100 MHz as a pure inductance, with a typical DC resistance.
      fixed: { inductance: impedance / (2 * Math.PI * 100e6), seriesResistance: 0.2 },
      ...(limits ? { ratings: limits } : {}),
      detail: 'Ferrit boncuk, 100 MHz’teki empedansından türetilen bir endüktans ve 0,2 Ω DC direnç olarak modellenir; yüksek frekanstaki kayıplı (dirençsel) bölgesi modellenmez.',
    };
  }

  if (part.group === 'potentiometers' || part.group === 'trimmer-potentiometers') {
    const pinMap = byName(part, { a: 'CCW', wiper: 'WIPER', b: 'CW' });
    if (!pinMap || !part.has('resistance')) return null;
    const limits = ratings(part, { maxPower: ['p_rated'] });
    return {
      family: 'potentiometer',
      modelId: 'potentiometer',
      pinMap,
      parameters: { resistance: 'resistance', position: 'position' },
      ...(limits ? { ratings: limits } : {}),
      add: [added('position', { tr: 'Mil konumu', en: 'Shaft position' }, 0.5, { unit: 'ratio', min: 0, max: 1, note: '0: saat yönünün tersine dayalı (CCW ucu), 1: saat yönüne dayalı (CW ucu).' })],
      detail: 'Doğrusal kayma modellenir; çok turlu türlerde konum, toplam dönüşün oranıdır.',
    };
  }

  if (part.group === 'resistor-networks' || part.group === 'resistor-arrays') {
    if (!part.has('resistance')) return null;
    const limits = ratings(part, { maxPower: ['p_rated'] });
    const common = part.pin('COM');
    if (common !== undefined) {
      const pinMap: Record<string, string> = { com: common };
      for (const pin of part.pins) {
        const match = /^R(\d+)$/.exec(pin.name);
        if (match) pinMap[`r${match[1]}`] = pin.id;
      }
      if (Object.keys(pinMap).length !== part.pins.length || part.pins.length > 14) return null;
      return { family: 'resistor-network', modelId: 'resistor-network-sip', pinMap, parameters: { resistance: 'resistance' }, ...(limits ? { ratings: limits } : {}) };
    }
    const pinMap: Record<string, string> = {};
    for (const pin of part.pins) {
      const match = /^R(\d+)([AB])$/.exec(pin.name);
      if (!match || Number(match[1]) > 8) return null;
      pinMap[`r${match[1]}${(match[2] as string).toLowerCase()}`] = pin.id;
    }
    return { family: 'resistor-network', modelId: 'resistor-network-isolated', pinMap, parameters: { resistance: 'resistance' }, ...(limits ? { ratings: limits } : {}) };
  }

  if (part.group === 'fuses' || part.group === 'resettable-fuses') {
    const pinMap = twoPins(part, 'a', 'b');
    if (!pinMap) return null;
    if (part.group === 'resettable-fuses') {
      const hold = part.value('i_hold');
      const trip = part.value('i_trip');
      if (hold === undefined || trip === undefined || !(trip > hold)) return null;
      return { family: 'fuse', modelId: 'fuse-resettable', pinMap, parameters: { i_hold: 'ratedCurrent' }, fixed: { blowFactor: trip / hold }, promote: ['i_hold'] };
    }
    if (part.value('i_rated') === undefined) return null;
    const limits = ratings(part, { maxVoltage: ['v_rated'] });
    return {
      family: 'fuse',
      modelId: 'fuse',
      pinMap,
      parameters: { i_rated: 'ratedCurrent' },
      promote: ['i_rated'],
      ...(limits ? { ratings: limits } : {}),
      detail: 'Parça bir seriyi temsil eder: anma akımı seçilen sigortaya göre ayarlanır.',
    };
  }

  if (part.group === 'varistors') {
    const pinMap = twoPins(part, 'a', 'b');
    if (!pinMap || part.value('v_varistor') === undefined) return null;
    return { family: 'varistor', modelId: 'clamp-bidirectional', pinMap, parameters: { v_varistor: 'clampVoltage' }, fixed: { testCurrent: 1e-3, seriesResistance: 0.5 }, promote: ['v_varistor'] };
  }

  if (part.group === 'thermistors') {
    const pinMap = twoPins(part, 'a', 'b');
    if (!pinMap || part.value('resistance') === undefined) return null;
    return {
      family: 'thermistor',
      modelId: 'thermistor',
      pinMap,
      parameters: { resistance: 'resistance25' },
      environment: { temperature: 'temperatureC' },
      add: [added('temperature', { tr: 'Sıcaklık', en: 'Temperature' }, 25, { unit: 'degC', unitSymbol: '°C', min: -40, max: 150 })],
      detail: 'B sabiti paketin verisinde yoktur: modelin varsayılanı kullanılır. Parçanın kendi akımıyla ısınması modellenmez; sıcaklık elle verilir.',
    };
  }

  if (part.group === 'crystals' || part.group === 'resonators') {
    const pinMap = byName(part, { a: 'X1', b: 'X2' });
    if (!pinMap) return null;
    const resonator = part.group === 'resonators';
    const frequency = part.value('frequency');
    const add = frequency === undefined ? [added('frequency', { tr: 'Frekans', en: 'Frequency' }, resonator ? 4e6 : 16e6, { unit: 'Hz', unitSymbol: 'Hz', min: 1e3, max: 2e8, note: 'Parça bir seriyi temsil eder: frekans seçilen tipe göre ayarlanır.' })] : [];
    const tuningFork = (frequency ?? 1e6) < 200e3;
    const fixed = resonator
      ? { motionalCapacitance: 4e-12, seriesResistance: 8, shuntCapacitance: 35e-12 }
      : tuningFork
        ? { motionalCapacitance: 3e-15, seriesResistance: 50e3, shuntCapacitance: 1.5e-12 }
        : { motionalCapacitance: 20e-15, seriesResistance: 30, shuntCapacitance: 5e-12 };
    return {
      family: resonator ? 'resonator' : 'crystal',
      modelId: 'crystal',
      pinMap,
      parameters: { frequency: 'frequency' },
      fixed,
      add,
      ...(frequency === undefined ? {} : { promote: ['frequency'] }),
      detail: `Eşdeğer devre değerleri (C₁, R₁, C₀) ${resonator ? 'seramik rezonatör' : tuningFork ? '32 kHz çatal kristal' : 'MHz kristali'} için tipik büyüklüklerdir${resonator && part.pin('GND') ? '; kılıftaki yük kondansatörleri modellenmez' : ''}.`,
    };
  }

  if (part.group === 'batteries') {
    const pinMap = byName(part, { pos: ['POS', '+'], neg: ['NEG', '-'] });
    if (!pinMap || !part.has('voltage')) return null;
    return { family: 'battery', modelId: 'battery', pinMap, parameters: { voltage: 'voltage' }, detail: 'İç direnç modelin varsayılanıdır; boşalma eğrisi ve kapasite modellenmez.' };
  }

  if (part.group === 'speakers') {
    const pinMap = polarised(part, 'pos', 'neg');
    if (!pinMap || part.value('impedance') === undefined) return null;
    const limits = ratings(part, { maxPower: ['p_rated'] });
    return { family: 'speaker', modelId: 'speaker', pinMap, parameters: { impedance: 'impedance' }, ...(limits ? { ratings: limits } : {}) };
  }

  if (part.group === 'buzzers' && part.value('capacitance') !== undefined) {
    const pinMap = polarised(part, 'pos', 'neg');
    if (!pinMap) return null;
    return { family: 'piezo', modelId: 'buzzer-passive', pinMap, parameters: { capacitance: 'capacitance' } };
  }

  return null;
};

/* ------------------------------------------------------------------ discrete semiconductors */

function diodePins(part: Part): Record<string, string> | null {
  if (part.pins.length !== 2) return null;
  return byName(part, { anode: ['A', 'ANODE', '+'], cathode: ['K', 'CATHODE', '-'] });
}

/** Two diodes in one package: which pins are the anode and the cathode of each. */
function dualDiodePins(part: Part): Record<string, string> | null {
  const name = (wanted: string): string | undefined => part.pin(wanted);
  const candidates: Record<string, string | undefined>[] = [
    // common cathode
    { a1: name('A1'), k1: name('K'), a2: name('A2'), k2: name('K') },
    // common anode
    { a1: name('A'), k1: name('K1'), a2: name('A'), k2: name('K2') },
    // series pair: the middle pin is the cathode of one and the anode of the other
    { a1: name('A1'), k1: name('K1/A2'), a2: name('K1/A2'), k2: name('K2') },
  ];
  for (const candidate of candidates) {
    if (Object.values(candidate).every((id) => id !== undefined) && part.pins.length === 3) return candidate as Record<string, string>;
  }
  return null;
}

const DIODE_GROUPS: Record<string, { modelId: string; family: string }> = {
  'signal-diodes': { modelId: 'diode-small-signal', family: 'diode' },
  'rectifier-diodes': { modelId: 'diode-rectifier', family: 'diode' },
  'fast-rectifier-diodes': { modelId: 'diode-rectifier', family: 'diode' },
  'schottky-diodes': { modelId: 'diode-schottky', family: 'schottky-diode' },
};

const diodes: Rule = (part): RuleResult => {
  const group = DIODE_GROUPS[part.group];
  if (group) {
    const limits = ratings(part, { maxReverseVoltage: ['vrrm'], maxCurrent: ['if_avg'] });
    const single = diodePins(part);
    if (single) {
      const fixed: Record<string, number> = {};
      const forward = part.value('vf');
      const current = part.value('if_avg');
      if (forward !== undefined && current !== undefined && group.family === 'schottky-diode') {
        // Saturation current from the forward voltage the package gives at the rated current.
        fixed.n = 1.05;
        fixed.is = current / Math.expm1(forward / (1.05 * THERMAL_VOLTAGE));
        fixed.rs = 0;
      }
      return { family: group.family, modelId: group.modelId, pinMap: single, ...(Object.keys(fixed).length > 0 ? { fixed } : {}), ...(limits ? { ratings: limits } : {}) };
    }
    const dual = dualDiodePins(part);
    if (dual) {
      const schottky = /schottky|bat54|bat4/.test(part.title) || group.family === 'schottky-diode';
      return {
        family: 'dual-diode',
        modelId: 'diode-dual',
        pinMap: dual,
        fixed: schottky ? { forwardVoltage: 0.32, forwardCurrent: 0.01, n: 1.05 } : { forwardVoltage: 0.72, forwardCurrent: 0.01, n: 1.8 },
        ...(limits ? { ratings: limits } : {}),
        detail: `İki diyot ${schottky ? 'Schottky' : 'silisyum'} eklemi olarak tipik ileri gerilimle modellenir.`,
      };
    }
    return null;
  }

  if (part.group === 'zener-diodes') {
    const pinMap = diodePins(part);
    if (!pinMap || part.value('vz') === undefined) return null;
    const limits = ratings(part, { maxPower: ['pz'] });
    return {
      family: 'zener-diode',
      modelId: 'diode-zener',
      pinMap,
      parameters: { vz: 'zenerVoltage' },
      promote: ['vz'],
      ...(limits ? { ratings: limits } : {}),
      detail: 'Parça bir seriyi temsil eder: zener gerilimi seçilen tipe göre ayarlanır.',
    };
  }

  if (part.group === 'tvs-diodes') {
    const pinMap = diodePins(part);
    if (!pinMap) return null;
    return {
      family: 'tvs-diode',
      modelId: 'diode-zener',
      pinMap,
      parameters: { breakdownVoltage: 'zenerVoltage' },
      add: [added('breakdownVoltage', { tr: 'Kırılma gerilimi', en: 'Breakdown voltage' }, 12, { unit: 'V', unitSymbol: 'V', min: 3, max: 600, note: 'Parça bir seriyi temsil eder: kırılma gerilimi seçilen tipe göre ayarlanır (varsayılan 12 V).' })],
      detail: 'Tek yönlü TVS, zener modeliyle benzetilir; darbe gücü ve enerji sınırı modellenmez.',
    };
  }

  if (part.group === 'esd-protection-diodes') {
    const standoff = part.value('vr');
    const pinMap = byName(part, { a: 'A1', b: 'A2' });
    if (!pinMap || part.pins.length !== 2 || standoff === undefined) return null;
    return {
      family: 'tvs-diode',
      modelId: 'clamp-bidirectional',
      pinMap,
      fixed: { clampVoltage: Number((standoff * 1.15).toFixed(3)), testCurrent: 1e-3, seriesResistance: 0.5 },
      detail: 'Kırılma gerilimi, çalışma (stand-off) geriliminin 1,15 katı alınır.',
    };
  }

  if (part.group === 'leds') {
    const pinMap = diodePins(part);
    if (pinMap && part.value('vf') !== undefined) {
      const limits = ratings(part, { maxCurrent: ['if_max'], maxReverseVoltage: ['vr'] });
      return { family: 'led', modelId: 'led', pinMap, parameters: { vf: 'forwardVoltage' }, promote: ['vf'], ...(limits ? { ratings: limits } : {}), detail: 'İleri gerilim LED’in rengine göre ayarlanabilir.', light: true };
    }
    const rgb = byName(part, { red: 'R', common: 'A', green: 'G', blue: 'B' });
    if (rgb && part.pins.length === 4) return { family: 'rgb-led', modelId: 'rgb-led', pinMap: rgb, fixed: { commonType: 'anode' }, ...(ratings(part, { maxCurrent: ['if_max'] }) ? { ratings: ratings(part, { maxCurrent: ['if_max'] }) as Record<string, string> } : {}), light: true };
    return null;
  }

  if (part.group === 'bridge-rectifiers') {
    const pinMap = byName(part, { ac1: 'AC1', ac2: 'AC2', pos: '+', neg: '-' });
    if (!pinMap) return null;
    const limits = ratings(part, { maxCurrent: ['if_avg'], maxVoltage: ['vrrm'] });
    return { family: 'bridge-rectifier', modelId: 'bridge-rectifier', pinMap, ...(limits ? { ratings: limits } : {}) };
  }

  return null;
};

interface DeviceType {
  class?: string;
  polarity?: string;
  channel?: string;
  darlington?: boolean;
  logic_level?: boolean;
}

const transistors: Rule = (part): RuleResult => {
  const device = (part.definition.extensions.deviceType ?? {}) as DeviceType;

  if (part.group === 'bipolar-transistors' || part.group === 'darlington-transistors') {
    const pinMap = byName(part, { collector: 'C', base: 'B', emitter: 'E' });
    const gain = part.value('hfe_min');
    if (!pinMap || part.pins.length !== 3 || gain === undefined || (device.polarity !== 'NPN' && device.polarity !== 'PNP')) return null;
    const npn = device.polarity === 'NPN';
    const limits = ratings(part, { maxCurrent: ['ic_max'], maxVoltage: ['vceo'], maxPower: ['ptot'] });
    if (device.darlington === true || part.group === 'darlington-transistors') {
      return { family: 'darlington', modelId: npn ? 'darlington-npn' : 'darlington-pnp', pinMap, fixed: { gain }, ...(limits ? { ratings: limits } : {}), detail: 'Kazanç, paketin verdiği en küçük hFE değeridir.' };
    }
    return { family: 'bjt', modelId: npn ? 'bjt-npn' : 'bjt-pnp', pinMap, fixed: { bf: gain }, ...(limits ? { ratings: limits } : {}), detail: 'Kazanç, paketin verdiği en küçük hFE değeridir; tipik değer daha yüksektir.' };
  }

  if (part.group === 'mosfets') {
    const pinMap = byName(part, { drain: 'D', gate: 'G', source: 'S' });
    const onResistance = part.value('rds_on');
    if (!pinMap || part.pins.length !== 3 || onResistance === undefined || (device.channel !== 'N' && device.channel !== 'P')) return null;
    // The package gives the on-resistance, not the threshold: typical thresholds and the gate drive
    // at which data sheets state R_DS(on) (10 V, or 4.5 V for logic-level parts).
    const logicLevel = device.logic_level === true;
    const threshold = logicLevel ? 1.5 : onResistance >= 1 ? 2 : 3;
    const drive = logicLevel ? 4.5 : 10;
    const limits = ratings(part, { maxCurrent: ['id_max'], maxVoltage: ['vds'] });
    return {
      family: 'mosfet',
      modelId: device.channel === 'N' ? 'mosfet-n' : 'mosfet-p',
      pinMap,
      fixed: { vto: threshold, kp: Number((1 / (onResistance * (drive - threshold))).toPrecision(6)), wOverL: 1, lambda: 0, bodyDiode: true },
      ...(limits ? { ratings: limits } : {}),
      detail: `Kanal, paketin verdiği R_DS(on) değerinden türetilir (V_GS = ${String(drive).replace('.', ',')} V); eşik gerilimi tipik ${String(threshold).replace('.', ',')} V alınır.`,
    };
  }

  if (part.group === 'jfets') {
    const pinMap = byName(part, { d: 'D', g: 'G', s: 'S' });
    const idss = part.value('idss');
    const pinchOff = part.value('vgs_off');
    if (!pinMap || idss === undefined || pinchOff === undefined || (device.channel !== 'N' && device.channel !== 'P')) return null;
    const limits = ratings(part, { maxVoltage: ['v_breakdown'] });
    const signed = device.channel === 'N' ? -Math.abs(pinchOff) : Math.abs(pinchOff);
    return { family: 'jfet', modelId: device.channel === 'N' ? 'jfet-n' : 'jfet-p', pinMap, fixed: { idss, pinchOffVoltage: signed }, ...(limits ? { ratings: limits } : {}), detail: 'I_DSS ve kısılma gerilimi paketin verdiği aralığın bir ucudur; parçadan parçaya geniş bir aralıkta değişir.' };
  }

  if (part.group === 'igbts') {
    const pinMap = byName(part, { collector: 'C', gate: 'G', emitter: 'E' });
    const current = part.value('ic_max');
    if (!pinMap || current === undefined) return null;
    const limits = ratings(part, { maxCurrent: ['ic_max'], maxVoltage: ['vces'] });
    return { family: 'igbt', modelId: 'igbt', pinMap, fixed: { ratedCurrent: current / 2, saturationVoltage: 2, thresholdVoltage: 5.5, gateDrive: 15 }, ...(limits ? { ratings: limits } : {}), detail: 'Doyma gerilimi tipik 2 V (anma akımının yarısında) alınır; kılıftaki ters diyot modellenmez.' };
  }

  if (part.group === 'triacs') {
    const pinMap = byName(part, { mt1: 'MT1', mt2: 'MT2', gate: 'G' });
    const trigger = part.value('igt');
    if (!pinMap || trigger === undefined) return null;
    const limits = ratings(part, { maxCurrent: ['it_rms'], maxVoltage: ['vdrm'] });
    return { family: 'triac', modelId: 'triac', pinMap, fixed: { gateTriggerCurrent: trigger }, ...(limits ? { ratings: limits } : {}) };
  }

  if (part.group === 'thyristors-scr') {
    const pinMap = byName(part, { anode: 'A', cathode: 'K', gate: 'G' });
    const trigger = part.value('igt');
    if (!pinMap || trigger === undefined) return null;
    const limits = ratings(part, { maxCurrent: ['it_rms'], maxVoltage: ['vdrm'] });
    return { family: 'scr', modelId: 'scr', pinMap, fixed: { gateTriggerCurrent: trigger }, ...(limits ? { ratings: limits } : {}) };
  }

  if (part.group === 'optocouplers') {
    // Phototransistor output only: one channel with a named anode, cathode, emitter and collector.
    const pinMap = byName(part, { anode: 'ANODE', cathode: 'CATHODE', emitter: 'EMITTER', collector: 'COLLECTOR' });
    const ratio = part.value('ctr_min');
    if (!pinMap || ratio === undefined) return null;
    const limits = ratings(part, { maxCurrent: ['if_max'], maxVoltage: ['vceo'] });
    return {
      family: 'optocoupler',
      modelId: 'optocoupler',
      pinMap,
      fixed: { ctr: ratio },
      ...(limits ? { ratings: limits } : {}),
      detail: `Akım aktarım oranı paketin verdiği en küçük değerdir${part.pin('BASE') ? '; taban bacağı modellenmez (boşta bırakılır)' : ''}.`,
    };
  }

  return null;
};

/* ------------------------------------------------------------------ analog integrated circuits */

const POSITIVE_SUPPLY = ['V+', 'VCC', 'VDD', '+VS', 'VDD+', 'VS'];
const NEGATIVE_SUPPLY = ['V-', 'VEE', 'VSS', '-VS', 'GND', 'VDD-/GND'];

/** Output swing of an operational amplifier by the family of its part number. */
function outputSwing(number: string): { fixed: Record<string, number>; text: string } {
  if (/^(MCP60|MCP6[0-9]{2}|TLC227|TLV27|LMV3|LMV8|AD860|AD82[02]|OPA3[0-9]{2}|LMC6|TLV9|MCP629)/.test(number)) {
    return { fixed: { outputHighDrop: 0.05, outputLowDrop: 0.05 }, text: 'çıkış raydan raya (her raya 50 mV)' };
  }
  if (/^(LM358|LM324|LM2904|LM2902|LM158|LM124|LM321|TLC27[124]|CA31[34]0|LM258|LM224)/.test(number)) {
    return { fixed: { outputHighDrop: 1.5, outputLowDrop: 0.02 }, text: 'çıkış eksi raya iner, artı raya 1,5 V kalır (tek beslemeli tür)' };
  }
  return { fixed: { outputHighDrop: 1.5, outputLowDrop: 1.5 }, text: 'çıkış her raya 1,5 V kalır' };
}

const amplifiers: Rule = (part): RuleResult => {
  const positive = part.anyPin(...POSITIVE_SUPPLY);
  const negative = part.anyPin(...NEGATIVE_SUPPLY);

  if (part.group === 'operational-amplifiers') {
    if (positive === undefined || negative === undefined) return null;
    const swing = outputSwing(part.number);
    const fixed: Record<string, number> = { ...swing.fixed };
    const bandwidth = part.value('gbw');
    const slew = part.value('slew');
    if (bandwidth !== undefined) fixed.gbw = bandwidth;
    if (slew !== undefined) fixed.slewRate = slew;
    const limits = ratings(part, { maxSupplyVoltage: ['vs_abs_max', 'vcc_max'] });
    const detail = `Kazanç–bant genişliği ve dönüş hızı paketin verdiği değerlerdir; ${swing.text}. Ofset ayarı, dengeleme ve telafi bacakları modellenmez.`;
    const common = { fixed, ...(limits ? { ratings: limits } : {}), detail };

    const quad = byName(part, { out1: 'OUT1', 'in1-': 'IN1-', 'in1+': 'IN1+', out2: 'OUT2', 'in2-': 'IN2-', 'in2+': 'IN2+', out3: 'OUT3', 'in3-': 'IN3-', 'in3+': 'IN3+', out4: 'OUT4', 'in4-': 'IN4-', 'in4+': 'IN4+' });
    if (quad) return { family: 'opamp', modelId: 'lm324', pinMap: { ...quad, 'v+': positive, 'v-': negative }, ...common };
    const dual = byName(part, { out1: 'OUTA', 'in1-': 'INA-', 'in1+': 'INA+', out2: 'OUTB', 'in2-': 'INB-', 'in2+': 'INB+' });
    if (dual) return { family: 'opamp', modelId: 'lm358', pinMap: { ...dual, 'v+': positive, 'v-': negative }, ...common };
    const single = byName(part, { 'in+': 'IN+', 'in-': 'IN-', out: 'OUT' });
    if (single) return { family: 'opamp', modelId: 'opamp', pinMap: { ...single, 'v+': positive, 'v-': negative }, ...common };
    return null;
  }

  if (part.group === 'comparators') {
    if (positive === undefined || negative === undefined) return null;
    const limits = ratings(part, { maxSupplyVoltage: ['vcc_max'] });
    const common = { ...(limits ? { ratings: limits } : {}), detail: 'Açık toplayıcı / açık akaç çıkış: çıkışa çekme direnci gerekir.' };
    const quad = byName(part, { out1: 'OUT1', 'in1-': 'IN1-', 'in1+': 'IN1+', out2: 'OUT2', 'in2-': 'IN2-', 'in2+': 'IN2+', out3: 'OUT3', 'in3-': 'IN3-', 'in3+': 'IN3+', out4: 'OUT4', 'in4-': 'IN4-', 'in4+': 'IN4+' });
    if (quad) return { family: 'comparator', modelId: 'lm339', pinMap: { ...quad, 'v+': positive, 'v-': negative }, ...common };
    const dual = byName(part, { out1: 'OUTA', 'in1-': 'INA-', 'in1+': 'INA+', out2: 'OUTB', 'in2-': 'INB-', 'in2+': 'INB+' });
    if (dual) return { family: 'comparator', modelId: 'lm393', pinMap: { ...dual, 'v+': positive, 'v-': negative }, ...common };
    const single = byName(part, { out1: 'OUT', 'in1-': 'IN-', 'in1+': 'IN+' });
    if (single && part.pins.length === 5) return { family: 'comparator', modelId: 'comparator', pinMap: { ...single, 'v+': positive, 'v-': negative }, ...common };
    return null;
  }

  if (part.group === 'timers') {
    const cmos = /7555|TLC55|LMC55|7556/.test(part.number) || /cmos/.test(part.title);
    // The supply current of the CMOS types is a small fraction of the bipolar one (TLC555, TI SLFS043: typically 0.17 mA at 5 V).
    const fixed = cmos ? { outputHighDrop: 0.05, outputLowVoltage: 0.02, outputHighResistance: 10, quiescentCurrent: 0.17e-3 } : undefined;
    const limits = ratings(part, { maxSupplyVoltage: ['vcc_max'], minSupplyVoltage: ['vcc_min'] });
    const common = { ...(fixed ? { fixed } : {}), ...(limits ? { ratings: limits } : {}), detail: cmos ? 'CMOS tür: çıkış raydan raya salınır.' : 'Çift kutuplu tür: yüksek çıkış beslemenin yaklaşık 1,4 V altındadır.' };
    const single = byName(part, { gnd: 'GND', trig: 'TRIG', out: 'OUT', reset: '~RESET', ctrl: 'CONT', thr: 'THRES', dis: 'DISCH', vcc: 'VCC' });
    if (single) return { family: 'timer-555', modelId: 'ne555', pinMap: single, ...common };
    const dual = byName(part, {
      trig1: 'TRIG1', out1: 'OUT1', reset1: '~RESET1', ctrl1: 'CONT1', thr1: 'THRES1', dis1: 'DISCH1',
      trig2: 'TRIG2', out2: 'OUT2', reset2: '~RESET2', ctrl2: 'CONT2', thr2: 'THRES2', dis2: 'DISCH2', gnd: 'GND', vcc: 'VCC',
    });
    if (dual) return { family: 'timer-555', modelId: 'ne556', pinMap: dual, ...common };
    return null;
  }

  if (part.group === 'instrumentation-amplifiers') {
    if (positive === undefined || negative === undefined) return null;
    // Gain equations of the data sheets: G = G_d * (1 + 2 * R_f / R_G).
    const gains: [RegExp, number, number, string][] = [
      [/^AD620|^AD8221|^INA129/, 24.7e3, 1, 'G = 1 + 49,4 kΩ / R_G'],
      [/^AD623|^INA333/, 50e3, 1, 'G = 1 + 100 kΩ / R_G'],
      [/^INA128/, 25e3, 1, 'G = 1 + 50 kΩ / R_G'],
      [/^INA126/, 8e3, 5, 'G = 5 + 80 kΩ / R_G'],
    ];
    const gain = gains.find(([test]) => test.test(part.number));
    const signals = byName(part, { 'in+': ['IN+', '+IN'], 'in-': ['IN-', '-IN'], rg1: ['RG_1', 'RG_2'], rg2: ['RG_8', 'RG_3'], ref: 'REF', out: ['OUT', 'VOUT'] });
    if (!gain || !signals) return null;
    const limits = ratings(part, { maxSupplyVoltage: ['vcc_max'] });
    return {
      family: 'instrumentation-amplifier',
      modelId: 'instrumentation-amplifier',
      pinMap: { ...signals, 'v+': positive, 'v-': negative },
      fixed: { feedbackResistance: gain[1], differenceGain: gain[2], outputHighDrop: 1.2, outputLowDrop: 1.2 },
      ...(limits ? { ratings: limits } : {}),
      detail: `Kazanç bağıntısı: ${gain[3]} (R_G bağlanmazsa kazanç ${gain[2]}).`,
    };
  }

  return null;
};

/**
 * Output voltage of a fixed regulator: the value the package gives, else the one its part number
 * names ("HT7350" 5.0 V, "LF33" 3.3 V, "MCP1700-5002E" 5.0 V, "...-3.3" 3.3 V). Undefined when neither is there.
 */
function regulatorOutput(part: Part): number | undefined {
  const given = part.value('vout');
  if (given !== undefined) return given;
  const twoDigits = /^(?:HT7[35]|LF)(\d)(\d)/.exec(part.number) ?? /-(\d)(\d)0\d[A-Z]/.exec(part.number);
  if (twoDigits) return Number(`${twoDigits[1]}.${twoDigits[2]}`);
  const suffix = /-(\d+(?:\.\d+)?)$/.exec(part.number);
  if (suffix) return Number(suffix[1]);
  return undefined;
}

const regulators: Rule = (part): RuleResult => {
  if (part.group === 'linear-regulators') {
    const input = part.anyPin('INPUT', 'VIN', 'IN');
    const outputPin = part.anyPin('OUTPUT', 'VOUT', 'OUT');
    if (input === undefined || outputPin === undefined) return null;
    const dropout = part.value('vdrop');
    const limits = ratings(part, { maxVoltage: ['vin_max'], maxCurrent: ['iout_max'] });
    const enable = part.pin('EN') !== undefined ? ' Etkinleştirme (EN) bacağı modellenmez: düzenleyici her zaman etkindir.' : '';

    const adjust = part.anyPin('ADJ', 'ADJ/GND', 'GND/ADJ');
    const voltage = regulatorOutput(part);
    const adjustable = adjust !== undefined && (voltage === undefined || part.has('vout_min') || /ADJ/.test(part.number));
    if (adjustable && adjust !== undefined) {
      // The smallest output voltage is the reference between output and adjust pin. A negative
      // regulator regulates below ground: only the LM337, whose datasheet was read, has a model.
      const reference = part.value('vout_min') ?? 1.25;
      if (reference <= 0 || (part.value('vout_max') ?? 1) <= 0 || /negative/.test(part.title)) {
        if (!/^LM337/.test(part.number)) return null;
        return {
          family: 'negative-adjustable-regulator',
          modelId: 'negative-adjustable-regulator',
          pinMap: { adj: adjust, out: outputPin, in: input },
          detail: 'Çıkış gerilimi dış bölücüyle ayarlanır: V_çıkış = −1,25 V·(1 + R2/R1) − I_ayar·R2.',
          datasheet: { source: 'Texas Instruments LM337, SLVS047L', pinoutVerified: true },
        };
      }
      return {
        family: 'adjustable-regulator',
        modelId: 'adjustable-regulator',
        pinMap: { adj: adjust, out: outputPin, in: input },
        fixed: { referenceVoltage: reference, dropoutVoltage: dropout ?? 2 },
        ...(limits ? { ratings: limits } : {}),
        detail: `Çıkış gerilimi dış bölücüyle ayarlanır: V_çıkış = V_ref·(1 + R2/R1).${enable}`,
      };
    }
    const ground = part.anyPin('GND', 'VSS', 'GND/ADJ', 'ADJ/GND');
    if (ground === undefined) return null;
    if (voltage !== undefined && voltage <= 0) {
      // Negative fixed regulators: the ST L79 (1.5 A) and L79L (100 mA) series, whose datasheets were
      // read. The part stands for its series: the output voltage stays selectable. Others have no model.
      if (voltage === 0 || !part.has('vout')) return null;
      const small = /^L79L/.test(part.number);
      if (!small && !/^L79/.test(part.number)) return null;
      return {
        family: 'negative-linear-regulator',
        modelId: 'negative-linear-regulator',
        pinMap: { gnd: ground, in: input, out: outputPin },
        parameters: { vout: 'outputVoltage' },
        promote: ['vout'],
        // L79L05: V_d 1,7 V (tipik), I_d ≤ 6 mA, yük düzenlemesi ≤ 60 mV (1 … 100 mA) → ≤ 0,61 Ω.
        // L7905: V_d 1,4 V (tipik, 1 A), I_d 3 mA, yük düzenlemesi ≤ 100 mV (5 mA … 1,5 A) → ≤ 0,067 Ω.
        fixed: small ? { dropoutVoltage: 1.7, quiescentCurrent: 6e-3, outputResistance: 0.61 } : { dropoutVoltage: 1.4, quiescentCurrent: 3e-3, outputResistance: 0.067 },
        detail: small
          ? 'Parça seriyi temsil eder: çıkış gerilimi seçilen tipe göre ayarlanır (−5, −8, −12, −15 V). Düşüm 1,7 V, durgun akım 6 mA (−12/−15 V türlerinde 6,5 mA), çıkış direnci −5 V türünün yük düzenlemesi sınırından.'
          : 'Parça seriyi temsil eder: çıkış gerilimi seçilen tipe göre ayarlanır. Düşüm 1,4 V (−5 V türü; −8 … −15 V türlerinde 1,1 V), durgun akım 3 mA, çıkış direnci yük düzenlemesi sınırından.',
        datasheet: small
          ? { source: 'STMicroelectronics L79L, DocID2511 Rev 19', pinoutVerified: false }
          : { source: 'STMicroelectronics L79, DS0428 Rev 24', pinoutVerified: false },
      };
    }
    // A series part without a stated voltage (LM2940, MIC29150 ...): the user chooses the type; 5 V is the start value.
    const assumed = voltage === undefined;
    const output = voltage ?? 5;
    const lowDropout = /low.dropout|ldo/.test(part.title) || /^(AMS1117|LM1117|LD1117|AP21|MCP17|HT7[35]|XC62|LP29|ME62|RT90|SPX|TLV7)/.test(part.number);
    const parameters: Record<string, string> = {};
    const add: ElectricalParameter[] = [];
    const promote: string[] = [];
    if (part.has('vout')) {
      parameters.vout = 'outputVoltage';
      promote.push('vout');
    } else {
      parameters.outputVoltage = 'outputVoltage';
      add.push(
        added('outputVoltage', { tr: 'Çıkış gerilimi', en: 'Output voltage' }, output, {
          unit: 'V',
          unitSymbol: 'V',
          min: 0.8,
          max: 40,
          ...(assumed ? { note: 'Parça bir seriyi temsil eder ve paket çıkış gerilimini vermez: seçilen tipe göre ayarlayın (başlangıç değeri 5 V).' } : {}),
        }),
      );
    }
    return {
      family: 'linear-regulator',
      modelId: 'linear-regulator',
      pinMap: { in: input, gnd: ground, out: outputPin },
      parameters,
      fixed: { dropoutVoltage: dropout ?? (lowDropout ? 0.4 : 2) },
      ...(limits ? { ratings: limits } : {}),
      add,
      promote,
      detail: `Parça bir seriyi temsil edebilir: çıkış gerilimi seçilen tipe göre ayarlanır. Düşüm gerilimi ${dropout !== undefined ? 'paketin verdiği' : 'ailenin tipik'} değeridir.${enable}`,
    };
  }

  if (part.group === 'voltage-references') {
    // Two-terminal shunt references behave like a zener diode.
    const shunt = byName(part, { cathode: ['CATHODE', '+'], anode: ['ANODE', '-'] });
    if (shunt && part.pin('REF') === undefined && part.pin('VIN') === undefined) {
      const reference = part.value('v_ref');
      const limits = ratings(part, { maxCurrent: ['io_max'] });
      return {
        family: 'shunt-reference',
        modelId: 'diode-zener',
        pinMap: shunt,
        parameters: reference !== undefined ? { v_ref: 'zenerVoltage' } : { referenceVoltage: 'zenerVoltage' },
        fixed: { testCurrent: 1e-3, dynamicImpedance: 0.5 },
        ...(reference !== undefined ? { promote: ['v_ref'] } : { add: [added('referenceVoltage', { tr: 'Referans gerilimi', en: 'Reference voltage' }, 2.5, { unit: 'V', unitSymbol: 'V', min: 1.2, max: 10, note: 'Parça bir seriyi temsil eder: gerilim seçilen sürüme göre ayarlanır.' })] }),
        ...(limits ? { ratings: limits } : {}),
        detail: `Paralel (şönt) referans, zener modeliyle benzetilir${part.pin('ADJ') ? '; ayar bacağı modellenmez' : ''}.`,
      };
    }
    // Series references: input, output, ground.
    const series = byName(part, { in: 'VIN', out: 'VOUT', gnd: ['GND', 'VSS'] });
    if (series && part.value('vout') !== undefined) {
      const limits = ratings(part, { maxVoltage: ['vin_max'] });
      return {
        family: 'series-reference',
        modelId: 'linear-regulator',
        pinMap: series,
        fixed: { outputVoltage: part.value('vout') as number, dropoutVoltage: 0.5, quiescentCurrent: 1e-3, outputResistance: 0.05 },
        ...(limits ? { ratings: limits } : {}),
        detail: 'Seri referans, doğrusal düzenleyici modeliyle benzetilir; sıcaklık kayması, gürültü ve ayar (TRIM) bacağı modellenmez.',
      };
    }
    return null;
  }

  if (part.group === 'driver-arrays') {
    const pinMap: Record<string, string> = {};
    for (const pin of part.pins) {
      const input = /^(\d)B$/.exec(pin.name);
      const output = /^(\d)C$/.exec(pin.name);
      if (input) pinMap[`in${input[1]}`] = pin.id;
      else if (output) pinMap[`out${output[1]}`] = pin.id;
      else if (pin.name === 'GND') pinMap.gnd = pin.id;
      else if (pin.name === 'COM') pinMap.com = pin.id;
      else return null;
    }
    const channels = part.pins.filter((pin) => /^\dB$/.test(pin.name)).length;
    if (channels !== 7 && channels !== 8) return null;
    const limits = ratings(part, { maxCurrent: ['iout_max'], maxVoltage: ['vout_max'] });
    return { family: 'darlington-array', modelId: channels === 7 ? 'uln2003a' : 'uln2803a', pinMap, ...(limits ? { ratings: limits } : {}) };
  }

  return null;
};

/* ------------------------------------------------------------------ motor driver ICs */

/**
 * Motor driver ICs with a part-specific model whose values come from the manufacturer's datasheet:
 * the L293D (TI SLRS008D) and the L298 (ST DS0218). Recognised by part number AND by the complete set
 * of pin names; any other part of the group (DRV8833, SN754410, L9110S ...) keeps no model until its
 * own datasheet has been read.
 */
const motorDrivers: Rule = (part): RuleResult => {
  if (part.group !== 'motor-driver-ics') return null;
  if (/^L293D(NE|N)?$/.test(part.number)) {
    const pinMap = byName(part, {
      en12: '1,2EN', in1: '1A', out1: '1Y', gnd1: 'GND_4', gnd2: 'GND_5', out2: '2Y', in2: '2A', vcc2: 'VCC2',
      en34: '3,4EN', in3: '3A', out3: '3Y', gnd3: 'GND_12', gnd4: 'GND_13', out4: '4Y', in4: '4A', vcc1: 'VCC1',
    });
    if (!pinMap) return null;
    return {
      family: 'motor-driver',
      modelId: 'l293d',
      pinMap,
      detail: 'Dört yarım H köprü, iç kenetleme diyotlarıyla; EN = H iken Y = A, EN = L iken çıkış kapalı. Dört toprak bacağı kılıfın içinde birleşiktir.',
      datasheet: { source: 'Texas Instruments L293x, SLRS008D', pinoutVerified: true },
    };
  }
  if (/^L298(N|HN|P)?$/.test(part.number)) {
    const pinMap = byName(part, {
      sensea: 'SENSE_A', out1: 'OUT1', out2: 'OUT2', vs: 'VS', in1: 'IN1', ena: 'EN_A', in2: 'IN2', gnd: 'GND',
      vss: 'VSS', in3: 'IN3', enb: 'EN_B', in4: 'IN4', out3: 'OUT3', out4: 'OUT4', senseb: 'SENSE_B',
    });
    if (!pinMap) return null;
    return {
      family: 'motor-driver',
      modelId: 'l298',
      pinMap,
      detail: 'İki tam köprü; yük akımı SENSE A / SENSE B bacaklarından akar. Kenetleme diyodu yoktur: endüktif yükte dış diyotlar gerekir.',
      datasheet: { source: 'STMicroelectronics L298, DS0218 Rev 5', pinoutVerified: true },
    };
  }
  return null;
};

/* ------------------------------------------------------------------ logic */

interface LogicFamily {
  test: RegExp;
  label: string;
  /** Electrical interface of the family; only the parameters a model has are passed on. */
  values: Record<string, string | number>;
  /** Hysteresis thresholds of the Schmitt-trigger types as a fraction of the supply. */
  schmitt: [number, number];
}

const LOGIC_FAMILIES: LogicFamily[] = [
  { test: /^74HCT/, label: '74HCT', values: { propagationDelay: 12e-9, outputResistance: 50, transitionTime: 6e-9, vilRatio: 0.16, vihRatio: 0.4, minSupply: 4.5, floatingInputs: 'unknown' }, schmitt: [0.19, 0.31] },
  { test: /^74HC/, label: '74HC', values: { propagationDelay: 10e-9, outputResistance: 50, transitionTime: 6e-9, vilRatio: 0.3, vihRatio: 0.7, minSupply: 2, floatingInputs: 'unknown' }, schmitt: [0.356, 0.556] },
  { test: /^74LS/, label: '74LS', values: { propagationDelay: 10e-9, outputResistance: 60, transitionTime: 5e-9, vilRatio: 0.16, vihRatio: 0.4, minSupply: 4.75, floatingInputs: 'high' }, schmitt: [0.16, 0.32] },
  { test: /^(CD4|CD14|HEF4|MC14)/, label: 'CD4000', values: { propagationDelay: 250e-9, outputResistance: 400, transitionTime: 100e-9, vilRatio: 0.3, vihRatio: 0.7, minSupply: 3, floatingInputs: 'unknown' }, schmitt: [0.38, 0.58] },
];

/**
 * Typical propagation delays that differ clearly from the value of the family, read in the documents of Texas
 * Instruments (74HC at 4.5 V and 50 pF, CD4000 at 5 V); see docs/PARCA_DOGRULAMA.md.
 */
const TYPICAL_DELAYS: Readonly<Record<string, number>> = {
  '74HC 74': 20e-9,
  '74HC 138': 18e-9,
  '74HC 161': 25e-9,
  '74HC 163': 25e-9,
  '74HC 595': 17e-9,
  'CD4000 4017': 325e-9,
  'CD4000 4026': 350e-9,
  'CD4000 4027': 150e-9,
  'CD4000 4511': 660e-9,
};

/** Function code of a part number -> model. "74HC161" and "74LS161" are both function 161. */
const LOGIC_FUNCTIONS: Record<string, string> = {
  '74': '74hc74', '107': '74x107', '109': '74x109', '112': '74x112', '174': '74x174', '175': '74x175', '273': '74x273', '374': '74x374', '574': '74x374',
  '377': '74x377', '373': '74x373', '573': '74x373', '259': '74x259', '173': '74x173',
  '161': '74x161', '163': '74x163', '191': '74x191', '193': '74x193', '390': '74x390', '393': '74x393', '90': '74x90', '93': '74x93',
  '164': '74x164', '165': '74x165', '166': '74x166', '194': '74x194', '195': '74x195', '594': '74x594', '595': '74hc595', '597': '74x597',
  '138': '74x138', '139': '74x139', '154': '74x154', '47': '74x47', '151': '74x151', '251': '74x251', '153': '74x153', '253': '74x253',
  '157': '74x157', '158': '74x158', '257': '74x257', '147': '74x147', '148': '74x148', '283': '74x283', '85': '74x85', '688': '74x688',
  '125': '74x125', '126': '74x126', '240': '74x240', '241': '74x241', '244': '74x244', '245': '74x245', '365': '74x365', '367': '74x367',
  '540': '74x540', '541': '74x541',
  '4013': 'cd4013', '4027': 'cd4027', '4043': 'cd4043', '4017': 'cd4017', '4022': 'cd4022', '4020': 'cd4020', '4040': 'cd4040', '4024': 'cd4024',
  '4060': 'cd4060', '4026': 'cd4026', '4033': 'cd4033', '4029': 'cd4029', '4510': 'cd4510', '4516': 'cd4516', '4518': 'cd4518', '4520': 'cd4520',
  '4094': 'cd4094', '4015': 'cd4015', '4021': 'cd4021', '4028': 'cd4028', '4514': 'cd4514', '4511': 'cd4511', '4049': 'cd4049', '4050': 'cd4050',
};

const ANALOG_SWITCHES: Record<string, string> = { '4066': 'analog-switch-quad', '4016': 'analog-switch-quad', '4051': 'analog-mux-8', '4052': 'analog-mux-dual-4', '4053': 'analog-mux-triple-2' };

const LOGIC_GROUPS = new Set([
  'logic-gates', 'counters', 'flip-flops', 'buffers-and-line-drivers', 'shift-registers', 'decoders', 'multiplexers', 'analog-switches', 'latches',
  'arithmetic-circuits', 'encoders', 'registers',
]);

function functionCode(number: string): string | undefined {
  const seventyFour = /^74[A-Z]*?(\d+)/.exec(number);
  if (seventyFour) return seventyFour[1];
  const fourThousand = /^(?:CD|HEF|MC1)(4\d{3,4})/.exec(number);
  return fourThousand ? fourThousand[1] : undefined;
}

const GATE_WORDS: [RegExp, string][] = [
  [/exclusive-nor|xnor/, 'xnor'],
  [/exclusive-or|xor/, 'xor'],
  [/nand/, 'nand'],
  [/\bnor\b/, 'nor'],
  [/\band\b/, 'and'],
  [/\bor\b/, 'or'],
  [/invert/, 'not'],
  [/buffer/, 'buffer'],
];

/** Name of a library pin as the logic models name their pins. */
function logicPinName(name: string): string {
  // Segment outputs "a" ... "g" (and "~a" ... "~g"): the models call them SEG_A ... SEG_G.
  const segment = /^(~?)([a-g])$/.exec(name);
  return segment ? `${segment[1]}SEG_${(segment[2] as string).toUpperCase()}` : name;
}

/** Model pin -> library pin, matching every signal pin of the part to a pin of the model by its name. */
function matchLogicPins(part: Part, model: FamilyModelInfo, rename: (name: string) => string = (name) => name): Record<string, string> | null {
  const byKey = new Map<string, string>();
  for (const pin of model.pins) {
    byKey.set(pin.id.toLowerCase(), pin.id);
    for (const alias of pin.aliases ?? []) if (!/^\d+$/.test(alias)) byKey.set(alias.toLowerCase(), pin.id);
  }
  const pinMap: Record<string, string> = {};
  for (const pin of part.pins) {
    const modelPin = byKey.get(logicPinName(rename(pin.name)).toLowerCase());
    if (modelPin === undefined) return null; // a pin of the part the model does not know
    if (pinMap[modelPin] === undefined) pinMap[modelPin] = pin.id;
  }
  return pinMap;
}

function logic(models: FamilyModelLookup): Rule {
  return (part): RuleResult => {
    if (!LOGIC_GROUPS.has(part.group)) return null;
    const family = LOGIC_FAMILIES.find((entry) => entry.test.test(part.number));
    const code = functionCode(part.number);
    if (!family || code === undefined) return null;

    const switchModel = ANALOG_SWITCHES[code];
    if (switchModel !== undefined) {
      const model = models(switchModel);
      const pinMap = model ? matchLogicPins(part, model) : null;
      if (!pinMap) return null;
      return {
        family: 'analog-switch',
        modelId: switchModel,
        pinMap,
        fixed: { onResistance: family.label === 'CD4000' ? 270 : 70 },
        detail: `İletim direnci ${family.label} ailesinin 5 V dolayındaki tipik değeridir.`,
      };
    }

    const schmitt = /schmitt/.test(part.title);
    const values: Record<string, string | number> = { ...family.values };
    const delay = TYPICAL_DELAYS[`${family.label} ${code}`];
    if (delay !== undefined) values.propagationDelay = delay;
    if (schmitt) {
      values.vilRatio = family.schmitt[0];
      values.vihRatio = family.schmitt[1];
    }
    const describe = (text: string): string =>
      `${family.label} ailesinin tipik eşik, gecikme ve çıkış direnci değerleri kullanılır${schmitt ? ' (Schmitt tetikleyici: tipik V_T− / V_T+ eşikleri)' : ''}${family.label === '74LS' ? '; çıkışın TTL yüksek seviyesi (≈ 3,4 V) modellenmez, çıkış raya kadar çıkar' : ''}.${text}`;

    let modelId = LOGIC_FUNCTIONS[code];
    let pinMap: Record<string, string> | null = null;
    let extra: Record<string, string | number | boolean> = {};

    const gateWord = GATE_WORDS.find(([test]) => test.test(part.title));
    const gatePins = part.pins.filter((pin) => /^(\d)?[A-H]$/.test(pin.name));
    const gateArray = modelId === undefined && gateWord !== undefined && gatePins.length > 0 && (part.group === 'logic-gates' || part.group === 'buffers-and-line-drivers');
    if (gateArray) {
      modelId = 'logic-gate-array';
      const model = models(modelId);
      // A single gate names its pins A, B ... Y without a number.
      const single = part.pin('Y') !== undefined;
      pinMap = model ? matchLogicPins(part, model, (name) => (single && /^[A-HY]$/.test(name) ? `1${name}` : name)) : null;
      const gates = single ? 1 : new Set(gatePins.map((pin) => pin.name[0])).size;
      const inputs = single ? gatePins.length : gatePins.filter((pin) => pin.name.startsWith('1')).length;
      extra = { function: (gateWord as [RegExp, string])[1], gates, inputs, openDrain: /open-(drain|collector)/.test(part.title) };
    } else if (modelId !== undefined) {
      const model = models(modelId);
      pinMap = model ? matchLogicPins(part, model) : null;
    }
    if (modelId === undefined || !pinMap) return null;

    // Only the interface parameters the model has.
    const model = models(modelId) as FamilyModelInfo;
    const known = new Set(model.parameters.map((parameter) => parameter.name));
    const fixed: Record<string, string | number | boolean> = { ...extra };
    for (const [name, value] of Object.entries(values)) if (known.has(name)) fixed[name] = value;
    const limits = ratings(part, { maxSupplyVoltage: ['vcc_max'], minSupplyVoltage: ['vcc_min'] });
    return {
      family: gateArray ? 'logic-gate' : `logic-${part.group}`,
      modelId,
      pinMap,
      fixed,
      ...(limits ? { ratings: limits } : {}),
      detail: describe(extra.openDrain === true ? ' Açık akaç / açık toplayıcı çıkış: çekme direnci gerekir.' : ''),
    };
  };
}

/* ------------------------------------------------------------------ switches, motors, displays */

const electromechanical: Rule = (part): RuleResult => {
  if (part.group === 'tactile-switches') {
    // Four legs, two contacts: the package states which legs are joined inside the body.
    const joined = part.definition.internalConnections;
    if (part.pins.length !== 4 || joined.length !== 2 || joined.some((group) => group.length !== 2)) return null;
    const [first, second] = joined as [string[], string[]];
    const limits = ratings(part, { maxCurrent: ['i_contact'] });
    return {
      family: 'push-button',
      modelId: 'push-button-4pin',
      pinMap: { a1: first[0] as string, a2: first[1] as string, b1: second[0] as string, b2: second[1] as string },
      parameters: { pressed: 'pressed' },
      ...(limits ? { ratings: limits } : {}),
      add: [added('pressed', { tr: 'Basılı', en: 'Pressed' }, false)],
    };
  }

  if (part.group === 'toggle-switches' || part.group === 'rocker-switches') {
    const limits = ratings(part, { maxCurrent: ['i_contact'], maxVoltage: ['v_contact'] });
    const position = added('position', { tr: 'Konum', en: 'Position' }, 'a', { choices: ['a', 'b'], note: 'Ortak ucun bağlı olduğu taraf (a ya da b).' });
    const centreOff = /on-off-on/.test(part.title) ? ' Orta (kapalı) konum modellenmez: anahtar iki uç konumdan birindedir.' : '';
    const single = byName(part, { common: 'COM', a: 'A', b: 'B' });
    if (single && part.pins.length === 3) {
      return { family: 'switch', modelId: 'switch-spdt', pinMap: single, parameters: { position: 'position' }, ...(limits ? { ratings: limits } : {}), add: [position], ...(centreOff ? { detail: centreOff.trim() } : {}) };
    }
    const double = byName(part, { '1com': '1COM', '1a': '1A', '1b': '1B', '2com': '2COM', '2a': '2A', '2b': '2B' });
    if (double && part.pins.length === 6) {
      return { family: 'switch', modelId: 'switch-dpdt', pinMap: double, parameters: { position: 'position' }, ...(limits ? { ratings: limits } : {}), add: [position], detail: `İki kutup birlikte konum değiştirir.${centreOff}` };
    }
    const poles = byName(part, { '1a': '1A', '1b': '1B', '2a': '2A', '2b': '2B' });
    if (poles && part.pins.length === 4) {
      return { family: 'switch', modelId: 'switch-dpst', pinMap: poles, parameters: { closed: 'closed' }, ...(limits ? { ratings: limits } : {}), add: [added('closed', { tr: 'Kapalı', en: 'Closed' }, false)], detail: 'İki kutup birlikte açılır ve kapanır.' };
    }
    return null;
  }

  if (part.group === 'dip-switches') {
    const pinMap: Record<string, string> = {};
    for (const pin of part.pins) {
      const match = /^S(\d+)([AB])$/.exec(pin.name);
      if (!match || Number(match[1]) > 12) return null;
      pinMap[`${(match[2] as string).toLowerCase()}${match[1]}`] = pin.id;
    }
    const positions = part.pins.length / 2;
    const parameters: Record<string, string> = {};
    const add: ElectricalParameter[] = [];
    for (let index = 1; index <= positions; index++) {
      parameters[`switch${index}`] = `switch${index}`;
      add.push(added(`switch${index}`, { tr: `${index}. anahtar`, en: `Switch ${index}` }, false));
    }
    const limits = ratings(part, { maxCurrent: ['i_contact'] });
    return { family: 'dip-switch', modelId: 'dip-switch-12', pinMap, parameters, fixed: { positions }, ...(limits ? { ratings: limits } : {}), add };
  }

  if (part.group === 'dc-motors' || part.group === 'gear-motors' || part.group === 'vibration-motors' || part.group === 'fans') {
    const pinMap = polarised(part, 'pos', 'neg');
    if (!pinMap) return null;
    const limits = ratings(part, { maxVoltage: ['vcc_max'] });
    const kind = part.group === 'fans' ? 'Fan' : part.group === 'gear-motors' ? 'Redüktörlü motor' : 'Motor';
    const measured = MOTOR_DATA[part.slug];
    if (measured) {
      return {
        family: 'dc-motor',
        modelId: 'dc-motor',
        pinMap,
        fixed: motorConstants(measured),
        ...(limits ? { ratings: limits } : {}),
        datasheet: { source: measured.source, pinoutVerified: true },
        detail: `Sargı direnci, tork sabiti ve sürtünme; boşta devir (${measured.shaftRpm} d/dk), boşta akım (${Math.round(measured.noLoad * 1000)} mA) ve durdurulmuş mil akımından (${measured.stall} A, ${measured.volts} V) hesaplanır; rotorun eylemsizliği tahmindir.${measured.gear > 1 ? ` Hız, dişliden önceki motorun hızıdır (oran 1:${measured.gear}).` : ''}`,
      };
    }
    return {
      family: 'dc-motor',
      modelId: 'dc-motor',
      pinMap,
      ...(limits ? { ratings: limits } : {}),
      detail: `${kind}, genel küçük fırçalı DC motor parametreleriyle modellenir; paket armatür direncini ve tork sabitini vermez${part.group === 'fans' ? ' (fırçasız fanın sürücü elektroniği modellenmez)' : part.group === 'gear-motors' ? ' (dişli oranı modellenmez)' : ''}.`,
    };
  }

  if (part.group === 'servo-motors') {
    const pinMap = byName(part, { vcc: 'VCC', gnd: 'GND', signal: 'PWM' });
    if (!pinMap) return null;
    const limits = ratings(part, { maxSupplyVoltage: ['vcc_max'], minSupplyVoltage: ['vcc_min'] });
    return { family: 'servo', modelId: 'servo-motor', pinMap, ...(limits ? { ratings: limits } : {}), detail: 'Kol açısı işaret darbesinin genişliğinden hesaplanır; yük torku ve hız paketin verdiği değerlerle modellenmez.' };
  }

  if (part.group === 'seven-segment-displays') {
    // Single digit only: seven segments, the decimal point and the common pin(s).
    const segments = byName(part, { a: 'A', b: 'B', c: 'C', d: 'D', e: 'E', f: 'F', g: 'G', dp: 'DP' });
    const commons = part.pins.filter((pin) => /^COM\((A|K)\)$/.test(pin.name));
    if (!segments || commons.length === 0 || commons.length > 2 || part.pins.length !== 8 + commons.length) return null;
    const anode = /\(A\)/.test((commons[0] as { name: string }).name);
    const pinMap: Record<string, string> = { ...segments, com: (commons[0] as { id: string }).id };
    if (commons[1]) pinMap.com2 = commons[1].id;
    const limits = ratings(part, { maxCurrent: ['if_max'] });
    return { family: 'seven-segment', modelId: 'seven-segment', pinMap, parameters: { vf: 'forwardVoltage' }, promote: ['vf'], fixed: { commonType: anode ? 'anode' : 'cathode' }, ...(limits ? { ratings: limits } : {}) };
  }

  if (part.group === 'oscillators') {
    const pinMap = byName(part, { out: 'OUT', vcc: ['VDD', 'VCC'], gnd: 'GND' });
    if (!pinMap) return null;
    const lowest = part.value('f_range_min') ?? 1e6;
    return {
      family: 'oscillator',
      modelId: 'clock-source',
      pinMap,
      parameters: { frequency: 'frequency' },
      add: [added('frequency', { tr: 'Frekans', en: 'Frequency' }, lowest, { unit: 'Hz', unitSymbol: 'Hz', min: 1, max: part.value('f_range_max') ?? 2e8, note: 'Parça bir seriyi temsil eder: frekans seçilen tipe göre ayarlanır.' })],
      detail: `Kare dalga saat kaynağı olarak modellenir${part.pin('OE') ? '; çıkış etkinleştirme (OE) bacağı modellenmez (çıkış her zaman etkindir)' : ''}. Megahertz düzeyindeki saatler zaman analizini yavaşlatır.`,
    };
  }

  return null;
};

/* ------------------------------------------------------------------ light */

/**
 * The colour of the light of a material by its name: expansion packages name the body of an LED
 * after its colour ("led_red", "led_green" ...). A white LED shines through its phosphor; a clear
 * body takes the colour the simulation mixes (RGB LED) and is white until then. Infrared is not
 * visible and has no entry.
 */
const LIGHT_COLOURS: Readonly<Record<string, string>> = {
  led_red: '#ff3b2f',
  led_green: '#3ddc61',
  led_blue: '#3b82ff',
  led_yellow: '#ffd21f',
  led_amber: '#ffb020',
  led_orange: '#ff8a1f',
  led_white: '#ffffff',
  led_phosphor: '#fff1c9',
  led_clear: '#ffffff',
};

/**
 * The material of the model that gives the light of an LED part. Only a model with exactly one
 * such material has one: with several, nothing says which of them the simulated diode is.
 */
function lightEmitters(part: Part): FamilyDerivation['lightEmitters'] {
  const materials = part.definition.materials.filter((material) => material in LIGHT_COLOURS);
  if (materials.length !== 1) return [];
  const material = materials[0] as string;
  return [{ material, colour: LIGHT_COLOURS[material] as string }];
}

/* ------------------------------------------------------------------ devices of their own (tables) */

const DEVICE_ROWS: readonly DeviceRow[] = Object.values(DEVICE_TABLES).flat();

/** The row of the device tables that describes a part (see devices/types.ts), or undefined. */
function deviceRow(slug: string): DeviceRow | undefined {
  return DEVICE_ROWS.find((row) => row.match.test(slug));
}

/**
 * The pins of a part on the pins of the model a table names. The name of a pin is its key; several
 * pins of the part that lead to one model pin are one node inside the part ("GND_4", "GND_5").
 */
function matchDevicePins(part: Part, row: DeviceRow, model: FamilyModelInfo): { pinMap: Record<string, string>; joinedPins: string[][] } {
  const modelPins = new Map<string, string>();
  for (const pin of model.pins) for (const name of [pin.id, ...(pin.aliases ?? [])]) modelPins.set(name.toLowerCase(), pin.id);
  const pinMap: Record<string, string> = {};
  const joined = new Map<string, string[]>();
  for (const pin of part.pins) {
    const key = pinKey(pin.name);
    if (row.skip?.includes(key)) continue;
    const stem = key.replace(/_\d+$/, '');
    const known = (row.tokens ? pin.name.split(/[/()\s,|]+/).map(pinKey) : []).find((token) => token !== '' && (modelPins.has(token) || row.pins?.[token] !== undefined));
    const wanted = row.pins?.[key] ?? (modelPins.has(key) ? key : (row.pins?.[stem] ?? (known === undefined ? stem : (row.pins?.[known] ?? known))));
    for (const name of typeof wanted === 'string' ? [wanted] : wanted) {
      const modelPin = modelPins.get(name.toLowerCase());
      if (modelPin === undefined && row.loose) continue;
      if (modelPin === undefined) {
        throw new FamilyRuleError(`${part.definition.id} (${row.family} -> ${row.model}): pin "${pin.name}" (key "${key}") matches no pin of the model; name it in "pins" or "skip". The model has: ${model.pins.map((candidate) => candidate.id).join(', ')}`);
      }
      const first = pinMap[modelPin];
      if (first === undefined) pinMap[modelPin] = pin.id;
      else if (first !== pin.id) joined.set(modelPin, [...(joined.get(modelPin) ?? [first]), pin.id]);
    }
  }
  return { pinMap, joinedPins: [...joined.values()] };
}

/** Parts described one by one in the device tables. */
const devices = (models: FamilyModelLookup): Rule => (part): RuleResult => {
  const row = deviceRow(part.slug);
  if (!row) return null;
  const model = models(row.model);
  if (!model) throw new FamilyRuleError(`${part.definition.id}: the simulation model "${row.model}" does not exist`);

  const { pinMap, joinedPins } = matchDevicePins(part, row, model);
  const parameters: Record<string, string> = {};
  for (const [libraryParameter, modelParameter] of Object.entries(row.map ?? {})) if (part.has(libraryParameter)) parameters[libraryParameter] = modelParameter;
  const environment: Record<string, string> = {};
  const transforms: Record<string, ValueTransform> = {};
  const add: ElectricalParameter[] = [];
  for (const [id, start] of Object.entries(row.inputs ?? {})) {
    const input = DEVICE_INPUTS[id];
    if (!input) throw new FamilyRuleError(`${part.definition.id}: the device tables know no input "${id}"`);
    add.push(added(id, input.name, start, input));
    if (input.environment !== undefined) {
      environment[id] = input.environment;
      continue;
    }
    const name = input.model ?? id;
    parameters[id] = name;
    if (input.choices && model.parameters.find((parameter) => parameter.name === name)?.type === 'number') transforms[id] = 'number';
  }
  const limits = row.ratings ? ratings(part, row.ratings) : undefined;
  return {
    family: row.family,
    modelId: row.model,
    pinMap,
    parameters,
    fixed: { ...row.fixed, ...row.values?.((id) => part.value(id)) },
    add,
    joinedPins,
    ...(Object.keys(environment).length > 0 ? { environment } : {}),
    ...(Object.keys(transforms).length > 0 ? { transforms } : {}),
    ...(limits ? { ratings: limits } : {}),
    ...(row.detail !== undefined ? { detail: row.detail } : {}),
    ...(row.light ? { light: true } : {}),
  };
};

/* ------------------------------------------------------------------ the derivation */

function validate(part: Part, draft: Draft, model: FamilyModelInfo): void {
  const fail = (message: string): never => {
    throw new FamilyRuleError(`${part.definition.id} (${draft.family} -> ${draft.modelId}): ${message}`);
  };
  const modelPins = new Set(model.pins.map((pin) => pin.id));
  const partPins = new Set(part.definition.pins.map((pin) => pin.id));
  for (const [modelPin, libraryPin] of Object.entries(draft.pinMap)) {
    if (!modelPins.has(modelPin)) fail(`the model has no pin "${modelPin}"`);
    if (!partPins.has(libraryPin)) fail(`the part has no pin "${libraryPin}"`);
  }
  const modelParameters = new Map(model.parameters.map((parameter) => [parameter.name, parameter] as const));
  // A value the model would refuse is a mistake of the rule (or of the package data it read):
  // it is caught here, when the library is built, and not when a user starts a simulation.
  const accepts = (name: string, value: unknown): void => {
    const spec = modelParameters.get(name) as FamilyModelInfo['parameters'][number];
    if (value === null || value === undefined) return;
    if (spec.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) fail(`"${name}" must be a number, not ${JSON.stringify(value)}`);
      const numeric = value as number;
      if (spec.min !== undefined && (spec.exclusiveMin === true ? numeric <= spec.min : numeric < spec.min)) fail(`"${name}" = ${numeric} is below the model's minimum ${spec.min}`);
      if (spec.max !== undefined && numeric > spec.max) fail(`"${name}" = ${numeric} is above the model's maximum ${spec.max}`);
    } else if (spec.type === 'boolean') {
      if (typeof value !== 'boolean') fail(`"${name}" must be true or false, not ${JSON.stringify(value)}`);
    } else if (spec.type === 'enum' && spec.values) {
      if (!spec.values.includes(String(value))) fail(`"${name}" = ${JSON.stringify(value)} is not one of ${spec.values.join(', ')}`);
    }
  };
  for (const [name, value] of Object.entries(draft.fixed ?? {})) {
    if (!modelParameters.has(name)) fail(`the model has no parameter "${name}"`);
    accepts(name, value);
  }
  const added = new Map((draft.add ?? []).map((parameter) => [parameter.id, parameter] as const));
  const partParameters = new Set([...part.definition.electrical.parameters.map((parameter) => parameter.id), ...added.keys()]);
  for (const [libraryParameter, modelParameter] of Object.entries(draft.parameters ?? {})) {
    if (!partParameters.has(libraryParameter)) fail(`the part has no parameter "${libraryParameter}"`);
    if (!modelParameters.has(modelParameter)) fail(`the model has no parameter "${modelParameter}"`);
    // The start value and the limits the user can reach.
    const parameter = added.get(libraryParameter) ?? part.parameter(libraryParameter);
    if (draft.transforms?.[libraryParameter] === 'number') {
      for (const choice of [parameter?.default, ...(parameter?.options ?? [])]) accepts(modelParameter, Number(choice));
      continue;
    }
    accepts(modelParameter, parameter?.default);
    for (const limit of [parameter?.min, parameter?.max]) if (typeof limit === 'number') accepts(modelParameter, limit);
  }
  for (const libraryParameter of [...Object.keys(draft.environment ?? {}), ...(draft.promote ?? []), ...Object.values(draft.ratings ?? {})]) {
    if (!partParameters.has(libraryParameter)) fail(`the part has no parameter "${libraryParameter}"`);
  }
  for (const parameter of draft.add ?? []) {
    if (part.has(parameter.id)) fail(`the part already has a parameter "${parameter.id}"`);
  }
}

/**
 * The simulation binding of an expansion part, derived from its family. Null when no rule
 * recognises the part: it then has no simulation model, and the application says so.
 */
export function deriveExpansionSimulation(definition: ComponentDefinition, models: FamilyModelLookup): FamilyDerivation | null {
  const part = new Part(definition);
  const rules: Rule[] = [passives, diodes, transistors, amplifiers, regulators, motorDrivers, logic(models), electromechanical, devices(models)];
  for (const rule of rules) {
    const draft = rule(part);
    if (draft === null) continue;
    if (draft === 'connectivity') return { family: 'connector', simulation: { kind: 'connectivity' }, partData: 'package', addedParameters: [], promotedParameters: [], lightEmitters: [], joinedPins: [], face: null };
    const model = models(draft.modelId);
    if (!model) throw new FamilyRuleError(`${definition.id}: the simulation model "${draft.modelId}" does not exist`);
    validate(part, draft, model);
    const unconnected = model.pins.map((pin) => pin.id).filter((id) => !(id in draft.pinMap));
    const simulation: SimulationModelBinding = {
      kind: 'model',
      modelId: draft.modelId,
      pinMap: draft.pinMap,
      ...(unconnected.length > 0 ? { unconnectedModelPins: unconnected } : {}),
      ...(draft.parameters && Object.keys(draft.parameters).length > 0 ? { parameters: draft.parameters } : {}),
      ...(draft.fixed && Object.keys(draft.fixed).length > 0 ? { fixed: draft.fixed } : {}),
      ...(draft.transforms ? { transforms: draft.transforms } : {}),
      ...(draft.environment ? { environment: draft.environment } : {}),
      ...(draft.ratings ? { ratings: draft.ratings } : {}),
      note: draft.datasheet ? datasheetNote(draft.datasheet.source, draft.datasheet.pinoutVerified, draft.detail) : note(draft.detail),
    };
    const face = displayFace(part.slug) ?? null;
    return {
      family: draft.family,
      simulation,
      partData: draft.datasheet ? 'datasheet' : 'package',
      addedParameters: draft.add ?? [],
      promotedParameters: draft.promote ?? [],
      // The lamps of a display shine one by one, with its picture, and not all together.
      lightEmitters: draft.light && !face ? lightEmitters(part) : [],
      joinedPins: draft.joinedPins ?? [],
      face,
    };
  }
  return null;
}

/** Groups of pins that are one node, with further groups merged in: groups that share a pin are one. */
function mergeConnections(groups: readonly (readonly string[])[]): string[][] {
  const merged: Set<string>[] = [];
  for (const group of groups) {
    const touching = merged.filter((known) => group.some((pin) => known.has(pin)));
    const union = new Set([...touching.flatMap((known) => [...known]), ...group]);
    for (const known of touching) merged.splice(merged.indexOf(known), 1);
    merged.push(union);
  }
  return merged.map((group) => [...group]);
}

/**
 * The definition as the family sees it: the parameters the family adds are appended, the values it
 * lets the user choose become configurable, the material that gives the light of the part is
 * declared as a light emitter, the face of a display is declared as its screen, and pins that are one
 * node inside the part are declared connected. The definition given is not changed.
 */
export function withFamilyParameters(definition: ComponentDefinition, derivation: FamilyDerivation): ComponentDefinition {
  const declared = new Set(definition.dynamicMaterials.map((dynamic) => dynamic.material));
  const emitters = derivation.lightEmitters.filter((emitter) => !declared.has(emitter.material));
  if (derivation.addedParameters.length === 0 && derivation.promotedParameters.length === 0 && emitters.length === 0 && derivation.joinedPins.length === 0 && !derivation.face) return definition;
  const promoted = new Set(derivation.promotedParameters);
  const parameters = definition.electrical.parameters.map((parameter) =>
    promoted.has(parameter.id) ? { ...parameter, kind: 'configurable' as const, editable: true } : parameter,
  );
  return {
    ...definition,
    electrical: { ...definition.electrical, parameters: [...parameters, ...derivation.addedParameters.map((parameter) => ({ ...parameter }))] },
    dynamicMaterials: [...definition.dynamicMaterials, ...emitters.map((emitter) => ({ material: emitter.material, role: 'light-emitter', parameter: null, colour: emitter.colour }))],
    ...(derivation.joinedPins.length > 0 ? { internalConnections: mergeConnections([...definition.internalConnections, ...derivation.joinedPins]) } : {}),
    ...(derivation.face ? { extensions: { ...definition.extensions, display: libraryDisplay(derivation.face) } } : {}),
  };
}

/** The face in the form the library metadata states a screen (`extensions.display`). */
function libraryDisplay({ material, surface, sizeMm, digits }: DisplayFace): Record<string, unknown> {
  return { node: `material:${material}`, type: 'picture', visibleWindowMm: [...sizeMm], surface, ...(digits ? { digits } : {}) };
}
