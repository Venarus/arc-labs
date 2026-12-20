import { afterEach, describe, expect, it } from 'vitest';
import { buildBlinkCircuit, column830, createWorkspace, DEF, place } from '../helpers/workspace';
import type { Workspace } from '../helpers/workspace';

/**
 * The shadow map is the most expensive thing a frame can contain: it draws the whole scene a
 * second time. It must therefore be redrawn only when something that casts a shadow really
 * moved - not when the camera moves, when levels of detail switch, when something is merely
 * highlighted, or while a wire under construction follows the pointer.
 *
 * `SceneController.prepareFrame()` returns true exactly when the shadow map has to be redrawn.
 */

let workspace: Workspace | null = null;

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

describe('shadow map invalidation', () => {
  it('leaves the shadow map alone for changes of appearance and redraws it when geometry moves', async () => {
    workspace = createWorkspace({ quality: 'medium' });
    const ws = workspace;
    const { engine } = ws;
    await engine.preloadAssets();
    const circuit = buildBlinkCircuit(ws);
    const button = place(ws, DEF.button, column830(41), 0);
    const scene = engine.debug.scene;
    const needsShadowPass = (): boolean => scene.prepareFrame(engine.camera);

    engine.setCameraState({ projection: 'perspective', target: { x: 0, y: 8, z: 0 }, distance: 300, azimuth: 24, polar: 50 });
    engine.setSelection({ components: [], wires: [] });
    needsShadowPass();
    expect(needsShadowPass()).toBe(false);

    // --- appearance only ------------------------------------------------------------------
    engine.setSelection({ components: [circuit.resistor, circuit.arduino], wires: [] });
    expect(needsShadowPass()).toBe(false);
    engine.setSelection({ components: [], wires: [circuit.wireSignal] });
    expect(needsShadowPass()).toBe(false);
    engine.highlightNet(ws.project().nets[0]?.id ?? null);
    expect(needsShadowPass()).toBe(false);
    engine.highlightNet(null);
    engine.setSelection({ components: [], wires: [] });
    expect(needsShadowPass()).toBe(false);

    // Orbiting and zooming far out switches levels of detail, but nothing moved.
    const lodNear = scene.getVisual(circuit.breadboard)?.currentLod;
    engine.camera.orbitByAngles(0.6, 0.1);
    expect(needsShadowPass()).toBe(false);
    engine.setCameraState({ projection: 'perspective', target: { x: 0, y: 8, z: 0 }, distance: 2400, azimuth: 60, polar: 40 });
    expect(needsShadowPass()).toBe(false);
    expect(scene.getVisual(circuit.breadboard)?.currentLod).not.toBe(lodNear);
    engine.setCameraState({ projection: 'perspective', target: { x: 0, y: 8, z: 0 }, distance: 300, azimuth: 24, polar: 50 });
    expect(needsShadowPass()).toBe(false);
    expect(scene.getVisual(circuit.breadboard)?.currentLod).toBe(lodNear);

    // A lit LED changes a material, not a shape.
    engine.applySimulationState({ source: 'test', componentStates: { [circuit.led]: { brightness: 1 } } });
    expect(needsShadowPass()).toBe(false);
    engine.clearSimulationState();
    expect(needsShadowPass()).toBe(false);

    // A new colour or name does not move a wire; neither do stored view settings.
    engine.setSelection({ components: [], wires: [circuit.wireGround] });
    expect(engine.setWireColor('#8a4fd3')).toBe(true);
    expect(needsShadowPass()).toBe(false);
    engine.setSelection({ components: [], wires: [] });
    expect(engine.commitViewSettings()).toBe(true);
    expect(needsShadowPass()).toBe(false);

    // The wire under construction follows the pointer without touching the shadow map.
    engine.setTool('wire');
    expect(engine.interaction.beginWire({ componentId: circuit.breadboard, pinId: 'J40' })).toBe(true);
    needsShadowPass();
    for (const [x, y] of [[300, 200], [520, 260], [700, 420]] as const) {
      engine.interaction.pointerMove(engine.pointerAt(x, y));
      expect(needsShadowPass()).toBe(false);
    }
    expect(scene.wires.hasDraft).toBe(true);
    expect(engine.cancelOperation()).toBe(true);
    expect(needsShadowPass()).toBe(false);
    engine.setTool('select');

    // --- geometry --------------------------------------------------------------------------
    engine.setSelection({ components: [circuit.arduino], wires: [] });
    expect(engine.interaction.nudgeSelection(2.54, 0)).toBe(true);
    expect(needsShadowPass()).toBe(true);
    expect(needsShadowPass()).toBe(false);

    expect(engine.setWireCurvature(circuit.wireSignal, 0.9)).toBe(true);
    expect(needsShadowPass()).toBe(true);
    expect(needsShadowPass()).toBe(false);

    // A pressed push button moves its plunger: that is geometry.
    engine.applySimulationState({ source: 'test', componentStates: { [button]: { closed: true } } });
    expect(needsShadowPass()).toBe(true);
    engine.applySimulationState({ source: 'test', componentStates: { [button]: { closed: true } } });
    expect(needsShadowPass()).toBe(false);
    engine.clearSimulationState();
    expect(needsShadowPass()).toBe(true);

    // Adding and removing things.
    engine.setSelection({ components: [], wires: [circuit.wireGround] });
    expect(engine.deleteSelection()).toBe(true);
    expect(needsShadowPass()).toBe(true);
    engine.setSelection({ components: [button], wires: [] });
    expect(engine.deleteSelection()).toBe(true);
    expect(needsShadowPass()).toBe(true);
    expect(engine.undo()).toBe(true);
    expect(needsShadowPass()).toBe(true);
    expect(needsShadowPass()).toBe(false);
  });

  it('behaves the same without GPU instancing', async () => {
    workspace = createWorkspace({ quality: 'medium', instancing: false });
    const ws = workspace;
    const { engine } = ws;
    await engine.preloadAssets();
    const circuit = buildBlinkCircuit(ws);
    const scene = engine.debug.scene;
    const needsShadowPass = (): boolean => scene.prepareFrame(engine.camera);
    engine.setSelection({ components: [], wires: [] });
    needsShadowPass();
    expect(needsShadowPass()).toBe(false);
    engine.setSelection({ components: [circuit.led], wires: [] });
    expect(needsShadowPass()).toBe(false);
    engine.setCameraState({ projection: 'perspective', target: { x: 0, y: 8, z: 0 }, distance: 2400, azimuth: 60, polar: 40 });
    expect(needsShadowPass()).toBe(false);
    engine.setSelection({ components: [circuit.arduino], wires: [] });
    expect(needsShadowPass()).toBe(false);
    expect(engine.interaction.nudgeSelection(2.54, 0)).toBe(true);
    expect(needsShadowPass()).toBe(true);
    expect(needsShadowPass()).toBe(false);
  });
});
