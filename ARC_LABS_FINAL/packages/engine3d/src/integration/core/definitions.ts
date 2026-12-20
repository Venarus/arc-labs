import { PIN_CONTACT_KINDS } from '../../connectivity/compatibility';
import { validateComponentDefinition } from '../../components/definitionValidation';
import type {
  Box3D,
  CollisionBox,
  ComponentDefinition,
  ConfigurableLink,
  ConnectionGroup,
  PartControl,
  PinContactKind,
  PinDefinition,
  PinElectricalType,
  PlacementRules,
  Vec3,
  VisualBinding,
} from '../../shared/contract';
import { EngineError, hasErrors } from '../../shared/errors';
import type {
  ComponentCategoryId,
  ComponentDefinition as CoreComponentDefinition,
  LocalizedText,
  ParameterDefinition as CoreParameterDefinition,
  ParameterValue,
  PinDefinition as CorePinDefinition,
  PinElectricalType as CorePinElectricalType,
} from './contract/types';
import { COMPONENT_CATEGORY_IDS } from './contract/types';
import { SCHEMA_VERSION } from './contract/version';
import { ENGINE3D_MODULE_ID } from './hostTypes';

/**
 * Component definitions: shared contract <-> engine.
 *
 * The shared `ComponentDefinition` describes what every module needs: identity, pins with
 * their positions, permanent internal connections, parameters, outer dimensions and asset
 * paths. The 3D engine needs more than that to let a user build a circuit by hand - what kind
 * of contact a pin is (a lead that goes into a hole, or the hole), where a wire attaches,
 * which volumes collide, how the part may be placed, which nodes of the model a simulation
 * state drives. That additional data travels in `extensions['@notreda/engine3d']` of the
 * definition, the place the contract reserves for module-owned data.
 *
 * A definition without the extension is still usable: the engine then applies the defaults
 * documented at `toEngineDefinition`.
 */

export const DEFINITION_EXTENSION_VERSION = '1.0.0';

export interface EnginePinExtension {
  contact?: PinContactKind;
  /** Engine electrical type, when the contract's type does not map back to it exactly. */
  electricalType?: PinElectricalType;
  /** Short label printed at the pin. Defaults to the pin `number` of the contract. */
  label?: string;
  wireAnchor?: Vec3;
  capacity?: number;
  anchorNode?: string;
}

/** Engine-specific data of a component definition (`extensions['@notreda/engine3d']`). */
export interface EngineDefinitionExtension {
  formatVersion: string;
  /** Category name of the engine when the contract category is a coarser one. */
  category?: string;
  /** Local-space bounds in millimetres. Default: see `defaultBounds`. */
  bounds?: Box3D;
  collision?: CollisionBox[];
  placement?: PlacementRules;
  /** Camera distances for levels of detail of the model. */
  lodDistances?: number[];
  /** Applies to every pin that has no entry of its own in `pins`. */
  pinDefaults?: EnginePinExtension;
  /** Per pin ID. An entry replaces `pinDefaults` as a whole; the two are not merged. */
  pins?: Record<string, EnginePinExtension>;
  /** Identifier and name of the groups in `internalConnections`, by position. */
  connectionGroups?: Array<{ id: string; name?: string }>;
  configurableLinks?: ConfigurableLink[];
  visualBindings?: VisualBinding[];
  /** Parts of the model the user operates with the pointer. */
  controls?: PartControl[];
  /** Opaque symbol reference of the engine definition (the contract field holds an asset path). */
  schematicSymbol?: string;
  temporaryTestAsset?: boolean;
}

// ---------------------------------------------------------------------------------------------
// Small guards for untrusted extension data
// ---------------------------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isVec3(value: unknown): value is Vec3 {
  return (
    isRecord(value) &&
    typeof value.x === 'number' &&
    typeof value.y === 'number' &&
    typeof value.z === 'number' &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y) &&
    Number.isFinite(value.z)
  );
}

function isBox(value: unknown): value is Box3D {
  return isRecord(value) && isVec3(value.min) && isVec3(value.max);
}

const copyVec3 = (value: Vec3): Vec3 => ({ x: value.x, y: value.y, z: value.z });

/** Reads the engine extension of a contract definition. Malformed parts are dropped, not trusted. */
export function readDefinitionExtension(definition: CoreComponentDefinition): EngineDefinitionExtension | null {
  const raw = definition.extensions?.[ENGINE3D_MODULE_ID];
  if (!isRecord(raw) || typeof raw.formatVersion !== 'string') {
    return null;
  }
  if (raw.formatVersion.split('.')[0] !== DEFINITION_EXTENSION_VERSION.split('.')[0]) {
    return null;
  }
  // The structure is validated as a whole by `validateComponentDefinition` once the engine
  // definition has been assembled; here only the container types are checked.
  const extension: EngineDefinitionExtension = { formatVersion: raw.formatVersion };
  if (typeof raw.category === 'string') {
    extension.category = raw.category;
  }
  if (isBox(raw.bounds)) {
    extension.bounds = raw.bounds;
  }
  if (Array.isArray(raw.collision)) {
    extension.collision = raw.collision as CollisionBox[];
  }
  if (isRecord(raw.placement)) {
    extension.placement = raw.placement as unknown as PlacementRules;
  }
  if (Array.isArray(raw.lodDistances)) {
    extension.lodDistances = raw.lodDistances as number[];
  }
  if (isRecord(raw.pinDefaults)) {
    extension.pinDefaults = raw.pinDefaults as EnginePinExtension;
  }
  if (isRecord(raw.pins)) {
    extension.pins = raw.pins as Record<string, EnginePinExtension>;
  }
  if (Array.isArray(raw.connectionGroups)) {
    extension.connectionGroups = raw.connectionGroups as Array<{ id: string; name?: string }>;
  }
  if (Array.isArray(raw.configurableLinks)) {
    extension.configurableLinks = raw.configurableLinks as ConfigurableLink[];
  }
  if (Array.isArray(raw.visualBindings)) {
    extension.visualBindings = raw.visualBindings as VisualBinding[];
  }
  if (Array.isArray(raw.controls)) {
    extension.controls = raw.controls as PartControl[];
  }
  if (typeof raw.schematicSymbol === 'string') {
    extension.schematicSymbol = raw.schematicSymbol;
  }
  if (raw.temporaryTestAsset === true) {
    extension.temporaryTestAsset = true;
  }
  return extension;
}

// ---------------------------------------------------------------------------------------------
// Contract -> engine
// ---------------------------------------------------------------------------------------------

const ELECTRICAL_TYPE_TO_ENGINE: Readonly<Record<CorePinElectricalType, PinElectricalType>> = {
  passive: 'passive',
  input: 'input',
  output: 'output',
  bidirectional: 'bidirectional',
  'power-in': 'power',
  'power-out': 'power',
  ground: 'ground',
  'open-collector': 'output',
  'open-emitter': 'output',
  'tri-state': 'output',
  analog: 'bidirectional',
  'no-connect': 'unspecified',
};

/** Smallest dimension the engine accepts for a box, in millimetres. */
const MIN_DIMENSION_MM = 0.1;

/**
 * Bounds of a definition that does not state them: centred on the origin in X and Z and
 * standing on the plane y = 0 - the pose of a part that rests on the bench. The contract gives
 * the size of the bounding box but not where the origin lies inside it.
 */
export function defaultBounds(dimensions: { width: number; height: number; depth: number }): Box3D {
  const width = Math.max(MIN_DIMENSION_MM, dimensions.width);
  const height = Math.max(MIN_DIMENSION_MM, dimensions.height);
  const depth = Math.max(MIN_DIMENSION_MM, dimensions.depth);
  return {
    min: { x: -width / 2, y: 0, z: -depth / 2 },
    max: { x: width / 2, y: height, z: depth / 2 },
  };
}

/** Contact style of pins that do not state one: holes on breadboards, leads everywhere else. */
function defaultContact(category: string): PinContactKind {
  return category === 'breadboards' ? 'breadboard-hole' : 'lead';
}

function toEnginePin(pin: CorePinDefinition, extension: EnginePinExtension, fallbackContact: PinContactKind): PinDefinition {
  const contact = PIN_CONTACT_KINDS.includes(extension.contact as PinContactKind)
    ? (extension.contact as PinContactKind)
    : fallbackContact;
  const result: PinDefinition = {
    id: pin.id,
    name: pin.name,
    electricalType: extension.electricalType ?? ELECTRICAL_TYPE_TO_ENGINE[pin.electricalType] ?? 'unspecified',
    contact,
    position: copyVec3(pin.position),
  };
  const label = extension.label ?? pin.number;
  if (typeof label === 'string' && label.length > 0) {
    result.label = label;
  }
  if (pin.direction && Math.hypot(pin.direction.x, pin.direction.y, pin.direction.z) > 1e-6) {
    result.direction = copyVec3(pin.direction);
  }
  if (isVec3(extension.wireAnchor)) {
    result.wireAnchor = copyVec3(extension.wireAnchor);
  }
  if (typeof extension.capacity === 'number') {
    result.capacity = extension.capacity;
  }
  if (typeof extension.anchorNode === 'string') {
    result.anchorNode = extension.anchorNode;
  }
  return result;
}

/**
 * Groups of permanently connected pins. The contract allows a pin to appear in several
 * groups; the engine wants disjoint groups, so overlapping ones are merged (which is what
 * they mean electrically).
 */
function toConnectionGroups(
  groups: readonly (readonly string[])[] | undefined,
  names: EngineDefinitionExtension['connectionGroups'],
  pinIds: ReadonlySet<string>,
): ConnectionGroup[] {
  const result: ConnectionGroup[] = [];
  const groupOfPin = new Map<string, ConnectionGroup>();
  const usedIds = new Set<string>();
  (groups ?? []).forEach((group, index) => {
    const members = group.filter((pinId, position) => pinIds.has(pinId) && group.indexOf(pinId) === position);
    if (members.length < 2) {
      return;
    }
    const overlapping = new Set<ConnectionGroup>();
    for (const pinId of members) {
      const existing = groupOfPin.get(pinId);
      if (existing) {
        overlapping.add(existing);
      }
    }
    let target: ConnectionGroup;
    if (overlapping.size === 0) {
      const named = names?.[index];
      let id = named && typeof named.id === 'string' && named.id.length > 0 && !usedIds.has(named.id) ? named.id : `group-${index + 1}`;
      while (usedIds.has(id)) {
        id = `${id}-x`;
      }
      usedIds.add(id);
      target = { id, pinIds: [] };
      if (named && typeof named.name === 'string') {
        target.name = named.name;
      }
      result.push(target);
    } else {
      const [first, ...rest] = Array.from(overlapping) as [ConnectionGroup, ...ConnectionGroup[]];
      target = first;
      for (const other of rest) {
        for (const pinId of other.pinIds) {
          target.pinIds.push(pinId);
          groupOfPin.set(pinId, target);
        }
        result.splice(result.indexOf(other), 1);
      }
    }
    for (const pinId of members) {
      if (groupOfPin.get(pinId) !== target) {
        target.pinIds.push(pinId);
        groupOfPin.set(pinId, target);
      }
    }
  });
  return result;
}

export interface ToEngineDefinitionOptions {
  /** Language of `name` and `description` (the other languages go to `names`). Defaults to Turkish. */
  language?: string;
}

/**
 * Converts a definition of the shared contract into the engine's form.
 *
 * Without the engine extension these defaults apply:
 * - pins are breadboard holes when the category is "breadboards" and leads otherwise;
 * - the bounds are `defaultBounds(dimensions)` and collide as one body;
 * - placement is free, in 90 degree steps about the vertical axis;
 * - a definition without `assets.model` is drawn as a box of its bounds.
 *
 * @throws EngineError when the result is not a valid engine definition (the issues say why).
 */
export function toEngineDefinition(definition: CoreComponentDefinition, options: ToEngineDefinitionOptions = {}): ComponentDefinition {
  const extension = readDefinitionExtension(definition) ?? { formatVersion: DEFINITION_EXTENSION_VERSION };
  const language = options.language ?? 'tr';
  const fallbackContact = extension.pinDefaults?.contact ?? defaultContact(definition.category);
  const pinDefaults = extension.pinDefaults ?? {};

  const names: Record<string, string> = {};
  for (const [key, value] of Object.entries(definition.name)) {
    if (typeof value === 'string' && value.length > 0) {
      names[key] = value;
    }
  }

  const pins = definition.pins.map((pin) => {
    const own = extension.pins?.[pin.id];
    return toEnginePin(pin, isRecord(own) ? own : pinDefaults, fallbackContact);
  });
  const pinIds = new Set(pins.map((pin) => pin.id));

  const width = Math.max(MIN_DIMENSION_MM, definition.dimensions.width);
  const height = Math.max(MIN_DIMENSION_MM, definition.dimensions.height);
  const depth = Math.max(MIN_DIMENSION_MM, definition.dimensions.depth);

  const result: ComponentDefinition = {
    id: definition.id,
    version: definition.version,
    name: names[language] ?? definition.name.tr,
    category: extension.category ?? definition.category,
    designatorPrefix: definition.referencePrefix,
    dimensions: { x: width, y: height, z: depth },
    bounds: extension.bounds ?? defaultBounds(definition.dimensions),
    pins,
    placement: extension.placement ?? { mounting: 'free', rotationStep: 90 },
  };
  if (Object.keys(names).length > 1 || names.tr !== result.name) {
    result.names = names;
  }
  const description = definition.description?.[language] ?? definition.description?.tr;
  if (description) {
    result.description = description;
  }
  if (definition.assets.model) {
    result.asset = {
      uri: definition.assets.model,
      format: definition.assets.model.toLowerCase().endsWith('.gltf') ? 'gltf' : 'glb',
      units: 'm',
    };
    if (extension.lodDistances) {
      result.asset.lodDistances = extension.lodDistances;
    }
  }
  if (extension.collision) {
    result.collision = extension.collision;
  }
  const groups = toConnectionGroups(definition.internalConnections, extension.connectionGroups, pinIds);
  if (groups.length > 0) {
    result.connectionGroups = groups;
  }
  if (extension.configurableLinks && extension.configurableLinks.length > 0) {
    const groupIds = new Set(groups.map((group) => group.id));
    const links = extension.configurableLinks.filter(
      (link) => isRecord(link) && Array.isArray(link.groupIds) && link.groupIds.every((groupId) => groupIds.has(groupId)),
    );
    if (links.length > 0) {
      result.configurableLinks = links;
    }
  }
  if (extension.visualBindings && extension.visualBindings.length > 0) {
    result.visualBindings = extension.visualBindings;
  }
  if (extension.controls && extension.controls.length > 0) {
    // A control is kept when the contract knows the parameter it sets: only those can be stored.
    const parameterIds = new Set(definition.parameters.map((parameter) => parameter.id));
    const controls = extension.controls.filter((control) => isRecord(control) && parameterIds.has(String(control.property)));
    if (controls.length > 0) {
      result.controls = controls;
    }
  }
  if (definition.parameters.length > 0) {
    const defaults: Record<string, unknown> = {};
    for (const parameter of definition.parameters) {
      defaults[parameter.id] = parameter.default;
    }
    result.defaultProperties = defaults;
  }
  if (definition.simulation?.model) {
    result.simulationModel = definition.simulation.model;
  }
  const symbol = extension.schematicSymbol ?? definition.assets.symbol;
  if (symbol) {
    result.schematicSymbol = symbol;
  }
  if (extension.temporaryTestAsset) {
    result.temporaryTestAsset = true;
  }

  const issues = validateComponentDefinition(result);
  if (hasErrors(issues)) {
    throw EngineError.fromIssues(issues);
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Engine -> contract
// ---------------------------------------------------------------------------------------------

const ELECTRICAL_TYPE_TO_CORE: Readonly<Record<PinElectricalType, CorePinElectricalType>> = {
  unspecified: 'passive',
  passive: 'passive',
  power: 'power-in',
  ground: 'ground',
  input: 'input',
  output: 'output',
  bidirectional: 'bidirectional',
};

/** Categories used by engine definitions that have an obvious counterpart in the contract. */
const CATEGORY_TO_CORE: Readonly<Record<string, ComponentCategoryId>> = {
  breadboard: 'breadboards',
  microcontroller: 'microcontrollers',
  optoelectronic: 'diodes',
  diode: 'diodes',
  led: 'diodes',
  resistor: 'resistors',
  capacitor: 'capacitors',
  transistor: 'transistors',
  sensor: 'sensors',
  motor: 'motors',
  display: 'displays',
  instrument: 'instruments',
  wire: 'wires',
  switch: 'basic',
};

/** Passive parts are told apart by their reference prefix. */
const PASSIVE_BY_PREFIX: Readonly<Record<string, ComponentCategoryId>> = { R: 'resistors', C: 'capacitors' };

function toCoreCategory(definition: ComponentDefinition): ComponentCategoryId {
  if ((COMPONENT_CATEGORY_IDS as readonly string[]).includes(definition.category)) {
    return definition.category as ComponentCategoryId;
  }
  if (definition.category === 'passive') {
    return PASSIVE_BY_PREFIX[definition.designatorPrefix ?? ''] ?? 'basic';
  }
  return CATEGORY_TO_CORE[definition.category] ?? 'basic';
}

/** Units of the parameters that the temporary test assets use. Unknown names get no unit. */
const PARAMETER_UNITS: Readonly<Record<string, string>> = {
  resistance: 'Ω',
  capacitance: 'F',
  inductance: 'H',
  ratedVoltage: 'V',
  forwardVoltage: 'V',
  voltage: 'V',
  current: 'A',
  maxCurrent: 'A',
  frequency: 'Hz',
  powerRating: 'W',
};

function toCoreParameters(defaults: Record<string, unknown> | undefined): CoreParameterDefinition[] {
  const parameters: CoreParameterDefinition[] = [];
  for (const [id, value] of Object.entries(defaults ?? {})) {
    let kind: CoreParameterDefinition['kind'];
    if (typeof value === 'number' && Number.isFinite(value)) {
      kind = 'number';
    } else if (typeof value === 'boolean') {
      kind = 'boolean';
    } else if (typeof value === 'string') {
      kind = 'string';
    } else {
      continue;
    }
    const parameter: CoreParameterDefinition = { id, name: { tr: id, en: id }, kind, default: value as ParameterValue };
    const unit = PARAMETER_UNITS[id];
    if (unit && kind === 'number') {
      parameter.unit = unit;
    }
    parameters.push(parameter);
  }
  return parameters;
}

function samePinExtension(a: EnginePinExtension, b: EnginePinExtension): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Converts an engine definition into a definition of the shared contract, with everything
 * the contract has no field for stored in `extensions['@notreda/engine3d']`.
 * `toEngineDefinition(toCoreDefinition(d))` gives back `d` (see tests/core/definitions.test.ts).
 *
 * Used to offer the temporary test assets of this package to a core application; the final
 * component library is the business of @notreda/components.
 */
export function toCoreDefinition(definition: ComponentDefinition): CoreComponentDefinition {
  const category = toCoreCategory(definition);
  const name: LocalizedText = { tr: definition.names?.tr ?? definition.name };
  for (const [language, text] of Object.entries(definition.names ?? {})) {
    if (language !== 'tr' && text.length > 0) {
      name[language] = text;
    }
  }

  const extension: EngineDefinitionExtension = {
    formatVersion: DEFINITION_EXTENSION_VERSION,
    bounds: { min: copyVec3(definition.bounds.min), max: copyVec3(definition.bounds.max) },
    placement: definition.placement,
  };
  if (category !== definition.category) {
    extension.category = definition.category;
  }
  if (definition.collision) {
    extension.collision = definition.collision;
  }
  if (definition.asset?.lodDistances) {
    extension.lodDistances = definition.asset.lodDistances;
  }

  // Per pin data. What most pins share goes to `pinDefaults`, so that a breadboard with
  // hundreds of holes does not repeat it for every hole.
  const pinExtensions = definition.pins.map((pin): EnginePinExtension => {
    const entry: EnginePinExtension = { contact: pin.contact };
    const coreType = ELECTRICAL_TYPE_TO_CORE[pin.electricalType ?? 'unspecified'];
    if (ELECTRICAL_TYPE_TO_ENGINE[coreType] !== (pin.electricalType ?? 'unspecified')) {
      entry.electricalType = pin.electricalType ?? 'unspecified';
    }
    if (pin.label !== undefined && pin.label.length > 16) {
      // Longer than the `number` field of the contract allows.
      entry.label = pin.label;
    }
    if (pin.wireAnchor) {
      entry.wireAnchor = copyVec3(pin.wireAnchor);
    }
    if (pin.capacity !== undefined) {
      entry.capacity = pin.capacity;
    }
    if (pin.anchorNode !== undefined) {
      entry.anchorNode = pin.anchorNode;
    }
    return entry;
  });
  const occurrences = new Map<string, { entry: EnginePinExtension; count: number }>();
  for (const entry of pinExtensions) {
    const key = JSON.stringify(entry);
    const known = occurrences.get(key);
    if (known) {
      known.count += 1;
    } else {
      occurrences.set(key, { entry, count: 1 });
    }
  }
  let mostCommon: { entry: EnginePinExtension; count: number } | undefined;
  for (const candidate of occurrences.values()) {
    if (!mostCommon || candidate.count > mostCommon.count) {
      mostCommon = candidate;
    }
  }
  const pinDefaults: EnginePinExtension = mostCommon ? mostCommon.entry : {};
  extension.pinDefaults = pinDefaults;
  const pins: Record<string, EnginePinExtension> = {};
  definition.pins.forEach((pin, index) => {
    const entry = pinExtensions[index] as EnginePinExtension;
    if (!samePinExtension(entry, pinDefaults)) {
      pins[pin.id] = entry;
    }
  });
  if (Object.keys(pins).length > 0) {
    extension.pins = pins;
  }

  // Internal connections: the contract lists groups of two or more pins, without names.
  const groups = (definition.connectionGroups ?? []).filter((group) => group.pinIds.length >= 2);
  if (groups.length > 0) {
    extension.connectionGroups = groups.map((group) => (group.name ? { id: group.id, name: group.name } : { id: group.id }));
  }
  const groupIds = new Set(groups.map((group) => group.id));
  const links = (definition.configurableLinks ?? []).filter((link) => link.groupIds.every((groupId) => groupIds.has(groupId)));
  if (links.length > 0) {
    extension.configurableLinks = links;
  }
  if (definition.visualBindings && definition.visualBindings.length > 0) {
    extension.visualBindings = definition.visualBindings;
  }
  if (definition.controls && definition.controls.length > 0) {
    extension.controls = definition.controls;
  }
  if (definition.schematicSymbol) {
    extension.schematicSymbol = definition.schematicSymbol;
  }
  if (definition.temporaryTestAsset) {
    extension.temporaryTestAsset = true;
  }

  const result: CoreComponentDefinition = {
    schemaVersion: SCHEMA_VERSION,
    id: definition.id,
    version: definition.version,
    name,
    category,
    referencePrefix: /^[A-Z]{1,4}$/.test(definition.designatorPrefix ?? '') ? (definition.designatorPrefix as string) : 'X',
    pins: definition.pins.map((pin): CorePinDefinition => {
      const corePin: CorePinDefinition = {
        id: pin.id,
        name: pin.name.slice(0, 64),
        electricalType: ELECTRICAL_TYPE_TO_CORE[pin.electricalType ?? 'unspecified'],
        position: copyVec3(pin.position),
      };
      if (pin.label) {
        corePin.number = pin.label.slice(0, 16);
      }
      if (pin.direction) {
        corePin.direction = copyVec3(pin.direction);
      }
      return corePin;
    }),
    parameters: toCoreParameters(definition.defaultProperties),
    dimensions: { width: definition.dimensions.x, height: definition.dimensions.y, depth: definition.dimensions.z },
    assets: definition.asset ? { model: definition.asset.uri } : {},
    extensions: { [ENGINE3D_MODULE_ID]: extension },
  };
  if (definition.description) {
    result.description = { tr: definition.description };
  }
  if (groups.length > 0) {
    result.internalConnections = groups.map((group) => [...group.pinIds]);
  }
  if (definition.simulationModel) {
    result.simulation = { model: definition.simulationModel };
  }
  return result;
}
