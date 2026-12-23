/**
 * NOTREDA Labs shared data contract - LOCAL COPY maintained by PC 2 (@notreda/engine3d).
 *
 * PC 1 (@notreda/core) owns the final shared interfaces. Everything in this file is the
 * local assumption of PC 2 about that contract. The rest of the engine only talks to the
 * project document through `src/integration/contractAdapter.ts`, so that differences with the
 * final contract can be absorbed in one place. See SHARED_CONTRACT.md.
 *
 * Conventions
 * - Right-handed coordinate system, +Y up, X/Z span the working surface.
 * - Lengths in project data are millimetres, rotations are degrees.
 * - Electrical quantities use SI units.
 * - Every electrical connection references a component instance ID and a pin ID.
 */

/** Version of the project document format understood by this module. */
export const SCHEMA_VERSION = '1.0.0';
export type SchemaVersion = typeof SCHEMA_VERSION;

/**
 * Euler order used for `Transform3D.rotation` (three.js notation).
 * "YXZ" means R = Ry * Rx * Rz: the Y angle is always a heading around the world up axis.
 */
export const ROTATION_ORDER = 'YXZ';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Transform3D {
  /** Position in millimetres. For component instances this is always a world-space position. */
  position: Vec3;
  /** Rotation in degrees, Euler order {@link ROTATION_ORDER}. */
  rotation: Vec3;
  /** Optional scale factor per axis. Defaults to 1. */
  scale?: Vec3;
}

/** Stable reference to one electrical pin of one component instance. */
export interface PinReference {
  componentId: string;
  pinId: string;
}

/**
 * Physical contact style of a pin. Used only for mechanical compatibility
 * (what can be plugged into what), never to infer electrical connectivity.
 */
export type PinContactKind =
  | 'lead'
  | 'male-pin'
  | 'female-socket'
  | 'breadboard-hole'
  | 'pad'
  | 'screw-terminal';

export type PinElectricalType =
  | 'unspecified'
  | 'passive'
  | 'power'
  | 'ground'
  | 'input'
  | 'output'
  | 'bidirectional';

export interface PinDefinition {
  /** Stable electrical pin ID. Shared by 3D assets, schematic symbols and simulation models. */
  id: string;
  /** Human readable pin name, e.g. "Anot". */
  name: string;
  /** Short label printed next to the pin, e.g. "A", "D13". */
  label?: string;
  electricalType?: PinElectricalType;
  /** Mechanical contact style. */
  contact: PinContactKind;
  /**
   * Mating reference point in component-local millimetres.
   * Plug-like pins: the point of the lead that sits at the socket entry when fully seated.
   * Socket-like pins: the entry of the socket on the host surface.
   */
  position: Vec3;
  /**
   * Unit vector in component-local space. Plug-like pins: direction from the body towards the tip.
   * Socket-like pins: direction pointing into the socket. Defaults to (0, -1, 0).
   */
  direction?: Vec3;
  /** Point where a wire visually attaches, component-local millimetres. Defaults to `position`. */
  wireAnchor?: Vec3;
  /** Maximum number of simultaneous connections (seated pins + wire ends). */
  capacity?: number;
  /**
   * Optional name of a glTF node that carries `extras.notreda_pin_id` for this pin.
   * When present the asset pipeline verifies that the node exists, that its extras
   * match this pin ID and that its position matches `position`.
   */
  anchorNode?: string;
}

/** Pins that are permanently connected inside one component (e.g. one breadboard strip). */
export interface ConnectionGroup {
  id: string;
  name?: string;
  pinIds: string[];
}

/**
 * Optional, user-configurable bridge between connection groups of one component
 * (e.g. the two halves of a split breadboard power rail).
 */
export interface ConfigurableLink {
  id: string;
  name: string;
  groupIds: string[];
  defaultEnabled: boolean;
}

export interface AssetReference {
  /** Relative, portable path (forward slashes only) to the asset file. */
  uri: string;
  format: 'glb' | 'gltf';
  /** Length unit of the asset file. glTF 2.0 mandates metres. */
  units: 'm';
  /**
   * Camera distances in millimetres at which the next lower level of detail is used.
   * Only relevant when the asset contains nodes tagged with `extras.notreda_lod`.
   */
  lodDistances?: number[];
}

export interface Box3D {
  min: Vec3;
  max: Vec3;
}

export interface CollisionBox extends Box3D {
  id?: string;
  /**
   * "body" volumes block other bodies. "pin" volumes describe leads / contact pins that are
   * expected to enter a compatible socket and therefore never block against their host.
   */
  role: 'body' | 'pin';
}

export interface SupportSurface {
  id: string;
  /** Height of the surface plane in component-local millimetres. */
  y: number;
  min: { x: number; z: number };
  max: { x: number; z: number };
}

export interface PlacementRules {
  /** Typical way this component is mounted. */
  mounting: 'free' | 'through-hole' | 'plug-in' | 'surface';
  /** Step in degrees used by quick rotation around the vertical axis. Defaults to 90. */
  rotationStep?: number;
  /** When true the component may only be placed when all insertion pins are seated in a host. */
  requiresHost?: boolean;
  /** When false the component must stay upright (rotation around X and Z is rejected). */
  allowTilt?: boolean;
  /** Height of the component origin above a flat surface when it is not seated. Defaults to -bounds.min.y. */
  restHeight?: number;
  /** Pins that must be seated together when the component is plugged into a host. Defaults to all plug-like pins. */
  insertionPins?: string[];
  /** Flat surfaces of this component on which other components may rest. */
  supportSurfaces?: SupportSurface[];
}

export type VisualBindingKind = 'emissive' | 'translate' | 'rotate' | 'visibility' | 'display' | 'color';

/**
 * Declares how an externally supplied simulation state channel drives a named node of the asset.
 * The engine never computes these values itself.
 */
export interface VisualBinding {
  id: string;
  kind: VisualBindingKind;
  /** Name of the glTF node that is affected. */
  node: string;
  /**
   * State channel, e.g. "brightness", "color", "closed", "energized", "angleDeg" or a custom channel.
   * For a `color` binding: the property of the component that holds the colour ("#rrggbb") the
   * node is painted with - the insulation of a jumper wire, the lens of an LED.
   */
  channel: string;
  /** emissive: colour at full output ("#rrggbb"). May be overridden by the "color" channel. */
  color?: string;
  /** emissive: emissive intensity at channel value 1. */
  maxIntensity?: number;
  /** translate / rotate: axis in component-local space. */
  axis?: Vec3;
  /** translate: travel in millimetres at channel value 1. */
  distance?: number;
  /** rotate: pivot in component-local millimetres. */
  pivot?: Vec3;
  /** visibility: node is visible when the channel value is >= threshold (default 0.5). */
  threshold?: number;
  /**
   * display: what shines. A `screen` (the default) shows the picture in place of its own material;
   * `lamps` - the segments of a digit, the lenses of an LED ring - keep their material and take
   * their light from the picture, so that a dark lamp still looks like the lamp of the model.
   */
  surface?: DisplaySurface;
}

export type DisplaySurface = 'screen' | 'lamps';

/**
 * How a part of the model that the user operates with the pointer changes a property:
 *
 * - `momentary`: true while the primary button is held on the part (a push button),
 * - `toggle`:    every click flips a boolean (a latching button, a slide or rocker switch),
 * - `cycle`:     a click moves on to the next of `options`, a drag steps through them (a range
 *                selector),
 * - `adjust`:    a drag changes a number between `min` and `max` (a knob, a wiper).
 */
export type PartControlAction = 'momentary' | 'toggle' | 'cycle' | 'adjust';

/**
 * A part of the model that the user operates directly in the 3D view: a button cap, a knob, the
 * slider of a switch. The engine shows the part where the property of the component puts it and
 * asks the host to change that property (`component.update`) when the part is operated; what
 * the property means electrically is the business of the simulation module.
 */
export interface PartControl {
  id: string;
  /** Name of the glTF node the user takes hold of. It must be the node of a visual binding. */
  node: string;
  /** Property of the component instance that the part sets. */
  property: string;
  action: PartControlAction;
  /** cycle (and toggle of a two-position selector): the values in the order of the positions. */
  options?: Array<string | number | boolean>;
  /** Display text of every option, in the order of `options`. */
  optionLabels?: string[];
  /** adjust: range of the value. */
  min?: number;
  max?: number;
  /** adjust: smallest change of the value. Defaults to 1/200 of the range. */
  step?: number;
  /** adjust: the value runs around from `max` to `min` (an endless shaft). */
  wrap?: boolean;
  /** Name of the control shown next to the pointer, in the interface language. */
  label?: string;
  /** Unit symbol of the value, for the text next to the pointer. */
  unit?: string;
  /**
   * Channel of the visual binding that moves the part, with the channel values at the two ends
   * of the property (first option / `min` and last option / `max`). The engine shows the part
   * at the position of the property unless a simulation state supplies the channel.
   */
  channel?: string;
  from?: number;
  to?: number;
}

export interface ComponentDefinition {
  /** Stable definition ID, e.g. "notreda.test.resistor-axial". */
  id: string;
  /** Semantic version of this definition. */
  version: string;
  /** Display name in the default interface language (Turkish). */
  name: string;
  /** Optional localized display names keyed by locale code. */
  names?: Record<string, string>;
  category: string;
  description?: string;
  /** Prefix for automatically generated reference designators, e.g. "R". */
  designatorPrefix?: string;
  /**
   * 3D model of the component. A definition without a model is drawn as a plain box of its
   * `bounds`; pins, placement, collision and connectivity work the same either way.
   */
  asset?: AssetReference;
  /** Overall size in millimetres. */
  dimensions: Vec3;
  /** Local-space axis aligned bounds in millimetres. */
  bounds: Box3D;
  /** Optional detailed collision volumes. Falls back to `bounds` as a single body. */
  collision?: CollisionBox[];
  pins: PinDefinition[];
  /** Explicit internal conductors. Never derived from geometry. */
  connectionGroups?: ConnectionGroup[];
  configurableLinks?: ConfigurableLink[];
  placement: PlacementRules;
  visualBindings?: VisualBinding[];
  /** Parts of the model the user operates with the pointer (buttons, knobs, switch sliders). */
  controls?: PartControl[];
  /** Default values of user-editable component parameters (SI units), opaque to the 3D engine. */
  defaultProperties?: Record<string, unknown>;
  /** Opaque reference to the simulation model owned by @notreda/simulation. */
  simulationModel?: string;
  /** Opaque reference to the schematic symbol owned by @notreda/pcb-schematic. */
  schematicSymbol?: string;
  /** True for the temporary engineering test assets shipped with @notreda/engine3d. */
  temporaryTestAsset?: boolean;
}

/** One pin of a component instance that is physically seated in a pin of another instance. */
export interface PinContact {
  pinId: string;
  target: PinReference;
}

export interface ComponentInstance {
  /** Stable unique identifier. */
  id: string;
  definitionId: string;
  /** Reference designator / display name, e.g. "R1". */
  name: string;
  /** World-space transform. */
  transform: Transform3D;
  /** Component parameter values (SI units), opaque to the 3D engine. */
  properties?: Record<string, unknown>;
  /** Explicit physical seatings of this instance's pins in sockets of other instances. */
  contacts?: PinContact[];
  /** State of the definition's configurable links, keyed by link ID. */
  links?: Record<string, boolean>;
  locked?: boolean;
}

export interface Net {
  /** Stable unique identifier. */
  id: string;
  name: string;
  /** Pins that are electrically common. Sorted by componentId, then pinId. */
  pins: PinReference[];
}

export interface WireEndpoint {
  /** Connected pin, or null when the end is not connected. */
  pin: PinReference | null;
  /** World-space position in millimetres of a free (unconnected) end. */
  position?: Vec3;
}

export interface WireRoute {
  /** Intermediate routing points in world-space millimetres, ordered from start to end. */
  points: Vec3[];
  /** 0 = taut, 1 = very slack. Controls the arc height / smoothness of the wire. */
  curvature: number;
}

export interface Wire {
  /** Stable unique identifier. */
  id: string;
  name?: string;
  start: WireEndpoint;
  end: WireEndpoint;
  /** Net this wire belongs to, or null when it does not connect two pins. */
  netId: string | null;
  /** Insulation colour as "#rrggbb". */
  color: string;
  route: WireRoute;
  /** Outer diameter in millimetres. */
  diameter?: number;
}

/** Owned by @notreda/pcb-schematic. Opaque to the 3D engine and preserved verbatim. */
export interface SchematicDocument {
  [key: string]: unknown;
}

/** Owned by @notreda/pcb-schematic. Opaque to the 3D engine and preserved verbatim. */
export interface PcbDocument {
  [key: string]: unknown;
}

export interface CameraState {
  projection: 'perspective' | 'orthographic';
  /** Orbit target in millimetres. */
  target: Vec3;
  /** Distance from the target in millimetres. */
  distance: number;
  /** Azimuth around +Y in degrees. 0 looks from +Z towards -Z. */
  azimuth: number;
  /** Polar angle from +Y in degrees. 0 looks straight down. */
  polar: number;
}

/** Settings that belong to the 3D workspace. Stored under `settings.engine3d`. */
export interface Engine3DSettings {
  camera?: CameraState;
  gridSnap?: boolean;
  /** Grid step in millimetres. */
  gridSize?: number;
}

export interface ProjectSettings {
  /** Length unit of project geometry. Always "mm". */
  lengthUnit: 'mm';
  /** Angle unit of serialized rotations. Always "deg". */
  angleUnit: 'deg';
  /** User interface locale. */
  locale: string;
  engine3d?: Engine3DSettings;
  [key: string]: unknown;
}

export interface Project {
  schemaVersion: SchemaVersion;
  /** Stable unique identifier. */
  id: string;
  name: string;
  components: ComponentInstance[];
  nets: Net[];
  wires: Wire[];
  schematic: SchematicDocument;
  pcb: PcbDocument;
  settings: ProjectSettings;
}

/**
 * Electrical connectivity handed to @notreda/simulation. The 3D engine only fills in
 * identifiers, parameters and nets. It never produces electrical results.
 */
export interface SimulationRequest {
  schemaVersion: SchemaVersion;
  id: string;
  projectId: string;
  components: Array<{
    id: string;
    definitionId: string;
    simulationModel?: string;
    properties: Record<string, unknown>;
  }>;
  nets: Net[];
  /** Analysis options, owned and interpreted by @notreda/simulation. */
  analysis?: Record<string, unknown>;
}

/** State of one component as reported by @notreda/simulation, used only for visualisation. */
export interface ComponentVisualState {
  /** Luminous output, 0..1. */
  brightness?: number;
  /** Emitted colour "#rrggbb". */
  color?: string;
  /** Shaft angle in degrees. */
  angleDeg?: number;
  /** Relay coil state. */
  energized?: boolean;
  /** Switch contact state. */
  closed?: boolean;
  /** Text lines of a character display. */
  displayText?: string[];
  /** Additional numeric channels addressed by visual bindings. */
  channels?: Record<string, number>;
  /** Colours ("#rrggbb") of `color` bindings, by channel. Set from the properties of the component. */
  tints?: Record<string, string>;
}

export type SimulationSeverity = 'info' | 'warning' | 'error';

export interface SimulationWarning {
  id: string;
  severity: SimulationSeverity;
  /** Message text supplied by the simulation module. */
  message: string;
  componentId?: string;
  pin?: PinReference;
  netId?: string;
}

export interface SimulationMeasurement {
  id: string;
  /** Quantity, e.g. "voltage" or "current". */
  quantity: string;
  /** Value in SI units. */
  value: number;
  /** SI unit symbol, e.g. "V", "A". */
  unit: string;
  componentId?: string;
  pin?: PinReference;
  netId?: string;
}

export interface SimulationResult {
  schemaVersion: SchemaVersion;
  requestId: string;
  status: 'ok' | 'error';
  /** Simulation time in seconds. */
  time?: number;
  componentStates?: Record<string, ComponentVisualState>;
  warnings?: SimulationWarning[];
  measurements?: SimulationMeasurement[];
}
