import { Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { searchCommands, type CommandMatch } from '../app/commandCatalogue';
import { availableCommands, categoryLabels, runCommand } from '../app/commands';
import { useStore, useT } from '../app/hooks';
import { closeDialog } from '../app/services';
import { settingsStore } from '../app/stores';
import { ICON } from '../ui/icons';

/** Rows moved by PageUp / PageDown. */
const PAGE = 8;

/**
 * The command palette (Ctrl+K): every command that can run now, found by its name, its category
 * or its keywords. The input keeps the focus; the arrow keys move through the list
 * (aria-activedescendant), Enter runs, Escape closes.
 */
export default function CommandPalette() {
  const { t, language } = useT();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const recent = useStore(settingsStore, (state) => state.settings.recentCommands);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  // The commands are read once per opening: the state of the application does not change while the palette is open.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const commands = useMemo(() => availableCommands(), [language]);
  const labels = useMemo(() => categoryLabels(), [language]);
  const matches: CommandMatch[] = useMemo(() => searchCommands(commands, query, { recent, categoryLabels: labels, limit: 60 }), [commands, query, recent, labels]);

  useEffect(() => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
    return () => previousFocus.current?.focus();
  }, []);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (match: CommandMatch | undefined): void => {
    if (!match) return;
    closeDialog();
    runCommand(match.command);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const last = matches.length - 1;
    const move = (index: number): void => {
      event.preventDefault();
      setActive(last < 0 ? 0 : Math.min(last, Math.max(0, index)));
    };
    switch (event.key) {
      case 'ArrowDown':
        move(active >= last ? 0 : active + 1);
        break;
      case 'ArrowUp':
        move(active <= 0 ? last : active - 1);
        break;
      case 'PageDown':
        move(active + PAGE);
        break;
      case 'PageUp':
        move(active - PAGE);
        break;
      case 'Home':
        if (event.ctrlKey) move(0);
        break;
      case 'End':
        if (event.ctrlKey) move(last);
        break;
      case 'Enter':
        event.preventDefault();
        run(matches[active]);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
        break;
      case 'Tab':
        // Nothing else in the palette takes the focus.
        event.preventDefault();
        break;
      default:
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
          event.preventDefault();
          closeDialog();
        }
    }
  };

  const optionId = (index: number): string => `${listId}-option-${index}`;
  let lastGroup = '';

  return (
    <div
      className="nl-palette-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) closeDialog();
      }}
    >
      <div className="nl-palette" role="dialog" aria-modal="true" aria-label={t('commands.palette.title')} data-testid="command-palette">
        <div className="nl-palette__search">
          <Search {...ICON} />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={matches.length > 0 ? optionId(active) : undefined}
            aria-label={t('commands.palette.title')}
            placeholder={t('commands.palette.placeholder')}
            spellCheck={false}
            value={query}
            data-testid="command-palette-input"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
        <ul className="nl-palette__list" role="listbox" id={listId} ref={list} data-testid="command-palette-list" data-count={matches.length}>
          {matches.length === 0 && <li className="nl-palette__empty">{t('commands.palette.empty')}</li>}
          {matches.map((match, index) => {
            const group = match.recent && query.trim() === '' ? t('commands.palette.recent') : labels[match.command.category];
            const heading = group !== lastGroup ? group : null;
            lastGroup = group;
            return (
              <li key={match.command.id} role="presentation">
                {heading && <div className="nl-palette__group" role="presentation">{heading}</div>}
                <div
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  className={`nl-palette__item${index === active ? ' is-active' : ''}`}
                  data-index={index}
                  data-command={match.command.id}
                  onPointerMove={() => {
                    if (index !== active) setActive(index);
                  }}
                  onClick={() => run(match)}
                >
                  <span className="nl-palette__text">
                    <span className="nl-palette__title">{match.command.title}</span>
                    {match.command.description && <span className="nl-palette__description">{match.command.description}</span>}
                  </span>
                  <span className="nl-palette__meta">
                    <span className="nl-palette__category">{labels[match.command.category]}</span>
                    {match.command.shortcut && <kbd className="nl-kbd">{match.command.shortcut}</kbd>}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="nl-palette__footer">
          <span>{t('commands.palette.hint')}</span>
          <span data-testid="command-palette-count">{t('commands.palette.results', { count: matches.length })}</span>
        </div>
      </div>
    </div>
  );
}
