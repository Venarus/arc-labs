/**
 * NOTREDA stroke font – an ORIGINAL single-line vector font created for this module.
 *
 * It is used wherever text must become real geometry: silkscreen in the PCB
 * editor, Gerber legend layers and the 3D viewer all draw the same strokes, so
 * what the user sees is what gets exported.
 *
 * Glyph design grid: 4 units wide, capital height 6 units, baseline at y = 0,
 * +Y up, descenders down to -2, diacritics up to 7.5. Advance is 6 units.
 * Encoding: polylines separated by "|", points by " ", coordinates by ",".
 */

const GLYPH_SOURCE: Record<string, string> = {
  A: '0,0 0,4 2,6 4,4 4,0|0,2 4,2',
  B: '0,0 0,6 3,6 4,5 4,4 3,3 0,3|3,3 4,2 4,1 3,0 0,0',
  C: '4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1',
  D: '0,0 0,6 2,6 4,4 4,2 2,0 0,0',
  E: '4,0 0,0 0,6 4,6|0,3 3,3',
  F: '0,0 0,6 4,6|0,3 3,3',
  G: '4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,3 2,3',
  H: '0,0 0,6|4,0 4,6|0,3 4,3',
  I: '1,0 3,0|2,0 2,6|1,6 3,6',
  J: '0,1 1,0 3,0 4,1 4,6',
  K: '0,0 0,6|4,6 0,2|1,3 4,0',
  L: '0,6 0,0 4,0',
  M: '0,0 0,6 2,3 4,6 4,0',
  N: '0,0 0,6 4,0 4,6',
  O: '1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0',
  P: '0,0 0,6 3,6 4,5 4,4 3,3 0,3',
  Q: '1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0|2,2 4,0',
  R: '0,0 0,6 3,6 4,5 4,4 3,3 0,3|2,3 4,0',
  S: '4,5 3,6 1,6 0,5 0,4 1,3 3,3 4,2 4,1 3,0 1,0 0,1',
  T: '0,6 4,6|2,6 2,0',
  U: '0,6 0,1 1,0 3,0 4,1 4,6',
  V: '0,6 2,0 4,6',
  W: '0,6 1,0 2,3 3,0 4,6',
  X: '0,0 4,6|0,6 4,0',
  Y: '0,6 2,3 4,6|2,3 2,0',
  Z: '0,6 4,6 0,0 4,0',
  a: '4,0 4,4|4,3 3,4 1,4 0,3 0,1 1,0 3,0 4,1',
  b: '0,6 0,0|0,1 1,0 3,0 4,1 4,3 3,4 1,4 0,3',
  c: '4,3 3,4 1,4 0,3 0,1 1,0 3,0 4,1',
  d: '4,6 4,0|4,1 3,0 1,0 0,1 0,3 1,4 3,4 4,3',
  e: '0,2 4,2 4,3 3,4 1,4 0,3 0,1 1,0 3,0 4,0.8',
  f: '1,0 1,5 2,6 3,6|0,4 3,4',
  g: '4,4 4,-1 3,-2 1,-2 0,-1|4,3 3,4 1,4 0,3 0,1 1,0 3,0 4,1',
  h: '0,6 0,0|0,3 1,4 3,4 4,3 4,0',
  i: '2,4 2,0|2,5.5 2,5.8',
  j: '2,4 2,-1 1,-2 0,-2|2,5.5 2,5.8',
  k: '0,6 0,0|4,4 0,1.5|1.5,2.5 4,0',
  l: '2,6 2,1 3,0',
  m: '0,4 0,0|0,3 1,4 2,3 2,0|2,3 3,4 4,3 4,0',
  n: '0,4 0,0|0,3 1,4 3,4 4,3 4,0',
  o: '1,0 0,1 0,3 1,4 3,4 4,3 4,1 3,0 1,0',
  p: '0,4 0,-2|0,3 1,4 3,4 4,3 4,1 3,0 1,0 0,1',
  q: '4,4 4,-2|4,3 3,4 1,4 0,3 0,1 1,0 3,0 4,1',
  r: '0,4 0,0|0,3 1,4 3,4',
  s: '4,3.5 3,4 1,4 0,3 1,2 3,2 4,1 3,0 1,0 0,0.5',
  t: '1,6 1,1 2,0 3,0|0,4 3,4',
  u: '0,4 0,1 1,0 3,0 4,1|4,4 4,0',
  v: '0,4 2,0 4,4',
  w: '0,4 1,0 2,3 3,0 4,4',
  x: '0,0 4,4|0,4 4,0',
  y: '0,4 2,0|4,4 1,-2 0,-2',
  z: '0,4 4,4 0,0 4,0',
  '0': '1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0|0,1 4,5',
  '1': '1,5 2,6 2,0|1,0 3,0',
  '2': '0,5 1,6 3,6 4,5 4,4 0,0 4,0',
  '3': '0,5 1,6 3,6 4,5 4,4 3,3 1,3|3,3 4,2 4,1 3,0 1,0 0,1',
  '4': '3,0 3,6 0,2 4,2',
  '5': '4,6 0,6 0,3 3,3 4,2 4,1 3,0 1,0 0,1',
  '6': '4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,2 3,3 0,3',
  '7': '0,6 4,6 1,0',
  '8': '1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3 1,3 0,2 0,1 1,0 3,0 4,1 4,2 3,3',
  '9': '0,1 1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,4 1,3 4,3',
  '.': '2,0 2,0.3',
  ',': '2,0.5 2,0 1.5,-1',
  ':': '2,1 2,1.3|2,4 2,4.3',
  ';': '2,1 2,0.5 1.5,-0.5|2,4 2,4.3',
  '-': '1,3 3,3',
  '+': '0.5,3 3.5,3|2,1.5 2,4.5',
  _: '0,0 4,0',
  '/': '0,0 4,6',
  '\\': '0,6 4,0',
  '(': '3,6 1.5,4.5 1.5,1.5 3,0',
  ')': '1,6 2.5,4.5 2.5,1.5 1,0',
  '[': '3,6 1.5,6 1.5,0 3,0',
  ']': '1,6 2.5,6 2.5,0 1,0',
  '=': '0.5,4 3.5,4|0.5,2 3.5,2',
  '*': '2,1 2,5|0.5,2 3.5,4|0.5,4 3.5,2',
  '#': '1,0 1.5,6|2.5,0 3,6|0,2 4,2|0,4 4,4',
  '%': '0,0 4,6|0.5,6 1,5.5 0.5,5 0,5.5 0.5,6|3.5,1 4,0.5 3.5,0 3,0.5 3.5,1',
  '<': '4,6 0,3 4,0',
  '>': '0,6 4,3 0,0',
  '!': '2,6 2,2|2,0 2,0.3',
  '?': '0,5 1,6 3,6 4,5 4,4 2,3 2,2|2,0 2,0.3',
  "'": '2,6 2,4.5',
  '"': '1.5,6 1.5,4.5|2.5,6 2.5,4.5',
  '|': '2,0 2,6',
  '~': '0,3 1,4 3,2 4,3',
  '&': '4,0 1,4 1,5 2,6 3,5 0,2 0,1 1,0 2,0 4,2',
  '@': '3,2 3,4 1.5,4 1,3 1.5,2 3,2 4,3 4,5 3,6 1,6 0,5 0,1 1,0 3.5,0',
  '$': '4,5 3,5.5 1,5.5 0,4.5 1,3 3,3 4,1.5 3,0.5 1,0.5 0,1|2,6 2,0',
  '°': '2,6 1.3,5.3 2,4.6 2.7,5.3 2,6',
  'µ': '0,-1.5 0,4|0,1 1,0 3,0 4,1|4,4 4,0',
  'Ω': '0,0 1.5,0 1.5,1 0,2.5 0,4.5 1.5,6 2.5,6 4,4.5 4,2.5 2.5,1 2.5,0 4,0',
  '±': '0.5,4 3.5,4|2,2.5 2,5.5|0.5,1 3.5,1',
};

const CEDILLA = '2,0 2,-0.6 1.4,-1.3';
const BREVE_UPPER = '1,7.4 2,6.8 3,7.4';
const BREVE_LOWER = '1,5.6 2,5 3,5.6';
const DOT_UPPER = '2,7 2,7.3';
const DOTS_UPPER = '1,7 1,7.3|3,7 3,7.3';
const DOTS_LOWER = '1,5.3 1,5.6|3,5.3 3,5.6';

/** Turkish letters are composed from base glyphs and diacritic strokes. */
const COMPOSED: Record<string, [string, string]> = {
  'Ç': ['C', CEDILLA],
  'Ğ': ['G', BREVE_UPPER],
  'İ': ['I', DOT_UPPER],
  'Ö': ['O', DOTS_UPPER],
  'Ş': ['S', CEDILLA],
  'Ü': ['U', DOTS_UPPER],
  'ç': ['c', CEDILLA],
  'ğ': ['g', BREVE_LOWER],
  'ö': ['o', DOTS_LOWER],
  'ş': ['s', CEDILLA],
  'ü': ['u', DOTS_LOWER],
};

/** Fallback for characters that have no glyph: a small rectangle. */
const FALLBACK = '0.5,0 0.5,6 3.5,6 3.5,0 0.5,0';
const DOTLESS_I = '2,4 2,0';

export const FONT_CAP_HEIGHT = 6;
export const FONT_ADVANCE = 6;
export const FONT_GLYPH_WIDTH = 4;
export const FONT_LINE_HEIGHT = 10;
/** Recommended stroke width as a fraction of the text height. */
export const FONT_STROKE_RATIO = 0.15;

type Glyph = number[][];

function parseGlyph(source: string): Glyph {
  return source.split('|').map((polyline) => {
    const flat: number[] = [];
    for (const point of polyline.split(' ')) {
      const [xText, yText] = point.split(',');
      flat.push(Number(xText), Number(yText));
    }
    return flat;
  });
}

const glyphCache = new Map<string, Glyph>();

function glyphFor(char: string): Glyph | null {
  if (char === ' ' || char === '\u00a0') {
    return null;
  }
  const cached = glyphCache.get(char);
  if (cached) {
    return cached;
  }
  let glyph: Glyph;
  const composed = COMPOSED[char];
  if (composed) {
    glyph = [...parseGlyph(GLYPH_SOURCE[composed[0]] ?? FALLBACK), ...parseGlyph(composed[1])];
  } else if (char === 'ı') {
    glyph = parseGlyph(DOTLESS_I);
  } else {
    glyph = parseGlyph(GLYPH_SOURCE[char] ?? FALLBACK);
  }
  glyphCache.set(char, glyph);
  return glyph;
}

/** True when the character has a dedicated glyph (not the fallback box). */
export function hasGlyph(char: string): boolean {
  return char === ' ' || char === 'ı' || char in GLYPH_SOURCE || char in COMPOSED;
}

export function strokeTextWidth(text: string, size: number): number {
  const lines = text.split('\n');
  let longest = 0;
  for (const line of lines) {
    const count = Array.from(line).length;
    longest = Math.max(longest, count === 0 ? 0 : count * FONT_ADVANCE - (FONT_ADVANCE - FONT_GLYPH_WIDTH));
  }
  return (longest * size) / FONT_CAP_HEIGHT;
}

export function strokeTextHeight(text: string, size: number): number {
  const lines = text.split('\n').length;
  return size + ((lines - 1) * FONT_LINE_HEIGHT * size) / FONT_CAP_HEIGHT;
}

export interface StrokeTextLayout {
  /** Polylines as flat [x, y, ...] arrays in the caller's unit, +Y DOWN. */
  polylines: number[][];
  width: number;
  height: number;
}

/**
 * Lays out text as polylines.
 * @param size   capital height in the caller's unit
 * @param anchor 'center' puts the origin in the middle of the text block,
 *               'left' on the left end of the first baseline's vertical centre.
 * @param mirror mirror the text horizontally (bottom-side silkscreen).
 */
export function strokeText(
  text: string,
  size: number,
  anchor: 'center' | 'left' = 'center',
  mirror = false,
): StrokeTextLayout {
  const scale = size / FONT_CAP_HEIGHT;
  const lines = text.split('\n');
  const width = strokeTextWidth(text, size);
  const height = strokeTextHeight(text, size);
  const polylines: number[][] = [];
  lines.forEach((line, lineIndex) => {
    const chars = Array.from(line);
    const lineWidth = chars.length === 0 ? 0 : (chars.length * FONT_ADVANCE - 2) * scale;
    const startX = anchor === 'center' ? -lineWidth / 2 : 0;
    // Vertical centre of the first line is y = 0; glyph y is flipped (+Y down).
    const baselineY = size / 2 + lineIndex * FONT_LINE_HEIGHT * scale - (anchor === 'center' ? (height - size) / 2 : 0);
    chars.forEach((char, charIndex) => {
      const glyph = glyphFor(char);
      if (!glyph) {
        return;
      }
      const originX = startX + charIndex * FONT_ADVANCE * scale;
      for (const polyline of glyph) {
        const flat: number[] = [];
        for (let index = 0; index < polyline.length; index += 2) {
          const x = originX + (polyline[index] as number) * scale;
          const y = baselineY - (polyline[index + 1] as number) * scale;
          flat.push(mirror ? -x : x, y);
        }
        polylines.push(flat);
      }
    });
  });
  return { polylines, width, height };
}

/** Rotates laid-out text counter-clockwise (top view, +Y down) and translates it. */
export function placeStrokeText(
  layout: StrokeTextLayout,
  x: number,
  y: number,
  rotationDeg: number,
): number[][] {
  const rad = (rotationDeg * Math.PI) / 180;
  const snapped = rotationDeg % 90 === 0;
  const cos = snapped ? Math.round(Math.cos(rad)) : Math.cos(rad);
  const sin = snapped ? Math.round(Math.sin(rad)) : Math.sin(rad);
  return layout.polylines.map((polyline) => {
    const out: number[] = [];
    for (let index = 0; index < polyline.length; index += 2) {
      const lx = polyline[index] as number;
      const ly = polyline[index + 1] as number;
      out.push(x + lx * cos + ly * sin, y - lx * sin + ly * cos);
    }
    return out;
  });
}
