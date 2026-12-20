/**
 * The application was called NOTREDA Labs up to version 0.10.0. Its settings, the list of recent
 * projects and the recovery copies lived in the per-user folder of that name; the first start
 * under the new name takes them over, so that nobody loses unsaved work or settings to a rename.
 *
 * The old folder is only read. Logs and the browser session are not copied.
 */
import { cpSync, existsSync } from 'node:fs';
import path from 'node:path';

/** Folder names the application used for its per-user data before it was renamed. */
export const LEGACY_PROFILE_NAMES = ['NOTREDA Labs'] as const;

/** What is taken over: the files the main process keeps, and the recovery copies of unsaved projects. */
const CARRIED_ENTRIES = ['settings.json', 'recent-projects.json', 'window-state.json', 'recovery'] as const;

export interface LegacyProfileResult {
  /** The folder the data was taken from, or null when nothing was copied. */
  source: string | null;
  copied: string[];
  /** Why nothing or not everything was copied; empty when there was nothing to report. */
  problems: string[];
}

/**
 * Copies the data of an earlier installation into `userData` when `userData` has no settings
 * yet. `appData` is the folder that holds the per-user folders of all applications.
 */
export function adoptLegacyProfile(userData: string, appData: string): LegacyProfileResult {
  const result: LegacyProfileResult = { source: null, copied: [], problems: [] };
  // A profile that is already in use is never overwritten.
  if (CARRIED_ENTRIES.some((entry) => existsSync(path.join(userData, entry)))) return result;
  for (const name of LEGACY_PROFILE_NAMES) {
    const legacy = path.join(appData, name);
    if (path.resolve(legacy) === path.resolve(userData) || !existsSync(legacy)) continue;
    for (const entry of CARRIED_ENTRIES) {
      const from = path.join(legacy, entry);
      if (!existsSync(from)) continue;
      try {
        cpSync(from, path.join(userData, entry), { recursive: true, errorOnExist: false, force: false });
        result.copied.push(entry);
      } catch (error) {
        result.problems.push(`${entry}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (result.copied.length > 0 || result.problems.length > 0) {
      result.source = legacy;
      return result;
    }
  }
  return result;
}
