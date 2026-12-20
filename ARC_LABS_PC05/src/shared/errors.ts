/** Error states surfaced through the public API. */
export type ModuleErrorCode =
  | 'INVALID_DOCUMENT'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'UNKNOWN_SYMBOL'
  | 'UNKNOWN_FOOTPRINT'
  | 'UNKNOWN_COMPONENT'
  | 'INVALID_COMMAND'
  | 'LIMIT_EXCEEDED'
  | 'CANCELLED'
  | 'WORKER_FAILED'
  | 'WEBGL_UNAVAILABLE'
  | 'UNSAFE_PATH'
  | 'EXPORT_FAILED'
  | 'DISPOSED';

export class ModuleError extends Error {
  readonly code: ModuleErrorCode;
  readonly details?: unknown;

  constructor(code: ModuleErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ModuleError';
    this.code = code;
    this.details = details;
  }
}

export class CancelledError extends ModuleError {
  constructor(message = 'Operation cancelled') {
    super('CANCELLED', message);
    this.name = 'CancelledError';
  }
}

export function isCancelledError(error: unknown): boolean {
  return error instanceof ModuleError && error.code === 'CANCELLED';
}

/** One problem found while validating an imported document. */
export interface ValidationIssue {
  /** JSON-pointer-like path, for example "pcb.tracks[3].width". */
  path: string;
  message: string;
}

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  issues: ValidationIssue[];
}

/**
 * Cooperative cancellation + progress hook shared by long running engines
 * (autorouter, DRC, zone fill). `checkpoint` may yield to the event loop so a
 * worker can receive a cancel message; it throws CancelledError once cancelled.
 */
export interface TaskContext {
  isCancelled(): boolean;
  reportProgress(done: number, total: number, phase?: string): void;
  checkpoint(): Promise<void>;
}

export const NULL_TASK_CONTEXT: TaskContext = {
  isCancelled: () => false,
  reportProgress: () => undefined,
  checkpoint: () => Promise.resolve(),
};

export interface CancellationHandle {
  cancel(): void;
  readonly cancelled: boolean;
}

/**
 * Creates a TaskContext that yields to the event loop at most every
 * `yieldIntervalMs`, which keeps both the UI thread and worker message queues responsive.
 */
export function createTaskContext(options: {
  onProgress?: (done: number, total: number, phase?: string) => void;
  yieldIntervalMs?: number;
}): { context: TaskContext; handle: CancellationHandle } {
  let cancelled = false;
  let lastYield = Date.now();
  const interval = options.yieldIntervalMs ?? 16;
  const handle: CancellationHandle = {
    cancel: () => {
      cancelled = true;
    },
    get cancelled() {
      return cancelled;
    },
  };
  const context: TaskContext = {
    isCancelled: () => cancelled,
    reportProgress: (done, total, phase) => {
      options.onProgress?.(done, total, phase);
    },
    checkpoint: async () => {
      if (cancelled) {
        throw new CancelledError();
      }
      const now = Date.now();
      if (now - lastYield >= interval) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
        lastYield = Date.now();
        if (cancelled) {
          throw new CancelledError();
        }
      }
    },
  };
  return { context, handle };
}
