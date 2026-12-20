/**
 * İşçi istemcisi: ana iş parçacığında `SimulationEngine` ile aynı işlemleri
 * sunar; hesaplama işçi iş parçacığında yapılır ve arayüz iş parçacığı kilitlenmez.
 */

import type { LoadResult, NetlistSummary, SimulationStatus, ValidationResult } from '../engine/engine.ts';
import type { Id, ParameterMap, SimulationProgress, SimulationRequest, SimulationResult } from '../shared/types.ts';
import type { WorkerInitOptions, WorkerRequest, WorkerResponse, WorkerResponseValues } from './protocol.ts';

/** Ortamdan bağımsız işçi soyutlaması. */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: ArrayBuffer[]): void;
  /** İleti dinleyicisi ekler; dönen işlev aboneliği kaldırır. */
  onMessage(listener: (data: unknown) => void): () => void;
  onError(listener: (error: unknown) => void): () => void;
  terminate(): void | Promise<unknown>;
}

/** DOM `Worker` ile yapısal olarak uyumlu en küçük arayüz (DOM tiplerine bağımlılık olmadan). */
interface WebWorkerShape {
  postMessage(message: unknown, transfer: Transferable[]): void;
  addEventListener(type: string, listener: (event: object) => void): void;
  removeEventListener(type: string, listener: (event: object) => void): void;
  terminate(): void;
}

/** Tarayıcı `Worker` nesnesini sarmalar. */
export function fromWebWorker(worker: WebWorkerShape): WorkerLike {
  return {
    postMessage: (message, transfer) => worker.postMessage(message, transfer ?? []),
    onMessage(listener) {
      const wrapped = (event: { data: unknown }): void => listener(event.data);
      worker.addEventListener('message', wrapped as (event: object) => void);
      return () => worker.removeEventListener('message', wrapped as (event: object) => void);
    },
    onError(listener) {
      const wrapped = (event: unknown): void => listener(event);
      worker.addEventListener('error', wrapped as (event: object) => void);
      return () => worker.removeEventListener('error', wrapped as (event: object) => void);
    },
    terminate: () => worker.terminate(),
  };
}

interface NodeWorkerShape {
  postMessage(message: unknown, transfer?: readonly unknown[]): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  off(event: string, listener: (...args: unknown[]) => void): unknown;
  terminate(): Promise<number>;
}

/** Node.js `worker_threads.Worker` nesnesini sarmalar. */
export function fromNodeWorker(worker: NodeWorkerShape): WorkerLike {
  return {
    postMessage: (message, transfer) => worker.postMessage(message, transfer ?? []),
    onMessage(listener) {
      const wrapped = (...args: unknown[]): void => listener(args[0]);
      worker.on('message', wrapped);
      return () => worker.off('message', wrapped);
    },
    onError(listener) {
      const onError = (...args: unknown[]): void => listener(args[0]);
      const onExit = (...args: unknown[]): void => {
        if (args[0] !== 0) listener(new Error(`İşçi ${String(args[0])} koduyla sonlandı.`));
      };
      worker.on('error', onError);
      worker.on('exit', onExit);
      return () => {
        worker.off('error', onError);
        worker.off('exit', onExit);
      };
    },
    terminate: () => worker.terminate(),
  };
}

export class WorkerClientError extends Error {
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

export interface RemoteSimulationHandle {
  /** İstemci tarafı anahtar (işçi kimliği atanmadan önce de geçerlidir). */
  readonly key: string;
  readonly status: SimulationStatus;
  readonly progress: SimulationProgress | null;
  readonly result: Promise<SimulationResult>;
  pause(): void;
  resume(): void;
  cancel(): void;
  setComponentState(componentId: Id, state: ParameterMap): void;
  onProgress(listener: (progress: SimulationProgress) => void): () => void;
}

interface PendingRequest {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

interface ActiveSimulation {
  status: SimulationStatus;
  progress: SimulationProgress | null;
  listeners: Set<(progress: SimulationProgress) => void>;
  resolve(result: SimulationResult): void;
  reject(error: Error): void;
}

type RequestOf<T extends WorkerRequest['type']> = Extract<WorkerRequest, { type: T }>;
type Payload<T extends WorkerRequest['type']> = Omit<RequestOf<T>, 'type' | 'requestId'>;

export class SimulationWorkerClient {
  /** İşçi hazır olduğunda (ve verilen seçeneklerle ilklendirildiğinde) çözülür. */
  readonly ready: Promise<void>;
  private readonly worker: WorkerLike;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly simulations = new Map<string, ActiveSimulation>();
  private readonly unsubscribe: (() => void)[] = [];
  private nextRequestId = 1;
  private nextKey = 1;
  private terminated = false;

  constructor(worker: WorkerLike, options: WorkerInitOptions = {}) {
    this.worker = worker;
    let markReady: () => void = () => undefined;
    let failReady: (error: Error) => void = () => undefined;
    const workerReady = new Promise<void>((resolve, reject) => {
      markReady = resolve;
      failReady = reject;
    });
    this.unsubscribe.push(
      worker.onMessage((data) => {
        const message = data as WorkerResponse;
        if (message?.type === 'ready') markReady();
        else this.dispatch(message);
      }),
    );
    this.unsubscribe.push(
      worker.onError((error) => {
        const wrapped = new WorkerClientError(
          'WorkerFailure',
          `Simülasyon işçisi hata verdi: ${error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error)}`,
        );
        failReady(wrapped);
        this.failAll(wrapped);
      }),
    );
    this.ready = workerReady.then(() => this.request('init', { options })).then(() => undefined);
    // `ready` reddi, sonraki çağrılarda ayrıca bildirilir; işlenmeyen ret uyarısını önle.
    this.ready.catch(() => undefined);
  }

  get pendingRequests(): number {
    return this.pending.size;
  }

  get activeSimulations(): number {
    return this.simulations.size;
  }

  get isTerminated(): boolean {
    return this.terminated;
  }

  private dispatch(message: WorkerResponse): void {
    if (typeof message !== 'object' || message === null) return;
    switch (message.type) {
      case 'response': {
        const entry = this.pending.get(message.requestId);
        if (entry === undefined) return;
        this.pending.delete(message.requestId);
        if (message.ok) entry.resolve(message.value);
        else entry.reject(new WorkerClientError(message.error.name, message.error.message));
        break;
      }
      case 'progress': {
        const simulation = this.simulations.get(message.simulationKey);
        if (simulation === undefined) return;
        simulation.progress = message.progress;
        simulation.status = message.progress.status === 'paused' ? 'paused' : 'running';
        for (const listener of simulation.listeners) {
          try {
            listener(message.progress);
          } catch {
            // Dinleyici hataları yok sayılır.
          }
        }
        break;
      }
      case 'result': {
        const simulation = this.simulations.get(message.simulationKey);
        if (simulation === undefined) return;
        this.simulations.delete(message.simulationKey);
        simulation.status =
          message.result.status === 'completed' ? 'completed' : message.result.status === 'cancelled' ? 'cancelled' : 'failed';
        simulation.resolve(message.result);
        break;
      }
      default:
        break;
    }
  }

  private failAll(error: Error): void {
    for (const entry of this.pending.values()) entry.reject(error);
    this.pending.clear();
    for (const simulation of this.simulations.values()) {
      simulation.status = 'failed';
      simulation.reject(error);
    }
    this.simulations.clear();
  }

  private request<T extends keyof WorkerResponseValues>(type: T, payload: Payload<T>): Promise<WorkerResponseValues[T]> {
    if (this.terminated) {
      return Promise.reject(new WorkerClientError('WorkerTerminated', 'Simülasyon işçisi sonlandırıldı.'));
    }
    const requestId = this.nextRequestId++;
    return new Promise<WorkerResponseValues[T]>((resolve, reject) => {
      this.pending.set(requestId, { resolve: resolve as (value: unknown) => void, reject });
      try {
        this.worker.postMessage({ type, requestId, ...payload });
      } catch (error) {
        this.pending.delete(requestId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  async loadProject(snapshot: unknown): Promise<LoadResult> {
    await this.ready;
    return this.request('loadProject', { snapshot });
  }

  async registerDefinitions(definitions: unknown): Promise<void> {
    await this.ready;
    await this.request('registerDefinitions', { definitions });
  }

  async validateProject(snapshot?: unknown): Promise<ValidationResult> {
    await this.ready;
    return this.request('validate', snapshot === undefined ? {} : { snapshot });
  }

  async buildNetlist(): Promise<NetlistSummary> {
    await this.ready;
    return this.request('buildNetlist', {});
  }

  /** İşçinin yanıt verdiğini ve çalışan simülasyon sayısını sorgular. */
  async ping(): Promise<{ activeSimulations: number }> {
    await this.ready;
    return this.request('ping', {});
  }

  /** Simülasyonu işçide başlatır. */
  start(request: SimulationRequest): RemoteSimulationHandle {
    const key = `job-${this.nextKey++}`;
    let resolveResult: (result: SimulationResult) => void = () => undefined;
    let rejectResult: (error: Error) => void = () => undefined;
    const result = new Promise<SimulationResult>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    const simulation: ActiveSimulation = {
      status: 'pending',
      progress: null,
      listeners: new Set(),
      resolve: resolveResult,
      reject: rejectResult,
    };
    this.simulations.set(key, simulation);
    // Başlatma isteği işçi hazır olduktan sonra, yani bu çağrıdan SONRA gönderilir. Tutamaç
    // üzerinden hemen yapılan bir çağrı (iptal, duraklatma, durum değişikliği) ondan önce
    // gönderilirse işçi o işi henüz tanımaz ve iletiyi yok sayar: iptal edildiği sanılan iş
    // çalışmayı sürdürür. Bu yüzden iletiler başlatma isteği gönderilene kadar sıraya alınır.
    let startPosted = false;
    const queued: WorkerRequest[] = [];
    const post = (message: WorkerRequest): void => {
      if (this.terminated || !this.simulations.has(key)) return;
      if (startPosted) this.worker.postMessage(message);
      else queued.push(message);
    };
    this.ready
      .then(() => {
        const response = this.request('start', { simulationKey: key, request });
        startPosted = true;
        for (const message of queued.splice(0)) {
          if (!this.terminated) this.worker.postMessage(message);
        }
        return response;
      })
      .catch((error: unknown) => {
        if (this.simulations.delete(key)) {
          simulation.status = 'failed';
          rejectResult(error instanceof Error ? error : new Error(String(error)));
        }
      });
    return {
      key,
      get status(): SimulationStatus {
        return simulation.status;
      },
      get progress(): SimulationProgress | null {
        return simulation.progress;
      },
      result,
      pause: () => post({ type: 'control', simulationKey: key, action: 'pause' }),
      resume: () => post({ type: 'control', simulationKey: key, action: 'resume' }),
      cancel: () => post({ type: 'control', simulationKey: key, action: 'cancel' }),
      setComponentState: (componentId, state) =>
        post({ type: 'setComponentState', componentId, state, simulationKey: key }),
      onProgress(listener) {
        simulation.listeners.add(listener);
        return () => {
          simulation.listeners.delete(listener);
        };
      },
    };
  }

  run(request: SimulationRequest): Promise<SimulationResult> {
    return this.start(request).result;
  }

  /** Yüklü kopyadaki bileşen durumunu günceller ve çalışan tüm simülasyonlara iletir. */
  setComponentState(componentId: Id, state: ParameterMap): void {
    if (!this.terminated) this.worker.postMessage({ type: 'setComponentState', componentId, state });
  }

  async reset(): Promise<void> {
    await this.ready;
    await this.request('reset', {});
  }

  /**
   * İşçiyi düzgünce kapatır: çalışan simülasyonlar iptal edilir (sonuçları
   * 'cancelled' olarak çözülür), dinleyiciler kaldırılır ve iş parçacığı sonlandırılır.
   */
  async dispose(): Promise<void> {
    if (this.terminated) return;
    try {
      await this.ready;
      await this.request('dispose', {});
    } catch {
      // İşçi zaten kullanılamıyorsa doğrudan sonlandırılır.
    }
    this.terminated = true;
    for (const off of this.unsubscribe) off();
    this.unsubscribe.length = 0;
    this.failAll(new WorkerClientError('WorkerTerminated', 'Simülasyon işçisi sonlandırıldı.'));
    await this.worker.terminate();
  }

  /** İşçiyi beklemeden hemen sonlandırır (yanıt vermeyen işçi için). */
  async terminate(): Promise<void> {
    if (this.terminated) return;
    this.terminated = true;
    for (const off of this.unsubscribe) off();
    this.unsubscribe.length = 0;
    this.failAll(new WorkerClientError('WorkerTerminated', 'Simülasyon işçisi sonlandırıldı.'));
    await this.worker.terminate();
  }
}
