import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

import { Box3, InstancedMesh, Matrix4, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';

import { metresToMm, type CatalogDocument } from '../src/index.js';
import { definitionOf, PROJECT_ROOT, readJson } from './helpers.js';

const catalog = readJson<CatalogDocument>('COMPONENT_CATALOG.json');
const POSITION_TOLERANCE_MM = 0.02;
const BOUNDS_TOLERANCE_MM = 0.1;

async function loadGlb(relativePath: string): Promise<{ scene: Object3D; parseMs: number; json: Record<string, unknown> }> {
  const buffer = readFileSync(join(PROJECT_ROOT, relativePath));
  const data = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  const started = performance.now();
  const gltf = await new GLTFLoader().parseAsync(data, '');
  const parseMs = performance.now() - started;
  gltf.scene.updateMatrixWorld(true);
  return { scene: gltf.scene, parseMs, json: gltf.parser.json as Record<string, unknown> };
}

describe('GLB varlıkları Three.js ile yüklenir', () => {
  const timings: { id: string; parseMs: number; glbBytes: number; triangles: number }[] = [];

  it('her model yüklenir; birim, yön, sınır kutusu ve pin çapaları metadata ile aynıdır', async () => {
    for (const entry of catalog.components) {
      const definition = definitionOf(entry.id);
      expect(existsSync(join(PROJECT_ROOT, entry.assets.model)), `${entry.id}: model eksik`).toBe(true);
      const { scene, parseMs, json } = await loadGlb(entry.assets.model);
      timings.push({
        id: entry.id, parseMs: Math.round(parseMs * 100) / 100,
        glbBytes: statSync(join(PROJECT_ROOT, entry.assets.model)).size, triangles: entry.stats.triangles,
      });
      expect(json.textures, `${entry.id}: doku içermemeli`).toBeUndefined();
      expect(scene.getObjectByName(`NL_ROOT__${entry.id}`), `${entry.id}: kök düğüm`).toBeDefined();

      // bounding box in millimetres (glTF metres x 1000) - also proves the single unit conversion
      const box = new Box3().setFromObject(scene);
      const { min, max } = definition.physical.boundingBox;
      const measuredMin = [metresToMm(box.min.x), metresToMm(box.min.y), metresToMm(box.min.z)];
      const measuredMax = [metresToMm(box.max.x), metresToMm(box.max.y), metresToMm(box.max.z)];
      for (let axis = 0; axis < 3; axis += 1) {
        expect(Math.abs((measuredMin[axis] as number) - (min[axis] as number)), `${entry.id}: min[${axis}]`).toBeLessThan(BOUNDS_TOLERANCE_MM);
        expect(Math.abs((measuredMax[axis] as number) - (max[axis] as number)), `${entry.id}: max[${axis}]`).toBeLessThan(BOUNDS_TOLERANCE_MM);
      }
      // +Y is up: nothing important hangs far below the seating plane, and the model is not lying on its side
      expect(measuredMax[1] as number).toBeGreaterThan(0);

      const world = new Vector3();
      for (const pin of definition.pins) {
        for (const point of pin.connectionPoints) {
          if (point.node === null) {
            continue;
          }
          const anchor = scene.getObjectByName(point.node);
          expect(anchor, `${entry.id}: ${point.node}`).toBeDefined();
          anchor?.getWorldPosition(world);
          expect(Math.abs(metresToMm(world.x) - point.position[0]), `${point.node} x`).toBeLessThan(POSITION_TOLERANCE_MM);
          expect(Math.abs(metresToMm(world.y) - point.position[1]), `${point.node} y`).toBeLessThan(POSITION_TOLERANCE_MM);
          expect(Math.abs(metresToMm(world.z) - point.position[2]), `${point.node} z`).toBeLessThan(POSITION_TOLERANCE_MM);
          expect(anchor?.userData.nl_pin).toBe(pin.id);
        }
      }
      for (const part of definition.interactiveParts) {
        expect(scene.getObjectByName(part.node), `${entry.id}: ${part.node}`).toBeDefined();
      }
    }
    expect(timings).toHaveLength(100);
  });

  it('breadboard delikleri GPU örnekleri olarak metadata sırasıyla gelir', async () => {
    for (const id of ['breadboard-full-830', 'breadboard-half-400', 'breadboard-mini-170']) {
      const definition = definitionOf(id);
      const { scene } = await loadGlb(definition.assets.model);
      let instanced: InstancedMesh | undefined;
      scene.traverse((object) => {
        if ((object as InstancedMesh).isInstancedMesh) {
          instanced = object as InstancedMesh;
        }
      });
      const points = definition.pins.flatMap((pin) => pin.connectionPoints);
      expect(instanced, `${id}: InstancedMesh`).toBeDefined();
      expect(instanced?.count).toBe(points.length);
      const matrix = new Matrix4();
      const position = new Vector3();
      for (const point of points) {
        instanced?.getMatrixAt(point.instanceIndex as number, matrix);
        position.setFromMatrixPosition(matrix).applyMatrix4((instanced as InstancedMesh).matrixWorld);
        expect(Math.abs(metresToMm(position.x) - point.position[0])).toBeLessThan(POSITION_TOLERANCE_MM);
        expect(Math.abs(metresToMm(position.y) - point.position[1])).toBeLessThan(POSITION_TOLERANCE_MM);
        expect(Math.abs(metresToMm(position.z) - point.position[2])).toBeLessThan(POSITION_TOLERANCE_MM);
      }
    }
  });

  it('yükleme sürelerini ölçüp benchmarks/asset_loading.json dosyasına yazar', () => {
    expect(timings.length).toBeGreaterThan(0);
    const sorted = [...timings].sort((a, b) => a.parseMs - b.parseMs);
    const total = timings.reduce((sum, item) => sum + item.parseMs, 0);
    const report = {
      measuredAt: new Date().toISOString(),
      environment: `Node.js ${process.version}, three.js GLTFLoader.parseAsync (CPU parse, no GPU upload)`,
      components: timings.length,
      totalParseMs: Math.round(total * 100) / 100,
      meanParseMs: Math.round((total / timings.length) * 100) / 100,
      medianParseMs: sorted[Math.floor(sorted.length / 2)]?.parseMs,
      maxParse: sorted[sorted.length - 1],
      totalGlbBytes: timings.reduce((sum, item) => sum + item.glbBytes, 0),
      totalTriangles: timings.reduce((sum, item) => sum + item.triangles, 0),
      perComponent: timings,
    };
    mkdirSync(join(PROJECT_ROOT, 'benchmarks'), { recursive: true });
    writeFileSync(join(PROJECT_ROOT, 'benchmarks', 'asset_loading.json'), `${JSON.stringify(report, null, 1)}\n`);
    expect(report.totalGlbBytes).toBeGreaterThan(100_000);
  });
});
