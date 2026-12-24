/**
 * Builds programs for real boards with the tools of Arduino that the user has installed: the Arduino IDE brings
 * `arduino-cli` along. Nothing of it is part of this application and nothing is downloaded, unless the user asks
 * for a missing library or board package with a click - then arduino-cli fetches it from Arduino.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { BoardBuild, BoardBuildResult, BoardTools } from '@notreda/core/src/shared/ipc';
import { HEADER_LIBRARIES } from '../../integration/board/libraries';
import { KNOWN_CORES, KNOWN_FQBNS } from '../../integration/board/targets';

const PORT = /^(?:COM\d{1,3}|\/dev\/(?:tty|cu)[\w.-]{1,60})$/;
const HEADER = /^[a-z][a-z0-9_]{0,40}\.h$/;
const SOURCE_LIMIT = 400_000;
const OUTPUT_LIMIT = 60_000;
/** The first program for an ESP32 is built together with its whole system. */
const TIMEOUT_MS = 15 * 60_000;
const NAME = 'ArcLabs';

/** Where the Arduino IDE and arduino-cli put themselves. */
export function placesOf(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  const inside = ['resources', 'app', 'lib', 'backend', 'resources'];
  const program = platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli';
  const onPath = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter((entry) => path.isAbsolute(entry)).map((entry) => path.join(entry, program));
  if (platform === 'win32') {
    const roots = [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles].filter((entry): entry is string => typeof entry === 'string' && entry !== '');
    return [...roots.map((root) => path.join(root, 'Arduino IDE', ...inside, program)), ...roots.map((root) => path.join(root, 'Arduino CLI', program)), ...onPath];
  }
  if (platform === 'darwin') return [path.join('/Applications/Arduino IDE.app/Contents', 'Resources', ...inside.slice(1), program), ...onPath];
  return [path.join('/opt/arduino-ide', ...inside, program), ...onPath];
}

/** Reads what the compiler and the uploader say; line numbers count from the first line of the user. */
export function readOutput(output: string, offset: number): Pick<BoardBuildResult, 'errors' | 'missingHeader' | 'missingCore' | 'trouble'> {
  const errors: BoardBuildResult['errors'] = [];
  for (const match of output.matchAll(/ArcLabs\.ino:(\d+)(?::(\d+))?:\s*(?:fatal error|error):\s*(.+)/g)) {
    const line = Number(match[1]) - offset;
    if (errors.length < 20 && !errors.some((entry) => entry.line === line && entry.message === match[3])) errors.push({ line: Math.max(1, line), message: (match[3] as string).trim() });
  }
  const missingHeader = /fatal error:\s*([\w+/.-]+\.hp{0,2}):\s*No such file/.exec(output)?.[1];
  const missingCore = /[Pp]latform '?([\w-]+:[\w-]+)'?[^\n]*(?:not installed|not found)/.exec(output)?.[1];
  const trouble = /can't open device|cannot open port|could not open port|Access is denied|Permission denied|busy/i.test(output) ? 'port' : /not in sync|not responding|programmer is not responding|Failed to connect|No serial data received|timed out/i.test(output) ? 'silent' : undefined;
  return { errors, ...(missingHeader ? { missingHeader } : {}), ...(missingCore ? { missingCore } : {}), ...(trouble ? { trouble } : {}) };
}

export class ArduinoTools {
  private running: ChildProcessWithoutNullStreams | null = null;
  private stopped = false;

  constructor(
    private readonly folder: string,
    private readonly find: () => string | null = () => placesOf(process.platform, process.env).find((place) => existsSync(place)) ?? null,
    private readonly start: typeof spawn = spawn,
  ) {}

  private run(program: string, args: readonly string[], timeout: number, onText?: (text: string) => void): Promise<{ code: number; output: string }> {
    return new Promise((done, fail) => {
      const child = this.start(program, [...args], { windowsHide: true, shell: false }) as ChildProcessWithoutNullStreams;
      this.running = child;
      this.stopped = false;
      let output = '';
      const take = (data: Buffer): void => {
        const text = data.toString('utf8');
        output = (output + text).slice(-OUTPUT_LIMIT);
        onText?.(text);
      };
      child.stdout.on('data', take);
      child.stderr.on('data', take);
      const timer = setTimeout(() => this.stop(), timeout);
      const end = (): void => {
        clearTimeout(timer);
        if (this.running === child) this.running = null;
      };
      child.once('error', (error) => {
        end();
        fail(error);
      });
      child.once('close', (code) => {
        end();
        done({ code: code ?? -1, output });
      });
    });
  }

  async state(): Promise<BoardTools> {
    const program = this.find();
    if (!program) return { found: false, version: '', cores: [] };
    try {
      const version = await this.run(program, ['version', '--json'], 20_000);
      const list = await this.run(program, ['core', 'list', '--json'], 40_000);
      const cores = (JSON.parse(list.output) as { platforms?: { id?: unknown }[] }).platforms ?? [];
      return { found: true, version: String((JSON.parse(version.output) as { VersionString?: unknown }).VersionString ?? ''), cores: cores.flatMap((core) => (typeof core.id === 'string' ? [core.id] : [])) };
    } catch {
      return { found: true, version: '', cores: [] };
    }
  }

  /** Compiles a program and, with a port, writes it into the board. */
  async build(request: BoardBuild, onText?: (text: string) => void): Promise<BoardBuildResult> {
    const program = this.find();
    if (!program) throw new Error('arduino-cli was not found');
    if (this.running) throw new Error('Another program is being built');
    if (!KNOWN_FQBNS.has(request.board)) throw new Error('Unknown board');
    if (request.port !== null && !PORT.test(request.port)) throw new Error('Invalid port');
    if (request.source.length > SOURCE_LIMIT) throw new Error('The program is too long');
    const sketch = path.join(this.folder, NAME);
    await rm(sketch, { recursive: true, force: true });
    await mkdir(sketch, { recursive: true });
    await writeFile(path.join(sketch, `${NAME}.ino`), request.source, 'utf8');
    for (const [name, text] of Object.entries(request.headers)) {
      if (!HEADER.test(name) || text.length > SOURCE_LIMIT) throw new Error('Invalid header');
      await writeFile(path.join(sketch, name), text, 'utf8');
    }
    // One folder for each kind of board: what does not change between two builds is not compiled again.
    const build = path.join(this.folder, `build-${request.board.replace(/[^\w]+/g, '_')}`);
    const args = ['compile', '--no-color', '--fqbn', request.board, '--build-path', build, ...(request.port === null ? [] : ['--upload', '--port', request.port]), sketch];
    const { code, output } = await this.run(program, args, TIMEOUT_MS, onText);
    const size = /Sketch uses (\d+) bytes[^.]*\((\d+)%\)/.exec(output);
    return { ok: code === 0, stopped: this.stopped, output, ...(size ? { bytes: Number(size[1]), share: Number(size[2]) / 100 } : {}), ...readOutput(output, request.offset) };
  }

  /** Fetches a library or a board package that a build missed; only ones that are known here. */
  async install(kind: 'library' | 'core', name: string, onText?: (text: string) => void): Promise<{ ok: boolean; output: string }> {
    const program = this.find();
    if (!program) throw new Error('arduino-cli was not found');
    if (this.running) throw new Error('Another program is running');
    const known = kind === 'library' ? Object.values(HEADER_LIBRARIES).includes(name) : KNOWN_CORES.has(name);
    if (!known) throw new Error('Unknown package');
    if (kind === 'core') {
      const url = KNOWN_CORES.get(name);
      const more = url ? ['--additional-urls', url] : [];
      await this.run(program, ['core', 'update-index', ...more], TIMEOUT_MS, onText);
      const { code, output } = await this.run(program, ['core', 'install', name, ...more], TIMEOUT_MS, onText);
      return { ok: code === 0, output };
    }
    const { code, output } = await this.run(program, ['lib', 'install', name], TIMEOUT_MS, onText);
    return { ok: code === 0, output };
  }

  stop(): void {
    const child = this.running;
    if (!child) return;
    this.stopped = true;
    // The compiler runs in processes of its own; on Windows they are ended together with the one that began them.
    if (process.platform === 'win32' && child.pid) this.start('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill();
  }
}
