/** The blocks of a board in the project: every change writes the program of the board anew, in one undo step. */
import type { ProjectCommand } from '@notreda/core/src/core/project/commands';
import type { Id, Project } from '@notreda/shared';
import { generateCode, type GeneratedCode } from '../../../integration/blocks/generate';
import { BLOCKS_EXTENSION, readProgram, readStored, storedForm, type BlockProgram } from '../../../integration/blocks/program';
import { partOptions, type WiredUse } from '../../../integration/blocks/start';
import { readSimulationSettings, SIMULATION_EXTENSION_KEY } from '../../../integration/simulation/settings';
import type { BoardPart } from '../../../integration/simulation/workbench/boards';
import { dispatchSafely } from '../../app/actions';
import { session } from '../../app/services';

type Boards = Readonly<Record<Id, object>>;
const boardsIn = (project: Project | null): Boards => (project?.extensions?.[BLOCKS_EXTENSION] as { boards?: Boards } | undefined)?.boards ?? {};

/** The names of the blocks are kept with the stored program, also when the project goes back to it with an undo. */
const known = new WeakMap<object, BlockProgram>();

export interface BoardBlocks {
  program: BlockProgram;
  /** The text on the board is another one than the blocks wrote: it was changed by hand. */
  overwritten: boolean;
}

export function blocksOf(project: Project | null, boardId: Id): BoardBlocks | null {
  const entry = boardsIn(project)[boardId];
  const stored = readStored(project, boardId);
  if (!entry || !stored) return null;
  let program = known.get(entry);
  if (!program) {
    program = readProgram(stored.program);
    known.set(entry, program);
  }
  const { sketches, firmware } = readSimulationSettings(project);
  return { program, overwritten: sketches[boardId]?.source !== stored.code || firmware[boardId] !== undefined };
}

export const codeOf = (project: Project, board: BoardPart, uses: readonly WiredUse[], program: BlockProgram, language: 'tr' | 'en'): GeneratedCode =>
  generateCode(program, board.info, { language, title: project.name, parts: partOptions(uses) });

export function storeBlocks(board: BoardPart, uses: readonly WiredUse[], program: BlockProgram, language: 'tr' | 'en', coalesceKey?: string): void {
  const project = session.getDocument();
  if (!project) return;
  const { code } = codeOf(project, board, uses, program, language);
  const entry = storedForm({ program, code });
  known.set(entry, program);
  const settings = readSimulationSettings(project);
  const { [board.id]: _firmware, ...firmware } = settings.firmware;
  const sketches = { ...settings.sketches, [board.id]: { name: language === 'en' ? 'blocks.ino' : 'bloklar.ino', source: code } };
  const commands: ProjectCommand[] = [
    { type: 'extensions/set', key: BLOCKS_EXTENSION, value: { boards: { ...boardsIn(project), [board.id]: entry } } },
    { type: 'extensions/set', key: SIMULATION_EXTENSION_KEY, value: { ...settings, firmware, sketches } },
  ];
  // An operating point is one moment: a program would never be seen to run.
  if (project.settings.simulation.analysis === 'dc-operating-point') commands.push({ type: 'project/update-settings', simulation: { analysis: 'interactive' } });
  dispatchSafely(() => session.dispatch({ type: 'batch', label: 'blocks/change', commands }, { label: 'blocks/change', ...(coalesceKey ? { coalesceKey: `blocks:${board.id}:${coalesceKey}` } : {}) }));
}
