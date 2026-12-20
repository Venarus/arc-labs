/**
 * Versioned project serialization, safe parsing, migration and loading of
 * untrusted project text. Nothing in a project file is ever executed.
 */
import { SCHEMA_VERSION } from '../../shared/contract/version';
import type { Project } from '../../shared/contract/types';
import { AppError } from '../../shared/result';
import { compareSemVer, parseSemVer } from '../semver';
import { formatSchemaIssue } from '../validation/jsonSchemaValidator';
import {
  formatIntegrityIssue,
  isBlockingIssue,
  validateProjectDocument,
  type ProjectValidationReport,
} from '../validation/projectValidator';
import type { DefinitionResolver } from './definitions';
import { GENERATOR_NAME } from './factory';

/** Upper bound for a project file. Larger files are rejected before parsing. */
export const MAX_PROJECT_FILE_BYTES = 64 * 1024 * 1024;

export interface SerializeOptions {
  appVersion: string;
  now?: Date;
}

/**
 * Serializes a project deterministically: fixed top-level key order, two-space
 * indentation, LF line endings, trailing newline, UTF-8 without BOM. The
 * modification timestamp and generator are stamped here.
 */
export function serializeProject(project: Project, options: SerializeOptions): string {
  const timestamp = (options.now ?? new Date()).toISOString();
  const ordered: Project = {
    schemaVersion: SCHEMA_VERSION,
    id: project.id,
    name: project.name,
    metadata: {
      createdAt: project.metadata?.createdAt ?? timestamp,
      modifiedAt: timestamp,
      ...(project.metadata?.description ? { description: project.metadata.description } : {}),
      generator: { name: GENERATOR_NAME, version: options.appVersion },
    },
    settings: project.settings,
    ...(project.definitions && project.definitions.length > 0 ? { definitions: project.definitions } : {}),
    components: project.components,
    nets: project.nets,
    wires: project.wires,
    schematic: project.schematic,
    pcb: project.pcb,
    ...(project.extensions && Object.keys(project.extensions).length > 0 ? { extensions: project.extensions } : {}),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** Parses JSON text defensively: strips a BOM and rejects `__proto__` keys. */
export function safeJsonParse(text: string): unknown {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  try {
    return JSON.parse(source, (key, value: unknown) => {
      if (key === '__proto__') throw new Error('The key "__proto__" is not allowed');
      return value;
    });
  } catch (error) {
    throw new AppError('PROJECT_PARSE_ERROR', error instanceof Error ? error.message : 'Invalid JSON');
  }
}

/** One step of the migration chain: upgrades a raw document from `from` to `to`. */
export interface ProjectMigration {
  from: string;
  to: string;
  migrate(document: Record<string, unknown>): Record<string, unknown>;
}

/** Migrations shipped with this build. Schema 1.0.0 is the first public format. */
export const BUILT_IN_MIGRATIONS: readonly ProjectMigration[] = [];

export interface MigrationOutcome {
  document: Record<string, unknown>;
  /** The original version when at least one migration ran. */
  migratedFrom?: string;
}

/**
 * Brings a raw document to the current schema version.
 * - newer or foreign MAJOR versions are rejected (never opened lossily),
 * - older versions are upgraded through the registered migration chain.
 */
export function migrateToCurrent(
  document: Record<string, unknown>,
  migrations: readonly ProjectMigration[] = BUILT_IN_MIGRATIONS,
): MigrationOutcome {
  const original = document.schemaVersion;
  const current = parseSemVer(SCHEMA_VERSION);
  let version = parseSemVer(original);
  if (typeof original !== 'string' || !version || !current) {
    throw new AppError('PROJECT_VERSION_MISSING', 'The document has no valid "schemaVersion"');
  }
  if (compareSemVer(version, current) > 0) {
    throw new AppError('PROJECT_VERSION_UNSUPPORTED', `Schema ${original} is newer than the supported schema ${SCHEMA_VERSION}`, [
      `found=${original}`,
      `supported=${SCHEMA_VERSION}`,
    ]);
  }
  let working = document;
  let steps = 0;
  while (version && compareSemVer(version, current) < 0) {
    const from = String(working.schemaVersion);
    const migration = migrations.find((candidate) => candidate.from === from);
    if (!migration || steps > 64) {
      throw new AppError('PROJECT_VERSION_UNSUPPORTED', `No migration path from schema ${from} to ${SCHEMA_VERSION}`, [
        `found=${String(original)}`,
        `supported=${SCHEMA_VERSION}`,
      ]);
    }
    working = { ...migration.migrate(working), schemaVersion: migration.to };
    version = parseSemVer(migration.to);
    steps += 1;
  }
  return steps > 0 ? { document: working, migratedFrom: original } : { document: working };
}

export interface LoadedProject {
  project: Project;
  /** Non-blocking findings (dangling references, unresolved definitions, ...). */
  report: ProjectValidationReport;
  migratedFrom?: string;
}

export interface LoadOptions {
  resolver?: DefinitionResolver;
  migrations?: readonly ProjectMigration[];
}

/** Validates an already parsed value and returns a typed project or throws an `AppError`. */
export function loadProjectFromValue(value: unknown, options: LoadOptions = {}): LoadedProject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AppError('PROJECT_NOT_AN_OBJECT', 'A project document must be a JSON object');
  }
  const { document, migratedFrom } = migrateToCurrent(value as Record<string, unknown>, options.migrations);
  const report = validateProjectDocument(document, options.resolver);
  if (!report.schemaValid) {
    throw new AppError(
      'PROJECT_SCHEMA_INVALID',
      `The document violates the project schema (${report.schemaIssues.length} issue(s))`,
      report.schemaIssues.slice(0, 25).map(formatSchemaIssue),
    );
  }
  if (!report.loadable) {
    throw new AppError(
      'PROJECT_INTEGRITY_ERROR',
      'The document contains ambiguous identifiers and cannot be opened safely',
      report.integrityIssues.filter(isBlockingIssue).slice(0, 25).map(formatIntegrityIssue),
    );
  }
  return { project: document as unknown as Project, report, ...(migratedFrom ? { migratedFrom } : {}) };
}

/** Parses, migrates and validates untrusted project text. */
export function loadProjectFromText(text: string, options: LoadOptions = {}): LoadedProject {
  return loadProjectFromValue(safeJsonParse(text), options);
}
