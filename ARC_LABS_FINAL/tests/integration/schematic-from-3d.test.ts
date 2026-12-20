/**
 * A circuit built in the 3D workspace is available to the schematic editor: same components,
 * same pins, same nets — and the drawing connects exactly those nets.
 */
import { analyzeSchematic, deriveNets, pinKey, runErc, type Net as EdaNet } from '@notreda/pcb-schematic';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEdaBench, type EdaBench } from '../support/eda';
import { Lab } from '../support/lab';
import { buildReferenceCircuit } from '../support/circuits';

const partition = (nets: readonly EdaNet[]): string[] => nets.map((net) => net.pins.map((pin) => `${pin.componentId}.${pin.pinId}`).sort().join(' ')).sort();

describe('schematic of a circuit built in the 3D workspace', () => {
  let lab: Lab;
  let bench: EdaBench;
  beforeAll(async () => {
    lab = await buildReferenceCircuit();
    bench = createEdaBench(lab);
  });
  afterAll(() => bench.dispose());

  it('carries the components with their identity; breadboards stay prototyping infrastructure', () => {
    const project = bench.project();
    expect(project.components.map((component) => `${component.reference}:${component.definitionId}`)).toEqual([
      'BB1:breadboard-half-400',
      'BT1:battery-9v',
      'SW1:button-tactile-6mm',
      'R1:resistor-axial',
      'D1:led-5mm',
    ]);
    for (const component of project.components) expect(component.id).toBe(lab.component(component.reference).id);
    expect(bench.module.symbols.getComponentDefinition('breadboard-half-400')?.role).toBe('prototyping');
    expect(project.components.find((component) => component.reference === 'R1')).toMatchObject({ value: '330 Ω', footprintId: 'r_axial_p10.16' });
    expect(project.components.find((component) => component.reference === 'D1')?.footprintId).toBe('led_5mm');
    expect(bench.service.getState().notes).toEqual([]);
    // Looking at the schematic does not change the project.
    expect(lab.session.getState().dirty).toBe(lab.session.getState().canUndo);
  });

  it('carries the nets with their identity, in terms of the pins the symbols draw', () => {
    const project = bench.project();
    const id = (reference: string): string => lab.component(reference).id;
    expect(partition(project.nets)).toEqual(
      [
        [`${id('BT1')}.pos`, `${id('SW1')}.p1`],
        [`${id('SW1')}.p3`, `${id('R1')}.1`],
        [`${id('R1')}.2`, `${id('D1')}.anode`],
        [`${id('D1')}.cathode`, `${id('BT1')}.neg`],
      ]
        .map((pins) => pins.sort().join(' '))
        .sort(),
    );
    // Net identifiers and names are those of the core.
    for (const net of project.nets) {
      const core = lab.project.nets.find((candidate) => candidate.id === net.id);
      expect(core?.name).toBe(net.name);
    }
    // No pin of the breadboard appears in a net of the editors.
    expect(project.nets.flatMap((net) => net.pins).some((pin) => pin.componentId === id('BB1'))).toBe(false);
  });

  it('draws a symbol for every part and connects exactly the nets of the project', () => {
    const project = bench.project();
    expect(bench.service.getState().reconcile).toEqual({ addedSymbols: 4, removedSymbols: 0, addedWires: 4, removedWires: 0 });
    const sheet = project.schematic.sheets[0];
    expect(sheet?.symbols.map((symbol) => symbol.symbolId).sort()).toEqual(['nl.battery-9v', 'nl.button-tactile-6mm', 'nl.led-5mm', 'nl.resistor-axial']);
    // Every wire end is an explicit reference to a pin of a component of the project.
    for (const wire of sheet?.wires ?? []) {
      for (const end of [wire.start, wire.end]) {
        expect(end.kind).toBe('pin');
        if (end.kind === 'pin') expect(lab.project.components.some((component) => component.id === end.componentId)).toBe(true);
      }
    }
    // What the editor derives from the drawing is the connectivity of the core, net for net.
    const derived = deriveNets(project, bench.module.symbols, bench.module.idGenerator);
    expect(partition(derived.nets)).toEqual(partition(project.nets));
    expect(derived.nets.map((net) => net.id).sort()).toEqual(project.nets.map((net) => net.id).sort());
    expect(derived.changed).toBe(false);
    const connectivity = analyzeSchematic(project, bench.module.symbols);
    expect(connectivity.invalidReferences).toEqual([]);
    for (const net of project.nets) {
      const groups = new Set(net.pins.map((pin) => connectivity.groupOfPin.get(pinKey(pin.componentId, pin.pinId))));
      expect(groups.size).toBe(1);
      expect(groups.has(undefined)).toBe(false);
    }
  });

  it('is deterministic: the same project always yields the same drawing', () => {
    const first = bench.project();
    const again = createEdaBench(lab);
    try {
      expect(JSON.stringify(again.project().schematic)).toBe(JSON.stringify(first.schematic));
    } finally {
      again.dispose();
    }
    // Asking again without a change hands out the very same project.
    expect(bench.project()).toBe(first);
  });

  it('passes the electrical rule check of the editor apart from what the circuit really lacks', () => {
    const project = bench.project();
    const erc = runErc(project, bench.module.symbols, { locale: 'tr', footprints: bench.module.footprints });
    const rules = erc.violations.map((violation) => violation.ruleId).sort();
    // Nothing is unconnected, inconsistent or without a symbol.
    expect(rules.filter((rule) => rule === 'ERC_UNCONNECTED_PIN' || rule === 'ERC_INCONSISTENT_CONNECTIVITY' || rule === 'ERC_MISSING_SYMBOL' || rule === 'ERC_UNSUPPORTED_COMPONENT')).toEqual([]);
    expect(erc.violations.map((violation) => `${violation.ruleId}: ${violation.message}`)).toMatchSnapshot();
  });

  it('follows a change made in the 3D workspace: a removed connection leaves the drawing, a new one enters it', () => {
    const before = bench.project();
    // The drawing as the user saw it is stored with the project.
    lab.session.dispatch({
      type: 'schematic/replace',
      schematic: { ...lab.project.schematic, extensions: { '@notreda/pcb-schematic': { formatVersion: '1.0.0', document: before.schematic } } },
    });
    expect(bench.project().schematic).toBe(before.schematic);
    expect(bench.service.getState().reconcile).toEqual({ addedSymbols: 0, removedSymbols: 0, addedWires: 0, removedWires: 0 });

    // The LED is pulled out of the board in 3D.
    lab.session.dispatch({ type: 'connectivity/disconnect-pin', pin: lab.pin('D1.cathode') });
    const pulled = bench.project();
    expect(bench.service.getState().reconcile).toEqual({ addedSymbols: 0, removedSymbols: 0, addedWires: 0, removedWires: 1 });
    expect(deriveNets(pulled, bench.module.symbols, bench.module.idGenerator).changed).toBe(false);
    expect(partition(pulled.nets)).toHaveLength(3);
    // The symbols stayed where they were; only the wire of the removed connection is gone.
    expect(pulled.schematic.sheets[0]?.symbols).toEqual(before.schematic.sheets[0]?.symbols);
    expect(pulled.schematic.sheets[0]?.wires).toHaveLength(3);

    // It is connected again, this time straight to the battery lead with a jumper wire: the
    // stored drawing shows that connection already, so it is valid again as it is.
    lab.wire('D1.cathode', 'BT1.neg');
    const rewired = bench.project();
    expect(rewired.schematic).toBe(before.schematic);
    expect(deriveNets(rewired, bench.module.symbols, bench.module.idGenerator).changed).toBe(false);
    expect(partition(rewired.nets)).toHaveLength(4);

    // A connection the drawing has never shown: the resistor's far end is tied to the battery plus.
    lab.wire('R1.2', 'BT1.pos');
    const shorted = bench.project();
    expect(bench.service.getState().reconcile?.addedWires).toBeGreaterThan(0);
    expect(partition(shorted.nets)).toHaveLength(3);
    expect(deriveNets(shorted, bench.module.symbols, bench.module.idGenerator).changed).toBe(false);
    lab.session.undo();
    expect(bench.project().schematic).toBe(before.schematic);
  });

  it('removes the symbol of a component that is deleted in the 3D workspace', () => {
    const before = bench.project();
    lab.session.dispatch({ type: 'component/remove', componentId: lab.component('D1').id });
    const after = bench.project();
    expect(after.components.map((component) => component.reference)).toEqual(['BB1', 'BT1', 'SW1', 'R1']);
    expect(after.schematic.sheets[0]?.symbols.some((symbol) => symbol.symbolId === 'nl.led-5mm')).toBe(false);
    expect(analyzeSchematic(after, bench.module.symbols).invalidReferences).toEqual([]);
    expect(deriveNets(after, bench.module.symbols, bench.module.idGenerator).changed).toBe(false);
    lab.session.undo();
    expect(bench.project().schematic).toBe(before.schematic);
  });
});
