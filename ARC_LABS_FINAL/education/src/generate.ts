/**
 * Builds the educational circuit library.
 *
 *   npm run circuits                 builds every circuit, checks it and writes education/library/
 *   npm run circuits -- --check      fails when the stored files differ from what the recipes give
 *   npm run circuits -- <id> ...     builds and checks the named circuits only (nothing is written);
 *                                    "category:<id>" names every circuit of a subject, --verbose
 *                                    prints every checked value
 *
 * For every recipe: the project is built on a breadboard, the nets of the project are compared
 * with the nets of the recipe, the circuit is simulated with the settings it is saved with and
 * every expected value of the recipe is compared with the simulation. One circuit that fails
 * stops the build: the library never contains a circuit that was not validated.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ComponentDefinition } from '@notreda/shared';
import { workspaceRoot } from '../../tests/support/library';
import { runChecks, type CheckOutcome } from './builder/checks';
import { formatValue } from './builder/format';
import { indexEntry, LIBRARY_FORMAT_VERSION, serializeCircuit, type CircuitDefinitionsDocument, type CircuitIndexDocument, type CircuitIndexEntry } from './builder/library';
import { buildCircuit } from './builder/project';
import { CATEGORIES, RECIPES } from './catalog';

export const libraryDir = path.join(workspaceRoot, 'education', 'library');

export interface BuiltLibrary {
  index: CircuitIndexDocument;
  definitions: CircuitDefinitionsDocument;
  /** File name below projects/ -> content. */
  projects: Map<string, string>;
  outcomes: Map<string, CheckOutcome[]>;
}

const appVersion = (): string => (JSON.parse(readFileSync(path.join(workspaceRoot, 'apps', 'desktop', 'package.json'), 'utf8')) as { version: string }).version;

function describeFailure(outcome: CheckOutcome): string {
  const show = (value: number | boolean | string): string => (typeof value === 'number' ? formatValue(value, outcome.unit, 5) : String(value));
  return `"${outcome.check.label}"${outcome.check.when ? ` (${outcome.check.when.text})` : ''}: expected ${show(outcome.expected)}, simulated ${show(outcome.actual)} (error ${outcome.error.toPrecision(3)}, tolerance ${outcome.tolerance})`;
}

export async function buildLibrary(only: readonly string[] = [], log: (line: string) => void = () => undefined, verbose = false): Promise<BuiltLibrary> {
  const version = appVersion();
  const recipes = RECIPES.filter((recipe) => only.length === 0 || only.includes(recipe.id));
  const unknown = only.filter((id) => !RECIPES.some((recipe) => recipe.id === id));
  if (unknown.length > 0) throw new Error(`No circuit is called ${unknown.join(', ')}`);

  const ids = new Set<string>();
  const titles = new Set<string>();
  const categories = new Set(CATEGORIES.map((category) => category.id));
  for (const recipe of RECIPES) {
    if (ids.has(recipe.id)) throw new Error(`Two circuits are called "${recipe.id}"`);
    if (titles.has(recipe.title)) throw new Error(`Two circuits have the title "${recipe.title}"`);
    if (!categories.has(recipe.category)) throw new Error(`${recipe.id}: unknown category "${recipe.category}"`);
    if (recipe.checks.length === 0) throw new Error(`${recipe.id}: a circuit without an expected result cannot be validated`);
    ids.add(recipe.id);
    titles.add(recipe.title);
  }

  const circuits: CircuitIndexEntry[] = [];
  const definitions = new Map<string, ComponentDefinition>();
  const projects = new Map<string, string>();
  const allOutcomes = new Map<string, CheckOutcome[]>();
  const failures: string[] = [];
  for (const recipe of recipes) {
    try {
      const built = await buildCircuit(recipe);
      const outcomes = await runChecks(built);
      if (verbose) for (const outcome of outcomes) log(`      ${outcome.passed ? 'ok  ' : 'FAIL'} ${describeFailure(outcome)}`);
      const failed = outcomes.filter((outcome) => !outcome.passed);
      if (failed.length > 0) throw new Error(`${recipe.id}: ${failed.map(describeFailure).join('; ')}`);
      const saved = serializeCircuit(built, version);
      for (const definition of saved.definitions) definitions.set(definition.id, definition);
      projects.set(`${recipe.id}.json`, saved.projectText);
      circuits.push(indexEntry(built, outcomes));
      allOutcomes.set(recipe.id, outcomes);
      log(`ok    ${recipe.id}: ${built.lab.project.components.length} components, ${built.plan.jumpers.length} wires, ${outcomes.length} checked value(s)`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(message);
      log(`FAIL  ${message}`);
    }
  }
  if (failures.length > 0) throw new Error(`${failures.length} of ${recipes.length} circuit(s) failed:\n${failures.join('\n')}`);

  const used = new Set(circuits.map((circuit) => circuit.category));
  const index: CircuitIndexDocument = {
    version: LIBRARY_FORMAT_VERSION,
    generator: { name: 'Arc Labs', version },
    categories: CATEGORIES.filter((category) => used.has(category.id)),
    circuits,
  };
  const sortedDefinitions = Object.fromEntries([...definitions].sort((first, second) => (first[0] < second[0] ? -1 : 1)));
  return { index, definitions: { version: LIBRARY_FORMAT_VERSION, definitions: sortedDefinitions }, projects, outcomes: allOutcomes };
}

/** The files of a built library by their path below education/library. */
export function libraryFiles(library: BuiltLibrary): Map<string, string> {
  const files = new Map<string, string>();
  files.set('index.json', `${JSON.stringify(library.index, null, 1)}\n`);
  files.set('definitions.json', `${JSON.stringify(library.definitions)}\n`);
  for (const [name, text] of library.projects) files.set(`projects/${name}`, text);
  return files;
}

export async function main(argv: string[]): Promise<number> {
  const check = argv.includes('--check');
  const verbose = argv.includes('--verbose');
  // A selection: circuit identifiers, or "category:<id>" for every circuit of a subject.
  const only = argv
    .filter((argument) => !argument.startsWith('--'))
    .flatMap((argument) => (argument.startsWith('category:') ? RECIPES.filter((recipe) => recipe.category === argument.slice('category:'.length)).map((recipe) => recipe.id) : [argument]));
  const started = performance.now();
  let library: BuiltLibrary;
  try {
    library = await buildLibrary(only, (line) => console.log(line), verbose);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  if (only.length > 0) {
    console.log(`[circuits] ${library.index.circuits.length} circuit(s) built and validated in ${seconds} s (nothing written: a selection was given)`);
    return 0;
  }

  const files = libraryFiles(library);
  const existing = existsSync(libraryDir) ? [...(existsSync(path.join(libraryDir, 'projects')) ? readdirSync(path.join(libraryDir, 'projects')).map((name) => `projects/${name}`) : []), ...['index.json', 'definitions.json'].filter((name) => existsSync(path.join(libraryDir, name)))] : [];
  let written = 0;
  let removed = 0;
  let stale = 0;
  for (const [name, text] of files) {
    const file = path.join(libraryDir, ...name.split('/'));
    if (existsSync(file) && readFileSync(file, 'utf8') === text) continue;
    if (check) {
      stale += 1;
      console.error(`[circuits] out of date: education/library/${name}`);
      continue;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text, 'utf8');
    written += 1;
  }
  for (const name of existing) {
    if (files.has(name)) continue;
    if (check) {
      stale += 1;
      console.error(`[circuits] not a circuit of the catalog: education/library/${name}`);
      continue;
    }
    rmSync(path.join(libraryDir, ...name.split('/')));
    removed += 1;
  }
  const checks = [...library.outcomes.values()].reduce((sum, outcomes) => sum + outcomes.length, 0);
  if (check && stale > 0) {
    console.error(`[circuits] ${stale} difference(s). Run "npm run circuits".`);
    return 1;
  }
  console.log(`[circuits] ${library.index.circuits.length} circuits in ${library.index.categories.length} categories, ${checks} checked values, built and validated in ${seconds} s (${check ? 'up to date' : `${written} written, ${removed} removed`})`);
  return 0;
}
