/**
 * Draws the pictures of `pictures.ts` with the 2D canvas API. The same picture always gives the same
 * drawing, so the functions can be checked with a recorder instead of a real canvas.
 */
import { paintDisplay, type Painter } from '../displayPainter';
import type { Digit, Picture } from './pictures';
import { css, decodePixels, mix, paintPixels, pixelSide, seen, type Rgb } from './pixels';

/* ------------------------------------------------------------------ lamps */

const LAMP_CELL = 30;
const RING_DIAMETER = 230;

function paintLamp(ctx: Painter, x: number, y: number, radius: number, color: Rgb): void {
  const dot = (size: number, fill: string, alpha: number): void => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  };
  const strength = Math.max(color[0], color[1], color[2]) / 255;
  if (strength > 0.03) {
    dot(radius * 1.55, css(color), 0.16 * strength);
    dot(radius * 1.25, css(color), 0.3 * strength);
  }
  dot(radius, css(mix([46, 46, 50], color, Math.min(1, strength * 1.6))), 1);
  if (strength > 0.03) dot(radius * 0.45, css(mix(color, [255, 255, 255], 0.55)), 0.75 * strength);
  ctx.globalAlpha = 1;
}

function paintLamps(ctx: Painter, width: number, height: number, picture: Extract<Picture, { kind: 'lamps' }>): void {
  ctx.fillStyle = '#101013';
  ctx.fillRect(0, 0, width, height);
  const pixels = decodePixels(picture.image);
  if (picture.ring) {
    const radius = width / 2 - LAMP_CELL * 0.75;
    const lamp = Math.min(LAMP_CELL * 0.36, (Math.PI * radius) / pixels.length / 1.25);
    pixels.forEach((color, index) => {
      const angle = (index / pixels.length) * Math.PI * 2 - Math.PI / 2;
      paintLamp(ctx, width / 2 + radius * Math.cos(angle), height / 2 + radius * Math.sin(angle), lamp, color);
    });
    return;
  }
  const cell = width / picture.columns;
  pixels.forEach((color, index) => {
    paintLamp(ctx, ((index % picture.columns) + 0.5) * cell, (Math.floor(index / picture.columns) + 0.5) * cell, cell * 0.33, color);
  });
}

/* ------------------------------------------------------------------ digits */

const DIGIT_WIDTH = 66;
const DIGIT_HEIGHT = 108;
/** Light of a red LED at full brightness. */
export const LED_RED: Rgb = [255, 62, 48];
const LED_OFF: Rgb = [40, 20, 20];

/** The two ends of every segment in a digit 40 wide and 80 high. */
const SEGMENTS: Readonly<Record<string, readonly [x1: number, y1: number, x2: number, y2: number]>> = {
  a: [0, 0, 40, 0],
  b: [40, 0, 40, 40],
  c: [40, 40, 40, 80],
  d: [0, 80, 40, 80],
  e: [0, 40, 0, 80],
  f: [0, 0, 0, 40],
  g: [0, 40, 40, 40],
};
const SEGMENT_HALF = 4.2;

const lampColor = (level: number): string => css(mix(LED_OFF, LED_RED, seen(level)));

function paintDigit(ctx: Painter, left: number, top: number, digit: Digit): void {
  // The digits of the real part lean a little to the right.
  const point = (x: number, y: number): [number, number] => [left + x + (80 - y) * 0.09, top + y];
  for (const [name, [x1, y1, x2, y2]] of Object.entries(SEGMENTS)) {
    const flat = y1 === y2;
    const gap = 1.6;
    const corners: [number, number][] = flat
      ? [[x1 + gap, y1], [x1 + gap + SEGMENT_HALF, y1 - SEGMENT_HALF], [x2 - gap - SEGMENT_HALF, y1 - SEGMENT_HALF], [x2 - gap, y1], [x2 - gap - SEGMENT_HALF, y1 + SEGMENT_HALF], [x1 + gap + SEGMENT_HALF, y1 + SEGMENT_HALF]]
      : [[x1, y1 + gap], [x1 + SEGMENT_HALF, y1 + gap + SEGMENT_HALF], [x1 + SEGMENT_HALF, y2 - gap - SEGMENT_HALF], [x1, y2 - gap], [x1 - SEGMENT_HALF, y2 - gap - SEGMENT_HALF], [x1 - SEGMENT_HALF, y1 + gap + SEGMENT_HALF]];
    ctx.fillStyle = lampColor(digit[name] ?? 0);
    ctx.beginPath();
    corners.forEach(([x, y], index) => {
      const [px, py] = point(x, y);
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = lampColor(digit.dp ?? 0);
  ctx.beginPath();
  ctx.arc(left + 51, top + 80, 4, 0, Math.PI * 2);
  ctx.fill();
}

function paintDigits(ctx: Painter, width: number, height: number, { digits, colon }: Extract<Picture, { kind: 'digits' }>): void {
  ctx.fillStyle = '#120b0b';
  ctx.fillRect(0, 0, width, height);
  digits.forEach((digit, index) => paintDigit(ctx, index * DIGIT_WIDTH + 9, (DIGIT_HEIGHT - 80) / 2, digit));
  if (colon <= 0) return;
  ctx.fillStyle = lampColor(colon);
  for (const y of [40, 68]) {
    ctx.beginPath();
    ctx.arc((digits.length / 2) * DIGIT_WIDTH + 1, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ------------------------------------------------------------------ all pictures */

/** Size of the canvas a picture is drawn on. */
export function pictureSize(picture: Picture): { width: number; height: number } {
  switch (picture.kind) {
    case 'pixels': {
      const side = pixelSide(picture.image);
      return { width: picture.image.width * side, height: picture.image.height * side };
    }
    case 'lamps':
      return picture.ring ? { width: RING_DIAMETER, height: RING_DIAMETER } : { width: picture.columns * LAMP_CELL, height: picture.rows * LAMP_CELL };
    case 'digits':
      return { width: Math.max(1, picture.digits.length) * DIGIT_WIDTH + 6, height: DIGIT_HEIGHT };
    case 'bars':
      return { width: picture.bars.length * 22 + 8, height: 64 };
    case 'content':
      return { width: picture.width, height: picture.height };
  }
}

export function paintPicture(ctx: Painter, width: number, height: number, picture: Picture): void {
  switch (picture.kind) {
    case 'pixels':
      paintPixels(ctx, width, height, picture.image);
      break;
    case 'lamps':
      paintLamps(ctx, width, height, picture);
      break;
    case 'digits':
      paintDigits(ctx, width, height, picture);
      break;
    case 'bars':
      ctx.fillStyle = '#120b0b';
      ctx.fillRect(0, 0, width, height);
      picture.bars.forEach((level, index) => {
        ctx.fillStyle = lampColor(level);
        ctx.fillRect(index * 22 + 8, 8, 14, height - 16);
      });
      break;
    case 'content':
      paintDisplay(ctx, width, height, picture.content);
      break;
  }
}
