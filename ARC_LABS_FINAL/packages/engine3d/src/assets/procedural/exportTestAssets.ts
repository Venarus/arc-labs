import type { BufferGeometry } from 'three';
import { METERS_PER_MILLIMETER } from '../../shared/units';
import { writeGlb } from '../glb/GlbWriter';
import type { GlbDocument, GlbMaterial, GlbMesh, GlbNode, GlbPrimitive } from '../glb/GlbWriter';
import { STANDARD_SURFACES } from './testAssets';
import type { TestAsset } from './testAssets';

/**
 * Converts the procedural test assets into GLB documents that follow ASSET_FORMAT.md:
 * metres, +Y up, origin at the component origin, explicit pin anchors and LOD tags in `extras`.
 */

export const ASSET_FORMAT_VERSION = '1.0.0';
export const TEST_ASSET_GENERATOR = '@notreda/engine3d procedural test asset generator';
export const TEST_ASSET_COPYRIGHT = 'NOTREDA Labs - temporary engineering test asset, original work';

function toPrimitive(geometry: BufferGeometry, materialIndex: number): GlbPrimitive {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const color = geometry.getAttribute('color');
  const index = geometry.getIndex();
  if (!index) {
    throw new Error('Procedural test geometry must be indexed');
  }
  const vertexCount = position.count;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Uint16Array(vertexCount * 4);
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    positions[vertex * 3] = position.getX(vertex) * METERS_PER_MILLIMETER;
    positions[vertex * 3 + 1] = position.getY(vertex) * METERS_PER_MILLIMETER;
    positions[vertex * 3 + 2] = position.getZ(vertex) * METERS_PER_MILLIMETER;
    const length = Math.hypot(normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex)) || 1;
    normals[vertex * 3] = normal.getX(vertex) / length;
    normals[vertex * 3 + 1] = normal.getY(vertex) / length;
    normals[vertex * 3 + 2] = normal.getZ(vertex) / length;
    colors[vertex * 4] = Math.round(Math.min(1, Math.max(0, color.getX(vertex))) * 65535);
    colors[vertex * 4 + 1] = Math.round(Math.min(1, Math.max(0, color.getY(vertex))) * 65535);
    colors[vertex * 4 + 2] = Math.round(Math.min(1, Math.max(0, color.getZ(vertex))) * 65535);
    colors[vertex * 4 + 3] = 65535;
  }
  const indices =
    vertexCount > 65535 ? Uint32Array.from(index.array as ArrayLike<number>) : Uint16Array.from(index.array as ArrayLike<number>);
  return { positions, normals, colors, indices, material: materialIndex };
}

export interface BuiltTestAsset {
  definitionId: string;
  /** Relative asset path taken from the definition. */
  uri: string;
  glb: Uint8Array;
  triangles: { lod0: number; lod1: number };
}

function countTriangles(parts: Map<string, BufferGeometry>): number {
  let triangles = 0;
  for (const geometry of parts.values()) {
    triangles += (geometry.getIndex()?.count ?? 0) / 3;
  }
  return triangles;
}

/** Assembles the glTF document of one test asset (LOD 0 and LOD 1 in a single file). */
export function buildTestAssetDocument(asset: TestAsset): { document: GlbDocument; triangles: { lod0: number; lod1: number } } {
  const materials: GlbMaterial[] = [];
  const materialIndexByKey = new Map<string, number>();
  const materialIndex = (key: string): number => {
    const existing = materialIndexByKey.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const material = asset.customMaterials[key] ?? STANDARD_SURFACES[key];
    if (!material) {
      throw new Error(`Unknown material key "${key}" in test asset ${asset.definition.id}`);
    }
    materials.push(material);
    materialIndexByKey.set(key, materials.length - 1);
    return materials.length - 1;
  };

  const meshes: GlbMesh[] = [];
  const nodes: GlbNode[] = [];
  const childIndices: number[] = [];
  const addMeshNode = (name: string, parts: Map<string, BufferGeometry>, extras?: Record<string, unknown>): void => {
    const primitives: GlbPrimitive[] = [];
    for (const [key, geometry] of parts) {
      primitives.push(toPrimitive(geometry, materialIndex(key)));
    }
    meshes.push({ name, primitives });
    const node: GlbNode = { name, mesh: meshes.length - 1 };
    if (extras) {
      node.extras = extras;
    }
    nodes.push(node);
    childIndices.push(nodes.length - 1);
  };

  const high = asset.build(0);
  const low = asset.build(1);
  const triangles = { lod0: countTriangles(high.body), lod1: countTriangles(low.body) };
  addMeshNode('body_lod0', high.body, { notreda_lod: 0 });
  addMeshNode('body_lod1', low.body, { notreda_lod: 1 });
  for (const dynamic of high.dynamicNodes) {
    const dynamicTriangles = countTriangles(dynamic.parts);
    triangles.lod0 += dynamicTriangles;
    triangles.lod1 += dynamicTriangles;
    addMeshNode(dynamic.name, dynamic.parts);
  }
  for (const parts of [high.body, low.body, ...high.dynamicNodes.map((entry) => entry.parts), ...low.dynamicNodes.map((entry) => entry.parts)]) {
    for (const geometry of parts.values()) {
      geometry.dispose();
    }
  }

  for (const pin of asset.definition.pins) {
    if (!pin.anchorNode) {
      continue;
    }
    nodes.push({
      name: pin.anchorNode,
      translation: [
        pin.position.x * METERS_PER_MILLIMETER,
        pin.position.y * METERS_PER_MILLIMETER,
        pin.position.z * METERS_PER_MILLIMETER,
      ],
      extras: { notreda_pin_id: pin.id },
    });
    childIndices.push(nodes.length - 1);
  }

  nodes.push({ name: asset.definition.id, children: childIndices });
  const document: GlbDocument = {
    generator: TEST_ASSET_GENERATOR,
    copyright: TEST_ASSET_COPYRIGHT,
    sceneName: asset.definition.id,
    sceneExtras: {
      notreda: {
        formatVersion: ASSET_FORMAT_VERSION,
        componentDefinitionId: asset.definition.id,
        definitionVersion: asset.definition.version,
        units: 'm',
        temporaryTestAsset: true,
      },
    },
    materials,
    meshes,
    nodes,
    sceneNodes: [nodes.length - 1],
  };
  return { document, triangles };
}

export function buildTestAsset(asset: TestAsset): BuiltTestAsset {
  const { document, triangles } = buildTestAssetDocument(asset);
  const reference = asset.definition.asset;
  if (!reference) {
    throw new Error(`Test asset ${asset.definition.id} has no model reference`);
  }
  return {
    definitionId: asset.definition.id,
    uri: reference.uri,
    glb: writeGlb(document),
    triangles,
  };
}
