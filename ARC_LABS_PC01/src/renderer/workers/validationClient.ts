import type { ProjectValidationReport } from '../../core/validation/projectValidator';
import type { ComponentDefinition, Project } from '../../shared/contract/types';
import type { ValidationRequest, ValidationResponse } from './validation.worker';

const IDLE_TIMEOUT_MS = 30_000;

let worker: Worker | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;
const pending = new Map<number, { resolve: (value: { report: ProjectValidationReport; durationMs: number }) => void; reject: (error: Error) => void }>();

function releaseWorker(): void {
  worker?.terminate();
  worker = null;
}

function failAll(message: string): void {
  for (const request of pending.values()) request.reject(new Error(message));
  pending.clear();
  releaseWorker();
}

function ensureWorker(): Worker {
  if (worker) return worker;
  // Created lazily; the bundler emits the worker as a separate chunk.
  const created = new Worker(new URL('./validation.worker.ts', import.meta.url), { type: 'module', name: 'notreda-validation' });
  created.addEventListener('message', (event: MessageEvent<ValidationResponse>) => {
    const request = pending.get(event.data.id);
    if (!request) return;
    pending.delete(event.data.id);
    if (event.data.report) request.resolve({ report: event.data.report, durationMs: event.data.durationMs ?? 0 });
    else request.reject(new Error(event.data.error ?? 'Validation failed'));
    if (pending.size === 0) {
      clearTimeout(idleTimer);
      // The worker is released after a period of inactivity so it does not hold memory.
      idleTimer = setTimeout(releaseWorker, IDLE_TIMEOUT_MS);
    }
  });
  created.addEventListener('error', (event) => failAll(event.message || 'The validation worker failed'));
  worker = created;
  return created;
}

/** Validates a project in a background thread and resolves with the report and the measured duration. */
export function validateInWorker(
  document: Project,
  libraryDefinitions: readonly ComponentDefinition[],
): Promise<{ report: ProjectValidationReport; durationMs: number }> {
  return new Promise((resolve, reject) => {
    clearTimeout(idleTimer);
    const id = nextId;
    nextId += 1;
    pending.set(id, { resolve, reject });
    const request: ValidationRequest = { id, document, libraryDefinitions: [...libraryDefinitions] };
    try {
      ensureWorker().postMessage(request);
    } catch (error) {
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
