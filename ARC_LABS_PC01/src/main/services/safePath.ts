import { realpath } from 'node:fs/promises';
import path from 'node:path';

const RESERVED_DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

function isInside(root: string, candidate: string): boolean {
  const normalize = (value: string): string => (process.platform === 'win32' ? value.toLowerCase() : value);
  const base = normalize(root);
  const target = normalize(candidate);
  return target === base || target.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
}

/**
 * Resolves a relative path inside `root` without touching the file system.
 * Returns null for anything that could escape the root or address a device:
 * absolute paths, "..", drive letters, alternate data streams, NUL bytes and
 * reserved Windows device names.
 */
export function resolveInside(root: string, relativePath: string): string | null {
  if (relativePath.length === 0 || relativePath.length > 1024) return null;
  if (/[\0:*?"<>|]/.test(relativePath) || /^[\\/]/.test(relativePath)) return null;
  const segments = relativePath.split(/[\\/]+/).filter((segment) => segment.length > 0);
  if (segments.length === 0) return null;
  for (const segment of segments) {
    if (segment === '.' || segment === '..' || RESERVED_DEVICE_NAME.test(segment) || /[. ]$/.test(segment)) return null;
  }
  const base = path.resolve(root);
  const candidate = path.resolve(base, ...segments);
  return isInside(base, candidate) && candidate !== base ? candidate : null;
}

/**
 * Like `resolveInside`, but also follows symbolic links/junctions and
 * verifies that the real location is still inside the real root.
 * Returns null when the file does not exist.
 */
export async function resolveExistingInside(root: string, relativePath: string): Promise<string | null> {
  const candidate = resolveInside(root, relativePath);
  if (!candidate) return null;
  try {
    const [realRoot, realCandidate] = await Promise.all([realpath(root), realpath(candidate)]);
    return isInside(realRoot, realCandidate) ? realCandidate : null;
  } catch {
    return null;
  }
}

/** Makes a user-visible name safe to use as a Windows file name (without extension). */
export function sanitizeFileName(name: string, fallback = 'proje'): string {
  const cleaned = name
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 120);
  if (cleaned.length === 0 || RESERVED_DEVICE_NAME.test(cleaned)) return fallback;
  return cleaned;
}
