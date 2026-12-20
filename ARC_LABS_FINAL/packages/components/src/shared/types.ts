/**
 * Shared data contract as assumed by @notreda/components (schemaVersion 1.0.0).
 *
 * PC 1 owns the authoritative interfaces. Everything in this file that mirrors a shared entity
 * (Transform3D, PinReference, ComponentInstance, Net...) is a LOCAL ASSUMPTION; other modules should
 * only be touched through `src/integration/adapters.ts`.
 *
 * Conventions: right-handed, +Y up, X/Z working surface; lengths in millimetres; rotations in degrees;
 * electrical values in SI units; asset paths relative with forward slashes.
 */

export const SCHEMA_VERSION = '1.0.0' as const;

export type Locale = 'tr' | 'en';

/** Turkish is mandatory, English optional. */
export interface LocalizedText {
  tr: string;
  en?: string;
}

/** [x, y, z] in millimetres (positions) or unitless (directions). */
export type Vec3 = [number, number, number];

export interface Vector3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * Placement of an instance in the project (ASSUMED shared entity).
 * position: millimetres. rotation: degrees, intrinsic Euler order XYZ (Three.js default 'XYZ').
 */
export interface Transform3D {
  position: Vector3Like;
  rotation: Vector3Like;
  scale?: Vector3Like;
}

export type CategoryId =
  | 'passive'
  | 'semiconductor'
  | 'integrated-circuit'
  | 'development-board'
  | 'sensor'
  | 'output'
  | 'switch-relay'
  | 'power'
  | 'prototyping'
  | 'instrument'
  // Categories of expansion packages (NOTREDA Component).
  | 'discrete'
  | 'analog-ic'
  | 'digital-ic'
  | 'mcu-board'
  | 'sensor-module'
  | 'display-motor-relay'
  | 'connector'
  | 'lab-instrument';

/** Category of the shared contract (the fourteen categories of the application's library panel). */
export type ContractCategoryId =
  | 'basic'
  | 'resistors'
  | 'capacitors'
  | 'diodes'
  | 'transistors'
  | 'integrated-circuits'
  | 'microcontrollers'
  | 'sensors'
  | 'motors'
  | 'displays'
  | 'power-sources'
  | 'breadboards'
  | 'wires'
  | 'instruments';

/**
 * Where a component is filed in the application: the category of the shared contract and,
 * inside it, a named group ("İşlemsel Yükselteçler"). Expansion packages state it; the parts of
 * the core library are filed by the rules of `contractCategory`.
 */
export interface Classification {
  contractCategory: ContractCategoryId;
  group?: { id: string; names: LocalizedText };
}

export type PinElectricalType =
  | 'passive'
  | 'input'
  | 'output'
  | 'bidirectional'
  | 'power-in'
  | 'power-out'
  | 'ground'
  | 'open-collector'
  | 'open-drain'
  | 'open-emitter'
  | 'tri-state'
  | 'analog-in'
  | 'analog-out'
  | 'no-connect';

export type Polarity = 'positive' | 'negative' | 'anode' | 'cathode';

/** One physical contact of an electrical pin. */
export interface ConnectionPoint {
  /** Unique within its pin. */
  id: string;
  /** Name of the glTF anchor node, or null when the position is stored as a GPU instance (breadboards). */
  node: string | null;
  /** Local position in millimetres (runtime frame, +Y up). */
  position: Vec3;
  /** Outward unit vector along which the contact mates. */
  direction: Vec3;
  /** Connector type id, see assets/connectors/connector_types.json. */
  connector: string;
  contact: { shape: string; sizeMm: number[]; lengthMm: number | null };
  /** glTF node that carries this anchor when it is not the root (movable connector ends). */
  parentNode?: string;
  /** Index of the GPU instance that represents this point (breadboard tie points). */
  instanceIndex?: number;
  /**
   * `position` minus the position of the anchor node, in millimetres, when the two differ: the
   * anchor of a through-hole lead may mark its tip while the contact is where the lead enters its host.
   */
  anchorOffsetMm?: Vec3;
  noteTr?: string;
}

/** Electrical pin (ASSUMED shared entity PinDefinition, extended with physical connection points). */
export interface PinDefinition {
  /** Stable identifier used by 3D assets, schematic symbols, simulation models and footprints. */
  id: string;
  /** Physical pin number or manufacturer designation. */
  number: string;
  name: string;
  displayName: LocalizedText;
  electricalType: PinElectricalType;
  polarity?: Polarity;
  functions?: string[];
  noteTr?: string;
  connectionPoints: ConnectionPoint[];
}

export type ParameterKind = 'configurable' | 'rating' | 'characteristic';
/**
 * generic-default: a neutral starting value; manufacturer-spec: read from the manufacturer's document
 * while the library was built; reference-cited: compiled with a citation, not compared with the document.
 */
export type ParameterSource = 'generic-default' | 'manufacturer-spec' | 'reference-cited';
export type ParameterValue = number | string | boolean;

export interface ElectricalParameter {
  id: string;
  name: LocalizedText;
  /** SI unit key (ohm, F, H, V, A, W, Hz, s, degC ...) or null for unitless/enumerated values. */
  unit: string | null;
  unitSymbol: string;
  valueType: 'number' | 'enum' | 'color' | 'boolean';
  default: ParameterValue;
  min: number | null;
  max: number | null;
  options: ParameterValue[] | null;
  kind: ParameterKind;
  source: ParameterSource;
  editable: boolean;
  noteTr?: string | null;
}

export interface Capabilities {
  visualModel: 'available' | 'missing';
  physicalMetadata: 'validated' | 'unvalidated' | 'failed';
  /** not-applicable: an accessory without electrical pins (a heat sink, a tool). */
  electricalPins: 'validated' | 'structure-validated' | 'requires-validation' | 'unvalidated' | 'failed' | 'not-applicable';
  simulationModel: 'reference-only' | 'not-applicable' | 'available';
  schematicSymbol: 'reference-only' | 'not-available' | 'available';
  pcbFootprint: 'reference-only' | 'not-applicable' | 'available';
}

export interface TechnicalReference {
  title: string;
  publisher: string;
  url: string | null;
  document: string | null;
  usedFor: string[];
  /**
   * datasheet-read: the cited document was opened and read while the library was built;
   * web-crosscheck: web research that cited the document; engineering-knowledge: not re-read.
   */
  verification: 'datasheet-read' | 'web-crosscheck' | 'engineering-knowledge';
  accessed: string;
  redistributed: boolean;
}

export interface InteractivePart {
  node: string;
  kind: 'rotary' | 'rotary-continuous' | 'linear' | 'push' | 'free-end';
  axis: Vec3;
  pivot: Vec3;
  /**
   * Travel of the part: degrees for rotary parts, millimetres for linear and push parts.
   * limits[0] is the pose for parameter value 0 and limits[1] the pose for value 1, so limits[0] may be
   * the larger number (a clockwise-increasing knob runs from a positive to a negative angle about +Y).
   */
  limits: number[];
  parameter: string | null;
  noteTr: string | null;
}

export interface AttachPoint {
  id: string;
  node: string;
  kind: string;
  position: Vec3;
  direction: Vec3;
  parentNode?: string;
}

export interface ModelStats {
  triangles: number;
  vertices: number;
  meshes: number;
  nodes: number;
  instancedNodes: number;
  materials: number;
  textures: number;
  glbBytes: number | null;
  generationSeconds: number;
  exportSeconds: number;
  thumbnailSeconds: number;
  usesGpuInstancing?: boolean;
  glbVertices?: number;
  glbDrawCalls?: number;
  worstAnchorDistanceMm?: number;
}

export interface ComponentAssets {
  model: string;
  thumbnail: string | null;
  metadata: string;
  blendSource: string;
}

export interface MountingInfo {
  type: 'tht' | 'smd' | 'module' | 'board' | 'panel' | 'free' | 'base';
  breadboardCompatible: boolean;
  pinPitchMm: number | null;
  rowSpacingMm: number | null;
  placement: {
    hosts: string[];
    snap: string;
    rotationStepDeg: number;
    straddlesCentreChannel: boolean;
    /**
     * Which contacts are plugged into a host together. "all-plugs" (default): every lead and pin.
     * "downward-plugs": only those that point down; a header on top of the part is not part of it.
     */
    insertion?: 'all-plugs' | 'downward-plugs';
    notesTr: string | null;
  };
}

/** Full component definition stored in assets/metadata/<id>.json. */
export interface ComponentDefinition {
  schemaVersion: string;
  id: string;
  typeNumber: number;
  category: CategoryId;
  classification?: Classification;
  names: LocalizedText;
  description: LocalizedText;
  keywords: string[];
  referenceDesignatorPrefix: string;
  variant: { manufacturer?: string; partNumber?: string; package?: string; revision?: string | null };
  mounting: MountingInfo;
  physical: {
    units: 'mm';
    frame: string;
    boundingBox: { min: Vec3; max: Vec3 };
    size: Vector3Like;
    nominalBody: Record<string, unknown> | null;
    dimensionSource: string;
    /** datasheet-read | web-crosscheck | engineering-knowledge | nominal-generic */
    dimensionVerification: string;
  };
  pins: PinDefinition[];
  /** Groups of pins that are permanently connected inside the component. */
  internalConnections: string[][];
  electrical: {
    parameters: ElectricalParameter[];
    simulation: { modelRef: string | null; deviceHint?: string | null; status: string };
  };
  schematic: { symbolRef: string | null; status: string };
  pcb: {
    footprintRef: string | null;
    kicadEquivalent: string | null;
    packageName: string | null;
    footprintVerified: boolean;
    status: string;
  };
  assets: ComponentAssets;
  materials: string[];
  /**
   * Materials of the model the application changes while it runs. `role` "light-emitter": the
   * material shines with the brightness the simulation reports, in `colour` (#rrggbb) when the part
   * has no colour parameter. `parameter`: the colour parameter that paints the material.
   */
  dynamicMaterials: { material: string; role: string; parameter: string | null; colour?: string }[];
  interactiveParts: InteractivePart[];
  attachPoints: AttachPoint[];
  extensions: Record<string, unknown>;
  modelStats: ModelStats;
  capabilities: Capabilities;
  validation: {
    status: 'generated' | 'validated' | 'failed';
    /** datasheet-read | web-crosscheck | by-construction | engineering-knowledge | requires-validation */
    pinMappingSource: string;
    checks: Record<string, { ok: boolean; detail?: string }>;
    validatedAt: string | null;
    validatorVersion?: string;
  };
  notes: { tr: string[] };
  references: TechnicalReference[];
  provenance: Record<string, unknown>;
}

/** Light catalog entry (no pin lists) from COMPONENT_CATALOG.json. */
export interface CatalogEntry {
  id: string;
  typeNumber: number;
  category: CategoryId;
  classification?: Classification;
  names: LocalizedText;
  summary: LocalizedText;
  keywords: string[];
  referenceDesignatorPrefix: string;
  variant: { manufacturer?: string | null; partNumber?: string | null; package?: string | null };
  mountingType: MountingInfo['type'];
  breadboardCompatible: boolean;
  pinCount: number;
  connectionPointCount: number;
  sizeMm: Vector3Like;
  assets: { model: string; thumbnail: string | null; metadata: string };
  capabilities: Capabilities;
  validationStatus: string;
  stats: { triangles: number; materials: number; glbBytes: number | null; textures: number };
  /** Identifier of the package that contributed this entry (set by the library). */
  packageId?: string;
}

export interface CategoryInfo {
  id: CategoryId | string;
  order: number;
  names: LocalizedText;
  expectedCount?: number;
  count: number;
}

export interface CatalogDocument {
  schemaVersion: string;
  catalogVersion: string;
  package: string;
  packageId: string;
  generatedAt: string;
  defaultLocale: Locale;
  componentCount: number;
  categories: CategoryInfo[];
  components: CatalogEntry[];
  connectorParts?: { id: string; names: LocalizedText; assets: CatalogEntry['assets']; validationStatus: string }[];
  sharedAssets?: { materialLibrary?: string; connectorTypes?: string };
}

export interface ConnectorType {
  id: string;
  gender: string;
  names: LocalizedText;
  matesWith: string[];
  providedByLibrary: boolean;
}

export interface ConnectorTypesDocument {
  schemaVersion: string;
  directionConvention: string;
  types: ConnectorType[];
}

/* ------------------------------------------------------------------ assumed shared project entities */

/** Reference to an electrical pin of a placed component (ASSUMED shared entity). */
export interface PinReference {
  componentInstanceId: string;
  pinId: string;
  /** Optional physical contact; never required to resolve connectivity. */
  connectionPointId?: string;
}

/** Placed component (ASSUMED shared entity). */
export interface ComponentInstance {
  id: string;
  definitionId: string;
  referenceDesignator?: string;
  transform: Transform3D;
  parameters: Record<string, ParameterValue>;
  /** Transforms of independently movable nodes (jumper ends, plugs), keyed by glTF node name. */
  partTransforms?: Record<string, Transform3D>;
}

/** Electrical net (ASSUMED shared entity). */
export interface Net {
  id: string;
  name?: string;
  pins: PinReference[];
}
