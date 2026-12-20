/**
 * How the application reads the component library: where its files live inside the unified
 * asset folder and with which options a library definition becomes a `ComponentDefinition` of
 * the shared contract.
 *
 * Shared by the components adapter (renderer) and by the cross-module tests (Node), so both
 * work with exactly the same definitions.
 */
import { toContractDefinition, type ComponentSupport } from '@notreda/components';
import type { ComponentDefinition } from '@notreda/shared';

type LibraryDefinition = Parameters<typeof toContractDefinition>[0];

/** Folders of the unified asset root that hold the library's files. */
export const LIBRARY_ASSET_FOLDERS = { catalog: 'catalog', symbols: 'symbols', footprints: 'footprints' } as const;

export const CATALOG_ASSET_PATH = `${LIBRARY_ASSET_FOLDERS.catalog}/COMPONENT_CATALOG.json`;
export const SUPPORT_MATRIX_ASSET_PATH = `${LIBRARY_ASSET_FOLDERS.catalog}/COMPONENT_SUPPORT_MATRIX.json`;

/**
 * The library addresses its files relative to its package root (`COMPONENT_CATALOG.json`,
 * `assets/models/...`). In the application they live in the unified asset folder.
 */
export function toAssetPath(libraryPath: string): string {
  if (libraryPath === 'COMPONENT_CATALOG.json') return CATALOG_ASSET_PATH;
  return libraryPath.replace(/^assets\//, '');
}

/** Converts a library definition for use in the application. */
export function convertDefinition(definition: LibraryDefinition, support?: ComponentSupport): ComponentDefinition {
  return toContractDefinition(definition, {
    assetRoot: '',
    symbolRoot: LIBRARY_ASSET_FOLDERS.symbols,
    footprintRoot: LIBRARY_ASSET_FOLDERS.footprints,
    ...(support ? { support } : {}),
  });
}

export interface SupportMatrixDocument {
  components: { id: string; support: ComponentSupport }[];
}

export function supportById(matrix: SupportMatrixDocument): Map<string, ComponentSupport> {
  return new Map(matrix.components.map((entry) => [entry.id, entry.support]));
}
