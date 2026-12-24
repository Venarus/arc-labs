/** What is being learned at the moment: the open lesson, puzzle or homework. Lives as long as its document is open. */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { Project } from '@notreda/shared';
import { projectController } from '../../app/projectController';
import { resolveDefinition, session, updateSettings } from '../../app/services';
import { settingsStore, uiStore } from '../../app/stores';
import { countParts, preparePuzzle, type Puzzle } from './puzzles';

export interface LearnState {
  kind: 'lesson' | 'puzzle' | 'homework' | null;
  id: string | null;
  /** The document as it was opened. */
  start: Project | null;
  /** Tasks of a lesson that are done, by position. */
  done: readonly number[];
}

const NOTHING: LearnState = { kind: null, id: null, start: null, done: [] };
export const learnStore = createStore<LearnState>(NOTHING);

// Another project was opened: the lesson is over.
session.subscribe(() => {
  const { start } = learnStore.getState();
  if (start && session.getDocument()?.id !== start.id) learnStore.setState(NOTHING);
});

export function beginLearning(kind: NonNullable<LearnState['kind']>, id: string): void {
  learnStore.setState({ kind, id, start: session.getDocument(), done: [] });
}

export const endLearning = (): void => learnStore.setState(NOTHING);

/** The copy of a lesson or a puzzle is replaced without asking; the user's own work never is. */
const mayReplace = (): boolean => {
  const { kind, start } = learnStore.getState();
  return (kind === 'lesson' || kind === 'puzzle') && start !== null && session.getDocument()?.id === start.id;
};

export async function openLesson(circuitId: string): Promise<boolean> {
  if (!(await projectController.openCircuit(circuitId, { ask: !mayReplace() }))) return false;
  beginLearning('lesson', circuitId);
  uiStore.setState({ workspace: 'design3d', benchCard: 'lessons' });
  void updateSettings({ learning: { lastLesson: circuitId } });
  return true;
}

export async function openPuzzle(puzzle: Puzzle): Promise<boolean> {
  if (!(await projectController.openCircuit(puzzle.circuitId, { ask: !mayReplace(), prepare: (project) => preparePuzzle(project, puzzle, resolveDefinition) }))) return false;
  beginLearning('puzzle', puzzle.id);
  uiStore.setState({ workspace: 'design3d', benchCard: 'puzzles' });
  return true;
}

/** Parts added to a puzzle so far. */
export const addedParts = (start: Project, now: Project): number => Math.max(0, countParts(now, resolveDefinition) - countParts(start, resolveDefinition));

/** Keeps the best result of a lesson or a puzzle. */
export function recordStars(kind: 'lessons' | 'puzzles', id: string, stars: number): void {
  const { learning } = settingsStore.getState().settings;
  if ((learning[kind][id] ?? 0) >= stars) return;
  void updateSettings({ learning: { [kind]: { ...learning[kind], [id]: stars } } });
}
