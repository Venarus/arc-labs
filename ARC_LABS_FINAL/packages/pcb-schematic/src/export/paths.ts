/**
 * Safe file naming for exports. Exported files are produced in memory with
 * RELATIVE names only; whoever writes them to disk must resolve them with
 * `resolveInsideDirectory`, which rejects anything that would escape the
 * chosen folder (path traversal, absolute paths, drive letters, device names).
 */
import { ModuleError } from '../shared/errors';

const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Turns arbitrary text (for example a project name) into a portable file name stem. */
export function sanitizeFileStem(name: string, fallback = 'notreda-pcb'): string {
  const map: Record<string, string> = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' };
  let stem = Array.from(name)
    .map((char) => map[char] ?? char)
    .join('')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 64);
  if (stem === '' || RESERVED.test(stem)) {
    stem = fallback;
  }
  return stem;
}

/** True for a plain relative file name without directories or special segments. */
export function isSafeRelativeName(name: string): boolean {
  if (typeof name !== 'string' || name === '' || name.length > 200) {
    return false;
  }
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name)) {
    return false;
  }
  if (name === '.' || name === '..' || name.endsWith('.') || name.endsWith(' ')) {
    return false;
  }
  const stem = name.split('.')[0] ?? '';
  return !RESERVED.test(stem);
}

/**
 * Joins a directory and an export file name and guarantees the result stays
 * inside the directory. Works on strings so it can be used in the Electron
 * main process and in tests alike. Throws ModuleError('UNSAFE_PATH').
 */
export function resolveInsideDirectory(directory: string, fileName: string, separator: '/' | '\\' = '/'): string {
  if (!isSafeRelativeName(fileName)) {
    throw new ModuleError('UNSAFE_PATH', `Refusing to write an unsafe file name: "${fileName}"`);
  }
  if (typeof directory !== 'string' || directory === '' || directory.includes('\u0000')) {
    throw new ModuleError('UNSAFE_PATH', 'Export directory is not valid');
  }
  const base = directory.replace(/[\\/]+$/, '');
  return `${base}${separator}${fileName}`;
}

/**
 * True for a relative, portable asset path such as "models/dip8.glb": forward
 * slashes only, no drive letter, no leading slash, no URL scheme, no "." or
 * ".." segments. Used for the 3D model references of imported footprints.
 */
export function isPortableAssetPath(path: unknown, extensions: readonly string[] = ['glb', 'gltf']): path is string {
  if (typeof path !== 'string' || path === '' || path.length > 260) {
    return false;
  }
  if (/[\\:*?"<>|\u0000-\u001f]/.test(path) || path.startsWith('/')) {
    return false;
  }
  const segments = path.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..' || segment.endsWith('.') || segment.endsWith(' '))) {
    return false;
  }
  const extension = (segments[segments.length - 1] ?? '').split('.').pop()?.toLowerCase() ?? '';
  return extensions.includes(extension);
}
