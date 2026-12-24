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
    const fitting = (modelId: string) => examplesFor(boards.find((board) => board.modelId === modelId)!.info).map((example) => example.id);
    // An Uno has pins for all of them, but neither WiFi nor MicroPython.
    expect(fitting('arduino-uno')).toEqual(EXAMPLES.filter((example) => example.group !== 'network' && example.group !== 'python').map((example) => example.id));
    for (const modelId of ['esp32', 'esp8266', 'raspberry-pi-pico-w']) expect(fitting(modelId)).toEqual(expect.arrayContaining(['web-server', 'http-client', 'mqtt', 'py-blink', 'py-oled', 'py-web']));
    expect(fitting('raspberry-pi-pico')).not.toContain('py-web');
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
