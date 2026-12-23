/**
 * DC analizi: çalışma noktası ve kaynak taraması.
 */

import type { DiagnosticCollector } from '../../diagnostics/collector.ts';
import type { CompiledCircuit } from '../../netlist/builder.ts';
import type {
  ConvergenceInfo,
  DcSweepAnalysisSpec,
  NumericalOptions,
  ProbeRequest,
  SimulationLimits,
  SweepResult,
  Waveform,
} from '../../shared/types.ts';
import type { AnalogSystem } from '../../solver/analogSystem.ts';
import type { AnalogElement } from '../../solver/circuit.ts';
import { resolveProbes } from '../probes.ts';
import type { ResolvedProbe } from '../probes.ts';
import { buildSnapshot } from '../results.ts';
import type { SolutionSnapshot } from '../results.ts';
import { runToCompletion } from '../run.ts';
import type { AnalysisRun } from '../run.ts';
import { createSystem, solveOperatingPoint } from './operatingPoint.ts';

export interface DcAnalysisOutput {
  ok: boolean;
  system: AnalogSystem;
  convergence: ConvergenceInfo;
  snapshot: SolutionSnapshot | null;
}

export function convergenceFromSystem(
  system: AnalogSystem,
  converged: boolean,
  method: ConvergenceInfo['method'],
  iterations: number,
  residualNorm: number,
  maxDelta: number,
): ConvergenceInfo {
  return {
    converged,
    iterations,
    residualNorm: Number.isFinite(residualNorm) ? residualNorm : Number.NaN,
    maxDelta: Number.isFinite(maxDelta) ? maxDelta : Number.NaN,
    method,
    solver: system.backend,
    unknowns: system.n,
    factorizations: system.real.stats.factorizations + system.real.stats.refactorizations,
  };
}

/** DC çalışma noktası analizi. */
export function runDcAnalysis(
  compiled: CompiledCircuit,
  options: NumericalOptions,
  diagnostics: DiagnosticCollector,
): DcAnalysisOutput {
  const system = createSystem(compiled.circuit, options, diagnostics);
  const op = solveOperatingPoint(system, diagnostics);
  const convergence = convergenceFromSystem(
    system,
    op.converged,
    op.method,
    op.iterations,
    op.residualNorm,
    op.maxDelta,
  );
  if (!op.converged) return { ok: false, system, convergence, snapshot: null };
  const snapshot = buildSnapshot(compiled, system.x, 0, { diagnostics });
  return { ok: true, system, convergence, snapshot };
}

export interface DcSweepOutput {
  ok: boolean;
  system: AnalogSystem;
  convergence: ConvergenceInfo;
  sweep: SweepResult | null;
  /** Son tarama noktasının anlık görüntüsü. */
  snapshot: SolutionSnapshot | null;
  completedPoints: number;
}

/**
 * Bağımsız kaynak değerini tarayarak DC transfer eğrisi üretir.
 * Süreklilik yöntemi: her nokta önceki çözümü başlangıç tahmini olarak kullanır.
 */
export class DcSweepRun implements AnalysisRun {
  done = false;
  failed = false;
  fraction = 0;
  readonly simulationTime = 0;
  steps = 0;
  readonly system: AnalogSystem;

  private readonly compiled: CompiledCircuit;
  private readonly spec: DcSweepAnalysisSpec;
  private readonly diagnostics: DiagnosticCollector;
  private sourceElement: AnalogElement | null = null;
  private probes: ResolvedProbe[] = [];
  private values = new Float64Array(0);
  private data: Float64Array[] = [];
  private iterations = 0;
  private residualNorm = 0;
  private maxDelta = 0;
  private method: ConvergenceInfo['method'] = 'linear';

  constructor(
    compiled: CompiledCircuit,
    spec: DcSweepAnalysisSpec,
    options: NumericalOptions,
    limits: SimulationLimits,
    probeRequests: readonly ProbeRequest[] | undefined,
    diagnostics: DiagnosticCollector,
  ) {
    this.compiled = compiled;
    this.spec = spec;
    this.diagnostics = diagnostics;
    this.system = createSystem(compiled.circuit, options, diagnostics);

    const component = compiled.components.get(spec.sourceComponentId);
    const sourceElement = component?.elements.find((element) => element.setSourceValue !== undefined);
    if (component === undefined || sourceElement === undefined) {
      diagnostics.add('REQUEST_INVALID', {
        params: { detail: `tarama kaynağı "${spec.sourceComponentId}" bağımsız bir kaynak değil.` },
        componentIds: [spec.sourceComponentId],
      });
      this.fail();
      return;
    }
    if (
      !Number.isFinite(spec.start) ||
      !Number.isFinite(spec.stop) ||
      !Number.isInteger(spec.points) ||
      spec.points < 2
    ) {
      diagnostics.add('REQUEST_INVALID', {
        params: { detail: 'tarama için sonlu başlangıç/bitiş değerleri ve en az 2 nokta gerekli.' },
      });
      this.fail();
      return;
    }
    if (spec.points > limits.maxSweepPoints) {
      diagnostics.add('LIMIT_EXCEEDED', {
        params: { limit: 'maxSweepPoints', value: spec.points, max: limits.maxSweepPoints },
      });
      this.fail();
      return;
    }
    this.sourceElement = sourceElement;
    this.probes = resolveProbes(compiled, probeRequests, diagnostics, limits.maxWaveformSignals);
    this.values = new Float64Array(spec.points);
    this.data = this.probes.map(() => new Float64Array(spec.points));
  }

  private fail(): void {
    this.failed = true;
    this.done = true;
  }

  step(): void {
    if (this.done || this.sourceElement === null) return;
    const spec = this.spec;
    const k = this.steps;
    const value = spec.start + ((spec.stop - spec.start) * k) / (spec.points - 1);
    this.values[k] = value;
    this.sourceElement.setSourceValue?.(value);
    // Önce süreklilik (önceki çözümden); başarısız olursa sıfırdan tam strateji.
    let op = solveOperatingPoint(this.system, this.diagnostics, { keepGuess: k > 0, silent: true });
    this.iterations += op.iterations;
    if (!op.converged) {
      op = solveOperatingPoint(this.system, this.diagnostics, {
        context: `tarama değeri ${Number(value.toPrecision(6))}`,
      });
      this.iterations += op.iterations;
    }
    if (!op.converged) {
      this.residualNorm = op.residualNorm;
      this.maxDelta = op.maxDelta;
      this.fail();
      return;
    }
    this.residualNorm = Math.max(this.residualNorm, op.residualNorm);
    this.maxDelta = Math.max(this.maxDelta, op.maxDelta);
    if (op.method !== 'linear') this.method = op.method;
    for (let p = 0; p < this.probes.length; p++) {
      (this.data[p] as Float64Array)[k] = (this.probes[p] as ResolvedProbe).evaluate(this.system.x, 0);
    }
    this.steps = k + 1;
    this.fraction = this.steps / spec.points;
    if (this.steps >= spec.points) this.done = true;
  }

  output(): DcSweepOutput {
    const completed = this.steps;
    const complete = !this.failed && completed === this.spec.points;
    if (completed === 0) {
      return {
        ok: false,
        system: this.system,
        convergence: convergenceFromSystem(this.system, false, 'none', this.iterations, this.residualNorm, this.maxDelta),
        sweep: null,
        snapshot: null,
        completedPoints: 0,
      };
    }
    const signals: Waveform[] = this.probes.map((probe, index) => ({
      id: probe.id,
      label: probe.label,
      quantity: probe.quantity,
      unit: probe.unit,
      values: (this.data[index] as Float64Array).slice(0, completed),
    }));
    return {
      ok: complete,
      system: this.system,
      convergence: convergenceFromSystem(
        this.system,
        !this.failed,
        this.failed ? 'none' : this.method,
        this.iterations,
        this.residualNorm,
        this.maxDelta,
      ),
      sweep: { sourceComponentId: this.spec.sourceComponentId, values: this.values.slice(0, completed), signals },
      // Başarısızlıkta `x` yakınsamamış olabilir; anlık görüntü yalnızca başarılı noktada üretilir.
      snapshot: this.failed ? null : buildSnapshot(this.compiled, this.system.x, 0, { diagnostics: this.diagnostics }),
      completedPoints: completed,
    };
  }
}

/** DC taramasını eşzamanlı olarak sonuna kadar yürütür. */
export function runDcSweep(
  compiled: CompiledCircuit,
  spec: DcSweepAnalysisSpec,
  options: NumericalOptions,
  limits: SimulationLimits,
  probeRequests: readonly ProbeRequest[] | undefined,
  diagnostics: DiagnosticCollector,
): DcSweepOutput {
  const run = new DcSweepRun(compiled, spec, options, limits, probeRequests, diagnostics);
  runToCompletion(run);
  return run.output();
}
