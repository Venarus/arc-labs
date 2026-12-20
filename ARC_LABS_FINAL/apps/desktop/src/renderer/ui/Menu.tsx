import { Check } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ICON_SMALL } from './icons';

export type MenuEntry =
  | { kind: 'item'; id: string; label: string; shortcut?: string; disabled?: boolean; checked?: boolean; onSelect: () => void }
  | { kind: 'separator' }
  | { kind: 'heading'; label: string };

export interface MenuDefinition {
  id: string;
  label: string;
  entries: MenuEntry[];
}

const isItem = (entry: MenuEntry | undefined): entry is Extract<MenuEntry, { kind: 'item' }> => entry?.kind === 'item';

/** Compact application menu bar with full keyboard navigation. */
export function MenuBar({ menus }: { menus: MenuDefinition[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const open = menus.find((menu) => menu.id === openId) ?? null;

  useEffect(() => {
    if (!openId) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpenId(null);
    };
    const onBlur = (): void => setOpenId(null);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [openId]);

  const openMenu = (id: string, focusFirst = false): void => {
    setOpenId(id);
    const entries = menus.find((menu) => menu.id === id)?.entries ?? [];
    setActiveIndex(focusFirst ? entries.findIndex((entry) => isItem(entry) && !entry.disabled) : -1);
  };

  const step = (direction: 1 | -1): void => {
    if (!open) return;
    const count = open.entries.length;
    let index = activeIndex;
    for (let attempt = 0; attempt < count; attempt += 1) {
      index = (index + direction + count) % count;
      const entry = open.entries[index];
      if (isItem(entry) && !entry.disabled) {
        setActiveIndex(index);
        return;
      }
    }
  };

  const select = (entry: MenuEntry | undefined): void => {
    if (!isItem(entry) || entry.disabled) return;
    setOpenId(null);
    entry.onSelect();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const position = menus.findIndex((menu) => menu.id === openId);
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpenId(null);
      root.current?.querySelector<HTMLElement>(`[data-menu="${open.id}"]`)?.focus();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (open) step(1);
      else if (event.target instanceof HTMLElement && event.target.dataset.menu) openMenu(event.target.dataset.menu, true);
    } else if (event.key === 'ArrowUp' && open) {
      event.preventDefault();
      step(-1);
    } else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && open) {
      event.preventDefault();
      const next = menus[(position + (event.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length];
      if (next) openMenu(next.id, true);
    } else if ((event.key === 'Enter' || event.key === ' ') && open && activeIndex >= 0) {
      event.preventDefault();
      select(open.entries[activeIndex]);
    }
  };

  return (
    <div className="nl-menubar" role="menubar" ref={root} onKeyDown={onKeyDown}>
      {menus.map((menu) => (
        <div key={menu.id} className="nl-menubar__item">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openId === menu.id}
            data-menu={menu.id}
            data-testid={`menu-${menu.id}`}
            className={`nl-menubar__button${openId === menu.id ? ' is-open' : ''}`}
            onClick={() => (openId === menu.id ? setOpenId(null) : openMenu(menu.id))}
            onPointerEnter={() => {
              if (openId && openId !== menu.id) openMenu(menu.id);
            }}
          >
            {menu.label}
          </button>
          {openId === menu.id && (
            <div className="nl-menu" role="menu" aria-label={menu.label}>
              {menu.entries.map((entry, index) => {
                if (entry.kind === 'separator') return <div key={`separator-${index}`} className="nl-menu__separator" role="separator" />;
                if (entry.kind === 'heading') {
                  return (
                    <div key={`heading-${index}`} className="nl-menu__heading">
                      {entry.label}
                    </div>
                  );
                }
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    aria-checked={entry.checked}
                    aria-disabled={entry.disabled}
                    data-testid={`menuitem-${entry.id}`}
                    className={`nl-menu__entry${index === activeIndex ? ' is-active' : ''}${entry.disabled ? ' is-disabled' : ''}`}
                    onPointerEnter={() => setActiveIndex(entry.disabled ? -1 : index)}
                    onClick={() => select(entry)}
                  >
                    <span className="nl-menu__check">{entry.checked && <Check {...ICON_SMALL} />}</span>
                    <span className="nl-menu__label">{entry.label}</span>
                    {entry.shortcut && <span className="nl-menu__shortcut">{entry.shortcut}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
