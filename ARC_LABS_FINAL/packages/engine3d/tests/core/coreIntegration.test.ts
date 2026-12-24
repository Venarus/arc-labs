import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createEngine3DModule } from '../../src/integration/core/createCoreModule';
import type { CoreComponentDefinition, CoreEngine3DApi, CoreProject } from '../../src/integration/core/hostTypes';
import { createTestLibraryModule } from '../../src/integration/core/testLibraryModule';
import type { PinReference } from '../../src/shared/contract';
import { ENGINE_VERSION } from '../../src/shared/version';
import {
  ASSETS_ROOT,
  buildBlinkCircuit,
  column830,
  createWorkspace,
  DEF,
  rowZ,
} from '../helpers/workspace';
import {
  connectIn,
  CORE_AVAILABLE,
  DESKTOP_ROOT,
  createCoreHarness,
  createCoreWorkspace,
  loadCore,
  lookFromAbove,
  placeIn,
} from './coreHost';
import type { CoreSources, CoreWorkspace } from './coreHost';

/**
 * CROSS-MODULE TESTS: @notreda/engine3d against the real code of @notreda/core.
 *
 * These tests need the folder of PC 1 (`ARC_LABS_PC01`) next to this package and are
 * skipped without it. They load the core's own source files - project session and undo
 * history, command reducer, connectivity model, validators, module registry - and drive them
 * through the adapter of this package. See tests/core/coreHost.ts for what is and is not
 * loaded from the core.
 *
 * Not covered here: the core's user interface and Electron shell, and `createViewport`
 * itself, which needs a browser with WebGL.
 */

let workspace: CoreWorkspace | null = null;

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

interface Circuit {
  breadboard: string;
  arduino: string;
  resistor: string;
  led: string;
  wireSignal: string;
  wireGround: string;
}

/** The "blink" circuit of tests/helpers/workspace.ts, built through the engine against the core. */
function buildBlink(ws: CoreWorkspace): Circuit {
  const breadboard = placeIn(ws, DEF.breadboard830, 0, 0);
  const arduino = placeIn(ws, DEF.arduino, 0, -80.01);
  const resistor = placeIn(ws, DEF.resistor, column830(12), rowZ('A'));
  const led = placeIn(ws, DEF.ledRed, (column830(10) + column830(11)) / 2, rowZ('D'));
  const wireSignal = connectIn(ws, { componentId: arduino, pinId: 'D13' }, { componentId: breadboard, pinId: 'C14' });
  const wireGround = connectIn(ws, { componentId: breadboard, pinId: 'C11' }, { componentId: arduino, pinId: 'GND1' });
  return { breadboard, arduino, resistor, led, wireSignal, wireGround };
}

async function setup(options: Parameters<typeof createCoreWorkspace>[1] = {}): Promise<{ core: CoreSources; ws: CoreWorkspace }> {
  const core = await loadCore();
  workspace = createCoreWorkspace(core, options);
  lookFromAbove(workspace.engine);
  return { core, ws: workspace };
}

function expectClean(ws: CoreWorkspace): void {
  const report = ws.validate();
  expect(report.schemaIssues).toEqual([]);
  expect(report.integrityIssues).toEqual([]);
  expect(report.schemaValid).toBe(true);
  expect(report.loadable).toBe(true);
}

describe.skipIf(!CORE_AVAILABLE)('module registration with the core (real ModuleRegistry)', () => {
  it('is accepted, activated and deactivated by the registry of the core', async () => {
    const core = await loadCore();
    const harness = createCoreHarness(core);
    const events: string[] = [];
    const registry = new core.ModuleRegistry({
      contractVersion: core.CONTRACT_VERSION,
      createContext: () => harness.context,
      onEvent: (event) => events.push(`${event.type}:${event.moduleId}`),
    });

    expect(registry.register(createEngine3DModule())).toEqual({ ok: true, moduleId: '@notreda/engine3d' });
    const record = await registry.activate('@notreda/engine3d');
    expect(record).toMatchObject({
      id: '@notreda/engine3d',
      status: 'active',
      version: ENGINE_VERSION,
      contractVersion: '1.0.0',
      capabilities: ['engine3d.viewport', 'engine3d.placement', 'engine3d.wiring', 'engine3d.breadboard'],
      errorCode: null,
      error: null,
    });
    for (const capability of record.capabilities) {
      expect(registry.hasCapability(capability)).toBe(true);
    }
    const api = registry.getApi('@notreda/engine3d') as CoreEngine3DApi;
    expect(typeof api.createViewport).toBe('function');

    expect((await registry.deactivate('@notreda/engine3d')).status).toBe('deactivated');
    expect(registry.getApi('@notreda/engine3d')).toBeUndefined();
    expect(events).toEqual(['registered:@notreda/engine3d', 'activated:@notreda/engine3d', 'deactivated:@notreda/engine3d']);
  });

  it('offers the temporary test components as definitions the core accepts', async () => {
    const core = await loadCore();
    const harness = createCoreHarness(core);
    const registry = new core.ModuleRegistry({ contractVersion: core.CONTRACT_VERSION, createContext: () => harness.context });
    const module = createTestLibraryModule({
      fetchText: (_url, relativePath) => readFile(join(ASSETS_ROOT, ...relativePath.split('/')), 'utf8'),
    });
    expect(registry.register(module).ok).toBe(true);
    const record = await registry.activate('@notreda/components');
    expect(record.status).toBe('active');
    expect(record.capabilities).toEqual(['components.library', 'components.models']);

    const api = registry.getApi('@notreda/components') as { listDefinitions(): readonly CoreComponentDefinition[] };
    const definitions = api.listDefinitions();
    expect(definitions.map((definition) => definition.id).sort()).toEqual(Object.values(DEF).sort());
    // The same checks the core runs before it lists a definition in its library panel.
    const schema = core.schemaFor('ComponentDefinition');
    for (const definition of definitions) {
      const plain = JSON.parse(JSON.stringify(definition)) as CoreComponentDefinition;
      const verdict = core.validateAgainstSchema(schema, plain, { maxIssues: 3 });
      expect(verdict.issues.map((issue) => `${definition.id} ${issue.path}: ${issue.message}`)).toEqual([]);
      expect(verdict.valid).toBe(true);
      expect(new Set(plain.pins.map((pin) => pin.id)).size).toBe(plain.pins.length);
    }
    expect(harness.diagnostics).toEqual([]);
  });
});

describe.skipIf(!CORE_AVAILABLE)('sample projects of the core', () => {
  // Two kinds of project files: the small samples of the shell tests, whose definitions have no
  // 3D model, and the example projects that ship with the product (built by the application
  // from the component library, with GLB models).
  const folders = {
    fixture: join(DESKTOP_ROOT, '..', '..', 'tests', 'e2e', 'fixtures', 'samples'),
    product: join(DESKTOP_ROOT, 'assets', 'samples'),
  };
  const samples = CORE_AVAILABLE
    ? (Object.keys(folders) as (keyof typeof folders)[]).flatMap((kind) =>
        readdirSync(folders[kind])
          .filter((name) => name.endsWith('.arclabs'))
          .map((file) => ({ kind, file })),
      )
    : [];

  it('exist', () => {
    expect(samples.filter((sample) => sample.kind === 'fixture').length).toBeGreaterThan(0);
    expect(samples.filter((sample) => sample.kind === 'product')).toHaveLength(6);
  });

  it.each(samples)('$kind sample $file is rendered from the project file alone', async ({ kind, file }) => {
    const core = await loadCore();
    const text = readFileSync(join(folders[kind], file), 'utf8');
    const loaded = core.loadProjectFromText(text);
    // No component library: the definitions come from the snapshots embedded in the file.
    const { ws } = await setup({ library: [], document: loaded.project });

    const project = ws.engine.getProject();
    expect(project.id).toBe(loaded.project.id);
    expect(project.components.map((component) => component.name)).toEqual(loaded.project.components.map((component) => component.reference));
    expect(project.wires.map((wire) => wire.id)).toEqual(loaded.project.wires.filter((wire) => wire.kind === 'jumper').map((wire) => wire.id));
    expect(project.nets).toBe(loaded.project.nets);
    for (const wire of project.wires) {
      const source = loaded.project.wires.find((entry) => entry.id === wire.id);
      expect(wire.start.pin).toEqual(source?.from);
      expect(wire.end.pin).toEqual(source?.to);
      expect(wire.color).toBe(source?.color);
      expect(wire.netId).toBe(source?.netId);
      // Both ends are known pins of registered definitions: the wire can be drawn.
      expect(ws.engine.getPinWorldPosition(wire.start.pin as PinReference)).not.toBeNull();
      expect(ws.engine.getPinWorldPosition(wire.end.pin as PinReference)).not.toBeNull();
    }
    for (const component of loaded.project.components) {
      const definition = ws.engine.registry.get(component.definitionId);
      if (kind === 'fixture') expect(definition?.definition.asset).toBeUndefined();
      // The product examples name the model of the component library, as a portable relative path.
      else expect(definition?.definition.asset?.uri).toMatch(/^(expansions\/[a-z0-9.-]+\/)?models\/[a-z0-9._-]+\.glb$/);
      expect(definition?.pins.length).toBeGreaterThan(0);
    }
    const stats = ws.engine.getStats().scene;
    expect(stats.instances).toBe(loaded.project.components.length);
    expect(stats.wires).toBe(project.wires.length);
    expect(ws.messages.filter((message) => message.level === 'error')).toEqual([]);
    expect(ws.diagnostics).toEqual([]);
  });
});

describe.skipIf(!CORE_AVAILABLE)('building a circuit in 3D with the core as owner of the project', () => {
  it('writes components, seats, bridges and jumper wires as the contract defines them', async () => {
    const { ws } = await setup();
    const circuit = buildBlink(ws);
    const document = ws.document();

    expect(document.components.map((component) => [component.reference, component.definitionId, component.definitionVersion])).toEqual([
      ['BB1', DEF.breadboard830, '1.0.0'],
      ['U1', DEF.arduino, '1.0.0'],
      ['R1', DEF.resistor, '1.0.0'],
      ['D1', DEF.ledRed, '1.0.0'],
    ]);
    expect(ws.component('R1').parameters).toEqual({ resistance: 220 });
    expect(ws.component('R1').transform).toEqual({
      position: { x: column830(12), y: 8.5, z: rowZ('A') },
      rotation: { x: 0, y: 0, z: 0 },
    });
    // Each definition is embedded once, so the file stays readable without the library.
    expect((document.definitions ?? []).map((definition) => definition.id)).toEqual([
      DEF.breadboard830,
      DEF.arduino,
      DEF.resistor,
      DEF.ledRed,
    ]);

    const seat = (wire: CoreProject['wires'][number]): string => `${ws.componentById(wire.from.componentId).reference}.${wire.from.pinId}>${ws.componentById(wire.to.componentId).reference}.${wire.to.pinId}`;
    expect(ws.wires('contact').map(seat)).toEqual([
      // The four rail bridges of the board, closed by default.
      'BB1.TP1>BB1.TP26',
      'BB1.TN1>BB1.TN26',
      'BB1.BP1>BB1.BP26',
      'BB1.BN1>BB1.BN26',
      // Leads in breadboard holes.
      'R1.1>BB1.A10',
      'R1.2>BB1.A14',
      'D1.A>BB1.D10',
      'D1.K>BB1.D11',
    ]);
    expect(ws.wires('jumper')).toEqual([
      {
        id: circuit.wireSignal,
        netId: expect.any(String) as string,
        kind: 'jumper',
        from: { componentId: circuit.arduino, pinId: 'D13' },
        to: { componentId: circuit.breadboard, pinId: 'C14' },
        color: '#2b6fd6',
      },
      {
        id: circuit.wireGround,
        netId: expect.any(String) as string,
        kind: 'jumper',
        from: { componentId: circuit.breadboard, pinId: 'C11' },
        to: { componentId: circuit.arduino, pinId: 'GND1' },
        color: '#2b6fd6',
      },
    ]);
    expect(ws.wires('logical')).toEqual([]);
    expect(document.extensions).toBeUndefined();
    expectClean(ws);
  });

  it('lets the core compute the nets, strips and bridges included', async () => {
    const { ws } = await setup();
    buildBlink(ws);
    expect(ws.nets()).toEqual([
      ['BB1.A10', 'BB1.D10', 'D1.A', 'R1.1'],
      ['BB1.A14', 'BB1.C14', 'R1.2', 'U1.D13'],
      ['BB1.BN1', 'BB1.BN26'],
      ['BB1.BP1', 'BB1.BP26'],
      ['BB1.C11', 'BB1.D11', 'D1.K', 'U1.GND1'],
      ['BB1.TN1', 'BB1.TN26'],
      ['BB1.TP1', 'BB1.TP26'],
    ]);
    // The engine shows exactly these nets: it holds the array of the core, not a copy.
    expect(ws.engine.getProject().nets).toBe(ws.document().nets);
  });

  it('agrees with the reference host of the standalone preview on what is connected', async () => {
    const { ws } = await setup();
    const circuit = buildBlink(ws);
    // A wire into each half of the upper positive rail: common only through the bridge.
    connectIn(ws, { componentId: circuit.arduino, pinId: '5V' }, { componentId: circuit.breadboard, pinId: 'TP3' });
    connectIn(ws, { componentId: circuit.breadboard, pinId: 'TP40' }, { componentId: circuit.breadboard, pinId: 'J30' });

    const local = createWorkspace();
    try {
      const reference = buildBlinkCircuit(local);
      local.engine.connectPins({ componentId: reference.arduino, pinId: '5V' }, { componentId: reference.breadboard, pinId: 'TP3' });
      local.engine.connectPins({ componentId: reference.breadboard, pinId: 'TP40' }, { componentId: reference.breadboard, pinId: 'J30' });

      const expected = local.nets();
      const named = new Set(expected.flat());
      // The core lists the two ends of a bridge as net members; the reference host joins the
      // rail halves without listing them. Compare the pins both sides name.
      const actual = ws
        .nets()
        .map((members) => members.filter((member) => named.has(member)))
        .filter((members) => members.length > 0);
      expect(actual).toEqual(expected);
      expect(expected).toContainEqual(['BB1.J30', 'BB1.TP3', 'BB1.TP40', 'U1.5V']);
    } finally {
      local.dispose();
    }
    expectClean(ws);
  });

  it('records one undo step per user action, labelled in Turkish', async () => {
    const { ws } = await setup();
    buildBlink(ws);
    expect(ws.session.getHistoryDepth()).toEqual({ undo: 6, redo: 0 });
    expect(ws.session.getState().undoLabel).toBe('Kablo bağla');
    ws.engine.undo();
    ws.engine.undo();
    expect(ws.session.getState().undoLabel).toBe('Bileşen ekle');
    expect(ws.session.getState().redoLabel).toBe('Kablo bağla');
  });

  it('undoes and redoes through the history of the core', async () => {
    const { ws } = await setup();
    const circuit = buildBlink(ws);
    const complete = ws.document();
    const completeScene = ws.engine.getProject();

    expect(ws.engine.undo()).toBe(true);
    expect(ws.wires('jumper').map((wire) => wire.id)).toEqual([circuit.wireSignal]);
    expect(ws.engine.getProject().wires.map((wire) => wire.id)).toEqual([circuit.wireSignal]);
    expect(ws.engine.undo()).toBe(true);
    expect(ws.engine.undo()).toBe(true);
    // The LED is gone again, with both of its seats.
    expect(ws.document().components.map((component) => component.reference)).toEqual(['BB1', 'U1', 'R1']);
    expect(ws.wires('contact')).toHaveLength(6);
    expect(ws.engine.getProject().components).toHaveLength(3);
    expectClean(ws);

    expect(ws.engine.redo()).toBe(true);
    expect(ws.engine.redo()).toBe(true);
    expect(ws.engine.redo()).toBe(true);
    expect(ws.engine.redo()).toBe(false);
    // The core handed back the very same document object.
    expect(ws.document()).toBe(complete);
    const scene = ws.engine.getProject();
    expect(scene).toEqual(completeScene);
    expect(scene.nets).toBe(completeScene.nets);
    // What was never away is still the same object: the engine had nothing to rebuild for it.
    for (const index of [0, 1, 2]) {
      expect(scene.components[index]).toBe(completeScene.components[index]);
    }
  });

  it('restores the scene from a file written and read by the core', async () => {
    const { core, ws } = await setup();
    const circuit = buildBlink(ws);
    ws.engine.setWireCurvature(circuit.wireSignal, 0.8);
    ws.engine.disconnectWireEnd(circuit.wireGround, 'end');
    const before = ws.engine.getProject();

    const text = core.serializeProject(ws.document(), { appVersion: '0.1.0' });
    const reloaded = core.loadProjectFromText(text, { resolver: (definitionId) => ws.library.get(definitionId) });
    expect(reloaded.report.errorCount).toBe(0);
    expect(reloaded.report.warningCount).toBe(0);

    const second = createCoreWorkspace(core, { document: reloaded.project });
    try {
      const after = second.engine.getProject();
      expect(after).not.toBe(before);
      expect(after.components).toEqual(before.components);
      expect(after.wires).toEqual(before.wires);
      expect(after.nets).toEqual(before.nets);
      expect(after.wires.find((wire) => wire.id === circuit.wireSignal)?.route.curvature).toBe(0.8);
      expect(after.wires.find((wire) => wire.id === circuit.wireGround)?.end.pin).toBeNull();
    } finally {
      second.dispose();
    }
  });
});
