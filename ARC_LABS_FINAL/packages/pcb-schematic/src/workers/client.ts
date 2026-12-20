/**
 * Client side of the engine worker.
 *
 * `run` returns a job with a promise and `cancel()`. Cancellation is two-stage:
 * a cooperative cancel message first, and termination of the worker if it does
 * not answer within the grace period – so cancelling is always responsive.
 * Without a worker factory (tests, Node, hosts without workers) tasks run on
 * the calling thread but still yield to the event loop and stay cancellable.
 */
import { CancelledError, createTaskContext, ModuleError } from '../shared/errors';
import type { EngineRequest, EngineResponse, EngineTaskKind, EngineTaskMap, LibraryPayload } from './protocol';
import { runEngineTask, type EngineLibraries } from './runTask';

export interface WorkerLike {
  postMessage(message: EngineRequest): void;
  terminate(): void;
  onmessage: ((event: { data: EngineResponse }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export type WorkerFactory = () => WorkerLike;

export interface EngineJob<T> {
  promise: Promise<T>;
  cancel(): void;
}

export interface EngineProgress {
  done: number;
  total: number;
  phase?: string;
}

export interface EngineClientOptions {
  workerFactory?: WorkerFactory;
  /** Libraries used when a task runs on the calling thread. */
  getLibraries: () => EngineLibraries;
  /** Runtime-registered definitions that a worker needs to rebuild the libraries. */
  getLibraryPayload: () => LibraryPayload;
  /**
   * Narrows the payload to what the task's project refers to (see `scopeLibraryPayload`).
   * Without it the whole payload is sent.
   */
  scopePayload?: (payload: LibraryPayload, project: EngineTaskMap[EngineTaskKind]['input']['project']) => LibraryPayload;
  /** How long a cancelled worker may take to stop before it is terminated. */
  terminateGraceMs?: number;
}

export class EngineClient {
  private readonly options: EngineClientOptions;
  private readonly idle: WorkerLike[] = [];
  private readonly busy = new Set<WorkerLike>();
  private readonly pending = new Map<WorkerLike, (error: unknown) => void>();
  private nextId = 1;
  private disposed = false;
  /** True once a worker could not be created; later tasks run in-thread. */
  workersUnavailable = false;

  constructor(options: EngineClientOptions) {
    this.options = options;
  }

  get usesWorkers(): boolean {
    return this.options.workerFactory !== undefined && !this.workersUnavailable;
  }

  run<K extends EngineTaskKind>(
    kind: K,
    input: EngineTaskMap[K]['input'],
    onProgress?: (progress: EngineProgress) => void,
  ): EngineJob<EngineTaskMap[K]['output']> {
    if (this.disposed) {
      return { promise: Promise.reject(new ModuleError('DISPOSED', 'The engine client was disposed')), cancel: () => undefined };
    }
    const worker = this.acquire();
    if (!worker) {
      return this.runInThread(kind, input, onProgress);
    }
    const id = this.nextId;
    this.nextId += 1;
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    let rejectJob: (error: unknown) => void = () => undefined;
    const promise = new Promise<EngineTaskMap[K]['output']>((resolve, reject) => {
      rejectJob = reject;
      this.pending.set(worker, reject);
      const finish = (reuse: boolean): void => {
        settled = true;
        this.pending.delete(worker);
        if (killTimer) {
          clearTimeout(killTimer);
        }
        worker.onmessage = null;
        worker.onerror = null;
        this.busy.delete(worker);
        if (reuse && !this.disposed) {
          this.idle.push(worker);
        } else {
          worker.terminate();
        }
      };
      worker.onmessage = (event) => {
        const message = event.data;
        if (message.id !== id || settled) {
          return;
        }
        if (message.type === 'progress') {
          const progress: EngineProgress = { done: message.done, total: message.total };
          if (message.phase !== undefined) {
            progress.phase = message.phase;
          }
          onProgress?.(progress);
        } else if (message.type === 'result') {
          finish(true);
          resolve(message.result as EngineTaskMap[K]['output']);
        } else {
          finish(true);
          reject(message.code === 'CANCELLED' ? new CancelledError() : new ModuleError('WORKER_FAILED', message.message));
        }
      };
      worker.onerror = (event) => {
        if (settled) {
          return;
        }
        finish(false);
        const detail = (event as { message?: string } | null)?.message ?? 'worker error';
        reject(new ModuleError('WORKER_FAILED', detail));
      };
      const payload = this.options.getLibraryPayload();
      worker.postMessage({ type: 'run', id, kind, input, libraries: this.options.scopePayload ? this.options.scopePayload(payload, input.project) : payload });
    });
    return {
      promise,
      cancel: () => {
        if (settled) {
          return;
        }
        try {
          worker.postMessage({ type: 'cancel', id });
        } catch {
          // The worker is already gone; the timer below settles the job.
        }
        killTimer = setTimeout(() => {
          if (settled) {
            return;
          }
          settled = true;
          this.pending.delete(worker);
          worker.onmessage = null;
          worker.onerror = null;
          this.busy.delete(worker);
          worker.terminate();
          rejectJob(new CancelledError());
        }, this.options.terminateGraceMs ?? 400);
      },
    };
  }

  private acquire(): WorkerLike | null {
    if (!this.options.workerFactory || this.workersUnavailable) {
      return null;
    }
    const idle = this.idle.pop();
    if (idle) {
      this.busy.add(idle);
      return idle;
    }
    try {
      const worker = this.options.workerFactory();
      this.busy.add(worker);
      return worker;
    } catch {
      this.workersUnavailable = true;
      return null;
    }
  }

  private runInThread<K extends EngineTaskKind>(
    kind: K,
    input: EngineTaskMap[K]['input'],
    onProgress?: (progress: EngineProgress) => void,
  ): EngineJob<EngineTaskMap[K]['output']> {
    const { context, handle } = createTaskContext({
      yieldIntervalMs: 12,
      onProgress: (done, total, phase) => {
        const progress: EngineProgress = { done, total };
        if (phase !== undefined) {
          progress.phase = phase;
        }
        onProgress?.(progress);
      },
    });
    const promise = Promise.resolve().then(() => runEngineTask(kind, input, this.options.getLibraries(), context));
    return { promise, cancel: () => handle.cancel() };
  }

  /** Terminates all workers. Running jobs are rejected by their own cancel path. */
  dispose(): void {
    this.disposed = true;
    for (const [worker, reject] of this.pending) {
      worker.onmessage = null;
      worker.onerror = null;
      reject(new ModuleError('DISPOSED', 'The engine client was disposed'));
    }
    this.pending.clear();
    for (const worker of [...this.idle, ...this.busy]) {
      worker.terminate();
    }
    this.idle.length = 0;
    this.busy.clear();
  }

  /** Number of live workers (idle + busy), for resource-cleanup checks. */
  get workerCount(): number {
    return this.idle.length + this.busy.size;
  }
}
