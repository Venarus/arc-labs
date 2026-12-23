/**
 * The picture of a pixel screen (`ScreenImage` of the simulation) as colours, and drawn on a canvas.
 * Used by the screens of the 3D view and by the pictures of the panel (painter.ts).
 */
import type { ScreenImage } from '@notreda/simulation';
import type { Painter } from '../displayPainter';

export type Rgb = readonly [red: number, green: number, blue: number];

export const colorOf = (text: string): Rgb => {
  const value = Number.parseInt(text.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};
export const css = ([red, green, blue]: Rgb): string => `rgb(${Math.round(red)}, ${Math.round(green)}, ${Math.round(blue)})`;
export const mix = (from: Rgb, to: Rgb, share: number): Rgb => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share, from[2] + (to[2] - from[2]) * share];

/** The eye sees a lamp at half its power as much brighter than half: levels are shown with the gamma of a screen. */
export const seen = (level: number): number => Math.min(1, Math.max(0, level)) ** (1 / 2.2);

function bytesOf(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * The colour of a pixel that is not lit. Glass that reflects light can be read without its backlight;
 * a display that glows is black.
 */
export function paperOf({ background, brightness = 1 }: ScreenImage): Rgb {
  return background ? mix([0, 0, 0], colorOf(background), 0.45 + 0.55 * brightness) : [0, 0, 0];
}

/** The colour of every pixel, row by row, as the screen shows it. */
export function decodePixels(image: ScreenImage): Rgb[] {
  const { width, height, format } = image;
  const bytes = bytesOf(image.data);
  const count = width * height;
  const brightness = image.brightness ?? 1;
  const paper = paperOf(image);
  const lit = colorOf(image.color ?? '#ffffff');
  const ink: Rgb = image.background ? lit : mix(paper, lit, seen(brightness));
  const pixels = new Array<Rgb>(count);
  if (format === 'mono') {
    const stride = Math.ceil(width / 8);
    for (let index = 0; index < count; index += 1) {
      const column = index % width;
      const byte = bytes[Math.floor(index / width) * stride + (column >> 3)] ?? 0;
      pixels[index] = byte & (0x80 >> (column & 7)) ? ink : paper;
    }
  } else if (format === 'gray') {
    for (let index = 0; index < count; index += 1) {
      const level = (bytes[index] ?? 0) / 255;
      pixels[index] = mix(paper, ink, image.background ? level : seen(level));
    }
  } else if (format === 'rgb') {
    for (let index = 0; index < count; index += 1) {
      const channel = (offset: number): number => 255 * seen(((bytes[index * 3 + offset] ?? 0) / 255) * brightness);
      pixels[index] = [channel(0), channel(1), channel(2)];
    }
  } else {
    let index = 0;
    for (let offset = 0; offset + 2 < bytes.length && index < count; offset += 3) {
      const color = (bytes[offset + 1]! << 8) | bytes[offset + 2]!;
      const pixel: Rgb = [((color >> 11) * 255 * brightness) / 31, (((color >> 5) & 63) * 255 * brightness) / 63, ((color & 31) * 255 * brightness) / 31];
      for (let run = bytes[offset]! + 1; run > 0 && index < count; run -= 1) pixels[index++] = pixel;
    }
    while (index < count) pixels[index++] = paper;
  }
  return pixels;
}

/** Side of one pixel of a graphic display on the canvas, chosen so that every size stays sharp. */
export const pixelSide = ({ width, height }: ScreenImage): number => Math.max(1, Math.min(6, Math.floor(480 / Math.max(width, height * 1.4))));

/** Paints the pixels of a display over an area of the canvas; equal neighbours are drawn in one stroke. */
export function paintPixels(ctx: Painter, width: number, height: number, image: ScreenImage, left = 0, top = 0): void {
  const pixels = decodePixels(image);
  const stepX = width / image.width;
  const stepY = height / image.height;
  for (let row = 0; row < image.height; row += 1) {
    let start = 0;
    for (let column = 1; column <= image.width; column += 1) {
      const color = pixels[row * image.width + start]!;
      const next = column < image.width ? pixels[row * image.width + column]! : null;
      if (next && next[0] === color[0] && next[1] === color[1] && next[2] === color[2]) continue;
      ctx.fillStyle = css(color);
      ctx.fillRect(left + start * stepX, top + row * stepY, (column - start) * stepX, stepY);
      start = column;
    }
  }
  // The dark lines between the pixels of a coarse display.
  if (image.format === 'mono' && stepX >= 3) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    for (let column = 0; column < image.width; column += 1) ctx.fillRect(left + column * stepX, top, 1, height);
    for (let row = 0; row < image.height; row += 1) ctx.fillRect(left, top + row * stepY, width, 1);
  }
}
