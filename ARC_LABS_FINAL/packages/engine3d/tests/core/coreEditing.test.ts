import type { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENGINE3D_MODULE_ID } from '../../src/integration/core/hostTypes';
import type { CoreProject } from '../../src/integration/core/hostTypes';
import { readProjectExtension } from '../../src/integration/core/extension';
import type { PinReference, Vec3 } from '../../src/shared/contract';
import { column830, DEF, rowZ } from '../helpers/workspace';
import {
  connectIn,
  CORE_AVAILABLE,
  createCoreWorkspace,
  dragInWorld,
  loadCore,
  lookFromAbove,
  placeIn,
  testLibrary,
} from './coreHost';
import type { CoreSources, CoreWorkspace } from './coreHost';

/**
 * CROSS-MODULE TESTS, part 2: editing an existing circuit. As in coreIntegration.test.ts the
 * project is owned by the real session of @notreda/core; every edit made in the engine
 * arrives there as a command and comes back as a new document.
 */

let workspace: CoreWorkspace | null = null;

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

interface Circuit {
  breadboard: string;
  arduino: string;
  resistor: string;
  led: string;
  wireSignal: string;
  wireGround: string;
}

async function setup(options: Parameters<typeof createCoreWorkspace>[1] = {}): Promise<{ core: CoreSources; ws: CoreWorkspace; circuit: Circuit }> {
  const core = await loadCore();
  const ws = createCoreWorkspace(core, options);
  workspace = ws;
  lookFromAbove(ws.engine);
  const breadboard = placeIn(ws, DEF.breadboard830, 0, 0);
  const arduino = placeIn(ws, DEF.arduino, 0, -80.01);
  const resistor = placeIn(ws, DEF.resistor, column830(12), rowZ('A'));
  const led = placeIn(ws, DEF.ledRed, (column830(10) + column830(11)) / 2, rowZ('D'));
  const wireSignal = connectIn(ws, { componentId: arduino, pinId: 'D13' }, { componentId: breadboard, pinId: 'C14' });
  const wireGround = connectIn(ws, { componentId: breadboard, pinId: 'C11' }, { componentId: arduino, pinId: 'GND1' });
  return { core, ws, circuit: { breadboard, arduino, resistor, led, wireSignal, wireGround } };
}

function expectClean(ws: CoreWorkspace): void {
  const report = ws.validate();
  expect(report.schemaIssues).toEqual([]);
  expect(report.integrityIssues).toEqual([]);
  expect(report.loadable).toBe(true);
}

function hole(ws: CoreWorkspace, pin: PinReference): Vec3 {
  const position = ws.engine.getPinWorldPosition(pin);
  if (!position) {
    throw new Error(`No such pin ${pin.pinId}`);
  }
  return position;
}

function seatsOf(ws: CoreWorkspace, reference: string): string[] {
  const component = ws.component(reference);
  return ws
    .wires('contact')
    .filter((wire) => wire.from.componentId === component.id && wire.to.componentId !== component.id)
    .map((wire) => `${wire.from.pinId}>${ws.componentById(wire.to.componentId).reference}.${wire.to.pinId}`);
}

/** True when the core has the two pins in one net. */
function common(ws: CoreWorkspace, a: PinReference, b: PinReference): boolean {
  const net = ws.document().nets.find((entry) => entry.pins.some((member) => member.componentId === a.componentId && member.pinId === a.pinId));
  return net !== undefined && net.pins.some((member) => member.componentId === b.componentId && member.pinId === b.pinId);
}

const lastMessage = (ws: CoreWorkspace): string => {
  const message = ws.messages[ws.messages.length - 1];
  return message ? `${message.level}:${message.code ?? message.key}` : 'none';
};

describe.skipIf(!CORE_AVAILABLE)('moving and rotating components', () => {
  it('re-seats a component that is dragged to other holes, as one undo step', async () => {
    const { ws, circuit } = await setup();
    const steps = ws.session.getHistoryDepth().undo;
    const from = ws.component('R1').transform.position;
    // Ten columns to the right along row A.
    dragInWorld(ws.engine, from, { x: from.x + 10 * 2.54, y: from.y, z: from.z });

    expect(ws.component('R1').transform.position.x).toBeCloseTo(column830(22), 4);
    expect(seatsOf(ws, 'R1')).toEqual(['1>BB1.A20', '2>BB1.A24']);
    expect(ws.session.getHistoryDepth().undo).toBe(steps + 1);
    expect(ws.session.getState().undoLabel).toBe('Bileşenleri taşı');
    // The resistor left the strips of the LED and of the signal wire.
    expect(ws.netOf({ componentId: circuit.resistor, pinId: '1' })).toEqual(['BB1.A20', 'R1.1']);
    expect(ws.netOf({ componentId: circuit.resistor, pinId: '2' })).toEqual(['BB1.A24', 'R1.2']);
    expect(common(ws, { componentId: circuit.led, pinId: 'A' }, { componentId: circuit.resistor, pinId: '1' })).toBe(false);
    expect(common(ws, { componentId: circuit.arduino, pinId: 'D13' }, { componentId: circuit.resistor, pinId: '2' })).toBe(false);
    expect(common(ws, { componentId: circuit.led, pinId: 'A' }, { componentId: circuit.breadboard, pinId: 'D10' })).toBe(true);
    expect(ws.engine.getProject().components.find((component) => component.id === circuit.resistor)?.contacts).toEqual([
      { pinId: '1', target: { componentId: circuit.breadboard, pinId: 'A20' } },
      { pinId: '2', target: { componentId: circuit.breadboard, pinId: 'A24' } },
    ]);
    expectClean(ws);

    ws.engine.undo();
    expect(seatsOf(ws, 'R1')).toEqual(['1>BB1.A10', '2>BB1.A14']);
    expect(ws.netOf({ componentId: circuit.resistor, pinId: '1' })).toEqual(['BB1.A10', 'BB1.D10', 'D1.A', 'R1.1']);
    expectClean(ws);
  });

  it('shows the nets exactly as the core lists them', async () => {
    const { ws, circuit } = await setup();
    const from = ws.component('R1').transform.position;
    dragInWorld(ws.engine, from, { x: from.x + 10 * 2.54, y: from.y, z: from.z });
    // An observation about the core (code of PC 1 as of contract 1.0.0), not a requirement of
    // the engine: after the resistor left hole A10 the core may still list that hole in the
    // net of its strip. That is electrically true - A10 and D10 are one strip - and the engine
    // does not second-guess it. Whatever the core lists is what the 3D view shows.
    const net = ws.netOf({ componentId: circuit.led, pinId: 'A' }) ?? [];
    expect(net).toEqual(expect.arrayContaining(['BB1.D10', 'D1.A']));
    expect(net).not.toContain('R1.1');
    expect(ws.engine.getProject().nets).toBe(ws.document().nets);
    const shown = ws.engine.getProjectIndex().netOfPin({ componentId: circuit.led, pinId: 'A' });
    expect(shown).toBe(ws.document().nets.find((entry) => entry.pins.some((member) => member.componentId === circuit.led && member.pinId === 'A')));
  });

  it('pulls a component off the board: its seats end, the wires of the core follow', async () => {
    const { ws, circuit } = await setup();
    const from = ws.component('D1').transform.position;
    dragInWorld(ws.engine, from, { x: 60, y: 0, z: 70 });
    expect(seatsOf(ws, 'D1')).toEqual([]);
    expect(ws.component('D1').transform.position.y).toBeLessThan(8.5);
    expect(ws.netOf({ componentId: circuit.led, pinId: 'A' })).toBeNull();
    expect(ws.netOf({ componentId: circuit.led, pinId: 'K' })).toBeNull();
    // The ground wire still ends in hole C11 of the board.
    expect(common(ws, { componentId: circuit.breadboard, pinId: 'C11' }, { componentId: circuit.arduino, pinId: 'GND1' })).toBe(true);
    expectClean(ws);
  });

  it('moves a board with everything plugged into it in a single command batch', async () => {
    const { ws, circuit } = await setup();
    const before = ws.document();
    const steps = ws.session.getHistoryDepth().undo;
    const grab = hole(ws, { componentId: circuit.breadboard, pinId: 'J55' });
    dragInWorld(ws.engine, grab, { x: grab.x + 5.08, y: grab.y, z: grab.z + 10.16 });

    expect(ws.session.getHistoryDepth().undo).toBe(steps + 1);
    for (const reference of ['BB1', 'R1', 'D1']) {
      const was = before.components.find((component) => component.reference === reference)?.transform.position as Vec3;
      const now = ws.component(reference).transform.position;
      expect(now.x - was.x).toBeCloseTo(5.08, 3);
      expect(now.z - was.z).toBeCloseTo(10.16, 3);
    }
    // The Arduino is not plugged into the board and stays.
    expect(ws.component('U1').transform).toBe(before.components[1]?.transform);
    // Seats, wires and nets are untouched: the same objects as before.
    expect(ws.document().wires).toBe(before.wires);
    expect(ws.document().nets).toBe(before.nets);
    expect(ws.engine.getProject().wires).toHaveLength(2);
    expectClean(ws);
  });

  it('rotates the selection and writes the angle about the vertical axis unchanged', async () => {
    const { ws, circuit } = await setup();
    ws.engine.setSelection({ components: [circuit.arduino], wires: [] });
    expect(ws.engine.rotateSelection(90)).toBe(true);
    expect(ws.component('U1').transform.rotation).toEqual({ x: 0, y: 90, z: 0 });
    expect(ws.engine.getProject().components[1]?.transform.rotation).toEqual({ x: 0, y: 90, z: 0 });
    expect(ws.session.getState().undoLabel).toBe('Bileşenleri döndür');
    expectClean(ws);
  });

  it('rejects a move the engine does not allow before the core hears of it', async () => {
    const { ws } = await setup();
    const document = ws.document();
    const capacitor = placeIn(ws, DEF.capacitor, 0, 60.96);
    const placed = ws.document();
    expect(placed).not.toBe(document);
    dragInWorld(ws.engine, ws.componentById(capacitor).transform.position, ws.component('U1').transform.position);
    expect(ws.document()).toBe(placed);
    expect(lastMessage(ws)).toBe('warning:PLACEMENT_COLLISION');
  });
});

describe.skipIf(!CORE_AVAILABLE)('placing with the pointer, duplicating and deleting', () => {
  it('places a library component where the user clicks, after the host asked for placement', async () => {
    const { ws, circuit } = await setup();
    ws.bridge.beginPlacement(DEF.button);
    expect(ws.engine.interaction.getPlacementDefinitionId()).toBe(DEF.button);
    const target = { x: column830(40), y: 8.5, z: 0 };
    const pointer = ws.engine.pointerAt(ws.engine.worldToViewport(target).x, ws.engine.worldToViewport(target).y);
    ws.engine.interaction.pointerMove(pointer);
    ws.engine.interaction.pointerDown(pointer);
    ws.engine.interaction.pointerUp(pointer);

    const button = ws.component('SW1');
    expect(button.definitionId).toBe(DEF.button);
    expect(seatsOf(ws, 'SW1')).toEqual(['1>BB1.E39', '2>BB1.F39', '3>BB1.E41', '4>BB1.F41']);
    // The new component is selected in the engine and in the shared selection of the core.
    expect(ws.engine.getSelection()).toEqual({ components: [button.id], wires: [] });
    expect(ws.context.selection.get()).toEqual({ kind: 'component', id: button.id });
    expect(ws.document().definitions?.some((definition) => definition.id === DEF.button)).toBe(true);
    expect(circuit.breadboard).toBe(ws.component('BB1').id);
    expectClean(ws);
  });

  it('places a component dragged in from the library of the host where it is dropped', async () => {
    const { ws } = await setup();
    const before = ws.document().components.length;
    expect(ws.bridge.beginDragPlacement(DEF.button)).toBe(true);
    expect(ws.engine.interaction.getPlacementDefinitionId()).toBe(DEF.button);
    const target = { x: column830(40), y: 8.5, z: 0 };
    const pointer = ws.engine.pointerAt(ws.engine.worldToViewport(target).x, ws.engine.worldToViewport(target).y);
    // The drag moves over the view and ends with a drop: the same placement as a click.
    ws.engine.interaction.externalDragMove(pointer);
    expect(ws.engine.interaction.externalDrop(pointer)).not.toBeNull();
    ws.bridge.endDragPlacement();

    const button = ws.component('SW1');
    expect(button.definitionId).toBe(DEF.button);
    expect(seatsOf(ws, 'SW1')).toEqual(['1>BB1.E39', '2>BB1.F39', '3>BB1.E41', '4>BB1.F41']);
    expect(ws.context.selection.get()).toEqual({ kind: 'component', id: button.id });
    expect(ws.document().components).toHaveLength(before + 1);
    expectClean(ws);

    // A drag that ends anywhere else places nothing and leaves no operation behind.
    expect(ws.bridge.beginDragPlacement(DEF.resistor)).toBe(true);
    ws.bridge.endDragPlacement();
    expect(ws.engine.interaction.getOperationKind()).toBeNull();
    expect(ws.document().components).toHaveLength(before + 1);
    // What cannot be placed is not dragged at all.
    expect(ws.bridge.beginDragPlacement('unknown.part')).toBe(false);
    expect(ws.engine.interaction.getOperationKind()).toBeNull();
  });

  it('refuses to start placing a definition the host does not know, so the host can react', async () => {
    const { ws } = await setup();
    expect(() => ws.bridge.beginPlacement('unknown.part')).toThrow('Bileşen tanımı bulunamadı: unknown.part.');
    expect(ws.engine.interaction.getOperationKind()).toBeNull();
  });

  it('duplicates components with their wires under new IDs and free references', async () => {
    const { ws, circuit } = await setup();
    const extra = placeIn(ws, DEF.resistor, 30, 70);
    const other = placeIn(ws, DEF.ledGreen, 60, 70);
    const wire = connectIn(ws, { componentId: extra, pinId: '2' }, { componentId: other, pinId: 'A' });
    ws.engine.setSelection({ components: [extra, other], wires: [] });
    const steps = ws.session.getHistoryDepth().undo;
    expect(ws.engine.duplicateSelection()).toBe(true);

    expect(ws.session.getHistoryDepth().undo).toBe(steps + 1);
    expect(ws.document().components.map((component) => component.reference)).toEqual(['BB1', 'U1', 'R1', 'D1', 'R2', 'D2', 'R3', 'D3']);
    const copies = ws.wires('jumper').filter((entry) => ![circuit.wireSignal, circuit.wireGround, wire].includes(entry.id));
    expect(copies).toHaveLength(1);
    expect(copies[0]?.from).toEqual({ componentId: ws.component('R3').id, pinId: '2' });
    expect(copies[0]?.to).toEqual({ componentId: ws.component('D3').id, pinId: 'A' });
    expect(ws.component('R3').parameters).toEqual(ws.component('R2').parameters);
    expectClean(ws);
  });

  it('deletes a multi-selection as one command batch and one undo step', async () => {
    const { ws, circuit } = await setup();
    ws.engine.setSelection({ components: [circuit.resistor, circuit.led], wires: [circuit.wireGround] });
    // Several objects selected in 3D: the shared selection can only say "nothing".
    expect(ws.context.selection.get()).toBeNull();
    const steps = ws.session.getHistoryDepth().undo;
    expect(ws.engine.deleteSelection()).toBe(true);

    expect(ws.session.getHistoryDepth().undo).toBe(steps + 1);
    expect(ws.document().components.map((component) => component.reference)).toEqual(['BB1', 'U1']);
    expect(ws.wires('jumper').map((wire) => wire.id)).toEqual([circuit.wireSignal]);
    // Only the bridges of the board are left of the contact wires.
    expect(ws.wires('contact')).toHaveLength(4);
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [] });
    expect(common(ws, { componentId: circuit.arduino, pinId: 'D13' }, { componentId: circuit.breadboard, pinId: 'C14' })).toBe(true);
    expect(ws.document().nets.flatMap((entry) => entry.pins).some((member) => member.componentId === circuit.resistor)).toBe(false);
    expectClean(ws);

    ws.engine.undo();
    expect(ws.document().components).toHaveLength(4);
    expect(ws.wires('jumper')).toHaveLength(2);
    expect(ws.wires('contact')).toHaveLength(8);
    expectClean(ws);
  });

  it('deletes a board: the core removes every seat in it and every wire on it', async () => {
    const { ws, circuit } = await setup();
    ws.engine.setSelection({ components: [circuit.breadboard], wires: [] });
    expect(ws.engine.deleteSelection()).toBe(true);
    expect(ws.document().components.map((component) => component.reference)).toEqual(['U1', 'R1', 'D1']);
    expect(ws.document().wires).toEqual([]);
    expect(ws.document().nets).toEqual([]);
    const scene = ws.engine.getProject();
    expect(scene.wires).toEqual([]);
    expect(scene.components.every((component) => component.contacts === undefined)).toBe(true);
    expectClean(ws);
  });
});

describe.skipIf(!CORE_AVAILABLE)('editing wires', () => {
  it('recolours the selected wire with wire/update', async () => {
    const { ws, circuit } = await setup();
    ws.engine.setSelection({ components: [], wires: [circuit.wireSignal] });
    expect(ws.context.selection.get()).toEqual({ kind: 'wire', id: circuit.wireSignal });
    expect(ws.engine.setWireColor('#d0312d')).toBe(true);
    expect(ws.wires('jumper')[0]?.color).toBe('#d0312d');
    expect(ws.engine.getProject().wires[0]?.color).toBe('#d0312d');
    expect(ws.session.getState().undoLabel).toBe('Kablo rengini değiştir');
    expect(ws.document().extensions).toBeUndefined();
  });

  it('stores routing points as the path of the wire and slack in the engine extension', async () => {
    const { ws, circuit } = await setup();
    expect(ws.engine.interaction.insertRoutePoint(circuit.wireSignal, 0, { x: 5, y: 30, z: -30 })).toBe(true);
    expect(ws.wires('jumper')[0]?.path).toEqual([{ x: 5, y: 30, z: -30 }]);
    expect(ws.document().extensions).toBeUndefined();

    expect(ws.engine.setWireCurvature(circuit.wireSignal, 0.9)).toBe(true);
    expect(ws.document().extensions).toEqual({
      [ENGINE3D_MODULE_ID]: { formatVersion: '1.0.0', wires: { [circuit.wireSignal]: { curvature: 0.9 } } },
    });
    expect(ws.engine.getProject().wires[0]?.route).toEqual({ points: [{ x: 5, y: 30, z: -30 }], curvature: 0.9 });
    // The wire of the core did not change for the slack: same object as before.
    const wireBefore = ws.wires('jumper')[0];
    expect(ws.engine.setWireCurvature(circuit.wireSignal, 0.45)).toBe(true);
    expect(ws.wires('jumper')[0]).toBe(wireBefore);
    expect(ws.document().extensions).toBeUndefined();

    expect(ws.engine.interaction.removeRoutePoint(circuit.wireSignal, 0)).toBe(true);
    expect(ws.wires('jumper')[0]?.path).toBeUndefined();
    expectClean(ws);
  });

  it('takes a wire out of the connectivity when an end is pulled off, and keeps it on the bench', async () => {
    const { ws, circuit } = await setup();
    expect(ws.netOf({ componentId: circuit.arduino, pinId: 'GND1' })).toEqual(['BB1.C11', 'BB1.D11', 'D1.K', 'U1.GND1']);
    expect(ws.engine.disconnectWireEnd(circuit.wireGround, 'end')).toBe(true);

    // For the core the wire no longer exists: it connects nothing.
    expect(ws.wires('jumper').map((wire) => wire.id)).toEqual([circuit.wireSignal]);
    expect(ws.netOf({ componentId: circuit.arduino, pinId: 'GND1' })).toBeNull();
    expect(common(ws, { componentId: circuit.led, pinId: 'K' }, { componentId: circuit.breadboard, pinId: 'D11' })).toBe(true);
    expect(common(ws, { componentId: circuit.led, pinId: 'K' }, { componentId: circuit.arduino, pinId: 'GND1' })).toBe(false);
    // For the engine it is still there, with a free end.
    const loose = ws.engine.getProject().wires.find((wire) => wire.id === circuit.wireGround);
    expect(loose?.start.pin).toEqual({ componentId: circuit.breadboard, pinId: 'C11' });
    expect(loose?.end.pin).toBeNull();
    expect(loose?.netId).toBeNull();
    expect(readProjectExtension(ws.document()).looseWires?.map((wire) => wire.id)).toEqual([circuit.wireGround]);
    expect(ws.session.getState().undoLabel).toBe('Kablo ucunu ayır');
    expectClean(ws);
  });

  it('makes a loose wire a connection again when its free end is dragged onto a pin', async () => {
    const { ws, circuit } = await setup();
    ws.engine.disconnectWireEnd(circuit.wireGround, 'end');
    ws.engine.setSelection({ components: [], wires: [circuit.wireGround] });
    const tip = ws.engine.debug.scene.wires.getEndTip(circuit.wireGround, 'end') as Vector3;
    dragInWorld(ws.engine, tip, hole(ws, { componentId: circuit.arduino, pinId: 'GND2' }));

    const wire = ws.wires('jumper').find((entry) => entry.id === circuit.wireGround);
    expect(wire).toMatchObject({
      id: circuit.wireGround,
      kind: 'jumper',
      from: { componentId: circuit.breadboard, pinId: 'C11' },
      to: { componentId: circuit.arduino, pinId: 'GND2' },
      color: '#2b6fd6',
    });
    expect(ws.netOf({ componentId: circuit.arduino, pinId: 'GND2' })).toEqual(['BB1.C11', 'BB1.D11', 'D1.K', 'U1.GND2']);
    expect(ws.document().extensions).toBeUndefined();
    expect(ws.session.getState().undoLabel).toBe('Kablo ucunu yeniden bağla');
    expectClean(ws);
  });

  it('moves an attached end to another pin: same wire, and the net of the end that stays keeps its identity', async () => {
    const { ws, circuit } = await setup();
    const netId = ws.wires('jumper')[0]?.netId as string;
    ws.dispatch({ type: 'net/update', netId, patch: { name: 'LED_SURUCU', class: 'power' } });
    ws.engine.setSelection({ components: [], wires: [circuit.wireSignal] });
    const steps = ws.session.getHistoryDepth().undo;
    const tip = ws.engine.debug.scene.wires.getEndTip(circuit.wireSignal, 'start') as Vector3;
    // The Arduino end moves from D13 to D12; the breadboard end stays in C14.
    dragInWorld(ws.engine, tip, hole(ws, { componentId: circuit.arduino, pinId: 'D12' }));

    expect(ws.session.getHistoryDepth().undo).toBe(steps + 1);
    const wire = ws.wires('jumper').find((entry) => entry.id === circuit.wireSignal);
    expect(wire?.from).toEqual({ componentId: circuit.arduino, pinId: 'D12' });
    expect(wire?.to).toEqual({ componentId: circuit.breadboard, pinId: 'C14' });
    expect(wire?.netId).toBe(netId);
    const netAfter = ws.document().nets.find((entry) => entry.id === netId);
    expect(netAfter).toMatchObject({ name: 'LED_SURUCU', class: 'power' });
    expect(ws.netOf({ componentId: circuit.arduino, pinId: 'D12' })).toEqual(['BB1.A14', 'BB1.C14', 'R1.2', 'U1.D12']);
    expect(ws.netOf({ componentId: circuit.arduino, pinId: 'D13' })).toBeNull();
    // The helper connection that held the net is gone.
    expect(ws.wires('logical')).toEqual([]);
    expect(ws.document().wires).toHaveLength(10);
    // Still selected: the wire kept its ID.
    expect(ws.engine.getSelection().wires).toEqual([circuit.wireSignal]);
    expectClean(ws);
  });

  it('removes a wire with the Delete key of the 3D view', async () => {
    const { ws, circuit } = await setup();
    ws.engine.setSelection({ components: [], wires: [circuit.wireSignal] });
    expect(ws.engine.interaction.keyDown({ key: 'Delete', shiftKey: false, ctrlKey: false, altKey: false })).toBe(true);
    expect(ws.wires('jumper').map((wire) => wire.id)).toEqual([circuit.wireGround]);
    expect(ws.context.selection.get()).toBeNull();
    expect(ws.session.getState().undoLabel).toBe('Kabloyu sil');
    expectClean(ws);
  });

  it('opens and closes a rail bridge by removing and adding its contact wire', async () => {
    const { ws, circuit } = await setup();
    connectIn(ws, { componentId: circuit.arduino, pinId: '5V' }, { componentId: circuit.breadboard, pinId: 'TP3' });
    connectIn(ws, { componentId: circuit.breadboard, pinId: 'TP40' }, { componentId: circuit.breadboard, pinId: 'J30' });
    expect(ws.netOf({ componentId: circuit.breadboard, pinId: 'J30' })).toEqual(['BB1.J30', 'BB1.TP1', 'BB1.TP26', 'BB1.TP3', 'BB1.TP40', 'U1.5V']);

    expect(ws.engine.setComponentLink(circuit.breadboard, 'bridge-TP', false)).toBe(true);
    expect(ws.wires('contact').some((wire) => wire.from.pinId === 'TP1')).toBe(false);
    expect(ws.netOf({ componentId: circuit.breadboard, pinId: 'J30' })).toEqual(['BB1.J30', 'BB1.TP26', 'BB1.TP40']);
    expect(ws.netOf({ componentId: circuit.arduino, pinId: '5V' })).toEqual(['BB1.TP1', 'BB1.TP3', 'U1.5V']);
    expect(ws.engine.getProject().components[0]?.links).toMatchObject({ 'bridge-TP': false, 'bridge-TN': true });
    expectClean(ws);

    expect(ws.engine.setComponentLink(circuit.breadboard, 'bridge-TP', true)).toBe(true);
    expect(ws.netOf({ componentId: circuit.breadboard, pinId: 'J30' })).toEqual(['BB1.J30', 'BB1.TP1', 'BB1.TP26', 'BB1.TP3', 'BB1.TP40', 'U1.5V']);
    expect(ws.engine.getProject().components[0]?.links?.['bridge-TP']).toBe(true);
    expectClean(ws);
  });
});

describe.skipIf(!CORE_AVAILABLE)('changes made by the core and by other modules', () => {
  it('follows a component the core renames, re-parameterises, moves and deletes', async () => {
    const { ws, circuit } = await setup();
    ws.dispatch({ type: 'component/update', componentId: circuit.resistor, patch: { reference: 'R10', locked: true } });
    ws.dispatch({ type: 'component/set-parameter', componentId: circuit.resistor, parameterId: 'resistance', value: 470 });
    let scene = ws.engine.getProject();
    expect(scene.components[2]).toMatchObject({ name: 'R10', locked: true, properties: { resistance: 470 } });

    const untouched = scene.components[0];
    ws.dispatch({
      type: 'component/set-transform',
      componentId: circuit.arduino,
      transform: { position: { x: 20, y: 0, z: -78.74 }, rotation: { x: 0, y: 180, z: 0 } },
    });
    scene = ws.engine.getProject();
    expect(scene.components[1]?.transform).toEqual({ position: { x: 20, y: 0, z: -78.74 }, rotation: { x: 0, y: 180, z: 0 } });
    expect(scene.components[0]).toBe(untouched);
    // The wire end follows the pin of the moved board.
    const d13 = ws.engine.getPinWorldPosition({ componentId: circuit.arduino, pinId: 'D13' });
    expect(d13?.x).not.toBeCloseTo(0, 1);

    ws.dispatch({ type: 'component/remove', componentId: circuit.led });
    scene = ws.engine.getProject();
    expect(scene.components.map((component) => component.name)).toEqual(['BB1', 'U1', 'R10']);
    expect(ws.engine.getStats().scene.instances).toBe(3);
  });

  it('shows a jumper wire another module adds and ignores its logical connections in the drawing', async () => {
    const { ws, circuit } = await setup();
    ws.dispatch({
      type: 'connectivity/connect',
      from: { componentId: circuit.arduino, pinId: 'D12' },
      to: { componentId: circuit.breadboard, pinId: 'J20' },
      wireId: 'wire_from_schematic',
      color: '#F0C22E',
      path: [{ x: 10, y: 25, z: -20 }],
    });
    ws.dispatch({
      type: 'connectivity/connect',
      from: { componentId: circuit.arduino, pinId: 'D11' },
      to: { componentId: circuit.arduino, pinId: 'D10' },
      kind: 'logical',
      wireId: 'wire_logical',
    });
    const scene = ws.engine.getProject();
    expect(scene.wires.map((wire) => wire.id)).toEqual([circuit.wireSignal, circuit.wireGround, 'wire_from_schematic']);
    expect(scene.wires[2]).toMatchObject({ color: '#F0C22E', route: { points: [{ x: 10, y: 25, z: -20 }], curvature: 0.45 } });
    // The logical connection is part of the nets the engine shows, not of the wires it draws.
    expect(ws.engine.getProjectIndex().netOfPin({ componentId: circuit.arduino, pinId: 'D11' })?.pins).toHaveLength(2);
    expect(ws.engine.getStats().scene.wires).toBe(3);
  });

  it('treats a hole as occupied when the core seats something in it', async () => {
    const { ws, circuit } = await setup();
    const loose = placeIn(ws, DEF.capacitor, 40, 70);
    ws.dispatch({
      type: 'connectivity/connect',
      from: { componentId: loose, pinId: 'P' },
      to: { componentId: circuit.breadboard, pinId: 'J40' },
      kind: 'contact',
    });
    expect(ws.engine.getProjectIndex().pinUsage({ componentId: circuit.breadboard, pinId: 'J40' }).seatedBy).toEqual([
      { componentId: loose, pinId: 'P' },
    ]);
    expect(ws.engine.connectPins({ componentId: circuit.arduino, pinId: 'D2' }, { componentId: circuit.breadboard, pinId: 'J40' })).toBeNull();
    expect(lastMessage(ws)).toBe('warning:CONNECTION_OCCUPIED');
  });

  it('applies grid settings of the project when the core changes them', async () => {
    const { ws } = await setup();
    expect(ws.engine.getSettings()).toMatchObject({ gridSnap: true, gridSize: 2.54 });
    ws.dispatch({ type: 'project/update-settings', grid: { size: 5.08, snap: false } });
    expect(ws.engine.getSettings()).toMatchObject({ gridSnap: false, gridSize: 5.08 });
  });

  it('reports a command the core rejects and leaves the document alone', async () => {
    const { ws, circuit } = await setup();
    const document = ws.document();
    const steps = ws.session.getHistoryDepth().undo;
    // A reference designator the contract does not allow.
    ws.engine.interaction.ctx.emitBatch('updateComponent', [
      { type: 'component.update', componentId: circuit.resistor, patch: { name: 'Direnç 1' } },
    ]);
    expect(ws.document()).toBe(document);
    expect(ws.session.getHistoryDepth().undo).toBe(steps);
    const message = ws.messages[ws.messages.length - 1];
    expect(message?.level).toBe('error');
    expect(message?.key).toBe('message.commandRejected');
    expect(message?.text).toContain('Değişiklik uygulanamadı');
    expect(message?.text).toContain('Direnç 1');
    // Errors reach the diagnostics of the host as well.
    expect(ws.diagnostics[ws.diagnostics.length - 1]).toMatchObject({ severity: 'error', message: message?.text });
    expect(ws.logs.some((entry) => entry.level === 'warn')).toBe(true);
  });
});

describe.skipIf(!CORE_AVAILABLE)('shared selection', () => {
  it('follows the selection of the core: component, wire, net, nothing', async () => {
    const { ws, circuit } = await setup();
    ws.context.selection.set({ kind: 'component', id: circuit.led });
    expect(ws.engine.getSelection()).toEqual({ components: [circuit.led], wires: [] });
    ws.context.selection.set({ kind: 'wire', id: circuit.wireGround });
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [circuit.wireGround] });

    const netId = ws.wires('jumper')[0]?.netId as string;
    ws.context.selection.set({ kind: 'net', id: netId });
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [] });
    // One ring per pin of the net.
    expect(ws.engine.debug.scene.markers.count).toBe(4);
    // The empty 3D selection does not take the net away from the other views.
    expect(ws.context.selection.get()).toEqual({ kind: 'net', id: netId });

    ws.context.selection.set(null);
    expect(ws.engine.debug.scene.markers.count).toBe(0);
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [] });
  });

  it('replaces a selected net when the user selects something in 3D', async () => {
    const { ws, circuit } = await setup();
    const netId = ws.wires('jumper')[0]?.netId as string;
    ws.context.selection.set({ kind: 'net', id: netId });
    ws.engine.setSelection({ components: [circuit.arduino], wires: [] });
    expect(ws.context.selection.get()).toEqual({ kind: 'component', id: circuit.arduino });
    expect(ws.engine.debug.scene.markers.count).toBe(0);
  });

  it('clears the shared selection when the selected object disappears', async () => {
    const { ws, circuit } = await setup();
    ws.engine.setSelection({ components: [circuit.led], wires: [] });
    expect(ws.context.selection.get()).toEqual({ kind: 'component', id: circuit.led });
    // Removed by the core (for example through its own Delete command).
    ws.dispatch({ type: 'component/remove', componentId: circuit.led });
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [] });
    expect(ws.context.selection.get()).toBeNull();
  });

  it('selects a wire with a free end in 3D only: the core has no such wire', async () => {
    const { ws, circuit } = await setup();
    ws.engine.disconnectWireEnd(circuit.wireGround, 'end');
    ws.context.selection.set({ kind: 'component', id: circuit.led });
    ws.engine.setSelection({ components: [], wires: [circuit.wireGround] });
    expect(ws.context.selection.get()).toBeNull();
    // Clearing the shared selection for that reason must not undo the selection in 3D.
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [circuit.wireGround] });
    // The loose wire can be deleted from the 3D view; the core document only loses the extension entry.
    const wires = ws.document().wires;
    expect(ws.engine.deleteSelection()).toBe(true);
    expect(ws.document().wires).toBe(wires);
    expect(ws.document().extensions).toBeUndefined();
    expect(ws.engine.getProject().wires.map((wire) => wire.id)).toEqual([circuit.wireSignal]);
  });

  it('keeps a selection the engine cannot show from being wiped', async () => {
    const { ws } = await setup();
    const seat = ws.wires('contact')[4];
    ws.context.selection.set({ kind: 'wire', id: seat?.id as string });
    // A contact has no wire in 3D: nothing is selected there, and the core keeps its selection.
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [] });
    expect(ws.context.selection.get()).toEqual({ kind: 'wire', id: seat?.id });
  });
});

describe.skipIf(!CORE_AVAILABLE)('projects, languages and definitions over time', () => {
  it('shows nothing without a project and refuses edits with a message', async () => {
    const core = await loadCore();
    const ws = createCoreWorkspace(core, { document: null });
    workspace = ws;
    expect(ws.engine.getProject().components).toEqual([]);
    expect(ws.bridge.currentProjectId).toBeNull();
    expect(() => ws.bridge.beginPlacement(DEF.resistor)).toThrow('Açık bir proje yok.');

    ws.session.load(core.createEmptyProject({ name: 'Yeni', appVersion: '0.1.0' }));
    expect(ws.bridge.currentProjectId).toBe(ws.document().id);
    placeIn(ws, DEF.resistor, 0, 0);
    expect(ws.document().components).toHaveLength(1);

    ws.session.close();
    expect(ws.bridge.currentProjectId).toBeNull();
    expect(ws.engine.getProject().components).toEqual([]);
    expect(ws.engine.getStats().scene.instances).toBe(0);
  });

  it('switches to another project and remembers the camera of the one it leaves', async () => {
    const { core, ws } = await setup();
    const first = ws.document();
    ws.engine.setCameraState({ projection: 'perspective', target: { x: 5, y: 8, z: -3 }, distance: 222, azimuth: 30, polar: 55 });
    const second: CoreProject = core.createEmptyProject({ name: 'İkinci', appVersion: '0.1.0' });
    ws.session.load(second);

    expect(ws.engine.getProject().id).toBe(second.id);
    expect(ws.engine.getProject().components).toEqual([]);
    expect(ws.views.get(first.id)).toMatchObject({ distance: 222, azimuth: 30, polar: 55 });
    // Opening the first project again brings its camera back (once its models are loaded).
    ws.session.load(first);
    expect(ws.engine.getProject().components).toHaveLength(4);
    await vi.waitFor(() => {
      expect(ws.engine.getCameraState()).toMatchObject({ projection: 'perspective', distance: 222, azimuth: 30, polar: 55 });
    });
  });

  it('follows the interface language of the host', async () => {
    const { ws, circuit } = await setup();
    expect(ws.engine.i18n.locale).toBe('tr');
    ws.setLanguage('en');
    expect(ws.engine.i18n.locale).toBe('en');
    expect(ws.engine.getProject().settings.locale).toBe('en');
    ws.engine.connectPins({ componentId: circuit.arduino, pinId: 'D2' }, { componentId: circuit.breadboard, pinId: 'C14' });
    expect(ws.messages[ws.messages.length - 1]?.text).toMatch(/[a-z]/);
    ws.engine.undo();
    ws.setLanguage('tr');
    expect(ws.engine.i18n.locale).toBe('tr');
  });

  it('draws a component of an unknown definition as a placeholder and completes it when the library arrives', async () => {
    const core = await loadCore();
    const library = testLibrary();
    // The project was saved without embedded definitions and the library is not there yet.
    const document: CoreProject = {
      ...core.createEmptyProject({ name: 'Geç kütüphane', appVersion: '0.1.0' }),
      components: [
        {
          id: 'cmp_r',
          definitionId: DEF.resistor,
          reference: 'R1',
          transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
          parameters: {},
        },
      ],
    };
    const ws = createCoreWorkspace(core, { library: [], document });
    workspace = ws;
    expect(ws.engine.registry.has(DEF.resistor)).toBe(false);
    expect(ws.engine.getStats().scene.instances).toBe(1);
    expect(ws.engine.getPinWorldPosition({ componentId: 'cmp_r', pinId: '1' })).toBeNull();

    ws.setLibrary(library);
    expect(ws.engine.registry.has(DEF.resistor)).toBe(true);
    expect(ws.engine.getPinWorldPosition({ componentId: 'cmp_r', pinId: '1' })).not.toBeNull();
    expect(ws.diagnostics).toEqual([]);
  });

  it('survives connections to pins it does not know, and draws them once the definition is there', async () => {
    const core = await loadCore();
    const library = testLibrary();
    const base = core.createEmptyProject({ name: 'Bilinmeyen pinler', appVersion: '0.1.0' });
    const document: CoreProject = {
      ...base,
      components: [
        { id: 'cmp_r', definitionId: DEF.resistor, reference: 'R1', transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, parameters: {} },
        { id: 'cmp_x', definitionId: 'vendor.unknown-part', reference: 'X1', transform: { position: { x: 40, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, parameters: {} },
      ],
      wires: [
        { id: 'w_1', netId: 'net_1', kind: 'jumper', from: { componentId: 'cmp_r', pinId: '2' }, to: { componentId: 'cmp_x', pinId: 'in' } },
        { id: 'w_2', netId: 'net_2', kind: 'jumper', from: { componentId: 'cmp_r', pinId: '1' }, to: { componentId: 'cmp_r', pinId: 'no-such-pin' } },
        { id: 'w_3', netId: 'net_1', kind: 'contact', from: { componentId: 'cmp_x', pinId: 'in' }, to: { componentId: 'cmp_x', pinId: 'out' } },
      ],
      nets: [
        { id: 'net_1', name: 'NET1', class: 'signal', pins: [{ componentId: 'cmp_r', pinId: '2' }, { componentId: 'cmp_x', pinId: 'in' }, { componentId: 'cmp_x', pinId: 'out' }] },
        { id: 'net_2', name: 'NET2', class: 'signal', pins: [{ componentId: 'cmp_r', pinId: '1' }, { componentId: 'cmp_r', pinId: 'no-such-pin' }] },
      ],
    };
    const ws = createCoreWorkspace(core, { library, document });
    workspace = ws;
    // Both wires are part of the project the engine shows; neither can be drawn completely.
    expect(ws.engine.getProject().wires.map((wire) => wire.id)).toEqual(['w_1', 'w_2']);
    expect(ws.engine.getStats().scene.instances).toBe(2);
    ws.engine.renderNow();
    expect(ws.messages.filter((message) => message.level === 'error')).toEqual([]);
    // Editing around them still works.
    ws.engine.setSelection({ components: ['cmp_x'], wires: [] });
    expect(ws.engine.deleteSelection()).toBe(true);
    expect(ws.document().components.map((component) => component.reference)).toEqual(['R1']);
    expect(ws.document().wires.map((wire) => wire.id)).toEqual(['w_2']);
  });

  it('reports a definition whose engine data is unusable once and still shows the part', async () => {
    const core = await loadCore();
    const library = testLibrary().map((definition) =>
      definition.id === DEF.resistor
        ? { ...definition, extensions: { [ENGINE3D_MODULE_ID]: { formatVersion: '1.0.0', placement: { mounting: 'sideways' } } } }
        : definition,
    );
    const ws = createCoreWorkspace(core, { library });
    workspace = ws;
    placeIn(ws, DEF.resistor, 0, 0);
    placeIn(ws, DEF.resistor, 30, 0);
    expect(ws.document().components).toHaveLength(2);
    expect(ws.diagnostics).toHaveLength(1);
    expect(ws.diagnostics[0]).toMatchObject({ severity: 'warning', details: DEF.resistor });
    expect(ws.diagnostics[0]?.message).toContain('Bileşen tanımı geçersiz');
  });
});
