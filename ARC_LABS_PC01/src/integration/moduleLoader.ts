/**
 * Explicit module registration boundary.
 *
 * The core application never imports a module package directly. At
 * integration time one adapter file per module is dropped into
 * `src/integration/adapters/` (see the README there). Each adapter
 * default-exports a `NotredaModule`. Adapters are discovered at build time
 * and imported lazily, so a missing module costs nothing at startup.
 */
import type { ModuleId } from '../shared/contract/version';
import type { ModuleRegistry } from './moduleRegistry';

export type AdapterLoader = () => Promise<unknown>;

const ADAPTER_FILES: Record<string, ModuleId> = {
  components: '@notreda/components',
  engine3d: '@notreda/engine3d',
  simulation: '@notreda/simulation',
  'pcb-schematic': '@notreda/pcb-schematic',
};

/** Activation order: the library first, because the other modules consume definitions. */
const LOAD_ORDER: readonly ModuleId[] = ['@notreda/components', '@notreda/engine3d', '@notreda/simulation', '@notreda/pcb-schematic'];

/** `./engine3d.adapter.ts` -> `@notreda/engine3d`. Unknown file names are ignored. */
export function moduleIdFromAdapterPath(path: string): ModuleId | undefined {
  const match = /([^/\\]+)\.adapter\.[cm]?[jt]sx?$/.exec(path);
  return match?.[1] ? ADAPTER_FILES[match[1]] : undefined;
}

export interface AdapterLoadReport {
  path: string;
  moduleId: ModuleId | null;
  ok: boolean;
  message?: string;
}

/**
 * Imports, registers and activates every discovered adapter. A failing
 * adapter is isolated: it is reported and the remaining adapters still load.
 */
export async function loadAdapters(loaders: Record<string, AdapterLoader>, registry: ModuleRegistry): Promise<AdapterLoadReport[]> {
  const reports: AdapterLoadReport[] = [];
  const known: { path: string; moduleId: ModuleId; load: AdapterLoader }[] = [];
  for (const [path, load] of Object.entries(loaders)) {
    const moduleId = moduleIdFromAdapterPath(path);
    if (moduleId) known.push({ path, moduleId, load });
    else reports.push({ path, moduleId: null, ok: false, message: 'Unrecognized adapter file name' });
  }
  known.sort((a, b) => LOAD_ORDER.indexOf(a.moduleId) - LOAD_ORDER.indexOf(b.moduleId));

  for (const { path, moduleId, load } of known) {
    try {
      const exports = await load();
      const candidate =
        typeof exports === 'object' && exports !== null && 'default' in exports ? (exports as { default: unknown }).default : exports;
      const registration = registry.register(candidate);
      if (!registration.ok) {
        reports.push({ path, moduleId, ok: false, message: registration.message });
        continue;
      }
      const record = await registry.activate(registration.moduleId);
      reports.push(record.status === 'active' ? { path, moduleId, ok: true } : { path, moduleId, ok: false, message: record.error ?? record.status });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      registry.markLoadFailed(moduleId, message);
      reports.push({ path, moduleId, ok: false, message });
    }
  }
  return reports;
}
