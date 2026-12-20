/**
 * Expansion packages: further components next to the core library.
 *
 * An expansion is a folder with the layout `scripts/import_expansion.py` writes:
 *
 *   PACKAGE.json        origin of the package and the record of its import
 *   catalog.json        light catalog (the format of COMPONENT_CATALOG.json, with its own packageId)
 *   metadata/<id>.json  component definitions
 *   models/, thumbnails/
 *   bindings.json       schematic symbol and PCB footprint of every component
 *   footprints.json     land patterns the package brings (generated from its models)
 *
 * The catalog is registered with `ComponentLibrary.registerPackage`; definitions then load like
 * those of the core library. What differs is where the bindings to the other modules come from:
 * the core library has a hand-written table (bindings/componentBindings.ts), an expansion brings
 * a document. `readExpansionBindings` turns that document into the same `ComponentBinding`s.
 */
import type { ComponentBinding, PinNumbering } from '../bindings/types.js';
import { ComponentLibraryError } from '../validation/index.js';

/** Files of an expansion package, relative to its folder. */
export const EXPANSION_FILES = {
  summary: 'PACKAGE.json',
  catalog: 'catalog.json',
  bindings: 'bindings.json',
  footprints: 'footprints.json',
} as const;

/** Folder of the expansion packages inside the library package and inside the application's asset root. */
export const EXPANSIONS_FOLDER = 'expansions';

export interface ExpansionBindingsDocument {
  schemaVersion: string;
  packageId: string;
  /** Pin numbering of every binding of the document that does not state its own. */
  numbering?: PinNumbering;
  bindings: Record<string, ComponentBinding>;
}

/**
 * A land pattern of an expansion package. Its structure is that of a footprint definition of
 * @notreda/pcb-schematic, which validates it when it is registered; this package only carries it.
 */
export interface ExpansionFootprint {
  id: string;
  [key: string]: unknown;
}

export interface ExpansionFootprintsDocument {
  schemaVersion: string;
  packageId: string;
  footprints: ExpansionFootprint[];
}

/** Record of an import (PACKAGE.json); only the fields the application reads are typed. */
export interface ExpansionSummary {
  schemaVersion: string;
  packageId: string;
  importedBy: string;
  importedAt: string;
  source: { package: string; library: string; version: string; created: string; technicalStatus?: Record<string, number> };
  components: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Bindings of an expansion by component ID. Throws when the document is not a bindings document. */
export function readExpansionBindings(raw: unknown): Map<string, ComponentBinding> {
  if (!isRecord(raw) || !isRecord(raw.bindings) || typeof raw.packageId !== 'string') {
    throw new ComponentLibraryError('INVALID_CATALOG', { detail: 'bindings.json: packageId ve bindings alanları gerekli' });
  }
  const numbering = raw.numbering === 'part' ? 'part' : undefined;
  const result = new Map<string, ComponentBinding>();
  for (const [componentId, value] of Object.entries(raw.bindings)) {
    if (!isRecord(value) || (value.role !== 'part' && value.role !== 'prototyping')) {
      throw new ComponentLibraryError('INVALID_CATALOG', { detail: `bindings.json: "${componentId}" için geçersiz bağlama` });
    }
    const binding = value as unknown as ComponentBinding;
    result.set(componentId, binding.numbering === undefined && numbering ? { ...binding, numbering } : binding);
  }
  return result;
}

/** Land patterns of an expansion by footprint ID. Throws when the document is not a footprints document. */
export function readExpansionFootprints(raw: unknown): Map<string, ExpansionFootprint> {
  if (!isRecord(raw) || !Array.isArray(raw.footprints)) {
    throw new ComponentLibraryError('INVALID_CATALOG', { detail: 'footprints.json: footprints listesi gerekli' });
  }
  const result = new Map<string, ExpansionFootprint>();
  for (const value of raw.footprints) {
    if (!isRecord(value) || typeof value.id !== 'string' || value.id === '') {
      throw new ComponentLibraryError('INVALID_CATALOG', { detail: 'footprints.json: kimliği olmayan ayak izi' });
    }
    if (result.has(value.id)) {
      throw new ComponentLibraryError('DUPLICATE_ID', { id: value.id });
    }
    result.set(value.id, value as ExpansionFootprint);
  }
  return result;
}

/** Asset folder of an expansion inside the application's asset root ("expansions/<folder>"). */
export const expansionAssetRoot = (folder: string): string => `${EXPANSIONS_FOLDER}/${folder}`;

/** Asset path of the footprints document of an expansion (the file every generated footprint of the package lives in). */
export const expansionFootprintsAsset = (folder: string): string => `${expansionAssetRoot(folder)}/${EXPANSION_FILES.footprints}`;
