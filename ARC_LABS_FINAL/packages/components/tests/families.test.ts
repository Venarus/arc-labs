/**
 * Aile modelleri (src/expansions/families.ts) ve paket verisi düzeltmeleri (src/expansions/corrections.ts).
 *
 * Kurallar genişleme paketinin BÜTÜN parçalarına uygulanır: türetilen her bağlama, simülasyon motorunun model
 * kataloğundaki (packages/simulation/SIMULATION_MODEL_CATALOG.json) modelle bacak bacak ve parametre parametre
 * karşılaştırılır. Devre düzeyindeki davranış çalışma alanı testlerindedir (tests/integration/expansion-simulation*).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import {
  correctExpansionDefinition, deriveExpansionSimulation, EXPANSION_FILES, FamilyRuleError, withFamilyParameters,
  type CatalogDocument, type ComponentDefinition, type FamilyModelInfo,
} from '../src/index.js';
import { loadExpansionPackages, type NodeExpansionPackage } from '../src/node.js';
import { PROJECT_ROOT } from './helpers.js';

interface CatalogModel extends FamilyModelInfo {
  capability: string;
  parameters: { name: string; type?: string; default?: unknown; min?: number; max?: number; exclusiveMin?: boolean; values?: string[] }[];
}

const modelCatalog = JSON.parse(readFileSync(join(PROJECT_ROOT, '..', 'simulation', 'SIMULATION_MODEL_CATALOG.json'), 'utf8')) as { models: CatalogModel[] };
const modelsById = new Map(modelCatalog.models.map((model) => [model.modelId, model] as const));
const models = (modelId: string): CatalogModel | undefined => modelsById.get(modelId);

let expansion: NodeExpansionPackage;
/** Paketin yazdığı tanımlar (aile parametreleri eklenmeden önce, düzeltmeler uygulanmış). */
const sources = new Map<string, ComponentDefinition>();
/** Uygulamanın gördüğü tanımlar (aile parametreleriyle). */
const definitions = new Map<string, ComponentDefinition>();

beforeAll(async () => {
  const [plain] = await loadExpansionPackages(PROJECT_ROOT);
  const [derived] = await loadExpansionPackages(PROJECT_ROOT, { models });
  expansion = derived as NodeExpansionPackage;
  const catalog = (await expansion.loader.readJson(EXPANSION_FILES.catalog)) as CatalogDocument;
  for (const entry of catalog.components) {
    sources.set(entry.id, (await (plain as NodeExpansionPackage).loader.readJson(entry.assets.metadata)) as ComponentDefinition);
    definitions.set(entry.id, (await expansion.loader.readJson(entry.assets.metadata)) as ComponentDefinition);
  }
}, 120_000);

const bindingOf = (id: string) => expansion.bindings.get(id)?.simulation;
const modelBindingOf = (id: string) => {
  const binding = bindingOf(id);
  if (binding?.kind !== 'model') throw new Error(`${id} bir modele bağlı değil`);
  return binding;
};

describe('aile modelleri: türetme', () => {
  it('1.690 parçanın tamamını bağlar: 1.577’si bir modele (1.572 aile + 5 veri sayfasına dayalı), 113’ü iletkene; modelsiz parça kalmaz', () => {
    let model = 0;
    let connectivity = 0;
    const unbound: string[] = [];
    for (const id of definitions.keys()) {
      const binding = bindingOf(id);
      if (binding?.kind === 'model') model += 1;
      else if (binding?.kind === 'connectivity') connectivity += 1;
      else unbound.push(id);
    }
    expect(unbound).toEqual([]);
    expect({ model, connectivity }).toEqual({ model: 1577, connectivity: 113 });
    // Aile katmanı 105 iletkeni kendi tanır; sekizini paket zaten iletken olarak bağlamıştır.
    const families: Record<string, number> = {};
    for (const family of expansion.families.values()) families[family] = (families[family] ?? 0) + 1;
    expect(families.connector).toBe(105);
    expect(Object.values(families).reduce((sum, count) => sum + count, 0)).toBe(1682);
    expect(families).toMatchObject({ bjt: 130, mosfet: 103, opamp: 121, 'logic-gate': 72, capacitor: 55, 'linear-regulator': 32, 'adjustable-regulator': 10 });
    // Tablolardan gelen aygıtlar (src/expansions/devices): kartlar, sensörler, göstergeler, bellekler.
    expect(families).toMatchObject({ microcontroller: 69, 'microcontroller-board': 21, memory: 19, 'graphic-display': 10, 'real-time-clock': 10, 'gas-sensor': 9 });
    // Negatif düzenleyiciler veri sayfaları okunmuş kendi modellerine gider (L79xx, L79Lxx, LM337).
    expect(families).toMatchObject({ 'motor-driver': 8, 'negative-linear-regulator': 2, 'negative-adjustable-regulator': 1 });
  });

  it('modeller olmadan paket olduğu gibi yüklenir: hiçbir parça aile modeli almaz', async () => {
    const [plain] = await loadExpansionPackages(PROJECT_ROOT);
    expect((plain as NodeExpansionPackage).families.size).toBe(0);
    expect([...(plain as NodeExpansionPackage).bindings.values()].filter((binding) => binding.simulation?.kind === 'model')).toHaveLength(0);
  });

  it('her bağlama var olan, kullanıma hazır bir modele gider; her model bacağı ya eşlenir ya da bağlanmadığı bildirilir', () => {
    const problems: string[] = [];
    for (const [id, definition] of definitions) {
      const binding = bindingOf(id);
      if (binding?.kind !== 'model') continue;
      const model = models(binding.modelId);
      if (!model) {
        problems.push(`${id}: "${binding.modelId}" modeli yok`);
        continue;
      }
      if (!['validated-full', 'validated-simplified'].includes(model.capability)) problems.push(`${id}: "${binding.modelId}" doğrulanmış bir model değil (${model.capability})`);
      const modelPins = new Set(model.pins.map((pin) => pin.id));
      const partPins = new Set(definition.pins.map((pin) => pin.id));
      const unconnected = new Set(binding.unconnectedModelPins ?? []);
      for (const [modelPin, partPin] of Object.entries(binding.pinMap)) {
        if (!modelPins.has(modelPin)) problems.push(`${id}: modelde "${modelPin}" bacağı yok`);
        if (!partPins.has(partPin)) problems.push(`${id}: parçada "${partPin}" bacağı yok`);
      }
      for (const pin of modelPins) if (!(pin in binding.pinMap) && !unconnected.has(pin)) problems.push(`${id}: "${pin}" ne eşlenmiş ne de bağlanmadığı bildirilmiş`);
      // Güç bacağı olan her model bacağı parçada da bir bacağa gider: beslemesi olmayan tümdevre çalışmaz.
      // Her türetilmiş bağlama verisinin kaynağını söyler: paket verisiyle aile modeli ya da veri sayfasına dayalı
      // parçaya özgü model (belgenin adıyla).
      const fromDatasheet = expansion.partData.get(id) === 'datasheet';
      if (!fromDatasheet && !binding.note?.tr.startsWith('Aile modeli:')) problems.push(`${id}: aile modeli notu eksik`);
      if (fromDatasheet && !/^Parçaya özgü model: modelin değerleri üretici veri sayfasındandır \(.+\)/.test(binding.note?.tr ?? '')) problems.push(`${id}: veri sayfası notu eksik`);
    }
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it('modele yalnızca onun kabul ettiği değerleri verir (sabit değerler, başlangıç değerleri ve ayar sınırları)', () => {
    const problems: string[] = [];
    const refused = (spec: CatalogModel['parameters'][number], value: unknown): string | null => {
      if (value === null || value === undefined) return null;
      if (spec.type === 'number') {
        if (typeof value !== 'number' || !Number.isFinite(value)) return `${String(value)} sayı değil`;
        if (spec.min !== undefined && (spec.exclusiveMin ? value <= spec.min : value < spec.min)) return `${value} < ${spec.min}`;
        if (spec.max !== undefined && value > spec.max) return `${value} > ${spec.max}`;
      } else if (spec.type === 'boolean' && typeof value !== 'boolean') return `${String(value)} mantıksal değil`;
      else if (spec.type === 'enum' && !(spec.values ?? []).includes(String(value))) return `"${String(value)}" seçeneklerde yok`;
      return null;
    };
    for (const [id, definition] of definitions) {
      const binding = bindingOf(id);
      if (binding?.kind !== 'model') continue;
      const specs = new Map((models(binding.modelId) as CatalogModel).parameters.map((parameter) => [parameter.name, parameter] as const));
      for (const [name, value] of Object.entries(binding.fixed ?? {})) {
        const spec = specs.get(name);
        const reason = spec ? refused(spec, value) : 'modelde böyle bir parametre yok';
        if (reason) problems.push(`${id}: sabit ${name}: ${reason}`);
      }
      for (const [parameterId, modelParameter] of Object.entries(binding.parameters ?? {})) {
        const spec = specs.get(modelParameter);
        const parameter = definition.electrical.parameters.find((candidate) => candidate.id === parameterId);
        if (!spec || !parameter) {
          problems.push(`${id}: ${parameterId} -> ${modelParameter} eşlemesi kırık`);
          continue;
        }
        // Ayarlanabilir parametre örneğin değeriyle, karakteristik değer tanımın değeriyle modele gider;
        // seçenek listesi ("0.001", "0.002" ...) sayısal bir parametreye sayıya çevrilerek verilir.
        const numeric = binding.transforms?.[parameterId] === 'number';
        for (const value of [parameter.default, parameter.min, parameter.max, ...(parameter.options ?? [])]) {
          const reason = refused(spec, numeric && value !== null && value !== undefined ? Number(value) : value);
          if (reason) problems.push(`${id}: ${parameterId} -> ${modelParameter}: ${reason}`);
        }
      }
    }
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it('parçayı işlevine uymayan bir modele bağlamaz: ortak mod bobini bobin sayılmaz, negatif düzenleyici pozitif modele gitmez', () => {
    // İki sargısı kuplajlı olan bobin iki ayrı bobin değildir: kendi modeli vardır.
    expect(modelBindingOf('ntc.pas.l-cmc-uu10_5').modelId).toBe('common-mode-choke');
    // Negatif düzenleyiciler pozitif modele değil, veri sayfaları okunmuş negatif modellere bağlanır.
    const negative: Record<string, string> = {
      'ntc.pwr.lm337.to-220': 'negative-adjustable-regulator',
      'ntc.pwr.l79xx.to-220': 'negative-linear-regulator',
      'ntc.pwr.l79lxx.to-92': 'negative-linear-regulator',
    };
    for (const [id, modelId] of Object.entries(negative)) {
      const binding = bindingOf(id);
      expect(binding?.kind === 'model' ? binding.modelId : binding?.kind, id).toBe(modelId);
    }
    // Negatif modele yalnızca adı negatif olan parça bağlanır.
    for (const [id, definition] of definitions) {
      const binding = bindingOf(id);
      if (binding?.kind === 'model' && binding.modelId.startsWith('negative-')) expect(/negati/i.test(definition.names.en ?? ''), id).toBe(true);
    }
    // Negatif çıkışlı hiçbir düzenleyici pozitif modele bağlanmaz.
    for (const [id, definition] of definitions) {
      const binding = bindingOf(id);
      if (binding?.kind !== 'model' || !['linear-regulator', 'adjustable-regulator'].includes(binding.modelId)) continue;
      expect(/negati/i.test(definition.names.en ?? ''), id).toBe(false);
      const reference = binding.fixed?.referenceVoltage;
      if (reference !== undefined) expect(reference, id).toBeGreaterThan(0);
    }
  });
});

describe('aile modelleri: parça değerlerinden model parametrelerine', () => {
  const value = (id: string, parameterId: string): number => {
    const parameter = (sources.get(id) as ComponentDefinition).electrical.parameters.find((candidate) => candidate.id === parameterId);
    if (typeof parameter?.default !== 'number') throw new Error(`${id}: ${parameterId} değeri yok`);
    return parameter.default;
  };

  it('transistörün kazancı paketin verdiği en küçük hFE değeridir', () => {
    const binding = modelBindingOf('ntc.dsc.2n1711.to-39');
    expect(binding.modelId).toBe('bjt-npn');
    expect(binding.fixed).toEqual({ bf: value('ntc.dsc.2n1711.to-39', 'hfe_min') });
    expect(Object.keys(binding.pinMap).sort()).toEqual(['base', 'collector', 'emitter']);
  });

  it('MOSFET iletkenlik parametresi, verilen sürme geriliminde R_DS(on) değerini verecek biçimde hesaplanır', () => {
    for (const id of ['ntc.dsc.2n7000.to-92', 'ntc.dsc.ao3401a.sot-23']) {
      const binding = modelBindingOf(id);
      const fixed = binding.fixed as { vto: number; kp: number; wOverL: number };
      // Doğrusal bölgede R_on = 1/(k_p·(V_GS − V_th)): V_GS = 10 V için paketin verdiği R_DS(on).
      const onResistance = 1 / (fixed.kp * fixed.wOverL * (10 - fixed.vto));
      expect(onResistance / value(id, 'rds_on'), id).toBeCloseTo(1, 4);
      expect(fixed.vto, id).toBeGreaterThan(0);
    }
  });

  it('seri parçaların seçilebilir değeri ayarlanabilir parametre olur: zener gerilimi, sigorta akımı, çıkış gerilimi', () => {
    for (const [id, parameterId, modelParameter] of [
      ['ntc.dsc.1n52xxb.do-35', 'vz', 'zenerVoltage'],
      ['ntc.pas.c-fuse-te5', 'i_rated', 'ratedCurrent'],
      ['ntc.pwr.ams1117.dpak', 'vout', 'outputVoltage'],
    ] as const) {
      expect(modelBindingOf(id).parameters?.[parameterId], id).toBe(modelParameter);
      const before = (sources.get(id) as ComponentDefinition).electrical.parameters.find((parameter) => parameter.id === parameterId);
      const after = (definitions.get(id) as ComponentDefinition).electrical.parameters.find((parameter) => parameter.id === parameterId);
      expect(before?.kind, id).not.toBe('configurable');
      expect(after, id).toMatchObject({ kind: 'configurable', editable: true, default: before?.default });
    }
  });

  it('kumandası olan parçaya durum parametresi ekler: potansiyometre konumu, buton, anahtar, DIP anahtar, sıcaklık', () => {
    const added = (id: string): string[] => {
      const before = new Set((sources.get(id) as ComponentDefinition).electrical.parameters.map((parameter) => parameter.id));
      return (definitions.get(id) as ComponentDefinition).electrical.parameters.filter((parameter) => !before.has(parameter.id)).map((parameter) => `${parameter.id}=${String(parameter.default)}`);
    };
    expect(added('ntc.pas.3266w')).toEqual(['position=0.5']);
    expect(added('ntc.dmr.b3f-4055')).toEqual(['pressed=false']);
    expect(added('ntc.dmr.mts-103')).toEqual(['position=a']);
    expect(added('ntc.dmr.kcd4-201')).toEqual(['closed=false']);
    expect(added('ntc.dmr.dip-switch-2')).toEqual(['switch1=false', 'switch2=false']);
    expect(added('ntc.pas.ntc-mf72-d11')).toEqual(['temperature=25']);
    // Durum parametresi modele ya da çevresel girişe bağlıdır: süs değildir.
    expect(modelBindingOf('ntc.pas.3266w').parameters).toMatchObject({ position: 'position' });
    expect(modelBindingOf('ntc.pas.ntc-mf72-d11').environment).toEqual({ temperature: 'temperatureC' });
    // Kumandası olmayan parça olduğu gibi kalır.
    expect(added('ntc.dsc.2n1711.to-39')).toEqual([]);
    expect(definitions.get('ntc.dsc.2n1711.to-39')).toEqual(sources.get('ntc.dsc.2n1711.to-39'));
  });

  it('kapı tümdevresinin işlevini, kapı ve giriş sayısını parça numarasından ve bacak adlarından okur', () => {
    expect(modelBindingOf('ntc.dig.74hc00.soic-14').fixed).toMatchObject({ function: 'nand', gates: 4, inputs: 2, openDrain: false });
    const hex = [...definitions.keys()].find((id) => /74hc04\./.test(id)) as string;
    expect(modelBindingOf(hex).fixed).toMatchObject({ function: 'not', gates: 6, inputs: 1 });
    // TTL ailesinde bağlanmamış giriş yüksek okunur, CMOS ailesinde tanımsızdır.
    const ttl = [...definitions.keys()].find((id) => /74ls00\./.test(id));
    if (ttl) expect(modelBindingOf(ttl).fixed?.floatingInputs).toBe('high');
    expect(modelBindingOf('ntc.dig.74hc00.soic-14').fixed?.floatingInputs).toBe('unknown');
  });
});

describe('aile modelleri: kural denetimi', () => {
  const part = (): ComponentDefinition => structuredClone(sources.get('ntc.pwr.lm317.to-220') as ComponentDefinition);

  it('tanımadığı parçayı modelsiz bırakır; tele ya da açık devreye çevirmez', () => {
    const unknown = structuredClone(sources.get('ntc.dsc.2n1711.to-39') as ComponentDefinition);
    (unknown.classification as { group: { id: string } }).group.id = 'no-such-group';
    expect(deriveExpansionSimulation(unknown, models)).toBeNull();
  });

  it('modelin reddedeceği bir değeri kütüphane kurulurken yakalar', () => {
    const narrow: typeof models = (modelId) => {
      const model = models(modelId);
      if (!model || modelId !== 'adjustable-regulator') return model;
      // Referans gerilimi için yalnızca 2 V ve üstünü kabul eden bir model: LM317'nin 1,25 V değeri reddedilir.
      return { ...model, parameters: model.parameters.map((parameter) => (parameter.name === 'referenceVoltage' ? { ...parameter, min: 2 } : parameter)) };
    };
    expect(() => deriveExpansionSimulation(part(), narrow)).toThrow(FamilyRuleError);
    expect(() => deriveExpansionSimulation(part(), narrow)).toThrow(/referenceVoltage/);
    expect(deriveExpansionSimulation(part(), models)?.simulation).toMatchObject({ kind: 'model', modelId: 'adjustable-regulator' });
  });

  it('olmayan bir modele bağlamaz: kural hatası olarak bildirir', () => {
    expect(() => deriveExpansionSimulation(part(), () => undefined)).toThrow(FamilyRuleError);
  });

  it('aile parametreleri tanımı değiştirmeden yeni bir tanım üretir', () => {
    const source = sources.get('ntc.pas.3266w') as ComponentDefinition;
    const snapshot = JSON.stringify(source);
    const derivation = deriveExpansionSimulation(source, models);
    expect(derivation).not.toBeNull();
    const extended = withFamilyParameters(source, derivation as NonNullable<typeof derivation>);
    expect(extended).not.toBe(source);
    expect(JSON.stringify(source)).toBe(snapshot);
    expect(extended.electrical.parameters.length).toBe(source.electrical.parameters.length + 1);
  });
});

describe('aile modelleri: ışık veren parçalar', () => {
  const emitters = (id: string) => (definitions.get(id) as ComponentDefinition).dynamicMaterials.filter((dynamic) => dynamic.role === 'light-emitter');

  it('LED ailesindeki her parçada modelin LED malzemesini ışık veren malzeme olarak bildirir', () => {
    const lit = [...definitions.keys()].filter((id) => emitters(id).length > 0).sort();
    expect(lit).toHaveLength(16);
    for (const id of lit) {
      const binding = modelBindingOf(id);
      expect(['led', 'rgb-led', 'rgb-led-discrete', 'led-bicolor'], id).toContain(binding.modelId);
      // Malzeme modelin kendi malzemesidir; paketin dosyasında böyle bir bildirim yoktur.
      const [emitter] = emitters(id);
      expect((definitions.get(id) as ComponentDefinition).materials, id).toContain(emitter?.material);
      expect((sources.get(id) as ComponentDefinition).dynamicMaterials, id).toEqual([]);
    }
    expect(emitters('ntc.dsc.led-3mm')).toEqual([{ material: 'led_red', role: 'light-emitter', parameter: null, colour: '#ff3b2f' }]);
    // Beyaz LED fosforundan ışır; RGB LED'in saydam gövdesi rengini benzetimden alır.
    expect(emitters('ntc.dsc.led-5730')).toEqual([{ material: 'led_phosphor', role: 'light-emitter', parameter: null, colour: '#fff1c9' }]);
    expect(emitters('ntc.dsc.led-5mm-rgb-ca')).toEqual([{ material: 'led_clear', role: 'light-emitter', parameter: null, colour: '#ffffff' }]);
  });

  it('ışığı görünmeyen, ışığını yüzünden alan ya da hangi malzemenin ışıdığı belli olmayan parçaya ışık bildirmez', () => {
    // Röle modülünün gösterge LED'i, LED'leri tek tek yanan halka (displayFace) ve kızılötesi LED.
    for (const id of ['ntc.dmr.relay-module-2-channel', 'ntc.dmr.ws2812b-led-ring-12', 'ntc.dsc.tsal6200']) {
      expect((sources.get(id) as ComponentDefinition).materials.some((material) => material.startsWith('led_')), id).toBe(true);
      expect(emitters(id), id).toEqual([]);
    }
    // İki LED malzemesi olan bir modelde hangisinin benzetilen diyot olduğu bilinemez.
    const source = structuredClone(sources.get('ntc.dsc.led-3mm') as ComponentDefinition);
    source.materials = [...source.materials, 'led_green'];
    const derivation = deriveExpansionSimulation(source, models);
    expect(derivation?.lightEmitters).toEqual([]);
    expect(withFamilyParameters(source, derivation as NonNullable<typeof derivation>).dynamicMaterials).toEqual([]);
    // Tanım değiştirilmez; aynı malzeme iki kez bildirilmez.
    const plain = sources.get('ntc.dsc.led-3mm') as ComponentDefinition;
    const snapshot = JSON.stringify(plain);
    const once = withFamilyParameters(plain, deriveExpansionSimulation(plain, models) as NonNullable<ReturnType<typeof deriveExpansionSimulation>>);
    const twice = withFamilyParameters(once, deriveExpansionSimulation(plain, models) as NonNullable<ReturnType<typeof deriveExpansionSimulation>>);
    expect(JSON.stringify(plain)).toBe(snapshot);
    expect(once.dynamicMaterials).toHaveLength(1);
    expect(twice.dynamicMaterials).toHaveLength(1);
  });
});

describe('paket verisi düzeltmeleri: bir elemanın iki ucu iletken değildir', () => {
  it('direnç dizilerinde ve bobinlerde eleman uçlarını birleştiren iç bağlantıları kaldırır ve bunu kaydeder', () => {
    expect(expansion.corrections.map((correction) => correction.componentId).sort()).toEqual([
      'ntc.pas.l-cmc-uu10_5',
      'ntc.pas.r-array-4x0402',
      'ntc.pas.r-array-4x0603',
      'ntc.pas.r-dip-16-isolated.dip-16',
    ]);
    const array = expansion.corrections.find((correction) => correction.componentId === 'ntc.pas.r-array-4x0402');
    expect(array).toEqual({ componentId: 'ntc.pas.r-array-4x0402', kind: 'element-ends-joined', removed: [['R1A', 'R1B'], ['R2A', 'R2B'], ['R3A', 'R3B'], ['R4A', 'R4B']] });
    for (const correction of expansion.corrections) expect((definitions.get(correction.componentId) as ComponentDefinition).internalConnections).toEqual([]);
    // Paketin dosyası değişmez: düzeltme okunurken uygulanır.
    const onDisk = JSON.parse(readFileSync(join(expansion.directory, 'metadata', 'ntc.pas.r-array-4x0402.json'), 'utf8')) as ComponentDefinition;
    expect(onDisk.internalConnections).toHaveLength(4);
  });

  it('gerçekten aynı düğüm olan bacakları birleşik bırakır', () => {
    // Dokunmatik butonun iki yanındaki bacak çiftleri, ekleme klemensinin uçları, iki ortak anot bacağı.
    expect((definitions.get('ntc.dmr.b3f-4055') as ComponentDefinition).internalConnections).toEqual([['p1', 'p2'], ['p3', 'p4']]);
    expect((definitions.get('ntc.con.wago-221-413') as ComponentDefinition).internalConnections).toHaveLength(1);
    expect((definitions.get('ntc.dmr.5161bs') as ComponentDefinition).internalConnections).toHaveLength(1);
    const untouched = sources.get('ntc.dmr.b3f-4055') as ComponentDefinition;
    expect(correctExpansionDefinition(untouched)).toEqual({ definition: untouched, corrections: [] });
    expect(correctExpansionDefinition(untouched).definition).toBe(untouched);
  });

  it('eleman grubundaki bir parçada aynı adı taşıyan (çift) bacakları yine birleşik bırakır', () => {
    const array = JSON.parse(readFileSync(join(expansion.directory, 'metadata', 'ntc.pas.r-array-4x0402.json'), 'utf8')) as ComponentDefinition;
    // İki bacağa aynı ad verilirse (çift ped) bu bir düğümdür; farklı adlı çift bir direncin iki ucudur.
    (array.pins[1] as { name: string }).name = (array.pins[0] as { name: string }).name;
    array.internalConnections = [[array.pins[0]?.id as string, array.pins[1]?.id as string], [array.pins[2]?.id as string, array.pins[5]?.id as string]];
    const result = correctExpansionDefinition(array);
    expect(result.definition.internalConnections).toEqual([[array.pins[0]?.id, array.pins[1]?.id]]);
    expect(result.corrections).toHaveLength(1);
    expect(result.corrections[0]?.removed).toEqual([[array.pins[2]?.name, array.pins[5]?.name]]);
  });
});

describe('veri sayfasına dayalı parçaya özgü kurallar', () => {
  it('L293D: 16 bacağın tamamı L293D modeline eşlenir (TI SLRS008D bacak tablosu)', () => {
    const binding = bindingOf('ntc.pwr.l293d.dip-16');
    expect(binding?.kind).toBe('model');
    if (binding?.kind !== 'model') return;
    expect(binding.modelId).toBe('l293d');
    expect(binding.unconnectedModelPins).toBeUndefined();
    const names = new Map((definitions.get('ntc.pwr.l293d.dip-16') as ComponentDefinition).pins.map((pin) => [pin.id, `${pin.number}:${pin.name}`] as const));
    const mapped = Object.fromEntries(Object.entries(binding.pinMap).map(([modelPin, pinId]) => [modelPin, names.get(pinId)]));
    expect(mapped).toEqual({
      en12: '1:1,2EN', in1: '2:1A', out1: '3:1Y', gnd1: '4:GND_4', gnd2: '5:GND_5', out2: '6:2Y', in2: '7:2A', vcc2: '8:VCC2',
      en34: '9:3,4EN', in3: '10:3A', out3: '11:3Y', gnd3: '12:GND_12', gnd4: '13:GND_13', out4: '14:4Y', in4: '15:4A', vcc1: '16:VCC1',
    });
    expect(binding.note?.tr).toContain('SLRS008D');
    expect(expansion.partData.get('ntc.pwr.l293d.dip-16')).toBe('datasheet');
  });

  it('L298N: 15 bacağın tamamı L298 modeline eşlenir (ST DS0218 Tablo 3)', () => {
    const binding = bindingOf('ntc.pwr.l298n.multiwatt-15');
    expect(binding?.kind === 'model' ? binding.modelId : undefined).toBe('l298');
    if (binding?.kind !== 'model') return;
    const names = new Map((definitions.get('ntc.pwr.l298n.multiwatt-15') as ComponentDefinition).pins.map((pin) => [pin.id, `${pin.number}:${pin.name}`] as const));
    const mapped = Object.fromEntries(Object.entries(binding.pinMap).map(([modelPin, pinId]) => [modelPin, names.get(pinId)]));
    expect(mapped).toEqual({
      sensea: '1:SENSE_A', out1: '2:OUT1', out2: '3:OUT2', vs: '4:VS', in1: '5:IN1', ena: '6:EN_A', in2: '7:IN2', gnd: '8:GND',
      vss: '9:VSS', in3: '10:IN3', enb: '11:EN_B', in4: '12:IN4', out3: '13:OUT3', out4: '14:OUT4', senseb: '15:SENSE_B',
    });
    expect(expansion.partData.get('ntc.pwr.l298n.multiwatt-15')).toBe('datasheet');
  });

  it('veri sayfası okunmamış sürücüler benzerlerinin modeline bağlanır ve bunu söyler: değerleri paket verisi olarak işaretlenir', () => {
    for (const [id, modelId] of [
      ['ntc.pwr.sn754410.dip-16', 'l293d'],
      ['ntc.pwr.drv8833.tssop-16', 'drv8833'],
      ['ntc.pwr.l9110s.soic-8', 'l9110s'],
      ['ntc.sen.l298n-module', 'l298n-module'],
    ] as const) {
      const binding = modelBindingOf(id);
      expect(binding.modelId, id).toBe(modelId);
      expect(binding.note?.tr, id).toMatch(/^Aile modeli:.*henüz doğrulanmamıştır/);
      expect(expansion.partData.get(id), id).toBe('package');
    }
    const sources = new Set(expansion.partData.values());
    expect([...sources].sort()).toEqual(['datasheet', 'package']);
    expect([...expansion.partData.values()].filter((value) => value === 'datasheet')).toHaveLength(6);
  });

  it('TT motorun sabitleri belgedeki boşta devir, boşta akım ve durdurulmuş mil akımını geri verir', () => {
    const binding = modelBindingOf('ntc.dmr.tt-gear-motor');
    expect(binding.modelId).toBe('dc-motor');
    expect(binding.note?.tr).toContain('Adafruit 3777');
    const { resistance, torqueConstant, frictionTorque } = binding.fixed as Record<string, number>;
    expect(6 / (resistance as number)).toBeCloseTo(1.5, 6);
    const free = (frictionTorque as number) / (torqueConstant as number);
    expect(free).toBeCloseTo(0.16, 3);
    // Dişliden sonra 250 d/dk; 3 V'ta belge 120 d/dk der, doğrusal model 110'a yakın verir.
    const rpm = (volts: number): number => ((volts - (resistance as number) * free) / (torqueConstant as number) / 48) * (60 / (2 * Math.PI));
    expect(rpm(6)).toBeCloseTo(250, 0);
    expect(rpm(3)).toBeGreaterThan(100);
    expect(rpm(3)).toBeLessThan(125);
  });
});
