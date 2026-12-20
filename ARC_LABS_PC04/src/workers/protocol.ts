/**
 * İşçi iş parçacığı ileti protokolü (ana iş parçacığı <-> simülasyon işçisi).
 * Tüm iletiler yapılandırılmış kopyalanabilir düz veridir; dalga biçimi
 * arabellekleri kopyasız aktarılır (transferable).
 */

import type { LoadResult, NetlistSummary, ValidationResult } from '../engine/engine.ts';
import type { Locale } from '../locales/index.ts';
import type {
  Id,
  NumericalOptions,
  ParameterMap,
  SimulationLimits,
  SimulationProgress,
  SimulationRequest,
  SimulationResult,
} from '../shared/types.ts';

export const WORKER_PROTOCOL_VERSION = 1;

export interface WorkerInitOptions {
  locale?: Locale;
  numerical?: Partial<NumericalOptions>;
  limits?: Partial<SimulationLimits>;
  sliceMs?: number;
  definitions?: unknown;
}

export type WorkerRequest =
  | { type: 'init'; requestId: number; options?: WorkerInitOptions }
  | { type: 'loadProject'; requestId: number; snapshot: unknown }
  | { type: 'registerDefinitions'; requestId: number; definitions: unknown }
  | { type: 'validate'; requestId: number; snapshot?: unknown }
  | { type: 'buildNetlist'; requestId: number }
  | { type: 'start'; requestId: number; simulationKey: string; request: SimulationRequest }
  | { type: 'control'; simulationKey: string; action: 'pause' | 'resume' | 'cancel' }
  | { type: 'setComponentState'; componentId: Id; state: ParameterMap; simulationKey?: string }
  | { type: 'reset'; requestId: number }
  | { type: 'ping'; requestId: number }
  | { type: 'dispose'; requestId: number };

export interface WorkerErrorInfo {
  name: string;
  message: string;
}

export type WorkerResponse =
  | { type: 'ready'; protocol: number }
  | { type: 'response'; requestId: number; ok: true; value: unknown }
  | { type: 'response'; requestId: number; ok: false; error: WorkerErrorInfo }
  | { type: 'progress'; simulationKey: string; progress: SimulationProgress }
  | { type: 'result'; simulationKey: string; result: SimulationResult };

/** İstek türü -> yanıt değeri eşlemesi (istemci tarafı tip güvenliği için). */
export interface WorkerResponseValues {
  init: { protocol: number };
  loadProject: LoadResult;
  registerDefinitions: null;
  validate: ValidationResult;
  buildNetlist: NetlistSummary;
  start: { simulationId: Id };
  reset: null;
  ping: { activeSimulations: number };
  dispose: null;
}
