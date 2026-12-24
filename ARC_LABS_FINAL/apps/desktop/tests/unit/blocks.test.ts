/** Blocks: the tree of a program, the code it stands for and what a project keeps of it. */
import { describe, expect, it } from 'vitest';
import { checkBoardSketch, createDefaultRegistry, sketchBoardInfo, type SketchBoardInfo } from '@notreda/simulation';
import { generateCode, identifier } from '../../src/integration/blocks/generate';
import { BLOCKS_EXTENSION, countBlocks, duplicateBlock, EMPTY_PROGRAM, findBlock, fits, insertBlock, makeBlock, moveBlock, readProgram, readStored, removeBlock, setSlot, storedForm, type BlockProgram } from '../../src/integration/blocks/program';
import { BLOCK_TYPES, specOf, type BlockType, type Slot } from '../../src/integration/blocks/spec';
import { firstProgram, freshBlock, partOptions, pinChoices, type WiredUse } from '../../src/integration/blocks/start';

const uno = sketchBoardInfo('arduino-uno') as SketchBoardInfo;
const boards = createDefaultRegistry()
  .list()
  .map((model) => ({ modelId: model.modelId, info: sketchBoardInfo(model.modelId) }))
  .filter((board): board is { modelId: string; info: SketchBoardInfo } => board.info !== null);
const write = (program: BlockProgram, info = uno, language: 'tr' | 'en' = 'tr') => generateCode(program, info, { language, title: 'Deneme' });
const loop = (...steps: ReturnType<typeof makeBlock>[]): BlockProgram => ({ setup: [], loop: steps });
const pinOf = (code: string) => uno.pins.find((pin) => pin.code === code)!;
const use = (reference: string, modelId: string, pins: Record<string, string>, parameters = {}): WiredUse => ({ reference, name: reference, modelId, parameters, pins: Object.fromEntries(Object.entries(pins).map(([name, code]) => [name, pinOf(code)])) });

describe('the code of the blocks', () => {
  it('reads like a program written by hand', () => {
    const program: BlockProgram = {
      setup: [makeBlock('print', { text: 'Hazır' })],
      loop: [
        makeBlock('set', { name: 'ışık', value: makeBlock('analog', { pin: 'A0' }) }),
        makeBlock('ifelse', { test: makeBlock('compare', { a: makeBlock('get', { name: 'ışık' }), is: '<', b: '300' }) }, [makeBlock('write', { pin: '9', level: 'HIGH' })], [makeBlock('power', { pin: '10', level: makeBlock('math', { a: makeBlock('get', { name: 'ışık' }), sign: '/', b: '4' }) })]),
        makeBlock('repeat', { times: '3' }, [makeBlock('toggle', { pin: '9' }), makeBlock('wait', { ms: '100' })]),
      ],
    };
    const { code, owners, problems } = write(program);
    expect(problems).toEqual([]);
    expect(code).toBe(`// Deneme: bloklardan oluşturuldu

long isik = 0;

void setup() {
  pinMode(9, OUTPUT);
  pinMode(10, OUTPUT);
  Serial.begin(9600);
  Serial.println("Hazır");
}

void loop() {
  isik = analogRead(A0);
  if (isik < 300) {
    digitalWrite(9, HIGH);
  } else {
    analogWrite(10, isik / 4.0);
  }
  for (int i = 0; i < 3; i++) {
    digitalWrite(9, !digitalRead(9));
    delay(100);
  }
}
`);
    // Every line knows its block: the "else" belongs to the block around it.
    const lines = code.split('\n');
    expect(owners).toHaveLength(lines.length - 1);
    expect(owners[lines.indexOf('  } else {')]).toBe(program.loop[1]?.id);
    expect(owners[lines.indexOf('    delay(100);')]).toBe(program.loop[2]?.body?.[1]?.id);
    expect(owners[lines.indexOf('void loop() {')]).toBeNull();
  });

  it('every block compiles on every board, in both languages', () => {
    const wrong: string[] = [];
    for (const { modelId, info } of boards) {
      for (const type of BLOCK_TYPES) {
        const spec = specOf(type);
        const fill = Object.fromEntries(Object.entries(spec.slots as Record<string, Slot>).filter(([, slot]) => slot.kind === 'test').map(([name]) => [name, freshBlock('pressed', info, [])]));
        const block = freshBlock(type, info, [], fill, [freshBlock('wait', info, [])], [freshBlock('wait', info, [])]);
        const step = spec.shape === 'step' ? block : spec.shape === 'test' ? freshBlock('if', info, [], { test: block }) : spec.isText ? freshBlock('print', info, [], { text: block }) : freshBlock('set', info, [], { name: 'deger', value: block });
        const { code, problems } = write(loop(step), info, type.length % 2 ? 'tr' : 'en');
        const found = checkBoardSketch(modelId, code);
        if (['arduino-uno', 'arduino-mega-2560', 'esp32', 'raspberry-pi-pico'].includes(modelId)) for (const problem of problems) wrong.push(`${modelId} ${type}: ${problem.text}`);
        // A board without a library or without such a pin says so at the block; anything else must be right.
        if (found.length > 0 && problems.length === 0) wrong.push(`${modelId} ${type}: ${found[0]?.line}: ${found[0]?.message}`);
      }
    }
    expect(boards.length).toBeGreaterThan(20);
    expect(wrong).toEqual([]);
  }, 60_000);

  it('numbers keep their kind: a variable that gets a fraction is a float, also over another variable', () => {
    const { code } = write(loop(makeBlock('set', { name: 'a', value: makeBlock('get', { name: 'b' }) }), makeBlock('set', { name: 'b', value: makeBlock('distance', { trig: '7', echo: '8' }) }), makeBlock('change', { name: 'c' })));
    expect(code).toContain('float a = 0;');
    expect(code).toContain('float b = 0;');
    expect(code).toContain('long c = 0;');
    expect(code).toContain('c++;');
    const mixed = write(loop(makeBlock('print', { text: makeBlock('math', { a: makeBlock('math', { a: '1', sign: '+', b: '2' }), sign: '*', b: '-3' }) })));
    expect(mixed.code).toContain('Serial.println((1 + 2) * (-3));');
  });

  it('says at the block what is missing or contradicts itself', () => {
    const [test, number, both, serial] = [makeBlock('if'), makeBlock('wait', { ms: 'çok' }), makeBlock('high', { pin: '9' }), makeBlock('write', { pin: '1' })];
    const { problems, code } = write(loop(test, number, makeBlock('write', { pin: '9' }), makeBlock('until', { test: both }), serial, makeBlock('print')));
    expect(problems.map((problem) => problem.block)).toEqual([test.id, number.id, both.id, serial.id]);
    expect(checkBoardSketch('arduino-uno', code)).toEqual([]);
  });

  it('text cannot break out of its quotes and names become names', () => {
    expect(write(loop(makeBlock('print', { text: 'a "b" \\ c\nd' }))).code).toContain('Serial.println("a \\"b\\" \\\\ c d");');
    expect(['ışık değeri', '2. sayı', 'int', 'A0', '', '%%', 'toplam'].map(identifier)).toEqual(['isik_degeri', 'n2_sayi', 'int_', 'A0_', 'x', 'x', 'toplam']);
  });
});

describe('the tree of the blocks', () => {
  const inner = makeBlock('wait');
  const outer = makeBlock('if', { test: makeBlock('pressed', { pin: '2' }) }, [inner]);
  const program: BlockProgram = { setup: [], loop: [outer, makeBlock('toggle')] };

  it('steps go into lists, values into gaps they fit', () => {
    const value = makeBlock('analog', { pin: 'A0' });
    const filled = insertBlock(program, value, { kind: 'slot', block: inner.id, slot: 'ms' });
    expect(findBlock(filled, inner.id)?.slots.ms).toBe(value);
    expect(insertBlock(program, value, { kind: 'slot', block: outer.id, slot: 'test' })).toBe(program);
    expect(insertBlock(program, value, { kind: 'list', list: 'loop', before: null })).toBe(program);
    const step = makeBlock('write');
    expect(insertBlock(program, step, { kind: 'list', list: `${outer.id}.body`, before: inner.id }).loop[0]?.body).toEqual([step, inner]);
    expect(insertBlock(program, step, { kind: 'list', list: 'setup', before: null }).setup).toEqual([step]);
    expect([fits('pressed', { kind: 'test' }), fits('analog', { kind: 'test' }), fits('analog', { kind: 'text', start: '' }), fits('wait', { kind: 'number', start: '' }), fits('join', { kind: 'number', start: '' }), fits('join', { kind: 'text', start: '' })]).toEqual([true, false, true, false, false, true]);
  });

  it('a block moves with what is in it, but never into itself', () => {
    expect(moveBlock(program, outer.id, { kind: 'list', list: `${outer.id}.body`, before: null })).toBe(program);
    const moved = moveBlock(program, outer.id, { kind: 'list', list: 'setup', before: null });
    expect([moved.setup.length, moved.loop.length, countBlocks(moved)]).toEqual([1, 1, countBlocks(program)]);
    const out = moveBlock(program, inner.id, { kind: 'list', list: 'loop', before: null });
    expect(out.loop.map((block) => block.type)).toEqual(['if', 'toggle', 'wait']);
    expect(out.loop[0]?.body).toEqual([]);
  });

  it('a gap gets its first text back when its block is taken out, and unchanged programs stay the same object', () => {
    const value = makeBlock('analog');
    const filled = insertBlock(program, value, { kind: 'slot', block: inner.id, slot: 'ms' });
    expect(findBlock(removeBlock(filled, value.id), inner.id)?.slots.ms).toBe('500');
    expect(removeBlock(program, 'nobody')).toBe(program);
    expect(setSlot(program, inner.id, 'ms', '500')).toBe(program);
    const { program: doubled, copy } = duplicateBlock(program, outer.id);
    expect(countBlocks(doubled)).toBe(7);
    expect(copy).not.toBe(outer.id);
    expect(new Set([...JSON.stringify(doubled).matchAll(/"id":"(\w+)"/g)].map((match) => match[1])).size).toBe(7);
  });

  it('comes back from a project as it was, and what is broken is left out', () => {
    const stored = storedForm({ program, code: 'x' });
    const project = { extensions: { [BLOCKS_EXTENSION]: { boards: { a: JSON.parse(JSON.stringify(stored)) } } } } as never;
    const read = readStored(project, 'a');
    expect(read?.code).toBe('x');
    expect(write(readProgram(read?.program)).code).toBe(write(program).code);
    expect(readStored(project, 'b')).toBeNull();
    expect(readProgram(null)).toEqual(EMPTY_PROGRAM);
    const odd = readProgram({ setup: 'x', loop: [{ type: 'explode' }, { type: 'analog' }, { type: 'wait', slots: { ms: { type: 'pressed' }, more: 1 } }, 5] });
    expect(odd.loop.map((block) => [block.type, block.slots])).toEqual([['wait', { ms: '500' }]]);
    let deep: unknown = { type: 'if', slots: {}, body: [] };
    for (let level = 0; level < 60; level += 1) deep = { type: 'if', slots: {}, body: [deep] };
    expect(countBlocks(readProgram({ loop: [deep] }))).toBeLessThan(30);
    expect(countBlocks(readProgram({ loop: Array(1000).fill({ type: 'wait' }) }))).toBe(400);
  });
});

describe('blocks for a circuit', () => {
  it('pins of the parts come first and are chosen for the block that is meant for them', () => {
    const uses = [use('D1', 'led', { anode: '6' }), use('S1', 'push-button', { a: '4' }), use('RV1', 'potentiometer', { wiper: 'A2' }), use('U1', 'ultrasonic-hc-sr04', { trig: '7', echo: '8' })];
    const chosen = (type: BlockType) => freshBlock(type, uno, uses).slots;
    expect(chosen('write').pin).toBe('6');
    expect(chosen('pressed').pin).toBe('4');
    expect(chosen('analog').pin).toBe('A2');
    expect(chosen('distance')).toMatchObject({ trig: '7', echo: '8' });
    expect(pinChoices({ kind: 'pin', pins: 'pwm' }, uno, uses)[0]).toEqual({ code: '6', label: 'D1' });
    expect(pinChoices({ kind: 'pin', pins: 'output' }, uno, uses).find((choice) => choice.code === '13')?.label).toBe('LED_BUILTIN');
    expect(partOptions([use('U2', 'lcd-i2c-backpack', {}, { i2cAddress: '0x3F' }), use('L1', 'ws2812b', { din: '6' }, { leds: 12 })])).toEqual({ lcdAddress: 0x3f, pixelCount: 12 });
  });

  it('begins with a program that does something with what is wired', () => {
    const cases: WiredUse[][] = [[], [use('D1', 'led', { anode: '9' })], [use('D1', 'led', { anode: '9' }), use('S1', 'push-button', { a: '2' })], [use('U1', 'ultrasonic-hc-sr04', { trig: '7', echo: '8' }), use('D1', 'led', { anode: '9' })], [use('S1', 'dht11', { data: '4' })], [use('M1', 'servo-motor', { signal: '9' }), use('RV1', 'potentiometer', { wiper: 'A0' })], [use('M1', 'servo-motor', { signal: '9' })], [use('RV1', 'potentiometer', { wiper: 'A0' })]];
    for (const uses of cases) {
      for (const language of ['tr', 'en'] as const) {
        const { code, problems } = write(firstProgram(uno, uses, language), uno, language);
        expect([problems, checkBoardSketch('arduino-uno', code)], code).toEqual([[], []]);
      }
    }
    expect(write(firstProgram(uno, cases[4]!, 'tr')).code).toContain('DHT dht4(4, DHT11);');
    expect(write(firstProgram(uno, cases[2]!, 'tr')).code).toContain('pinMode(2, INPUT_PULLUP);');
  });
});
