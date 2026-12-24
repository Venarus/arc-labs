/**
 * What a running circuit shows: from the states the simulation reports to the pictures of the panel and
 * the faces on the 3D models. A part that shines nowhere must stay dark, and a lamp must have its own place.
 */
import type { ComponentDefinition } from '@notreda/shared';
import type { ComponentVisualState, ScreenImage } from '@notreda/simulation';
import { describe, expect, it } from 'vitest';
import type { Painter } from '../../src/integration/simulation/displayPainter';
import { faceSize, paintFace } from '../../src/integration/simulation/screens/face';
import { activityOf, pictureKey, pictureOf, type Picture } from '../../src/integration/simulation/screens/pictures';
import { decodePixels, paperOf, pixelSide, seen } from '../../src/integration/simulation/screens/pixels';

const base64 = (...bytes: number[]): string => btoa(String.fromCharCode(...bytes));
const image = (width: number, height: number, format: ScreenImage['format'], bytes: number[], more: Partial<ScreenImage> = {}): ScreenImage => ({ width, height, format, data: base64(...bytes), revision: 1, ...more });
const definition = (id: string): ComponentDefinition => ({ id, parameters: [], pins: [], extensions: {} }) as unknown as ComponentDefinition;
const shown = (id: string, visual: ComponentVisualState): Picture | null => pictureOf(definition(id), {}, visual, null);

/** A canvas that writes down what is drawn on it. */
function recorder(): { painter: Painter; fills: () => { color: string; area: number[] }[] } {
  const calls: { method: string; args: number[]; color: string }[] = [];
  const state: Record<string, unknown> = { fillStyle: '' };
  const painter = new Proxy(state, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      return (...args: number[]) => {
        calls.push({ method: key, args, color: String(target.fillStyle) });
        if (key === 'measureText') return { width: 10 };
        return key.startsWith('create') ? { addColorStop: () => undefined } : undefined;
      };
    },
    set: (target, key: string, value) => {
      target[key] = value;
      return true;
    },
  }) as unknown as Painter;
  return { painter, fills: () => calls.filter(({ method }) => method === 'fillRect').map(({ color, args }) => ({ color, area: args })) };
}

describe('pixels', () => {
  it('reads one bit per pixel, rows filled up to whole bytes', () => {
    const pixels = decodePixels(image(10, 2, 'mono', [0b1000_0000, 0b0100_0000, 0b0000_0001, 0]));
    const lit = pixels.flatMap((color, index) => (color[0] > 0 ? [index] : []));
    expect(pixels).toHaveLength(20);
    // Column 0 and column 9 of the first row, column 7 of the second one.
    expect(lit).toEqual([0, 9, 17]);
    expect(pixels[0]).toEqual([255, 255, 255]);
  });

  it('shows half the power brighter than half, and full power as full', () => {
    expect(seen(0)).toBe(0);
    expect(seen(1)).toBe(1);
    expect(seen(0.5)).toBeGreaterThan(0.7);
    expect([seen(-1), seen(4)]).toEqual([0, 1]);
    const [red, green, blue] = decodePixels(image(1, 1, 'rgb', [255, 0, 51]))[0]!;
    expect([red, green]).toEqual([255, 0]);
    expect(blue).toBeCloseTo(255 * 0.2 ** (1 / 2.2), 6);
  });

  it('unpacks runs of 16-bit colours and leaves what was not sent dark', () => {
    // Three red pixels (0xF800), one green one (0x07E0); the last two of six are missing.
    const pixels = decodePixels(image(3, 2, 'rle', [2, 0xf8, 0x00, 0, 0x07, 0xe0]));
    expect(pixels.map((color) => color.map(Math.round))).toEqual([[255, 0, 0], [255, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 0], [0, 0, 0]]);
  });

  it('keeps glass readable without its backlight; a glowing display is black', () => {
    expect(paperOf(image(1, 1, 'mono', [0]))).toEqual([0, 0, 0]);
    const off = paperOf(image(1, 1, 'mono', [0], { background: '#809080', brightness: 0 }));
    const on = paperOf(image(1, 1, 'mono', [0], { background: '#809080', brightness: 1 }));
    expect(off[1]).toBeGreaterThan(40);
    expect(on).toEqual([0x80, 0x90, 0x80]);
  });

  it('draws every display with whole pixels', () => {
    for (const [width, height] of [[128, 64], [84, 48], [240, 320], [320, 480], [8, 8]] as const) {
      const side = pixelSide(image(width, height, 'mono', []));
      expect(Number.isInteger(side) && side >= 1 && side <= 6, `${width}x${height}: ${side}`).toBe(true);
    }
  });
});

describe('pictures of parts', () => {
  const lamps = (count: number): number[] => new Array<number>(count * 3).fill(255);

  it('tells graphic displays from lamps, and strips from rings and matrices', () => {
    expect(shown('display-oled-ssd1306', { screen: image(128, 64, 'mono', []) })?.kind).toBe('pixels');
    expect(shown('tft', { screen: image(160, 128, 'rle', []) })?.kind).toBe('pixels');
    expect(shown('ws2812b-led-stick-8', { screen: image(8, 1, 'rgb', lamps(8)) })).toMatchObject({ kind: 'lamps', columns: 8, rows: 1, ring: false });
    expect(shown('ws2812b-led-strip-20', { screen: image(20, 1, 'rgb', lamps(20)) })).toMatchObject({ kind: 'lamps', columns: 16, rows: 2, ring: false });
    expect(shown('ws2812b-led-ring-12', { screen: image(12, 1, 'rgb', lamps(12)) })).toMatchObject({ kind: 'lamps', columns: 12, rows: 1, ring: true });
    expect(shown('ws2812b-matrix-8x8', { screen: image(64, 1, 'rgb', lamps(64)) })).toMatchObject({ kind: 'lamps', columns: 8, rows: 8, ring: false });
    expect(shown('max7219-dot-matrix-module', { screen: image(8, 8, 'gray', new Array<number>(64).fill(9)) })).toMatchObject({ kind: 'lamps', columns: 8, rows: 8 });
  });

  it('sorts segments into digits and bars', () => {
    expect(shown('digit', { segments: { a: 1, b: 0.5, dp: 0 } })).toEqual({ kind: 'digits', digits: [{ a: 1, b: 0.5, dp: 0 }], colon: 0 });
    expect(shown('clock', { segments: { '1a': 1, '4g': 1, colon: 0.8 } })).toEqual({ kind: 'digits', digits: [{ a: 1 }, {}, {}, { g: 1 }], colon: 0.8 });
    expect(shown('bar', { segments: { s1: 1, s3: 0.2 } })).toEqual({ kind: 'bars', bars: [1, 0, 0.2] });
  });

  it('has no picture for a part that says nothing', () => {
    expect(shown('resistor-axial', {})).toBeNull();
    expect(pictureOf(definition('resistor-axial'), {}, undefined, { power: 0.1 })).toBeNull();
  });

  it('gives equal pictures equal keys and different ones different keys', () => {
    const picture = (byte: number, brightness: number): Picture => ({ kind: 'pixels', image: image(8, 1, 'mono', [byte], { brightness }) });
    expect(pictureKey(picture(1, 1))).toBe(pictureKey(picture(1, 1)));
    expect(new Set([picture(1, 1), picture(2, 1), picture(1, 0.5)].map(pictureKey)).size).toBe(3);
  });
});

describe('activity of parts without a screen', () => {
  it('names light, motor, servo, relay and sound', () => {
    expect(activityOf({ brightness: 0.4, color: '#2fbf4a' })).toEqual({ kind: 'light', level: 0.4, color: '#2fbf4a' });
    expect(activityOf({ motorSpeed: -12 })).toEqual({ kind: 'motor', speed: -12 });
    // The horn stands where servo.write() put it, not where the axis is measured from.
    expect(activityOf({ angleDeg: -45, positionDeg: 45, motorSpeed: 0 })).toEqual({ kind: 'angle', degrees: 45 });
    expect(activityOf({ energized: true, closed: true })).toEqual({ kind: 'relay', energized: true });
    expect(activityOf({ buzzerActive: true, buzzerFrequency: 880 })).toEqual({ kind: 'sound', active: true, frequency: 880 });
    expect(activityOf({ power: 0.25 })).toBeNull();
  });
});

describe('faces on the 3D models', () => {
  const area = { node: 'n', type: 'picture', sizeMm: [32, 32] as [number, number] };

  it('gives every lamp of a matrix the place it has on the model', () => {
    const bytes = new Array<number>(64).fill(0);
    bytes[0] = 255;
    bytes[63] = 255;
    const picture = shown('max7219-dot-matrix-module', { screen: image(8, 8, 'gray', bytes, { color: '#ff0000' }) }) as Picture;
    const { width, height } = faceSize(picture, area);
    const { painter, fills } = recorder();
    paintFace(painter, width, height, picture, area);
    const lit = fills().filter(({ color }) => color === 'rgb(255, 0, 0)');
    expect(lit.map(({ area: [x, y] }) => [x, y])).toEqual([[0, 0], [(width * 7) / 8, (height * 7) / 8]]);
  });

  it('keeps the proportions of the surface', () => {
    const digits: Picture = { kind: 'digits', digits: [{ a: 1 }], colon: 0 };
    const { width, height } = faceSize(digits, { ...area, sizeMm: [30, 10] });
    expect(width / height).toBeCloseTo(3, 1);
    const oled: Picture = { kind: 'pixels', image: image(128, 64, 'mono', []) };
    const glass = faceSize(oled, { ...area, sizeMm: [24, 13] });
    expect(glass.width / glass.height).toBeCloseTo(24 / 13, 1);
    // The pixels fit into the glass with its border around them.
    expect(glass.width).toBeGreaterThan(128 * pixelSide(oled.image));
    expect(glass.height).toBeGreaterThan(64 * pixelSide(oled.image));
  });

  it('draws nothing but black for a dark display', () => {
    const picture: Picture = { kind: 'bars', bars: [0, 0, 0] };
    const { painter, fills } = recorder();
    paintFace(painter, 100, 100, picture, area);
    expect(new Set(fills().map(({ color }) => color.replace(/#000(000)?|black/, 'rgb(0, 0, 0)')))).toEqual(new Set(['rgb(0, 0, 0)']));
  });
});
