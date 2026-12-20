import { useEffect, useMemo, useRef, useState } from 'react';
import { compareRuns, fingerprint, type RunComparison, type SimulationRunRecord } from '@notreda/core/src/core/simulation/history';
import { formatSI } from '@notreda/core/src/core/units/si';
import { circuitSignature } from '../../integration/simulation/signature';
import { useSession, useStore, useT } from '../app/hooks';
import { clearHistory, exportHistoryCsv, historyStore, toggleRunSelection } from '../app/simulationHistory';
import { EmptyState } from '../ui/controls';

const STATUS_KEYS: Record<SimulationRunRecord['status'], string> = {
  completed: 'diagnostics.statusCompleted',
  failed: 'diagnostics.statusFailed',
  cancelled: 'diagnostics.statusCancelled',
};

/** The first voltages of a run, as the list shows them. */
function summary(run: SimulationRunRecord, locale: string, more: (count: number) => string): string {
  const voltages = run.series.filter((series) => series.kind === 'voltage' && series.last !== null);
  const shown = voltages.slice(0, 3).map((series) => `${series.label} ${formatSI(series.last as number, series.unit, { locale })}`);
  if (voltages.length > 3) shown.push(more(voltages.length - 3));
  return shown.join(' · ');
}

function Comparison({ comparison, before, after }: { comparison: RunComparison; before: number; after: number }) {
  const { t, locale, language } = useT();
  const section = useRef<HTMLElement>(null);
  // The comparison appears below the list: brought into view when two runs are chosen.
  useEffect(() => {
    section.current?.scrollIntoView({ block: 'nearest' });
  }, [before, after]);
  const value = (number: number | null, unit: string): string => (number === null ? '—' : formatSI(number, unit, { locale }));
  const percent = (relative: number | null): string => {
    if (relative === null) return '—';
    const text = `${relative >= 0 ? '+' : ''}${(relative * 100).toFixed(Math.abs(relative) < 0.1 ? 2 : 1)} %`;
    return language === 'en' ? text : text.replace('.', ',');
  };
  return (
    <section ref={section} className="nl-history__compare" data-testid="history-compare" data-same-circuit={String(comparison.sameCircuit)} data-same-analysis={String(comparison.sameAnalysis)}>
      <header>
        <strong>{t('runHistory.compareTitle', { before, after })}</strong>
        <span className="nl-badge" data-status={comparison.sameCircuit ? 'completed' : 'cancelled'}>
          {t(comparison.sameCircuit ? 'runHistory.sameCircuit' : 'runHistory.otherCircuit')}
        </span>
        {!comparison.sameAnalysis && (
          <span className="nl-badge" data-status="cancelled">
            {t('runHistory.otherAnalysis')}
          </span>
        )}
      </header>
      <table>
        <thead>
          <tr>
            <th>{t('runHistory.quantity')}</th>
            <th>#{before}</th>
            <th>#{after}</th>
            <th>{t('runHistory.delta')}</th>
            <th>{t('runHistory.relative')}</th>
          </tr>
        </thead>
        <tbody>
          {comparison.rows.map((row) => (
            <tr key={`${row.kind}|${row.key}`} data-testid="history-compare-row" data-label={row.label} data-changed={String(row.delta !== null && Math.abs(row.delta) > 1e-12)}>
              <td>{row.label}</td>
              <td>{value(row.before, row.unit)}</td>
              <td>{value(row.after, row.unit)}</td>
              <td>{row.delta === null ? '—' : `${row.delta >= 0 ? '+' : ''}${formatSI(row.delta, row.unit, { locale })}`}</td>
              <td>{percent(row.relative)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * The simulation history of the open project (diagnostics panel, "Geçmiş"): every run that
 * ended, kept across restarts; two runs chosen side by side; the whole history as CSV.
 */
export function SimulationHistoryPanel() {
  const { t, tx, locale } = useT();
  const runs = useStore(historyStore, (state) => state.runs);
  const selected = useStore(historyStore, (state) => state.selected);
  const loading = useStore(historyStore, (state) => state.loading);
  const document = useSession((state) => state.document);
  const [confirming, setConfirming] = useState(false);
  const current = useMemo(() => (document ? fingerprint(circuitSignature(document)) : null), [document]);
  const numbers = useMemo(() => new Map(runs.map((run, index) => [run.id, index + 1])), [runs]);
  const chosen = selected
    .map((id) => runs.find((run) => run.id === id))
    .filter((run): run is SimulationRunRecord => run !== undefined)
    .sort((a, b) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0));
  const comparison = chosen.length === 2 ? compareRuns(chosen[0] as SimulationRunRecord, chosen[1] as SimulationRunRecord) : null;

  if (runs.length === 0) {
    return (
      <div data-testid="history-empty">
        <EmptyState text={loading ? t('runHistory.loading') : t('runHistory.empty')} />
      </div>
    );
  }
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' });
  return (
    <div className="nl-history" data-testid="history-panel" data-count={runs.length}>
      <div className="nl-history__toolbar">
        <span>{t('runHistory.count', { count: runs.length })}</span>
        {!comparison && <span className="nl-history__hint">{t('runHistory.compareHint')}</span>}
        <span className="nl-bottom__spacer" />
        <button type="button" className="nl-linkbutton" data-testid="history-export" onClick={() => void exportHistoryCsv()}>
          {t('runHistory.exportCsv')}
        </button>
        {confirming ? (
          <>
            <span className="nl-history__hint">{t('runHistory.clearQuestion')}</span>
            <button
              type="button"
              className="nl-linkbutton"
              data-testid="history-clear-confirm"
              onClick={() => {
                setConfirming(false);
                void clearHistory();
              }}
            >
              {t('runHistory.clearConfirm')}
            </button>
            <button type="button" className="nl-linkbutton nl-linkbutton--quiet" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </button>
          </>
        ) : (
          <button type="button" className="nl-linkbutton nl-linkbutton--quiet" data-testid="history-clear" onClick={() => setConfirming(true)}>
            {t('runHistory.clear')}
          </button>
        )}
      </div>
      <div className="nl-history__body">
        <table className="nl-history__runs" data-testid="history-list">
          <thead>
            <tr>
              <th aria-label={t('runHistory.compare')} />
              <th>#</th>
              <th>{t('runHistory.time')}</th>
              <th>{t('runHistory.analysis')}</th>
              <th>{t('runHistory.status')}</th>
              <th>{t('runHistory.revision')}</th>
              <th>{t('runHistory.circuit')}</th>
              <th>{t('runHistory.measurements')}</th>
            </tr>
          </thead>
          <tbody>
            {[...runs].reverse().map((run) => {
              const number = numbers.get(run.id) ?? 0;
              const isSelected = selected.includes(run.id);
              return (
                <tr key={run.id} className={isSelected ? 'is-selected' : undefined} data-testid="history-row" data-number={number} data-run={run.id} data-analysis={run.analysis} data-status={run.status}>
                  <td>
                    <input type="checkbox" checked={isSelected} data-testid={`history-select-${number}`} aria-label={t('runHistory.select', { number })} onChange={() => toggleRunSelection(run.id)} />
                  </td>
                  <td>{number}</td>
                  <td>{time.format(new Date(run.recordedAt))}</td>
                  <td>{tx(`analyses.${run.analysis}`, undefined, run.analysis)}</td>
                  <td>
                    <span className="nl-badge" data-status={run.status}>
                      {tx(STATUS_KEYS[run.status])}
                    </span>
                  </td>
                  <td>{t('runHistory.revisionValue', { revision: run.revision })}</td>
                  <td title={run.circuit} data-current={String(run.circuit === current)}>
                    <code>{run.circuit.slice(0, 6)}</code>
                    {run.circuit === current && <span className="nl-history__current"> {t('runHistory.currentCircuit')}</span>}
                  </td>
                  <td className="nl-history__summary">{summary(run, locale, (count) => t('runHistory.more', { count }))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {comparison && <Comparison comparison={comparison} before={numbers.get(chosen[0]?.id ?? '') ?? 0} after={numbers.get(chosen[1]?.id ?? '') ?? 0} />}
      </div>
    </div>
  );
}
