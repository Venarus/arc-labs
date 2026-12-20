/**
 * The loaded component library, for the parts of the interface that show more than the shared
 * contract carries: the library's search index, its own categories and the support levels of
 * COMPONENT_SUPPORT_MATRIX.json, and what the expansion packages bring besides definitions.
 * Set by the components adapter; null while the module is not active.
 */
import type { CatalogDocument, ComponentLibrary, ComponentSupport, ExpansionFootprint } from '@notreda/components';
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { ExpansionPackageInfo } from './expansions';

export interface LibraryCatalog {
  library: ComponentLibrary;
  catalog: CatalogDocument;
  support: ReadonlyMap<string, ComponentSupport>;
  /**
   * Where the expansion packages are: still being read in the background, `loaded` (their
   * components follow the core library in the list) or `none` (the installation has none, or
   * they could not be read).
   */
  expansions: 'loading' | 'loaded' | 'none';
  /** Expansion packages whose components were loaded; empty until they arrived. */
  packages: readonly ExpansionPackageInfo[];
  /** Land patterns the expansion packages bring, by footprint identifier. */
  footprints: ReadonlyMap<string, ExpansionFootprint>;
}

export const libraryCatalogStore = createStore<{ current: LibraryCatalog | null }>({ current: null });

export function setLibraryCatalog(current: LibraryCatalog | null): void {
  libraryCatalogStore.setState({ current });
}

/** A land pattern of an expansion package; undefined for the footprints of the PCB editor itself. */
export function expansionFootprint(footprintId: string): ExpansionFootprint | undefined {
  return libraryCatalogStore.getState().current?.footprints.get(footprintId);
}
