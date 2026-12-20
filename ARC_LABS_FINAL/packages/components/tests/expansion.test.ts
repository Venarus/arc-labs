/**
 * Expansion packages (expansions/<name>): every component of every package is checked, not a sample.
 *
 * The models are read as files (GLB container, JSON chunk and the bounds of the position
 * accessors); nothing is rendered. What the application does with the components is tested in
 * the workspace tests (tests/integration/expansion-*.test.ts).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import {
  ComponentLibrary, electricalPinOf, EXPANSION_FILES, toContractDefinition, validateCatalog, validateComponentDefinition,
  type CatalogDocument, type ComponentDefinition,
} from '../src/index.js';
import { createNodeFsLoader, loadExpansionPackages, type NodeExpansionPackage } from '../src/node.js';
import { PROJECT_ROOT } from './helpers.js';

const ANCHOR_TOLERANCE_MM = 0.02;
const BOUNDS_TOLERANCE_MM = 0.1;

interface GltfNode {
  name?: string;
  translation?: number[];
  children?: number[];
  mesh?: number;
  extras?: Record<string, unknown>;
}

interface GltfDocument {
  scene?: number;
  scenes: { nodes: number[] }[];
  nodes: GltfNode[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min?: number[]; max?: number[] }[];
  textures?: unknown[];
  images?: unknown[];
  extensionsRequired?: string[];
}

/** JSON chunk of a GLB 2.0 container. */
function readGlbJson(file: string): GltfDocument {
  const data = readFileSync(file);
  expect(data.readUInt32LE(0), `${file}: GLB magic`).toBe(0x46546c67);
  expect(data.readUInt32LE(4), `${file}: GLB version`).toBe(2);
  const length = data.readUInt32LE(12);
  expect(data.readUInt32LE(16), `${file}: JSON chunk`).toBe(0x4e4f534a);
  return JSON.parse(data.subarray(20, 20 + length).toString('utf8')) as GltfDocument;
}

let packages: NodeExpansionPackage[] = [];
const catalogs = new Map<string, CatalogDocument>();
const definitions = new Map<string, ComponentDefinition>();

beforeAll(async () => {
  packages = await loadExpansionPackages(PROJECT_ROOT);
  for (const expansion of packages) {
    const catalog = (await expansion.loader.readJson(EXPANSION_FILES.catalog)) as CatalogDocument;
    catalogs.set(expansion.folder, catalog);
    for (const entry of catalog.components) {
      definitions.set(entry.id, JSON.parse(readFileSync(join(expansion.directory, entry.assets.metadata), 'utf8')) as ComponentDefinition);
    }
  }
});

describe('genişleme paketleri', () => {
  it('en az bir paket vardır; kataloğu geçerlidir ve içe aktarma kaydıyla aynı sayıdadır', () => {
    expect(packages.length).toBeGreaterThan(0);
    for (const expansion of packages) {
      const catalog = catalogs.get(expansion.folder) as CatalogDocument;
      expect(validateCatalog(catalog).filter((issue) => issue.severity === 'error')).toEqual([]);
      expect(catalog.packageId).toBe(expansion.summary.packageId);
      expect(catalog.components).toHaveLength(expansion.summary.components);
      expect(catalog.componentCount).toBe(catalog.components.length);
      expect(new Set(catalog.components.map((entry) => entry.id)).size).toBe(catalog.components.length);
      // One folder entry per component, nothing left over from an earlier import.
      for (const folder of ['metadata', 'models', 'thumbnails']) {
        expect(readdirSync(join(expansion.directory, folder)), `${expansion.folder}/${folder}`).toHaveLength(catalog.components.length);
      }
      expect(expansion.bindings.size).toBe(catalog.components.length);
    }
  });

  it('çekirdek kütüphaneyle birlikte kaydedilir: kimlikler çakışmaz, arama iki paketi de bulur', async () => {
    const library = new ComponentLibrary({ loader: createNodeFsLoader(PROJECT_ROOT) });
    const core = await library.load();
    let expected = core.components.length;
    for (const expansion of packages) {
      const document = await library.registerPackage(EXPANSION_FILES.catalog, expansion.loader);
      expected += document.components.length;
    }
    expect(library.size).toBe(expected);
    // A part of the core library and a part of the expansion, found by the same search.
    expect(library.search('1n4007').some((hit) => hit.entry.packageId === core.packageId)).toBe(true);
    const expansionEntry = [...definitions.values()][0] as ComponentDefinition;
    const hits = library.search(expansionEntry.names.tr);
    expect(hits[0]?.entry.id).toBe(expansionEntry.id);
    expect(library.resolveAssetLocation(expansionEntry.id, 'model')).toContain(expansionEntry.id);
    const loaded = await library.getDefinition(expansionEntry.id);
    expect(loaded.id).toBe(expansionEntry.id);
    // Registering the same package twice is refused as a whole.
    await expect(library.registerPackage(EXPANSION_FILES.catalog, (packages[0] as NodeExpansionPackage).loader)).rejects.toThrow();
  });

  it('her tanım kütüphanenin doğrulamasından geçer', () => {
    const failures: string[] = [];
    for (const [id, definition] of definitions) {
      const errors = validateComponentDefinition(definition).filter((issue) => issue.severity === 'error');
      if (errors.length > 0) failures.push(`${id}: ${errors[0]?.path} ${errors[0]?.message}`);
      if (definition.pins.length === 0 && definition.capabilities.electricalPins !== 'not-applicable') failures.push(`${id}: pinsiz ama aksesuar olarak işaretlenmemiş`);
    }
    expect(failures).toEqual([]);
  });

  it('her model: tek kök düğüm, metre birimi, dokusuz; pin çapaları ve sınır kutusu tanımla aynı', () => {
    const failures: string[] = [];
    let anchorsChecked = 0;
    for (const expansion of packages) {
      const catalog = catalogs.get(expansion.folder) as CatalogDocument;
      for (const entry of catalog.components) {
        const definition = definitions.get(entry.id) as ComponentDefinition;
        const file = join(expansion.directory, entry.assets.model);
        const document = readGlbJson(file);
        const roots = document.scenes[document.scene ?? 0]?.nodes ?? [];
        const root = document.nodes[roots[0] as number] as GltfNode;
        if (roots.length !== 1) failures.push(`${entry.id}: ${roots.length} kök düğüm`);
        if (root.extras?.notreda_component_id !== entry.id) failures.push(`${entry.id}: kök düğüm başka bir bileşeni adlandırıyor`);
        if (root.extras?.notreda_units !== 'm' || root.extras?.notreda_up_axis !== '+Y') failures.push(`${entry.id}: birim ya da eksen bildirimi`);
        if (document.textures || document.images || (document.extensionsRequired ?? []).length > 0) failures.push(`${entry.id}: doku ya da zorunlu uzantı`);

        const byName = new Map(document.nodes.map((node) => [node.name ?? '', node] as const));
        for (const pin of definition.pins) {
          for (const point of pin.connectionPoints) {
            const node = point.node === null ? undefined : byName.get(point.node);
            if (!node) {
              failures.push(`${entry.id}: ${pin.id}.${point.id} için "${String(point.node)}" düğümü yok`);
              continue;
            }
            const offset = point.anchorOffsetMm ?? [0, 0, 0];
            const translation = node.translation ?? [0, 0, 0];
            const distance = Math.hypot(
              (translation[0] as number) * 1000 + offset[0] - point.position[0],
              (translation[1] as number) * 1000 + offset[1] - point.position[1],
              (translation[2] as number) * 1000 + offset[2] - point.position[2],
            );
            if (distance > ANCHOR_TOLERANCE_MM) failures.push(`${entry.id}: ${point.node} tanımdan ${distance.toFixed(3)} mm uzakta`);
            anchorsChecked += 1;
          }
        }

        // Bounds of the geometry (the accessors state them) against the bounding box of the definition.
        // An operable part is a node of its own with its origin at its pivot: its geometry is given
        // from there, so the position of the node - and of the nodes above it - is added.
        const parentOf = new Map<number, number>();
        document.nodes.forEach((node, index) => (node.children ?? []).forEach((child) => parentOf.set(child, index)));
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        document.nodes.forEach((node, index) => {
          if (node.mesh === undefined) return;
          const origin = [0, 0, 0];
          for (let cursor: number | undefined = index; cursor !== undefined; cursor = parentOf.get(cursor)) {
            const translation = (document.nodes[cursor] as GltfNode).translation ?? [0, 0, 0];
            for (let axis = 0; axis < 3; axis += 1) origin[axis] = (origin[axis] as number) + (translation[axis] as number);
          }
          for (const primitive of (document.meshes[node.mesh] as GltfDocument['meshes'][number]).primitives) {
            const accessor = document.accessors[primitive.attributes.POSITION];
            for (let axis = 0; axis < 3; axis += 1) {
              min[axis] = Math.min(min[axis] as number, (((accessor?.min?.[axis] ?? Infinity) as number) + (origin[axis] as number)) * 1000);
              max[axis] = Math.max(max[axis] as number, (((accessor?.max?.[axis] ?? -Infinity) as number) + (origin[axis] as number)) * 1000);
            }
          }
        });
        const box = definition.physical.boundingBox;
        for (let axis = 0; axis < 3; axis += 1) {
          if (Math.abs((min[axis] as number) - (box.min[axis] as number)) > BOUNDS_TOLERANCE_MM || Math.abs((max[axis] as number) - (box.max[axis] as number)) > BOUNDS_TOLERANCE_MM) {
            failures.push(`${entry.id}: sınır kutusu ekseni ${axis} uyuşmuyor`);
          }
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    expect(anchorsChecked).toBeGreaterThan(definitions.size);
  });

  it('elle çalıştırılan parçalar modelin ayrı düğümleridir: adı, mili ve bağlı olduğu parametre tanımdadır', () => {
    // Blender'da ayrılan düğümler (blender/scripts/split_expansion_controls.py): düğümün başlangıç
    // noktası dönme/kayma noktasıdır, hareket ettirdiği parametre parçanın ailesinin eklediği parametredir.
    const failures: string[] = [];
    let parts = 0;
    for (const expansion of packages) {
      const catalog = catalogs.get(expansion.folder) as CatalogDocument;
      for (const entry of catalog.components) {
        const definition = definitions.get(entry.id) as ComponentDefinition;
        const document = readGlbJson(join(expansion.directory, entry.assets.model));
        const rootIndex = (document.scenes[document.scene ?? 0]?.nodes ?? [])[0] as number;
        const children = new Set((document.nodes[rootIndex] as GltfNode).children ?? []);
        const loose = document.nodes.filter((node) => (node.name ?? '').startsWith('PART__')).map((node) => node.name as string);
        const declared = definition.interactiveParts.map((part) => part.node);
        if ([...loose].sort().join() !== [...declared].sort().join()) failures.push(`${entry.id}: modelde ${loose.join(', ') || 'yok'}, tanımda ${declared.join(', ') || 'yok'}`);
        for (const part of definition.interactiveParts) {
          parts += 1;
          const index = document.nodes.findIndex((node) => node.name === part.node);
          const node = document.nodes[index];
          if (!node || node.mesh === undefined || !children.has(index)) {
            failures.push(`${entry.id}: ${part.node} kökün altında bir mesh düğümü değil`);
            continue;
          }
          const translation = node.translation ?? [0, 0, 0];
          const distance = Math.hypot(...part.pivot.map((value, axis) => (translation[axis] as number) * 1000 - value));
          if (distance > ANCHOR_TOLERANCE_MM) failures.push(`${entry.id}: ${part.node} başlangıç noktası dönme noktasından ${distance.toFixed(3)} mm uzakta`);
          if (Math.abs(Math.hypot(...part.axis) - 1) > 1e-6) failures.push(`${entry.id}: ${part.node} ekseni birim vektör değil`);
          if (part.limits.length !== 2 || part.limits[0] === part.limits[1]) failures.push(`${entry.id}: ${part.node} hareket aralığı`);
          // Parametreyi parçanın ailesi ekler (expansions/families.ts); kök testler her parçanın 3B
          // görünümde bir kontrolü olduğunu doğrular (tests/integration/interactive-parts.test.ts).
          if (typeof part.parameter !== 'string' || part.parameter === '') failures.push(`${entry.id}: ${part.node} bir parametreye bağlı değil`);
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    // 9 potansiyometre, 3 kollu ve 1 basmalı anahtar, 26 DIP sürgüsü, 2 buton.
    expect(parts).toBe(41);
  });

  it('küçük resimler vardır ve kütüphane paneli için küçültülmüştür', () => {
    let total = 0;
    for (const expansion of packages) {
      const catalog = catalogs.get(expansion.folder) as CatalogDocument;
      for (const entry of catalog.components) {
        const file = join(expansion.directory, entry.assets.thumbnail as string);
        expect(existsSync(file), `${entry.id}: küçük resim`).toBe(true);
        const size = statSync(file).size;
        expect(size, `${entry.id}: küçük resim boyutu`).toBeLessThan(96 * 1024);
        total += size;
      }
    }
    // The whole set of pictures stays far below the size of the source renderings.
    expect(total / definitions.size).toBeLessThan(40 * 1024);
  });

  it('bağlamalar tutarlıdır: sembol pinleri ve ayak izi pedleri bileşenin pinleridir', () => {
    const failures: string[] = [];
    let parts = 0;
    for (const expansion of packages) {
      for (const [id, binding] of expansion.bindings) {
        const definition = definitions.get(id);
        if (!definition) {
          failures.push(`${id}: bağlaması var, tanımı yok`);
          continue;
        }
        expect(binding.numbering, `${id}: pin numaralandırması`).toBe('part');
        const pinIds = new Set(definition.pins.map((pin) => pin.id));
        if (binding.role === 'prototyping') {
          if (binding.schematic || binding.pcb) failures.push(`${id}: prototipleme parçasının sembolü ya da ayak izi olmamalı`);
          continue;
        }
        parts += 1;
        if (definition.pins.length === 0) failures.push(`${id}: pinsiz bileşen parça olarak bağlanmış`);
        if (!binding.pcb) {
          failures.push(`${id}: ayak izi yok`);
          continue;
        }
        if (binding.schematic) {
          const mapped = Object.values(binding.schematic.pinMap);
          if (mapped.some((pinId) => !pinIds.has(pinId))) failures.push(`${id}: sembol bilinmeyen bir pine eşlenmiş`);
          if (new Set(mapped).size !== mapped.length) failures.push(`${id}: iki sembol pini aynı pine eşlenmiş`);
          if (mapped.length !== definition.pins.length) failures.push(`${id}: sembol bütün pinleri çizmiyor`);
        }
        const footprint = expansion.footprints.get(binding.pcb.footprintId) as { pads?: { number: string }[] } | undefined;
        if (footprint) {
          const pads = new Set((footprint.pads ?? []).map((pad) => pad.number));
          const numbers = new Set(definition.pins.map((pin) => pin.number));
          if ([...numbers].some((number) => !pads.has(number))) failures.push(`${id}: pedi olmayan pin`);
          if ([...pads].some((number) => !numbers.has(number))) failures.push(`${id}: pini olmayan ped`);
        }
        // Pin numbers are what pads are matched by: they must be unique within a part.
        if (new Set(definition.pins.map((pin) => pin.number)).size !== definition.pins.length) failures.push(`${id}: yinelenen pin numarası`);
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    expect(parts).toBeGreaterThan(0);
  });

  it('her tanım paylaşılan sözleşmeye çevrilir; bağlantı noktaları ve iç bağlantılar korunur', () => {
    const failures: string[] = [];
    for (const expansion of packages) {
      for (const [id, binding] of expansion.bindings) {
        const definition = definitions.get(id) as ComponentDefinition;
        const contract = toContractDefinition(definition, { binding, assetRoot: `expansions/${expansion.folder}` });
        const contacts = definition.pins.reduce((sum, pin) => sum + pin.connectionPoints.length, 0);
        if (contract.pins.length !== contacts) failures.push(`${id}: ${contract.pins.length} pin, ${contacts} bağlantı noktası`);
        if (new Set(contract.pins.map((pin) => pin.id)).size !== contract.pins.length) failures.push(`${id}: yinelenen pin kimliği`);
        if (contract.assets.model !== `expansions/${expansion.folder}/models/${id}.glb`) failures.push(`${id}: model yolu ${contract.assets.model}`);
        // Every contact of a pin beyond the first is joined to it inside the part.
        const joined = new Set((contract.internalConnections ?? []).flat());
        for (const pin of contract.pins) {
          if (electricalPinOf(contract, pin.id) !== pin.id && !joined.has(pin.id)) failures.push(`${id}: ${pin.id} kendi pinine bağlı değil`);
        }
        const extension = contract.extensions?.['@notreda/pcb-schematic'] as { role?: string; numbering?: string; footprintId?: string } | undefined;
        if (extension?.role !== binding.role || extension.numbering !== 'part') failures.push(`${id}: şematik/PCB uzantısı`);
        if (binding.pcb && extension?.footprintId !== binding.pcb.footprintId) failures.push(`${id}: ayak izi kimliği`);
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
  });

  it('bir lehim bacağının bağlantı noktası oturma düzlemindedir; modeldeki çapa bacağın ucundadır', () => {
    // A through-hole part with leads: the contact a breadboard hole takes lies at y = 0.
    const leaded = [...definitions.values()].find((definition) => definition.mounting.type === 'tht' && definition.mounting.breadboardCompatible);
    expect(leaded).toBeDefined();
    for (const pin of (leaded as ComponentDefinition).pins) {
      const point = pin.connectionPoints[0];
      expect(point?.position[1]).toBe(0);
      expect(point?.anchorOffsetMm?.[1]).toBeGreaterThan(0);
      expect(point?.contact.lengthMm).toBe(point?.anchorOffsetMm?.[1]);
    }
  });
});
