/**
 * The drawing aids of the schematic editor that carry electrical meaning - net labels, a second
 * sheet - and those that carry none - text notes - on the one circuit of the project.
 */
import { addSheet, addWire, deleteItems, placeComponent, placeLabel, placeText } from '@notreda/pcb-schematic';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unresolvedConnections } from '../../apps/desktop/src/integration/eda/unresolved';
import { buildReferenceCircuit } from '../support/circuits';
import { createEdaBench, type EdaBench } from '../support/eda';
import { simulate, type Lab } from '../support/lab';

describe('net labels, notes and sheets of the schematic', () => {
  let lab: Lab;
  let bench: EdaBench;
  const sheetId = (): string => bench.project().schematic.sheets[0]?.id ?? '';
  const context = () => bench.module.schematicContext();
  const nameOf = (pin: { componentId: string; pinId: string }): string => `${lab.component(pin.componentId).reference}.${pin.pinId}`;

  beforeAll(async () => {
    lab = await buildReferenceCircuit();
    lab.setParameter('SW1', 'pressed', true);
    bench = createEdaBench(lab);
  });
  afterAll(() => bench.dispose());

  it('names the net of the project after a label put on one of its pins', () => {
    const anode = lab.netOf('D1.anode');
    const members = anode?.pins.map(nameOf).sort();
    const pin = bench.pinAt('D1.anode');
    bench.module.dispatch(placeLabel(bench.project(), context(), { sheetId: sheetId(), x: pin.x, y: pin.y, name: 'LED_ANOT' }).command);
    expect(bench.notices).toEqual([]);
    // The same net, under its new name: nothing was connected or disconnected.
    expect(lab.netOf('D1.anode')).toMatchObject({ id: anode?.id, name: 'LED_ANOT' });
    expect(lab.netOf('D1.anode')?.pins.map(nameOf).sort()).toEqual(members);
    expect(lab.project.wires.filter((wire) => wire.kind === 'logical')).toEqual([]);
    expect(lab.session.getState().undoLabel).toBe('Ağ etiketi ekle');
  });

  it('refuses a label that would give a net the name of another net', () => {
    // The net of the battery plus keeps its automatic name; that name on a label of another net would be untrue.
    const other = lab.netOf('BT1.pos');
    const cathode = lab.netOf('D1.cathode');
    expect(other?.name).toMatch(/^NET\d+$/);
    const before = JSON.stringify({ nets: lab.project.nets, schematic: lab.project.schematic });
    const labels = bench.project().schematic.sheets[0]?.labels.length ?? 0;
    const pin = bench.pinAt('D1.cathode');
    bench.module.dispatch(placeLabel(bench.project(), context(), { sheetId: sheetId(), x: pin.x, y: pin.y, name: other?.name ?? '' }).command);
    // Nothing changed, neither the circuit nor the drawing, and the user is told why.
    expect(JSON.stringify({ nets: lab.project.nets, schematic: lab.project.schematic })).toBe(before);
    expect(bench.project().schematic.sheets[0]?.labels).toHaveLength(labels);
    expect(lab.netOf('D1.cathode')?.name).toBe(cathode?.name);
    expect(bench.notices).toHaveLength(1);
    expect(bench.notices[0]?.message).toContain(`“${other?.name}” adı başka bir ağa ait`);
    bench.notices.length = 0;
  });

  it('connects a pin to a net by a label of the same name, as a logical connection', async () => {
    // A second resistor placed in the schematic, with a wire stub on each lead.
    const placed = placeComponent(bench.project(), context(), { sheetId: sheetId(), definitionId: 'resistor-axial', x: 160, y: 160 });
    bench.module.dispatch(placed.command);
    const stubFrom = (pinName: string, dy: number) => {
      const pin = bench.pinAt(pinName);
      const end = { x: pin.x, y: pin.y + dy };
      bench.module.dispatch(addWire(bench.project(), context(), { sheetId: sheetId(), points: [pin, end] }).command);
      return end;
    };
    const netsBefore = lab.project.nets.length;
    const upper = stubFrom('R2.1', -10);
    bench.module.dispatch(placeLabel(bench.project(), context(), { sheetId: sheetId(), x: upper.x, y: upper.y, name: 'LED_ANOT' }).command);
    expect(bench.notices).toEqual([]);

    // R2.1 has joined the net of the LED anode: one logical connection, waiting for its wire on the bench.
    expect(lab.sameNet('R2.1', 'D1.anode')).toBe(true);
    expect(lab.project.nets).toHaveLength(netsBefore);
    const logical = lab.project.wires.filter((wire) => wire.kind === 'logical');
    expect(logical).toHaveLength(1);
    expect([nameOf(logical[0]!.from), nameOf(logical[0]!.to)]).toContain('R2.1');
    expect(unresolvedConnections(lab.project, lab.library.resolver).map((wire) => wire.id)).toEqual([logical[0]!.id]);

    // The other lead to the negative terminal of the battery, by a label on both sides.
    const cathode = bench.pinAt('BT1.neg');
    bench.module.dispatch(placeLabel(bench.project(), context(), { sheetId: sheetId(), x: cathode.x, y: cathode.y, name: 'EKSI' }).command);
    const lower = stubFrom('R2.2', 10);
    bench.module.dispatch(placeLabel(bench.project(), context(), { sheetId: sheetId(), x: lower.x, y: lower.y, name: 'EKSI' }).command);
    expect(bench.notices).toEqual([]);
    expect(lab.netOf('BT1.neg')?.name).toBe('EKSI');
    expect(lab.sameNet('R2.2', 'BT1.neg')).toBe(true);

    // The circuit the simulation solves contains the labelled connections: R2 (1 kΩ) lies across the LED.
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');
    const across = run.voltageBetween('D1.anode', 'D1.cathode');
    expect(Math.abs(run.current('R2.1'))).toBeCloseTo(across / 1000, 9);
    expect(Math.abs(run.current('R2.1'))).toBeGreaterThan(0.0015);
  });

  it('takes the connection back when the label is deleted', () => {
    const project = bench.project();
    const sheet = project.schematic.sheets[0];
    const r2 = bench.componentId('R2');
    // The label that sits on the stub of R2.1 (the other label of this name sits on the LED).
    const anode = bench.pinAt('D1.anode');
    const label = sheet?.labels.find((candidate) => candidate.name === 'LED_ANOT' && !(candidate.x === anode.x && candidate.y === anode.y));
    expect(label).toBeDefined();
    bench.module.dispatch(deleteItems(project, context(), { sheetId: sheetId(), items: [{ kind: 'label', id: label?.id ?? '' }] }).command);
    expect(bench.notices).toEqual([]);
    expect(lab.sameNet('R2.1', 'D1.anode')).toBe(false);
    expect(lab.netOf('D1.anode')?.name).toBe('LED_ANOT');
    expect(lab.project.wires.filter((wire) => wire.kind === 'logical' && (wire.from.componentId === r2 || wire.to.componentId === r2)).map((wire) => [nameOf(wire.from), nameOf(wire.to)].sort().join(' - '))).toEqual(['BT1.neg - R2.2']);
    lab.session.undo();
    expect(lab.sameNet('R2.1', 'D1.anode')).toBe(true);
  });

  it('keeps a text note in the drawing without touching the circuit', () => {
    const circuit = JSON.stringify({ nets: lab.project.nets, wires: lab.project.wires, components: lab.project.components });
    bench.module.dispatch(placeText(bench.project(), context(), { sheetId: sheetId(), x: 40, y: 40, text: 'LED sürücü katı' }).command);
    expect(bench.notices).toEqual([]);
    expect(JSON.stringify({ nets: lab.project.nets, wires: lab.project.wires, components: lab.project.components })).toBe(circuit);
    expect(bench.project().schematic.sheets[0]?.texts.map((text) => text.text)).toEqual(['LED sürücü katı']);
  });

  it('adds a second sheet; a part placed there is a component of the same project and a global label reaches it', async () => {
    const added = addSheet(bench.project(), context(), 'Sayfa 2');
    bench.module.dispatch(added.command);
    expect(bench.project().schematic.sheets.map((sheet) => sheet.name)).toHaveLength(2);
    const placed = placeComponent(bench.project(), context(), { sheetId: added.sheetId, definitionId: 'capacitor-ceramic-disc', x: 100, y: 100 });
    bench.module.dispatch(placed.command);
    expect(lab.component('C1').definitionId).toBe('capacitor-ceramic-disc');

    // A global label on the second sheet joins the net of that name on the first sheet.
    const first = bench.project().schematic.sheets[0];
    const local = first?.labels.find((label) => label.name === 'EKSI');
    expect(local).toBeDefined();
    const { updateLabel } = await import('@notreda/pcb-schematic');
    for (const label of first?.labels.filter((candidate) => candidate.name === 'EKSI') ?? []) {
      bench.module.dispatch(updateLabel(bench.project(), context(), { sheetId: sheetId(), labelId: label.id, changes: { scope: 'global' } }));
    }
    const pin = bench.pinAt('C1.1');
    bench.module.dispatch(placeLabel(bench.project(), context(), { sheetId: added.sheetId, x: pin.x, y: pin.y, name: 'EKSI', scope: 'global' }).command);
    expect(bench.notices).toEqual([]);
    expect(lab.sameNet('C1.1', 'BT1.neg')).toBe(true);

    // Both sheets, the labels and the note survive saving and reopening, with the same circuit.
    const { serializeProject, loadProjectFromText } = await import('@notreda/core/src/core/project/serialization');
    const reopened = loadProjectFromText(serializeProject(lab.project, { appVersion: '0.0.0-test' }), { resolver: lab.library.resolver });
    expect(reopened.report.errorCount).toBe(0);
    const before = bench.project();
    lab.session.load(reopened.project);
    const after = bench.project();
    expect(JSON.stringify(after.schematic)).toBe(JSON.stringify(before.schematic));
    expect(JSON.stringify(after.nets)).toBe(JSON.stringify(before.nets));
    expect(after.schematic.sheets).toHaveLength(2);
    expect(bench.service.getState().reconcile).toEqual({ addedSymbols: 0, removedSymbols: 0, addedWires: 0, removedWires: 0 });
  });
});
