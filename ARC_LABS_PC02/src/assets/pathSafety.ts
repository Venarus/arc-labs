import { EngineError } from '../shared/errors';

/**
 * Asset paths in component definitions must be relative and portable.
 *
 * Rejected: absolute paths, drive letters, URL schemes, backslashes, parent directory
 * segments, percent-encoding, control characters and names that are reserved on Windows.
 */

const MAX_PATH_LENGTH = 512;
const FORBIDDEN_CHARACTERS = /[\\:*?"<>|%\u0000-\u001f\u007f]/;
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

export type PathSafetyProblem =
  | 'not-a-string'
  | 'empty'
  | 'too-long'
  | 'absolute'
  | 'forbidden-character'
  | 'parent-segment'
  | 'empty-segment'
  | 'reserved-name'
  | 'trailing-dot-or-space';

/** Returns the reason why `path` is unsafe, or null when it is a safe relative path. */
export function describeUnsafePath(path: unknown): PathSafetyProblem | null {
  if (typeof path !== 'string') {
    return 'not-a-string';
  }
  if (path.length === 0 || path.trim().length === 0) {
    return 'empty';
  }
  if (path.length > MAX_PATH_LENGTH) {
    return 'too-long';
  }
  if (path.startsWith('/') || path.startsWith('~')) {
    return 'absolute';
  }
  if (FORBIDDEN_CHARACTERS.test(path)) {
    return 'forbidden-character';
  }
  const segments = path.split('/');
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index] as string;
    if (segment === '.' && index === 0) {
      continue;
    }
    if (segment.length === 0) {
      return 'empty-segment';
    }
    if (segment === '..' || segment === '.') {
      return 'parent-segment';
    }
    if (WINDOWS_RESERVED_NAME.test(segment)) {
      return 'reserved-name';
    }
    if (segment.endsWith('.') || segment.endsWith(' ') || segment.startsWith(' ')) {
      return 'trailing-dot-or-space';
    }
  }
  return null;
}

export function isSafeRelativePath(path: unknown): path is string {
  return describeUnsafePath(path) === null;
}

/** Removes a leading "./" and returns the canonical form of a safe relative path. */
export function normalizeRelativePath(path: string): string {
  assertSafeRelativePath(path);
  return path.startsWith('./') ? path.slice(2) : path;
}

export function assertSafeRelativePath(path: unknown): asserts path is string {
  const problem = describeUnsafePath(path);
  if (problem !== null) {
    throw new EngineError('ASSET_PATH_UNSAFE', {
      path: typeof path === 'string' ? path.slice(0, 120) : String(path),
      reason: problem,
    });
  }
}

/** Joins a base location (URL or directory-like string) with a validated relative path. */
export function resolveAssetUrl(baseUrl: string, relativePath: string): string {
  const normalized = normalizeRelativePath(relativePath);
  const encoded = normalized.split('/').map(encodeURIComponent).join('/');
  if (baseUrl.length === 0) {
    return encoded;
  }
  return baseUrl.endsWith('/') ? `${baseUrl}${encoded}` : `${baseUrl}/${encoded}`;
}

/** Directory part of a safe relative path ("a/b/c.glb" -> "a/b/"). */
export function relativeDirectory(path: string): string {
  const normalized = normalizeRelativePath(path);
  const index = normalized.lastIndexOf('/');
  return index < 0 ? '' : normalized.slice(0, index + 1);
}
