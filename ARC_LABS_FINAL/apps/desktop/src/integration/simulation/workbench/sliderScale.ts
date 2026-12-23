/** How a slider spreads the range of a value over its length. */
export interface SliderScale {
  /** Where the value stands on the slider, 0..1. */
  position(value: number): number;
  /** The value at a position of the slider, rounded to a figure a person would write. */
  value(position: number): number;
}

/** The largest of 1, 2 or 5 times a power of ten that is not above the given size. */
export function niceStep(size: number): number {
  if (!(size > 0)) return 0;
  const decade = 10 ** Math.floor(Math.log10(size) + 1e-9);
  const factor = size / decade;
  return (factor >= 5 - 1e-9 ? 5 : factor >= 2 - 1e-9 ? 2 : 1) * decade;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Removes the tail binary fractions leave behind (0.30000000000000004). */
const clean = (value: number): number => Number(value.toPrecision(12));

const significant = (value: number, digits: number): number => (value === 0 ? 0 : Number(value.toPrecision(digits)));

/**
 * An ordinary range is divided evenly. One that covers several decades - light from 0.1 lx to 100 000 lx,
 * a resistance from 1 kΩ to 1 MΩ - is spread, so that its small values can be set as well as its large ones.
 */
export function sliderScale(min: number, max: number): SliderScale {
  const span = max - min;
  if (min > 0 && max / min >= 500) {
    const decades = Math.log(max / min);
    return {
      position: (value) => clamp(Math.log(clamp(value, min, max) / min) / decades, 0, 1),
      value: (position) => clamp(significant(min * Math.exp(clamp(position, 0, 1) * decades), 3), min, max),
    };
  }
  if (min === 0 && max >= 2000) {
    return {
      position: (value) => Math.cbrt(clamp(value, 0, max) / max),
      value: (position) => clamp(significant(max * clamp(position, 0, 1) ** 3, 3), 0, max),
    };
  }
  const step = niceStep(span / 200);
  return {
    position: (value) => clamp((value - min) / span, 0, 1),
    value: (position) => {
      const at = min + clamp(position, 0, 1) * span;
      return clamp(clean(Math.round(at / step) * step), min, max);
    },
  };
}
