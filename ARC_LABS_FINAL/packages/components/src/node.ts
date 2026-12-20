/**
 * Node.js / Electron-main entry point: file-system loader. Kept separate from the main entry so that
 * browser bundles never pull in `node:fs`.
 */
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join as joinPath, resolve as resolvePath, sep } from 'node:path';

import type { ComponentBinding } from './bindings/types.js';
import type { ResourceLoader } from './catalog/library.js';
import { correctExpansionDefinition, type DefinitionCorrection } from './expansions/corrections.js';
import { deriveExpansionSimulation, withFamilyParameters, type FamilyModelLookup } from './expansions/families.js';
import {
  EXPANSION_FILES, EXPANSIONS_FOLDER, readExpansionBindings, readExpansionFootprints,
  type ExpansionFootprint, type ExpansionSummary,
} from './expansions/index.js';
import type { ComponentDefinition } from './shared/types.js';
import { assertSafeRelativePath, ComponentLibraryError } from './validation/index.js';

/** Create a loader that reads below `rootDirectory` and refuses to leave it. */
export function createNodeFsLoader(rootDirectory: string): ResourceLoader {
  const root = resolvePath(rootDirectory);
  const resolve = (relativePath: string): string => {
    const absolute = resolvePath(root, assertSafeRelativePath(relativePath));
    if (absolute !== root && !absolute.startsWith(root + sep)) {
      throw new ComponentLibraryError('INVALID_PATH', { path: relativePath });
    }
    return absolute;
  };
  return {
    resolve,
    async readJson(relativePath: string): Promise<unknown> {
      const text = await readFile(resolve(relativePath), 'utf8');
      return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as unknown;
    },
  };
}

/** An expansion package read from disk: its loader, the record of its import, bindings and land patterns. */
export interface NodeExpansionPackage {
  /** Folder name below `expansions/`. */
  folder: string;
  directory: string;
  /**
   * Reads the files of the package. With family models (see `ExpansionLoadOptions.models`) a
   * definition it returns carries what its family adds: parameters, and the light-emitting
   * material of a part that gives light.
   */
  loader: ResourceLoader;
  summary: ExpansionSummary;
  bindings: Map<string, ComponentBinding>;
  footprints: Map<string, ExpansionFootprint>;
  /** Component ID -> family its simulation binding was derived from ("bjt", "logic-gate" ...). */
  families: Map<string, string>;
  /**
   * Component ID -> where the values of its derived binding come from: "datasheet" for a
   * part-specific rule whose model values were read from the manufacturer's datasheet, "package"
   * for a family binding fed with the package's unverified data (expansions/families.ts).
   */
  partData: Map<string, 'package' | 'datasheet'>;
  /**
   * What had to be corrected in the definitions of the package while they were read
   * (expansions/corrections.ts). Filled as definitions are read through `loader`.
   */
  corrections: DefinitionCorrection[];
}

export interface ExpansionLoadOptions {
  /**
   * The models of the simulation engine. With them every part of a package that has no simulation
   * binding of its own is bound to the model of its family (expansions/families.ts); without them
   * the bindings are exactly those of the package.
   */
  models?: FamilyModelLookup;
}

/** How many definitions are read at a time while the families of a package are derived. */
const FAMILY_BATCH = 64;

const isDefinition = (value: unknown): value is ComponentDefinition =>
  typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string' && Array.isArray((value as { pins?: unknown }).pins);

/**
 * A loader that hands out the definitions of a package corrected (expansions/corrections.ts); every
 * other file is passed through. Each correction is recorded once.
 */
function correctingLoader(loader: ResourceLoader, metadataPaths: ReadonlySet<string>, corrections: DefinitionCorrection[]): ResourceLoader {
  const recorded = new Set<string>();
  return {
    ...loader,
    async readJson(relativePath: string): Promise<unknown> {
      const value = await loader.readJson(relativePath);
      if (!metadataPaths.has(relativePath) || !isDefinition(value)) return value;
      const result = correctExpansionDefinition(value);
      for (const correction of result.corrections) {
        if (recorded.has(correction.componentId)) continue;
        recorded.add(correction.componentId);
        corrections.push(correction);
      }
      return result.definition;
    },
  };
}

/**
 * Derives the family bindings of one package: the bindings gain their `simulation` entry and the
 * returned loader hands out definitions with the parameters the families add.
 */
async function applyFamilies(
  loader: ResourceLoader,
  bindings: Map<string, ComponentBinding>,
  models: FamilyModelLookup,
): Promise<{ loader: ResourceLoader; families: Map<string, string>; partData: Map<string, 'package' | 'datasheet'> }> {
  const catalog = (await loader.readJson(EXPANSION_FILES.catalog)) as { components?: { id: string; assets?: { metadata?: string } }[] };
  const entries = (catalog.components ?? []).filter((entry) => typeof entry.assets?.metadata === 'string');
  const families = new Map<string, string>();
  const partData = new Map<string, 'package' | 'datasheet'>();
  const patched = new Map<string, ComponentDefinition>();
  for (let start = 0; start < entries.length; start += FAMILY_BATCH) {
    await Promise.all(
      entries.slice(start, start + FAMILY_BATCH).map(async (entry) => {
        const binding = bindings.get(entry.id);
        // A binding the package wrote itself is never replaced.
        if (!binding || binding.simulation) return;
        const path = entry.assets?.metadata as string;
        const definition = (await loader.readJson(path)) as ComponentDefinition;
        const derivation = deriveExpansionSimulation(definition, models);
        if (!derivation) return;
        bindings.set(entry.id, { ...binding, simulation: derivation.simulation });
        families.set(entry.id, derivation.family);
        partData.set(entry.id, derivation.partData);
        const extended = withFamilyParameters(definition, derivation);
        if (extended !== definition) patched.set(path, extended);
      }),
    );
  }
  return {
    families,
    partData,
    loader: {
      ...loader,
      async readJson(relativePath: string): Promise<unknown> {
        return patched.get(relativePath) ?? loader.readJson(relativePath);
      },
    },
  };
}

/**
 * The expansion packages below `<packageRoot>/expansions`, in folder order. `packageRoot` is the
 * folder of @notreda/components (or a folder with the same layout).
 */
export async function loadExpansionPackages(packageRoot: string, options: ExpansionLoadOptions = {}): Promise<NodeExpansionPackage[]> {
  const base = joinPath(resolvePath(packageRoot), EXPANSIONS_FOLDER);
  if (!existsSync(base)) return [];
  const packages: NodeExpansionPackage[] = [];
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const directory = joinPath(base, entry.name);
    if (!entry.isDirectory() || !existsSync(joinPath(directory, EXPANSION_FILES.catalog))) continue;
    const files = createNodeFsLoader(directory);
    const [summary, bindings, footprints, catalog] = await Promise.all([
      files.readJson(EXPANSION_FILES.summary),
      files.readJson(EXPANSION_FILES.bindings),
      files.readJson(EXPANSION_FILES.footprints),
      files.readJson(EXPANSION_FILES.catalog),
    ]);
    const metadataPaths = new Set<string>();
    for (const component of (catalog as { components?: { assets?: { metadata?: unknown } }[] }).components ?? []) {
      if (typeof component.assets?.metadata === 'string') metadataPaths.add(component.assets.metadata);
    }
    const corrections: DefinitionCorrection[] = [];
    const loader = correctingLoader(files, metadataPaths, corrections);
    const bindingMap = readExpansionBindings(bindings);
    const derived = options.models
      ? await applyFamilies(loader, bindingMap, options.models)
      : { loader, families: new Map<string, string>(), partData: new Map<string, 'package' | 'datasheet'>() };
    packages.push({
      folder: entry.name,
      directory,
      loader: derived.loader,
      summary: summary as ExpansionSummary,
      bindings: bindingMap,
      footprints: readExpansionFootprints(footprints),
      families: derived.families,
      partData: derived.partData,
      corrections,
    });
  }
  return packages;
}

export * from './index.js';
