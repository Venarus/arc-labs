import { Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { CameraController } from '../../src/camera/CameraController';
import { isNavigationTool, NAVIGATION_TOOL_IDS, TOOL_IDS } from '../../src/interaction/types';
import type { PointerInfo } from '../../src/interaction/types';
import type { ComponentDefinition, Vec3 } from '../../src/shared/contract';
import { buildBlinkCircuit, createWorkspace, DEF, place } from '../helpers/workspace';
import type { Workspace } from '../helpers/workspace';

/**
 * Engine features that exist for use inside a host application with toolbars of its own:
 * navigation tools, further standard views, zoom steps, grid visibility, suspended drawing,
 * tool shortcuts that can be turned off, and components without a 3D model.
 */

let workspace: Workspace | null = null;

function setup(options: Parameters<typeof createWorkspace>[0] = {}): Workspace {
  workspace = createWorkspace(options);
  workspace.engine.setCameraState({ projection: 'orthographic', target: { x: 0, y: 0, z: 0 }, distance: 400, azimuth: 0, polar: 0 });
  return workspace;
}

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

function pointer(ws: Workspace, world: Vec3): PointerInfo {
  const screen = ws.engine.worldToViewport(world);
  return ws.engine.pointerAt(screen.x, screen.y);
}

function click(ws: Workspace, world: Vec3): void {
  const info = pointer(ws, world);
  ws.engine.interaction.pointerMove(info);
  ws.engine.interaction.pointerDown(info);
  ws.engine.interaction.pointerUp(info);
}

const key = { shiftKey: false, ctrlKey: false, altKey: false };

describe('navigation tools', () => {
  it('are tools like the editing tools', () => {
    expect(TOOL_IDS).toEqual(['select', 'move', 'rotate', 'wire', 'pan', 'orbit']);
    expect(NAVIGATION_TOOL_IDS).toEqual(['pan', 'orbit']);
    expect(TOOL_IDS.filter((tool) => isNavigationTool(tool))).toEqual(['pan', 'orbit']);
  });

  it('leave the project and the selection alone while the primary button navigates', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    const tools: string[] = [];
    ws.engine.on('toolChange', (tool) => tools.push(tool));
    const hovers: unknown[] = [];
    ws.engine.on('hoverChange', (hover) => hovers.push(hover));
    const before = ws.project();
    const batches = ws.batches.length;
    ws.engine.setSelection({ components: [], wires: [] });

    for (const tool of ['pan', 'orbit'] as const) {
      ws.engine.setTool(tool);
      expect(ws.engine.getTool()).toBe(tool);
      click(ws, ws.component(circuit.arduino).transform.position);
      expect(ws.engine.getSelection()).toEqual({ components: [], wires: [] });
      ws.engine.interaction.doubleClick(pointer(ws, ws.component(circuit.arduino).transform.position));
      // A drag across a component neither moves it nor starts a selection rectangle.
      const from = pointer(ws, ws.component(circuit.arduino).transform.position);
      ws.engine.interaction.pointerDown(from);
      ws.engine.interaction.pointerMove(ws.engine.pointerAt(from.x + 80, from.y + 40));
      expect(ws.engine.interaction.getOperationKind()).toBeNull();
      ws.engine.interaction.pointerUp(ws.engine.pointerAt(from.x + 80, from.y + 40));
    }
    expect(ws.project()).toBe(before);
    expect(ws.batches).toHaveLength(batches);
    expect(tools).toEqual(['pan', 'orbit']);
    // Nothing is offered for picking either: no hover highlight while navigating.
    expect(hovers).toEqual([]);

    ws.engine.setTool('select');
    click(ws, ws.component(circuit.arduino).transform.position);
    expect(ws.engine.getSelection().components).toEqual([circuit.arduino]);
  });

  it('keep an existing selection and hide the handles of a selected wire', () => {
    const ws = setup();
    const circuit = buildBlinkCircuit(ws);
    ws.engine.setSelection({ components: [], wires: [circuit.wireSignal] });
    const handles = ws.engine.debug.scene.markers.count;
    expect(handles).toBeGreaterThan(0);
    ws.engine.setTool('orbit');
    expect(ws.engine.debug.scene.markers.count).toBe(0);
    click(ws, { x: 200, y: 0, z: 110 });
    expect(ws.engine.getSelection().wires).toEqual([circuit.wireSignal]);
    ws.engine.setTool('select');
    expect(ws.engine.debug.scene.markers.count).toBe(handles);
  });

  it('have Turkish and English names', () => {
    const ws = setup();
    expect(ws.engine.i18n.t('tool.pan')).toBe('Kaydır');
    expect(ws.engine.i18n.t('tool.orbit')).toBe('Yörünge');
    ws.engine.setLocale('en');
    expect(ws.engine.i18n.t('tool.pan')).toBe('Pan');
    expect(ws.engine.i18n.t('tool.orbit')).toBe('Orbit');
  });
});

describe('tool shortcuts', () => {
  it('switch tools by default', () => {
    const ws = setup();
    expect(ws.engine.interaction.keyDown({ key: 'k', ...key })).toBe(true);
    expect(ws.engine.getTool()).toBe('wire');
    expect(ws.engine.interaction.keyDown({ key: 'T', ...key })).toBe(true);
    expect(ws.engine.getTool()).toBe('move');
  });

  it('can be turned off for a host that shows the active tool itself', () => {
    const ws = setup({ settings: { toolShortcuts: false } });
    for (const name of ['s', 't', 'd', 'k']) {
      expect(ws.engine.interaction.keyDown({ key: name, ...key })).toBe(false);
    }
    expect(ws.engine.getTool()).toBe('select');
    // The host still switches tools, and the other shortcuts still work.
    ws.engine.setTool('wire');
    expect(ws.engine.getTool()).toBe('wire');
    const resistor = place(ws, DEF.resistor, 0, 60.96);
    ws.engine.setSelection({ components: [resistor], wires: [] });
    expect(ws.engine.interaction.keyDown({ key: 'r', ...key })).toBe(true);
    expect(ws.component(resistor).transform.rotation.y).toBe(-90);
    expect(ws.engine.interaction.keyDown({ key: 'Delete', ...key })).toBe(true);
    expect(ws.project().components).toHaveLength(0);
  });
});

describe('views and zoom for a host toolbar', () => {
  it('looks from the right, the back and the left; never from below', () => {
    const camera = new CameraController();
    camera.setViewport(1280, 720);
    const direction = new Vector3();

    camera.setView('right', { animate: false });
    expect(camera.getState()).toMatchObject({ azimuth: 90, polar: 90 });
    expect(camera.getViewDirection(direction).x).toBeCloseTo(-1, 9);

    camera.setView('back', { animate: false });
    expect(camera.getState().polar).toBe(90);
    expect(Math.abs(camera.getState().azimuth)).toBe(180);
    expect(camera.getViewDirection(direction).z).toBeCloseTo(1, 9);

    camera.setView('left', { animate: false });
    expect(camera.getState().polar).toBe(90);
    expect(camera.getViewDirection(direction).x).toBeCloseTo(1, 9);

    for (const preset of ['top', 'front', 'right', 'back', 'left', 'isometric'] as const) {
      camera.setView(preset, { animate: false });
      expect(camera.camera.position.y).toBeGreaterThanOrEqual(camera.target.y - 1e-9);
    }
  });

  it('zooms in steps around the centre of the view and respects the distance limits', () => {
    const ws = setup();
    ws.engine.setCameraState({ projection: 'perspective', target: { x: 10, y: 0, z: -5 }, distance: 300, azimuth: 30, polar: 50 });
    ws.engine.zoomBy(0.8);
    expect(ws.engine.getCameraState().distance).toBeCloseTo(240, 6);
    expect(ws.engine.getCameraState().target).toEqual({ x: 10, y: 0, z: -5 });
    ws.engine.zoomBy(1 / 0.8);
    expect(ws.engine.getCameraState().distance).toBeCloseTo(300, 6);
    for (let step = 0; step < 60; step += 1) {
      ws.engine.zoomBy(0.8);
    }
    expect(ws.engine.getCameraState().distance).toBe(12);
    for (let step = 0; step < 60; step += 1) {
      ws.engine.zoomBy(1.25);
    }
    expect(ws.engine.getCameraState().distance).toBe(6000);
    ws.engine.zoomBy(Number.NaN);
    ws.engine.zoomBy(-1);
    expect(ws.engine.getCameraState().distance).toBe(6000);
  });
});

describe('grid lines and suspended drawing', () => {
  it('hides the grid lines without touching snapping or the project', () => {
    const ws = setup();
    const before = ws.project();
    expect(ws.engine.isGridVisible()).toBe(true);
    ws.engine.setGridVisible(false);
    expect(ws.engine.isGridVisible()).toBe(false);
    expect(ws.engine.getSettings().gridSnap).toBe(true);
    ws.engine.setGridVisible(true);
    expect(ws.engine.isGridVisible()).toBe(true);
    expect(ws.project()).toBe(before);
    expect(ws.batches).toHaveLength(0);
  });

  it('cancels the operation in progress when drawing is suspended, and keeps following the project', () => {
    const ws = setup();
    expect(ws.engine.isRenderingSuspended()).toBe(false);
    expect(ws.engine.beginPlacement(DEF.resistor)).toBe(true);
    ws.engine.setRenderingSuspended(true);
    expect(ws.engine.isRenderingSuspended()).toBe(true);
    expect(ws.engine.interaction.getOperationKind()).toBeNull();
    // Hidden, not disconnected: edits made elsewhere still arrive.
    const resistor = place(ws, DEF.resistor, 0, 60.96);
    expect(ws.engine.getStats().scene.instances).toBe(1);
    ws.engine.setRenderingSuspended(false);
    expect(ws.engine.isRenderingSuspended()).toBe(false);
    expect(ws.component(resistor).name).toBe('R1');
  });
});

describe('components without a 3D model', () => {
  const bare: ComponentDefinition = {
    id: 'sample.source',
    version: '1.0.0',
    name: 'DC Gerilim Kaynağı',
    names: { tr: 'DC Gerilim Kaynağı', en: 'DC Voltage Source' },
    category: 'power-sources',
    designatorPrefix: 'V',
    dimensions: { x: 26.5, y: 48.5, z: 17.5 },
    bounds: { min: { x: -13.25, y: 0, z: -8.75 }, max: { x: 13.25, y: 48.5, z: 8.75 } },
    pins: [
      { id: 'pos', name: '+', contact: 'lead', position: { x: -6.35, y: 0, z: 0 } },
      { id: 'neg', name: '-', contact: 'lead', position: { x: 6.35, y: 0, z: 0 } },
    ],
    placement: { mounting: 'free' },
  };

  it('are placed, wired and counted like any other component, drawn as a box', async () => {
    const ws = setup();
    ws.engine.registerComponentDefinition(bare);
    const source = place(ws, 'sample.source', 60, 60);
    const resistor = place(ws, DEF.resistor, 0, 60.96);
    const wire = ws.engine.connectPins({ componentId: source, pinId: 'pos' }, { componentId: resistor, pinId: '1' });
    expect(wire).not.toBeNull();
    expect(ws.component(source).name).toBe('V1');
    expect(ws.netOf({ componentId: source, pinId: 'pos' })).toEqual(['R1.1', 'V1.pos']);

    const preload = await ws.engine.preloadAssets(['sample.source']);
    expect(preload).toEqual([{ definitionId: 'sample.source', ok: true, loadTimeMs: 0, warnings: [], error: null }]);
    await ws.engine.preloadAssets([DEF.resistor]);
    const stats = ws.engine.getStats();
    expect(stats.scene.instances).toBe(2);
    // The resistor has a model, the source has none; nothing was requested for the source.
    expect(stats.assets.assets).toBe(1);
    expect(ws.messages.filter((message) => message.level !== 'info')).toEqual([]);
    // The box stands on the bench and can be picked.
    click(ws, { x: ws.component(source).transform.position.x, y: 20, z: ws.component(source).transform.position.z });
    expect(ws.engine.getSelection().components).toEqual([source]);
  });

  it('are named in the language of the interface when a placement is refused', () => {
    const ws = setup();
    ws.engine.registerComponentDefinition(bare);
    place(ws, 'sample.source', 0, 0);
    ws.engine.setLocale('en');
    expect(ws.engine.placeComponent('sample.source', { x: 0, y: 0, z: 0 })).toBeNull();
    expect(ws.messages[ws.messages.length - 1]?.text).toContain('DC Voltage Source');
    ws.engine.setLocale('tr');
    expect(ws.engine.placeComponent('sample.source', { x: 0, y: 0, z: 0 })).toBeNull();
    expect(ws.messages[ws.messages.length - 1]?.text).toContain('DC Gerilim Kaynağı');
  });
});
