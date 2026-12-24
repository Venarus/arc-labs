/** Bellek tahmini: Arduino IDE 1.8 (avr-gcc -Os) ile derlenen bilinen örneklerin boylarıyla karşılaştırılır. */
import { describe, expect, it } from 'vitest';
import { sketchMemory } from '../../src/sketch/editor.ts';

const uno = (source: string) => sketchMemory('arduino-uno', source)!;
const within = (value: number, reference: number, share: number): void => {
  expect(value).toBeGreaterThan(reference * (1 - share));
  expect(value).toBeLessThan(reference * (1 + share));
};

describe('Bellek tahmini', () => {
  it('boş program ve Blink bilinen boylarına yakındır', () => {
    const empty = uno('void setup() {}\nvoid loop() {}\n');
    within(empty.flash.used, 444, 0.1);
    expect(empty.ram.used).toBe(9);
    const blink = uno('void setup() { pinMode(LED_BUILTIN, OUTPUT); }\nvoid loop() { digitalWrite(LED_BUILTIN, HIGH); delay(1000); digitalWrite(LED_BUILTIN, LOW); delay(1000); }\n');
    within(blink.flash.used, 924, 0.15);
    expect(blink.ram.used).toBe(9);
    expect(blink.flash.limit).toBe(32256);
  });

  it('değişkenlerin ve metinlerin RAM payını sayar; F() ile yazılan metni saymaz', () => {
    const base = uno('void setup() { Serial.begin(9600); }\nvoid loop() {}\n');
    within(base.ram.used, 184, 0.05);
    const large = uno('int kayit[200];\nvoid setup() { Serial.begin(9600); Serial.println("merhaba dunya"); kayit[0] = 1; }\nvoid loop() {}\n');
    expect(large.ram.used).toBe(base.ram.used + 400 + 14);
    expect(large.texts).toBe(14);
    expect(uno('void setup() { Serial.begin(9600); Serial.println(F("merhaba dunya")); }\nvoid loop() {}\n').texts).toBe(0);
  });

  it('SRAM\'e sığmayan diziyi gösterir ve derlenmeyen kodda susar', () => {
    const big = uno('long veri[600];\nvoid setup() { veri[1] = 2; }\nvoid loop() {}\n');
    expect(big.ram.used).toBeGreaterThan(big.ram.limit);
    expect(sketchMemory('arduino-uno', 'void setup() {')).toBeNull();
    expect(sketchMemory('led', 'void setup() {}')).toBeNull();
  });
});
