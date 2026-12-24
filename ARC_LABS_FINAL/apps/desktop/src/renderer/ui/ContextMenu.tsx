import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { ContextMenuEntry } from '../app/commands';
import { useStore } from '../app/hooks';

interface OpenMenu {
  x: number;
  y: number;
  label: string;
  entries: readonly ContextMenuEntry[];
  /** Element that gets the focus back when the menu closes. */
  returnFocus: HTMLElement | null;
}

const menuStore = createStore<{ menu: OpenMenu | null }>({ menu: null });

/** Opens a context menu at a point of the window (client coordinates). */
export function openContextMenu(x: number, y: number, label: string, entries: readonly ContextMenuEntry[]): void {
  if (entries.length === 0) return;
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  menuStore.setState({ menu: { x, y, label, entries, returnFocus } });
}

export function closeContextMenu(): void {
  const menu = menuStore.getState().menu;
  menuStore.setState({ menu: null });
  menu?.returnFocus?.focus();
}

/** Opens the menu from the keyboard (context-menu key or Shift+F10) at the element that has the focus. */
export function isContextMenuKey(event: { key: string; shiftKey: boolean }): boolean {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
}

/** The open context menu, kept inside the window, operated with the mouse or the keyboard. */
export function ContextMenuHost() {
  const menu = useStore(menuStore, (state) => state.menu);
  const panel = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => setActive(0), [menu]);
  useLayoutEffect(() => {
    if (!menu || !panel.current) {
      setPosition(null);
      return;
    }
    const { width, height } = panel.current.getBoundingClientRect();
    setPosition({ left: Math.max(4, Math.min(menu.x, window.innerWidth - width - 4)), top: Math.max(4, Math.min(menu.y, window.innerHeight - height - 4)) });
  }, [menu]);
  // The menu takes the focus once it is placed (a hidden element cannot be focused).
  useEffect(() => {
    if (position) panel.current?.focus();
  }, [position]);
  useEffect(() => {
    if (!menu) return undefined;
    const close = (event: Event): void => {
      if (panel.current && event.target instanceof Node && panel.current.contains(event.target)) return;
      closeContextMenu();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('blur', closeContextMenu);
    window.addEventListener('resize', closeContextMenu);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('blur', closeContextMenu);
      window.removeEventListener('resize', closeContextMenu);
    };
  }, [menu]);

  if (!menu) return null;
  const choose = (entry: ContextMenuEntry | undefined): void => {
    if (!entry) return;
    menuStore.setState({ menu: null });
    entry.run();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = menu.entries.length - 1;
    if (event.key === 'ArrowDown') setActive(active >= last ? 0 : active + 1);
    else if (event.key === 'ArrowUp') setActive(active <= 0 ? last : active - 1);
    else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(last);
    else if (event.key === 'Enter' || event.key === ' ') choose(menu.entries[active]);
    else if (event.key === 'Escape' || event.key === 'Tab') closeContextMenu();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={panel}
      className="nl-context-menu"
      role="menu"
      aria-label={menu.label}
      tabIndex={-1}
      data-testid="context-menu"
      style={{ left: position?.left ?? menu.x, top: position?.top ?? menu.y, visibility: position ? 'visible' : 'hidden' }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {menu.entries.map((entry, index) => (
        <button
          key={entry.id}
          type="button"
          role="menuitem"
          tabIndex={-1}
          className={`nl-context-menu__item${index === active ? ' is-active' : ''}`}
          data-testid={`context-menu-${entry.id}`}
          onPointerMove={() => setActive(index)}
          onClick={() => choose(entry)}
        >
          <span>
            {entry.swatch && <i className="nl-context-menu__swatch" style={{ background: entry.swatch }} />}
            {entry.label}
          </span>
          {entry.shortcut && <kbd className="nl-kbd">{entry.shortcut}</kbd>}
        </button>
      ))}
    </div>
  );
}
