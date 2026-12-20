/**
 * Test hook for automated end-to-end tests. It is installed only in builds
 * produced with `NOTREDA_E2E=1` (`dist-e2e/`); in the product build the call
 * site is removed at compile time and this module is not bundled.
 *
 * The hook lets a test register module test doubles at runtime, which is how
 * "a module becomes available later" is verified without shipping any fake
 * module with the application.
 */
import { CONTRACT_VERSION } from '@notreda/shared';
import { libraryCatalogStore } from '../../integration/components/libraryCatalog';
import { runAutosave } from './projectController';
import { historyStore } from './simulationHistory';
import { registry, session } from './services';
import { diagnosticsStore, fileStore, libraryStore, metricsStore, settingsStore, simulationStore, uiStore } from './stores';

export function installE2EHook(): void {
  Object.defineProperty(window, '__NOTREDA_TEST_HOOK__', {
    configurable: false,
    enumerable: false,
    writable: false,
    value: Object.freeze({
      contractVersion: CONTRACT_VERSION,
      registry,
      session,
      runAutosave,
      stores: {
        ui: uiStore,
        file: fileStore,
        diagnostics: diagnosticsStore,
        settings: settingsStore,
        simulation: simulationStore,
        library: libraryStore,
        libraryCatalog: libraryCatalogStore,
        metrics: metricsStore,
        history: historyStore,
      },
    }),
  });
}
