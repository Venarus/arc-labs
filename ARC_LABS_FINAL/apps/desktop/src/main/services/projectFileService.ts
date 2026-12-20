import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { loadProjectFromText, loadProjectFromValue, MAX_PROJECT_FILE_BYTES, serializeProject, type LoadedProject } from '@notreda/core/src/core/project/serialization';
import { LEGACY_PROJECT_FILE_EXTENSIONS, PROJECT_FILE_EXTENSION } from '@notreda/shared';
import { AppError } from '@notreda/core/src/shared/result';
import { writeFileAtomic, type AtomicWriteOptions } from './atomicFile';

export interface ReadProjectResult extends LoadedProject {
  bytes: number;
}

export interface WriteProjectResult {
  bytes: number;
  savedAt: string;
}

/** Reads a UTF-8 text file with a size limit; invalid UTF-8 is reported as a parse error. */
export async function readTextFileLimited(filePath: string, maxBytes = MAX_PROJECT_FILE_BYTES): Promise<{ text: string; bytes: number }> {
  let size: number;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new AppError('FILE_NOT_FOUND', `${path.basename(filePath)} is not a file`);
    size = info.size;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') throw new AppError('FILE_NOT_FOUND', `${path.basename(filePath)} does not exist`);
    throw new AppError('IO_READ_FAILED', `Could not access ${path.basename(filePath)}: ${(error as Error).message}`);
  }
  if (size > maxBytes) {
    throw new AppError('FILE_TOO_LARGE', `${path.basename(filePath)} is ${size} bytes; the limit is ${maxBytes} bytes`);
  }
  let buffer: Buffer;
  try {
    buffer = await readFile(filePath);
  } catch (error) {
    throw new AppError('IO_READ_FAILED', `Could not read ${path.basename(filePath)}: ${(error as Error).message}`);
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), bytes: buffer.length };
  } catch {
    throw new AppError('PROJECT_PARSE_ERROR', 'The file is not valid UTF-8 text');
  }
}

/**
 * Loads and stores `.arclabs` project files. Reading never modifies a file;
 * writing validates first and replaces the target atomically.
 */
export class ProjectFileService {
  constructor(private readonly appVersion: string) {}

  static hasProjectExtension(filePath: string): boolean {
    const extension = path.extname(filePath).toLowerCase().slice(1);
    // Files of earlier versions keep their extension: they are opened and saved under their own name.
    return extension === PROJECT_FILE_EXTENSION || (LEGACY_PROJECT_FILE_EXTENSIONS as readonly string[]).includes(extension);
  }

  /** Appends the project extension unless it is already present. */
  static withProjectExtension(filePath: string): string {
    return ProjectFileService.hasProjectExtension(filePath) ? filePath : `${filePath}.${PROJECT_FILE_EXTENSION}`;
  }

  async read(filePath: string): Promise<ReadProjectResult> {
    const { text, bytes } = await readTextFileLimited(filePath);
    return { ...loadProjectFromText(text), bytes };
  }

  /**
   * Validates the document (it comes from the untrusted renderer), serializes
   * it and writes it atomically. An invalid document is never written.
   */
  async write(filePath: string, document: unknown, options: AtomicWriteOptions = {}): Promise<WriteProjectResult> {
    const { project } = loadProjectFromValue(document);
    const now = new Date();
    const text = serializeProject(project, { appVersion: this.appVersion, now });
    if (Buffer.byteLength(text, 'utf8') > MAX_PROJECT_FILE_BYTES) {
      throw new AppError('FILE_TOO_LARGE', 'The project exceeds the maximum file size');
    }
    const { bytes } = await writeFileAtomic(filePath, text, options);
    return { bytes, savedAt: now.toISOString() };
  }
}
