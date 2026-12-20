import type { ComponentDefinition } from '../shared/contract';
import { EngineError, hasErrors } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { validateComponentDefinition } from './definitionValidation';
import { resolveDefinition } from './resolvedDefinition';
import type { DefinitionLookup, ResolvedDefinition } from './resolvedDefinition';

export type RegistryListener = (change: { type: 'registered' | 'unregistered'; definitionId: string }) => void;

/**
 * Holds the component definitions known to the engine.
 *
 * Definitions are supplied by the host (in the final product: by @notreda/components).
 * The registry validates them and prepares lookup structures; it does not load any 3D asset.
 */
export class ComponentRegistry {
  private readonly definitions = new Map<string, ResolvedDefinition>();
  private readonly listeners = new Set<RegistryListener>();

  /** Stable function reference usable wherever a {@link DefinitionLookup} is required. */
  readonly lookup: DefinitionLookup = (definitionId) => this.definitions.get(definitionId);

  /**
   * Validates and registers a definition. Re-registering an ID replaces the previous definition.
   * @throws EngineError when the definition is invalid.
   */
  register(definition: ComponentDefinition): ResolvedDefinition {
    const issues = validateComponentDefinition(definition);
    if (hasErrors(issues)) {
      throw EngineError.fromIssues(issues);
    }
    const resolved = resolveDefinition(definition);
    this.definitions.set(definition.id, resolved);
    this.notify({ type: 'registered', definitionId: definition.id });
    return resolved;
  }

  /** Registers every valid definition and reports the problems of the invalid ones. */
  registerAll(definitions: readonly ComponentDefinition[]): {
    registered: string[];
    rejected: Array<{ definitionId: string; issues: ValidationIssue[] }>;
  } {
    const registered: string[] = [];
    const rejected: Array<{ definitionId: string; issues: ValidationIssue[] }> = [];
    for (const definition of definitions) {
      const issues = validateComponentDefinition(definition);
      if (hasErrors(issues)) {
        rejected.push({ definitionId: String((definition as { id?: unknown })?.id ?? '?'), issues });
        continue;
      }
      this.definitions.set(definition.id, resolveDefinition(definition));
      registered.push(definition.id);
      this.notify({ type: 'registered', definitionId: definition.id });
    }
    return { registered, rejected };
  }

  unregister(definitionId: string): boolean {
    const removed = this.definitions.delete(definitionId);
    if (removed) {
      this.notify({ type: 'unregistered', definitionId });
    }
    return removed;
  }

  has(definitionId: string): boolean {
    return this.definitions.has(definitionId);
  }

  get(definitionId: string): ResolvedDefinition | undefined {
    return this.definitions.get(definitionId);
  }

  /** @throws EngineError DEFINITION_NOT_FOUND */
  require(definitionId: string): ResolvedDefinition {
    const resolved = this.definitions.get(definitionId);
    if (!resolved) {
      throw new EngineError('DEFINITION_NOT_FOUND', { definitionId });
    }
    return resolved;
  }

  list(): ComponentDefinition[] {
    return Array.from(this.definitions.values(), (entry) => entry.definition);
  }

  get size(): number {
    return this.definitions.size;
  }

  subscribe(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  clear(): void {
    const ids = Array.from(this.definitions.keys());
    this.definitions.clear();
    for (const definitionId of ids) {
      this.notify({ type: 'unregistered', definitionId });
    }
  }

  private notify(change: { type: 'registered' | 'unregistered'; definitionId: string }): void {
    for (const listener of this.listeners) {
      listener(change);
    }
  }
}
