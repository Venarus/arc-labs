/**
 * Node.js `worker_threads` için simülasyon işçisi giriş noktası
 * (Electron ana süreci, komut satırı araçları ve otomatik testler).
 *
 * Kullanım:
 *   import { Worker } from 'node:worker_threads';
 *   const worker = new Worker(new URL('@notreda/simulation/worker-node', import.meta.url));
 *   const client = new SimulationWorkerClient(fromNodeWorker(worker));
 */

import { parentPort } from 'node:worker_threads';
import { createWorkerHost } from './workerHost.ts';
import { WORKER_PROTOCOL_VERSION } from './protocol.ts';

if (parentPort === null) {
  throw new Error('simulation.worker.node yalnızca worker_threads içinde çalıştırılabilir.');
}
const port = parentPort;

const host = createWorkerHost({
  post: (message, transfer) => port.postMessage(message, transfer ?? []),
  close: () => port.close(),
});

port.on('message', (data: unknown) => host.handle(data));
port.postMessage({ type: 'ready', protocol: WORKER_PROTOCOL_VERSION });
