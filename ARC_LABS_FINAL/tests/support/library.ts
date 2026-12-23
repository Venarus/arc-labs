/**
 * The component library as the application sees it, loaded in Node from the unified asset
 * folder (`assets/`) with the library's own `ComponentLibrary` and converted with the same
 * options the components adapter uses.
 *
 * `loadLibrary` gives the core library alone, which is what the application has in the first
 * moment after it started and what the circuits of the reference tests are built from.
 * `loadFullLibrary` adds the expansion packages, read from the same prebuilt files and with the
 * same loader as in the application.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ComponentLibrary, type CatalogDocument, type ComponentSupport, type ExpansionFootprint, type ResourceLoader } from '@notreda/components';
import type { DefinitionResolver } from '@notreda/core/src/core/project/definitions';
import type { ComponentDefinition } from '@notreda/shared';
import {
  convertDefinition,
  supportById,
  SUPPORT_MATRIX_ASSET_PATH,
  toAssetPath,
  type SupportMatrixDocument,
} from '../../apps/desktop/src/integration/components/conversion';
import { loadExpansions, type ExpansionPackageInfo } from '../../apps/desktop/src/integration/components/expansions';

export const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const assetRoot = path.join(workspaceRoot, 'assets');

export interface TestLibrary {
  catalog: CatalogDocument;
  definitions: ReadonlyMap<string, ComponentDefinition>;
  support: ReadonlyMap<string, ComponentSupport>;
  /** Expansion packages that are part of this library (none for the core library alone). */
  packages: readonly ExpansionPackageInfo[];
  /** Land patterns the expansion packages bring, by footprint identifier. */
  footprints: ReadonlyMap<string, ExpansionFootprint>;
  resolver: DefinitionResolver;
  /** Returns the definition or fails the test with a clear message. */
  get(definitionId: string): ComponentDefinition;
}

/** Reads a JSON file of the asset folder by its asset path. */
export const readAsset = async (assetPath: string): Promise<unknown> => JSON.parse(await readFile(path.join(assetRoot, assetPath), 'utf8')) as unknown;

const assetLoader: ResourceLoader = {
  resolve: (libraryPath) => path.join(assetRoot, toAssetPath(libraryPath)),
  readJson: (libraryPath) => readAsset(toAssetPath(libraryPath)),
};

function createLibrary(
  catalog: CatalogDocument,
  definitions: ReadonlyMap<string, ComponentDefinition>,
  support: ReadonlyMap<string, ComponentSupport>,
  packages: readonly ExpansionPackageInfo[],
  footprints: ReadonlyMap<string, ExpansionFootprint>,
): TestLibrary {
  const get = (definitionId: string): ComponentDefinition => {
    const definition = definitions.get(definitionId);
    if (!definition) throw new Error(`The library has no component "${definitionId}"`);
    return definition;
  };
  return { catalog, definitions, support, packages, footprints, resolver: (definitionId) => definitions.get(definitionId), get };
}

/** Identifier of the part `withUnmodelledPart` adds. */
export const UNMODELLED_PART = 'test-part-without-model';

/**
 * The library with one more part: a copy of the DHT11 without a simulation model. Every part the
 * application ships is simulated or is a conductor, but a project file or a package somebody writes
 * can bring one that is neither - and then the application has to say so instead of guessing.
 */
export function withUnmodelledPart(library: TestLibrary): TestLibrary {
  const like = library.get('sensor-dht11');
  const extensions = Object.fromEntries(Object.entries(like.extensions ?? {}).filter(([key]) => key !== '@notreda/simulation'));
  const definition: ComponentDefinition = { ...like, id: UNMODELLED_PART, name: { tr: 'Modeli olmayan parça', en: 'Part without a model' }, extensions };
  const support = new Map(library.support);
  const known = support.get(like.id);
  if (known) support.set(definition.id, { ...known, simulation: 'none' });
  return createLibrary(library.catalog, new Map(library.definitions).set(definition.id, definition), support, library.packages, library.footprints);
}

let cached: Promise<TestLibrary> | null = null;
let cachedFull: Promise<TestLibrary> | null = null;

/** The core library: the hundred components of @notreda/components. */
export function loadLibrary(): Promise<TestLibrary> {
  cached ??= (async () => {
    const library = new ComponentLibrary({ loader: assetLoader, locale: 'tr', definitionCacheSize: 256 });
    const catalog = await library.load();
    const support = supportById((await readAsset(SUPPORT_MATRIX_ASSET_PATH)) as SupportMatrixDocument);
    const definitions = new Map<string, ComponentDefinition>();
    for (const entry of catalog.components) {
      definitions.set(entry.id, convertDefinition(await library.getDefinition(entry.id), support.get(entry.id)));
    }
    return createLibrary(catalog, definitions, support, [], new Map());
  })();
  return cached;
}

/** The core library together with every expansion package of the asset folder. */
export function loadFullLibrary(): Promise<TestLibrary> {
  cachedFull ??= (async () => {
    const core = await loadLibrary();
    const expansions = await loadExpansions(readAsset);
    if (expansions.problems.length > 0) throw new Error(`Expansion packages: ${expansions.problems.join('; ')}`);
    const definitions = new Map(core.definitions);
    for (const definition of expansions.definitions) {
      if (definitions.has(definition.id)) throw new Error(`"${definition.id}" is in the core library and in an expansion package`);
      definitions.set(definition.id, definition);
    }
    return createLibrary(core.catalog, definitions, core.support, expansions.packages, expansions.footprints);
  })();
  return cachedFull;
}
