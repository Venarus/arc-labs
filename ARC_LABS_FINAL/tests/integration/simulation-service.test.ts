/**
 * The simulation service of the application under the conditions that used to make it fail
 * now and then: runs started and stopped again and again, edits that arrive while the engine is
 * still loading the previous circuit, and an engine that stops answering.
 *
 * The service is the one the application runs (apps/desktop/src/integration/simulation/service).
 * The only substitution is the transport: the worker host of @notreda/simulation runs in this
 * process behind the same message protocol, with a delivery delay that stands in for the worker
 * thread. Circuits are built with the real library and the core's project session.
 */
import { createWorkerHost, SimulationWorkerClient, type WorkerLike } from '@notreda/simulation';
import type { ModuleContext } from '@notreda/core/src/integration/moduleTypes';
import type { SimulationObserver, SimulationSession, SimulationSessionState } from '@notreda/core/src/integration/moduleApis';
import type { SimulationAnalysis, SimulationResult } from '@notreda/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { SimulationService, type SimulationWorkers } from '../../apps/desktop/src/integration/simulation/service';
import { diodeLoopCurrent, relativeError } from '../support/analytic';
import { buildReferenceCircuit } from '../support/circuits';
import type { Lab } from '../support/lab';

const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };
/** Battery (1.7 Ω) + closed button (0.1 Ω) + 330 Ω. */
const LED_CURRENT = diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED);

interface Transport {
  workers: SimulationWorkers;
  /** Engines created so far: more than one means a worker was replaced. */
  created(): number;
  /** The engine stops reading its messages (a worker that hangs). */
  deafen(value: boolean): void;
}

/** The worker host of the engine behind the worker message protocol, in this process. */
function loopbackTransport(latencyMs: number): Transport {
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

function contextFor(lab: Lab): ModuleContext {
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

interface Run {
  session: SimulationSession;
  results: SimulationResult[];
  states: SimulationSessionState[];
  errors: { code: string; message: string }[];
  waitForResult(condition: (result: SimulationResult) => boolean, timeoutMs?: number): Promise<SimulationResult>;
  waitForState(state: SimulationSessionState, timeoutMs?: number): Promise<void>;
}

function start(service: SimulationService, lab: Lab, analysis: SimulationAnalysis): Run {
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

const LIVE: SimulationAnalysis = { type: 'interactive', timeStep: 1e-4 };
const DC: SimulationAnalysis = { type: 'dc-operating-point' };

function ledCurrent(lab: Lab, result: SimulationResult): number {
  const pin = lab.pin('D1.anode');
  const entry = result.pinCurrents.find((candidate) => candidate.pin.componentId === pin.componentId && candidate.pin.pinId === pin.pinId);
  return entry?.values.at(-1) ?? Number.NaN;
}
const lit = (lab: Lab) => (result: SimulationResult): boolean => result.status === 'completed' && relativeError(ledCurrent(lab, result), LED_CURRENT) < 2e-3;
const dark = (lab: Lab) => (result: SimulationResult): boolean => result.status === 'completed' && Math.abs(ledCurrent(lab, result)) < 1e-6;

describe('simulation service: repeated and overlapping runs', () => {
  const services: SimulationService[] = [];
  const serviceFor = (lab: Lab, transport: Transport, options?: ConstructorParameters<typeof SimulationService>[2]): SimulationService => {
    const service = new SimulationService(contextFor(lab), transport.workers, options);
    services.push(service);
    return service;
  };
  afterEach(() => {
    for (const service of services.splice(0)) service.dispose();
  });

  it('runs the same circuit fifty times in a row with the same result', async () => {
    const lab = await buildReferenceCircuit('Tekrarlı çalıştırma');
    lab.setParameter('SW1', 'pressed', true);
    const transport = loopbackTransport(1);
    const service = serviceFor(lab, transport);
    const currents: number[] = [];
    for (let index = 0; index < 50; index++) {
      const run = start(service, lab, DC);
      await run.waitForState('completed');
      expect(run.errors).toEqual([]);
      const result = run.results.at(-1) as SimulationResult;
      expect(result.status).toBe('completed');
      currents.push(ledCurrent(lab, result));
    }
    expect(new Set(currents).size).toBe(1);
    expect(relativeError(currents[0] as number, LED_CURRENT)).toBeLessThan(1e-3);
    // One engine served every run: no worker had to be replaced.
    expect(transport.created()).toBe(1);
  }, 60_000);

  it('starts and stops a live simulation thirty times without restarting the engine', async () => {
    const lab = await buildReferenceCircuit('Canlı başlat / durdur');
    lab.setParameter('SW1', 'pressed', true);
    const transport = loopbackTransport(2);
    const service = serviceFor(lab, transport);
    for (let index = 0; index < 30; index++) {
      const run = start(service, lab, LIVE);
      await run.waitForResult(lit(lab));
      expect(run.session.getState()).toBe('running');
      run.session.stop();
      await run.waitForState('stopped');
      expect(run.errors, `cycle ${index + 1}`).toEqual([]);
      expect(run.results.at(-1)?.status, `cycle ${index + 1}`).toBe('cancelled');
      expect(service.store.getState().status).toBe('stopped');
    }
    expect(transport.created()).toBe(1);
  }, 120_000);

  it('a new run replaces a run that is still starting, and only the new one reports', async () => {
    const lab = await buildReferenceCircuit('Üst üste başlatma');
    lab.setParameter('SW1', 'pressed', true);
    const service = serviceFor(lab, loopbackTransport(10));
    const first = start(service, lab, LIVE);
    const second = start(service, lab, LIVE);
    await second.waitForResult(lit(lab));
    expect(first.results).toEqual([]);
    expect(first.errors).toEqual([]);
    second.session.stop();
    await second.waitForState('stopped');
  }, 30_000);

  it('takes over an edit that arrives while the engine is still loading the circuit', async () => {
    const lab = await buildReferenceCircuit('Yükleme sırasında düzenleme');
    const service = serviceFor(lab, loopbackTransport(25));
    const run = start(service, lab, LIVE);
    // The run is "starting": the engine has not answered yet. The button is pressed now.
    expect(service.store.getState().status).toBe('starting');
    lab.setParameter('SW1', 'pressed', true);
    const state = await run.waitForResult(lit(lab));
    expect(state.componentStates?.find((entry) => entry.componentId === lab.component('SW1').id)?.quantities.closed).toBe(true);
    run.session.stop();
    await run.waitForState('stopped');
    expect(run.errors).toEqual([]);
  }, 30_000);

  it('ends with the circuit of the last edit when edits follow each other faster than the engine restarts', async () => {
    const lab = await buildReferenceCircuit('Art arda düzenleme');
    lab.setParameter('SW1', 'pressed', true);
    const service = serviceFor(lab, loopbackTransport(15));
    const run = start(service, lab, LIVE);
    await run.waitForResult(lit(lab));

    // A part is pulled out of the board and seated again: two changes of the netlist in a row,
    // the second while the engine is restarting for the first.
    const contact = lab.project.wires.find((wire) => wire.kind === 'contact' && wire.from.componentId === lab.component('R1').id && wire.from.pinId === '2');
    expect(contact).toBeDefined();
    lab.session.dispatch({ type: 'connectivity/remove-wire', wireId: (contact as { id: string }).id });
    lab.plug('R1.2', 'BB1.d12');
    await run.waitForResult(lit(lab));

    // Removed and left out: the LED must go dark, not keep the current of the previous circuit.
    const again = lab.project.wires.find((wire) => wire.kind === 'contact' && wire.from.componentId === lab.component('R1').id && wire.from.pinId === '2');
    lab.session.dispatch({ type: 'connectivity/remove-wire', wireId: (again as { id: string }).id });
    lab.setParameter('SW1', 'pressed', false);
    lab.setParameter('SW1', 'pressed', true);
    await run.waitForResult(dark(lab));
    expect(service.store.getState().outdated).toBe(false);
    run.session.stop();
    await run.waitForState('stopped');
    expect(run.errors).toEqual([]);
  }, 40_000);

  it('follows forty random edits of a running circuit and shows the state of the last one', async () => {
    const lab = await buildReferenceCircuit('Rastgele düzenleme');
    const service = serviceFor(lab, loopbackTransport(6));
    const run = start(service, lab, LIVE);
    await run.waitForResult(dark(lab));
    // A fixed sequence (linear congruential generator): the test is the same on every run.
    let seed = 20261210;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let pressed = false;
    let seated = true;
    for (let index = 0; index < 40; index++) {
      if (random() < 0.6) {
        pressed = !pressed;
        lab.setParameter('SW1', 'pressed', pressed);
      } else if (seated) {
        const contact = lab.project.wires.find((wire) => wire.kind === 'contact' && wire.from.componentId === lab.component('D1').id && wire.from.pinId === 'cathode');
        lab.session.dispatch({ type: 'connectivity/remove-wire', wireId: (contact as { id: string }).id });
        seated = false;
      } else {
        lab.plug('D1.cathode', 'BB1.e20');
        seated = true;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.floor(random() * 12)));
    }
    await run.waitForResult(pressed && seated ? lit(lab) : dark(lab));
    expect(run.errors).toEqual([]);
    expect(run.states).not.toContain('failed');
    run.session.stop();
    await run.waitForState('stopped');
  }, 60_000);

  it('replaces an engine that does not answer a stop request and runs again afterwards', async () => {
    const lab = await buildReferenceCircuit('Yanıt vermeyen motor');
    lab.setParameter('SW1', 'pressed', true);
    const transport = loopbackTransport(2);
    const service = serviceFor(lab, transport, { stopTimeoutMs: 250 });
    const run = start(service, lab, LIVE);
    await run.waitForResult(lit(lab));
    transport.deafen(true);
    run.session.stop();
    await run.waitForState('stopped');
    const final = run.results.at(-1) as SimulationResult;
    expect(final.status).toBe('cancelled');
    expect(final.diagnostics.map((entry) => entry.code)).toContain('SIMULATION_STOP_TIMEOUT');
    expect(final.diagnostics[0]?.message).toMatch(/durdurma isteğine yanıt vermedi/);

    transport.deafen(false);
    const next = start(service, lab, DC);
    await next.waitForState('completed');
    expect(relativeError(ledCurrent(lab, next.results.at(-1) as SimulationResult), LED_CURRENT)).toBeLessThan(1e-3);
    expect(transport.created()).toBe(2);
  }, 30_000);

  it('reports an engine that never accepts the circuit, in Turkish, and recovers', async () => {
    const lab = await buildReferenceCircuit('Yüklenmeyen devre');
    lab.setParameter('SW1', 'pressed', true);
    const transport = loopbackTransport(2);
    const service = serviceFor(lab, transport, { loadTimeoutMs: 300 });
    transport.deafen(true);
    const run = start(service, lab, DC);
    await run.waitForState('failed');
    expect(run.errors).toHaveLength(1);
    expect(run.errors[0]?.code).toBe('SIMULATION_TIMEOUT');
    expect(run.errors[0]?.message).toMatch(/Simülasyon motoru .* yanıt vermedi/);
    expect(service.store.getState().status).toBe('failed');

    transport.deafen(false);
    const next = start(service, lab, DC);
    await next.waitForState('completed');
    expect(next.errors).toEqual([]);
    expect(relativeError(ledCurrent(lab, next.results.at(-1) as SimulationResult), LED_CURRENT)).toBeLessThan(1e-3);
  }, 30_000);
});
