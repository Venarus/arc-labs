/** Pictures of an own part, drawn in the page: the print on its body and its tile in the library. */
import type { ComponentDefinition } from '@notreda/shared';
import { definitionIdOf } from './definition';
import { glbOf, labelOf, shapeOf, type Box } from './model';
import { findOwnPart } from './store';
import type { OwnPart } from './spec';

const bytesOf = (url: string): Uint8Array => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (letter) => letter.charCodeAt(0));

/** The name of the part as a transparent PNG with the proportions of its printed field. */
function print(part: OwnPart): Uint8Array | null {
  const { label } = shapeOf(part);
  const text = labelOf(part);
  if (!label || text === '') return null;
  const [width, height] = [label.x1 - label.x0, label.z1 - label.z0];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.max(32, Math.round((512 * height) / width));
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = label.ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const words = text.split(/\s+/);
  const half = Math.ceil(words.length / 2);
  const rows = words.length > 1 && canvas.height > 150 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [text];
  let size = Math.min(96, (canvas.height / rows.length) * 0.72);
  const font = (pixels: number): string => `600 ${pixels}px "Inter Variable", "Segoe UI", sans-serif`;
  context.font = font(size);
  const widest = Math.max(...rows.map((row) => context.measureText(row).width));
  if (widest > canvas.width * 0.94) size *= (canvas.width * 0.94) / widest;
  context.font = font(size);
  rows.forEach((row, index) => context.fillText(row, canvas.width / 2, canvas.height / 2 + (index - (rows.length - 1) / 2) * size * 1.15));
  return bytesOf(canvas.toDataURL('image/png'));
}

const shade = (color: string, share: number): string => `#${[1, 3, 5].map((at) => Math.round(Math.min(255, Number.parseInt(color.slice(at, at + 2), 16) * share)).toString(16).padStart(2, '0')).join('')}`;

/** The tile in the library: the same boxes seen from above at an angle. */
export function tileOf(part: OwnPart, size = 160): string {
  const { boxes } = shapeOf(part);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return '';
  const see = (x: number, y: number, z: number): [number, number] => [(x - z) * 0.866, (x + z) * 0.5 - y];
  const points = boxes.flatMap(({ min, max }) => [min[0], max[0]].flatMap((x) => [min[1], max[1]].flatMap((y) => [min[2], max[2]].map((z) => see(x, y, z)))));
  const [left, right] = [Math.min(...points.map(([x]) => x)), Math.max(...points.map(([x]) => x))];
  const [top, bottom] = [Math.min(...points.map(([, y]) => y)), Math.max(...points.map(([, y]) => y))];
  const scale = (size * 0.8) / Math.max(right - left, bottom - top);
  const place = ([x, y]: [number, number]): [number, number] => [size / 2 + (x - (left + right) / 2) * scale, size / 2 + (y - (top + bottom) / 2) * scale];
  const face = (corners: [number, number, number][], color: string): void => {
    context.fillStyle = color;
    context.beginPath();
    corners.forEach((corner, index) => (index === 0 ? context.moveTo(...place(see(...corner))) : context.lineTo(...place(see(...corner)))));
    context.closePath();
    context.fill();
  };
  // Boxes do not cut each other much: drawing them from the back to the front is enough.
  const order = [...boxes].sort((a: Box, b: Box) => a.min[1] + a.max[1] - b.min[1] - b.max[1] || a.max[0] + a.max[2] - b.max[0] - b.max[2]);
  for (const { min, max, color } of order) {
    face([[min[0], min[1], max[2]], [max[0], min[1], max[2]], [max[0], max[1], max[2]], [min[0], max[1], max[2]]], shade(color, 0.72));
    face([[max[0], min[1], min[2]], [max[0], min[1], max[2]], [max[0], max[1], max[2]], [max[0], max[1], min[2]]], shade(color, 0.55));
    face([[min[0], max[1], min[2]], [max[0], max[1], min[2]], [max[0], max[1], max[2]], [min[0], max[1], max[2]]], shade(color, 1.08));
  }
  return canvas.toDataURL('image/png');
}

const urls = new Map<string, string>();
/** Address of the model or the picture of an own part; null for every other file. */
export function ownAssetUrl(path: string, inProject: readonly ComponentDefinition[]): string | null {
  const match = /^own-parts\/([a-z0-9]+\.r\d+)\.(glb|png)$/.exec(path);
  if (!match) return null;
  const known = urls.get(path);
  if (known) return known;
  const part = findOwnPart(match[1] as string, inProject);
  if (!part) return null;
  const url = match[2] === 'png' ? tileOf(part) : URL.createObjectURL(new Blob([glbOf(definitionIdOf(part), shapeOf(part), print(part))], { type: 'model/gltf-binary' }));
  urls.set(path, url);
  return url;
}
