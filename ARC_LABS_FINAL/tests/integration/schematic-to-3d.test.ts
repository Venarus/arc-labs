/**
 * Edits made in the schematic editor change the one circuit of the project — and never undo
 * what exists physically in the 3D workspace.
 */
import { addWire, deleteItems, placeComponent, placePowerPort, updateComponent } from '@notreda/pcb-schematic';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unplacedComponents, unresolvedConnections } from '../../apps/desktop/src/integration/eda/unresolved';
import { buildReferenceCircuit } from '../support/circuits';
import { createEdaBench, type EdaBench } from '../support/eda';
import { simulate, type Lab } from '../support/lab';

describe('editing the circuit in the schematic', () => {
  let lab: Lab;
  let bench: EdaBench;
  const sheetId = (): string => bench.project().schematic.sheets[0]?.id ?? '';
  const context = () => bench.module.schematicContext();

  beforeAll(async () => {
    lab = await buildReferenceCircuit();
    bench = createEdaBench(lab);
  });
  afterAll(() => bench.dispose());

  it('offers every part of the component library in the schematic, and nothing else', () => {
    // 72 parts with a bound symbol and 21 with a generated block symbol; breadboards, jumper wires
    // and the pin header are prototyping aids and are not offered.
    const offered = bench.module.symbols.listSymbols();
    expect(offered).toHaveLength(96);
    expect(offered.every((symbol) => lab.library.definitions.has(symbol.componentDefinitionId))).toBe(true);
    expect(offered.some((symbol) => symbol.componentDefinitionId.startsWith('breadboard'))).toBe(false);
    // The built-in catalogue of the editors is not offered beside the library of the application.
    expect(new Set(offered.map((symbol) => symbol.componentDefinitionId)).size).toBe(96);
  });

  it('adds a component placed in the schematic to the project and marks it as not yet placed in 3D', () => {
    const result = placeComponent(bench.project(), context(), { sheetId: sheetId(), definitionId: 'resistor-axial', x: 150, y: 150 });
    bench.module.dispatch(result.command);

    const added = lab.component('R2');
    expect(added.id).toBe(result.componentIds[0]);
    expect(added.definitionId).toBe('resistor-axial');
    // Default values of the library, a position beside the existing circuit, and the marker.
    expect(added.parameters.resistance).toBe(1000);
    expect(added.transform.position.x).toBeGreaterThan(Math.max(...lab.project.components.filter((component) => component.reference !== 'R2').map((component) => component.transform.position.x)));
    expect(unplacedComponents(lab.project).map((component) => component.reference)).toEqual(['R2']);
    // The definition travels with the project, like for a component placed in 3D.
    expect(lab.project.definitions?.some((definition) => definition.id === 'resistor-axial')).toBe(true);
    // The editors hold exactly what the core holds; the symbol placed by the user is stored.
    expect(bench.project().components.map((component) => component.reference)).toContain('R2');
    expect(lab.project.schematic.sheets[0]?.symbols.some((symbol) => symbol.componentId === added.id)).toBe(true);
    expect(bench.notices).toEqual([]);
    // One edit, one undo step.
    expect(lab.session.getState().undoLabel).toBe('Bileşen ekle');
  });

  it('turns a wire drawn in the schematic into a logical connection the 3D workspace lists as unresolved', async () => {
    lab.setParameter('SW1', 'pressed', true);
    const netsBefore = lab.project.nets.length;
    // R2 in parallel with R1: two wires.
    bench.module.dispatch(addWire(bench.project(), context(), { sheetId: sheetId(), points: [bench.pinAt('R2.1'), bench.pinAt('R1.1')] }).command);
    bench.module.dispatch(addWire(bench.project(), context(), { sheetId: sheetId(), points: [bench.pinAt('R2.2'), bench.pinAt('R1.2')] }).command);
    expect(bench.notices).toEqual([]);

    expect(lab.sameNet('R2.1', 'R1.1')).toBe(true);
    expect(lab.sameNet('R2.2', 'R1.2')).toBe(true);
    expect(lab.project.nets).toHaveLength(netsBefore);
    const logical = lab.project.wires.filter((wire) => wire.kind === 'logical');
    expect(logical).toHaveLength(2);
    // The connections are recorded between the pins the wires were drawn to — not between other
    // members of their nets (R1.1 shares its net with the button, R1.2 with the LED).
    const nameOf = (pin: { componentId: string; pinId: string }): string => `${lab.component(pin.componentId).reference}.${pin.pinId}`;
    expect(logical.map((wire) => [nameOf(wire.from), nameOf(wire.to)].sort().join(' - ')).sort()).toEqual(['R1.1 - R2.1', 'R1.2 - R2.2']);
    const unresolved = unresolvedConnections(lab.project, lab.library.resolver);
    expect(unresolved.map((wire) => wire.id).sort()).toEqual(logical.map((wire) => wire.id).sort());

    // The simulation sees the connection: 330 Ω parallel 1 kΩ draws more current than 330 Ω alone.
    const parallel = await simulate(lab);
    expect(Math.abs(parallel.current('R2.1'))).toBeGreaterThan(0.004);
    expect(parallel.current('D1.anode')).toBeGreaterThan(Math.abs(parallel.current('R1.1')));

    // A jumper wire between the same pins in 3D resolves the connection without changing the circuit.
    lab.wire('R2.1', 'R1.1');
    expect(unresolvedConnections(lab.project, lab.library.resolver)).toHaveLength(1);
    lab.session.undo();
  });

  it('removes a logical connection when its wire is deleted in the schematic', () => {
    const project = bench.project();
    const r2 = bench.componentId('R2');
    const wire = project.schematic.sheets[0]?.wires.find((candidate) => [candidate.start, candidate.end].some((end) => end.kind === 'pin' && end.componentId === r2 && end.pinId === '2'));
    expect(wire).toBeDefined();
    bench.module.dispatch(deleteItems(project, context(), { sheetId: sheetId(), items: [{ kind: 'wire', id: wire?.id ?? '' }] }).command);
    expect(bench.notices).toEqual([]);
    expect(lab.netOf('R2.2')).toBeUndefined();
    expect(lab.project.wires.filter((candidate) => candidate.kind === 'logical')).toHaveLength(1);
    // Undo brings connection and drawing back together.
    lab.session.undo();
    expect(lab.sameNet('R2.2', 'R1.2')).toBe(true);
    expect(bench.project().schematic.sheets[0]?.wires.some((candidate) => candidate.id === wire?.id)).toBe(true);
  });

  it('refuses to undo a physical connection from the schematic', () => {
    const before = lab.project;
    const project = bench.project();
    const led = bench.componentId('D1');
    const resistor = bench.componentId('R1');
    // R1.2 and D1.anode share a breadboard strip.
    const wire = project.schematic.sheets[0]?.wires.find(
      (candidate) =>
        [candidate.start, candidate.end].some((end) => end.kind === 'pin' && end.componentId === led && end.pinId === 'anode') &&
        [candidate.start, candidate.end].some((end) => end.kind === 'pin' && end.componentId === resistor && end.pinId === '2'),
    );
    expect(wire).toBeDefined();
    bench.module.dispatch(deleteItems(project, context(), { sheetId: sheetId(), items: [{ kind: 'wire', id: wire?.id ?? '' }] }).command);

    expect(lab.project).toBe(before);
    expect(bench.notices).toHaveLength(1);
    expect(bench.notices[0]?.message).toMatch(/fiziksel olarak kurulu/);
    // The editors still show the wire: what they show is what is true.
    expect(bench.module.getProject().schematic.sheets[0]?.wires.some((candidate) => candidate.id === wire?.id)).toBe(true);
    expect(lab.sameNet('R1.2', 'D1.anode')).toBe(true);
    bench.notices.length = 0;
  });

  it('takes a ground symbol as the reference node of the project', async () => {
    const pin = bench.pinAt('BT1.neg');
    bench.module.dispatch(placePowerPort(bench.project(), context(), { sheetId: sheetId(), x: pin.x, y: pin.y + 10, netName: 'GND', style: 'ground' }).command);
    bench.module.dispatch(addWire(bench.project(), context(), { sheetId: sheetId(), points: [pin, { x: pin.x, y: pin.y + 10 }] }).command);
    expect(bench.notices).toEqual([]);
    const ground = lab.netOf('BT1.neg');
    expect(ground).toMatchObject({ name: 'GND', class: 'ground' });

    const run = await simulate(lab);
    expect(run.codes()).not.toContain('CONN_NO_GROUND');
    expect(run.voltage('BT1.neg')).toBe(0);
    expect(run.voltage('BT1.pos')).toBeGreaterThan(8.9);
  });

  it('writes a value edited in the schematic into the parameter of the component', () => {
    const r1 = bench.componentId('R1');
    bench.module.dispatch(updateComponent(bench.project(), context(), { componentId: r1, changes: { value: '4k7' } }));
    expect(lab.component('R1').parameters.resistance).toBeCloseTo(4700, 9);
    expect(bench.project().components.find((component) => component.id === r1)?.value).toBe('4,7 kΩ');

    bench.module.dispatch(updateComponent(bench.project(), context(), { componentId: r1, changes: { value: 'çok' } }));
    expect(lab.component('R1').parameters.resistance).toBeCloseTo(4700, 9);
    expect(bench.notices.pop()?.message).toMatch(/değer olarak okunamadı/);

    bench.module.dispatch(updateComponent(bench.project(), context(), { componentId: r1, changes: { reference: 'R10', pcbPolicy: 'exclude' } }));
    expect(lab.component('R10').extensions?.['@notreda/pcb-schematic']).toEqual({ pcbPolicy: 'exclude' });
    lab.session.undo();
    expect(lab.component('R1').extensions).toBeUndefined();
  });

  it('removes a component from the project when its symbol is deleted, including its connections', () => {
    const project = bench.project();
    const r2 = bench.componentId('R2');
    const symbol = project.schematic.sheets[0]?.symbols.find((candidate) => candidate.componentId === r2);
    bench.module.dispatch(deleteItems(project, context(), { sheetId: sheetId(), items: [{ kind: 'symbol', id: symbol?.id ?? '' }] }).command);
    expect(bench.notices).toEqual([]);
    expect(lab.project.components.some((component) => component.id === r2)).toBe(false);
    expect(lab.project.wires.some((wire) => wire.from.componentId === r2 || wire.to.componentId === r2)).toBe(false);
    expect(unresolvedConnections(lab.project, lab.library.resolver)).toEqual([]);
    expect(bench.project().components.map((component) => component.reference)).toEqual(['BB1', 'BT1', 'SW1', 'R1', 'D1']);
  });

  it('keeps everything through save and reopen', async () => {
    const { serializeProject, loadProjectFromText } = await import('@notreda/core/src/core/project/serialization');
    const text = serializeProject(lab.project, { appVersion: '0.0.0-test' });
    const reopened = loadProjectFromText(text, { resolver: lab.library.resolver });
    expect(reopened.report.errorCount).toBe(0);
    const before = bench.project();
    lab.session.load(reopened.project);
    const after = bench.project();
    expect(JSON.stringify(after.schematic)).toBe(JSON.stringify(before.schematic));
    expect(JSON.stringify(after.nets)).toBe(JSON.stringify(before.nets));
    expect(after.components.map((component) => `${component.reference}=${component.value}`)).toEqual(before.components.map((component) => `${component.reference}=${component.value}`));
    expect(bench.service.getState().reconcile).toEqual({ addedSymbols: 0, removedSymbols: 0, addedWires: 0, removedWires: 0 });
  });
});
