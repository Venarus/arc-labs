/**
 * The components of the expansion packages in the 3D workspace, checked with the real engine
 * (@notreda/engine3d without a display) for every one of them:
 *
 *   - its definition is accepted by the engine,
 *   - its GLB model passes the asset pipeline of the engine - metadata, units, size and pin
 *     anchors against the definition - without a warning,
 *   - a part the library calls breadboard compatible can be put into the breadboard of the core
 *     library the way the placement tool does it, every pin in a hole of its own.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readLibraryExtension } from '@notreda/components';
import {
  AssetManager,
  ComponentRegistry,
  connectLocalHost,
  createEmptyProject,
  createSequentialIdFactory,
  Engine3D,
  LocalProjectHost,
  type ComponentDefinition as EngineDefinition,
} from '@notreda/engine3d';
import { toEngineDefinition } from '@notreda/engine3d/core';
import type { ComponentDefinition } from '@notreda/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assetRoot, loadFullLibrary, loadLibrary, type TestLibrary } from '../support/library';
import { createRecorder } from '../support/record';

const recorder = createRecorder('expansion-3d', 'Expansion parts in the 3D workspace: models through the asset pipeline, parts on the breadboard');
afterAll(() => recorder.flush());

const BREADBOARD = 'breadboard-full-830';

async function fetchAsset(_url: string, assetPath: string): Promise<ArrayBuffer> {
  const data = await readFile(path.join(assetRoot, ...assetPath.split('/')));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

describe('expansion parts in the 3D workspace', () => {
  let library: TestLibrary;
  let expansion: ComponentDefinition[];
  let engineDefinitions: Map<string, EngineDefinition>;

  beforeAll(async () => {
    const core = await loadLibrary();
    library = await loadFullLibrary();
    expansion = [...library.definitions.values()].filter((definition) => !core.definitions.has(definition.id));
    engineDefinitions = new Map();
  });

  it('turns every definition into one the engine accepts', () => {
    const registry = new ComponentRegistry();
    const rejected: string[] = [];
    for (const definition of expansion) {
      try {
        const converted = toEngineDefinition(definition);
        registry.register(converted);
        engineDefinitions.set(definition.id, converted);
        const resolved = registry.require(definition.id);
        if (resolved.pins.length !== definition.pins.length) rejected.push(`${definition.id}: ${resolved.pins.length} of ${definition.pins.length} pins`);
        // What goes into a host points down; a header on top of a board or the mating side of a connector does not.
        for (const pin of resolved.insertionPins) {
          if (pin.direction.y > -0.7) rejected.push(`${definition.id}: insertion pin ${pin.id} does not point down`);
        }
        if (resolved.definition.asset?.units !== 'm') rejected.push(`${definition.id}: model unit ${String(resolved.definition.asset?.units)}`);
      } catch (error) {
        rejected.push(`${definition.id}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 220));
      }
    }
    expect(rejected.slice(0, 20)).toEqual([]);
    expect(engineDefinitions.size).toBe(1690);
  });

  it('loads every model through the asset pipeline without a warning', async () => {
    const registry = new ComponentRegistry();
    for (const definition of engineDefinitions.values()) registry.register(definition);
    const manager = new AssetManager({ fetchBinary: fetchAsset });
    const problems: string[] = [];
    let triangles = 0;
    let bytes = 0;
    const started = performance.now();
    try {
      for (const definition of expansion) {
        try {
          const asset = await manager.load(registry.require(definition.id));
          if (asset.warnings.length > 0) problems.push(`${definition.id}: ${asset.warnings.map((warning) => warning.code).join(', ')}`);
          // The model says which component it is, and the definition names the same one.
          if (asset.metadata?.componentDefinitionId !== definition.id) problems.push(`${definition.id}: the model belongs to ${String(asset.metadata?.componentDefinitionId)}`);
          triangles += asset.lods[0]?.triangles ?? 0;
          bytes += asset.byteLength;
        } catch (error) {
          problems.push(`${definition.id}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 220));
        }
      }
    } finally {
      manager.dispose();
    }
    const elapsed = performance.now() - started;
    console.info(`[expansion-3d] ${expansion.length} models, ${(bytes / 1024 / 1024).toFixed(1)} MB, ${triangles} triangles, parsed and checked in ${elapsed.toFixed(0)} ms`);
    recorder.check({ circuit: 'Expansion package notreda.component-0.1.0', quantity: 'models the engine loads without a warning', unit: 'count', reference: 'components: 1690', expected: 1690, actual: expansion.length - problems.length, tolerance: 0, absolute: true });
    expect(problems.slice(0, 20)).toEqual([]);
    expect(triangles).toBeGreaterThan(500_000);
  });

  it('puts every breadboard-compatible part into the breadboard, each pin in a strip of its own', () => {
    const idFactory = createSequentialIdFactory();
    const engine = new Engine3D({ fetchAsset, idFactory });
    const board = toEngineDefinition(library.get(BREADBOARD));
    const compatible = expansion.filter((definition) => readLibraryExtension(definition)?.mounting.breadboardCompatible === true);
    const registered = engine.registerComponentDefinitions([board, ...compatible.map((definition) => engineDefinitions.get(definition.id) as EngineDefinition)]);
    expect(registered.rejected).toEqual([]);
    const host = new LocalProjectHost({ lookup: engine.registry.lookup, project: createEmptyProject({ name: 'Breadboard', idFactory }), idFactory });
    const disconnect = connectLocalHost(engine, host);
    engine.setHeadlessViewport(1280, 720);
    try {
      const boardId = engine.placeComponent(BREADBOARD, { x: 0, y: 0, z: 0 }, 0);
      expect(boardId).not.toBeNull();
      const strips = engine.registry.require(BREADBOARD);
      const stripOf = (pinId: string): string => strips.pinById.get(pinId)?.groupId ?? pinId;

      const failed: string[] = [];
      const joined: string[] = [];
      let turned = 0;
      let seated = 0;
      // Holes the first pin of a part is brought over: beside the centre channel (a dual in-line
      // part then straddles it), in the middle of one half of the board, and in the outermost rows
      // (a board as wide as the breadboard reaches from row A to row J). Near the left end as well,
      // for a strip of forty pins.
      const holes = ['e30', 'c30', 'e3', 'c3', 'a3', 'j3', 'f3', 'a30', 'j30'].map((hole) => {
        const position = strips.pinById.get(hole)?.position;
        if (!position) throw new Error(`The breadboard has no hole ${hole}`);
        return { x: position.x, z: position.z };
      });
      for (const definition of compatible) {
        const resolved = engine.registry.require(definition.id);
        const first = resolved.insertionPins[0]?.position ?? { x: 0, z: 0 };
        // Where the origin of the part is when that pin is over the hole: at the heading of the
        // model, and after a quarter turn to the left or to the right. The user does the same by
        // moving the pointer until the preview snaps in.
        const offsets = [
          { x: first.x, z: first.z },
          { x: first.z, z: -first.x },
          { x: -first.z, z: first.x },
        ];
        const spots = holes.flatMap((hole) => offsets.map((offset) => ({ x: hole.x - offset.x, z: hole.z - offset.z })));
        let outcome: 'seated' | 'joined' | 'none' = 'none';
        for (const spot of spots) {
          const id = engine.placeComponent(definition.id, { x: spot.x, y: 0, z: spot.z }, 'auto');
          if (id === null) continue;
          const component = host.project.components.find((entry) => entry.id === id);
          const contacts = component?.contacts ?? [];
          const complete = contacts.length === resolved.insertionPins.length && contacts.length > 0;
          // Pins the part joins itself may share a strip; any other two pins may not.
          const owners = new Map<string, string>();
          let shorts = 0;
          for (const contact of contacts) {
            const own = resolved.pinById.get(contact.pinId)?.groupId ?? `pin:${contact.pinId}`;
            const strip = stripOf(contact.target.pinId);
            const known = owners.get(strip);
            if (known === undefined) owners.set(strip, own);
            else if (known !== own) shorts += 1;
          }
          const heading = Math.round(component?.transform.rotation.y ?? 0);
          engine.setSelection({ components: [id], wires: [] });
          engine.deleteSelection();
          if (complete && shorts === 0) {
            outcome = 'seated';
            if (((heading % 180) + 180) % 180 === 90) turned += 1;
            break;
          }
          if (complete) outcome = 'joined';
        }
        if (outcome === 'seated') seated += 1;
        else if (outcome === 'joined') joined.push(definition.id);
        else failed.push(definition.id);
        // The board is empty again for the next part.
        expect(host.project.components).toHaveLength(1);
      }
      console.info(`[expansion-3d] breadboard: ${seated} of ${compatible.length} seated cleanly (${turned} after a quarter turn), ${joined.length} only with joined pins, ${failed.length} not at all`);
      if (joined.length > 0) console.info(`[expansion-3d] joined: ${joined.slice(0, 40).join(', ')}`);
      if (failed.length > 0) console.info(`[expansion-3d] not seated: ${failed.slice(0, 40).join(', ')}`);
      recorder.check({ circuit: `Breadboard ${BREADBOARD}`, quantity: 'breadboard-compatible expansion parts seated with every pin in a strip of its own', unit: 'count', reference: `breadboard-compatible parts: ${compatible.length}`, expected: compatible.length, actual: seated, tolerance: 0, absolute: true });
      expect(compatible.length).toBe(767);
      expect(failed).toEqual([]);
      expect(joined).toEqual([]);
      // Most dual in-line parts of the package have their rows along the strips and need the quarter turn.
      expect(turned).toBeGreaterThan(300);
    } finally {
      disconnect();
      engine.dispose();
    }
  });
});
