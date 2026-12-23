/**
 * Parça tabloları (src/expansions/devices): bacak eşleme kuralı, tabloların tutarlılığı ve göstergelerin yüzleri.
 *
 * Tablolar elle yazılır ve büyür; buradaki denetimler yeni bir satırın sessizce yanlış çalışmasını önler: hiçbir parçaya
 * uymayan satır, birbirini gölgeleyen satırlar, tanınmayan bacak adı, modelde olmayan malzeme.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { DEVICE_INPUTS, DEVICE_TABLES, displayFace, pinKey } from '../src/expansions/devices/index.js';
import type { DeviceRow } from '../src/expansions/devices/index.js';
import { deriveExpansionSimulation, EXPANSION_FILES, FamilyRuleError, type CatalogDocument, type ComponentDefinition, type FamilyModelInfo } from '../src/index.js';
import { loadExpansionPackages } from '../src/node.js';
import { PROJECT_ROOT } from './helpers.js';

const modelCatalog = JSON.parse(readFileSync(join(PROJECT_ROOT, '..', 'simulation', 'SIMULATION_MODEL_CATALOG.json'), 'utf8')) as { models: FamilyModelInfo[] };
const modelsById = new Map(modelCatalog.models.map((model) => [model.modelId, model] as const));
const models = (modelId: string): FamilyModelInfo | undefined => modelsById.get(modelId);

const definitions = new Map<string, ComponentDefinition>();
/** "ntc.dsc.6n136.dip-8" -> "6n136": tabloların baktığı ad. */
const slugOf = (id: string): string => id.split('.').slice(2, 3).join('');
const rows: { table: string; index: number; row: DeviceRow }[] = Object.entries(DEVICE_TABLES).flatMap(([table, list]) => list.map((row, index) => ({ table, index, row })));

beforeAll(async () => {
  const [plain] = await loadExpansionPackages(PROJECT_ROOT);
  if (!plain) throw new Error('genişleme paketi yok');
  const catalog = (await plain.loader.readJson(EXPANSION_FILES.catalog)) as CatalogDocument;
  for (const entry of catalog.components) definitions.set(entry.id, (await plain.loader.readJson(entry.assets.metadata)) as ComponentDefinition);
}, 120_000);

const partOf = (id: string): ComponentDefinition => {
  const definition = definitions.get(id);
  if (!definition) throw new Error(`${id} pakette yok`);
  return definition;
};
const derived = (definition: ComponentDefinition) => {
  const derivation = deriveExpansionSimulation(definition, models);
  if (derivation?.simulation.kind !== 'model') throw new Error(`${definition.id} bir modele bağlanmadı`);
  return { ...derivation, simulation: derivation.simulation };
};

describe('bacak adından anahtar', () => {
  it('model bacaklarının yazım kuralına çevirir: +, −, ~, ayraçlar ve birim işaretleri', () => {
    const cases: Record<string, string> = {
      VCC: 'vcc', 'IN+': 'inp', 'IN-': 'inn', 'IN\u2212': 'inn', '~RESET': 'nreset', '1,2EN': '1_2en', 'PB5/SCK': 'pb5_sck', '3.3V': '3_3v',
      '+12V': 'p12v', 'V+': 'vp', 'V\u03a9': 'vohm', 'V\u2126': 'vohm', '\u00b5A': 'ua', ' GND ': 'gnd', 'A0 (SDA)': 'a0_sda',
    };
    for (const [name, key] of Object.entries(cases)) expect(pinKey(name), name).toBe(key);
  });
});

describe('parça tabloları', () => {
  it('her satır var olan bir modele gider ve pakette en az bir parçaya uyar', () => {
    const slugs = [...new Set([...definitions.keys()].map(slugOf))];
    const problems: string[] = [];
    for (const { table, index, row } of rows) {
      const where = `${table}[${index}] ${String(row.match)}`;
      if (!models(row.model)) problems.push(`${where}: "${row.model}" modeli yok`);
      if (!slugs.some((slug) => row.match.test(slug))) problems.push(`${where}: hiçbir parçaya uymuyor`);
      if (row.match.global || row.match.sticky) problems.push(`${where}: g/y bayrağı taşıyan bir düzenli ifade her aramada kaldığı yerden sürer`);
      for (const input of Object.keys(row.inputs ?? {})) if (!DEVICE_INPUTS[input]) problems.push(`${where}: "${input}" girişi yok`);
    }
    expect(problems).toEqual([]);
  });

  it('bir parça tek bir satıra uyar: satırların sırası sonucu değiştirmez', () => {
    const problems: string[] = [];
    for (const slug of new Set([...definitions.keys()].map(slugOf))) {
      const matching = rows.filter(({ row }) => row.match.test(slug));
      if (matching.length > 1) problems.push(`${slug}: ${matching.map(({ table, index }) => `${table}[${index}]`).join(', ')}`);
    }
    expect(problems).toEqual([]);
  });

  it('girişlerin sınırları tutarlıdır ve başlangıç değeri sınırların içindedir', () => {
    const problems: string[] = [];
    for (const [id, input] of Object.entries(DEVICE_INPUTS)) {
      if (input.min !== undefined && input.max !== undefined && !(input.min < input.max)) problems.push(`${id}: ${input.min}..${input.max}`);
      if (!input.name.tr.trim() || !input.name.en.trim()) problems.push(`${id}: iki dilde adı yok`);
    }
    for (const { table, index, row } of rows) {
      for (const [id, start] of Object.entries(row.inputs ?? {})) {
        const input = DEVICE_INPUTS[id];
        if (!input) continue;
        const where = `${table}[${index}] ${id}=${String(start)}`;
        if (input.choices && !input.choices.includes(start)) problems.push(`${where}: seçeneklerde yok`);
        if (typeof start === 'number' && input.min !== undefined && start < input.min) problems.push(`${where}: en küçük değerin altında`);
        if (typeof start === 'number' && input.max !== undefined && start > input.max) problems.push(`${where}: en büyük değerin üstünde`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('modelin tanımadığı bacak derlemeyi durdurur ve iletide parçayı, bacağı, modeli söyler', () => {
    const part = structuredClone(partOf('ntc.ana.mcp3008.dip-16'));
    (part.pins[0] as { name: string }).name = 'BILINMEYEN';
    expect(() => deriveExpansionSimulation(part, models)).toThrow(FamilyRuleError);
    expect(() => deriveExpansionSimulation(part, models)).toThrow(/ntc\.ana\.mcp3008\.dip-16.*mcp3008.*BILINMEYEN.*bilinmeyen/s);
  });

  it('aynı model bacağına giden bacakları tek düğüm yapar; farklı adlı bacakları birleştirmez', () => {
    const groups: string[] = [];
    for (const [id, definition] of definitions) {
      const derivation = deriveExpansionSimulation(definition, models);
      for (const group of derivation?.joinedPins ?? []) {
        expect(new Set(group).size, id).toBe(group.length);
        const names = group.map((pin) => pinKey(definition.pins.find((candidate) => candidate.id === pin)?.name ?? '').replace(/_\d+$/, ''));
        groups.push(`${id}: ${[...new Set(names)].join('+')}`);
      }
    }
    // Toprak ve besleme bacakları birden çok olan kartlar ve tümdevreler.
    expect(groups.length).toBeGreaterThan(20);
    const board = partOf('ntc.mcu.esp32-devkit-v1');
    const grounds = board.pins.filter((pin) => /^GND/.test(pin.name)).map((pin) => pin.id);
    expect(grounds.length).toBeGreaterThan(1);
    expect(derived(board).joinedPins).toContainEqual(grounds);
  });

  it('sayısal seçenek listesini modele sayı olarak verir', () => {
    const numeric: string[] = [];
    for (const definition of definitions.values()) {
      const derivation = deriveExpansionSimulation(definition, models);
      if (derivation?.simulation.kind !== 'model') continue;
      for (const [parameter, transform] of Object.entries(derivation.simulation.transforms ?? {})) {
        if (transform !== 'number') continue;
        numeric.push(`${definition.id}.${parameter}`);
        const added = derivation.addedParameters.find((candidate) => candidate.id === parameter);
        for (const choice of added?.options ?? []) expect(Number.isFinite(Number(choice)), `${definition.id}.${parameter}: ${String(choice)}`).toBe(true);
      }
    }
    expect(numeric.length).toBeGreaterThan(0);
  });
});

describe('göstergelerin yüzleri', () => {
  it('her yüz modelin gerçekten taşıdığı bir malzemede ve parçanın sınırları içindedir', () => {
    const faces = [...definitions.values()].flatMap((definition) => {
      const face = displayFace(slugOf(definition.id));
      return face ? [{ definition, face }] : [];
    });
    expect(faces).toHaveLength(27);
    for (const { definition, face } of faces) {
      const id = definition.id;
      expect(definition.materials, id).toContain(face.material);
      const [width, height] = face.sizeMm;
      expect(width, id).toBeGreaterThan(0);
      expect(height, id).toBeGreaterThan(0);
      if (!face.digits) continue;
      // Haneler soldan sağa dizilir, üst üste binmez ve yüzün dışına taşmaz.
      const { left, size, colon } = face.digits;
      for (const [index, start] of left.entries()) {
        const next = left[index + 1];
        if (next !== undefined) expect(start + size[0], `${id}: ${index + 1}. hane`).toBeLessThanOrEqual(next + 1e-6);
        expect(start + size[0], `${id}: ${index + 1}. hane`).toBeLessThanOrEqual(width + 0.05);
      }
      expect(size[1], id).toBeLessThanOrEqual(height + 0.05);
      if (colon !== undefined) {
        expect(colon, id).toBeGreaterThan(0);
        expect(colon, id).toBeLessThan(width);
      }
    }
  });

  it('yüzü olan parça ekranı görüntü olarak bildirir ve ayrıca ışık veren malzeme bildirmez', () => {
    for (const definition of definitions.values()) {
      const face = displayFace(slugOf(definition.id));
      const derivation = deriveExpansionSimulation(definition, models);
      expect(derivation?.face ?? undefined, definition.id).toEqual(face);
      if (face) expect(derivation?.lightEmitters, definition.id).toEqual([]);
    }
  });
});
