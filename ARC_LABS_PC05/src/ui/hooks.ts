/**
 * React hooks that bind components to a PcbSchematicModule instance.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PcbSchematicModule } from '../integration/module';
import type { Project, Selection } from '../shared/types';

/** Current project snapshot of the module (re-renders on every change). */
export function useModuleProject(module: PcbSchematicModule): Project {
  const subscribe = useCallback((notify: () => void) => module.on('project', notify), [module]);
  return useSyncExternalStore(subscribe, () => module.getProject());
}

/** Shared selection of the module. */
export function useModuleSelection(module: PcbSchematicModule): Selection {
  const subscribe = useCallback((notify: () => void) => module.on('selection', notify), [module]);
  return useSyncExternalStore(subscribe, () => module.getSelection());
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * Undo / redo availability. In standalone mode it follows the history of the
 * module; in controlled mode it is what the host reported with
 * `module.setHistoryState` (the history is the host's).
 */
export function useModuleHistory(module: PcbSchematicModule): HistoryState {
  const project = useModuleProject(module);
  const [state, setState] = useState<HistoryState>({ canUndo: module.canUndo(), canRedo: module.canRedo() });
  useEffect(() => {
    const read = (): void => {
      const next = { canUndo: module.canUndo(), canRedo: module.canRedo() };
      setState((previous) => (previous.canUndo === next.canUndo && previous.canRedo === next.canRedo ? previous : next));
    };
    read();
    return module.on('historyState', read);
  }, [module, project]);
  return state;
}

/** Status line text that clears itself after a few seconds. */
export function useStatusMessage(timeoutMs = 6000): [string, (text: string) => void] {
  const [text, setText] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback(
    (next: string) => {
      setText(next);
      if (timer.current) {
        clearTimeout(timer.current);
      }
      timer.current = next === '' ? null : setTimeout(() => setText(''), timeoutMs);
    },
    [timeoutMs],
  );
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    },
    [],
  );
  return [text, show];
}

/** Request to bring a location into view (used by the violation lists). */
export interface FocusRequest {
  /** Changes for every request so that repeating the same target still works. */
  token: number;
  x: number;
  y: number;
  sheetId?: string;
}
