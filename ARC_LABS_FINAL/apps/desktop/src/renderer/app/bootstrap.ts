import { adapterLoaders } from '../../adapters';
import { loadAdapters } from '@notreda/core/src/integration/moduleLoader';
import { installE2EHook } from './e2eHook';
import { checkForRecovery, initializeProjectController } from './projectController';
import { applySettings, bridge, i18n, log, registry } from './services';
import { appInfoStore, reportDiagnostic, uiStore } from './stores';
import { startNetwork } from '../tools/code/networkLive';
import { startSharing } from '../tools/share/shareLive';
import { startWorld } from '../tools/world/worldLive';
import { startSound } from './sound';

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
  startWorld();
  startNetwork();
  startSound();
  startSharing();
  if (__NOTREDA_E2E__) installE2EHook();
}

/**
 * Test builds only: the tests of the module contract start the shell without the adapters of
 * the product, to check that it stays honest and usable when a module is missing. The switch
 * does not exist in the product build (`__NOTREDA_E2E__` is false there and the code is removed).
 */
function shellWithoutModules(): boolean {
  return __NOTREDA_E2E__ && new URLSearchParams(window.location.search).get('shell-only') === '1';
}

/** Work that must not delay the first paint: module discovery, recovery check, startup message. */
export function afterFirstRender(): void {
  bridge.app.reportReady({ firstRenderMs: performance.now() });
  if (!shellWithoutModules()) {
    void loadAdapters(adapterLoaders, registry).then((reports) => {
      for (const report of reports) if (!report.ok) log('warn', 'modules', `Adapter ${report.path}: ${report.message ?? 'failed'}`);
      // One line in the log says which modules this start has: the first thing support asks for.
      const modules = registry.list().filter((record) => record.status !== 'not-registered');
      log('info', 'modules', `Modules: ${modules.map((record) => `${record.id}@${record.version ?? '?'} ${record.status}`).join(', ') || 'none'}`);
    });
  }
  void checkForRecovery();
  void reportStartupTime();
}

/**
 * The main process measures when the window was ready to be shown. That moment lies shortly
 * after the first render, so the figure is asked for until it is there (at most two seconds).
 */
async function reportStartupTime(): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const info = await bridge.app.getInfo();
    if (!info.ok) return;
    appInfoStore.setState({ info: info.value });
    if (info.value.startup.windowReadyMs !== null) {
      reportDiagnostic('info', 'app', i18n.t('messages.appStarted', { ms: info.value.startup.windowReadyMs }));
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
