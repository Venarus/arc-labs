import { useRef, useSyncExternalStore } from 'react';
import type { SessionState } from '@notreda/core/src/core/project/projectSession';
import type { ModuleRecord } from '@notreda/core/src/integration/moduleTypes';
import { LOCALE_TAGS, type Language } from '@notreda/core/src/locales/index';
import { i18n, registry, session } from './services';
import { appInfoStore, settingsStore } from './stores';

interface Subscribable<State> {
  getState(): State;
  subscribe(listener: () => void): () => void;
}

/**
 * Subscribes to a slice of a store. The component re-renders only when the
 * selected value changes according to `isEqual`.
 */
export function useStore<State, Selected>(
  store: Subscribable<State>,
  selector: (state: State) => Selected,
  isEqual: (a: Selected, b: Selected) => boolean = Object.is,
): Selected {
  const cache = useRef<{ state: State; selector: (state: State) => Selected; value: Selected } | null>(null);
  const getSnapshot = (): Selected => {
    const state = store.getState();
    const cached = cache.current;
    if (cached && cached.state === state && cached.selector === selector) return cached.value;
    const selected = selector(state);
    const value = cached && isEqual(cached.value, selected) ? cached.value : selected;
    cache.current = { state, selector, value };
    return value;
  };
  return useSyncExternalStore(store.subscribe, getSnapshot);
}

/** Subscribes to the project session (document, dirty flag, undo/redo availability). */
export function useSession<Selected>(selector: (state: SessionState) => Selected, isEqual?: (a: Selected, b: Selected) => boolean): Selected {
  return useStore(session, selector, isEqual);
}

/** True while the interface shows its simple form. */
export function useSimpleView(): boolean {
  return useStore(settingsStore, (state) => state.settings.ui.mode === 'simple');
}

/** True in the browser version, which lacks some of what the desktop application can do (see src/web). */
export function useBrowser(): boolean {
  return useStore(appInfoStore, (state) => state.info?.platform === 'web');
}

export function useModules(): readonly ModuleRecord[] {
  return useSyncExternalStore(registry.subscribe, registry.list);
}

export interface Translation {
  t: typeof i18n.t;
  tx: typeof i18n.tx;
  language: Language;
  /** BCP 47 tag for number and date formatting. */
  locale: string;
}

/** Translation functions that re-render the component when the language changes. */
export function useT(): Translation {
  const language = useSyncExternalStore(i18n.subscribe, i18n.getLanguage);
  return { t: i18n.t, tx: i18n.tx, language, locale: LOCALE_TAGS[language] };
}
