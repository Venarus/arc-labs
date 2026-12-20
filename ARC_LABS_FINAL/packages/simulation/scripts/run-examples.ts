/**
 * Örnek devreleri GERÇEKTEN çalıştırır ve sonuçları yazar:
 *   examples/circuits/<kimlik>.json  — devre, istek, beklenen ve ölçülen değerler
 *   examples/README.md               — özet tablo
 * Ölçülen değerler motor çıktısıdır; hiçbir değer elle yazılmaz.
 * Kullanım: node scripts/run-examples.ts [--check]
 *   --check: dosya yazmaz; herhangi bir örnek doğrulanamazsa çıkış kodu 1.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_VERSION, formatEngineering } from '../src/index.ts';
import { EXAMPLES } from '../examples/catalog.ts';
import type { ExampleDefinition } from '../examples/catalog.ts';
import { runExample } from '../examples/runner.ts';
import type { ExampleOutcome } from '../examples/runner.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = join(ROOT, 'examples', 'circuits');

const CATEGORY_LABELS: Record<ExampleDefinition['category'], string> = {
  dc: 'DC',
  ac: 'AC (küçük sinyal)',
  transient: 'Geçici durum',
  digital: 'Sayısal',
  mixed: 'Karma sinyal',
};

/** JSON'a yazılabilir sayı (sonlu değilse null). */
function plain(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/** Örnek belgesi (zaman damgası ve süre içermez: çıktı yinelenebilir). */
export function exampleDocument(example: ExampleDefinition, outcome: ExampleOutcome): Record<string, unknown> {
  const result = outcome.result;
  return {
    schemaVersion: SCHEMA_VERSION,
    id: example.id,
    title: example.title,
    description: example.description,
    category: example.category,
    project: example.project,
    request: example.request,
    expected: example.checks.map((check) => ({
      name: check.name,
      unit: check.unit,
      value: plain(check.expected),
      source: check.source,
      tolerance: check.tolerance,
      toleranceKind: check.toleranceKind,
    })),
    actual: {
      status: result.status,
      analysis: result.analysis,
      simulationTime: plain(result.simulationTime),
      checks: outcome.checks.map((check) => ({
        name: check.name,
        value: plain(check.actual),
        absoluteError: plain(check.absoluteError),
        relativeError: plain(check.relativeError),
        passed: check.passed,
      })),
      convergence: {
        converged: result.convergence.converged,
        method: result.convergence.method,
        solver: result.convergence.solver,
        unknowns: result.convergence.unknowns,
        iterations: result.convergence.iterations,
        acceptedSteps: result.convergence.acceptedSteps ?? null,
        rejectedSteps: result.convergence.rejectedSteps ?? null,
      },
      diagnostics: result.diagnostics.map((entry) => ({ code: entry.code, severity: entry.severity, message: entry.message })),
    },
    validation: {
      status: outcome.validation === 'verified' ? 'doğrulandı' : 'başarısız',
      passedChecks: outcome.checks.filter((check) => check.passed).length,
      totalChecks: outcome.checks.length,
    },
    limitations: example.limitations,
  };
}

function formatValue(value: number, unit: string): string {
  if (!Number.isFinite(value)) return '—';
  if (unit === 'mantık') return value === 1 ? 'H' : value === 0 ? 'L' : String(value);
  if (unit === '') return formatEngineering(value, '', { digits: 6, noPrefix: true });
  return formatEngineering(value, unit, { digits: 6 });
}

function readme(outcomes: [ExampleDefinition, ExampleOutcome][]): string {
  const lines: string[] = [
    '# Örnek devreler',
    '',
    'Bu dosya `npm run examples` (scripts/run-examples.ts) tarafından üretilir. Tablodaki "ölçülen" değerler motorun gerçek',
    'çıktısıdır; "beklenen" değerler analitik formüllerden veya motordan bağımsız skaler kök bulmadan gelir.',
    '',
    '- Devre tanımları ve beklenen değerler: `examples/catalog.ts`',
    '- Örnek başına tam kayıt (devre, bağlantı, parametreler, istek, beklenen, ölçülen, sınırlamalar): `examples/circuits/<kimlik>.json`',
    '- Özgün AVR aygıt yazılımları: `examples/firmware/sources.ts` (derlenmiş HEX: `examples/firmware/*.hex`)',
    '- Otomatik doğrulama: `tests/examples/examples.test.ts`',
    '',
    '| # | Örnek | Analiz | Denetim | Durum |',
    '|---|---|---|---|---|',
  ];
  outcomes.forEach(([example, outcome], index) => {
    const passed = outcome.checks.filter((check) => check.passed).length;
    lines.push(
      `| ${index + 1} | [${example.title}](circuits/${example.id}.json) | ${CATEGORY_LABELS[example.category]} | ${passed}/${outcome.checks.length} | ${outcome.validation === 'verified' ? 'doğrulandı' : 'BAŞARISIZ'} |`,
    );
  });
  for (const [example, outcome] of outcomes) {
    lines.push('', `## ${example.title}`, '', example.description, '');
    lines.push('| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |', '|---|---|---|---|---|---|');
    for (const check of outcome.checks) {
      const error = check.toleranceKind === 'absolute' ? `${check.absoluteError.toExponential(2)} (mutlak)` : `${check.relativeError.toExponential(2)} (göreli)`;
      lines.push(
        `| ${check.name} | ${formatValue(check.expected, check.unit)} | ${formatValue(check.actual, check.unit)} | ${error} | ${check.tolerance.toExponential(0)} | ${check.source.replaceAll('|', '\\|')} |`,
      );
    }
    lines.push('', 'Sınırlamalar:', ...example.limitations.map((entry) => `- ${entry}`));
  }
  return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  const outcomes: [ExampleDefinition, ExampleOutcome][] = [];
  for (const example of EXAMPLES) {
    const started = performance.now();
    const outcome = await runExample(example);
    const passed = outcome.checks.filter((check) => check.passed).length;
    console.log(
      `${outcome.validation === 'verified' ? 'DOĞRULANDI' : 'BAŞARISIZ '} ${example.id.padEnd(22)} ${outcome.result.analysis.padEnd(9)} ${passed}/${outcome.checks.length} denetim  ${(performance.now() - started).toFixed(0)} ms`,
    );
    for (const check of outcome.checks.filter((entry) => !entry.passed)) {
      console.log(`    × ${check.name}: beklenen ${check.expected}, ölçülen ${check.actual} (hata ${check.toleranceKind === 'absolute' ? check.absoluteError : check.relativeError}, tolerans ${check.tolerance})`);
    }
    if (outcome.result.status !== 'completed') {
      for (const entry of outcome.result.diagnostics.filter((item) => item.severity === 'error')) console.log(`    ! ${entry.code}: ${entry.message}`);
    }
    outcomes.push([example, outcome]);
  }
  const failed = outcomes.filter(([, outcome]) => outcome.validation !== 'verified').length;
  if (!checkOnly) {
    mkdirSync(OUTPUT, { recursive: true });
    for (const [example, outcome] of outcomes) {
      writeFileSync(join(OUTPUT, `${example.id}.json`), `${JSON.stringify(exampleDocument(example, outcome), null, 2)}\n`, 'utf8');
    }
    writeFileSync(join(ROOT, 'examples', 'README.md'), readme(outcomes), 'utf8');
    console.log(`${outcomes.length} örnek yazıldı: examples/circuits/*.json, examples/README.md`);
  }
  console.log(`${outcomes.length - failed}/${outcomes.length} örnek doğrulandı.`);
  if (failed > 0) process.exitCode = 1;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
