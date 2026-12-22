/**
 * 1-Wire bağımlı birimi (DS18B20 ailesi). Hat her zaman bit düzeyinde çözülür: sıfırlama ve varlık
 * darbeleri, yazma ve okuma dilimleri, ROM komutları ve arama algoritması.
 */

import type { ChipIo, ChipPart, ChipTimer } from '../chipDevice.ts';

const RESET_SECONDS = 400e-6;
const PRESENCE_DELAY = 30e-6;
const PRESENCE_WIDTH = 120e-6;
/** Yazma dilimi bu anda örneklenir; okuma diliminde 0 biti bu süre boyunca tutulur. */
const SLOT_SECONDS = 30e-6;

export interface OneWireTarget {
  /** 64 bit ROM kodu: aile kodu, 6 bayt seri numarası, CRC (en anlamsız bayt önce). */
  rom(): readonly number[];
  /** Alarm aramasına yanıt verilsin mi. */
  alarm?(): boolean;
  /** Yonga seçildi: sıradaki bayt işlev komutudur. */
  selected?(): void;
  receive(byte: number): void;
  /** Gönderilecek sıradaki bayt; -1: yok, dinlemeye devam et. */
  transmit(): number;
  /** Uzun süren iş (dönüşüm) sürerken okuma dilimleri 0 döner. */
  busy?(): boolean;
}

/** Dallas/Maxim CRC-8 (x⁸ + x⁵ + x⁴ + 1). */
export function crc8Maxim(bytes: ArrayLike<number>, length = bytes.length): number {
  let crc = 0;
  for (let i = 0; i < length; i++) {
    let byte = bytes[i] as number;
    for (let bit = 0; bit < 8; bit++) {
      const mix = (crc ^ byte) & 1;
      crc >>= 1;
      if (mix === 1) crc ^= 0x8c;
      byte >>= 1;
    }
  }
  return crc;
}

type Mode = 'idle' | 'rom-command' | 'match' | 'read-rom' | 'search' | 'command' | 'status';

class OneWireSlave implements ChipPart {
  private readonly io: ChipIo;
  private readonly pin: string;
  private readonly target: OneWireTarget;
  private readonly sampler: ChipTimer;
  private readonly driver: ChipTimer;
  private mode: Mode = 'idle';
  private lowSince = -1;
  private presence: 'none' | 'waiting' | 'driving' = 'none';
  private driving = false;
  private shift = 0;
  private bits = 0;
  private index = 0;
  private phase = 0;
  private out = -1;

  constructor(io: ChipIo, pin: string, target: OneWireTarget) {
    this.io = io;
    this.pin = pin;
    this.target = target;
    this.sampler = io.timer();
    this.driver = io.timer();
  }

  reset(): void {
    this.mode = 'idle';
    this.lowSince = -1;
    this.presence = 'none';
    this.release();
  }

  private pullLow(): void {
    this.driving = true;
    this.io.set(this.pin, false);
  }

  private release(): void {
    this.driving = false;
    this.io.set(this.pin, true);
  }

  step(): void {
    const { io, pin } = this;
    if (this.driver.due()) {
      if (this.presence === 'waiting') {
        this.presence = 'driving';
        this.lowSince = -1;
        this.pullLow();
        this.driver.start(PRESENCE_WIDTH);
      } else {
        if (this.presence === 'driving') {
          this.presence = 'none';
          this.listen('rom-command');
        }
        this.release();
      }
    }
    if (this.sampler.due()) this.accept(io.low(pin) ? 0 : 1);
    if (io.fell(pin) && !this.driving) {
      this.lowSince = io.timePs;
      if (this.presence === 'none') this.slot();
    } else if (io.rose(pin) && this.lowSince >= 0) {
      const width = (io.timePs - this.lowSince) * 1e-12;
      this.lowSince = -1;
      if (width >= RESET_SECONDS) {
        this.sampler.stop();
        this.mode = 'idle';
        this.presence = 'waiting';
        this.driver.start(PRESENCE_DELAY);
      }
    }
  }

  private listen(mode: Mode): void {
    this.mode = mode;
    this.shift = 0;
    this.bits = 0;
    this.out = -1;
  }

  /** Ana birim hattı düşürdü: yeni bir yazma ya da okuma dilimi başladı. */
  private slot(): void {
    if (this.mode === 'idle') return;
    const bit = this.nextBit();
    if (bit < 0) this.sampler.start(SLOT_SECONDS);
    else if (bit === 0) {
      this.pullLow();
      this.driver.start(SLOT_SECONDS);
    }
  }

  /** Bu dilimde sürülecek bit; -1 ise dilim ana birimin yazdığı bittir. */
  private nextBit(): number {
    if (this.mode === 'status') return this.target.busy?.() === true ? 0 : 1;
    if (this.mode === 'search') {
      if (this.phase === 2) return -1;
      const bit = this.romBit(this.index);
      return this.phase++ === 0 ? bit : 1 - bit;
    }
    if (this.mode === 'read-rom') {
      const bit = this.romBit(this.index++);
      if (this.index >= 64) this.select();
      return bit;
    }
    if (this.mode === 'command' && this.out >= 0) {
      const bit = (this.out >> this.bits) & 1;
      if (++this.bits === 8) {
        this.bits = 0;
        this.out = this.target.transmit();
        if (this.out < 0) this.mode = 'idle';
      }
      return bit;
    }
    return -1;
  }

  private romBit(index: number): number {
    return ((this.target.rom()[index >> 3] ?? 0) >> (index & 7)) & 1;
  }

  private select(): void {
    this.listen('command');
    this.target.selected?.();
  }

  private accept(bit: number): void {
    if (this.mode === 'search') {
      if (bit !== this.romBit(this.index)) {
        this.mode = 'idle';
        return;
      }
      this.phase = 0;
      if (++this.index >= 64) this.mode = 'idle';
      return;
    }
    if (this.mode === 'match') {
      if (bit !== this.romBit(this.index)) this.mode = 'idle';
      else if (++this.index >= 64) this.select();
      return;
    }
    this.shift |= bit << this.bits;
    if (++this.bits < 8) return;
    const byte = this.shift;
    this.shift = 0;
    this.bits = 0;
    if (this.mode === 'rom-command') this.romCommand(byte);
    else if (this.mode === 'command') {
      this.target.receive(byte);
      this.out = this.target.transmit();
      if (this.out < 0 && this.target.busy?.() === true) this.mode = 'status';
    }
  }

  private romCommand(command: number): void {
    this.index = 0;
    this.phase = 0;
    switch (command) {
      case 0x33:
        this.mode = 'read-rom';
        break;
      case 0x55:
        this.mode = 'match';
        break;
      case 0xcc:
        this.select();
        break;
      case 0xf0:
        this.mode = 'search';
        break;
      case 0xec:
        this.mode = this.target.alarm?.() === true ? 'search' : 'idle';
        break;
      default:
        this.mode = 'idle';
    }
  }
}

/** Yongayı 1-Wire hattına bağımlı birim olarak bağlar. */
export function serveOneWire(io: ChipIo, pin: string, target: OneWireTarget): void {
  io.attach(new OneWireSlave(io, pin, target));
}
