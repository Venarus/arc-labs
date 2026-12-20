import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adoptLegacyProfile } from '../../src/main/legacyProfile';

let appData: string;
let userData: string;
let legacy: string;

beforeEach(() => {
  appData = mkdtempSync(path.join(os.tmpdir(), 'arc-profile-'));
  userData = path.join(appData, 'Arc Labs');
  legacy = path.join(appData, 'NOTREDA Labs');
  mkdirSync(userData, { recursive: true });
});

afterEach(() => {
  rmSync(appData, { recursive: true, force: true });
});

function writeLegacyProfile(): void {
  mkdirSync(path.join(legacy, 'recovery'), { recursive: true });
  mkdirSync(path.join(legacy, 'logs'), { recursive: true });
  writeFileSync(path.join(legacy, 'settings.json'), '{"language":"tr"}');
  writeFileSync(path.join(legacy, 'recent-projects.json'), '[{"path":"C:/devre.arclabs"}]');
  writeFileSync(path.join(legacy, 'recovery', 'snapshot.json'), '{"id":"p1"}');
  writeFileSync(path.join(legacy, 'logs', 'notreda.log'), 'old log');
}

describe('profile of the installation under the earlier name', () => {
  it('is taken over on the first start: settings, recent projects and recovery copies, not the logs', () => {
    writeLegacyProfile();
    const result = adoptLegacyProfile(userData, appData);
    expect(result.source).toBe(legacy);
    expect(result.copied.sort()).toEqual(['recent-projects.json', 'recovery', 'settings.json']);
    expect(result.problems).toEqual([]);
    expect(readFileSync(path.join(userData, 'settings.json'), 'utf8')).toBe('{"language":"tr"}');
    expect(readFileSync(path.join(userData, 'recovery', 'snapshot.json'), 'utf8')).toBe('{"id":"p1"}');
    expect(existsSync(path.join(userData, 'logs'))).toBe(false);
    // The old folder is left as it was.
    expect(readFileSync(path.join(legacy, 'settings.json'), 'utf8')).toBe('{"language":"tr"}');
  });

  it('never overwrites a profile that is already in use', () => {
    writeLegacyProfile();
    writeFileSync(path.join(userData, 'settings.json'), '{"language":"en"}');
    const result = adoptLegacyProfile(userData, appData);
    expect(result).toEqual({ source: null, copied: [], problems: [] });
    expect(readFileSync(path.join(userData, 'settings.json'), 'utf8')).toBe('{"language":"en"}');
    expect(existsSync(path.join(userData, 'recent-projects.json'))).toBe(false);
  });

  it('does nothing when there was no earlier installation', () => {
    expect(adoptLegacyProfile(userData, appData)).toEqual({ source: null, copied: [], problems: [] });
  });
});
