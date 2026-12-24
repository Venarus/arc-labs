/**
 * @notreda/components inside the application: the component library.
 *
 * The library keeps its own, richer description of every part (`assets/metadata/<id>.json`).
 * This adapter loads it with the library's own `ComponentLibrary`, converts every definition
 * with the library's `toContractDefinition` and hands the result to the host, which validates
 * each one against the shared contract before it reaches the interface.
 *
 * Nothing is bundled: the catalog, the definitions, the thumbnails and the GLB models are
 * files of the application's asset folder and are requested when they are needed. The panel
 * shows the catalog as soon as it arrived; models are fetched by the 3D engine one component
 * type at a time, the first time a part of that type is placed.
 *
 * Expansion packages
 * ------------------
 * The core library is delivered first, so the application is ready as quickly as it was with
 * a hundred components. The expansion packages - thousands of components, converted when the
 * application was built (integration/components/expansions) - are read in the background;
 * when they arrived the host is told that the library changed and asks for the full list.
 */
import { ComponentLibrary, LIBRARY_VERSION, type CatalogDocument, type ComponentSupport, type ExpansionFootprint, type ResourceLoader } from '@notreda/components';
import type { ModuleContext, NotredaModule } from '@notreda/core/src/integration/moduleTypes';
import { CONTRACT_VERSION, type ComponentDefinition } from '@notreda/shared';
import { convertDefinition, supportById, SUPPORT_MATRIX_ASSET_PATH, toAssetPath, type SupportMatrixDocument } from '../integration/components/conversion';
import { loadExpansions, type ExpansionPackageInfo } from '../integration/components/expansions';
import { setLibraryCatalog } from '../integration/components/libraryCatalog';
import { ownAssetUrl } from '../integration/ownParts/picture';
import { definitionFor, ownPartsStore } from '../integration/ownParts/store';
import { session } from '../renderer/app/services';

/** Definitions are requested a few at a time, so the interface stays responsive while they load. */
const DEFINITION_BATCH = 12;

/** A request for a file of the asset folder that was answered with an error status. */
class AssetRequestError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

async function fetchAsset(context: ModuleContext, assetPath: string): Promise<unknown> {
  const response = await fetch(context.assets.resolveUrl(assetPath));
  if (!response.ok) throw new AssetRequestError(response.status);
  return response.json();
}

function createAssetLoader(context: ModuleContext): ResourceLoader {
  return {
    resolve: (libraryPath: string): string => context.assets.resolveUrl(toAssetPath(libraryPath)),
    readJson: (libraryPath: string): Promise<unknown> => fetchAsset(context, toAssetPath(libraryPath)),
  };
}

/** Support levels computed from the packages at build time (COMPONENT_SUPPORT_MATRIX.json). */
async function loadSupport(context: ModuleContext): Promise<Map<string, ComponentSupport>> {
  try {
    return supportById((await fetchAsset(context, SUPPORT_MATRIX_ASSET_PATH)) as SupportMatrixDocument);
  } catch (error) {
    // Without the matrix the components still work; the capability indicators stay empty.
    context.logger.warn('Support matrix not available', error instanceof Error ? error.message : String(error));
    return new Map();
  }
}

async function loadDefinitions(library: ComponentLibrary, catalog: CatalogDocument, support: Map<string, ComponentSupport>, context: ModuleContext): Promise<ComponentDefinition[]> {
  const definitions: ComponentDefinition[] = [];
  let failed = 0;
  for (let start = 0; start < catalog.components.length; start += DEFINITION_BATCH) {
    const batch = catalog.components.slice(start, start + DEFINITION_BATCH);
    const loaded = await Promise.allSettled(
      batch.map(async (entry) => {
        const definition = await library.getDefinition(entry.id);
        return convertDefinition(definition, support.get(entry.id));
      }),
    );
    loaded.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') {
        definitions.push(outcome.value);
      } else {
        failed += 1;
        context.logger.warn(`Component "${batch[index]?.id ?? '?'}" could not be loaded`, outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason));
      }
    });
  }
  if (failed > 0) {
    context.diagnostics.report({
      severity: 'warning',
      message: context.locale.getLanguage() === 'tr' ? `${failed} bileşen tanımı yüklenemedi.` : `${failed} component definition(s) could not be loaded.`,
    });
  }
  return definitions;
}

/** Set by `deactivate`: what is still being loaded must not reach a library that was shut down. */
let generation = 0;

const adapter: NotredaModule<'@notreda/components'> = {
  manifest: {
    id: '@notreda/components',
    version: LIBRARY_VERSION,
    contractVersion: CONTRACT_VERSION,
    displayName: { tr: 'Bileşen Kütüphanesi', en: 'Component Library' },
    capabilities: ['components.library', 'components.models', 'components.thumbnails'],
  },
  async activate(context) {
    generation += 1;
    const active = generation;
    const library = new ComponentLibrary({ loader: createAssetLoader(context), locale: 'tr', definitionCacheSize: 256 });
    const [catalog, support] = await Promise.all([library.load(), loadSupport(context)]);
    const publish = (expansions: 'loading' | 'loaded' | 'none', packages: readonly ExpansionPackageInfo[] = [], footprints: ReadonlyMap<string, ExpansionFootprint> = new Map()): void => {
      setLibraryCatalog({ library, catalog, support, expansions, packages, footprints });
    };
    publish('loading');
    context.logger.info(`catalog ${catalog.catalogVersion}: ${catalog.componentCount} components`);

    // The definitions are loaded once, on the first request, and then kept.
    let core: Promise<ComponentDefinition[]> | null = null;
    let expansionDefinitions: readonly ComponentDefinition[] = [];
    let expansions: Promise<void> | null = null;
    const listeners = new Set<() => void>();

    const loadExpansionPackages = async (): Promise<void> => {
      const started = performance.now();
      let loaded;
      try {
        loaded = await loadExpansions((assetPath) => fetchAsset(context, assetPath));
      } catch (error) {
        // An installation without expansion packages has no index: that is not a fault.
        if (error instanceof AssetRequestError && error.status === 404) context.logger.info('no expansion packages');
        else context.logger.warn('Expansion packages could not be read', error instanceof Error ? error.message : String(error));
        if (active === generation) publish('none');
        return;
      }
      if (active !== generation) return;
      for (const problem of loaded.problems.slice(0, 10)) context.logger.warn('Expansion package', problem);
      if (loaded.problems.length > 0) {
        const count = loaded.problems.length;
        context.diagnostics.report({
          severity: 'warning',
          message: context.locale.getLanguage() === 'tr' ? `Genişleme paketlerinin ${count} dosyası okunamadı; içindeki bileşenler listelenmiyor.` : `${count} file(s) of the expansion packages could not be read; their components are not listed.`,
        });
      }
      expansionDefinitions = loaded.definitions;
      publish(loaded.definitions.length > 0 ? 'loaded' : 'none', loaded.packages, loaded.footprints);
      context.logger.info(
        `expansions: ${loaded.definitions.length} components and ${loaded.footprints.size} land patterns in ${loaded.packages.length} package(s), ${Math.round(performance.now() - started)} ms`,
      );
      if (loaded.definitions.length > 0) for (const listener of [...listeners]) listener();
    };

    return {
      async listDefinitions() {
        const definitions = await (core ??= loadDefinitions(library, catalog, support, context));
        // Started once the core library is delivered; the host asks again when `onDidChange` fires.
        expansions ??= loadExpansionPackages();
        const own = ownPartsStore.getState().parts.map(definitionFor);
        return expansionDefinitions.length > 0 || own.length > 0 ? [...definitions, ...expansionDefinitions, ...own] : definitions;
      },
      onDidChange(listener) {
        listeners.add(listener);
        const off = ownPartsStore.subscribe(listener);
        return () => {
          off();
          listeners.delete(listener);
        };
      },
      // The parts of the user have no files: their models are made when they are asked for.
      resolveAssetUrl: (relativePath) => ownAssetUrl(relativePath, session.getDocument()?.definitions ?? []) ?? context.assets.resolveUrl(relativePath),
    };
  },
  deactivate() {
    generation += 1;
    setLibraryCatalog(null);
  },
};

export default adapter;
