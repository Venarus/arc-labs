/** How the sliders of the control cards spread a range: every value of the range can be set, the ends exactly. */
import { describe, expect, it } from 'vitest';
import { niceStep, sliderScale } from '../../src/integration/simulation/workbench/sliderScale';

/** Ranges the library really offers, from a ratio to light over six decades. */
const RANGES: [name: string, min: number, max: number][] = [
  ['shaft position', 0, 1],
  ['temperature', -40, 125],
  ['distance', 0.02, 4],
  ['supply voltage', 0, 30],
  ['light', 0.1, 100_000],
  ['resistance', 1000, 1_000_000],
  ['pressure', 30_000, 110_000],
  ['light from darkness', 0, 100_000],
];

describe('niceStep', () => {
  it('is the largest 1, 2 or 5 of a decade that is not above the size', () => {
    expect([0.007, 0.05, 0.3, 1, 1.9, 2, 4.99, 5, 9, 10, 730].map(niceStep)).toEqual([0.005, 0.05, 0.2, 1, 1, 2, 2, 5, 5, 10, 500]);
    expect([0, -3, Number.NaN].map(niceStep)).toEqual([0, 0, 0]);
  });
});

describe('sliderScale', () => {
  it.each(RANGES)('%s: the ends of the slider are the ends of the range', (_name, min, max) => {
    const scale = sliderScale(min, max);
    expect(scale.value(0)).toBe(min);
    expect(scale.value(1)).toBe(max);
    expect(scale.position(min)).toBe(0);
    expect(scale.position(max)).toBeCloseTo(1, 12);
    // Values and positions outside are brought to the ends.
    expect(scale.value(-0.4)).toBe(min);
    expect(scale.value(7)).toBe(max);
    expect(scale.position(min - 1)).toBe(0);
    expect(scale.position(max * 2 + 1)).toBeCloseTo(1, 12);
  });

  it.each(RANGES)('%s: moving the slider to the right never lowers the value, and the value finds its place again', (_name, min, max) => {
    const scale = sliderScale(min, max);
    let previous = Number.NEGATIVE_INFINITY;
    for (let step = 0; step <= 200; step += 1) {
      const value = scale.value(step / 200);
      expect(value).toBeGreaterThanOrEqual(previous);
      expect(Math.abs(scale.position(value) - step / 200)).toBeLessThan(0.011);
      previous = value;
    }
  });

  it('spreads a range of several decades, so that small values can be set as well', () => {
    const light = sliderScale(0.1, 100_000);
    expect(light.value(0.5)).toBe(100);
    expect(light.position(1)).toBeCloseTo(1 / 6, 6);
    const dark = sliderScale(0, 100_000);
    expect(dark.value(0.1)).toBe(100);
    // An ordinary range is divided evenly.
    expect(sliderScale(0, 30).value(0.5)).toBe(15);
  });

  it('gives figures a person would write', () => {
    const digits = (value: number): number => value.toString().replace(/^-?0\.0*|\.|-/g, '').replace(/0+$/, '').length;
    for (const [, min, max] of RANGES) {
      const scale = sliderScale(min, max);
      for (let step = 0; step <= 1000; step += 7) expect(digits(scale.value(step / 1000)), `${scale.value(step / 1000)}`).toBeLessThanOrEqual(4);
    }
  });
});
