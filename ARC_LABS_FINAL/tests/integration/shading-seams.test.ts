/**
 * Round surfaces of the library models, checked with the real engine (@notreda/engine3d
 * without a display) and every model of the library:
 *
 *   - seams the files have on round surfaces - the dome of an LED on its cylinder, the two
 *     halves of a toroid, collars and rounded corners drawn as flat steps - are joined when a
 *     model is loaded, and nothing is left to join afterwards;
 *   - nothing but the direction of normals changes: vertices, bounds and pin anchors are
 *     those of the file;
 *   - creases that belong to a part stay: the parting line of a moulded IC body, the facets of
 *     the lens of a motion sensor.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { AssetManager, ComponentRegistry, refineLibraryGeometry, weldShadingSeams, type PreparedAsset } from '@notreda/engine3d';
import { toEngineDefinition } from '@notreda/engine3d/core';
import type { BufferGeometry } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { assetRoot, loadFullLibrary, type TestLibrary } from '../support/library';

async function fetchAsset(_url: string, assetPath: string): Promise<ArrayBuffer> {
  const data = await readFile(path.join(assetRoot, ...assetPath.split('/')));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

function coordinates(geometry: BufferGeometry, name: 'position' | 'normal'): number[] {
  const attribute = geometry.getAttribute(name);
  const values: number[] = [];
  for (let vertex = 0; vertex < attribute.count; vertex += 1) {
    values.push(attribute.getX(vertex), attribute.getY(vertex), attribute.getZ(vertex));
  }
  return values;
}

function geometriesOf(asset: PreparedAsset): BufferGeometry[] {
  const parts = [...asset.lods.flatMap((lod) => lod.parts), ...[...asset.dynamicNodes.values()].flatMap((node) => node.parts)];
  return [...new Set(parts.map((part) => part.geometry))];
}

const LENS_OF_FACETS = /lens_fresnel/i;
/** Housings whose edges are edges: moulded IC bodies and power packages of both libraries. */
const MOULDED_PACKAGE = /^ic-|\.(dip|cdip|soic|sop|ssop|tssop|msop|sot|qfn|tqfp|lqfp|plcc|to-92|to-220|to-126|to-247|to-264|dpak|d2pak)/;

describe('round surfaces of library models', () => {
  let library: TestLibrary;
  let registry: ComponentRegistry;
  /** Vertices that got a new normal, by component. */
  const joined = new Map<string, number>();
  const moved: string[] = [];
  const unsettled: string[] = [];
  const skewed: string[] = [];
  const lensesWithFacets: string[] = [];
  let models = 0;
  let milliseconds = 0;

  beforeAll(async () => {
    library = await loadFullLibrary();
    registry = new ComponentRegistry();
    for (const definition of library.definitions.values()) {
      registry.register(toEngineDefinition(definition));
    }

    // The engine's own step, watched: what it changes in every geometry of every model.
    let current = '';
    const manager = new AssetManager({
      fetchBinary: fetchAsset,
      validation: 'lenient',
      refineGeometry: (geometry, materialName) => {
        const positions = coordinates(geometry, 'position');
        const started = performance.now();
        const changed = refineLibraryGeometry(geometry, materialName);
        milliseconds += performance.now() - started;
        if (changed > 0) joined.set(current, (joined.get(current) ?? 0) + changed);
        if (coordinates(geometry, 'position').some((value, index) => value !== positions[index])) moved.push(current);
        const normals = coordinates(geometry, 'normal');
        for (let offset = 0; offset < normals.length; offset += 3) {
          const length = Math.hypot(normals[offset] as number, normals[offset + 1] as number, normals[offset + 2] as number);
          if (Math.abs(length - 1) > 1e-3) {
            skewed.push(current);
            break;
          }
        }
        if (LENS_OF_FACETS.test(materialName)) {
          // Left as the file has it, although its facets would qualify.
          if (changed === 0 && weldShadingSeams(geometry.clone()) > 0) lensesWithFacets.push(current);
        } else if (weldShadingSeams(geometry) !== 0) {
          unsettled.push(current);
        }
      },
    });
    try {
      for (const definition of library.definitions.values()) {
        current = definition.id;
        await manager.load(registry.require(definition.id));
        models += 1;
      }
    } finally {
      manager.dispose();
    }
    console.info(`[shading-seams] ${models} models, seams joined in ${joined.size} of them (${[...joined.values()].reduce((sum, count) => sum + count, 0)} normals) in ${milliseconds.toFixed(0)} ms`);
  });

  it('joins the seams of round surfaces in the models that have them', () => {
    expect(models).toBe(1793);
    // LEDs and photodiodes (dome on cylinder, collar), toroids (two halves), meters and boards
    // with rounded corners, the band of an axial resistor.
    for (const id of [
      'ntc.dsc.led-3mm',
      'ntc.dsc.led-5mm-bicolor',
      'ntc.dsc.led-10mm',
      'ntc.dsc.tsal6200',
      'sensor-ir-receiver-tsop38238',
      'ntc.pas.l-toroid-20',
      'ntc.lab.dt830b',
      'ntc.mcu.raspberry-pi-zero-w',
      'resistor-axial',
    ]) {
      expect(joined.get(id) ?? 0, id).toBeGreaterThan(0);
    }
    expect(joined.size).toBeGreaterThanOrEqual(50);
    // A matter of a few dozen models, not a filter over the library.
    expect(joined.size).toBeLessThan(120);
    // One pass is enough: nothing is left to join in any model.
    expect(unsettled).toEqual([]);
    // A cost paid once per model while it loads.
    expect(milliseconds / models).toBeLessThan(5);
  });

  it('changes nothing but the direction of normals', async () => {
    expect(moved).toEqual([]);
    expect(skewed).toEqual([]);

    // Bounds, pin anchors and triangles of models with joined seams are those of the files.
    const drawn = new AssetManager({ fetchBinary: fetchAsset, validation: 'lenient' });
    const filed = new AssetManager({ fetchBinary: fetchAsset, validation: 'lenient', refineGeometry: null });
    try {
      for (const id of ['ntc.dsc.led-5mm-bicolor', 'ntc.pas.l-toroid-20', 'ntc.lab.dt830b', 'button-tactile-6mm']) {
        const withSeamsJoined = await drawn.load(registry.require(id));
        const asFiled = await filed.load(registry.require(id));
        expect(withSeamsJoined.bounds.min.toArray(), id).toEqual(asFiled.bounds.min.toArray());
        expect(withSeamsJoined.bounds.max.toArray(), id).toEqual(asFiled.bounds.max.toArray());
        expect(withSeamsJoined.lods.map((lod) => lod.triangles), id).toEqual(asFiled.lods.map((lod) => lod.triangles));
        expect([...withSeamsJoined.pinAnchors].map(([pin, anchor]) => [pin, anchor.position.toArray()]), id).toEqual(
          [...asFiled.pinAnchors].map(([pin, anchor]) => [pin, anchor.position.toArray()]),
        );
        const joinedGeometries = geometriesOf(withSeamsJoined);
        const filedGeometries = geometriesOf(asFiled);
        expect(joinedGeometries.length, id).toBe(filedGeometries.length);
        let differing = 0;
        joinedGeometries.forEach((geometry, index) => {
          const other = filedGeometries[index] as BufferGeometry;
          expect(coordinates(geometry, 'position'), id).toEqual(coordinates(other, 'position'));
          const filedNormals = coordinates(other, 'normal');
          if (coordinates(geometry, 'normal').some((value, offset) => value !== filedNormals[offset])) differing += 1;
        });
        // The default of the engine is the step watched above.
        expect(differing, id).toBeGreaterThan(0);
      }
    } finally {
      drawn.dispose();
      filed.dispose();
    }
  });

  it('keeps the creases that belong to a part', () => {
    // The parting line and the draft of moulded bodies: the ICs and power packages, 1094 of the models.
    const packages = [...library.definitions.keys()].filter((id) => MOULDED_PACKAGE.test(id));
    expect(packages.length).toBe(1094);
    expect(packages.filter((id) => joined.has(id))).toEqual([]);
    // The dome of the motion sensor is a lens made of facets.
    expect(lensesWithFacets).toEqual(['sensor-pir-hc-sr501']);
    expect(joined.has('sensor-pir-hc-sr501')).toBe(false);
  });
});
