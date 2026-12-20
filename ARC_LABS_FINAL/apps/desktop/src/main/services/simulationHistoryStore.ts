/**
 * The simulation history of every project, in the profile of the user: one file per project id
 * (`simulation-history/history-<id>.json`), never next to the project file. Each file holds the
 * summaries of the last runs (see core/simulation/history.ts), not their waveforms. Writes of one
 * project are queued, so two results that arrive together are both kept.
 */
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { isValidId } from '@notreda/core/src/core/ids';
import { safeJsonParse } from '@notreda/core/src/core/project/serialization';
import { appendRunRecord, RUN_HISTORY_VERSION, sanitizeRunHistory, sanitizeRunRecord, type SimulationRunRecord } from '@notreda/core/src/core/simulation/history';
import { AppError } from '@notreda/core/src/shared/result';
import { writeFileAtomic } from './atomicFile';

const MAX_FILE_BYTES = 8 * 1024 * 1024;

export class SimulationHistoryStore {
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(private readonly directory: string) {}

  private fileFor(projectId: unknown): string {
    if (!isValidId(projectId)) throw new AppError('INVALID_ARGUMENT', 'Invalid project id');
    return path.join(this.directory, `history-${projectId}.json`);
  }

  /** Runs one change of a project after the ones before it. */
  private queued<T>(projectId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(projectId) ?? Promise.resolve();
    const next = previous.then(task, task);
    this.queues.set(
      projectId,
      next.catch(() => undefined),
    );
    return next;
  }

  private async read(file: string): Promise<SimulationRunRecord[]> {
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size > MAX_FILE_BYTES) return [];
      return sanitizeRunHistory(safeJsonParse(await readFile(file, 'utf8')));
    } catch {
      // No history yet, or one that cannot be read: an empty history, the file is left alone.
      return [];
    }
  }

  /** The runs of a project, oldest first. */
  async list(projectId: unknown): Promise<SimulationRunRecord[]> {
    const file = this.fileFor(projectId);
    return this.queued(projectId as string, () => this.read(file));
  }

  /** Adds a run (a run with the same id is replaced); returns the history. */
  async append(projectId: unknown, value: unknown): Promise<SimulationRunRecord[]> {
    const file = this.fileFor(projectId);
    const run = sanitizeRunRecord(value);
    if (!run) throw new AppError('INVALID_ARGUMENT', 'Invalid simulation run');
    return this.queued(projectId as string, async () => {
      const runs = appendRunRecord(await this.read(file), run);
      await mkdir(this.directory, { recursive: true });
      await writeFileAtomic(file, `${JSON.stringify({ kind: 'arclabs.simulation-history', version: RUN_HISTORY_VERSION, projectId, runs })}\n`);
      return runs;
    });
  }

  async clear(projectId: unknown): Promise<SimulationRunRecord[]> {
    const file = this.fileFor(projectId);
    return this.queued(projectId as string, async () => {
      await rm(file, { force: true });
      return [];
    });
  }
}
