/**
 * SPI bağımlı birimi: bir yonganın saat, veri ve seçim uçlarını `SpiTarget` davranışına bağlar.
 *
 * Seçim ucu her zaman gerçek ağdan izlenir. Saat ve veri ya kenar kenar çözülür ya da ana birim
 * `Buses` dizini üzerinden baytı doğrudan verir; ikisi de aynı davranışı çağırır.
 */

import { LOGIC_HIGH_Z } from '../../shared/constants.ts';
import { exchangeByte } from '../buses.ts';
import type { SpiTarget } from '../buses.ts';
import type { ChipIo, ChipPart } from '../chipDevice.ts';

export interface SpiPins {
  sck: string;
  mosi?: string;
  miso?: string;
  /** Verilmezse yonga her zaman seçilidir. */
  cs?: string;
  /** Seçim ucu yüksekken seçili (93LC46, DS1302). */
  csActiveHigh?: boolean;
  /** Veri düşen kenarda örneklenir (AD9833, DAC'ların bir bölümü). */
  sampleOnFall?: boolean;
  /** Bağlanmamış seçim ucu seçili sayılır (dahili çekme direnci olan ekran modülleri). */
  csOptional?: boolean;
}

class SpiSlave implements ChipPart {
  private readonly io: ChipIo;
  private readonly pins: SpiPins;
  private readonly target: SpiTarget;
  private mutedUntil = -1;
  private wasSelected = false;

  constructor(io: ChipIo, pins: SpiPins, target: SpiTarget) {
    this.io = io;
    this.pins = pins;
    this.target = target;
  }

  mute(timePs: number): void {
    this.mutedUntil = Math.max(this.mutedUntil, timePs);
  }

  /** Seçim ucunun şu anki seviyesi (hızlı yol, değerlendirme beklemeden sorar). */
  selected(): boolean {
    const { cs, csActiveHigh, csOptional } = this.pins;
    if (cs === undefined) return true;
    if (csOptional === true && !this.io.connected(cs)) return true;
    return csActiveHigh === true ? this.io.high(cs) : this.io.low(cs);
  }

  private present(): void {
    if (this.pins.miso === undefined) return;
    const bit = this.wasSelected ? this.target.miso() : -1;
    this.io.set(this.pins.miso, bit < 0 ? LOGIC_HIGH_Z : bit === 1);
  }

  reset(): void {
    this.wasSelected = false;
    this.present();
  }

  step(): void {
    const { io, pins } = this;
    const selected = this.selected();
    if (selected !== this.wasSelected) {
      this.wasSelected = selected;
      if (selected) this.target.select?.();
      else this.target.deselect?.();
      this.present();
      if (!selected) return;
    }
    if (!selected || io.timePs <= this.mutedUntil) return;
    const sampleEdge = pins.sampleOnFall === true ? io.fell(pins.sck) : io.rose(pins.sck);
    const driveEdge = pins.sampleOnFall === true ? io.rose(pins.sck) : io.fell(pins.sck);
    if (sampleEdge) this.target.clock(pins.mosi !== undefined && io.high(pins.mosi) ? 1 : 0);
    else if (driveEdge) this.present();
  }
}

export interface SpiDirect {
  /** Veri/komut ucu; `spiDirect` eşleşmesi ve `send` için. */
  dc?: string;
  send(bytes: Uint8Array, dc: boolean): void;
}

/** Yongayı SPI hattına bağımlı birim olarak bağlar. */
export function serveSpi(io: ChipIo, pins: SpiPins, target: SpiTarget, direct?: SpiDirect): void {
  const slave = new SpiSlave(io, pins, target);
  io.attach(slave);
  const sck = io.net(pins.sck);
  if (sck < 0) return;
  const controls: Record<string, number> = {};
  if (pins.cs !== undefined) controls.cs = io.net(pins.cs);
  if (direct?.dc !== undefined) controls.dc = io.net(direct.dc);
  io.buses.spi.push({
    componentId: io.componentId,
    sck,
    mosi: pins.mosi === undefined ? -1 : io.net(pins.mosi),
    miso: pins.miso === undefined ? -1 : io.net(pins.miso),
    active: () => io.powered,
    selected: () => slave.selected(),
    muteUntil: (timePs) => slave.mute(timePs),
    target: {
      clock: (mosi) => target.clock(mosi),
      miso: () => target.miso(),
      exchange(byte) {
        const received = exchangeByte(target, byte);
        io.touch();
        return received;
      },
    },
    ...(direct === undefined
      ? {}
      : {
          controls,
          send(bytes: Uint8Array, dc: boolean) {
            direct.send(bytes, dc);
            io.touch();
          },
        }),
  });
}

export interface ByteHandler {
  select?(): void;
  deselect?(): void;
  /** Ana birimden gelen tam bayt. */
  receive(byte: number): void;
  /** Sıradaki bayt sırasında dışarı verilecek değer; -1 çıkış bırakılır. Verilmezse çıkış hep boştadır. */
  transmit?(): number;
}

/** Bayt bayt çalışan birim için `SpiTarget` (en anlamlı bit önce). */
export function bytewise(handler: ByteHandler): SpiTarget {
  let out = -1;
  let loaded = false;
  let shift = 0;
  let bits = 0;
  const load = (): void => {
    if (loaded) return;
    out = handler.transmit?.() ?? -1;
    loaded = true;
  };
  return {
    select() {
      loaded = false;
      shift = 0;
      bits = 0;
      handler.select?.();
    },
    deselect: () => handler.deselect?.(),
    clock(mosi) {
      load();
      shift = ((shift << 1) | mosi) & 0xff;
      if (++bits < 8) return;
      bits = 0;
      loaded = false;
      handler.receive(shift);
    },
    miso() {
      load();
      return out < 0 ? -1 : (out >> (7 - bits)) & 1;
    },
    exchange(byte) {
      load();
      const received = out < 0 ? 0xff : out;
      loaded = false;
      shift = 0;
      bits = 0;
      handler.receive(byte & 0xff);
      return received;
    },
  };
}

/** Sabit uzunlukta çerçeveyi biriktiren, yalnızca yazılan birim (DAC, kaydırmalı kayıt). */
export function frameTarget(onFrame: (value: number, bits: number) => void): SpiTarget {
  let value = 0;
  let bits = 0;
  return {
    select() {
      value = 0;
      bits = 0;
    },
    deselect() {
      if (bits > 0) onFrame(value, bits);
    },
    clock(mosi) {
      value = (value * 2 + mosi) % 2 ** 32;
      bits++;
    },
    miso: () => -1,
  };
}
