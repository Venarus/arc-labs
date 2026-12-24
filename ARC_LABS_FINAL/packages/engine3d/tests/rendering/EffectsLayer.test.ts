import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { EffectsLayer, flowSpeed, heatTint, type EffectsSource } from '../../src/rendering/EffectsLayer';

const source: EffectsSource = {
  polyline: (id) => (id === 'w' ? { points: new Float32Array([0, 0, 0, 90, 0, 0]), count: 2 } : null),
  vent: () => ({ position: new Vector3(0, 5, 0), size: 5 }),
};

describe('effects of a running circuit', () => {
  it('moves arrows with the current and faster with a larger one', () => {
    expect(flowSpeed(-0.001)).toBe(-flowSpeed(0.001));
    expect(flowSpeed(0.1)).toBeGreaterThan(flowSpeed(0.001));
    const layer = new EffectsLayer(new Group(), source);
    layer.set({ wireCurrents: new Map([['w', 0.01], ['unknown', 1]]), moving: true });
    expect(layer.update(0)).toBe(true);
    expect(layer.getStats().arrows).toBeGreaterThanOrEqual(9);
    layer.set({ wireCurrents: new Map([['w', 0.01]]), moving: false });
    expect(layer.update(100)).toBe(false);
    layer.set({ wireCurrents: new Map([['w', 0]]) });
    layer.update(200);
    expect(layer.getStats().arrows).toBe(0);
    layer.dispose();
  });

  it('colours warm parts from yellow to red and leaves cool ones alone', () => {
    expect(heatTint(25).getHex()).toBe(0xffffff);
    expect(heatTint(150).g).toBeLessThan(heatTint(70).g);
    const layer = new EffectsLayer(new Group(), source);
    layer.set({ temperatures: new Map([['cool', 26], ['hot', 120]]) });
    expect([...layer.componentTints.keys()]).toEqual(['hot']);
    layer.dispose();
  });

  it('smokes for a while after a part burnt, then only stays black', () => {
    const layer = new EffectsLayer(new Group(), source);
    layer.set({ burnt: new Set(['d']) });
    layer.update(0);
    expect(layer.update(2000)).toBe(true);
    expect(layer.getStats().puffs).toBeGreaterThan(5);
    expect(layer.update(20000)).toBe(false);
    expect(layer.getStats().puffs).toBe(0);
    expect(layer.componentTints.get('d')?.r).toBeLessThan(0.2);
    layer.dispose();
  });
});
