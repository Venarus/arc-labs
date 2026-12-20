import { describe, expect, it } from 'vitest';
import {
  EMPTY_PROJECT_EXTENSION,
  isEmptyProjectExtension,
  PROJECT_EXTENSION_VERSION,
  readProjectExtension,
  sanitizeWireStyle,
  serializeProjectExtension,
} from '../../src/integration/core/extension';
import { ENGINE3D_MODULE_ID } from '../../src/integration/core/hostTypes';

/**
 * `extensions['@notreda/engine3d']` of a project holds what the contract has no field for:
 * how slack and thick a wire is drawn, and wires with a free end. It is read from files, so
 * it is untrusted input.
 */

const loose = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  start: { pin: { componentId: 'cmp_a', pinId: 'p1' } },
  end: { pin: null, position: { x: 10, y: 1.3, z: 5 } },
  netId: null,
  color: '#d0312d',
  route: { points: [{ x: 1, y: 18, z: 2 }], curvature: 0.3 },
  ...extra,
});

const withExtension = (value: unknown): { extensions: Record<string, unknown> } => ({
  extensions: { [ENGINE3D_MODULE_ID]: value },
});

describe('engine data in a project of the shared contract', () => {
  it('is empty for a project without the extension', () => {
    expect(readProjectExtension({})).toBe(EMPTY_PROJECT_EXTENSION);
    expect(readProjectExtension({ extensions: { 'another.module': { wires: {} } } })).toBe(EMPTY_PROJECT_EXTENSION);
    expect(isEmptyProjectExtension(EMPTY_PROJECT_EXTENSION)).toBe(true);
  });

  it('reads wire appearance and loose wires', () => {
    const extension = readProjectExtension(
      withExtension({
        formatVersion: '1.0.0',
        wires: { wire_1: { curvature: 0.8 }, wire_2: { diameter: 2, curvature: 0 } },
        looseWires: [loose('wire_9', { diameter: 1.8 })],
      }),
    );
    expect(extension.wires).toEqual({ wire_1: { curvature: 0.8 }, wire_2: { diameter: 2, curvature: 0 } });
    expect(extension.looseWires).toEqual([
      {
        id: 'wire_9',
        start: { pin: { componentId: 'cmp_a', pinId: 'p1' } },
        end: { pin: null, position: { x: 10, y: 1.3, z: 5 } },
        netId: null,
        color: '#d0312d',
        route: { points: [{ x: 1, y: 18, z: 2 }], curvature: 0.3 },
        diameter: 1.8,
      },
    ]);
    expect(isEmptyProjectExtension(extension)).toBe(false);
  });

  it('returns the same object for the same stored data, so wires keep their identity', () => {
    const project = withExtension({ formatVersion: '1.0.0', looseWires: [loose('wire_9')] });
    const first = readProjectExtension(project);
    const second = readProjectExtension({ extensions: project.extensions });
    expect(second).toBe(first);
    expect(second.looseWires?.[0]).toBe(first.looseWires?.[0]);
  });

  it('drops what it cannot use instead of trusting it', () => {
    const extension = readProjectExtension(
      withExtension({
        formatVersion: '1.3.0',
        wires: {
          good: { curvature: 0.5 },
          'bad id!': { curvature: 0.5 },
          tooSlack: { curvature: 4 },
          tooThin: { diameter: 0.01 },
          notAnObject: 3,
          mixed: { curvature: 'much', diameter: 2 },
        },
        looseWires: [
          loose('ok'),
          loose('ok'),
          loose('both-attached', { end: { pin: { componentId: 'cmp_b', pinId: 'p1' } } }),
          loose('no-position', { end: { pin: null } }),
          loose('bad-colour', { color: 'red' }),
          loose('bad-route', { route: { points: 'none', curvature: 0.3 } }),
          { id: 'not a wire' },
          'text',
          null,
        ],
      }),
    );
    expect(extension.wires).toEqual({ good: { curvature: 0.5 }, mixed: { diameter: 2 } });
    expect(extension.looseWires?.map((wire) => wire.id)).toEqual(['ok', 'bad-colour', 'bad-route']);
    // Unusable colour and route fall back to the defaults of the engine.
    expect(extension.looseWires?.[1]?.color).toBe('#2b6fd6');
    expect(extension.looseWires?.[2]?.route).toEqual({ points: [], curvature: 0.45 });
  });

  it('ignores data of another major format version', () => {
    const extension = readProjectExtension(withExtension({ formatVersion: '2.0.0', wires: { w: { curvature: 0.5 } } }));
    expect(isEmptyProjectExtension(extension)).toBe(true);
    expect(isEmptyProjectExtension(readProjectExtension(withExtension({ wires: { w: { curvature: 0.5 } } })))).toBe(true);
    expect(isEmptyProjectExtension(readProjectExtension(withExtension([1, 2, 3])))).toBe(true);
  });

  it('checks the limits of a wire style', () => {
    expect(sanitizeWireStyle({ curvature: 0, diameter: 0.2 })).toEqual({ curvature: 0, diameter: 0.2 });
    expect(sanitizeWireStyle({ curvature: 1, diameter: 10 })).toEqual({ curvature: 1, diameter: 10 });
    expect(sanitizeWireStyle({ curvature: -0.1, diameter: 10.5 })).toBeUndefined();
    expect(sanitizeWireStyle({ curvature: Number.NaN })).toBeUndefined();
    expect(sanitizeWireStyle(null)).toBeUndefined();
  });

  it('stores nothing when there is nothing to store', () => {
    expect(serializeProjectExtension({ formatVersion: '1.0.0' })).toBeUndefined();
    expect(serializeProjectExtension({ formatVersion: '1.0.0', wires: {}, looseWires: [] })).toBeUndefined();
    expect(serializeProjectExtension({ formatVersion: '0.9.0', wires: { w: { curvature: 0.2 } } })).toEqual({
      formatVersion: PROJECT_EXTENSION_VERSION,
      wires: { w: { curvature: 0.2 } },
    });
  });
});
