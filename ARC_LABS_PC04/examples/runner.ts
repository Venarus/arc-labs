/**
 * Örnek devre çalıştırıcı: örneği motorla çözer ve ölçülen değerleri bağımsız
 * beklenen değerlerle karşılaştırır. Betik (`scripts/run-examples.ts`), testler
 * ve önizleme uygulaması aynı işlevi kullanır.
 */

import { createSimulationEngine } from '../src/index.ts';
import type { SimulationResult } from '../src/index.ts';
import type { ExampleDefinition } from './catalog.ts';

export interface CheckOutcome {
  name: string;
  unit: string;
  expected: number;
  actual: number;
  absoluteError: number;
  relativeError: number;
  tolerance: number;
  toleranceKind: 'relative' | 'absolute';
  source: string;
  passed: boolean;
}

export interface ExampleOutcome {
  id: string;
  /** 'verified': analiz tamamlandı ve tüm denetimler tolerans içinde. */
  validation: 'verified' | 'failed';
  result: SimulationResult;
  checks: CheckOutcome[];
}

/** Sonuçtan ölçülen değerleri okur ve beklenen değerlerle karşılaştırır. */
export function evaluateChecks(example: ExampleDefinition, result: SimulationResult): CheckOutcome[] {
  return example.checks.map((check) => {
    const actual = check.measure(result);
    const absoluteError = Math.abs(actual - check.expected);
    const relativeError = check.expected !== 0 ? absoluteError / Math.abs(check.expected) : absoluteError;
    const error = check.toleranceKind === 'absolute' ? absoluteError : relativeError;
    return {
      name: check.name,
      unit: check.unit,
      expected: check.expected,
      actual,
      absoluteError,
      relativeError,
      tolerance: check.tolerance,
      toleranceKind: check.toleranceKind,
      source: check.source,
      passed: Number.isFinite(actual) && error <= check.tolerance,
    };
  });
}

/** Örneği yeni bir motor örneğinde çalıştırır. */
export async function runExample(example: ExampleDefinition): Promise<ExampleOutcome> {
  const engine = createSimulationEngine();
  try {
    const loaded = engine.loadProject(example.project);
    if (!loaded.ok) {
      throw new Error(`Örnek proje yüklenemedi (${example.id}): ${loaded.diagnostics.map((entry) => entry.message).join(' | ')}`);
    }
    const result = await engine.run(example.request);
    const checks = evaluateChecks(example, result);
    const verified = result.status === 'completed' && checks.every((check) => check.passed);
    return { id: example.id, validation: verified ? 'verified' : 'failed', result, checks };
  } finally {
    engine.dispose();
  }
}
