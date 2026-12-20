/**
 * The workers of the simulation service in the application: the engine of @notreda/simulation
 * and the multimeter run in browser workers, so that the interface never waits for a solution.
 *
 * Kept apart from service.ts so that the service itself has no dependency on a browser: the
 * cross-module tests run the same service with hosts in their own process.
 */
import { fromWebWorker, SimulationWorkerClient } from '@notreda/simulation';
import SimulationWorker from '@notreda/simulation/worker?worker';
import InstrumentWorker from './instrument.worker?worker';
import type { SimulationWorkers } from './service';

export const browserWorkers: SimulationWorkers = {
  createClient: (locale) => new SimulationWorkerClient(fromWebWorker(new SimulationWorker()), { locale }),
  createInstrumentWorker: () => new InstrumentWorker(),
};
