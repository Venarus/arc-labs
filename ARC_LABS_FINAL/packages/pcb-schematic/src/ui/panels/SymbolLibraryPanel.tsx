import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { LocaleCode } from '../../shared/types';
import type { SymbolLibrary } from '../../symbols/registry';
import type { SymbolDefinition } from '../../symbols/types';
import { Panel, useTranslator } from '../kit';

export interface SymbolLibraryPanelProps {
  library: SymbolLibrary;
  locale?: string;
  /** Definition currently armed in the place tool. */
  activeDefinitionId?: string | null;
  onPick(definitionId: string): void;
}

/**
 * Rows the list shows at once. A host may register its whole catalogue - thousands of parts;
 * the search and the category choice narrow the list, the rest is counted below it.
 */
const MAX_LISTED = 200;

function verificationTone(symbol: SymbolDefinition): 'ok' | 'warn' | 'info' {
  if (symbol.verification.status === 'datasheet') {
    return 'ok';
  }
  return symbol.verification.status === 'unverified' ? 'warn' : 'info';
}

/** Searchable list of schematic symbols ("Bileşen Ekle"). */
export function SymbolLibraryPanel(props: SymbolLibraryPanelProps): ReactNode {
  const t = useTranslator(props.locale);
  const locale: LocaleCode = props.locale === 'en' ? 'en' : 'tr';
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  // The library object stays the same while parts are registered with it; its revision tells when to list again.
  const revision = useSyncExternalStore(props.library.subscribe, () => props.library.revision);
  const categories = useMemo(() => props.library.categories(), [props.library, revision]);
  // The library lists the best match first; without a query, everyday parts before their variants.
  const symbols = useMemo(() => {
    const found = props.library.search(query, locale);
    return category === 'all' ? found : found.filter((symbol) => symbol.category === category);
  }, [props.library, revision, query, category, locale]);
  const listed = symbols.length > MAX_LISTED ? symbols.slice(0, MAX_LISTED) : symbols;

  return (
    <Panel title={t('ui.library.title')} testId="symbol-library">
      <div className="nl-library__filters">
        <input
          type="search"
          className="nl-input"
          placeholder={t('ui.library.search')}
          aria-label={t('ui.library.search')}
          value={query}
          data-testid="symbol-search"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
        />
        <select className="nl-input" aria-label={t('ui.library.category')} value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="all">{t('ui.library.allCategories')}</option>
          {categories.map((entry) => (
            <option key={entry} value={entry}>
              {t(`category.${entry}`)}
            </option>
          ))}
        </select>
      </div>
      <ul className="nl-list nl-library__list" role="listbox" aria-label={t('ui.library.title')}>
        {listed.map((symbol) => (
          <li key={symbol.id}>
            <button
              type="button"
              role="option"
              aria-selected={props.activeDefinitionId === symbol.componentDefinitionId}
              className={`nl-list__item${props.activeDefinitionId === symbol.componentDefinitionId ? ' nl-list__item--active' : ''}`}
              title={`${symbol.name[locale]}\n${t(`ui.verification.${symbol.verification.status}`)}`}
              data-testid={`symbol-${symbol.id}`}
              onClick={() => props.onPick(symbol.componentDefinitionId)}
            >
              <span className="nl-list__primary">{symbol.name[locale]}</span>
              <span className="nl-list__secondary">{symbol.referencePrefix}</span>
              <span className={`nl-dot nl-dot--${verificationTone(symbol)}`} role="img" aria-label={t(`ui.verification.short.${symbol.verification.status}`)} />
            </button>
          </li>
        ))}
        {symbols.length === 0 ? <li className="nl-list__empty">{t('ui.library.empty')}</li> : null}
        {symbols.length > listed.length ? (
          <li className="nl-list__empty" data-testid="symbol-more">
            {t('ui.library.more', { count: symbols.length - listed.length })}
          </li>
        ) : null}
      </ul>
      <p className="nl-hint">{t('ui.library.hint', { count: symbols.length })}</p>
      <p className="nl-hint nl-library__legend">
        {(['datasheet', 'unverified', 'generic'] as const).map((status) => (
          <span key={status} className="nl-library__legend-item">
            <span className={`nl-dot nl-dot--${status === 'datasheet' ? 'ok' : status === 'unverified' ? 'warn' : 'info'}`} aria-hidden="true" />
            {t(`ui.verification.short.${status}`)}
          </span>
        ))}
      </p>
    </Panel>
  );
}
