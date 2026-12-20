import { createHash, randomBytes } from 'node:crypto';
import { copyFile, open, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '@notreda/core/src/shared/result';

export interface AtomicWriteOptions {
  /** Keep the previous version as `<file>.bak` before replacing it. */
  backup?: boolean;
  /** Test hook that runs after the temporary file is verified and before the target is replaced. */
  beforeReplace?: () => void | Promise<void>;
}

const RETRYABLE = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

async function exists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

/** `rename` with retries: on Windows antivirus and indexers may briefly lock the target. */
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (attempt >= 5 || !RETRYABLE.has(code)) throw error;
      await sleep(40 * 2 ** attempt);
    }
  }
}

/**
 * Writes a file atomically:
 *   1. write the new content to a temporary file in the same folder and flush it to disk,
 *   2. read it back and compare checksums,
 *   3. optionally copy the current file to `<file>.bak`,
 *   4. rename the temporary file over the target (atomic on NTFS).
 * When any step fails the target keeps its previous content and the
 * temporary file is removed.
 */
export async function writeFileAtomic(targetPath: string, data: string | Uint8Array, options: AtomicWriteOptions = {}): Promise<{ bytes: number }> {
  const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
  const directory = path.dirname(targetPath);
  const temporary = path.join(directory, `.${path.basename(targetPath)}.${randomBytes(6).toString('hex')}.tmp`);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(temporary, 'wx');
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;

    const written = await readFile(temporary);
    if (written.length !== bytes.length || sha256(written) !== sha256(bytes)) {
      throw new Error('Verification of the temporary file failed');
    }
    await options.beforeReplace?.();

    if (options.backup && (await exists(targetPath))) {
      const backupTemporary = `${targetPath}.bak.${randomBytes(4).toString('hex')}.tmp`;
      try {
        await copyFile(targetPath, backupTemporary);
        await renameWithRetry(backupTemporary, `${targetPath}.bak`);
      } catch (error) {
        await rm(backupTemporary, { force: true }).catch(() => undefined);
        throw error;
      }
    }
    await renameWithRetry(temporary, targetPath);
    return { bytes: bytes.length };
  } catch (error) {
    await handle?.close().catch(() => undefined);
    await rm(temporary, { force: true }).catch(() => undefined);
    if (error instanceof AppError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new AppError('IO_WRITE_FAILED', `Could not write ${path.basename(targetPath)}: ${reason}`);
  }
}
