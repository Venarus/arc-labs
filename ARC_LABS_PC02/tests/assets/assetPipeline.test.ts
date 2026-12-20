import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager, limitedTextureSize, readGltfJson } from '../../src/assets/AssetManager';
import type { AssetManagerOptions } from '../../src/assets/AssetManager';
import { writeGlb } from '../../src/assets/glb/GlbWriter';
import type { GlbDocument } from '../../src/assets/glb/GlbWriter';
import { buildTestAsset, buildTestAssetDocument } from '../../src/assets/procedural/exportTestAssets';
import { createTestAssets } from '../../src/assets/procedural/testAssets';
import type { TestAsset } from '../../src/assets/procedural/testAssets';
import { resolveDefinition } from '../../src/components/resolvedDefinition';
import type { ComponentDefinition } from '../../src/shared/contract';
import { EngineError } from '../../src/shared/errors';
import type { EngineErrorCode } from '../../src/shared/errors';
import { createTestRegistry, DEF, fetchAssetFromDisk, modelOf } from '../helpers/workspace';

const registry = createTestRegistry();
const testAssets = createTestAssets();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function findAsset(definitionId: string): TestAsset {
  const asset = testAssets.find((entry) => entry.definition.id === definitionId);
  if (!asset) {
    throw new Error(`Unknown test asset ${definitionId}`);
  }
  return asset;
}

/** Loads one in-memory GLB for a definition and returns the error code or "ok". */
async function loadMutated(
  definitionId: string,
  mutate: (document: GlbDocument) => void,
  options: AssetManagerOptions = {},
  definitionPatch: Partial<ComponentDefinition> = {},
): Promise<{ code: EngineErrorCode | 'ok'; error: EngineError | null; warnings: EngineErrorCode[] }> {
  const asset = findAsset(definitionId);
  const { document } = buildTestAssetDocument(asset);
  mutate(document);
  const glb = toArrayBuffer(writeGlb(document));
  const manager = new AssetManager({ ...options, fetchBinary: async () => glb });
  try {
    const prepared = await manager.load(resolveDefinition({ ...asset.definition, ...definitionPatch }));
    return { code: 'ok', error: null, warnings: prepared.warnings.map((entry) => entry.code) };
  } catch (error) {
    if (error instanceof EngineError) {
      return { code: error.code, error, warnings: [] };
    }
    throw error;
  } finally {
    manager.dispose();
  }
}

describe('GLB writer', () => {
  it('writes a valid binary glTF 2.0 container with NOTREDA metadata', () => {
    const built = buildTestAsset(findAsset(DEF.resistor));
    const view = new DataView(built.glb.buffer, built.glb.byteOffset, built.glb.byteLength);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(4, true)).toBe(2);
    expect(view.getUint32(8, true)).toBe(built.glb.byteLength);
    expect(built.glb.byteLength % 4).toBe(0);

    const json = readGltfJson(toArrayBuffer(built.glb), 'glb', built.uri) as {
      asset: { version: string; generator: string; copyright: string };
      scenes: Array<{ extras: { notreda: Record<string, unknown> } }>;
      nodes: Array<{ name: string; extras?: Record<string, unknown>; translation?: number[] }>;
      accessors: Array<{ type: string; min?: number[]; max?: number[] }>;
    };
    expect(json.asset.version).toBe('2.0');
    expect(json.asset.copyright).toContain('temporary engineering test asset');
    expect(json.scenes[0]?.extras.notreda).toMatchObject({
      formatVersion: '1.0.0',
      componentDefinitionId: DEF.resistor,
      units: 'm',
      temporaryTestAsset: true,
    });
    // Geometry is stored in metres: the 10.76 mm wide resistor is about 0.0108 m.
    const positions = json.accessors.filter((accessor) => accessor.type === 'VEC3' && accessor.min);
    const maxX = Math.max(...positions.map((accessor) => accessor.max?.[0] ?? 0));
    expect(maxX).toBeCloseTo(0.00538, 4);
    // Pin anchors are explicit nodes carrying the stable pin ID.
    const anchor = json.nodes.find((node) => node.name === 'pin_1');
    expect(anchor?.extras).toEqual({ notreda_pin_id: '1' });
    expect(anchor?.translation?.[0]).toBeCloseTo(-0.00508, 9);
  });
});

describe('asset loading', () => {
  it('loads every temporary test asset and converts metres to millimetres', async () => {
    let fetches = 0;
    const manager = new AssetManager({
      fetchBinary: (url, path) => {
        fetches += 1;
        return fetchAssetFromDisk(url, path);
      },
    });
    for (const definition of registry.list()) {
      const resolved = registry.require(definition.id);
      const asset = await manager.load(resolved);
      expect(asset.warnings, definition.id).toEqual([]);
      expect(asset.lods.map((lod) => lod.level)).toEqual([0, 1]);
      expect(asset.lods[0]?.triangles).toBeGreaterThanOrEqual(asset.lods[1]?.triangles ?? 0);
      expect(asset.metadata?.componentDefinitionId).toBe(definition.id);

      // Bounds in project millimetres match the definition within a small margin.
      const size = asset.bounds.getSize(new Vector3());
      expect(size.x).toBeCloseTo(definition.dimensions.x, 0);
      expect(size.y).toBeCloseTo(definition.dimensions.y, 0);
      expect(size.z).toBeCloseTo(definition.dimensions.z, 0);

      // Every pin anchor of the asset coincides with the pin position of the definition.
      for (const [pinId, anchor] of asset.pinAnchors) {
        const pin = resolved.pinById.get(pinId);
        expect(pin, `${definition.id}:${pinId}`).toBeDefined();
        expect(anchor.position.distanceTo(pin?.position ?? new Vector3())).toBeLessThan(0.01);
      }
    }
    expect(fetches).toBe(registry.size);
    expect(manager.getStats().assets).toBe(registry.size);
    manager.dispose();
  });

  it('separates nodes driven by visual bindings', async () => {
    const manager = new AssetManager({ fetchBinary: fetchAssetFromDisk });
    const led = await manager.load(registry.require(DEF.ledRed));
    expect(Array.from(led.dynamicNodes.keys())).toEqual(['lens']);
    expect(led.pinAnchors.size).toBe(2);
    const button = await manager.load(registry.require(DEF.button));
    expect(Array.from(button.dynamicNodes.keys())).toEqual(['plunger']);
    const board = await manager.load(registry.require(DEF.breadboard830));
    expect(board.dynamicNodes.size).toBe(0);
    expect(board.pinAnchors.size).toBe(0);
    manager.dispose();
  });

  it('caches assets and shares materials between them', async () => {
    let fetches = 0;
    const manager = new AssetManager({
      fetchBinary: (url, path) => {
        fetches += 1;
        return fetchAssetFromDisk(url, path);
      },
    });
    const definition = registry.require(DEF.resistor);
    const [first, second] = await Promise.all([manager.load(definition), manager.load(definition)]);
    expect(first).toBe(second);
    expect(await manager.load(definition)).toBe(first);
    expect(manager.get(DEF.resistor)).toBe(first);
    expect(fetches).toBe(1);

    await Promise.all(registry.list().map((entry) => manager.load(registry.require(entry.id))));
    const stats = manager.getStats();
    expect(stats.assets).toBe(9);
    // 9 assets, more than 20 parts, but only a handful of distinct materials.
    expect(stats.geometries).toBeGreaterThan(20);
    expect(stats.materials).toBeLessThanOrEqual(5);
    expect(stats.textures).toBe(0);
    expect(stats.bytes).toBeGreaterThan(500_000);
    manager.dispose();
  });

  it('disposes GPU resources of released assets', async () => {
    const manager = new AssetManager({ fetchBinary: fetchAssetFromDisk });
    const resistor = await manager.load(registry.require(DEF.resistor));
    const led = await manager.load(registry.require(DEF.ledRed));
    let disposedGeometries = 0;
    const geometries = new Set([...resistor.lods.flatMap((lod) => lod.parts), ...led.lods.flatMap((lod) => lod.parts)].map((part) => part.geometry));
    for (const geometry of geometries) {
      geometry.addEventListener('dispose', () => {
        disposedGeometries += 1;
      });
    }
    const materialsBefore = manager.materials.size;
    manager.release(DEF.resistor);
    expect(manager.get(DEF.resistor)).toBeUndefined();
    expect(disposedGeometries).toBe(new Set(resistor.lods.flatMap((lod) => lod.parts).map((part) => part.geometry)).size);
    // Materials shared with the LED stay alive.
    expect(manager.materials.size).toBeGreaterThan(0);
    expect(manager.materials.size).toBeLessThanOrEqual(materialsBefore);

    manager.dispose();
    expect(disposedGeometries).toBe(geometries.size);
    expect(manager.materials.size).toBe(0);
    expect(manager.getStats()).toMatchObject({ assets: 0, geometries: 0, materials: 0 });
    await expect(manager.load(registry.require(DEF.resistor))).rejects.toThrowError(/ENGINE_DISPOSED/);
  });
});

describe('asset validation', () => {
  it('reports assets exported in the wrong unit', async () => {
    // Scale the model by 1000: a file authored in millimetres instead of metres.
    const result = await loadMutated(DEF.resistor, (document) => {
      for (const mesh of document.meshes) {
        for (const primitive of mesh.primitives) {
          for (let index = 0; index < primitive.positions.length; index += 1) {
            primitive.positions[index] = (primitive.positions[index] as number) * 1000;
          }
        }
      }
      for (const node of document.nodes) {
        if (node.translation) {
          node.translation = node.translation.map((value) => value * 1000) as [number, number, number];
        }
      }
    });
    expect(result.code).toBe('ASSET_SCALE_MISMATCH');
    expect(result.error?.params.ratio).toBeCloseTo(1000, 0);
  });

  it('requires NOTREDA metadata in strict mode and warns in lenient mode', async () => {
    const strip = (document: GlbDocument): void => {
      delete document.sceneExtras;
    };
    expect((await loadMutated(DEF.resistor, strip)).code).toBe('ASSET_METADATA_MISSING');
    const lenient = await loadMutated(DEF.resistor, strip, { validation: 'lenient' });
    expect(lenient.code).toBe('ok');
    expect(lenient.warnings).toContain('ASSET_METADATA_MISSING');
  });

  it('rejects an asset that belongs to another component definition', async () => {
    const result = await loadMutated(DEF.resistor, (document) => {
      (document.sceneExtras?.notreda as Record<string, unknown>).componentDefinitionId = 'someone.else';
    });
    expect(result.code).toBe('ASSET_DEFINITION_MISMATCH');
    expect(result.error?.params).toMatchObject({ expected: DEF.resistor, actual: 'someone.else' });
  });

  it('rejects unsupported asset format versions and units', async () => {
    const version = await loadMutated(DEF.resistor, (document) => {
      (document.sceneExtras?.notreda as Record<string, unknown>).formatVersion = '2.0.0';
    });
    expect(version.code).toBe('ASSET_FORMAT_UNSUPPORTED');
    const units = await loadMutated(DEF.resistor, (document) => {
      (document.sceneExtras?.notreda as Record<string, unknown>).units = 'mm';
    });
    expect(units.code).toBe('ASSET_UNITS_UNSUPPORTED');
  });

  it('verifies pin anchors against the stable pin IDs of the definition', async () => {
    const missing = await loadMutated(DEF.resistor, (document) => {
      const index = document.nodes.findIndex((node) => node.name === 'pin_2');
      document.nodes[index] = { name: 'unrelated-empty' };
    });
    expect(missing.code).toBe('ASSET_PIN_ANCHOR_MISSING');
    expect(missing.error?.params.pinId).toBe('2');

    const moved = await loadMutated(DEF.resistor, (document) => {
      const anchor = document.nodes.find((node) => node.name === 'pin_1');
      if (anchor?.translation) {
        anchor.translation = [anchor.translation[0] + 0.001, anchor.translation[1], anchor.translation[2]];
      }
    });
    expect(moved.code).toBe('ASSET_PIN_ANCHOR_MISMATCH');
    expect(String(moved.error?.params.reason)).toContain('distance:1.000mm');

    const swapped = await loadMutated(DEF.resistor, (document) => {
      for (const node of document.nodes) {
        if (node.name === 'pin_1') {
          node.extras = { notreda_pin_id: '2' };
        } else if (node.name === 'pin_2') {
          node.extras = { notreda_pin_id: '1' };
        }
      }
    });
    expect(swapped.code).toBe('ASSET_PIN_ANCHOR_MISMATCH');

    const unknown = await loadMutated(DEF.resistor, (document) => {
      document.nodes.push({ name: 'pin_99', extras: { notreda_pin_id: '99' } });
      (document.nodes[document.sceneNodes[0] as number] as { children: number[] }).children.push(document.nodes.length - 1);
    });
    expect(unknown.code).toBe('ASSET_PIN_ANCHOR_UNKNOWN');
  });

  it('never derives pins from mesh names', async () => {
    // A mesh node that merely LOOKS like a pin by name does not become an anchor.
    const result = await loadMutated(
      DEF.resistor,
      (document) => {
        const body = document.nodes.find((node) => node.name === 'body_lod0');
        if (body) {
          body.name = 'pin_3';
        }
      },
      {},
    );
    expect(result.code).toBe('ok');
  });

  it('reports missing visual binding nodes and empty assets', async () => {
    const binding = await loadMutated(DEF.ledRed, (document) => {
      const lens = document.nodes.find((node) => node.name === 'lens');
      if (lens) {
        lens.name = 'dome';
      }
    });
    expect(binding.code).toBe('ASSET_BINDING_NODE_MISSING');
    expect(binding.error?.params.node).toBe('lens');

    const empty = await loadMutated(DEF.resistor, (document) => {
      for (const node of document.nodes) {
        delete node.mesh;
      }
    });
    expect(empty.code).toBe('ASSET_EMPTY');
  });

  it('rejects files that are not loadable glTF', async () => {
    const definition = registry.require(DEF.resistor);
    const attempt = async (bytes: ArrayBuffer | Error): Promise<EngineError> => {
      const manager = new AssetManager({
        fetchBinary: async () => {
          if (bytes instanceof Error) {
            throw bytes;
          }
          return bytes;
        },
      });
      try {
        await manager.load(definition);
        throw new Error('expected a rejection');
      } catch (error) {
        return error as EngineError;
      } finally {
        manager.dispose();
      }
    };

    const garbage = await attempt(new TextEncoder().encode('this is definitely not a glb file').buffer as ArrayBuffer);
    expect(garbage.code).toBe('ASSET_FORMAT_UNSUPPORTED');
    expect(garbage.params.reason).toBe('not-a-glb-file');

    const valid = buildTestAsset(findAsset(DEF.resistor)).glb;
    const truncated = await attempt(toArrayBuffer(valid.subarray(0, 400)));
    expect(truncated.code).toBe('ASSET_FORMAT_UNSUPPORTED');
    expect(truncated.params.reason).toBe('truncated');

    expect((await attempt(new ArrayBuffer(0))).code).toBe('ASSET_LOAD_FAILED');
    const offline = await attempt(new Error('network unreachable'));
    expect(offline.code).toBe('ASSET_LOAD_FAILED');
    expect(offline.params.reason).toBe('network unreachable');
  });

  it('rejects compressed assets for which no decoder is bundled', async () => {
    const built = buildTestAsset(findAsset(DEF.resistor));
    const json = readGltfJson(toArrayBuffer(built.glb), 'glb', built.uri);
    json.extensionsRequired = ['KHR_draco_mesh_compression'];
    const text = new TextEncoder().encode(JSON.stringify(json));
    expect(() => readGltfJson(toArrayBuffer(text), 'gltf', 'x.gltf')).toThrowError(/extension:KHR_draco_mesh_compression/);
  });

  it('refuses unsafe asset paths before any file access', async () => {
    let fetched = false;
    const manager = new AssetManager({
      fetchBinary: async () => {
        fetched = true;
        return new ArrayBuffer(8);
      },
    });
    const definition = findAsset(DEF.resistor).definition;
    for (const uri of ['../../Windows/win.ini', 'C:/secret.glb', 'https://evil.example/a.glb', '/abs/a.glb']) {
      const unsafe = resolveDefinition({ ...definition, asset: { ...modelOf(definition), uri } });
      await expect(manager.load(unsafe)).rejects.toMatchObject({ code: 'ASSET_PATH_UNSAFE' });
      manager.release(definition.id);
    }
    expect(fetched).toBe(false);
    manager.dispose();
  });

  it('limits texture resolution by quality', () => {
    expect(limitedTextureSize(4096, 2048, 1024)).toEqual({ width: 1024, height: 512 });
    expect(limitedTextureSize(512, 512, 1024)).toEqual({ width: 512, height: 512 });
    expect(limitedTextureSize(3000, 10, 512)).toEqual({ width: 512, height: 2 });
  });
});
