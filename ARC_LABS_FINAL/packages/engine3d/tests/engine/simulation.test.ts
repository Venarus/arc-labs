import { afterEach, describe, expect, it } from 'vitest';
import { attachCrossProbe } from '../../src/integration/crossProbe';
import type { CrossProbeMessage, CrossProbeTransport } from '../../src/integration/crossProbe';
import {
  formatMeasurement,
  frameFromSimulationResult,
  SIMULATION_UNAVAILABLE,
  validateSimulationFrame,
} from '../../src/integration/simulation';
import type { SimulationStatus, SimulationVisualFrame } from '../../src/integration/simulation';
import type { ComponentDefinition } from '../../src/shared/contract';
import { buildBlinkCircuit, createWorkspace, DEF, place, testDefinitions } from '../helpers/workspace';
import type { Workspace } from '../helpers/workspace';

let workspace: Workspace | null = null;

async function setup(): Promise<{ ws: Workspace; circuit: ReturnType<typeof buildBlinkCircuit> }> {
  workspace = createWorkspace();
  const circuit = buildBlinkCircuit(workspace);
  // Visual bindings need the loaded assets.
  await workspace.engine.loadProject(workspace.project());
  return { ws: workspace, circuit };
}

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

describe('simulation display', () => {
  it('reports simulation as unavailable until an external module supplies states', async () => {
    const { ws, circuit } = await setup();
    expect(ws.engine.getSimulationStatus()).toBe(SIMULATION_UNAVAILABLE);
    expect(ws.engine.getSimulationStatus().available).toBe(false);
    expect(ws.engine.i18n.t('message.simulationUnavailable')).toBe(
      'Simülasyon kullanılamıyor: simülasyon modülü bağlı değil.',
    );
    // Without simulation data components keep their neutral appearance.
    const lens = ws.engine.debug.scene.getVisual(circuit.led)?.inspectDynamicNode('lens');
    expect(lens).toMatchObject({ promoted: false, emissiveIntensity: 0, visible: true });
  });

  it('visualises externally computed component states', async () => {
    const { ws, circuit } = await setup();
    const statuses: SimulationStatus[] = [];
    ws.engine.on('simulationChange', (status) => statuses.push(status));
    const projectBefore = ws.project();

    ws.engine.applySimulationState({
      source: '@notreda/simulation',
      time: 0.25,
      componentStates: { [circuit.led]: { brightness: 0.5 } },
      warnings: [{ id: 'w1', severity: 'warning', message: 'Akım sınırı aşıldı', componentId: circuit.resistor }],
      measurements: [{ id: 'm1', quantity: 'current', value: 0.0153, unit: 'A', componentId: circuit.led }],
    });
    const visual = ws.engine.debug.scene.getVisual(circuit.led);
    const lit = visual?.inspectDynamicNode('lens');
    expect(lit?.promoted).toBe(true);
    expect(lit?.emissiveIntensity).toBeCloseTo(1.2, 6);
    expect(lit?.emissiveHex).toBe('#ff3b2f');
    expect(ws.engine.getSimulationStatus()).toEqual({
      available: true,
      source: '@notreda/simulation',
      time: 0.25,
      componentCount: 1,
      warningCount: 1,
      measurementCount: 1,
    });

    // A later frame can change brightness and colour (RGB LED style).
    ws.engine.applySimulationState({
      source: '@notreda/simulation',
      componentStates: { [circuit.led]: { brightness: 1, color: '#00ff40' } },
    });
    expect(visual?.inspectDynamicNode('lens')).toMatchObject({ emissiveIntensity: 2.4, emissiveHex: '#00ff40' });

    // Displaying simulation data never emits commands or changes the project.
    expect(ws.project()).toBe(projectBefore);
    expect(ws.batches.every((batch) => batch.origin === '@notreda/engine3d')).toBe(true);

    ws.engine.clearSimulationState();
    expect(visual?.inspectDynamicNode('lens')).toMatchObject({ promoted: false, emissiveIntensity: 0 });
    expect(ws.engine.getSimulationStatus().available).toBe(false);
    expect(statuses.map((status) => status.available)).toEqual([true, true, false]);
  });

  it('applies and draws a frame only when it changes what is on screen', async () => {
    const { ws, circuit } = await setup();
    const scene = ws.engine.debug.scene;
    let applied = 0;
    const original = scene.applySimulationStates.bind(scene);
    scene.applySimulationStates = (states) => {
      applied += 1;
      original(states);
    };
    const statuses: SimulationStatus[] = [];
    ws.engine.on('simulationChange', (status) => statuses.push(status));
    // What a running simulation reports besides the brightness - dissipated power, a counter -
    // changes from report to report without changing the picture.
    const frame = (time: number, brightness: number): SimulationVisualFrame => ({
      source: '@notreda/simulation',
      time,
      componentStates: { [circuit.led]: { brightness, channels: { power: 0.03 + time * 1e-9, reports: time * 10 } }, [circuit.resistor]: { channels: { power: 0.07 + time * 1e-9 } } },
      measurements: [{ id: 'm1', quantity: 'current', value: 0.0153, unit: 'A', componentId: circuit.led }],
    });

    // A circuit at rest: ten reports of a running simulation that all say the same.
    for (let step = 0; step < 10; step += 1) ws.engine.applySimulationState(frame(step * 0.1, 0.5));
    expect(applied).toBe(1);
    // The clock of the status still follows every report.
    expect(statuses.map((status) => status.time)).toEqual([0, 0.1, 0.2, 0.30000000000000004, 0.4, 0.5, 0.6000000000000001, 0.7000000000000001, 0.8, 0.9]);
    expect(scene.getVisual(circuit.led)?.inspectDynamicNode('lens')?.emissiveIntensity).toBeCloseTo(1.2, 6);

    // A report that changes the picture is applied at once.
    ws.engine.applySimulationState(frame(1, 0.75));
    expect(applied).toBe(2);
    expect(scene.getVisual(circuit.led)?.inspectDynamicNode('lens')?.emissiveIntensity).toBeCloseTo(1.8, 6);
    // After the display was cleared the same frame is new again.
    ws.engine.clearSimulationState();
    ws.engine.applySimulationState(frame(1.1, 0.75));
    expect(applied).toBe(4);
    expect(scene.getVisual(circuit.led)?.inspectDynamicNode('lens')?.emissiveIntensity).toBeCloseTo(1.8, 6);
  });

  it('moves mechanical parts from switch states', async () => {
    workspace = createWorkspace();
    const ws = workspace;
    place(ws, DEF.breadboard830, 0, 0);
    const button = place(ws, DEF.button, 0, 0);
    await ws.engine.loadProject(ws.project());
    const visual = ws.engine.debug.scene.getVisual(button);
    expect(visual?.inspectDynamicNode('plunger')?.offset.y).toBe(0);
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [button]: { closed: true } } });
    expect(visual?.inspectDynamicNode('plunger')?.offset.y).toBeCloseTo(-0.35, 6);
    // Translating a node needs no per-instance material: it stays in the instancing pool.
    expect(visual?.inspectDynamicNode('plunger')?.promoted).toBe(false);
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [button]: { closed: false } } });
    expect(visual?.inspectDynamicNode('plunger')?.offset.y).toBeCloseTo(0, 6);
  });

  it('turns and hides bound nodes from shaft angles and relay states', async () => {
    workspace = createWorkspace();
    const ws = workspace;
    // None of the test assets has a rotating or a switchable part. The push button stands in:
    // its plunger node is bound to a shaft angle and to a relay state instead of the switch.
    const original = testDefinitions().find((definition) => definition.id === DEF.button) as ComponentDefinition;
    expect(original).toBeDefined();
    ws.engine.registerComponentDefinition({
      ...original,
      visualBindings: [
        { id: 'shaft', kind: 'rotate', node: 'plunger', channel: 'angleDeg', axis: { x: 0, y: 1, z: 0 }, pivot: { x: 1, y: 0, z: 0 } },
        { id: 'armature', kind: 'visibility', node: 'plunger', channel: 'energized' },
      ],
    });
    place(ws, DEF.breadboard830, 0, 0);
    const part = place(ws, DEF.button, 0, 0);
    await ws.engine.loadProject(ws.project());
    const node = () => {
      const state = ws.engine.debug.scene.getVisual(part)?.inspectDynamicNode('plunger');
      if (!state) {
        throw new Error('The plunger node is not driven by a binding');
      }
      return state;
    };
    const expectOffset = (x: number, y: number, z: number): void => {
      const { offset } = node();
      expect(offset.x).toBeCloseTo(x, 6);
      expect(offset.y).toBeCloseTo(y, 6);
      expect(offset.z).toBeCloseTo(z, 6);
    };
    expect(node().visible).toBe(true);
    expectOffset(0, 0, 0);

    // A quarter turn about the vertical axis through a pivot 1 mm beside the node (counter-
    // clockwise seen from above): the origin of the node moves to pivot - R * pivot = (1, 0, 1).
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { angleDeg: 90 } } });
    expectOffset(1, 0, 1);
    expect(node().visible).toBe(true);
    // Half a turn puts it on the other side of the pivot.
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { angleDeg: 180 } } });
    expectOffset(2, 0, 0);

    // A relay that is not energized hides the node; the angle still applies.
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { angleDeg: 180, energized: false } } });
    expect(node().visible).toBe(false);
    expectOffset(2, 0, 0);
    // Energized and without an angle: visible, at rest.
    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { energized: true } } });
    expect(node().visible).toBe(true);
    expectOffset(0, 0, 0);

    ws.engine.applySimulationState({ source: 'test-bench', componentStates: { [part]: { energized: false } } });
    expect(node().visible).toBe(false);
    ws.engine.clearSimulationState();
    expect(node().visible).toBe(true);
    expectOffset(0, 0, 0);
  });

  it('keeps simulation states when the scene is rebuilt', async () => {
    const { ws, circuit } = await setup();
    ws.engine.applySimulationState({ source: 'sim', componentStates: { [circuit.led]: { brightness: 1 } } });
    ws.engine.setSelection({ components: [circuit.breadboard], wires: [] });
    ws.engine.interaction.nudgeSelection(2.54, 0);
    expect(ws.engine.debug.scene.getVisual(circuit.led)?.inspectDynamicNode('lens')?.promoted).toBe(true);
    ws.engine.setQuality('low');
    expect(ws.engine.debug.scene.getVisual(circuit.led)?.inspectDynamicNode('lens')?.emissiveIntensity).toBeCloseTo(2.4, 6);
  });

  it('rejects malformed simulation data', async () => {
    const { ws, circuit } = await setup();
    const invalidFrames: unknown[] = [
      null,
      { componentStates: {} },
      { source: '', componentStates: {} },
      { source: 'sim', componentStates: [] },
      { source: 'sim', componentStates: { [circuit.led]: { brightness: 'bright' } } },
      { source: 'sim', componentStates: { [circuit.led]: { brightness: Number.NaN } } },
      { source: 'sim', componentStates: { [circuit.led]: { color: 'red' } } },
      { source: 'sim', componentStates: {}, warnings: [{ id: 'w', severity: 'fatal', message: 'x' }] },
      { source: 'sim', componentStates: {}, measurements: [{ id: 'm', quantity: 'v', unit: 'V', value: Infinity }] },
      { source: 'sim', componentStates: {}, warnings: [{ id: 'w', severity: 'info', message: 'x'.repeat(500) }] },
    ];
    for (const frame of invalidFrames) {
      expect(validateSimulationFrame(frame).length, JSON.stringify(frame)?.slice(0, 80)).toBeGreaterThan(0);
      expect(() => ws.engine.applySimulationState(frame as SimulationVisualFrame)).toThrowError(/SIMULATION_STATE_INVALID/);
    }
    expect(ws.engine.getSimulationStatus().available).toBe(false);
    // States for unknown components are ignored, not an error.
    ws.engine.applySimulationState({ source: 'sim', componentStates: { ghost: { brightness: 1 } } });
    expect(ws.engine.getSimulationStatus().componentCount).toBe(1);
  });

  it('describes connectivity for the simulation module without computing anything', async () => {
    const { ws, circuit } = await setup();
    const request = ws.engine.buildSimulationRequest({ type: 'dc' });
    expect(request.schemaVersion).toBe('1.0.0');
    expect(request.projectId).toBe(ws.project().id);
    expect(request.analysis).toEqual({ type: 'dc' });
    expect(request.components.find((component) => component.id === circuit.resistor)).toEqual({
      id: circuit.resistor,
      definitionId: DEF.resistor,
      simulationModel: 'resistor',
      properties: { resistance: 220 },
    });
    expect(request.nets).toEqual(ws.project().nets);
    expect(request.nets).not.toBe(ws.project().nets);
    // The request carries identifiers and parameters only - no computed results or states.
    expect(Object.keys(request).sort()).toEqual(['analysis', 'components', 'id', 'nets', 'projectId', 'schemaVersion']);
    expect(JSON.stringify(request)).not.toMatch(/componentStates|nodeVoltages|brightness|"status"/);
  });

  it('adapts the shared SimulationResult entity', () => {
    const frame = frameFromSimulationResult(
      {
        schemaVersion: '1.0.0',
        requestId: 'sim_1',
        status: 'ok',
        time: 2,
        componentStates: { d1: { brightness: 0.2 } },
        warnings: [{ id: 'w', severity: 'error', message: 'Kısa devre', netId: 'net_1' }],
      },
      '@notreda/simulation',
    );
    expect(frame).toEqual({
      source: '@notreda/simulation',
      time: 2,
      componentStates: { d1: { brightness: 0.2 } },
      warnings: [{ id: 'w', severity: 'error', message: 'Kısa devre', netId: 'net_1' }],
    });
    expect(validateSimulationFrame(frame)).toEqual([]);
  });

  it('formats measurement values with SI prefixes', () => {
    expect(formatMeasurement(0.0153, 'A')).toBe('15.3 mA');
    expect(formatMeasurement(4.98, 'V')).toBe('4.98 V');
    expect(formatMeasurement(2200, 'Ω')).toBe('2.2 kΩ');
    expect(formatMeasurement(0.0000001, 'F')).toBe('100 nF');
    expect(formatMeasurement(0, 'V')).toBe('0 V');
    expect(formatMeasurement(-0.02, 'A')).toBe('-20 mA');
    expect(formatMeasurement(Number.NaN, 'V')).toBe('- V');
    // In the language of the interface: Turkish writes a decimal comma.
    expect(formatMeasurement(0.0153, 'A', 'tr')).toBe('15,3 mA');
    expect(formatMeasurement(8.962, 'V', 'tr')).toBe('8,96 V');
    expect(formatMeasurement(-0.0210695, 'A', 'tr')).toBe('-21,1 mA');
    expect(formatMeasurement(0.0153, 'A', 'en')).toBe('15.3 mA');
  });
});

describe('cross-probing with the schematic editor', () => {
  function transport(): CrossProbeTransport & { sent: CrossProbeMessage[]; deliver(message: CrossProbeMessage): void } {
    const receivers = new Set<(message: CrossProbeMessage) => void>();
    const sent: CrossProbeMessage[] = [];
    return {
      sent,
      send: (message) => {
        sent.push(message);
      },
      subscribe: (receiver) => {
        receivers.add(receiver);
        return () => receivers.delete(receiver);
      },
      deliver: (message) => {
        for (const receiver of receivers) {
          receiver(message);
        }
      },
    };
  }

  it('publishes local selections and applies remote ones without echo', async () => {
    const { ws, circuit } = await setup();
    const bus = transport();
    const detach = attachCrossProbe(ws.engine, bus);

    ws.engine.setSelection({ components: [circuit.resistor], wires: [] });
    expect(bus.sent).toEqual([
      { type: 'select', origin: '@notreda/engine3d', componentIds: [circuit.resistor], wireIds: [] },
    ]);

    bus.deliver({ type: 'select', origin: '@notreda/pcb-schematic', componentIds: [circuit.led], wireIds: [circuit.wireGround] });
    expect(ws.engine.getSelection()).toEqual({ components: [circuit.led], wires: [circuit.wireGround] });
    // The remote selection is not sent back.
    expect(bus.sent).toHaveLength(1);

    // Messages that originate from the engine itself are ignored.
    bus.deliver({ type: 'select', origin: '@notreda/engine3d', componentIds: [], wireIds: [] });
    expect(ws.engine.getSelection().components).toEqual([circuit.led]);

    const netId = ws.project().nets[0]?.id ?? null;
    bus.deliver({ type: 'highlightNet', origin: '@notreda/pcb-schematic', netId });
    expect(ws.engine.debug.scene.markers.count).toBe(ws.project().nets[0]?.pins.length);
    bus.deliver({ type: 'highlightNet', origin: '@notreda/pcb-schematic', netId: null });
    expect(ws.engine.debug.scene.markers.count).toBe(0);

    const camera = ws.engine.getCameraState();
    bus.deliver({ type: 'focusComponent', origin: '@notreda/pcb-schematic', componentId: circuit.arduino });
    expect(ws.engine.getCameraState().target).not.toEqual(camera.target);

    detach();
    ws.engine.setSelection({ components: [], wires: [] });
    expect(bus.sent).toHaveLength(1);
  });
});
