import { Box3, Group, Matrix4, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { InstancePoseStore } from '../../src/components/InstancePoseStore';
import { resolveDefinition } from '../../src/components/resolvedDefinition';
import { QUALITY_PRESETS } from '../../src/rendering/quality';
import type { Wire } from '../../src/shared/contract';
import { WireObstacles } from '../../src/wires/wireObstacles';
import { WireSceneManager } from '../../src/wires/WireSceneManager';

const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
const box = (x: number, y: number, z: number) => resolveDefinition({
  id: 'instrument', category: 'instruments', name: 'Ölçü aleti', version: '1.0.0', dimensions: vec(x, y, z),
  bounds: { min: vec(-x / 2, 0, -z / 2), max: vec(x / 2, y, z / 2) },
  pins: [{ id: 'top', name: 'Üst', contact: 'pad', position: vec(0, y, 0), direction: vec(0, 1, 0) }],
  placement: { mounting: 'free' },
});
const jumper = (id = 'jump', z = 0): Wire => ({
  id, start: { pin: null, position: vec(-90, 7, z) }, end: { pin: null, position: vec(90, 7, z) },
  color: '#2b6fd6', netId: null, diameter: 2, route: { curvature: 0.45, points: [] },
});
type Line = { points: Float32Array; count: number; spanStarts: readonly number[] };
const coordinates = (line: Line) => Array.from(line.points.subarray(0, line.count * 3));

/** Independent continuous check, using Three's ray / box intersection, not the planner. */
function clears(line: Line, poses: InstancePoseStore, id: string, radius: number): boolean {
  const pose = poses.get(id)!;
  const inverse = poses.inverseOf(id)!;
  const e = pose.matrix.elements;
  const expansion = new Vector3(...[0, 4, 8].map((n) => radius / Math.hypot(e[n]!, e[n + 1]!, e[n + 2]!)));
  const body = pose.definition!.localBounds.clone();
  body.min.sub(expansion);
  body.max.add(expansion);
  const hit = new Vector3();
  for (let i = 1; i < line.count; i += 1) {
    const a = new Vector3().fromArray(line.points, (i - 1) * 3).applyMatrix4(inverse);
    const b = new Vector3().fromArray(line.points, i * 3).applyMatrix4(inverse);
    if (body.containsPoint(a) || body.containsPoint(b)) return false;
    const ray = new Ray(a, b.clone().sub(a).normalize());
    if (ray.intersectBox(body, hit) && hit.distanceToSquared(a) <= b.distanceToSquared(a)) return false;
  }
  return true;
}

describe('jumper clearance from the whole bench', () => {
  it('detects a body thinner than the distance between two samples; side detour for a tall narrow body', () => {
    const field = new WireObstacles();
    const poses = new InstancePoseStore();
    field.replace('blade', poses.set('blade', box(0.08, 80, 6), { position: vec(2), rotation: vec() }));
    const base = { points: Float32Array.of(-70, 5, 0, 70, 5, 0), count: 2, spanStarts: [0, 1] };
    const bounds = new Box3(new Vector3(-71, 3, -1), new Vector3(71, 7, 1));
    const line = field.route(base, 1, bounds, new Set());
    expect(clears(base, poses, 'blade', 0)).toBe(false);
    expect(clears(line, poses, 'blade', 1)).toBe(true);
    expect(Math.max(...coordinates(line).filter((_, i) => i % 3 === 1))).toBeLessThan(15);
    expect(line.spanStarts).toEqual([0, line.count - 1]);
  });

  it('corrects an insulation graze even when the centre line misses the case', () => {
    const poses = new InstancePoseStore();
    poses.set('meter', box(35, 7, 40), { position: vec(), rotation: vec() });
    const wires = new WireSceneManager(new Group(), poses, QUALITY_PRESETS.low);
    try {
      const cable = jumper();
      cable.start.position!.y = cable.end.position!.y = 7.7;
      wires.sync([cable]);
      expect(clears(wires.getPolyline('jump')!, poses, 'meter', 1)).toBe(true);
      expect(wires.isRouteBlocked('jump')).toBe(false);
    } finally { wires.dispose(); }
  });

  it.each(['low', 'medium', 'high'] as const)('clears several rotated and scaled bodies at %s quality; free space below a suspended part stays free', (quality) => {
    const poses = new InstancePoseStore();
    const def = box(14, 20, 18);
    poses.set('a', def, { position: vec(-29), rotation: vec(0, 37), scale: vec(0.6, 1.5, 1.3) });
    poses.set('b', def, { position: vec(12), rotation: vec(9, -28, 5), scale: vec(1.8, 0.8, 1) });
    poses.set('aloft', def, { position: vec(51, 45), rotation: vec() });
    const wires = new WireSceneManager(new Group(), poses, QUALITY_PRESETS[quality]);
    try {
      wires.sync([jumper()]);
      const line = wires.getPolyline('jump')!;
      for (const id of ['a', 'b', 'aloft']) expect(clears(line, poses, id, 1), id).toBe(true);
      expect(wires.isRouteBlocked('jump')).toBe(false);
      expect(Math.max(...coordinates(line).filter((_, i) => i % 3 === 1))).toBeLessThan(45);
    } finally { wires.dispose(); }
  });

  it('updates a crossing on add, live drag, rollback and removal, without rebuilding a distant jumper', () => {
    const poses = new InstancePoseStore();
    const wires = new WireSceneManager(new Group(), poses, QUALITY_PRESETS.medium);
    try {
      wires.sync([jumper(), jumper('far', 110)]);
      wires.flush();
      const original = coordinates(wires.getPolyline('jump')!);
      const untouched = wires.getUpdateCount('far');
      poses.set('meter', box(25, 24, 36), { position: vec(), rotation: vec() });
      wires.flush();
      const detour = coordinates(wires.getPolyline('jump')!);
      expect(detour).not.toEqual(original);
      expect(clears(wires.getPolyline('jump')!, poses, 'meter', 1)).toBe(true);
      poses.setOverride('meter', new Matrix4().makeTranslation(0, 0, -85));
      expect(coordinates(wires.getPolyline('jump')!)).toEqual(original);
      poses.clearOverride('meter');
      expect(coordinates(wires.getPolyline('jump')!)).toEqual(detour);
      poses.remove('meter');
      expect(coordinates(wires.getPolyline('jump')!)).toEqual(original);
      wires.flush();
      expect(wires.getUpdateCount('far')).toBe(untouched);
    } finally { wires.dispose(); }
  });

  it('keeps authored waypoints and span IDs; a covered handle rests on the case until uncovered', () => {
    const poses = new InstancePoseStore();
    const wires = new WireSceneManager(new Group(), poses, QUALITY_PRESETS.low);
    try {
      const wire = jumper();
      wire.route.points = [vec(-45, 12, -1), vec(0, 4, 2), vec(47, 15, -3)];
      const original = JSON.stringify(wire);
      wires.sync([wire]);
      poses.set('meter', box(25, 18, 32), { position: vec(), rotation: vec(0, 19) });
      const line = wires.getPolyline('jump')!;
      expect(line.spanStarts).toHaveLength(5);
      expect(clears(line, poses, 'meter', 1)).toBe(true);
      expect(wires.getRoutePoint('jump', 0)?.toArray()).toEqual([-45, 12, -1]);
      expect(wires.getRoutePoint('jump', 1)!.y).toBeGreaterThan(19);
      expect(wires.getRoutePoint('jump', 2)?.toArray()).toEqual([47, 15, -3]);
      poses.remove('meter');
      expect(wires.getRoutePoint('jump', 1)?.toArray()).toEqual([0, 4, 2]);
      expect(JSON.stringify(wire)).toBe(original);
    } finally { wires.dispose(); }
  });

  it('rests a loose plug on a body even when only the bare metal tip encounters it', () => {
    const poses = new InstancePoseStore();
    const wires = new WireSceneManager(new Group(), poses, QUALITY_PRESETS.medium);
    try {
      wires.sync([jumper()]);
      wires.flush();
      poses.set('rim', box(2, 22, 5), { position: vec(-95), rotation: vec() });
      expect(wires.getEndPosition('jump', 'start')!.y).toBeGreaterThan(23);
      poses.remove('rim');
      expect(wires.getEndPosition('jump', 'start')!.y).toBe(7);
    } finally { wires.dispose(); }
  });

  it('clears a dense row without an unbounded visibility graph', () => {
    const poses = new InstancePoseStore();
    const def = box(3, 18, 14);
    for (let i = 0; i < 17; i += 1) poses.set(`body${i}`, def, { position: vec(-48 + 6 * i), rotation: vec() });
    const wires = new WireSceneManager(new Group(), poses, QUALITY_PRESETS.low);
    try {
      wires.sync([jumper()]);
      const line = wires.getPolyline('jump')!;
      expect(wires.isRouteBlocked('jump')).toBe(false);
      for (const pose of poses.values()) expect(clears(line, poses, pose.id, 1)).toBe(true);
    } finally { wires.dispose(); }
  });

  it('flags a sealed fixed contact instead of silently relocating or disconnecting its pin', () => {
    const poses = new InstancePoseStore();
    poses.set('host', box(8, 5, 8), { position: vec(-60), rotation: vec() });
    const wires = new WireSceneManager(new Group(), poses, QUALITY_PRESETS.medium);
    try {
      const wire = jumper();
      wire.start = { pin: { componentId: 'host', pinId: 'top' } };
      wires.sync([wire]);
      poses.set('overlap', box(20, 30, 20), { position: vec(-60), rotation: vec() });
      expect(wires.isRouteBlocked('jump')).toBe(true);
      expect(wires.getEndPosition('jump', 'start')?.toArray()).toEqual([-60, 5, 0]);
      poses.remove('overlap');
      expect(wires.isRouteBlocked('jump')).toBe(false);
      expect(wire.start.pin).toEqual({ componentId: 'host', pinId: 'top' });
    } finally { wires.dispose(); }
  });
});
