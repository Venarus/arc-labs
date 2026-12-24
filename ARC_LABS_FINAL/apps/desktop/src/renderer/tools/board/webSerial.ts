/** A serial port of this computer as a `Line` (Web Serial of the browser engine; the user chooses the port). */
import { LineError, type Line } from '../../../integration/board/link';

/** The part of Web Serial that is used here. */
export interface WebSerialPort {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
  addEventListener?(type: 'disconnect', listener: () => void): void;
}
interface WebSerial {
  requestPort(): Promise<WebSerialPort>;
}

export const serialOfPage = (): WebSerial | null => (navigator as { serial?: WebSerial }).serial ?? null;

export class OpenPort implements Line {
  private readonly listeners = new Set<(bytes: Uint8Array) => void>();
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private reading: Promise<void> = Promise.resolve();
  private closed = false;
  /** The cable was pulled, or the port went away. */
  onLost: (() => void) | null = null;

  private constructor(private readonly port: WebSerialPort) {}

  static async open(port: WebSerialPort, rate: number): Promise<OpenPort> {
    await port.open({ baudRate: rate, bufferSize: 8192 });
    const line = new OpenPort(port);
    line.reading = line.pump();
    return line;
  }

  private async pump(): Promise<void> {
    while (!this.closed && this.port.readable) {
      const reader = this.port.readable.getReader();
      this.reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) for (const listener of [...this.listeners]) listener(value);
        }
      } catch {
        // A break or a framing error ends this reader only; a lost device ends `readable` as well.
      } finally {
        reader.releaseLock();
        this.reader = null;
      }
    }
    if (!this.closed) this.onLost?.();
  }

  async write(bytes: Uint8Array): Promise<void> {
    if (!this.port.writable || this.closed) throw new LineError('silent');
    const writer = this.port.writable.getWriter();
    try {
      await writer.write(bytes);
    } finally {
      writer.releaseLock();
    }
  }

  listen(listener: (bytes: Uint8Array) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  signals({ dtr, rts }: { dtr: boolean; rts: boolean }): Promise<void> {
    return this.port.setSignals({ dataTerminalReady: dtr, requestToSend: rts });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.reader?.cancel().catch(() => undefined);
    await this.reading.catch(() => undefined);
    await this.port.close().catch(() => undefined);
  }
}
