/**
 * Wires keep out of each other, checked with the real engine (without a display) and the real
 * models: the leads of a multimeter, the wires of a battery and jumpers on a breadboard that run
 * along each other or cross.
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
const MULTIMETER = 'ntc.lab.dt830b';
/** The bench multimeter of the library (sockets A, COM, VΩ on its face). */
const BENCH_METER = 'instrument-multimeter';
const PARTS = [BREADBOARD, BATTERY, SUPPLY, MULTIMETER, BENCH_METER];
/** Radius of a jumper wire and of a banana plug, in millimetres. */
const WIRE = 0.7;
const PLUG = 4.2;
/** Stretch next to a connector in which a wire cannot move (it is held by the plug). */
const HELD = 6;

interface Bench {
  engine: Engine3D;
  host: LocalProjectHost;
  place(definitionId: string, x: number, z: number, rotation?: number): string;
  connect(a: [string, string], b: [string, string]): string;
  remove(components: string[], wires: string[]): void;
  dispose(): void;
}

interface Line {
  points: Float32Array;
  count: number;
}

function segmentDistance(a: Float32Array, i: number, b: Float32Array, j: number): number {
  const p1 = [a[3 * i]!, a[3 * i + 1]!, a[3 * i + 2]!];
  const d1 = [a[3 * i + 3]! - p1[0]!, a[3 * i + 4]! - p1[1]!, a[3 * i + 5]! - p1[2]!];
  const p2 = [b[3 * j]!, b[3 * j + 1]!, b[3 * j + 2]!];
  const d2 = [b[3 * j + 3]! - p2[0]!, b[3 * j + 4]! - p2[1]!, b[3 * j + 5]! - p2[2]!];
  // Independent of the engine: a dense comparison of points on the two segments.
  let best = Infinity;
  for (let s = 0; s <= 8; s += 1) {
    for (let t = 0; t <= 8; t += 1) {
      const dx = p1[0]! + (d1[0]! * s) / 8 - p2[0]! - (d2[0]! * t) / 8;
      const dy = p1[1]! + (d1[1]! * s) / 8 - p2[1]! - (d2[1]! * t) / 8;
      const dz = p1[2]! + (d1[2]! * s) / 8 - p2[2]! - (d2[2]! * t) / 8;
      best = Math.min(best, dx * dx + dy * dy + dz * dz);
    }
  }
  return Math.sqrt(best);
}

/** Smallest distance between the free part of wire `a` and the whole of line `b`. */
function clearance(a: Line, b: Line, heldB = 0): number {
  const along = (line: Line): number[] => {
    const lengths = [0];
    for (let i = 1; i < line.count; i += 1) {
      lengths.push(
        lengths[i - 1]! +
          Math.hypot(
            line.points[3 * i]! - line.points[3 * i - 3]!,
            line.points[3 * i + 1]! - line.points[3 * i - 2]!,
            line.points[3 * i + 2]! - line.points[3 * i - 1]!,
          ),
      );
    }
    return lengths;
  };
  const la = along(a);
  const lb = along(b);
  let best = Infinity;
  for (let i = 0; i < a.count - 1; i += 1) {
    if (la[i]! < HELD || la[a.count - 1]! - la[i + 1]! < HELD) continue;
    for (let j = 0; j < b.count - 1; j += 1) {
      if (lb[j]! < heldB || lb[b.count - 1]! - lb[j + 1]! < heldB) continue;
      best = Math.min(best, segmentDistance(a.points, i, b.points, j));
    }
  }
  return best;
}

describe('wires keep out of each other', () => {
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
      connect(a, b) {
        const id = engine.connectPins({ componentId: a[0], pinId: a[1] }, { componentId: b[0], pinId: b[1] });
        if (id === null) throw new Error(`${a[1]} -> ${b[1]} could not be connected`);
        return id;
      },
      remove(components, wires) {
        engine.setSelection({ components, wires });
        if (!engine.deleteSelection()) throw new Error('nothing was deleted');
      },
      dispose() {
        disconnect();
        engine.dispose();
      },
    };
  }

  function lineOf(lab: Bench, wireId: string): Line {
    const polyline = lab.engine.debug.scene.wires.getPolyline(wireId);
    if (!polyline) throw new Error('wire not found');
    return { points: polyline.points.slice(0, polyline.count * 3), count: polyline.count };
  }

  /** Smallest gap between the insulations of any two of the wires (negative: they overlap). */
  function smallestGap(lab: Bench, wires: readonly string[]): number {
    lab.engine.debug.scene.wires.flush();
    const lines = wires.map((id) => lineOf(lab, id));
    let gap = Infinity;
    for (let i = 0; i < lines.length; i += 1) {
      for (let j = 0; j < lines.length; j += 1) {
        if (i !== j) gap = Math.min(gap, clearance(lines[i]!, lines[j]!, HELD) - 2 * WIRE);
      }
    }
    return gap;
  }

  /** Smallest gap between a wire and the banana plugs of the other wires on the meter. */
  function smallestPlugGap(lab: Bench, wires: readonly string[], plugged: readonly string[]): number {
    const manager = lab.engine.debug.scene.wires;
    manager.flush();
    let gap = Infinity;
    for (const owner of plugged) {
      const foot = manager.getEndPosition(owner, 'start');
      const tip = manager.getEndTip(owner, 'start');
      if (!foot || !tip) throw new Error('plug not found');
      const plug: Line = { points: new Float32Array([foot.x, foot.y, foot.z, tip.x, tip.y, tip.z]), count: 2 };
      for (const id of wires) {
        if (id !== owner) gap = Math.min(gap, clearance(lineOf(lab, id), plug) - WIRE - PLUG);
      }
    }
    return gap;
  }

  function netsOf(lab: Bench): string {
    return JSON.stringify(
      lab.host.project.nets.map((net) => net.pins.map((pin) => `${pin.componentId}.${pin.pinId}`).sort()).sort(),
    );
  }

  it('keeps the leads of a multimeter apart, and out of each other\'s plugs', async () => {
    const lab = await bench();
    try {
      let worstBefore = Infinity;
      let overlapping = 0;
      let cases = 0;
      for (const model of [MULTIMETER, BENCH_METER]) {
        const meter = lab.place(model, 140, -20);
        const pins = lab.engine.registry.require(model).pins.map((pin) => pin.id);
        expect(pins.length).toBeGreaterThanOrEqual(3);
        const manager = lab.engine.debug.scene.wires;
        // Two leads from the meter to holes next to each other: they take nearly the same way.
        // Tried with the board on every side of the meter, lengthwise and across.
        for (const [x, z, rotation] of [
          [-60, -20, 0],
          [-60, 60, 0],
          [163, 200, 0],
          [163, 200, 90],
          [163, -200, 90],
          [163, -200, 0],
          [400, 0, 0],
          [400, 0, 90],
          [0, 150, 0],
          [300, 150, 90],
        ] as const) {
          const board = lab.place(BREADBOARD, x, z, rotation);
          for (const [first, second, holeA, holeB] of [
            [1, 2, 'a10', 'a11'],
            [2, 1, 'a10', 'a11'],
            [0, 2, 'a10', 'a11'],
            [2, 0, 'a10', 'a11'],
            [1, 2, 'a10', 'b10'],
            [0, 1, 'j5', 'j6'],
          ] as const) {
            const wires = [lab.connect([meter, pins[first]!], [board, holeA]), lab.connect([meter, pins[second]!], [board, holeB])];
            const where = `${model}, board at ${x}, ${z}, turned ${rotation}: ${pins[first]} -> ${holeA}, ${pins[second]} -> ${holeB}`;
            const nets = netsOf(lab);
            manager.setSeparation(false);
            const before = Math.min(smallestGap(lab, wires), smallestPlugGap(lab, wires, wires));
            worstBefore = Math.min(worstBefore, before);
            overlapping += before < -0.02 ? 1 : 0;
            cases += 1;
            manager.setSeparation(true);
            expect(smallestGap(lab, wires), where).toBeGreaterThanOrEqual(-0.02);
            expect(smallestPlugGap(lab, wires, wires), where).toBeGreaterThanOrEqual(-0.02);
            // Still above the bench, and electrically nothing changed.
            for (const id of wires) {
              const line = lineOf(lab, id);
              for (let i = 0; i < line.count; i += 1) expect(line.points[3 * i + 1]!).toBeGreaterThan(0.5);
            }
            expect(netsOf(lab)).toBe(nets);
            lab.remove([], wires);
          }
          lab.remove([board], []);
        }
        lab.remove([meter], []);
      }
      // Without the avoidance a good part of these leads ran through each other, some of them
      // over their whole width: the checks above are real ones.
      console.log(`meter leads: ${overlapping} of ${cases} pairs overlapped without the avoidance (worst ${worstBefore.toFixed(2)} mm)`);
      expect(cases).toBe(120);
      expect(overlapping).toBeGreaterThanOrEqual(30);
      expect(worstBefore).toBeLessThan(-1.3);
    } finally {
      lab.dispose();
    }
  });

  it('separates wires that would run through each other, and only those', async () => {
    const lab = await bench();
    try {
      const board = lab.place(BREADBOARD, 0, 0);
      const meter = lab.place(MULTIMETER, 140, -20);
      const battery = lab.place(BATTERY, -70, -10);
      const pins = lab.engine.registry.require(MULTIMETER).pins.map((pin) => pin.id);
      const wires = [
        lab.connect([meter, pins[0]!], [battery, 'pos']),
        lab.connect([meter, pins[1]!], [battery, 'neg']),
        lab.connect([meter, pins[2]!], [board, 'j25']),
        // Two jumpers that cross in the middle of the board, one straight across under them...
        lab.connect([board, 'a3'], [board, 'j20']),
        lab.connect([board, 'a20'], [board, 'j3']),
        lab.connect([board, 'a10'], [board, 'j10']),
        lab.connect([board, 'e2'], [board, 'e28']),
        // ...and neighbours in adjacent holes, which run side by side without touching.
        lab.connect([board, 'b12'], [board, 'i12']),
        lab.connect([board, 'b13'], [board, 'i13']),
      ];
      const manager = lab.engine.debug.scene.wires;
      const nets = netsOf(lab);

      // Without the avoidance the wires do run through each other: the check below is a real one.
      manager.setSeparation(false);
      expect(smallestGap(lab, wires)).toBeLessThan(-1);
      const plain = wires.map((id) => Array.from(lineOf(lab, id).points));

      manager.setSeparation(true);
      expect(smallestGap(lab, wires)).toBeGreaterThanOrEqual(-0.02);
      expect(smallestPlugGap(lab, wires, wires.slice(0, 3))).toBeGreaterThanOrEqual(-0.02);
      for (const id of wires) {
        const line = lineOf(lab, id);
        for (let i = 0; i < line.count; i += 1) expect(line.points[3 * i + 1]!).toBeGreaterThan(0.5);
      }
      // The first wire of a group keeps its path; so do the neighbours that touch nothing.
      for (const index of [3, 7, 8]) {
        expect(Array.from(lineOf(lab, wires[index]!).points), `wire ${index}`).toEqual(plain[index]);
      }
      // Nothing electrical changed.
      expect(netsOf(lab)).toBe(nets);

      // Removing the wire the others gave way to lets them take their own path again; a wire
      // that has nothing to do with it is not rebuilt.
      const crossing = Array.from(lineOf(lab, wires[4]!).points);
      expect(crossing).not.toEqual(plain[4]);
      const untouched = manager.getUpdateCount(wires[8]!);
      lab.remove([], [wires[3]!]);
      const rest = wires.filter((_, index) => index !== 3);
      expect(smallestGap(lab, rest)).toBeGreaterThanOrEqual(-0.02);
      expect(manager.getUpdateCount(wires[8]!)).toBe(untouched);
      expect(Array.from(lineOf(lab, wires[4]!).points)).not.toEqual(crossing);
    } finally {
      lab.dispose();
    }
  });

  it('moves a later wire aside while an earlier one is being dragged across it', async () => {
    const lab = await bench();
    try {
      const board = lab.place(BREADBOARD, 0, 0);
      const first = lab.connect([board, 'a5'], [board, 'j5']);
      const second = lab.connect([board, 'c15'], [board, 'c25']);
      const manager = lab.engine.debug.scene.wires;
      manager.flush();
      const alone = Array.from(lineOf(lab, second).points);
      // The first wire is pulled over the second one with a routing point.
      const middle = manager.getSpanMidpoint(second, 0);
      if (!middle) throw new Error('no midpoint');
      manager.setRouteOverride(first, { points: [{ x: middle.x, y: middle.y, z: middle.z }], curvature: 0.45 });
      expect(smallestGap(lab, [first, second])).toBeGreaterThanOrEqual(-0.02);
      expect(Array.from(lineOf(lab, second).points)).not.toEqual(alone);
      // Let go: the second wire is back where it was.
      manager.setRouteOverride(first, null);
      manager.flush();
      expect(Array.from(lineOf(lab, second).points)).toEqual(alone);
    } finally {
      lab.dispose();
    }
  });
});
