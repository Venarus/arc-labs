/**
 * Engine worker entry point: runs DRC, ERC, automatic routing, zone filling and
 * manufacturing export off the UI thread.
 *
 * Host usage (Vite / Electron renderer):
 *   new Worker(new URL('@notreda/pcb-schematic/workers/engine.worker', import.meta.url), { type: 'module' })
 */
import { createTaskContext, isCancelledError, type CancellationHandle } from '../shared/errors';
import type { EngineRequest, EngineResponse } from './protocol';
import { librariesFromPayload, runEngineTask, type EngineLibraries } from './runTask';

interface WorkerScope {
  onmessage: ((event: { data: EngineRequest }) => void) | null;
  postMessage(message: EngineResponse): void;
}

const scope = self as unknown as WorkerScope;
const running = new Map<number, CancellationHandle>();
let cachedKey = '';
let cachedLibraries: EngineLibraries | null = null;

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === 'cancel') {
    running.get(message.id)?.cancel();
    return;
  }
  const { id, kind, input, libraries } = message;
  const { context, handle } = createTaskContext({
    yieldIntervalMs: 12,
    onProgress: (done, total, phase) => {
      const progress: EngineResponse = { type: 'progress', id, done, total };
      if (phase !== undefined) {
        progress.phase = phase;
      }
      scope.postMessage(progress);
    },
  });
  running.set(id, handle);
  void (async () => {
    try {
      const key = JSON.stringify([
        libraries.symbols.map((symbol) => symbol.id),
        libraries.components.map((definition) => definition.id),
        libraries.footprints.map((footprint) => footprint.id),
        libraries.aliases,
      ]);
      if (!cachedLibraries || key !== cachedKey) {
        cachedLibraries = librariesFromPayload(libraries);
        cachedKey = key;
      }
      const result = await runEngineTask(kind, input, cachedLibraries, context);
      scope.postMessage({ type: 'result', id, result });
    } catch (error) {
      scope.postMessage({
        type: 'error',
        id,
        code: isCancelledError(error) ? 'CANCELLED' : 'WORKER_FAILED',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      running.delete(id);
    }
  })();
};
