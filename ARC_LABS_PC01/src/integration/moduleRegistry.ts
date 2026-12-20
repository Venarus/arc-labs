/**
 * Module registry: registration, contract/capability checks, lifecycle
 * management and error isolation for the four independently developed
 * modules. The registry never imports a module package itself — modules are
 * handed to `register()` by explicit adapters (see `moduleLoader.ts`).
 */
import { isContractCompatible, parseSemVer } from '../core/semver';
import { MODULE_IDS, type ModuleId } from '../shared/contract/version';
import { CAPABILITY_RULES, isKnownCapability } from './capabilities';
import type { ModuleApiMap } from './moduleApis';
import type { ModuleContext, ModuleErrorCode, ModuleEvent, ModuleRecord, NotredaModule } from './moduleTypes';

export interface ModuleRegistryOptions {
  /** Contract version implemented by the host. */
  contractVersion: string;
  createContext(moduleId: ModuleId): ModuleContext;
  /** Maximum time `activate()` may take (default 15 s). */
  activationTimeoutMs?: number;
  onEvent?(event: ModuleEvent): void;
  now?: () => number;
}

export type RegistrationResult =
  | { ok: true; moduleId: ModuleId }
  | { ok: false; code: ModuleErrorCode; message: string; moduleId?: ModuleId };

export type CallResult<T> = { ok: true; value: T } | { ok: false; error: string };

interface Entry {
  record: ModuleRecord;
  module: NotredaModule | null;
  api: unknown;
}

class ActivationTimeoutError extends Error {}

const emptyRecord = (id: ModuleId): ModuleRecord => ({
  id,
  status: 'not-registered',
  version: null,
  contractVersion: null,
  capabilities: [],
  errorCode: null,
  error: null,
  faultCount: 0,
  activationMs: null,
});

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function isModuleId(value: unknown): value is ModuleId {
  return typeof value === 'string' && (MODULE_IDS as readonly string[]).includes(value);
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ActivationTimeoutError(`activate() did not finish within ${timeoutMs} ms`)), timeoutMs);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** API functions required by the declared capabilities that the API object lacks. */
export function missingApiFunctions(capabilities: readonly string[], api: unknown): string[] {
  const missing = new Set<string>();
  for (const capability of capabilities) {
    if (!isKnownCapability(capability)) continue;
    for (const name of CAPABILITY_RULES[capability].requiredApi) {
      if (typeof api !== 'object' || api === null || typeof (api as Record<string, unknown>)[name] !== 'function') missing.add(name);
    }
  }
  return [...missing];
}

export class ModuleRegistry {
  private readonly entries = new Map<ModuleId, Entry>();
  private readonly listeners = new Set<() => void>();
  private snapshot: readonly ModuleRecord[];
  private readonly now: () => number;

  constructor(private readonly options: ModuleRegistryOptions) {
    this.now = options.now ?? (() => Date.now());
    for (const id of MODULE_IDS) this.entries.set(id, { record: emptyRecord(id), module: null, api: undefined });
    this.snapshot = MODULE_IDS.map((id) => emptyRecord(id));
  }

  /** Stable snapshot of all four modules, in contract order. */
  list = (): readonly ModuleRecord[] => this.snapshot;

  getRecord(moduleId: ModuleId): ModuleRecord {
    return this.entry(moduleId).record;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  isActive = (moduleId: ModuleId): boolean => this.entry(moduleId).record.status === 'active';

  /** True when an active module provides the capability. */
  hasCapability = (capability: string): boolean =>
    this.snapshot.some((record) => record.status === 'active' && record.capabilities.includes(capability));

  /** The API of an active module; undefined in every other state. */
  getApi = <Module extends ModuleId>(moduleId: Module): ModuleApiMap[Module] | undefined => {
    const entry = this.entry(moduleId);
    return entry.record.status === 'active' ? (entry.api as ModuleApiMap[Module]) : undefined;
  };

  /**
   * Validates and registers a module object. Nothing of the module is
   * executed here; `activate()` runs the module's own code.
   */
  register(candidate: unknown): RegistrationResult {
    const inspected = this.inspect(candidate);
    if (!inspected.ok) {
      if (inspected.moduleId) {
        const entry = this.entry(inspected.moduleId);
        if (entry.record.status === 'not-registered' || entry.record.status === 'failed' || entry.record.status === 'incompatible') {
          const manifest = (candidate as NotredaModule).manifest;
          entry.module = null;
          entry.api = undefined;
          entry.record = {
            ...emptyRecord(inspected.moduleId),
            status: inspected.code === 'CONTRACT_INCOMPATIBLE' ? 'incompatible' : 'failed',
            version: typeof manifest.version === 'string' ? manifest.version : null,
            contractVersion: typeof manifest.contractVersion === 'string' ? manifest.contractVersion : null,
            errorCode: inspected.code,
            error: inspected.message,
          };
          this.publish();
        }
      }
      this.emit({ type: 'rejected', moduleId: inspected.moduleId ?? 'unknown', code: inspected.code, message: inspected.message });
      return inspected;
    }

    const module = candidate as NotredaModule;
    const entry = this.entry(module.manifest.id);
    if (entry.record.status === 'registered' || entry.record.status === 'activating' || entry.record.status === 'active') {
      const message = `Module ${module.manifest.id} is already registered`;
      this.emit({ type: 'rejected', moduleId: module.manifest.id, code: 'ALREADY_REGISTERED', message });
      return { ok: false, code: 'ALREADY_REGISTERED', message, moduleId: module.manifest.id };
    }
    entry.module = module;
    entry.api = undefined;
    entry.record = {
      ...emptyRecord(module.manifest.id),
      status: 'registered',
      version: module.manifest.version,
      contractVersion: module.manifest.contractVersion,
    };
    this.publish();
    this.emit({ type: 'registered', moduleId: module.manifest.id, version: module.manifest.version });
    return { ok: true, moduleId: module.manifest.id };
  }

  /** Runs `activate()` with a timeout and verifies the returned API. Never throws. */
  async activate(moduleId: ModuleId): Promise<ModuleRecord> {
    const entry = this.entry(moduleId);
    const module = entry.module;
    const status = entry.record.status;
    if (!module || status === 'active' || status === 'activating' || status === 'incompatible') return entry.record;

    entry.record = { ...entry.record, status: 'activating', errorCode: null, error: null };
    this.publish();
    const started = this.now();
    try {
      const api: unknown = await withTimeout(
        Promise.resolve().then(() => module.activate(this.options.createContext(moduleId))),
        this.options.activationTimeoutMs ?? 15_000,
      );
      if (entry.module !== module) return entry.record;
      if (typeof api !== 'object' || api === null) {
        return this.fail(entry, 'API_INCOMPLETE', 'activate() did not return an API object');
      }
      const missing = missingApiFunctions(module.manifest.capabilities, api);
      if (missing.length > 0) {
        await this.releaseQuietly(module);
        return this.fail(entry, 'API_INCOMPLETE', `The module API lacks required function(s): ${missing.join(', ')}`);
      }
      entry.api = api;
      const activationMs = Math.max(0, this.now() - started);
      entry.record = {
        ...entry.record,
        status: 'active',
        capabilities: [...module.manifest.capabilities],
        errorCode: null,
        error: null,
        faultCount: 0,
        activationMs,
      };
      this.publish();
      this.emit({ type: 'activated', moduleId, activationMs, capabilities: entry.record.capabilities });
      return entry.record;
    } catch (error) {
      if (entry.module !== module) return entry.record;
      const code: ModuleErrorCode = error instanceof ActivationTimeoutError ? 'ACTIVATION_TIMEOUT' : 'ACTIVATION_FAILED';
      return this.fail(entry, code, describeError(error));
    }
  }

  /** Convenience: `register()` followed by `activate()`. */
  async registerAndActivate(candidate: unknown): Promise<RegistrationResult> {
    const result = this.register(candidate);
    if (result.ok) await this.activate(result.moduleId);
    return result;
  }

  /** Calls `deactivate()` (errors are isolated) and withdraws the module's API and capabilities. */
  async deactivate(moduleId: ModuleId): Promise<ModuleRecord> {
    const entry = this.entry(moduleId);
    if (!entry.module || entry.record.status === 'not-registered' || entry.record.status === 'deactivated') return entry.record;
    const wasActive = entry.record.status === 'active';
    entry.api = undefined;
    entry.record = { ...entry.record, status: 'deactivated', capabilities: [] };
    this.publish();
    if (wasActive) await this.releaseQuietly(entry.module, moduleId);
    this.emit({ type: 'deactivated', moduleId });
    return entry.record;
  }

  /** Deactivates and forgets a module so a different build can be registered. */
  async unregister(moduleId: ModuleId): Promise<void> {
    await this.deactivate(moduleId);
    const entry = this.entry(moduleId);
    entry.module = null;
    entry.api = undefined;
    entry.record = emptyRecord(moduleId);
    this.publish();
  }

  /** Records that an adapter could not even be loaded (import failure). */
  markLoadFailed(moduleId: ModuleId, message: string): void {
    const entry = this.entry(moduleId);
    if (entry.record.status === 'active' || entry.record.status === 'activating') return;
    entry.module = null;
    entry.api = undefined;
    entry.record = { ...emptyRecord(moduleId), status: 'failed', errorCode: 'LOAD_FAILED', error: message };
    this.publish();
    this.emit({ type: 'failed', moduleId, code: 'LOAD_FAILED', message });
  }

  /**
   * Error-isolated synchronous call into a module API. A throwing module
   * never propagates into the host; the fault is counted and reported.
   */
  call<Module extends ModuleId, T>(moduleId: Module, operation: string, invoke: (api: ModuleApiMap[Module]) => T): CallResult<T> {
    const api = this.getApi(moduleId);
    if (!api) return { ok: false, error: `Module ${moduleId} is not active` };
    try {
      return { ok: true, value: invoke(api) };
    } catch (error) {
      this.reportFault(moduleId, operation, error);
      return { ok: false, error: describeError(error) };
    }
  }

  /** Error-isolated asynchronous call into a module API. */
  async callAsync<Module extends ModuleId, T>(
    moduleId: Module,
    operation: string,
    invoke: (api: ModuleApiMap[Module]) => T | Promise<T>,
  ): Promise<CallResult<T>> {
    const api = this.getApi(moduleId);
    if (!api) return { ok: false, error: `Module ${moduleId} is not active` };
    try {
      return { ok: true, value: await invoke(api) };
    } catch (error) {
      this.reportFault(moduleId, operation, error);
      return { ok: false, error: describeError(error) };
    }
  }

  /** Counts a runtime fault of a module (also used by React error boundaries around module views). */
  reportFault(moduleId: ModuleId, operation: string, error: unknown): void {
    const entry = this.entry(moduleId);
    const message = describeError(error);
    entry.record = { ...entry.record, faultCount: entry.record.faultCount + 1, errorCode: 'RUNTIME_FAULT', error: `${operation}: ${message}` };
    this.publish();
    this.emit({ type: 'fault', moduleId, operation, message });
  }

  private inspect(candidate: unknown): RegistrationResult {
    if (typeof candidate !== 'object' || candidate === null) {
      return { ok: false, code: 'MANIFEST_INVALID', message: 'A module must be an object with "manifest" and "activate"' };
    }
    const { manifest, activate } = candidate as Partial<NotredaModule>;
    if (typeof manifest !== 'object' || manifest === null) {
      return { ok: false, code: 'MANIFEST_INVALID', message: 'The module has no manifest' };
    }
    if (!isModuleId(manifest.id)) {
      return { ok: false, code: 'UNKNOWN_MODULE', message: `Unknown module id ${JSON.stringify(manifest.id)}` };
    }
    const moduleId = manifest.id;
    if (typeof activate !== 'function') {
      return { ok: false, code: 'MANIFEST_INVALID', message: 'The module has no activate() function', moduleId };
    }
    if (!parseSemVer(manifest.version)) {
      return { ok: false, code: 'MANIFEST_INVALID', message: 'manifest.version must be a semantic version', moduleId };
    }
    if (!parseSemVer(manifest.contractVersion)) {
      return { ok: false, code: 'MANIFEST_INVALID', message: 'manifest.contractVersion must be a semantic version', moduleId };
    }
    if (!isContractCompatible(manifest.contractVersion, this.options.contractVersion)) {
      return {
        ok: false,
        code: 'CONTRACT_INCOMPATIBLE',
        message: `The module targets contract ${manifest.contractVersion}; the host implements ${this.options.contractVersion}`,
        moduleId,
      };
    }
    if (!Array.isArray(manifest.capabilities) || !manifest.capabilities.every((entry) => typeof entry === 'string')) {
      return { ok: false, code: 'MANIFEST_INVALID', message: 'manifest.capabilities must be an array of strings', moduleId };
    }
    for (const capability of manifest.capabilities) {
      if (isKnownCapability(capability) && CAPABILITY_RULES[capability].module !== moduleId) {
        return {
          ok: false,
          code: 'CAPABILITY_NOT_ALLOWED',
          message: `Capability "${capability}" belongs to ${CAPABILITY_RULES[capability].module}`,
          moduleId,
        };
      }
    }
    return { ok: true, moduleId };
  }

  private async releaseQuietly(module: NotredaModule, faultOwner?: ModuleId): Promise<void> {
    try {
      await module.deactivate?.();
    } catch (error) {
      if (faultOwner) this.emit({ type: 'fault', moduleId: faultOwner, operation: 'deactivate', message: describeError(error) });
    }
  }

  private fail(entry: Entry, code: ModuleErrorCode, message: string): ModuleRecord {
    entry.api = undefined;
    entry.record = { ...entry.record, status: 'failed', capabilities: [], errorCode: code, error: message };
    this.publish();
    this.emit({ type: 'failed', moduleId: entry.record.id, code, message });
    return entry.record;
  }

  private entry(moduleId: ModuleId): Entry {
    const entry = this.entries.get(moduleId);
    if (!entry) throw new Error(`Unknown module id ${String(moduleId)}`);
    return entry;
  }

  private emit(event: ModuleEvent): void {
    try {
      this.options.onEvent?.(event);
    } catch {
      /* Observers must never break the registry. */
    }
  }

  private publish(): void {
    this.snapshot = MODULE_IDS.map((id) => this.entry(id).record);
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* A failing subscriber (possibly module code) must not affect the others. */
      }
    }
  }
}
