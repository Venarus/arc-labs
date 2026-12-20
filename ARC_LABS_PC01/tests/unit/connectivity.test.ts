import { describe, expect, it } from 'vitest';
import {
  buildConnectivityIndex,
  connectPins,
  describeComponentConnections,
  disconnectPin,
  findNetForPin,
  nextNetName,
  nextReference,
  partitionNet,
  pinKey,
  removeComponent,
  removeWire,
} from '../../src/core/project/connectivity';
import { embeddedDefinitionResolver } from '../../src/core/project/definitions';
import { validateProjectIntegrity } from '../../src/core/validation/projectValidator';
import type { Project } from '../../src/shared/contract/types';
import { AppError } from '../../src/shared/result';
import { breadboardDefinition, instanceOf, pin, projectWithParts, twoPinDefinition } from './helpers';

const connect = (project: Project, a: [string, string], b: [string, string], wireId?: string): Project =>
  connectPins(project, pin(...a), pin(...b), { ...(wireId ? { wireId } : {}), resolver: embeddedDefinitionResolver(project) }).project;

const netOf = (project: Project, componentId: string, pinId: string): string | undefined =>
  findNetForPin(project, pin(componentId, pinId), embeddedDefinitionResolver(project))?.id;

describe('authoritative connectivity model', () => {
  it('creates a net and a wire that reference component and pin ids only', () => {
    const base = projectWithParts(2);
    const result = connectPins(base, pin('c1', 'p2'), pin('c2', 'p1'), { wireId: 'w1', netId: 'n1' });
    expect(result.project.nets).toEqual([{ id: 'n1', name: 'NET1', class: 'signal', pins: [pin('c1', 'p2'), pin('c2', 'p1')] }]);
    expect(result.project.wires).toEqual([{ id: 'w1', netId: 'n1', kind: 'jumper', from: pin('c1', 'p2'), to: pin('c2', 'p1') }]);
    expect(base.nets).toEqual([]);
    expect(validateProjectIntegrity(result.project)).toEqual([]);
  });

  it('extends an existing net instead of creating a second one', () => {
    let project = connect(projectWithParts(3), ['c1', 'p2'], ['c2', 'p1']);
    project = connect(project, ['c2', 'p1'], ['c3', 'p1']);
    expect(project.nets).toHaveLength(1);
    expect(project.nets[0]?.pins).toHaveLength(3);
    expect(project.wires).toHaveLength(2);
  });

  it('merges two nets and keeps ground/power identity over signal nets', () => {
    let project = connect(projectWithParts(4), ['c1', 'p1'], ['c2', 'p1']);
    project = connect(project, ['c3', 'p1'], ['c4', 'p1']);
    const [first, second] = project.nets;
    project = { ...project, nets: [first!, { ...second!, name: 'GND', class: 'ground' }] };
    project = {
      ...project,
      schematic: { ...project.schematic, sheets: project.schematic.sheets.map((sheet) => ({ ...sheet, labels: [{ id: 'l1', netId: first!.id, position: { x: 0, y: 0 } }] })) },
      pcb: { ...project.pcb, traces: [{ id: 't1', netId: first!.id, layerId: 'copper-top', width: 0.25, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }] },
    };
    const merged = connect(project, ['c1', 'p1'], ['c3', 'p1']);
    expect(merged.nets).toHaveLength(1);
    expect(merged.nets[0]).toMatchObject({ id: second!.id, name: 'GND', class: 'ground' });
    expect(merged.nets[0]?.pins).toHaveLength(4);
    expect(new Set(merged.wires.map((wire) => wire.netId))).toEqual(new Set([second!.id]));
    expect(merged.schematic.sheets[0]?.labels[0]?.netId).toBe(second!.id);
    expect(merged.pcb.traces[0]?.netId).toBe(second!.id);
    expect(validateProjectIntegrity(merged)).toEqual([]);
  });

  it('rejects impossible connections without changing the document', () => {
    const base = projectWithParts(2);
    const resolver = embeddedDefinitionResolver(base);
    expect(() => connectPins(base, pin('c1', 'p1'), pin('c1', 'p1'))).toThrow(AppError);
    expect(() => connectPins(base, pin('c1', 'p1'), pin('missing', 'p1'))).toThrow(/Unknown component/);
    expect(() => connectPins(base, pin('c1', 'p1'), pin('c2', 'nope'), { resolver })).toThrow(/no pin/);
    const once = connectPins(base, pin('c1', 'p1'), pin('c2', 'p1'), { wireId: 'w1' }).project;
    expect(() => connectPins(once, pin('c1', 'p2'), pin('c2', 'p2'), { wireId: 'w1' })).toThrow(/already in use/);
  });

  it('splits a net when the bridging wire is removed', () => {
    let project = projectWithParts(4);
    project = connect(project, ['c1', 'p1'], ['c2', 'p1'], 'w12');
    project = connect(project, ['c2', 'p1'], ['c3', 'p1'], 'w23');
    project = connect(project, ['c3', 'p1'], ['c4', 'p1'], 'w34');
    const original = project.nets[0]!.id;
    const split = removeWire(project, 'w23');
    expect(split.nets).toHaveLength(2);
    expect(netOf(split, 'c1', 'p1')).toBe(original);
    expect(netOf(split, 'c2', 'p1')).toBe(original);
    expect(netOf(split, 'c3', 'p1')).not.toBe(original);
    expect(netOf(split, 'c3', 'p1')).toBe(netOf(split, 'c4', 'p1'));
    expect(split.wires.find((wire) => wire.id === 'w34')?.netId).toBe(netOf(split, 'c4', 'p1'));
    expect(validateProjectIntegrity(split)).toEqual([]);
  });

  it('drops isolated pins and deletes the net with its last wire', () => {
    let project = connect(projectWithParts(3), ['c1', 'p1'], ['c2', 'p1'], 'w1');
    project = connect(project, ['c2', 'p1'], ['c3', 'p1'], 'w2');
    const trimmed = removeWire(project, 'w2');
    expect(trimmed.nets[0]?.pins.map(pinKey)).toEqual(['c1#p1', 'c2#p1']);
    const empty = removeWire(trimmed, 'w1');
    expect(empty.nets).toEqual([]);
    expect(empty.wires).toEqual([]);
    expect(() => removeWire(empty, 'w1')).toThrow(/Unknown wire/);
  });

  it('disconnects a single pin from a star net', () => {
    let project = projectWithParts(4);
    for (const other of ['c2', 'c3', 'c4']) project = connect(project, ['c1', 'p1'], [other, 'p1']);
    const detached = disconnectPin(project, pin('c3', 'p1'));
    expect(detached.nets[0]?.pins.map(pinKey).sort()).toEqual(['c1#p1', 'c2#p1', 'c4#p1']);
    expect(detached.wires).toHaveLength(2);
    expect(disconnectPin(detached, pin('c3', 'p1'))).toBe(detached);
    expect(validateProjectIntegrity(detached)).toEqual([]);
  });

  it('removes a component together with its wires, symbols and footprints', () => {
    let project = connect(projectWithParts(3), ['c1', 'p2'], ['c2', 'p1']);
    project = connect(project, ['c2', 'p2'], ['c3', 'p1']);
    project = {
      ...project,
      schematic: { ...project.schematic, sheets: project.schematic.sheets.map((sheet) => ({ ...sheet, symbols: [{ id: 's2', componentId: 'c2', position: { x: 1, y: 1 }, rotation: 0 }] })) },
      pcb: { ...project.pcb, footprints: [{ id: 'f2', componentId: 'c2', position: { x: 0, y: 0 }, rotation: 0, side: 'top' }] },
    };
    const removed = removeComponent(project, 'c2');
    expect(removed.components.map((component) => component.id)).toEqual(['c1', 'c3']);
    expect(removed.nets).toEqual([]);
    expect(removed.wires).toEqual([]);
    expect(removed.schematic.sheets[0]?.symbols).toEqual([]);
    expect(removed.pcb.footprints).toEqual([]);
    expect(validateProjectIntegrity(removed)).toEqual([]);
    expect(() => removeComponent(removed, 'c2')).toThrow(/Unknown component/);
  });

  it('honours internal connections of a breadboard', () => {
    const board = breadboardDefinition(3);
    const part = twoPinDefinition();
    let project = projectWithParts(0);
    project = {
      ...project,
      definitions: [part, board],
      components: [instanceOf(board, 'bb', 'BB1'), instanceOf(part, 'r1', 'X1'), instanceOf(part, 'd1', 'X2')],
    };
    const contact = (current: Project, a: [string, string], b: [string, string], wireId: string): Project =>
      connectPins(current, pin(...a), pin(...b), { kind: 'contact', wireId, resolver: embeddedDefinitionResolver(current) }).project;

    // Two leads plugged into the same strip share one net although no wire joins them directly.
    project = contact(project, ['r1', 'p1'], ['bb', 'A1'], 'k1');
    project = contact(project, ['d1', 'p1'], ['bb', 'C1'], 'k2');
    expect(project.nets).toHaveLength(1);
    expect(netOf(project, 'bb', 'E1')).toBe(project.nets[0]?.id);
    expect(netOf(project, 'bb', 'A2')).toBeUndefined();
    expect(validateProjectIntegrity(project)).toEqual([]);

    // A jumper between two strips merges them; removing it separates them again.
    project = contact(project, ['r1', 'p2'], ['bb', 'B2'], 'k3');
    expect(project.nets).toHaveLength(2);
    const joined = connectPins(project, pin('bb', 'E1'), pin('bb', 'E2'), { wireId: 'j1', resolver: embeddedDefinitionResolver(project) }).project;
    expect(joined.nets).toHaveLength(1);
    const separated = removeWire(joined, 'j1', embeddedDefinitionResolver(joined));
    expect(separated.nets).toHaveLength(2);
    expect(netOf(separated, 'r1', 'p1')).toBe(netOf(separated, 'd1', 'p1'));
    expect(netOf(separated, 'r1', 'p2')).not.toBe(netOf(separated, 'r1', 'p1'));
    expect(validateProjectIntegrity(separated).filter((issue) => issue.severity === 'error')).toEqual([]);

    // Unplugging the diode leaves the resistor on the strip.
    const unplugged = removeWire(separated, 'k2', embeddedDefinitionResolver(separated));
    expect(netOf(unplugged, 'd1', 'p1')).toBeUndefined();
  });

  it('describes the connections of a component for the properties panel', () => {
    let project = connect(projectWithParts(3), ['c1', 'p2'], ['c2', 'p1'], 'w1');
    project = connect(project, ['c2', 'p1'], ['c3', 'p1'], 'w2');
    const [first, second] = describeComponentConnections(project, 'c2', ['p1', 'p2']);
    expect(first?.net?.name).toBe('NET1');
    expect(first?.peers.map(pinKey)).toEqual(['c1#p2', 'c3#p1']);
    expect(second?.net).toBeUndefined();
    expect(second?.wires).toEqual([]);
  });

  it('names nets and references deterministically', () => {
    const project = projectWithParts(3);
    expect(nextNetName([])).toBe('NET1');
    expect(nextNetName([{ id: 'a', name: 'NET7', class: 'signal', pins: [] }, { id: 'b', name: 'VCC', class: 'power', pins: [] }])).toBe('NET8');
    expect(nextReference(project.components, 'X')).toBe('X4');
    expect(nextReference(project.components, 'R')).toBe('R1');
  });

  it('caches the lookup index per immutable document', () => {
    const project = connect(projectWithParts(2), ['c1', 'p1'], ['c2', 'p1']);
    expect(buildConnectivityIndex(project)).toBe(buildConnectivityIndex(project));
    expect(partitionNet(project, project.nets[0]!)).toHaveLength(1);
  });

  it('keeps every invariant under 400 random connect/disconnect operations', () => {
    let seed = 20261202;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    let project = projectWithParts(12);
    const pins = project.components.flatMap((component) => [pin(component.id, 'p1'), pin(component.id, 'p2')]);
    for (let step = 0; step < 400; step += 1) {
      const roll = random();
      try {
        if (roll < 0.55) project = connectPins(project, pick(pins), pick(pins)).project;
        else if (roll < 0.85 && project.wires.length > 0) project = removeWire(project, pick(project.wires).id);
        else if (roll < 0.95) project = disconnectPin(project, pick(pins));
        else if (project.components.length > 6) project = removeComponent(project, pick(project.components).id);
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
      }
      const issues = validateProjectIntegrity(project);
      expect(issues, `step ${step}: ${JSON.stringify(issues[0])}`).toEqual([]);
      expect(project.nets.every((net) => net.pins.length >= 2)).toBe(true);
    }
    expect(project.wires.length).toBeGreaterThan(0);
  });
});
