/**
 * ComponentLibrary - catalog access with lazy, cached loading of full component definitions.
 *
 * The catalog index (COMPONENT_CATALOG.json) is small and loaded once. A full ComponentDefinition is
 * fetched only when it is asked for and kept in a bounded LRU cache; GLB files are never loaded by
 * this class - it only resolves their portable paths so that the 3D engine loads exactly one model
 * when it needs it.
 */
import { DEFAULT_LOCALE, localize } from '../locales/index.js';
import type {
  Capabilities, CatalogDocument, CatalogEntry, CategoryInfo, ComponentDefinition, ElectricalParameter, Locale,
  PinDefinition, Vector3Like,
} from '../shared/types.js';
import {
  assertSafeRelativePath, ComponentLibraryError, isSupportedSchemaVersion, validateCatalog, validateComponentDefinition,
} from '../validation/index.js';
import { buildSearchIndex, searchIndex, type SearchIndexEntry, type SearchOptions, type SearchResult } from './search.js';

/** Minimal I/O abstraction so the library runs in a browser, in Electron and in Node. */
export interface ResourceLoader {
  /** Read and parse a JSON file given a portable relative path. */
  readJson(relativePath: string): Promise<unknown>;
  /** Optional: turn a relative asset path into something the host can load (URL or absolute path). */
  resolve?(relativePath: string): string;
}

export interface ComponentLibraryOptions {
  loader: ResourceLoader;
  locale?: Locale;
  /** Maximum number of full definitions kept in memory (default 32). */
  definitionCacheSize?: number;
  /** Validate every definition when it is loaded (default true). */
  validateOnLoad?: boolean;
}

export interface ComponentFilter {
  category?: string | string[];
  capabilities?: CapabilityFilter;
  breadboardCompatible?: boolean;
  mountingType?: string | string[];
  packageId?: string;
}

export type CapabilityFilter = Partial<Record<keyof Capabilities, string | string[]>>;

interface PackageRecord {
  packageId: string;
  loader: ResourceLoader;
  document: CatalogDocument;
}

const DEFAULT_CATALOG_PATH = 'COMPONENT_CATALOG.json';

function asArray<T>(value: T | T[] | undefined): T[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  return Array.isArray(value) ? value : [value];
}

export class ComponentLibrary {
  private readonly loader: ResourceLoader;
  private readonly cacheSize: number;
  private readonly validateOnLoad: boolean;
  private locale: Locale;
  private readonly packages = new Map<string, PackageRecord>();
  private readonly entries = new Map<string, CatalogEntry>();
  private readonly categories = new Map<string, CategoryInfo>();
  private readonly definitions = new Map<string, ComponentDefinition>();
  private readonly pending = new Map<string, Promise<ComponentDefinition>>();
  private index: SearchIndexEntry[] = [];
  private loaded = false;

  constructor(options: ComponentLibraryOptions) {
    this.loader = options.loader;
    this.locale = options.locale ?? DEFAULT_LOCALE;
    this.cacheSize = Math.max(1, options.definitionCacheSize ?? 32);
    this.validateOnLoad = options.validateOnLoad ?? true;
  }

  /* ------------------------------------------------------------------ loading */

  /** Load the main catalog. Must be called (and awaited) before any query. */
  async load(catalogPath: string = DEFAULT_CATALOG_PATH): Promise<CatalogDocument> {
    const document = await this.readCatalog(this.loader, catalogPath);
    this.packages.clear();
    this.entries.clear();
    this.categories.clear();
    this.definitions.clear();
    this.addPackage(document, this.loader);
    this.loaded = true;
    return document;
  }

  /**
   * Register an additional component package (another catalog with its own assets).
   * Identifiers must be globally unique; a clash raises DUPLICATE_ID and nothing is registered.
   */
  async registerPackage(catalogPath: string, loader: ResourceLoader = this.loader): Promise<CatalogDocument> {
    this.requireLoaded();
    const document = await this.readCatalog(loader, catalogPath);
    if (this.packages.has(document.packageId)) {
      throw new ComponentLibraryError('DUPLICATE_ID', { id: document.packageId }, this.locale);
    }
    for (const entry of document.components) {
      if (this.entries.has(entry.id)) {
        throw new ComponentLibraryError('DUPLICATE_ID', { id: entry.id }, this.locale);
      }
    }
    this.addPackage(document, loader);
    return document;
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  get size(): number {
    return this.entries.size;
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
  }

  getLocale(): Locale {
    return this.locale;
  }

  /* ------------------------------------------------------------------ catalog queries */

  /** Categories in display order, with localised names available through `localize`. */
  listCategories(): CategoryInfo[] {
    this.requireLoaded();
    return [...this.categories.values()].sort((a, b) => a.order - b.order);
  }

  /** All catalog entries, optionally filtered. */
  list(filter: ComponentFilter = {}): CatalogEntry[] {
    this.requireLoaded();
    const categories = asArray(filter.category);
    const mounting = asArray(filter.mountingType);
    return [...this.entries.values()].filter((entry) => {
      if (categories && !categories.includes(entry.category)) {
        return false;
      }
      if (mounting && !mounting.includes(entry.mountingType)) {
        return false;
      }
      if (filter.breadboardCompatible !== undefined && entry.breadboardCompatible !== filter.breadboardCompatible) {
        return false;
      }
      if (filter.packageId && entry.packageId !== filter.packageId) {
        return false;
      }
      if (filter.capabilities && !matchesCapabilities(entry.capabilities, filter.capabilities)) {
        return false;
      }
      return true;
    });
  }

  getEntry(id: string): CatalogEntry | undefined {
    this.requireLoaded();
    return this.entries.get(id);
  }

  requireEntry(id: string): CatalogEntry {
    const entry = this.getEntry(id);
    if (!entry) {
      throw new ComponentLibraryError('COMPONENT_NOT_FOUND', { id }, this.locale);
    }
    return entry;
  }

  has(id: string): boolean {
    return this.loaded && this.entries.has(id);
  }

  filterByCategory(category: string): CatalogEntry[] {
    return this.list({ category });
  }

  filterByCapabilities(capabilities: CapabilityFilter): CatalogEntry[] {
    return this.list({ capabilities });
  }

  /** Turkish-aware full-text search over names, keywords, part numbers and summaries. */
  search(query: string, options: SearchOptions & { filter?: ComponentFilter } = {}): SearchResult[] {
    this.requireLoaded();
    const allowed = options.filter ? new Set(this.list(options.filter).map((entry) => entry.id)) : undefined;
    return searchIndex(this.index, query, options).filter((result) => !allowed || allowed.has(result.entry.id));
  }

  getDisplayName(id: string, locale: Locale = this.locale): string {
    return localize(this.requireEntry(id).names, locale);
  }

  /* ------------------------------------------------------------------ asset paths */

  /** Portable relative path of the GLB model (validated against path traversal). */
  resolveModelPath(id: string): string {
    return assertSafeRelativePath(this.requireEntry(id).assets.model, this.locale);
  }

  /** Portable relative path of the PNG thumbnail, or null when no thumbnail was rendered. */
  resolveThumbnailPath(id: string): string | null {
    const thumbnail = this.requireEntry(id).assets.thumbnail;
    return thumbnail ? assertSafeRelativePath(thumbnail, this.locale) : null;
  }

  resolveMetadataPath(id: string): string {
    return assertSafeRelativePath(this.requireEntry(id).assets.metadata, this.locale);
  }

  /** Host-specific location (URL or absolute path) of an asset, through the owning package's loader. */
  resolveAssetLocation(id: string, kind: 'model' | 'thumbnail' | 'metadata'): string {
    const entry = this.requireEntry(id);
    const relative = entry.assets[kind];
    if (!relative) {
      throw new ComponentLibraryError('MISSING_ASSET', { id, kind }, this.locale);
    }
    const safe = assertSafeRelativePath(relative, this.locale);
    const loader = this.packages.get(entry.packageId ?? '')?.loader ?? this.loader;
    return loader.resolve ? loader.resolve(safe) : safe;
  }

  /* ------------------------------------------------------------------ full definitions (lazy) */

  /** Load (or return the cached) full definition of one component. */
  async getDefinition(id: string): Promise<ComponentDefinition> {
    const entry = this.requireEntry(id);
    const cached = this.definitions.get(id);
    if (cached) {
      this.definitions.delete(id);
      this.definitions.set(id, cached); // refresh LRU position
      return cached;
    }
    const inFlight = this.pending.get(id);
    if (inFlight) {
      return inFlight;
    }
    const loader = this.packages.get(entry.packageId ?? '')?.loader ?? this.loader;
    const path = assertSafeRelativePath(entry.assets.metadata, this.locale);
    const promise = (async () => {
      let raw: unknown;
      try {
        raw = await loader.readJson(path);
      } catch (cause) {
        throw new ComponentLibraryError('LOAD_FAILED', { path, detail: describe(cause) }, this.locale);
      }
      if (this.validateOnLoad) {
        const problems = validateComponentDefinition(raw).filter((issue) => issue.severity === 'error');
        if (problems.length > 0) {
          const first = problems[0];
          throw new ComponentLibraryError(
            'INVALID_DEFINITION', { id, detail: `${first?.path}: ${first?.message}` }, this.locale);
        }
      }
      const definition = raw as ComponentDefinition;
      if (definition.id !== id) {
        throw new ComponentLibraryError('INVALID_DEFINITION', { id, detail: `dosya ${definition.id} kimliğini içeriyor` }, this.locale);
      }
      this.definitions.set(id, definition);
      while (this.definitions.size > this.cacheSize) {
        const oldest = this.definitions.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        this.definitions.delete(oldest);
      }
      return definition;
    })();
    this.pending.set(id, promise);
    try {
      return await promise;
    } finally {
      this.pending.delete(id);
    }
  }

  async getPins(id: string): Promise<PinDefinition[]> {
    return (await this.getDefinition(id)).pins;
  }

  async getElectricalParameters(id: string, kind?: ElectricalParameter['kind']): Promise<ElectricalParameter[]> {
    const parameters = (await this.getDefinition(id)).electrical.parameters;
    return kind ? parameters.filter((parameter) => parameter.kind === kind) : parameters;
  }

  /** Default values of every user-configurable parameter, ready for a new ComponentInstance. */
  async getDefaultParameterValues(id: string): Promise<Record<string, number | string | boolean>> {
    const values: Record<string, number | string | boolean> = {};
    for (const parameter of await this.getElectricalParameters(id, 'configurable')) {
      values[parameter.id] = parameter.default;
    }
    return values;
  }

  /** Overall size in millimetres without loading the full definition. */
  getDimensions(id: string): Vector3Like {
    return { ...this.requireEntry(id).sizeMm };
  }

  async getBoundingBox(id: string): Promise<ComponentDefinition['physical']['boundingBox']> {
    return (await this.getDefinition(id)).physical.boundingBox;
  }

  /** Drop cached definitions (the catalog index stays loaded). */
  clearDefinitionCache(): void {
    this.definitions.clear();
  }

  get cachedDefinitionCount(): number {
    return this.definitions.size;
  }

  /* ------------------------------------------------------------------ internals */

  private requireLoaded(): void {
    if (!this.loaded && this.packages.size === 0) {
      throw new ComponentLibraryError('CATALOG_NOT_LOADED', {}, this.locale);
    }
  }

  private async readCatalog(loader: ResourceLoader, catalogPath: string): Promise<CatalogDocument> {
    const path = assertSafeRelativePath(catalogPath, this.locale);
    let raw: unknown;
    try {
      raw = await loader.readJson(path);
    } catch (cause) {
      throw new ComponentLibraryError('LOAD_FAILED', { path, detail: describe(cause) }, this.locale);
    }
    const version = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
    if (!isSupportedSchemaVersion(version)) {
      throw new ComponentLibraryError('UNSUPPORTED_SCHEMA', { version: String(version) }, this.locale);
    }
    const problems = validateCatalog(raw).filter((issue) => issue.severity === 'error');
    if (problems.length > 0) {
      const first = problems[0];
      throw new ComponentLibraryError('INVALID_CATALOG', { detail: `${first?.path}: ${first?.message}` }, this.locale);
    }
    const document = raw as CatalogDocument;
    if (typeof document.packageId !== 'string' || document.packageId === '') {
      throw new ComponentLibraryError('INVALID_CATALOG', { detail: 'packageId eksik' }, this.locale);
    }
    return document;
  }

  private addPackage(document: CatalogDocument, loader: ResourceLoader): void {
    this.packages.set(document.packageId, { packageId: document.packageId, loader, document });
    for (const category of document.categories ?? []) {
      const existing = this.categories.get(category.id);
      if (existing) {
        existing.count += category.count;
      } else {
        this.categories.set(category.id, { ...category });
      }
    }
    for (const entry of document.components) {
      this.entries.set(entry.id, { ...entry, packageId: document.packageId });
    }
    this.index = buildSearchIndex([...this.entries.values()]);
  }
}

function matchesCapabilities(capabilities: Capabilities, filter: CapabilityFilter): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    const allowed = asArray(expected);
    const actual = capabilities[key as keyof Capabilities];
    if (allowed && !allowed.includes(actual)) {
      return false;
    }
  }
  return true;
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
