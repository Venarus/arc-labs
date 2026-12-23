/**
 * Every example of the code editor compiles on every board it is offered for. The examples take their
 * pins from the board, so a new board profile is covered here without a change.
 */
import { describe, expect, it } from 'vitest';
import { checkBoardSketch, createDefaultRegistry, sketchBoardInfo } from '@notreda/simulation';
import { EXAMPLES, emptySketch, examplesFor, exampleSource } from '../../src/integration/simulation/workbench/sketches';

const boards = createDefaultRegistry()
  .list()
  .flatMap(({ modelId }) => {
    const info = sketchBoardInfo(modelId);
    return info ? [{ modelId, info }] : [];
  });

describe('example programs', () => {
  it('knows the boards of the engine', () => {
    expect(boards.length).toBeGreaterThan(20);
    expect(examplesFor(boards.find((board) => board.modelId === 'arduino-uno')!.info)).toHaveLength(EXAMPLES.length);
  });

  for (const { modelId, info } of boards) {
    it(`compiles on ${modelId}`, () => {
      const offered = examplesFor(info);
      expect(offered.length).toBeGreaterThan(0);
      const failures = offered.flatMap((example) =>
        (['tr', 'en'] as const).flatMap((locale) =>
          checkBoardSketch(modelId, exampleSource(example, info, locale) ?? '').map((problem) => `${example.id} (${locale}) ${problem.line}: ${problem.message}`),
        ),
      );
      expect(failures).toEqual([]);
      expect(checkBoardSketch(modelId, emptySketch('tr'))).toEqual([]);
    });
  }
});
