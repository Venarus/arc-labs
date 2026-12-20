/**
 * The components of the expansion packages in the schematic and PCB editors.
 *
 * Every part of a package is registered with the editors under its own identifier, with a
 * symbol whose pins carry the pin numbers of the part and with a footprint that has a pad for
 * each of those numbers. This is checked for all of them, not for a sample; a small circuit of
 * expansion parts then goes the whole way from the schematic to manufacturing files.
 */
import { createRequire } from 'node:module';
import { electricalPinOf, readPcbSchematicExtension } from '@notreda/components';
import {
  createDefaultFootprintLibrary,
  createEmptyProject,
  createPcbSchematicModule,
  createSequentialIdGenerator,
  footprintLegendTop,
  pinIdForPad,
  referenceTextPlacement,
  runDrc,
  setBoardRectangle,
  setFootprintPlacement,
  SymbolLibrary,
  validateFootprintDefinition,
  validateSymbolDefinition,
  verifyExcellon,
  verifyGerber,
  type FootprintDefinition,
  type ManufacturingPackage,
} from '@notreda/pcb-schematic';
import type { ComponentDefinition } from '@notreda/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEdaPart, EdaLibrary, valueText, type EdaPart } from '../../apps/desktop/src/integration/eda/library';
import { computeModelPlacement, isMountedOnBoard } from '../../apps/desktop/src/integration/eda/modelPlacement';
import { createEdaBench, type EdaBench } from '../support/eda';
import { Lab } from '../support/lab';
import { loadFullLibrary, loadLibrary, type TestLibrary } from '../support/library';
import { createRecorder } from '../support/record';

const require = createRequire(import.meta.url);
const gerberParser = require('gerber-parser') as (options: { filetype: 'gerber' | 'drill' }) => {
  on(event: 'warning', listener: (warning: { message: string; line: number }) => void): void;
  parseSync(text: string): Record<string, unknown>[];
};

const recorder = createRecorder('expansion-model-placement', '3D models of the expansion parts on their PCB footprints: pins of the model on the pads');
afterAll(() => recorder.flush());

describe('expansion parts in the schematic and PCB editors', () => {
  let library: TestLibrary;
  let expansion: ComponentDefinition[];
  let parts: EdaPart[];
  const builtin = createDefaultFootprintLibrary();
  /** A land pattern of the package in the type of the editors, which validate it before they use it. */
  const generated = (id: string): FootprintDefinition | undefined => library.footprints.get(id) as unknown as FootprintDefinition | undefined;
  const footprintOf = (id: string): FootprintDefinition | undefined => builtin.get(id) ?? generated(id);

  beforeAll(async () => {
    const core = await loadLibrary();
    library = await loadFullLibrary();
    expansion = [...library.definitions.values()].filter((definition) => !core.definitions.has(definition.id));
    parts = expansion.map(createEdaPart);
  });

  it('gives every real part a valid symbol under its own identifier', () => {
    const prototyping = parts.filter((part) => part.role === 'prototyping');
    const drawn = parts.filter((part) => part.role === 'part' && !part.generated);
    const blocks = parts.filter((part) => part.generated);
    expect(parts).toHaveLength(1690);
    expect(prototyping).toHaveLength(12);
    expect(drawn).toHaveLength(536);
    expect(blocks).toHaveLength(1142);
    const invalid: string[] = [];
    for (const part of parts) {
      if (part.role === 'prototyping') {
        expect(part.symbol, part.core.id).toBeNull();
        continue;
      }
      const issues = validateSymbolDefinition(part.symbol as NonNullable<EdaPart['symbol']>);
      if (issues.length > 0) invalid.push(`${part.core.id}: ${issues[0]?.path} ${issues[0]?.message}`);
      expect(part.definition.id).toBe(part.core.id);
      expect(part.definition.symbolId).toBe(part.symbol?.id);
    }
    expect(invalid).toEqual([]);
  });

  it('draws every electrical pin with the pin number of the part', () => {
    const problems: string[] = [];
    for (const part of parts.filter((candidate) => candidate.role === 'part')) {
      // Pin number of every electrical pin, from the definition of the component library.
      const numbers = new Map<string, string>();
      for (const pin of part.core.pins) {
        if (electricalPinOf(part.core, pin.id) === pin.id) numbers.set(pin.id, pin.number ?? '');
      }
      const symbolPins = (part.symbol?.units ?? []).flatMap((unit) => unit.pins);
      if (new Set(symbolPins.map((pin) => pin.id)).size !== symbolPins.length) problems.push(`${part.core.id}: a pin is drawn twice`);
      if (new Set(symbolPins.map((pin) => pin.number)).size !== symbolPins.length) problems.push(`${part.core.id}: two pins share a number`);
      for (const pin of symbolPins) {
        if (!numbers.has(pin.id)) problems.push(`${part.core.id}: the symbol draws "${pin.id}", which is not a pin of the part`);
        else if (numbers.get(pin.id) !== pin.number) problems.push(`${part.core.id}: pin ${pin.id} is numbered ${pin.number}, the part says ${numbers.get(pin.id)}`);
      }
      for (const pinId of numbers.keys()) {
        if (!part.drawnPinOf.has(pinId)) problems.push(`${part.core.id}: pin ${pinId} cannot be shown in the schematic`);
      }
      // What the editors work with is the same list: identifier and number of every drawn pin.
      for (const pin of part.definition.pins) {
        if (numbers.get(pin.id) !== pin.number) problems.push(`${part.core.id}: definition pin ${pin.id}`);
      }
    }
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it('keeps the meaning of a drawn symbol: the pin named in the symbol is the pin of that function', () => {
    // A generic transistor symbol serves parts with different pinouts because the numbers follow the part.
    const bc547 = createEdaPart(library.get('ntc.dsc.bc547.to-92'));
    const pinsOf = (part: EdaPart): Record<string, string> => Object.fromEntries((part.symbol?.units ?? []).flatMap((unit) => unit.pins).map((pin) => [pin.name, `${pin.id}#${pin.number}`]));
    const names = Object.fromEntries(library.get('ntc.dsc.bc547.to-92').pins.map((pin) => [pin.id, pin.name]));
    expect(names).toEqual({ p1: 'C', p2: 'B', p3: 'E' });
    expect(pinsOf(bc547)).toEqual({ C: 'p1#1', B: 'p2#2', E: 'p3#3' });
    // The same symbol on a part whose data says emitter - base - collector: the numbers move with it.
    const reversed = parts.find((part) => part.symbol && !part.generated && readPcbSchematicExtension(part.core)?.symbolId === 'bjt_npn' && part.core.pins[0]?.name === 'E');
    expect(reversed).toBeDefined();
    expect(pinsOf(reversed as EdaPart).E).toBe('p1#1');
    // A light-emitting diode: anode and cathode by name, whatever their numbers are.
    const led = createEdaPart(library.get('ntc.dsc.led-1206'));
    expect(pinsOf(led)).toEqual({ A: 'p2#2', K: 'p1#1' });
    // The value printed next to a part is its principal quantity, where it has one.
    expect(valueText(createEdaPart(library.get('ntc.pas.r-mf-0w25')), { resistance: 4700 })).toBe('4,7 kΩ');
    expect(valueText(createEdaPart(library.get('ntc.pas.c-disc-7mm')), {})).toBe('100 nF');
    expect(valueText(bc547, {})).toBe(library.get('ntc.dsc.bc547.to-92').partNumber);
  });

  it('brings 389 land patterns the PCB editor accepts', () => {
    expect(library.footprints.size).toBe(389);
    const invalid: string[] = [];
    for (const id of library.footprints.keys()) {
      const footprint = generated(id) as FootprintDefinition;
      const issues = validateFootprintDefinition(footprint);
      if (issues.length > 0) invalid.push(`${id}: ${issues[0]?.path} ${issues[0]?.message}`);
      // Generated from a 3D model: never presented as a verified land pattern.
      expect(footprint.verification.status, id).toBe('unverified');
      expect(builtin.has(id), id).toBe(false);
    }
    expect(invalid).toEqual([]);
  });

  it('writes the reference designator above the legend of every land pattern', () => {
    // 157 generated patterns carry a pin 1 dot above the courtyard; the text used to be written across it.
    const lying: string[] = [];
    let raised = 0;
    for (const id of library.footprints.keys()) {
      const footprint = generated(id) as FootprintDefinition;
      const top = footprintLegendTop(footprint);
      if (top < footprint.courtyard.minY) raised += 1;
      const placement = referenceTextPlacement({ id: 'fp', componentId: null, footprintId: id, x: 0, y: 0, rotation: 0, side: 'top' }, footprint);
      const textBottom = placement.y + placement.size / 2 + placement.size * 0.075;
      for (const graphic of footprint.graphics) {
        if (graphic.layer !== 'silk') continue;
        const ys = graphic.type === 'line' ? [graphic.y1, graphic.y2] : graphic.type === 'polygon' ? graphic.points.filter((_, index) => index % 2 === 1) : [graphic.cy - graphic.r];
        if (Math.min(...ys) - graphic.width / 2 - textBottom < 0.2) lying.push(id);
      }
    }
    expect(lying).toEqual([]);
    expect(raised).toBeGreaterThan(150);
  });

  it('has exactly one pad group for every pin of every part', () => {
    const problems: string[] = [];
    let onBuiltin = 0;
    let onGenerated = 0;
    for (const part of parts.filter((candidate) => candidate.role === 'part')) {
      const footprintId = part.definition.defaultFootprintId;
      const footprint = footprintId ? footprintOf(footprintId) : undefined;
      if (!footprint) {
        problems.push(`${part.core.id}: footprint ${footprintId ?? '(none)'} does not exist`);
        continue;
      }
      if (builtin.has(footprint.id)) onBuiltin += 1;
      else onGenerated += 1;
      const pads = new Set(footprint.pads.filter((pad) => pad.number !== '').map((pad) => pad.number));
      const pins = new Set(part.definition.pins.map((pin) => pin.number));
      for (const number of pins) if (!pads.has(number)) problems.push(`${part.core.id}: no pad for pin ${number} on ${footprint.id}`);
      for (const number of pads) if (!pins.has(number)) problems.push(`${part.core.id}: pad ${number} of ${footprint.id} belongs to no pin`);
      // The editors resolve a pad to a pin through the number: every pad reaches its pin.
      const instance = { id: 'c', definitionId: part.core.id, reference: 'X1', value: '' };
      for (const pad of footprint.pads) {
        if (pad.number !== '' && pad.type !== 'npth' && pinIdForPad(instance, part.definition, pad) === null) problems.push(`${part.core.id}: pad ${pad.number} is not resolved`);
      }
    }
    expect(problems.slice(0, 20)).toEqual([]);
    expect({ onBuiltin, onGenerated }).toEqual({ onBuiltin: 909, onGenerated: 769 });
  });

  it('generates land patterns that pass the default design rules of the editor, with two stated exceptions', () => {
    // Worst case for a land pattern: every pad on a net of its own, alone on a large board.
    const offenders = new Map<string, Set<string>>();
    for (const id of library.footprints.keys()) {
      const footprint = generated(id) as FootprintDefinition;
      const numbers = [...new Set(footprint.pads.filter((pad) => pad.number !== '').map((pad) => pad.number))];
      const symbols = new SymbolLibrary();
      symbols.registerComponentDefinition({
        id: 'probe',
        name: { tr: 'Sonda', en: 'Probe' },
        category: 'ic',
        role: 'part',
        referencePrefix: 'X',
        pins: numbers.map((number) => ({ id: `pin-${number}`, name: number, number, electricalType: 'passive' as const })),
        footprintIds: [id],
        defaultFootprintId: id,
      });
      const footprints = createDefaultFootprintLibrary();
      footprints.register(footprint);
      const empty = createEmptyProject(createSequentialIdGenerator('probe'));
      const project = {
        ...empty,
        components: [{ id: 'c1', definitionId: 'probe', reference: 'X1', value: '', footprintId: id }],
        nets: numbers.map((number, index) => ({ id: `net-${index}`, name: `N${index}`, pins: [{ componentId: 'c1', pinId: `pin-${number}` }] })),
        pcb: {
          ...empty.pcb,
          board: { ...empty.pcb.board, outline: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }] },
          footprints: [{ id: 'f1', componentId: 'c1', footprintId: id, x: 200, y: 200, rotation: 0, side: 'top' as const }],
        },
      };
      const result = runDrc(project, footprints, symbols, { locale: 'en' });
      for (const violation of result.violations) {
        if (violation.severity !== 'error') continue;
        const rules = offenders.get(id) ?? new Set<string>();
        rules.add(violation.ruleId);
        offenders.set(id, rules);
      }
    }
    const listed = [...offenders].map(([id, rules]) => `${id.replace(/\.[0-9a-f]{8}$/, '')}: ${[...rules].sort().join(', ')}`).sort();
    console.info(`[expansion-eda] land patterns that need relaxed design rules: ${listed.join(' | ') || 'none'}`);
    // The leads of these two parts stand closer together than a board with default rules allows:
    // the four leads of an RGB LED 1.27 mm apart, the two of a 2 x 6 mm watch crystal 0.7 mm apart.
    // Their land patterns follow the parts; the rule check says so when one of them is used, and
    // the user relaxes the rules of that board or spreads the leads.
    expect(listed).toEqual(['ntc.fp.led-5mm-4: DRC_ANNULAR_RING, DRC_HOLE_TO_HOLE', 'ntc.fp.silindir-d2x6: DRC_ANNULAR_RING, DRC_CLEARANCE, DRC_HOLE_TO_HOLE']);
  });

  it('registers a part that is used together with its land pattern', () => {
    const module = createPcbSchematicModule({ mode: 'controlled', locale: 'tr', symbols: new SymbolLibrary() });
    try {
      const unusable: string[] = [];
      const registered = new EdaLibrary(module, {
        resolveFootprint: (footprintId) => library.footprints.get(footprintId),
        onUnusableFootprint: (report) => unusable.push(`${report.definitionId}: ${report.footprintId} ${report.reason}`),
      });
      const before = module.footprints.list().length;
      for (const definition of expansion) registered.register(definition);
      expect(unusable).toEqual([]);
      expect(module.footprints.list().length - before).toBe(389);
      expect(module.symbols.listSymbols()).toHaveLength(1678);
      expect(module.symbols.listComponentDefinitions()).toHaveLength(1690);
      for (const part of registered.list()) {
        for (const footprintId of part.definition.footprintIds ?? []) expect(module.footprints.has(footprintId), `${part.core.id}: ${footprintId}`).toBe(true);
      }
      // Registering the same definition again does nothing.
      const sample = library.get('ntc.ana.ad8605.sot-23-5');
      expect(registered.register(sample)).toBe(registered.get(sample.id));
    } finally {
      module.dispose();
    }
  });

  it('offers the whole catalogue without the land patterns nobody placed', () => {
    const module = createPcbSchematicModule({ mode: 'controlled', locale: 'tr', symbols: new SymbolLibrary() });
    try {
      const registered = new EdaLibrary(module, { resolveFootprint: (footprintId) => library.footprints.get(footprintId) });
      const before = module.footprints.list().length;
      const started = performance.now();
      for (const definition of library.definitions.values()) registered.register(definition, 'offered');
      const elapsed = performance.now() - started;
      // 96 parts of the core library and 1678 of the package can be drawn.
      expect(module.symbols.listSymbols()).toHaveLength(1774);
      expect(module.symbols.listComponentDefinitions()).toHaveLength(1793);
      expect(module.footprints.list().length).toBe(before);
      // The search of the component list finds a part by its type number and by its Turkish group.
      expect(module.symbols.search('bc547', 'tr').map((symbol) => symbol.componentDefinitionId)).toContain('ntc.dsc.bc547.to-92');
      expect(module.symbols.search('işlemsel yükselteç', 'tr').length).toBeGreaterThan(100);
      // A part that is placed afterwards gets its land pattern then.
      const part = registered.register(library.get('ntc.ana.ad8605.sot-23-5'));
      expect(module.footprints.has(part.definition.defaultFootprintId as string)).toBe(true);
      expect(module.footprints.list().length).toBe(before + 1);
      console.info(`[expansion-eda] ${library.definitions.size} parts offered to the editors in ${elapsed.toFixed(0)} ms`);
      expect(elapsed).toBeLessThan(5000);
    } finally {
      module.dispose();
    }
  });

  it('reports a land pattern that is missing or broken and offers the part without it', () => {
    const module = createPcbSchematicModule({ mode: 'controlled', locale: 'tr', symbols: new SymbolLibrary() });
    try {
      const sample = library.get('ntc.ana.ad8605.sot-23-5');
      const footprintId = readPcbSchematicExtension(sample)?.footprintId as string;
      const reports: string[] = [];
      let available: unknown;
      const registered = new EdaLibrary(module, { resolveFootprint: () => available, onUnusableFootprint: (report) => reports.push(`${report.footprintId}: ${report.reason}`) });
      // Not delivered yet (the package is still loading).
      expect(registered.register(sample).definition.footprintIds).toEqual([]);
      expect(reports).toEqual([`${footprintId}: not found`]);
      // Damaged: a pad without a size.
      const good = generated(footprintId) as FootprintDefinition;
      available = { ...good, pads: good.pads.map((pad, index) => (index === 0 ? { ...pad, width: 0 } : pad)) };
      registered.retryFootprints();
      expect(registered.register(sample).definition.footprintIds).toEqual([]);
      expect(module.footprints.has(footprintId)).toBe(false);
      expect(reports[1]).toMatch(/pad size must be positive/);
      // Delivered: the part is registered again with its footprint.
      available = good;
      registered.retryFootprints();
      const part = registered.register(sample);
      expect(part.definition.footprintIds).toEqual([footprintId]);
      expect(part.definition.defaultFootprintId).toBe(footprintId);
      expect(module.footprints.has(footprintId)).toBe(true);
    } finally {
      module.dispose();
    }
  });

  it('puts the 3D model onto the footprint wherever the part is mounted on the board', () => {
    const real = parts.filter((candidate) => candidate.role === 'part');
    const mounted = real.filter((part) => isMountedOnBoard(part.core));
    // 123 parts are wired to the board from outside; the board shows a row of pads for them, never the part.
    expect(real.length - mounted.length).toBe(123);
    const outcome = { aligned: 0, approximate: 0, centred: 0 };
    const notAligned: string[] = [];
    let worst = 0;
    for (const part of mounted) {
      const footprint = footprintOf(part.definition.defaultFootprintId as string) as FootprintDefinition;
      const placement = computeModelPlacement(part.core, part.definition, footprint);
      outcome[placement.quality] += 1;
      expect(placement.rotation.x).toBe(0);
      expect(placement.rotation.z).toBe(0);
      expect(Math.abs(placement.rotation.y) % 90).toBe(0);
      if (placement.quality === 'aligned') worst = Math.max(worst, placement.errorMm);
      else notAligned.push(part.core.id);
    }
    recorder.check({
      circuit: 'Expansion package notreda.component-0.1.0',
      quantity: 'largest RMS distance between model pins and pads of a model shown on the board',
      unit: 'mm',
      reference: 'pins on pads: 0 mm',
      expected: 0,
      actual: worst,
      // The pad of a surface-mount lead reaches beyond the lead: its centre lies a little outside the contact.
      tolerance: 0.4,
      absolute: true,
    });
    recorder.check({
      circuit: 'Expansion package notreda.component-0.1.0',
      quantity: 'board-mounted parts whose model sits on the footprint',
      unit: 'count',
      reference: `board-mounted parts: ${mounted.length}`,
      expected: mounted.length,
      actual: outcome.aligned,
      tolerance: 12,
      absolute: true,
    });
    console.info(`[expansion-eda] models on footprints: ${JSON.stringify(outcome)}, worst RMS ${worst.toFixed(3)} mm; not aligned: ${notAligned.join(', ')}`);
    expect(mounted).toHaveLength(1555);
    // A model is shown only where its pins really sit on the pads. The exceptions are the modules
    // that also carry wire pads for screw terminals and cable headers, and a part with a single pad.
    expect(outcome.aligned).toBeGreaterThanOrEqual(1543);
    expect(worst).toBeLessThan(0.4);
    expect(notAligned.length).toBeLessThanOrEqual(12);
  });
});

describe('every part of the package in the editors of a project', () => {
  it('is drawn on the schematic and transferred to the board with its footprint', async () => {
    const core = await loadLibrary();
    const library = await loadFullLibrary();
    const parts = [...library.definitions.values()].filter((definition) => !core.definitions.has(definition.id) && readPcbSchematicExtension(definition)?.role === 'part');
    expect(parts).toHaveLength(1678);
    const BATCH = 140;
    let drawn = 0;
    let transferred = 0;
    const problems: string[] = [];
    for (let start = 0; start < parts.length; start += BATCH) {
      const batch = parts.slice(start, start + BATCH);
      const lab = await Lab.create(`Parçalar ${start}`, { expansions: true });
      for (const definition of batch) lab.add(definition.id);
      const bench = createEdaBench(lab);
      try {
        // The editors accept the project and complete the drawing: one symbol per part.
        const project = bench.project();
        for (const notice of bench.notices) problems.push(`${start}: ${notice.message} ${notice.details ?? ''}`);
        const symbols = project.schematic.sheets.flatMap((sheet) => sheet.symbols);
        const drawnComponents = new Set(symbols.map((symbol) => symbol.componentId));
        for (const component of project.components) {
          if (!drawnComponents.has(component.id)) problems.push(`${component.definitionId}: no symbol on the sheet`);
        }
        drawn += drawnComponents.size;
        // Every pin of every symbol has a position on the sheet: a wire can be drawn to it.
        for (const component of lab.project.components) {
          const part = bench.service.partOf(component.id);
          const pin = part ? [...part.drawnPins][0] : undefined;
          if (!part || pin === undefined) {
            problems.push(`${component.definitionId}: not registered with the editors`);
            continue;
          }
          try {
            bench.pinAt(`${component.reference}.${pin}`);
          } catch {
            problems.push(`${component.definitionId}: pin ${pin} is not on the sheet`);
          }
        }
        // The transfer to the board needs no decision: every part brings its footprint.
        const plan = bench.module.computeSyncPlan();
        const added = plan.changes.filter((change) => change.type === 'add_footprint');
        if (plan.pendingDecisions !== 0) problems.push(`${start}: ${plan.pendingDecisions} part(s) wait for a footprint decision`);
        if (added.length !== batch.length) problems.push(`${start}: ${added.length} of ${batch.length} footprints offered`);
        bench.module.applySyncPlan(plan);
        const placed = bench.project().pcb.footprints;
        for (const instance of placed) {
          if (!bench.module.footprints.has(instance.footprintId)) problems.push(`${start}: unknown footprint ${instance.footprintId}`);
        }
        transferred += placed.length;
        // The electrical rule check finds every pin on a pad: no part is reported without one.
        const erc = bench.service.runErc();
        for (const violation of erc?.violations ?? []) {
          if (['ERC_FOOTPRINT_PIN_MISMATCH', 'ERC_UNKNOWN_FOOTPRINT', 'ERC_MISSING_FOOTPRINT'].includes(violation.ruleId)) problems.push(`${start}: ${violation.ruleId} ${violation.message}`);
        }
        for (const notice of bench.notices) if (!problems.includes(`${start}: ${notice.message} ${notice.details ?? ''}`)) problems.push(`${start}: ${notice.message} ${notice.details ?? ''}`);
      } finally {
        bench.dispose();
      }
    }
    expect(problems.slice(0, 20)).toEqual([]);
    expect(drawn).toBe(1678);
    expect(transferred).toBe(1678);
  });
});

describe('a circuit of expansion parts from the schematic to manufacturing files', () => {
  let lab: Lab;
  let bench: EdaBench;
  let LED_FOOTPRINT: string;
  let TO92_FOOTPRINT: string;
  const BOARD = { width: 60, height: 40 };

  beforeAll(async () => {
    lab = await Lab.create('Genişleme parçaları', { expansions: true });
    LED_FOOTPRINT = readPcbSchematicExtension(lab.library.get('ntc.dsc.led-1206'))?.footprintId as string;
    TO92_FOOTPRINT = readPcbSchematicExtension(lab.library.get('ntc.dsc.bc547.to-92'))?.footprintId as string;
    // A NAND gate that switches an LED through a transistor; supply and input arrive on a header.
    lab.add('ntc.con.pin-header-1x04', { reference: 'J1' });
    lab.add('ntc.dig.74hc00.soic-14', { reference: 'U1' });
    lab.add('ntc.dsc.bc547.to-92', { reference: 'Q1' });
    lab.add('ntc.pas.r-mf-0w25', { reference: 'R1', parameters: { resistance: 10_000 } });
    lab.add('ntc.pas.r-mf-0w25', { reference: 'R2', parameters: { resistance: 330 } });
    lab.add('ntc.dsc.led-1206', { reference: 'D1' });
    lab.add('ntc.pas.c-disc-7mm', { reference: 'C1' });
    // Supply: J1.1 = +5 V, J1.3 = ground.
    lab.wire('J1.p1', 'U1.p14');
    lab.wire('J1.p1', 'C1.p1');
    lab.wire('J1.p1', 'R2.p1');
    lab.wire('J1.p3', 'U1.p7');
    lab.wire('J1.p3', 'C1.p2');
    lab.wire('J1.p3', 'Q1.p3');
    // Signal: J1.2 -> both inputs of gate 1 -> R1 -> base; collector <- LED <- R2.
    lab.wire('J1.p2', 'U1.p1');
    lab.wire('U1.p1', 'U1.p2');
    lab.wire('U1.p3', 'R1.p1');
    lab.wire('R1.p2', 'Q1.p2');
    lab.wire('R2.p2', 'D1.p2');
    lab.wire('D1.p1', 'Q1.p1');
    // Inputs of the three unused gates and the spare pin of the header are tied to ground.
    for (const pin of ['U1.p4', 'U1.p5', 'U1.p9', 'U1.p10', 'U1.p12', 'U1.p13', 'J1.p4']) lab.wire('J1.p3', pin);
    bench = createEdaBench(lab);
  });
  afterAll(() => bench.dispose());

  it('draws the circuit with the nets of the project', () => {
    const project = bench.project();
    expect(bench.notices).toEqual([]);
    expect(project.components.map((component) => component.reference).sort()).toEqual(['C1', 'D1', 'J1', 'Q1', 'R1', 'R2', 'U1']);
    const sheet = project.schematic.sheets[0];
    expect(sheet?.symbols).toHaveLength(7);
    // Same nets as the bench: supply, ground and the five signal nets.
    expect(project.nets).toHaveLength(lab.project.nets.length);
    expect(lab.sameNet('J1.p1', 'U1.p14')).toBe(true);
    expect(lab.sameNet('Q1.p2', 'R1.p2')).toBe(true);
    expect(lab.sameNet('Q1.p1', 'Q1.p3')).toBe(false);
    // The values of the two resistors are printed the way a schematic prints them.
    expect(project.components.find((component) => component.reference === 'R1')?.value).toBe('10 kΩ');
    expect(project.components.find((component) => component.reference === 'R2')?.value).toBe('330 Ω');
  });

  it('passes the electrical rule check', () => {
    const erc = bench.service.runErc();
    expect(erc).not.toBeNull();
    const errors = (erc?.violations ?? []).filter((violation) => violation.severity === 'error');
    // No open input, no pin without a pad, no unknown footprint, no conflict of outputs.
    expect(errors.map((violation) => `${violation.ruleId}: ${violation.message}`)).toEqual([]);
    expect(erc?.errorCount).toBe(0);
    const rules = new Set((erc?.violations ?? []).map((violation) => violation.ruleId));
    expect(rules.has('ERC_FOOTPRINT_PIN_MISMATCH')).toBe(false);
    expect(rules.has('ERC_UNKNOWN_FOOTPRINT')).toBe(false);
    expect(rules.has('ERC_MISSING_FOOTPRINT')).toBe(false);
  });

  it('transfers every part to the board with the footprint its package declares', () => {
    bench.module.dispatch(setBoardRectangle(bench.project(), 0, 0, BOARD.width, BOARD.height));
    const plan = bench.module.computeSyncPlan();
    const added = plan.changes.filter((change) => change.type === 'add_footprint').map((change) => (change.type === 'add_footprint' ? `${change.reference}:${change.footprintId}` : ''));
    // Land patterns of the PCB editor for the standard packages; the chip LED and the TO-92 get
    // the ones the package brings (their identifiers end in a hash of the geometry).
    expect(LED_FOOTPRINT).toMatch(/^ntc\.fp\.1206\.[0-9a-f]{8}$/);
    expect(TO92_FOOTPRINT).toMatch(/^ntc\.fp\.to-92\.[0-9a-f]{8}$/);
    expect(added.sort()).toEqual(['C1:c_disc_p5.08', `D1:${LED_FOOTPRINT}`, 'J1:pinheader_1x04', `Q1:${TO92_FOOTPRINT}`, 'R1:r_axial_p10.16', 'R2:r_axial_p10.16', 'U1:soic14']);
    expect(plan.pendingDecisions).toBe(0);
    bench.module.applySyncPlan(plan);
    // Only the land patterns this board uses were registered with the editors.
    const generated = bench.module.footprints.list().filter((footprint) => footprint.id.startsWith('ntc.fp.'));
    expect(generated.map((footprint) => footprint.id).sort()).toEqual([LED_FOOTPRINT, TO92_FOOTPRINT].sort());

    const placements: Record<string, { x: number; y: number; rotation: number }> = {
      J1: { x: 8, y: 20, rotation: 90 },
      C1: { x: 18, y: 8, rotation: 0 },
      U1: { x: 24, y: 22, rotation: 0 },
      R1: { x: 40, y: 12, rotation: 0 },
      Q1: { x: 44, y: 24, rotation: 0 },
      R2: { x: 40, y: 34, rotation: 0 },
      D1: { x: 54, y: 30, rotation: 0 },
    };
    for (const [reference, placement] of Object.entries(placements)) {
      const project = bench.project();
      const footprint = project.pcb.footprints.find((entry) => entry.componentId === bench.componentId(reference));
      expect(footprint, reference).toBeDefined();
      bench.module.dispatch(setFootprintPlacement(project, bench.module.pcbContext(), { id: footprint?.id ?? '', changes: placement }).command);
    }
    expect(bench.project().pcb.footprints).toHaveLength(7);
    expect(bench.notices).toEqual([]);
  });

  it('routes every connection and passes the design rule check', async () => {
    const netIds = new Set(lab.project.nets.map((net) => net.id));
    const ratsnest = bench.module.getRatsnest();
    expect(ratsnest.length).toBeGreaterThanOrEqual(10);
    for (const line of ratsnest) expect(netIds.has(line.netId)).toBe(true);

    const routed = await bench.module.autoRoute({}).promise;
    expect(routed.stats.failedCount).toBe(0);
    expect(routed.stats.routedCount).toBe(ratsnest.length);
    bench.module.applyAutoroute(routed);
    expect(bench.module.getRatsnest()).toHaveLength(0);

    const drc = await bench.service.runDrc();
    expect((drc?.violations ?? []).filter((violation) => violation.severity === 'error').map((violation) => `${violation.ruleId}: ${violation.message}`)).toEqual([]);
    expect(drc?.errorCount).toBe(0);
    expect(drc?.unroutedCount).toBe(0);
  });

  it('exports files independent parsers accept and does not call the board ready for production', async () => {
    const pack = (await bench.service.exportManufacturing({ creationDate: '2026-12-03T00:00:00Z', zip: true })) as ManufacturingPackage;
    expect(pack.report.validation.allFilesPassed).toBe(true);
    expect(pack.report.routing.unroutedConnections).toBe(0);
    expect(pack.report.designRules.errors).toBe(0);
    expect(pack.report.board).toMatchObject({ widthMm: BOARD.width, heightMm: BOARD.height });
    // Land patterns generated from a 3D model are listed as unverified and block the "ready" status.
    expect(pack.report.footprints.unverified).toEqual(expect.arrayContaining([LED_FOOTPRINT, TO92_FOOTPRINT]));
    expect(pack.report.status).toBe('blocked');
    expect(pack.report.blockers.join(' ')).toMatch(/ntc\.fp\.to-92/);

    const fabrication = pack.files.filter((file) => file.kind === 'gerber' || file.kind === 'drill');
    expect(fabrication.length).toBeGreaterThanOrEqual(8);
    for (const file of fabrication) {
      const own = file.kind === 'drill' ? verifyExcellon(file.content) : verifyGerber(file.content);
      expect(own.errors, file.name).toEqual([]);
      const parser = gerberParser({ filetype: file.kind === 'drill' ? 'drill' : 'gerber' });
      const warnings: string[] = [];
      parser.on('warning', (warning) => {
        if (!/was not recognized and was ignored|zero suppression missing/.test(warning.message)) warnings.push(`${file.name}:${warning.line} ${warning.message}`);
      });
      const commands = parser.parseSync(file.content);
      expect(warnings).toEqual([]);
      expect(commands[commands.length - 1]).toMatchObject({ type: 'done' });
    }

    const bom = pack.files.find((file) => file.kind === 'bom')?.content ?? '';
    for (const reference of ['J1', 'U1', 'Q1', 'R1', 'R2', 'D1', 'C1']) expect(bom).toContain(reference);
    expect(bom).toContain('10 kΩ');
    // Seven parts: the gate and the LED are surface mounted, the rest goes through the board.
    expect(pack.report.components).toMatchObject({ placed: 7, throughHole: 5, smd: 2 });
    // Drill hits: header 4, capacitor 2, two resistors 4, transistor 3, and the vias of the routing.
    expect(pack.report.drill.platedHoles).toBe(13 + bench.project().pcb.vias.length);
  });

  it('keeps the board through save and reopen', async () => {
    const { serializeProject, loadProjectFromText } = await import('@notreda/core/src/core/project/serialization');
    const text = serializeProject(lab.project, { appVersion: '0.0.0-test' });
    // The project carries the definitions of the parts it uses: it opens where the package is not installed.
    const core = await loadLibrary();
    const elsewhere = loadProjectFromText(text, { resolver: core.resolver });
    expect(elsewhere.report.errorCount).toBe(0);
    expect(elsewhere.project.components).toHaveLength(7);

    const reopened = loadProjectFromText(text, { resolver: lab.library.resolver });
    expect(reopened.report.errorCount).toBe(0);
    const before = bench.project();
    lab.session.load(reopened.project);
    const after = bench.project();
    expect(JSON.stringify(after.pcb)).toBe(JSON.stringify(before.pcb));
    expect(bench.module.computeSyncPlan().upToDate).toBe(true);
    expect(bench.notices).toEqual([]);
  });
});
