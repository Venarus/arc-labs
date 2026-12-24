/**
 * The puzzles: every one is unsolved as it is given, and the circuit it was made from solves it with the
 * number of parts the puzzle calls the shortest solution. Computed by the real engine.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Project } from '@notreda/shared';
import { createSimulationEngine } from '@notreda/simulation';
import { checkGoals } from '../../apps/desktop/src/integration/simulation/goals';
import { runHeadless, type HeadlessEngine } from '../../apps/desktop/src/integration/simulation/headless';
import { countParts, preparePuzzle, PUZZLES, starsFor, type Puzzle } from '../../apps/desktop/src/renderer/tools/learn/puzzles';
import { loadFullLibrary, workspaceRoot, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});

const resolve = (id: string) => library.resolver(id);
const original = (puzzle: Puzzle): Project => JSON.parse(readFileSync(path.join(workspaceRoot, 'education/library/projects', `${puzzle.circuitId}.json`), 'utf8')) as Project;
const outcomes = (project: Project, puzzle: Puzzle) => {
  const engine = createSimulationEngine({ locale: 'tr' }) as unknown as HeadlessEngine;
  return checkGoals(puzzle.goals, (state, after) => runHeadless(engine, project, { resolve, ...(state ? { state } : {}), ...(after === undefined ? {} : { after }) }), 'tr');
};

describe.each(PUZZLES.map((puzzle) => [puzzle.id, puzzle] as const))('%s', (_id, puzzle) => {
  it('is solved by the circuit it was made from, with the parts it says', async () => {
    const complete = original(puzzle);
    const given = preparePuzzle(complete, puzzle, resolve);
    const found = await outcomes(complete, puzzle);
    expect(found.filter((entry) => !entry.met).map((entry) => `${entry.goal.text[0]}: ${entry.found}`)).toEqual([]);
    expect(countParts(complete, resolve) - countParts(given, resolve)).toBe(puzzle.par);
  });

  it('is not solved as it is given', async () => {
    const found = await outcomes(preparePuzzle(original(puzzle), puzzle, resolve), puzzle);
    expect(found.every((entry) => entry.met)).toBe(false);
  });
});

it('sees a part beyond its limits', async () => {
  const puzzle = PUZZLES.find((entry) => entry.id === 'ledi-koru') as Puzzle;
  const complete = original(puzzle);
  const careless = { ...complete, components: complete.components.map((part) => (part.reference === 'R1' ? { ...part, parameters: { ...part.parameters, resistance: 10 } } : part)) };
  const safe = (await outcomes(careless, puzzle)).find((entry) => entry.goal.kind === 'safe');
  expect(safe?.met).toBe(false);
  expect(safe?.found).toMatch(/^(D1|R1): /);
});

it('gives fewer stars for more parts, never none', () => {
  const puzzle = PUZZLES[1] as Puzzle;
  expect([0, 1, 2, 3, 9].map((added) => starsFor(puzzle, added))).toEqual([3, 3, 2, 1, 1]);
  expect(new Set(PUZZLES.map((entry) => entry.id)).size).toBe(PUZZLES.length);
});
