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
export type * from './shared/types.js';
