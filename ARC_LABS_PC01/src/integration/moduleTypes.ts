/**
 * Module registration contract between the core application (host) and the
 * four independently developed modules.
 */
import type { DispatchOptions } from '../core/project/projectSession';
import type { ProjectCommand } from '../core/project/commands';
import type { ExportFormat, ImportFormat } from '../core/project/exchange';
import type { ComponentDefinition, Id, LocalizedText, Project } from '../shared/contract/types';
import type { ModuleId } from '../shared/contract/version';
import type { ModuleApiMap, Unsubscribe } from './moduleApis';

export interface ModuleManifest<Module extends ModuleId = ModuleId> {
  id: Module;
  /** Semantic version of the module. */
  version: string;
  /** Version of the shared contract the module was built against. */
  contractVersion: string;
  displayName?: LocalizedText;
  /** Capability ids (see `capabilities.ts`). */
  capabilities: readonly string[];
}

/** What every module package must export (directly or through an adapter). */
export interface NotredaModule<Module extends ModuleId = ModuleId> {
  manifest: ModuleManifest<Module>;
  /** Called once by the host. Returns the module's public API. */
  activate(context: ModuleContext): ModuleApiMap[Module] | Promise<ModuleApiMap[Module]>;
  /** Releases every resource held by the module. */
  deactivate?(): void | Promise<void>;
}

export type Selection = { kind: 'component' | 'wire' | 'net'; id: Id } | null;

export interface ProjectAccess {
  getDocument(): Project | null;
  subscribe(listener: (document: Project | null) => void): Unsubscribe;
  /** The only way to change the project. Throws on invalid commands. */
  dispatch(command: ProjectCommand, options?: DispatchOptions): boolean;
  undo(): boolean;
  redo(): boolean;
}

export interface SelectionAccess {
  get(): Selection;
  set(selection: Selection): void;
  subscribe(listener: (selection: Selection) => void): Unsubscribe;
}

export interface DefinitionAccess {
  /** Snapshots embedded in the open project first (they match its instances), then the library. */
  resolve(definitionId: Id): ComponentDefinition | undefined;
  list(): readonly ComponentDefinition[];
  subscribe(listener: () => void): Unsubscribe;
}

export interface ModuleQuery {
  isActive(moduleId: ModuleId): boolean;
  hasCapability(capability: string): boolean;
  getApi<Module extends ModuleId>(moduleId: Module): ModuleApiMap[Module] | undefined;
  subscribe(listener: () => void): Unsubscribe;
}

export interface DiagnosticsSink {
  report(entry: { severity: 'info' | 'warning' | 'error'; message: string; details?: string }): void;
}

export interface ModuleLogger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

export interface ExchangeAccess {
  registerExporter(format: Omit<ExportFormat, 'source'>): Unsubscribe;
  registerImporter(format: Omit<ImportFormat, 'source'>): Unsubscribe;
}

/** Host services handed to a module when it is activated. */
export interface ModuleContext {
  readonly moduleId: ModuleId;
  readonly host: { readonly name: string; readonly version: string; readonly contractVersion: string };
  readonly project: ProjectAccess;
  readonly selection: SelectionAccess;
  readonly definitions: DefinitionAccess;
  readonly modules: ModuleQuery;
  readonly diagnostics: DiagnosticsSink;
  readonly logger: ModuleLogger;
  readonly locale: { getLanguage(): string; subscribe(listener: () => void): Unsubscribe };
  readonly assets: {
    /** Maps a relative, portable asset path to a loadable URL. Throws for unsafe paths. */
    resolveUrl(relativePath: string): string;
  };
  readonly exchange: ExchangeAccess;
}

export const MODULE_STATUSES = [
  'not-registered',
  'registered',
  'activating',
  'active',
  'failed',
  'incompatible',
  'deactivated',
] as const;
export type ModuleStatus = (typeof MODULE_STATUSES)[number];

export type ModuleErrorCode =
  | 'MANIFEST_INVALID'
  | 'UNKNOWN_MODULE'
  | 'ALREADY_REGISTERED'
  | 'CONTRACT_INCOMPATIBLE'
  | 'CAPABILITY_NOT_ALLOWED'
  | 'API_INCOMPLETE'
  | 'ACTIVATION_FAILED'
  | 'ACTIVATION_TIMEOUT'
  | 'LOAD_FAILED'
  | 'RUNTIME_FAULT';

/** Immutable public snapshot of a module's state. */
export interface ModuleRecord {
  id: ModuleId;
  status: ModuleStatus;
  version: string | null;
  contractVersion: string | null;
  /** Declared capabilities that passed validation. Empty unless the module is active. */
  capabilities: readonly string[];
  errorCode: ModuleErrorCode | null;
  /** Technical description of the last error. */
  error: string | null;
  /** Number of runtime faults caught by the host since activation. */
  faultCount: number;
  /** Measured duration of `activate()` in milliseconds. */
  activationMs: number | null;
}

export type ModuleEvent =
  | { type: 'registered'; moduleId: ModuleId; version: string }
  | { type: 'rejected'; moduleId: string; code: ModuleErrorCode; message: string }
  | { type: 'activated'; moduleId: ModuleId; activationMs: number; capabilities: readonly string[] }
  | { type: 'failed'; moduleId: ModuleId; code: ModuleErrorCode; message: string }
  | { type: 'deactivated'; moduleId: ModuleId }
  | { type: 'fault'; moduleId: ModuleId; operation: string; message: string };
