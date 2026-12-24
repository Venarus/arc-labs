/**
 * A serial line to something real: bytes out, bytes in with a time limit, and the two control wires that reset a
 * board. The protocols of the boot loaders and of MicroPython are written against this, so that they can be tested
 * with a board that is only acted.
 */
export interface Line {
  write(bytes: Uint8Array): Promise<void>;
  /** Calls the listener with everything that arrives; returns how to stop. */
  listen(listener: (bytes: Uint8Array) => void): () => void;
  signals(state: { dtr: boolean; rts: boolean }): Promise<void>;
}

export class LineError extends Error {
  constructor(
    readonly code: 'silent' | 'refused' | 'verify' | 'too-large' | 'not-python' | 'stopped',
    detail = '',
  ) {
    super(detail || code);
  }
}

export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Reads a line in portions: so many bytes, or up to a mark. */
export class Reader {
  private readonly bytes: number[] = [];
  private waiting: (() => void) | null = null;
  private readonly off: () => void;

  constructor(line: Line) {
    this.off = line.listen((bytes) => {
      for (const byte of bytes) this.bytes.push(byte);
      this.waiting?.();
    });
  }

  close(): void {
    this.off();
  }

  /** Forgets what has arrived. */
  clear(): void {
    this.bytes.length = 0;
  }

  private async until(ready: () => number, ms: number): Promise<number[]> {
    const end = Date.now() + ms;
    for (;;) {
      const count = ready();
      if (count > 0) return this.bytes.splice(0, count);
      const left = end - Date.now();
      if (left <= 0) throw new LineError('silent');
      await new Promise<void>((done) => {
        const timer = setTimeout(done, left);
        this.waiting = () => {
          clearTimeout(timer);
          done();
        };
      });
      this.waiting = null;
    }
  }

  take(count: number, ms: number): Promise<number[]> {
    return count === 0 ? Promise.resolve([]) : this.until(() => (this.bytes.length >= count ? count : 0), ms);
  }

  /** Everything up to and with the mark. */
  async upTo(mark: string, ms: number): Promise<string> {
    const wanted = [...mark].map((letter) => letter.charCodeAt(0));
    const found = (): number => {
      for (let at = 0; at + wanted.length <= this.bytes.length; at += 1) if (wanted.every((byte, index) => this.bytes[at + index] === byte)) return at + wanted.length;
      return 0;
    };
    return String.fromCharCode(...(await this.until(found, ms)));
  }
}
