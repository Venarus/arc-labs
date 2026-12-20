/**
 * Projects saved with an earlier version, opened with the application of today.
 *
 * A project file carries a snapshot of the definition of every component it uses, and the
 * application prefers that snapshot over the library. The four files of `tests/fixtures/
 * projects-0.10.0` are the example projects exactly as version 0.10.0 built them: their button has
 * no control on the 3D model, the lens of their LED does not take the colour of the part and the
 * reset button of their Arduino cannot be pressed. When such a file is opened, the snapshots are
 * refreshed from the library where that cannot change the circuit
 * (`refreshEmbeddedDefinitions`, used by the project controller of the application).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { embeddedDefinitionResolver, refreshEmbeddedDefinitions } from '@notreda/core/src/core/project/definitions';
import { validateProjectDocument } from '@notreda/core/src/core/validation/projectValidator';
import { toEngineDefinition } from '@notreda/engine3d/core';
import type { Project } from '@notreda/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diodeLoopCurrent, relativeError } from '../support/analytic';
import { Lab, simulate } from '../support/lab';
import { loadLibrary, workspaceRoot, type TestLibrary } from '../support/library';
import { createRecorder } from '../support/record';

const FIXTURES = path.join(workspaceRoot, 'tests', 'fixtures', 'projects-0.10.0');
const FILES = ['led-buton.arclabs', 'arduino-blink.arclabs', 'gerilim-bolucu.arclabs', 'rc-sarj.arclabs'] as const;
const read = (file: string): Project => JSON.parse(readFileSync(path.join(FIXTURES, file), 'utf8')) as Project;
/** Typical red LED of the simulation engine's colour table: 2.0 V at 20 mA, n = 2, rs = 8 Ω. */
const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };

const recorder = createRecorder('old-projects', 'Önceki sürümle kaydedilmiş projeler: tanımlar yenilendikten sonra devre');
afterAll(() => recorder.flush());

describe('projects of version 0.10.0', () => {
  let library: TestLibrary;

  beforeAll(async () => {
    library = await loadLibrary();
  });

  const controlsOf = (project: Project, definitionId: string): string[] => {
    const definition = embeddedDefinitionResolver(project)(definitionId);
    if (!definition) throw new Error(`The project has no snapshot of ${definitionId}`);
    return (toEngineDefinition(definition).controls ?? []).map((control) => `${control.node}:${control.property}:${control.action}`);
  };
  const bindingsOf = (project: Project, definitionId: string): string[] => {
    const definition = embeddedDefinitionResolver(project)(definitionId);
    if (!definition) throw new Error(`The project has no snapshot of ${definitionId}`);
    return (toEngineDefinition(definition).visualBindings ?? []).map((binding) => binding.kind).sort();
  };

  it('are valid project files that carry the definitions of their version', () => {
    for (const file of FILES) {
      const project = read(file);
      expect(validateProjectDocument(JSON.parse(JSON.stringify(project))).schemaIssues, file).toEqual([]);
      expect(project.definitions?.length, file).toBeGreaterThanOrEqual(3);
    }
    // What the snapshots of that version do not know yet.
    expect(controlsOf(read('led-buton.arclabs'), 'button-tactile-6mm')).toEqual([]);
    expect(bindingsOf(read('led-buton.arclabs'), 'led-5mm')).toEqual(['emissive']);
    expect(controlsOf(read('arduino-blink.arclabs'), 'board-arduino-uno-r3')).toEqual([]);
  });

  it('are opened with the definitions of the library where those differ, and with nothing else changed', () => {
    const expected: Record<(typeof FILES)[number], string[]> = {
      'led-buton.arclabs': ['button-tactile-6mm', 'led-5mm'],
      'arduino-blink.arclabs': ['board-arduino-uno-r3', 'led-5mm'],
      'gerilim-bolucu.arclabs': [],
      'rc-sarj.arclabs': [],
    };
    for (const file of FILES) {
      const project = read(file);
      const frozen = JSON.stringify(project);
      const result = refreshEmbeddedDefinitions(project, library.resolver);
      expect([...result.refreshed].sort(), file).toEqual(expected[file]);
      expect(result.kept, file).toEqual([]);
      expect(JSON.stringify(project), `${file}: the opened document itself is not modified`).toBe(frozen);
      if (expected[file].length === 0) {
        expect(result.project, file).toBe(project);
        continue;
      }
      // Every snapshot is now the definition of the library, as a file would hold it (a file has
      // no negative zero: the direction of a pin reads 0 where the library computes -0).
      const written = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
      for (const definition of result.project.definitions ?? []) expect(written(definition), `${file} ${definition.id}`).toEqual(written(library.get(definition.id)));
      for (const id of expected[file]) expect(embeddedDefinitionResolver(result.project)(id), `${file} ${id}`).toBe(library.get(id));
      // Connections, wires, schematic, board and settings are the very same objects.
      expect(result.project.nets).toBe(project.nets);
      expect(result.project.wires).toBe(project.wires);
      expect(result.project.schematic).toBe(project.schematic);
      expect(result.project.pcb).toBe(project.pcb);
      expect(result.project.settings).toBe(project.settings);
      // Every component is where it was, with the values it had; a parameter its definition gained
      // starts with the default.
      expect(result.project.components.length).toBe(project.components.length);
      result.project.components.forEach((component, index) => {
        const before = project.components[index];
        if (!before) throw new Error('component count');
        const { parameters, ...rest } = component;
        const { parameters: parametersBefore, ...restBefore } = before;
        expect(rest, `${file} ${component.reference}`).toEqual(restBefore);
        expect(parameters, `${file} ${component.reference}`).toMatchObject(parametersBefore);
        const definition = library.get(component.definitionId);
        expect(Object.keys(parameters).sort(), `${file} ${component.reference}`).toEqual(definition.parameters.map((parameter) => parameter.id).sort());
      });
      expect(validateProjectDocument(JSON.parse(JSON.stringify(result.project))).schemaIssues, file).toEqual([]);
      // A second look finds nothing left to do.
      expect(refreshEmbeddedDefinitions(result.project, library.resolver).project).toBe(result.project);
    }
    const board = refreshEmbeddedDefinitions(read('arduino-blink.arclabs'), library.resolver).project.components.find((component) => component.reference === 'A1');
    expect(board?.parameters).toEqual({ usbPowered: true, inputVoltage: 9, resetPressed: false });
  });

  it('are not needed for the examples of the product: those are built with the library of today', () => {
    // An example that is opened should not start with a notice about refreshed definitions. When a
    // definition of the library changes, the examples are built again: node scripts/build-examples.mjs
    for (const file of FILES) {
      const example = JSON.parse(readFileSync(path.join(workspaceRoot, 'examples', file), 'utf8')) as Project;
      const result = refreshEmbeddedDefinitions(example, library.resolver);
      expect(result.refreshed, `${file}: run "node scripts/build-examples.mjs"`).toEqual([]);
      expect(result.kept, file).toEqual([]);
      expect(result.project, file).toBe(example);
    }
    const controls = (file: string, definitionId: string): string[] => controlsOf(JSON.parse(readFileSync(path.join(workspaceRoot, 'examples', file), 'utf8')) as Project, definitionId);
    expect(controls('led-buton.arclabs', 'button-tactile-6mm')).toEqual(['PART__cap:pressed:momentary']);
    expect(controls('arduino-blink.arclabs', 'board-arduino-uno-r3')).toEqual(['PART__button_reset:resetPressed:momentary']);
  });

  it('get the controls and the colours of the 3D models of today', () => {
    const button = refreshEmbeddedDefinitions(read('led-buton.arclabs'), library.resolver).project;
    expect(controlsOf(button, 'button-tactile-6mm')).toEqual(['PART__cap:pressed:momentary']);
    expect(bindingsOf(button, 'led-5mm')).toEqual(['color', 'emissive']);
    const arduino = refreshEmbeddedDefinitions(read('arduino-blink.arclabs'), library.resolver).project;
    expect(controlsOf(arduino, 'board-arduino-uno-r3')).toEqual(['PART__button_reset:resetPressed:momentary']);
  });

  it('compute the same circuit before and after: "Buton ile LED" with the button pressed', async () => {
    const run = async (project: Project) => {
      const lab = await Lab.create('0.10.0');
      lab.session.load(project);
      lab.setParameter('SW1', 'pressed', true);
      return simulate(lab, { type: 'dc-operating-point' });
    };
    const original = read('led-buton.arclabs');
    const before = await run(original);
    const after = await run(refreshEmbeddedDefinitions(original, library.resolver).project);
    expect(before.result.status).toBe('completed');
    expect(after.result.status).toBe('completed');
    // The same nets with the same voltages, the same currents into the same pins.
    expect(after.result.netVoltages.map((entry) => entry.netId)).toEqual(before.result.netVoltages.map((entry) => entry.netId));
    after.result.netVoltages.forEach((entry, index) => {
      expect(entry.values[0], entry.netId).toBeCloseTo(before.result.netVoltages[index]?.values[0] as number, 12);
    });
    expect(after.result.pinCurrents.length).toBe(before.result.pinCurrents.length);
    after.result.pinCurrents.forEach((entry, index) => {
      expect(entry.values[0], `${entry.pin.componentId}.${entry.pin.pinId}`).toBeCloseTo(before.result.pinCurrents[index]?.values[0] as number, 12);
    });
    // ... and the current is the one of the circuit: 9 V behind 1.7 Ω, 0.1 Ω of contact, 330 Ω and the LED.
    const expected = diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED);
    expect(relativeError(before.current('D1.anode'), expected)).toBeLessThan(1e-3);
    recorder.check({
      circuit: 'Sürüm 0.10.0 dosyası "Buton ile LED", tanımlar yenilendikten sonra',
      quantity: 'LED akımı (buton basılı)',
      unit: 'A',
      reference: 'diyot denklemi + seri direnç (9 V; 1,7 Ω + 0,1 Ω + 330 Ω), ikiye bölme ile çözüm',
      expected,
      actual: after.current('D1.anode'),
      tolerance: 1e-3,
    });
  });
});
