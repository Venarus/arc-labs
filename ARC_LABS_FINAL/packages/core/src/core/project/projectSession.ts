/**
 * A project editing session: the current immutable document, the undo/redo
 * history and the saved/dirty state. Framework-agnostic; the renderer wraps
 * it with React hooks and modules receive it through their module context.
 *
 * History stores document snapshots. Documents are immutable and share
 * structure between revisions, so a snapshot costs only the changed branches.
 */
import type { Project } from '@notreda/shared';
import { applyCommand, type CommandContext, type ProjectCommand } from './commands';

export interface SessionState {
  document: Project | null;
  /** Increments whenever the document reference changes. */
  revision: number;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** Label of the step that undo/redo would revert/re-apply (a command type or a batch label). */
  undoLabel: string | null;
  redoLabel: string | null;
}

export interface DispatchOptions {
  /** Overrides the history label (defaults to the command type). */
  label?: string;
  /**
   * Consecutive dispatches with the same key inside the coalescing window are
   * merged into a single undo step (dragging, typing, scrubbing a value).
   */
  coalesceKey?: string;
  /**
   * The change follows from what the document already says (what a sensor measures where it stands), so it
   * is no step of its own: undo and redo pass over it, and what was undone can still be redone.
   */
  derived?: boolean;
}

export interface ProjectSessionOptions {
  historyLimit?: number;
  coalesceWindowMs?: number;
  /** Supplies the command context (library resolver) at dispatch time. */
  context?: () => CommandContext;
  now?: () => number;
}

interface HistoryEntry {
  document: Project;
  label: string;
  coalesceKey: string | undefined;
  at: number;
}

const EMPTY_STATE: SessionState = {
  document: null,
  revision: 0,
  dirty: false,
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
};

export class ProjectSession {
  private document: Project | null = null;
  private savedDocument: Project | null = null;
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private revision = 0;
  private state: SessionState = EMPTY_STATE;
  private historyLimit: number;
  private readonly coalesceWindowMs: number;
  private readonly context: () => CommandContext;
  private readonly now: () => number;
  private readonly listeners = new Set<() => void>();

  constructor(options: ProjectSessionOptions = {}) {
    this.historyLimit = Math.max(1, options.historyLimit ?? 200);
    this.coalesceWindowMs = options.coalesceWindowMs ?? 800;
    this.context = options.context ?? (() => ({}));
    this.now = options.now ?? (() => Date.now());
  }

  /** Stable snapshot: the same object is returned until something changes. */
  getState = (): SessionState => this.state;

  getDocument = (): Project | null => this.document;

  /**
   * The document as it was last saved (or loaded from its file); null for a document that was
   * never saved, or a recovered or imported one.
   */
  getSavedDocument = (): Project | null => this.savedDocument;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Replaces the session content. `dirty: true` marks recovered or imported documents as unsaved. */
  load(document: Project, options: { dirty?: boolean } = {}): void {
    this.document = document;
    this.savedDocument = options.dirty ? null : document;
    this.past = [];
    this.future = [];
    this.publish();
  }

  close(): void {
    this.document = null;
    this.savedDocument = null;
    this.past = [];
    this.future = [];
    this.publish();
  }

  /**
   * Applies a command. Returns false when the command did not change the
   * document. Throws `AppError('COMMAND_INVALID')` for invalid commands; the
   * document and the history are untouched in that case.
   */
  dispatch(command: ProjectCommand, options: DispatchOptions = {}): boolean {
    const current = this.document;
    if (!current) throw new Error('No project is open');
    const next = applyCommand(current, command, this.context());
    if (next === current) return false;
    if (options.derived) {
      this.document = next;
      this.publish();
      return true;
    }

    const at = this.now();
    const label = options.label ?? (command.type === 'batch' ? command.label : command.type);
    const last = this.past[this.past.length - 1];
    const coalesce =
      options.coalesceKey !== undefined &&
      last !== undefined &&
      last.coalesceKey === options.coalesceKey &&
      at - last.at <= this.coalesceWindowMs;
    if (coalesce && last) {
      last.at = at;
    } else {
      this.past.push({ document: current, label, coalesceKey: options.coalesceKey, at });
      if (this.past.length > this.historyLimit) this.past.splice(0, this.past.length - this.historyLimit);
    }
    this.future = [];
    this.document = next;
    this.publish();
    return true;
  }

  undo(): boolean {
    const entry = this.past.pop();
    if (!entry || !this.document) return false;
    this.future.push({ document: this.document, label: entry.label, coalesceKey: undefined, at: entry.at });
    this.document = entry.document;
    this.publish();
    return true;
  }

  redo(): boolean {
    const entry = this.future.pop();
    if (!entry || !this.document) return false;
    this.past.push({ document: this.document, label: entry.label, coalesceKey: undefined, at: entry.at });
    this.document = entry.document;
    this.publish();
    return true;
  }

  /**
   * Takes over a change that somebody else made to the same project. It is no step of this user, so it goes into
   * the steps of undo and redo as well: undoing brings back what this user did and leaves the other's work alone.
   * `now` is what the project itself gets where that is more than the change (own work that comes after it).
   */
  merge(change: (document: Project) => Project, now: (document: Project) => Project = change): boolean {
    if (!this.document) return false;
    const next = now(this.document);
    for (const entry of [...this.past, ...this.future]) entry.document = change(entry.document);
    if (next === this.document) return false;
    this.document = next;
    this.publish();
    return true;
  }

  /** Marks the given document (default: the current one) as the saved state. */
  markSaved(document: Project | null = this.document): void {
    this.savedDocument = document;
    this.publish(false);
  }

  setHistoryLimit(limit: number): void {
    this.historyLimit = Math.max(1, Math.floor(limit));
    if (this.past.length > this.historyLimit) this.past.splice(0, this.past.length - this.historyLimit);
    this.publish(false);
  }

  getHistoryDepth(): { undo: number; redo: number } {
    return { undo: this.past.length, redo: this.future.length };
  }

  private publish(documentChanged = true): void {
    if (documentChanged) this.revision += 1;
    const undoEntry = this.past[this.past.length - 1];
    const redoEntry = this.future[this.future.length - 1];
    this.state = {
      document: this.document,
      revision: this.revision,
      dirty: this.document !== null && this.document !== this.savedDocument,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      undoLabel: undoEntry?.label ?? null,
      redoLabel: redoEntry?.label ?? null,
    };
    for (const listener of [...this.listeners]) listener();
  }
}
