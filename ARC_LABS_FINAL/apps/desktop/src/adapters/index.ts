/**
 * Build-time discovery of module adapters (Vite `import.meta.glob`).
 * Every `*.adapter.ts(x)` file in this folder becomes a lazily loaded chunk.
 * With no adapter present — the state of an independent PC 1 build — the map
 * is empty and no module code is bundled.
 */
import type { AdapterLoader } from '@notreda/core/src/integration/moduleLoader';

export const adapterLoaders: Record<string, AdapterLoader> = import.meta.glob('./*.adapter.{ts,tsx}');
