/**
 * The educational circuit library, as it is stored and as the application uses it.
 *
 * `npm run circuits` builds the library from the recipes of education/: every circuit is put on a
 * breadboard, simulated and compared with a hand calculation before it is written. These tests
 * make sure that what is stored is exactly that - and that every stored circuit works in the
 * application beyond the simulation: it opens like a project file, its schematic is drawn from its
 * nets, and its board is transferred, placed, routed and checked without a finding.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CIRCUIT_LIBRARY_FORMAT_VERSION, circuitLibraryIndexSchema, type CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import { validateAgainstSchema } from '@notreda/core/src/core/validation/jsonSchemaValidator';
import { CircuitLibraryStore } from '../../apps/desktop/src/main/services/circuitLibraryStore';
import { CATEGORIES, RECIPES } from '../../education/src/catalog';
import { buildLibrary, libraryDir, libraryFiles } from '../../education/src/generate';
import { isClean, surveyCircuit, type CircuitSurvey } from '../support/circuitSurvey';
import { workspaceRoot } from '../support/library';

const applicationCopy = path.join(workspaceRoot, 'apps', 'desktop', 'assets', 'circuits');

/** Relative paths of the files below a library folder, sorted. */
function filesOf(directory: string): string[] {
  const projects = readdirSync(path.join(directory, 'projects')).map((name) => `projects/${name}`);
  return ['definitions.json', 'index.json', ...projects].sort();
}

const storedIndex = (): CircuitLibraryIndex => JSON.parse(readFileSync(path.join(libraryDir, 'index.json'), 'utf8')) as CircuitLibraryIndex;

describe('the stored circuit library', () => {
  it('is a valid index: every circuit has its texts, its materials, its checked results and its project file', () => {
    const index = storedIndex();
    const validation = validateAgainstSchema(circuitLibraryIndexSchema, index);
    expect(validation.valid, JSON.stringify(validation.issues.slice(0, 3))).toBe(true);
    expect(index.version).toBe(CIRCUIT_LIBRARY_FORMAT_VERSION);

    // One entry per recipe, in the order of the catalogue; nothing else.
    expect(index.circuits.map((circuit) => circuit.id)).toEqual(RECIPES.map((recipe) => recipe.id));
    expect(new Set(index.circuits.map((circuit) => circuit.id)).size).toBe(index.circuits.length);
    expect(new Set(index.circuits.map((circuit) => circuit.title)).size).toBe(index.circuits.length);
    expect(index.categories.map((category) => category.id)).toEqual(CATEGORIES.map((category) => category.id));

    const files = new Set(filesOf(libraryDir));
    const perCategory = new Map<string, number>();
    for (const circuit of index.circuits) {
      expect(files.has(circuit.file), circuit.id).toBe(true);
      expect(circuit.file).toBe(`projects/${circuit.id}.json`);
      expect(index.categories.some((category) => category.id === circuit.category), circuit.id).toBe(true);
      // A circuit without an expected value was never validated; one without an explanation teaches nothing.
      expect(circuit.results.length, circuit.id).toBeGreaterThan(0);
      expect(circuit.explanation.length, circuit.id).toBeGreaterThan(0);
      expect(circuit.tryIt.length, circuit.id).toBeGreaterThan(0);
      expect(circuit.topics.length, circuit.id).toBeGreaterThan(0);
      expect(circuit.materials.length, circuit.id).toBe(circuit.componentCount);
      for (const result of circuit.results) {
        expect(result.formula.length, `${circuit.id}: ${result.label}`).toBeGreaterThan(0);
      }
      perCategory.set(circuit.category, (perCategory.get(circuit.category) ?? 0) + 1);
    }
    // No stray project file, and no subject that is only a heading.
    expect(files.size).toBe(index.circuits.length + 2);
    for (const category of index.categories) {
      expect(perCategory.get(category.id) ?? 0, category.id).toBeGreaterThanOrEqual(9);
    }
    expect(index.circuits.length).toBeGreaterThanOrEqual(226);
  });

  it('is copied unchanged into the resources of the application', () => {
    const stored = filesOf(libraryDir);
    expect(filesOf(applicationCopy)).toEqual(stored);
    for (const name of stored) {
      const original = readFileSync(path.join(libraryDir, ...name.split('/')));
      const copy = readFileSync(path.join(applicationCopy, ...name.split('/')));
      expect(copy.equals(original), `apps/desktop/assets/circuits/${name} (npm run assets:sync)`).toBe(true);
    }
  });

  it('is exactly what the recipes give: every circuit is rebuilt, simulated and compared with its hand calculation', async () => {
    // The whole build of `npm run circuits`: a circuit whose simulation no longer meets an expected
    // value stops it, and so does a stored file that differs from what the recipes produce now.
    const library = await buildLibrary();
    const checked = [...library.outcomes.values()].reduce((sum, outcomes) => sum + outcomes.length, 0);
    expect(library.index.circuits.length).toBe(RECIPES.length);
    expect(checked).toBeGreaterThanOrEqual(993);
    for (const outcomes of library.outcomes.values()) {
      for (const outcome of outcomes) expect(outcome.passed, outcome.check.label).toBe(true);
    }

    const built = libraryFiles(library);
    expect([...built.keys()].sort()).toEqual(filesOf(libraryDir));
    const stale: string[] = [];
    for (const [name, text] of built) {
      if (readFileSync(path.join(libraryDir, ...name.split('/')), 'utf8') !== text) stale.push(name);
    }
    expect(stale, 'education/library is out of date: npm run circuits').toEqual([]);
  }, 600_000);
});

describe('every circuit of the library in the application', () => {
  it('opens like a project file, draws a clean schematic and reaches a routed board without a finding', async () => {
    // The library the application ships: its own loader validates every circuit like a file the
    // user opens (schema, integrity, migration) and hands out an unsaved copy.
    const store = new CircuitLibraryStore(applicationCopy);
    const index = await store.index();
    expect(index.circuits.length).toBe(RECIPES.length);

    const surveys: CircuitSurvey[] = [];
    const problems: string[] = [];
    for (const entry of index.circuits) {
      const survey = await surveyCircuit(store, entry);
      surveys.push(survey);
      if (isClean(survey)) continue;
      problems.push(
        `${entry.id}: ${JSON.stringify({ drawing: survey.drawing, symbols: `${survey.symbols}/${survey.parts}`, footprints: `${survey.footprints}/${survey.parts}`, pending: survey.pending, unplaced: survey.unplaced, routing: survey.routing, failed: survey.failed, drc: survey.drc, notices: survey.notices })}`,
      );
    }
    expect(problems).toEqual([]);

    // Every part that is not a prototyping aid has a symbol and a footprint; whatever is wired to
    // the board instead of soldered to it (batteries, bench instruments, motors) got a connector.
    for (const survey of surveys) {
      expect(survey.parts, survey.id).toBeGreaterThan(0);
      expect(survey.components - survey.parts, `${survey.id}: one breadboard`).toBe(1);
      for (const [reference, recommended] of Object.entries(survey.decisions)) {
        expect(recommended, `${survey.id}: ${reference}`).toMatch(/^(screw_terminal_|pinheader_)/);
      }
    }
    const connections = surveys.reduce((sum, survey) => sum + Number(/^complete (\d+)\//.exec(survey.routing)?.[1] ?? 0), 0);
    expect(connections).toBeGreaterThan(2000);
  }, 600_000);

  it('routes every board completely after it was cut to the size of its parts', async () => {
    // "Kartı Sığdır" right after the automatic placement: the router then works on the smaller
    // board. Every circuit must still reach a finished board without a finding.
    const store = new CircuitLibraryStore(applicationCopy);
    const index = await store.index();
    const problems: string[] = [];
    let areaBefore = 0;
    let areaAfter = 0;
    for (const entry of index.circuits) {
      const survey = await surveyCircuit(store, entry, { fitBoard: 'before-routing' });
      if (!isClean(survey)) problems.push(`${entry.id}: ${JSON.stringify({ routing: survey.routing, failed: survey.failed, drc: survey.drc, unplaced: survey.unplaced, board: survey.board })}`);
      const fitted = survey.board.width * survey.board.height;
      const previous = survey.boardBeforeFit ? survey.boardBeforeFit.width * survey.boardBeforeFit.height : fitted;
      // The fit never makes a board larger than the placement left it.
      if (fitted > previous + 1e-6) problems.push(`${entry.id}: the board grew from ${previous} to ${fitted} mm²`);
      areaBefore += previous;
      areaAfter += fitted;
    }
    expect(problems).toEqual([]);
    // Over the whole library the boards shrink to well under two thirds of their area.
    expect(areaAfter / areaBefore).toBeLessThan(0.66);
    console.info(`[circuit-library] boards fitted to their parts: ${Math.round(areaBefore)} mm² -> ${Math.round(areaAfter)} mm² (${((100 * areaAfter) / areaBefore).toFixed(1)} %)`);
  }, 600_000);
});
