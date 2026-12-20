/**
 * Named value conversions between a parameter of the component library and a parameter of a
 * simulation model (`ValueTransform` in @notreda/components, bindings/types.ts).
 */
import type { ParameterValue } from '@notreda/shared';

/** Lens colours of the library and the colour names the LED model knows. */
const LED_COLOURS: readonly (readonly [string, string])[] = [
  ['#e0261c', 'red'],
  ['#2fbf4a', 'green'],
  ['#2463ff', 'blue'],
  ['#f2c31f', 'yellow'],
  ['#f5f5f0', 'white'],
  ['#ff7a1a', 'orange'],
];

function parseHex(value: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value.trim());
  return match ? [parseInt(match[1] as string, 16), parseInt(match[2] as string, 16), parseInt(match[3] as string, 16)] : null;
}

/** `#rrggbb` of an LED lens -> the nearest colour name of the LED model. */
export function ledColourName(value: ParameterValue): string {
  if (typeof value !== 'string') return 'red';
  const lower = value.trim().toLowerCase();
  const exact = LED_COLOURS.find(([hex, name]) => hex === lower || name === lower);
  if (exact) return exact[1];
  const rgb = parseHex(lower);
  if (!rgb) return 'red';
  let best = 'red';
  let bestDistance = Infinity;
  for (const [hex, name] of LED_COLOURS) {
    const candidate = parseHex(hex) as [number, number, number];
    const distance = (candidate[0] - rgb[0]) ** 2 + (candidate[1] - rgb[1]) ** 2 + (candidate[2] - rgb[2]) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = name;
    }
  }
  return best;
}

/** Applies a named transform; an unknown name passes the value through unchanged. */
export function applyTransform(transform: string | undefined, value: ParameterValue): ParameterValue {
  switch (transform) {
    case 'led-color':
      return ledColourName(value);
    case 'spdt-position':
      // The library names the throw by the terminal the common is connected to ("1" or "3");
      // the switch model calls the same two positions "a" and "b".
      return String(value) === '3' || String(value).toLowerCase() === 'b' ? 'b' : 'a';
    case 'magnitude':
      return typeof value === 'number' ? Math.abs(value) : value;
    case 'number': {
      // The step of a range switch is an option of the library (a decimal string); the model takes the number.
      const number = typeof value === 'string' ? Number(value) : value;
      return typeof number === 'number' && Number.isFinite(number) ? number : value;
    }
    default:
      return value;
  }
}
