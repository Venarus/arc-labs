import type { Id, PinReference } from './types';

/** Produces a new unique identifier for the given object class prefix. */
export type IdGenerator = (prefix: string) => Id;

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

function randomToken(length: number): string {
  const bytes = new Uint8Array(length);
  const cryptoObject = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoObject?.getRandomValues) {
    cryptoObject.getRandomValues(bytes);
  } else {
    for (let index = 0; index < length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  let token = '';
  for (let index = 0; index < length; index += 1) {
    token += ALPHABET[(bytes[index] ?? 0) % ALPHABET.length];
  }
  return token;
}

/** Random, collision resistant identifiers: `<prefix>_<12 base36 chars>`. */
export const randomIdGenerator: IdGenerator = (prefix) => `${prefix}_${randomToken(12)}`;

/**
 * Deterministic identifiers (`<namespace>_<prefix><n>`), used for reproducible
 * example projects, benchmarks and tests.
 */
export function createSequentialIdGenerator(namespace: string): IdGenerator {
  const counters = new Map<string, number>();
  return (prefix) => {
    const next = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, next);
    return namespace === '' ? `${prefix}${next}` : `${namespace}_${prefix}${next}`;
  };
}

const PIN_KEY_SEPARATOR = '\u001f';

/** Map key for a component pin. The separator cannot appear in validated identifiers. */
export function pinKey(componentId: Id, pinId: string): string {
  return `${componentId}${PIN_KEY_SEPARATOR}${pinId}`;
}

export function pinRefKey(ref: PinReference): string {
  return pinKey(ref.componentId, ref.pinId);
}

export function parsePinKey(key: string): PinReference {
  const index = key.indexOf(PIN_KEY_SEPARATOR);
  return { componentId: key.slice(0, index), pinId: key.slice(index + 1) };
}

/** Identifier of one pad of a placed footprint: `<footprintInstanceId>#<padIndex>`. */
export function padObjectId(footprintInstanceId: Id, padIndex: number): string {
  return `${footprintInstanceId}#${padIndex}`;
}

/**
 * FNV-1a 32 bit hash rendered as 8 hex characters. Used for cache keys and
 * change detection only – never for security.
 */
export function hashString(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** JSON with sorted object keys, so equal data always yields the same text. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
}

const VALID_ID = /^[A-Za-z0-9_.:+\-$#@/]{1,128}$/;

/** Identifiers accepted from imported documents. */
export function isValidId(value: unknown): value is Id {
  return typeof value === 'string' && VALID_ID.test(value);
}
