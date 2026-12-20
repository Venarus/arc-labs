import { ID_PATTERN } from '../shared/contract/schemas';
import type { Id } from '../shared/contract/types';

const idExpression = new RegExp(ID_PATTERN, 'u');

interface CryptoLike {
  randomUUID?: () => string;
  getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
}

function randomUuid(): string {
  const cryptoApi = (globalThis as { crypto?: CryptoLike }).crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  if (!cryptoApi?.getRandomValues) throw new Error('A cryptographically secure random source is required');
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10).join('')}`;
}

export type IdPrefix = 'prj' | 'cmp' | 'net' | 'wire' | 'sheet' | 'sim' | 'msg' | 'id';

/** Creates a stable, globally unique identifier such as `cmp_3f2b...`. */
export function createId(prefix: IdPrefix = 'id'): Id {
  return `${prefix}_${randomUuid()}`;
}

export function isValidId(value: unknown): value is Id {
  return typeof value === 'string' && idExpression.test(value);
}
