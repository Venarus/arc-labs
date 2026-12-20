/**
 * Arc Labs shared data contract (local mirror used by @notreda/pcb-schematic).
 *
 * PC 1 (@notreda/core) owns the final shared interfaces. The types in this file are
 * the LOCAL ASSUMPTION of that contract (schemaVersion "1.0.0"). Everything that
 * crosses the module boundary goes through `src/integration/adapters.ts`, so a
 * difference in the final contract only has to be handled in one place.
 *
 * Units: millimetres for geometry, degrees for serialized rotations, SI for electrical values.
 */

export const SCHEMA_VERSION = '1.0.0' as const;
export type SchemaVersion = typeof SCHEMA_VERSION;

/** Stable unique identifier. Never derived from a position. */
export type Id = string;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 3D placement (right-handed, +Y up, millimetres, rotation in degrees, XYZ Euler order). */
export interface Transform3D {
  position: Vec3;
  rotation: Vec3;
  scale?: Vec3;
}

export type LocaleCode = 'tr' | 'en';

export interface LocalizedText {
  tr: string;
  en: string;
}

// ---------------------------------------------------------------------------
// Components and pins
// ---------------------------------------------------------------------------

export type PinElectricalType =
  | 'input'
  | 'output'
  | 'bidirectional'
  | 'tri_state'
  | 'passive'
  | 'power_in'
  | 'power_out'
  | 'open_collector'
  | 'open_emitter'
  | 'no_connect'
  | 'unspecified';

export interface PinDefinition {
  /** Stable electrical pin identifier, unique inside the component definition. */
  id: string;
  /** Human readable pin name (for example "TRIG"). */
  name: string;
  /** Physical pin / pad number of the default package (for example "2"). */
  number: string;
  electricalType: PinElectricalType;
  /** False when the pin may legitimately stay unconnected. Defaults to true. */
  required?: boolean;
  description?: string;
}

/**
 * part        – a real component that can be mounted on a PCB.
 * prototyping – breadboards, jumper wires and other 3D-workspace infrastructure; never a footprint.
 * virtual     – simulation-only items (ideal sources, ideal gates, probes); no physical package.
 */
export type ComponentRole = 'part' | 'prototyping' | 'virtual';

export type ParameterValue = string | number | boolean;

export interface ParameterDefinition {
  id: string;
  name: LocalizedText;
  type: 'string' | 'number' | 'boolean' | 'enum';
  /** SI unit symbol, for example "Ω", "F", "V". */
  unit?: string;
  default?: ParameterValue;
  options?: string[];
  /** Display names of the options, by option value; an option without one is shown as its value. */
  optionLabels?: Record<string, LocalizedText>;
  min?: number;
  max?: number;
}

export interface ComponentDefinition {
  id: string;
  name: LocalizedText;
  category: string;
  role: ComponentRole;
  referencePrefix: string;
  pins: PinDefinition[];
  parameters?: ParameterDefinition[];
  defaultValue?: string;
  symbolId?: string;
  /** Footprints that are pin compatible with this definition. */
  footprintIds?: string[];
  defaultFootprintId?: string;
  /** Relative, portable GLB path (owned by @notreda/components). */
  modelPath?: string;
  description?: LocalizedText;
  /**
   * Groups of pin ids that are connected inside the part itself (breadboard rows,
   * power rails). Used only to translate prototyping connectivity into nets.
   */
  internalConnections?: string[][];
}

/** What should happen with a component when the circuit is turned into a PCB. */
export type PcbPolicy = 'include' | 'exclude';

export interface ComponentInstance {
  id: Id;
  definitionId: string;
  /** Reference designator, for example "R1". */
  reference: string;
  value: string;
  parameters?: Record<string, ParameterValue>;
  /** Placement in the 3D workspace (owned by @notreda/engine3d). */
  transform?: Transform3D;
  /** Assigned PCB footprint; null/undefined = not assigned yet. */
  footprintId?: string | null;
  /** Optional pad number -> pin id override for the assigned footprint. */
  padMap?: Record<string, string>;
  /** Explicit user decision for parts without a compatible PCB mounting option. */
  pcbPolicy?: PcbPolicy;
}

export interface PinReference {
  componentId: Id;
  pinId: string;
}

export type NetKind = 'signal' | 'power' | 'ground';

export interface Net {
  id: Id;
  name: string;
  pins: PinReference[];
  kind?: NetKind;
  /** How the current name was chosen. Lets automatic names be replaced safely. */
  nameSource?: 'auto' | 'label' | 'power' | 'user';
}

/** Physical / logical wire of the 3D workspace (jumper wire). Read-only for this module. */
export interface Wire {
  id: Id;
  netId?: Id;
  from: PinReference;
  to: PinReference;
  path?: Vec3[];
  color?: string;
}

// ---------------------------------------------------------------------------
// Schematic document
// ---------------------------------------------------------------------------

export type Rotation90 = 0 | 90 | 180 | 270;

export interface SchematicSymbolInstance {
  id: Id;
  /** Component instance represented by this symbol (several units may share one component). */
  componentId: Id;
  symbolId: string;
  /** Zero based unit index inside the symbol definition. */
  unit: number;
  x: number;
  y: number;
  rotation: Rotation90;
  mirror: boolean;
}

/**
 * Every wire end is an explicit reference. Connectivity is never inferred from
 * coordinates: two wires that merely cross share no reference and are NOT connected.
 */
export type SchematicWireEnd =
  | { kind: 'pin'; componentId: Id; pinId: string }
  | { kind: 'junction'; junctionId: Id }
  | { kind: 'port'; portId: Id }
  | { kind: 'label'; labelId: Id }
  | { kind: 'free'; x: number; y: number };

export interface SchematicWire {
  id: Id;
  start: SchematicWireEnd;
  end: SchematicWireEnd;
  /** Intermediate bend points only; end positions follow the referenced objects. */
  points: Vec2[];
}

export interface SchematicJunction {
  id: Id;
  x: number;
  y: number;
}

export interface SchematicNetLabel {
  id: Id;
  name: string;
  /** local = same sheet only, global = all sheets. */
  scope: 'local' | 'global';
  x: number;
  y: number;
  rotation: Rotation90;
}

export interface SchematicPowerPort {
  id: Id;
  /** Global net name, for example "GND" or "+5V". */
  netName: string;
  style: 'ground' | 'supply';
  x: number;
  y: number;
  rotation: Rotation90;
}

export interface SchematicText {
  id: Id;
  text: string;
  x: number;
  y: number;
  /** Text height in millimetres. */
  size: number;
  rotation: Rotation90;
}

/** Explicit "not connected" marker for a pin; suppresses the unconnected-pin check. */
export interface SchematicNoConnect {
  id: Id;
  componentId: Id;
  pinId: string;
}

export interface SchematicSheet {
  id: Id;
  name: string;
  /** Sheet size in millimetres. */
  width: number;
  height: number;
  symbols: SchematicSymbolInstance[];
  wires: SchematicWire[];
  junctions: SchematicJunction[];
  labels: SchematicNetLabel[];
  powerPorts: SchematicPowerPort[];
  texts: SchematicText[];
  noConnects: SchematicNoConnect[];
}

export interface SchematicSettings {
  /** Grid pitch in millimetres (pins sit on a 2.5 mm module). */
  gridSize: number;
  snapToGrid: boolean;
  showGrid: boolean;
}

export interface SchematicDocument {
  schemaVersion: SchemaVersion;
  id: Id;
  sheets: SchematicSheet[];
  settings: SchematicSettings;
}

// ---------------------------------------------------------------------------
// PCB document
// ---------------------------------------------------------------------------

export type CopperLayerId = 'top_copper' | 'inner1_copper' | 'inner2_copper' | 'bottom_copper';

export type PcbLayerId =
  | CopperLayerId
  | 'top_mask'
  | 'bottom_mask'
  | 'top_silk'
  | 'bottom_silk'
  | 'top_paste'
  | 'bottom_paste'
  | 'outline'
  | 'mechanical'
  | 'top_courtyard'
  | 'bottom_courtyard';

export type BoardSide = 'top' | 'bottom';

export interface PcbBoardCutout {
  id: Id;
  points: Vec2[];
}

export interface PcbBoard {
  /** Closed polygon (the last point connects back to the first). */
  outline: Vec2[];
  cutouts: PcbBoardCutout[];
  /** Finished board thickness in millimetres. */
  thickness: number;
}

export interface PcbStackup {
  /** Ordered from top to bottom. Supported: 1, 2 or 4 copper layers. */
  copperLayers: CopperLayerId[];
  /** Finished copper thickness in millimetres (0.035 mm = 1 oz). */
  copperThickness: number;
}

export interface DesignRules {
  minTrackWidth: number;
  minClearance: number;
  minViaDiameter: number;
  minViaDrill: number;
  minAnnularRing: number;
  minHoleDiameter: number;
  minCopperToEdge: number;
  minHoleToHole: number;
  defaultTrackWidth: number;
  defaultViaDiameter: number;
  defaultViaDrill: number;
}

export interface PcbTextStyle {
  x: number;
  y: number;
  rotation: number;
  /** Glyph height in millimetres. */
  size: number;
  visible: boolean;
}

export interface PcbFootprintInstance {
  id: Id;
  /** Component instance; null for purely mechanical footprints. */
  componentId: Id | null;
  footprintId: string;
  x: number;
  y: number;
  /** Degrees, counter-clockwise when looking at the top side. */
  rotation: number;
  side: BoardSide;
  locked?: boolean;
  /** Reference text placement relative to the footprint origin (before rotation). */
  refText?: PcbTextStyle;
}

export interface PcbTrack {
  id: Id;
  netId: Id;
  layer: CopperLayerId;
  width: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PcbVia {
  id: Id;
  netId: Id;
  x: number;
  y: number;
  /** Outer copper diameter. */
  diameter: number;
  drill: number;
}

export interface ZoneThermalRelief {
  enabled: boolean;
  /** Gap between the pad and the zone copper. */
  gap: number;
  spokeWidth: number;
}

export interface ZonePolygon {
  outer: Vec2[];
  holes: Vec2[][];
}

export interface ZoneFill {
  /** Filled copper islands that survived clearance and island removal. */
  polygons: ZonePolygon[];
  /** Hash of every input the fill was generated from; a mismatch means "stale". */
  inputHash: string;
  removedIslands: number;
}

export interface PcbZone {
  id: Id;
  name: string;
  /** Net the zone is tied to; null zones are not filled. */
  netId: Id | null;
  layer: CopperLayerId;
  outline: Vec2[];
  /** Clearance to other nets; the larger of this and the design rule is used. */
  clearance: number;
  minWidth: number;
  thermalRelief: ZoneThermalRelief;
  /** Higher priority zones are filled first and keep their copper. */
  priority: number;
  fill?: ZoneFill;
}

export interface PcbHole {
  id: Id;
  x: number;
  y: number;
  diameter: number;
  plated: boolean;
  /** Copper land diameter for plated mounting holes (0 = no land). */
  padDiameter: number;
}

export interface PcbText {
  id: Id;
  layer: PcbLayerId;
  text: string;
  x: number;
  y: number;
  size: number;
  rotation: number;
}

export interface PcbGraphicLine {
  id: Id;
  layer: PcbLayerId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
}

export interface PcbSyncState {
  /** Hash of components + nets the PCB was last synchronised with. */
  connectivityHash: string;
  projectRevision?: number;
}

export interface PcbDocument {
  schemaVersion: SchemaVersion;
  id: Id;
  board: PcbBoard;
  stackup: PcbStackup;
  rules: DesignRules;
  footprints: PcbFootprintInstance[];
  tracks: PcbTrack[];
  vias: PcbVia[];
  zones: PcbZone[];
  holes: PcbHole[];
  texts: PcbText[];
  graphics: PcbGraphicLine[];
  sync?: PcbSyncState;
}

// ---------------------------------------------------------------------------
// Project
// ---------------------------------------------------------------------------

export interface ProjectSettings {
  language: LocaleCode;
  units: 'mm';
  [key: string]: unknown;
}

export interface Project {
  schemaVersion: SchemaVersion;
  id: Id;
  name: string;
  components: ComponentInstance[];
  nets: Net[];
  wires: Wire[];
  schematic: SchematicDocument;
  pcb: PcbDocument;
  settings: ProjectSettings;
  /** Monotonic revision counter maintained by the host application (optional). */
  revision?: number;
}

// ---------------------------------------------------------------------------
// Simulation exchange (owned by @notreda/simulation; minimal local assumption)
// ---------------------------------------------------------------------------

export interface SimulationRequest {
  schemaVersion: SchemaVersion;
  projectId: Id;
  /** Structured netlist, see src/netlist. */
  netlist: unknown;
  analysis: { type: string; [key: string]: unknown };
}

export interface SimulationResult {
  schemaVersion: SchemaVersion;
  projectId: Id;
  status: 'ok' | 'error';
  /** Node voltages keyed by net id, in volts. */
  nodeVoltages?: Record<Id, number>;
  messages?: string[];
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

export type SelectableKind =
  | 'symbol'
  | 'wire'
  | 'junction'
  | 'label'
  | 'port'
  | 'text'
  | 'noConnect'
  | 'footprint'
  | 'track'
  | 'via'
  | 'zone'
  | 'hole'
  | 'pcbText'
  | 'graphic'
  | 'cutout';

export interface SelectionItem {
  kind: SelectableKind;
  id: Id;
}

export interface Selection {
  /** Component instances; shared between the 3D workspace, schematic and PCB. */
  componentIds: Id[];
  netIds: Id[];
  items: SelectionItem[];
}

export const EMPTY_SELECTION: Selection = Object.freeze({
  componentIds: [],
  netIds: [],
  items: [],
}) as Selection;
