/**
 * Tek telli adreslenebilir LED protokolü (WS2811 / WS2812B / SK6812).
 *
 * Yonga ilk baytlarını kendine alır, kalanını DOUT ucundan aktarır. Bilinen bir denetleyiciden gelen
 * çerçeve bayt düzeyinde işlenir; aksi halde darbe genişlikleri çözülür.
 */

import type { ChipIo, ChipPart, ChipTimer } from '../chipDevice.ts';

/** Bu süreden uzun yüksek darbe "1" sayılır (T0H ≈ 0,4 µs; T1H ≈ 0,8 µs). */
const ONE_THRESHOLD = 0.56e-6;
const RESET_SECONDS = 50e-6;

export interface PixelOptions {
  din: string;
  dout?: string;
  /** Bu yonganın kendine aldığı bayt sayısı. */
  bytes: number;
  /** Sıfırlama aralığıyla biten çerçevenin bu yongaya düşen verisi. */
  latch(data: Uint8Array): void;
}

class PixelReceiver implements ChipPart {
  private readonly io: ChipIo;
  private readonly options: PixelOptions;
  private readonly latchTimer: ChipTimer;
  private readonly shift: Uint8Array;
  private bits = 0;
  private roseAt = -1;
  private fellAt = 0;
  private mutedUntil = -1;

  constructor(io: ChipIo, options: PixelOptions) {
    this.io = io;
    this.options = options;
    this.latchTimer = io.timer();
    this.shift = new Uint8Array(options.bytes);
  }

  mute(timePs: number): void {
    this.mutedUntil = Math.max(this.mutedUntil, timePs);
    this.bits = 0;
    this.roseAt = -1;
  }

  reset(): void {
    this.bits = 0;
    this.roseAt = -1;
    if (this.options.dout !== undefined) this.io.set(this.options.dout, false);
  }

  step(): void {
    const { io, options } = this;
    if (this.latchTimer.due()) {
      const elapsed = (io.timePs - this.fellAt) * 1e-12;
      if (elapsed + 1e-9 < RESET_SECONDS || io.high(options.din)) {
        this.latchTimer.start(Math.max(1e-6, RESET_SECONDS - elapsed));
      } else {
        if (this.bits >= 8) options.latch(this.shift);
        this.bits = 0;
      }
    }
    if (io.timePs <= this.mutedUntil) return;
    const passing = this.bits >= options.bytes * 8;
    if (io.rose(options.din)) {
      this.roseAt = io.timePs;
      if (passing && options.dout !== undefined) io.set(options.dout, true);
    } else if (io.fell(options.din) && this.roseAt >= 0) {
      this.fellAt = io.timePs;
      if (passing) {
        if (options.dout !== undefined) io.set(options.dout, false);
      } else {
        const index = this.bits >> 3;
        const bit = (io.timePs - this.roseAt) * 1e-12 > ONE_THRESHOLD ? 1 : 0;
        this.shift[index] = (((this.shift[index] as number) << 1) | bit) & 0xff;
        this.bits++;
      }
      this.roseAt = -1;
      if (!this.latchTimer.active) this.latchTimer.start(RESET_SECONDS);
    }
  }
}

/** Yongayı tek telli LED zincirine bağlar. */
export function servePixels(io: ChipIo, options: PixelOptions): void {
  const receiver = new PixelReceiver(io, options);
  io.attach(receiver);
  const din = io.net(options.din);
  if (din < 0) return;
  io.buses.pixels.push({
    componentId: io.componentId,
    din,
    active: () => io.powered,
    muteUntil: (timePs) => receiver.mute(timePs),
    receive(bytes, timePs) {
      options.latch(bytes.subarray(0, options.bytes));
      io.touch();
      if (bytes.length <= options.bytes || options.dout === undefined) return;
      const rest = bytes.subarray(options.bytes);
      for (const endpoint of io.buses.pixelsOn(io.net(options.dout))) endpoint.receive(rest, timePs);
    },
  });
}
