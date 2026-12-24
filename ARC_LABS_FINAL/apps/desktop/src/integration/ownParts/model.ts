/** The body of an own part: boxes in millimetres, the board plane at y = 0, written as a small GLB file. */
import { groundPin, supplyPin, type OwnPart } from './spec';

export interface Box {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  color: string;
  metal?: boolean;
  /** Shines when the part gives light. */
  lens?: boolean;
}

export interface Shape {
  boxes: Box[];
  /** Pin positions, in the order of the pins. */
  pins: { x: number; y: number; z: number }[];
  size: { width: number; height: number; depth: number };
  /** Where the name is printed, seen from above. */
  label: { x0: number; z0: number; x1: number; z1: number; y: number; ink: string } | null;
}

const PITCH = 2.54;
const PIN = 0.32;
const GOLD = '#c9a24a';
const TIN = '#b9bdc4';

const light = (color: string): boolean => {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16)) as [number, number, number];
  return 0.3 * r + 0.59 * g + 0.11 * b > 140;
};

export function shapeOf(part: OwnPart): Shape {
  const count = part.pins.length;
  const ink = light(part.color) ? '#1b1b1d' : '#f2f2ee';
  const shines = part.rules.some((rule) => rule.kind === 'light');
  if (part.housing === 'leads') {
    const xs = [-2 * PITCH, 2 * PITCH];
    const boxes: Box[] = [
      { min: [-3.4, 0.6, -2], max: [3.4, 4.6, 2], color: part.color },
      ...xs.flatMap((x): Box[] => [
        { min: [x - 0.28, -5, -0.28], max: [x + 0.28, 2.6, 0.28], color: TIN, metal: true },
        { min: [Math.min(x, Math.sign(x) * 3.2), 2.3, -0.28], max: [Math.max(x, Math.sign(x) * 3.2), 2.8, 0.28], color: TIN, metal: true },
      ]),
      ...(shines ? [{ min: [-2.4, 4.6, -1.4], max: [2.4, 6, 1.4], color: '#fff1c4', lens: true } satisfies Box] : []),
    ];
    return { boxes, pins: xs.map((x) => ({ x, y: 0, z: 0 })), size: { width: 4 * PITCH + 0.6, height: shines ? 6 : 4.6, depth: 4 }, label: shines ? null : { x0: -3.2, z0: -1.6, x1: 3.2, z1: 1.6, y: 4.62, ink } };
  }
  if (part.housing === 'dip') {
    const side = Math.ceil(count / 2);
    const width = side * PITCH;
    const pins = part.pins.map((_, index) => (index < side ? { x: (index - (side - 1) / 2) * PITCH, y: 0, z: 1.5 * PITCH } : { x: ((side - 1) / 2 - (index - side)) * PITCH, y: 0, z: -1.5 * PITCH }));
    return {
      boxes: [
        { min: [-width / 2, 0.5, -3.1], max: [width / 2, 3.8, 3.1], color: part.color },
        { min: [-width / 2 - 0.02, 3.2, -0.8], max: [-width / 2 + 0.6, 3.82, 0.8], color: '#0b0b0c' },
        ...pins.flatMap(({ x, z }): Box[] => [
          { min: [x - 0.25, -3.3, z - 0.14], max: [x + 0.25, 1.9, z + 0.14], color: TIN, metal: true },
          { min: [x - 0.6, 1.6, Math.min(z, Math.sign(z) * 3)], max: [x + 0.6, 1.9, Math.max(z, Math.sign(z) * 3)], color: TIN, metal: true },
        ]),
        ...(shines ? [{ min: [width / 2 - 2.2, 3.8, -1], max: [width / 2 - 0.4, 4.6, 1], color: '#fff1c4', lens: true } satisfies Box] : []),
      ],
      pins,
      size: { width, height: shines ? 4.6 : 3.8, depth: 3 * PITCH + 0.3 },
      label: { x0: -width / 2 + 0.9, z0: -2.2, x1: width / 2 - (shines ? 2.4 : 0.4), z1: 2.2, y: 3.82, ink },
    };
  }
  const width = Math.max(16, count * PITCH + 3);
  const depth = 20;
  const edge = depth / 2 - 1.9;
  const pins = part.pins.map((_, index) => ({ x: (index - (count - 1) / 2) * PITCH, y: 0, z: Math.round((edge / PITCH) * 2) * (PITCH / 2) }));
  const row = pins[0]?.z ?? edge;
  const reach = ((count - 1) / 2) * PITCH + 1.27;
  return {
    boxes: [
      { min: [-width / 2, 2.6, -depth / 2], max: [width / 2, 4.2, depth / 2], color: part.color },
      { min: [-reach, 0.1, row - 1.27], max: [reach, 2.6, row + 1.27], color: '#151517' },
      ...pins.map(({ x, z }): Box => ({ min: [x - PIN, -6, z - PIN], max: [x + PIN, 5.2, z + PIN], color: GOLD, metal: true })),
      { min: [-3, 4.2, 0.5], max: [3, 5.6, 5], color: '#18181b' },
      { min: [-width / 2 + 1.2, 4.2, 1.4], max: [-width / 2 + 3, 5, 2.4], color: '#8a6a46' },
      { min: [width / 2 - 3, 4.2, 1.4], max: [width / 2 - 1.2, 5, 2.4], color: '#2a2a2d' },
      ...(shines ? [{ min: [width / 2 - 3.4, 4.2, 3.4], max: [width / 2 - 1.4, 5.4, 5], color: '#fff1c4', lens: true } satisfies Box] : []),
    ],
    pins,
    size: { width, height: 5.6, depth },
    label: { x0: -width / 2 + 0.8, z0: -depth / 2 + 0.8, x1: width / 2 - 0.8, z1: -0.4, y: 4.22, ink },
  };
}

/** What stands on the part: its name, and on a module the names of its pins are read from the pins themselves. */
export const labelOf = (part: OwnPart): string => part.name.trim().slice(0, 28);
export const pinSummary = (part: OwnPart): string => part.pins.map((pin, index) => (index === supplyPin(part) ? '+' : index === groundPin(part) ? '−' : pin.name)).join(' ');

const FACES: readonly { normal: readonly [number, number, number]; corners: readonly (readonly [0 | 1, 0 | 1, 0 | 1])[] }[] = [
  { normal: [1, 0, 0], corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { normal: [-1, 0, 0], corners: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
  { normal: [0, 1, 0], corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { normal: [0, -1, 0], corners: [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]] },
  { normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { normal: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

/** Triangles of a box, nine numbers each (mm), for the preview. */
export function trianglesOf(box: Box): number[] {
  return FACES.flatMap(({ corners }) => {
    const points = corners.map((corner) => corner.map((end, axis) => (end ? box.max[axis] : box.min[axis]) as number));
    return [0, 1, 2, 0, 2, 3].flatMap((index) => points[index] as number[]);
  });
}

const linear = (channel: number): number => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
const rgba = (color: string): number[] => [...[1, 3, 5].map((at) => Number(linear(Number.parseInt(color.slice(at, at + 2), 16) / 255).toFixed(5))), 1];

/** The model as a GLB file in metres. `label` is a PNG that is laid over the printed field. */
export function glbOf(definitionId: string, shape: Shape, label: Uint8Array | null = null): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const views: object[] = [];
  const accessors: object[] = [];
  const store = (data: Uint8Array, target?: number): number => {
    const padding = (4 - (length % 4)) % 4;
    if (padding > 0) {
      chunks.push(new Uint8Array(padding));
      length += padding;
    }
    views.push({ buffer: 0, byteOffset: length, byteLength: data.byteLength, ...(target ? { target } : {}) });
    chunks.push(data);
    length += data.byteLength;
    return views.length - 1;
  };
  const floats = (values: readonly number[], size: 2 | 3): number => {
    const data = Float32Array.from(values);
    const view = store(new Uint8Array(data.buffer), 34_962);
    const bounds = Array.from({ length: size }, (_, axis) => values.filter((_value, index) => index % size === axis).map(Math.fround));
    accessors.push({ bufferView: view, componentType: 5126, count: values.length / size, type: size === 3 ? 'VEC3' : 'VEC2', min: bounds.map((axis) => Math.min(...axis)), max: bounds.map((axis) => Math.max(...axis)) });
    return accessors.length - 1;
  };

  const materials: object[] = [];
  const primitives: object[] = [];
  const groups = new Map<string, Box[]>();
  for (const box of shape.boxes) {
    const key = `${box.color}|${box.metal === true}|${box.lens === true}`;
    groups.set(key, [...(groups.get(key) ?? []), box]);
  }
  for (const boxes of groups.values()) {
    const [first] = boxes as [Box];
    const positions = boxes.flatMap(trianglesOf).map((value) => value / 1000);
    const normals = boxes.flatMap(() => FACES.flatMap(({ normal }) => Array.from({ length: 6 }, () => normal).flat()));
    materials.push({ name: first.lens ? 'NL_dyn_led_lens' : `own-${materials.length}`, pbrMetallicRoughness: { baseColorFactor: rgba(first.color), metallicFactor: first.metal ? 0.9 : 0, roughnessFactor: first.metal ? 0.35 : 0.62 }, ...(first.lens ? { emissiveFactor: [0, 0, 0] } : {}) });
    primitives.push({ attributes: { POSITION: floats(positions, 3), NORMAL: floats(normals, 3) }, material: materials.length - 1 });
  }
  const textured = label !== null && shape.label !== null;
  let image = -1;
  if (textured && shape.label) {
    const { x0, z0, x1, z1, y } = shape.label;
    const corners = [[x0, z0, 0, 0], [x0, z1, 0, 1], [x1, z1, 1, 1], [x1, z0, 1, 0]] as const;
    const order = [0, 1, 2, 0, 2, 3].map((index) => corners[index] as (typeof corners)[number]);
    materials.push({ name: 'own-label', alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.8 } });
    primitives.push({ attributes: { POSITION: floats(order.flatMap(([x, z]) => [x / 1000, y / 1000, z / 1000]), 3), NORMAL: floats(order.flatMap(() => [0, 1, 0]), 3), TEXCOORD_0: floats(order.flatMap(([, , u, v]) => [u, v]), 2) }, material: materials.length - 1 });
    image = store(label);
  }
  const json = {
    asset: { version: '2.0', generator: 'Arc Labs' },
    scene: 0,
    scenes: [{ nodes: [0], extras: { notreda: { formatVersion: '1.0.0', componentDefinitionId: definitionId, units: 'm', upAxis: '+Y' } } }],
    nodes: [{ name: 'body', mesh: 0 }],
    meshes: [{ primitives }],
    materials,
    accessors,
    bufferViews: views,
    ...(textured ? { textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33_071, wrapT: 33_071 }], images: [{ bufferView: image, mimeType: 'image/png' }] } : {}),
    buffers: [{ byteLength: length }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const binaryLength = Math.ceil(length / 4) * 4;
  const file = new Uint8Array(12 + 8 + jsonLength + 8 + binaryLength);
  const header = new DataView(file.buffer);
  header.setUint32(0, 0x46546c67, true);
  header.setUint32(4, 2, true);
  header.setUint32(8, file.length, true);
  header.setUint32(12, jsonLength, true);
  header.setUint32(16, 0x4e4f534a, true);
  file.fill(0x20, 20, 20 + jsonLength);
  file.set(text, 20);
  header.setUint32(20 + jsonLength, binaryLength, true);
  header.setUint32(24 + jsonLength, 0x004e4942, true);
  let at = 28 + jsonLength;
  for (const chunk of chunks) {
    file.set(chunk, at);
    at += chunk.length;
  }
  return file;
}
