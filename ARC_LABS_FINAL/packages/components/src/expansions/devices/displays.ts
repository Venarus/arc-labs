/** Göstergeler, LED sürücüleri ve adreslenebilir LED'ler. */
import type { DeviceRow } from './types.js';

/** Denetleyici komutlarının çözüldüğü grafik modüller: görüntü, görüntü belleğinden üretilir. */
const GRAPHIC_MODULES = [
  ['oled-0_91-i2c', 'oled-ssd1306-128x32'],
  ['oled-0_96-spi', 'oled-ssd1306-spi'],
  ['oled-1_3-i2c', 'oled-sh1106'],
  ['tft-0_96-st7735', 'tft-st7735-80x160'],
  ['tft-1_3-st7789', 'tft-st7789-240x240'],
  ['tft-1_8-st7735', 'tft-st7735-128x160'],
  ['nokia-5110-lcd', 'lcd-pcd8544'],
] as const;

const TOUCH_MODULES = [
  ['tft-2_4-ili9341', 'tft-ili9341'],
  ['tft-2_8-ili9341', 'tft-ili9341'],
  ['tft-3_5-ili9488', 'tft-ili9488'],
] as const;

export const DISPLAY_DEVICES: readonly DeviceRow[] = [
  ...GRAPHIC_MODULES.map(([slug, model]): DeviceRow => ({ match: new RegExp(`^${slug}$`), family: 'graphic-display', model })),
  ...TOUCH_MODULES.map(
    ([slug, model]): DeviceRow => ({
      match: new RegExp(`^${slug}$`),
      family: 'graphic-display',
      model,
      inputs: { touched: false, touchX: 50, touchY: 50 },
      detail: 'Dokunma, "Dokunuluyor" ile konum denetimlerinden verilir; XPT2046 bunu ölçüm kodu olarak bildirir.',
    }),
  ),
  {
    match: /^lcd-i2c-backpack$/,
    family: 'display-adapter',
    model: 'lcd-i2c-backpack',
    inputs: { contrast: 12 },
    detail: 'Karakter LCD\'nin 16 ucuna bağlanır; mavi trimpot "Karşıtlık" denetimidir.',
  },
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
