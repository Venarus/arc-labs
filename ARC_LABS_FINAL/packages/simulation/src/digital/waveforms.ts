/**
 * Ana birimin (mikrodenetleyicinin) ürettiği seri dalga biçimleri. Süreleri ve bitleri bilinen bir
 * aktarımı kenar kenar kuyruğa alır; her işlev aktarımın bittiği anı (ps) döner.
 */

import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW } from '../shared/constants.ts';
import type { DigitalKernel } from './kernel.ts';

/** Kenarları kuyruğa alan taraf: çekirdeğin kendisi ya da bacak numaralarını eşleyen bir bağdaştırıcı. */
export type EdgeQueue = Pick<DigitalKernel, 'scheduleAt'>;

export interface I2cFrame {
  byte: number;
  /** Dokuzuncu bit: true ise hat düşük (ACK). */
  ack: boolean;
}

/** Başlangıç + 9 bitlik baytlar + (istenirse) bitiş. Hatlar açık akaçlı sürülür. */
export function drawI2c(
  kernel: EdgeQueue,
  sda: number,
  scl: number,
  startPs: number,
  bitPs: number,
  frames: readonly I2cFrame[],
  stop: boolean,
): number {
  const quarter = Math.max(1, Math.round(bitPs / 4));
  const line = (driver: number, high: boolean, at: number): void => kernel.scheduleAt(driver, high ? LOGIC_HIGH_Z : LOGIC_LOW, at);
  let at = startPs;
  // Yinelenen başlangıçta hatlar önce bırakılır.
  line(sda, true, at);
  line(scl, true, at + quarter);
  line(sda, false, at + 2 * quarter);
  line(scl, false, at + 3 * quarter);
  at += 4 * quarter;
  let level = false;
  for (const frame of frames) {
    for (let bit = 0; bit < 9; bit++) {
      const high = bit < 8 ? ((frame.byte >> (7 - bit)) & 1) === 1 : !frame.ack;
      if (high !== level) line(sda, high, at);
      level = high;
      line(scl, true, at + quarter);
      line(scl, false, at + 3 * quarter);
      at += 4 * quarter;
    }
  }
  if (!stop) return at;
  if (level) line(sda, false, at);
  line(scl, true, at + quarter);
  line(sda, true, at + 2 * quarter);
  return at + 4 * quarter;
}

export interface SpiClocking {
  /** Saatin boştaki seviyesi yüksek (kip 2 ve 3). */
  idleHigh: boolean;
  /** Veri ikinci kenarda örneklenir (kip 1 ve 3). */
  secondEdge: boolean;
  lsbFirst: boolean;
}

export const SPI_MODE_0: SpiClocking = { idleHigh: false, secondEdge: false, lsbFirst: false };

/** Yalnızca SCK ve MOSI çizilir; MISO'yu yonga kendisi sürer. */
export function drawSpi(
  kernel: EdgeQueue,
  sck: number,
  mosi: number,
  startPs: number,
  bitPs: number,
  bytes: ArrayLike<number>,
  clocking: SpiClocking,
): number {
  const half = Math.max(1, Math.round(bitPs / 2));
  const active = clocking.idleHigh ? LOGIC_LOW : LOGIC_HIGH;
  const idle = clocking.idleHigh ? LOGIC_HIGH : LOGIC_LOW;
  let at = startPs;
  let previous = -1;
  for (let index = 0; index < bytes.length; index++) {
    const byte = bytes[index] as number;
    for (let bit = 0; bit < 8; bit++) {
      const level = (byte >> (clocking.lsbFirst ? bit : 7 - bit)) & 1;
      const dataAt = clocking.secondEdge ? at + half : at;
      if (level !== previous && mosi >= 0) kernel.scheduleAt(mosi, level === 1 ? LOGIC_HIGH : LOGIC_LOW, dataAt);
      previous = level;
      if (sck >= 0) {
        kernel.scheduleAt(sck, active, at + half);
        kernel.scheduleAt(sck, idle, at + 2 * half);
      }
      at += 2 * half;
    }
  }
  return at;
}

/** Bir UART çerçevesi: başlangıç, 8 veri (en anlamsız bit önce), bitiş. */
export function drawUart(kernel: EdgeQueue, tx: number, startPs: number, bitPs: number, byte: number): number {
  let previous = 1;
  for (let bit = 0; bit < 10; bit++) {
    const level = bit === 0 ? 0 : bit === 9 ? 1 : (byte >> (bit - 1)) & 1;
    if (level !== previous) kernel.scheduleAt(tx, level === 1 ? LOGIC_HIGH : LOGIC_LOW, startPs + Math.round(bit * bitPs));
    previous = level;
  }
  return startPs + Math.round(10 * bitPs);
}

/** WS2812B darbeleri: bit süresi 1,25 µs, T0H 0,4 µs, T1H 0,8 µs. */
export function drawPixels(kernel: EdgeQueue, data: number, startPs: number, bytes: ArrayLike<number>): number {
  let at = startPs;
  for (let index = 0; index < bytes.length; index++) {
    for (let bit = 7; bit >= 0; bit--) {
      const one = (((bytes[index] as number) >> bit) & 1) === 1;
      kernel.scheduleAt(data, LOGIC_HIGH, at);
      kernel.scheduleAt(data, LOGIC_LOW, at + (one ? 800_000 : 400_000));
      at += 1_250_000;
    }
  }
  return at;
}
