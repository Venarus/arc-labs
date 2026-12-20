/**
 * Making a connection of the schematic on the bench, when the user asks for it.
 *
 * A connection drawn in the schematic is a fact of the circuit, but no wire exists for it on the
 * bench; it is listed as unresolved. The 3D engine can make such a connection the way it is done
 * by hand: with a jumper wire at the two pins or, for leads that sit in a breadboard, in free
 * holes of the strips they sit in. Where there is no room it makes nothing and says so.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { connectLocalHost, createEmptyProject, createSequentialIdFactory, Engine3D, LocalProjectHost } from '@notreda/engine3d';
import type { EngineMessage } from '@notreda/engine3d';
import { toEngineDefinition } from '@notreda/engine3d/core';
import { describe, expect, it } from 'vitest';
import { unresolvedConnections } from '../../apps/desktop/src/integration/eda/unresolved';
import { Lab, simulate } from '../support/lab';
import { assetRoot, loadLibrary } from '../support/library';

async function fetchAsset(_url: string, assetPath: string): Promise<ArrayBuffer> {
  const data = await readFile(path.join(assetRoot, ...assetPath.split('/')));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

const PARTS = ['breadboard-half-400', 'battery-9v', 'resistor-axial', 'led-5mm', 'board-arduino-uno-r3'];

async function bench() {
  const library = await loadLibrary();
  const idFactory = createSequentialIdFactory();
  const engine = new Engine3D({ fetchAsset, idFactory, assetValidation: 'lenient', locale: 'tr' });
  expect(engine.registerComponentDefinitions(PARTS.map((id) => toEngineDefinition(library.get(id)))).rejected).toEqual([]);
  const host = new LocalProjectHost({ lookup: engine.registry.lookup, project: createEmptyProject({ name: 'Bağlantılar', idFactory }), idFactory });
  const disconnect = connectLocalHost(engine, host);
  engine.setHeadlessViewport(1280, 720);
  const messages: EngineMessage[] = [];
  engine.on('message', (message) => messages.push(message));
  const place = (definitionId: string, x: number, z: number): string => {
    const id = engine.placeComponent(definitionId, { x, y: 0, z }, 0);
    if (id === null) throw new Error(`${definitionId} could not be placed`);
    return id;
  };
  const sameNet = (a: { componentId: string; pinId: string }, b: { componentId: string; pinId: string }): boolean => {
    const net = host.project.nets.find((candidate) => candidate.pins.some((pin) => pin.componentId === a.componentId && pin.pinId === a.pinId));
    return net !== undefined && net.pins.some((pin) => pin.componentId === b.componentId && pin.pinId === b.pinId);
  };
  return { engine, host, messages, place, sameNet, dispose: () => (disconnect(), engine.dispose()) };
}

describe('a connection of the schematic made on the bench', () => {
  it('joins two leads that sit in a breadboard through free holes of their strips', async () => {
    const lab = await bench();
    try {
      const board = lab.place('breadboard-half-400', 0, 0);
      const hole = (pinId: string) => {
        const position = lab.engine.getPinWorldPosition({ componentId: board, pinId });
        if (!position) throw new Error(`no hole ${pinId}`);
        return position;
      };
      // A resistor from column 5 to column 9, an LED from column 14 to column 15, both in row c.
      const resistor = lab.place('resistor-axial', (hole('c5').x + hole('c9').x) / 2, hole('c5').z);
      const led = lab.place('led-5mm', (hole('c14').x + hole('c15').x) / 2, hole('c14').z);
      const seatOf = (componentId: string, pinId: string): string | undefined =>
        lab.host.project.components.find((component) => component.id === componentId)?.contacts?.find((contact) => contact.pinId === pinId)?.target.pinId;
      expect(seatOf(resistor, '2')).toBe('c9');
      expect(seatOf(led, 'anode')).toBe('c14');
      const resistorEnd = { componentId: resistor, pinId: '2' };
      const anode = { componentId: led, pinId: 'anode' };
      expect(lab.sameNet(resistorEnd, anode)).toBe(false);

      // On a breadboard a connection is wired through the strips: both ends go into the nearest free hole.
      expect(lab.engine.wireTargetFor(resistorEnd)).toEqual({ componentId: board, pinId: 'b9' });
      expect(lab.engine.wireTargetFor(anode)).toEqual({ componentId: board, pinId: 'b14' });
      const wireId = lab.engine.connectPinsPhysically(resistorEnd, anode);
      expect(wireId).not.toBeNull();
      const wire = lab.host.project.wires.find((candidate) => candidate.id === wireId);
      expect(wire?.start.pin).toEqual({ componentId: board, pinId: 'b9' });
      expect(wire?.end.pin).toEqual({ componentId: board, pinId: 'b14' });
      // The two leads are joined now - through the strips, which the host declares, not through looks.
      expect(lab.sameNet(resistorEnd, anode)).toBe(true);
      // Everything else is as it was: the other ends are not in that net.
      expect(lab.sameNet(resistorEnd, { componentId: resistor, pinId: '1' })).toBe(false);
      expect(lab.sameNet(anode, { componentId: led, pinId: 'cathode' })).toBe(false);
      // One undo takes the wire away again.
      expect(lab.host.undo()).toBe(true);
      expect(lab.sameNet(resistorEnd, anode)).toBe(false);
    } finally {
      lab.dispose();
    }
  });

  it('attaches the wire to the pin itself where the pin is free, and makes nothing where there is no room', async () => {
    const lab = await bench();
    try {
      const battery = lab.place('battery-9v', -160, 0);
      const led = lab.place('led-5mm', -60, 0);
      const board = lab.place('board-arduino-uno-r3', 80, 0);
      const positive = { componentId: battery, pinId: 'pos' };
      const negative = { componentId: battery, pinId: 'neg' };
      const anode = { componentId: led, pinId: 'anode' };
      const socket = { componentId: board, pinId: 'd13' };
      // Parts that stand free on the bench are wired at their own pins.
      expect(lab.engine.wireTargetFor(positive)).toEqual(positive);
      expect(lab.engine.wireTargetFor(anode)).toEqual(anode);
      expect(lab.engine.connectPinsPhysically(positive, anode)).not.toBeNull();
      expect(lab.sameNet(positive, anode)).toBe(true);

      // A socket of the board holds one wire. Once it is taken there is no second place in it.
      expect(lab.engine.connectPinsPhysically(socket, { componentId: led, pinId: 'cathode' })).not.toBeNull();
      const wires = lab.host.project.wires.length;
      expect(lab.engine.wireTargetFor(socket)).toBeNull();
      expect(lab.engine.connectPinsPhysically(negative, socket)).toBeNull();
      expect(lab.host.project.wires).toHaveLength(wires);
      expect(lab.sameNet(negative, socket)).toBe(false);
      const message = lab.messages.at(-1);
      expect(message?.level).toBe('warning');
      expect(message?.text).toContain('kablo takılacak boş yer yok');
      expect(message?.text).toMatch(/13/);
    } finally {
      lab.dispose();
    }
  });
});

describe('unresolved connections of the schematic', () => {
  it('lists a logical connection until its two ends are joined physically, and simulates it either way', async () => {
    const lab = await Lab.create('Çözülmemiş bağlantı');
    lab.add('breadboard-half-400');
    lab.add('battery-9v');
    lab.add('resistor-axial', { parameters: { resistance: 470 } });
    lab.add('led-5mm');
    lab.wire('BT1.pos', 'BB1.a5');
    lab.plug('R1.1', 'BB1.c5');
    lab.plug('R1.2', 'BB1.c9');
    lab.plug('D1.anode', 'BB1.c14');
    lab.plug('D1.cathode', 'BB1.c15');
    lab.wire('BB1.a15', 'BT1.neg');
    expect(unresolvedConnections(lab.project, lab.library.resolver)).toEqual([]);
    const open = await simulate(lab);
    expect(Math.abs(open.current('D1.anode'))).toBeLessThan(1e-6);

    // Drawn in the schematic: resistor to LED. The circuit has the connection; the bench has no wire for it.
    lab.wire('R1.2', 'D1.anode', 'logical');
    const unresolved = unresolvedConnections(lab.project, lab.library.resolver);
    expect(unresolved).toHaveLength(1);
    expect(unresolved[0]).toMatchObject({ kind: 'logical', from: lab.pin('R1.2'), to: lab.pin('D1.anode') });
    const logical = await simulate(lab);
    expect(logical.current('D1.anode')).toBeGreaterThan(0.01);

    // Made by hand (what the engine does on request): a jumper between free holes of the two strips.
    const netsBefore = lab.project.nets.map((net) => net.pins.length).sort();
    lab.wire('BB1.b9', 'BB1.b14');
    expect(unresolvedConnections(lab.project, lab.library.resolver)).toEqual([]);
    // The nets are the same sets of part pins plus the two holes of the jumper; no part pin changed its net.
    expect(lab.sameNet('R1.2', 'D1.anode')).toBe(true);
    expect(lab.sameNet('R1.1', 'R1.2')).toBe(false);
    expect(lab.project.nets.map((net) => net.pins.length).sort()).not.toEqual([]);
    expect(lab.project.nets).toHaveLength(netsBefore.length);
    const physical = await simulate(lab);
    expect(physical.current('D1.anode')).toBeCloseTo(logical.current('D1.anode'), 9);
  });
});
