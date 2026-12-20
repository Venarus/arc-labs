import { BookOpen, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CircuitEntry, CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import type { TranslationKey } from '@notreda/core/src/locales/index';
import { foldText } from '../../integration/components/librarySearch';
import { useStore, useT } from '../app/hooks';
import { projectController } from '../app/projectController';
import { closeDialog, loadCircuitLibrary } from '../app/services';
import { catalogStore } from '../app/stores';
import { Button } from '../ui/controls';
import { Dialog } from '../ui/Dialog';
import { ICON } from '../ui/icons';

const LEVELS = [1, 2, 3] as const;
const LEVEL_KEYS: Readonly<Record<number, TranslationKey>> = { 1: 'circuits.level1', 2: 'circuits.level2', 3: 'circuits.level3' };

/** What the search compares for one circuit: every text a user may remember it by, folded. */
function haystackOf(circuit: CircuitEntry, categoryName: string): string {
  return foldText([circuit.title, circuit.summary, categoryName, ...circuit.topics, ...circuit.materials.map((material) => `${material.name} ${material.value ?? ''}`)].join(' '));
}

interface Prepared {
  circuit: CircuitEntry;
  title: string;
  haystack: string;
}

/**
 * Circuits that match every word of the query; a word in the title counts more than one in the
 * description, so "555" lists the timer circuits before a circuit that merely uses one.
 */
function search(prepared: readonly Prepared[], query: string): CircuitEntry[] {
  const terms = foldText(query).split(/\s+/).filter((term) => term !== '');
  if (terms.length === 0) return prepared.map((entry) => entry.circuit);
  const scored: { circuit: CircuitEntry; score: number; order: number }[] = [];
  prepared.forEach((entry, order) => {
    let score = 0;
    for (const term of terms) {
      if (!entry.haystack.includes(term)) return;
      score += entry.title.includes(term) ? 3 : 1;
    }
    scored.push({ circuit: entry.circuit, score, order });
  });
  return scored.sort((first, second) => second.score - first.score || first.order - second.order).map((entry) => entry.circuit);
}

function Detail({ circuit, library, onOpen, opening }: { circuit: CircuitEntry; library: CircuitLibraryIndex; onOpen: () => void; opening: boolean }) {
  const { t, tx } = useT();
  const category = library.categories.find((candidate) => candidate.id === circuit.category);
  return (
    <article className="nl-circuits__detail" data-testid={`circuit-detail-${circuit.id}`}>
      <header className="nl-circuits__detail-header">
        <div>
          <h3>{circuit.title}</h3>
          <p className="nl-circuits__meta">
            <span>{category?.name ?? circuit.category}</span>
            <span className="nl-circuits__level" data-level={circuit.level}>
              {t(LEVEL_KEYS[circuit.level] as TranslationKey)}
            </span>
            <span>{t('circuits.components', { count: circuit.componentCount })}</span>
          </p>
        </div>
        <Button variant="primary" onClick={onOpen} disabled={opening} data-testid="circuit-open" data-autofocus>
          {opening ? t('circuits.opening') : t('circuits.open')}
        </Button>
      </header>

      <div className="nl-circuits__detail-body">
        <section>
          <h4>{t('circuits.about')}</h4>
          {circuit.explanation.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </section>

        {circuit.results.length > 0 && (
          <section>
            <h4>{t('circuits.results')}</h4>
            <table className="nl-circuits__results" data-testid="circuit-results">
              <thead>
                <tr>
                  <th>{t('circuits.resultQuantity')}</th>
                  <th>{t('circuits.resultExpected')}</th>
                  <th>{t('circuits.resultSimulated')}</th>
                  <th>{t('circuits.resultFormula')}</th>
                </tr>
              </thead>
              <tbody>
                {circuit.results.map((result, index) => (
                  <tr key={index}>
                    <td>
                      {result.label}
                      {result.when && <small>{result.when}</small>}
                    </td>
                    <td className="nl-circuits__number">{result.expected}</td>
                    <td className="nl-circuits__number" data-tip={result.tolerance}>
                      {result.simulated}
                    </td>
                    <td className="nl-circuits__formula">{result.formula}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="nl-circuits__note">{t('circuits.resultsNote')}</p>
          </section>
        )}

        {circuit.tryIt.length > 0 && (
          <section>
            <h4>{t('circuits.tryIt')}</h4>
            <ul className="nl-circuits__try">
              {circuit.tryIt.map((step, index) => (
                <li key={index}>{step}</li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h4>{t('circuits.materials')}</h4>
          <ul className="nl-circuits__materials">
            {circuit.materials.map((material) => (
              <li key={material.reference}>
                <code>{material.reference}</code>
                <span>{material.name}</span>
                {material.value && <em>{material.value}</em>}
              </li>
            ))}
          </ul>
          <p className="nl-circuits__note">
            {t('circuits.analysis')}: {tx(`circuits.analysisTypes.${circuit.analysis}`)}. {t('circuits.copyNote')}
          </p>
        </section>
      </div>
    </article>
  );
}

/** Browser of the educational circuit library: subjects on the left, the list, the chosen circuit. */
export default function CircuitLibraryDialog() {
  const { t } = useT();
  const library = useStore(catalogStore, (state) => state.circuits);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [level, setLevel] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    void loadCircuitLibrary();
  }, []);

  const prepared = useMemo<Prepared[]>(() => {
    if (!library) return [];
    const names = new Map(library.categories.map((entry) => [entry.id, entry.name]));
    return library.circuits.map((circuit) => ({ circuit, title: foldText(circuit.title), haystack: haystackOf(circuit, names.get(circuit.category) ?? '') }));
  }, [library]);

  // The search and the level narrow the list; the subject list shows how many circuits remain in each.
  const matching = useMemo(() => search(prepared, query).filter((circuit) => level === null || circuit.level === level), [prepared, query, level]);
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const circuit of matching) result.set(circuit.category, (result.get(circuit.category) ?? 0) + 1);
    return result;
  }, [matching]);
  const visible = useMemo(() => (category === null ? matching : matching.filter((circuit) => circuit.category === category)), [matching, category]);
  const selected = visible.find((circuit) => circuit.id === selectedId) ?? visible[0] ?? null;

  const open = async (circuit: CircuitEntry): Promise<void> => {
    setOpening(true);
    // The browser gives way first: a question about unsaved changes is a dialog of its own.
    closeDialog();
    await projectController.openCircuit(circuit.id);
  };

  return (
    <Dialog title={t('circuits.title')} onClose={closeDialog} width={1120} testId="dialog-circuits">
      {!library ? (
        <p className="nl-dialog__text">{t('common.loading')}</p>
      ) : library.circuits.length === 0 ? (
        <p className="nl-dialog__text" data-testid="circuits-empty">
          {t('circuits.empty')}
        </p>
      ) : (
        <div className="nl-circuits">
          <aside className="nl-circuits__side">
            <label className="nl-input nl-circuits__search">
              <Search {...ICON} />
              <input value={query} placeholder={t('circuits.search')} spellCheck={false} data-testid="circuits-search" onChange={(event) => setQuery(event.target.value)} />
            </label>
            <div className="nl-circuits__levels" role="group" aria-label={t('circuits.allLevels')}>
              <button type="button" className={level === null ? 'is-active' : ''} data-testid="circuits-level-all" onClick={() => setLevel(null)}>
                {t('circuits.allLevels')}
              </button>
              {LEVELS.map((value) => (
                <button key={value} type="button" className={level === value ? 'is-active' : ''} data-testid={`circuits-level-${value}`} onClick={() => setLevel(value)}>
                  {t(LEVEL_KEYS[value] as TranslationKey)}
                </button>
              ))}
            </div>
            <ul className="nl-circuits__categories" data-testid="circuits-categories">
              <li>
                <button type="button" className={category === null ? 'is-active' : ''} data-testid="circuits-category-all" onClick={() => setCategory(null)}>
                  <span>{t('circuits.allCategories')}</span>
                  <em>{matching.length}</em>
                </button>
              </li>
              {library.categories.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    className={category === entry.id ? 'is-active' : ''}
                    disabled={!counts.has(entry.id)}
                    data-tip={entry.description}
                    data-testid={`circuits-category-${entry.id}`}
                    onClick={() => setCategory(entry.id)}
                  >
                    <span>{entry.name}</span>
                    <em>{counts.get(entry.id) ?? 0}</em>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="nl-circuits__list" aria-label={t('circuits.title')}>
            <p className="nl-circuits__count" data-testid="circuits-count">
              {t('circuits.count', { count: visible.length })}
            </p>
            {visible.length === 0 ? (
              <p className="nl-circuits__empty" data-testid="circuits-no-results">
                {t('circuits.noResults')}
              </p>
            ) : (
              <ul data-testid="circuits-list">
                {visible.map((circuit) => (
                  <li key={circuit.id}>
                    <button
                      type="button"
                      className={`nl-circuits__row${selected?.id === circuit.id ? ' is-active' : ''}`}
                      data-testid={`circuit-${circuit.id}`}
                      onClick={() => setSelectedId(circuit.id)}
                      onDoubleClick={() => void open(circuit)}
                    >
                      <BookOpen size={15} strokeWidth={1.5} />
                      <span className="nl-circuits__row-main">
                        <strong>{circuit.title}</strong>
                        <small>{circuit.summary}</small>
                      </span>
                      <span className="nl-circuits__level" data-level={circuit.level}>
                        {t(LEVEL_KEYS[circuit.level] as TranslationKey)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {selected ? <Detail circuit={selected} library={library} onOpen={() => void open(selected)} opening={opening} /> : <p className="nl-circuits__detail nl-circuits__empty">{t('circuits.selectHint')}</p>}
        </div>
      )}
    </Dialog>
  );
}
