import { useEffect } from 'react';
import { formatBytes } from '@notreda/core/src/core/units/si';
import { actions } from '../app/actions';
import { useModules, useSession, useStore, useT } from '../app/hooks';
import { bridge } from '../app/services';
import { fileStore, metricsStore, settingsStore, simulationStore, uiStore, type SimulationStatus } from '../app/stores';

const METRICS_INTERVAL_MS = 5000;

const SIMULATION_LABELS = {
  unavailable: 'status.simUnavailable',
  ready: 'status.simReady',
  running: 'status.simRunning',
  paused: 'status.simPaused',
  stopped: 'status.simStopped',
  completed: 'status.simCompleted',
  failed: 'status.simFailed',
} as const satisfies Record<SimulationStatus, string>;

/** Polls operating-system metrics while the window is visible and the option is enabled. */
function useAppMetrics(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      metricsStore.setState({ app: null });
      return;
    }
    let timer: ReturnType<typeof setInterval> | undefined;
    const sample = async (): Promise<void> => {
      const result = await bridge.app.getMetrics();
      if (result.ok) metricsStore.setState({ app: result.value });
    };
    const start = (): void => {
      if (timer !== undefined || document.hidden) return;
      void sample();
      timer = setInterval(() => void sample(), METRICS_INTERVAL_MS);
    };
    const stop = (): void => {
      clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = (): void => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);
    start();
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [enabled]);
}

export function StatusBar() {
  const { t, locale } = useT();
  const name = useSession((state) => state.document?.name ?? null);
  const dirty = useSession((state) => state.dirty);
  const file = useStore(fileStore, (state) => state);
  const workspace = useStore(uiStore, (state) => state.workspace);
  const simulation = useStore(simulationStore, (state) => state.status);
  const showPerformance = useStore(settingsStore, (state) => state.settings.ui.showPerformance);
  const appMetrics = useStore(metricsStore, (state) => state.app);
  const viewStats = useStore(metricsStore, (state) => state.view);
  const modules = useModules();
  useAppMetrics(showPerformance);

  const time = (iso: string): string => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  let saveText: string;
  let saveState: 'saved' | 'unsaved' | 'saving' | 'error';
  if (file.saveState === 'saving') {
    saveText = t('status.saving');
    saveState = 'saving';
  } else if (file.saveState === 'error') {
    saveText = t('status.saveFailed');
    saveState = 'error';
  } else if (dirty) {
    saveText = t('status.unsaved');
    saveState = 'unsaved';
  } else if (file.lastSavedAt) {
    saveText = t('status.savedAt', { time: time(file.lastSavedAt) });
    saveState = 'saved';
  } else if (file.filePath) {
    saveText = t('status.saved');
    saveState = 'saved';
  } else {
    saveText = t('status.neverSaved');
    saveState = 'unsaved';
  }

  const activeModules = modules.filter((module) => module.status === 'active').length;
  const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });

  return (
    <footer className="nl-statusbar" data-testid="statusbar">
      <span className="nl-statusbar__item nl-statusbar__item--strong" data-testid="status-project" data-tip={file.filePath ?? undefined}>
        {name ?? t('status.noProject')}
      </span>
      {name && (
        <span className="nl-statusbar__item" data-testid="status-save" data-state={saveState}>
          <span className="nl-statusdot" data-status={saveState} />
          {saveText}
        </span>
      )}
      {name && file.lastRecoveryAt && dirty && (
        <span className="nl-statusbar__item nl-statusbar__item--muted" data-testid="status-recovery">
          {t('status.autosaved', { time: time(file.lastRecoveryAt) })}
        </span>
      )}
      <span className="nl-statusbar__spacer" />
      <span className="nl-statusbar__item" data-testid="status-workspace">
        {t('status.workspace')}: {t(`workspaces.${workspace}`)}
      </span>
      <button type="button" className="nl-statusbar__item nl-statusbar__button" data-testid="status-modules" onClick={actions.moduleManager}>
        <span className="nl-statusbar__dots">
          {modules.map((module) => (
            <span key={module.id} className="nl-statusdot" data-status={module.status} />
          ))}
        </span>
        {t('status.modules', { active: activeModules, total: modules.length })}
      </button>
      <span className="nl-statusbar__item" data-testid="status-simulation" data-state={simulation}>
        {t('status.simulation')}: {t(SIMULATION_LABELS[simulation])}
      </span>
      {viewStats?.fps !== undefined && (
        <span className="nl-statusbar__item nl-statusbar__item--mono" data-testid="status-fps">
          {t('status.fps')} {numbers.format(viewStats.fps)}
        </span>
      )}
      {showPerformance && appMetrics && (
        <>
          <span className="nl-statusbar__item nl-statusbar__item--mono" data-testid="status-memory">
            {t('status.memory')} {formatBytes(appMetrics.memoryBytes, locale)}
          </span>
          <span className="nl-statusbar__item nl-statusbar__item--mono" data-testid="status-cpu">
            {t('status.cpu')} {percent.format(appMetrics.cpuPercent / 100)}
          </span>
        </>
      )}
    </footer>
  );
}
