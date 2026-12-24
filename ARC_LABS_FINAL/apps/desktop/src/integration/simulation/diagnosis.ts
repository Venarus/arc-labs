/** What the advisor needs to know about the open project beyond its circuit: programs, results, burnt parts. */
import type { ComponentDefinition, Project, SimulationResult } from '@notreda/shared';
import { examineCircuit, type Finding } from './advisor';
import type { BurntPart } from './damage';
import { readSimulationSettings } from './settings';
import { pinsOfSketch } from './sketchPins';
import { boardsOf, modelPinsOf } from './workbench/boards';

export interface DiagnosisInput {
  project: Project;
  resolve(definitionId: string): ComponentDefinition | undefined;
  result: SimulationResult | null;
  burnt: ReadonlyMap<string, BurntPart>;
  locale: 'tr' | 'en';
}

/** Findings of the advisor for the open circuit, the most serious ones first. */
export function diagnose({ project, resolve, result, burnt, locale }: DiagnosisInput): Finding[] {
  const settings = readSimulationSettings(project);
  const programPins = new Map<string, string[]>();
  const boardsWithoutProgram: string[] = [];
  for (const board of boardsOf(project)) {
    // A board with a compiled program runs that one; which pins it uses cannot be read from it.
    if (settings.firmware[board.id]) continue;
    const source = settings.sketches[board.id]?.source ?? '';
    if (source.trim().length === 0) {
      boardsWithoutProgram.push(board.id);
      continue;
    }
    const component = project.components.find((candidate) => candidate.id === board.id);
    const pinMap = component ? modelPinsOf(component) : {};
    // The LED of the board itself needs no wire.
    const own = board.info.pins.find((pin) => pin.number === board.info.led?.number)?.id;
    programPins.set(
      board.id,
      pinsOfSketch(source, board.info)
        .filter((pin) => pin !== own)
        .map((pin) => pinMap[pin] ?? pin),
    );
  }
  return examineCircuit({ project, resolve, result, burnt, programPins, boardsWithoutProgram, locale });
}
