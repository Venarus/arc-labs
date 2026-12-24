import { LayoutGrid } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSession, useStore, useT } from '../app/hooks';
import { uiStore } from '../app/stores';
import { ICON } from '../ui/icons';
import { GROUP_TITLES, openTool, TOOL_GROUPS, toolsHere } from './registry';
import { useTexts } from './texts';

const TEXT = {
  button: ['Araçlar', 'Tools'],
  tip: ['Dersler, denemeler ve üretim araçları', 'Lessons, experiments and making'],
} as const;

/** One button for all tools: a sheet of cards in groups, opened below the toolbar. */
export function ToolsButton() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const hasProject = useSession((state) => state.document !== null);
  const current = useStore(uiStore, (state) => state.benchCard);
  const word = (pair: readonly [string, string]): string => (language === 'en' ? pair[1] : pair[0]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="nl-toolsmenu" ref={root}>
      <button type="button" className={`nl-button nl-button--ghost nl-toolbutton${open ? ' is-open' : ''}`} aria-haspopup="dialog" aria-expanded={open} data-tip={say('tip')} data-testid="toolbar-tools" onClick={() => setOpen(!open)}>
        <LayoutGrid {...ICON} />
        <span className="nl-button__label">{say('button')}</span>
      </button>
      {open && (
        <div className="nl-toolsmenu__sheet" role="dialog" aria-label={say('button')} data-testid="tools-sheet">
          {TOOL_GROUPS.map((group) => {
            const tools = toolsHere().filter((tool) => tool.group === group);
            if (tools.length === 0) return null;
            return (
              <section key={group}>
                <h3>{word(GROUP_TITLES[group])}</h3>
                <div>
                  {tools.map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      disabled={!hasProject && !tool.anytime}
                      aria-current={current === tool.id ? 'true' : undefined}
                      data-testid={`tool-entry-${tool.id}`}
                      onClick={() => {
                        setOpen(false);
                        openTool(tool.id);
                      }}
                    >
                      {tool.icon}
                      <span>
                        <strong>{word(tool.title)}</strong>
                        <small>{word(tool.text)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
