import { Box3, Group, PointLight, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PropsLayer, type BenchProp } from '../../src/rendering/PropsLayer';

const at = (id: string, kind: BenchProp['kind'], x: number, y = 0, strength = 1): BenchProp => ({ id, kind, position: { x, y, z: 0 }, strength });

describe('things around the circuit', () => {
  it('finds the nearest one under the pointer', () => {
    const layer = new PropsLayer(new Group(), false);
    layer.set([at('mug', 'mug', 0), at('box', 'box', 200)]);
    expect(layer.count).toBe(2);
    expect(layer.pick(new Ray(new Vector3(0, 200, 0), new Vector3(0, -1, 0)))?.id).toBe('mug');
    expect(layer.pick(new Ray(new Vector3(-300, 20, 0), new Vector3(1, 0, 0)))?.id).toBe('mug');
    expect(layer.pick(new Ray(new Vector3(500, 20, 0), new Vector3(-1, 0, 0)))?.id).toBe('box');
    expect(layer.pick(new Ray(new Vector3(100, 200, 0), new Vector3(0, -1, 0)))).toBeNull();
    layer.dispose();
  });

  it('moves with its position, lights with its strength and leaves nothing behind', () => {
    const parent = new Group();
    const layer = new PropsLayer(parent, true);
    layer.set([at('lamp', 'lamp', 10, 120, 0.5), at('candle', 'candle', 90), at('hand', 'hand', 200, 40), at('magnet', 'magnet', 300, 0, -1)]);
    const lights: PointLight[] = [];
    layer.root.traverse((object) => {
      if (object instanceof PointLight) lights.push(object);
    });
    expect(lights).toHaveLength(2);
    const half = lights[0]?.intensity ?? 0;
    layer.set([{ ...at('lamp', 'lamp', 60, 150, 1), selected: true }]);
    expect(lights[0]?.intensity).toBeCloseTo(half * 2, 6);
    expect(layer.boundsOf('lamp', new Box3())?.min.toArray()).toEqual([32, 150, -28]);
    expect(layer.count).toBe(1);
    expect(layer.get('candle')).toBeNull();
    layer.dispose();
    expect(layer.count).toBe(0);
    expect(parent.children).toHaveLength(0);
  });
});
