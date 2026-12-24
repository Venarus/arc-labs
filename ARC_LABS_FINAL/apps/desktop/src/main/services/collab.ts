/**
 * Two and more windows on one bench, over the network the computers share and without any server in between: one
 * application waits for the others, they reach it with its address and a code. Everything is encrypted with a key
 * made of that code, so that nobody else on the network can read or join; who guesses is shut out for a while.
 *
 * What the messages mean is decided in the window (integration/collab); here they are only carried.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomInt, scrypt } from 'node:crypto';
import { createConnection, createServer, type Server, type Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import type { CollabEvent, CollabInvitation } from '@notreda/core/src/shared/ipc';

const PORT = 47_610;
const SALT = 16;
const TAG = 16;
const MAX_MESSAGE = 48 * 1024 * 1024;
const MAX_GUESTS = 8;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const HELLO = 'arc-labs/1';
const MAX_WRONG = 5;
const SHUT_MS = 60_000;

export class CollabError extends Error {
  constructor(readonly code: 'busy' | 'unreachable' | 'code' | 'full' | 'port' | 'address') {
    super(code);
  }
}

/** Eight letters without those that look alike: more than 10¹² of them, and each try costs a slow computation. */
export const newCode = (): string => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
export const cleanCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const keysOf = (code: string, salt: Buffer): Promise<{ toHost: Buffer; toGuest: Buffer }> =>
  new Promise((done, fail) =>
    scrypt(code, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) fail(error);
      else done({ toHost: Buffer.from(hkdfSync('sha256', key, salt, 'to-host', 32)), toGuest: Buffer.from(hkdfSync('sha256', key, salt, 'to-guest', 32)) });
    }),
  );

/** One encrypted line: messages in, messages out, each with a counter that never repeats. */
class Channel {
  private sent = 0;
  private received = 0;
  private buffer: Buffer = Buffer.alloc(0);

  constructor(
    readonly socket: Socket,
    private readonly outKey: Buffer,
    private readonly inKey: Buffer,
    private readonly onMessage: (text: string) => void,
    private readonly onBroken: () => void,
  ) {}

  private static nonce(count: number): Buffer {
    const nonce = Buffer.alloc(12);
    nonce.writeBigUInt64BE(BigInt(count), 4);
    return nonce;
  }

  send(text: string): void {
    const cipher = createCipheriv('aes-256-gcm', this.outKey, Channel.nonce(this.sent));
    this.sent += 1;
    const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(body.length + TAG);
    this.socket.write(Buffer.concat([head, body, cipher.getAuthTag()]));
  }

  take(data: Buffer): void {
    this.buffer = this.buffer.length === 0 ? data : Buffer.concat([this.buffer, data]);
    while (this.buffer.length >= 4) {
      const length = this.buffer.readUInt32BE(0);
      if (length < TAG || length > MAX_MESSAGE) return this.onBroken();
      if (this.buffer.length < 4 + length) return;
      const body = this.buffer.subarray(4, 4 + length - TAG);
      const tag = this.buffer.subarray(4 + length - TAG, 4 + length);
      this.buffer = this.buffer.subarray(4 + length);
      let text: string;
      try {
        const decipher = createDecipheriv('aes-256-gcm', this.inKey, Channel.nonce(this.received));
        decipher.setAuthTag(tag);
        this.received += 1;
        text = Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
      } catch {
        return this.onBroken();
      }
      this.onMessage(text);
    }
  }
}

/** Addresses under which others on the same network find this computer. */
export function ownAddresses(interfaces = networkInterfaces()): string[] {
  return Object.values(interfaces)
    .flat()
    // 169.254.x.x is what a computer calls itself when no network has given it an address.
    .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined && entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.'))
    .map((entry) => entry.address)
    .sort((a, b) => Number(b.startsWith('192.168.')) - Number(a.startsWith('192.168.')));
}

export function readAddress(text: string): { host: string; port: number } | null {
  const match = /^(?:arc:\/\/)?((?:\d{1,3}\.){3}\d{1,3}|[a-z0-9](?:[a-z0-9.-]{0,60}[a-z0-9])?)(?::(\d{2,5}))?$/i.exec(text.trim());
  const port = Number(match?.[2] ?? PORT);
  return match && port > 0 && port < 65_536 ? { host: match[1] as string, port } : null;
}

export class CollabService {
  private server: Server | null = null;
  private readonly guests = new Map<number, Channel>();
  private host: Channel | null = null;
  private counter = 0;
  private readonly wrong = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly tell: (event: CollabEvent) => void,
    private readonly port = PORT,
    /** Where to listen; tests stay on this computer, so that no firewall asks. */
    private readonly at: string | undefined = undefined,
  ) {}

  get active(): boolean {
    return this.server !== null || this.host !== null;
  }

  /** Waits for others; the code goes to them by word of mouth or message. */
  async open(): Promise<CollabInvitation> {
    if (this.active) throw new CollabError('busy');
    const code = newCode();
    const server = createServer((socket) => void this.greet(socket, code));
    await new Promise<void>((done, fail) => {
      const taken = (): void => {
        // Another window of this application waits already: any free port does as well.
        server.once('error', () => fail(new CollabError('port')));
        server.listen(0, this.at, done);
      };
      server.once('error', taken);
      server.listen(this.port, this.at, () => {
        server.off('error', taken);
        done();
      });
    });
    this.server = server;
    server.on('error', () => this.leave());
    const { port } = server.address() as { port: number };
    const suffix = port === PORT ? '' : `:${port}`;
    return { code, addresses: [...ownAddresses(), '127.0.0.1'].map((address) => `${address}${suffix}`) };
  }

  private async greet(socket: Socket, code: string): Promise<void> {
    const from = socket.remoteAddress ?? '';
    socket.on('error', () => socket.destroy());
    const shut = this.wrong.get(from);
    if (this.guests.size >= MAX_GUESTS || (shut && shut.count >= MAX_WRONG && shut.until > Date.now())) {
      socket.destroy();
      return;
    }
    const salt = randomBytes(SALT);
    socket.write(salt);
    const waiting: Buffer[] = [];
    const early = (data: Buffer): void => void waiting.push(data);
    socket.on('data', early);
    const keys = await keysOf(code, salt);
    let id = 0;
    let known = false;
    // Who does not show the code within ten seconds is not one of us.
    const patience = setTimeout(() => socket.destroy(), 10_000);
    const channel = new Channel(
      socket,
      keys.toGuest,
      keys.toHost,
      (text) => {
        if (known) return this.tell({ kind: 'message', from: id, text });
        if (text !== HELLO || !this.server) return void socket.destroy();
        known = true;
        id = this.counter += 1;
        clearTimeout(patience);
        this.wrong.delete(from);
        this.guests.set(id, channel);
        channel.send(HELLO);
        this.tell({ kind: 'joined', from: id });
      },
      () => {
        if (!known) {
          const earlier = this.wrong.get(from);
          this.wrong.set(from, { count: (earlier && earlier.until > Date.now() ? earlier.count : 0) + 1, until: Date.now() + SHUT_MS });
        }
        socket.destroy();
      },
    );
    socket.once('close', () => {
      clearTimeout(patience);
      if (this.guests.delete(id)) this.tell({ kind: 'left', from: id });
    });
    socket.off('data', early);
    socket.on('data', (data: Buffer) => channel.take(data));
    for (const data of waiting) channel.take(data);
  }

  async join(address: string, code: string): Promise<void> {
    if (this.active) throw new CollabError('busy');
    const target = readAddress(address);
    if (!target) throw new CollabError('address');
    const socket = createConnection({ ...target, timeout: 8_000 });
    socket.setNoDelay(true);
    try {
      await new Promise<void>((done, fail) => {
        socket.once('connect', done);
        socket.once('timeout', () => fail(new CollabError('unreachable')));
        socket.once('error', () => fail(new CollabError('unreachable')));
      });
      socket.setTimeout(0);
      const first = await new Promise<Buffer>((done, fail) => {
        let held = Buffer.alloc(0);
        const take = (data: Buffer): void => {
          held = Buffer.concat([held, data]);
          if (held.length < SALT) return;
          socket.off('data', take);
          done(held);
        };
        socket.on('data', take);
        socket.once('close', () => fail(new CollabError('full')));
      });
      const rest: Buffer[] = [first.subarray(SALT)];
      const early = (data: Buffer): void => void rest.push(data);
      socket.on('data', early);
      const keys = await keysOf(cleanCode(code), first.subarray(0, SALT));
      await new Promise<void>((done, fail) => {
        const channel = new Channel(
          socket,
          keys.toHost,
          keys.toGuest,
          (text) => {
            if (this.host !== channel) {
              if (text !== HELLO) return void socket.destroy();
              this.host = channel;
              done();
            } else this.tell({ kind: 'message', from: 0, text });
          },
          () => socket.destroy(),
        );
        socket.once('close', () => {
          fail(new CollabError('code'));
          if (this.host !== channel) return;
          this.host = null;
          this.tell({ kind: 'closed' });
        });
        socket.off('data', early);
        socket.on('data', (data: Buffer) => channel.take(data));
        channel.send(HELLO);
        for (const data of rest) if (data.length > 0) channel.take(data);
      });
    } catch (error) {
      socket.destroy();
      throw error;
    }
  }

  /** To one guest, or to everybody but one; a guest reaches its host only. */
  send(text: string, to: number | null = null, except: number | null = null): void {
    if (text.length > MAX_MESSAGE / 2) return;
    if (this.host) this.host.send(text);
    else for (const [id, guest] of this.guests) if (to === null ? id !== except : id === to) guest.send(text);
  }

  leave(): void {
    this.server?.close();
    this.server = null;
    for (const guest of this.guests.values()) guest.socket.destroy();
    this.guests.clear();
    const host = this.host;
    this.host = null;
    host?.socket.destroy();
  }
}
