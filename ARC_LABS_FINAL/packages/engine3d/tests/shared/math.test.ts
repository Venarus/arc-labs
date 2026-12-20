import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ROTATION_ORDER, SCHEMA_VERSION } from '../../src/shared/contract';
import type { Transform3D } from '../../src/shared/contract';
import { createId, createSequentialIdFactory, isValidId, parsePinKey, pinKey } from '../../src/shared/ids';
import {
  composeTransform,
  decomposeTransform,
  normalizeAngleDeg,
  roundLength,
  snapToStep,
  transformDirection,
  transformPoint,
  transformsEqual,
} from '../../src/shared/math';
import {
  assetUnitToMillimeters,
  degreesToRadians,
  metersToMillimeters,
  millimetersToMeters,
  radiansToDegrees,
  STANDARD_PITCH_MM,
} from '../../src/shared/units';

describe('unit conversion', () => {
  it('converts between glTF metres and project millimetres', () => {
    expect(metersToMillimeters(0.00254)).toBeCloseTo(2.54, 10);
    expect(millimetersToMeters(165.1)).toBeCloseTo(0.1651, 10);
    expect(millimetersToMeters(metersToMillimeters(1.2345))).toBeCloseTo(1.2345, 12);
    expect(STANDARD_PITCH_MM).toBe(2.54);
  });

  it('only accepts metres as asset unit', () => {
    expect(assetUnitToMillimeters('m')).toBe(1000);
    expect(assetUnitToMillimeters('mm')).toBeNull();
    expect(assetUnitToMillimeters('in')).toBeNull();
  });

  it('converts angles', () => {
    expect(degreesToRadians(180)).toBeCloseTo(Math.PI, 12);
    expect(radiansToDegrees(Math.PI / 2)).toBeCloseTo(90, 12);
  });
});

describe('transforms', () => {
  it('uses the contract conventions: right-handed, +Y up, degrees, YXZ order', () => {
    expect(SCHEMA_VERSION).toBe('1.0.0');
    expect(ROTATION_ORDER).toBe('YXZ');

    // A heading of +90 degrees turns local +X towards world -Z.
    const yaw: Transform3D = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 90, z: 0 } };
    const direction = transformDirection(composeTransform(yaw), { x: 1, y: 0, z: 0 });
    expect(direction.x).toBeCloseTo(0, 9);
    expect(direction.z).toBeCloseTo(-1, 9);

    // YXZ: the X rotation is applied first, then the heading around the world up axis.
    const tilted: Transform3D = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 90, y: 90, z: 0 } };
    const up = transformDirection(composeTransform(tilted), { x: 0, y: 1, z: 0 });
    expect(up.x).toBeCloseTo(1, 9);
    expect(up.y).toBeCloseTo(0, 9);
    expect(up.z).toBeCloseTo(0, 9);
  });

  it('transforms pin positions with position and rotation', () => {
    const transform: Transform3D = { position: { x: 100, y: 8.5, z: -20 }, rotation: { x: 0, y: 90, z: 0 } };
    const world = transformPoint(composeTransform(transform), { x: 5.08, y: 0, z: 0 });
    expect(world.x).toBeCloseTo(100, 9);
    expect(world.y).toBeCloseTo(8.5, 9);
    expect(world.z).toBeCloseTo(-25.08, 9);
  });

  it('round-trips compose / decompose', () => {
    const samples: Transform3D[] = [
      { position: { x: 1.5, y: 0, z: -3.25 }, rotation: { x: 0, y: 0, z: 0 } },
      { position: { x: -78.74, y: 8.5, z: 13.97 }, rotation: { x: 0, y: 90, z: 0 } },
      { position: { x: 12, y: 30, z: 7 }, rotation: { x: 25, y: -140, z: 60 } },
      { position: { x: 0, y: 0, z: 0 }, rotation: { x: -10, y: 179.5, z: -75 }, scale: { x: 2, y: 2, z: 2 } },
    ];
    for (const sample of samples) {
      const restored = decomposeTransform(composeTransform(sample));
      expect(transformsEqual(sample, restored, 1e-3)).toBe(true);
    }
  });

  it('keeps serialized values tidy', () => {
    expect(Object.is(roundLength(-0.000000001), 0)).toBe(true);
    expect(roundLength(2.5400000001)).toBe(2.54);
    expect(normalizeAngleDeg(270)).toBe(-90);
    expect(normalizeAngleDeg(-180)).toBe(180);
    expect(normalizeAngleDeg(720)).toBe(0);
    expect(snapToStep(7.7, 2.54)).toBeCloseTo(7.62, 10);
    expect(snapToStep(7.7, 0)).toBe(7.7);
  });

  it('applies scale when composing', () => {
    const transform: Transform3D = {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 2, y: 3, z: 4 },
    };
    const point = new Vector3(1, 1, 1).applyMatrix4(composeTransform(transform));
    expect(point.toArray()).toEqual([2, 3, 4]);
  });
});

describe('identifiers', () => {
  it('creates unique, valid, prefixed IDs', () => {
    const ids = new Set(Array.from({ length: 500 }, () => createId('cmp')));
    expect(ids.size).toBe(500);
    for (const id of ids) {
      expect(id.startsWith('cmp_')).toBe(true);
      expect(isValidId(id)).toBe(true);
    }
  });

  it('offers a deterministic factory for fixtures', () => {
    const factory = createSequentialIdFactory();
    expect(factory('wire')).toBe('wire_000001');
    expect(factory('net')).toBe('net_000002');
  });

  it('rejects unsafe identifiers', () => {
    for (const bad of ['', ' a', '../x', 'a/b', 'a b', '<script>', 'x'.repeat(200), 42, null, undefined]) {
      expect(isValidId(bad)).toBe(false);
    }
    expect(isValidId('3V3')).toBe(true);
    expect(isValidId('strip-AE-12')).toBe(true);
  });

  it('builds reversible pin keys', () => {
    const key = pinKey('cmp_1', 'A12');
    expect(parsePinKey(key)).toEqual({ componentId: 'cmp_1', pinId: 'A12' });
    expect(pinKey('a', 'bc')).not.toBe(pinKey('ab', 'c'));
  });
});
