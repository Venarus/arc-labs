/** Göstergeler, LED sürücüleri ve adreslenebilir LED'ler. */
import type { DeviceRow } from './types.js';

export const DISPLAY_DEVICES: readonly DeviceRow[] = [
  { match: /^max7219$/, family: 'led-driver', model: 'max7219' },
  { match: /^tm1637$/, family: 'led-driver', model: 'tm1637' },
  {
    match: /^max7219-8-digit-display$/,
    family: 'segment-display-module',
    model: 'max7219-digit-module',
    detail: 'Görüntü MAX7219 yazmaçlarından üretilir; DOUT ucu bir sonraki modülü sürer.',
  },
  {
    match: /^max7219-dot-matrix-module$/,
    family: 'matrix-display-module',
    model: 'max7219-matrix-module',
    detail: 'Görüntü MAX7219 yazmaçlarından üretilir; DOUT ucu bir sonraki modülü sürer.',
  },
  { match: /^tm1637-4-digit-display$/, family: 'segment-display-module', model: 'tm1637-module' },
  { match: /^ws2811$/, family: 'addressable-led', model: 'ws2811' },
  { match: /^(ws2812b|sk6812)$/, family: 'addressable-led', model: 'ws2812b' },
  ...[12, 16, 24].map(
    (leds): DeviceRow => ({
      match: new RegExp(`^ws2812b-led-ring-${leds}$`),
      family: 'addressable-led',
      model: 'ws2812b',
      fixed: { leds },
    }),
  ),
  { match: /^ws2812b-led-stick-8$/, family: 'addressable-led', model: 'ws2812b', fixed: { leds: 8 } },
];
