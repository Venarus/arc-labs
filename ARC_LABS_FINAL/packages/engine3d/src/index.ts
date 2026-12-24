/**
 * @notreda/engine3d - public entry point.
 *
 * NOTREDA Labs interactive 3D electronics workspace engine (PC 2/5).
 * See README.md, API_REFERENCE.md and INTEGRATION_GUIDE.md.
 *
 * This entry point has no React dependency. React bindings live in "@notreda/engine3d/react".
 * The standalone preview application (src/preview) is not part of the package exports.
 */

// Engine facade --------------------------------------------------------------------------------
export { createEngine, Engine3D } from './engine/Engine3D';
export type {
  AssetPreloadResult,
  Engine3DOptions,
  EngineEventMap,
  EngineMessage,
  EngineStats,
  ProjectChangeEvent,
} from './engine/Engine3D';
export type { ControlHit, DisplaySource, HighlightState, SceneStats, SyncStats } from './engine/SceneController';
export {
  clickedValue,
  controlChannels,
  controlFraction,
  controlValue,
  describeControlValue,
  draggedValue,
} from './components/partControls';
export type { ControlValue } from './components/partControls';

// Shared contract (local copy, see SHARED_CONTRACT.md) ------------------------------------------
export { ROTATION_ORDER, SCHEMA_VERSION } from './shared/contract';
export type {
  AssetReference,
  Box3D,
  CameraState,
  CollisionBox,
  ComponentDefinition,
  ComponentInstance,
  ComponentVisualState,
  ConfigurableLink,
  ConnectionGroup,
  Engine3DSettings,
  Net,
  PartControl,
  PartControlAction,
  PcbDocument,
  PinContact,
  PinContactKind,
  PinDefinition,
  PinElectricalType,
  PinReference,
  PlacementRules,
  Project,
  ProjectSettings,
  SchemaVersion,
  SchematicDocument,
  SimulationMeasurement,
  SimulationRequest,
  SimulationResult,
  SimulationSeverity,
  SimulationWarning,
  SupportSurface,
  Transform3D,
  Vec3,
  VisualBinding,
  VisualBindingKind,
  Wire,
  WireEndpoint,
  WireRoute,
} from './shared/contract';
export { ENGINE_ERROR_CODES, EngineError, hasErrors, isEngineError } from './shared/errors';
export type { EngineErrorCode, IssueSeverity, MessageParams, ValidationIssue } from './shared/errors';
export { createId, createSequentialIdFactory, isValidId, pinKey } from './shared/ids';
export { ENGINE_VERSION } from './shared/version';
export type { IdFactory, IdPrefix } from './shared/ids';
export {
  composeTransform,
  decomposeTransform,
  identityTransform,
  normalizeAngleDeg,
  transformsEqual,
} from './shared/math';
export {
  METERS_PER_MILLIMETER,
  metersToMillimeters,
  MILLIMETERS_PER_METER,
  millimetersToMeters,
  STANDARD_PITCH_MM,
} from './shared/units';

// Commands, reducer and host integration -------------------------------------------------------
export { affectsConnectivity, ENGINE3D_MODULE_ID, ENGINE_COMMAND_TYPES } from './integration/commands';
export type {
  CommandAction,
  CommandBatch,
  ComponentAddCommand,
  ComponentRemoveCommand,
  ComponentTransformCommand,
  ComponentUpdateCommand,
  EngineCommand,
  EngineCommandType,
  NetRenameCommand,
  PinConnectCommand,
  PinDisconnectCommand,
  SettingsUpdateCommand,
  WireAddCommand,
  WireRemoveCommand,
  WireUpdateCommand,
} from './integration/commands';
export {
  applyBatch,
  applyCommand,
  findMisalignedContact,
  MAX_ROUTE_POINTS,
  normalizeConnectivity,
  tryApplyBatch,
} from './integration/projectReducer';
export type { ApplyResult, ReducerContext } from './integration/projectReducer';
export { LocalProjectHost } from './integration/LocalProjectHost';
export type {
  HistoryPort,
  HistoryState,
  HostChange,
  HostChangeReason,
  LocalProjectHostOptions,
} from './integration/LocalProjectHost';
export { connectLocalHost } from './integration/connectLocalHost';
export {
  createEmptyProject,
  importProjectDocument,
  isSupportedSchemaVersion,
  nextDesignator,
  parseProjectJson,
  serializeProject,
  validateProjectDocument,
} from './integration/projectDocument';
export type { CreateProjectOptions, ImportResult } from './integration/projectDocument';
export { createLocalContractAdapter } from './integration/contractAdapter';
export type { ContractAdapter } from './integration/contractAdapter';
export { attachCrossProbe } from './integration/crossProbe';
export type { CrossProbeMessage, CrossProbeTarget, CrossProbeTransport } from './integration/crossProbe';
export {
  buildSimulationRequest,
  formatMeasurement,
  frameFromSimulationResult,
  SIMULATION_UNAVAILABLE,
  validateSimulationFrame,
} from './integration/simulation';
export type { SimulationStatus, SimulationVisualFrame } from './integration/simulation';

// Components and assets ------------------------------------------------------------------------
export { ComponentRegistry } from './components/ComponentRegistry';
export { isComponentDefinition, validateComponentDefinition } from './components/definitionValidation';
export { loadComponentLibrary } from './components/libraryLoader';
export type { ComponentLibraryManifest, LibraryLoadOptions, LibraryLoadResult } from './components/libraryLoader';
export type { DefinitionLookup, ResolvedDefinition, ResolvedPin } from './components/resolvedDefinition';
export { AssetManager, PIN_ANCHOR_TOLERANCE_MM, SUPPORTED_ASSET_FORMAT_MAJOR } from './assets/AssetManager';
export type {
  AssetManagerOptions,
  AssetPart,
  AssetStats,
  AssetValidationMode,
  PreparedAsset,
} from './assets/AssetManager';
export { describeUnsafePath, isSafeRelativePath, resolveAssetUrl } from './assets/pathSafety';

// Electrical connectivity ----------------------------------------------------------------------
export { canSeat, isPlugContact, isSocketContact, pinCapacity, wireEndStyleFor } from './connectivity/compatibility';
export {
  checkContact,
  checkWireConnection,
  checkWireEndpoint,
  resolvePinReference,
} from './connectivity/connectionValidation';
export { arePinsConnected, buildNets, computePinPartition } from './connectivity/netBuilder';
export type { NetBuildOptions, NetBuildResult, PinLink } from './connectivity/netBuilder';
export { ProjectIndex, usageCount } from './connectivity/ProjectIndex';
export type { PinUsage, WireEndName } from './connectivity/ProjectIndex';

// Breadboards ----------------------------------------------------------------------------------
export { generateBreadboardDefinition, generateBreadboardLayout } from './breadboard/breadboardGenerator';
export type {
  BreadboardHole,
  BreadboardLayout,
  BreadboardRailSpec,
  BreadboardSpec,
  RailSplitMode,
} from './breadboard/breadboardGenerator';

// Camera, interaction, rendering ---------------------------------------------------------------
export { DEFAULT_CAMERA_STATE } from './camera/CameraController';
export type {
  AnimateOptions,
  CameraLimits,
  CameraSensitivity,
  ProjectionMode,
  ViewPreset,
} from './camera/CameraController';
export { isNavigationTool, NAVIGATION_TOOL_IDS, TOOL_IDS } from './interaction/types';
export type {
  HoverTarget,
  InteractionSettings,
  KeyInfo,
  MessageLevel,
  OperationKind,
  PointerInfo,
  SelectionState,
  ToolId,
  WireDraftState,
} from './interaction/types';
export { QUALITY_LEVELS, QUALITY_PRESETS } from './rendering/quality';
// For views that show a single part the way the bench does (the library preview of a host).
export { STUDIO_LIGHTING } from './rendering/LabEnvironment';
export { StudioEnvironment } from './rendering/StudioEnvironment';
export { refineLibraryMaterial } from './assets/materialRefinement';
export { SHADING_SEAM_MAX_ANGLE_DEG, refineLibraryGeometry, weldShadingSeams } from './assets/shadingRefinement';
export type { ShadingSeamOptions } from './assets/shadingRefinement';
export type { QualityLevel, QualitySettings } from './rendering/quality';
export type { RenderStats } from './rendering/RenderSystem';
export { AUTOMATIC_WIRE_COLOR, automaticWireColor } from './wires/wireAutoColor';
export { DEFAULT_WIRE_COLOR, DEFAULT_WIRE_CURVATURE, DEFAULT_WIRE_DIAMETER, WIRE_COLOR_PALETTE } from './wires/wireStyle';
export type { WireColorOption } from './wires/wireStyle';

// Localization ---------------------------------------------------------------------------------
export { DEFAULT_LOCALE, formatMessage, I18n } from './locales/I18n';
export type { LocaleMessages, MessageKey } from './locales/I18n';
