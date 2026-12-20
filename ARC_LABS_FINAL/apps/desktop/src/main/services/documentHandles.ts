import { randomBytes } from 'node:crypto';

/**
 * Maps opaque handles to file paths chosen by the user in native dialogs.
 * The renderer never supplies a path for writing — only a handle — so a
 * compromised renderer cannot make the main process overwrite arbitrary files.
 */
export class DocumentHandles {
  private readonly paths = new Map<string, string>();

  create(filePath: string): string {
    const handle = randomBytes(16).toString('hex');
    this.paths.set(handle, filePath);
    return handle;
  }

  resolve(handle: string): string | undefined {
    return this.paths.get(handle);
  }

  release(handle: string): void {
    this.paths.delete(handle);
  }

  get size(): number {
    return this.paths.size;
  }
}

export const isHandle = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
