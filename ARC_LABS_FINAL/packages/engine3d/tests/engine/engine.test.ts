import { afterEach, describe, expect, it } from 'vitest';
import { parseProjectJson, serializeProject } from '../../src/integration/projectDocument';
import { EngineError } from '../../src/shared/errors';
import { buildBlinkCircuit, column830, connect, createWorkspace, DEF, place, rowZ } from '../helpers/workspace';
import type { Workspace } from '../helpers/workspace';

let workspace: Workspace | null = null;

function setup(): Workspace {
  workspace = createWorkspace();
  return workspace;
}

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

describe('engine initialization', () => {
  it('starts with an empty project, Turkish locale and no simulation', () => {
    const { engine } = setup();
    expect(engine.i18n.locale).toBe('tr');
    expect(engine.getProject().components).toHaveLength(0);
    expect(engine.getTool()).toBe('select');
    expect(engine.getQuality()).toBe('medium');
    expect(engine.isMounted).toBe(false);
    expect(engine.getSimulationStatus().available).toBe(false);
    expect(engine.getComponentDefinitions().length).toBe(9);
  });

  it('rejects every call after dispose', () => {
    const { engine } = setup();
    engine.dispose();
    expect(engine.isDisposed).toBe(true);
    expect(() => engine.setProject(engine.getProject())).toThrowError(EngineError);
    expect(() => engine.registerComponentDefinition({} as never)).toThrowError(/ENGINE_DISPOSED/);
  });
});

describe('component placement and breadboard connectivity', () => {
  it('seats component pins in breadboard holes and derives nets from explicit records', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);

    const resistor = ws.component(circuit.resistor);
    expect(resistor.name).toBe('R1');
    expect(resistor.contacts).toEqual([
      { pinId: '1', target: { componentId: circuit.breadboard, pinId: 'A10' } },
      { pinId: '2', target: { componentId: circuit.breadboard, pinId: 'A14' } },
    ]);
    // Seated on the board surface: origin at the board height (8.5 mm).
    expect(resistor.transform.position.y).toBeCloseTo(8.5, 4);

    const led = ws.component(circuit.led);
    expect(led.contacts).toEqual([
      { pinId: 'A', target: { componentId: circuit.breadboard, pinId: 'D10' } },
      { pinId: 'K', target: { componentId: circuit.breadboard, pinId: 'D11' } },
    ]);

    expect(ws.nets()).toEqual([
      ['BB1.A10', 'BB1.D10', 'D1.A', 'R1.1'],
      ['BB1.A14', 'BB1.C14', 'R1.2', 'U1.D13'],
      ['BB1.C11', 'BB1.D11', 'D1.K', 'U1.GND1'],
    ]);
    // Every wire is associated with the net of its endpoints.
    const signal = ws.wire(circuit.wireSignal);
    expect(signal.netId).not.toBeNull();
    expect(ws.project().nets.find((net) => net.id === signal.netId)?.pins).toContainEqual({
      componentId: circuit.arduino,
      pinId: 'D13',
    });
  });

  it('keeps connectivity identical when the breadboard is moved and rotated', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const netsBefore = ws.project().nets;
    const resistorBefore = ws.component(circuit.resistor).transform.position;

    ws.engine.setSelection({ components: [circuit.breadboard], wires: [] });
    // Far enough to the side that the board can later be turned without hitting the Arduino.
    expect(ws.engine.interaction.nudgeSelection(101.6, 12.7)).toBe(true);

    // The board carries its seated components.
    const resistorMoved = ws.component(circuit.resistor).transform.position;
    expect(resistorMoved.x - resistorBefore.x).toBeCloseTo(101.6, 3);
    expect(resistorMoved.z - resistorBefore.z).toBeCloseTo(12.7, 3);
    expect(ws.project().nets).toBe(netsBefore);

    expect(ws.engine.rotateSelection(90)).toBe(true);
    expect(ws.component(circuit.breadboard).transform.rotation.y).toBeCloseTo(90, 3);
    expect(ws.component(circuit.resistor).transform.rotation.y).toBeCloseTo(90, 3);
    expect(ws.project().nets).toBe(netsBefore);
    expect(ws.component(circuit.resistor).contacts).toHaveLength(2);

    // The wire still ends exactly on the moved pin.
    const end = ws.engine.getPinWorldPosition({ componentId: circuit.breadboard, pinId: 'C14' });
    const wireEnd = ws.engine.debug.scene.wires.getEndPosition(circuit.wireSignal, 'end');
    expect(end).not.toBeNull();
    expect(wireEnd?.x).toBeCloseTo(end?.x ?? NaN, 4);
    expect(wireEnd?.z).toBeCloseTo(end?.z ?? NaN, 4);
  });

  it('removes seats explicitly when a component is pulled out of the board', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    ws.engine.setSelection({ components: [circuit.resistor], wires: [] });
    expect(ws.engine.interaction.nudgeSelection(0, 60)).toBe(true);

    const batch = ws.batches[ws.batches.length - 1];
    expect(batch?.commands.map((command) => command.type)).toEqual([
      'pin.disconnect',
      'pin.disconnect',
      'component.transform',
    ]);
    expect(ws.component(circuit.resistor).contacts).toBeUndefined();
    // Resting on the bench on its leads.
    expect(ws.component(circuit.resistor).transform.position.y).toBeCloseTo(6, 4);
    // Holes A10 and A14 are no longer referenced by any connection record.
    expect(ws.nets()).toEqual([
      ['BB1.C11', 'BB1.D11', 'D1.K', 'U1.GND1'],
      ['BB1.C14', 'U1.D13'],
      ['BB1.D10', 'D1.A'],
    ]);
  });

  it('refuses occupied holes and blocking collisions', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    // A second resistor exactly on top of the first one cannot be seated there.
    const second = ws.engine.placeComponent(DEF.resistor, { x: column830(12), y: 0, z: rowZ('A') });
    if (second !== null) {
      const contacts = ws.component(second).contacts ?? [];
      const holes = contacts.map((contact) => contact.target.pinId);
      expect(holes).not.toContain('A10');
      expect(holes).not.toContain('A14');
    }
    // A wire cannot go into a hole that is occupied by a component lead.
    const wire = ws.engine.connectPins(
      { componentId: circuit.breadboard, pinId: 'A10' },
      { componentId: circuit.breadboard, pinId: 'J40' },
    );
    expect(wire).toBeNull();
    expect(ws.messages[ws.messages.length - 1]?.code).toBe('CONNECTION_OCCUPIED');
  });
});

describe('wires', () => {
  it('validates connections against stable identifiers', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const before = ws.project();

    expect(ws.engine.connectPins({ componentId: 'missing', pinId: 'X' }, { componentId: circuit.breadboard, pinId: 'J1' })).toBeNull();
    expect(ws.messages[ws.messages.length - 1]?.code).toBe('COMPONENT_NOT_FOUND');

    expect(ws.engine.connectPins({ componentId: circuit.breadboard, pinId: 'Z99' }, { componentId: circuit.breadboard, pinId: 'J1' })).toBeNull();
    expect(ws.messages[ws.messages.length - 1]?.code).toBe('PIN_NOT_FOUND');

    expect(ws.engine.connectPins({ componentId: circuit.breadboard, pinId: 'J1' }, { componentId: circuit.breadboard, pinId: 'J1' })).toBeNull();
    expect(ws.messages[ws.messages.length - 1]?.code).toBe('CONNECTION_SAME_PIN');

    // Duplicate of an existing wire.
    expect(ws.engine.connectPins({ componentId: circuit.arduino, pinId: 'D12' }, { componentId: circuit.breadboard, pinId: 'J1' })).not.toBeNull();
    expect(ws.engine.connectPins({ componentId: circuit.breadboard, pinId: 'J1' }, { componentId: circuit.arduino, pinId: 'D12' })).toBeNull();
    expect(ws.project().wires.length).toBe(before.wires.length + 1);
  });

  it('never connects wires that merely cross each other', () => {
    const ws = setup();
    const board = place(ws, DEF.breadboard830, 0, 0);
    // Two wires crossing in an X over the centre channel.
    const first = connect(ws, { componentId: board, pinId: 'A5' }, { componentId: board, pinId: 'J20' });
    const second = connect(ws, { componentId: board, pinId: 'A20' }, { componentId: board, pinId: 'J5' });
    expect(ws.nets()).toEqual([
      ['BB1.A20', 'BB1.J5'],
      ['BB1.A5', 'BB1.J20'],
    ]);
    expect(ws.wire(first).netId).not.toBe(ws.wire(second).netId);
  });

  it('edits, recolours, disconnects and deletes wires through commands', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const { engine } = ws;

    engine.setSelection({ components: [], wires: [circuit.wireSignal] });
    expect(engine.setWireColor('#d0312d')).toBe(true);
    expect(ws.wire(circuit.wireSignal).color).toBe('#d0312d');
    expect(engine.setWireColor('red')).toBe(false);

    expect(engine.setWireCurvature(circuit.wireSignal, 0.9)).toBe(true);
    expect(ws.wire(circuit.wireSignal).route.curvature).toBeCloseTo(0.9);

    expect(engine.interaction.insertRoutePoint(circuit.wireSignal, 0, { x: 10, y: 30, z: -30 })).toBe(true);
    expect(ws.wire(circuit.wireSignal).route.points).toEqual([{ x: 10, y: 30, z: -30 }]);
    expect(engine.interaction.removeRoutePoint(circuit.wireSignal, 0)).toBe(true);
    expect(ws.wire(circuit.wireSignal).route.points).toHaveLength(0);

    // Disconnecting one end splits the net; the wire stays as a loose wire.
    expect(engine.disconnectWireEnd(circuit.wireSignal, 'end')).toBe(true);
    const loose = ws.wire(circuit.wireSignal);
    expect(loose.end.pin).toBeNull();
    expect(loose.end.position).toBeDefined();
    expect(ws.netOf({ componentId: circuit.arduino, pinId: 'D13' })).toBeNull();
    expect(ws.netOf({ componentId: circuit.resistor, pinId: '2' })).toEqual(['BB1.A14', 'R1.2']);

    engine.setSelection({ components: [], wires: [circuit.wireGround] });
    expect(engine.deleteSelection()).toBe(true);
    expect(ws.project().wires.map((wire) => wire.id)).toEqual([circuit.wireSignal]);
    expect(ws.netOf({ componentId: circuit.arduino, pinId: 'GND1' })).toBeNull();
  });

  it('rebuilds only the wires attached to a moved component', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const { engine } = ws;
    const far = connect(ws, { componentId: circuit.breadboard, pinId: 'J50' }, { componentId: circuit.breadboard, pinId: 'J60' });
    const wires = engine.debug.scene.wires;
    engine.renderNow();
    const signalBefore = wires.getUpdateCount(circuit.wireSignal);
    const farBefore = wires.getUpdateCount(far);

    engine.setSelection({ components: [circuit.arduino], wires: [] });
    expect(engine.interaction.nudgeSelection(-25.4, 0)).toBe(true);
    engine.renderNow();

    expect(wires.getUpdateCount(circuit.wireSignal)).toBeGreaterThan(signalBefore);
    // Both ends of this wire sit on the breadboard, which did not move.
    expect(wires.getUpdateCount(far)).toBe(farBefore);
  });
});

describe('undo and redo boundary', () => {
  it('routes undo / redo through the host and restores exact snapshots', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const { engine, host } = ws;
    const complete = host.project;

    expect(engine.getHistoryState().canUndo).toBe(true);
    engine.setSelection({ components: [circuit.led], wires: [] });
    expect(engine.deleteSelection()).toBe(true);
    expect(host.project.components).toHaveLength(3);
    expect(engine.getSelection().components).toHaveLength(0);

    expect(engine.undo()).toBe(true);
    expect(host.project).toBe(complete);
    expect(engine.getProject()).toBe(complete);
    expect(engine.debug.scene.hasVisual(circuit.led)).toBe(true);

    expect(engine.redo()).toBe(true);
    expect(host.project.components).toHaveLength(3);
    expect(engine.debug.scene.hasVisual(circuit.led)).toBe(false);
    expect(engine.getHistoryState().canRedo).toBe(false);
  });

  it('emits a history request when no history port is attached', () => {
    const ws = setup();
    ws.engine.setHistoryPort(null);
    const requests: string[] = [];
    ws.engine.on('historyRequest', (kind) => requests.push(kind));
    expect(ws.engine.undo()).toBe(false);
    ws.engine.interaction.keyDown({ key: 'y', ctrlKey: true, shiftKey: false, altKey: false });
    expect(requests).toEqual(['undo', 'redo']);
  });

  it('does not change the project when the host rejects a batch', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const before = ws.project();
    const result = ws.host.dispatch([
      { type: 'pin.connect', pin: { componentId: circuit.led, pinId: 'A' }, target: { componentId: circuit.breadboard, pinId: 'J1' } },
    ]);
    expect(result.ok).toBe(false);
    expect(ws.project()).toBe(before);
  });
});

describe('scene serialization and restoration', () => {
  it('round-trips a project through JSON and renders the same scene', async () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    ws.engine.setView('top', { animate: false });
    ws.engine.commitViewSettings();
    const json = serializeProject(ws.project());
    const netsBefore = ws.nets();

    const restored = createWorkspace();
    try {
      const { project, warnings } = parseProjectJson(json, restored.engine.registry.lookup);
      expect(warnings).toHaveLength(0);
      restored.host.load(project);
      await restored.engine.loadProject(restored.host.project);

      expect(restored.project()).toEqual(ws.project());
      expect(restored.nets()).toEqual(netsBefore);
      expect(restored.engine.getCameraState().polar).toBeCloseTo(0, 3);
      expect(restored.engine.getStats().scene.instances).toBe(4);
      expect(restored.engine.getStats().scene.instancesWithAsset).toBe(4);
      expect(restored.engine.getStats().scene.wires).toBe(2);
      expect(restored.component(circuit.resistor).contacts).toHaveLength(2);
    } finally {
      restored.dispose();
    }
  });
});

describe('selective scene updates', () => {
  it('touches only the entities that changed between snapshots', async () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    await ws.engine.loadProject(ws.project());
    const stats: Array<ReturnType<typeof ws.engine.setProject>> = [];
    ws.engine.on('projectChange', (change) => stats.push(change.stats));

    ws.engine.setSelection({ components: [circuit.arduino], wires: [] });
    ws.engine.interaction.nudgeSelection(2.54, 0);
    expect(stats[stats.length - 1]).toMatchObject({
      componentsAdded: 0,
      componentsRemoved: 0,
      componentsMoved: 1,
      visualsRebuilt: 0,
      wiresAdded: 0,
      wiresRemoved: 0,
    });

    // Re-sending the same snapshot is a no-op for the scene.
    const again = ws.engine.setProject(ws.project());
    expect(again).toMatchObject({ componentsAdded: 0, componentsMoved: 0, wiresUpdated: 0 });
  });
});

describe('multiple breadboards', () => {
  it('keeps the connection groups of each board separate', () => {
    const ws = setup();
    const first = place(ws, DEF.breadboard830, 0, 0);
    const second = place(ws, DEF.breadboard400, 0, 71.12);
    const mini = place(ws, DEF.breadboard170, 140, 0);
    expect(new Set([first, second, mini]).size).toBe(3);

    // Same hole names on different boards are different connection points.
    connect(ws, { componentId: first, pinId: 'A1' }, { componentId: second, pinId: 'A1' });
    connect(ws, { componentId: second, pinId: 'E1' }, { componentId: mini, pinId: 'J17' });
    expect(ws.nets()).toEqual([['BB1.A1', 'BB2.A1', 'BB2.E1', 'BB3.J17']]);

    // The 400-point board has continuous rails, the mini board has none.
    connect(ws, { componentId: second, pinId: 'TP1' }, { componentId: second, pinId: 'B5' });
    connect(ws, { componentId: second, pinId: 'TP25' }, { componentId: second, pinId: 'B9' });
    expect(ws.netOf({ componentId: second, pinId: 'B5' })).toEqual(['BB2.B5', 'BB2.B9', 'BB2.TP1', 'BB2.TP25']);
    expect(ws.engine.registry.get(DEF.breadboard170)?.pinById.has('TP1')).toBe(false);
  });

  it('applies configurable rail bridges per board instance', () => {
    const ws = setup();
    const board = place(ws, DEF.breadboard830, 0, 0);
    connect(ws, { componentId: board, pinId: 'TP1' }, { componentId: board, pinId: 'J1' });
    connect(ws, { componentId: board, pinId: 'TP50' }, { componentId: board, pinId: 'J63' });
    // Bridged by default: both ends of the rail are common.
    expect(ws.nets()).toEqual([['BB1.J1', 'BB1.J63', 'BB1.TP1', 'BB1.TP50']]);

    expect(ws.engine.setComponentLink(board, 'bridge-TP', false)).toBe(true);
    expect(ws.nets()).toEqual([
      ['BB1.J1', 'BB1.TP1'],
      ['BB1.J63', 'BB1.TP50'],
    ]);
  });
});

describe('duplicate and delete', () => {
  it('duplicates components with their internal seats and wires', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    ws.engine.setSelection({ components: [circuit.breadboard, circuit.resistor, circuit.led], wires: [] });
    expect(ws.engine.duplicateSelection()).toBe(true);

    const project = ws.project();
    expect(project.components).toHaveLength(7);
    const copies = ws.engine.getSelection().components;
    expect(copies).toHaveLength(3);
    const copyBoard = project.components.find((component) => component.name === 'BB2');
    const copyResistor = project.components.find((component) => component.name === 'R2');
    expect(copyBoard).toBeDefined();
    expect(copyResistor?.contacts).toEqual([
      { pinId: '1', target: { componentId: copyBoard?.id, pinId: 'A10' } },
      { pinId: '2', target: { componentId: copyBoard?.id, pinId: 'A14' } },
    ]);
    // The copies form their own nets; nothing is shared with the originals.
    expect(ws.netOf({ componentId: copyResistor?.id ?? '', pinId: '1' })).toEqual(['BB2.A10', 'BB2.D10', 'D2.A', 'R2.1']);
  });

  it('seats the copy of a part that sits in a breadboard in the next free holes of that board', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const original = ws.component(circuit.resistor);
    ws.engine.setSelection({ components: [circuit.resistor], wires: [] });
    expect(ws.engine.duplicateSelection()).toBe(true);

    const copy = ws.project().components.find((component) => component.name === 'R2');
    expect(copy).toBeDefined();
    // Both leads of the copy are in holes of the same board - other holes than those of the original.
    expect(copy?.contacts).toHaveLength(2);
    expect(copy?.contacts?.every((contact) => contact.target.componentId === circuit.breadboard)).toBe(true);
    const taken = new Set(original.contacts?.map((contact) => contact.target.pinId));
    expect(copy?.contacts?.some((contact) => taken.has(contact.target.pinId))).toBe(false);
    // It sits in the board like the original: same height, same heading, moved along the strip by whole holes.
    expect(copy?.transform.position.y).toBeCloseTo(original.transform.position.y, 3);
    expect(copy?.transform.rotation).toEqual(original.transform.rotation);
    const dx = (copy?.transform.position.x ?? 0) - original.transform.position.x;
    const dz = (copy?.transform.position.z ?? 0) - original.transform.position.z;
    expect(Math.abs(dx / 2.54 - Math.round(dx / 2.54)) + Math.abs(dz / 2.54 - Math.round(dz / 2.54))).toBeLessThan(0.01);
    expect(Math.abs(dx) + Math.abs(dz)).toBeGreaterThan(2);
    // The copy is selected, and the whole duplication is one step of the history.
    expect(ws.engine.getSelection().components).toEqual([copy?.id]);
  });

  it('removes attached wires and seats together with a deleted component', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    ws.engine.setSelection({ components: [circuit.breadboard], wires: [circuit.wireSignal] });
    expect(ws.engine.deleteSelection()).toBe(true);
    const project = ws.project();
    expect(project.wires).toHaveLength(0);
    expect(project.nets).toHaveLength(0);
    expect(ws.component(circuit.resistor).contacts).toBeUndefined();
    expect(ws.component(circuit.led).contacts).toBeUndefined();
  });
});
