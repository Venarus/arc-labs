import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestAssets } from '../../src/assets/procedural/testAssets';
import { ComponentRegistry } from '../../src/components/ComponentRegistry';
import { Engine3D } from '../../src/engine/Engine3D';
import type { Engine3DOptions, EngineMessage } from '../../src/engine/Engine3D';
import type { CommandBatch } from '../../src/integration/commands';
import { connectLocalHost } from '../../src/integration/connectLocalHost';
import { LocalProjectHost } from '../../src/integration/LocalProjectHost';
import { createEmptyProject } from '../../src/integration/projectDocument';
import type { AssetReference, ComponentDefinition, ComponentInstance, PinReference, Project, Wire } from '../../src/shared/contract';
import { createSequentialIdFactory } from '../../src/shared/ids';

/** Folder with the generated temporary test assets (run `npm run assets:generate` first). */
export const ASSETS_ROOT = fileURLToPath(new URL('../../assets', import.meta.url));

export const DEF = {
  breadboard830: 'notreda.test.breadboard-830',
  breadboard400: 'notreda.test.breadboard-400',
  breadboard170: 'notreda.test.breadboard-170',
  arduino: 'notreda.test.arduino-compatible-uno',
  resistor: 'notreda.test.resistor-axial',
  ledRed: 'notreda.test.led-5mm-red',
  ledGreen: 'notreda.test.led-5mm-green',
  capacitor: 'notreda.test.capacitor-electrolytic',
  button: 'notreda.test.push-button-6mm',
} as const;

export const PITCH = 2.54;

/** Local X of terminal column `column` of the 830-point test breadboard. */
export function column830(column: number): number {
  return (column - 32) * PITCH;
}

/** Local Z of terminal row `letter` (A..J) of the test breadboards. */
export function rowZ(letter: string): number {
  const index = 'ABCDEFGHIJ'.indexOf(letter);
  if (index < 0) {
    throw new Error(`Unknown row ${letter}`);
  }
  return index < 5 ? 3.81 + (4 - index) * PITCH : -(3.81 + (index - 5) * PITCH);
}

export function testDefinitions(): ComponentDefinition[] {
  return createTestAssets().map((asset) => asset.definition);
}

/** Model reference of a definition. Every temporary test asset has one; definitions may lack it. */
export function modelOf(definition: ComponentDefinition): AssetReference {
  if (!definition.asset) {
    throw new Error(`Definition ${definition.id} has no model`);
  }
  return definition.asset;
}

export function createTestRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  const result = registry.registerAll(testDefinitions());
  if (result.rejected.length > 0) {
    throw new Error(`Test definitions rejected: ${JSON.stringify(result.rejected)}`);
  }
  return registry;
}

export async function fetchAssetFromDisk(_url: string, relativePath: string): Promise<ArrayBuffer> {
  const buffer = await readFile(join(ASSETS_ROOT, ...relativePath.split('/')));
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

export interface Workspace {
  engine: Engine3D;
  host: LocalProjectHost;
  batches: CommandBatch[];
  messages: EngineMessage[];
  project(): Project;
  component(id: string): ComponentInstance;
  wire(id: string): Wire;
  /** Net containing the pin, as a sorted list of "componentName.pinId". */
  netOf(pin: PinReference): string[] | null;
  /** All nets as sorted lists of "componentName.pinId", sorted by their first entry. */
  nets(): string[][];
  dispose(): void;
}

/**
 * Engine without a DOM, wired to the reference project host exactly as the standalone
 * preview does it. IDs are sequential so that test output is reproducible.
 */
export function createWorkspace(options: Engine3DOptions = {}): Workspace {
  const idFactory = createSequentialIdFactory();
  const engine = new Engine3D({ fetchAsset: fetchAssetFromDisk, idFactory, ...options });
  const registered = engine.registerComponentDefinitions(testDefinitions());
  if (registered.rejected.length > 0) {
    throw new Error(`Test definitions rejected: ${JSON.stringify(registered.rejected)}`);
  }
  const host = new LocalProjectHost({
    lookup: engine.registry.lookup,
    project: createEmptyProject({ name: 'Test', idFactory }),
    idFactory,
  });
  const batches: CommandBatch[] = [];
  const messages: EngineMessage[] = [];
  engine.on('command', (batch) => batches.push(batch));
  engine.on('message', (message) => messages.push(message));
  const disconnect = connectLocalHost(engine, host);
  engine.setHeadlessViewport(1280, 720);

  const describePin = (pin: PinReference): string => {
    const component = host.project.components.find((entry) => entry.id === pin.componentId);
    return `${component?.name ?? pin.componentId}.${pin.pinId}`;
  };

  return {
    engine,
    host,
    batches,
    messages,
    project: () => host.project,
    component: (id) => {
      const component = host.project.components.find((entry) => entry.id === id);
      if (!component) {
        throw new Error(`Component ${id} not found`);
      }
      return component;
    },
    wire: (id) => {
      const wire = host.project.wires.find((entry) => entry.id === id);
      if (!wire) {
        throw new Error(`Wire ${id} not found`);
      }
      return wire;
    },
    netOf: (pin) => {
      const net = host.project.nets.find((entry) =>
        entry.pins.some((member) => member.componentId === pin.componentId && member.pinId === pin.pinId),
      );
      return net ? net.pins.map(describePin).sort() : null;
    },
    nets: () =>
      host.project.nets
        .map((net) => net.pins.map(describePin).sort())
        .sort((a, b) => (a[0] as string).localeCompare(b[0] as string)),
    dispose: () => {
      disconnect();
      engine.dispose();
    },
  };
}

/** Places a component and fails the test with the engine's message when it is rejected. */
export function place(workspace: Workspace, definitionId: string, x: number, z: number, rotationY = 0): string {
  const id = workspace.engine.placeComponent(definitionId, { x, y: 0, z }, rotationY);
  if (id === null) {
    const last = workspace.messages[workspace.messages.length - 1];
    throw new Error(`Placement of ${definitionId} at (${x}, ${z}) was rejected: ${last?.text ?? 'no message'}`);
  }
  return id;
}

/** Connects two pins with a wire and fails the test when the connection is rejected. */
export function connect(workspace: Workspace, start: PinReference, end: PinReference): string {
  const id = workspace.engine.connectPins(start, end);
  if (id === null) {
    const last = workspace.messages[workspace.messages.length - 1];
    throw new Error(`Wire ${start.componentId}.${start.pinId} -> ${end.componentId}.${end.pinId} was rejected: ${last?.text ?? 'no message'}`);
  }
  return id;
}

export interface BlinkCircuit {
  breadboard: string;
  arduino: string;
  resistor: string;
  led: string;
  wireSignal: string;
  wireGround: string;
}

/**
 * Builds the classic "blink" circuit through the public engine API:
 * Arduino D13 -> resistor -> LED -> Arduino GND, on an 830-point breadboard.
 */
export function buildBlinkCircuit(workspace: Workspace): BlinkCircuit {
  const breadboard = place(workspace, DEF.breadboard830, 0, 0);
  const arduino = place(workspace, DEF.arduino, 0, -80.01);
  // Resistor: pin 1 in A10, pin 2 in A14. LED: anode in D10, cathode in D11
  // (three rows away, so that the LED body clears the resistor body).
  const resistor = place(workspace, DEF.resistor, column830(12), rowZ('A'));
  const led = place(workspace, DEF.ledRed, (column830(10) + column830(11)) / 2, rowZ('D'));
  const wireSignal = connect(workspace, { componentId: arduino, pinId: 'D13' }, { componentId: breadboard, pinId: 'C14' });
  const wireGround = connect(workspace, { componentId: breadboard, pinId: 'C11' }, { componentId: arduino, pinId: 'GND1' });
  return { breadboard, arduino, resistor, led, wireSignal, wireGround };
}
