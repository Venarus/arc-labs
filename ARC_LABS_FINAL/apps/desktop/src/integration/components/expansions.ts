/**
 * Expansion packages of the component library as the application loads them.
 *
 * The definitions of an expansion package are converted to the shared contract when the
 * application is built (scripts/build-expansions.mjs) and stored in chunks below
 * `expansions/` of the asset folder, next to an index that names them. This module reads the
 * index, the chunks and the land patterns the packages bring. It has no dependency on the
 * browser or on Node: the caller says how an asset is read, so the components adapter
 * (renderer) and the cross-module tests (Node) load exactly the same files the same way.
 *
 * What is read here is not trusted yet: the shell validates every definition against the
 * shared contract before it reaches the interface, and the PCB editor validates a land pattern
 * before it registers it.
 */
import { readExpansionFootprints, type ExpansionFootprint } from '@notreda/components';
import type { ComponentDefinition } from '@notreda/shared';

export const EXPANSION_INDEX_ASSET_PATH = 'expansions/index.json';

export interface ExpansionChunkInfo {
  /** Asset path of the chunk. */
  file: string;
  components: number;
}

export interface ExpansionPackageInfo {
  packageId: string;
  /** Folder of the package below `expansions/`. */
  folder: string;
  name: string;
  version: string;
  components: number;
  /** What the package says about its technical data: status -> number of components. */
  technicalStatus: Record<string, number>;
  footprints: { file: string; count: number };
  chunks: ExpansionChunkInfo[];
}

export interface LoadedExpansions {
  packages: ExpansionPackageInfo[];
  /** Definitions of all packages in the order of their catalogs. */
  definitions: ComponentDefinition[];
  /** Land patterns the packages bring, by footprint identifier. */
  footprints: Map<string, ExpansionFootprint>;
  /** What could not be read; the rest is still delivered. */
  problems: string[];
}

export type AssetReader = (assetPath: string) => Promise<unknown>;

const FOLDER = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}$/;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The packages an index names. Entries that do not have the expected form are reported and left out. */
export function readExpansionIndex(raw: unknown, problems: string[] = []): ExpansionPackageInfo[] {
  if (!isRecord(raw) || !Array.isArray(raw.packages)) {
    problems.push('expansions/index.json: the list of packages is missing');
    return [];
  }
  const packages: ExpansionPackageInfo[] = [];
  const seen = new Set<string>();
  for (const entry of raw.packages as unknown[]) {
    if (!isRecord(entry) || typeof entry.packageId !== 'string' || typeof entry.folder !== 'string' || !FOLDER.test(entry.folder) || entry.folder.includes('..')) {
      problems.push('expansions/index.json: a package entry without a usable identifier or folder');
      continue;
    }
    const root = `expansions/${entry.folder}`;
    const chunkPath = new RegExp(`^${root.replace(/[.]/g, '\\.')}/definitions/[0-9]{3}\\.json$`);
    const footprints = isRecord(entry.footprints) ? entry.footprints : {};
    const chunks = Array.isArray(entry.chunks) ? (entry.chunks as unknown[]) : [];
    // A package may only name files of its own folder.
    const usableChunks = chunks.filter((chunk): chunk is { file: string; components: number } => isRecord(chunk) && typeof chunk.file === 'string' && chunkPath.test(chunk.file));
    if (seen.has(entry.packageId) || usableChunks.length !== chunks.length || footprints.file !== `${root}/footprints.json`) {
      problems.push(`expansions/index.json: the entry of "${entry.packageId}" names files outside its folder or appears twice`);
      continue;
    }
    seen.add(entry.packageId);
    packages.push({
      packageId: entry.packageId,
      folder: entry.folder,
      name: typeof entry.name === 'string' ? entry.name : entry.packageId,
      version: typeof entry.version === 'string' ? entry.version : '',
      components: typeof entry.components === 'number' ? entry.components : 0,
      technicalStatus: isRecord(entry.technicalStatus) ? (entry.technicalStatus as Record<string, number>) : {},
      footprints: { file: footprints.file, count: typeof footprints.count === 'number' ? footprints.count : 0 },
      chunks: usableChunks.map((chunk) => ({ file: chunk.file, components: typeof chunk.components === 'number' ? chunk.components : 0 })),
    });
  }
  return packages;
}

/** Runs the tasks a few at a time and keeps the order of their results. */
async function inBatches<T>(tasks: readonly (() => Promise<T>)[], concurrency: number): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = [];
  for (let start = 0; start < tasks.length; start += concurrency) {
    results.push(...(await Promise.allSettled(tasks.slice(start, start + concurrency).map((task) => task()))));
  }
  return results;
}

/**
 * Reads every expansion package the asset folder holds. Rejects only when the index itself
 * cannot be read (an installation without expansion packages); a chunk or a land pattern file
 * that fails is reported in `problems` and the remaining components are delivered.
 */
export async function loadExpansions(readAsset: AssetReader, options: { concurrency?: number } = {}): Promise<LoadedExpansions> {
  const problems: string[] = [];
  const packages = readExpansionIndex(await readAsset(EXPANSION_INDEX_ASSET_PATH), problems);
  const definitions: ComponentDefinition[] = [];
  const footprints = new Map<string, ExpansionFootprint>();
  const known = new Set<string>();

  for (const entry of packages) {
    const [chunks, landPatterns] = await Promise.all([
      inBatches(
        entry.chunks.map((chunk) => () => readAsset(chunk.file)),
        Math.max(1, options.concurrency ?? 4),
      ),
      readAsset(entry.footprints.file).then(readExpansionFootprints, (error: unknown) => {
        problems.push(`${entry.footprints.file}: ${describe(error)}`);
        return new Map<string, ExpansionFootprint>();
      }),
    ]);
    chunks.forEach((outcome, index) => {
      const file = entry.chunks[index]?.file ?? '?';
      if (outcome.status === 'rejected') {
        problems.push(`${file}: ${describe(outcome.reason)}`);
        return;
      }
      const document = outcome.value;
      if (!isRecord(document) || document.packageId !== entry.packageId || !Array.isArray(document.definitions)) {
        problems.push(`${file}: not a definitions file of "${entry.packageId}"`);
        return;
      }
      for (const definition of document.definitions as ComponentDefinition[]) {
        // An identifier belongs to the first package that brings it.
        if (!isRecord(definition) || typeof definition.id !== 'string' || known.has(definition.id)) continue;
        known.add(definition.id);
        definitions.push(definition);
      }
    });
    for (const [footprintId, footprint] of landPatterns) {
      if (!footprints.has(footprintId)) footprints.set(footprintId, footprint);
    }
  }
  return { packages, definitions, footprints, problems };
}
