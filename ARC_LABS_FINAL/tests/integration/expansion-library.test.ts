/**
 * The expansion packages of the component library as the application loads them: the prebuilt
 * definition chunks of `assets/expansions`, read with the application's own loader, checked the
 * way the shell checks every definition before it reaches the interface.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { readLibraryExtension, readPcbSchematicExtension, readSimulationExtension } from '@notreda/components';
import { validateAgainstSchema } from '@notreda/core/src/core/validation/jsonSchemaValidator';
import { ASSET_PATH_PATTERN, COMPONENT_CATEGORY_IDS, schemaFor, type ComponentDefinition } from '@notreda/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { CAPABILITY_IDS, describeCapabilities } from '../../apps/desktop/src/integration/components/capabilities';
import { EXPANSION_INDEX_ASSET_PATH, loadExpansions, readExpansionIndex } from '../../apps/desktop/src/integration/components/expansions';
import { assetRoot, loadFullLibrary, loadLibrary, readAsset, type TestLibrary } from '../support/library';

const PACKAGE_ID = 'notreda.component-0.1.0';

describe('expansion packages of the component library', () => {
  let core: TestLibrary;
  let library: TestLibrary;
  let expansion: ComponentDefinition[];
  beforeAll(async () => {
    core = await loadLibrary();
    library = await loadFullLibrary();
    expansion = [...library.definitions.values()].filter((definition) => !core.definitions.has(definition.id));
  });

  it('adds the components of the package to the hundred of the core library', () => {
    expect(core.definitions.size).toBe(103);
    expect(library.definitions.size).toBe(1793);
    expect(expansion).toHaveLength(1690);
    expect(library.packages.map((entry) => `${entry.packageId}:${entry.components}`)).toEqual([`${PACKAGE_ID}:1690`]);
    expect(library.packages[0]?.chunks.reduce((sum, chunk) => sum + chunk.components, 0)).toBe(1690);
    expect(library.footprints.size).toBe(389);
    // What the package itself says about its technical data is carried into the application.
    expect(library.packages[0]?.technicalStatus).toEqual({ pending_review: 1690 });
    // The core library is untouched: the same objects, the same hundred identifiers.
    for (const [id, definition] of core.definitions) expect(library.definitions.get(id)).toBe(definition);
  });

  it('delivers only definitions the shared contract accepts', () => {
    const schema = schemaFor('ComponentDefinition');
    const assetPath = new RegExp(ASSET_PATH_PATTERN, 'u');
    const rejected: string[] = [];
    for (const definition of expansion) {
      // The checks of the shell (renderer/app/services, refreshLibrary), one by one.
      const plain = JSON.parse(JSON.stringify(definition)) as ComponentDefinition;
      const verdict = validateAgainstSchema(schema, plain, { maxIssues: 3 });
      if (!verdict.valid) rejected.push(`${definition.id}: ${verdict.issues.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`);
      if (new Set(plain.pins.map((pin) => pin.id)).size !== plain.pins.length) rejected.push(`${definition.id}: duplicate pin identifier`);
      for (const asset of Object.values(plain.assets)) {
        if (typeof asset === 'string' && !assetPath.test(asset)) rejected.push(`${definition.id}: asset path ${asset}`);
      }
    }
    expect(rejected).toEqual([]);
  });

  it('names models and pictures that are files of the asset folder', () => {
    const missing: string[] = [];
    for (const definition of expansion) {
      for (const kind of ['model', 'thumbnail', 'footprint'] as const) {
        const asset = definition.assets[kind];
        if (kind !== 'footprint' && !asset) missing.push(`${definition.id}: no ${kind}`);
        if (asset && !existsSync(path.join(assetRoot, asset))) missing.push(`${definition.id}: ${asset}`);
      }
      expect(definition.assets.model, definition.id).toMatch(/^expansions\/notreda-component-0\.1\.0\/models\/.+\.glb$/);
      expect(definition.assets.thumbnail, definition.id).toMatch(/^expansions\/notreda-component-0\.1\.0\/thumbnails\/.+\.webp$/);
    }
    expect(missing).toEqual([]);
  });

  it('files every component under a category of the panel and a group of its package', () => {
    const byCategory: Record<string, number> = {};
    const groups = new Map<string, Set<string>>();
    for (const definition of expansion) {
      byCategory[definition.category] = (byCategory[definition.category] ?? 0) + 1;
      const group = readLibraryExtension(definition)?.group;
      expect(group, definition.id).toBeDefined();
      expect(group?.name.tr.length ?? 0, definition.id).toBeGreaterThan(2);
      const names = groups.get(`${definition.category}/${group?.id}`) ?? new Set<string>();
      names.add(group?.name.tr ?? '');
      groups.set(`${definition.category}/${group?.id}`, names);
      // Turkish is the language of the interface: every component has a Turkish name and description.
      expect(definition.name.tr.length, definition.id).toBeGreaterThan(2);
      expect(definition.description?.tr.length ?? 0, definition.id).toBeGreaterThan(10);
    }
    expect(Object.keys(byCategory).every((category) => (COMPONENT_CATEGORY_IDS as readonly string[]).includes(category))).toBe(true);
    expect(byCategory).toEqual({
      basic: 101,
      breadboards: 4,
      capacitors: 55,
      diodes: 115,
      displays: 26,
      instruments: 18,
      'integrated-circuits': 700,
      microcontrollers: 92,
      motors: 25,
      'power-sources': 30,
      resistors: 39,
      sensors: 96,
      transistors: 294,
      wires: 95,
    });
    // A group identifier stands for one name inside a category.
    for (const [key, names] of groups) expect([...names], key).toHaveLength(1);
    expect(groups.size).toBeGreaterThan(150);
  });

  it('says honestly what each component can be used for', () => {
    const tally: Record<string, Record<string, number>> = {};
    for (const definition of expansion) {
      const extension = readLibraryExtension(definition);
      // The package marks all of its technical data as not reviewed; the application passes that on.
      expect(extension?.validation.pinMapping, definition.id).toBe('requires-validation');
      const capabilities = describeCapabilities(library.support.get(definition.id), extension?.role ?? 'part', { pinDataUnverified: true });
      expect(capabilities.map((entry) => entry.id), definition.id).toEqual([...CAPABILITY_IDS]);
      for (const entry of capabilities) {
        tally[entry.id] ??= {};
        (tally[entry.id] as Record<string, number>)[entry.note] = ((tally[entry.id] as Record<string, number>)[entry.note] ?? 0) + 1;
      }
    }
    expect(tally).toEqual({
      // The models match their metadata; the note says that the dimensions were not compared with the makers' documents.
      model3d: { model3dDataUnverified: 1690 },
      // 1088 parts are simulated by the model of their family with the values the package gives - never
      // shown as validated, because nobody has reviewed those values; 5 by a part-specific model whose
      // values come from the manufacturer's datasheet (L293D, L298N, L79xx, L79Lxx, LM337); 112
      // connectors and holders only connect; 485 parts have no model and say so
      // (tests/integration/expansion-simulation.test.ts).
      simulation: { simulationDataUnverified: 1088, simulationDatasheetModel: 5, simulationConnectivity: 112, simulationNone: 485 },
      // A drawn generic symbol or a generated block - never "verified", because the pin functions are not.
      schematic: { schematicPinsUnverified: 536, schematicBlockPinsUnverified: 1142, schematicPrototyping: 12 },
      // 739 verified land patterns of the package, 106 rows of wire pads for parts that stay off the
      // board, 833 land patterns nobody compared with a drawing (769 of them generated from the models).
      pcb: { pcbPinsUnverified: 739, pcbCompatible: 106, pcbUnverified: 833, pcbPrototyping: 12 },
    });
  });

  it('binds a symbol role and a footprint to every part and none to the twelve aids', () => {
    const aids: string[] = [];
    let withFootprint = 0;
    const simulated: Record<string, number> = {};
    for (const definition of expansion) {
      const eda = readPcbSchematicExtension(definition);
      expect(eda, definition.id).not.toBeNull();
      const simulation = readSimulationExtension(definition);
      if (eda?.role === 'prototyping') {
        aids.push(definition.id);
        expect(eda.footprintId, definition.id).toBeUndefined();
        expect(eda.symbolId, definition.id).toBeUndefined();
        continue;
      }
      // Pin numbers of the part on symbol and pads.
      expect(eda?.numbering, definition.id).toBe('part');
      expect(eda?.footprintId, definition.id).toBeDefined();
      // A part is simulated by its family model, is a plain conductor, or has no model at all.
      const kind = simulation?.kind ?? 'none';
      simulated[kind] = (simulated[kind] ?? 0) + 1;
      withFootprint += 1;
    }
    expect(withFootprint).toBe(1678);
    expect(simulated).toEqual({ model: 1093, connectivity: 101, none: 484 });
    // Heat sinks and a soldering station have no pins; perforated boards, a jumper cap and wire
    // splices only connect what is plugged into them.
    expect(aids.sort()).toEqual([
      'ntc.con.heatsink-to-220-20x15x10',
      'ntc.con.heatsink-to-220-25x23x16',
      'ntc.con.heatsink-to-247-50x45x18',
      'ntc.con.jumper-shunt-2_54',
      'ntc.con.wago-221-412',
      'ntc.con.wago-221-413',
      'ntc.con.wago-221-415',
      'ntc.lab.fx-888d',
      'ntc.lab.perfboard-2x8-cm',
      'ntc.lab.perfboard-3x7-cm',
      'ntc.lab.perfboard-4x6-cm',
      'ntc.lab.perfboard-5x7-cm',
    ]);
  });
});

describe('loader of the expansion packages', () => {
  it('reads the index the build wrote', async () => {
    const problems: string[] = [];
    const packages = readExpansionIndex(await readAsset(EXPANSION_INDEX_ASSET_PATH), problems);
    expect(problems).toEqual([]);
    expect(packages).toHaveLength(1);
    expect(packages[0]?.chunks.every((chunk) => /^expansions\/notreda-component-0\.1\.0\/definitions\/\d{3}\.json$/.test(chunk.file))).toBe(true);
  });

  it('refuses an index that names files outside the folder of its package', () => {
    const entry = { packageId: 'x', folder: 'pack', name: 'X', version: '1', components: 1, footprints: { file: 'expansions/pack/footprints.json', count: 0 }, chunks: [{ file: 'expansions/pack/definitions/000.json', components: 1 }] };
    expect(readExpansionIndex({ packages: [entry] })).toHaveLength(1);
    for (const broken of [
      { ...entry, chunks: [{ file: 'expansions/other/definitions/000.json', components: 1 }] },
      { ...entry, chunks: [{ file: 'expansions/pack/definitions/../../../secret.json', components: 1 }] },
      { ...entry, chunks: [{ file: 'https://example.org/000.json', components: 1 }] },
      { ...entry, footprints: { file: 'catalog/COMPONENT_CATALOG.json', count: 0 } },
      { ...entry, folder: '..' },
      { ...entry, folder: 'a/b' },
    ]) {
      const problems: string[] = [];
      expect(readExpansionIndex({ packages: [broken] }, problems)).toEqual([]);
      expect(problems).toHaveLength(1);
    }
    expect(readExpansionIndex({ nothing: true })).toEqual([]);
    expect(readExpansionIndex(null)).toEqual([]);
  });

  it('delivers what it can read and reports the rest', async () => {
    const index = (await readAsset(EXPANSION_INDEX_ASSET_PATH)) as { packages: { chunks: { file: string }[] }[] };
    const lost = index.packages[0]?.chunks[3]?.file as string;
    const foreign = index.packages[0]?.chunks[5]?.file as string;
    const loaded = await loadExpansions(async (assetPath) => {
      if (assetPath === lost) throw new Error('HTTP 404');
      if (assetPath === foreign) return { packageId: 'someone-else', definitions: [{ id: 'intruder' }] };
      return readAsset(assetPath);
    });
    expect(loaded.problems).toHaveLength(2);
    expect(loaded.problems[0]).toContain(lost);
    expect(loaded.problems[1]).toContain(foreign);
    expect(loaded.definitions).toHaveLength(1690 - 240);
    expect(loaded.definitions.some((definition) => definition.id === 'intruder')).toBe(false);
    // Without an index there are no expansion packages: the caller decides what that means.
    await expect(loadExpansions(async () => Promise.reject(new Error('HTTP 404')))).rejects.toThrow('HTTP 404');
  });
});
