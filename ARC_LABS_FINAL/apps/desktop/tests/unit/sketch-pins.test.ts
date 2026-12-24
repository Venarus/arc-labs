/** The pins a program works with, read from its text. */
import { sketchBoardInfo } from '@notreda/simulation';
import { describe, expect, it } from 'vitest';
import { pinsOfSketch } from '../../src/integration/simulation/sketchPins';

const uno = sketchBoardInfo('arduino-uno')!;
const codes = (source: string): string[] => pinsOfSketch(source, uno).map((id) => uno.pins.find((pin) => pin.id === id)!.code);

describe('pins of a sketch', () => {
  it('finds numbers, names and LED_BUILTIN', () => {
    expect(codes(`#define LED 9
      const int buton = 2, pot = A0;
      void setup() { pinMode(LED, OUTPUT); pinMode(buton, INPUT_PULLUP); pinMode(LED_BUILTIN, OUTPUT); }
      void loop() { analogWrite(LED, analogRead(pot) / 4); }`).sort()).toEqual(['13', '2', '9', 'A0']);
  });

  it('finds the pins of a list and of a servo', () => {
    expect(codes(`int ledler[] = {3, 5, 6}; Servo s;
      void setup() { for (int i = 0; i < 3; i++) pinMode(ledler[i], OUTPUT); s.attach(10); }`).sort()).toEqual(['10', '3', '5', '6']);
  });

  it('leaves remarks, texts and computed pins out', () => {
    expect(codes(`// pinMode(7, OUTPUT)
      /* digitalWrite(8, HIGH); */
      void loop() { Serial.print("digitalWrite(4, HIGH)"); digitalWrite(i + 2, HIGH); delay(5); }`)).toEqual([]);
  });
});
