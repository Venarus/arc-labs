/**
 * Jumper wires on the terminals of real library parts, checked with the real engine
 * (@notreda/engine3d without a display) and the real models:
 *
 *   - the models say what kind of contact a terminal is, and the engine draws the fitting
 *     connector: the snap connector of a 9 V battery, a banana plug in a binding post;
 *   - a wire never runs through the body of the part it is attached to - the 9 V battery of the
 *     example project, a lab power supply, a cell on its side, a multimeter - wherever the other
 *     end is and however the part is turned.
 *
 * The drawing of a wire never has any influence on connectivity; the nets are checked as well.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { connectLocalHost, createEmptyProject, createSequentialIdFactory, Engine3D, LocalProjectHost } from '@notreda/engine3d';
import { toEngineDefinition } from '@notreda/engine3d/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { assetRoot, loadFullLibrary, type TestLibrary } from '../support/library';

async function fetchAsset(_url: string, assetPath: string): Promise<ArrayBuffer> {
  const data = await readFile(path.join(assetRoot, ...assetPath.split('/')));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

const BREADBOARD = 'breadboard-half-400';
const BATTERY = 'battery-9v';
const SUPPLY = 'power-supply-lab';
const CELL = 'battery-aa';
const MULTIMETER = 'ntc.lab.dt830b';
const PARTS = [BREADBOARD, BATTERY, SUPPLY, CELL, MULTIMETER];

interface Bench {
  engine: Engine3D;
  host: LocalProjectHost;
  place(definitionId: string, x: number, z: number, rotation?: number): string;
  dispose(): void;
}

describe('wires on the terminals of library parts', () => {
  let library: TestLibrary;

  beforeAll(async () => {
    library = await loadFullLibrary();
  });

  async function bench(): Promise<Bench> {
    const idFactory = createSequentialIdFactory();
    const engine = new Engine3D({ fetchAsset, idFactory, assetValidation: 'lenient' });
    const registered = engine.registerComponentDefinitions(PARTS.map((id) => toEngineDefinition(library.get(id))));
    expect(registered.rejected).toEqual([]);
    const host = new LocalProjectHost({ lookup: engine.registry.lookup, project: createEmptyProject({ name: 'Kablolar', idFactory }), idFactory });
    const disconnect = connectLocalHost(engine, host);
    engine.setHeadlessViewport(1280, 720);
    // The connector of a contact is written in the model.
    const loaded = await engine.preloadAssets(PARTS);
    expect(loaded.filter((result) => !result.ok).map((result) => result.definitionId)).toEqual([]);
    return {
      engine,
      host,
      place(definitionId, x, z, rotation = 0) {
        const id = engine.placeComponent(definitionId, { x, y: 0, z }, rotation);
        if (id === null) throw new Error(`${definitionId} could not be placed at ${x}, ${z}`);
        return id;
      },
      dispose() {
        disconnect();
        engine.dispose();
      },
    };
  }

  /** Samples of a wire that lie inside the bounds of a component (a little inside, to allow for the surface). */
  function samplesInside(lab: Bench, wireId: string, componentId: string): number {
    const { scene } = lab.engine.debug;
    scene.wires.flush();
    const polyline = scene.wires.getPolyline(wireId);
    const pose = scene.poses.get(componentId);
    const inverse = scene.poses.inverseOf(componentId);
    if (!polyline || !pose?.definition || !inverse) throw new Error('wire or component not found');
    const { min, max } = pose.definition.localBounds;
    const elements = inverse.elements;
    let inside = 0;
    for (let index = 0; index < polyline.count; index += 1) {
      const wx = polyline.points[index * 3] as number;
      const wy = polyline.points[index * 3 + 1] as number;
      const wz = polyline.points[index * 3 + 2] as number;
      const x = (elements[0] as number) * wx + (elements[4] as number) * wy + (elements[8] as number) * wz + (elements[12] as number);
      const y = (elements[1] as number) * wx + (elements[5] as number) * wy + (elements[9] as number) * wz + (elements[13] as number);
      const z = (elements[2] as number) * wx + (elements[6] as number) * wy + (elements[10] as number) * wz + (elements[14] as number);
      const margin = 0.1;
      if (x > min.x + margin && x < max.x - margin && y > min.y + margin && y < max.y - margin && z > min.z + margin && z < max.z - margin) inside += 1;
    }
    return inside;
  }

  it('reads from the models which connector a terminal takes', async () => {
    const lab = await bench();
    try {
      const connectors = (definitionId: string): Record<string, string> => Object.fromEntries(lab.engine.assets.get(definitionId)?.pinConnectors ?? []);
      expect(connectors(BATTERY)).toEqual({ pos: 'battery-snap-9v', neg: 'battery-snap-9v' });
      expect(connectors(SUPPLY)).toEqual({ pos: 'binding-post-4mm', neg: 'binding-post-4mm', gnd: 'binding-post-4mm' });
      expect(new Set(Object.values(connectors(MULTIMETER)))).toEqual(new Set(['banana_socket_4mm']));
      expect(new Set(Object.values(connectors(CELL)))).toEqual(new Set(['battery-terminal']));
    } finally {
      lab.dispose();
    }
  });

  it('keeps the wires of the example circuit out of the 9 V battery, wherever the battery stands', async () => {
    const lab = await bench();
    try {
      const board = lab.place(BREADBOARD, 0, 0);
      // Beside the board (the example project), behind it, in front of it, turned and close by.
      const spots: Array<[number, number, number]> = [
        [-70, -10, 0],
        [-112, -10, 90],
        [0, -75, 0],
        [0, 75, 180],
        [75, 20, 270],
        [-70, 55, 45],
      ];
      let checked = 0;
      for (const [index, [x, z, rotation]] of spots.entries()) {
        const battery = lab.place(BATTERY, x, z, rotation);
        // A hole takes one wire: every battery gets two holes of its own, on both sides of the board.
        const wires = [
          lab.engine.connectPins({ componentId: battery, pinId: 'pos' }, { componentId: board, pinId: `a${3 + index * 4}` }),
          lab.engine.connectPins({ componentId: battery, pinId: 'neg' }, { componentId: board, pinId: `j${5 + index * 4}` }),
        ];
        for (const wire of wires) {
          expect(wire, `a wire from the battery at ${x}, ${z}`).not.toBeNull();
          expect(samplesInside(lab, wire as string, battery), `wire of the battery at ${x}, ${z}, turned ${rotation}°`).toBe(0);
          checked += 1;
        }
        // The wires end on the studs, on top of the cell.
        const stud = lab.engine.debug.scene.wires.getEndPosition(wires[0] as string, 'start');
        expect(stud?.y).toBeCloseTo(48.5, 3);
      }
      expect(checked).toBe(12);
      // Drawing changes nothing electrical: every battery pole is on the net of its hole.
      const project = lab.host.project;
      expect(project.wires).toHaveLength(12);
      for (const wire of project.wires) {
        const net = project.nets.find((entry) => entry.id === wire.netId);
        expect(net?.pins.some((pin) => pin.componentId === wire.start.pin?.componentId && pin.pinId === wire.start.pin?.pinId)).toBe(true);
      }
    } finally {
      lab.dispose();
    }
  });

  it('keeps wires out of a power supply, a cell on its side and a multimeter', async () => {
    const lab = await bench();
    try {
      const board = lab.place(BREADBOARD, 0, 0);
      const supply = lab.place(SUPPLY, -230, -160);
      const cell = lab.place(CELL, -70, 70);
      const meter = lab.place(MULTIMETER, 140, -20);
      const meterPins = lab.engine.registry.require(MULTIMETER).pins.map((pin) => pin.id);
      const connections: Array<[string, string, string]> = [
        [supply, 'pos', 'a1'],
        [supply, 'neg', 'a2'],
        [cell, 'pos', 'a8'],
        [cell, 'neg', 'a9'],
        [meter, meterPins[0] as string, 'j25'],
        [meter, meterPins[1] as string, 'j26'],
      ];
      for (const [componentId, pinId, hole] of connections) {
        const wire = lab.engine.connectPins({ componentId, pinId }, { componentId: board, pinId: hole });
        expect(wire, `${pinId} -> ${hole}`).not.toBeNull();
        expect(samplesInside(lab, wire as string, componentId), `${pinId} -> ${hole}`).toBe(0);
        // And it does not sink into the bench on its way.
        const polyline = lab.engine.debug.scene.wires.getPolyline(wire as string);
        for (let index = 0; index < (polyline?.count ?? 0); index += 1) {
          expect(polyline?.points[index * 3 + 1] as number).toBeGreaterThan(0.5);
        }
      }
    } finally {
      lab.dispose();
    }
  });
});
