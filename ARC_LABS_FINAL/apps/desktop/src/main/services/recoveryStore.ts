import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { isValidId } from '@notreda/core/src/core/ids';
import { loadProjectFromValue, MAX_PROJECT_FILE_BYTES, safeJsonParse, type LoadedProject } from '@notreda/core/src/core/project/serialization';
import type { Project } from '@notreda/shared';
import type { RecoveryEntry } from '@notreda/core/src/shared/ipc';
import { AppError } from '@notreda/core/src/shared/result';
import { writeFileAtomic } from './atomicFile';

interface RecoveryFile {
  kind: 'notreda.recovery';
  version: 1;
  projectId: string;
  projectName: string;
  originalPath: string | null;
  savedAt: string;
  document: unknown;
}

function isRecoveryFile(value: unknown): value is RecoveryFile {
  if (typeof value !== 'object' || value === null) return false;
  const file = value as Record<string, unknown>;
  return (
    file.kind === 'notreda.recovery' &&
    file.version === 1 &&
    isValidId(file.projectId) &&
    typeof file.projectName === 'string' &&
    typeof file.savedAt === 'string' &&
    (file.originalPath === null || (typeof file.originalPath === 'string' && path.isAbsolute(file.originalPath))) &&
    typeof file.document === 'object' &&
    file.document !== null
  );
}

export interface RecoveredProject extends LoadedProject {
  originalPath: string | null;
}

/**
 * Crash-recovery snapshots of unsaved work, kept in the user data folder —
 * never next to (or instead of) the user's project file. A snapshot is
 * removed after a successful save or when the user discards it.
 */
export class RecoveryStore {
  constructor(
    private readonly directory: string,
    private readonly maxEntries = 20,
  ) {}

  private fileFor(projectId: string): string {
    if (!isValidId(projectId)) throw new AppError('INVALID_ARGUMENT', 'Invalid project id');
    return path.join(this.directory, `recovery-${projectId}.json`);
  }

  async write(project: Project, originalPath: string | null, now: Date = new Date()): Promise<RecoveryEntry> {
    const file: RecoveryFile = {
      kind: 'notreda.recovery',
      version: 1,
      projectId: project.id,
      projectName: project.name,
      originalPath,
      savedAt: now.toISOString(),
      document: project,
    };
    const text = JSON.stringify(file);
    if (Buffer.byteLength(text, 'utf8') > MAX_PROJECT_FILE_BYTES) throw new AppError('FILE_TOO_LARGE', 'The recovery snapshot is too large');
    await mkdir(this.directory, { recursive: true });
    await writeFileAtomic(this.fileFor(project.id), text);
    await this.prune();
    return { id: project.id, projectName: project.name, savedAt: file.savedAt, originalPath };
  }

  private async readFileEntry(filePath: string): Promise<RecoveryFile | null> {
    try {
      const info = await stat(filePath);
      if (!info.isFile() || info.size > MAX_PROJECT_FILE_BYTES) return null;
      const parsed = safeJsonParse(await readFile(filePath, 'utf8'));
      return isRecoveryFile(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  private async files(): Promise<string[]> {
    try {
      const names = await readdir(this.directory);
      return names.filter((name) => /^recovery-.+\.json$/.test(name)).map((name) => path.join(this.directory, name));
    } catch {
      return [];
    }
  }

  /** Readable snapshots, newest first. Damaged files are skipped, not deleted. */
  async list(): Promise<RecoveryEntry[]> {
    const entries: RecoveryEntry[] = [];
    for (const filePath of await this.files()) {
      const file = await this.readFileEntry(filePath);
      if (file) entries.push({ id: file.projectId, projectName: file.projectName, savedAt: file.savedAt, originalPath: file.originalPath });
    }
    return entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  /** Loads and validates a snapshot exactly like a project file. */
  async read(projectId: string): Promise<RecoveredProject> {
    const filePath = this.fileFor(projectId);
    const file = await this.readFileEntry(filePath);
    if (!file) {
      const missing = await stat(filePath).then(
        () => false,
        () => true,
      );
      throw new AppError(missing ? 'RECOVERY_NOT_FOUND' : 'RECOVERY_INVALID', `Recovery snapshot ${projectId} cannot be read`);
    }
    try {
      return { ...loadProjectFromValue(file.document), originalPath: file.originalPath };
    } catch (error) {
      const details = error instanceof AppError ? [error.message, ...(error.details ?? [])] : undefined;
      throw new AppError('RECOVERY_INVALID', `Recovery snapshot ${projectId} is not a valid project`, details);
    }
  }

  async discard(projectId: string): Promise<boolean> {
    try {
      await rm(this.fileFor(projectId));
      return true;
    } catch {
      return false;
    }
  }

  /** Keeps only the newest snapshots so the folder cannot grow without bound. */
  private async prune(): Promise<void> {
    const entries = await this.list();
    for (const entry of entries.slice(this.maxEntries)) await this.discard(entry.id);
  }
}
