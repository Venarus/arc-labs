import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { RecentProject } from '@notreda/core/src/shared/ipc';
import { writeFileAtomic } from './atomicFile';

interface StoredEntry {
  path: string;
  name: string;
  lastOpenedAt: string;
}

const isStoredEntry = (value: unknown): value is StoredEntry => {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.path === 'string' && typeof entry.name === 'string' && typeof entry.lastOpenedAt === 'string' && path.isAbsolute(entry.path);
};

/** Stable, opaque id of a file path. The renderer only ever sends this id back. */
export function recentIdFor(filePath: string): string {
  const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
  return createHash('sha256').update(key).digest('hex').slice(0, 20);
}

/** The "recent projects" list, owned by the main process. */
export class RecentProjectsStore {
  private entries: StoredEntry[] | null = null;

  constructor(
    private readonly filePath: string,
    private readonly limit = 12,
  ) {}

  private async load(): Promise<StoredEntry[]> {
    if (this.entries) return this.entries;
    try {
      const parsed: unknown = JSON.parse(await readFile(this.filePath, 'utf8'));
      const list = typeof parsed === 'object' && parsed !== null ? (parsed as { entries?: unknown }).entries : undefined;
      this.entries = Array.isArray(list) ? list.filter(isStoredEntry).slice(0, this.limit) : [];
    } catch {
      this.entries = [];
    }
    return this.entries;
  }

  private async persist(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFileAtomic(this.filePath, `${JSON.stringify({ version: 1, entries: this.entries ?? [] }, null, 2)}\n`);
  }

  async list(): Promise<RecentProject[]> {
    const entries = await this.load();
    return entries.map((entry) => ({
      id: recentIdFor(entry.path),
      name: entry.name,
      filePath: entry.path,
      fileName: path.basename(entry.path),
      lastOpenedAt: entry.lastOpenedAt,
      exists: existsSync(entry.path),
    }));
  }

  /** Path for an id that came from the renderer, or undefined when it is not in the list. */
  async pathFor(id: string): Promise<string | undefined> {
    const entries = await this.load();
    return entries.find((entry) => recentIdFor(entry.path) === id)?.path;
  }

  async add(filePath: string, name: string, now: Date = new Date()): Promise<void> {
    const entries = await this.load();
    const id = recentIdFor(filePath);
    this.entries = [
      { path: filePath, name: name.slice(0, 200), lastOpenedAt: now.toISOString() },
      ...entries.filter((entry) => recentIdFor(entry.path) !== id),
    ].slice(0, this.limit);
    await this.persist();
  }

  async remove(id: string): Promise<void> {
    const entries = await this.load();
    this.entries = entries.filter((entry) => recentIdFor(entry.path) !== id);
    await this.persist();
  }

  async clear(): Promise<void> {
    this.entries = [];
    await this.persist();
  }
}
