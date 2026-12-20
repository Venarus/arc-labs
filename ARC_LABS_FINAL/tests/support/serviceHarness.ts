/**
 * The simulation service of the application in a test process: the worker host of
 * @notreda/simulation runs in this process behind the same message protocol, with a delivery
 * delay that stands in for the worker thread. Everything else is the code the application runs.
 */
import { createWorkerHost, SimulationWorkerClient, type WorkerLike } from '@notreda/simulation';
import type { ModuleContext } from '@notreda/core/src/integration/moduleTypes';
import type { SimulationObserver, SimulationSession, SimulationSessionState } from '@notreda/core/src/integration/moduleApis';
import type { SimulationAnalysis, SimulationResult } from '@notreda/shared';
import type { SimulationService, SimulationWorkers } from '../../apps/desktop/src/integration/simulation/service';
import type { Lab } from './lab';

export interface Transport {
  workers: SimulationWorkers;
  /** Engines created so far: more than one means a worker was replaced. */
  created(): number;
  /** The engine stops reading its messages (a worker that hangs). */
  deafen(value: boolean): void;
}

/** The worker host of the engine behind the worker message protocol, in this process. */
export function loopbackTransport(latencyMs: number): Transport {
  let created = 0;
  let deaf = false;
  const createWorker = (): WorkerLike => {
    created += 1;
    const listeners = new Set<(data: unknown) => void>();
    let terminated = false;
    const toClient = (message: unknown): void => {
      setTimeout(() => {
        if (!terminated) for (const listener of [...listeners]) listener(message);
      }, latencyMs);
    };
    const host = createWorkerHost({ post: (message) => toClient(message) });
    toClient({ type: 'ready', protocol: 1 });
    return {
      postMessage: (message) => {
        const copy = structuredClone(message);
        setTimeout(() => {
          if (!terminated && !deaf) host.handle(copy);
        }, latencyMs);
      },
      onMessage: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onError: () => () => undefined,
      terminate: () => {
        terminated = true;
        // Ends the jobs of the engine, as the end of a worker thread would.
        host.handle({ type: 'dispose', requestId: 0 });
      },
    };
  };
  return {
    workers: {
      createClient: (locale) => new SimulationWorkerClient(createWorker(), { locale, sliceMs: 4 }),
      createInstrumentWorker: () => {
        throw new Error('The multimeter worker is not part of this test');
      },
    },
    created: () => created,
    deafen: (value) => {
      deaf = value;
    },
  };
}

export function contextFor(lab: Lab): ModuleContext {
  const logger = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
  return {
    moduleId: '@notreda/simulation',
    host: { name: 'test', version: '0.0.0-test', contractVersion: '1.0.0' },
    project: {
      getDocument: () => lab.session.getDocument(),
      subscribe: (listener: (document: ReturnType<typeof lab.session.getDocument>) => void) => lab.session.subscribe(() => listener(lab.session.getDocument())),
      dispatch: (command: Parameters<typeof lab.session.dispatch>[0]) => lab.session.dispatch(command),
      undo: () => lab.session.undo(),
      redo: () => lab.session.redo(),
    },
    definitions: { resolve: (definitionId: string) => lab.library.resolver(definitionId), list: () => [], subscribe: () => () => undefined },
    logger,
    locale: { getLanguage: () => 'tr', subscribe: () => () => undefined },
    assets: { resolveUrl: (relativePath: string) => relativePath },
  } as unknown as ModuleContext;
}

export interface Run {
  session: SimulationSession;
  results: SimulationResult[];
  states: SimulationSessionState[];
  errors: { code: string; message: string }[];
  waitForResult(condition: (result: SimulationResult) => boolean, timeoutMs?: number): Promise<SimulationResult>;
  waitForState(state: SimulationSessionState, timeoutMs?: number): Promise<void>;
}

export function start(service: SimulationService, lab: Lab, analysis: SimulationAnalysis): Run {
  const results: SimulationResult[] = [];
  const states: SimulationSessionState[] = [];
  const errors: { code: string; message: string }[] = [];
  const watchers = new Set<() => void>();
  const notify = (): void => {
    for (const watcher of [...watchers]) watcher();
  };
  const observer: SimulationObserver = {
    onStateChange: (state) => {
      states.push(state);
      notify();
    },
    onResult: (result) => {
      results.push(result);
      notify();
    },
    onError: (error) => {
      errors.push(error);
      notify();
    },
  };
  const until = <T>(probe: () => T | undefined, describe: () => string, timeoutMs: number): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const check = (): boolean => {
        const value = probe();
        if (value === undefined) return false;
        clearTimeout(timer);
        watchers.delete(check);
        resolve(value);
        return true;
      };
      const timer = setTimeout(() => {
        watchers.delete(check);
        reject(new Error(`Timed out after ${timeoutMs} ms: ${describe()}`));
      }, timeoutMs);
      if (!check()) watchers.add(check);
    });
  const session = service.start(lab.request(analysis), observer);
  return {
    session,
    results,
    states,
    errors,
    waitForResult: (condition, timeoutMs = 15_000) =>
      until(
        () => {
          const last = results.at(-1);
          return last !== undefined && condition(last) ? last : undefined;
        },
        () => `${results.length} results, states ${states.join(',')}, errors ${errors.map((error) => error.message).join(' | ')}, last diagnostics ${results.at(-1)?.diagnostics.map((entry) => entry.code).join(',')}`,
        timeoutMs,
      ),
    waitForState: (state, timeoutMs = 15_000) =>
      until(
        () => (states.at(-1) === state || (state === 'failed' && errors.length > 0) ? true : undefined),
        () => `states ${states.join(',')}, errors ${errors.map((error) => error.message).join(' | ')}`,
        timeoutMs,
      ).then(() => undefined),
  };
}
