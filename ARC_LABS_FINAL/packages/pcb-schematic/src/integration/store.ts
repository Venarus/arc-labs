/**
 * Reference project store with undo / redo, used by the standalone preview and
 * by the module's "standalone" mode. In the integrated application PC 1's core
 * owns the project; it can either apply EditCommands with its own reducer or
 * reuse `applyCommand` exactly as this store does.
 */
import { applyCommand } from '../shared/applyCommand';
import { isEmptyCommand, type EditCommand } from '../shared/commands';
import type { Project } from '../shared/types';

export interface ProjectStore {
  getProject(): Project;
  /** Applies a command; throws ModuleError('INVALID_COMMAND') and changes nothing when it is invalid. */
  dispatch(command: EditCommand): void;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Label of the command that undo / redo would affect (for menus). */
  undoLabel(): string | null;
  redoLabel(): string | null;
  /** Replaces the whole project (load / new); clears the history. */
  load(project: Project): void;
  subscribe(listener: (project: Project, command: EditCommand | null) => void): () => void;
}

interface HistoryEntry {
  label: string;
  undo: EditCommand;
  redo: EditCommand;
}

function labelOf(command: EditCommand): string {
  return command.type === 'batch' ? command.label : command.type;
}

export function createProjectStore(initial: Project, options: { historyLimit?: number } = {}): ProjectStore {
  const limit = options.historyLimit ?? 200;
  let project = initial;
  const undoStack: HistoryEntry[] = [];
  const redoStack: HistoryEntry[] = [];
  const listeners = new Set<(project: Project, command: EditCommand | null) => void>();
  const bump = (next: Project): Project => ({ ...next, revision: (project.revision ?? 0) + 1 });
  const notify = (command: EditCommand | null): void => {
    for (const listener of [...listeners]) {
      listener(project, command);
    }
  };
  return {
    getProject: () => project,
    dispatch(command) {
      if (isEmptyCommand(command)) {
        return;
      }
      const result = applyCommand(project, command);
      project = bump(result.project);
      undoStack.push({ label: labelOf(command), undo: result.inverse, redo: command });
      if (undoStack.length > limit) {
        undoStack.shift();
      }
      redoStack.length = 0;
      notify(command);
    },
    undo() {
      const entry = undoStack.pop();
      if (!entry) {
        return false;
      }
      project = bump(applyCommand(project, entry.undo).project);
      redoStack.push(entry);
      notify(entry.undo);
      return true;
    },
    redo() {
      const entry = redoStack.pop();
      if (!entry) {
        return false;
      }
      project = bump(applyCommand(project, entry.redo).project);
      undoStack.push(entry);
      notify(entry.redo);
      return true;
    },
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    undoLabel: () => undoStack[undoStack.length - 1]?.label ?? null,
    redoLabel: () => redoStack[redoStack.length - 1]?.label ?? null,
    load(next) {
      project = next;
      undoStack.length = 0;
      redoStack.length = 0;
      notify(null);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
