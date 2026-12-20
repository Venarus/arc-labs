/**
 * Runs the parts of the expansion packages that are bound to a family model through the reference
 * circuit of their family (tests/support/family-circuits) - every part, one after the other.
 */
import type { ComponentDefinition } from '@notreda/shared';
import { readSimulationExtension } from '@notreda/components';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FamilyRecipe } from './family-circuits/passive';
import { FamilyPart, createFamilyRecorder } from './families';
import { loadFullLibrary, loadLibrary } from './library';

/** Parts of the expansion packages bound to each model of the engine. */
export async function expansionPartsByModel(): Promise<Map<string, FamilyPart[]>> {
  const core = await loadLibrary();
  const library = await loadFullLibrary();
  const byModel = new Map<string, FamilyPart[]>();
  for (const definition of library.definitions.values() as IterableIterator<ComponentDefinition>) {
    if (core.definitions.has(definition.id)) continue;
    if (readSimulationExtension(definition)?.kind !== 'model') continue;
    const part = new FamilyPart(definition);
    const list = byModel.get(part.modelId);
    if (list) list.push(part);
    else byModel.set(part.modelId, [part]);
  }
  return byModel;
}

/**
 * One test per family model: every part of the expansion packages bound to it goes through the
 * reference circuit. `expectedParts` pins the number of parts, so that a part that silently loses
 * its binding fails the suite.
 */
export function describeFamilies(suite: string, title: string, recipes: Readonly<Record<string, FamilyRecipe>>, expectedParts: Readonly<Record<string, number>>): void {
  describe(title, () => {
    const recorder = createFamilyRecorder(suite, title);
    let parts: Map<string, FamilyPart[]>;
    beforeAll(async () => {
      parts = await expansionPartsByModel();
    });
    afterAll(() => recorder.flush());

    for (const [modelId, recipe] of Object.entries(recipes)) {
      it(`${modelId}: ${recipe.circuit}`, async () => {
        const bound = parts.get(modelId) ?? [];
        expect(bound.length, `parts bound to "${modelId}"`).toBe(expectedParts[modelId]);
        // Every part is run, also after a failure: the list names all parts that are wrong.
        const failures: string[] = [];
        for (const part of bound) {
          try {
            await recipe.run(part, recorder);
          } catch (error) {
            failures.push(`${part.id}: ${error instanceof Error ? (error.message.split('\n')[0] ?? error.message) : String(error)}`);
          }
        }
        expect(failures).toEqual([]);
      }, 600_000);
    }
  });
}
