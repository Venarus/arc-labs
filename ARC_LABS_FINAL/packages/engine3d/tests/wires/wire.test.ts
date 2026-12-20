import { Group, InstancedMesh, Matrix4, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { InstancePoseStore } from '../../src/components/InstancePoseStore';
import { QUALITY_PRESETS } from '../../src/rendering/quality';
import type { ComponentDefinition, Wire } from '../../src/shared/contract';
import { chooseClipExit, edgeGuidePoint, pathEntersBody, travelThroughBody } from '../../src/wires/wireExit';
import { WirePathSampler } from '../../src/wires/wirePath';
import type { WirePathInput } from '../../src/wires/wirePath';
import { WireSceneManager } from '../../src/wires/WireSceneManager';
import { BANANA_PLUG_LENGTH, WIRE_COLOR_PALETTE, WIRE_HOUSING_LENGTH, wireTerminalFor } from '../../src/wires/wireStyle';
import { WireTubeGeometry } from '../../src/wires/WireTubeGeometry';
import { column830, createTestRegistry, DEF, rowZ } from '../helpers/workspace';

const registry = createTestRegistry();
const UP = new Vector3(0, 1, 0);

/**
 * Parts whose contacts are terminals on the outside of the body, the way the component library
 * describes them: a 9 V block battery with its two studs on top (pin direction: out of the
 * cell), a lab power supply with a binding post on its front panel, a cylindrical cell that
 * stands on its negative end, and an SMD package whose pads point at the board below.
 */
const BATTERY: ComponentDefinition = {
  id: 'test.battery-9v',
  version: '1.0.0',
  name: '9 V Pil (test)',
  category: 'power',
  dimensions: { x: 26.5, y: 48.5, z: 17.5 },
  bounds: { min: { x: -13.25, y: 0, z: -8.75 }, max: { x: 13.25, y: 48.5, z: 8.75 } },
  pins: [
    { id: 'pos', name: 'Artı', contact: 'pad', position: { x: -6.35, y: 48.5, z: 0 }, direction: { x: 0, y: 1, z: 0 } },
    { id: 'neg', name: 'Eksi', contact: 'pad', position: { x: 6.35, y: 48.5, z: 0 }, direction: { x: 0, y: 1, z: 0 } },
  ],
  placement: { mounting: 'free' },
};
const SUPPLY: ComponentDefinition = {
  id: 'test.power-supply',
  version: '1.0.0',
  name: 'Güç Kaynağı (test)',
  category: 'power',
  dimensions: { x: 110, y: 156, z: 280 },
  bounds: { min: { x: -55, y: 0, z: -130 }, max: { x: 55, y: 156, z: 150 } },
  pins: [{ id: 'pos', name: 'Artı', contact: 'screw-terminal', position: { x: 19, y: 32, z: 150 }, direction: { x: 0, y: 0, z: 1 } }],
  placement: { mounting: 'free' },
};
const CELL: ComponentDefinition = {
  id: 'test.cell-18650',
  version: '1.0.0',
  name: '18650 (test)',
  category: 'power',
  dimensions: { x: 18.3, y: 65, z: 18.3 },
  bounds: { min: { x: -9.15, y: 0, z: -9.15 }, max: { x: 9.15, y: 65, z: 9.15 } },
  pins: [
    { id: 'pos', name: 'Artı', contact: 'pad', position: { x: 0, y: 65, z: 0 }, direction: { x: 0, y: 1, z: 0 } },
    { id: 'neg', name: 'Eksi', contact: 'pad', position: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: -1, z: 0 } },
  ],
  placement: { mounting: 'free' },
};
const SOIC: ComponentDefinition = {
  id: 'test.soic-8',
  version: '1.0.0',
  name: 'SOIC-8 (test)',
  category: 'ic',
  dimensions: { x: 6, y: 1.7, z: 4.9 },
  bounds: { min: { x: -3, y: 0, z: -2.45 }, max: { x: 3, y: 1.7, z: 2.45 } },
  pins: [{ id: 'p1', name: '1', contact: 'pad', position: { x: -2.7, y: 0, z: -1.9 }, direction: { x: 0, y: -1, z: 0 } }],
  placement: { mounting: 'surface' },
};
const terminals = createTestRegistry();
for (const definition of [BATTERY, SUPPLY, CELL, SOIC]) {
  terminals.register(definition);
}

function pathInput(overrides: Partial<WirePathInput> = {}): WirePathInput {
  return {
    start: { position: new Vector3(0, 8.5, 0), exit: UP.clone(), stub: 8 },
    end: { position: new Vector3(60, 8.5, 20), exit: UP.clone(), stub: 8 },
    waypoints: [],
    curvature: 0.45,
    ...overrides,
  };
}

function point(points: Float32Array, index: number): Vector3 {
  return new Vector3().fromArray(points, index * 3);
}

describe('wire path', () => {
  const options = { segmentLength: 3, maxSegments: 64 };

  it('starts and ends exactly at the connector tips and leaves them straight', () => {
    const sampler = new WirePathSampler();
    const result = sampler.sample(pathInput(), options);
    const first = point(result.points, 0);
    const last = point(result.points, result.count - 1);
    expect(first.distanceTo(new Vector3(0, 16.5, 0))).toBeLessThan(1e-5);
    expect(last.distanceTo(new Vector3(60, 16.5, 20))).toBeLessThan(1e-5);
    // The first segment continues in the exit direction of the connector.
    const initial = point(result.points, 1).sub(first).normalize();
    expect(initial.dot(UP)).toBeGreaterThan(0.9);
    const final = last.clone().sub(point(result.points, result.count - 2)).normalize();
    expect(final.dot(UP)).toBeLessThan(-0.9);
    expect(result.spanStarts).toEqual([0, result.count - 1]);
    expect(result.length).toBeGreaterThan(63);
  });

  it('passes exactly through every routing point', () => {
    const sampler = new WirePathSampler();
    const waypoints = [new Vector3(15, 30, -10), new Vector3(40, 22, 25)];
    const result = sampler.sample(pathInput({ waypoints }), options);
    expect(result.spanStarts).toHaveLength(4);
    waypoints.forEach((waypoint, index) => {
      const sampleIndex = result.spanStarts[index + 1] as number;
      expect(point(result.points, sampleIndex).distanceTo(waypoint)).toBeLessThan(1e-4);
    });
    // The curve is continuous: no jump between neighbouring samples.
    for (let index = 1; index < result.count; index += 1) {
      expect(point(result.points, index).distanceTo(point(result.points, index - 1))).toBeLessThan(8);
    }
  });

  it('arcs higher and gets longer with more curvature', () => {
    const sampler = new WirePathSampler();
    const measure = (curvature: number): { apex: number; length: number } => {
      const result = sampler.sample(pathInput({ curvature }), options);
      let apex = -Infinity;
      for (let index = 0; index < result.count; index += 1) {
        apex = Math.max(apex, result.points[index * 3 + 1] as number);
      }
      return { apex, length: result.length };
    };
    const taut = measure(0);
    const normal = measure(0.5);
    const slack = measure(1);
    expect(taut.apex).toBeLessThan(normal.apex);
    expect(normal.apex).toBeLessThan(slack.apex);
    expect(taut.length).toBeLessThan(slack.length);
    // Invalid curvature values are clamped instead of producing NaN.
    const clamped = sampler.sample(pathInput({ curvature: Number.NaN }), options);
    expect(Number.isFinite(clamped.length)).toBe(true);
  });

  it('respects the segment budget of the quality preset', () => {
    const sampler = new WirePathSampler();
    const long = pathInput({ end: { position: new Vector3(900, 8.5, 300), exit: UP.clone(), stub: 8 } });
    expect(sampler.sample(long, { segmentLength: 2.5, maxSegments: 96 }).count).toBeLessThanOrEqual(97);
    expect(sampler.sample(long, { segmentLength: 6, maxSegments: 32 }).count).toBeLessThanOrEqual(33);
    expect(sampler.sample(pathInput(), { segmentLength: 6, maxSegments: 32 }).count).toBeGreaterThanOrEqual(5);
  });

  it('derives a horizontal direction for loose ends', () => {
    const sampler = new WirePathSampler();
    const result = sampler.sample(
      pathInput({ end: { position: new Vector3(50, 1.3, 0), exit: null, stub: 8 } }),
      options,
    );
    expect(result.endExit.y).toBe(0);
    expect(result.endExit.x).toBeCloseTo(-1, 6);
    expect(point(result.points, result.count - 1).distanceTo(new Vector3(42, 1.3, 0))).toBeLessThan(1e-5);
  });
});

describe('wire tube geometry', () => {
  it('builds a closed tube with unit normals and valid indices', () => {
    const sampler = new WirePathSampler();
    const result = sampler.sample(pathInput(), { segmentLength: 3, maxSegments: 64 });
    const tube = new WireTubeGeometry(6);
    tube.update(result.points, result.count, 0.7);
    const geometry = tube.geometry;
    const positions = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const index = geometry.getIndex();
    const drawCount = geometry.drawRange.count;
    expect(drawCount).toBe((result.count - 1) * 6 * 6 + 2 * 6 * 3);
    expect(tube.triangleCount).toBe(drawCount / 3);

    const usedVertices = result.count * 6 + 2 * 7;
    for (let i = 0; i < drawCount; i += 1) {
      expect(index?.getX(i)).toBeLessThan(usedVertices);
    }
    for (let vertex = 0; vertex < result.count * 6; vertex += 1) {
      const normal = new Vector3().fromBufferAttribute(normals, vertex);
      expect(normal.length()).toBeCloseTo(1, 5);
      // Every ring vertex lies at the tube radius from its centre point.
      const centre = point(result.points, Math.floor(vertex / 6));
      expect(new Vector3().fromBufferAttribute(positions, vertex).distanceTo(centre)).toBeCloseTo(0.7, 4);
    }
    const sphere = geometry.boundingSphere;
    for (let i = 0; i < result.count; i += 1) {
      expect(sphere?.containsPoint(point(result.points, i))).toBe(true);
    }
    tube.dispose();
  });

  it('updates its buffers in place and only reallocates when it has to grow', () => {
    const sampler = new WirePathSampler();
    const tube = new WireTubeGeometry(6);
    const short = sampler.sample(pathInput(), { segmentLength: 3, maxSegments: 64 });
    tube.update(short.points, short.count, 0.7);
    expect(tube.reallocationCount).toBe(1);
    const positionArray = tube.geometry.getAttribute('position').array;

    // The component moved a little: same number of samples, same buffers.
    const moved = sampler.sample(pathInput({ end: { position: new Vector3(62, 8.5, 21), exit: UP.clone(), stub: 8 } }), {
      segmentLength: 3,
      maxSegments: 64,
    });
    tube.update(moved.points, moved.count, 0.7);
    expect(tube.reallocationCount).toBe(1);
    expect(tube.geometry.getAttribute('position').array).toBe(positionArray);
    expect(tube.updateCount).toBe(2);

    // A much longer wire needs larger buffers.
    const long = sampler.sample(pathInput({ end: { position: new Vector3(260, 8.5, 20), exit: UP.clone(), stub: 8 } }), {
      segmentLength: 3,
      maxSegments: 96,
    });
    tube.update(long.points, long.count, 0.7);
    expect(tube.reallocationCount).toBe(2);
    // Shrinking again reuses the larger buffers.
    tube.update(short.points, short.count, 0.7);
    expect(tube.reallocationCount).toBe(2);
    tube.dispose();
  });
});

describe('wire scene manager', () => {
  function setup(): { poses: InstancePoseStore; wires: WireSceneManager; root: Group } {
    const poses = new InstancePoseStore();
    poses.set('bb', registry.require(DEF.breadboard830), { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } });
    poses.set('u1', registry.require(DEF.arduino), { position: { x: 0, y: 0, z: -80 }, rotation: { x: 0, y: 0, z: 0 } });
    const root = new Group();
    return { poses, wires: new WireSceneManager(root, poses, QUALITY_PRESETS.medium), root };
  }

  const wire = (id: string, start: [string, string] | null, end: [string, string] | null, extra: Partial<Wire> = {}): Wire => ({
    id,
    start: start ? { pin: { componentId: start[0], pinId: start[1] } } : { pin: null, position: { x: 30, y: 1.3, z: 60 } },
    end: end ? { pin: { componentId: end[0], pinId: end[1] } } : { pin: null, position: { x: 60, y: 1.3, z: 60 } },
    netId: null,
    color: '#2b6fd6',
    route: { points: [], curvature: 0.45 },
    ...extra,
  });

  it('positions wire ends on the connection points of their pins', () => {
    const { wires } = setup();
    wires.sync([wire('w1', ['bb', 'C14'], ['u1', 'D13'])]);
    wires.flush();
    const start = wires.getEndPosition('w1', 'start');
    expect(start?.x).toBeCloseTo(column830(14), 6);
    expect(start?.y).toBeCloseTo(8.5, 6);
    expect(start?.z).toBeCloseTo(rowZ('C'), 6);
    // The flexible part begins at the top of the connector housing, straight above the hole.
    const tip = wires.getEndTip('w1', 'start');
    expect(tip?.x).toBeCloseTo(column830(14), 4);
    expect(tip?.y).toBeCloseTo(8.5 + WIRE_HOUSING_LENGTH - 1, 4);
    const end = wires.getEndPosition('w1', 'end');
    expect(end?.y).toBeCloseTo(11.9, 6);
  });

  it('follows components that move or rotate and leaves other wires alone', () => {
    const { poses, wires } = setup();
    wires.sync([wire('w1', ['bb', 'C14'], ['u1', 'D13']), wire('w2', ['bb', 'J50'], ['bb', 'J60'])]);
    wires.flush();
    const before = wires.getEndPosition('w1', 'end')?.clone();
    const untouched = wires.getUpdateCount('w2');

    poses.set('u1', registry.require(DEF.arduino), { position: { x: 40, y: 0, z: -90 }, rotation: { x: 0, y: 90, z: 0 } });
    expect(wires.flush()).toBe(true);
    expect(wires.lastRebuildCount).toBe(1);
    const after = wires.getEndPosition('w1', 'end');
    expect(after?.distanceTo(before ?? new Vector3())).toBeGreaterThan(20);
    const expected = poses.wireAnchorWorldPosition({ componentId: 'u1', pinId: 'D13' });
    expect(after?.distanceTo(expected ?? new Vector3())).toBeLessThan(1e-6);
    expect(wires.getUpdateCount('w2')).toBe(untouched);
    // Nothing changed: nothing is rebuilt.
    expect(wires.flush()).toBe(false);
  });

  it('does not rebuild geometry for colour or net changes', () => {
    const { wires } = setup();
    const original = wire('w1', ['bb', 'C14'], ['u1', 'D13']);
    wires.sync([original]);
    wires.flush();
    const updates = wires.getUpdateCount('w1');
    expect(wires.sync([{ ...original, color: '#d0312d', netId: 'net_1' }]).updated).toBe(0);
    wires.flush();
    expect(wires.getUpdateCount('w1')).toBe(updates);
    expect(wires.sync([{ ...original, route: { points: [{ x: 0, y: 30, z: -30 }], curvature: 0.45 } }]).updated).toBe(1);
    wires.flush();
    expect(wires.getUpdateCount('w1')).toBe(updates + 1);
  });

  it('shares materials per colour and draws connector housings instanced', () => {
    const { wires, root } = setup();
    const list: Wire[] = [];
    for (let index = 0; index < 20; index += 1) {
      list.push(wire(`w${index}`, ['bb', `A${index + 1}`], ['bb', `J${index + 1}`], { color: WIRE_COLOR_PALETTE[index % 2]?.color ?? '#000000' }));
    }
    wires.sync(list);
    wires.flush();
    const stats = wires.getStats();
    expect(stats.wires).toBe(20);
    expect(stats.materials).toBe(2);
    // 20 wire meshes + one instanced mesh for housings + one for loose-end contact pins.
    expect(root.children).toHaveLength(22);
    wires.sync(list.slice(0, 5));
    expect(root.children).toHaveLength(7);
  });

  it('picks wires by distance to their centre line', () => {
    const { wires } = setup();
    wires.sync([wire('w1', ['bb', 'A5'], ['bb', 'J5']), wire('w2', ['bb', 'A40'], ['bb', 'J40'])]);
    wires.flush();
    const middle = wires.getSpanMidpoint('w1', 0) ?? new Vector3();
    const down = new Vector3(0, -1, 0);
    const hit = wires.pick(new Ray(middle.clone().add(new Vector3(0.4, 100, 0)), down), () => 1);
    expect(hit?.wireId).toBe('w1');
    expect(hit?.spanIndex).toBe(0);
    expect(hit?.distance).toBeLessThan(0.5);
    expect(wires.pick(new Ray(middle.clone().add(new Vector3(6, 100, 0)), down), () => 1)).toBeNull();
    expect(wires.pick(new Ray(new Vector3(column830(40), 100, 0), down), () => 1)?.wireId).toBe('w2');
  });

  it('renders loose ends and a draft wire without touching project data', () => {
    const { wires, root } = setup();
    wires.sync([wire('w1', ['bb', 'A5'], null)]);
    wires.flush();
    expect(wires.getEndPosition('w1', 'end')?.toArray()).toEqual([60, 1.3, 60]);

    wires.setDraft({
      start: { pin: { componentId: 'bb', pinId: 'A20' } },
      end: { pin: null, position: { x: 0, y: 18, z: 40 } },
      route: { points: [], curvature: 0.45 },
      color: '#2e9e4f',
    });
    expect(wires.hasDraft).toBe(true);
    wires.flush();
    expect(wires.wireCount).toBe(1);
    // Wire, its housings and tips, plus the draft with its own housings and tips.
    expect(root.children).toHaveLength(6);
    // The draft is a preview: neither it nor its connector housings cast shadows, and moving
    // it does not count as a change of shadow-casting geometry.
    const casters = root.children.filter((child) => child.castShadow);
    expect(casters).toHaveLength(3);
    expect(wires.lastFlushMovedShadowCasters).toBe(false);
    wires.setDraft({
      start: { pin: { componentId: 'bb', pinId: 'A20' } },
      end: { pin: null, position: { x: 12, y: 18, z: 52 } },
      route: { points: [{ x: 5, y: 18, z: 45 }], curvature: 0.45 },
      color: '#2e9e4f',
    });
    expect(wires.flush()).toBe(true);
    expect(wires.lastFlushMovedShadowCasters).toBe(false);
    wires.setDraft(null);
    expect(wires.hasDraft).toBe(false);
    wires.flush();
    expect(wires.lastFlushMovedShadowCasters).toBe(false);
    expect(root.children).toHaveLength(5);
    // A change of a real wire does count.
    wires.setRouteOverride('w1', { points: [{ x: 30, y: 20, z: 30 }], curvature: 0.5 });
    wires.flush();
    expect(wires.lastFlushMovedShadowCasters).toBe(true);

    wires.dispose();
    expect(root.children).toHaveLength(0);
  });
});

describe('wire exit: a clipped wire leaves the way that is free', () => {
  const at = (x: number, y: number, z: number): { matrix: Matrix4; inverse: Matrix4 } => {
    const matrix = new Matrix4().makeTranslation(x, y, z);
    return { matrix, inverse: matrix.clone().invert() };
  };

  it('leaves a stud on top of a battery upwards, not down through the cell', () => {
    const definition = terminals.require(BATTERY.id);
    const { matrix, inverse } = at(100, 0, 40);
    const exit = new Vector3();
    const travel = chooseClipExit(definition, matrix, inverse, new Vector3(93.65, 48.5, 40), UP, exit);
    expect(exit.y).toBeCloseTo(1, 6);
    expect(travel).toBe(0);
    // The old rule (against the pin direction) led through the whole cell.
    expect(travelThroughBody(definition, inverse, new Vector3(93.65, 48.5, 40), new Vector3(0, -1, 0))).toBeGreaterThan(48);
  });

  it('leaves a binding post on a front panel straight out of the panel', () => {
    const definition = terminals.require(SUPPLY.id);
    const { matrix, inverse } = at(0, 0, 0);
    const exit = new Vector3();
    chooseClipExit(definition, matrix, inverse, new Vector3(19, 32, 150), new Vector3(0, 0, 1), exit);
    expect(exit.z).toBeCloseTo(1, 6);
  });

  it('leaves a pad that points at the board sideways and upwards, away from the package', () => {
    const definition = terminals.require(SOIC.id);
    const { matrix, inverse } = at(0, 0, 0);
    const exit = new Vector3();
    const travel = chooseClipExit(definition, matrix, inverse, new Vector3(-2.7, 0, -1.9), new Vector3(0, -1, 0), exit);
    // Never at the bench, and out of the body within a fraction of a millimetre.
    expect(exit.y).toBeGreaterThan(0.3);
    expect(exit.x).toBeLessThan(-0.3);
    expect(travel).toBeLessThan(0.6);
  });

  it('never points at the bench, even where every way leads through the body', () => {
    const definition = terminals.require(CELL.id);
    const { matrix, inverse } = at(0, 0, 0);
    const exit = new Vector3();
    chooseClipExit(definition, matrix, inverse, new Vector3(0, 0, 0), new Vector3(0, -1, 0), exit);
    expect(exit.y).toBeGreaterThan(0);
    expect(exit.length()).toBeCloseTo(1, 6);
  });

  it('follows a component that is turned or tilted', () => {
    const definition = terminals.require(BATTERY.id);
    // The battery lies on its side: its studs point along +X of the bench.
    const matrix = new Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0, 13.25, 0);
    const inverse = matrix.clone().invert();
    const anchor = new Vector3(-6.35, 48.5, 0).applyMatrix4(matrix);
    const direction = new Vector3(0, 1, 0).transformDirection(matrix);
    const exit = new Vector3();
    chooseClipExit(definition, matrix, inverse, anchor, direction, exit);
    expect(exit.x).toBeCloseTo(1, 5);
  });

  it('leads a wire over the edge of the body it starts on', () => {
    const definition = terminals.require(BATTERY.id);
    const { matrix, inverse } = at(0, 0, 0);
    const tip = new Vector3(-6.35, 50.5, 0);
    const guide = new Vector3();
    // The route goes to a point beside the battery, low above the bench.
    expect(edgeGuidePoint(definition, matrix, inverse, tip, UP, new Vector3(60, 12, 3), 2.3, guide)).toBe(true);
    // Just outside the right-hand edge of the top face, and above it.
    expect(guide.x).toBeCloseTo(13.25 + 2.3, 5);
    expect(guide.y).toBeGreaterThanOrEqual(48.5 + 2.3 - 1e-6);
    expect(Math.abs(guide.z)).toBeLessThan(8.75);
    // A point over the same face needs no guide.
    expect(edgeGuidePoint(definition, matrix, inverse, tip, UP, new Vector3(6.35, 50.5, 0), 2.3, guide)).toBe(false);
  });

  it('tells when a sampled path runs through a body', () => {
    const definition = terminals.require(BATTERY.id);
    const { inverse } = at(0, 0, 0);
    const through = new Float32Array([-30, 20, 0, 0, 20, 0, 30, 20, 0]);
    const over = new Float32Array([-30, 60, 0, 0, 60, 0, 30, 60, 0]);
    expect(pathEntersBody(definition, inverse, through, 0, 3)).toBe(true);
    expect(pathEntersBody(definition, inverse, over, 0, 3)).toBe(false);
    // A point on the surface (the contact itself) is not inside.
    expect(pathEntersBody(definition, inverse, new Float32Array([0, 48.5, 0]), 0, 1)).toBe(false);
  });
});

describe('wire path with guide points', () => {
  it('passes through the guides without making them routing points', () => {
    const sampler = new WirePathSampler();
    const options = { segmentLength: 3, maxSegments: 64 };
    const startGuide = new Vector3(10, 30, 0);
    const endGuide = new Vector3(50, 28, 18);
    const waypoint = new Vector3(30, 40, 10);
    const result = sampler.sample(pathInput({ waypoints: [waypoint], startGuide, endGuide }), options);
    // Two spans of the route (start - routing point - end), whatever guides shape them.
    expect(result.spanStarts).toHaveLength(3);
    expect(point(result.points, result.spanStarts[1] as number).distanceTo(waypoint)).toBeLessThan(1e-4);
    const closest = (target: Vector3): number => {
      let best = Infinity;
      for (let index = 0; index < result.count; index += 1) {
        best = Math.min(best, point(result.points, index).distanceTo(target));
      }
      return best;
    };
    expect(closest(startGuide)).toBeLessThan(1e-4);
    expect(closest(endGuide)).toBeLessThan(1e-4);
    for (let index = 1; index < result.count; index += 1) {
      expect(point(result.points, index).distanceTo(point(result.points, index - 1))).toBeLessThan(8);
    }
    // Without guides the result is what it always was.
    const plain = sampler.sample(pathInput({ waypoints: [waypoint] }), options);
    expect(plain.spanStarts).toHaveLength(3);
  });
});

describe('wires on terminals of a component', () => {
  const SNAP = 'battery-snap-9v';

  function setup(connector: string | null = SNAP): { poses: InstancePoseStore; wires: WireSceneManager; root: Group } {
    const poses = new InstancePoseStore();
    poses.set('bb', terminals.require(DEF.breadboard830), { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } });
    poses.set('bt', terminals.require(BATTERY.id), { position: { x: -130, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } });
    poses.set('ps', terminals.require(SUPPLY.id), { position: { x: 0, y: 0, z: -300 }, rotation: { x: 0, y: 0, z: 0 } });
    const root = new Group();
    const lookup = (definitionId: string): string | null =>
      definitionId === BATTERY.id ? connector : definitionId === SUPPLY.id ? 'binding-post-4mm' : null;
    return { poses, wires: new WireSceneManager(root, poses, QUALITY_PRESETS.medium, lookup), root };
  }

  const wire = (id: string, start: [string, string], end: [string, string], extra: Partial<Wire> = {}): Wire => ({
    id,
    start: { pin: { componentId: start[0], pinId: start[1] } },
    end: { pin: { componentId: end[0], pinId: end[1] } },
    netId: null,
    color: '#d0312d',
    route: { points: [], curvature: 0.45 },
    ...extra,
  });

  /** Every sample of the wire, as points in world space. */
  function samples(wires: WireSceneManager, id: string): Vector3[] {
    const polyline = wires.getPolyline(id);
    const list: Vector3[] = [];
    for (let index = 0; index < (polyline?.count ?? 0); index += 1) {
      list.push(point(polyline?.points ?? new Float32Array(0), index));
    }
    return list;
  }

  const insideBattery = (sample: Vector3): boolean =>
    Math.abs(sample.x + 130) < 13.2 && Math.abs(sample.z) < 8.7 && sample.y > 0.05 && sample.y < 48.45;

  it('never runs through the battery it is attached to, wherever the other end is', () => {
    const { wires } = setup();
    // Holes beside the battery, behind it and far away; with and without a routing point.
    const list: Wire[] = [
      wire('w1', ['bt', 'pos'], ['bb', 'A1']),
      wire('w2', ['bt', 'neg'], ['bb', 'J1']),
      wire('w3', ['bt', 'pos'], ['bb', 'A60']),
      wire('w4', ['bb', 'E30'], ['bt', 'neg']),
      wire('w5', ['bt', 'pos'], ['bb', 'J20'], { route: { points: [{ x: -60, y: 30, z: -40 }], curvature: 0.2 } }),
      wire('w6', ['bt', 'neg'], ['bb', 'A5'], { route: { points: [], curvature: 1 } }),
    ];
    wires.sync(list);
    wires.flush();
    for (const entry of list) {
      const inside = samples(wires, entry.id).filter(insideBattery);
      expect(inside, `${entry.id} stays out of the battery`).toHaveLength(0);
    }
    // The connection point itself is still the stud.
    expect(wires.getEndPosition('w1', 'start')?.toArray()).toEqual([-136.35, 48.5, 0]);
    expect(wires.getEndPosition('w4', 'end')?.toArray()).toEqual([-123.65, 48.5, 0]);
  });

  it('keeps out of the battery when the battery is moved next to the board', () => {
    const { poses, wires } = setup();
    wires.sync([wire('w1', ['bt', 'pos'], ['bb', 'E1']), wire('w2', ['bt', 'neg'], ['bb', 'F1'])]);
    wires.flush();
    for (const z of [-60, 0, 45]) {
      poses.set('bt', terminals.require(BATTERY.id), { position: { x: -96, y: 0, z }, rotation: { x: 0, y: 90, z: 0 } });
      wires.flush();
      const inverse = poses.inverseOf('bt') as Matrix4;
      for (const id of ['w1', 'w2']) {
        const polyline = wires.getPolyline(id);
        expect(pathEntersBody(terminals.require(BATTERY.id), inverse, polyline?.points ?? new Float32Array(0), 0, polyline?.count ?? 0)).toBe(false);
      }
    }
  });

  it('draws the snap connector of a 9 V battery: two caps on a strap, the lead out of its end', () => {
    const { wires, root } = setup();
    wires.sync([wire('w1', ['bt', 'pos'], ['bb', 'A1'])]);
    wires.flush();
    const instanced = root.children.filter((child): child is InstancedMesh => (child as InstancedMesh).isInstancedMesh);
    // Housings, tips and - only now that a snap terminal is wired - the caps.
    expect(instanced).toHaveLength(3);
    const caps = instanced[2] as InstancedMesh;
    expect(caps.count).toBe(2);
    const matrix = new Matrix4();
    const centres = [0, 1].map((index) => {
      caps.getMatrixAt(index, matrix);
      return new Vector3().setFromMatrixPosition(matrix);
    });
    // One cap on each stud, whichever of the two the wire is on.
    const [left, right] = centres.map((centre) => centre.x).sort((a, b) => a - b) as [number, number];
    expect(left).toBeCloseTo(-136.35, 4);
    expect(right).toBeCloseTo(-123.65, 4);
    // The board is on the +X side: the lead leaves the end of the strap beyond the other stud,
    // above the cell, and goes on in that direction.
    const first = samples(wires, 'w1')[0] as Vector3;
    expect(first.x).toBeGreaterThan(-123.65 + 4);
    expect(first.y).toBeGreaterThan(48.5);
    const second = samples(wires, 'w1')[1] as Vector3;
    expect(second.x).toBeGreaterThan(first.x);

    // Housing of the plugged end, sleeve of the lead and the strap.
    expect((instanced[0] as InstancedMesh).count).toBe(3);
    wires.dispose();
    expect(root.children).toHaveLength(0);
  });

  it('draws a plain clip while the model has not said what the contact is', () => {
    const { wires, root } = setup(null);
    wires.sync([wire('w1', ['bt', 'pos'], ['bb', 'A1'])]);
    wires.flush();
    expect(root.children.filter((child) => (child as InstancedMesh).isInstancedMesh)).toHaveLength(2);
    // Still upwards and out of the cell.
    const first = samples(wires, 'w1')[0] as Vector3;
    expect(first.y).toBeGreaterThan(48.5);
    expect(samples(wires, 'w1').filter(insideBattery)).toHaveLength(0);
  });

  it('puts a banana plug in a binding post and starts the wire at the end of the plug', () => {
    const { wires, root } = setup();
    wires.sync([wire('w1', ['ps', 'pos'], ['bb', 'A30'])]);
    wires.flush();
    const instanced = root.children.filter((child): child is InstancedMesh => (child as InstancedMesh).isInstancedMesh);
    expect(instanced).toHaveLength(3);
    const plugs = instanced[2] as InstancedMesh;
    expect(plugs.count).toBe(1);
    // The plug has the colour of its wire.
    expect(plugs.instanceColor).not.toBeNull();
    const first = samples(wires, 'w1')[0] as Vector3;
    expect(first.x).toBeCloseTo(19, 4);
    expect(first.z).toBeCloseTo(-150 + BANANA_PLUG_LENGTH - 1, 4);
    // Only the plugged end at the board has a housing.
    expect((instanced[0] as InstancedMesh).count).toBe(1);
  });

  it('knows the connectors of the component library and of the expansion packages by name', () => {
    expect(wireTerminalFor('battery-snap-9v')).toBe('snap');
    expect(wireTerminalFor('binding-post-4mm')).toBe('banana');
    expect(wireTerminalFor('banana_socket_4mm')).toBe('banana');
    expect(wireTerminalFor('smd-pad')).toBeNull();
    expect(wireTerminalFor(null)).toBeNull();
  });
});

