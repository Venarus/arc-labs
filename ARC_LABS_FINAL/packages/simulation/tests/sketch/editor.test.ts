import { describe, expect, it } from 'vitest';
import { BOARD_PROFILES } from '../../src/sketch/profiles.ts';
import { checkBoardSketch, sketchBoardInfo } from '../../src/sketch/editor.ts';

describe('kod düzenleyicinin bilgileri', () => {
  it('Uno ve Nano HEX de çalıştırır, öteki kartlar yalnızca kaynak kod', () => {
    expect(sketchBoardInfo('arduino-uno')?.acceptsHex).toBe(true);
    expect(sketchBoardInfo('arduino-nano')?.acceptsHex).toBe(true);
    expect(sketchBoardInfo('esp32')?.acceptsHex).toBe(false);
    expect(sketchBoardInfo('resistor')).toBeNull();
  });

  it('bacakları programda yazıldığı gibi adlandırır', () => {
    const uno = sketchBoardInfo('arduino-uno');
    expect(uno?.pins.find((pin) => pin.id === 'A0')).toMatchObject({ code: 'A0', number: 14, analog: true });
    expect(uno?.i2c).toEqual({ sda: 'A4', scl: 'A5' });
    expect(uno?.led).toEqual({ number: 13, activeLow: false });
    expect(uno?.free.digital.slice(0, 3)).toEqual(['2', '3', '4']);
    expect(uno?.free.analog[0]).toBe('A0');
    const pill = sketchBoardInfo('stm32-blue-pill');
    expect(pill?.pins.find((pin) => pin.id === 'pc13')?.code).toBe('PC13');
    expect(pill?.led?.activeLow).toBe(true);
    expect(sketchBoardInfo('esp32')?.free.digital).not.toContain('34');
  });

  it('örnek programlara her kartta en az iki sayısal bacak önerir', () => {
    for (const profile of BOARD_PROFILES) {
      const info = sketchBoardInfo(profile.id);
      expect(info?.free.digital.length, profile.id).toBeGreaterThanOrEqual(2);
      expect(new Set(info?.free.digital).size, profile.id).toBe(info?.free.digital.length);
    }
  });

  it('yanlışın satırını ve nedenini verir', () => {
    expect(checkBoardSketch('arduino-uno', 'void setup() {}\nvoid loop() {}\n')).toEqual([]);
    const [problem] = checkBoardSketch('arduino-uno', 'void setup() {\n  digitalWrite(13, HIGH)\n}\nvoid loop() {}\n');
    expect(problem?.line).toBeGreaterThanOrEqual(2);
    expect(problem?.message).toContain(';');
    expect(checkBoardSketch('raspberry-pi-pico', '#include <NoSuchThing.h>\nvoid setup() {}\nvoid loop() {}\n')[0]?.message).toContain('NoSuchThing.h');
    expect(checkBoardSketch('resistor', '')).toHaveLength(1);
  });
});
