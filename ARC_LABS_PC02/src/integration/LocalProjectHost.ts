import type { DefinitionLookup } from '../components/resolvedDefinition';
import type { PinLink } from '../connectivity/netBuilder';
import type { Project } from '../shared/contract';
import { EngineError, isEngineError } from '../shared/errors';
import { createId } from '../shared/ids';
import type { IdFactory } from '../shared/ids';
import { ENGINE3D_MODULE_ID } from './commands';
import type { CommandAction, CommandBatch, EngineCommand } from './commands';
import { applyBatch, normalizeConnectivity } from './projectReducer';
import type { ApplyResult, ReducerContext } from './projectReducer';

/**
 * Undo / redo boundary between the engine and the application that owns the project.
 * The engine only asks "can I undo?" and "please undo"; it never keeps a history itself.
 */
export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  /** Label of the batch that would be undone, if any. */
  undoLabel: string | null;
  /** Label of the batch that would be redone, if any. */
  redoLabel: string | null;
}

export interface HistoryPort {
  getHistoryState(): HistoryState;
  undo(): boolean;
  redo(): boolean;
}

export type HostChangeReason = 'load' | 'apply' | 'undo' | 'redo';

export interface HostChange {
  reason: HostChangeReason;
  project: Project;
  previous: Project;
  batch?: CommandBatch;
}

export type HostListener = (change: HostChange) => void;
export type HostRejectionListener = (batch: CommandBatch, error: EngineError) => void;

export interface LocalProjectHostOptions {
  lookup: DefinitionLookup;
  project: Project;
  idFactory?: IdFactory;
  /** Maximum number of undo steps kept in memory. Defaults to 200. */
  maxHistory?: number;
  externalLinks?: readonly PinLink[];
}

interface HistoryEntry {
  project: Project;
  label: string;
}

/**
 * Minimal authoritative project owner for standalone use and tests.
 *
 * This is NOT the core application. It is a small reference host that plays the role the core
 * will play after integration: it owns the project snapshot, applies command batches with
 * the reference reducer and provides snapshot based undo / redo. Snapshots share all unchanged
 * objects, so the history stays cheap.
 */
export class LocalProjectHost implements HistoryPort {
  private current: Project;
  private readonly past: HistoryEntry[] = [];
  private readonly future: HistoryEntry[] = [];
  private readonly listeners = new Set<HostListener>();
  private readonly rejectionListeners = new Set<HostRejectionListener>();
  private readonly context: ReducerContext;
  private readonly idFactory: IdFactory;
  private readonly maxHistory: number;

  constructor(options: LocalProjectHostOptions) {
    this.idFactory = options.idFactory ?? createId;
    this.maxHistory = options.maxHistory ?? 200;
    this.context = { lookup: options.lookup, idFactory: this.idFactory };
    if (options.externalLinks) {
      this.context.externalLinks = options.externalLinks;
    }
    this.current = normalizeConnectivity(options.project, this.context);
  }

  get project(): Project {
    return this.current;
  }

  /** Replaces the project and clears the history. */
  load(project: Project): void {
    const previous = this.current;
    this.current = normalizeConnectivity(project, this.context);
    this.past.length = 0;
    this.future.length = 0;
    this.emit({ reason: 'load', project: this.current, previous });
  }

  /** Validates and applies a batch. Rejected batches leave the project untouched. */
  apply(batch: CommandBatch): ApplyResult {
    const previous = this.current;
    let next: Project;
    try {
      next = applyBatch(previous, batch.commands, this.context);
    } catch (error) {
      if (!isEngineError(error)) {
        throw error;
      }
      for (const listener of this.rejectionListeners) {
        listener(batch, error);
      }
      return { ok: false, error };
    }
    if (next === previous) {
      return { ok: true, project: previous };
    }
    if (batch.undoable) {
      this.past.push({ project: previous, label: batch.label });
      if (this.past.length > this.maxHistory) {
        this.past.shift();
      }
      this.future.length = 0;
    }
    this.current = next;
    this.emit({ reason: 'apply', project: next, previous, batch });
    return { ok: true, project: next };
  }

  /** Convenience wrapper that builds a batch around plain commands. */
  dispatch(commands: EngineCommand[], action: CommandAction = 'updateComponent', label = ''): ApplyResult {
    return this.apply({
      id: this.idFactory('batch'),
      origin: ENGINE3D_MODULE_ID,
      action,
      label,
      commands,
      undoable: true,
      timestamp: Date.now(),
    });
  }

  getHistoryState(): HistoryState {
    return {
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      undoLabel: this.past[this.past.length - 1]?.label ?? null,
      redoLabel: this.future[this.future.length - 1]?.label ?? null,
    };
  }

  undo(): boolean {
    const entry = this.past.pop();
    if (!entry) {
      return false;
    }
    const previous = this.current;
    this.future.push({ project: previous, label: entry.label });
    this.current = entry.project;
    this.emit({ reason: 'undo', project: this.current, previous });
    return true;
  }

  redo(): boolean {
    const entry = this.future.pop();
    if (!entry) {
      return false;
    }
    const previous = this.current;
    this.past.push({ project: previous, label: entry.label });
    this.current = entry.project;
    this.emit({ reason: 'redo', project: this.current, previous });
    return true;
  }

  subscribe(listener: HostListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onRejected(listener: HostRejectionListener): () => void {
    this.rejectionListeners.add(listener);
    return () => {
      this.rejectionListeners.delete(listener);
    };
  }

  private emit(change: HostChange): void {
    for (const listener of this.listeners) {
      listener(change);
    }
  }
}
