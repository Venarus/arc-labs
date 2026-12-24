/**
 * A project as a text that fits into a link: everything that makes the circuit, nothing that the library of the
 * receiver has anyway. Identifiers become short, the definitions of the library stay out, the rest is deflated.
 *
 * The code starts with its format ("1") and holds only letters, digits, "-" and "_", so that no program that
 * carries links changes it. What comes in is not trusted: its size is limited while it is unpacked and the document
 * is validated like every project file.
 */
import type { ComponentDefinition, Project } from '@notreda/shared';
import { AppError } from '../../shared/result';
import { embeddedDefinitionResolver, type DefinitionResolver } from './definitions';
import { asImportedCopy } from './exchange';
import { loadProjectFromValue, safeJsonParse, type LoadedProject } from './serialization';

const FORMAT = '1';
const MAX_CODE = 4_000_000;
const MAX_TEXT = 16_000_000;
/** Where the browser version answers; a link carries the circuit behind the "#", which is never sent to a server. */
export const SHARE_SITE = 'https://venarus.github.io/arc-labs/';
export const SHARE_SCHEME = 'arclabs';
const SHARE_KEY = 'devre';

const ID = /^[A-Za-z]{1,12}[-_][0-9a-fA-F-]{16,40}$|^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Calls back with every string that is the `id` of something. */
function eachId(value: unknown, found: (id: string) => void): void {
  if (Array.isArray(value)) for (const entry of value) eachId(entry, found);
  else if (isRecord(value)) {
    if (typeof value.id === 'string') found(value.id);
    for (const entry of Object.values(value)) eachId(entry, found);
  }
}

/** The same value with other names for its identifiers, as values and as keys, and numbers without noise. */
function rename(value: unknown, names: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return names.get(value) ?? value;
  if (typeof value === 'number') return Number.isInteger(value) ? value : Number(value.toPrecision(10));
  if (Array.isArray(value)) return value.map((entry) => rename(entry, names));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, entry]) => [names.get(key) ?? key, rename(entry, names)]));
  return value;
}

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0));

/** Runs bytes through a (de)compressor and gives up when more comes out than allowed. */
async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const reader = new Blob([bytes]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, Uint8Array<ArrayBuffer>>).getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel().catch(() => undefined);
      throw new AppError('FILE_TOO_LARGE', 'The shared circuit is too large');
    }
    parts.push(value);
  }
  const whole = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

/** The project as a code. Definitions the library does not know (or knows differently by name) travel along. */
export async function packProject(project: Project, library: DefinitionResolver): Promise<string> {
  const used = new Set(project.components.map((component) => component.definitionId));
  const embedded = embeddedDefinitionResolver(project);
  const definitions = [...used].flatMap((id): ComponentDefinition[] => {
    const own = embedded(id);
    return own && (id.startsWith('own.') || !library(id)) ? [own] : [];
  });
  const slim = { ...project, definitions };
  const names = new Map<string, string>();
  eachId(slim, (id) => {
    if (ID.test(id) && !names.has(id)) names.set(id, `i${(names.size + 1).toString(36)}`);
  });
  // Ten letters for the project itself: the receiver gives it an identifier of its own.
  const text = JSON.stringify(rename(slim, names));
  const packed = await through(new TextEncoder().encode(text), new CompressionStream('deflate-raw'), MAX_CODE);
  return FORMAT + toBase64Url(packed);
}

/** Reads a code; the result is a copy of its own, as if a file had been imported. */
export async function unpackProject(code: string, library: DefinitionResolver): Promise<LoadedProject> {
  const wrong = (): never => {
    throw new AppError('PROJECT_PARSE_ERROR', 'This is not a circuit shared from Arc Labs');
  };
  if (code.length > MAX_CODE || !/^1[A-Za-z0-9_-]{8,}$/.test(code)) return wrong();
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await through(fromBase64Url(code.slice(1)), new DecompressionStream('deflate-raw'), MAX_TEXT));
  } catch (error) {
    if (error instanceof AppError) throw error;
    return wrong();
  }
  const document = safeJsonParse(text);
  if (!isRecord(document) || !Array.isArray(document.components)) return wrong();
  const carried = new Map((Array.isArray(document.definitions) ? document.definitions : []).filter(isRecord).map((definition) => [String(definition.id), definition] as const));
  const needed = new Set(document.components.filter(isRecord).map((component) => String(component.definitionId)));
  const definitions = [...needed].flatMap((id) => {
    const definition = carried.get(id) ?? library(id);
    return definition ? [definition] : [];
  });
  return asImportedCopy(loadProjectFromValue({ ...document, definitions }, { resolver: library }));
}

/* ------------------------------------------------------------------ */
/* Links                                                               */
/* ------------------------------------------------------------------ */

export const webLink = (code: string, site = SHARE_SITE): string => `${site}#${SHARE_KEY}=${code}`;
export const appLink = (code: string): string => `${SHARE_SCHEME}://${SHARE_KEY}/${code}`;

/** Finds the code in whatever was pasted: a link of either kind, a message around it, or the code alone. */
export function codeIn(text: string): string | null {
  const joined = text.trim();
  const link = new RegExp(`(?:#${SHARE_KEY}=|${SHARE_SCHEME}://${SHARE_KEY}/)(1[A-Za-z0-9_-]{8,})`).exec(joined)?.[1];
  if (link) return link;
  // A code that was broken into lines by a mail program.
  const alone = joined.replace(/\s+/g, '');
  return /^1[A-Za-z0-9_-]{40,}$/.test(alone) ? alone : null;
}
