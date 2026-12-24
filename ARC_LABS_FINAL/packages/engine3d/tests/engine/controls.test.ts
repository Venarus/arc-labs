import { Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { validateComponentDefinition } from '../../src/components/definitionValidation';
import {
  ADJUST_FULL_RANGE_PX,
  clickedValue,
  controlChannels,
  controlFraction,
  CYCLE_STEP_PX,
  describeControlValue,
  draggedValue,
  mergeVisualState,
} from '../../src/components/partControls';
import { resolveDefinition } from '../../src/components/resolvedDefinition';
import type { DisplaySource } from '../../src/engine/SceneController';
import type { PointerInfo } from '../../src/interaction/types';
import type { ComponentDefinition, PartControl, Vec3, VisualBinding } from '../../src/shared/contract';
import { createWorkspace, DEF, place, testDefinitions } from '../helpers/workspace';
import type { Workspace } from '../helpers/workspace';

/**
 * Parts of a model that are operated with the pointer, and screens the host draws on.
 *
 * None of the temporary test assets declares a control. The push button stands in: its plunger
 * is a node of its own, which is all a control needs. The tests give it the declarations of a
 * push button, a potentiometer, a range selector and an instrument screen in turn.
 */

let workspace: Workspace | null = null;

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

const PRESS: VisualBinding = { id: 'press', kind: 'translate', node: 'plunger', channel: 'closed', axis: { x: 0, y: -1, z: 0 }, distance: 0.35 };
const TURN: VisualBinding = { id: 'turn', kind: 'rotate', node: 'plunger', channel: 'positionDeg', axis: { x: 0, y: 1, z: 0 }, pivot: { x: 0, y: 0, z: 0 } };

const MOMENTARY: PartControl = { id: 'press', node: 'plunger', property: 'pressed', action: 'momentary', label: 'Buton', channel: 'closed', from: 0, to: 1 };
const KNOB: PartControl = {
  id: 'knob',
  node: 'plunger',
  property: 'position',
  action: 'adjust',
  min: 0,
  max: 1,
  label: 'Konum',
  channel: 'positionDeg',
  from: -140,
  to: 140,
};
const SELECTOR: PartControl = {
  id: 'selector',
  node: 'plunger',
  property: 'mode',
  action: 'cycle',
  options: ['off', 'dc-voltage', 'ac-voltage', 'resistance'],
  optionLabels: ['Kapalı', 'DC gerilim', 'AC gerilim', 'Direnç'],
  label: 'Ölçüm kipi',
  channel: 'positionDeg',
  from: 120,
  to: -120,
};

function buttonDefinition(patch: Partial<ComponentDefinition>): ComponentDefinition {
  const original = testDefinitions().find((definition) => definition.id === DEF.button) as ComponentDefinition;
  return { ...original, ...patch };
}

async function setup(patch: Partial<ComponentDefinition>): Promise<{ ws: Workspace; part: string }> {
  workspace = createWorkspace();
  const ws = workspace;
  ws.engine.registerComponentDefinition(buttonDefinition(patch));
  place(ws, DEF.breadboard830, 0, 0);
  const part = place(ws, DEF.button, 0, 0);
  // Parts are picked on the loaded model.
  await ws.engine.loadProject(ws.project());
  // Seen from straight above, world positions map to pixels predictably.
  ws.engine.setCameraState({ projection: 'orthographic', target: { x: 0, y: 0, z: 0 }, distance: 400, azimuth: 0, polar: 0 });
  return { ws, part };
}

type Modifiers = Partial<Pick<PointerInfo, 'shiftKey' | 'ctrlKey' | 'altKey' | 'button'>>;

function pointerAt(ws: Workspace, world: Vec3 | Vector3, modifiers: Modifiers = {}, shiftPx = 0): PointerInfo {
  const screen = ws.engine.worldToViewport({ x: world.x, y: world.y, z: world.z });
  return ws.engine.pointerAt(screen.x + shiftPx, screen.y, modifiers);
}

/** World position of the top of the plunger of the test push button. */
function plungerOf(ws: Workspace, id: string): Vec3 {
  const { x, y, z } = ws.component(id).transform.position;
  return { x, y: y + 5, z };
}

function props(ws: Workspace, id: string): Record<string, unknown> {
  return ws.component(id).properties ?? {};
}

function node(ws: Workspace, id: string) {
  const state = ws.engine.debug.scene.getVisual(id)?.inspectDynamicNode('plunger');
  if (!state) {
    throw new Error('The plunger is not a node of its own');
  }
  return state;
}

describe('part controls: arithmetic', () => {
  it('places a control between the ends of its property', () => {
    expect(controlFraction(KNOB, 0.25)).toBeCloseTo(0.25, 12);
    expect(controlFraction(KNOB, 7)).toBe(1);
    expect(controlFraction(SELECTOR, 'ac-voltage')).toBeCloseTo(2 / 3, 12);
    expect(controlFraction(SELECTOR, 'no-such-mode')).toBeNull();
    expect(controlFraction(MOMENTARY, true)).toBe(1);
    expect(controlFraction(MOMENTARY, undefined)).toBeNull();
    // Options that are numbers written as text (the steps of a range switch) match their number.
    const range: PartControl = { ...SELECTOR, options: ['0.001', '0.002', '0.005'] };
    expect(controlFraction(range, 0.002)).toBeCloseTo(0.5, 12);
  });

  it('turns properties into the channels of the visual bindings', () => {
    const definition = resolveDefinition(buttonDefinition({ visualBindings: [TURN], controls: [KNOB], defaultProperties: { position: 0.5 } }));
    // The default of the definition applies until the component has a value of its own.
    expect(controlChannels({ properties: {} }, definition)).toEqual({ positionDeg: 0 });
    expect(controlChannels({ properties: { position: 1 } }, definition)).toEqual({ positionDeg: 140 });
    expect(controlChannels({ properties: { position: 0 } }, definition)).toEqual({ positionDeg: -140 });
    expect(controlChannels({ properties: {} }, resolveDefinition(buttonDefinition({})))).toBeNull();
  });

  it('keeps a control where its property puts it and takes every other channel from the simulation', () => {
    expect(mergeVisualState({ positionDeg: 5 }, { brightness: 1, channels: { positionDeg: 80, shaftDeg: 30 } })).toEqual({
      brightness: 1,
      channels: { positionDeg: 5, shaftDeg: 30 },
    });
    expect(mergeVisualState(null, undefined)).toBeNull();
    expect(mergeVisualState({ a: 1 }, null)).toEqual({ channels: { a: 1 } });
  });

  it('steps a selector with clicks and drags, and stops a drag at the ends', () => {
    expect(clickedValue(SELECTOR, 'off')).toBe('dc-voltage');
    expect(clickedValue(SELECTOR, 'resistance')).toBe('off');
    expect(clickedValue(SELECTOR, 'off', true)).toBe('resistance');
    expect(draggedValue(SELECTOR, 'off', CYCLE_STEP_PX * 2 + 3)).toBe('ac-voltage');
    expect(draggedValue(SELECTOR, 'off', -500)).toBe('off');
    expect(draggedValue(SELECTOR, 'dc-voltage', 5000)).toBe('resistance');
    expect(clickedValue({ ...MOMENTARY, action: 'toggle' }, false)).toBe(true);
    expect(clickedValue({ ...MOMENTARY, action: 'toggle', options: ['1', '3'] }, '3')).toBe('1');
    expect(clickedValue(KNOB, 0.2)).toBeUndefined();
  });

  it('adjusts a number in proportion to the drag, on the step grid and inside the range', () => {
    expect(draggedValue(KNOB, 0, ADJUST_FULL_RANGE_PX / 2)).toBeCloseTo(0.5, 12);
    expect(draggedValue(KNOB, 0.9, ADJUST_FULL_RANGE_PX)).toBe(1);
    expect(draggedValue(KNOB, 0.1, -ADJUST_FULL_RANGE_PX)).toBe(0);
    const volts: PartControl = { ...KNOB, min: 0, max: 30, step: 0.1 };
    expect(draggedValue(volts, 5, ADJUST_FULL_RANGE_PX / 30)).toBeCloseTo(6, 12);
    expect(draggedValue(volts, 5, 1)).toBeCloseTo(5.1, 12);
    // An endless shaft runs around.
    const shaft: PartControl = { ...KNOB, min: 0, max: 360, step: 1, wrap: true };
    expect(draggedValue(shaft, 350, ADJUST_FULL_RANGE_PX / 18)).toBeCloseTo(10, 12);
    expect(draggedValue(shaft, 10, -ADJUST_FULL_RANGE_PX / 18)).toBeCloseTo(350, 12);
  });

  it('describes values with option labels and units', () => {
    expect(describeControlValue(SELECTOR, 'ac-voltage', 'tr')).toBe('AC gerilim');
    expect(describeControlValue({ ...KNOB, unit: 'V' }, 12.5, 'tr')).toBe('12,5 V');
    expect(describeControlValue(KNOB, 0.255, 'tr')).toBe('0,255');
    expect(describeControlValue({ ...KNOB, unit: 'F' }, 1.5e-11, 'tr')).toBe('15 pF');
    expect(describeControlValue({ ...KNOB, unit: 'Ω' }, 4700, 'tr')).toBe('4,7 kΩ');
    expect(describeControlValue(MOMENTARY, true, 'tr')).toBeNull();
  });
});

describe('part controls: definitions', () => {
  it('accepts controls on nodes of visual bindings and rejects the rest', () => {
    const reasons = (definition: ComponentDefinition): string[] =>
      validateComponentDefinition(definition)
        .filter((entry) => entry.severity === 'error')
        .map((entry) => String(entry.params.reason ?? entry.code));
    expect(reasons(buttonDefinition({ visualBindings: [PRESS], controls: [MOMENTARY] }))).toEqual([]);
    expect(reasons(buttonDefinition({ visualBindings: [TURN], controls: [SELECTOR] }))).toEqual([]);
    // A part that is not a node of its own cannot be taken hold of.
    expect(reasons(buttonDefinition({ visualBindings: [PRESS], controls: [{ ...MOMENTARY, node: 'body' }] }))).toEqual(['control-node:press']);
    expect(reasons(buttonDefinition({ visualBindings: [TURN], controls: [{ ...SELECTOR, options: undefined }] }))).toEqual(['control-options:selector']);
    expect(reasons(buttonDefinition({ visualBindings: [TURN], controls: [{ ...KNOB, max: 0 }] }))).toEqual(['control-range:knob']);
    expect(reasons(buttonDefinition({ visualBindings: [TURN], controls: [KNOB, KNOB] }))).toEqual(['ID_DUPLICATE']);
    expect(reasons(buttonDefinition({ visualBindings: [{ id: 'screen', kind: 'display', node: 'plunger', channel: 'display' }] }))).toEqual([]);
  });
});

describe('part controls: operating a part in the 3D view', () => {
  it('holds a push button down while the pointer is down', async () => {
    const { ws, part } = await setup({ visualBindings: [PRESS], controls: [MOMENTARY], defaultProperties: { pressed: false } });
    const { interaction } = ws.engine;
    const kinds: Array<string | null> = [];
    ws.engine.on('operationChange', (kind) => kinds.push(kind));
    const before = ws.batches.length;
    const at = pointerAt(ws, plungerOf(ws, part));

    interaction.pointerMove(at);
    expect(ws.engine.getHoverLabel()?.text).toBe('Buton · basmak için tıklayıp tutun (Shift: basılı kalır)');
    expect(node(ws, part).offset.y).toBe(0);

    interaction.pointerDown(at);
    expect(ws.component(part).properties).toMatchObject({ pressed: true });
    expect(node(ws, part).offset.y).toBeCloseTo(-0.35, 6);
    expect(kinds).toEqual(['control']);

    interaction.pointerUp(at);
    expect(ws.component(part).properties).toMatchObject({ pressed: false });
    expect(node(ws, part).offset.y).toBeCloseTo(0, 6);
    expect(kinds).toEqual(['control', null]);

    // Two changes of one property: one gesture for the undo history of the host.
    const batches = ws.batches.slice(before);
    expect(batches.map((batch) => batch.action)).toEqual(['operateControl', 'operateControl']);
    expect(new Set(batches.map((batch) => batch.coalesceKey))).toEqual(new Set([`control:${part}:pressed`]));
    expect(batches[0]?.commands).toEqual([{ type: 'component.update', componentId: part, patch: { properties: { pressed: true } } }]);
    // Operating a part neither selects nor moves the component.
    expect(ws.engine.getSelection()).toEqual({ components: [], wires: [] });
    expect(ws.component(part).transform.position).toEqual({ x: 0, y: ws.component(part).transform.position.y, z: 0 });
  });

  it('keeps the button pressed when it is let go with Shift, and lets go when the operation is cancelled', async () => {
    const { ws, part } = await setup({ visualBindings: [PRESS], controls: [MOMENTARY], defaultProperties: { pressed: false } });
    const { interaction } = ws.engine;
    const at = pointerAt(ws, plungerOf(ws, part));
    interaction.pointerDown(at);
    interaction.pointerUp(pointerAt(ws, plungerOf(ws, part), { shiftKey: true }));
    expect(ws.component(part).properties).toMatchObject({ pressed: true });
    expect(node(ws, part).offset.y).toBeCloseTo(-0.35, 6);

    interaction.pointerDown(at);
    interaction.pointerUp(at);
    expect(ws.component(part).properties).toMatchObject({ pressed: false });

    interaction.pointerDown(at);
    expect(ws.component(part).properties).toMatchObject({ pressed: true });
    interaction.cancelOperation();
    expect(ws.component(part).properties).toMatchObject({ pressed: false });
  });

  it('turns a knob with a drag: the property changes, the part follows, the gesture is one undo step', async () => {
    const { ws, part } = await setup({ visualBindings: [TURN], controls: [KNOB], defaultProperties: { position: 0 } });
    const { interaction } = ws.engine;
    // The knob stands where the default of the definition puts it.
    expect(node(ws, part).rotationDeg).toBeCloseTo(140, 4);
    const before = ws.batches.length;
    const start = pointerAt(ws, plungerOf(ws, part));

    interaction.pointerMove(start);
    expect(ws.engine.getHoverLabel()?.text).toBe('Konum: 0 · ayarlamak için sağa/sola sürükleyin');
    interaction.pointerDown(start);
    for (const shift of [40, 80, ADJUST_FULL_RANGE_PX / 2]) {
      interaction.pointerMove(pointerAt(ws, plungerOf(ws, part), {}, shift));
    }
    expect(props(ws, part).position).toBeCloseTo(0.5, 12);
    expect(node(ws, part).rotationDeg).toBeCloseTo(0, 4);
    expect(ws.engine.getHoverLabel()?.text).toBe('Konum: 0,5');

    interaction.pointerMove(pointerAt(ws, plungerOf(ws, part), {}, ADJUST_FULL_RANGE_PX * 2));
    interaction.pointerUp(pointerAt(ws, plungerOf(ws, part), {}, ADJUST_FULL_RANGE_PX * 2));
    expect(props(ws, part).position).toBe(1);
    expect(node(ws, part).rotationDeg).toBeCloseTo(140, 4);

    const batches = ws.batches.slice(before);
    expect(batches.length).toBeGreaterThanOrEqual(4);
    expect(new Set(batches.map((batch) => batch.coalesceKey))).toEqual(new Set([`control:${part}:position`]));
    // A drag that began on the knob moved the knob, not the component.
    expect(ws.component(part).transform.position.x).toBe(0);
    expect(ws.engine.getSelection().components).toEqual([]);
  });

  it('steps a selector with a click, backwards with Shift, and through several positions with a drag', async () => {
    const { ws, part } = await setup({ visualBindings: [TURN], controls: [SELECTOR], defaultProperties: { mode: 'off' } });
    const { interaction } = ws.engine;
    const at = pointerAt(ws, plungerOf(ws, part));
    interaction.pointerMove(at);
    expect(ws.engine.getHoverLabel()?.text).toBe('Ölçüm kipi: Kapalı · tıklama: sonraki konum (Shift: önceki), sürükleme: çevirir');

    interaction.pointerDown(at);
    interaction.pointerUp(at);
    expect(props(ws, part).mode).toBe('dc-voltage');
    expect(node(ws, part).rotationDeg).toBeCloseTo(40, 4);

    interaction.pointerDown(pointerAt(ws, plungerOf(ws, part), { shiftKey: true }));
    interaction.pointerUp(pointerAt(ws, plungerOf(ws, part), { shiftKey: true }));
    expect(props(ws, part).mode).toBe('off');

    interaction.pointerDown(at);
    interaction.pointerMove(pointerAt(ws, plungerOf(ws, part), {}, CYCLE_STEP_PX * 3 + 2));
    interaction.pointerUp(pointerAt(ws, plungerOf(ws, part), {}, CYCLE_STEP_PX * 3 + 2));
    expect(props(ws, part).mode).toBe('resistance');
    expect(node(ws, part).rotationDeg).toBeCloseTo(120, 4);
  });

  it('leaves parts alone with the move tool and with Ctrl, where the click belongs to the component', async () => {
    const { ws, part } = await setup({ visualBindings: [PRESS], controls: [MOMENTARY], defaultProperties: { pressed: false } });
    const { interaction } = ws.engine;
    const at = pointerAt(ws, plungerOf(ws, part), { ctrlKey: true });
    interaction.pointerDown(at);
    interaction.pointerUp(at);
    expect(props(ws, part).pressed).toBe(false);
    expect(ws.engine.getSelection().components).toEqual([part]);

    ws.engine.setTool('move');
    const plain = pointerAt(ws, plungerOf(ws, part));
    interaction.pointerMove(plain);
    interaction.pointerDown(plain);
    interaction.pointerUp(plain);
    expect(props(ws, part).pressed).toBe(false);
    expect(ws.batches.some((batch) => batch.action === 'operateControl')).toBe(false);
  });

  it('shows what the simulation reports for a state and keeps the control at its property otherwise', async () => {
    const { ws, part } = await setup({ visualBindings: [PRESS], controls: [MOMENTARY], defaultProperties: { pressed: false } });
    // "closed" is a state of the contact that the simulation reports by name: it is shown as reported.
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { closed: true } } });
    expect(node(ws, part).offset.y).toBeCloseTo(-0.35, 6);
    ws.engine.clearSimulationState();
    expect(node(ws, part).offset.y).toBeCloseTo(0, 6);
    // Without a simulation the property alone decides.
    expect(ws.engine.setComponentProperty(part, 'pressed', true)).toBe(true);
    expect(node(ws, part).offset.y).toBeCloseTo(-0.35, 6);
    // A result that still carries the old position of the control does not move it back.
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { channels: { closed: 0 } } } });
    expect(node(ws, part).offset.y).toBeCloseTo(-0.35, 6);
  });
});

describe('screens the host draws on', () => {
  const SCREEN: VisualBinding = { id: 'display', kind: 'display', node: 'plunger', channel: 'display' };
  /** Stands in for a canvas: the engine only hands the picture to the GPU, which is absent here. */
  const picture = (): DisplaySource => ({ width: 64, height: 32 }) as unknown as DisplaySource;

  it('shows a picture on the screen node and returns to the model when it is removed', async () => {
    const { ws, part } = await setup({ visualBindings: [SCREEN] });
    expect(ws.engine.getDisplayComponents()).toEqual([part]);
    expect(node(ws, part)).toMatchObject({ display: false, promoted: false });

    const canvas = picture();
    expect(ws.engine.setComponentDisplay(part, canvas)).toBe(true);
    expect(node(ws, part)).toMatchObject({ display: true, promoted: true });
    expect(ws.engine.refreshComponentDisplay(part)).toBe(true);
    // Simulation states leave a screen alone.
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { brightness: 1 } } });
    expect(node(ws, part)).toMatchObject({ display: true, promoted: true });

    expect(ws.engine.setComponentDisplay(part, null)).toBe(true);
    expect(node(ws, part)).toMatchObject({ display: false, promoted: false });
    expect(ws.engine.refreshComponentDisplay(part)).toBe(false);
    expect(ws.engine.debug.scene.displayCount).toBe(0);
  });

  it('lets lamps shine through the material of the model, while a glass is covered by the picture', async () => {
    const glass = await setup({ visualBindings: [SCREEN] });
    expect(glass.ws.engine.setComponentDisplay(glass.part, picture())).toBe(true);
    expect(node(glass.ws, glass.part)).toMatchObject({ display: true, lamps: false });
    glass.ws.dispose();

    const { ws, part } = await setup({ visualBindings: [{ ...SCREEN, surface: 'lamps' }] });
    expect(node(ws, part)).toMatchObject({ display: false, lamps: false });
    expect(ws.engine.setComponentDisplay(part, picture())).toBe(true);
    expect(node(ws, part)).toMatchObject({ display: true, lamps: true, promoted: true });
    // The lamps stay lamps when the model is rebuilt, and go dark with the picture.
    ws.engine.registerComponentDefinition(buttonDefinition({ visualBindings: [{ ...SCREEN, surface: 'lamps' }], name: 'Lambalı parça' }));
    await ws.engine.debug.scene.whenAssetsSettled();
    expect(node(ws, part)).toMatchObject({ display: true, lamps: true });
    expect(ws.engine.setComponentDisplay(part, null)).toBe(true);
    expect(node(ws, part)).toMatchObject({ display: false, lamps: false, promoted: false });
  });

  it('keeps the picture when the model is rebuilt and drops it with the component', async () => {
    const { ws, part } = await setup({ visualBindings: [SCREEN] });
    expect(ws.engine.setComponentDisplay(part, picture())).toBe(true);
    ws.engine.registerComponentDefinition(buttonDefinition({ visualBindings: [SCREEN], name: 'Ekranlı parça' }));
    await ws.engine.debug.scene.whenAssetsSettled();
    expect(node(ws, part)).toMatchObject({ display: true });

    ws.engine.setSelection({ components: [part], wires: [] });
    expect(ws.engine.deleteSelection()).toBe(true);
    expect(ws.engine.debug.scene.displayCount).toBe(0);
  });

  it('paints a node with the colour of a property and returns to the model colour for the standard one', async () => {
    const PAINT: VisualBinding = { id: 'insulation', kind: 'color', node: 'plunger', channel: 'color' };
    const { ws, part } = await setup({ visualBindings: [PAINT], defaultProperties: { color: '#c22b2e' } });
    // In its standard colour the part keeps the material of the model and stays in the instancing pool.
    expect(node(ws, part)).toMatchObject({ promoted: false, colorHex: null });

    expect(ws.engine.setComponentProperty(part, 'color', '#2463C4')).toBe(true);
    expect(node(ws, part)).toMatchObject({ promoted: true, colorHex: '#2463c4' });
    // A simulation state does not take the paint off.
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { brightness: 0.5 } } });
    expect(node(ws, part)).toMatchObject({ promoted: true, colorHex: '#2463c4' });
    ws.engine.clearSimulationState();
    expect(node(ws, part)).toMatchObject({ promoted: true, colorHex: '#2463c4' });

    expect(ws.engine.setComponentProperty(part, 'color', '#c22b2e')).toBe(true);
    expect(node(ws, part)).toMatchObject({ promoted: false, colorHex: null });
    // Something that is not a colour paints nothing.
    expect(ws.engine.setComponentProperty(part, 'color', 'kırmızı')).toBe(true);
    expect(node(ws, part)).toMatchObject({ promoted: false });
  });

  it('refuses a component without a screen', async () => {
    const { ws, part } = await setup({ visualBindings: [PRESS] });
    expect(ws.engine.getDisplayComponents()).toEqual([]);
    expect(ws.engine.setComponentDisplay(part, picture())).toBe(false);
    expect(ws.engine.setComponentDisplay('no-such-component', picture())).toBe(false);
  });
});
