/**
 * Stable unique identifiers for project entities.
 *
 * IDs are generated once when an entity is created and never change afterwards.
 * They carry no meaning; the prefix only helps when reading project files.
 */

export type IdPrefix = 'prj' | 'cmp' | 'wire' | 'net' | 'cmd' | 'batch' | 'sim';

export type IdFactory = (prefix: IdPrefix) => string;

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let index = 0; index < byteCount; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  let text = '';
  for (const byte of bytes) {
    text += byte.toString(16).padStart(2, '0');
  }
  return text;
}

function uuid(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  const hex = randomHex(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${((parseInt(hex.slice(16, 17), 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

/** Default ID factory: `<prefix>_<uuid v4>`. */
export const createId: IdFactory = (prefix) => `${prefix}_${uuid()}`;

/** Deterministic ID factory for tests and reproducible fixtures. */
export function createSequentialIdFactory(seed = 0): IdFactory {
  let counter = seed;
  return (prefix) => {
    counter += 1;
    return `${prefix}_${counter.toString().padStart(6, '0')}`;
  };
}

/**
 * Every identifier the shared contract allows (`^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$`) is valid
 * here as well. The engine additionally accepts ':' after the first character.
 */
const ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/;

/** IDs must be short printable tokens so they are safe in file names, DOM attributes and logs. */
export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

const PIN_KEY_SEPARATOR = '\u0000';

/** Stable map key for a pin reference. */
export function pinKey(componentId: string, pinId: string): string {
  return `${componentId}${PIN_KEY_SEPARATOR}${pinId}`;
}

export function parsePinKey(key: string): { componentId: string; pinId: string } {
  const index = key.indexOf(PIN_KEY_SEPARATOR);
  return { componentId: key.slice(0, index), pinId: key.slice(index + 1) };
}
