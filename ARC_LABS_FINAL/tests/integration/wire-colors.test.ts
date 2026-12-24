/**
 * Colours of jumper wires: chosen before a wire is drawn and changed afterwards, in the real
 * 3D engine and in the core's project session.
 *
 * A colour is appearance. Changing it must leave every connection as it was, be one step of the
 * undo history, travel through the project file, and never reach the simulation.
 */
import { loadProjectFromText, serializeProject } from '@notreda/core/src/core/project/serialization';
import { connectLocalHost, createEmptyProject, createSequentialIdFactory, Engine3D, LocalProjectHost, WIRE_COLOR_PALETTE } from '@notreda/engine3d';
import { toEngineDefinition } from '@notreda/engine3d/core';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_WIRE_COLOR, WIRE_COLORS, wireColorId } from '../../apps/desktop/src/renderer/ui/wireColors';
import { buildReferenceCircuit } from '../support/circuits';
import { Lab, simulate } from '../support/lab';
import { assetRoot, loadLibrary } from '../support/library';

async function fetchAsset(_url: string, assetPath: string): Promise<ArrayBuffer> {
  const data = await readFile(path.join(assetRoot, ...assetPath.split('/')));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

/** The nets of a project as sorted lists of pins, independent of identifiers. */
function netsOf(lab: Lab): string[] {
  const references = new Map(lab.project.components.map((component) => [component.id, component.reference]));
  return lab.project.nets
    .map((net) =>
      net.pins
        .map((pin) => `${references.get(pin.componentId)}.${pin.pinId}`)
        .sort()
        .join(' '),
    )
    .sort();
}

describe('jumper wire colours', () => {
  it('offers black, red, blue, green, yellow, orange, white, purple and gray - the colours of the 3D engine', () => {
    const offered = WIRE_COLORS.map((entry) => entry.id);
    expect(offered.slice(0, 9)).toEqual(['black', 'red', 'blue', 'green', 'yellow', 'orange', 'white', 'purple', 'gray']);
    // Every swatch has the colour the engine draws for the same name.
    const engine = new Map(WIRE_COLOR_PALETTE.map((option) => [option.id, option.color]));
    for (const entry of WIRE_COLORS) expect(engine.get(entry.id), entry.id).toBe(entry.color);
    expect(wireColorId('#D0312D')).toBe('red');
    expect(wireColorId('#123456')).toBeNull();
  });

  it('recolours a wire without touching its connection, as one undoable step', async () => {
    const lab = await buildReferenceCircuit();
    const wire = lab.project.wires.find((candidate) => candidate.kind === 'jumper');
    if (!wire) throw new Error('the reference circuit has no jumper wire');
    const netsBefore = netsOf(lab);
    const before = lab.project;

    for (const { color } of WIRE_COLORS) {
      lab.session.dispatch({ type: 'wire/update', wireId: wire.id, patch: { color: color.toUpperCase() } });
      const updated = lab.project.wires.find((candidate) => candidate.id === wire.id);
      expect(updated?.color).toBe(color.toUpperCase());
      // The two ends, the kind and the net of the wire are what they were.
      expect(updated).toMatchObject({ from: wire.from, to: wire.to, kind: wire.kind, netId: wire.netId });
    }
    // A colour of the user's own.
    lab.session.dispatch({ type: 'wire/update', wireId: wire.id, patch: { color: '#12ABEF' } });
    expect(lab.project.wires.find((candidate) => candidate.id === wire.id)?.color).toBe('#12ABEF');
    expect(netsOf(lab)).toEqual(netsBefore);
    expect(lab.project.nets).toBe(before.nets);

    // Undo goes back colour by colour, redo forward again.
    expect(lab.session.undo()).toBe(true);
    expect(lab.project.wires.find((candidate) => candidate.id === wire.id)?.color).toBe(WIRE_COLORS[WIRE_COLORS.length - 1]?.color.toUpperCase());
    expect(lab.session.redo()).toBe(true);
    expect(lab.project.wires.find((candidate) => candidate.id === wire.id)?.color).toBe('#12ABEF');
    for (let step = 0; step <= WIRE_COLORS.length; step += 1) expect(lab.session.undo()).toBe(true);
    expect(lab.project).toBe(before);

    // Something that is not a colour is refused; the wire keeps its colour.
    expect(() => lab.session.dispatch({ type: 'wire/update', wireId: wire.id, patch: { color: 'kırmızı' } })).toThrow();
    expect(lab.project).toBe(before);
  });

  it('keeps the colours in the project file and gives the same simulation result whatever the colours are', async () => {
    const lab = await buildReferenceCircuit();
    lab.setParameter('SW1', 'pressed', true);
    const plain = await simulate(lab);
    const jumpers = lab.project.wires.filter((candidate) => candidate.kind === 'jumper');
    expect(jumpers.length).toBeGreaterThanOrEqual(2);
    const chosen = ['#26272A', '#F0C22E'];
    jumpers.slice(0, 2).forEach((wire, index) => lab.session.dispatch({ type: 'wire/update', wireId: wire.id, patch: { color: chosen[index] as string } }));

    const text = serializeProject(lab.project, { appVersion: '0.0.0-test' });
    const loaded = loadProjectFromText(text, { resolver: lab.library.resolver });
    expect(loaded.report.integrityIssues).toEqual([]);
    const reopened = await Lab.create('Yeniden açılan proje');
    reopened.session.load(loaded.project);
    expect(jumpers.slice(0, 2).map((wire) => reopened.project.wires.find((candidate) => candidate.id === wire.id)?.color)).toEqual(chosen);
    expect(netsOf(reopened)).toEqual(netsOf(lab));

    const coloured = await simulate(reopened);
    expect(coloured.current('D1.anode')).toBe(plain.current('D1.anode'));
    // The simulation never sees a colour of a wire.
    expect(JSON.stringify(coloured.circuit.project)).not.toContain('F0C22E');
  });

  it('draws new wires in the chosen colour and recolours the selected one in the 3D engine', async () => {
    const library = await loadLibrary();
    const parts = ['breadboard-half-400', 'battery-9v'];
    const idFactory = createSequentialIdFactory();
    const engine = new Engine3D({ fetchAsset, idFactory, assetValidation: 'lenient' });
    expect(engine.registerComponentDefinitions(parts.map((id) => toEngineDefinition(library.get(id)))).rejected).toEqual([]);
    const host = new LocalProjectHost({ lookup: engine.registry.lookup, project: createEmptyProject({ name: 'Renkler', idFactory }), idFactory });
    const disconnect = connectLocalHost(engine, host);
    engine.setHeadlessViewport(1280, 720);
    try {
      const board = engine.placeComponent('breadboard-half-400', { x: 0, y: 0, z: 0 }, 0);
      const battery = engine.placeComponent('battery-9v', { x: 0, y: 0, z: 90 }, 0);
      if (!board || !battery) throw new Error('parts could not be placed');
      const wireOf = (id: string | null) => host.project.wires.find((wire) => wire.id === id);

      // The colour chosen before drawing is the colour of the next wire.
      expect(engine.setWireColor('#2e9e4f', false)).toBe(true);
      const first = engine.connectPins({ componentId: battery, pinId: 'pos' }, { componentId: board, pinId: 'a1' });
      expect(wireOf(first)?.color).toBe('#2e9e4f');
      expect(engine.setWireColor('#d0312d', false)).toBe(true);
      const second = engine.connectPins({ componentId: battery, pinId: 'neg' }, { componentId: board, pinId: 'a20' });
      expect(wireOf(second)?.color).toBe('#d0312d');
      // Choosing the colour for new wires leaves the existing ones alone, selected or not.
      engine.setSelection({ components: [], wires: [first as string] });
      expect(engine.setWireColor('#8b45c4', false)).toBe(true);
      expect(wireOf(first)?.color).toBe('#2e9e4f');

      // Recolouring the selected wire: one command, the connection stays.
      const netsBefore = host.project.nets;
      const undoDepth = host.getHistoryState();
      expect(engine.setWireColor('#f0c22e', true)).toBe(true);
      expect(wireOf(first)).toMatchObject({ color: '#f0c22e', start: { pin: { componentId: battery, pinId: 'pos' } }, end: { pin: { componentId: board, pinId: 'a1' } } });
      expect(wireOf(second)?.color).toBe('#d0312d');
      expect(host.project.nets).toBe(netsBefore);
      expect(undoDepth.canUndo).toBe(true);
      expect(host.undo()).toBe(true);
      expect(wireOf(first)?.color).toBe('#2e9e4f');
      expect(host.redo()).toBe(true);
      expect(wireOf(first)?.color).toBe('#f0c22e');

      // An invalid colour is refused and reported.
      expect(engine.setWireColor('sarı', true)).toBe(false);
      expect(wireOf(first)?.color).toBe('#f0c22e');
    } finally {
      disconnect();
      engine.dispose();
    }
  });

  it('colours wires by what they carry: supply red, ground black, every signal its own colour', async () => {
    const library = await loadLibrary();
    const parts = ['breadboard-half-400', 'battery-9v', 'board-arduino-uno-r3', 'display-oled-ssd1306', 'led-5mm', 'resistor-axial'];
    const idFactory = createSequentialIdFactory();
    const engine = new Engine3D({ fetchAsset, idFactory, assetValidation: 'lenient' });
    expect(engine.registerComponentDefinitions(parts.map((id) => toEngineDefinition(library.get(id)))).rejected).toEqual([]);
    const host = new LocalProjectHost({ lookup: engine.registry.lookup, project: createEmptyProject({ name: 'Otomatik', idFactory }), idFactory });
    const disconnect = connectLocalHost(engine, host);
    engine.setHeadlessViewport(1280, 720);
    try {
      const place = (id: string, x: number, z: number): string => {
        const made = engine.placeComponent(id, { x, y: 0, z }, 0);
        if (!made) throw new Error(`${id} could not be placed`);
        return made;
      };
      const board = place('breadboard-half-400', 0, 0);
      const battery = place('battery-9v', 0, 90);
      const uno = place('board-arduino-uno-r3', -120, 0);
      const oled = place('display-oled-ssd1306', 0, -90);
      const led = place('led-5mm', 90, 0);
      const resistor = place('resistor-axial', 90, 40);
      const colour = (from: [string, string], to: [string, string]): string | undefined => {
        const id = engine.connectPins({ componentId: from[0], pinId: from[1] }, { componentId: to[0], pinId: to[1] });
        const drawn = host.project.wires.find((wire) => wire.id === id)?.color;
        return WIRE_COLORS.find((entry) => entry.color === drawn)?.id;
      };
      expect(engine.setWireColor(AUTOMATIC_WIRE_COLOR, false)).toBe(true);

      // The pins of the board say what they are; so do the rails they feed.
      expect(colour([uno, '5v'], [board, 'tp1'])).toBe('red');
      expect(colour([uno, 'gnd'], [board, 'tn1'])).toBe('black');
      expect(colour([board, 'tp5'], [oled, 'vcc'])).toBe('red');
      expect(colour([oled, 'gnd'], [board, 'tn5'])).toBe('black');
      // A row that is joined to the ground rail is ground as well.
      expect(colour([board, 'tn8'], [board, 'a10'])).toBe('black');
      expect(colour([board, 'b10'], [led, 'cathode'])).toBe('black');

      // Signals take the free colours in turn; a second wire of the same net keeps the colour of the net.
      expect(colour([uno, 'a4'], [oled, 'sda'])).toBe('blue');
      expect(colour([uno, 'a5'], [oled, 'scl'])).toBe('green');
      expect(colour([uno, 'd13'], [board, 'a20'])).toBe('yellow');
      expect(colour([board, 'b20'], [resistor, '1'])).toBe('yellow');
      expect(colour([resistor, '2'], [led, 'anode'])).toBe('orange');

      // A battery has no typed supply pins, only its marks.
      expect(colour([battery, 'pos'], [board, 'bp1'])).toBe('red');
      expect(colour([battery, 'neg'], [board, 'bn1'])).toBe('black');

      // The automatic setting describes new wires; a selected wire keeps the colour it has.
      const last = host.project.wires[host.project.wires.length - 1];
      engine.setSelection({ components: [], wires: [last?.id as string] });
      expect(engine.setWireColor(AUTOMATIC_WIRE_COLOR, true)).toBe(true);
      expect(host.project.wires[host.project.wires.length - 1]).toBe(last);
    } finally {
      disconnect();
      engine.dispose();
    }
  });

  it('paints a jumper wire part and an LED with the colour of their parameter', async () => {
    const library = await loadLibrary();
    const parts = ['jumper-wire-mm', 'led-5mm'];
    const idFactory = createSequentialIdFactory();
    const engine = new Engine3D({ fetchAsset, idFactory, assetValidation: 'lenient' });
    expect(engine.registerComponentDefinitions(parts.map((id) => toEngineDefinition(library.get(id)))).rejected).toEqual([]);
    const host = new LocalProjectHost({ lookup: engine.registry.lookup, project: createEmptyProject({ name: 'Parça renkleri', idFactory }), idFactory });
    const disconnect = connectLocalHost(engine, host);
    engine.setHeadlessViewport(1280, 720);
    try {
      const loaded = await engine.preloadAssets(parts);
      expect(loaded.filter((result) => !result.ok).map((result) => `${result.definitionId}: ${result.error?.message ?? '?'}`)).toEqual([]);
      const jumper = engine.placeComponent('jumper-wire-mm', { x: 0, y: 0, z: 0 }, 0);
      const led = engine.placeComponent('led-5mm', { x: 80, y: 0, z: 0 }, 0);
      if (!jumper || !led) throw new Error('parts could not be placed');
      const paint = (id: string, node: string) => engine.debug.scene.getVisual(id)?.inspectDynamicNode(node);

      // In the colour of the model the part keeps the material of the model.
      expect(paint(jumper, 'material:NL_dyn_wire_insulation')).toMatchObject({ promoted: false });
      const options = library.get('jumper-wire-mm').parameters.find((parameter) => parameter.id === 'color')?.options ?? [];
      expect(options.length).toBe(10);
      for (const option of options.slice(1)) {
        expect(engine.setComponentProperty(jumper, 'color', option.value)).toBe(true);
        expect(paint(jumper, 'material:NL_dyn_wire_insulation')).toMatchObject({ promoted: true, colorHex: option.value.toLowerCase() });
      }
      // The two pins of the part are what they were: a colour is not a connection.
      expect(host.project.nets).toEqual([]);

      expect(engine.setComponentProperty(led, 'color', '#2463ff')).toBe(true);
      expect(paint(led, 'material:NL_dyn_led_lens')).toMatchObject({ promoted: true, colorHex: '#2463ff' });
      // Lit by the simulation, the lens keeps the chosen colour and shines in it.
      engine.applySimulationState({ source: 'test', componentStates: { [led]: { brightness: 1, color: '#2463ff' } } });
      expect(paint(led, 'material:NL_dyn_led_lens')).toMatchObject({ promoted: true, colorHex: '#2463ff', emissiveHex: '#2463ff' });
    } finally {
      disconnect();
      engine.dispose();
    }
  });
});
