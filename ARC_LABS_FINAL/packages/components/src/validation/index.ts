/**
 * Runtime validation of catalog and component metadata (no external dependencies).
 * The JSON Schemas in /contracts describe the same structures for tooling; these functions add the
 * cross-field checks a schema cannot express (unique ids, pin references, safe paths, units).
 */
import { DEFAULT_LOCALE, formatMessage, type MessageKey } from '../locales/index.js';
import { SCHEMA_VERSION, type Locale } from '../shared/types.js';

export type ErrorCode =
  | 'CATALOG_NOT_LOADED'
  | 'COMPONENT_NOT_FOUND'
  | 'INVALID_PATH'
  | 'INVALID_CATALOG'
  | 'INVALID_DEFINITION'
  | 'DUPLICATE_ID'
  | 'LOAD_FAILED'
  | 'MISSING_ASSET'
  | 'UNKNOWN_PIN'
  | 'UNSUPPORTED_SCHEMA';

const ERROR_MESSAGES: Record<ErrorCode, MessageKey> = {
  CATALOG_NOT_LOADED: 'error.catalogNotLoaded',
  COMPONENT_NOT_FOUND: 'error.componentNotFound',
  INVALID_PATH: 'error.invalidPath',
  INVALID_CATALOG: 'error.invalidCatalog',
  INVALID_DEFINITION: 'error.invalidDefinition',
  DUPLICATE_ID: 'error.duplicateId',
  LOAD_FAILED: 'error.loadFailed',
  MISSING_ASSET: 'error.missingAsset',
  UNKNOWN_PIN: 'error.unknownPin',
  UNSUPPORTED_SCHEMA: 'error.unsupportedSchema',
};

/** Error with a stable machine-readable code and a localised (Turkish by default) message. */
export class ComponentLibraryError extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, string | number>;

  constructor(code: ErrorCode, details: Record<string, string | number> = {}, locale: Locale = DEFAULT_LOCALE) {
    super(formatMessage(ERROR_MESSAGES[code], details, locale));
    this.name = 'ComponentLibraryError';
    this.code = code;
    this.details = details;
  }
}

export interface ValidationIssue {
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

const PIN_TYPES = new Set([
  'passive', 'input', 'output', 'bidirectional', 'power-in', 'power-out', 'ground',
  'open-collector', 'open-drain', 'open-emitter', 'tri-state', 'analog-in', 'analog-out', 'no-connect',
]);
/** Lower-case letters, digits, hyphen, underscore and - for the namespaced IDs of expansion packages - dots. */
const IDENTIFIER = /^[a-z0-9][a-z0-9_.-]{0,127}$/;
const PIN_IDENTIFIER = /^[a-z0-9][a-z0-9_]*$/;

/**
 * A portable asset path: relative, forward slashes only, no drive letter, no URL scheme and no
 * `.`/`..` segments. Everything else is rejected to prevent path traversal.
 */
export function isSafeRelativePath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 512) {
    return false;
  }
  if (path.startsWith('/') || path.includes('\\') || path.includes(':') || path.includes('\0')) {
    return false;
  }
  if (/%2e|%2f|%5c/i.test(path)) {
    return false;
  }
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

export function assertSafeRelativePath(path: unknown, locale: Locale = DEFAULT_LOCALE): string {
  if (!isSafeRelativePath(path)) {
    throw new ComponentLibraryError('INVALID_PATH', { path: String(path) }, locale);
  }
  return path;
}

export function isSupportedSchemaVersion(version: unknown): boolean {
  return typeof version === 'string' && version.split('.')[0] === SCHEMA_VERSION.split('.')[0];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isVec3(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3 && value.every((item) => typeof item === 'number' && Number.isFinite(item));
}

/** Validate one ComponentDefinition document. Returns an empty list when the document is sound. */
export function validateComponentDefinition(value: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const error = (path: string, message: string): void => {
    issues.push({ path, message, severity: 'error' });
  };
  const warning = (path: string, message: string): void => {
    issues.push({ path, message, severity: 'warning' });
  };
  if (!isRecord(value)) {
    error('', 'tanım bir JSON nesnesi olmalıdır');
    return issues;
  }
  for (const field of ['schemaVersion', 'id', 'category', 'names', 'description', 'pins', 'physical', 'electrical',
    'assets', 'capabilities', 'mounting', 'validation', 'references']) {
    if (!(field in value)) {
      error(field, 'zorunlu alan eksik');
    }
  }
  if (issues.length > 0) {
    return issues;
  }
  if (!isSupportedSchemaVersion(value.schemaVersion)) {
    error('schemaVersion', `desteklenmeyen şema sürümü: ${String(value.schemaVersion)}`);
  }
  if (typeof value.id !== 'string' || !IDENTIFIER.test(value.id)) {
    error('id', 'kimlik küçük harf, rakam, tire, alt çizgi ve noktadan oluşmalıdır');
  }
  const names = value.names;
  if (!isRecord(names) || typeof names.tr !== 'string' || names.tr.trim() === '') {
    error('names.tr', 'Türkçe ad zorunludur');
  } else if (typeof names.en !== 'string' || names.en.trim() === '') {
    warning('names.en', 'İngilizce ad eksik');
  }
  const description = value.description;
  if (!isRecord(description) || typeof description.tr !== 'string' || description.tr.trim() === '') {
    error('description.tr', 'Türkçe teknik açıklama zorunludur');
  }

  const assets = value.assets;
  if (!isRecord(assets)) {
    error('assets', 'varlık yolları nesnesi eksik');
  } else {
    for (const key of ['model', 'metadata']) {
      if (!isSafeRelativePath(assets[key])) {
        error(`assets.${key}`, 'güvenli göreli yol değil');
      }
    }
    if (assets.thumbnail !== null && assets.thumbnail !== undefined && !isSafeRelativePath(assets.thumbnail)) {
      error('assets.thumbnail', 'güvenli göreli yol değil');
    }
  }

  const pinIds = new Set<string>();
  const pins = Array.isArray(value.pins) ? value.pins : [];
  // An accessory without electrical pins (a heat sink, a tool) says so in its capabilities.
  const pinless = isRecord(value.capabilities) && value.capabilities.electricalPins === 'not-applicable';
  if (!Array.isArray(value.pins) || (pins.length === 0 && !pinless)) {
    error('pins', 'en az bir pin tanımlanmalıdır');
  }
  pins.forEach((pin, index) => {
    const base = `pins[${index}]`;
    if (!isRecord(pin)) {
      error(base, 'pin bir nesne olmalıdır');
      return;
    }
    if (typeof pin.id !== 'string' || !PIN_IDENTIFIER.test(pin.id)) {
      error(`${base}.id`, 'geçersiz pin kimliği');
      return;
    }
    if (pinIds.has(pin.id)) {
      error(`${base}.id`, `yinelenen pin kimliği: ${pin.id}`);
    }
    pinIds.add(pin.id);
    if (typeof pin.electricalType !== 'string' || !PIN_TYPES.has(pin.electricalType)) {
      error(`${base}.electricalType`, `geçersiz elektriksel tip: ${String(pin.electricalType)}`);
    }
    const points = Array.isArray(pin.connectionPoints) ? pin.connectionPoints : [];
    if (points.length === 0) {
      error(`${base}.connectionPoints`, 'pinin fiziksel bağlantı noktası yok');
    }
    const pointIds = new Set<string>();
    points.forEach((point, pointIndex) => {
      const pointBase = `${base}.connectionPoints[${pointIndex}]`;
      if (!isRecord(point) || typeof point.id !== 'string') {
        error(pointBase, 'geçersiz bağlantı noktası');
        return;
      }
      if (pointIds.has(point.id)) {
        error(`${pointBase}.id`, `yinelenen bağlantı noktası kimliği: ${point.id}`);
      }
      pointIds.add(point.id);
      if (!isVec3(point.position)) {
        error(`${pointBase}.position`, 'konum [x, y, z] sayı dizisi olmalıdır');
      }
      if (!isVec3(point.direction)) {
        error(`${pointBase}.direction`, 'yön [x, y, z] sayı dizisi olmalıdır');
      } else if (Math.abs(Math.hypot(...point.direction) - 1) > 1e-3) {
        error(`${pointBase}.direction`, 'yön birim vektör olmalıdır');
      }
      if (typeof point.connector !== 'string' || point.connector === '') {
        error(`${pointBase}.connector`, 'konnektör tipi eksik');
      }
      if (point.node === null && typeof point.instanceIndex !== 'number') {
        error(`${pointBase}.node`, 'düğüm adı veya örnek dizini gereklidir');
      }
      if (point.anchorOffsetMm !== undefined && !isVec3(point.anchorOffsetMm)) {
        error(`${pointBase}.anchorOffsetMm`, 'bağlantı noktası kayması [x, y, z] sayı dizisi olmalıdır');
      }
    });
  });

  const internal = Array.isArray(value.internalConnections) ? value.internalConnections : [];
  internal.forEach((group, index) => {
    if (!Array.isArray(group) || group.length < 2) {
      error(`internalConnections[${index}]`, 'en az iki pin içermelidir');
      return;
    }
    for (const member of group) {
      if (typeof member !== 'string' || !pinIds.has(member)) {
        error(`internalConnections[${index}]`, `bilinmeyen pin: ${String(member)}`);
      }
    }
  });

  const electrical = value.electrical;
  const parameters = isRecord(electrical) && Array.isArray(electrical.parameters) ? electrical.parameters : [];
  const parameterIds = new Set<string>();
  parameters.forEach((parameter, index) => {
    const base = `electrical.parameters[${index}]`;
    if (!isRecord(parameter) || typeof parameter.id !== 'string') {
      error(base, 'geçersiz parametre');
      return;
    }
    if (parameterIds.has(parameter.id)) {
      error(`${base}.id`, `yinelenen parametre kimliği: ${parameter.id}`);
    }
    parameterIds.add(parameter.id);
    if (parameter.valueType === 'number') {
      const defaultValue = parameter.default;
      if (typeof defaultValue !== 'number' || !Number.isFinite(defaultValue)) {
        error(`${base}.default`, 'sayısal varsayılan değer gereklidir');
      } else {
        if (typeof parameter.min === 'number' && defaultValue < parameter.min) {
          error(`${base}.default`, 'varsayılan değer alt sınırın altında');
        }
        if (typeof parameter.max === 'number' && defaultValue > parameter.max) {
          error(`${base}.default`, 'varsayılan değer üst sınırın üstünde');
        }
      }
    }
  });

  const physical = value.physical;
  if (!isRecord(physical) || physical.units !== 'mm') {
    error('physical.units', 'fiziksel ölçüler milimetre olmalıdır');
  } else if (isRecord(physical.boundingBox)) {
    const { min, max } = physical.boundingBox as { min?: unknown; max?: unknown };
    if (!isVec3(min) || !isVec3(max)) {
      error('physical.boundingBox', 'min ve max [x, y, z] olmalıdır');
    } else {
      const largest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
      if (largest < 0.3 || largest > 1000) {
        error('physical.boundingBox', `olası birim hatası: en büyük ölçü ${largest.toFixed(3)} mm`);
      }
    }
  }
  return issues;
}

/** Validate the catalog index. */
export function validateCatalog(value: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const error = (path: string, message: string): void => {
    issues.push({ path, message, severity: 'error' });
  };
  if (!isRecord(value)) {
    error('', 'katalog bir JSON nesnesi olmalıdır');
    return issues;
  }
  if (!isSupportedSchemaVersion(value.schemaVersion)) {
    error('schemaVersion', `desteklenmeyen şema sürümü: ${String(value.schemaVersion)}`);
  }
  if (!Array.isArray(value.components)) {
    error('components', 'bileşen listesi eksik');
    return issues;
  }
  if (!Array.isArray(value.categories)) {
    error('categories', 'kategori listesi eksik');
  }
  const seen = new Set<string>();
  value.components.forEach((entry, index) => {
    const base = `components[${index}]`;
    if (!isRecord(entry) || typeof entry.id !== 'string' || !IDENTIFIER.test(entry.id)) {
      error(`${base}.id`, 'geçersiz bileşen kimliği');
      return;
    }
    if (seen.has(entry.id)) {
      error(`${base}.id`, `yinelenen bileşen kimliği: ${entry.id}`);
    }
    seen.add(entry.id);
    const names = entry.names;
    if (!isRecord(names) || typeof names.tr !== 'string' || names.tr === '') {
      error(`${base}.names.tr`, 'Türkçe ad zorunludur');
    }
    const assets = entry.assets;
    if (!isRecord(assets) || !isSafeRelativePath(assets.model) || !isSafeRelativePath(assets.metadata)) {
      error(`${base}.assets`, 'model ve metadata yolları güvenli göreli yol olmalıdır');
    } else if (assets.thumbnail !== null && assets.thumbnail !== undefined && !isSafeRelativePath(assets.thumbnail)) {
      error(`${base}.assets.thumbnail`, 'güvenli göreli yol değil');
    }
  });
  return issues;
}
