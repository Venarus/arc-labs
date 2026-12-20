/**
 * İşçi tarafı ileti işleyicisi. Ortamdan (tarayıcı işçisi / Node worker_threads)
 * bağımsızdır: iletiler `handle` ile verilir, yanıtlar `port.post` ile gönderilir.
 */

import { SimulationEngine } from '../engine/engine.ts';
import type { SimulationHandle } from '../engine/engine.ts';
import { collectTransferables } from '../engine/serialization.ts';
import { WORKER_PROTOCOL_VERSION } from './protocol.ts';
import type { WorkerRequest, WorkerResponse } from './protocol.ts';

export interface WorkerHostPort {
  post(message: WorkerResponse, transfer?: ArrayBuffer[]): void;
  /** İşçiyi kapatır (dispose sonrası). */
  close?(): void;
}

export interface WorkerHost {
  handle(message: unknown): void;
  /** Çalışan simülasyon sayısı (test ve tanılama için). */
  readonly activeSimulations: number;
}

function isRequest(message: unknown): message is WorkerRequest {
  return typeof message === 'object' && message !== null && typeof (message as { type?: unknown }).type === 'string';
}

export function createWorkerHost(port: WorkerHostPort): WorkerHost {
  let engine: SimulationEngine | null = null;
  const handles = new Map<string, SimulationHandle>();

  const ensureEngine = (): SimulationEngine => {
    if (engine === null) engine = new SimulationEngine();
    return engine;
  };

  const respond = (requestId: number, value: unknown): void => {
    port.post({ type: 'response', requestId, ok: true, value });
  };

  const fail = (requestId: number, error: unknown): void => {
    port.post({
      type: 'response',
      requestId,
      ok: false,
      error: {
        name: error instanceof Error ? error.name : 'Error',
        message: error instanceof Error ? error.message : String(error),
      },
    });
  };

  const handle = (message: unknown): void => {
    if (!isRequest(message)) return;
    const requestId = (message as { requestId?: number }).requestId;
    try {
      switch (message.type) {
        case 'init': {
          engine?.dispose();
          const options = message.options ?? {};
          const engineOptions: ConstructorParameters<typeof SimulationEngine>[0] = {};
          if (options.locale !== undefined) engineOptions.locale = options.locale;
          if (options.numerical !== undefined) engineOptions.numerical = options.numerical;
          if (options.limits !== undefined) engineOptions.limits = options.limits;
          if (options.sliceMs !== undefined) engineOptions.sliceMs = options.sliceMs;
          engine = new SimulationEngine(engineOptions);
          if (options.definitions !== undefined) engine.registerDefinitions(options.definitions);
          respond(message.requestId, { protocol: WORKER_PROTOCOL_VERSION });
          break;
        }
        case 'loadProject':
          respond(message.requestId, ensureEngine().loadProject(message.snapshot));
          break;
        case 'registerDefinitions':
          ensureEngine().registerDefinitions(message.definitions);
          respond(message.requestId, null);
          break;
        case 'validate':
          respond(message.requestId, ensureEngine().validateProject(message.snapshot));
          break;
        case 'buildNetlist':
          respond(message.requestId, ensureEngine().buildNetlist());
          break;
        case 'start': {
          const key = message.simulationKey;
          const simulation = ensureEngine().start(message.request);
          handles.set(key, simulation);
          simulation.onProgress((progress) => {
            // Son durum (tamamlandı/iptal) 'result' iletisiyle bildirilir.
            if (progress.status === 'running' || progress.status === 'paused') {
              port.post({ type: 'progress', simulationKey: key, progress });
            }
          });
          respond(message.requestId, { simulationId: simulation.id });
          void simulation.result.then((result) => {
            handles.delete(key);
            port.post({ type: 'result', simulationKey: key, result }, collectTransferables(result));
          });
          break;
        }
        case 'control': {
          const simulation = handles.get(message.simulationKey);
          if (simulation === undefined) break;
          if (message.action === 'pause') simulation.pause();
          else if (message.action === 'resume') simulation.resume();
          else if (message.action === 'cancel') simulation.cancel();
          break;
        }
        case 'setComponentState': {
          if (message.simulationKey !== undefined) {
            handles.get(message.simulationKey)?.setComponentState(message.componentId, message.state);
          } else {
            ensureEngine().setComponentState(message.componentId, message.state);
          }
          break;
        }
        case 'reset':
          ensureEngine().reset();
          respond(message.requestId, null);
          break;
        case 'ping':
          respond(message.requestId, { activeSimulations: handles.size });
          break;
        case 'dispose': {
          const pending = Array.from(handles.values()).map((simulation) => simulation.result);
          engine?.dispose();
          engine = null;
          // Çalışan işlerin sonuç iletileri gönderildikten sonra yanıtla ve kapat.
          void Promise.all(pending).then(() => {
            handles.clear();
            respond(message.requestId, null);
            port.close?.();
          });
          break;
        }
        default:
          if (typeof requestId === 'number') fail(requestId, new Error(`Bilinmeyen ileti türü: ${String((message as { type: unknown }).type)}`));
      }
    } catch (error) {
      if (typeof requestId === 'number') fail(requestId, error);
    }
  };

  return {
    handle,
    get activeSimulations(): number {
      return handles.size;
    },
  };
}
