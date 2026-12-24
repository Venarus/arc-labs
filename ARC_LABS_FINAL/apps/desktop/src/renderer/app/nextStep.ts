/**
 * What a new circuit needs next. The simple view points at one step at a time: put parts on the
 * bench, join them, run the circuit. A circuit that ran once needs no pointer any more.
 */
import type { Project } from '@notreda/shared';

export type NextStep = 'start' | 'parts' | 'wire' | 'run';

/** What a circuit is built on: with nothing else on the bench it still needs its first part. */
const isCarrier = (definitionId: string): boolean => definitionId.startsWith('breadboard-') || definitionId.startsWith('board-');

/**
 * @param project the open project
 * @param everRan the circuit was run since it was opened (or is running now)
 */
export function nextStep(project: Pick<Project, 'components' | 'wires'> | null, everRan: boolean): NextStep | null {
  if (!project) return null;
  if (project.components.length === 0) return 'start';
  if (everRan) return null;
  // A lead in a hole of the breadboard is a connection too, but not one the user drew.
  if (project.wires.some((wire) => wire.kind !== 'contact')) return 'run';
  return project.components.every((component) => isCarrier(component.definitionId)) ? 'parts' : 'wire';
}
