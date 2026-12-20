import { ChevronDown, ChevronUp, CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { formatSI } from '@notreda/core/src/core/units/si';
import type { SimulationResult } from '@notreda/shared';
import { useSession, useStore, useT } from '../app/hooks';
import { togglePanel } from '../app/services';
import {
  clearDiagnostics,
  diagnosticsStore,
  simulationStore,
  uiStore,
  type BottomTab,
  type DiagnosticEntry,
  type DiagnosticSource,
} from '../app/stores';
import { EmptyState } from '../ui/controls';
import { historyStore } from '../app/simulationHistory';
import { SimulationHistoryPanel } from './SimulationHistory';
import { ICON, ICON_SMALL } from '../ui/icons';

const SOURCE_KEYS = {
  app: 'diagnostics.sourceApp',
  project: 'diagnostics.sourceProject',
  validation: 'diagnostics.sourceValidation',
  module: 'diagnostics.sourceModule',
  simulation: 'diagnostics.sourceSimulation',
} as const satisfies Record<DiagnosticSource, string>;

const SEVERITY_ICONS: Record<DiagnosticEntry['severity'], ReactNode> = {
  info: <Info {...ICON_SMALL} />,
  warning: <TriangleAlert {...ICON_SMALL} />,
  error: <CircleAlert {...ICON_SMALL} />,
};

const TAB_FILTERS: Record<Exclude<BottomTab, 'simulation' | 'history'>, (entry: DiagnosticEntry) => boolean> = {
  messages: (entry) => entry.severity === 'info',
  errors: (entry) => entry.severity === 'error',
  warnings: (entry) => entry.severity === 'warning',
};

const Row = memo(function Row({ entry, locale, source }: { entry: DiagnosticEntry; locale: string; source: string }) {
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(entry.time);
  return (
    <tr className={`nl-log__row nl-log__row--${entry.severity}`}>
      <td className="nl-log__icon">{SEVERITY_ICONS[entry.severity]}</td>
      <td className="nl-log__time">{time}</td>
      <td className="nl-log__source">{source}</td>
      <td className="nl-log__text">
        {entry.text}
        {entry.detail && <span className="nl-log__detail">{entry.detail}</span>}
      </td>
    </tr>
  );
});

function SimulationResults({ results }: { results: readonly SimulationResult[] }) {
  const { t, tx, locale } = useT();
  const nets = useSession((state) => state.document?.nets ?? null);
  const netName = (id: string): string => nets?.find((net) => net.id === id)?.name ?? id;
  const statusKey = (status: SimulationResult['status']): string => `diagnostics.status${status.charAt(0).toUpperCase()}${status.slice(1)}`;
  return (
    <div className="nl-results" data-testid="simulation-results">
      {[...results].reverse().map((result) => (
        <article key={`${result.requestId}-${result.finishedAt}`} className="nl-results__item" data-status={result.status}>
          <header>
            <strong>{tx(`analyses.${result.analysisType}`)}</strong>
            <span className="nl-badge" data-status={result.status}>
              {tx(statusKey(result.status))}
            </span>
            <time>{new Intl.DateTimeFormat(locale, { timeStyle: 'medium' }).format(new Date(result.finishedAt))}</time>
            {result.statistics?.solveTimeMs !== undefined && (
              <span className="nl-results__meta">
                {t('diagnostics.resultSolveTime')}: {formatSI(result.statistics.solveTimeMs / 1000, 's', { locale })}
              </span>
            )}
          </header>
          {result.netVoltages.length > 0 && (
            <dl>
              {result.netVoltages.slice(0, 24).map((entry) => {
                const first = entry.values[0];
                const last = entry.values[entry.values.length - 1];
                const text =
                  first === undefined || last === undefined
                    ? '—'
                    : entry.values.length === 1
                      ? formatSI(first, 'V', { locale })
                      : `${formatSI(first, 'V', { locale })} … ${formatSI(last, 'V', { locale })} (${entry.values.length})`;
                return (
                  <div key={entry.netId}>
                    <dt>{netName(entry.netId)}</dt>
                    <dd>{text}</dd>
                  </div>
                );
              })}
            </dl>
          )}
        </article>
      ))}
    </div>
  );
}

/** Collapsible diagnostics panel: messages, errors, warnings and simulation results. */
export function BottomPanel() {
  const { t, locale } = useT();
  const open = useStore(uiStore, (state) => state.bottomPanelOpen);
  const tab = useStore(uiStore, (state) => state.bottomTab);
  const height = useStore(uiStore, (state) => state.bottomPanelHeight);
  const entries = useStore(diagnosticsStore, (state) => state.entries);
  const simulationStatus = useStore(simulationStore, (state) => state.status);
  const results = useStore(simulationStore, (state) => state.results);
  const historyCount = useStore(historyStore, (state) => state.runs.length);

  const counts: Record<BottomTab, number> = {
    messages: entries.filter(TAB_FILTERS.messages).length,
    errors: entries.filter(TAB_FILTERS.errors).length,
    warnings: entries.filter(TAB_FILTERS.warnings).length,
    simulation: results.length,
    history: historyCount,
  };
  const tabs: { id: BottomTab; label: string }[] = [
    { id: 'messages', label: t('diagnostics.messages') },
    { id: 'errors', label: t('diagnostics.errors') },
    { id: 'warnings', label: t('diagnostics.warnings') },
    { id: 'simulation', label: t('diagnostics.simulationResults') },
    { id: 'history', label: t('runHistory.tab') },
  ];
  const visible = tab === 'simulation' || tab === 'history' ? [] : entries.filter(TAB_FILTERS[tab]);
  const emptyText = { messages: t('diagnostics.noMessages'), errors: t('diagnostics.noErrors'), warnings: t('diagnostics.noWarnings') };

  return (
    <section className={`nl-bottom${open ? ' is-open' : ''}`} data-testid="bottom-panel" data-open={open} style={open ? { height } : undefined}>
      <header className="nl-bottom__header">
        <div className="nl-bottom__tabs" role="tablist" aria-label={t('diagnostics.title')}>
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={open && tab === id}
              className={`nl-bottom__tab${open && tab === id ? ' is-active' : ''}`}
              data-testid={`bottom-tab-${id}`}
              onClick={() => uiStore.setState({ bottomTab: id, bottomPanelOpen: true })}
            >
              {label}
              <span className={`nl-count${counts[id] > 0 && (id === 'errors' || id === 'warnings') ? ` nl-count--${id}` : ''}`}>{counts[id]}</span>
            </button>
          ))}
        </div>
        <span className="nl-bottom__spacer" />
        {open && tab !== 'simulation' && tab !== 'history' && visible.length > 0 && (
          <button type="button" className="nl-linkbutton nl-linkbutton--quiet" onClick={() => clearDiagnostics(TAB_FILTERS[tab])}>
            {t('common.clear')}
          </button>
        )}
        <button
          type="button"
          className="nl-iconbutton"
          aria-label={open ? t('common.collapse') : t('common.expand')}
          aria-expanded={open}
          data-testid="bottom-toggle"
          data-tip={`${t('menu.diagnosticsPanel')} (Ctrl+J)`}
          onClick={() => togglePanel('bottom')}
        >
          {open ? <ChevronDown {...ICON} /> : <ChevronUp {...ICON} />}
        </button>
      </header>
      {open && (
        <div className="nl-bottom__body" role="tabpanel" data-testid="bottom-body">
          {tab === 'history' ? (
            <SimulationHistoryPanel />
          ) : tab === 'simulation' ? (
            results.length > 0 ? (
              <SimulationResults results={results} />
            ) : (
              <EmptyState text={simulationStatus === 'unavailable' ? t('diagnostics.noSimulationModule') : t('diagnostics.noResults')} />
            )
          ) : visible.length === 0 ? (
            <EmptyState text={emptyText[tab]} />
          ) : (
            <table className="nl-log">
              <tbody>
                {[...visible].reverse().map((entry) => (
                  <Row key={entry.id} entry={entry} locale={locale} source={t(SOURCE_KEYS[entry.source])} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
