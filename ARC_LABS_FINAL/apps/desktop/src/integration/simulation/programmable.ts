/**
 * Which parts of a circuit can be given a program: boards that run Arduino source (and, for some,
 * compiled firmware) and memory chips that are filled before the simulation starts.
 *
 * The answer comes from the simulation model a definition is bound to, never from its name or
 * category: a board added to the library works here as soon as its model does.
 */
import { readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition } from '@notreda/shared';
import { createDefaultRegistry, sketchBoardInfo, type ModelRegistry, type SketchBoardInfo } from '@notreda/simulation';

/** Parameter of a memory model that carries its contents. */
export const MEMORY_PARAMETER = 'contents';

let registry: ModelRegistry | null = null;

/** The models of the engine; building the registry is not free, so there is one. */
export function modelRegistry(): ModelRegistry {
  registry ??= createDefaultRegistry();
  return registry;
}

export type Programmable = { kind: 'board'; modelId: string; info: SketchBoardInfo } | { kind: 'memory'; modelId: string };

const cache = new Map<string, Programmable | null>();

export function programmableModel(modelId: string): Programmable | null {
  let known = cache.get(modelId);
  if (known === undefined) {
    const info = sketchBoardInfo(modelId);
    const memory = info === null && (modelRegistry().get(modelId)?.parameters.some((parameter) => parameter.name === MEMORY_PARAMETER) ?? false);
    known = info !== null ? { kind: 'board', modelId, info } : memory ? { kind: 'memory', modelId } : null;
    cache.set(modelId, known);
  }
  return known;
}

export function programmablePart(definition: ComponentDefinition | null | undefined): Programmable | null {
  const binding = definition ? readSimulationExtension(definition) : null;
  return binding?.kind === 'model' ? programmableModel(binding.modelId) : null;
}
