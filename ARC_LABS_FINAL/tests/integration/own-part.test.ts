/** A part described in a form is a full part: valid for the project file, placed, simulated, and with holes on the PCB. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createSimulationEngine } from '@notreda/simulation';
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import { validateAgainstSchema } from '@notreda/core/src/core/validation/jsonSchemaValidator';
import { schemaFor, type ComponentDefinition, type ParameterValue } from '@notreda/shared';
import { definitionOf, footprintOf, ownPartOf } from '../../apps/desktop/src/integration/ownParts/definition';
import { glbOf, shapeOf } from '../../apps/desktop/src/integration/ownParts/model';
import { behaviorOf, newRule, problemsOf, readFormula, readOwnPart, TEMPLATES, templateOf, type OwnPart } from '../../apps/desktop/src/integration/ownParts/spec';
import { importOwnPart, ownFootprint, ownPartsStore, removeOwnPart, saveOwnPart } from '../../apps/desktop/src/integration/ownParts/store';
import { assembleCircuit, type CircuitPlan } from '../../apps/desktop/src/integration/build/assemble';
import { planRun } from '../../apps/desktop/src/integration/simulation/runPlan';
import { toContractResult } from '../../apps/desktop/src/integration/simulation/resultTranslator';
import { readSimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { loadFullLibrary, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});

/** Volts at a pin of a circuit with one own part, from an operating point. */
async function voltsAt(part: OwnPart, plan: Omit<CircuitPlan, 'name' | 'analysis'>, where: string, parameters: Record<string, ParameterValue> = {}): Promise<number> {
  const definition = definitionOf(part);
  const resolve = (id: string): ComponentDefinition | undefined => (id === definition.id ? definition : library.resolver(id));
  const { project, dropped } = assembleCircuit({ name: 'Kendi parçam', ...plan, parts: [...plan.parts, { reference: 'X1', definitionId: definition.id, parameters }], analysis: 'dc-operating-point' }, { appVersion: '0.0.0', resolve });
  expect(dropped).toEqual([]);
  const { request } = buildSimulationRequest(project, resolve);
  const circuit = planRun(request, readSimulationSettings(project), 'dc-operating-point').circuit;
  const engine = createSimulationEngine({ locale: 'tr' });
  const loaded = await engine.loadProject(circuit.project);
  expect(loaded.ok, JSON.stringify(loaded.diagnostics)).toBe(true);
  const result = toContractResult(await engine.run(circuit.request), request, circuit);
  engine.dispose();
  expect(result.status, JSON.stringify(result.diagnostics)).toBe('completed');
  const [reference, pin] = where.split('.') as [string, string];
  const component = project.components.find((entry) => entry.reference === reference);
  const net = project.nets.find((entry) => entry.pins.some((end) => end.componentId === component?.id && end.pinId === pin));
  const ground = project.nets.find((entry) => entry.pins.some((end) => end.componentId === project.components.find((other) => other.reference === 'B1')?.id && end.pinId === 'neg'));
  const volts = (id: string | undefined): number => result.netVoltages.find((entry) => entry.netId === id)?.values.at(-1) ?? Number.NaN;
  return volts(net?.id) - volts(ground?.id);
}

const SUPPLY = { parts: [{ reference: 'B1', definitionId: 'battery-9v', parameters: { voltage: 5, internalResistance: 0.01 } }], nets: {} };

describe('the form', () => {
  it.each(TEMPLATES.filter((template) => template !== 'empty'))('begins with a part that works: %s', (template) => {
    for (const language of ['tr', 'en'] as const) expect(problemsOf(templateOf(template, language))).toEqual([]);
  });

  it('says what is missing, and where', () => {
    const codes = (change: Partial<OwnPart>): string[] => problemsOf({ ...templateOf('analog-sensor', 'tr'), ...change }).map((problem) => `${problem.code}:${problem.at}`);
    expect(codes({ name: ' ' })).toEqual(['name:-1']);
    expect(codes({ pins: [{ name: 'VCC', role: 'supply' }, { name: 'vcc', role: 'ground' }, { name: 'A VE', role: 'output' }] })).toEqual(['pin-twice:1', 'pin-name:2']);
    expect(codes({ settings: [] })).toContain('no-setting:0');
    expect(codes({ settings: [{ name: 'x', kind: 'number', unit: '', min: 5, max: 5, value: 5 }] })).toContain('setting-range:0');
    expect(codes({ housing: 'leads' })).toContain('leads:-1');
    expect(codes({ rules: [newRule('resistor', { a: 1, b: 1 })] })).toEqual(['same-pin:0']);
    expect(codes({ rules: [newRule('logic', { a: 2, formula: 'VCC VE' })] })).toEqual(['formula:0']);
    expect(codes({ rules: [] })).toEqual(['no-rules:-1']);
  });

  it('reads formulas in Turkish, English and with signs', () => {
    const pins = ['A', 'B', 'C'].map((name) => ({ name, role: 'input' as const }));
    expect(readFormula('A VE DEĞİL B', pins)).toEqual(['p1', 'p2', '!', '&']);
    expect(readFormula('a and not b', pins)).toEqual(['p1', 'p2', '!', '&']);
    expect(readFormula('!(A|B)&C', pins)).toEqual(['p1', 'p2', '|', '!', 'p3', '&']);
    expect(readFormula('A VEYA B VE C', pins)).toEqual(['p1', 'p2', 'p3', '&', '|']);
    for (const wrong of ['', 'A B', 'A &', '(A', 'A)', 'D', 'A & & B']) expect(readFormula(wrong, pins), wrong).toBeNull();
  });

  it('takes a file apart without trusting it', () => {
    expect(readOwnPart(null)).toBeNull();
    expect(readOwnPart({ name: 'x' })).toBeNull();
    const read = readOwnPart({ name: 'x'.repeat(500), color: 'url(x)', housing: 'castle', pins: [{ name: 'A', role: 'king' }, 5], rules: [{ kind: 'resistor', a: -4, b: 900, value: 'much' }, { kind: 'magic' }], settings: 'no' });
    expect(read).toMatchObject({ housing: 'module', color: '#1f5f8b', settings: [], pins: [{ name: 'A', role: 'passive' }] });
    expect(read?.name).toHaveLength(60);
    expect(read?.rules).toEqual([newRule('resistor', { a: 0, b: 15 })]);
  });
});

describe('the part', () => {
  it.each(TEMPLATES.filter((template) => template !== 'empty'))('is valid for a project: %s', (template) => {
    const definition = definitionOf(templateOf(template, 'tr'));
    const verdict = validateAgainstSchema(schemaFor('ComponentDefinition'), JSON.parse(JSON.stringify(definition)), { maxIssues: 3 });
    expect(verdict.valid ? [] : verdict.issues).toEqual([]);
    expect(definition.pins).toHaveLength(definition.extensions?.['@notreda/engine3d'] ? Object.keys((definition.extensions['@notreda/engine3d'] as any).pins).length : -1);
    // It can be edited wherever the project goes.
    expect(ownPartOf(JSON.parse(JSON.stringify(definition)))).toEqual(templateOfSame(definition));
  });
  const templateOfSame = (definition: ComponentDefinition): unknown => definition.extensions?.['@notreda/own-part'];

  it('stands on the grid of a breadboard, with its body as a GLB file', () => {
    for (const template of ['analog-sensor', 'gate', 'lamp'] as const) {
      const part = templateOf(template, 'tr');
      const shape = shapeOf(part);
      const first = shape.pins[0]!;
      for (const pin of shape.pins) for (const distance of [(pin.x - first.x) / 2.54, (pin.z - first.z) / 2.54]) expect(Math.abs(distance - Math.round(distance))).toBeLessThan(1e-9);
      const file = glbOf('own.x.r1', shape);
      const view = new DataView(file.buffer);
      expect([view.getUint32(0, true), view.getUint32(4, true), view.getUint32(8, true)]).toEqual([0x46546c67, 2, file.length]);
      const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + view.getUint32(12, true))));
      expect(json.scenes[0].extras.notreda.componentDefinitionId).toBe('own.x.r1');
      const last = json.bufferViews.at(-1);
      expect(last.byteOffset + last.byteLength).toBeLessThanOrEqual(json.buffers[0].byteLength);
      expect(json.accessors.every((accessor: any) => accessor.count > 0 && accessor.min.every(Number.isFinite))).toBe(true);
    }
  });

  it('has a hole for every pin, where the model has it', () => {
    const part = templateOf('gate', 'tr');
    const footprint = footprintOf(part) as any;
    expect(footprint.pads.map((pad: any) => [pad.number, pad.x, pad.y])).toEqual(shapeOf(part).pins.map((pin, index) => [String(index + 1), pin.x, pin.z]));
    for (const pad of footprint.pads) expect(Math.abs(pad.x) + pad.width / 2).toBeLessThan(footprint.courtyard.maxX);
  });
});

describe('the simulation', () => {
  it('an analog sensor follows its value', async () => {
    const part = templateOf('analog-sensor', 'tr');
    const plan = { ...SUPPLY, nets: { '5V': ['B1.pos', 'X1.p1'], GND: ['B1.neg', 'X1.p2', 'R1.2'], OUT: ['X1.p3', 'R1.1'] }, parts: [...SUPPLY.parts, { reference: 'R1', definitionId: 'resistor-axial', parameters: { resistance: 1_000_000 } }] };
    // 25 of 0 … 100 kPa between 0.5 V and 4.5 V.
    expect(await voltsAt(part, plan, 'X1.p3', { s1: 25 })).toBeCloseTo(1.5, 2);
    expect(await voltsAt(part, plan, 'X1.p3', { s1: 100 })).toBeCloseTo(4.5, 2);
  });

  it('a majority gate votes', async () => {
    const part = templateOf('gate', 'tr');
    const plan = (high: readonly string[]) => ({
      parts: [...SUPPLY.parts, { reference: 'R1', definitionId: 'resistor-axial', parameters: { resistance: 100_000 } }],
      nets: { '5V': ['B1.pos', 'X1.p6', ...high], GND: ['B1.neg', 'X1.p3', 'R1.2', ...['X1.p1', 'X1.p2', 'X1.p4'].filter((pin) => !high.includes(pin))], Y: ['X1.p5', 'R1.1'] },
    });
    expect(await voltsAt(part, plan(['X1.p1', 'X1.p4']), 'X1.p5')).toBeGreaterThan(4.8);
    expect(await voltsAt(part, plan(['X1.p2']), 'X1.p5')).toBeLessThan(0.1);
  });

  it('keeps the JSON of the rules within what the model reads', () => {
    for (const template of TEMPLATES) expect(() => JSON.parse(behaviorOf(templateOf(template, 'tr')))).not.toThrow();
  });
});

describe('the library of the user', () => {
  it('counts revisions, finds land patterns and keeps an imported part apart', () => {
    const part = saveOwnPart(templateOf('relay', 'tr'));
    expect(saveOwnPart({ ...part })).toBe(part);
    const changed = saveOwnPart({ ...part, name: 'Başka' });
    expect(changed.revision).toBe(2);
    expect(ownPartsStore.getState().parts).toHaveLength(1);
    expect(ownFootprint(`own.fp.${part.id}.r2`)?.id).toBe(`own.fp.${part.id}.r2`);
    // The first revision is found in the project that still uses it.
    expect(ownFootprint(`own.fp.${part.id}.r1`)).toBeUndefined();
    expect(ownFootprint(`own.fp.${part.id}.r1`, [definitionOf(part)])?.id).toBe(`own.fp.${part.id}.r1`);
    const taken = importOwnPart(JSON.stringify(changed));
    expect(taken?.id).not.toBe(part.id);
    expect(importOwnPart('{}')).toBeNull();
    for (const entry of ownPartsStore.getState().parts) removeOwnPart(entry.id);
    expect(ownPartsStore.getState().parts).toEqual([]);
  });
});
