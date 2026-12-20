import { describe, expect, it } from 'vitest';
import { analyzeSchematic } from '../src/connectivity/schematicConnectivity';
import { deriveNets } from '../src/connectivity/netDerivation';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { createProjectStore } from '../src/integration/store';
import { indexSheet, wirePolyline } from '../src/schematic/model';
import {
  addSheet,
  copyItems,
  deleteItems,
  duplicateItems,
  moveItems,
  pasteClipboard,
  placeComponent,
  placeLabel,
  reshapeWire,
  transformItems,
  updateComponent,
  updateLabel,
} from '../src/schematic/operations';
import { applyCommand } from '../src/shared/applyCommand';
import { pinKey } from '../src/shared/ids';
import type { SelectionItem } from '../src/shared/types';
import { placedPins } from '../src/symbols/registry';
import { connected, ledCircuit, netPins } from './helpers';

function symbolItem(b: ProjectBuilder, reference: string, unit = 0): SelectionItem {
  const component = b.component(reference);
  const sheet = b.project.schematic.sheets[0]!;
  const symbol = sheet.symbols.find((entry) => entry.componentId === component.id && entry.unit === unit)!;
  return { kind: 'symbol', id: symbol.id };
}

describe('symbol placement', () => {
  it('creates a component instance with stable ids, reference and default footprint', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 50, 50);
    const component = b.component('R1');
    expect(component.definitionId).toBe('resistor');
    expect(component.value).toBe('10k');
    expect(component.footprintId).toBe('r_axial_p10.16');
    const sheet = b.project.schematic.sheets[0]!;
    expect(sheet.symbols).toHaveLength(1);
    expect(sheet.symbols[0]).toMatchObject({ componentId: component.id, symbolId: 'resistor', unit: 0, x: 50, y: 50, rotation: 0, mirror: false });
  });

  it('numbers references automatically per prefix', () => {
    let project = new ProjectBuilder('p', { idNamespace: 'x' }).project;
    const builder = new ProjectBuilder('p', { idNamespace: 'x' });
    for (const definitionId of ['resistor', 'resistor', 'capacitor', 'resistor']) {
      const result = placeComponent(builder.project, builder.schematicContext, { sheetId: builder.sheetId, definitionId, x: 20, y: 20 + builder.project.components.length * 20 });
      builder.apply(result.command);
    }
    project = builder.project;
    expect(project.components.map((component) => component.reference)).toEqual(['R1', 'R2', 'C1', 'R3']);
  });

  it('places every unit of a multi-unit symbol and shares one component', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('lm358', 'U1', 50, 50);
    const sheet = b.project.schematic.sheets[0]!;
    expect(b.project.components).toHaveLength(1);
    expect(sheet.symbols.map((symbol) => symbol.unit)).toEqual([0, 1, 2]);
    expect(new Set(sheet.symbols.map((symbol) => symbol.componentId)).size).toBe(1);
  });

  it('rejects an unknown component definition', () => {
    const b = new ProjectBuilder('p');
    expect(() => b.place('no_such_part', 'X1', 10, 10)).toThrowError(/No schematic symbol/);
  });
});

describe('symbol rotation and mirroring', () => {
  it('moves the pins with the symbol: rotation is counter-clockwise on screen, mirror flips X first', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 50, 50);
    const library = b.symbols;
    const positions = (rotation: 0 | 90 | 180 | 270, mirror: boolean): Record<string, string> => {
      const pins = placedPins({ id: 's', componentId: 'c', symbolId: 'resistor', unit: 0, x: 50, y: 50, rotation, mirror }, library.getSymbol('resistor')!);
      return Object.fromEntries(pins.map((pin) => [pin.pinId, `${pin.x},${pin.y},${pin.side}`]));
    };
    expect(positions(0, false)).toEqual({ '1': '42.5,50,left', '2': '57.5,50,right' });
    expect(positions(90, false)).toEqual({ '1': '50,57.5,down', '2': '50,42.5,up' });
    expect(positions(180, false)).toEqual({ '1': '57.5,50,right', '2': '42.5,50,left' });
    expect(positions(270, false)).toEqual({ '1': '50,42.5,up', '2': '50,57.5,down' });
    expect(positions(0, true)).toEqual({ '1': '57.5,50,right', '2': '42.5,50,left' });
  });

  it('keeps wires attached and the nets unchanged when a symbol is rotated, mirrored or moved', () => {
    const b = ledCircuit();
    const before = netPins(b.project);
    const item = symbolItem(b, 'R1');
    for (const kind of ['rotate_ccw', 'mirror_x', 'rotate_cw', 'mirror_y'] as const) {
      b.apply(transformItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [item], kind }).command);
      expect(netPins(b.project)).toEqual(before);
    }
    b.apply(moveItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [item], dx: 12.5, dy: -20 }).command);
    expect(netPins(b.project)).toEqual(before);
    // The wire end follows the pin: its polyline still starts / ends on the pin position.
    const sheet = b.project.schematic.sheets[0]!;
    const index = indexSheet(sheet, b.symbols);
    const pin = index.pins.get(pinKey(b.component('R1').id, '1'))!;
    const touching = sheet.wires.filter((wire) => [wire.start, wire.end].some((end) => end.kind === 'pin' && end.componentId === b.component('R1').id && end.pinId === '1'));
    expect(touching.length).toBeGreaterThan(0);
    for (const wire of touching) {
      const line = wirePolyline(index, wire)!;
      const ends = [line[0]!, line[line.length - 1]!];
      expect(ends.some((point) => point.x === pin.x && point.y === pin.y)).toBe(true);
    }
  });
});

describe('wires, junctions and crossings', () => {
  it('connects two pins with explicit pin references, not with coordinates', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 50, 50);
    b.place('resistor', 'R2', 90, 50);
    b.wire('R1.2', 'R2.1');
    const wire = b.project.schematic.sheets[0]!.wires[0]!;
    expect(wire.start).toEqual({ kind: 'pin', componentId: b.component('R1').id, pinId: '2' });
    expect(wire.end).toEqual({ kind: 'pin', componentId: b.component('R2').id, pinId: '1' });
    expect(netPins(b.project)).toEqual([['R1.2', 'R2.1']]);
  });

  it('does not connect wires that merely cross', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 100, 50);
    b.place('resistor', 'R3', 70, 20, { rotation: 270 });
    b.place('resistor', 'R4', 70, 80, { rotation: 270 });
    b.wire('R1.2', 'R2.1'); // horizontal through (70, 50)
    b.wire('R3.2', 'R4.1'); // vertical through (70, 50)
    expect(b.project.schematic.sheets[0]!.junctions).toHaveLength(0);
    expect(connected(b.project, 'R1.2', 'R2.1')).toBe(true);
    expect(connected(b.project, 'R3.2', 'R4.1')).toBe(true);
    expect(connected(b.project, 'R1.2', 'R3.2')).toBe(false);
    expect(b.project.nets).toHaveLength(2);
  });

  it('connects crossing wires only after an explicit junction is placed', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 100, 50);
    b.place('resistor', 'R3', 70, 20, { rotation: 270 });
    b.place('resistor', 'R4', 70, 80, { rotation: 270 });
    b.wire('R1.2', 'R2.1');
    b.wire('R3.2', 'R4.1');
    b.junction(70, 50);
    const sheet = b.project.schematic.sheets[0]!;
    expect(sheet.junctions).toHaveLength(1);
    expect(sheet.wires.every((wire) => [wire.start, wire.end].some((end) => end.kind === 'junction'))).toBe(true);
    expect(netPins(b.project)).toEqual([['R1.2', 'R2.1', 'R3.2', 'R4.1']]);
  });

  it('creates a junction when a wire ends on the body of another wire (T connection)', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 100, 50);
    b.place('resistor', 'R3', 70, 80, { rotation: 270 });
    b.wire('R1.2', 'R2.1');
    b.wire('R3.1', { x: 70, y: 50 });
    expect(b.project.schematic.sheets[0]!.junctions).toHaveLength(1);
    expect(netPins(b.project)).toEqual([['R1.2', 'R2.1', 'R3.1']]);
  });

  it('passing over a pin without ending there does not connect it', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 120, 50);
    b.place('resistor', 'R3', 80, 57.5, { rotation: 270 }); // its pin 1 sits at (80, 50), on the wire path
    b.wire('R1.2', 'R2.1');
    expect(connected(b.project, 'R1.2', 'R2.1')).toBe(true);
    expect(connected(b.project, 'R1.2', 'R3.1')).toBe(false);
  });

  it('keeps a wire with a free end when its component is deleted, and removes the pin from the net', () => {
    const b = ledCircuit();
    b.apply(deleteItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [symbolItem(b, 'R1')] }).command);
    expect(b.project.components.map((component) => component.reference).sort()).toEqual(['D1', 'J1']);
    const allPins = b.project.nets.flatMap((net) => net.pins.map((pin) => pin.componentId));
    expect(allPins).not.toContain('t_cmp2');
    const ends = b.project.schematic.sheets[0]!.wires.flatMap((wire) => [wire.start.kind, wire.end.kind]);
    expect(ends).toContain('free');
    // The analysis agrees with the stored nets (no reference to the removed part).
    expect(analyzeSchematic(b.project, b.symbols).invalidReferences).toHaveLength(0);
  });

  it('deleting a wire splits the net', () => {
    const b = ledCircuit();
    expect(connected(b.project, 'R1.2', 'D1.A')).toBe(true);
    const sheet = b.project.schematic.sheets[0]!;
    const wire = sheet.wires.find((entry) => entry.start.kind === 'pin' && entry.end.kind === 'pin' && entry.start.pinId === '2')!;
    b.apply(deleteItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [{ kind: 'wire', id: wire.id }] }).command);
    expect(connected(b.project, 'R1.2', 'D1.A')).toBe(false);
  });

  it('reshapes a wire without changing connectivity', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 100, 80);
    b.wire('R1.2', 'R2.1');
    const wire = b.project.schematic.sheets[0]!.wires[0]!;
    b.apply(reshapeWire(b.project, b.schematicContext, { sheetId: b.sheetId, wireId: wire.id, points: [{ x: 47.5, y: 65 }, { x: 92.5, y: 65 }] }).command);
    const reshaped = b.project.schematic.sheets[0]!.wires[0]!;
    expect(reshaped.points.length).toBeGreaterThan(0);
    expect(netPins(b.project)).toEqual([['R1.2', 'R2.1']]);
  });
});

describe('labels, power symbols and sheets', () => {
  it('names a net from a label and joins equally named local labels on one sheet', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 40, 90);
    b.label('SIG', 'R1.2', 10, 0);
    b.label('SIG', 'R2.2', 10, 0);
    expect(netPins(b.project)).toEqual([['R1.2', 'R2.2']]);
    expect(b.project.nets[0]!.name).toBe('SIG');
    expect(b.project.nets[0]!.nameSource).toBe('label');
  });

  it('joins power symbols with the same name and classifies ground and supply nets', () => {
    const b = ledCircuit();
    const ground = b.net('GND');
    const supply = b.net('+5V');
    expect(ground.kind).toBe('ground');
    expect(supply.kind).toBe('power');
    expect(netPins(b.project)).toContainEqual(['D1.K', 'J1.2']);
  });

  it('keeps net ids stable when a label renames the net', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 90, 50);
    b.wire('R1.2', 'R2.1');
    const idBefore = b.project.nets[0]!.id;
    b.label('CLK', { x: 65, y: 50 }, 0, -5);
    expect(b.project.nets).toHaveLength(1);
    expect(b.project.nets[0]!.id).toBe(idBefore);
    expect(b.project.nets[0]!.name).toBe('CLK');
    const label = b.project.schematic.sheets[0]!.labels[0]!;
    b.apply(updateLabel(b.project, b.schematicContext, { sheetId: b.sheetId, labelId: label.id, changes: { name: 'DATA' } }));
    expect(b.project.nets[0]!.id).toBe(idBefore);
    expect(b.project.nets[0]!.name).toBe('DATA');
  });

  it('local labels do not connect across sheets, global labels and power symbols do', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.label('LOCAL', 'R1.1', -10, 0);
    b.label('BUS', 'R1.2', 10, 0, 'global');
    const second = addSheet(b.project, b.schematicContext, 'Sayfa 2');
    b.apply(second.command);
    const first = b.sheetId;
    b.sheetId = second.sheetId;
    b.place('resistor', 'R2', 40, 50);
    b.label('LOCAL', 'R2.1', -10, 0);
    b.label('BUS', 'R2.2', 10, 0, 'global');
    b.sheetId = first;
    expect(b.project.schematic.sheets).toHaveLength(2);
    expect(connected(b.project, 'R1.2', 'R2.2')).toBe(true);
    expect(connected(b.project, 'R1.1', 'R2.1')).toBe(false);
  });

  it('marks a pin as intentionally not connected', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.noConnect('R1.2');
    expect(b.project.schematic.sheets[0]!.noConnects).toEqual([{ id: expect.any(String), componentId: b.component('R1').id, pinId: '2' }]);
    b.noConnect('R1.2');
    expect(b.project.schematic.sheets[0]!.noConnects).toHaveLength(0);
  });
});

describe('copy, paste, duplicate, property edits and undo', () => {
  it('pastes components with new identifiers and new references and keeps their wiring', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 80, 50);
    b.wire('R1.2', 'R2.1');
    const sheet = b.project.schematic.sheets[0]!;
    const items: SelectionItem[] = [...sheet.symbols.map((symbol): SelectionItem => ({ kind: 'symbol', id: symbol.id })), ...sheet.wires.map((wire): SelectionItem => ({ kind: 'wire', id: wire.id }))];
    const clipboard = copyItems(b.project, b.schematicContext, { sheetId: b.sheetId, items })!;
    const pasted = pasteClipboard(b.project, b.schematicContext, { sheetId: b.sheetId, clipboard, at: { x: 40, y: 100 } });
    b.apply(pasted.command);
    expect(b.project.components.map((component) => component.reference)).toEqual(['R1', 'R2', 'R3', 'R4']);
    expect(new Set(b.project.components.map((component) => component.id)).size).toBe(4);
    expect(netPins(b.project)).toEqual([['R1.2', 'R2.1'], ['R3.2', 'R4.1']]);
  });

  it('duplicates a selection next to the original', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    b.place('capacitor', 'C1', 40, 50);
    const result = duplicateItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [symbolItem(b, 'C1')] });
    b.apply(result.command);
    expect(b.project.components.map((component) => component.reference)).toEqual(['C1', 'C2']);
    expect(result.created).toHaveLength(1);
  });

  it('edits reference, value and footprint of a component', () => {
    const b = ledCircuit();
    b.apply(updateComponent(b.project, b.schematicContext, { componentId: b.component('R1').id, changes: { reference: 'R10', value: '1k', footprintId: 'chip_0805' } }));
    expect(b.component('R10')).toMatchObject({ value: '1k', footprintId: 'chip_0805' });
  });

  it('undoes and redoes every command exactly (inverse commands); the revision counter only grows', () => {
    const b = new ProjectBuilder('p', { idNamespace: 'x' });
    const store = createProjectStore(b.project);
    // Everything except the monotonic revision counter must be restored exactly.
    const content = (): string => JSON.stringify({ ...store.getProject(), revision: 0 });
    const snapshots = [content()];
    const revisions = [store.getProject().revision ?? 0];
    const run = (build: (project: typeof b.project) => ReturnType<typeof placeComponent>['command']): void => {
      store.dispatch(build(store.getProject()));
      snapshots.push(content());
      revisions.push(store.getProject().revision ?? 0);
    };
    run((project) => placeComponent(project, b.schematicContext, { sheetId: b.sheetId, definitionId: 'resistor', x: 40, y: 50 }).command);
    run((project) => placeComponent(project, b.schematicContext, { sheetId: b.sheetId, definitionId: 'led', x: 80, y: 50 }).command);
    run((project) => placeLabel(project, b.schematicContext, { sheetId: b.sheetId, x: 100, y: 50, name: 'OUT' }).command);
    for (let index = snapshots.length - 2; index >= 0; index -= 1) {
      expect(store.undo()).toBe(true);
      expect(content()).toBe(snapshots[index]);
      revisions.push(store.getProject().revision ?? 0);
    }
    expect(store.canUndo()).toBe(false);
    for (let index = 1; index < snapshots.length; index += 1) {
      expect(store.redo()).toBe(true);
      expect(content()).toBe(snapshots[index]);
      revisions.push(store.getProject().revision ?? 0);
    }
    expect(store.canRedo()).toBe(false);
    for (let index = 1; index < revisions.length; index += 1) {
      expect(revisions[index]).toBeGreaterThan(revisions[index - 1] as number);
    }
  });

  it('applyCommand never mutates its input project', () => {
    const b = ledCircuit();
    const frozen = JSON.stringify(b.project);
    const command = deleteItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [symbolItem(b, 'D1')] }).command;
    const result = applyCommand(b.project, command);
    expect(JSON.stringify(b.project)).toBe(frozen);
    expect(result.project).not.toBe(b.project);
  });

  it('stored nets always equal the nets derived from the schematic', () => {
    const b = ledCircuit();
    const derived = deriveNets(b.project, b.symbols, b.idGenerator);
    expect(derived.changed).toBe(false);
  });
});
