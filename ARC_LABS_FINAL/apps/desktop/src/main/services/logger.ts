import { appendFile, mkdir, rename, rm, stat } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LogLevel } from '@notreda/core/src/shared/ipc';

export interface LoggerOptions {
  directory: string;
  /** Rotate when the active file exceeds this size (default 2 MB). */
  maxFileBytes?: number;
  /** Number of rotated files kept next to the active one (default 4). */
  maxFiles?: number;
  mirrorToConsole?: boolean;
  minLevel?: LogLevel;
}

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * Local, size-limited file logger. Log files never leave the computer. The
 * user's home directory is replaced by "~" so that logs shared for support
 * do not reveal the account name.
 */
export class FileLogger {
  private readonly directory: string;
  private readonly maxFileBytes: number;
  private readonly maxFiles: number;
  private readonly mirrorToConsole: boolean;
  private readonly minLevel: number;
  private readonly home = os.homedir();
  private queue: Promise<void> = Promise.resolve();
  private currentBytes: number | null = null;

  constructor(options: LoggerOptions) {
    this.directory = options.directory;
    this.maxFileBytes = options.maxFileBytes ?? 2 * 1024 * 1024;
    this.maxFiles = options.maxFiles ?? 4;
    this.mirrorToConsole = options.mirrorToConsole ?? false;
    this.minLevel = LEVEL_ORDER[options.minLevel ?? 'info'];
    try {
      mkdirSync(this.directory, { recursive: true });
    } catch {
      /* Logging must never prevent the application from starting. */
    }
  }

  get filePath(): string {
    return path.join(this.directory, 'notreda.log');
  }

  debug(scope: string, message: string, data?: unknown): void {
    this.log('debug', scope, message, data);
  }

  info(scope: string, message: string, data?: unknown): void {
    this.log('info', scope, message, data);
  }

  warn(scope: string, message: string, data?: unknown): void {
    this.log('warn', scope, message, data);
  }

  error(scope: string, message: string, data?: unknown): void {
    this.log('error', scope, message, data);
  }

  log(level: LogLevel, scope: string, message: string, data?: unknown): void {
    if (LEVEL_ORDER[level] < this.minLevel) return;
    const line = this.format(level, scope, message, data);
    if (this.mirrorToConsole) {
      const sink = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      sink(line.trimEnd());
    }
    this.queue = this.queue.then(() => this.append(line)).catch(() => undefined);
  }

  /** Resolves when every queued line has been written. */
  flush(): Promise<void> {
    return this.queue;
  }

  /** Replaces the home directory and collapses control characters. */
  redact(text: string): string {
    let result = text;
    if (this.home.length > 3) {
      result = result.split(this.home).join('~');
      result = result.split(this.home.replace(/\\/g, '/')).join('~');
    }
    return result.replace(/[\r\n\t]+/g, ' ');
  }

  private format(level: LogLevel, scope: string, message: string, data: unknown): string {
    let serialized = '';
    if (data !== undefined) {
      try {
        serialized = ` ${typeof data === 'string' ? data : JSON.stringify(data)}`;
      } catch {
        serialized = ' [unserializable]';
      }
    }
    const text = this.redact(`${message}${serialized}`).slice(0, 4000);
    return `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${scope.slice(0, 48)}] ${text}\n`;
  }

  private async append(line: string): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    if (this.currentBytes === null) {
      this.currentBytes = await stat(this.filePath).then(
        (info) => info.size,
        () => 0,
      );
    }
    const size = Buffer.byteLength(line, 'utf8');
    if (this.currentBytes + size > this.maxFileBytes) await this.rotate();
    await appendFile(this.filePath, line, 'utf8');
    this.currentBytes = (this.currentBytes ?? 0) + size;
  }

  private async rotate(): Promise<void> {
    const rotated = (index: number): string => path.join(this.directory, `notreda.${index}.log`);
    await rm(rotated(this.maxFiles), { force: true }).catch(() => undefined);
    for (let index = this.maxFiles - 1; index >= 1; index -= 1) {
      await rename(rotated(index), rotated(index + 1)).catch(() => undefined);
    }
    await rename(this.filePath, rotated(1)).catch(() => undefined);
    this.currentBytes = 0;
  }
}
