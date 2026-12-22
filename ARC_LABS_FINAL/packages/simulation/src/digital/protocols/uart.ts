/**
 * UART birimi: 8N1 çerçeve gönderir ve alır.
 *
 * Gönderilen bayt, çerçeve süresi dolduğunda hattaki kayıtlı alıcılara iletilir. Hat izleniyorsa ya da
 * kayıtlı olmayan bir sayısal giriş bağlıysa bitler gerçekten sürülür. Alıcı bit düzeyinde de çalışır;
 * böylece yazılımla üretilen seri veri de okunur. Hız uyuşmazlığında bayt gerçekte olduğu gibi bozulur.
 */

import { WaveformBudget } from '../buses.ts';
import type { ChipIo, ChipPart, ChipTimer } from '../chipDevice.ts';
import { secondsToPs } from '../kernel.ts';

/** Başlangıç + 8 veri + bitiş biti. */
export const UART_FRAME_BITS = 10;
/** Alıcının tolere ettiği hız farkı. */
const BAUD_TOLERANCE = 0.04;

/** Farklı hızda örneklenen çerçeveden alıcının okuyacağı bayt. */
export function resampleByte(byte: number, sentBaud: number, readBaud: number): number {
  if (Math.abs(sentBaud / readBaud - 1) <= BAUD_TOLERANCE) return byte;
  const frame = (byte << 1) | 0x200;
  let value = 0;
  for (let bit = 0; bit < 8; bit++) {
    const slot = Math.floor(((bit + 1.5) * sentBaud) / readBaud);
    if (slot >= UART_FRAME_BITS || ((frame >> slot) & 1) === 1) value |= 1 << bit;
  }
  return value;
}

export interface UartOptions {
  rx?: string;
  tx?: string;
  baud(): number;
  receive?(byte: number): void;
}

export interface UartPort {
  send(data: string | ArrayLike<number>): void;
  /** Gönderilecek bayt kalmadı. */
  readonly idle: boolean;
}

class Uart implements ChipPart, UartPort {
  private readonly io: ChipIo;
  private readonly options: UartOptions;
  private readonly frame: ChipTimer;
  private readonly sampler: ChipTimer;
  private readonly budget = new WaveformBudget();
  private readonly queue: number[] = [];
  private sending = -1;
  private received = -1;
  private shift = 0;
  private mutedUntil = -1;

  constructor(io: ChipIo, options: UartOptions) {
    this.io = io;
    this.options = options;
    this.frame = io.timer();
    this.sampler = io.timer();
  }

  get idle(): boolean {
    return this.sending < 0 && this.queue.length === 0;
  }

  mute(timePs: number): void {
    this.mutedUntil = Math.max(this.mutedUntil, timePs);
    this.received = -1;
    this.sampler.stop();
  }

  send(data: string | ArrayLike<number>): void {
    if (typeof data === 'string') {
      for (const character of data) this.queue.push(character.charCodeAt(0) & 0xff);
    } else {
      for (let i = 0; i < data.length; i++) this.queue.push((data[i] as number) & 0xff);
    }
    this.io.touch();
  }

  reset(): void {
    this.queue.length = 0;
    this.sending = -1;
    this.received = -1;
    if (this.options.tx !== undefined) this.io.set(this.options.tx, true);
  }

  step(): void {
    this.transmit();
    if (this.options.rx !== undefined && this.options.receive !== undefined) this.sample(this.options.rx);
  }

  private transmit(): void {
    const { io, options } = this;
    if (options.tx === undefined) return;
    const baud = options.baud();
    if (this.frame.due()) {
      const byte = this.sending;
      this.sending = -1;
      for (const endpoint of io.buses.serialOn(io.net(options.tx))) endpoint.receive(byte, baud, io.timePs);
    }
    if (this.sending >= 0 || this.queue.length === 0 || io.settling) return;
    this.sending = this.queue.shift() as number;
    const net = io.net(options.tx);
    const endpoints = io.buses.serialOn(net);
    const known = new Set(endpoints.map((endpoint) => endpoint.componentId));
    known.add(io.componentId);
    const end = io.timePs + secondsToPs(UART_FRAME_BITS / baud);
    if (io.buses.isObserved(net) || io.buses.hasOtherListener(net, known) || this.budget.take(1, io.timePs)) {
      let previous = 1;
      for (let bit = 0; bit < UART_FRAME_BITS; bit++) {
        const level = bit === 0 ? 0 : bit === 9 ? 1 : (this.sending >> (bit - 1)) & 1;
        if (level !== previous) io.setAt(options.tx, level === 1, io.timePs + secondsToPs(bit / baud));
        previous = level;
      }
    }
    for (const endpoint of endpoints) endpoint.muteUntil(end);
    this.frame.start(UART_FRAME_BITS / baud);
  }

  private sample(rx: string): void {
    const { io } = this;
    if (io.timePs <= this.mutedUntil) return;
    if (this.received < 0) {
      if (!io.fell(rx)) return;
      this.received = 0;
      this.shift = 0;
      this.sampler.start(1.5 / this.options.baud());
      return;
    }
    if (!this.sampler.due()) return;
    if (this.received === 8) {
      this.received = -1;
      // Bitiş biti yüksek değilse çerçeve hatalıdır ve atılır.
      if (io.high(rx)) this.options.receive?.(this.shift);
      return;
    }
    if (!io.low(rx)) this.shift |= 1 << this.received;
    this.received++;
    this.sampler.again(1 / this.options.baud());
  }
}

/** Yongaya UART ekler. */
export function serveUart(io: ChipIo, options: UartOptions): UartPort {
  const uart = new Uart(io, options);
  io.attach(uart);
  const rx = options.rx === undefined ? -1 : io.net(options.rx);
  if (rx >= 0 && options.receive !== undefined) {
    io.buses.serial.push({
      componentId: io.componentId,
      rx,
      active: () => io.powered,
      muteUntil: (timePs) => uart.mute(timePs),
      receive(byte, baud) {
        options.receive?.(resampleByte(byte, baud, options.baud()));
        io.touch();
      },
    });
  }
  return uart;
}
