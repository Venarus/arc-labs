/**
 * Records what the accuracy tests measured, so that ACCURACY_REPORT.md can be generated from
 * numbers the tests actually produced (scripts/generate-reports.mjs). Every record carries the
 * independent expectation, the simulated value and the tolerance the test enforced.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { workspaceRoot } from './library';

export interface AccuracyRecord {
  circuit: string;
  quantity: string;
  unit: string;
  /** Where the expected value comes from (formula or method), in a few words. */
  reference: string;
  expected: number;
  actual: number;
  absoluteError: number;
  /** |actual - expected| / |expected|; equals the absolute error when the expectation is zero. */
  relativeError: number;
  /** Limit the test enforces on `relativeError` (or on `absoluteError` when `absolute` is set). */
  tolerance: number;
  absolute: boolean;
}

export interface AccuracyRecorder {
  /** Records one comparison and fails the test when it is outside the tolerance. */
  check(entry: { circuit: string; quantity: string; unit: string; reference: string; expected: number; actual: number; tolerance: number; absolute?: boolean }): void;
  /** Writes `tests/accuracy/results/<suite>.json`. */
  flush(): void;
}

export const accuracyResultsDir = path.join(workspaceRoot, 'tests', 'accuracy', 'results');

export function createRecorder(suite: string, title: string): AccuracyRecorder {
  const records: AccuracyRecord[] = [];
  return {
    check(entry) {
      const absoluteError = Math.abs(entry.actual - entry.expected);
      const relativeError = entry.expected === 0 ? absoluteError : absoluteError / Math.abs(entry.expected);
      const absolute = entry.absolute === true;
      records.push({
        circuit: entry.circuit,
        quantity: entry.quantity,
        unit: entry.unit,
        reference: entry.reference,
        expected: entry.expected,
        actual: entry.actual,
        absoluteError,
        relativeError,
        tolerance: entry.tolerance,
        absolute,
      });
      expect(absolute ? absoluteError : relativeError, `${entry.circuit} — ${entry.quantity}: expected ${entry.expected}, simulated ${entry.actual}`).toBeLessThanOrEqual(entry.tolerance);
    },
    flush() {
      mkdirSync(accuracyResultsDir, { recursive: true });
      const document = { suite, title, recordedAt: new Date().toISOString(), node: process.version, records };
      writeFileSync(path.join(accuracyResultsDir, `${suite}.json`), `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    },
  };
}
