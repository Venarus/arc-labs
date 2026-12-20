import { useEffect, useRef, useState } from 'react';
import type { Engine3D, EngineEventMap } from '../../engine/Engine3D';
import type { MessageKey } from '../../locales/I18n';
import type { MessageParams } from '../../shared/errors';

/** Subscribes to an engine event for the lifetime of the component. */
export function useEngineEvent<K extends keyof EngineEventMap>(
  engine: Engine3D,
  event: K,
  handler: (payload: EngineEventMap[K]) => void,
): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => engine.on(event, (payload) => latest.current(payload)), [engine, event]);
}

/**
 * Reads a value from the engine and re-reads it whenever one of the given events fires.
 * `read` may return a fresh object each time.
 */
export function useEngineValue<T>(
  engine: Engine3D,
  events: ReadonlyArray<keyof EngineEventMap>,
  read: (engine: Engine3D) => T,
): T {
  const reader = useRef(read);
  reader.current = read;
  const [value, setValue] = useState<T>(() => read(engine));
  const eventKey = events.join('|');
  useEffect(() => {
    const update = (): void => setValue(reader.current(engine));
    const unsubscribers = eventKey.split('|').map((event) => engine.on(event as keyof EngineEventMap, update));
    update();
    return () => {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }
    };
  }, [engine, eventKey]);
  return value;
}

/**
 * Props for a toolbar container that keep the keyboard focus on the 3D viewport: a mouse click
 * on a toolbar button does not take the focus away, so shortcuts such as Escape keep working
 * right after the click. Keyboard navigation (Tab, Enter, Space) is not affected.
 */
export function useViewportFocusKeeper(engine: Engine3D): {
  onMouseDown(event: { target: EventTarget | null; preventDefault(): void }): void;
  onClick(event: { target: EventTarget | null; detail: number }): void;
} {
  const insideButton = (target: EventTarget | null): boolean =>
    typeof Element !== 'undefined' && target instanceof Element && target.closest('button') !== null;
  return {
    onMouseDown: (event) => {
      if (insideButton(event.target)) {
        event.preventDefault();
      }
    },
    onClick: (event) => {
      // `detail` is 0 for clicks that were produced with the keyboard.
      if (event.detail > 0 && insideButton(event.target)) {
        engine.focus();
      }
    },
  };
}

/** Translation function bound to the engine's current language. Re-renders on language change. */
export function useEngineText(engine: Engine3D): (key: MessageKey, params?: MessageParams) => string {
  useEngineValue(engine, ['localeChange'], (current) => current.i18n.locale);
  return (key, params) => engine.i18n.t(key, params);
}
