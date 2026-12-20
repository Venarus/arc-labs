import { Euler, MathUtils, Matrix4 as ThreeMatrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import {
  areConnectorsCompatible, canMate, findTiePointPin, formatEngineeringValue, internalNetGroups, matrixFromTransform,
  resistorColorBands, resolveConnectionPoint, toSharedComponentDefinition, transformDirection, transformPoint,
  validateCatalog, validateComponentDefinition, type ConnectorTypesDocument, type Transform3D, type Vec3,
} from '../src/index.js';
import { definitionOf, readJson } from './helpers.js';

describe('dönüşüm matematiği', () => {
  it('Three.js (Euler XYZ, derece) ile aynı sonucu verir', () => {
    let seed = 42;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let round = 0; round < 200; round += 1) {
      const transform: Transform3D = {
        position: { x: random() * 400 - 200, y: random() * 100, z: random() * 400 - 200 },
        rotation: { x: random() * 360 - 180, y: random() * 360 - 180, z: random() * 360 - 180 },
        scale: { x: 1, y: 1, z: 1 },
      };
      const point: Vec3 = [random() * 60 - 30, random() * 20 - 10, random() * 60 - 30];
      const reference = new ThreeMatrix4().compose(
        new Vector3(transform.position.x, transform.position.y, transform.position.z),
        new Quaternion().setFromEuler(new Euler(
          MathUtils.degToRad(transform.rotation.x), MathUtils.degToRad(transform.rotation.y),
          MathUtils.degToRad(transform.rotation.z), 'XYZ')),
        new Vector3(1, 1, 1));
      const expected = new Vector3(...point).applyMatrix4(reference);
      const actual = transformPoint(matrixFromTransform(transform), point);
      expect(actual[0]).toBeCloseTo(expected.x, 8);
      expect(actual[1]).toBeCloseTo(expected.y, 8);
      expect(actual[2]).toBeCloseTo(expected.z, 8);
      const direction = transformDirection(matrixFromTransform(transform), [0, -1, 0]);
      const expectedDirection = new Vector3(0, -1, 0).transformDirection(reference);
      expect(direction[0]).toBeCloseTo(expectedDirection.x, 8);
      expect(direction[1]).toBeCloseTo(expectedDirection.y, 8);
      expect(direction[2]).toBeCloseTo(expectedDirection.z, 8);
    }
  });

  it('pin konumunu dünya uzayına taşır', () => {
    const led = definitionOf('led-5mm');
    const placed = resolveConnectionPoint(led, 'cathode', undefined, {
      position: { x: 10, y: 8.5, z: -5 }, rotation: { x: 0, y: 90, z: 0 },
    });
    // local cathode is at +1.27 mm on X; a +90 degree turn about Y sends +X to -Z
    expect(placed.position[0]).toBeCloseTo(10, 6);
    expect(placed.position[1]).toBeCloseTo(8.5, 6);
    expect(placed.position[2]).toBeCloseTo(-6.27, 6);
    expect(placed.direction[1]).toBeCloseTo(-1, 6);
  });
});

describe('direnç renk kodu', () => {
  const names = (value: number, tolerance?: number): string[] => resistorColorBands(value, tolerance).map((band) => band.name);
  it('standart değerleri doğru kodlar', () => {
    expect(names(1000)).toEqual(['brown', 'black', 'red', 'gold']);
    expect(names(220)).toEqual(['red', 'red', 'brown', 'gold']);
    expect(names(4700, 1)).toEqual(['yellow', 'violet', 'red', 'brown']);
    expect(names(10, 10)).toEqual(['brown', 'black', 'black', 'silver']);
    expect(names(1_000_000)).toEqual(['brown', 'black', 'green', 'gold']);
    expect(names(4.7)).toEqual(['yellow', 'violet', 'gold', 'gold']);
    expect(names(0.47)).toEqual(['yellow', 'violet', 'silver', 'gold']);
    expect(names(999)).toEqual(['brown', 'black', 'red', 'gold']);
  });
  it('malzeme adlarını ve Türkçe renk adlarını verir', () => {
    const bands = resistorColorBands(330);
    expect(bands.map((band) => band.material)).toEqual(
      ['NL_dyn_band_1', 'NL_dyn_band_2', 'NL_dyn_band_3', 'NL_dyn_band_tolerance']);
    expect(bands[0]?.nameTr).toBe('turuncu');
    expect(definitionOf('resistor-axial').materials).toEqual(expect.arrayContaining(bands.map((band) => band.material)));
    expect(() => resistorColorBands(0)).toThrowError(RangeError);
  });
  it('mühendislik gösterimini Türkçe biçimlendirir', () => {
    expect(formatEngineeringValue(4700, 'Ω')).toBe('4,7 kΩ');
    expect(formatEngineeringValue(100e-9, 'F')).toBe('100 nF');
    expect(formatEngineeringValue(0.02, 'A', 'en')).toBe('20 mA');
    expect(formatEngineeringValue(0, 'V')).toBe('0 V');
  });
});

describe('konnektör uyumluluğu ve iç bağlantılar', () => {
  const types = readJson<ConnectorTypesDocument>('assets/connectors/connector_types.json');

  it('eşleşme tablosu simetriktir', () => {
    for (const type of types.types) {
      for (const partner of type.matesWith) {
        expect(areConnectorsCompatible(types, partner, type.id)).toBe(true);
      }
    }
    expect(areConnectorsCompatible(types, 'tht-lead', 'breadboard-tie-point')).toBe(true);
    expect(areConnectorsCompatible(types, 'smd-pad', 'breadboard-tie-point')).toBe(false);
    expect(areConnectorsCompatible(types, 'dupont-female', 'header-pin-0.64')).toBe(true);
    expect(areConnectorsCompatible(types, 'dupont-female', 'breadboard-tie-point')).toBe(false);
  });

  it('kütüphanedeki bütün konnektör tipleri tabloda tanımlıdır', () => {
    const known = new Set(types.types.map((type) => type.id));
    const catalog = readJson<{ components: { id: string }[] }>('COMPONENT_CATALOG.json');
    for (const { id } of catalog.components) {
      for (const pin of definitionOf(id).pins) {
        for (const point of pin.connectionPoints) {
          expect(known.has(point.connector), `${id}: ${point.connector}`).toBe(true);
        }
      }
    }
  });

  it('LED bacağı breadboard deliğiyle eşleşir, ters yönde eşleşmez', () => {
    const board = definitionOf('breadboard-half-400');
    const led = definitionOf('led-5mm');
    const hole = resolveConnectionPoint(board, findTiePointPin(board, 'd9').id, 'd9', { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } });
    const anode = definitionOf('led-5mm').pins[0]?.connectionPoints[0];
    if (!anode) {
      throw new Error('LED has no anode connection point');
    }
    const transform: Transform3D = {
      position: { x: hole.position[0] - anode.position[0], y: hole.position[1], z: hole.position[2] - anode.position[2] },
      rotation: { x: 0, y: 0, z: 0 },
    };
    const lead = resolveConnectionPoint(led, 'anode', undefined, transform);
    expect(canMate(types, lead, hole)).toBe(true);
    const upsideDown = resolveConnectionPoint(led, 'anode', undefined, { ...transform, rotation: { x: 180, y: 0, z: 0 } });
    expect(canMate(types, { ...upsideDown, position: hole.position }, hole)).toBe(false);
  });

  it('iç bağlantı gruplarını birleştirir', () => {
    expect(internalNetGroups(definitionOf('button-tactile-6mm'))).toEqual([['p1', 'p2'], ['p3', 'p4']]);
    expect(internalNetGroups(definitionOf('jumper-wire-mm'))).toEqual([['a', 'b']]);
    expect(internalNetGroups(definitionOf('resistor-axial'))).toEqual([['1'], ['2']]);
    expect(findTiePointPin(definitionOf('breadboard-full-830'), 'j63').id).toBe('r63_fj');
  });

  it('paylaşılan sözleşme biçimine dönüştürür', () => {
    const shared = toSharedComponentDefinition(definitionOf('ic-ne555-dip8'));
    expect(shared.pins).toHaveLength(8);
    expect(shared.pins[0]).toEqual({ id: 'p1', number: '1', name: 'GND', type: 'ground' });
    expect(shared.simulationModelRef).toBe('notreda.sim.ic.ne555');
    expect(shared.parameters.every((parameter) => parameter.id !== 'supplyVoltageMax')).toBe(true);
  });
});

describe('metadata doğrulayıcı', () => {
  const errors = (value: unknown): string[] =>
    validateComponentDefinition(value).filter((issue) => issue.severity === 'error').map((issue) => issue.path);

  it('geçerli tanımda hata bulmaz', () => {
    expect(errors(definitionOf('board-arduino-uno-r3'))).toEqual([]);
  });

  it('eksik alanları, yinelenen kimlikleri ve geçersiz başvuruları yakalar', () => {
    const base = definitionOf('button-tactile-6mm');
    const { pins: _pins, ...withoutPins } = base;
    expect(errors(withoutPins)).toContain('pins');

    const duplicate = structuredClone(base);
    (duplicate.pins[1] as { id: string }).id = 'p1';
    expect(errors(duplicate).some((path) => path.endsWith('.id'))).toBe(true);

    const badReference = structuredClone(base);
    badReference.internalConnections = [['p1', 'p9']];
    expect(errors(badReference)).toContain('internalConnections[0]');

    const badPath = structuredClone(base);
    badPath.assets.model = '../../outside.glb';
    expect(errors(badPath)).toContain('assets.model');

    const badDirection = structuredClone(base);
    (badDirection.pins[0]?.connectionPoints[0] as { direction: Vec3 }).direction = [0, -2, 0];
    expect(errors(badDirection).some((path) => path.endsWith('.direction'))).toBe(true);

    const metres = structuredClone(base);
    metres.physical.boundingBox = { min: [-0.004, -0.0035, -0.003], max: [0.004, 0.0043, 0.003] };
    expect(errors(metres)).toContain('physical.boundingBox');

    const noTurkish = structuredClone(base) as unknown as { names: Record<string, string> };
    noTurkish.names = { en: 'Button' };
    expect(errors(noTurkish)).toContain('names.tr');
  });

  it('katalogda yinelenen kimlikleri ve güvensiz yolları yakalar', () => {
    const catalog = readJson<{ components: { id: string; assets: { model: string } }[] }>('COMPONENT_CATALOG.json');
    expect(validateCatalog(catalog)).toEqual([]);
    const duplicated = structuredClone(catalog);
    duplicated.components.push(structuredClone(duplicated.components[0] as (typeof duplicated.components)[number]));
    expect(validateCatalog(duplicated).some((issue) => issue.message.includes('yinelenen'))).toBe(true);
    const unsafe = structuredClone(catalog);
    (unsafe.components[3] as { assets: { model: string } }).assets.model = 'C:/models/x.glb';
    expect(validateCatalog(unsafe).length).toBeGreaterThan(0);
  });
});
