/**
 * The simulation history of the open project in the interface: loaded from the profile when a
 * project is opened, extended by every run that ends (simulationController.ts), compared and
 * exported from the "Geçmiş" tab of the diagnostics panel. The records are summaries made by
 * the core (core/simulation/history.ts); the main process keeps them per project.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import { appendRunRecord, createRunRecord, isRecordable, runHistoryCsv, type SimulationRunRecord } from '@notreda/core/src/core/simulation/history';
import type { SimulationResult } from '@notreda/shared';
import { circuitSignature } from '../../integration/simulation/signature';
import { bridge, i18n, log, session, showError } from './services';
import { reportDiagnostic } from './stores';

export interface HistoryState {
  /** The project the history belongs to; null without a project. */
  projectId: string | null;
  /** Oldest first. */
  runs: readonly SimulationRunRecord[];
  loading: boolean;
  /** Ids of at most two runs chosen for comparison, in the order they were chosen. */
  selected: readonly string[];
}

export const historyStore = createStore<HistoryState>({ projectId: null, runs: [], loading: false, selected: [] });

let ticket = 0;

function load(projectId: string): void {
  ticket += 1;
  const current = ticket;
  historyStore.setState({ projectId, runs: [], loading: true, selected: [] });
  void bridge.history.list(projectId).then((result) => {
    if (current !== ticket) return;
    if (result.ok) historyStore.setState({ runs: result.value, loading: false });
    else {
      historyStore.setState({ loading: false });
      log('warn', 'history', `The simulation history could not be read: ${result.error.message}`);
    }
  });
}

// The history follows the open project.
session.subscribe(() => {
  const projectId = session.getDocument()?.id ?? null;
  if (projectId === historyStore.getState().projectId) return;
  if (projectId) load(projectId);
  else {
    ticket += 1;
    historyStore.setState({ projectId: null, runs: [], loading: false, selected: [] });
  }
});

/** Keeps the summary of a run that ended; a live state of a running simulation is not a run. */
export function recordRun(result: SimulationResult): void {
  const document = session.getDocument();
  if (!document || !isRecordable(result)) return;
  const run = createRunRecord(result, document, { revision: session.getState().revision, circuitSignature: circuitSignature(document), recordedAt: new Date().toISOString() });
  if (historyStore.getState().projectId === document.id) historyStore.setState((state) => ({ runs: appendRunRecord(state.runs, run) }));
  void bridge.history.append(document.id, run).then((saved) => {
    if (!saved.ok) {
      log('warn', 'history', `A simulation run could not be kept: ${saved.error.message}`);
      return;
    }
    if (historyStore.getState().projectId === document.id) historyStore.setState({ runs: saved.value });
  });
}

/** Chooses a run for the comparison; a third choice replaces the earlier of the two. */
export function toggleRunSelection(id: string): void {
  historyStore.setState((state) => {
    if (state.selected.includes(id)) return { selected: state.selected.filter((entry) => entry !== id) };
    return { selected: [...state.selected, id].slice(-2) };
  });
}

export async function clearHistory(): Promise<void> {
  const projectId = historyStore.getState().projectId;
  if (!projectId) return;
  const result = await bridge.history.clear(projectId);
  if (!result.ok) {
    showError(result.error, 'history');
    return;
  }
  if (historyStore.getState().projectId === projectId) historyStore.setState({ runs: [], selected: [] });
}

/** Writes the history as CSV through the save dialog. Returns the path, or null when nothing was written. */
export async function exportHistoryCsv(): Promise<string | null> {
  const { runs } = historyStore.getState();
  const document = session.getDocument();
  if (!document || runs.length === 0) return null;
  const result = await bridge.project.exportFile({
    suggestedName: `${document.name} - ${i18n.t('runHistory.fileName')}`.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 90),
    extension: 'csv',
    formatLabel: 'CSV',
    content: runHistoryCsv(runs),
  });
  if (!result.ok) {
    showError(result.error, 'export');
    return null;
  }
  if (!result.value) return null;
  reportDiagnostic('info', 'project', i18n.t('runHistory.exported', { path: result.value.filePath }));
  return result.value.filePath;
}
