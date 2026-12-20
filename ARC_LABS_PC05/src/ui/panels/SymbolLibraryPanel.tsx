import { useMemo, useState, type ReactNode } from 'react';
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
  const categories = useMemo(() => props.library.categories(), [props.library]);
  const symbols = useMemo(() => {
    const found = props.library.search(query, locale);
    const filtered = category === 'all' ? found : found.filter((symbol) => symbol.category === category);
    return query.trim() === '' ? filtered.slice().sort((a, b) => a.name[locale].localeCompare(b.name[locale], locale)) : filtered;
  }, [props.library, query, category, locale]);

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
        {symbols.map((symbol) => (
          <li key={symbol.id}>
            <button
              type="button"
              role="option"
              aria-selected={props.activeDefinitionId === symbol.componentDefinitionId}
              className={`nl-list__item${props.activeDefinitionId === symbol.componentDefinitionId ? ' nl-list__item--active' : ''}`}
              title={t(`ui.verification.${symbol.verification.status}`)}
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
      </ul>
      <p className="nl-hint">{t('ui.library.hint', { count: symbols.length })}</p>
      <p className="nl-hint nl-library__legend">
        <span className="nl-dot nl-dot--ok" aria-hidden="true" /> {t('ui.verification.short.datasheet')}
        <span className="nl-dot nl-dot--warn" aria-hidden="true" /> {t('ui.verification.short.unverified')}
        <span className="nl-dot nl-dot--info" aria-hidden="true" /> {t('ui.verification.short.generic')}
      </p>
    </Panel>
  );
}
