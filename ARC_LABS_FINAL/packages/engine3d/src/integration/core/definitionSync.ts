import type { ComponentRegistry } from '../../components/ComponentRegistry';
import { EngineError, isEngineError } from '../../shared/errors';
import { toEngineDefinition } from './definitions';
import type { CoreComponentDefinition, CoreModuleContext } from './hostTypes';
import { ENGINE3D_MODULE_ID } from './hostTypes';

/**
 * Keeps the engine's component registry in step with the definitions of the host.
 *
 * The host resolves a definition ID to the snapshot embedded in the open project or, failing
 * that, to the definition of the component library. The engine needs its own form of that
 * definition (see `definitions.ts`). This class converts on demand - for every definition a
 * project uses and for every definition the user starts to place - and converts again when
 * the host hands out a different definition for the same ID.
 */

interface Source {
  /** What the host resolved the ID to when it was last asked. */
  core: CoreComponentDefinition | undefined;
  /** Content of `core`, to tell a changed definition from an equal copy. */
  signature: string | null;
  /** Problem of the last conversion attempt, if it failed. */
  problem: EngineError | null;
}

export interface DefinitionProblem {
  definitionId: string;
  error: EngineError;
}

function toProblem(definitionId: string, error: unknown): EngineError {
  if (isEngineError(error)) {
    return error;
  }
  return new EngineError('DEFINITION_INVALID', {
    definitionId,
    reason: error instanceof Error ? error.message.slice(0, 120) : 'unknown',
  });
}

export class DefinitionSync {
  private readonly sources = new Map<string, Source>();

  constructor(
    private readonly registry: ComponentRegistry,
    private readonly definitions: CoreModuleContext['definitions'],
    private readonly onProblem: (problem: DefinitionProblem) => void,
  ) {}

  /** Problem that keeps a definition from being used, or null. */
  problemOf(definitionId: string): EngineError | null {
    return this.sources.get(definitionId)?.problem ?? null;
  }

  /**
   * Makes sure the engine knows `definitionId` the way the host resolves it now.
   * @returns true when the registry was changed.
   */
  ensure(definitionId: string): boolean {
    let core: CoreComponentDefinition | undefined;
    try {
      core = this.definitions.resolve(definitionId);
    } catch {
      core = undefined;
    }
    const known = this.sources.get(definitionId);
    if (known && known.core === core) {
      return false;
    }
    if (!core) {
      // The host no longer knows the definition. Instances that were drawn with it stay as
      // they are; nothing new can be placed (`beginPlacement` asks the registry).
      this.sources.set(definitionId, { core: undefined, signature: null, problem: null });
      return false;
    }
    let signature: string | null;
    try {
      signature = JSON.stringify(core);
    } catch {
      signature = null;
    }
    if (known && signature !== null && known.signature === signature) {
      // An equal copy (the library was read again). Nothing to rebuild.
      this.sources.set(definitionId, { core, signature, problem: known.problem });
      return false;
    }
    try {
      this.registry.register(toEngineDefinition(core));
      this.sources.set(definitionId, { core, signature, problem: null });
      return true;
    } catch (error) {
      const problem = toProblem(definitionId, error);
      this.onProblem({ definitionId, error: problem });
      // The engine-specific part of the definition is at fault more often than the shared
      // part. Without it the component can still be shown, placed and wired with the
      // documented defaults, which is better than a grey cube without pins. The problem
      // itself was reported above and stays on record.
      const registered = core.extensions?.[ENGINE3D_MODULE_ID] !== undefined && this.registerWithDefaults(core);
      this.sources.set(definitionId, { core, signature, problem });
      return registered;
    }
  }

  private registerWithDefaults(core: CoreComponentDefinition): boolean {
    const extensions = { ...core.extensions };
    delete extensions[ENGINE3D_MODULE_ID];
    try {
      this.registry.register(toEngineDefinition({ ...core, extensions }));
      return true;
    } catch {
      return false;
    }
  }

  /** `ensure` for several IDs. @returns true when the registry was changed. */
  ensureAll(definitionIds: Iterable<string>): boolean {
    let changed = false;
    for (const definitionId of definitionIds) {
      changed = this.ensure(definitionId) || changed;
    }
    return changed;
  }

  /** Asks the host again for every definition that was needed so far. */
  refresh(): boolean {
    return this.ensureAll(Array.from(this.sources.keys()));
  }

  clear(): void {
    this.sources.clear();
  }
}
