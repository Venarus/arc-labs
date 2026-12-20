import type { NotredaBridge } from '@notreda/core/src/shared/ipc';

declare global {
  interface Window {
    /** Typed bridge exposed by the preload script. */
    notreda: NotredaBridge;
  }
  /** True only in builds made for automated end-to-end tests (`dist-e2e`). */
  const __NOTREDA_E2E__: boolean;
  const __APP_VERSION__: string;
}

export {};
