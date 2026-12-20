/**
 * Generates the example documents in contracts/examples from a real engine session:
 *
 *   project.blink-circuit.json             project document (schemaVersion 1.0.0)
 *   command-batches.blink-circuit.json     every command batch the engine emitted while the
 *                                          circuit was built and edited
 *   simulation-request.blink-circuit.json  connectivity handed to the simulation module
 *   simulation-visual-frame.example.json   illustration of the input format for simulation
 *                                          states (NOT a simulation result)
 *
 * The circuit is built through the public engine API with the temporary test assets, wired to
 * the reference project host - the same set-up as the standalone preview and the unit tests.
 *
 * Run with: npm run contracts:examples
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestAssets } from '../src/assets/procedural/testAssets';
import { Engine3D } from '../src/engine/Engine3D';
import type { CommandBatch } from '../src/integration/commands';
import { connectLocalHost } from '../src/integration/connectLocalHost';
import { LocalProjectHost } from '../src/integration/LocalProjectHost';
import { createEmptyProject, serializeProject } from '../src/integration/projectDocument';
import type { SimulationVisualFrame } from '../src/integration/simulation';
import type { PinReference } from '../src/shared/contract';
import { createSequentialIdFactory } from '../src/shared/ids';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const assetsRoot = join(projectRoot, 'assets');
const examplesRoot = join(projectRoot, 'contracts', 'examples');

const PITCH = 2.54;
const column = (number: number): number => (number - 32) * PITCH;
const row = (letter: string): number => {
  const index = 'ABCDEFGHIJ'.indexOf(letter);
  return index < 5 ? 3.81 + (4 - index) * PITCH : -(3.81 + (index - 5) * PITCH);
};

async function fetchAssetFromDisk(_url: string, relativePath: string): Promise<ArrayBuffer> {
  const buffer = await readFile(join(assetsRoot, ...relativePath.split('/')));
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

export async function main(): Promise<void> {
  const idFactory = createSequentialIdFactory();
  const engine = new Engine3D({ fetchAsset: fetchAssetFromDisk, idFactory });
  const registered = engine.registerComponentDefinitions(createTestAssets().map((asset) => asset.definition));
  if (registered.rejected.length > 0) {
    throw new Error(`Test definitions were rejected: ${JSON.stringify(registered.rejected)}`);
  }
  const host = new LocalProjectHost({
    lookup: engine.registry.lookup,
    project: createEmptyProject({ name: 'Örnek: yanıp sönen LED (blink)', idFactory }),
    idFactory,
  });
  const batches: CommandBatch[] = [];
  const problems: string[] = [];
  engine.on('command', (batch) => batches.push(batch));
  engine.on('message', (message) => {
    if (message.level !== 'info') {
      problems.push(message.text);
    }
  });
  const disconnect = connectLocalHost(engine, host);
  engine.setHeadlessViewport(1280, 720);

  const place = (definitionId: string, x: number, z: number): string => {
    const id = engine.placeComponent(definitionId, { x, y: 0, z });
    if (id === null) {
      throw new Error(`Placement of ${definitionId} was rejected: ${problems.join(' | ')}`);
    }
    return id;
  };
  const connect = (start: PinReference, end: PinReference): string => {
    const id = engine.connectPins(start, end);
    if (id === null) {
      throw new Error(`Wire ${start.pinId} -> ${end.pinId} was rejected: ${problems.join(' | ')}`);
    }
    return id;
  };
  const must = (accepted: boolean, step: string): void => {
    if (!accepted) {
      throw new Error(`${step} was rejected: ${problems.join(' | ')}`);
    }
  };

  // Arduino D13 -> 220 Ω resistor -> LED -> GND on a full-size breadboard.
  const breadboard = place('notreda.test.breadboard-830', 0, 0);
  const arduino = place('notreda.test.arduino-compatible-uno', 0, -80.01);
  const resistor = place('notreda.test.resistor-axial', column(12), row('A'));
  const led = place('notreda.test.led-5mm-red', (column(10) + column(11)) / 2, row('D'));
  engine.setSelection({ components: [], wires: [] });
  engine.setWireColor('#2e9e4f');
  const signal = connect({ componentId: arduino, pinId: 'D13' }, { componentId: breadboard, pinId: 'C14' });
  // "Kablo Rengi" also recolours selected wires, and a new wire is selected: deselect first.
  engine.setSelection({ components: [], wires: [] });
  engine.setWireColor('#26272a');
  const ground = connect({ componentId: breadboard, pinId: 'C11' }, { componentId: arduino, pinId: 'GND1' });

  // A few edits, so that the example batches cover the common command types.
  must(engine.interaction.insertRoutePoint(signal, 0, { x: -30, y: 30, z: -30 }), 'insert routing point');
  must(engine.setWireCurvature(ground, 0.6), 'set curvature');
  engine.setSelection({ components: [resistor], wires: [] });
  must(engine.interaction.nudgeSelection(0, -PITCH), 'move the resistor one row');
  must(engine.interaction.nudgeSelection(0, PITCH), 'move the resistor back');
  must(engine.setComponentLink(breadboard, 'bridge-TP', false), 'open a power rail bridge');
  must(engine.setComponentLink(breadboard, 'bridge-TP', true), 'close the power rail bridge');
  // Recolour the ground wire (it becomes the selected wire), then add and remove a part and a wire.
  engine.setSelection({ components: [], wires: [ground] });
  must(engine.setWireColor('#2b6fd6'), 'recolour the selected wire');
  must(engine.setWireColor('#26272a'), 'restore the colour');
  const spare = place('notreda.test.capacitor-electrolytic', (column(50) + column(51)) / 2, row('B'));
  const jumper = connect({ componentId: breadboard, pinId: 'A50' }, { componentId: breadboard, pinId: 'TN40' });
  engine.setSelection({ components: [], wires: [jumper] });
  must(engine.deleteSelection(), 'delete the jumper wire');
  engine.setSelection({ components: [spare], wires: [] });
  must(engine.deleteSelection(), 'delete the spare capacitor');
  engine.setSelection({ components: [], wires: [] });
  must(engine.commitViewSettings(), 'store the view settings');

  if (problems.length > 0) {
    throw new Error(`The example session reported problems: ${problems.join(' | ')}`);
  }

  const project = host.project;
  const request = engine.buildSimulationRequest();
  const frame: SimulationVisualFrame = {
    source: 'example-only: illustration of the input format, not a simulation result',
    time: 0,
    componentStates: {
      [led]: { brightness: 0.8 },
    },
    warnings: [
      {
        id: 'example-warning',
        severity: 'info',
        message: 'Örnek uyarı metni (biçim gösterimi).',
        componentId: resistor,
      },
    ],
    measurements: [
      {
        id: 'example-measurement',
        quantity: 'voltage',
        value: 0,
        unit: 'V',
        netId: project.nets[0]?.id ?? 'net_example',
      },
    ],
  };
  // The frame must be something the engine accepts.
  engine.applySimulationState(frame);
  engine.clearSimulationState();

  await mkdir(examplesRoot, { recursive: true });
  const write = async (name: string, content: string): Promise<void> => {
    await writeFile(join(examplesRoot, name), content.endsWith('\n') ? content : `${content}\n`, 'utf8');
    console.log(`wrote contracts/examples/${name}`);
  };
  await write('project.blink-circuit.json', serializeProject(project));
  await write('command-batches.blink-circuit.json', JSON.stringify(batches, null, 2));
  await write('simulation-request.blink-circuit.json', JSON.stringify(request, null, 2));
  await write('simulation-visual-frame.example.json', JSON.stringify(frame, null, 2));

  console.log(
    `${project.components.length} components, ${project.wires.length} wires, ${project.nets.length} nets, ${batches.length} command batches`,
  );
  disconnect();
  engine.dispose();
}
