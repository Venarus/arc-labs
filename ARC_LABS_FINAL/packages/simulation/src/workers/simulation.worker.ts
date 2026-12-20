/**
 * Tarayıcı / Electron işleyici (renderer) için simülasyon işçisi giriş noktası.
 *
 * Kullanım (ana uygulama, Vite):
 *   const worker = new Worker(new URL('@notreda/simulation/worker', import.meta.url), { type: 'module' });
 *   const client = new SimulationWorkerClient(fromWebWorker(worker));
 */

import { createWorkerHost } from './workerHost.ts';
import { WORKER_PROTOCOL_VERSION } from './protocol.ts';

interface WorkerScope {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  close(): void;
}

const scope = globalThis as unknown as WorkerScope;

const host = createWorkerHost({
  post: (message, transfer) => scope.postMessage(message, transfer ?? []),
  close: () => scope.close(),
});

scope.addEventListener('message', (event) => host.handle(event.data));
scope.postMessage({ type: 'ready', protocol: WORKER_PROTOCOL_VERSION });
