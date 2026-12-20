/**
 * Executes one engine task. The same function runs inside the worker and, as a
 * fallback, on the calling thread (still asynchronous and cancellable).
 */
import { autoroute } from '../autorouting/autorouter';
import { fillZones } from '../copper-zones/zoneFill';
import { runDrcAsync } from '../drc/drc';
import { runErc } from '../erc/erc';
import { exportManufacturing } from '../export/manufacturing';
import { createDefaultFootprintLibrary, type FootprintLibrary } from '../footprints/registry';
import type { TaskContext } from '../shared/errors';
import { createDefaultSymbolLibrary, type SymbolLibrary } from '../symbols/registry';
import type { EngineTaskKind, EngineTaskMap, LibraryPayload } from './protocol';

export interface EngineLibraries {
  symbols: SymbolLibrary;
  footprints: FootprintLibrary;
}

/** Rebuilds the libraries on the worker side from the built-ins plus runtime registrations. */
export function librariesFromPayload(payload: LibraryPayload): EngineLibraries {
  const symbols = createDefaultSymbolLibrary();
  const footprints = createDefaultFootprintLibrary();
  for (const definition of payload.components) {
    symbols.registerComponentDefinition(definition);
  }
  for (const symbol of payload.symbols) {
    symbols.registerSymbol(symbol);
  }
  for (const entry of payload.aliases) {
    symbols.registerAlias(entry.alias, entry.definitionId);
  }
  for (const footprint of payload.footprints) {
    footprints.register(footprint);
  }
  return { symbols, footprints };
}

export async function runEngineTask<K extends EngineTaskKind>(
  kind: K,
  input: EngineTaskMap[K]['input'],
  libraries: EngineLibraries,
  context: TaskContext,
): Promise<EngineTaskMap[K]['output']> {
  const { symbols, footprints } = libraries;
  switch (kind) {
    case 'drc': {
      const task = input as EngineTaskMap['drc']['input'];
      return runDrcAsync(task.project, footprints, symbols, task.options, context);
    }
    case 'erc': {
      const task = input as EngineTaskMap['erc']['input'];
      await context.checkpoint();
      return runErc(task.project, symbols, { ...task.options, footprints });
    }
    case 'autoroute': {
      const task = input as EngineTaskMap['autoroute']['input'];
      return autoroute(task.project, footprints, symbols, task.options, context);
    }
    case 'zones': {
      const task = input as EngineTaskMap['zones']['input'];
      return fillZones(task.project, footprints, symbols, { zoneIds: task.zoneIds, context });
    }
    default: {
      const task = input as EngineTaskMap['export']['input'];
      await context.checkpoint();
      return exportManufacturing(task.project, footprints, symbols, task.settings);
    }
  }
}
