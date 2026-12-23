/**
 * The face of a display in the 3D view: the picture of a part (pictures.ts) laid out the way its glass,
 * its segments or its LEDs sit on the model, so that every lamp of the model shines by itself.
 *
 * What does not shine is black: the 3D view adds the picture as light to the material of the lamps,
 * and a dark lamp keeps the look of the model.
 */
import type { LibraryDisplay } from '@notreda/components';
import { paintDisplay, type Painter } from '../displayPainter';
import { LED_RED } from './painter';
import type { Digit, Picture } from './pictures';
import { css, decodePixels, mix, paintPixels, paperOf, pixelSide, seen } from './pixels';

/** Share of the glass of a graphic module the pixels take up; the rest is its black border. */
const GLASS_SHARE = 0.9;
const LAMP_PIXELS_PER_MM = 10;

const glow = (level: number): string => css(mix([0, 0, 0], LED_RED, seen(level)));

/** Size of the canvas a face is painted on, in the proportions of the surface on the model. */
export function faceSize(picture: Picture, { sizeMm: [widthMm, heightMm] }: LibraryDisplay): { width: number; height: number } {
  if (picture.kind === 'pixels') {
    // A whole number of canvas pixels per pixel of the display keeps the picture sharp.
    const side = pixelSide(picture.image);
    const perMm = Math.max((picture.image.width * side) / widthMm, (picture.image.height * side) / heightMm) / GLASS_SHARE;
    return { width: Math.round(widthMm * perMm), height: Math.round(heightMm * perMm) };
  }
  const width = picture.kind === 'content' ? picture.width : Math.min(512, Math.max(64, Math.round(widthMm * LAMP_PIXELS_PER_MM)));
  return { width, height: Math.max(32, Math.round((width * heightMm) / widthMm)) };
}

type Point = readonly [x: number, y: number];

function fillShape(ctx: Painter, points: readonly Point[]): void {
  ctx.beginPath();
  points.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

/**
 * The area of every segment, wider than the segment itself: the lamp of the model cuts its own shape
 * out of it. Neighbours meet on the diagonals of the corners.
 */
function segmentAreas(width: number, height: number): Readonly<Record<string, readonly Point[]>> {
  const corner = width * 0.27;
  const middle = width * 0.2;
  const half = height / 2;
  return {
    a: [[0, 0], [width, 0], [width - corner, corner], [corner, corner]],
    b: [[width, 0], [width, half], [width - middle, half - middle], [width - corner, corner]],
    c: [[width, half], [width, height], [width - corner, height - corner], [width - middle, half + middle]],
    d: [[0, height], [corner, height - corner], [width - corner, height - corner], [width, height]],
    e: [[0, half], [middle, half + middle], [corner, height - corner], [0, height]],
    f: [[0, 0], [corner, corner], [middle, half - middle], [0, half]],
    g: [[0, half], [middle, half - middle], [width - middle, half - middle], [width, half], [width - middle, half + middle], [middle, half + middle]],
    dp: [[width, height * 0.8], [width * 1.48, height * 0.8], [width * 1.48, height * 1.02], [width, height * 1.02]],
  };
}

function paintDigits(ctx: Painter, perMm: number, digits: readonly Digit[], colon: number, layout: NonNullable<LibraryDisplay['digits']>): void {
  const areas = segmentAreas(layout.size[0], layout.size[1]);
  layout.left.forEach((left, index) => {
    for (const [segment, level] of Object.entries(digits[index] ?? {})) {
      const area = areas[segment];
      if (!area || level <= 0) continue;
      ctx.fillStyle = glow(level);
      fillShape(ctx, area.map(([x, y]) => [(left + x) * perMm, y * perMm]));
    }
  });
  if (layout.colon === undefined || colon <= 0) return;
  const middle = layout.size[1] / 2;
  ctx.fillStyle = glow(colon);
  for (const y of [middle - 2.6, middle + 1]) ctx.fillRect((layout.colon - 0.8) * perMm, y * perMm, 1.6 * perMm, 1.6 * perMm);
}

/** The LEDs of a ring as sectors around its middle: the first at the top, the next ones clockwise. */
function paintRing(ctx: Painter, width: number, height: number, colors: readonly string[]): void {
  const step = (Math.PI * 2) / colors.length;
  const edge = (angle: number): Point => [width / 2 + width * Math.sin(angle), height / 2 - width * Math.cos(angle)];
  colors.forEach((color, index) => {
    ctx.fillStyle = color;
    fillShape(ctx, [[width / 2, height / 2], edge((index - 0.5) * step), edge((index + 0.5) * step)]);
  });
}

export function paintFace(ctx: Painter, width: number, height: number, picture: Picture, display: LibraryDisplay): void {
  if (picture.kind === 'content') {
    paintDisplay(ctx, width, height, picture.content);
    return;
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = picture.kind === 'pixels' ? css(paperOf(picture.image)) : '#000000';
  ctx.fillRect(0, 0, width, height);
  switch (picture.kind) {
    case 'pixels': {
      const side = pixelSide(picture.image);
      const imageWidth = picture.image.width * side;
      const imageHeight = picture.image.height * side;
      paintPixels(ctx, imageWidth, imageHeight, picture.image, Math.round((width - imageWidth) / 2), Math.round((height - imageHeight) / 2));
      break;
    }
    case 'lamps': {
      const colors = decodePixels(picture.image).map(css);
      if (picture.ring) {
        paintRing(ctx, width, height, colors);
        break;
      }
      const cellWidth = width / picture.columns;
      const cellHeight = height / picture.rows;
      colors.forEach((color, index) => {
        ctx.fillStyle = color;
        ctx.fillRect((index % picture.columns) * cellWidth, Math.floor(index / picture.columns) * cellHeight, cellWidth, cellHeight);
      });
      break;
    }
    case 'digits':
      if (display.digits) paintDigits(ctx, width / display.sizeMm[0], picture.digits, picture.colon, display.digits);
      break;
    case 'bars':
      picture.bars.forEach((level, index) => {
        ctx.fillStyle = glow(level);
        ctx.fillRect(0, (index * height) / picture.bars.length, width, height / picture.bars.length);
      });
      break;
  }
}
