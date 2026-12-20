import { describe, expect, it } from 'vitest';

import {
  buildNets, createComponentInstance, distance, findTiePointPin, pinReference, resolveConnectionPoint,
  suggestBreadboardConnections, type ComponentDefinition, type ComponentInstance, type PinReference, type Transform3D,
} from '../src/index.js';
import { definitionOf, readJson } from './helpers.js';

interface Fixture {
  name: string;
  breadboard: string;
  component: string;
  instanceId: string;
  transform: Transform3D;
  partTransforms?: Record<string, Transform3D>;
  connections: { pin: string; connectionPoint: string; tiePoint: string; breadboardPin: string }[];
  maxResidualMm: number;
}
interface FixtureFile {
  toleranceMm: number;
  breadboardInstance: { id: string; transform: Transform3D };
  exampleCircuit: { breadboard: string; fixtures: Fixture[]; expectedNets: string[][] };
  alignmentFixtures: Fixture[];
}

const fixtures = readJson<FixtureFile>('tests/fixtures/breadboard_alignment.json');
const everyFixture = [...fixtures.exampleCircuit.fixtures, ...fixtures.alignmentFixtures];

function instanceOf(fixture: Fixture, definition: ComponentDefinition): ComponentInstance {
  return { ...createComponentInstance(definition, fixture.instanceId, fixture.transform), partTransforms: fixture.partTransforms };
}

describe('breadboard hizalama düzenekleri', () => {
  it('direnç, LED, entegre, buton, atlama kablosu ve kart pinleri deliklere oturur', () => {
    expect(everyFixture.map((fixture) => fixture.name)).toEqual(expect.arrayContaining(
      ['resistor', 'led', 'ic-dip8', 'push-button', 'jumper-supply', 'pico', 'nano']));
    for (const fixture of everyFixture) {
      const board = definitionOf(fixture.breadboard);
      const definition = definitionOf(fixture.component);
      for (const connection of fixture.connections) {
        const hole = resolveConnectionPoint(board, connection.breadboardPin, connection.tiePoint, fixtures.breadboardInstance.transform);
        const pin = resolveConnectionPoint(definition, connection.pin, connection.connectionPoint, fixture.transform, fixture.partTransforms);
        expect(distance(pin.position, hole.position), `${fixture.name} ${connection.pin} -> ${connection.tiePoint}`)
          .toBeLessThanOrEqual(fixtures.toleranceMm);
        // a male contact points into the hole, the hole opens towards the contact
        expect(pin.direction[1]).toBeCloseTo(-1, 5);
        expect(hole.direction[1]).toBeCloseTo(1, 5);
        expect(findTiePointPin(board, connection.tiePoint).id).toBe(connection.breadboardPin);
      }
    }
  });

  it('konumdan önerilen bağlantılar açık atamalarla aynıdır', () => {
    for (const fixture of everyFixture) {
      const boardDefinition = definitionOf(fixture.breadboard);
      const definition = definitionOf(fixture.component);
      const suggestions = suggestBreadboardConnections(
        { instance: instanceOf(fixture, definition), definition },
        { instance: { ...createComponentInstance(boardDefinition, 'BB1', fixtures.breadboardInstance.transform) }, definition: boardDefinition });
      const expected = fixture.connections.map((connection) => `${connection.pin}/${connection.connectionPoint}>${connection.tiePoint}`).sort();
      const actual = suggestions.map((item) => `${item.component.pinId}/${item.component.connectionPointId}>${item.breadboard.connectionPointId}`).sort();
      expect(actual, fixture.name).toEqual(expected);
    }
  });

  it('entegre orta kanalı aşar ve iki sıra ayrı şeritlerde kalır', () => {
    const fixture = everyFixture.find((item) => item.name === 'ic-dip8');
    expect(fixture).toBeDefined();
    const strips = new Set(fixture?.connections.map((connection) => connection.breadboardPin));
    expect(strips.size).toBe(8);
    expect([...strips].filter((strip) => strip.endsWith('_ae'))).toHaveLength(4);
  });
});

describe('açık başvurularla ağ (net) çıkarımı', () => {
  it('örnek LED devresinde beklenen üç ağı üretir', () => {
    const board = definitionOf(fixtures.exampleCircuit.breadboard);
    const instances = [{ instance: createComponentInstance(board, 'BB1', fixtures.breadboardInstance.transform), definition: board }];
    const connections: [PinReference, PinReference][] = [];
    for (const fixture of fixtures.exampleCircuit.fixtures) {
      const definition = definitionOf(fixture.component);
      instances.push({ instance: instanceOf(fixture, definition), definition });
      for (const connection of fixture.connections) {
        connections.push([
          pinReference(fixture.instanceId, connection.pin, connection.connectionPoint),
          pinReference('BB1', connection.breadboardPin, connection.tiePoint),
        ]);
      }
    }
    const nets = buildNets(connections, instances).map((net) => net.pins.map((pin) => `${pin.componentInstanceId}:${pin.pinId}`).sort());
    const sorted = (list: string[][]): string[] => list.map((net) => net.join(',')).sort();
    expect(sorted(nets)).toEqual(sorted(fixtures.exampleCircuit.expectedNets));
  });

  it('komşu ama farklı şeritteki delikleri birleştirmez', () => {
    const board = definitionOf('breadboard-half-400');
    expect(findTiePointPin(board, 'e5').id).not.toBe(findTiePointPin(board, 'f5').id);
    expect(findTiePointPin(board, 'a5').id).not.toBe(findTiePointPin(board, 'a6').id);
    expect(findTiePointPin(board, 'a5').id).toBe(findTiePointPin(board, 'e5').id);
    expect(findTiePointPin(board, 'tp1').id).toBe(findTiePointPin(board, 'tp25').id);
    expect(findTiePointPin(board, 'tp1').id).not.toBe(findTiePointPin(board, 'tn1').id);
    const full = definitionOf('breadboard-full-830');
    expect(full.pins).toHaveLength(63 * 2 + 4);
    expect(full.pins.reduce((total, pin) => total + pin.connectionPoints.length, 0)).toBe(830);
    expect(definitionOf('breadboard-mini-170').pins.every((pin) => pin.connectionPoints.length === 5)).toBe(true);
  });
});
