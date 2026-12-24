import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { FootprintLibrary } from '../../footprints/registry';
import type { EdaTheme } from '../../shared/theme';
import type { LocaleCode } from '../../shared/types';
import type { SymbolLibrary } from '../../symbols/registry';
import { Icon, useTranslator } from '../kit';
import { FootprintPreview, SymbolPreview } from '../previews';

/** Rows shown at once; the search narrows a catalogue of thousands of parts. */
const MAX_LISTED = 250;

/**
 * "Parça Seç": the whole library in one window. Words and a category on the left narrow the list in the
 * middle; the right side shows the symbol and the footprint of the part before it is taken.
 */
export function PartPicker(props: { library: SymbolLibrary; footprints: FootprintLibrary; locale: string; theme: EdaTheme; onPick(definitionId: string): void; onClose(): void }): ReactNode {
  const { library, footprints } = props;
  const t = useTranslator(props.locale);
  const locale: LocaleCode = props.locale === 'en' ? 'en' : 'tr';
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [marked, setMarked] = useState(0);
  const input = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLUListElement | null>(null);
  const revision = useSyncExternalStore(library.subscribe, () => library.revision);
  const found = useMemo(() => library.search(query, locale), [library, revision, query, locale]);
  // A category states how many parts of it match the words.
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const symbol of found) counts.set(symbol.category, (counts.get(symbol.category) ?? 0) + 1);
    return [...counts].sort((a, b) => t(`category.${a[0]}`).localeCompare(t(`category.${b[0]}`), locale));
  }, [found, t, locale]);
  const symbols = category === 'all' ? found : found.filter((symbol) => symbol.category === category);
  const listed = symbols.slice(0, MAX_LISTED);
  const current = listed[Math.min(marked, listed.length - 1)];
  const definition = current ? library.getComponentDefinition(current.componentDefinitionId) : undefined;
  const footprint = useMemo(() => {
    if (!definition) return undefined;
    const fitting = footprints.forDefinition(definition);
    return fitting[0] ?? footprints.pinCompatible(definition)[0];
  }, [definition, footprints]);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => setMarked(0), [query, category]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [marked]);

  const take = (): void => {
    if (current) props.onPick(current.componentDefinitionId);
  };
  return (
    <div className="nl-picker" role="dialog" aria-modal="true" aria-label={t('ui.picker.title')} data-testid="part-picker" onPointerDown={(event) => event.target === event.currentTarget && props.onClose()}>
      <div
        className="nl-picker__window"
        onKeyDown={(event) => {
          if (event.key === 'Escape') props.onClose();
          else if (event.key === 'Enter') take();
          else if (event.key === 'ArrowDown') setMarked(Math.min(listed.length - 1, marked + 1));
          else if (event.key === 'ArrowUp') setMarked(Math.max(0, marked - 1));
          else {
            // Letters belong to the search field, not to the tools of the drawing.
            event.stopPropagation();
            return;
          }
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <header>
          <strong>{t('ui.picker.title')}</strong>
          <input ref={input} type="search" className="nl-input" placeholder={t('ui.picker.search')} aria-label={t('ui.picker.search')} value={query} data-testid="picker-search" onChange={(event) => setQuery(event.target.value)} />
          <button type="button" className="nl-tool" aria-label={t('ui.picker.close')} title={t('ui.picker.close')} data-testid="picker-close" onClick={props.onClose}>
            <Icon name="noConnect" />
          </button>
        </header>
        <ul className="nl-picker__categories" aria-label={t('ui.library.category')}>
          <li>
            <button type="button" aria-pressed={category === 'all'} onClick={() => setCategory('all')}>
              <span>{t('ui.library.allCategories')}</span>
              <small>{found.length}</small>
            </button>
          </li>
          {categories.map(([id, count]) => (
            <li key={id}>
              <button type="button" aria-pressed={category === id} data-testid={`picker-category-${id}`} onClick={() => setCategory(id)}>
                <span>{t(`category.${id}`)}</span>
                <small>{count}</small>
              </button>
            </li>
          ))}
        </ul>
        <ul className="nl-picker__results" role="listbox" aria-label={t('ui.picker.title')} ref={list}>
          {listed.map((symbol, position) => (
            <li key={symbol.id} role="option" aria-selected={symbol === current} data-testid={`picker-item-${symbol.componentDefinitionId}`} onClick={() => setMarked(position)} onDoubleClick={() => props.onPick(symbol.componentDefinitionId)}>
              <b>{symbol.name[locale]}</b>
              <small>{t(`category.${symbol.category}`)}</small>
            </li>
          ))}
          {symbols.length === 0 ? <li className="nl-list__empty">{t('ui.library.empty')}</li> : null}
          {symbols.length > listed.length ? <li className="nl-list__empty">{t('ui.library.more', { count: symbols.length - listed.length })}</li> : null}
        </ul>
        <aside className="nl-picker__preview">
          {current ? (
            <>
              <h4>{t('ui.picker.symbol')}</h4>
              <SymbolPreview library={library} definitionId={current.componentDefinitionId} theme={props.theme} label={current.name[locale]} />
              <h4>{footprint ? `${t('ui.term.footprint')}: ${footprint.name[locale]}` : t('ui.term.footprint')}</h4>
              {footprint ? <FootprintPreview footprint={footprint} theme={props.theme} label={footprint.name[locale]} /> : <p className="nl-hint">{t('ui.picker.noFootprint')}</p>}
              <p className="nl-hint">
                {t('ui.picker.pins', { count: current.units.reduce((sum, unit) => sum + unit.pins.length, 0) })} · {t(`ui.verification.short.${current.verification.status}`)}
              </p>
            </>
          ) : null}
        </aside>
        <footer>
          <span className="nl-hint">{t('ui.picker.hint')}</span>
          <button type="button" className="nl-button nl-button--primary" disabled={!current} data-testid="picker-take" onClick={take}>
            {t('ui.picker.take')}
          </button>
        </footer>
      </div>
    </div>
  );
}
