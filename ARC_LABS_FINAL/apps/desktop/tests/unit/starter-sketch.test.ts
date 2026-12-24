/**
 * "Create code from the circuit": what is written for every part the generator knows compiles on every
 * board, in both languages, and uses the part. The parts are taken from the registry of the engine, so a
 * new rule in `starter.ts` is covered here without a change.
 */
import { describe, expect, it } from 'vitest';
import { checkBoardSketch, createDefaultRegistry, sketchBoardInfo, type SketchBoardInfo } from '@notreda/simulation';
import { buildStarter, STARTER_MODELS, type StarterUse } from '../../src/integration/simulation/workbench/starter';

const models = new Map(createDefaultRegistry().list().map((model) => [model.modelId, model]));
const boards = [...models.keys()].flatMap((modelId) => {
  const info = sketchBoardInfo(modelId);
  return info ? [{ modelId, info }] : [];
});
const uno = boards.find((board) => board.modelId === 'arduino-uno') as (typeof boards)[number];

/** The far end of a part with two ends: a lamp hangs between a pin and ground, a contact as well. */
const RETURN = /^(cathode|neg|2|com|common|k)$/i;
/** Pins that carry a voltage to be measured, by the name they have in the models. */
const ANALOG = /^(out|ao|aout|wiper|vo|vrx|vry|x|y)$/i;

/**
 * A part wired the way its pins ask for: buses to the bus pins of the board, voltages to analog pins,
 * everything else to the free digital pins. `taken` keeps two parts off the same pin.
 */
function use(modelId: string, reference: string, info: SketchBoardInfo, taken: Set<string>, parameters: Record<string, unknown> = {}): StarterUse {
  const model = models.get(modelId);
  if (!model) throw new Error(`the engine has no model "${modelId}"`);
  const named = (name: string) => info.pins.find((pin) => pin.code === name || pin.id === name);
  const free = (suits: (pin: SketchBoardInfo['pins'][number]) => boolean) => info.pins.find((pin) => suits(pin) && !taken.has(pin.id));
  const pins: Record<string, SketchBoardInfo['pins'][number]> = {};
  const rails: Record<string, 'ground' | 'supply'> = {};
  const twoEnds = model.pins.length === 2;
  // A resistance that follows light or heat is measured as a voltage, whatever its ends are called.
  const measured = (name: string) => ANALOG.test(name) || (twoEnds && /resistor|thermistor/.test(modelId));
  for (const { id: name, role } of model.pins) {
    const bus = info.i2c && /^sda$/i.test(name) ? named(info.i2c.sda) : info.i2c && /^scl$/i.test(name) ? named(info.i2c.scl) : undefined;
    const pin = bus ?? free((candidate) => (measured(name) ? candidate.analog : !candidate.inputOnly && !candidate.analog)) ?? free((candidate) => !candidate.inputOnly);
    if (role === 'ground' || RETURN.test(name) || (twoEnds && name === 'b')) rails[name] = 'ground';
    else if (role === 'power') rails[name] = 'supply';
    else if (pin) {
      pins[name] = pin;
      if (!bus) taken.add(pin.id);
    }
  }
  const defaults = Object.fromEntries(model.parameters.map((parameter) => [parameter.name, parameter.default]));
  return { reference, name: model.displayName.tr, modelId, parameters: { ...defaults, ...parameters }, pins, rails };
}

const problemsOf = (modelId: string, source: string): string[] =>
  checkBoardSketch(modelId, source).map((problem) => `${problem.line}: ${problem.message}\n${source.split('\n')[problem.line - 1]}`);

describe('code from the circuit', () => {
  it('knows its parts under names the engine has', () => {
    expect(STARTER_MODELS.length).toBeGreaterThan(50);
    expect(STARTER_MODELS.filter((modelId) => !models.has(modelId))).toEqual([]);
  });

  it('uses every part it has a rule for', () => {
    const unused = STARTER_MODELS.filter((modelId) => {
      const { parts } = buildStarter([use(modelId, 'X1', uno.info, new Set())], uno.info, 'tr', 'Deneme');
      return !parts.includes('X1');
    });
    expect(unused).toEqual([]);
  });

  for (const { modelId: board, info } of boards) {
    it(`compiles for every part on ${board}`, () => {
      const failures = STARTER_MODELS.flatMap((modelId) =>
        (['tr', 'en'] as const).flatMap((locale) => {
          const { source } = buildStarter([use(modelId, 'X1', info, new Set())], info, locale, 'Deneme');
          return problemsOf(board, source).map((problem) => `${modelId} (${locale}) ${problem}`);
        }),
      );
      expect(failures).toEqual([]);
    });
  }

  it('joins inputs and outputs: every part together with a button, a knob, a lamp and a display', () => {
    const failures = STARTER_MODELS.flatMap((modelId) => {
      const taken = new Set<string>();
      const uses = [
        use(modelId, 'X1', uno.info, taken),
        use('push-button', 'SW1', uno.info, taken),
        use('potentiometer', 'RV1', uno.info, taken),
        use('led', 'D1', uno.info, taken),
        use('oled-ssd1306', 'U1', uno.info, taken),
      ];
      return problemsOf(uno.modelId, buildStarter(uses, uno.info, 'tr', 'Deneme').source).map((problem) => `${modelId} ${problem}`);
    });
    expect(failures).toEqual([]);
  });

  it('gives two parts of a kind names of their own and says what it could not use', () => {
    const taken = new Set<string>();
    const uses = [use('led', 'D1', uno.info, taken), use('led', 'D2', uno.info, taken), { ...use('led', 'D3', uno.info, taken), modelId: 'bilinmeyen' }];
    const { source, parts } = buildStarter(uses, uno.info, 'tr', 'İki lamba');
    expect(problemsOf(uno.modelId, source)).toEqual([]);
    expect(parts).toEqual(['D1', 'D2']);
    expect(source).toMatch(/^\/\/ İki lamba\n/);
    expect(source).toMatch(/D3 .* bu parça için kod eklenmedi/);
    const names = [...source.matchAll(/^const int (\w+) =/gm)].map((match) => match[1]);
    expect(new Set(names).size).toBe(names.length);
  });

  it('blinks the light of the board when nothing is wired to it', () => {
    for (const { modelId, info } of boards) {
      const { source, parts } = buildStarter([], info, 'tr', 'Boş');
      expect(parts).toEqual([]);
      expect(problemsOf(modelId, source)).toEqual([]);
      expect(source.includes('LED_BUILTIN')).toBe(info.led !== null);
    }
  });
});
