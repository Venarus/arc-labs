import path from 'node:path';
import {
  CIRCUIT_LIBRARY_FORMAT_VERSION,
  circuitLibraryIndexSchema,
  inflateCircuitProject,
  type CircuitDefinitionsDocument,
  type CircuitEntry,
  type CircuitLibraryIndex,
} from '@notreda/core/src/core/library/circuitLibrary';
import { asImportedCopy } from '@notreda/core/src/core/project/exchange';
import { loadProjectFromValue, safeJsonParse, type LoadedProject } from '@notreda/core/src/core/project/serialization';
import { validateAgainstSchema } from '@notreda/core/src/core/validation/jsonSchemaValidator';
import type { ComponentDefinition, Project } from '@notreda/shared';
import { AppError } from '@notreda/core/src/shared/result';
import { readTextFileLimited } from './projectFileService';
import { resolveExistingInside } from './safePath';

const EMPTY: CircuitLibraryIndex = { version: CIRCUIT_LIBRARY_FORMAT_VERSION, generator: { name: '', version: '' }, categories: [], circuits: [] };
/** The index and the shared definitions are a few megabytes at most; anything larger is not this library. */
const MAX_INDEX_BYTES = 16 * 1024 * 1024;
const MAX_DEFINITIONS_BYTES = 32 * 1024 * 1024;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The educational circuits shipped with the application (`resources/circuits`), read-only.
 *
 * The index is what the browser of the application lists. A circuit is opened like a sample: as
 * an independent, unsaved copy with a fresh project identifier, validated like every project
 * file. Its project is stored without component definitions; they are added here from the one
 * file that carries them for all circuits.
 */
export class CircuitLibraryStore {
  private indexPromise: Promise<CircuitLibraryIndex> | null = null;
  private definitionsPromise: Promise<Record<string, ComponentDefinition>> | null = null;

  constructor(private readonly directory: string) {}

  /** The list of circuits; empty when the library is missing or not in the expected form. */
  index(): Promise<CircuitLibraryIndex> {
    this.indexPromise ??= (async () => {
      try {
        const { text } = await readTextFileLimited(path.join(this.directory, 'index.json'), MAX_INDEX_BYTES);
        const parsed = safeJsonParse(text);
        return validateAgainstSchema(circuitLibraryIndexSchema, parsed).valid ? (parsed as CircuitLibraryIndex) : EMPTY;
      } catch {
        return EMPTY;
      }
    })();
    return this.indexPromise;
  }

  private definitions(): Promise<Record<string, ComponentDefinition>> {
    this.definitionsPromise ??= (async () => {
      const { text } = await readTextFileLimited(path.join(this.directory, 'definitions.json'), MAX_DEFINITIONS_BYTES);
      const parsed = safeJsonParse(text) as Partial<CircuitDefinitionsDocument> | null;
      if (!isRecord(parsed) || parsed.version !== CIRCUIT_LIBRARY_FORMAT_VERSION || !isRecord(parsed.definitions)) {
        throw new AppError('CIRCUIT_LIBRARY_INVALID', 'The definitions of the circuit library are not in the expected form');
      }
      return parsed.definitions as Record<string, ComponentDefinition>;
    })();
    // A failed read is tried again the next time a circuit is opened.
    this.definitionsPromise.catch(() => {
      this.definitionsPromise = null;
    });
    return this.definitionsPromise;
  }

  private async entry(id: string): Promise<CircuitEntry> {
    const entry = (await this.index()).circuits.find((candidate) => candidate.id === id);
    if (!entry) throw new AppError('CIRCUIT_NOT_FOUND', `Unknown circuit "${id}"`);
    return entry;
  }

  /** Opens a circuit as an independent, unsaved copy with a fresh project id. */
  async open(id: string): Promise<LoadedProject> {
    const entry = await this.entry(id);
    const filePath = await resolveExistingInside(this.directory, entry.file);
    if (!filePath) throw new AppError('CIRCUIT_NOT_FOUND', `The project of circuit "${id}" is missing`);
    const { text } = await readTextFileLimited(filePath);
    const lean = safeJsonParse(text);
    if (!isRecord(lean) || !Array.isArray(lean.components)) throw new AppError('CIRCUIT_LIBRARY_INVALID', `The project of circuit "${id}" is not a project`);
    let complete: Project;
    try {
      complete = inflateCircuitProject(lean as unknown as Project, await this.definitions());
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('CIRCUIT_LIBRARY_INVALID', error instanceof Error ? error.message : String(error));
    }
    // The same validation as for a file the user opens: schema, integrity, migration.
    return asImportedCopy(loadProjectFromValue(complete));
  }

  /** For tests and diagnostics: where the library is read from. */
  get location(): string {
    return this.directory;
  }
}
