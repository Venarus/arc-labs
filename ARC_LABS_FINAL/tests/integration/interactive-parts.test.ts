/**
 * Buttons, knobs, switches and screens of the real library models, in the real 3D engine
 * (@notreda/engine3d without a display).
 *
 * A control is only worth declaring when the model keeps the part as a node of its own, the node
 * can be reached with the pointer, and operating it changes the parameter the simulation reads.
 * Every control and every screen of the core library is checked here against its model file; the
 * list that results is the source of the "3D controls" column of the support matrix.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readLibraryExtension } from '@notreda/components';
import { connectLocalHost, createEmptyProject, createSequentialIdFactory, Engine3D, LocalProjectHost } from '@notreda/engine3d';
import type { ComponentDefinition as EngineDefinition, DisplaySource, PartControl } from '@notreda/engine3d';
import { toEngineDefinition } from '@notreda/engine3d/core';
import { Box3, Matrix4, Ray, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { assetRoot, loadFullLibrary, loadLibrary, type TestLibrary } from '../support/library';

async function fetchAsset(_url: string, assetPath: string): Promise<ArrayBuffer> {
  const data = await readFile(path.join(assetRoot, ...assetPath.split('/')));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

interface Bench {
  engine: Engine3D;
  host: LocalProjectHost;
  place(definitionId: string, x?: number, z?: number): string;
  properties(componentId: string): Record<string, unknown>;
  dispose(): void;
}

const DIRECTIONS = [new Vector3(0, -1, 0), new Vector3(0, 0, -1), new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(-1, 0, 0), new Vector3(0, 1, 0)];

describe('controls and screens of the library models', () => {
  let library: TestLibrary;
  let definitions: EngineDefinition[];
  let interactive: EngineDefinition[];

  beforeAll(async () => {
    library = await loadLibrary();
    definitions = Array.from(library.definitions.values(), (definition) => toEngineDefinition(definition));
    interactive = definitions.filter(
      (definition) => (definition.controls?.length ?? 0) > 0 || (definition.visualBindings ?? []).some((binding) => binding.kind === 'display'),
    );
  });

  async function bench(ids: readonly string[], pool: readonly EngineDefinition[] = definitions): Promise<Bench> {
    const idFactory = createSequentialIdFactory();
    const engine = new Engine3D({ fetchAsset, idFactory, assetValidation: 'lenient' });
    const registered = engine.registerComponentDefinitions(pool.filter((definition) => ids.includes(definition.id)));
    expect(registered.rejected).toEqual([]);
    const host = new LocalProjectHost({ lookup: engine.registry.lookup, project: createEmptyProject({ name: 'Kontroller', idFactory }), idFactory });
    const disconnect = connectLocalHost(engine, host);
    engine.setHeadlessViewport(1280, 720);
    const loaded = await engine.preloadAssets([...ids]);
    expect(loaded.filter((result) => !result.ok).map((result) => `${result.definitionId}: ${result.error?.message ?? '?'}`)).toEqual([]);
    return {
      engine,
      host,
      place(definitionId, x = 0, z = 0) {
        const id = engine.placeComponent(definitionId, { x, y: 0, z }, 0);
        if (id === null) throw new Error(`${definitionId} could not be placed`);
        return id;
      },
      properties(componentId) {
        const component = host.project.components.find((candidate) => candidate.id === componentId);
        if (!component) throw new Error(`no component ${componentId}`);
        return component.properties ?? {};
      },
      dispose() {
        disconnect();
        engine.dispose();
      },
    };
  }

  /** World bounds of a node of a placed component, at rest. */
  function nodeBounds(lab: Bench, componentId: string, node: string): Box3 {
    const { scene } = lab.engine.debug;
    const bounds = scene.getVisual(componentId)?.getNodeBounds(node);
    const pose = scene.poses.get(componentId);
    if (!bounds || !pose) throw new Error(`${componentId} has no node ${node}`);
    return bounds.applyMatrix4(new Matrix4().copy(pose.matrix));
  }

  it('finds the expected controls and screens in the library', () => {
    const controls = Object.fromEntries(
      interactive
        .filter((definition) => (definition.controls?.length ?? 0) > 0)
        .map((definition) => [definition.id, (definition.controls as PartControl[]).map((control) => `${control.property}:${control.action}`)]),
    );
    expect(controls).toEqual({
      // The buttons of the boards: reset and, where the board has one, the user button. BOOTSEL of the
      // Pico only selects the storage mode at power-up; it can be pressed but does nothing to a program.
      'board-arduino-leonardo': ['resetPressed:momentary'],
      'board-arduino-mega-2560': ['resetPressed:momentary'],
      'board-arduino-micro': ['resetPressed:momentary'],
      'board-arduino-nano': ['resetPressed:momentary'],
      'board-arduino-uno-r3': ['resetPressed:momentary'],
      'board-esp32-devkitc': ['enPressed:momentary', 'bootPressed:momentary'],
      'board-esp8266-nodemcu': ['rstPressed:momentary', 'flashPressed:momentary'],
      'board-raspberry-pi-pico': ['bootselPressed:momentary'],
      'board-raspberry-pi-pico-w': ['bootselPressed:momentary'],
      'board-stm32-nucleo-f401re': ['userPressed:momentary', 'resetPressed:momentary'],
      'button-tactile-6mm': ['pressed:momentary'],
      'capacitor-variable-trimmer': ['capacitance:adjust'],
      'encoder-rotary-ec11': ['angle:adjust', 'pressed:momentary'],
      'instrument-function-generator': ['waveform:cycle', 'outputEnabled:toggle', 'dial:adjust', 'range:cycle', 'amplitude:adjust', 'offset:adjust'],
      'instrument-multimeter': ['mode:cycle'],
      'instrument-oscilloscope': ['timeDiv:cycle', 'triggerLevel:adjust', 'voltsDiv1:cycle', 'voltsDiv2:cycle', 'running:toggle'],
      'potentiometer-rotary-9mm': ['position:adjust'],
      'power-supply-lab': ['voltage:adjust', 'currentLimit:adjust', 'outputEnabled:toggle'],
      'switch-dip-4': ['switch1:toggle', 'switch2:toggle', 'switch3:toggle', 'switch4:toggle'],
      'switch-rocker-spst': ['closed:toggle'],
      'switch-slide-spdt': ['position:toggle'],
      'switch-toggle-spdt': ['position:toggle'],
      'trimmer-pot-3362p': ['position:adjust'],
    });
    const screens = interactive.filter((definition) => (definition.visualBindings ?? []).some((binding) => binding.kind === 'display')).map((definition) => definition.id);
    expect(screens.sort()).toEqual(['display-lcd-1602', 'display-oled-ssd1306', 'instrument-function-generator', 'instrument-multimeter', 'instrument-oscilloscope', 'power-supply-lab']);
    // The parts the circuit moves are no controls: a servo horn follows the simulation.
    for (const driven of ['motor-servo-sg90', 'motor-dc-130', 'motor-stepper-28byj48']) {
      expect(definitions.find((definition) => definition.id === driven)?.controls).toBeUndefined();
    }
    // The library tells the application what kind of screen a model has and how large it is.
    expect(readLibraryExtension(library.get('instrument-oscilloscope'))?.display).toMatchObject({ type: 'oscilloscope', sizeMm: [156, 100], divisions: [10, 8] });
    expect(readLibraryExtension(library.get('display-lcd-1602'))?.display).toMatchObject({ type: 'character-lcd', columns: 16, rows: 2 });
  });

  it('keeps every control and every screen as a node of its model that the pointer can reach', async () => {
    const lab = await bench(interactive.map((definition) => definition.id));
    try {
      const unreachable: string[] = [];
      for (const definition of interactive) {
        const id = lab.place(definition.id);
        const visual = lab.engine.debug.scene.getVisual(id);
        expect(visual?.hasAsset, definition.id).toBe(true);
        for (const binding of definition.visualBindings ?? []) {
          if (binding.kind === 'display') expect(visual?.hasDynamicNode(binding.node), `${definition.id} ${binding.node}`).toBe(true);
        }
        for (const node of new Set((definition.controls ?? []).map((control) => control.node))) {
          const bounds = nodeBounds(lab, id, node);
          expect(bounds.isEmpty(), `${definition.id} ${node}`).toBe(false);
          const centre = bounds.getCenter(new Vector3());
          // A part counts as reachable when a straight look at it from one side meets it first.
          const reached = DIRECTIONS.some((direction) => {
            const ray = new Ray(centre.clone().addScaledVector(direction, -400), direction);
            const hit = lab.engine.debug.scene.pickControl(ray);
            return hit?.componentId === id && hit.node === node;
          });
          if (!reached) unreachable.push(`${definition.id} ${node}`);
        }
        lab.engine.setSelection({ components: [id], wires: [] });
        expect(lab.engine.deleteSelection()).toBe(true);
      }
      expect(unreachable).toEqual([]);
    } finally {
      lab.dispose();
    }
  });

  it('moves every control with its parameter, between the two ends of the part', async () => {
    const withControls = interactive.filter((definition) => (definition.controls?.length ?? 0) > 0);
    const lab = await bench(withControls.map((definition) => definition.id));
    try {
      for (const [index, definition] of withControls.entries()) {
        const id = lab.place(definition.id, index * 400, 0);
        const visual = lab.engine.debug.scene.getVisual(id);
        for (const control of definition.controls ?? []) {
          const ends: Array<string | number | boolean> =
            control.options !== undefined
              ? [control.options[0] as string, control.options[control.options.length - 1] as string]
              : control.action === 'adjust'
                ? [control.min as number, control.max as number]
                : [false, true];
          const poses = ends.map((value) => {
            expect(lab.engine.setComponentProperty(id, control.property, value), `${definition.id}.${control.property}`).toBe(true);
            expect(lab.properties(id)[control.property]).toBe(value);
            const state = visual?.inspectDynamicNode(control.node);
            if (!state) throw new Error(`${definition.id} has no node ${control.node}`);
            return state;
          });
          const [first, last] = poses as [(typeof poses)[number], (typeof poses)[number]];
          const moved = Math.hypot(first.offset.x - last.offset.x, first.offset.y - last.offset.y, first.offset.z - last.offset.z) + Math.abs(first.rotationDeg - last.rotationDeg);
          // A full-turn shaft is at the same angle at both ends; everything else must have moved.
          if (!(control.wrap === true)) expect(moved, `${definition.id}.${control.property} does not move`).toBeGreaterThan(0.05);
        }
      }
    } finally {
      lab.dispose();
    }
  });

  it('turns the selector of the multimeter in steps of 30 degrees and the knobs of the supply over their travel', async () => {
    const lab = await bench(['instrument-multimeter', 'power-supply-lab']);
    try {
      const meter = lab.place('instrument-multimeter', 0, 0);
      const selector = (): number => lab.engine.debug.scene.getVisual(meter)?.inspectDynamicNode('PART__selector')?.rotationDeg ?? Number.NaN;
      // Nine positions between +120 and -120 degrees: "off" at one end, "frequency" at the other.
      // A new multimeter is set to DC voltage, the second position.
      expect(selector()).toBeCloseTo(90, 3);
      lab.engine.setComponentProperty(meter, 'mode', 'off');
      expect(selector()).toBeCloseTo(120, 3);
      lab.engine.setComponentProperty(meter, 'mode', 'ac-current');
      expect(selector()).toBeCloseTo(0, 3);
      lab.engine.setComponentProperty(meter, 'mode', 'frequency');
      expect(selector()).toBeCloseTo(120, 3);

      const supply = lab.place('power-supply-lab', 300, 0);
      const knob = (): number => lab.engine.debug.scene.getVisual(supply)?.inspectDynamicNode('PART__knob_voltage')?.rotationDeg ?? Number.NaN;
      lab.engine.setComponentProperty(supply, 'voltage', 15);
      expect(knob()).toBeCloseTo(0, 3);
      lab.engine.setComponentProperty(supply, 'voltage', 30);
      expect(knob()).toBeCloseTo(150, 3);
    } finally {
      lab.dispose();
    }
  });

  it('shows a picture of the application on every screen', async () => {
    const screens = interactive.filter((definition) => (definition.visualBindings ?? []).some((binding) => binding.kind === 'display'));
    const lab = await bench(screens.map((definition) => definition.id));
    try {
      for (const definition of screens) {
        const id = lab.place(definition.id);
        const node = (definition.visualBindings ?? []).find((binding) => binding.kind === 'display')?.node as string;
        const picture = { width: 256, height: 128 } as unknown as DisplaySource;
        expect(lab.engine.setComponentDisplay(id, picture), definition.id).toBe(true);
        expect(lab.engine.debug.scene.getVisual(id)?.inspectDynamicNode(node)).toMatchObject({ display: true });
        expect(lab.engine.refreshComponentDisplay(id)).toBe(true);
        lab.engine.setSelection({ components: [id], wires: [] });
        expect(lab.engine.deleteSelection()).toBe(true);
      }
      // Pictures are released with their components.
      expect(lab.engine.debug.scene.displayCount).toBe(0);
    } finally {
      lab.dispose();
    }
  });

  describe('parts of the expansion package', () => {
    // The package delivers every model as one mesh. For the parts a hand operates - potentiometers,
    // switches, push buttons - the operable piece was separated into a node of its own in Blender
    // (packages/components/blender/scripts/split_expansion_controls.py); the parameter it moves
    // with is the one the family of the part adds.
    let expansion: EngineDefinition[];

    beforeAll(async () => {
      const full = await loadFullLibrary();
      expansion = [...full.definitions.values()]
        .filter((definition) => !library.definitions.has(definition.id))
        .map((definition) => toEngineDefinition(definition))
        .filter((definition) => (definition.controls?.length ?? 0) > 0);
    });

    const switches = (count: number): string[] => Array.from({ length: count }, (_, index) => `switch${index + 1}:toggle`);

    it('finds a control for every potentiometer, switch and push button', () => {
      const controls = Object.fromEntries(expansion.map((definition) => [definition.id, (definition.controls as PartControl[]).map((control) => `${control.property}:${control.action}`)]));
      expect(controls).toEqual({
        'ntc.dmr.b3f-4055': ['pressed:momentary'],
        'ntc.dmr.b3s-1000': ['pressed:momentary'],
        'ntc.dmr.dip-switch-10': switches(10),
        'ntc.dmr.dip-switch-2': switches(2),
        'ntc.dmr.dip-switch-6': switches(6),
        'ntc.dmr.dip-switch-8': switches(8),
        'ntc.dmr.kcd4-201': ['closed:toggle'],
        'ntc.dmr.mts-103': ['position:toggle'],
        'ntc.dmr.mts-202': ['position:toggle'],
        'ntc.dmr.mts-203': ['position:toggle'],
        'ntc.pas.3266w': ['position:adjust'],
        'ntc.pas.3296w': ['position:adjust'],
        'ntc.pas.3296x': ['position:adjust'],
        'ntc.pas.3296y': ['position:adjust'],
        'ntc.pas.3386p': ['position:adjust'],
        'ntc.pas.3590s': ['position:adjust'],
        'ntc.pas.rm065': ['position:adjust'],
        'ntc.pas.rv16': ['position:adjust'],
        'ntc.pas.rv24': ['position:adjust'],
      });
      expect(expansion.reduce((sum, definition) => sum + (definition.controls?.length ?? 0), 0)).toBe(41);
    });

    it('keeps every control as a node of its model that the pointer can reach', async () => {
      const lab = await bench(expansion.map((definition) => definition.id), expansion);
      try {
        const unreachable: string[] = [];
        for (const definition of expansion) {
          const id = lab.place(definition.id);
          expect(lab.engine.debug.scene.getVisual(id)?.hasAsset, definition.id).toBe(true);
          for (const node of new Set((definition.controls ?? []).map((control) => control.node))) {
            const bounds = nodeBounds(lab, id, node);
            expect(bounds.isEmpty(), `${definition.id} ${node}`).toBe(false);
            const centre = bounds.getCenter(new Vector3());
            const reached = DIRECTIONS.some((direction) => {
              const hit = lab.engine.debug.scene.pickControl(new Ray(centre.clone().addScaledVector(direction, -400), direction));
              return hit?.componentId === id && hit.node === node;
            });
            if (!reached) unreachable.push(`${definition.id} ${node}`);
          }
          lab.engine.setSelection({ components: [id], wires: [] });
          expect(lab.engine.deleteSelection()).toBe(true);
        }
        expect(unreachable).toEqual([]);
      } finally {
        lab.dispose();
      }
    });

    it('moves every control with its parameter, by the travel of the real part', async () => {
      const lab = await bench(expansion.map((definition) => definition.id), expansion);
      try {
        const placed = new Map(expansion.map((definition, index) => [definition.id, lab.place(definition.id, index * 400, 0)]));
        const pose = (definitionId: string, node: string) => {
          const state = lab.engine.debug.scene.getVisual(placed.get(definitionId) as string)?.inspectDynamicNode(node);
          if (!state) throw new Error(`${definitionId} has no node ${node}`);
          return state;
        };
        const set = (definitionId: string, property: string, value: string | number | boolean): void => {
          expect(lab.engine.setComponentProperty(placed.get(definitionId) as string, property, value), `${definitionId}.${property}`).toBe(true);
        };

        // Every control moves with its parameter. A multi-turn screw is at the same angle at both
        // ends of its travel (a whole number of turns), so a knob is compared at a point in between.
        for (const definition of expansion) {
          for (const control of definition.controls ?? []) {
            const [low, high] = [control.min as number, control.max as number];
            const ends: Array<string | number | boolean> =
              control.options !== undefined ? [control.options[0] as string, control.options[control.options.length - 1] as string] : control.action === 'adjust' ? [low, low + 0.37 * (high - low)] : [false, true];
            const [first, last] = ends.map((value) => {
              set(definition.id, control.property, value);
              return pose(definition.id, control.node);
            }) as [ReturnType<typeof pose>, ReturnType<typeof pose>];
            const moved = Math.hypot(first.offset.x - last.offset.x, first.offset.y - last.offset.y, first.offset.z - last.offset.z) + Math.abs(first.rotationDeg - last.rotationDeg);
            expect(moved, `${definition.id}.${control.property} does not move`).toBeGreaterThan(0.05);
          }
        }

        // A panel potentiometer turns 300 degrees: 150 to either side of the middle.
        set('ntc.pas.rv16', 'position', 0.5);
        expect(pose('ntc.pas.rv16', 'PART__shaft').rotationDeg).toBeCloseTo(0, 3);
        set('ntc.pas.rv16', 'position', 0);
        expect(pose('ntc.pas.rv16', 'PART__shaft').rotationDeg).toBeCloseTo(150, 3);
        // Position 0 is the counter-clockwise stop seen from the tip of the shaft (+Z): the turn about
        // the pivot (0, 14, 11) mm carries the origin 14 mm * sin(150 deg) = 7 mm towards +X.
        expect(pose('ntc.pas.rv16', 'PART__shaft').offset.x).toBeCloseTo(7, 3);
        set('ntc.pas.rv16', 'position', 0.75);
        expect(pose('ntc.pas.rv16', 'PART__shaft').rotationDeg).toBeCloseTo(75, 3);
        // The single-turn trimmer of Bourns: 310 degrees.
        set('ntc.pas.3386p', 'position', 1);
        expect(pose('ntc.pas.3386p', 'PART__screw').rotationDeg).toBeCloseTo(155, 3);

        // Toggle levers throw 18 degrees to either side. The model of the MTS-202 leans to one side,
        // which is its first position; the lever of the MTS-103 is modelled upright.
        set('ntc.dmr.mts-202', 'position', 'a');
        expect(pose('ntc.dmr.mts-202', 'PART__lever').rotationDeg).toBeCloseTo(0, 3);
        set('ntc.dmr.mts-202', 'position', 'b');
        expect(pose('ntc.dmr.mts-202', 'PART__lever').rotationDeg).toBeCloseTo(36, 3);
        set('ntc.dmr.mts-103', 'position', 'a');
        expect(pose('ntc.dmr.mts-103', 'PART__lever').rotationDeg).toBeCloseTo(18, 3);
        // In position "a" (common joined to A, the pin at -X) the lever leans to the other side, +X:
        // the turn about the pivot at 23.6 mm carries the origin 23.6 mm * sin(18 deg) towards -X.
        expect(pose('ntc.dmr.mts-103', 'PART__lever').offset.x).toBeCloseTo(-23.6 * Math.sin((18 * Math.PI) / 180), 3);
        set('ntc.dmr.mts-103', 'position', 'b');
        expect(pose('ntc.dmr.mts-103', 'PART__lever').offset.x).toBeCloseTo(23.6 * Math.sin((18 * Math.PI) / 180), 3);
        set('ntc.dmr.kcd4-201', 'closed', true);
        expect(pose('ntc.dmr.kcd4-201', 'PART__rocker').rotationDeg).toBeCloseTo(10, 3);

        // A slider of a DIP switch crosses its slot; the others stay where they are.
        set('ntc.dmr.dip-switch-8', 'switch3', true);
        set('ntc.dmr.dip-switch-8', 'switch4', false);
        expect(pose('ntc.dmr.dip-switch-8', 'PART__slider3').offset.x).toBeCloseTo(1.584, 3);
        expect(pose('ntc.dmr.dip-switch-8', 'PART__slider4').offset.x).toBeCloseTo(0, 6);

        // The plunger of a tactile switch goes down by its pretravel.
        set('ntc.dmr.b3f-4055', 'pressed', true);
        expect(pose('ntc.dmr.b3f-4055', 'PART__plunger').offset.y).toBeCloseTo(-0.3, 3);
        set('ntc.dmr.b3f-4055', 'pressed', false);
        expect(pose('ntc.dmr.b3f-4055', 'PART__plunger').offset.y).toBeCloseTo(0, 6);
      } finally {
        lab.dispose();
      }
    });
  });
  describe('lights of the expansion package', () => {
    let lights: EngineDefinition[] = [];
    const glow = (definition: EngineDefinition) => (definition.visualBindings ?? []).filter((binding) => binding.kind === 'emissive');

    beforeAll(async () => {
      const full = await loadFullLibrary();
      lights = [...full.definitions.values()]
        .filter((definition) => !library.definitions.has(definition.id))
        .map((definition) => toEngineDefinition(definition))
        .filter((definition) => glow(definition).length > 0);
    });

    it('declares the body of every simulated LED as the material that shines, in the colour of its light', () => {
      const red = ['material:led_red brightness #ff3b2f'];
      const white = ['material:led_phosphor brightness #fff1c9'];
      expect(Object.fromEntries(lights.map((definition) => [definition.id, glow(definition).map((binding) => `${binding.node} ${binding.channel} ${binding.color}`)]))).toEqual({
        'ntc.dsc.led-0402': red,
        'ntc.dsc.led-0603': red,
        'ntc.dsc.led-0805': red,
        'ntc.dsc.led-10mm': red,
        'ntc.dsc.led-1206': red,
        'ntc.dsc.led-2835': white,
        'ntc.dsc.led-3014': white,
        'ntc.dsc.led-3528': white,
        'ntc.dsc.led-3mm': red,
        'ntc.dsc.led-5730': white,
        'ntc.dsc.led-5mm-flat': red,
        // The clear body of the RGB and two-colour LEDs takes the colour the simulation mixes.
        'ntc.dsc.led-5050-rgb': ['material:led_clear brightness #ffffff'],
        'ntc.dsc.led-5mm-bicolor': ['material:led_clear brightness #ffffff'],
        'ntc.dsc.led-5mm-rgb-ca': ['material:led_clear brightness #ffffff'],
        'ntc.dsc.led-8mm': red,
        'ntc.dsc.led-rect-2x5x7': red,
      });
    });

    it('lights the body with the brightness and the colour the simulation reports, and puts it out again', async () => {
      const lab = await bench(lights.map((definition) => definition.id), lights);
      try {
        for (const [index, definition] of lights.entries()) {
          const id = lab.place(definition.id, index * 60, 0);
          const [binding] = glow(definition);
          if (!binding) throw new Error(`${definition.id} has no light`);
          const body = () => lab.engine.debug.scene.getVisual(id)?.inspectDynamicNode(binding.node);
          expect(lab.engine.debug.scene.getVisual(id)?.hasAsset, definition.id).toBe(true);
          // Not simulated: the body is drawn with the material of the model.
          expect(body(), definition.id).toMatchObject({ promoted: false });

          lab.engine.applySimulationState({ source: 'test', componentStates: { [id]: { brightness: 0.6 } } });
          const lit = body();
          expect(lit, definition.id).toMatchObject({ promoted: true, emissiveHex: binding.color });
          expect(lit?.emissiveIntensity, definition.id).toBeGreaterThan(0);

          lab.engine.applySimulationState({ source: 'test', componentStates: { [id]: { brightness: 1 } } });
          expect(body()?.emissiveIntensity, `${definition.id} is brighter with more current`).toBeGreaterThan(lit?.emissiveIntensity ?? Infinity);

          lab.engine.applySimulationState({ source: 'test', componentStates: { [id]: { brightness: 0 } } });
          expect(body()?.emissiveIntensity, `${definition.id} is dark without current`).toBe(0);
        }
        // The RGB LED shines in the mix of its three diodes.
        const rgb = lab.place('ntc.dsc.led-5mm-rgb-ca', 0, 120);
        lab.engine.applySimulationState({ source: 'test', componentStates: { [rgb]: { brightness: 1, color: '#00ff80' } } });
        expect(lab.engine.debug.scene.getVisual(rgb)?.inspectDynamicNode('material:led_clear')).toMatchObject({ promoted: true, emissiveHex: '#00ff80' });
      } finally {
        lab.dispose();
      }
    });
  });
});
