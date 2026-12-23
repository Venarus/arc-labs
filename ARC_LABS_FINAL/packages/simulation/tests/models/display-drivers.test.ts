import type { ParameterMap } from '../../src/shared/types.ts';
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { dc, problems, r, serialOf, stateOf, uno, visualOf } from '../helpers/parts.ts';
import { average } from '../helpers/waves.ts';

const LEDS = `
#include <LedControl.h>
LedControl lc(12, 11, 10, 2);
void begin(int device) { lc.shutdown(device, false); lc.setIntensity(device, 15); lc.clearDisplay(device); }
`;
const MAX = { D12: 'din', D11: 'clk', D10: 'cs' };

/** Bitleri WS2812 zamanlamasıyla (T0H 0,4 µs, T1H 0,8 µs, periyot 1,25 µs) tek hatta çizen kaynak. */
function pixelSource(frames: readonly number[][], gap = 80e-6): ParameterMap {
  const points: [number, number][] = [[0, 0]];
  let time = 5e-6;
  for (const bytes of frames) {
    for (const byte of bytes) {
      for (let bit = 7; bit >= 0; bit--) {
        const high = (byte >> bit) & 1 ? 0.8e-6 : 0.4e-6;
        points.push([time, 0], [time + 30e-9, 5], [time + high, 5], [time + high + 30e-9, 0]);
        time += 1.25e-6;
      }
    }
    time += gap;
  }
  return { waveform: 'pwl', points };
}

describe('MAX7219', () => {
  it('modül: LedControl ile rakamlar, zincirdeki iki modül', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${LEDS} void setup() { begin(0); begin(1); for (int i = 0; i < 8; i++) lc.setDigit(0, i, i, i == 2); lc.setChar(1, 7, 'H', false); lc.setChar(1, 0, 'L', false); } void loop() {}`, MAX),
      U2: ['max7219-digit-module', { vcc: 'vcc', gnd: '0', din: 'din', cs: 'cs', clk: 'clk', dout: 'link' }],
      U3: ['max7219-digit-module', { vcc: 'vcc', gnd: '0', din: 'link', cs: 'cs', clk: 'clk' }],
    }).tran(60e-3);
    expect(problems(run)).toEqual([]);
    // Hane 0 en sağdadır; hane 2'nin noktası yanar.
    expect(stateOf(run, 'U2').characters).toBe('76543210');
    expect(stateOf(run, 'U3').characters).toBe('H      L');
    const segments = visualOf(run, 'U2')?.segments ?? {};
    expect(segments['6dp']).toBeGreaterThan(0.9);
    expect(segments['5dp']).toBe(0);
  });

  it('modülün akımı yanan LED sayısıyla artar', () => {
    const current = (body: string) =>
      average(
        bench({
          V1: dc('vcc', 5),
          R1: r('vcc', 'v', 0.1),
          U1: uno(`${LEDS} void setup() { begin(0); ${body} } void loop() {}`, MAX),
          U2: ['max7219-matrix-module', { vcc: 'v', gnd: '0', din: 'din', cs: 'cs', clk: 'clk' }],
        }).tran(50e-3),
        'v',
        45e-3,
      );
    const idle = (5 - current('')) / 0.1;
    const full = (5 - current('for (int row = 0; row < 8; row++) lc.setRow(0, row, 255);')) / 0.1;
    // 64 LED, sekizde bir tarama, 31/32 parlaklık, 40 mA tepe.
    expect(full - idle).toBeCloseTo((64 / 8) * 0.04 * (31 / 32), 2);
  });

  it('matris modülü: satır ve sütun yerleşimi', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${LEDS} void setup() { begin(0); lc.setLed(0, 2, 5, true); lc.setRow(0, 7, 0b10000001); } void loop() {}`, MAX),
      U2: ['max7219-matrix-module', { vcc: 'vcc', gnd: '0', din: 'din', cs: 'cs', clk: 'clk' }],
    }).tran(40e-3);
    const screen = visualOf(run, 'U2')?.screen;
    const pixels = Buffer.from(screen?.data ?? '', 'base64');
    const lit = [...pixels.entries()].filter(([, value]) => value > 0).map(([index]) => index);
    expect(lit).toEqual([2 * 8 + 5, 7 * 8, 7 * 8 + 7]);
    expect(stateOf(run, 'U2').litPixels).toBe(3);
  });

  it('tümdevre: R_SET segment akımını belirler, tarama haneleri sırayla sürer', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${LEDS} void setup() { begin(0); lc.setLed(0, 0, 1, true); lc.setLed(0, 3, 2, true); } void loop() {}`, MAX),
      U2: ['max7219', { vp: 'vcc', gnd: '0', din: 'din', load: 'cs', clk: 'clk', iset: 'iset', dig0: 'd0', dig3: 'd3', seg_a: 'a', seg_b: 'b' }],
      R1: r('vcc', 'iset', 28e3),
      R2: r('a', 'a1', 1),
      R3: r('b', 'b1', 1),
      D1: ['led', { anode: 'a1', cathode: 'd0' }],
      D2: ['led', { anode: 'b1', cathode: 'd3' }],
      D3: ['led', { anode: 'a1', cathode: 'd3' }],
    }).tran(120e-3);
    expect(problems(run)).toEqual([]);
    // Veri sayfası: 2 V'luk LED için 28 kΩ → 20 mA. İki hane sekizde bir taranır.
    const amps = average(run, 'a', 60e-3) - average(run, 'a1', 60e-3);
    expect(amps * 8 * (32 / 31)).toBeCloseTo(20e-3, 2.4);
    expect(Math.max(...run.wave('v(a)')) - Math.min(...run.wave('v(d0)'))).toBeGreaterThan(1.8);
    const peak = Math.max(...Array.from(run.wave('v(b)'), (volts, index) => volts - (run.wave('v(b1)')[index] as number)));
    expect(peak).toBeCloseTo(20e-3 * (31 / 32), 2.4);
  });

  it('4 haneli göstergeyi tarayarak yazar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${LEDS} void setup() { lc.setScanLimit(0, 3); begin(0); for (int i = 0; i < 4; i++) lc.setDigit(0, i, 9 - i, false); } void loop() {}`, MAX),
      U2: [
        'max7219',
        {
          vp: 'vcc', gnd: '0', din: 'din', load: 'cs', clk: 'clk', iset: 'iset',
          dig0: 'd1', dig1: 'd2', dig2: 'd3', dig3: 'd4',
          seg_a: 'a', seg_b: 'b', seg_c: 'c', seg_d: 'd', seg_e: 'e', seg_f: 'f', seg_g: 'g', seg_dp: 'p',
        },
      ],
      R1: r('vcc', 'iset', 28e3),
      DS1: ['seven-segment-4', { a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f', g: 'g', dp: 'p', dig1: 'd1', dig2: 'd2', dig3: 'd3', dig4: 'd4' }],
    }).tran(90e-3);
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'DS1').characters).toBe('9876');
  });
});

describe('TM1637', () => {
  const DISPLAY = '#include <TM1637Display.h>\nTM1637Display display(2, 3, 5);';

  it('modül: sayı, iki nokta ve onay biti', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`${DISPLAY} void setup() { Serial.begin(9600); display.setBrightness(7); display.showNumberDecEx(1234, 0x40); display.start(); Serial.println(display.writeByte(0x40) ? "nack" : "ack"); display.stop(); } void loop() {}`, { D2: 'clk', D3: 'dio' }),
      U2: ['tm1637-module', { vcc: 'vcc', gnd: '0', clk: 'clk', dio: 'dio' }],
    }).tran(30e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['ack']);
    expect(stateOf(run, 'U2')).toMatchObject({ characters: '1234', colon: true, displayOn: true, brightness: 7 });
    expect(visualOf(run, 'U2')?.segments?.colon).toBeGreaterThan(0.8);
  });

  it('tümdevre: ortak anotlu göstergeyi tarar, basılı tuşun kodunu verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `${DISPLAY}
        byte readKeys() {
          display.start();
          display.writeByte(0x42);
          pinMode(3, INPUT_PULLUP);
          byte value = 0;
          for (int i = 0; i < 8; i++) {
            display.__line(2, false); delayMicroseconds(5);
            display.__line(2, true); delayMicroseconds(5);
            if (digitalRead(3)) value |= 1 << i;
          }
          display.__line(2, false); delayMicroseconds(5);
          display.__line(2, true); delayMicroseconds(5);
          display.__line(2, false);
          display.stop();
          return value;
        }
        void setup() { Serial.begin(115200); display.setBrightness(7); display.showNumberDec(4207, false); delay(60); Serial.println(readKeys(), HEX); } void loop() {}`,
        { D2: 'clk', D3: 'dio' },
      ),
      R1: r('vcc', 'clk', 10e3),
      R2: r('vcc', 'dio', 10e3),
      U2: [
        'tm1637',
        {
          vdd: 'vcc', gnd: '0', clk: 'clk', dio: 'dio', k1: 'k1',
          grid1: 'g1', grid2: 'g2', grid3: 'g3', grid4: 'g4',
          seg1: 'a', seg2: 'b', seg3: 'c', seg4: 'd', seg5: 'e', seg6: 'f', seg7: 'g', seg8: 'p',
        },
      ],
      R3: r('k1', 'c', 10),
      DS1: ['seven-segment-4', { a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f', g: 'g', dp: 'p', dig1: 'g1', dig2: 'g2', dig3: 'g3', dig4: 'g4' }, { commonType: 'anode' }],
    }).tran(80e-3);
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'DS1').characters).toBe('4207');
    // K1 + SG3 → 0xF5
    expect(serialOf(run)).toEqual(['F5']);
  });
});

describe('Adreslenebilir LED zinciri', () => {
  it('WS2812B: ilk üç baytı alır, kalanı DOUT’tan aktarır', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: ['voltage-source', { pos: 'data', neg: '0' }, pixelSource([[0x10, 0xff, 0x01, 0x80, 0x00, 0xc3]])],
      R1: r('vcc', 'v', 0.1),
      U1: ['ws2812b', { vdd: 'v', gnd: '0', din: 'data', dout: 'next' }],
      U2: ['ws2812b', { vdd: 'vcc', gnd: '0', din: 'next' }],
    }).tran(180e-6);
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'U1')).toMatchObject({ green: 0x10, red: 0xff, blue: 0x01 });
    expect(stateOf(run, 'U2')).toMatchObject({ green: 0x80, red: 0, blue: 0xc3 });
    expect(visualOf(run, 'U1')?.rgb?.r).toBe(1);
    expect((5 - run.at('v(v)', 175e-6)) / 0.1).toBeCloseTo(0.6e-3 + (12e-3 * (0x10 + 0xff + 0x01)) / 255, 4);
  });

  it('LED halkası tek parça olarak sürülür', () => {
    const bytes = Array.from({ length: 36 }, (_, index) => (index % 3 === 1 ? 20 * Math.floor(index / 3) : 0));
    const run = bench({
      V1: dc('vcc', 5),
      V2: ['voltage-source', { pos: 'data', neg: '0' }, pixelSource([bytes])],
      U1: ['ws2812b', { vdd: 'vcc', gnd: '0', din: 'data' }, { leds: 12 }],
    }).tran(460e-6);
    expect(problems(run)).toEqual([]);
    const screen = visualOf(run, 'U1')?.screen;
    expect(screen).toMatchObject({ width: 12, height: 1, format: 'rgb' });
    const pixels = Buffer.from(screen?.data ?? '', 'base64');
    expect(Array.from({ length: 12 }, (_, led) => pixels[3 * led])).toEqual(Array.from({ length: 12 }, (_, led) => 20 * led));
    expect(stateOf(run, 'U1')).toMatchObject({ leds: 12, litLeds: 11 });
  });

  it('WS2811: çıkışlar bayt değeriyle orantılı akım çeker', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('v12', 12),
      V3: ['voltage-source', { pos: 'data', neg: '0' }, pixelSource([[255, 128, 0]])],
      U1: ['ws2811', { vdd: 'vcc', gnd: '0', din: 'data', outr: 'r', outg: 'g', outb: 'b' }],
      R1: r('v12', 'r', 330),
      R2: r('v12', 'g', 330),
      R3: r('v12', 'b', 330),
    }).tran(120e-6);
    expect(problems(run)).toEqual([]);
    const amps = (net: string) => (12 - run.at(`v(${net})`, 118e-6)) / 330;
    expect(amps('r')).toBeCloseTo(18.5e-3, 4);
    expect(amps('g')).toBeCloseTo((18.5e-3 * 128) / 255, 4);
    expect(amps('b')).toBeLessThan(1e-5);
  });
});
