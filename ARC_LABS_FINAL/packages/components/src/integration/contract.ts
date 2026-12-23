/**
 * Component definitions of this library in the form of the shared contract (@notreda/shared).
 *
 * `toContractDefinition` is the single place where the rich metadata of the library
 * (`assets/metadata/<id>.json`) becomes the `ComponentDefinition` every other NOTREDA Labs
 * module works with. Besides the fields of the contract itself it writes one extension per
 * consumer, in the namespace the contract reserves for that module:
 *
 *   @notreda/components     library data the contract has no field for (role, contacts, ratings)
 *   @notreda/engine3d       contact kinds, wire anchors, bounds, collision volumes, placement
 *                           rules and visual bindings of the 3D engine
 *   @notreda/simulation     model, pin map, parameter map, fixed values, ratings
 *   @notreda/pcb-schematic  symbol, pin map, footprint
 *
 * Pins and contacts
 * -----------------
 * The library describes an electrical pin with one or more physical contacts ("connection
 * points"): a breadboard strip has five tie points, a pin header pin has a tail and a top, a
 * board pin may also be on a programming header. The contract addresses a terminal with one
 * `pinId`, and a breadboard hole must be addressable on its own (one lead per hole). Contacts
 * therefore become contract pins:
 *
 *   - a pin with one contact keeps its ID                       anode            -> "anode"
 *   - further contacts of a pin get "<pin>.<contact>"           d13 / icsp_3     -> "d13.icsp_3"
 *   - breadboard tie points are named by the tie point          r01_ae / a1      -> "a1"
 *
 * and the contacts of one pin are joined by `internalConnections`, together with the internal
 * connections the library declares between pins. `electricalPinOf` gives the electrical pin of
 * any contact; the simulation, schematic and PCB bindings always speak about electrical pins.
 */
import { SCHEMA_VERSION as CONTRACT_SCHEMA_VERSION } from '@notreda/shared';
import type {
  ComponentCategoryId,
  ComponentDefinition as ContractDefinition,
  ParameterDefinition as ContractParameter,
  ParameterValue as ContractParameterValue,
  PinDefinition as ContractPin,
  PinElectricalType as ContractPinType,
  Vec3 as ContractVec3,
} from '@notreda/shared';
import { COMPONENT_BINDINGS } from '../bindings/componentBindings.js';
import type { ComponentBinding, ComponentRole, PcbBinding, PinNumbering, SchematicBinding, SimulationBinding } from '../bindings/types.js';
import type {
  ComponentDefinition, ConnectionPoint, ElectricalParameter, InteractivePart, PinDefinition, PinElectricalType, Vec3,
} from '../shared/types.js';
import { ComponentLibraryError } from '../validation/index.js';

export const COMPONENTS_MODULE_ID = '@notreda/components';
export const ENGINE3D_MODULE_ID = '@notreda/engine3d';
export const SIMULATION_MODULE_ID = '@notreda/simulation';
export const PCB_SCHEMATIC_MODULE_ID = '@notreda/pcb-schematic';

/** Version of the extension objects written by this file. */
export const EXTENSION_FORMAT_VERSION = '1.0.0';

/** Version of the contract definitions produced from library release 1.0.0. */
export const DEFINITION_VERSION = '1.0.0';

/* ------------------------------------------------------------------ small helpers */

const round = (value: number): number => Math.round(value * 1e4) / 1e4;
const vec = (value: Vec3): ContractVec3 => ({ x: round(value[0]), y: round(value[1]), z: round(value[2]) });
const clip = (text: string, length: number): string => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

/* ------------------------------------------------------------------ categories */

/**
 * The contract knows fourteen categories; the library groups its parts into nine broader ones.
 * A part is filed where a user of an electronics kit looks for it. The library's own category
 * travels in the library extension (`libraryCategory`).
 */
const CATEGORY_BY_ID_PREFIX: readonly (readonly [string, ComponentCategoryId])[] = [
  ['resistor-', 'resistors'],
  ['trimmer-pot-', 'resistors'],
  ['potentiometer-', 'resistors'],
  ['capacitor-', 'capacitors'],
  ['diode-', 'diodes'],
  ['photodiode-', 'diodes'],
  ['bridge-rectifier-', 'diodes'],
  ['led-', 'diodes'],
  ['transistor-', 'transistors'],
  ['mosfet-', 'transistors'],
  ['jfet-', 'transistors'],
  ['scr-', 'transistors'],
  ['triac-', 'transistors'],
  ['optocoupler-', 'integrated-circuits'],
  ['display-', 'displays'],
  ['motor-', 'motors'],
  ['power-supply-lab', 'instruments'],
  ['instrument-', 'instruments'],
  ['breadboard-', 'breadboards'],
];

const CATEGORY_BY_LIBRARY_CATEGORY: Readonly<Record<string, ComponentCategoryId>> = {
  passive: 'basic',
  semiconductor: 'diodes',
  'integrated-circuit': 'integrated-circuits',
  'development-board': 'microcontrollers',
  sensor: 'sensors',
  output: 'basic',
  'switch-relay': 'basic',
  power: 'power-sources',
  prototyping: 'wires',
  instrument: 'instruments',
};

export function contractCategory(definition: Pick<ComponentDefinition, 'id' | 'category' | 'classification'>): ComponentCategoryId {
  // A package that files its own parts (an expansion) is taken at its word.
  if (definition.classification?.contractCategory) return definition.classification.contractCategory;
  for (const [prefix, category] of CATEGORY_BY_ID_PREFIX) {
    if (definition.id.startsWith(prefix)) return category;
  }
  return CATEGORY_BY_LIBRARY_CATEGORY[definition.category] ?? 'basic';
}

/* ------------------------------------------------------------------ pins and contacts */

const PIN_TYPE_TO_CONTRACT: Readonly<Record<PinElectricalType, ContractPinType>> = {
  passive: 'passive',
  input: 'input',
  output: 'output',
  bidirectional: 'bidirectional',
  'power-in': 'power-in',
  'power-out': 'power-out',
  ground: 'ground',
  'open-collector': 'open-collector',
  'open-drain': 'open-collector',
  'open-emitter': 'open-emitter',
  'tri-state': 'tri-state',
  'analog-in': 'analog',
  'analog-out': 'analog',
  'no-connect': 'no-connect',
};

/** Mechanical contact styles of the 3D engine (`PinContactKind` of @notreda/engine3d). */
export type EngineContactKind = 'lead' | 'male-pin' | 'female-socket' | 'breadboard-hole' | 'pad' | 'screw-terminal';

const TIE_POINT_CONNECTOR = 'breadboard-tie-point';

/** Connector type of the library -> contact style of the engine. */
const CONTACT_BY_CONNECTOR: Readonly<Record<string, EngineContactKind>> = {
  'tht-lead': 'lead',
  'ic-lead': 'lead',
  'wire-end': 'lead',
  'header-pin-0.64': 'male-pin',
  'dupont-male': 'male-pin',
  'jst-ph-header-2.0': 'male-pin',
  'header-socket-2.54': 'female-socket',
  'dupont-female': 'female-socket',
  [TIE_POINT_CONNECTOR]: 'breadboard-hole',
  'smd-pad': 'pad',
  'mounting-tab': 'pad',
  'solder-lug': 'pad',
  'battery-terminal': 'pad',
  'battery-snap-9v': 'pad',
  'battery-holder-contact': 'pad',
  'binding-post-4mm': 'screw-terminal',
  // Contact types of expansion packages (NOTREDA Component).
  'solder-pad': 'pad',
  'castellated-pad': 'pad',
  'header-pin-0.50': 'male-pin',
  'wire-to-board-pin': 'male-pin',
  'screw-terminal': 'screw-terminal',
  'wire-clamp': 'screw-terminal',
  // The tail of a fixed lead wire: a wire is attached to it, it is not plugged in as a lead.
  'wire-tail': 'pad',
  'bnc-socket': 'pad',
  'sma-plug': 'pad',
  'fuse-cap': 'pad',
  // Sockets that take the pins of another part: an IC socket, a hole of a perforated board.
  'ic-socket-contact': 'female-socket',
  'prototype-hole': 'female-socket',
};

const SOCKET_CONTACTS: ReadonlySet<EngineContactKind> = new Set(['female-socket', 'breadboard-hole']);
const PLUG_CONTACTS: ReadonlySet<EngineContactKind> = new Set(['lead', 'male-pin']);

/** One physical contact of the library as a pin of the contract. */
export interface ExpandedContact {
  /** Pin ID in the contract definition. */
  pinId: string;
  /** Electrical pin of the library this contact belongs to. */
  electricalPinId: string;
  pin: PinDefinition;
  point: ConnectionPoint;
  /** True for the contact that carries the ID of the electrical pin itself. */
  primary: boolean;
  contact: EngineContactKind;
}

/** Contract pin ID of a contact (see the note on pins and contacts at the top of this file). */
export function contactPinId(pin: PinDefinition, point: ConnectionPoint, index: number): string {
  if (point.connector === TIE_POINT_CONNECTOR) return point.id;
  return index === 0 ? pin.id : `${pin.id}.${point.id}`;
}

export function expandContacts(definition: ComponentDefinition): ExpandedContact[] {
  const contacts: ExpandedContact[] = [];
  const seen = new Set<string>();
  for (const pin of definition.pins) {
    pin.connectionPoints.forEach((point, index) => {
      const pinId = contactPinId(pin, point, index);
      if (seen.has(pinId)) {
        throw new ComponentLibraryError('INVALID_DEFINITION', { id: definition.id, detail: `contact "${pinId}" is not unique` });
      }
      seen.add(pinId);
      contacts.push({
        pinId,
        electricalPinId: pin.id,
        pin,
        point,
        primary: pinId === pin.id,
        contact: CONTACT_BY_CONNECTOR[point.connector] ?? 'pad',
      });
    });
  }
  return contacts;
}

/** Disjoint groups of contract pins that are one conductor inside the part. */
function internalGroups(definition: ComponentDefinition, contacts: readonly ExpandedContact[]): { id: string; name: string; pinIds: string[] }[] {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    parent.set(id, root);
    return root;
  };
  for (const contact of contacts) parent.set(contact.pinId, contact.pinId);

  const contactsOfPin = new Map<string, string[]>();
  for (const contact of contacts) {
    const list = contactsOfPin.get(contact.electricalPinId);
    if (list) list.push(contact.pinId);
    else contactsOfPin.set(contact.electricalPinId, [contact.pinId]);
  }
  const join = (pinIds: readonly string[]): void => {
    const [first, ...rest] = pinIds;
    if (first === undefined) return;
    for (const other of rest) parent.set(find(other), find(first));
  };
  for (const pinIds of contactsOfPin.values()) join(pinIds);
  for (const group of definition.internalConnections) {
    join(group.flatMap((electricalPinId) => contactsOfPin.get(electricalPinId) ?? []));
  }

  const members = new Map<string, string[]>();
  for (const contact of contacts) {
    const root = find(contact.pinId);
    const list = members.get(root);
    if (list) list.push(contact.pinId);
    else members.set(root, [contact.pinId]);
  }
  const electricalPinOfContact = new Map(contacts.map((contact) => [contact.pinId, contact.pin] as const));
  const groups: { id: string; name: string; pinIds: string[] }[] = [];
  for (const pinIds of members.values()) {
    if (pinIds.length < 2) continue;
    const pin = electricalPinOfContact.get(pinIds[0] as string) as PinDefinition;
    groups.push({ id: pin.id, name: clip(pin.displayName?.tr ?? pin.name, 64), pinIds });
  }
  return groups;
}

function toContractPins(contacts: readonly ExpandedContact[]): ContractPin[] {
  return contacts.map(({ pinId, pin, point, primary, contact }) => {
    const tiePoint = point.connector === TIE_POINT_CONNECTOR;
    const baseName = pin.displayName?.tr ?? pin.name;
    const name = tiePoint ? point.id.toUpperCase() : primary ? baseName : `${baseName} (${point.id})`;
    // Plugs keep the library's direction (from the body towards the tip). Sockets are stored
    // as the direction INTO the socket, which is the opposite of the library's outward vector:
    // that is the convention a plug is matched against when it is seated.
    const sign = SOCKET_CONTACTS.has(contact) ? -1 : 1;
    const result: ContractPin = {
      id: pinId,
      name: clip(name, 64),
      number: clip(tiePoint ? point.id : pin.number, 16),
      electricalType: PIN_TYPE_TO_CONTRACT[pin.electricalType] ?? 'passive',
      position: vec(point.position),
      direction: vec([sign * point.direction[0], sign * point.direction[1], sign * point.direction[2]]),
    };
    // What the pin is, in words ("Katot", "Emiter"), where the name is only its designation.
    if (primary && !tiePoint && pin.noteTr && pin.displayName?.tr === pin.name) result.description = { tr: clip(pin.noteTr, 2000) };
    return result;
  });
}

/* ------------------------------------------------------------------ parameters */

const COLOUR_NAMES: Readonly<Record<string, { tr: string; en: string }>> = {
  '#e0261c': { tr: 'Kırmızı', en: 'Red' },
  '#2fbf4a': { tr: 'Yeşil', en: 'Green' },
  '#2463ff': { tr: 'Mavi', en: 'Blue' },
  '#f2c31f': { tr: 'Sarı', en: 'Yellow' },
  '#f5f5f0': { tr: 'Beyaz', en: 'White' },
  '#ff7a1a': { tr: 'Turuncu', en: 'Orange' },
  '#c22b2e': { tr: 'Kırmızı', en: 'Red' },
  '#151515': { tr: 'Siyah', en: 'Black' },
  '#e2c21f': { tr: 'Sarı', en: 'Yellow' },
  '#2e8f4a': { tr: 'Yeşil', en: 'Green' },
  '#2463c4': { tr: 'Mavi', en: 'Blue' },
  '#e2731d': { tr: 'Turuncu', en: 'Orange' },
  '#eceae4': { tr: 'Beyaz', en: 'White' },
  '#6b4423': { tr: 'Kahverengi', en: 'Brown' },
  '#7a3fa0': { tr: 'Mor', en: 'Violet' },
  '#8b8d90': { tr: 'Gri', en: 'Grey' },
};

type OptionLabels = Readonly<Record<string, { tr: string; en: string }>>;

/** Selector of a multimeter. */
const METER_MODES: OptionLabels = {
  off: { tr: 'Kapalı', en: 'Off' },
  'dc-voltage': { tr: 'DC gerilim (V⎓)', en: 'DC voltage (V⎓)' },
  'ac-voltage': { tr: 'AC gerilim (V~)', en: 'AC voltage (V~)' },
  'dc-current': { tr: 'DC akım (A⎓)', en: 'DC current (A⎓)' },
  'ac-current': { tr: 'AC akım (A~)', en: 'AC current (A~)' },
  resistance: { tr: 'Direnç (Ω)', en: 'Resistance (Ω)' },
  continuity: { tr: 'Süreklilik (sesli)', en: 'Continuity (beeper)' },
  diode: { tr: 'Diyot sınaması', en: 'Diode test' },
  frequency: { tr: 'Frekans (Hz)', en: 'Frequency (Hz)' },
};

const WAVEFORMS: OptionLabels = {
  sine: { tr: 'Sinüs', en: 'Sine' },
  square: { tr: 'Kare', en: 'Square' },
  triangle: { tr: 'Üçgen', en: 'Triangle' },
};

const SCOPE_CHANNELS: OptionLabels = Object.fromEntries(
  ['1', '2', '3', '4'].map((channel) => [channel, { tr: `Kanal ${channel}`, en: `Channel ${channel}` }]),
);

const NO_KEY: OptionLabels = { none: { tr: 'Basılı değil', en: 'Not pressed' } };

/** What the options of a choice list are called, by parameter ID. */
const OPTION_LABELS: Readonly<Record<string, OptionLabels>> = {
  taper: { linear: { tr: 'Doğrusal', en: 'Linear' }, audio: { tr: 'Logaritmik (ses)', en: 'Logarithmic (audio)' } },
  position: { '1': { tr: 'Konum 1 (ortak uç – 1)', en: 'Position 1 (common to 1)' }, '3': { tr: 'Konum 3 (ortak uç – 3)', en: 'Position 3 (common to 3)' } },
  mode: METER_MODES,
  meterMode: METER_MODES,
  waveform: WAVEFORMS,
  waveform1: WAVEFORMS,
  waveform2: WAVEFORMS,
  triggerSource: SCOPE_CHANNELS,
  triggerSource4: SCOPE_CHANNELS,
  conversion: { averaged: { tr: 'Ortalama (hızlı)', en: 'Averaged (fast)' }, switching: { tr: 'Anahtarlamalı (ayrıntılı)', en: 'Switching (detailed)' } },
  key: NO_KEY,
  remoteKey: NO_KEY,
};

/** Options that are numbers written as decimal strings (the steps of a range switch), by parameter ID: unit and what one step is per. */
const NUMERIC_OPTION_UNITS: Readonly<Record<string, { unit: string; per: { tr: string; en: string } | null; prefix?: string }>> = {
  timeDiv: { unit: 's', per: { tr: '/böl', en: '/div' } },
  voltsDiv1: { unit: 'V', per: { tr: '/böl', en: '/div' } },
  voltsDiv2: { unit: 'V', per: { tr: '/böl', en: '/div' } },
  voltsDiv3: { unit: 'V', per: { tr: '/böl', en: '/div' } },
  voltsDiv4: { unit: 'V', per: { tr: '/böl', en: '/div' } },
  range: { unit: 'Hz', per: null, prefix: '×' },
};

const SI_PREFIXES: readonly (readonly [number, string])[] = [
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
];

/** "0.002" of a time base -> "2 ms/böl": the step as it is printed around the knob. */
function numericOptionLabel(value: string, unit: string, per: { tr: string; en: string } | null, prefix = ''): { tr: string; en: string } | null {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  const [factor, symbol] = SI_PREFIXES.find(([scale]) => number >= scale * 0.9999) ?? (SI_PREFIXES[SI_PREFIXES.length - 1] as readonly [number, string]);
  const scaled = Number((number / factor).toPrecision(4));
  const text = (decimal: string, suffix: string): string => `${prefix}${String(scaled).replace('.', decimal)} ${symbol}${unit}${suffix}`;
  return { tr: text(',', per?.tr ?? ''), en: text('.', per?.en ?? '') };
}

function optionLabel(parameter: ElectricalParameter, value: string): { tr: string; en?: string } {
  if (parameter.valueType === 'color') return COLOUR_NAMES[value.toLowerCase()] ?? { tr: value };
  const numeric = NUMERIC_OPTION_UNITS[parameter.id];
  if (numeric) {
    const label = numericOptionLabel(value, numeric.unit, numeric.per, numeric.prefix);
    if (label) return label;
  }
  return OPTION_LABELS[parameter.id]?.[value] ?? { tr: value };
}

function toContractParameter(parameter: ElectricalParameter): ContractParameter {
  const result: ContractParameter = {
    id: parameter.id,
    name: { tr: parameter.name.tr, ...(parameter.name.en ? { en: parameter.name.en } : {}) },
    kind: 'number',
    default: parameter.default,
  };
  if (parameter.unitSymbol) result.unit = clip(parameter.unitSymbol, 16);
  if (parameter.noteTr) result.description = { tr: clip(parameter.noteTr, 2000) };
  if (parameter.valueType === 'boolean') {
    result.kind = 'boolean';
  } else if (parameter.valueType === 'enum' || parameter.valueType === 'color') {
    result.kind = 'enum';
    result.default = String(parameter.default);
    result.options = (parameter.options ?? [parameter.default]).map((option) => ({
      value: String(option),
      label: optionLabel(parameter, String(option)),
    }));
  } else {
    if (typeof parameter.min === 'number') result.min = parameter.min;
    if (typeof parameter.max === 'number') result.max = parameter.max;
  }
  return result;
}

/* ------------------------------------------------------------------ extension: 3D engine */

interface Box {
  min: ContractVec3;
  max: ContractVec3;
}

interface EngineVisualBinding {
  id: string;
  kind: 'emissive' | 'translate' | 'rotate' | 'visibility' | 'display' | 'color';
  node: string;
  channel: string;
  color?: string;
  maxIntensity?: number;
  axis?: ContractVec3;
  distance?: number;
  pivot?: ContractVec3;
  /** kind 'display': a glass that shows the picture, or lamps that take their light from it. */
  surface?: 'screen' | 'lamps';
}

/**
 * A part of the model the user operates in the 3D view (`PartControl` of @notreda/engine3d):
 * which parameter it sets, how it is operated and where the parameter puts the part.
 */
export interface EnginePartControl {
  id: string;
  node: string;
  property: string;
  action: 'momentary' | 'toggle' | 'cycle' | 'adjust';
  options?: (string | number | boolean)[];
  optionLabels?: string[];
  min?: number;
  max?: number;
  step?: number;
  wrap?: boolean;
  label?: string;
  unit?: string;
  channel?: string;
  from?: number;
  to?: number;
}

/** `extensions['@notreda/engine3d']` of a definition (format of @notreda/engine3d, SHARED_CONTRACT.md §9). */
export interface EngineExtension {
  formatVersion: string;
  category: string;
  bounds: Box;
  collision?: (Box & { id: string; role: 'body' | 'pin' })[];
  placement: {
    mounting: 'free' | 'through-hole' | 'plug-in' | 'surface';
    rotationStep: number;
    allowTilt?: boolean;
    /** Pins that are seated together when the part is plugged into a host; all plug-like pins when absent. */
    insertionPins?: string[];
    supportSurfaces?: { id: string; y: number; min: { x: number; z: number }; max: { x: number; z: number } }[];
  };
  pinDefaults?: { contact: EngineContactKind };
  pins?: Record<string, { contact: EngineContactKind; label?: string; wireAnchor?: ContractVec3; anchorNode?: string }>;
  connectionGroups?: { id: string; name?: string }[];
  visualBindings?: EngineVisualBinding[];
  /** Buttons, knobs and switch sliders the user operates with the pointer in the 3D view. */
  controls?: EnginePartControl[];
}

/** Target of a visual binding that addresses a material of the model instead of a node. */
const materialTarget = (material: string): string => `material:${material}`;

const INDICATOR_COLOURS: Readonly<Record<string, string>> = {
  amber: '#ffb020',
  green: '#3ddc61',
  red: '#ff3b2f',
  blue: '#3b82ff',
  yellow: '#ffd21f',
  white: '#ffffff',
};

const MOUNTING: Readonly<Record<string, EngineExtension['placement']['mounting']>> = {
  tht: 'through-hole',
  smd: 'surface',
  module: 'plug-in',
  board: 'free',
  panel: 'free',
  free: 'free',
  base: 'free',
};

/** Smallest half width of a lead's collision volume, in millimetres. */
const MIN_LEAD_HALF_WIDTH = 0.3;

function collisionVolumes(definition: ComponentDefinition, contacts: readonly ExpandedContact[]): EngineExtension['collision'] {
  const { min, max } = definition.physical.boundingBox;
  // Leads reach below the seating plane (y = 0) and are meant to enter a host. They get "pin"
  // volumes, which never block against the host, and the body ends at the seating plane.
  const plugs = contacts.filter((contact) => PLUG_CONTACTS.has(contact.contact) && contact.point.direction[1] < -0.7);
  if (plugs.length === 0 || min[1] >= -0.05 || max[1] <= 0.05) return undefined;
  const volumes: NonNullable<EngineExtension['collision']> = [
    { id: 'body', role: 'body', min: vec([min[0], 0, min[2]]), max: vec(max) },
  ];
  for (const { pinId, point } of plugs) {
    const half = Math.max(MIN_LEAD_HALF_WIDTH, (point.contact.sizeMm[0] ?? 0.6) / 2);
    const length = point.contact.lengthMm ?? -min[1];
    const [x, , z] = point.position;
    volumes.push({
      id: `lead-${pinId}`,
      role: 'pin',
      min: vec([x - half, Math.max(min[1], -length), z - half]),
      max: vec([x + half, 0, z + half]),
    });
  }
  return volumes;
}

function interactiveBinding(part: InteractivePart, index: number): EngineVisualBinding | null {
  if (!part.parameter) return null;
  const axis = vec(part.axis);
  const [start, end] = [part.limits[0] ?? 0, part.limits[1] ?? 0];
  const id = `part-${index + 1}`;
  switch (part.kind) {
    case 'push':
    case 'linear':
      // Channel value 0..1 moves the part from limits[0] to limits[1] millimetres.
      return { id, kind: 'translate', node: part.node, channel: part.parameter, axis, distance: round(end - start) };
    case 'rotary':
    case 'rotary-continuous':
      // Channel value in degrees about the axis through the pivot.
      return { id, kind: 'rotate', node: part.node, channel: `${part.parameter}Deg`, axis, pivot: vec(part.pivot) };
    default:
      return null;
  }
}

function visualBindings(definition: ComponentDefinition): EngineVisualBinding[] {
  const bindings: EngineVisualBinding[] = [];
  const colourParameter = definition.electrical.parameters.find((parameter) => parameter.valueType === 'color');
  for (const dynamic of definition.dynamicMaterials) {
    if (dynamic.role !== 'light-emitter') continue;
    if (dynamic.material === 'NL_dyn_segment') continue; // segments are separate nodes, see below
    bindings.push({
      id: `glow-${bindings.length + 1}`,
      kind: 'emissive',
      node: materialTarget(dynamic.material),
      channel: 'brightness',
      // The colour the user chose for the part; without such a parameter, the colour of the light
      // the definition states for the material.
      color: typeof colourParameter?.default === 'string' ? colourParameter.default : (dynamic.colour ?? '#ff3b2f'),
      maxIntensity: 2.4,
    });
  }
  const segments = definition.extensions.segments;
  if (segments && typeof segments === 'object') {
    for (const [segment, node] of Object.entries(segments as Record<string, unknown>)) {
      if (typeof node !== 'string') continue;
      bindings.push({ id: `segment-${segment}`, kind: 'emissive', node, channel: `segment_${segment}`, color: '#ff3b2f', maxIntensity: 2.2 });
    }
  }
  const indicators = definition.extensions.indicators;
  if (Array.isArray(indicators)) {
    for (const indicator of indicators as { node?: unknown; name?: unknown; colour?: unknown }[]) {
      if (typeof indicator.node !== 'string' || typeof indicator.name !== 'string') continue;
      bindings.push({
        id: `indicator-${indicator.name}`,
        kind: 'emissive',
        node: indicator.node,
        channel: `indicator_${indicator.name}`,
        color: INDICATOR_COLOURS[String(indicator.colour)] ?? '#ffb020',
        maxIntensity: 2,
      });
    }
  }
  definition.interactiveParts.forEach((part, index) => {
    const binding = interactiveBinding(part, index);
    if (binding) bindings.push(binding);
  });
  // The screen of an instrument or a display module: the application draws what the simulation
  // reports onto this node. Without a picture the model keeps its own dark screen.
  const display = displayOf(definition);
  if (display) bindings.push({ id: 'display', kind: 'display', node: display.node, channel: 'display', ...(display.surface === 'lamps' ? { surface: 'lamps' } : {}) });
  // A material that takes the colour of a parameter - the insulation of a jumper wire, the lens of
  // an LED - is painted with the colour the user chose for the part.
  definition.dynamicMaterials.forEach((dynamic, index) => {
    if (!dynamic.parameter) return;
    const parameter = definition.electrical.parameters.find((candidate) => candidate.id === dynamic.parameter);
    if (parameter?.valueType !== 'color') return;
    bindings.push({ id: `colour-${index + 1}`, kind: 'color', node: materialTarget(dynamic.material), channel: parameter.id });
  });
  return bindings;
}

/** What a model declares about its screen (`extensions.display` of the library metadata). */
export interface LibraryDisplay {
  /** Node of the model that carries the picture, with UV 0..1 across the visible window. */
  node: string;
  /**
   * "multimeter", "oscilloscope", "function-generator", "instrument-readout", "character-lcd",
   * "graphic-oled", or "picture": whatever the simulation reports for the part, laid out as `digits` says.
   */
  type: string;
  /** Size of the visible window in millimetres (width, height). */
  sizeMm: [number, number];
  columns?: number;
  rows?: number;
  pixels?: [number, number];
  divisions?: [number, number];
  /** `lamps`: the picture is the light of separate lamps (segments, LEDs) of the model. A glass otherwise. */
  surface?: 'lamps';
  /** Where the seven-segment digits stand on the visible window, in millimetres. */
  digits?: LibraryDigits;
}

export interface LibraryDigits {
  /** Left edge of every digit. */
  left: readonly number[];
  /** Width and height of a digit without its decimal point. */
  size: readonly [number, number];
  /** Middle of the colon, when the display has one. */
  colon?: number;
}

const isPair = (value: unknown): value is [number, number] =>
  Array.isArray(value) && value.length === 2 && value.every((entry) => typeof entry === 'number' && Number.isFinite(entry) && entry > 0);

function displayOf(definition: ComponentDefinition): LibraryDisplay | null {
  const raw = definition.extensions.display;
  if (!raw || typeof raw !== 'object') return null;
  const { node, type, visibleWindowMm, activeAreaMm, columns, rows, pixels, divisions, surface, digits } = raw as Record<string, unknown>;
  if (typeof node !== 'string' || typeof type !== 'string') return null;
  const size = isPair(visibleWindowMm) ? visibleWindowMm : isPair(activeAreaMm) ? activeAreaMm : null;
  if (!size) return null;
  const display: LibraryDisplay = { node, type, sizeMm: [size[0], size[1]] };
  if (typeof columns === 'number' && typeof rows === 'number') {
    display.columns = columns;
    display.rows = rows;
  }
  if (isPair(pixels)) display.pixels = [pixels[0], pixels[1]];
  if (isPair(divisions)) display.divisions = [divisions[0], divisions[1]];
  if (surface === 'lamps') display.surface = 'lamps';
  // Measured by this package (expansions/devices/faces.ts), not read from the metadata of a part.
  if (digits && typeof digits === 'object') display.digits = digits as LibraryDigits;
  return display;
}

/** A push part with one of these parameters springs back when it is let go. */
const MOMENTARY_PARAMETER = /^pressed$|Pressed$/;
/** Categories whose moving parts are moved by the circuit, not by the hand of the user. */
const DRIVEN_CATEGORIES = new Set(['output']);

/**
 * The parts of a component the user operates in the 3D view. A part qualifies when it moves with
 * a parameter the user may change; the horn of a servo or the shaft of a motor follows the
 * simulation and is no control.
 */
function partControls(definition: ComponentDefinition): EnginePartControl[] {
  if (DRIVEN_CATEGORIES.has(definition.category)) return [];
  const controls: EnginePartControl[] = [];
  definition.interactiveParts.forEach((part, index) => {
    const binding = interactiveBinding(part, index);
    const parameter = part.parameter ? definition.electrical.parameters.find((candidate) => candidate.id === part.parameter) : undefined;
    if (!binding || !parameter || !parameter.editable || parameter.kind !== 'configurable') return;
    const control: EnginePartControl = {
      id: `control-${index + 1}`,
      node: part.node,
      property: parameter.id,
      action: 'adjust',
      label: clip(parameter.name.tr, 80),
      channel: binding.channel,
      // A translation is declared with its full travel; a rotation takes the angle itself.
      from: binding.kind === 'translate' ? 0 : round(part.limits[0] ?? 0),
      to: binding.kind === 'translate' ? 1 : round(part.limits[1] ?? 0),
    };
    if (parameter.valueType === 'boolean') {
      control.action = part.kind === 'push' && MOMENTARY_PARAMETER.test(parameter.id) ? 'momentary' : 'toggle';
    } else if (parameter.valueType === 'enum') {
      const options = (parameter.options ?? [parameter.default]).map(String);
      control.action = options.length === 2 ? 'toggle' : 'cycle';
      control.options = options;
      control.optionLabels = options.map((option) => clip(optionLabel(parameter, option).tr, 80));
    } else if (parameter.valueType === 'number' && typeof parameter.min === 'number' && typeof parameter.max === 'number' && parameter.max > parameter.min) {
      control.min = parameter.min;
      control.max = parameter.max;
      if (part.kind === 'rotary-continuous') control.wrap = true;
      if (parameter.unitSymbol) control.unit = clip(parameter.unitSymbol, 16);
    } else {
      return;
    }
    controls.push(control);
  });
  return controls;
}

export function engineExtension(definition: ComponentDefinition, contacts: readonly ExpandedContact[] = expandContacts(definition)): EngineExtension {
  const { min, max } = definition.physical.boundingBox;
  const isBreadboard = contacts.length > 0 && contacts.every((contact) => contact.contact === 'breadboard-hole');
  const extension: EngineExtension = {
    formatVersion: EXTENSION_FORMAT_VERSION,
    category: definition.category,
    bounds: { min: vec(min), max: vec(max) },
    placement: {
      mounting: MOUNTING[definition.mounting.type] ?? 'free',
      rotationStep: definition.mounting.placement.rotationStepDeg || 90,
    },
  };
  const collision = collisionVolumes(definition, contacts);
  if (collision) extension.collision = collision;

  if (isBreadboard) {
    // Tie points are GPU instances without anchor nodes: one default covers all of them.
    extension.pinDefaults = { contact: 'breadboard-hole' };
    extension.placement.allowTilt = false;
    extension.placement.supportSurfaces = [{ id: 'top', y: round(max[1]), min: { x: round(min[0]), z: round(min[2]) }, max: { x: round(max[0]), z: round(max[2]) } }];
  } else {
    extension.pins = {};
    for (const { pinId, pin, point, contact } of contacts) {
      const entry: NonNullable<EngineExtension['pins']>[string] = { contact, label: clip(pin.number, 16) };
      // The engine checks that the anchor node of the model lies on the pin. Where the library places
      // the contact away from the node (a lead: node at the tip, contact at the seating plane) the
      // model was checked when the package was imported and no node is named here.
      if (point.node && !point.anchorOffsetMm) entry.anchorNode = point.node;
      if (PLUG_CONTACTS.has(contact)) {
        // A clip or a wire end attaches just above the point where the lead enters a host.
        entry.wireAnchor = vec([
          point.position[0] - point.direction[0] * 0.3,
          point.position[1] - point.direction[1] * 0.3,
          point.position[2] - point.direction[2] * 0.3,
        ]);
      }
      extension.pins[pinId] = entry;
    }
    if (definition.mounting.placement.insertion === 'downward-plugs') {
      // Only what points down goes into a host; a header on top of the part or the mating side of
      // a connector pin stays free.
      const plugs = contacts.filter((contact) => PLUG_CONTACTS.has(contact.contact));
      const downward = plugs.filter((contact) => contact.point.direction[1] < -0.7);
      if (downward.length !== plugs.length) extension.placement.insertionPins = downward.map((contact) => contact.pinId);
    }
  }
  const bindings = visualBindings(definition);
  if (bindings.length > 0) extension.visualBindings = bindings;
  const controls = partControls(definition);
  if (controls.length > 0) extension.controls = controls;
  return extension;
}

/* ------------------------------------------------------------------ extensions: simulation, schematic, PCB */

/** `extensions['@notreda/simulation']` of a definition. */
export type SimulationExtension =
  | { formatVersion: string; kind: 'connectivity' }
  | {
      formatVersion: string;
      kind: 'model';
      modelId: string;
      /** Model pin ID -> electrical pin ID of the definition. */
      pinMap: Record<string, string>;
      unconnectedModelPins?: string[];
      /** Parameter ID of the definition -> model parameter name (instance values). */
      parameterMap: Record<string, string>;
      /** Parameter ID of the definition -> named value conversion. */
      transforms?: Record<string, string>;
      /** Parameter ID of the definition -> environment input of the simulation. */
      environment?: Record<string, string>;
      /** Model parameter name -> value given by this part (presets, characteristics of the part). */
      fixed: Record<string, ContractParameterValue>;
      /** Limits of this part for the limit warnings of the simulation, with their origin. */
      ratings?: Record<string, number | string>;
      note?: { tr: string; en?: string };
    };

export function simulationExtension(definition: ComponentDefinition, binding: SimulationBinding): SimulationExtension {
  if (binding.kind === 'connectivity') return { formatVersion: EXTENSION_FORMAT_VERSION, kind: 'connectivity' };
  const parameters = new Map(definition.electrical.parameters.map((parameter) => [parameter.id, parameter] as const));
  const missing = (parameterId: string): never => {
    throw new ComponentLibraryError('INVALID_DEFINITION', {
      id: definition.id,
      detail: `the simulation binding names the unknown parameter "${parameterId}"`,
    });
  };

  const parameterMap: Record<string, string> = {};
  const fixed: Record<string, ContractParameterValue> = { ...binding.fixed };
  for (const [parameterId, modelParameter] of Object.entries(binding.parameters ?? {})) {
    const parameter = parameters.get(parameterId) ?? missing(parameterId);
    // What the user may edit is passed per instance; a characteristic belongs to the part.
    if (parameter.kind === 'configurable') parameterMap[parameterId] = modelParameter;
    else fixed[modelParameter] = parameter.default;
  }
  const extension: SimulationExtension = {
    formatVersion: EXTENSION_FORMAT_VERSION,
    kind: 'model',
    modelId: binding.modelId,
    pinMap: { ...binding.pinMap },
    parameterMap,
    fixed,
  };
  if (binding.unconnectedModelPins?.length) extension.unconnectedModelPins = [...binding.unconnectedModelPins];
  if (binding.transforms) extension.transforms = { ...binding.transforms };
  if (binding.environment) {
    extension.environment = {};
    for (const [parameterId, input] of Object.entries(binding.environment)) {
      if (!parameters.has(parameterId)) missing(parameterId);
      extension.environment[parameterId] = input;
    }
  }
  if (binding.ratings) {
    const ratings: Record<string, number | string> = {};
    const sources = new Set<string>();
    for (const [field, parameterId] of Object.entries(binding.ratings)) {
      const parameter = parameters.get(parameterId) ?? missing(parameterId);
      if (typeof parameter.default === 'number' && Number.isFinite(parameter.default)) {
        ratings[field] = parameter.default;
        sources.add(parameter.source);
      }
    }
    if (Object.keys(ratings).length > 0) {
      ratings.source = `@notreda/components (${[...sources].sort().join(', ')})`;
      extension.ratings = ratings;
    }
  }
  if (binding.note) extension.note = { ...binding.note };
  return extension;
}

/** `extensions['@notreda/pcb-schematic']` of a definition. */
export interface PcbSchematicExtension {
  formatVersion: string;
  /** "part": symbol and footprint; "prototyping": connectivity only, never on a schematic or a board. */
  role: ComponentRole;
  symbolId?: string;
  /** Symbol pin ID -> electrical pin ID of the definition. */
  pinMap?: Record<string, string>;
  footprintId?: string;
  footprintMatch?: 'exact' | 'compatible';
  /** "off-board": the footprint is a row of wire pads for a part that is not mounted on the board. */
  footprintMounting?: 'off-board';
  /** Pad numbers that are wire pads next to a board-mounted part; they do not lie under its pins. */
  wirePads?: string[];
  /** "part": symbol pins and pads carry the pin numbers of the part (see `PinNumbering`). Absent: "symbol". */
  numbering?: PinNumbering;
  notes?: { tr: string; en?: string }[];
}

export function pcbSchematicExtension(role: ComponentRole, schematic?: SchematicBinding, pcb?: PcbBinding, numbering?: PinNumbering): PcbSchematicExtension {
  const extension: PcbSchematicExtension = { formatVersion: EXTENSION_FORMAT_VERSION, role };
  if (numbering === 'part') extension.numbering = 'part';
  const notes: { tr: string; en?: string }[] = [];
  if (schematic) {
    extension.symbolId = schematic.symbolId;
    extension.pinMap = { ...schematic.pinMap };
    if (schematic.note) notes.push({ ...schematic.note });
  }
  if (pcb) {
    extension.footprintId = pcb.footprintId;
    extension.footprintMatch = pcb.match;
    if (pcb.mounting === 'off-board') extension.footprintMounting = 'off-board';
    if (pcb.wirePads && pcb.wirePads.length > 0) extension.wirePads = [...pcb.wirePads];
    if (pcb.note) notes.push({ ...pcb.note });
  }
  if (notes.length > 0) extension.notes = notes;
  return extension;
}

/* ------------------------------------------------------------------ extension: library */

/** A limit or a typical value of the part: shown to the user, not editable. */
export interface PartValue {
  id: string;
  name: { tr: string; en?: string };
  kind: 'rating' | 'characteristic';
  value: ContractParameterValue;
  unit?: string;
  source: string;
}

/** Support of a component by the other modules, as computed for COMPONENT_SUPPORT_MATRIX.json. */
export interface ComponentSupport {
  /** 3D model: "validated" when the library validated geometry and anchors against the metadata. */
  model3d: 'validated' | 'available' | 'none';
  /** Capability of the simulation model, "connectivity" for conductors, "none" without a model. */
  simulation: 'validated-full' | 'validated-simplified' | 'experimental' | 'connectivity' | 'none';
  /** Verification of the schematic symbol, "none" without a symbol. */
  schematic: 'datasheet' | 'generic' | 'unverified' | 'none';
  /** PCB footprint: verified land pattern for exactly this package, another usable one, or none. */
  pcb: 'verified' | 'compatible' | 'unverified' | 'none';
  /**
   * "datasheet": the part of an expansion package is simulated by a part-specific model whose values were
   * taken from the manufacturer's datasheet (not from the package's unverified data). Absent otherwise.
   */
  simulationData?: 'datasheet';
}

/** `extensions['@notreda/components']` of a definition. */
export interface LibraryExtension {
  formatVersion: string;
  libraryCategory: string;
  /** Group inside the category of the library panel ("İşlemsel Yükselteçler"), for packages that state one. */
  group?: { id: string; name: { tr: string; en?: string } };
  role: ComponentRole;
  mounting: { type: string; breadboardCompatible: boolean; package?: string };
  /** Contract pin ID of a contact -> electrical pin of the library, for contacts that are not the pin itself. */
  contacts?: Record<string, string>;
  partValues?: PartValue[];
  /**
   * Indicator LEDs of a board that follow the state of a pin: the simulation adapter turns the
   * simulated level of `pin` into the display channel `indicator_<name>`.
   */
  indicators?: { name: string; role: 'pin-state' | 'power'; pin: string; activeLow: boolean }[];
  /**
   * Movable parts that show the value of a parameter (a button cap, a knob, a lever): the
   * channel named here is driven with the parameter, scaled to the travel of the part.
   */
  movableParts?: { parameter: string; channel: string; kind: 'translate' | 'rotate'; from: number; to: number }[];
  /** The screen of the model, when it has one the application draws on. */
  display?: LibraryDisplay;
  validation: { status: string; pinMapping: string; dimensions: string };
  support?: ComponentSupport;
}

function libraryExtension(definition: ComponentDefinition, contacts: readonly ExpandedContact[], role: ComponentRole, support?: ComponentSupport): LibraryExtension {
  const extension: LibraryExtension = {
    formatVersion: EXTENSION_FORMAT_VERSION,
    libraryCategory: definition.category,
    role,
    mounting: {
      type: definition.mounting.type,
      breadboardCompatible: definition.mounting.breadboardCompatible,
      ...(definition.variant.package ? { package: definition.variant.package } : {}),
    },
    validation: {
      status: definition.validation.status,
      pinMapping: definition.validation.pinMappingSource,
      dimensions: definition.physical.dimensionVerification,
    },
  };
  const group = definition.classification?.group;
  if (group) extension.group = { id: group.id, name: { tr: group.names.tr, ...(group.names.en ? { en: group.names.en } : {}) } };
  const secondary = contacts.filter((contact) => !contact.primary);
  if (secondary.length > 0) {
    extension.contacts = Object.fromEntries(secondary.map((contact) => [contact.pinId, contact.electricalPinId]));
  }
  const partValues: PartValue[] = definition.electrical.parameters
    .filter((parameter) => parameter.kind !== 'configurable')
    .map((parameter) => ({
      id: parameter.id,
      name: { tr: parameter.name.tr, ...(parameter.name.en ? { en: parameter.name.en } : {}) },
      kind: parameter.kind as 'rating' | 'characteristic',
      value: parameter.default,
      ...(parameter.unitSymbol ? { unit: parameter.unitSymbol } : {}),
      source: parameter.source,
    }));
  if (partValues.length > 0) extension.partValues = partValues;

  const pinIds = new Set(definition.pins.map((pin) => pin.id));
  const rawIndicators = Array.isArray(definition.extensions.indicators) ? (definition.extensions.indicators as Record<string, unknown>[]) : [];
  const indicators = rawIndicators.flatMap((indicator) => {
    const { name, role, pin } = indicator;
    if (typeof name !== 'string' || typeof pin !== 'string' || !pinIds.has(pin)) return [];
    if (role !== 'pin-state' && role !== 'power') return [];
    return [{ name, role, pin, activeLow: indicator.activeLow === true } as const];
  });
  if (indicators.length > 0) extension.indicators = indicators;

  const movableParts: NonNullable<LibraryExtension['movableParts']> = [];
  for (const part of definition.interactiveParts) {
    const binding = interactiveBinding(part, 0);
    if (!binding || !part.parameter) continue;
    if (binding.kind === 'translate') {
      // A translation is declared with its full travel, so the channel runs from 0 to 1.
      movableParts.push({ parameter: part.parameter, channel: binding.channel, kind: 'translate', from: 0, to: 1 });
    } else {
      // A rotation takes the angle itself, between the two end positions of the part.
      movableParts.push({ parameter: part.parameter, channel: binding.channel, kind: 'rotate', from: part.limits[0] ?? 0, to: part.limits[1] ?? 0 });
    }
  }
  if (movableParts.length > 0) extension.movableParts = movableParts;
  const display = displayOf(definition);
  if (display) extension.display = display;

  if (support) extension.support = support;
  return extension;
}

/* ------------------------------------------------------------------ the definition */

export interface ContractDefinitionOptions {
  /**
   * Binding of this component to the other modules. Defaults to the entry of the library's own
   * table; pass `null` for a component without bindings (for example from an expansion library
   * that brings none).
   */
  binding?: ComponentBinding | null;
  /** Support levels to embed (COMPONENT_SUPPORT_MATRIX.json); they are computed outside this package. */
  support?: ComponentSupport;
  /** Folder of the library's models, thumbnails and metadata inside the application's asset root. */
  assetRoot?: string;
  /** Folders of the symbol and footprint files of @notreda/pcb-schematic inside the asset root. */
  symbolRoot?: string;
  footprintRoot?: string;
  /**
   * Asset path of a footprint that is not a file of `footprintRoot` (a land pattern an expansion
   * package brings). Return undefined for the footprints of @notreda/pcb-schematic.
   */
  footprintAsset?: (footprintId: string) => string | undefined;
}

const stripAssetsFolder = (path: string): string => path.replace(/^assets\//, '');
const joinPath = (root: string, path: string): string => (root ? `${root.replace(/\/+$/, '')}/${path}` : path);

/** The binding the library declares for a component, if any. */
export function bindingOf(componentId: string): ComponentBinding | undefined {
  return Object.prototype.hasOwnProperty.call(COMPONENT_BINDINGS, componentId) ? COMPONENT_BINDINGS[componentId] : undefined;
}

/** Converts a definition of the library into a `ComponentDefinition` of the shared contract. */
export function toContractDefinition(definition: ComponentDefinition, options: ContractDefinitionOptions = {}): ContractDefinition {
  const binding = options.binding === undefined ? bindingOf(definition.id) : (options.binding ?? undefined);
  const role: ComponentRole = binding?.role ?? (definition.category === 'prototyping' ? 'prototyping' : 'part');
  const assetRoot = options.assetRoot ?? 'components';
  const contacts = expandContacts(definition);
  const groups = internalGroups(definition, contacts);
  const engine = engineExtension(definition, contacts);
  if (groups.length > 0) engine.connectionGroups = groups.map(({ id, name }) => ({ id, name }));

  const assets: ContractDefinition['assets'] = { model: joinPath(assetRoot, stripAssetsFolder(definition.assets.model)) };
  if (definition.assets.thumbnail) assets.thumbnail = joinPath(assetRoot, stripAssetsFolder(definition.assets.thumbnail));
  if (binding?.schematic) assets.symbol = joinPath(options.symbolRoot ?? 'pcb/symbols', `${binding.schematic.symbolId}.json`);
  if (binding?.pcb) {
    assets.footprint = options.footprintAsset?.(binding.pcb.footprintId) ?? joinPath(options.footprintRoot ?? 'pcb/footprints', `${binding.pcb.footprintId}.json`);
  }

  const extensions: Record<string, unknown> = {
    [COMPONENTS_MODULE_ID]: libraryExtension(definition, contacts, role, options.support),
    [ENGINE3D_MODULE_ID]: engine,
    [PCB_SCHEMATIC_MODULE_ID]: pcbSchematicExtension(role, binding?.schematic, binding?.pcb, binding?.numbering),
  };
  const simulation = binding?.simulation ? simulationExtension(definition, binding.simulation) : undefined;
  if (simulation) extensions[SIMULATION_MODULE_ID] = simulation;

  const result: ContractDefinition = {
    schemaVersion: CONTRACT_SCHEMA_VERSION,
    id: definition.id,
    version: DEFINITION_VERSION,
    name: { tr: clip(definition.names.tr, 2000), ...(definition.names.en ? { en: clip(definition.names.en, 2000) } : {}) },
    description: { tr: clip(definition.description.tr, 2000), ...(definition.description.en ? { en: clip(definition.description.en, 2000) } : {}) },
    category: contractCategory(definition),
    tags: definition.keywords.slice(0, 64).map((keyword) => clip(keyword, 48)),
    referencePrefix: definition.referenceDesignatorPrefix,
    pins: toContractPins(contacts),
    parameters: definition.electrical.parameters.filter((parameter) => parameter.kind === 'configurable').map(toContractParameter),
    dimensions: { width: round(definition.physical.size.x), height: round(definition.physical.size.y), depth: round(definition.physical.size.z) },
    assets,
    extensions,
  };
  if (definition.variant.manufacturer) result.manufacturer = clip(definition.variant.manufacturer, 120);
  if (definition.variant.partNumber) result.partNumber = clip(definition.variant.partNumber, 120);
  if (groups.length > 0) result.internalConnections = groups.map((group) => group.pinIds);
  if (simulation?.kind === 'model') {
    result.simulation = { model: simulation.modelId, ...(Object.keys(simulation.parameterMap).length > 0 ? { parameterMap: { ...simulation.parameterMap } } : {}) };
  }
  return result;
}

/* ------------------------------------------------------------------ reading the extensions back */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Library extension of a contract definition, or null for a definition from elsewhere. */
export function readLibraryExtension(definition: Pick<ContractDefinition, 'extensions'>): LibraryExtension | null {
  const raw = definition.extensions?.[COMPONENTS_MODULE_ID];
  return isRecord(raw) && typeof raw.formatVersion === 'string' ? (raw as unknown as LibraryExtension) : null;
}

export function readSimulationExtension(definition: Pick<ContractDefinition, 'extensions'>): SimulationExtension | null {
  const raw = definition.extensions?.[SIMULATION_MODULE_ID];
  return isRecord(raw) && (raw.kind === 'model' || raw.kind === 'connectivity') ? (raw as unknown as SimulationExtension) : null;
}

export function readPcbSchematicExtension(definition: Pick<ContractDefinition, 'extensions'>): PcbSchematicExtension | null {
  const raw = definition.extensions?.[PCB_SCHEMATIC_MODULE_ID];
  return isRecord(raw) && (raw.role === 'part' || raw.role === 'prototyping') ? (raw as unknown as PcbSchematicExtension) : null;
}

/**
 * Electrical pin of a contract pin. Contacts of one pin ("d13.icsp_3") and the tie points of a
 * breadboard strip ("a1") resolve to the pin of the library ("d13", "r01_ae"); every other pin
 * is its own electrical pin.
 */
export function electricalPinOf(definition: Pick<ContractDefinition, 'extensions'>, pinId: string): string {
  return readLibraryExtension(definition)?.contacts?.[pinId] ?? pinId;
}

/** Role of a definition for schematic and PCB: prototyping aids never become symbols or footprints. */
export function roleOf(definition: Pick<ContractDefinition, 'extensions' | 'category'>): ComponentRole {
  return readLibraryExtension(definition)?.role ?? (definition.category === 'breadboards' || definition.category === 'wires' ? 'prototyping' : 'part');
}
