/*
 * VENDORED FILE - do not edit.
 *
 * Verbatim copy of `contracts/typescript/types.ts` from ARC_LABS_PC01 (@notreda/core,
 * shared contract 1.0.0), as published by PC 1 for the other modules. It is the only place
 * where this package refers to the shapes of the final shared contract; everything else in
 * the engine works with its own model (src/shared/contract.ts) and reaches this one through
 * the adapter in src/integration/core.
 *
 * To update: copy the file again from the core package and run `npm test`
 * (tests/core/vendoredContract.test.ts compares the copy with a core folder next to this one).
 */
// GENERATED COPY of packages/shared/src/contract/types.ts (contract 1.0.0). Do not edit here.
/**
 * NOTREDA Labs shared data contract — TypeScript interfaces (contract 1.0.0).
 *
 * This file is the human-readable source of truth. The machine-readable
 * equivalent lives in `./schemas.ts` and is exported to `contracts/schemas/*.json`.
 *
 * Conventions
 * - Right-handed coordinate system, +Y up, X/Z span the working surface.
 * - Project geometry and component dimensions: millimeters.
 * - GLB/glTF assets: meters (multiply by 1000 when loading).
 * - Serialized rotations: degrees, intrinsic Euler order XYZ.
 * - Electrical quantities: SI base/derived units (V, A, Ω, F, H, Hz, W, s, K).
 * - Electrical connectivity is expressed ONLY through `PinReference`
 *   (component instance id + pin id). Coordinates never define connectivity.
 */
import type { SchemaVersion } from './version';

/** Stable identifier. Pattern: `^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$`. */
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

/** Placement of an object in the 3D workspace. */
export interface Transform3D {
  /** World position in millimeters. */
  position: Vec3;
  /** Rotation in degrees, intrinsic Euler order XYZ, right-handed. */
  rotation: Vec3;
  /** Optional unitless scale. Defaults to 1 on every axis. */
  scale?: Vec3;
}

/**
 * Free-form, JSON-serializable data owned by a module. Keys are owner
 * namespaces such as `@notreda/engine3d`. The core preserves this data
 * untouched during load/save round trips.
 */
export type Extensions = Record<string, unknown>;

/** User-visible text. Turkish (`tr`) is mandatory; other languages are optional. */
export interface LocalizedText {
  tr: string;
  en?: string;
  [language: string]: string | undefined;
}

/* ------------------------------------------------------------------ */
/* Component library                                                   */
/* ------------------------------------------------------------------ */

export const COMPONENT_CATEGORY_IDS = [
  'basic',
  'resistors',
  'capacitors',
  'diodes',
  'transistors',
  'integrated-circuits',
  'microcontrollers',
  'sensors',
  'motors',
  'displays',
  'power-sources',
  'breadboards',
  'wires',
  'instruments',
] as const;
export type ComponentCategoryId = (typeof COMPONENT_CATEGORY_IDS)[number];

export const PIN_ELECTRICAL_TYPES = [
  'passive',
  'input',
  'output',
  'bidirectional',
  'power-in',
  'power-out',
  'ground',
  'open-collector',
  'open-emitter',
  'tri-state',
  'analog',
  'no-connect',
] as const;
export type PinElectricalType = (typeof PIN_ELECTRICAL_TYPES)[number];

/** A pin (terminal) of a component definition. */
export interface PinDefinition {
  /**
   * Stable pin id. The same id MUST be used by the GLB asset (node/extras),
   * the schematic symbol, the PCB footprint pad and the simulation model.
   */
  id: Id;
  /** Display name, e.g. "Anot", "GPIO13", "IN+". */
  name: string;
  /** Physical pin number/designator on the package, e.g. "1", "A5". */
  number?: string;
  electricalType: PinElectricalType;
  /** Contact point in component-local space, millimeters. */
  position: Vec3;
  /** Optional unit vector (local space) in which a wire leaves the pin. */
  direction?: Vec3;
  description?: LocalizedText;
  /** Absolute maximum ratings in SI units (V, A). */
  limits?: { maxVoltage?: number; maxCurrent?: number };
}

export type ParameterValue = number | string | boolean;
export type ParameterKind = 'number' | 'integer' | 'boolean' | 'string' | 'enum';

/** An editable electrical or behavioural parameter of a component. */
export interface ParameterDefinition {
  id: Id;
  name: LocalizedText;
  kind: ParameterKind;
  /** SI unit symbol ("Ω", "F", "H", "V", "A", "Hz", "W", "s", "K") or empty. */
  unit?: string;
  default: ParameterValue;
  min?: number;
  max?: number;
  options?: { value: string; label: LocalizedText }[];
  description?: LocalizedText;
}

/** Relative, portable asset paths (forward slashes, no "..", no drive/URL). */
export interface ComponentAssets {
  /** GLB/glTF 2.0 model, meters. */
  model?: string;
  thumbnail?: string;
  /** Schematic symbol resource owned by @notreda/pcb-schematic. */
  symbol?: string;
  /** PCB footprint resource owned by @notreda/pcb-schematic. */
  footprint?: string;
}

/** Library description of a component type. Owned by @notreda/components. */
export interface ComponentDefinition {
  schemaVersion: SchemaVersion;
  /** Stable, namespaced id, e.g. "notreda.resistor.axial". */
  id: Id;
  /** Semantic version of this definition. */
  version: string;
  name: LocalizedText;
  description?: LocalizedText;
  category: ComponentCategoryId;
  tags?: string[];
  manufacturer?: string;
  partNumber?: string;
  /** Reference designator prefix: "R", "C", "D", "Q", "U", ... */
  referencePrefix: string;
  pins: PinDefinition[];
  /**
   * Groups of pin ids that are permanently connected inside the component
   * (breadboard strips, 4-pin tactile switches, shield pins, ...).
   */
  internalConnections?: Id[][];
  parameters: ParameterDefinition[];
  /** Bounding box in millimeters: width = X, height = Y, depth = Z. */
  dimensions: { width: number; height: number; depth: number };
  assets: ComponentAssets;
  /** Simulation model binding owned by @notreda/simulation. */
  simulation?: { model: string; parameterMap?: Record<string, string> };
  extensions?: Extensions;
}

/** A placed component inside a project. */
export interface ComponentInstance {
  id: Id;
  definitionId: Id;
  /** Version of the definition this instance was created from. */
  definitionVersion?: string;
  /** Reference designator, unique within the project by convention ("R1"). */
  reference: string;
  /** Optional free-text label shown next to the component. */
  label?: string;
  transform: Transform3D;
  /** Parameter overrides keyed by `ParameterDefinition.id` (SI units). */
  parameters: Record<string, ParameterValue>;
  locked?: boolean;
  extensions?: Extensions;
}

/* ------------------------------------------------------------------ */
/* Connectivity                                                        */
/* ------------------------------------------------------------------ */

/** The only legal way to address an electrical terminal. */
export interface PinReference {
  componentId: Id;
  pinId: Id;
}

export const NET_CLASSES = ['signal', 'power', 'ground'] as const;
export type NetClass = (typeof NET_CLASSES)[number];

/**
 * An electrical node: the set of pins that share one potential.
 * A pin belongs to at most one net. Nets are the authoritative connectivity
 * model for the 3D editor, schematic editor, simulation engine and PCB editor.
 */
export interface Net {
  id: Id;
  name: string;
  class: NetClass;
  pins: PinReference[];
  extensions?: Extensions;
}

export const WIRE_KINDS = ['jumper', 'contact', 'logical'] as const;
/**
 * - `jumper`  : a physical flexible wire in the 3D workspace.
 * - `contact` : direct mechanical contact (a lead plugged into a breadboard
 *               tie point, a module seated in a header, ...).
 * - `logical` : a connection declared in the schematic/netlist that has no
 *               physical 3D realization yet.
 */
export type WireKind = (typeof WIRE_KINDS)[number];

/**
 * One electrical connection between exactly two pins. Both endpoints MUST be
 * members of the net referenced by `netId`. `path` is purely visual.
 */
export interface Wire {
  id: Id;
  netId: Id;
  kind: WireKind;
  from: PinReference;
  to: PinReference;
  /** Display color, `#RRGGBB`. */
  color?: string;
  /** Intermediate control points in world space, millimeters (visual only). */
  path?: Vec3[];
  extensions?: Extensions;
}

/* ------------------------------------------------------------------ */
/* Schematic (minimal shared envelope; details owned by PC 5)          */
/* ------------------------------------------------------------------ */

export interface SchematicSymbol {
  id: Id;
  /** The component instance this symbol represents. */
  componentId: Id;
  symbolId?: string;
  /** Sheet position in millimeters. */
  position: Vec2;
  /** Rotation in degrees. */
  rotation: number;
  mirrored?: boolean;
  extensions?: Extensions;
}

export interface SchematicWire {
  id: Id;
  /** Drawn segment of this net. Drawing never creates connectivity by itself. */
  netId: Id;
  points: Vec2[];
}

export interface SchematicLabel {
  id: Id;
  netId: Id;
  position: Vec2;
  rotation?: number;
}

export interface SchematicSheet {
  id: Id;
  name: string;
  /** Sheet size in millimeters. */
  size: { width: number; height: number };
  symbols: SchematicSymbol[];
  wires: SchematicWire[];
  labels: SchematicLabel[];
}

export interface SchematicDocument {
  schemaVersion: SchemaVersion;
  sheets: SchematicSheet[];
  extensions?: Extensions;
}

/* ------------------------------------------------------------------ */
/* PCB (minimal shared envelope; details owned by PC 5)                */
/* ------------------------------------------------------------------ */

export const PCB_LAYER_TYPES = ['copper', 'silkscreen', 'soldermask', 'paste', 'mechanical', 'edge-cuts'] as const;
export type PcbLayerType = (typeof PCB_LAYER_TYPES)[number];

export interface PcbLayer {
  id: Id;
  name: string;
  type: PcbLayerType;
  side?: 'top' | 'bottom' | 'inner';
}

export interface PcbFootprint {
  id: Id;
  componentId: Id;
  footprintId?: string;
  /** Board position in millimeters. */
  position: Vec2;
  /** Rotation in degrees. */
  rotation: number;
  side: 'top' | 'bottom';
  locked?: boolean;
  extensions?: Extensions;
}

export interface PcbTrace {
  id: Id;
  netId: Id;
  layerId: Id;
  /** Trace width in millimeters. */
  width: number;
  points: Vec2[];
}

export interface PcbVia {
  id: Id;
  netId: Id;
  position: Vec2;
  /** Pad diameter and drill diameter in millimeters. */
  diameter: number;
  drill: number;
}

export interface PcbZone {
  id: Id;
  netId: Id;
  layerId: Id;
  outline: Vec2[];
}

export interface PcbDesignRules {
  /** All values in millimeters. */
  minTraceWidth: number;
  minClearance: number;
  minViaDiameter: number;
  minViaDrill: number;
}

export interface PcbDocument {
  schemaVersion: SchemaVersion;
  board: {
    /** Closed outline polygon in millimeters. Empty until the board is defined. */
    outline: Vec2[];
    /** Board thickness in millimeters. */
    thickness: number;
    copperLayers: number;
  };
  layers: PcbLayer[];
  footprints: PcbFootprint[];
  traces: PcbTrace[];
  vias: PcbVia[];
  zones?: PcbZone[];
  designRules: PcbDesignRules;
  extensions?: Extensions;
}

/* ------------------------------------------------------------------ */
/* Simulation (owned by PC 4)                                          */
/* ------------------------------------------------------------------ */

export const SIMULATION_ANALYSIS_TYPES = ['dc-operating-point', 'transient', 'dc-sweep', 'ac-sweep', 'interactive'] as const;
export type SimulationAnalysisType = (typeof SIMULATION_ANALYSIS_TYPES)[number];

export type SimulationAnalysis =
  | { type: 'dc-operating-point' }
  /** Times in seconds. */
  | { type: 'transient'; stopTime: number; timeStep: number; startTime?: number }
  | { type: 'dc-sweep'; sourceComponentId: Id; parameterId: Id; start: number; stop: number; step: number }
  /** Frequencies in hertz. */
  | { type: 'ac-sweep'; startFrequency: number; stopFrequency: number; pointsPerDecade: number }
  /** Continuous real-time simulation (live breadboard, MCU emulation). */
  | { type: 'interactive'; timeStep: number; realTimeFactor?: number };

export type SimulationProbe =
  | { id: Id; kind: 'voltage'; netId: Id; referenceNetId?: Id }
  | { id: Id; kind: 'current'; pin: PinReference };

export interface SimulationFirmware {
  /** Microcontroller component instance. */
  componentId: Id;
  /** Relative, portable path to the firmware image. */
  path: string;
  format: 'hex' | 'elf' | 'bin';
}

export interface SimulationRequest {
  schemaVersion: SchemaVersion;
  id: Id;
  projectId: Id;
  /** ISO 8601 timestamp. */
  createdAt: string;
  analysis: SimulationAnalysis;
  /** Self-contained circuit snapshot taken from the authoritative model. */
  circuit: {
    components: ComponentInstance[];
    nets: Net[];
    definitions: ComponentDefinition[];
  };
  /** Net used as the 0 V reference, when the project defines one. */
  groundNetId?: Id;
  probes?: SimulationProbe[];
  firmware?: SimulationFirmware[];
  options?: {
    /** Ambient temperature in kelvin. */
    temperature?: number;
    maxIterations?: number;
    relativeTolerance?: number;
    absoluteTolerance?: number;
  };
}

export interface SimulationDiagnostic {
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  componentId?: Id;
  netId?: Id;
  pin?: PinReference;
}

export interface SimulationResult {
  schemaVersion: SchemaVersion;
  requestId: Id;
  status: 'completed' | 'failed' | 'cancelled';
  analysisType: SimulationAnalysisType;
  /** ISO 8601 timestamps measured by the simulation engine. */
  startedAt: string;
  finishedAt: string;
  /** Independent variable of the series (time [s], frequency [Hz], swept parameter). */
  sweep?: { quantity: 'time' | 'frequency' | 'parameter'; unit: string; values: number[] };
  /** Net voltages in volts relative to the ground net; one value per sweep point. */
  netVoltages: { netId: Id; values: number[] }[];
  /** Pin currents in amperes, positive when flowing into the pin. */
  pinCurrents: { pin: PinReference; values: number[] }[];
  /** Model-specific quantities (LED luminance, motor speed, MCU pin state, ...). */
  componentStates?: { componentId: Id; quantities: Record<string, number | string | boolean> }[];
  diagnostics: SimulationDiagnostic[];
  /** Figures measured by the engine. Never estimated by the host. */
  statistics?: { solveTimeMs?: number; iterations?: number; steps?: number };
}

/* ------------------------------------------------------------------ */
/* Project                                                             */
/* ------------------------------------------------------------------ */

export interface ProjectSettings {
  units: { length: 'mm'; angle: 'deg' };
  grid: {
    /** Grid pitch in millimeters. */
    size: number;
    visible: boolean;
    snap: boolean;
  };
  simulation: {
    analysis: SimulationAnalysisType;
    /** Ambient temperature in kelvin. */
    temperature: number;
  };
  extensions?: Extensions;
}

export interface ProjectMetadata {
  /** ISO 8601 timestamps. */
  createdAt: string;
  modifiedAt: string;
  description?: string;
  generator: { name: string; version: string };
}

/**
 * The project document (`*.arclabs`). Portable: it contains no absolute
 * paths and no machine- or user-specific information.
 */
export interface Project {
  schemaVersion: SchemaVersion;
  id: Id;
  name: string;
  metadata?: ProjectMetadata;
  settings: ProjectSettings;
  /**
   * Embedded snapshots of the component definitions used by this project, so
   * the file stays readable on machines with a different library version.
   */
  definitions?: ComponentDefinition[];
  components: ComponentInstance[];
  nets: Net[];
  wires: Wire[];
  schematic: SchematicDocument;
  pcb: PcbDocument;
  extensions?: Extensions;
}

/** Names of the twelve shared entities that have a published JSON schema. */
export const SHARED_ENTITY_NAMES = [
  'Project',
  'ComponentDefinition',
  'ComponentInstance',
  'PinDefinition',
  'PinReference',
  'Net',
  'Wire',
  'Transform3D',
  'SimulationRequest',
  'SimulationResult',
  'SchematicDocument',
  'PcbDocument',
] as const;
export type SharedEntityName = (typeof SHARED_ENTITY_NAMES)[number];
