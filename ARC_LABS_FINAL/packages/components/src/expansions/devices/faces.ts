/**
 * Faces of the displays: which material of the 3D model shows the picture of a part, and how the
 * picture sits on it.
 *
 * The simulation reports what a display shows as pixels, as the brightness of its segments or as
 * characters. The 3D view lays that picture over the bounds of one material of the model, read as the
 * viewer sees it: left is -X, the top is -Z. The figures below were measured on the models of the
 * expansion package.
 *
 *   ADDING A FACE
 *   1. find the material of the glass or of the lamps in the GLB (materials are named in the model);
 *   2. add a line here: the part, the material, its extent on the model in millimetres;
 *   3. `npm run build:packages && npm run matrix`, then watch the part in the 3D view of a running circuit.
 */
export interface DisplayFace {
  /** Material of the model that carries the picture. */
  material: string;
  /** `screen`: a glass that shows the picture; `lamps`: separate lamps that take their light from it. */
  surface: 'screen' | 'lamps';
  /** Extent of the material on the model in millimetres (width, height). */
  sizeMm: readonly [number, number];
  /** Where the seven-segment digits stand; millimetres from the left edge. */
  digits?: DigitLayout;
}

export interface DigitLayout {
  /** Left edge of every digit. */
  left: readonly number[];
  /** Width and height of a digit without its decimal point. */
  size: readonly [number, number];
  /** Middle of the colon, when the display has one. */
  colon?: number;
}

const evenly = (count: number, pitch: number): number[] => Array.from({ length: count }, (_, index) => index * pitch);

/** Digits of 0.36 inch, as the small clock modules carry them. */
const SMALL_DIGIT = [4.57, 9.14] as const;

const glass = (width: number, height: number): DisplayFace => ({ material: 'display_glass', surface: 'screen', sizeMm: [width, height] });
const lamps = (width: number, height: number): DisplayFace => ({ material: 'led_clear', surface: 'lamps', sizeMm: [width, height] });
const digits = (width: number, height: number, layout: DigitLayout): DisplayFace => ({ material: 'seg_red', surface: 'lamps', sizeMm: [width, height], digits: layout });

const FACES: Readonly<Record<string, DisplayFace>> = {
  /* ---- graphic displays */
  'oled-0_91-i2c': glass(30, 11.5),
  'oled-0_96-spi': glass(26.7, 19.3),
  'oled-1_3-i2c': glass(34.5, 23),
  'tft-0_96-st7735': glass(23, 21),
  'tft-1_3-st7789': glass(27, 30),
  'tft-1_8-st7735': glass(34, 46),
  'tft-2_4-ili9341': glass(42, 60),
  'tft-2_8-ili9341': glass(49.5, 69),
  'tft-3_5-ili9488': glass(55.5, 84),
  'nokia-5110-lcd': { material: 'lcd_grey', surface: 'screen', sizeMm: [35, 25.5] },
  lcd2004: { material: 'lcd_blue', surface: 'screen', sizeMm: [76, 25.2] },

  /* ---- seven-segment digits and bars */
  '3461as': digits(28.71, 9.23, { left: evenly(4, 7.5), size: SMALL_DIGIT }),
  '3461bs': digits(28.71, 9.23, { left: evenly(4, 7.5), size: SMALL_DIGIT }),
  '5461as': digits(47.38, 14.36, { left: evenly(4, 12.57), size: [7.11, 14.22] }),
  '5461bs': digits(47.38, 14.36, { left: evenly(4, 12.57), size: [7.11, 14.22] }),
  '5161bs': digits(9.65, 14.34, { left: [0], size: [7.1, 14.2] }),
  'tm1637-4-digit-display': digits(28.71, 9.23, { left: evenly(4, 7.5), size: SMALL_DIGIT, colon: 17.28 }),
  'max7219-8-digit-display': digits(60.71, 9.23, { left: [...evenly(4, 7.5), ...evenly(4, 7.5).map((left) => left + 32)], size: SMALL_DIGIT }),
  'dc-10ewa': { material: 'seg_red', surface: 'lamps', sizeMm: [5.04, 24.38] },

  /* ---- matrices, rings and strips of LEDs */
  '1588bs': lamps(30.96, 30.96),
  'max7219-dot-matrix-module': lamps(30.96, 30.96),
  'ws2812b-led-ring-12': lamps(33.6, 33.6),
  'ws2812b-led-ring-16': lamps(41.72, 41.72),
  'ws2812b-led-ring-24': lamps(62.55, 62.55),
  'ws2812b-led-stick-8': lamps(42.31, 3.6),
  ws2812b: lamps(4, 4),
  sk6812: lamps(4, 4),
};

/** The face of a part by its name in the package ("ws2812b-led-ring-12"), or undefined. */
export const displayFace = (slug: string): DisplayFace | undefined => FACES[slug];
