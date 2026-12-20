import { beforeAll, describe, expect, it } from 'vitest';

import {
  ComponentLibrary, ComponentLibraryError, createMemoryLoader, isSafeRelativePath, localize, normalizeText,
  validateComponentDefinition, type CatalogDocument,
} from '../src/index.js';
import { createNodeFsLoader } from '../src/node.js';
import { countingLoader, loadLibrary, PROJECT_ROOT, readJson } from './helpers.js';

const EXPECTED_CATEGORY_COUNTS: Record<string, number> = {
  passive: 15, semiconductor: 15, 'integrated-circuit': 15, 'development-board': 10, sensor: 15, output: 10,
  'switch-relay': 8, power: 5, prototyping: 7, instrument: 3,
};

describe('katalog yükleme', () => {
  let library: ComponentLibrary;
  beforeAll(async () => {
    library = await loadLibrary();
  });

  it('tam olarak 103 bileşen tipi içerir', () => {
    expect(library.size).toBe(103);
    const numbers = library.list().map((entry) => entry.typeNumber).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 103 }, (_unused, index) => index + 1));
    expect(new Set(library.list().map((entry) => entry.id)).size).toBe(103);
  });

  it('kategori sayıları şartnameyle aynıdır ve Türkçe adlara sahiptir', () => {
    const categories = library.listCategories();
    expect(categories.map((category) => category.id)).toEqual(Object.keys(EXPECTED_CATEGORY_COUNTS));
    for (const category of categories) {
      expect(library.filterByCategory(category.id)).toHaveLength(EXPECTED_CATEGORY_COUNTS[category.id] as number);
      expect(localize(category.names)).not.toBe('');
    }
    expect(localize(categories[0]?.names)).toBe('Pasif Bileşenler');
  });

  it('her bileşenin Türkçe ve İngilizce adı, modeli ve küçük resmi vardır', () => {
    for (const entry of library.list()) {
      expect(entry.names.tr.length).toBeGreaterThan(2);
      expect((entry.names.en ?? '').length).toBeGreaterThan(2);
      expect(isSafeRelativePath(entry.assets.model)).toBe(true);
      expect(library.resolveModelPath(entry.id)).toBe(`assets/models/${entry.id}.glb`);
      expect(library.resolveThumbnailPath(entry.id)).toBe(`assets/thumbnails/${entry.id}.png`);
    }
  });

  it('yüklenmeden sorgulanırsa Türkçe hata verir', () => {
    const empty = new ComponentLibrary({ loader: createNodeFsLoader(PROJECT_ROOT) });
    expect(() => empty.list()).toThrowError(ComponentLibraryError);
    try {
      empty.list();
    } catch (error) {
      expect((error as ComponentLibraryError).code).toBe('CATALOG_NOT_LOADED');
      expect((error as Error).message).toContain('katalo');
    }
  });

  it('bilinmeyen bileşen için COMPONENT_NOT_FOUND verir', async () => {
    expect(() => library.requireEntry('boyle-bir-sey-yok')).toThrowError(/Bileşen bulunamadı/);
    await expect(library.getDefinition('boyle-bir-sey-yok')).rejects.toMatchObject({ code: 'COMPONENT_NOT_FOUND' });
  });
});

describe('arama ve süzme', () => {
  let library: ComponentLibrary;
  beforeAll(async () => {
    library = await loadLibrary();
  });

  it('Türkçe karakterleri katlayarak arar', () => {
    expect(normalizeText('DİRENÇ Iğdır Şok')).toBe('direnc igdir sok');
    const withDiacritics = library.search('direnç').map((result) => result.entry.id);
    const withoutDiacritics = library.search('direnc').map((result) => result.entry.id);
    expect(withDiacritics).toEqual(withoutDiacritics);
    expect(withDiacritics.slice(0, 4)).toContain('resistor-axial');
    expect(library.search('DİRENÇ')[0]?.entry.category).toBe('passive');
  });

  it('İngilizce ad, parça numarası ve anahtar sözcükle bulur', () => {
    expect(library.search('resistor').map((result) => result.entry.id)).toContain('resistor-smd-0805');
    expect(library.search('ne555')[0]?.entry.id).toBe('ic-ne555-dip8');
    // name matches rank above summary matches (the Nucleo only mentions its Arduino-compatible headers)
    const arduino = library.search('arduino').map((result) => result.entry.id);
    expect(arduino.slice(0, 5).sort()).toEqual([
      'board-arduino-leonardo', 'board-arduino-mega-2560', 'board-arduino-micro', 'board-arduino-nano', 'board-arduino-uno-r3',
    ]);
    expect(arduino.slice(5)).toEqual(['board-stm32-nucleo-f401re']);
    expect(library.search('nem sıcaklık').map((result) => result.entry.id)).toEqual(
      expect.arrayContaining(['sensor-dht11', 'sensor-dht22']));
    expect(library.search('zzzz-yok')).toHaveLength(0);
    expect(library.search('')).toHaveLength(103);
    expect(library.search('kondansatör', { limit: 3 })).toHaveLength(3);
  });

  it('kategori, yetenek ve montaj süzgeçleri çalışır', () => {
    expect(library.filterByCategory('sensor')).toHaveLength(15);
    const validated = library.filterByCapabilities({ electricalPins: 'validated', visualModel: 'available' });
    expect(validated.length).toBeGreaterThan(40);
    expect(validated.every((entry) => entry.capabilities.electricalPins === 'validated')).toBe(true);
    expect(library.filterByCapabilities({ simulationModel: 'available' })).toHaveLength(0);
    const boards = library.list({ category: 'development-board', breadboardCompatible: true });
    expect(boards.map((entry) => entry.id)).toContain('board-raspberry-pi-pico');
    expect(boards.map((entry) => entry.id)).not.toContain('board-arduino-uno-r3');
    expect(library.search('led', { filter: { category: 'output' } }).every((result) => result.entry.category === 'output')).toBe(true);
  });
});

describe('tembel yükleme ve önbellek', () => {
  it('tanımı yalnızca istendiğinde ve bir kez okur', async () => {
    const { loader, reads } = countingLoader();
    const library = new ComponentLibrary({ loader, definitionCacheSize: 2 });
    await library.load();
    expect(reads).toEqual(['COMPONENT_CATALOG.json']);
    const first = await library.getDefinition('led-5mm');
    const again = await library.getDefinition('led-5mm');
    expect(again).toBe(first);
    expect(reads).toHaveLength(2);
    await Promise.all([library.getDefinition('resistor-axial'), library.getDefinition('resistor-axial')]);
    expect(reads).toHaveLength(3);
    await library.getDefinition('ic-ne555-dip8');
    expect(library.cachedDefinitionCount).toBe(2);
    await library.getDefinition('led-5mm'); // evicted -> read again
    expect(reads).toHaveLength(5);
  });

  it('parametre, pin ve ölçü sorgularını yanıtlar', async () => {
    const library = await loadLibrary();
    const parameters = await library.getElectricalParameters('resistor-axial');
    expect(parameters.find((parameter) => parameter.id === 'resistance')).toMatchObject({ unit: 'ohm', default: 1000 });
    expect(await library.getDefaultParameterValues('led-5mm')).toMatchObject({ forwardVoltage: 2 });
    expect((await library.getPins('ic-ne555-dip8')).map((pin) => pin.name)).toEqual(
      ['GND', 'TRIG', 'OUT', 'RESET', 'CONT', 'THRES', 'DISCH', 'VCC']);
    const size = library.getDimensions('breadboard-full-830');
    expect(size.x).toBeCloseTo(165.1, 1);
    expect(size.z).toBeCloseTo(54.6, 1);
    expect(size.y).toBeCloseTo(8.5, 1);
  });

  it('bütün tanımlar yüklenir, doğrulanır ve katalogla tutarlıdır', async () => {
    const library = await loadLibrary();
    for (const entry of library.list()) {
      const definition = await library.getDefinition(entry.id);
      expect(validateComponentDefinition(definition).filter((issue) => issue.severity === 'error')).toEqual([]);
      expect(definition.pins).toHaveLength(entry.pinCount);
      expect(definition.validation.status).toBe('validated');
      expect(definition.description.tr.length).toBeGreaterThan(20);
      expect(definition.references.length).toBeGreaterThan(0);
    }
  });
});

describe('güvenlik ve hata durumları', () => {
  it('yol kaçışlarını reddeder', async () => {
    for (const path of ['../package.json', '/etc/passwd', 'C:/Windows/win.ini', 'assets\\models\\a.glb', 'a/./b', 'a//b',
      'http://example.com/x.json', 'assets/%2e%2e/secret', '']) {
      expect(isSafeRelativePath(path)).toBe(false);
    }
    expect(isSafeRelativePath('assets/models/led-5mm.glb')).toBe(true);
    const loader = createNodeFsLoader(PROJECT_ROOT);
    await expect(loader.readJson('../package.json')).rejects.toMatchObject({ code: 'INVALID_PATH' });
    const library = new ComponentLibrary({ loader });
    await expect(library.load('../../COMPONENT_CATALOG.json')).rejects.toMatchObject({ code: 'INVALID_PATH' });
  });

  it('eksik dosyaları ve bozuk katalogları bildirir', async () => {
    const catalog = readJson<CatalogDocument>('COMPONENT_CATALOG.json');
    const one = { ...catalog, packageId: 'test.missing', components: [catalog.components[0]], componentCount: 1 };
    const library = new ComponentLibrary({ loader: createMemoryLoader({ 'COMPONENT_CATALOG.json': one }) });
    await library.load();
    await expect(library.getDefinition('resistor-axial')).rejects.toMatchObject({ code: 'LOAD_FAILED' });

    const unsafe = structuredClone(one);
    (unsafe.components[0] as { assets: { model: string } }).assets.model = '../../evil.glb';
    const broken = new ComponentLibrary({ loader: createMemoryLoader({ 'COMPONENT_CATALOG.json': unsafe }) });
    await expect(broken.load()).rejects.toMatchObject({ code: 'INVALID_CATALOG' });

    const future = new ComponentLibrary({ loader: createMemoryLoader({ 'COMPONENT_CATALOG.json': { ...one, schemaVersion: '2.0.0' } }) });
    await expect(future.load()).rejects.toMatchObject({ code: 'UNSUPPORTED_SCHEMA' });
    await expect(new ComponentLibrary({ loader: createMemoryLoader({}) }).load()).rejects.toMatchObject({ code: 'LOAD_FAILED' });
  });

  it('küçük resmi olmayan bileşen için null döndürür', async () => {
    const catalog = readJson<CatalogDocument>('COMPONENT_CATALOG.json');
    const entry = structuredClone(catalog.components[0]);
    if (!entry) {
      throw new Error('catalog is empty');
    }
    entry.assets.thumbnail = null;
    const library = new ComponentLibrary({
      loader: createMemoryLoader({ 'COMPONENT_CATALOG.json': { ...catalog, components: [entry], componentCount: 1 } }),
    });
    await library.load();
    expect(library.resolveThumbnailPath(entry.id)).toBeNull();
    expect(() => library.resolveAssetLocation(entry.id, 'thumbnail')).toThrowError(/varlığı bulunmuyor/);
  });

  it('ek paket kaydeder ve kimlik çakışmasını engeller', async () => {
    const library = await loadLibrary();
    const catalog = readJson<CatalogDocument>('COMPONENT_CATALOG.json');
    const template = structuredClone(catalog.components[0]);
    if (!template) {
      throw new Error('catalog is empty');
    }
    const extraEntry = { ...template, id: 'vendor-resistor-1w', typeNumber: 1001, names: { tr: 'Güç Direnci (1 W)', en: 'Power Resistor (1 W)' } };
    const definition = { ...readJson<Record<string, unknown>>('assets/metadata/resistor-axial.json'), id: 'vendor-resistor-1w' };
    const extraCatalog = {
      ...catalog, packageId: 'vendor.pack', components: [extraEntry], componentCount: 1,
      categories: [{ id: 'passive', order: 1, names: { tr: 'Pasif Bileşenler', en: 'Passive Components' }, count: 1 }],
    };
    const loader = createMemoryLoader({ 'catalog.json': extraCatalog, [extraEntry.assets.metadata]: definition });
    await library.registerPackage('catalog.json', loader);
    expect(library.size).toBe(104);
    expect(library.search('güç direnci')[0]?.entry.id).toBe('vendor-resistor-1w');
    expect(library.list({ packageId: 'vendor.pack' })).toHaveLength(1);
    expect((await library.getDefinition('vendor-resistor-1w')).id).toBe('vendor-resistor-1w');
    expect(library.listCategories().find((category) => category.id === 'passive')?.count).toBe(16);

    const clash = { ...extraCatalog, packageId: 'vendor.clash', components: [{ ...extraEntry, id: 'led-5mm' }] };
    await expect(library.registerPackage('catalog.json', createMemoryLoader({ 'catalog.json': clash })))
      .rejects.toMatchObject({ code: 'DUPLICATE_ID' });
    expect(library.size).toBe(104);
  });
});
