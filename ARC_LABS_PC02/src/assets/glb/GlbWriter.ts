/**
 * Minimal, dependency-free writer for binary glTF 2.0 (GLB) files.
 *
 * It supports exactly what the temporary engineering test assets need: indexed triangle
 * meshes with positions, normals and optional vertex colours, metallic-roughness materials,
 * a flat or nested node hierarchy and `extras` metadata. Lengths are written as given; callers
 * are responsible for supplying metres as required by the glTF specification.
 */

export interface GlbMaterial {
  name: string;
  /** Linear RGBA base colour factor. */
  baseColorFactor: [number, number, number, number];
  metallicFactor: number;
  roughnessFactor: number;
  /** Linear RGB emissive factor. */
  emissiveFactor?: [number, number, number];
  alphaMode?: 'OPAQUE' | 'BLEND';
  doubleSided?: boolean;
}

export interface GlbPrimitive {
  /** XYZ triplets in metres. */
  positions: Float32Array;
  /** Unit normals, XYZ triplets. */
  normals: Float32Array;
  /** Optional linear RGBA colours, normalized unsigned 16 bit. */
  colors?: Uint16Array;
  indices: Uint16Array | Uint32Array;
  /** Index into {@link GlbDocument.materials}. */
  material: number;
}

export interface GlbMesh {
  name: string;
  primitives: GlbPrimitive[];
}

export interface GlbNode {
  name: string;
  mesh?: number;
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  children?: number[];
  extras?: Record<string, unknown>;
}

export interface GlbDocument {
  generator: string;
  copyright?: string;
  sceneName: string;
  sceneExtras?: Record<string, unknown>;
  materials: GlbMaterial[];
  meshes: GlbMesh[];
  nodes: GlbNode[];
  /** Indices of the root nodes of the scene. */
  sceneNodes: number[];
}

const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMPONENT_UNSIGNED_SHORT = 5123;
const COMPONENT_UNSIGNED_INT = 5125;
const COMPONENT_FLOAT = 5126;
const TARGET_ARRAY_BUFFER = 34962;
const TARGET_ELEMENT_ARRAY_BUFFER = 34963;

function align4(value: number): number {
  return (value + 3) & ~3;
}

interface PendingView {
  bytes: Uint8Array;
  target: number;
}

/** Serializes a document to GLB bytes. */
export function writeGlb(document: GlbDocument): Uint8Array {
  const views: PendingView[] = [];
  const bufferViews: Array<Record<string, unknown>> = [];
  const accessors: Array<Record<string, unknown>> = [];
  let binaryLength = 0;

  const addView = (data: ArrayBufferView, target: number): number => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const offset = align4(binaryLength);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target });
    views.push({ bytes, target });
    binaryLength = offset + bytes.byteLength;
    return bufferViews.length - 1;
  };

  const meshes = document.meshes.map((mesh) => ({
    name: mesh.name,
    primitives: mesh.primitives.map((primitive) => {
      const vertexCount = primitive.positions.length / 3;
      if (!Number.isInteger(vertexCount) || primitive.normals.length !== primitive.positions.length) {
        throw new RangeError(`GLB mesh "${mesh.name}" has inconsistent vertex attributes`);
      }
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let index = 0; index < primitive.positions.length; index += 3) {
        for (let axis = 0; axis < 3; axis += 1) {
          const value = primitive.positions[index + axis] as number;
          if (value < (min[axis] as number)) {
            min[axis] = value;
          }
          if (value > (max[axis] as number)) {
            max[axis] = value;
          }
        }
      }
      const attributes: Record<string, number> = {};
      accessors.push({
        bufferView: addView(primitive.positions, TARGET_ARRAY_BUFFER),
        componentType: COMPONENT_FLOAT,
        count: vertexCount,
        type: 'VEC3',
        min,
        max,
      });
      attributes.POSITION = accessors.length - 1;
      accessors.push({
        bufferView: addView(primitive.normals, TARGET_ARRAY_BUFFER),
        componentType: COMPONENT_FLOAT,
        count: vertexCount,
        type: 'VEC3',
      });
      attributes.NORMAL = accessors.length - 1;
      if (primitive.colors) {
        if (primitive.colors.length !== vertexCount * 4) {
          throw new RangeError(`GLB mesh "${mesh.name}" has an inconsistent colour attribute`);
        }
        accessors.push({
          bufferView: addView(primitive.colors, TARGET_ARRAY_BUFFER),
          componentType: COMPONENT_UNSIGNED_SHORT,
          normalized: true,
          count: vertexCount,
          type: 'VEC4',
        });
        attributes.COLOR_0 = accessors.length - 1;
      }
      accessors.push({
        bufferView: addView(primitive.indices, TARGET_ELEMENT_ARRAY_BUFFER),
        componentType: primitive.indices instanceof Uint32Array ? COMPONENT_UNSIGNED_INT : COMPONENT_UNSIGNED_SHORT,
        count: primitive.indices.length,
        type: 'SCALAR',
      });
      return { attributes, indices: accessors.length - 1, material: primitive.material, mode: 4 };
    }),
  }));

  const materials = document.materials.map((material) => {
    const entry: Record<string, unknown> = {
      name: material.name,
      pbrMetallicRoughness: {
        baseColorFactor: material.baseColorFactor,
        metallicFactor: material.metallicFactor,
        roughnessFactor: material.roughnessFactor,
      },
    };
    if (material.emissiveFactor) {
      entry.emissiveFactor = material.emissiveFactor;
    }
    if (material.alphaMode && material.alphaMode !== 'OPAQUE') {
      entry.alphaMode = material.alphaMode;
    }
    if (material.doubleSided) {
      entry.doubleSided = true;
    }
    return entry;
  });

  const nodes = document.nodes.map((node) => {
    const entry: Record<string, unknown> = { name: node.name };
    if (node.mesh !== undefined) {
      entry.mesh = node.mesh;
    }
    if (node.translation) {
      entry.translation = node.translation;
    }
    if (node.rotation) {
      entry.rotation = node.rotation;
    }
    if (node.scale) {
      entry.scale = node.scale;
    }
    if (node.children && node.children.length > 0) {
      entry.children = node.children;
    }
    if (node.extras) {
      entry.extras = node.extras;
    }
    return entry;
  });

  const scene: Record<string, unknown> = { name: document.sceneName, nodes: document.sceneNodes };
  if (document.sceneExtras) {
    scene.extras = document.sceneExtras;
  }
  const asset: Record<string, unknown> = { version: '2.0', generator: document.generator };
  if (document.copyright) {
    asset.copyright = document.copyright;
  }

  const paddedBinaryLength = align4(binaryLength);
  const json: Record<string, unknown> = {
    asset,
    scene: 0,
    scenes: [scene],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: paddedBinaryLength }],
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const paddedJsonLength = align4(jsonBytes.byteLength);
  const totalLength = 12 + 8 + paddedJsonLength + 8 + paddedBinaryLength;
  const output = new Uint8Array(totalLength);
  const view = new DataView(output.buffer);

  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, GLB_VERSION, true);
  view.setUint32(8, totalLength, true);

  view.setUint32(12, paddedJsonLength, true);
  view.setUint32(16, CHUNK_JSON, true);
  output.set(jsonBytes, 20);
  output.fill(0x20, 20 + jsonBytes.byteLength, 20 + paddedJsonLength);

  const binaryStart = 20 + paddedJsonLength;
  view.setUint32(binaryStart, paddedBinaryLength, true);
  view.setUint32(binaryStart + 4, CHUNK_BIN, true);
  let cursor = 0;
  for (const pending of views) {
    cursor = align4(cursor);
    output.set(pending.bytes, binaryStart + 8 + cursor);
    cursor += pending.bytes.byteLength;
  }
  return output;
}
