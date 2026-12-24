/** What a language model answers is checked against the library and the compiler before it is offered. */
import { beforeAll, describe, expect, it } from 'vitest';
import { askForCircuit, circuitPrompt, jsonIn, KIT, kitList, photoPrompt, readAnswer } from '../../apps/desktop/src/integration/assistant/model';
import { assembleCircuit } from '../../apps/desktop/src/integration/build/assemble';
import { readSimulationExtension } from '@notreda/components';
import { loadFullLibrary, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});
const resolve = (id: string) => library.resolver(id);

const BLINK = {
  understood: true,
  summary: 'LED yanıp söner.',
  notes: ['LED’in uzun bacağı dirence gider.'],
  name: 'Yanıp sönen LED',
  parts: [
    { ref: 'A1', id: 'board-arduino-uno-r3' },
    { ref: 'R1', id: 'resistor-axial', values: { resistance: 330, nonsense: 5 } },
    { ref: 'D1', id: 'led-5mm' },
  ],
  nets: { GND: ['A1.GND', 'D1.cathode'], LED: ['R1.2', 'D1.anode'], D13: ['A1.D13', 'R1.1'] },
  code: 'void setup() {\n  pinMode(13, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}\n',
};
const say = (value: object): string => JSON.stringify(value);
const without = (changes: object): string => say({ ...BLINK, ...changes });

describe('the kit', () => {
  it('names only parts that exist and are simulated', () => {
    for (const id of KIT) {
      const definition = resolve(id);
      expect(definition, id).toBeDefined();
      expect(definition ? readSimulationExtension(definition)?.kind : null, id).toBe('model');
    }
  });

  it('is told to the model with pins and values', () => {
    const list = kitList(resolve);
    expect(list.split('\n')).toHaveLength(KIT.length);
    expect(list).toMatch(/^led-5mm \| .* \| pins: anode, cathode/m);
    expect(circuitPrompt('tr', resolve)).toContain('Turkish');
    expect(photoPrompt('en', resolve)).toContain('Do not invent');
  });
});

describe('the answer of a model', () => {
  it('is found between words and code fences', () => {
    expect(jsonIn('Tabii! İşte:\n```json\n{"a": "}{", "b": {"c": 1}}\n```\nKolay gelsin {')).toEqual({ a: '}{', b: { c: 1 } });
    expect(jsonIn('Yok.')).toBeNull();
    expect(jsonIn('{"a": 1')).toBeNull();
  });

  it('becomes a circuit that can be built', () => {
    const { proposal, problems } = readAnswer(`\`\`\`json\n${say(BLINK)}\n\`\`\``, resolve, 'LED yaksın');
    expect(problems).toEqual([]);
    expect(proposal?.plan.parts[1]?.parameters).toEqual({ resistance: 330 });
    expect(proposal?.plan.rails).toEqual({ minus: 'GND' });
    const { project, dropped } = assembleCircuit(proposal!.plan, { appVersion: '0.0.0', resolve });
    expect(dropped).toEqual([]);
    expect(project.components.map((component) => component.reference)).toEqual(expect.arrayContaining(['A1', 'R1', 'D1']));
    expect(proposal?.plan.description).toBe('LED yaksın');
  });

  it('is refused with a reason for every fault', () => {
    const fault = (changes: object): string => readAnswer(without(changes), resolve).problems.join('\n');
    expect(fault({ parts: [...BLINK.parts, { ref: 'X1', id: 'flux-capacitor' }] })).toMatch(/X1: there is no part "flux-capacitor"/);
    expect(fault({ nets: { ...BLINK.nets, LED: ['R1.2', 'D1.plus'] } })).toMatch(/D1 has no pin "plus"; its pins are anode, cathode/);
    expect(fault({ nets: { ...BLINK.nets, X: ['A1.D13', 'D1.anode'] } })).toMatch(/A1\.d13 is in the nets D13 and X/);
    expect(fault({ code: 'void setup() {}\nvoid loop() { digitalWrit(13, HIGH); }\n' })).toMatch(/Code, line 2/);
    expect(fault({ parts: BLINK.parts.slice(1), nets: { LED: BLINK.nets.LED }, code: '' })).toMatch(/no supply/);
    expect(fault({ parts: [...BLINK.parts, { ref: 'R2', id: 'resistor-axial' }] })).toMatch(/R2 is not connected/);
    expect(readAnswer('Üzgünüm.', resolve).problems).toHaveLength(1);
  });

  it('may say that it cannot', () => {
    expect(readAnswer(say({ understood: false, summary: 'Televizyon yapılamaz.' }), resolve)).toEqual({ proposal: null, declined: 'Televizyon yapılamaz.', problems: [] });
  });
});

describe('a question', () => {
  it('is sent back once with what was wrong', async () => {
    const asked: string[] = [];
    const answers = [without({ nets: { ...BLINK.nets, LED: ['R1.2', 'D1.plus'] } }), say(BLINK)];
    const outcome = await askForCircuit(async ({ text }) => (asked.push(text), answers.shift() ?? ''), { system: 's', text: 'LED yaksın' }, resolve);
    expect(outcome.kind).toBe('circuit');
    expect(asked).toHaveLength(2);
    expect(asked[1]).toMatch(/It cannot be built:\n- .*no pin "plus"/);
  });

  it('is given up after the second wrong answer', async () => {
    let count = 0;
    const outcome = await askForCircuit(async () => ((count += 1), 'Hayır.'), { system: 's', text: 'x' }, resolve);
    expect(outcome.kind).toBe('broken');
    expect(count).toBe(2);
  });
});
