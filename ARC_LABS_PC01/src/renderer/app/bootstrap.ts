import { adapterLoaders } from '../../integration/adapters';
import { loadAdapters } from '../../integration/moduleLoader';
import { installE2EHook } from './e2eHook';
import { checkForRecovery, initializeProjectController } from './projectController';
import { applySettings, bridge, i18n, log, registry } from './services';
import { appInfoStore, reportDiagnostic, uiStore } from './stores';

function installErrorHandlers(): void {
  window.addEventListener('error', (event) => {
    const reason = event.error instanceof Error ? (event.error.stack ?? event.error.message) : event.message;
    log('error', 'window', `Uncaught error: ${reason}`);
    reportDiagnostic('error', 'app', i18n.t('messages.unexpectedError', { reason: event.message }));
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason: unknown = event.reason;
    const message = reason instanceof Error ? reason.message : String(reason);
    log('error', 'window', `Unhandled rejection: ${reason instanceof Error ? (reason.stack ?? message) : message}`);
    reportDiagnostic('error', 'app', i18n.t('messages.unexpectedError', { reason: message }));
  });
  // Dropping a file onto the window must never navigate away from the application.
  for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (event) => event.preventDefault());
}

/** Loads settings and application info before the first render. */
export async function bootstrap(): Promise<void> {
  installErrorHandlers();
  const [info, settings] = await Promise.all([bridge.app.getInfo(), bridge.settings.get()]);
  if (settings.ok) {
    applySettings(settings.value);
    uiStore.setState({
      leftPanelOpen: settings.value.ui.leftPanelOpen,
      rightPanelOpen: settings.value.ui.rightPanelOpen,
      leftPanelWidth: settings.value.ui.leftPanelWidth,
      rightPanelWidth: settings.value.ui.rightPanelWidth,
      bottomPanelHeight: settings.value.ui.bottomPanelHeight,
      gridVisible: settings.value.viewport.gridVisible,
    });
  }
  if (info.ok) appInfoStore.setState({ info: info.value });
  document.documentElement.lang = i18n.getLanguage();
  initializeProjectController();
  if (__NOTREDA_E2E__) installE2EHook();
}

/** Work that must not delay the first paint: module discovery, recovery check, startup message. */
export function afterFirstRender(): void {
  bridge.app.reportReady({ firstRenderMs: performance.now() });
  void loadAdapters(adapterLoaders, registry).then((reports) => {
    for (const report of reports) if (!report.ok) log('warn', 'modules', `Adapter ${report.path}: ${report.message ?? 'failed'}`);
  });
  void checkForRecovery();
  void bridge.app.getInfo().then((info) => {
    if (!info.ok) return;
    appInfoStore.setState({ info: info.value });
    if (info.value.startup.windowReadyMs !== null) {
      reportDiagnostic('info', 'app', i18n.t('messages.appStarted', { ms: info.value.startup.windowReadyMs }));
    }
  });
}
