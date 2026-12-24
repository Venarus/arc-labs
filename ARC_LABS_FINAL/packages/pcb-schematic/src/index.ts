/**
 * @notreda/pcb-schematic – headless public entry point.
 *
 * No React and no Three.js is imported from here, so the engines (connectivity,
 * netlist, ERC, DRC, routing, zones, export) can be used in workers, in Node and
 * in tests. UI components live in "@notreda/pcb-schematic/react", the Three.js
 * scene builder in "@notreda/pcb-schematic/viewer3d".
 *
 * See API_REFERENCE.md for the documented surface.
 */

// Shared contract -----------------------------------------------------------
export * from './shared/types';
export * from './shared/commands';
export { applyCommand, applyCommands, type ApplyResult } from './shared/applyCommand';
export {
  CancelledError,
  ModuleError,
  createTaskContext,
  isCancelledError,
  NULL_TASK_CONTEXT,
  type CancellationHandle,
  type ModuleErrorCode,
  type TaskContext,
  type ValidationIssue,
  type ValidationResult,
} from './shared/errors';
export { createSequentialIdGenerator, hashString, pinKey, randomIdGenerator, stableStringify, type IdGenerator } from './shared/ids';
export { LIMITS } from './shared/limits';
export * from './shared/units';
export { parseProjectJson, serializeProject, validateProject } from './shared/validate';
export { DARK_THEME, type EdaTheme } from './shared/theme';

// Geometry and coordinate systems ------------------------------------------
export * from './geometry/transform';
export {
  capsuleShape,
  circleShape,
  ovalShape,
  rectShape,
  shapeClosest,
  shapeDistance,
  shapeToPolygon,
  pointInPolygon,
  polygonSignedArea,
  type BBox,
  type PolyShape,
  type RShape,
} from './geometry/shapes';
export { outlineProblems, polygonAreaMm2, rectangleOutline } from './geometry/polygon';
export { strokeText, strokeTextWidth } from './geometry/strokeFont';

// Symbols --------------------------------------------------------------------
export * from './symbols/types';
export {
  BUILTIN_PARTS,
  SymbolLibrary,
  createDefaultSymbolLibrary,
  placedBounds,
  placedPins,
  unitBounds,
  validateSymbolDefinition,
  type PlacedPin,
} from './symbols/registry';
export { boxUnit, definePart, gateUnit, opampUnit, pin, powerUnit, type BoxPinSpec, type BoxSpec, type PartSpec } from './symbols/builders';

// Schematic ------------------------------------------------------------------
export { createEmptySchematic, createSheet, indexSheet, resolveWireEnd, wirePolyline, SCHEMATIC_GRID } from './schematic/model';
export * from './schematic/operations';
export { analyzeSchematic, type ConnectivityGroup, type SchematicConnectivity } from './connectivity/schematicConnectivity';
export { classifyNetName, connectivityFingerprint, deriveNets, netOfPinIndex, type DerivedNets } from './connectivity/netDerivation';
export {
  compareReferences,
  createSimulationRequest,
  generateNetlist,
  toSpiceText,
  type Netlist,
  type NetlistComponent,
  type NetlistNet,
  type NetlistPurpose,
} from './netlist/netlist';
export { ERC_RULES, runErc, type CheckObjectRef, type ErcOptions, type ErcResult, type ErcRuleId, type ErcViolation, type Severity } from './erc/erc';

// Footprints and layers ------------------------------------------------------
export * from './footprints/types';
export {
  FootprintLibrary,
  createCustomFootprint,
  createDefaultFootprintLibrary,
  pinIdForPad,
  validateFootprintDefinition,
  type CustomFootprintParams,
} from './footprints/registry';
export { BUILTIN_FOOTPRINTS } from './footprints/library';
export * from './layers/layers';

// PCB ------------------------------------------------------------------------
export { DEFAULT_DESIGN_RULES, FOUR_LAYER_STACKUP, TWO_LAYER_STACKUP, boardBounds, createEmptyPcb, createEmptyProject } from './pcb/model';
export * from './pcb/operations';
export { flattenPcb, type FlatItem, type FlatPad, type FlatPcb } from './pcb/flatten';
export { analyzeCopper, copperConnectivity, type CopperAnalysis, type RatsnestLine } from './pcb/connectivity';
export { applySyncPlan, computeSyncPlan, pcbNeedsSync, type SyncChange, type SyncPlan } from './pcb/sync';
export { autoPlaceFootprints, footprintsOffBoard, type AutoPlaceOptions, type AutoPlaceResult } from './pcb/autoPlace';
export { fitBoardToContent, type FitBoardOptions, type FitBoardResult } from './pcb/fitBoard';
export { formatDecimal, localizeDecimals } from './ui/format';
export { footprintLegendTop, layerStrokes, referenceTextPlacement, type Stroke } from './pcb/silk';
export { checkTrack, checkVia, type ClearanceHit, type NewTrack, type NewVia } from './routing/clearance';
export { RouteSession, findRouteStart, routeCorner, type RouteMode, type RoutePreview } from './routing/routeSession';
export { autoroute, type AutorouteOptions, type AutorouteResult, type FailedConnection, type RoutedConnection } from './autorouting/autorouter';
export { buildZoneFillCommand, fillZones, fillZonesSync, hasStaleZones, zoneInputHash, type ZoneFillOutcome } from './copper-zones/zoneFill';
export { DRC_RULES, runDrc, runDrcAsync, type DrcOptions, type DrcResult, type DrcRuleId, type DrcViolation } from './drc/drc';

// Manufacturing export -------------------------------------------------------
export {
  MODULE_VERSION,
  exportManufacturing,
  reportToText,
  type ExportFile,
  type ExportReport,
  type ManufacturingExportSettings,
  type ManufacturingPackage,
} from './export/manufacturing';
export { footprintToBoard } from './geometry/transform';
export { exportKicad, kicadArchive, type KicadExport, type KicadFile } from './export/kicad/kicad';
export {
  PAPER_CHOICES,
  PAPER_SIZES,
  UNITS_PER_MM,
  describeDrawing,
  drillTable,
  exportPcbDrawing,
  exportSchematicDrawing,
  scaleLabel,
  sheetContentBounds,
  type DrawingBox,
  type DrawingDescription,
  type DrawingOptions,
  type DrawingPage,
  type DrawingResult,
  type DrillTableRow,
  type PaperChoice,
  type PaperName,
  type PcbDrawingOptions,
  type SchematicDrawingOptions,
} from './export/drawing/drawing';
export { SvgCanvas, escapeXml, parseColor, parseFont, svgNumber, type SvgCanvasOptions, type SvgCanvasStats } from './export/drawing/svgCanvas';
export { GerberWriter } from './export/gerber/gerberWriter';
export { buildExcellon, collectDrills } from './export/excellon/excellon';
export { bomToCsv, buildBom, type BomLine } from './export/bom/bom';
export { buildPlacement, placementToCsv, type PlacementLine } from './export/pick-place/pickPlace';
export { verifyExcellon, verifyGerber, type FileVerification } from './export/verify';
export { isPortableAssetPath, isSafeRelativeName, resolveInsideDirectory, sanitizeFileStem } from './export/paths';

// Integration ----------------------------------------------------------------
export {
  createPcbSchematicModule,
  syncNetsFromSchematic,
  type HistoryAvailability,
  type LoadResult,
  type ModuleCapabilities,
  type ModuleEvents,
  type ModuleOptions,
  type PcbSchematicModule,
} from './integration/module';
export { adaptProjectSnapshot, mergeWorkspaceConnectivity, resolvePinId } from './integration/adapters';
export { createProjectStore, type ProjectStore } from './integration/store';
export { EngineClient, type EngineJob, type EngineProgress, type WorkerFactory, type WorkerLike } from './workers/client';
export type { EngineRequest, EngineResponse, EngineTaskKind, LibraryPayload } from './workers/protocol';

// Localisation ---------------------------------------------------------------
export { availableLocales, createTranslator, registerLocale, translate, type Translator } from './locales';
