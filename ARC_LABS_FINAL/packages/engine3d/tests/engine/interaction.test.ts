import { Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { HoverTarget, OperationKind, PointerInfo, WireDraftState } from '../../src/interaction/types';
import type { Vec3 } from '../../src/shared/contract';
import { buildBlinkCircuit, column830, connect, createWorkspace, DEF, place, rowZ } from '../helpers/workspace';
import type { BlinkCircuit, Workspace } from '../helpers/workspace';

/**
 * Pointer and keyboard driven tests. The engine runs without a DOM; the tests feed the
 * interaction controller with the same pointer descriptions that the DOM input layer produces.
 * A top-down orthographic camera makes world positions map to pixels predictably.
 */

let workspace: Workspace | null = null;

function setup(): Workspace {
  workspace = createWorkspace();
  workspace.engine.setCameraState({
    projection: 'orthographic',
    target: { x: 0, y: 0, z: 0 },
    distance: 400,
    azimuth: 0,
    polar: 0,
  });
  return workspace;
}

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

type Modifiers = Partial<Pick<PointerInfo, 'shiftKey' | 'ctrlKey' | 'altKey' | 'button'>>;

function pointer(ws: Workspace, world: Vec3 | Vector3, modifiers: Modifiers = {}): PointerInfo {
  const screen = ws.engine.worldToViewport({ x: world.x, y: world.y, z: world.z });
  return ws.engine.pointerAt(screen.x, screen.y, modifiers);
}

function click(ws: Workspace, world: Vec3 | Vector3, modifiers: Modifiers = {}): void {
  const info = pointer(ws, world, modifiers);
  ws.engine.interaction.pointerMove(info);
  ws.engine.interaction.pointerDown(info);
  ws.engine.interaction.pointerUp(info);
}

function drag(ws: Workspace, from: Vec3 | Vector3, to: Vec3 | Vector3, options: { steps?: number; release?: boolean; modifiers?: Modifiers } = {}): void {
  const { interaction } = ws.engine;
  const start = pointer(ws, from, options.modifiers);
  const end = pointer(ws, to, options.modifiers);
  const steps = options.steps ?? 6;
  interaction.pointerMove(start);
  interaction.pointerDown(start);
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    interaction.pointerMove(
      ws.engine.pointerAt(start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t, options.modifiers),
    );
  }
  if (options.release !== false) {
    interaction.pointerUp(end);
  }
}

function hole(ws: Workspace, board: string, pinId: string): Vec3 {
  const position = ws.engine.getPinWorldPosition({ componentId: board, pinId });
  if (!position) {
    throw new Error(`No such pin ${pinId}`);
  }
  return position;
}

function origin(ws: Workspace, id: string): Vec3 {
  return ws.component(id).transform.position;
}

describe('selection', () => {
  it('selects by click, extends with Shift and clears on empty space', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const selections: string[][] = [];
    ws.engine.on('selectionChange', (selection) => selections.push([...selection.components, ...selection.wires]));

    click(ws, origin(ws, circuit.resistor));
    expect(ws.engine.getSelection()).toEqual({ components: [circuit.resistor], wires: [] });
    click(ws, origin(ws, circuit.arduino), { shiftKey: true });
    expect(ws.engine.getSelection().components).toEqual([circuit.resistor, circuit.arduino]);
    click(ws, origin(ws, circuit.resistor), { shiftKey: true });
    expect(ws.engine.getSelection().components).toEqual([circuit.arduino]);
    click(ws, { x: 200, y: 0, z: 110 });
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [] });
    expect(selections).toHaveLength(4);
    // Selecting is a view state: it never produces commands.
    expect(ws.batches.every((batch) => batch.action === 'addComponent' || batch.action === 'addWire')).toBe(true);
  });

  it('reports what is under the pointer', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const hovers: HoverTarget[] = [];
    ws.engine.on('hoverChange', (hover) => hovers.push(hover));
    ws.engine.interaction.pointerMove(pointer(ws, origin(ws, circuit.arduino)));
    ws.engine.interaction.pointerMove(pointer(ws, { x: 200, y: 0, z: 110 }));
    expect(hovers).toEqual([{ kind: 'component', componentId: circuit.arduino }, null]);
  });

  it('selects everything inside a dragged rectangle', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const kinds: Array<OperationKind | null> = [];
    ws.engine.on('operationChange', (kind) => kinds.push(kind));
    // The rectangle starts on empty bench space left of the board and covers the area with the
    // resistor and the LED. The board itself (centre outside) and the Arduino are not included.
    drag(ws, { x: -90, y: 0, z: 30 }, { x: -30, y: 0, z: -2 });
    const selection = ws.engine.getSelection();
    expect(selection.components.sort()).toEqual([circuit.resistor, circuit.led].sort());
    expect(selection.wires).toEqual([circuit.wireGround, circuit.wireSignal].sort());
    expect(kinds).toEqual(['marquee', null]);
  });
});

describe('moving components with the pointer', () => {
  it('previews a drag without touching the project and commits one batch on release', () => {
    const ws = setup();
    const board = place(ws, DEF.breadboard830, 0, 0);
    const led = place(ws, DEF.ledRed, 0, 60.96);
    const before = ws.project();
    const batchesBefore = ws.batches.length;
    const target = { x: (column830(30) + column830(31)) / 2, y: 8.5, z: rowZ('H') };

    drag(ws, origin(ws, led), target, { release: false });
    // Still dragging: only a visual override exists.
    expect(ws.project()).toBe(before);
    expect(ws.batches).toHaveLength(batchesBefore);
    const poses = ws.engine.debug.scene.poses;
    expect(poses.get(led)?.overridden).toBe(true);
    expect(ws.engine.debug.scene.markers.count).toBe(2);

    ws.engine.interaction.pointerUp(pointer(ws, target));
    expect(poses.get(led)?.overridden).toBe(false);
    expect(ws.batches).toHaveLength(batchesBefore + 1);
    const batch = ws.batches[ws.batches.length - 1];
    expect(batch?.action).toBe('moveComponents');
    expect(batch?.label).toBe('Bileşenleri taşı');
    expect(batch?.commands.map((command) => command.type)).toEqual(['component.transform', 'pin.connect', 'pin.connect']);
    expect(ws.component(led).contacts).toEqual([
      { pinId: 'A', target: { componentId: board, pinId: 'H30' } },
      { pinId: 'K', target: { componentId: board, pinId: 'H31' } },
    ]);
    expect(ws.component(led).transform.position.y).toBeCloseTo(8.5, 4);
    expect(ws.engine.debug.scene.markers.count).toBe(0);
  });

  it('cancels a drag with Escape', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const before = ws.project();
    const batches = ws.batches.length;
    drag(ws, origin(ws, circuit.arduino), { x: 120, y: 0, z: -60 }, { release: false });
    expect(ws.engine.debug.scene.poses.get(circuit.arduino)?.overridden).toBe(true);
    expect(ws.engine.interaction.keyDown({ key: 'Escape', shiftKey: false, ctrlKey: false, altKey: false })).toBe(true);
    expect(ws.engine.debug.scene.poses.get(circuit.arduino)?.overridden).toBe(false);
    ws.engine.interaction.pointerUp(pointer(ws, { x: 120, y: 0, z: -60 }));
    expect(ws.project()).toBe(before);
    expect(ws.batches).toHaveLength(batches);
  });

  it('rejects a drop that collides and explains why', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const capacitor = place(ws, DEF.capacitor, 0, 60.96);
    const before = ws.project();
    drag(ws, origin(ws, capacitor), origin(ws, circuit.arduino));
    expect(ws.project()).toBe(before);
    const message = ws.messages[ws.messages.length - 1];
    expect(message?.code).toBe('PLACEMENT_COLLISION');
    expect(message?.level).toBe('warning');
    expect(message?.text).toContain('C1');
    expect(message?.text).toContain('U1');
  });

  it('moves a multi-selection and the wires between its members rigidly', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    ws.engine.interaction.insertRoutePoint(circuit.wireSignal, 0, { x: 5, y: 30, z: -30 });
    ws.engine.setSelection({ components: [circuit.breadboard, circuit.arduino], wires: [] });
    const boardBefore = origin(ws, circuit.breadboard);
    const routeBefore = ws.wire(circuit.wireSignal).route.points[0] as Vec3;
    // Grab the board at a free spot of its surface and drag everything by one grid step.
    const grab = hole(ws, circuit.breadboard, 'J55');
    drag(ws, grab, { x: grab.x + 5.08, y: grab.y, z: grab.z + 10.16 });

    const boardAfter = origin(ws, circuit.breadboard);
    expect(boardAfter.x - boardBefore.x).toBeCloseTo(5.08, 3);
    expect(boardAfter.z - boardBefore.z).toBeCloseTo(10.16, 3);
    const routeAfter = ws.wire(circuit.wireSignal).route.points[0] as Vec3;
    expect(routeAfter.x - routeBefore.x).toBeCloseTo(5.08, 3);
    expect(routeAfter.z - routeBefore.z).toBeCloseTo(10.16, 3);
    expect(ws.component(circuit.resistor).contacts).toHaveLength(2);
    expect(ws.nets()).toHaveLength(3);
  });

  it('rotates with the rotate tool in angle steps', () => {
    const ws = setup();
    const resistor = place(ws, DEF.resistor, 0, 60.96);
    ws.engine.setTool('rotate');
    const centre = origin(ws, resistor);
    // Grab the right half of the body and swing it towards -Z (counter-clockwise from above).
    drag(ws, { x: centre.x + 2.5, y: 0, z: centre.z }, { x: centre.x + 30, y: 0, z: centre.z - 33 }, { steps: 10 });
    const rotation = ws.component(resistor).transform.rotation.y;
    expect(Math.abs(rotation % 15)).toBeLessThan(1e-6);
    expect(rotation).toBeCloseTo(45, 4);
    expect(ws.batches[ws.batches.length - 1]?.action).toBe('rotateComponents');
  });
});

describe('placing components with the pointer', () => {
  it('follows the pointer, seats on click and returns to the select tool', () => {
    const ws = setup();
    const board = place(ws, DEF.breadboard830, 0, 0);
    const kinds: Array<OperationKind | null> = [];
    ws.engine.on('operationChange', (kind) => kinds.push(kind));

    expect(ws.engine.beginPlacement(DEF.button)).toBe(true);
    expect(ws.engine.interaction.getPlacementDefinitionId()).toBe(DEF.button);
    const target = { x: column830(21), y: 8.5, z: 0 };
    ws.engine.interaction.pointerMove(pointer(ws, target));
    expect(ws.project().components).toHaveLength(1);
    expect(ws.engine.debug.scene.markers.count).toBe(4);
    ws.engine.interaction.pointerDown(pointer(ws, target));
    ws.engine.interaction.pointerUp(pointer(ws, target));

    const button = ws.project().components[1];
    expect(button?.name).toBe('SW1');
    // The button straddles the centre channel: pins 1/3 in row E, pins 2/4 in row F.
    expect(button?.contacts).toEqual([
      { pinId: '1', target: { componentId: board, pinId: 'E20' } },
      { pinId: '2', target: { componentId: board, pinId: 'F20' } },
      { pinId: '3', target: { componentId: board, pinId: 'E22' } },
      { pinId: '4', target: { componentId: board, pinId: 'F22' } },
    ]);
    expect(ws.engine.getSelection().components).toEqual([button?.id]);
    expect(kinds).toEqual(['placement', null]);
    expect(ws.engine.interaction.getPlacementDefinitionId()).toBeNull();
  });

  it('cancels placement with a secondary click and reports unknown definitions', () => {
    const ws = setup();
    expect(ws.engine.beginPlacement('no.such.definition')).toBe(false);
    expect(ws.messages[ws.messages.length - 1]?.code).toBe('DEFINITION_NOT_FOUND');
    expect(ws.engine.beginPlacement(DEF.capacitor)).toBe(true);
    ws.engine.interaction.pointerMove(pointer(ws, { x: 10, y: 0, z: 10 }));
    expect(ws.engine.interaction.contextClick(pointer(ws, { x: 10, y: 0, z: 10 }))).toBe(true);
    expect(ws.engine.interaction.getOperationKind()).toBeNull();
    expect(ws.project().components).toHaveLength(0);
  });

  it('accepts components dragged in from outside the viewport', () => {
    const ws = setup();
    const board = place(ws, DEF.breadboard830, 0, 0);
    expect(ws.engine.beginExternalDrag(DEF.capacitor)).toBe(true);
    const target = { x: (column830(50) + column830(51)) / 2, y: 8.5, z: rowZ('B') };
    ws.engine.interaction.externalDragMove(pointer(ws, { x: 0, y: 0, z: 100 }));
    ws.engine.interaction.externalDragMove(pointer(ws, target));
    const id = ws.engine.interaction.externalDrop(pointer(ws, target));
    expect(id).not.toBeNull();
    expect(ws.component(id as string).contacts).toEqual([
      { pinId: 'P', target: { componentId: board, pinId: 'B50' } },
      { pinId: 'N', target: { componentId: board, pinId: 'B51' } },
    ]);
    expect(ws.engine.interaction.getOperationKind()).toBeNull();
  });
});

describe('pointer tracking in perspective views', () => {
  function setupPerspective(): Workspace {
    const ws = setup();
    ws.engine.setCameraState({
      projection: 'perspective',
      target: { x: 0, y: 8, z: 0 },
      distance: 345,
      azimuth: 24,
      polar: 50,
    });
    return ws;
  }

  it('places a new component in the breadboard holes the pointer is aimed at', () => {
    const ws = setupPerspective();
    const board = place(ws, DEF.breadboard830, 0, 0);
    expect(ws.engine.beginPlacement(DEF.resistor)).toBe(true);
    // The pointer rests on the top surface of the board (8.5 mm above the bench).
    const target = { x: column830(40), y: 8.5, z: rowZ('C') };
    ws.engine.interaction.pointerMove(pointer(ws, target));
    ws.engine.interaction.pointerDown(pointer(ws, target));
    ws.engine.interaction.pointerUp(pointer(ws, target));

    const resistor = ws.project().components[1];
    expect(resistor?.contacts).toEqual([
      { pinId: '1', target: { componentId: board, pinId: 'C38' } },
      { pinId: '2', target: { componentId: board, pinId: 'C42' } },
    ]);
    expect(resistor?.transform.position.x).toBeCloseTo(column830(40), 4);
    expect(resistor?.transform.position.z).toBeCloseTo(rowZ('C'), 4);
  });

  it('places a component on the bench under the pointer', () => {
    const ws = setupPerspective();
    expect(ws.engine.beginPlacement(DEF.arduino)).toBe(true);
    const target = { x: 30.48, y: 0, z: 40.64 };
    ws.engine.interaction.pointerMove(pointer(ws, target));
    ws.engine.interaction.pointerDown(pointer(ws, target));
    ws.engine.interaction.pointerUp(pointer(ws, target));
    const arduino = ws.project().components[0];
    expect(arduino?.transform.position.x).toBeCloseTo(30.48, 2);
    expect(arduino?.transform.position.z).toBeCloseTo(40.64, 2);
    expect(arduino?.transform.position.y).toBeCloseTo(0, 4);
  });

  it('keeps the grabbed spot under the pointer when a part is lifted onto a breadboard', () => {
    const ws = setupPerspective();
    const board = place(ws, DEF.breadboard830, 0, 0);
    const led = place(ws, DEF.ledRed, 0, 60.96);
    const start = origin(ws, led);
    const ledHeight = 9.2;
    // Grab the LED at the top of its dome and aim at where that spot is once the LED sits in
    // H30 / H31: the board lifts the LED, and the drag plane has to follow that lift.
    const grab = { x: start.x, y: start.y + ledHeight, z: start.z };
    const seat = { x: (column830(30) + column830(31)) / 2, y: 8.5, z: rowZ('H') };
    drag(ws, grab, { x: seat.x, y: seat.y + ledHeight, z: seat.z }, { steps: 12 });

    expect(ws.component(led).contacts).toEqual([
      { pinId: 'A', target: { componentId: board, pinId: 'H30' } },
      { pinId: 'K', target: { componentId: board, pinId: 'H31' } },
    ]);
    expect(ws.component(led).transform.position.y).toBeCloseTo(8.5, 4);
  });

  it('keeps the grabbed spot under the pointer when a part is taken off a breadboard', () => {
    const ws = setupPerspective();
    place(ws, DEF.breadboard830, 0, 0);
    const led = place(ws, DEF.ledRed, (column830(30) + column830(31)) / 2, rowZ('H'));
    expect(ws.component(led).contacts).toHaveLength(2);
    const ledHeight = 9.2;
    const start = origin(ws, led);
    const benchRest = 6;
    const destination = { x: 20.32, z: 71.12 };
    drag(
      ws,
      { x: start.x, y: start.y + ledHeight, z: start.z },
      { x: destination.x, y: benchRest + ledHeight, z: destination.z },
      { steps: 12 },
    );
    const moved = ws.component(led);
    expect(moved.contacts ?? []).toHaveLength(0);
    expect(moved.transform.position.y).toBeCloseTo(benchRest, 4);
    expect(moved.transform.position.x).toBeCloseTo(destination.x, 1);
    expect(moved.transform.position.z).toBeCloseTo(destination.z, 1);
  });
});

describe('wire construction with the pointer', () => {
  function wireSetup(): { ws: Workspace; board: string } {
    const ws = setup();
    const board = place(ws, DEF.breadboard830, 0, 0);
    ws.engine.setTool('wire');
    return { ws, board };
  }

  it('highlights connection points and builds a wire with a routing point', () => {
    const { ws, board } = wireSetup();
    const hovers: HoverTarget[] = [];
    const drafts: Array<WireDraftState | null> = [];
    ws.engine.on('hoverChange', (hover) => hovers.push(hover));
    ws.engine.on('wireDraftChange', (draft) => drafts.push(draft));
    const before = ws.project();

    ws.engine.interaction.pointerMove(pointer(ws, hole(ws, board, 'J20')));
    expect(hovers[hovers.length - 1]).toEqual({ kind: 'pin', pin: { componentId: board, pinId: 'J20' }, compatible: true, reason: null });
    expect(ws.engine.getHoverLabel()).toEqual({ text: 'BB1 · J20', tone: 'ok' });

    click(ws, hole(ws, board, 'J20'));
    expect(ws.engine.interaction.getOperationKind()).toBe('wire-draft');
    expect(drafts[0]).toEqual({ start: { componentId: board, pinId: 'J20' }, routePointCount: 0, color: '#2b6fd6' });

    // A click on empty space adds a routing point; nothing is connected yet.
    click(ws, { x: 20, y: 0, z: -60 });
    expect(drafts[drafts.length - 1]?.routePointCount).toBe(1);
    expect(ws.project()).toBe(before);
    expect(ws.engine.debug.scene.wires.hasDraft).toBe(true);

    click(ws, hole(ws, board, 'J25'));
    expect(ws.engine.interaction.getOperationKind()).toBeNull();
    expect(drafts[drafts.length - 1]).toBeNull();
    expect(ws.engine.debug.scene.wires.hasDraft).toBe(false);
    const wire = ws.project().wires[0];
    expect(wire?.start.pin).toEqual({ componentId: board, pinId: 'J20' });
    expect(wire?.end.pin).toEqual({ componentId: board, pinId: 'J25' });
    expect(wire?.route.points).toHaveLength(1);
    expect(wire?.route.points[0]?.y).toBe(18);
    expect(wire?.color).toBe('#2b6fd6');
    expect(ws.nets()).toEqual([['BB1.J20', 'BB1.J25']]);
    expect(ws.engine.getSelection().wires).toEqual([wire?.id]);
    expect(ws.batches[ws.batches.length - 1]?.label).toBe('Kablo bağla');
  });

  it('shows incompatible connection points and refuses them', () => {
    const { ws, board } = wireSetup();
    connect(ws, { componentId: board, pinId: 'J20' }, { componentId: board, pinId: 'J25' });
    ws.engine.setSelection({ components: [], wires: [] });
    const hovers: HoverTarget[] = [];
    ws.engine.on('hoverChange', (hover) => hovers.push(hover));

    // J20 already holds a wire end.
    ws.engine.interaction.pointerMove(pointer(ws, hole(ws, board, 'J20')));
    expect(hovers[hovers.length - 1]).toMatchObject({ kind: 'pin', compatible: false, reason: 'CONNECTION_OCCUPIED' });
    expect(ws.engine.getHoverLabel()?.tone).toBe('error');
    expect(ws.engine.getHoverLabel()?.text).toContain('Bu bağlantı noktası dolu');
    click(ws, hole(ws, board, 'J20'));
    expect(ws.engine.interaction.getOperationKind()).toBeNull();
    expect(ws.messages[ws.messages.length - 1]?.code).toBe('CONNECTION_OCCUPIED');

    // Start on a free hole of the same strip, then try to end on the occupied one.
    click(ws, hole(ws, board, 'I20'));
    expect(ws.engine.interaction.getOperationKind()).toBe('wire-draft');
    const wires = ws.project().wires.length;
    click(ws, hole(ws, board, 'J25'));
    expect(ws.project().wires).toHaveLength(wires);
    expect(ws.engine.interaction.getOperationKind()).toBe('wire-draft');
    expect(ws.messages[ws.messages.length - 1]?.code).toBe('CONNECTION_OCCUPIED');
  });

  it('cancels an incomplete wire without changing the project', () => {
    const { ws, board } = wireSetup();
    const before = ws.project();
    const batches = ws.batches.length;

    click(ws, hole(ws, board, 'A1'));
    click(ws, { x: 0, y: 0, z: 70 });
    click(ws, { x: 30, y: 0, z: 70 });
    // Backspace removes the last routing point, Escape cancels the wire.
    const key = { shiftKey: false, ctrlKey: false, altKey: false };
    expect(ws.engine.interaction.keyDown({ key: 'Backspace', ...key })).toBe(true);
    expect(ws.engine.interaction.getOperationKind()).toBe('wire-draft');
    expect(ws.engine.interaction.keyDown({ key: 'Escape', ...key })).toBe(true);
    expect(ws.engine.interaction.getOperationKind()).toBeNull();

    click(ws, hole(ws, board, 'A2'));
    expect(ws.engine.cancelOperation()).toBe(true);
    click(ws, hole(ws, board, 'A3'));
    expect(ws.engine.interaction.contextClick(pointer(ws, { x: 0, y: 0, z: 0 }))).toBe(true);

    expect(ws.engine.debug.scene.wires.hasDraft).toBe(false);
    expect(ws.project()).toBe(before);
    expect(ws.batches).toHaveLength(batches);
  });

  it('uses the selected wire colour for new wires', () => {
    const { ws, board } = wireSetup();
    ws.engine.setWireColor('#d0312d');
    click(ws, hole(ws, board, 'TN1'));
    ws.engine.setWireColor('#2e9e4f');
    click(ws, hole(ws, board, 'TN20'));
    expect(ws.project().wires[0]?.color).toBe('#2e9e4f');
    expect(ws.engine.getSettings().wireColor).toBe('#2e9e4f');
  });
});

describe('editing wires with the pointer', () => {
  function wired(): { ws: Workspace; circuit: BlinkCircuit; wireId: string } {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const wireId = connect(ws, { componentId: circuit.breadboard, pinId: 'J40' }, { componentId: circuit.breadboard, pinId: 'J50' });
    ws.engine.interaction.insertRoutePoint(wireId, 0, { x: column830(45), y: 26, z: -40 });
    ws.engine.setSelection({ components: [], wires: [] });
    return { ws, circuit, wireId };
  }

  it('selects a wire by clicking it and shows its handles', () => {
    const { ws, wireId } = wired();
    const wires = ws.engine.debug.scene.wires;
    const onWire = wires.getSpanMidpoint(wireId, 0) as Vector3;
    click(ws, onWire);
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [wireId] });
    // 2 ends + 1 routing point + 2 insertion handles.
    expect(ws.engine.debug.scene.markers.count).toBe(5);
  });

  it('moves a routing point by dragging its handle', () => {
    const { ws, wireId } = wired();
    ws.engine.setSelection({ components: [], wires: [wireId] });
    const point = ws.wire(wireId).route.points[0] as Vec3;
    drag(ws, point, { x: point.x + 12, y: point.y, z: point.z - 8 });
    const moved = ws.wire(wireId).route.points[0] as Vec3;
    expect(moved.x).toBeCloseTo(point.x + 12, 2);
    expect(moved.z).toBeCloseTo(point.z - 8, 2);
    expect(moved.y).toBe(point.y);
    expect(ws.batches[ws.batches.length - 1]?.action).toBe('editWireRoute');
    expect(ws.engine.interaction.getActiveRoutePoint()).toBe(0);
  });

  it('inserts routing points by dragging a span and by double-clicking', () => {
    const { ws, wireId } = wired();
    ws.engine.setSelection({ components: [], wires: [wireId] });
    const wires = ws.engine.debug.scene.wires;
    const middle = (wires.getSpanMidpoint(wireId, 1) as Vector3).clone();
    drag(ws, middle, { x: middle.x + 10, y: middle.y, z: middle.z + 15 });
    expect(ws.wire(wireId).route.points).toHaveLength(2);
    expect(ws.wire(wireId).route.points[1]?.x).toBeCloseTo(middle.x + 10, 2);

    const spot = (wires.getSpanMidpoint(wireId, 0) as Vector3).clone();
    ws.engine.interaction.doubleClick(pointer(ws, spot));
    expect(ws.wire(wireId).route.points).toHaveLength(3);
    expect(ws.wire(wireId).route.points[0]?.x).toBeCloseTo(spot.x, 1);
    expect(ws.engine.interaction.getActiveRoutePoint()).toBe(0);
  });

  it('reconnects and disconnects wire ends by dragging them', () => {
    const { ws, circuit, wireId } = wired();
    ws.engine.setSelection({ components: [], wires: [wireId] });
    const wires = ws.engine.debug.scene.wires;

    // Drag the end from J50 to J60.
    drag(ws, wires.getEndTip(wireId, 'end') as Vector3, hole(ws, circuit.breadboard, 'J60'));
    expect(ws.wire(wireId).end.pin).toEqual({ componentId: circuit.breadboard, pinId: 'J60' });
    expect(ws.batches[ws.batches.length - 1]?.action).toBe('reconnectWire');
    expect(ws.netOf({ componentId: circuit.breadboard, pinId: 'J40' })).toEqual(['BB1.J40', 'BB1.J60']);

    // Dropping an end on an occupied hole leaves it loose and explains why.
    drag(ws, wires.getEndTip(wireId, 'end') as Vector3, hole(ws, circuit.breadboard, 'C14'));
    expect(ws.wire(wireId).end.pin).toBeNull();
    expect(ws.messages[ws.messages.length - 1]?.code).toBe('CONNECTION_OCCUPIED');
    expect(ws.batches[ws.batches.length - 1]?.action).toBe('disconnectWire');
    expect(ws.netOf({ componentId: circuit.breadboard, pinId: 'J40' })).toBeNull();

    // Dragging the start to empty bench space disconnects it too; the wire remains.
    drag(ws, wires.getEndTip(wireId, 'start') as Vector3, { x: 150, y: 0, z: 100 });
    const loose = ws.wire(wireId);
    expect(loose.start.pin).toBeNull();
    expect(loose.start.position?.x).toBeCloseTo(150, 1);
    expect(loose.netId).toBeNull();
  });

  it('deletes the active routing point first, then the wire', () => {
    const { ws, wireId } = wired();
    ws.engine.setSelection({ components: [], wires: [wireId] });
    const key = { shiftKey: false, ctrlKey: false, altKey: false };
    click(ws, ws.wire(wireId).route.points[0] as Vec3);
    expect(ws.engine.interaction.getActiveRoutePoint()).toBe(0);
    expect(ws.engine.interaction.keyDown({ key: 'Delete', ...key })).toBe(true);
    expect(ws.wire(wireId).route.points).toHaveLength(0);
    expect(ws.engine.interaction.keyDown({ key: 'Delete', ...key })).toBe(true);
    expect(ws.project().wires.find((wire) => wire.id === wireId)).toBeUndefined();
  });
});

describe('keyboard shortcuts', () => {
  const key = { shiftKey: false, ctrlKey: false, altKey: false };

  it('switches tools and edits the selection', () => {
    const ws = setup();
    const resistor = place(ws, DEF.resistor, 0, 60.96);
    const { interaction } = ws.engine;
    const tools: string[] = [];
    ws.engine.on('toolChange', (tool) => tools.push(tool));
    for (const letter of ['k', 't', 'd', 's']) {
      expect(interaction.keyDown({ key: letter, ...key })).toBe(true);
    }
    expect(tools).toEqual(['wire', 'move', 'rotate', 'select']);

    expect(interaction.keyDown({ key: 'a', ...key, ctrlKey: true })).toBe(true);
    expect(ws.engine.getSelection().components).toEqual([resistor]);

    // R turns clockwise as seen from above: the heading (rotation about +Y) decreases.
    // A point on the component's +X side therefore swings towards +Z (towards the viewer).
    expect(interaction.keyDown({ key: 'r', ...key })).toBe(true);
    expect(ws.component(resistor).transform.rotation.y).toBeCloseTo(-90, 4);
    const pinAfterTurn = ws.engine.getPinWorldPosition({ componentId: resistor, pinId: '2' });
    expect((pinAfterTurn?.z ?? 0) - origin(ws, resistor).z).toBeCloseTo(5.08, 3);
    expect((pinAfterTurn?.x ?? 0) - origin(ws, resistor).x).toBeCloseTo(0, 3);
    expect(interaction.keyDown({ key: 'R', ...key, shiftKey: true })).toBe(true);
    expect(ws.component(resistor).transform.rotation.y).toBeCloseTo(0, 4);
    // The API takes mathematical angles: positive is counter-clockwise seen from above.
    expect(ws.engine.rotateSelection(90)).toBe(true);
    expect(ws.component(resistor).transform.rotation.y).toBeCloseTo(90, 4);
    expect(ws.engine.rotateSelection(-90)).toBe(true);
    expect(ws.component(resistor).transform.rotation.y).toBeCloseTo(0, 4);

    const x = origin(ws, resistor).x;
    expect(interaction.keyDown({ key: 'ArrowRight', ...key })).toBe(true);
    expect(origin(ws, resistor).x - x).toBeCloseTo(2.54, 4);
    const z = origin(ws, resistor).z;
    expect(interaction.keyDown({ key: 'ArrowUp', ...key })).toBe(true);
    expect(origin(ws, resistor).z - z).toBeCloseTo(-2.54, 4);

    expect(interaction.keyDown({ key: 'd', ...key, ctrlKey: true })).toBe(true);
    expect(ws.project().components).toHaveLength(2);
    expect(interaction.keyDown({ key: 'z', ...key, ctrlKey: true })).toBe(true);
    expect(ws.project().components).toHaveLength(1);
    expect(interaction.keyDown({ key: 'z', ...key, ctrlKey: true, shiftKey: true })).toBe(true);
    expect(ws.project().components).toHaveLength(2);

    ws.engine.setSelection({ components: [ws.project().components[1]?.id ?? ''], wires: [] });
    expect(interaction.keyDown({ key: 'Delete', ...key })).toBe(true);
    expect(ws.project().components).toHaveLength(1);
    expect(interaction.keyDown({ key: 'Escape', ...key })).toBe(false);
    expect(interaction.keyDown({ key: 'q', ...key })).toBe(false);
  });
});

describe('surroundings and menus', () => {
  const mug = { id: 'mug', kind: 'mug' as const, position: { x: 100, y: 0, z: 0 }, strength: 1 };

  it('a thing around the circuit is dragged over the bench and tells the host where it is', () => {
    const ws = setup();
    const moves: { id: string; x: number; z: number; done: boolean }[] = [];
    const selected: (string | null)[] = [];
    ws.engine.setSurroundings([mug], 1, { move: (id, position, done) => moves.push({ id, x: position.x, z: position.z, done }), select: (id) => selected.push(id) });
    const before = ws.project();
    drag(ws, { x: 100, y: 48, z: 0 }, { x: 140, y: 48, z: 30 });
    expect(selected).toEqual(['mug']);
    expect(moves.at(-1)).toEqual({ id: 'mug', x: 140, z: 30, done: true });
    expect(moves.filter((move) => move.done)).toHaveLength(1);
    // Nothing of the circuit changes, and Escape puts it back.
    expect(ws.project()).toBe(before);
    drag(ws, { x: 100, y: 48, z: 0 }, { x: 160, y: 48, z: 0 }, { release: false });
    expect(ws.engine.cancelOperation()).toBe(true);
    expect(moves.at(-1)).toEqual({ id: 'mug', x: 100, z: 0, done: true });
    // The sensors of the circuit change while it is dragged: the drag goes on.
    drag(ws, { x: 100, y: 48, z: 0 }, { x: 120, y: 48, z: 0 }, { release: false });
    ws.engine.setProject({ ...ws.project() });
    expect(ws.engine.interaction.getOperationKind()).toBe('prop');
    ws.engine.cancelOperation();
    // Without handlers it is scenery only.
    ws.engine.setSurroundings([mug], 1, null);
    const count = moves.length;
    drag(ws, { x: 100, y: 48, z: 0 }, { x: 160, y: 48, z: 0 });
    expect(moves).toHaveLength(count);
  });

  it('a click of the secondary button selects what is there and asks for a menu', () => {
    const ws = setup();
    const id = place(ws, DEF.resistor, 0, 0);
    ws.engine.setSurroundings([mug], 0.5, null);
    const requests: unknown[] = [];
    ws.engine.on('menuRequest', (request) => requests.push(request.target));
    const right = (x: number, y: number) => ws.engine.interaction.contextClick(pointer(ws, { x, y, z: 0 }, { button: 2 }));
    expect(right(0, 0)).toBe(true);
    expect(ws.engine.getSelection().components).toEqual([id]);
    right(100, 48);
    right(-150, 0);
    expect(requests).toEqual([{ kind: 'component', componentId: id }, { kind: 'prop', propId: 'mug' }, null]);
  });
});
