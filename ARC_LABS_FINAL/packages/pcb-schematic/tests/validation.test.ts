import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { adaptProjectSnapshot, resolvePinId } from '../src/integration/adapters';
import { createEmptyProject } from '../src/pcb/model';
import { applyCommand } from '../src/shared/applyCommand';
import { batch, commandScope, flattenCommand, isEmptyCommand, type EditCommand } from '../src/shared/commands';
import { ModuleError } from '../src/shared/errors';
import { createSequentialIdGenerator, hashString, isValidId, randomIdGenerator, stableStringify } from '../src/shared/ids';
import { LIMITS } from '../src/shared/limits';
import type { Project } from '../src/shared/types';
import { parseProjectJson, serializeProject, validateProject } from '../src/shared/validate';
import { createDefaultSymbolLibrary, validateSymbolDefinition } from '../src/symbols/registry';
import type { SymbolDefinition } from '../src/symbols/types';
import { EXAMPLES } from '../scripts/examples/definitions';
import { ledCircuit, readJson, ROOT } from './helpers';

const ajv = new Ajv2020({ allErrors: true, strict: false });
type SchemaCheck = ((data: unknown) => boolean) & { errors?: unknown };
const compiledSchemas = new Map<string, SchemaCheck>();
/** Compiles each schema file once: every file has a unique `$id` that Ajv refuses to register twice. */
function schema(name: string): SchemaCheck {
  let compiled = compiledSchemas.get(name);
  if (!compiled) {
    compiled = ajv.compile(readJson<object>(`contracts/${name}`)) as unknown as SchemaCheck;
    compiledSchemas.set(name, compiled);
  }
  return compiled;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('project documents', () => {
  it('accepts an empty project and every example project', async () => {
    expect(validateProject(createEmptyProject(createSequentialIdGenerator('v')))).toMatchObject({ ok: true, issues: [] });
    for (const example of EXAMPLES) {
      const { builder } = await example.build();
      const result = validateProject(JSON.parse(serializeProject(builder.project)));
      expect(result.issues, example.id).toEqual([]);
    }
  });

  it('round-trips through JSON without any change', () => {
    const project = ledCircuit().project;
    const text = serializeProject(project);
    const parsed = parseProjectJson(text);
    expect(parsed.ok).toBe(true);
    expect(parsed.value).toEqual(project);
    expect(serializeProject(parsed.value!)).toBe(text);
    expect(text.endsWith('\n')).toBe(true);
    expect(Buffer.from(text, 'utf8').toString('utf8')).toBe(text);
  });

  it('keeps Turkish text intact (UTF-8)', () => {
    const b = ledCircuit();
    b.apply(batch('Ad', [{ type: 'project.rename', name: 'Şemam – Güç Kaynağı İçin Öğütücü' }]));
    const parsed = parseProjectJson(serializeProject(b.project));
    expect(parsed.value?.name).toBe('Şemam – Güç Kaynağı İçin Öğütücü');
  });

  it('rejects malformed documents with the path of each problem and never throws', () => {
    const good = ledCircuit().project;
    const cases: Array<[string, (draft: Record<string, any>) => void, RegExp]> = [
      ['wrong schema version', (draft) => { draft.schemaVersion = '2.0.0'; }, /schemaVersion/],
      ['components is not an array', (draft) => { draft.components = 'x'; }, /components/],
      ['duplicate component ids', (draft) => { draft.components[1].id = draft.components[0].id; }, /components/],
      ['component without definition', (draft) => { delete draft.components[0].definitionId; }, /components\[0\]\.definitionId/],
      ['net pin without component', (draft) => { draft.nets[0].pins[0] = { pinId: '1' }; }, /nets\[0\]\.pins\[0\]/],
      ['unknown net kind', (draft) => { draft.nets[0].kind = 'analog'; }, /nets\[0\]\.kind/],
      ['symbol rotation not a multiple of 90', (draft) => { draft.schematic.sheets[0].symbols[0].rotation = 45; }, /rotation/],
      ['symbol position is not a number', (draft) => { draft.schematic.sheets[0].symbols[0].x = '12'; }, /symbols\[0\]/],
      ['wire end of unknown kind', (draft) => { draft.schematic.sheets[0].wires[0].start = { kind: 'teleport' }; }, /wires\[0\]/],
      ['infinite coordinate', (draft) => { draft.pcb.footprints[0].x = 1e300; }, /footprints\[0\]/],
      ['NaN coordinate', (draft) => { draft.pcb.board.outline[0].x = null; }, /outline/],
      ['unknown copper layer', (draft) => { draft.pcb.stackup.copperLayers = ['top_copper', 'middle']; }, /stackup/],
      ['negative track width', (draft) => { draft.pcb.tracks = [{ id: 't1', netId: 'n', layer: 'top_copper', width: -1, x1: 0, y1: 0, x2: 1, y2: 1 }]; }, /tracks\[0\]/],
      ['zero design rule', (draft) => { draft.pcb.rules.minClearance = 0; }, /rules/],
      ['missing pcb', (draft) => { delete draft.pcb; }, /pcb/],
      ['missing schematic sheets', (draft) => { draft.schematic.sheets = []; }, /sheets/],
    ];
    for (const [name, mutate, path] of cases) {
      const draft = clone(good) as unknown as Record<string, any>;
      mutate(draft);
      const result = validateProject(draft);
      expect(result.ok, name).toBe(false);
      expect(result.issues.length, name).toBeGreaterThan(0);
      expect(result.issues.map((issue) => issue.path).join(' '), name).toMatch(path);
    }
    for (const value of [null, undefined, 42, 'project', [], () => 1]) {
      expect(validateProject(value).ok).toBe(false);
    }
  });

  it('rejects broken JSON text, oversized documents and prototype pollution attempts', () => {
    expect(parseProjectJson('{"schemaVersion": "1.0.0", ').ok).toBe(false);
    expect(parseProjectJson('').ok).toBe(false);
    expect(parseProjectJson(42 as unknown as string).ok).toBe(false);
    const huge = { length: LIMITS.maxDocumentChars + 1 } as unknown as string;
    expect(parseProjectJson(typeof huge === 'string' ? huge : ' '.repeat(10)).ok).toBe(false);
    const polluted = parseProjectJson('{"__proto__": {"polluted": true}, "schemaVersion": "1.0.0"}');
    expect(polluted.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('enforces size limits', () => {
    const good = ledCircuit().project;
    const draft = clone(good) as unknown as Record<string, any>;
    draft.name = 'x'.repeat(LIMITS.maxTextLength + 1);
    expect(validateProject(draft).ok).toBe(false);
    const manyPoints = clone(good) as unknown as Record<string, any>;
    manyPoints.pcb.board.outline = Array.from({ length: LIMITS.maxOutlinePoints + 1 }, (_value, index) => ({ x: index, y: 0 }));
    expect(validateProject(manyPoints).ok).toBe(false);
  });
});

describe('JSON schemas in /contracts', () => {
  it('accept every example project, schematic and PCB document', () => {
    const validateProjectSchema = schema('project.schema.json');
    const validateSchematic = schema('schematic.schema.json');
    const validatePcb = schema('pcb.schema.json');
    const examples = readdirSync(join(ROOT, 'examples')).filter((name) => existsSync(join(ROOT, 'examples', name, 'project.json')));
    expect(examples.length).toBe(EXAMPLES.length);
    for (const name of examples) {
      const project = readJson<Project>(`examples/${name}/project.json`);
      expect(validateProjectSchema(project), `${name}: ${ajv.errorsText(validateProjectSchema.errors as never)}`).toBe(true);
      expect(validateSchematic(project.schematic), name).toBe(true);
      expect(validatePcb(project.pcb), name).toBe(true);
      expect(validateProject(project).ok, name).toBe(true);
    }
  });

  it('agree with the built-in validator on invalid documents', () => {
    const validateProjectSchema = schema('project.schema.json');
    const good = ledCircuit().project;
    const mutations: Array<(draft: Record<string, any>) => void> = [
      (draft) => { draft.schemaVersion = '0.9.0'; },
      (draft) => { draft.components = {}; },
      (draft) => { draft.schematic.sheets[0].symbols[0].rotation = 30; },
      (draft) => { draft.schematic.sheets[0].wires[0].end = { kind: 'pin' }; },
      (draft) => { draft.pcb.stackup.copperLayers = ['copper']; },
      (draft) => { draft.pcb.footprints[0].side = 'left'; },
      (draft) => { draft.pcb.rules.minTrackWidth = -0.2; },
      (draft) => { delete draft.pcb.board; },
      (draft) => { draft.nets[0].pins = [{ componentId: 5, pinId: '1' }]; },
    ];
    for (const [index, mutate] of mutations.entries()) {
      const draft = clone(good) as unknown as Record<string, any>;
      mutate(draft);
      expect(validateProjectSchema(draft), `mutation ${index} passes the schema`).toBe(false);
      expect(validateProject(draft).ok, `mutation ${index} passes the validator`).toBe(false);
    }
  });

  it('accept every exported symbol and footprint definition in /assets', () => {
    const validateSymbol = schema('symbol.schema.json');
    const validateFootprint = schema('footprint.schema.json');
    const symbolIndex = readJson<Array<{ id: string; file: string }>>('assets/symbols/index.json');
    const footprintIndex = readJson<Array<{ id: string; file: string }>>('assets/footprints/index.json');
    const library = createDefaultSymbolLibrary();
    expect(symbolIndex.length).toBe(library.listSymbols().length);
    for (const entry of symbolIndex) {
      const definition = readJson<SymbolDefinition>(`assets/symbols/${entry.file}`);
      expect(validateSymbol(definition), `${entry.id}: ${ajv.errorsText(validateSymbol.errors as never)}`).toBe(true);
      // The exported file is the definition the library uses.
      expect(definition).toEqual(JSON.parse(JSON.stringify(library.getSymbol(entry.id))));
    }
    expect(footprintIndex.length).toBeGreaterThanOrEqual(40);
    for (const entry of footprintIndex) {
      expect(validateFootprint(readJson(`assets/footprints/${entry.file}`)), `${entry.id}: ${ajv.errorsText(validateFootprint.errors as never)}`).toBe(true);
    }
  });

  it('reject malformed symbol definitions (schema and validator)', () => {
    const validateSymbol = schema('symbol.schema.json');
    const good = clone(createDefaultSymbolLibrary().getSymbol('ne555')!) as unknown as Record<string, any>;
    const mutations: Array<(draft: Record<string, any>) => void> = [
      (draft) => { draft.id = ''; },
      (draft) => { draft.units = []; },
      (draft) => { draft.units[0].pins[0].electricalType = 'magic'; },
      (draft) => { draft.units[0].pins[0].side = 'north'; },
      (draft) => { draft.units[0].pins[0].x = 'left'; },
      (draft) => { draft.units[0].graphics[0] = { type: 'spline' }; },
      (draft) => { delete draft.name.tr; },
      (draft) => { draft.verification.status = 'trusted'; },
    ];
    for (const [index, mutate] of mutations.entries()) {
      const draft = clone(good);
      mutate(draft);
      expect(validateSymbol(draft), `mutation ${index} passes the schema`).toBe(false);
      expect(validateSymbolDefinition(draft as unknown as SymbolDefinition).length, `mutation ${index} passes the validator`).toBeGreaterThan(0);
    }
    expect(() => createDefaultSymbolLibrary().registerSymbol({ ...(good as unknown as SymbolDefinition), units: [] })).toThrowError(/Invalid symbol/);
  });

  it('describe routing data and export settings', () => {
    const validateRouting = schema('routing.schema.json');
    const validateSettings = schema('export-settings.schema.json');
    expect(validateRouting({ netIds: ['n1'], gridMm: 0.254, allowVias: true, layers: ['top_copper'] })).toBe(true);
    expect(validateRouting({ gridMm: -1 })).toBe(false);
    expect(validateSettings({ naming: 'protel', origin: 'board_bottom_left', zip: true, userReviewConfirmed: false })).toBe(true);
    expect(validateSettings({ naming: 'kicad' })).toBe(false);
    expect(validateSettings({ outputDirectory: 'C:/' })).toBe(false);
  });

  it('validate a real autorouter result', async () => {
    const validateRouting = schema('routing.schema.json');
    const b = ledCircuit();
    const result = await b.autoroute();
    expect(validateRouting(JSON.parse(JSON.stringify(result))), ajv.errorsText(validateRouting.errors as never)).toBe(true);
  });
});

describe('adapters for foreign snapshots', () => {
  const library = createDefaultSymbolLibrary();

  it('creates missing documents and reports what it assumed', () => {
    const adapted = adaptProjectSnapshot({ id: 'p1', name: 'Dış proje', components: [], nets: [] }, library, createSequentialIdGenerator('a'));
    expect(adapted.project).not.toBeNull();
    expect(adapted.project!.schematic.sheets).toHaveLength(1);
    expect(adapted.project!.pcb.board.outline.length).toBeGreaterThanOrEqual(3);
    expect(adapted.notes.length).toBeGreaterThan(0);
  });

  it('maps pin numbers and names of other modules to pin ids', () => {
    const definition = library.getComponentDefinition('ne555')!;
    expect(resolvePinId(definition, 'TRIG')).toBe('TRIG');
    expect(resolvePinId(definition, '2')).toBe('TRIG');
    expect(resolvePinId(definition, 'trig')).toBe('TRIG');
    expect(resolvePinId(definition, 'nope')).toBeNull();
    const snapshot = {
      schemaVersion: '1.0.0',
      id: 'p2',
      name: 'x',
      components: [{ id: 'u1', definitionId: 'ne555', reference: 'U1', value: 'NE555' }],
      nets: [{ id: 'n1', name: 'T', pins: [{ componentId: 'u1', pinId: '2' }, { componentId: 'u1', pinId: '6' }] }],
      wires: [],
      settings: { language: 'tr', units: 'mm' },
    };
    const adapted = adaptProjectSnapshot(snapshot, library, createSequentialIdGenerator('a'));
    expect(adapted.project!.nets[0]!.pins.map((pin) => pin.pinId)).toEqual(['TRIG', 'THR']);
    expect(adapted.notes.join(' ')).toMatch(/mapped/);
  });

  it('passes a complete snapshot through untouched and shares the branches of a repaired one', () => {
    const complete = ledCircuit('adapt').project;
    const frozen = JSON.stringify(complete);
    const same = adaptProjectSnapshot(complete, library);
    // Nothing to repair: the very same object comes back, so identity-keyed caches stay warm.
    expect(same.project).toBe(complete);
    expect(same.notes).toEqual([]);
    // One component without a value: only that component and the list are copied.
    const [first, ...others] = complete.components;
    const { value: _value, ...withoutValue } = first!;
    const incomplete = { ...complete, components: [withoutValue, ...others] };
    const repaired = adaptProjectSnapshot(incomplete, library);
    expect(repaired.project).not.toBe(incomplete);
    expect(repaired.project!.components[0]).toMatchObject({ id: first!.id, value: '' });
    expect(repaired.project!.components[1]).toBe(complete.components[1]);
    expect(repaired.project!.schematic).toBe(complete.schematic);
    expect(repaired.project!.pcb).toBe(complete.pcb);
    expect(repaired.project!.nets).toBe(complete.nets);
    expect(repaired.notes.join(' ')).toMatch(/1 component/);
    // The inputs themselves are never modified.
    expect(JSON.stringify(complete)).toBe(frozen);
    expect('value' in incomplete.components[0]!).toBe(false);
  });

  it('rejects snapshots that cannot be repaired', () => {
    for (const value of [null, 5, 'x', [], { schemaVersion: '9.9.9', id: 'p', name: 'n' }, { id: 'p', name: 'n', components: 'bad' }]) {
      const adapted = adaptProjectSnapshot(value, library);
      expect(adapted.project).toBeNull();
      expect(adapted.issues.length).toBeGreaterThan(0);
    }
  });
});

describe('identifiers and commands', () => {
  it('creates unique, valid identifiers', () => {
    const sequential = createSequentialIdGenerator('ns');
    expect([sequential('cmp'), sequential('cmp'), sequential('net')]).toEqual(['ns_cmp1', 'ns_cmp2', 'ns_net1']);
    const random = new Set(Array.from({ length: 2000 }, () => randomIdGenerator('cmp')));
    expect(random.size).toBe(2000);
    for (const id of [...random].slice(0, 20)) {
      expect(isValidId(id)).toBe(true);
    }
    // Path-like characters are legal in identifiers (identifiers are never used as file names);
    // whitespace, control characters, over-long and non-string values are not.
    for (const bad of ['', ' ', 'a b', 'tab\tbed', 'line\nbreak', 'x'.repeat(200), 5, null, undefined, {}]) {
      expect(isValidId(bad), String(bad)).toBe(false);
    }
  });

  it('hashes and serialises independently of key order', () => {
    expect(stableStringify({ b: 1, a: [2, { d: 4, c: 3 }] })).toBe(stableStringify({ a: [2, { c: 3, d: 4 }], b: 1 }));
    expect(hashString('abc')).toBe(hashString('abc'));
    expect(hashString('abc')).not.toBe(hashString('abd'));
  });

  it('returns an exact inverse for every command type', () => {
    const base = readJson<Project>('examples/two-layer-regulator/project.json');
    const sheet = base.schematic.sheets[0]!;
    const { pcb } = base;
    const square = (x: number, y: number) => [
      { x, y },
      { x: x + 2, y },
      { x: x + 2, y: y + 2 },
      { x, y: y + 2 },
    ];
    const commands: EditCommand[] = [
      { type: 'project.rename', name: 'Başka Ad' },
      { type: 'component.add', component: { id: 'extra_component', definitionId: 'resistor', reference: 'R99', value: '1k' }, index: 1 },
      { type: 'component.update', componentId: base.components[0]!.id, changes: { value: 'X', pcbPolicy: 'exclude' }, unset: ['footprintId'] },
      { type: 'nets.replace', nets: base.nets.slice(1) },
      {
        type: 'schematic.sheet.add',
        sheet: { id: 'extra_sheet', name: 'Sayfa 2', width: 297, height: 210, symbols: [], wires: [], junctions: [], labels: [], powerPorts: [], texts: [], noConnects: [] },
      },
      { type: 'schematic.sheet.update', sheetId: sheet.id, changes: { name: 'Ana Sayfa', width: 420 } },
      { type: 'schematic.settings.set', settings: { gridSize: 5, snapToGrid: false, showGrid: false } },
      { type: 'schematic.item.add', sheetId: sheet.id, kind: 'junction', item: { id: 'extra_junction', x: 10, y: 10 } },
      { type: 'schematic.item.add', sheetId: sheet.id, kind: 'text', item: { id: 'extra_text', text: 'not', x: 5, y: 5, size: 2.5, rotation: 0 }, index: 0 },
      { type: 'schematic.item.update', sheetId: sheet.id, kind: 'symbol', id: sheet.symbols[0]!.id, changes: { x: 12.5, rotation: 90, mirror: true } },
      { type: 'schematic.item.update', sheetId: sheet.id, kind: 'wire', id: sheet.wires[0]!.id, changes: { points: [{ x: 1, y: 2 }] } },
      { type: 'schematic.item.remove', sheetId: sheet.id, kind: 'wire', id: sheet.wires[1]!.id },
      { type: 'schematic.item.remove', sheetId: sheet.id, kind: 'port', id: sheet.powerPorts[0]!.id },
      { type: 'schematic.item.remove', sheetId: sheet.id, kind: 'label', id: sheet.labels[0]!.id },
      { type: 'schematic.sheet.remove', sheetId: 'extra_sheet' },
      { type: 'pcb.board.set', board: { ...pcb.board, thickness: 1, cutouts: [{ id: 'extra_cutout', points: square(20, 10) }] } },
      { type: 'pcb.rules.set', rules: { ...pcb.rules, minClearance: 0.25 } },
      { type: 'pcb.stackup.set', stackup: { copperLayers: ['top_copper'], copperThickness: 0.07 } },
      { type: 'pcb.sync.set', sync: { connectivityHash: 'abc' } },
      { type: 'pcb.sync.set', sync: null },
      { type: 'pcb.item.add', kind: 'graphic', item: { id: 'extra_graphic', layer: 'top_silk', x1: 1, y1: 1, x2: 5, y2: 1, width: 0.15 } },
      { type: 'pcb.item.add', kind: 'cutout', item: { id: 'extra_cutout_2', points: square(30, 20) } },
      { type: 'pcb.item.update', kind: 'footprint', id: pcb.footprints[0]!.id, changes: { x: 9, side: 'bottom', rotation: 45 } },
      { type: 'pcb.item.update', kind: 'track', id: pcb.tracks[0]!.id, changes: { width: 0.9 } },
      { type: 'pcb.item.update', kind: 'zone', id: pcb.zones[0]!.id, changes: { priority: 3 }, unset: ['fill'] },
      { type: 'pcb.item.remove', kind: 'via', id: pcb.vias[0]!.id },
      { type: 'pcb.item.remove', kind: 'hole', id: pcb.holes[0]!.id },
      { type: 'pcb.item.remove', kind: 'pcbText', id: pcb.texts[0]!.id },
      { type: 'pcb.item.remove', kind: 'footprint', id: pcb.footprints[1]!.id },
      { type: 'component.remove', componentId: 'extra_component' },
    ];
    // Every leaf command type of the contract is exercised.
    expect([...new Set(commands.map((command) => command.type))].sort()).toEqual(
      [
        'component.add',
        'component.remove',
        'component.update',
        'nets.replace',
        'pcb.board.set',
        'pcb.item.add',
        'pcb.item.remove',
        'pcb.item.update',
        'pcb.rules.set',
        'pcb.stackup.set',
        'pcb.sync.set',
        'project.rename',
        'schematic.item.add',
        'schematic.item.remove',
        'schematic.item.update',
        'schematic.settings.set',
        'schematic.sheet.add',
        'schematic.sheet.remove',
        'schematic.sheet.update',
      ].sort(),
    );
    const original = JSON.stringify(base);
    let current = base;
    const inverses: EditCommand[] = [];
    for (const command of commands) {
      const result = applyCommand(current, command);
      expect(result.project, command.type).not.toEqual(current);
      // The inverse of a single command restores the previous snapshot exactly.
      expect(applyCommand(result.project, result.inverse).project, command.type).toEqual(current);
      inverses.unshift(result.inverse);
      current = result.project;
    }
    // Undoing everything in reverse order arrives at the original document, byte for byte.
    let rewound = current;
    for (const inverse of inverses) {
      rewound = applyCommand(rewound, inverse).project;
    }
    expect(JSON.stringify(rewound)).toBe(original);
    // The same holds for one (nested) batch and its single inverse.
    const all = applyCommand(base, batch('hepsi', [batch('ilk yarı', commands.slice(0, 15)), ...commands.slice(15)]));
    expect(JSON.stringify(all.project)).toBe(JSON.stringify(current));
    expect(JSON.stringify(applyCommand(all.project, all.inverse).project)).toBe(original);
    expect(JSON.stringify(base)).toBe(original);
  });

  it('classifies commands and refuses invalid ones without changing the project', () => {
    const project = ledCircuit().project;
    const rename = batch('Ad', [{ type: 'project.rename', name: 'Yeni' }]);
    expect(isEmptyCommand(batch('boş', []))).toBe(true);
    expect(isEmptyCommand(rename)).toBe(false);
    expect(flattenCommand(batch('dış', [rename, rename]))).toHaveLength(2);
    expect(commandScope(batch('x', [{ type: 'pcb.rules.set', rules: project.pcb.rules }]))).toEqual({ schematic: false, pcb: true, connectivity: false });
    expect(commandScope(batch('x', [{ type: 'nets.replace', nets: [] }]))).toEqual({ schematic: false, pcb: false, connectivity: true });
    const before = JSON.stringify(project);
    const invalid = [
      { type: 'component.remove', componentId: 'does-not-exist' },
      { type: 'schematic.item.remove', sheetId: 'no-sheet', kind: 'wire', id: 'w' },
      { type: 'pcb.item.update', kind: 'track', id: 'missing', changes: { width: 1 } },
      { type: 'launch.missiles' },
    ];
    for (const command of invalid) {
      expect(() => applyCommand(project, command as never), JSON.stringify(command)).toThrowError(ModuleError);
    }
    expect(JSON.stringify(project)).toBe(before);
  });
});
