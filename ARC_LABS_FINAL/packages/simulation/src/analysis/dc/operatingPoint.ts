/**
 * DC çalışma noktası: Newton–Raphson + yakınsama yardımcıları.
 *
 * Strateji sırası: (1) doğrudan Newton, (2) gmin adımlama, (3) kaynak adımlama, (4) sahte geçici çözüm.
 * Hiçbiri yakınsamazsa açık hata durumu ve eyleme dönük tanılama döner;
 * uydurma sonuç üretilmez.
 */

import type { DiagnosticCollector } from '../../diagnostics/collector.ts';
import type { ConvergenceInfo, NumericalOptions } from '../../shared/types.ts';
import { AnalogSystem } from '../../solver/analogSystem.ts';
import type { NewtonOutcome } from '../../solver/analogSystem.ts';
import type { Circuit } from '../../solver/circuit.ts';

export interface OperatingPointResult {
  converged: boolean;
  method: ConvergenceInfo['method'];
  iterations: number;
  residualNorm: number;
  maxDelta: number;
  failure: NewtonOutcome['failure'];
  worstUnknown: number;
}

export interface OperatingPointOptions {
  /** true ise mevcut `x` başlangıç tahmini olarak korunur (tarama / süreklilik). */
  keepGuess?: boolean;
  /** Başarısızlıkta tanılama eklenmesin (çağıran kendi iletisini üretecekse). */
  silent?: boolean;
  /** Tanılama iletilerine eklenecek bağlam (ör. tarama noktası). */
  context?: string;
}

const MAX_STATE_ITERATIONS = 24;

/** Çözümlemelerin analog sistemi. Boşta düğüm bağı devreye girerse bu bir kez bildirilir. */
export function createSystem(circuit: Circuit, options: NumericalOptions, diagnostics: DiagnosticCollector): AnalogSystem {
  const system = new AnalogSystem(circuit, options);
  system.onLooseNode = (unknown) => {
    const component = system.componentOfUnknown(unknown);
    const pin = system.pinOfUnknown(unknown);
    const label = unknown < system.nodeUnknowns ? system.nodeLabel(unknown) : null;
    diagnostics.add('CONN_LOOSE_NODE', {
      params: { node: label ?? system.describeUnknown(unknown) },
      componentIds: component === null || component === '__engine__' ? [] : [component],
      pins: pin === null ? [] : [pin],
      netIds: component === null && label !== null ? [label] : [],
    });
  };
  return system;
}

function resetIterationMemory(system: AnalogSystem): void {
  for (const element of system.circuit.elements) element.reject?.();
}

function prepareContext(system: AnalogSystem): void {
  const ctx = system.ctx;
  ctx.mode = 'dc';
  ctx.time = 0;
  ctx.dt = 0;
  ctx.ag = 0;
  ctx.theta = 0;
  ctx.sourceScale = 1;
  ctx.gmin = system.options.gmin;
  system.diagonalGmin = 0;
}

function gminStepping(system: AnalogSystem): NewtonOutcome | null {
  const limit = system.options.maxDcIterations;
  system.x.fill(0);
  resetIterationMemory(system);
  let outcome: NewtonOutcome | null = null;
  const floor = Math.max(system.options.gmin, 1e-13);
  for (let g = 1e-2; g >= floor * 0.999; g /= 10) {
    system.diagonalGmin = g;
    outcome = system.newton(limit);
    if (!outcome.converged) {
      system.diagonalGmin = 0;
      return null;
    }
  }
  system.diagonalGmin = 0;
  outcome = system.newton(limit);
  return outcome.converged ? outcome : null;
}

function sourceStepping(system: AnalogSystem): NewtonOutcome | null {
  const limit = system.options.maxDcIterations;
  const ctx = system.ctx;
  system.x.fill(0);
  resetIterationMemory(system);
  system.diagonalGmin = 0;
  ctx.sourceScale = 0;
  let outcome = system.newton(limit);
  if (!outcome.converged) {
    ctx.sourceScale = 1;
    return null;
  }
  const saved = new Float64Array(system.x.length);
  saved.set(system.x);
  let scale = 0;
  let step = 0.1;
  let guard = 0;
  while (scale < 1) {
    if (++guard > 2000) {
      ctx.sourceScale = 1;
      return null;
    }
    const target = Math.min(1, scale + step);
    ctx.sourceScale = target;
    outcome = system.newton(limit);
    if (outcome.converged) {
      scale = target;
      saved.set(system.x);
      for (const element of system.circuit.elements) {
        element.accept?.({
          x: system.x,
          time: 0,
          dt: 0,
          ag: 0,
          theta: 0,
          mode: 'dc',
          vt: ctx.vt,
          gmin: ctx.gmin,
        });
      }
      step = Math.min(step * 2, 0.25);
    } else {
      system.x.set(saved);
      resetIterationMemory(system);
      step /= 4;
      if (step < 1e-7) {
        ctx.sourceScale = 1;
        return null;
      }
    }
  }
  ctx.sourceScale = 1;
  return outcome;
}

/** Kullanıcıya bildirilen yakınsama yardımcıları. */
const AID_NAMES: Partial<Record<ConvergenceInfo['method'], string>> = {
  'gmin-stepping': 'gmin adımlama',
  'source-stepping': 'kaynak adımlama',
  'pseudo-transient': 'sahte geçici çözüm',
};

/** Yakınsamış çözümü elemanların yineleme belleğine işler (sonraki çözümler buradan sürer). */
function commit(system: AnalogSystem): void {
  const ctx = system.ctx;
  for (const element of system.circuit.elements) {
    element.accept?.({ x: system.x, time: 0, dt: 0, ag: 0, theta: 0, mode: 'dc', vt: ctx.vt, gmin: ctx.gmin });
  }
}

function solveOnce(system: AnalogSystem, keepGuess: boolean): { outcome: NewtonOutcome; method: ConvergenceInfo['method'] } {
  prepareContext(system);
  if (!keepGuess) {
    system.x.fill(0);
    resetIterationMemory(system);
  }
  let outcome = system.newton(system.options.maxDcIterations);
  let method: ConvergenceInfo['method'] = system.hasNonlinear ? 'newton' : 'linear';
  if (outcome.converged) return { outcome, method };
  if (!system.hasNonlinear) return { outcome, method };

  const firstFailure = outcome;
  if (system.options.gminStepping) {
    const stepped = gminStepping(system);
    if (stepped) return { outcome: stepped, method: 'gmin-stepping' };
  }
  if (system.options.sourceStepping) {
    const stepped = sourceStepping(system);
    if (stepped) return { outcome: stepped, method: 'source-stepping' };
  }
  prepareContext(system);
  system.x.fill(0);
  resetIterationMemory(system);
  const relaxed = system.relax(system.options.maxDcIterations);
  if (relaxed.converged) return { outcome: relaxed, method: 'pseudo-transient' };
  prepareContext(system);
  // Başarısızlıkta ilk (doğrudan) denemenin bilgisi raporlanır.
  outcome = firstFailure;
  method = 'newton';
  return { outcome, method };
}

export function reportSolveFailure(
  system: AnalogSystem,
  outcome: NewtonOutcome,
  diagnostics: DiagnosticCollector,
  context = '',
  time?: number,
): void {
  const suffix = context.length > 0 ? `; ${context}` : '';
  const unknown = system.describeUnknown(outcome.worstUnknown);
  const component = system.componentOfUnknown(outcome.worstUnknown);
  const componentIds = component !== null && component !== '__engine__' ? [component] : [];
  const netIds: string[] = [];
  if (outcome.worstUnknown >= 0 && outcome.worstUnknown < system.nodeUnknowns) {
    const name = system.circuit.nodeNames[outcome.worstUnknown + 1];
    if (name !== undefined) netIds.push(name);
  }
  const base = time === undefined ? {} : { time };
  switch (outcome.failure) {
    case 'singular':
      diagnostics.add('NUM_SINGULAR_MATRIX', {
        ...base,
        params: { detail: `sorunlu bilinmeyen ${unknown}${suffix}` },
        componentIds,
        netIds,
      });
      break;
    case 'non-finite':
      diagnostics.add('NUM_INSTABILITY', {
        ...base,
        params: { detail: `${unknown} sonlu olmayan bir değere ulaştı${suffix}` },
        componentIds,
        netIds,
      });
      break;
    default:
      diagnostics.add('NUM_NO_CONVERGENCE', {
        ...base,
        params: {
          detail: `${outcome.iterations} yinelemede yakınsama sağlanamadı; en çok değişen bilinmeyen ${unknown}${suffix}`,
        },
        componentIds,
        netIds,
      });
  }
}

/**
 * DC çalışma noktasını çözer. Başarıda `system.x` çözümü içerir ve elemanlar
 * bu noktada değerlendirilmiş durumdadır.
 */
export function solveOperatingPoint(
  system: AnalogSystem,
  diagnostics: DiagnosticCollector,
  options: OperatingPointOptions = {},
): OperatingPointResult {
  let totalIterations = 0;
  let { outcome, method } = solveOnce(system, options.keepGuess === true);
  totalIterations += outcome.iterations;

  // Karma (ayrık durumlu) elemanlar: durum tutarlı olana dek yeniden çöz.
  if (outcome.converged) {
    const unstable = new Set<string>();
    // Ardışık bağlı ayrık durumlu elemanlar (ör. mantık zinciri) her turda bir kat ilerler.
    let stateful = 0;
    for (const element of system.circuit.elements) if (element.dcStateUpdate !== undefined) stateful++;
    const maxRounds = Math.max(MAX_STATE_ITERATIONS, 8 + 2 * stateful);
    for (let round = 0; round < maxRounds; round++) {
      let changed = false;
      for (const element of system.circuit.elements) {
        if (element.dcStateUpdate?.(system.x)) {
          changed = true;
          unstable.add(element.componentId);
        }
      }
      if (!changed) {
        unstable.clear();
        break;
      }
      const again = solveOnce(system, true);
      totalIterations += again.outcome.iterations;
      outcome = again.outcome;
      if (again.method !== 'newton' && again.method !== 'linear') method = again.method;
      if (!outcome.converged) break;
    }
    if (outcome.converged && unstable.size > 0) {
      for (const componentId of unstable) {
        diagnostics.add('ELEC_NO_STABLE_OPERATING_POINT', {
          params: { componentId },
          componentIds: [componentId],
        });
      }
    }
  }

  if (outcome.converged) {
    commit(system);
    const aid = AID_NAMES[method];
    if (aid !== undefined) diagnostics.add('NUM_CONVERGENCE_AID', { params: { method: aid } });
  } else if (!options.silent) {
    reportSolveFailure(system, outcome, diagnostics, options.context ?? '');
  }

  return {
    converged: outcome.converged,
    method: outcome.converged ? method : 'none',
    iterations: totalIterations,
    residualNorm: outcome.residualNorm,
    maxDelta: outcome.maxDelta,
    failure: outcome.failure,
    worstUnknown: outcome.worstUnknown,
  };
}
