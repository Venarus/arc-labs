/**
 * @notreda/components - public entry point.
 *
 * ```ts
 * import { ComponentLibrary, createFetchLoader } from '@notreda/components';
 *
 * const library = new ComponentLibrary({ loader: createFetchLoader('/library/') });
 * await library.load();
 * const hits = library.search('direnç');
 * const definition = await library.getDefinition(hits[0].entry.id);
 * ```
 *
 * Node / Electron main process: import `createNodeFsLoader` from '@notreda/components/node'.
 */
export { ComponentLibrary } from './catalog/library.js';
export type {
  CapabilityFilter, ComponentFilter, ComponentLibraryOptions, ResourceLoader,
} from './catalog/library.js';
export { createFetchLoader, createMemoryLoader } from './catalog/loaders.js';
export type { FetchLoaderOptions } from './catalog/loaders.js';
export { buildSearchIndex, normalizeText, searchIndex } from './catalog/search.js';
export type { SearchOptions, SearchResult } from './catalog/search.js';

export {
  areConnectorsCompatible, canMate, findConnectionPoint, findNearestConnectionPoint, findPin, findTiePointPin,
  formatEngineeringValue, internalNetGroups, listConnectionPoints, resistorColorBands, resolveConnectionPoint,
  resolveInstanceConnectionPoints,
} from './components/index.js';
export type { ColourBand, MatingOptions, ResolvedConnectionPoint } from './components/index.js';

export {
  buildNets, createComponentInstance, pinReference, suggestBreadboardConnections, toSharedComponentDefinition,
} from './integration/adapters.js';
export type { SharedComponentDefinition } from './integration/adapters.js';

// Shared contract of NOTREDA Labs (@notreda/shared) and the bindings to the other modules.
export {
  bindingOf, COMPONENTS_MODULE_ID, contactPinId, contractCategory, DEFINITION_VERSION, electricalPinOf, engineExtension,
  ENGINE3D_MODULE_ID, expandContacts, EXTENSION_FORMAT_VERSION, PCB_SCHEMATIC_MODULE_ID, pcbSchematicExtension,
  readLibraryExtension, readPcbSchematicExtension, readSimulationExtension, roleOf, SIMULATION_MODULE_ID,
  simulationExtension, toContractDefinition,
} from './integration/contract.js';
export type {
  ComponentSupport, ContractDefinitionOptions, EngineContactKind, EngineExtension, EnginePartControl, ExpandedContact,
  LibraryDisplay, LibraryExtension, PartValue, PcbSchematicExtension, SimulationExtension,
} from './integration/contract.js';
export { COMPONENT_BINDINGS } from './bindings/componentBindings.js';
export type {
  ComponentBinding, ComponentRole, PcbBinding, PinNumbering, SchematicBinding, SimulationBinding,
  SimulationConnectivityBinding, SimulationModelBinding, ValueTransform,
} from './bindings/types.js';

// Expansion packages: further components with their own catalog, bindings and land patterns.
export {
  EXPANSION_FILES, EXPANSIONS_FOLDER, expansionAssetRoot, expansionFootprintsAsset, readExpansionBindings,
  readExpansionFootprints,
} from './expansions/index.js';
export type {
  ExpansionBindingsDocument, ExpansionFootprint, ExpansionFootprintsDocument, ExpansionSummary,
} from './expansions/index.js';
export { deriveExpansionSimulation, FamilyRuleError, withFamilyParameters } from './expansions/families.js';
export { correctExpansionDefinition } from './expansions/corrections.js';
export type { DefinitionCorrection } from './expansions/corrections.js';
export type { FamilyDerivation, FamilyModelInfo, FamilyModelLookup } from './expansions/families.js';

export {
  DEFAULT_LOCALE, formatMessage, localize, MOUNTING_LABELS, PIN_TYPE_LABELS, STATUS_LABELS, statusLabel,
} from './locales/index.js';
export type { MessageKey } from './locales/index.js';

export {
  assertSafeRelativePath, ComponentLibraryError, isSafeRelativePath, isSupportedSchemaVersion, validateCatalog,
  validateComponentDefinition,
} from './validation/index.js';
export type { ErrorCode, ValidationIssue } from './validation/index.js';

export {
  distance, IDENTITY_TRANSFORM, matrixFromTransform, metresToMm, mmToMetres, multiplyMatrices, transformDirection,
  transformPoint,
} from './shared/math.js';
export type { Matrix4 } from './shared/math.js';
export { SCHEMA_VERSION } from './shared/types.js';

/** Version of this package (kept equal to package.json by tests/library.version.test.ts). */
export const LIBRARY_VERSION = '1.2.0';
export type * from './shared/types.js';
