import { describe, expect, it } from 'vitest';
import { ERC_RULES, runErc, type ErcRuleId } from '../src/erc/erc';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { translate } from '../src/locales';
import { createSimulationRequest, generateNetlist, toSpiceText } from '../src/netlist/netlist';
import { deleteItems, updateComponent } from '../src/schematic/operations';
import { batch } from '../src/shared/commands';
import type { Project } from '../src/shared/types';
import { EXAMPLES } from '../scripts/examples/definitions';
import { ledCircuit } from './helpers';

function rules(b: ProjectBuilder, project: Project = b.project): ErcRuleId[] {
  return runErc(project, b.symbols, { footprints: b.footprints }).violations.map((violation) => violation.ruleId);
}

describe('netlist generation', () => {
  it('lists components, nets and pin-to-net assignments with stable identifiers', () => {
    const b = ledCircuit();
    const netlist = generateNetlist(b.project, b.symbols, 'full');
    expect(netlist.format).toBe('notreda-netlist');
    expect(netlist.schemaVersion).toBe('1.0.0');
    expect(netlist.projectId).toBe(b.project.id);
    expect(netlist.components.map((component) => component.reference)).toEqual(['D1', 'J1', 'R1']);
    expect(netlist.nets).toHaveLength(3);
    const ground = netlist.nets.find((net) => net.name === 'GND')!;
    expect(ground.kind).toBe('ground');
    expect(netlist.groundNetId).toBe(ground.id);
    expect(ground.nodes.map((node) => `${node.reference}.${node.pinId}/${node.pinNumber}`).sort()).toEqual(['D1.K/1', 'J1.2/2']);
    const resistor = netlist.components.find((component) => component.reference === 'R1')!;
    expect(resistor.pins.map((pin) => pin.netId)).toEqual([b.net('+5V').id, b.netOfPin('R1.2')!.id]);
    expect(resistor.footprintId).toBe('r_axial_p10.16');
    expect(netlist.unconnectedPins).toEqual([]);
  });

  it('converts the component value into SI parameters', () => {
    const b = ledCircuit();
    const resistor = generateNetlist(b.project, b.symbols).components.find((component) => component.reference === 'R1')!;
    expect(resistor.parameters.resistance).toBe(330);
    const c = new ProjectBuilder('c');
    c.place('capacitor', 'C1', 40, 40, { value: '100n' });
    c.place('resistor', 'R1', 40, 80, { value: '4k7' });
    const parts = generateNetlist(c.project, c.symbols).components;
    expect(parts.find((component) => component.reference === 'C1')!.parameters.capacitance).toBeCloseTo(100e-9, 15);
    expect(parts.find((component) => component.reference === 'R1')!.parameters.resistance).toBe(4700);
  });

  it('reports unconnected pins', () => {
    const b = new ProjectBuilder('p');
    b.place('resistor', 'R1', 40, 40);
    const netlist = generateNetlist(b.project, b.symbols);
    expect(netlist.unconnectedPins).toHaveLength(2);
    expect(netlist.nets).toHaveLength(0);
    expect(netlist.groundNetId).toBeNull();
  });

  it('keeps simulation-only parts out of the PCB netlist and connectors without model out of nothing', () => {
    const b = new ProjectBuilder('p');
    b.place('dc_source', 'V1', 40, 60);
    b.place('resistor', 'R1', 80, 40);
    b.wire('V1.POS', 'R1.1', { first: 'vertical' });
    b.wire('R1.2', 'V1.NEG', { bends: [{ x: 100, y: 40 }, { x: 100, y: 80 }, { x: 40, y: 80 }] });
    const simulation = generateNetlist(b.project, b.symbols, 'simulation');
    const pcb = generateNetlist(b.project, b.symbols, 'pcb');
    expect(simulation.components.map((component) => component.reference)).toEqual(['R1', 'V1']);
    expect(pcb.components.map((component) => component.reference)).toEqual(['R1']);
    expect(pcb.excluded).toEqual([{ componentId: b.component('V1').id, reference: 'V1', reason: 'virtual' }]);
    // The net still exists for the PCB, with the remaining pin only.
    expect(pcb.nets.every((net) => net.nodes.every((node) => node.reference === 'R1'))).toBe(true);
  });

  it('translates breadboard infrastructure into nets instead of components', () => {
    const b = ledCircuit();
    const withBreadboard: Project = {
      ...b.project,
      components: [...b.project.components, { id: 'bb1', definitionId: 'breadboard', reference: 'BB1', value: '' }],
    };
    const netlist = generateNetlist(withBreadboard, b.symbols, 'pcb');
    expect(netlist.components.map((component) => component.reference)).not.toContain('BB1');
    expect(netlist.excluded).toContainEqual({ componentId: 'bb1', reference: 'BB1', reason: 'prototyping' });
  });

  it('wraps a simulation netlist into a request and produces experimental SPICE text', () => {
    const b = ledCircuit();
    const request = createSimulationRequest(b.project, b.symbols, { type: 'transient', stop: 0.01 });
    expect(request.schemaVersion).toBe('1.0.0');
    expect(request.projectId).toBe(b.project.id);
    expect(request.analysis).toEqual({ type: 'transient', stop: 0.01 });
    const text = toSpiceText(generateNetlist(b.project, b.symbols, 'simulation'));
    expect(text).toMatch(/^\* Test LED/);
    expect(text).toMatch(/^RR1 \S+ \S+ 330$/m);
    expect(text).toMatch(/\b0\b/); // ground is node 0
    expect(text.trimEnd().endsWith('.end')).toBe(true);
  });

  it('is deterministic', () => {
    const first = JSON.stringify(generateNetlist(ledCircuit('same').project, ledCircuit('same').symbols));
    const second = JSON.stringify(generateNetlist(ledCircuit('same').project, ledCircuit('same').symbols));
    expect(first).toBe(second);
  });
});

describe('electrical rule check', () => {
  it('reports nothing for the correct example circuits', async () => {
    for (const example of EXAMPLES) {
      const { builder } = await example.build();
      const result = builder.erc();
      expect(result.violations.map((violation) => `${violation.ruleId}: ${violation.message}`), example.id).toEqual([]);
      expect(result.disclaimer.length).toBeGreaterThan(20);
    }
  });

  it('finds unconnected required pins, with a location to navigate to', () => {
    const b = new ProjectBuilder('p');
    b.place('resistor', 'R1', 40, 40);
    const result = b.erc();
    const open = result.violations.filter((violation) => violation.ruleId === 'ERC_UNCONNECTED_PIN');
    expect(open).toHaveLength(2);
    expect(open[0]!.severity).toBe('error');
    expect(open[0]!.message).toMatch(/^Bağlantısız pin bulundu: R1/);
    expect(open[0]!.location).toMatchObject({ sheetId: b.sheetId, y: 40 });
    expect(open[0]!.objects).toContainEqual(expect.objectContaining({ kind: 'pin', id: b.component('R1').id, pinId: '1' }));
    expect(result.errorCount).toBe(result.violations.filter((violation) => violation.severity === 'error').length);
  });

  it('accepts a pin that is marked as not connected, and warns when such a pin is wired', () => {
    const b = new ProjectBuilder('p');
    b.place('resistor', 'R1', 40, 40);
    b.place('resistor', 'R2', 80, 40);
    b.wire('R1.2', 'R2.1');
    b.noConnect('R1.1');
    b.noConnect('R2.2');
    expect(rules(b)).not.toContain('ERC_UNCONNECTED_PIN');
    b.noConnect('R1.2');
    expect(rules(b)).toContain('ERC_NO_CONNECT_CONNECTED');
  });

  it('finds duplicate reference designators', () => {
    const b = ledCircuit();
    b.apply(updateComponent(b.project, b.schematicContext, { componentId: b.component('D1').id, changes: { reference: 'R1' } }));
    const result = b.erc();
    const duplicate = result.violations.find((violation) => violation.ruleId === 'ERC_DUPLICATE_REFERENCE')!;
    expect(duplicate.message).toMatch(/^Aynı referans numarası kullanılıyor: R1/);
    expect(duplicate.severity).toBe('error');
  });

  it('finds conflicting output pins', () => {
    const b = new ProjectBuilder('p');
    b.place('gate_not', 'U1', 40, 40);
    b.place('gate_not', 'U2', 40, 80);
    b.wire('U1.Y', 'U2.Y', { bends: [{ x: 70, y: 40 }, { x: 70, y: 80 }] });
    const conflict = b.erc().violations.find((violation) => violation.ruleId === 'ERC_OUTPUT_CONFLICT')!;
    expect(conflict.message).toMatch(/^Çakışan çıkış pinleri/);
  });

  it('finds missing power and ground connections of an integrated circuit', () => {
    const b = new ProjectBuilder('p');
    b.place('ne555', 'U1', 80, 80);
    const found = rules(b);
    expect(found).toContain('ERC_MISSING_POWER');
    expect(found).toContain('ERC_MISSING_GROUND');
    const power = b.erc().violations.find((violation) => violation.ruleId === 'ERC_MISSING_POWER')!;
    expect(power.message).toMatch(/^Güç bağlantısı eksik/);
  });

  it('finds floating inputs and supply nets that nothing drives', () => {
    const b = new ProjectBuilder('p');
    b.place('gate_and', 'U1', 40, 40);
    b.place('gate_and', 'U2', 40, 80);
    b.wire('U1.A', 'U2.A', { bends: [{ x: 20, y: 37.5 }, { x: 20, y: 77.5 }] });
    expect(rules(b)).toContain('ERC_FLOATING_INPUT');

    const c = new ProjectBuilder('c');
    c.place('ne555', 'U1', 80, 80);
    c.supply('+5V', 'U1.VCC', 0, -5);
    c.ground('U1.GND', 0, 5);
    expect(rules(c)).toContain('ERC_POWER_NOT_DRIVEN');
  });

  it('finds invalid net labels and conflicting net names', () => {
    const b = new ProjectBuilder('p');
    b.place('resistor', 'R1', 40, 40);
    b.place('resistor', 'R2', 90, 40);
    b.wire('R1.2', 'R2.1');
    b.label('bad name', { x: 65, y: 40 }, 0, -5);
    const invalid = b.erc().violations.find((violation) => violation.ruleId === 'ERC_INVALID_LABEL')!;
    expect(invalid.severity).toBe('error');

    const c = new ProjectBuilder('c');
    c.place('resistor', 'R1', 40, 40);
    c.place('resistor', 'R2', 90, 40);
    c.wire('R1.2', 'R2.1');
    c.label('A', { x: 60, y: 40 }, 0, -5);
    c.label('B', { x: 70, y: 40 }, 0, 5);
    expect(rules(c)).toContain('ERC_NET_NAME_CONFLICT');
  });

  it('finds invalid pin references in an imported document', () => {
    const b = ledCircuit();
    const sheet = b.project.schematic.sheets[0]!;
    const broken: Project = {
      ...b.project,
      schematic: {
        ...b.project.schematic,
        sheets: [{ ...sheet, wires: [...sheet.wires, { id: 'w_bad', start: { kind: 'pin', componentId: b.component('R1').id, pinId: 'NOPE' }, end: { kind: 'free', x: 10, y: 10 }, points: [] }] }],
      },
    };
    const invalid = runErc(broken, b.symbols).violations.find((violation) => violation.ruleId === 'ERC_INVALID_REFERENCE')!;
    expect(invalid.message).toMatch(/^Geçersiz bağlantı noktası/);
    expect(invalid.severity).toBe('error');
  });

  it('finds nets that disagree with the schematic (inconsistent connectivity)', () => {
    const b = ledCircuit();
    const tampered: Project = { ...b.project, nets: b.project.nets.map((net, index) => (index === 0 ? { ...net, pins: net.pins.slice(0, 1) } : net)) };
    expect(rules(b, tampered)).toContain('ERC_INCONSISTENT_CONNECTIVITY');
  });

  it('finds unsupported component definitions and components without a symbol', () => {
    const b = ledCircuit();
    const unknown: Project = { ...b.project, components: [...b.project.components, { id: 'x1', definitionId: 'flux_capacitor', reference: 'X1', value: '' }] };
    expect(rules(b, unknown)).toContain('ERC_UNSUPPORTED_COMPONENT');
    const unplaced: Project = { ...b.project, components: [...b.project.components, { id: 'r9', definitionId: 'resistor', reference: 'R9', value: '1k', footprintId: 'chip_0805' }] };
    expect(rules(b, unplaced)).toContain('ERC_MISSING_SYMBOL');
  });

  it('finds a missing unit of a multi-unit part', () => {
    const b = new ProjectBuilder('p');
    b.place('lm358', 'U1', 60, 60);
    const sheet = b.project.schematic.sheets[0]!;
    const powerUnit = sheet.symbols.find((symbol) => symbol.unit === 2)!;
    b.apply(batch('Birimi sil', [{ type: 'schematic.item.remove', sheetId: b.sheetId, kind: 'symbol', id: powerUnit.id }]));
    const found = rules(b);
    expect(found.some((rule) => rule === 'ERC_MISSING_UNIT' || rule === 'ERC_MISSING_POWER')).toBe(true);
  });

  it('finds missing, unknown and pin-incompatible footprint assignments', () => {
    const b = ledCircuit();
    b.place('battery', 'BT1', 150, 60);
    const missing = b.erc().violations.find((violation) => violation.ruleId === 'ERC_MISSING_FOOTPRINT')!;
    expect(missing.message).toMatch(/^PCB ayak izi bulunamadı/);
    expect(missing.severity).toBe('warning');

    const unknown = ledCircuit();
    unknown.apply(updateComponent(unknown.project, unknown.schematicContext, { componentId: unknown.component('R1').id, changes: { footprintId: 'no_such_footprint' } }));
    expect(rules(unknown)).toContain('ERC_UNKNOWN_FOOTPRINT');

    const mismatch = ledCircuit();
    mismatch.apply(updateComponent(mismatch.project, mismatch.schematicContext, { componentId: mismatch.component('D1').id, changes: { footprintId: 'arduino_nano_socket' } }));
    expect(rules(mismatch)).toContain('ERC_FOOTPRINT_PIN_MISMATCH');
  });

  it('warns about dangling wires and single-pin nets', () => {
    const b = ledCircuit();
    const led = b.project.schematic.sheets[0]!.symbols.find((symbol) => symbol.componentId === b.component('D1').id)!;
    b.apply(deleteItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [{ kind: 'symbol', id: led.id }] }).command);
    const found = rules(b);
    expect(found).toContain('ERC_DANGLING_WIRE');
    expect(found).toContain('ERC_SINGLE_PIN_NET');
  });

  it('warns when a pin lies on a wire without being connected to it', () => {
    const b = new ProjectBuilder('p');
    b.place('resistor', 'R1', 40, 50);
    b.place('resistor', 'R2', 120, 50);
    b.place('resistor', 'R3', 80, 57.5, { rotation: 270 });
    b.wire('R1.2', 'R2.1');
    expect(rules(b)).toContain('ERC_VISUAL_OVERLAP');
  });

  it('can disable rules and produces English messages on request', () => {
    const b = new ProjectBuilder('p');
    b.place('resistor', 'R1', 40, 40);
    const disabled = runErc(b.project, b.symbols, { disabledRules: ['ERC_UNCONNECTED_PIN'], footprints: b.footprints });
    expect(disabled.violations.map((violation) => violation.ruleId)).not.toContain('ERC_UNCONNECTED_PIN');
    const english = runErc(b.project, b.symbols, { locale: 'en', footprints: b.footprints });
    expect(english.violations[0]!.message).toMatch(/Unconnected pin/i);
  });

  it('gives every violation a stable id and has Turkish and English text for every rule', () => {
    const b = new ProjectBuilder('p');
    b.place('ne555', 'U1', 80, 80);
    const first = b.erc().violations.map((violation) => violation.id);
    const second = b.erc().violations.map((violation) => violation.id);
    expect(first).toEqual(second);
    expect(new Set(first).size).toBe(first.length);
    for (const [ruleId, rule] of Object.entries(ERC_RULES)) {
      expect(translate(rule.messageKey, {}, 'tr'), ruleId).not.toBe(rule.messageKey);
      expect(translate(rule.messageKey, {}, 'en'), ruleId).not.toBe(rule.messageKey);
      expect(['error', 'warning']).toContain(rule.severity);
    }
  });
});
