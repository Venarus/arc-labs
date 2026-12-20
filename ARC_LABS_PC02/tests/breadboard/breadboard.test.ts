import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  generateBreadboardDefinition,
  generateBreadboardLayout,
} from '../../src/breadboard/breadboardGenerator';
import type { BreadboardSpec } from '../../src/breadboard/breadboardGenerator';
import { TEST_BREADBOARD_170, TEST_BREADBOARD_400, TEST_BREADBOARD_830 } from '../../src/breadboard/breadboardModels';
import { ComponentRegistry } from '../../src/components/ComponentRegistry';
import { validateComponentDefinition } from '../../src/components/definitionValidation';
import { arePinsConnected } from '../../src/connectivity/netBuilder';
import { createEmptyProject } from '../../src/integration/projectDocument';
import type { ComponentInstance, PinReference, Project } from '../../src/shared/contract';
import { composeTransform } from '../../src/shared/math';

function registryFor(...specs: BreadboardSpec[]): ComponentRegistry {
  const registry = new ComponentRegistry();
  for (const spec of specs) {
    registry.register(generateBreadboardDefinition(spec));
  }
  return registry;
}

function boardProject(definitionId: string, extra: Partial<ComponentInstance> = {}): Project {
  return {
    ...createEmptyProject({ id: 'prj', name: 'boards' }),
    components: [
      {
        id: 'bb',
        definitionId,
        name: 'BB1',
        transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
        ...extra,
      },
    ],
  };
}

const pin = (pinId: string): PinReference => ({ componentId: 'bb', pinId });

describe('breadboard generator', () => {
  it('creates one uniquely identified connection point per hole', () => {
    for (const [spec, holes] of [
      [TEST_BREADBOARD_830, 830],
      [TEST_BREADBOARD_400, 400],
      [TEST_BREADBOARD_170, 170],
    ] as const) {
      const definition = generateBreadboardDefinition(spec);
      expect(definition.pins).toHaveLength(holes);
      expect(new Set(definition.pins.map((entry) => entry.id)).size).toBe(holes);
      expect(definition.pins.every((entry) => entry.contact === 'breadboard-hole')).toBe(true);
      expect(validateComponentDefinition(definition)).toEqual([]);
    }
  });

  it('puts every hole on the 2.54 mm grid of the top surface', () => {
    const definition = generateBreadboardDefinition(TEST_BREADBOARD_830);
    const byId = new Map(definition.pins.map((entry) => [entry.id, entry.position]));
    expect(byId.get('A1')).toEqual({ x: -78.74, y: 8.5, z: 13.97 });
    expect(byId.get('E1')).toEqual({ x: -78.74, y: 8.5, z: 3.81 });
    expect(byId.get('F1')).toEqual({ x: -78.74, y: 8.5, z: -3.81 });
    expect(byId.get('J63')).toEqual({ x: 78.74, y: 8.5, z: -13.97 });
    // Neighbouring holes of a row are exactly one pitch apart.
    const a1 = byId.get('A1');
    const a2 = byId.get('A2');
    expect((a2?.x ?? 0) - (a1?.x ?? 0)).toBeCloseTo(2.54, 9);
    // Rail holes are aligned with terminal columns and skip one column between groups.
    expect(byId.get('TP1')?.x).toBeCloseTo(byId.get('A3')?.x ?? NaN, 9);
    expect(byId.get('TP5')?.x).toBeCloseTo(byId.get('A7')?.x ?? NaN, 9);
    expect(byId.get('TP6')?.x).toBeCloseTo(byId.get('A9')?.x ?? NaN, 9);
    // Every hole lies inside the body outline.
    for (const entry of definition.pins) {
      expect(Math.abs(entry.position.x)).toBeLessThan(TEST_BREADBOARD_830.body.length / 2 - 1);
      expect(Math.abs(entry.position.z)).toBeLessThan(TEST_BREADBOARD_830.body.width / 2 - 1);
    }
  });

  it('describes terminal strips as explicit connection groups of five holes', () => {
    const layout = generateBreadboardLayout(TEST_BREADBOARD_830);
    const strips = layout.groups.filter((group) => group.id.startsWith('strip-'));
    expect(strips).toHaveLength(126);
    expect(strips.every((group) => group.pinIds.length === 5)).toBe(true);
    expect(layout.groups.find((group) => group.id === 'strip-AE-1')?.pinIds).toEqual(['A1', 'B1', 'C1', 'D1', 'E1']);
    expect(layout.groups.find((group) => group.id === 'strip-FJ-63')?.pinIds).toEqual(['F63', 'G63', 'H63', 'I63', 'J63']);
    // No hole belongs to two groups.
    const seen = new Set<string>();
    for (const group of layout.groups) {
      for (const pinId of group.pinIds) {
        expect(seen.has(pinId)).toBe(false);
        seen.add(pinId);
      }
    }
    expect(seen.size).toBe(830);
  });

  it('supports different rail wiring per model', () => {
    const full = generateBreadboardLayout(TEST_BREADBOARD_830);
    expect(full.groups.filter((group) => group.id.startsWith('rail-')).map((group) => group.id).sort()).toEqual([
      'rail-BN-L',
      'rail-BN-R',
      'rail-BP-L',
      'rail-BP-R',
      'rail-TN-L',
      'rail-TN-R',
      'rail-TP-L',
      'rail-TP-R',
    ]);
    expect(full.links.map((link) => link.id).sort()).toEqual(['bridge-BN', 'bridge-BP', 'bridge-TN', 'bridge-TP']);

    const half = generateBreadboardLayout(TEST_BREADBOARD_400);
    expect(half.groups.filter((group) => group.id.startsWith('rail-')).map((group) => group.id).sort()).toEqual([
      'rail-BN',
      'rail-BP',
      'rail-TN',
      'rail-TP',
    ]);
    expect(half.links).toHaveLength(0);
    expect(half.groups.find((group) => group.id === 'rail-TP')?.pinIds).toHaveLength(25);

    const mini = generateBreadboardLayout(TEST_BREADBOARD_170);
    expect(mini.groups.every((group) => group.id.startsWith('strip-'))).toBe(true);
    expect(mini.groups).toHaveLength(34);

    const permanentlySplit = generateBreadboardLayout({
      ...TEST_BREADBOARD_830,
      id: 'custom.split',
      rails: { ...(TEST_BREADBOARD_830.rails as NonNullable<BreadboardSpec['rails']>), split: 'center' },
    });
    expect(permanentlySplit.links).toHaveLength(0);
    expect(permanentlySplit.groups.find((group) => group.id === 'rail-TP-L')?.pinIds).toHaveLength(25);
  });
});

describe('breadboard connectivity', () => {
  const registry = registryFor(TEST_BREADBOARD_830, TEST_BREADBOARD_400);
  const lookup = registry.lookup;

  it('connects holes only through declared strips', () => {
    const project = boardProject(TEST_BREADBOARD_830.id);
    expect(arePinsConnected(project, lookup, pin('A7'), pin('E7'))).toBe(true);
    expect(arePinsConnected(project, lookup, pin('F7'), pin('J7'))).toBe(true);
    expect(arePinsConnected(project, lookup, pin('E7'), pin('F7'))).toBe(false);
    expect(arePinsConnected(project, lookup, pin('A7'), pin('A8'))).toBe(false);
    expect(arePinsConnected(project, lookup, pin('TP1'), pin('TP25'))).toBe(true);
    expect(arePinsConnected(project, lookup, pin('TP1'), pin('TN1'))).toBe(false);
    expect(arePinsConnected(project, lookup, pin('TP1'), pin('BP1'))).toBe(false);
  });

  it('bridges split rails only while the configurable link is enabled', () => {
    const bridged = boardProject(TEST_BREADBOARD_830.id);
    expect(arePinsConnected(bridged, lookup, pin('TP25'), pin('TP26'))).toBe(true);
    const split = boardProject(TEST_BREADBOARD_830.id, { links: { 'bridge-TP': false } });
    expect(arePinsConnected(split, lookup, pin('TP25'), pin('TP26'))).toBe(false);
    expect(arePinsConnected(split, lookup, pin('TP1'), pin('TP25'))).toBe(true);
    // Other rails keep their default.
    expect(arePinsConnected(split, lookup, pin('BN25'), pin('BN26'))).toBe(true);
  });

  it('is independent of where the board is and how it is turned', () => {
    const transforms = [
      { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
      { position: { x: 412.5, y: 0, z: -96 }, rotation: { x: 0, y: 137, z: 0 } },
      { position: { x: -30, y: 40, z: 12 }, rotation: { x: 20, y: -45, z: 5 } },
    ];
    const definition = registry.require(TEST_BREADBOARD_830.id);
    const a1 = definition.pinById.get('A1');
    const a2 = definition.pinById.get('A2');
    const e1 = definition.pinById.get('E1');
    expect(a1 && a2 && e1).toBeTruthy();
    for (const transform of transforms) {
      const project = boardProject(TEST_BREADBOARD_830.id, { transform });
      expect(arePinsConnected(project, lookup, pin('A1'), pin('E1'))).toBe(true);
      expect(arePinsConnected(project, lookup, pin('A1'), pin('A2'))).toBe(false);
      // Physical insertion positions follow the board rigidly.
      const matrix = composeTransform(transform);
      const worldA1 = new Vector3().copy(a1?.position ?? new Vector3()).applyMatrix4(matrix);
      const worldA2 = new Vector3().copy(a2?.position ?? new Vector3()).applyMatrix4(matrix);
      const worldE1 = new Vector3().copy(e1?.position ?? new Vector3()).applyMatrix4(matrix);
      expect(worldA1.distanceTo(worldA2)).toBeCloseTo(2.54, 6);
      expect(worldA1.distanceTo(worldE1)).toBeCloseTo(10.16, 6);
    }
  });

  it('finds sockets through the spatial grid of the definition', () => {
    const definition = registry.require(TEST_BREADBOARD_830.id);
    expect(definition.socketPins).toHaveLength(830);
    expect(definition.insertionPins).toHaveLength(0);
    const hits = definition.socketGrid?.query(new Vector3(-78.74 + 0.1, 8.5, 13.97 - 0.1), 0.35) ?? [];
    expect(hits.map((entry) => entry.id)).toEqual(['A1']);
    expect(definition.socketGrid?.query(new Vector3(-77.47, 8.5, 12.7), 0.35)).toEqual([]);
  });
});
