/**
 * Multimeter measurements off the interface thread.
 *
 * The multimeter of @notreda/simulation connects itself to a copy of the circuit (input
 * resistance, shunt or test source) and solves it with an engine of its own. That takes a few
 * milliseconds for a small circuit and much longer for an AC reading of a large one, so it runs
 * here, in a worker owned by the application.
 */
import { measureWithMultimeter, type EnvironmentInputs, type MultimeterConfig, type MultimeterReading, type NumericalOptions, type Project } from '@notreda/simulation';

export interface MeasureRequest {
  id: number;
  project: Project;
  config: MultimeterConfig;
  locale: 'tr' | 'en';
  /** Numerical options of the simulation the reading belongs to (temperature, tolerances). */
  numerical?: Partial<NumericalOptions>;
  /** Inputs of sensors (light, temperature, distance). */
  environment?: EnvironmentInputs;
}

/** A reading without the full simulation result it was taken from (the interface needs the reading only). */
export type MeasuredReading = Omit<MultimeterReading, 'simulation'>;

export type MeasureResponse = { id: number; ok: true; reading: MeasuredReading } | { id: number; ok: false; message: string };

interface WorkerScope {
  postMessage(message: MeasureResponse): void;
  addEventListener(type: 'message', listener: (event: { data: MeasureRequest }) => void): void;
}

const scope = globalThis as unknown as WorkerScope;

scope.addEventListener('message', (event) => {
  const { id, project, config, locale, numerical, environment } = event.data;
  measureWithMultimeter(project, config, { locale, ...(numerical ? { engine: { numerical } } : {}), ...(environment ? { environment } : {}) })
    .then((reading) => {
      const { simulation: _simulation, ...rest } = reading;
      scope.postMessage({ id, ok: true, reading: rest });
    })
    .catch((error: unknown) => {
      scope.postMessage({ id, ok: false, message: error instanceof Error ? error.message : String(error) });
    });
});
