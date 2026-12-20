import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS, mergeSettings, sanitizeSettings, type AppSettings } from '@notreda/core/src/shared/settings';
import { writeFileAtomic } from './atomicFile';

export interface SettingsLoadOutcome {
  settings: AppSettings;
  /** Set when an unreadable settings file was moved aside. */
  corruptBackupPath?: string;
}

/**
 * Application settings persisted as JSON in the user data folder. A damaged
 * file never blocks startup: it is moved aside and defaults are used.
 */
export class SettingsStore {
  private settings: AppSettings = DEFAULT_SETTINGS;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  /** Synchronous on purpose: GPU acceleration must be decided before the app is ready. */
  loadSync(): SettingsLoadOutcome {
    if (!existsSync(this.filePath)) {
      this.settings = DEFAULT_SETTINGS;
      return { settings: this.settings };
    }
    try {
      const text = readFileSync(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('Settings must be an object');
      this.settings = sanitizeSettings(parsed);
      return { settings: this.settings };
    } catch {
      const corruptBackupPath = `${this.filePath}.corrupt-${Date.now()}`;
      try {
        renameSync(this.filePath, corruptBackupPath);
      } catch {
        /* If the file cannot be moved it is simply overwritten on the next save. */
      }
      this.settings = DEFAULT_SETTINGS;
      return { settings: this.settings, corruptBackupPath };
    }
  }

  get(): AppSettings {
    return this.settings;
  }

  async update(patch: unknown): Promise<AppSettings> {
    this.settings = mergeSettings(this.settings, patch);
    await this.persist();
    return this.settings;
  }

  async reset(): Promise<AppSettings> {
    this.settings = DEFAULT_SETTINGS;
    await this.persist();
    return this.settings;
  }

  private persist(): Promise<unknown> {
    const snapshot = this.settings;
    this.pending = this.pending
      .catch(() => undefined)
      .then(() => {
        mkdirSync(path.dirname(this.filePath), { recursive: true });
        return writeFileAtomic(this.filePath, `${JSON.stringify(snapshot, null, 2)}\n`);
      });
    return this.pending;
  }
}
