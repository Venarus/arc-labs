/**
 * Analiz hazırlama: istek + proje anlık görüntüsü -> adım adım yürütülebilir analiz.
 * Motor cephesi (engine.ts) yürütmeyi, duraklatmayı ve sonuç zarfını yönetir;
 * buradaki kod yalnızca analiz türüne özgü kurulumu ve çıktı toplamayı yapar.
 */

import { AcSweepRun } from '../analysis/ac/acAnalysis.ts';
import { DcSweepRun, convergenceFromSystem } from '../analysis/dc/dcAnalysis.ts';
import { createSystem, solveOperatingPoint } from '../analysis/dc/operatingPoint.ts';
import { buildSnapshot } from '../analysis/results.ts';
import type { SolutionSnapshot } from '../analysis/results.ts';
import type { AnalysisRun } from '../analysis/run.ts';
import { TransientRun } from '../analysis/transient/transientAnalysis.ts';
import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import { DigitalRun } from '../digital/digitalAnalysis.ts';
import type { ModelRegistry } from '../models/registry.ts';
import { compileMixedProject } from '../mixed-signal/index.ts';
import type { MixedSignalLayer } from '../mixed-signal/index.ts';
import { NetlistError } from '../netlist/builder.ts';
import type { CompiledCircuit } from '../netlist/builder.ts';
import type {
  AnalysisType,
  ComponentDefinition,
  ConvergenceInfo,
  FrequencyResponse,
  Id,
  LogicSymbol,
  NumericalOptions,
  ParameterMap,
  PerformanceInfo,
  Project,
  SimulationLimits,
  SimulationRequest,
  SweepResult,
  WaveformSet,
} from '../shared/types.ts';
import type { AnalogSystem } from '../solver/analogSystem.ts';

export interface AnalysisContext {
  project: Project;
  registry: ModelRegistry;
  definitions: readonly ComponentDefinition[];
  numerical: NumericalOptions;
  limits: SimulationLimits;
  diagnostics: DiagnosticCollector;
}

export interface AnalysisOutcome {
  ok: boolean;
  convergence: ConvergenceInfo;
  snapshot: SolutionSnapshot | null;
  simulationTime: number;
  waveforms?: WaveformSet;
  frequencyResponse?: FrequencyResponse;
  sweep?: SweepResult;
  digitalNodeLevels?: Record<Id, LogicSymbol>;
}

export interface PreparedAnalysis {
  analysis: AnalysisType;
  run: AnalysisRun;
  compiled: CompiledCircuit | null;
  performance: PerformanceInfo;
  /** Analiz çıktısını toplar (tamamlanmış, iptal edilmiş veya başarısız olabilir). */
  collect(): AnalysisOutcome;
  /** Çalışan analize etkileşimli durum değişikliği iletir (destekleniyorsa). */
  queueStateChange?(componentId: Id, state: ParameterMap): void;
  /** Canlı görselleştirme için anlık çözüm (destekleniyorsa). */
  liveSnapshot?(componentIds?: readonly Id[]): SolutionSnapshot | null;
}

const NO_CONVERGENCE: ConvergenceInfo = {
  converged: false,
  iterations: 0,
  residualNorm: Number.NaN,
  maxDelta: Number.NaN,
  method: 'none',
  solver: 'none',
  unknowns: 0,
};

/** Hemen biten (başarısız) analiz: derleme hatalarında kullanılır. */
class FailedRun implements AnalysisRun {
  readonly done = true;
  readonly failed = true;
  readonly fraction = 0;
  readonly simulationTime = 0;
  readonly steps = 0;
  step(): void {
    /* yapılacak iş yok */
  }
}

/** Tek adımlı DC çalışma noktası analizi. */
class DcRun implements AnalysisRun {
  done = false;
  failed = false;
  fraction = 0;
  readonly simulationTime = 0;
  steps = 0;
  convergence: ConvergenceInfo;
  snapshot: SolutionSnapshot | null = null;
  readonly system: AnalogSystem;
  private readonly compiled: CompiledCircuit;
  private readonly diagnostics: DiagnosticCollector;

  constructor(compiled: CompiledCircuit, numerical: NumericalOptions, diagnostics: DiagnosticCollector) {
    this.compiled = compiled;
    this.diagnostics = diagnostics;
    this.system = createSystem(compiled.circuit, numerical, diagnostics);
    this.convergence = convergenceFromSystem(this.system, false, 'none', 0, Number.NaN, Number.NaN);
  }

  step(): void {
    if (this.done) return;
    const op = solveOperatingPoint(this.system, this.diagnostics);
    this.convergence = convergenceFromSystem(
      this.system,
      op.converged,
      op.method,
      op.iterations,
      op.residualNorm,
      op.maxDelta,
    );
    if (op.converged) {
      this.snapshot = buildSnapshot(this.compiled, this.system.x, 0, { diagnostics: this.diagnostics });
    } else {
      this.failed = true;
    }
    this.steps = 1;
    this.fraction = 1;
    this.done = true;
  }
}

function emptyPerformance(): PerformanceInfo {
  return { buildMs: 0, solveMs: 0, totalMs: 0, unknowns: 0, nonzeros: 0, elementCount: 0, nodeCount: 0 };
}

function performanceOf(compiled: CompiledCircuit, system: AnalogSystem, buildMs: number): PerformanceInfo {
  return {
    buildMs,
    solveMs: 0,
    totalMs: 0,
    unknowns: system.n,
    nonzeros: system.real.nnz,
    elementCount: compiled.circuit.elements.length,
    nodeCount: compiled.circuit.nodeCount,
  };
}

function failed(analysis: AnalysisType, compiled: CompiledCircuit | null, buildMs: number): PreparedAnalysis {
  const performance = emptyPerformance();
  performance.buildMs = buildMs;
  return {
    analysis,
    run: new FailedRun(),
    compiled,
    performance,
    collect: () => ({ ok: false, convergence: { ...NO_CONVERGENCE }, snapshot: null, simulationTime: 0 }),
  };
}

export function prepareAnalysis(
  request: SimulationRequest,
  context: AnalysisContext,
  clock: () => number,
): PreparedAnalysis {
  const { diagnostics, numerical, limits } = context;
  const spec = request.analysis;
  const started = clock();

  if (spec.type === 'digital') {
    // Saf sayısal analiz: analog devre kurulmaz.
    let run: DigitalRun;
    try {
      const runOptions: ConstructorParameters<typeof DigitalRun>[2] = {
        registry: context.registry,
        definitions: context.definitions,
        limits,
        diagnostics,
        probes: request.probes,
      };
      run = new DigitalRun(context.project, spec, runOptions);
    } catch (error) {
      diagnostics.add('PROJECT_INVALID', { params: { detail: error instanceof Error ? error.message : String(error) } });
      return failed('digital', null, clock() - started);
    }
    const performance = emptyPerformance();
    performance.buildMs = clock() - started;
    performance.unknowns = run.kernel.signalCount;
    performance.nodeCount = run.kernel.signalCount;
    performance.elementCount = run.kernel.deviceCount;
    return {
      analysis: 'digital',
      run,
      compiled: null,
      performance,
      collect: () => {
        const output = run.output();
        return {
          ok: output.ok,
          convergence: output.convergence,
          snapshot: {
            nodeVoltages: {},
            branchCurrents: {},
            components: output.components,
            sources: [],
            totalPowerDissipated: 0,
            totalPowerDelivered: 0,
          },
          simulationTime: output.simulationTime,
          waveforms: output.waveforms,
          digitalNodeLevels: output.nodeLevels,
        };
      },
      queueStateChange: (componentId, state) => run.queueStateChange(componentId, state),
    };
  }

  const requiresOperatingPoint =
    spec.type === 'dc' ||
    spec.type === 'dc-sweep' ||
    spec.type === 'ac' ||
    ((spec.type === 'transient' || spec.type === 'mixed') && spec.startMode !== 'initial-conditions');

  let compiled: CompiledCircuit;
  let layer: MixedSignalLayer;
  try {
    const compileOptions: Parameters<typeof compileMixedProject>[1] = {
      registry: context.registry,
      definitions: context.definitions,
      numerical,
      limits,
      diagnostics,
      requiresOperatingPoint,
    };
    if (request.environment !== undefined) compileOptions.environment = request.environment;
    ({ compiled, layer } = compileMixedProject(context.project, compileOptions));
  } catch (error) {
    if (!(error instanceof NetlistError)) {
      diagnostics.add('PROJECT_INVALID', { params: { detail: error instanceof Error ? error.message : String(error) } });
    }
    return failed(spec.type, null, clock() - started);
  }
  const buildMs = clock() - started;
  if (diagnostics.hasErrors()) return failed(spec.type, compiled, buildMs);

  try {
    switch (spec.type) {
      case 'dc': {
        const run = new DcRun(compiled, numerical, diagnostics);
        return {
          analysis: 'dc',
          run,
          compiled,
          performance: performanceOf(compiled, run.system, buildMs),
          collect: () => ({
            ok: run.done && !run.failed,
            convergence: run.convergence,
            snapshot: run.snapshot,
            simulationTime: 0,
          }),
        };
      }
      case 'dc-sweep': {
        const run = new DcSweepRun(compiled, spec, numerical, limits, request.probes, diagnostics);
        return {
          analysis: 'dc-sweep',
          run,
          compiled,
          performance: performanceOf(compiled, run.system, buildMs),
          collect: () => {
            const output = run.output();
            const outcome: AnalysisOutcome = {
              ok: output.ok,
              convergence: output.convergence,
              snapshot: output.snapshot,
              simulationTime: 0,
            };
            if (output.sweep !== null) outcome.sweep = output.sweep;
            return outcome;
          },
        };
      }
      case 'ac': {
        const run = new AcSweepRun(compiled, spec, numerical, limits, request.probes, diagnostics);
        return {
          analysis: 'ac',
          run,
          compiled,
          performance: performanceOf(compiled, run.system, buildMs),
          collect: () => {
            const output = run.output();
            const outcome: AnalysisOutcome = {
              ok: output.ok,
              convergence: output.convergence,
              snapshot: output.snapshot,
              simulationTime: 0,
            };
            if (output.frequencyResponse !== null) outcome.frequencyResponse = output.frequencyResponse;
            return outcome;
          },
        };
      }
      case 'transient':
      case 'mixed': {
        const mixed = layer.componentCount > 0;
        const run = new TransientRun(compiled, spec, numerical, limits, request.probes, diagnostics, mixed ? { coSimulator: layer } : {});
        return {
          analysis: mixed ? 'mixed' : 'transient',
          run,
          compiled,
          performance: performanceOf(compiled, run.system, buildMs),
          collect: () => {
            const output = run.output();
            const outcome: AnalysisOutcome = {
              ok: output.ok,
              convergence: output.convergence,
              snapshot: output.snapshot,
              simulationTime: output.simulationTime,
            };
            if (output.waveforms !== null) outcome.waveforms = output.waveforms;
            return outcome;
          },
          queueStateChange: (componentId, state) => run.queueStateChange(componentId, state),
          liveSnapshot: (componentIds) =>
            run.steps > 0 && !run.failed
              ? buildSnapshot(compiled, run.system.x, run.simulationTime, componentIds ? { componentIds } : {})
              : null,
        };
      }
      default: {
        diagnostics.add('REQUEST_INVALID', {
          params: { detail: `bilinmeyen analiz türü: ${String((spec as { type?: unknown }).type)}` },
        });
        return failed('dc', compiled, buildMs);
      }
    }
  } catch (error) {
    // Eleman kurulumu sırasında beklenmeyen hata (ör. geçersiz kontrol kaynağı başvurusu).
    diagnostics.add('PROJECT_INVALID', { params: { detail: error instanceof Error ? error.message : String(error) } });
    return failed(spec.type, compiled, buildMs);
  }
}
