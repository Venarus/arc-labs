import { Group, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { InstancePoseStore } from '../../src/components/InstancePoseStore';
import { QUALITY_PRESETS } from '../../src/rendering/quality';
import type { Wire } from '../../src/shared/contract';
import { WirePathSampler } from '../../src/wires/wirePath';
import type { WirePathInput } from '../../src/wires/wirePath';
import { WireSceneManager } from '../../src/wires/WireSceneManager';
import { WIRE_COLOR_PALETTE, WIRE_HOUSING_LENGTH } from '../../src/wires/wireStyle';
import { WireTubeGeometry } from '../../src/wires/WireTubeGeometry';
import { column830, createTestRegistry, DEF, rowZ } from '../helpers/workspace';

const registry = createTestRegistry();
const UP = new Vector3(0, 1, 0);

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
