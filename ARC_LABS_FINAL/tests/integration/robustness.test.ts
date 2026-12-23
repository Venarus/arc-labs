/**
 * What happens when a circuit, a command or a file is not what the application expects:
 * several breadboards, invalid connections, components the library or the simulation does not
 * know, footprints that do not exist, damaged files, and undo/redo across the workspaces.
 *
 * The rule under test: nothing is repaired silently and nothing is lost — the user gets a
 * diagnostic in Turkish, and the part of the project that is intact keeps working.
 */
import { loadProjectFromText, serializeProject } from '@notreda/core/src/core/project/serialization';
import { AppError } from '@notreda/core/src/shared/result';
import type { Project } from '@notreda/shared';
import { describe, expect, it } from 'vitest';
import { diodeLoopCurrent, relativeError } from '../support/analytic';
import { buildReferenceCircuit } from '../support/circuits';
import { createEdaBench } from '../support/eda';
import { Lab, simulate } from '../support/lab';
import { UNMODELLED_PART } from '../support/library';

const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };
const EDA_KEY = '@notreda/pcb-schematic';

describe('several breadboards', () => {
  it('carries one circuit across two boards joined by jumper wires', async () => {
    const lab = await Lab.create('İki breadboard');
    lab.add('breadboard-half-400', { reference: 'BB1' });
    lab.add('breadboard-mini-170', { reference: 'BB2', position: { x: 120, y: 0, z: 0 } });
    lab.add('battery-9v');
    lab.add('resistor-axial', { parameters: { resistance: 330 } });
    lab.add('led-5mm');
    // Battery and resistor on the first board, the LED on the second one.
    lab.wire('BT1.pos', 'BB1.a1');
    lab.wire('BT1.neg', 'BB1.a20');
    lab.plug('R1.1', 'BB1.b1');
    lab.plug('R1.2', 'BB1.b10');
    lab.plug('D1.anode', 'BB2.a3');
    lab.plug('D1.cathode', 'BB2.a8');
    lab.wire('BB1.e10', 'BB2.e3');
    lab.wire('BB2.e8', 'BB1.e20');

    expect(lab.sameNet('R1.2', 'D1.anode')).toBe(true);
    expect(lab.sameNet('D1.cathode', 'BT1.neg')).toBe(true);
    // Strips of the two boards with the same name are different conductors.
    expect(lab.sameNet('BB1.a1', 'BB2.a1')).toBe(false);
    expect(lab.sameNet('BB1.a3', 'BB2.a3')).toBe(false);

    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');
    expect(relativeError(run.current('D1.anode'), diodeLoopCurrent(9, 1.7 + 330, RED_LED))).toBeLessThan(1e-3);
  });

  it('keeps the two halves of a board apart until a wire bridges the notch', async () => {
    const lab = await Lab.create('Orta oluk');
    lab.add('breadboard-half-400');
    expect(lab.sameNet('BB1.a5', 'BB1.e5')).toBe(false);
    lab.add('resistor-axial');
    lab.plug('R1.1', 'BB1.e5');
    lab.plug('R1.2', 'BB1.f5');
    // The resistor straddles the notch: its ends are on different strips.
    expect(lab.sameNet('R1.1', 'R1.2')).toBe(false);
    lab.wire('BB1.d5', 'BB1.g5');
    expect(lab.sameNet('R1.1', 'R1.2')).toBe(true);
  });
});

describe('invalid connections', () => {
  it('rejects wires to pins that do not exist and leaves the project untouched', async () => {
    const lab = await buildReferenceCircuit();
    const before = lab.project;
    const resistor = lab.component('R1').id;
    expect(() => lab.session.dispatch({ type: 'connectivity/connect', from: { componentId: resistor, pinId: '3' }, to: lab.pin('D1.anode'), kind: 'jumper' })).toThrow();
    expect(() => lab.session.dispatch({ type: 'connectivity/connect', from: { componentId: 'cmp_missing', pinId: '1' }, to: lab.pin('D1.anode'), kind: 'jumper' })).toThrow();
    expect(() => lab.session.dispatch({ type: 'connectivity/connect', from: lab.pin('R1.1'), to: lab.pin('R1.1'), kind: 'jumper' })).toThrow();
    expect(lab.project).toBe(before);
    expect(lab.session.getState().canUndo).toBe(true);
  });

  it('reports a short circuit across the battery instead of an absurd result', async () => {
    const lab = await Lab.create('Kısa devre');
    lab.add('battery-9v');
    lab.add('jumper-wire-mm');
    lab.wire('BT1.pos', 'W1.a');
    lab.wire('BT1.neg', 'W1.b');
    const run = await simulate(lab);
    const messages = run.result.diagnostics.map((entry) => `${entry.severity} ${entry.code}: ${entry.message}`);
    // The battery is shorted by a conductor: the user is told, in Turkish.
    expect(run.result.diagnostics.some((entry) => entry.severity !== 'info' && /kısa devre/i.test(entry.message)), messages.join(' | ')).toBe(true);
  });

  it('names components that are not connected to anything', async () => {
    const lab = await buildReferenceCircuit();
    lab.setParameter('SW1', 'pressed', true);
    lab.add('resistor-axial', { reference: 'R9' });
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');
    const text = run.result.diagnostics.map((entry) => `${entry.code}: ${entry.message}`).join(' | ');
    expect(text).toMatch(/R9/);
    // The rest of the circuit is computed as before.
    expect(relativeError(run.current('D1.anode'), diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED))).toBeLessThan(1e-3);
  });

  it('warns about a pin left floating in the middle of a circuit', async () => {
    const lab = await Lab.create('Açık uç');
    lab.add('battery-9v');
    lab.add('resistor-axial');
    lab.add('led-5mm');
    lab.wire('BT1.pos', 'R1.1');
    lab.wire('R1.2', 'D1.anode');
    // The cathode is not connected: no current can flow.
    const run = await simulate(lab);
    expect(Math.abs(run.result.pinCurrents.find((entry) => entry.pin.componentId === lab.component('R1').id)?.values.at(-1) ?? 0)).toBeLessThan(1e-9);
    expect(run.result.diagnostics.some((entry) => entry.severity !== 'info'), JSON.stringify(run.result.diagnostics)).toBe(true);
  });
});

describe('components the simulation cannot compute', () => {
  it('leaves a component without a model out and says so', async () => {
    const lab = await buildReferenceCircuit('Referans devre', { unmodelled: true });
    lab.setParameter('SW1', 'pressed', true);
    lab.add(UNMODELLED_PART, { reference: 'U7' });
    const pins = lab.library.get(UNMODELLED_PART).pins.map((pin) => pin.id);
    lab.wire(`U7.${pins[0]}`, 'BB1.b1');
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');
    const finding = run.result.diagnostics.find((entry) => entry.componentId === lab.component('U7').id);
    expect(finding, JSON.stringify(run.result.diagnostics.map((entry) => entry.code))).toBeDefined();
    expect(finding?.severity).toBe('warning');
    expect(finding?.message).toMatch(/U7/);
    // The supported part of the circuit is still computed correctly.
    expect(relativeError(run.current('D1.anode'), diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED))).toBeLessThan(1e-3);
  });

  it('reports a component whose definition is missing from the library', async () => {
    const lab = await buildReferenceCircuit();
    const text = serializeProject(lab.project, { appVersion: '0.0.0-test' });
    const value = JSON.parse(text) as Project;
    // The file comes from a machine with another library: the LED's definition is unknown here.
    const led = value.components.find((component) => component.reference === 'D1');
    if (!led) throw new Error('fixture');
    led.definitionId = 'led-from-another-library';
    value.definitions = (value.definitions ?? []).filter((definition) => definition.id !== 'led-5mm');

    const loaded = loadProjectFromText(JSON.stringify(value), { resolver: lab.library.resolver });
    // The project opens — connectivity is intact — and the missing definition is listed.
    expect(loaded.project.wires).toHaveLength(lab.project.wires.length);
    expect(loaded.report.integrityIssues.some((issue) => JSON.stringify(issue).includes('led-from-another-library'))).toBe(true);
  });
});

describe('PCB footprints that cannot be used', () => {
  it('asks for a decision when the assigned footprint does not exist', async () => {
    const lab = await buildReferenceCircuit();
    const resistor = lab.component('R1');
    lab.session.dispatch({ type: 'component/set-extension', componentId: resistor.id, key: EDA_KEY, value: { footprintId: 'footprint_that_does_not_exist' } });
    const bench = createEdaBench(lab);
    try {
      const plan = bench.module.computeSyncPlan();
      const decision = plan.changes.find((change) => change.type === 'decision_required' && change.componentId === resistor.id);
      expect(decision, JSON.stringify(plan.changes)).toBeDefined();
      expect(decision?.type === 'decision_required' && decision.reason).toBe('unknown_footprint');
      // Nothing is put on the board for it, and the other parts are not held back.
      expect(plan.changes.some((change) => change.type === 'add_footprint' && change.componentId === resistor.id)).toBe(false);
      expect(plan.changes.some((change) => change.type === 'add_footprint' && change.componentId === lab.component('D1').id)).toBe(true);
    } finally {
      bench.dispose();
    }
  });

  it('never proposes footprints for breadboards and never for parts without a package', async () => {
    const lab = await buildReferenceCircuit();
    const bench = createEdaBench(lab);
    try {
      const plan = bench.module.computeSyncPlan();
      expect(plan.excluded.map((entry) => entry.reference)).toContain('BB1');
      expect(plan.changes.some((change) => 'reference' in change && change.reference === 'BB1')).toBe(false);
      // The battery has no board package: the user decides (a connector footprint or off the board).
      const battery = plan.changes.find((change) => change.type === 'decision_required' && change.reference === 'BT1');
      expect(battery).toBeDefined();
    } finally {
      bench.dispose();
    }
  });
});

describe('damaged project files', () => {
  it('refuses a truncated file with an error code instead of opening half a project', async () => {
    const lab = await buildReferenceCircuit();
    const text = serializeProject(lab.project, { appVersion: '0.0.0-test' });
    for (const damaged of [text.slice(0, Math.floor(text.length / 2)), '', 'not json at all', '[]', '{"schemaVersion":"1.0.0"}']) {
      let error: unknown;
      try {
        loadProjectFromText(damaged, { resolver: lab.library.resolver });
      } catch (caught) {
        error = caught;
      }
      expect(error, damaged.slice(0, 20)).toBeInstanceOf(AppError);
      expect((error as AppError).code).toMatch(/^PROJECT_/);
    }
  });

  it('refuses a file whose wires point to components that are not in it', async () => {
    const lab = await buildReferenceCircuit();
    const value = JSON.parse(serializeProject(lab.project, { appVersion: '0.0.0-test' })) as Project;
    value.components = value.components.filter((component) => component.reference !== 'R1');
    let outcome: { opened: boolean; issues: number } = { opened: false, issues: 0 };
    try {
      const loaded = loadProjectFromText(JSON.stringify(value), { resolver: lab.library.resolver });
      outcome = { opened: true, issues: loaded.report.integrityIssues.length };
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
    }
    // Either the file is refused, or it opens with the dangling references listed. Never silently.
    if (outcome.opened) expect(outcome.issues).toBeGreaterThan(0);
  });

  it('opens a project whose stored schematic drawing is damaged and rebuilds the drawing from the circuit', async () => {
    const lab = await buildReferenceCircuit();
    const value = JSON.parse(serializeProject(lab.project, { appVersion: '0.0.0-test' })) as Project;
    value.schematic = { ...value.schematic, extensions: { [EDA_KEY]: { formatVersion: '1.0.0', document: { sheets: 'damaged' } } } };
    const loaded = loadProjectFromText(JSON.stringify(value), { resolver: lab.library.resolver });

    const reopened = await Lab.create('Kurtarılan proje');
    reopened.session.load(loaded.project);
    const bench = createEdaBench(reopened);
    try {
      const project = bench.project();
      // The circuit is the one of the file; the drawing was rebuilt from it; the user was told.
      expect(project.nets.filter((net) => net.pins.length >= 2)).toHaveLength(4);
      expect(project.schematic.sheets[0]?.symbols.length).toBe(4);
      expect(bench.notices.some((notice) => notice.severity === 'warning' && /şematik/i.test(notice.message))).toBe(true);
      // The damaged drawing is still in the document: nothing was overwritten by opening.
      expect(JSON.stringify(reopened.project.schematic.extensions)).toContain('damaged');
    } finally {
      bench.dispose();
    }
    reopened.setParameter('SW1', 'pressed', true);
    const run = await simulate(reopened);
    expect(relativeError(run.current('D1.anode'), diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED))).toBeLessThan(1e-3);
  });

  it('restores a complete project from its file: circuit, drawing, board and simulation settings', async () => {
    const lab = await buildReferenceCircuit();
    lab.setParameter('SW1', 'pressed', true);
    lab.session.dispatch({ type: 'project/update-settings', simulation: { analysis: 'transient', temperature: 298.15 } });
    lab.session.dispatch({ type: 'extensions/set', key: '@notreda/simulation', value: { formatVersion: '1.0.0', transient: { stopTime: 0.02, timeStep: 1e-4 } } });
    const bench = createEdaBench(lab);
    const plan = bench.module.computeSyncPlan();
    bench.module.applySyncPlan(plan);
    const footprints = lab.project.pcb.footprints.length;
    expect(footprints).toBe(3);
    bench.dispose();

    const text = serializeProject(lab.project, { appVersion: '0.0.0-test' });
    const loaded = loadProjectFromText(text, { resolver: lab.library.resolver });
    expect(loaded.report.errorCount).toBe(0);
    const reopened = await Lab.create('Yeniden açılan proje');
    reopened.session.load(loaded.project);

    // Saving what was loaded gives the same document: nothing is lost in a round trip.
    const again = serializeProject(reopened.project, { appVersion: '0.0.0-test', now: new Date(loaded.project.metadata?.modifiedAt ?? 0) });
    expect(JSON.parse(again)).toEqual(JSON.parse(text));
    expect(reopened.project.pcb.footprints).toHaveLength(footprints);
    expect(reopened.project.settings.simulation).toEqual({ analysis: 'transient', temperature: 298.15 });
    expect(reopened.project.extensions?.['@notreda/simulation']).toEqual({ formatVersion: '1.0.0', transient: { stopTime: 0.02, timeStep: 1e-4 } });
    const run = await simulate(reopened);
    expect(relativeError(run.current('D1.anode'), diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED))).toBeLessThan(1e-3);
  });
});

describe('undo and redo across the workspaces', () => {
  it('undoes edits of the bench, the schematic and the board in the order they were made', async () => {
    const lab = await buildReferenceCircuit();
    const bench = createEdaBench(lab);
    try {
      const start = lab.project;
      // 1. Bench: change the resistor.
      lab.setParameter('R1', 'resistance', 470);
      // 2. Board: transfer the parts.
      bench.module.applySyncPlan(bench.module.computeSyncPlan());
      expect(lab.project.pcb.footprints).toHaveLength(3);
      // 3. Bench: press the button.
      lab.setParameter('SW1', 'pressed', true);

      expect(lab.session.undo()).toBe(true);
      expect(lab.component('SW1').parameters.pressed).not.toBe(true);
      expect(lab.project.pcb.footprints).toHaveLength(3);
      expect(lab.session.undo()).toBe(true);
      expect(lab.project.pcb.footprints).toHaveLength(0);
      expect(bench.project().pcb.footprints).toHaveLength(0);
      expect(lab.component('R1').parameters.resistance).toBe(470);
      expect(lab.session.undo()).toBe(true);
      expect(lab.project).toBe(start);

      expect(lab.session.redo()).toBe(true);
      expect(lab.session.redo()).toBe(true);
      expect(bench.project().pcb.footprints).toHaveLength(3);
      expect(lab.component('R1').parameters.resistance).toBe(470);
    } finally {
      bench.dispose();
    }
  });
});
