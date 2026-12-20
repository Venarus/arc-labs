/**
 * Proje anlık görüntüsü doğrulama ve arındırma.
 *
 * Dışarıdan gelen veri (PC 1 çekirdeği, dosya, başka bir süreç) güvenilmez
 * kabul edilir: yapı doğrulanır, yalnızca düz veri kopyalanır, tehlikeli
 * anahtarlar (`__proto__` vb.) ve işlev/sembol değerleri reddedilir, derinlik
 * ve boyut sınırlanır. Motor yalnızca bu arındırılmış KOPYA üzerinde çalışır;
 * yetkili proje durumu çekirdekte kalır ve motor tarafından değiştirilmez.
 */

import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import { SCHEMA_VERSION } from '../shared/types.ts';
import type {
  ComponentDefinition,
  ComponentInstance,
  JsonValue,
  Net,
  PinReference,
  Project,
  ProjectSettings,
  Wire,
} from '../shared/types.ts';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 24;
const MAX_ID_LENGTH = 256;
const MAX_STRING_LENGTH = 1_000_000;

export class ProjectValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectValidationError';
  }
}

/** Düz JSON verisini derin kopyalar; geçersiz içerikte hata fırlatır. */
export function sanitizeJson(value: unknown, path: string, depth = 0): JsonValue {
  if (depth > MAX_DEPTH) throw new ProjectValidationError(`${path}: iç içe yapı çok derin (en fazla ${MAX_DEPTH}).`);
  if (value === null) return null;
  switch (typeof value) {
    case 'string':
      if (value.length > MAX_STRING_LENGTH) throw new ProjectValidationError(`${path}: metin çok uzun.`);
      return value;
    case 'boolean':
      return value;
    case 'number':
      if (Number.isNaN(value)) throw new ProjectValidationError(`${path}: NaN geçerli bir değer değil.`);
      return value;
    case 'object': {
      if (Array.isArray(value)) return value.map((item, index) => sanitizeJson(item, `${path}[${index}]`, depth + 1));
      const prototype = Object.getPrototypeOf(value) as unknown;
      if (prototype !== Object.prototype && prototype !== null) {
        throw new ProjectValidationError(`${path}: yalnızca düz nesneler kabul edilir.`);
      }
      const result: { [key: string]: JsonValue } = {};
      for (const key of Object.keys(value as object)) {
        if (FORBIDDEN_KEYS.has(key)) throw new ProjectValidationError(`${path}: "${key}" anahtarı kabul edilmez.`);
        const item = (value as Record<string, unknown>)[key];
        if (item === undefined) continue;
        result[key] = sanitizeJson(item, `${path}.${key}`, depth + 1);
      }
      return result;
    }
    default:
      throw new ProjectValidationError(`${path}: ${typeof value} türünde değer kabul edilmez.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireId(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new ProjectValidationError(`${path}: boş olmayan bir metin kimlik gerekli.`);
  if (value.length > MAX_ID_LENGTH) throw new ProjectValidationError(`${path}: kimlik çok uzun (en fazla ${MAX_ID_LENGTH}).`);
  return value;
}

function optionalMap(value: unknown, path: string): { [key: string]: JsonValue } | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) throw new ProjectValidationError(`${path}: nesne bekleniyor.`);
  return sanitizeJson(value, path) as { [key: string]: JsonValue };
}

/** Bacak başvurusunu biçimsel olarak doğrular; geçersizse olduğu gibi (bağlantı analizi bildirsin diye) null döner. */
function pinReference(value: unknown): PinReference | null {
  if (!isRecord(value)) return null;
  if (typeof value.componentId !== 'string' || typeof value.pinId !== 'string') return null;
  if (value.componentId.length === 0 || value.pinId.length === 0) return null;
  if (value.componentId.length > MAX_ID_LENGTH || value.pinId.length > MAX_ID_LENGTH) return null;
  return { componentId: value.componentId, pinId: value.pinId };
}

function sanitizeDefinition(value: unknown, path: string): ComponentDefinition {
  if (!isRecord(value)) throw new ProjectValidationError(`${path}: bileşen tanımı nesne olmalı.`);
  const id = requireId(value.id, `${path}.id`);
  if (!Array.isArray(value.pins)) throw new ProjectValidationError(`${path}.pins: dizi bekleniyor.`);
  const definition: ComponentDefinition = {
    id,
    name: typeof value.name === 'string' ? value.name : id,
    pins: value.pins.map((pin, index) => {
      if (!isRecord(pin)) throw new ProjectValidationError(`${path}.pins[${index}]: nesne bekleniyor.`);
      const result: ComponentDefinition['pins'][number] = { id: requireId(pin.id, `${path}.pins[${index}].id`) };
      if (typeof pin.name === 'string') result.name = pin.name;
      if (typeof pin.number === 'string') result.number = pin.number;
      else if (typeof pin.number === 'number') result.number = String(pin.number);
      if (typeof pin.electricalType === 'string') {
        result.electricalType = pin.electricalType as NonNullable<ComponentDefinition['pins'][number]['electricalType']>;
      }
      return result;
    }),
  };
  if (typeof value.category === 'string') definition.category = value.category;
  if (typeof value.schemaVersion === 'string') definition.schemaVersion = value.schemaVersion;
  if (value.internalConnections !== undefined) {
    if (!Array.isArray(value.internalConnections)) {
      throw new ProjectValidationError(`${path}.internalConnections: dizi bekleniyor.`);
    }
    definition.internalConnections = value.internalConnections.map((group, index) => {
      if (!isRecord(group) || !Array.isArray(group.pinIds)) {
        throw new ProjectValidationError(`${path}.internalConnections[${index}]: { id, pinIds[] } bekleniyor.`);
      }
      return {
        id: typeof group.id === 'string' ? group.id : `group-${index}`,
        pinIds: group.pinIds.map((pinId, pinIndex) =>
          requireId(pinId, `${path}.internalConnections[${index}].pinIds[${pinIndex}]`),
        ),
      };
    });
  }
  if (value.simulation !== undefined && value.simulation !== null) {
    if (!isRecord(value.simulation)) throw new ProjectValidationError(`${path}.simulation: nesne bekleniyor.`);
    const simulation: NonNullable<ComponentDefinition['simulation']> = {
      modelId: requireId(value.simulation.modelId, `${path}.simulation.modelId`),
    };
    const parameters = optionalMap(value.simulation.parameters, `${path}.simulation.parameters`);
    if (parameters !== undefined) simulation.parameters = parameters;
    if (value.simulation.pinMap !== undefined) {
      if (!isRecord(value.simulation.pinMap)) throw new ProjectValidationError(`${path}.simulation.pinMap: nesne bekleniyor.`);
      const pinMap: Record<string, string> = {};
      for (const [modelPin, definitionPin] of Object.entries(value.simulation.pinMap)) {
        if (FORBIDDEN_KEYS.has(modelPin)) throw new ProjectValidationError(`${path}.simulation.pinMap: geçersiz anahtar.`);
        pinMap[modelPin] = requireId(definitionPin, `${path}.simulation.pinMap.${modelPin}`);
      }
      simulation.pinMap = pinMap;
    }
    definition.simulation = simulation;
  }
  if (value.ratings !== undefined && value.ratings !== null) {
    if (!isRecord(value.ratings)) throw new ProjectValidationError(`${path}.ratings: nesne bekleniyor.`);
    const ratings: NonNullable<ComponentDefinition['ratings']> = {};
    for (const key of ['maxVoltage', 'maxCurrent', 'maxPower', 'maxReverseVoltage', 'minSupplyVoltage', 'maxSupplyVoltage'] as const) {
      const rating = value.ratings[key];
      if (rating === undefined) continue;
      if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) {
        throw new ProjectValidationError(`${path}.ratings.${key}: pozitif sonlu sayı bekleniyor.`);
      }
      ratings[key] = rating;
    }
    if (typeof value.ratings.source === 'string') ratings.source = value.ratings.source;
    definition.ratings = ratings;
  }
  return definition;
}

export function sanitizeDefinitions(value: unknown): ComponentDefinition[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ProjectValidationError('definitions: dizi bekleniyor.');
  return value.map((item, index) => sanitizeDefinition(item, `definitions[${index}]`));
}

export interface SanitizeLimits {
  maxComponents: number;
}

/**
 * Proje anlık görüntüsünü doğrular ve arındırılmış derin kopyasını döndürür.
 * Yapısal hatada `ProjectValidationError` fırlatır. Bağlantı düzeyi sorunlar
 * (geçersiz bacak, yinelenen kimlik ...) burada değil bağlantı analizinde bildirilir.
 */
export function sanitizeProject(input: unknown, limits: SanitizeLimits): Project {
  if (!isRecord(input)) throw new ProjectValidationError('proje bir nesne olmalı.');
  if (typeof input.schemaVersion !== 'string') throw new ProjectValidationError('schemaVersion alanı eksik.');
  const major = input.schemaVersion.split('.')[0];
  if (major !== SCHEMA_VERSION.split('.')[0]) {
    throw new ProjectValidationError(`schemaVersion ${input.schemaVersion} desteklenmiyor (beklenen ${SCHEMA_VERSION}).`);
  }
  const id = requireId(input.id, 'id');
  for (const field of ['components', 'nets', 'wires'] as const) {
    if (!Array.isArray(input[field])) throw new ProjectValidationError(`${field}: dizi bekleniyor.`);
  }
  const rawComponents = input.components as unknown[];
  if (rawComponents.length > limits.maxComponents) {
    throw new ProjectValidationError(`bileşen sayısı sınırı aşıldı (${rawComponents.length} > ${limits.maxComponents}).`);
  }

  const components: ComponentInstance[] = rawComponents.map((item, index) => {
    const path = `components[${index}]`;
    if (!isRecord(item)) throw new ProjectValidationError(`${path}: nesne bekleniyor.`);
    const component: ComponentInstance = {
      id: requireId(item.id, `${path}.id`),
      definitionId: requireId(item.definitionId, `${path}.definitionId`),
    };
    if (typeof item.reference === 'string') component.reference = item.reference;
    const parameters = optionalMap(item.parameters, `${path}.parameters`);
    if (parameters !== undefined) component.parameters = parameters;
    const state = optionalMap(item.state, `${path}.state`);
    if (state !== undefined) component.state = state;
    return component; // transform (3B konum) bilinçli olarak kopyalanmaz: bağlantı geometriden türetilmez.
  });

  const nets: Net[] = (input.nets as unknown[]).map((item, index) => {
    const path = `nets[${index}]`;
    if (!isRecord(item)) throw new ProjectValidationError(`${path}: nesne bekleniyor.`);
    if (!Array.isArray(item.pins)) throw new ProjectValidationError(`${path}.pins: dizi bekleniyor.`);
    const net: Net = {
      id: requireId(item.id, `${path}.id`),
      // Biçimsel olarak geçersiz başvurular korunur (bağlantı analizi tanılama üretir).
      pins: item.pins.map((pin) => pinReference(pin) ?? (sanitizeJson(pin, `${path}.pins`) as unknown as PinReference)),
    };
    if (typeof item.name === 'string') net.name = item.name;
    if (item.role === 'ground' || item.role === 'power' || item.role === 'signal') net.role = item.role;
    return net;
  });

  const wires: Wire[] = (input.wires as unknown[]).map((item, index) => {
    const path = `wires[${index}]`;
    if (!isRecord(item)) throw new ProjectValidationError(`${path}: nesne bekleniyor.`);
    const wire: Wire = {
      id: requireId(item.id, `${path}.id`),
      from: pinReference(item.from) ?? (undefined as unknown as PinReference),
      to: pinReference(item.to) ?? (undefined as unknown as PinReference),
    };
    if (typeof item.netId === 'string' && item.netId.length > 0) wire.netId = item.netId;
    return wire;
  });

  const settings: ProjectSettings = {};
  if (isRecord(input.settings) && isRecord(input.settings.simulation)) {
    const source = input.settings.simulation;
    const simulation: NonNullable<ProjectSettings['simulation']> = {};
    if (typeof source.groundNetId === 'string') simulation.groundNetId = source.groundNetId;
    if (source.groundPolicy === 'auto' || source.groundPolicy === 'require') simulation.groundPolicy = source.groundPolicy;
    if (typeof source.ambientTemperatureC === 'number' && Number.isFinite(source.ambientTemperatureC)) {
      simulation.ambientTemperatureC = source.ambientTemperatureC;
    }
    if (source.unsupportedComponentPolicy === 'warn-open' || source.unsupportedComponentPolicy === 'error') {
      simulation.unsupportedComponentPolicy = source.unsupportedComponentPolicy;
    }
    settings.simulation = simulation;
  }

  const project: Project = {
    schemaVersion: input.schemaVersion,
    id,
    name: typeof input.name === 'string' ? input.name : id,
    components,
    nets,
    wires,
    schematic: null, // şematik ve PCB belgeleri simülasyon için opaktır; kopyalanmaz.
    pcb: null,
    settings,
  };
  if (typeof input.revision === 'number' || typeof input.revision === 'string') project.revision = input.revision;
  const definitions = sanitizeDefinitions(input.definitions);
  if (definitions.length > 0) project.definitions = definitions;
  return project;
}

/** Doğrulama hatasını tanılamaya çevirir. */
export function reportValidationError(error: unknown, diagnostics: DiagnosticCollector): void {
  const detail = error instanceof Error ? error.message : String(error);
  diagnostics.add('PROJECT_INVALID', { params: { detail } });
}
