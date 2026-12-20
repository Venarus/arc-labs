/**
 * Belirlenimci içerik özeti: proje anlık görüntülerini tanımlamak ve eskimiş
 * sonuçların güncel projeye uygulanmasını önlemek için kullanılır.
 * Kriptografik amaçlı DEĞİLDİR.
 */

/** Anahtarları sıralı, belirlenimci JSON metni üretir. */
export function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : JSON.stringify(String(value));
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  if (ArrayBuffer.isView(value)) {
    return `[${Array.from(value as unknown as ArrayLike<number>).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined && typeof record[key] !== 'function')
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
  }
  return 'null';
}

/** 53 bitlik karma (cyrb53 türevi), verilen tohumla. */
function hash53(text: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Metnin 106 bitlik onaltılık özeti. */
export function hashString(text: string): string {
  const a = hash53(text, 0x9e3779b1).toString(16).padStart(14, '0');
  const b = hash53(text, 0x85ebca6b).toString(16).padStart(14, '0');
  return `${a}${b}`;
}

/** Herhangi bir JSON benzeri değerin içerik özeti. */
export function contentHash(value: unknown): string {
  return hashString(stableStringify(value));
}

let counter = 0;

/** Oturum içinde benzersiz kimlik üretir (ör. simülasyon kimliği). */
export function uniqueId(prefix: string): string {
  counter = (counter + 1) % 0xffffff;
  const time = Date.now().toString(36);
  const random = Math.floor(Math.random() * 0xffffff)
    .toString(36)
    .padStart(4, '0');
  return `${prefix}-${time}-${counter.toString(36)}${random}`;
}
