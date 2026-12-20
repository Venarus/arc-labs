/**
 * File-name and path validation used by the Electron shell of the preview
 * application. Mirrors src/export/paths.ts (the two are compared in
 * tests/export.test.ts).
 */
'use strict';

const path = require('node:path');

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** True for a plain file name: no directories, no traversal, no reserved or hidden names. */
function isSafeFileName(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 120) {
    return false;
  }
  if (name !== name.trim() || name.endsWith('.') || name.startsWith('.')) {
    return false;
  }
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name) || name.includes('..')) {
    return false;
  }
  return !RESERVED.test(name);
}

/** Absolute path of `name` inside `directory`, or null when it would escape the directory. */
function resolveInside(directory, name) {
  if (!isSafeFileName(name)) {
    return null;
  }
  const base = path.resolve(directory);
  const target = path.resolve(base, name);
  const relative = path.relative(base, target);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  return target;
}

module.exports = { isSafeFileName, resolveInside };
