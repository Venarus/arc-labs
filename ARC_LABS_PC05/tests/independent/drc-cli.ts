/**
 * Prints the result of the built-in DRC for project files, as JSON.
 * Used by tests/independent/verify_examples.py to compare the DRC with an
 * independent Shapely implementation.
 *
 *   npx tsx tests/independent/drc-cli.ts <project.json> [<project.json> ...]
 */
import { readFileSync } from 'node:fs';
import { runDrc } from '../../src/drc/drc';
import { createDefaultFootprintLibrary } from '../../src/footprints/registry';
import type { Project } from '../../src/shared/types';
import { createDefaultSymbolLibrary } from '../../src/symbols/registry';

const footprints = createDefaultFootprintLibrary();
const symbols = createDefaultSymbolLibrary();
const output: Record<string, unknown> = {};
for (const file of process.argv.slice(2)) {
  const project = JSON.parse(readFileSync(file, 'utf8')) as Project;
  const result = runDrc(project, footprints, symbols, { locale: 'en' });
  output[file] = {
    errorCount: result.errorCount,
    warningCount: result.warningCount,
    unroutedCount: result.unroutedCount,
    checkedObjects: result.checkedObjects,
    violations: result.violations.map((violation) => ({
      ruleId: violation.ruleId,
      severity: violation.severity,
      actual: violation.actual ?? null,
      required: violation.required ?? null,
      layer: violation.layer ?? null,
      location: violation.location ?? null,
      objects: violation.objects,
    })),
  };
}
process.stdout.write(`${JSON.stringify(output)}\n`);
