import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';

const SKETCH = `
void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(OUT, OUTPUT);
}
void loop() {
  digitalWrite(OUT, digitalRead(BUTTON) == LOW ? HIGH : LOW);
  delay(1);
}`;

const BOARDS: { model: string; button: string; out: string; pin: string }[] = [
  { model: 'esp32', button: '0', out: '4', pin: 'gpio4' },
  { model: 'esp8266', button: '0', out: '4', pin: 'd2' },
  { model: 'stm32-nucleo-f401re', button: 'PC13', out: 'PA5', pin: 'pa5' },
];

function board(model: string, sketch: string, out: string, nets: Record<string, string> = {}): BenchPart {
  return [model, { gnd: '0', [out]: 'out', ...nets }, { sketch, usbPowered: true }];
}

describe('karttaki kullanıcı düğmesi', () => {
  for (const { model, button, out, pin } of BOARDS) {
    it(`${model}: bağlantısız bacakta da okunur`, () => {
      const sketch = SKETCH.replaceAll('BUTTON', button).replaceAll('OUT)', `${out})`).replaceAll('OUT,', `${out},`);
      const run = bench({ U1: board(model, sketch, pin), R1: ['resistor', { a: 'out', b: '0' }, { resistance: 10e3 }] }).tran(0.06, {
        events: [
          { time: 0.02, componentId: 'U1', state: { buttonPressed: true } },
          { time: 0.04, componentId: 'U1', state: { buttonPressed: false } },
        ],
      });
      expect(run.at('v(out)', 0.018)).toBeLessThan(0.2);
      expect(run.at('v(out)', 0.038)).toBeGreaterThan(3);
      expect(run.at('v(out)', 0.058)).toBeLessThan(0.2);
    });
  }

  it('düğme, bacağa bağlı devreyi de GND’ye çeker', () => {
    const run = bench({
      U1: board('esp32', 'void setup() { pinMode(0, INPUT); } void loop() { delay(1); }', 'gpio4', { gpio0: 'button' }),
      R1: ['resistor', { a: 'button', b: '0' }, { resistance: 1e6 }],
    }).tran(0.02, { events: [{ time: 0.01, componentId: 'U1', state: { buttonPressed: true } }] });
    expect(run.at('v(button)', 0.009)).toBeGreaterThan(3);
    expect(run.at('v(button)', 0.019)).toBeLessThan(0.1);
  });
});
