/**
 * Örnek devreler: 19 zorunlu örneğin her biri motorla çalıştırılır ve bağımsız
 * beklenen değerlerle karşılaştırılır. Ayrıca depodaki kayıtların
 * (examples/circuits/*.json) güncel motor çıktısıyla aynı olduğu doğrulanır.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXAMPLES, findExample } from '../../examples/catalog.ts';
import { runExample } from '../../examples/runner.ts';
import { exampleDocument } from '../../scripts/run-examples.ts';
import { recordAccuracy } from '../helpers/harness.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const REQUIRED = [
  'basic-resistor',
  'series-resistors',
  'parallel-resistors',
  'voltage-divider',
  'led-resistor',
  'pushbutton-led',
  'rc-charging',
  'rc-lowpass',
  'rl-circuit',
  'rlc-resonance',
  'diode-rectifier',
  'transistor-switch',
  'mosfet-switch',
  'opamp-inverting',
  'digital-and',
  'digital-flip-flop',
  'pwm-signal',
  'ne555-astable',
  'arduino-uno-led',
];

describe('örnek devreler', () => {
  it('görev tanımındaki 19 örneğin tamamı tanımlıdır; kimlikler benzersizdir', () => {
    expect(EXAMPLES.map((example) => example.id)).toEqual(REQUIRED);
    expect(new Set(EXAMPLES.map((example) => example.project.id)).size).toBe(EXAMPLES.length);
    for (const example of EXAMPLES) {
      expect(example.checks.length, example.id).toBeGreaterThan(0);
      expect(example.limitations.length, example.id).toBeGreaterThan(0);
      expect(findExample(example.id)).toBe(example);
    }
  });

  it.each(EXAMPLES.map((example) => [example.id, example] as const))('%s: analiz tamamlanır ve tüm denetimler tolerans içindedir', async (_id, example) => {
    const outcome = await runExample(example);
    expect(outcome.result.status).toBe('completed');
    expect(outcome.result.diagnostics.filter((entry) => entry.severity === 'error')).toEqual([]);
    for (const check of outcome.checks) {
      const options = check.toleranceKind === 'absolute' ? { absolute: check.tolerance } : { relative: check.tolerance };
      recordAccuracy('examples', `${example.title}: ${check.name}`, check.expected, check.actual, { ...options, unit: check.unit, source: check.source });
    }
    expect(outcome.validation).toBe('verified');

    // Depodaki kayıt güncel çıktıyla aynı olmalı (npm run examples).
    const stored = JSON.parse(readFileSync(join(ROOT, 'examples', 'circuits', `${example.id}.json`), 'utf8')) as unknown;
    expect(stored).toEqual(JSON.parse(JSON.stringify(exampleDocument(example, outcome))));
  });

  it('beklenen değerler motordan bağımsızdır: devre parametresi değişince denetim başarısız olur', async () => {
    const original = findExample('voltage-divider');
    if (original === undefined) throw new Error('örnek bulunamadı');
    const project = JSON.parse(JSON.stringify(original.project)) as typeof original.project;
    const r2 = project.components.find((component) => component.id === 'R2');
    (r2?.parameters as Record<string, number>).resistance = 3400;
    const outcome = await runExample({ ...original, project });
    expect(outcome.result.status).toBe('completed');
    expect(outcome.validation).toBe('failed');
  });
});
