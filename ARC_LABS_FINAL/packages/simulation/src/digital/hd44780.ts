/**
 * HD44780 uyumlu karakter LCD denetleyicisinin davranış modeli (16×2 ve benzeri modüller).
 *
 * Modellenenler: 8 ve 4 bit arayüz (E'nin düşen kenarında yazma), komut kümesi (ekranı sil,
 * başa dön, giriş kipi, ekran denetimi, imleç/ekran kaydırma, işlev ayarı, CGRAM/DDRAM adresi),
 * veri yazma, 80 baytlık DDRAM, 64 baytlık CGRAM (8 özel karakter), ekran kaydırma ve komutların
 * yürütme süresi (meşgulken gelen yazma gerçek aygıtta olduğu gibi yok sayılır ve sayılır).
 *
 * Modellenmeyenler: okuma işlemleri (meşgul bayrağı, veri okuma; R/W yüksekken hiçbir şey
 * yapılmaz ve veri uçları sürülmez), 5×10 yazı tipi, karakter ROM'unun Japonca bölümü.
 *
 * Veri sayfasındaki gibi RS, R/W ve veri girişlerinde iç çekme vardır: bağlanmamış bir giriş
 * yüksek okunur. Bu yüzden R/W ucu toprağa bağlanmamış bir modül yazmaları kabul etmez.
 */

import { LOGIC_HIGH, LOGIC_LOW } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type { DigitalDevice, DigitalKernel } from './kernel.ts';

const H = LOGIC_HIGH;
const L = LOGIC_LOW;

/** Komut yürütme süreleri (ps): veri sayfasının 270 kHz osilatör için tipik değerleri. */
const SHORT_BUSY_PS = 37e6;
const LONG_BUSY_PS = 1.52e9;

export interface Hd44780Pins {
  rs: number;
  /** Bağlı değilse −1 (iç çekme: yüksek). */
  rw: number;
  enable: number;
  /** D0..D7; bağlı olmayanlar −1. */
  data: readonly number[];
}

export interface Hd44780Options {
  columns: number;
  rows: number;
}

export class Hd44780 implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  private readonly pins: Hd44780Pins;
  private readonly columns: number;
  private readonly rows: number;

  private readonly ddram = new Uint8Array(80).fill(0x20);
  private readonly cgram = new Uint8Array(64);
  private addressCounter = 0;
  private addressingCgram = false;
  private eightBit = true;
  private twoLines = false;
  private increment = true;
  private shiftOnWrite = false;
  private displayOn = false;
  private cursorOn = false;
  private blinkOn = false;
  private shift = 0;
  private pendingNibble = -1;
  private previousEnable: LogicValue = L;
  private busyUntilPs = 0;
  /** Meşgulken geldiği için yok sayılan yazmalar. */
  ignoredWrites = 0;
  /** R/W yüksekken yapılan (modellenmeyen) okuma girişimleri. */
  readAttempts = 0;
  private commands = 0;
  private dataWrites = 0;

  constructor(id: string, componentId: string, pins: Hd44780Pins, options: Hd44780Options) {
    if (pins.data.length !== 8) throw new RangeError(`'${id}': HD44780 sekiz veri ucuna sahip olmalı.`);
    this.id = id;
    this.componentId = componentId;
    this.pins = pins;
    this.columns = options.columns;
    this.rows = options.rows;
    this.inputs = [pins.enable];
  }

  initialize(kernel: DigitalKernel): void {
    this.previousEnable = kernel.readInput(this.pins.enable);
  }

  private level(kernel: DigitalKernel, signal: number): LogicValue | null {
    if (signal < 0) return H; // iç çekme
    const value = kernel.readInput(signal);
    return value === H || value === L ? value : null;
  }

  evaluate(kernel: DigitalKernel): void {
    const enable = kernel.readInput(this.pins.enable);
    const falling = !kernel.settling && this.previousEnable === H && enable === L;
    this.previousEnable = enable;
    if (!falling) return;

    const rs = this.level(kernel, this.pins.rs);
    const rw = this.level(kernel, this.pins.rw);
    if (rs === null || rw === null) return;
    if (rw === H) {
      this.readAttempts += 1;
      return;
    }
    let value = 0;
    for (let bit = 0; bit < 8; bit++) {
      const level = this.level(kernel, this.pins.data[bit] as number);
      if (level === null) {
        // Belirsiz veri: 4 bit kipinde yalnızca üst dörtlü önemlidir.
        if (this.eightBit || bit >= 4) return;
        continue;
      }
      if (level === H) value |= 1 << bit;
    }

    if (kernel.timePs < this.busyUntilPs) {
      this.ignoredWrites += 1;
      return;
    }

    let byte: number;
    if (this.eightBit) {
      byte = value;
    } else if (this.pendingNibble < 0) {
      this.pendingNibble = value >> 4;
      return;
    } else {
      byte = (this.pendingNibble << 4) | (value >> 4);
      this.pendingNibble = -1;
    }
    const duration = rs === H ? this.writeData(byte) : this.execute(byte);
    this.busyUntilPs = kernel.timePs + duration;
  }

  private lineLength(): number {
    return this.twoLines ? 40 : 80;
  }

  /** DDRAM adres sayacını (7 bit) geçerli aralıkta bir ileri ya da geri alır. */
  private stepAddress(direction: 1 | -1): void {
    if (this.addressingCgram) {
      this.addressCounter = (this.addressCounter + direction + 64) % 64;
      return;
    }
    if (!this.twoLines) {
      this.addressCounter = (this.addressCounter + direction + 80) % 80;
      return;
    }
    // İki satır: 0x00–0x27 ve 0x40–0x67.
    const line = this.addressCounter >= 0x40 ? 1 : 0;
    let column = (this.addressCounter & 0x3f) + direction;
    let nextLine = line;
    if (column > 39) {
      column = 0;
      nextLine = 1 - line;
    } else if (column < 0) {
      column = 39;
      nextLine = 1 - line;
    }
    this.addressCounter = (nextLine === 1 ? 0x40 : 0) + column;
  }

  /** DDRAM adresinin bellek dizisindeki yeri; geçersiz adreste −1. */
  private ddramIndex(address: number): number {
    if (!this.twoLines) return address < 80 ? address : -1;
    const column = address & 0x3f;
    if (column > 39) return -1;
    return (address >= 0x40 ? 40 : 0) + column;
  }

  private writeData(byte: number): number {
    this.dataWrites += 1;
    if (this.addressingCgram) {
      this.cgram[this.addressCounter & 0x3f] = byte & 0x1f;
    } else {
      const index = this.ddramIndex(this.addressCounter);
      if (index >= 0) this.ddram[index] = byte;
      if (this.shiftOnWrite) this.shiftDisplay(this.increment ? 1 : -1);
    }
    this.stepAddress(this.increment ? 1 : -1);
    return SHORT_BUSY_PS;
  }

  private shiftDisplay(direction: 1 | -1): void {
    const length = this.lineLength();
    this.shift = (this.shift + direction + length) % length;
  }

  private execute(command: number): number {
    this.commands += 1;
    if (command & 0x80) {
      this.addressingCgram = false;
      this.addressCounter = command & 0x7f;
      return SHORT_BUSY_PS;
    }
    if (command & 0x40) {
      this.addressingCgram = true;
      this.addressCounter = command & 0x3f;
      return SHORT_BUSY_PS;
    }
    if (command & 0x20) {
      this.eightBit = (command & 0x10) !== 0;
      this.twoLines = (command & 0x08) !== 0;
      this.pendingNibble = -1;
      return SHORT_BUSY_PS;
    }
    if (command & 0x10) {
      const right = (command & 0x04) !== 0;
      if (command & 0x08) this.shiftDisplay(right ? -1 : 1);
      else if (!this.addressingCgram) this.stepAddress(right ? 1 : -1);
      return SHORT_BUSY_PS;
    }
    if (command & 0x08) {
      this.displayOn = (command & 0x04) !== 0;
      this.cursorOn = (command & 0x02) !== 0;
      this.blinkOn = (command & 0x01) !== 0;
      return SHORT_BUSY_PS;
    }
    if (command & 0x04) {
      this.increment = (command & 0x02) !== 0;
      this.shiftOnWrite = (command & 0x01) !== 0;
      return SHORT_BUSY_PS;
    }
    if (command & 0x02) {
      this.addressingCgram = false;
      this.addressCounter = 0;
      this.shift = 0;
      return LONG_BUSY_PS;
    }
    if (command & 0x01) {
      this.ddram.fill(0x20);
      this.addressingCgram = false;
      this.addressCounter = 0;
      this.shift = 0;
      this.increment = true;
      return LONG_BUSY_PS;
    }
    return SHORT_BUSY_PS;
  }

  /**
   * Ekranda görünen karakter kodları, satır satır. Dört satırlı modüllerde (20×4, 16×4) üçüncü ve
   * dördüncü satır, denetleyicinin birinci ve ikinci satırının devamıdır (20×4: 0x14 ve 0x54).
   */
  visibleCodes(): number[][] {
    const length = this.lineLength();
    const lines: number[][] = [];
    for (let row = 0; row < this.rows; row++) {
      const codes: number[] = [];
      const line = row % 2;
      // Tek satır kipinde ikinci satır sürülmez (boş görünür).
      const active = line === 0 || this.twoLines;
      const start = row >= 2 ? this.columns : 0;
      for (let column = 0; column < this.columns; column++) {
        const position = (start + column + this.shift) % length;
        codes.push(active && this.displayOn ? (this.ddram[(this.twoLines && line === 1 ? 40 : 0) + position] as number) : 0x20);
      }
      lines.push(codes);
    }
    return lines;
  }

  /** İmlecin görünen penceredeki konumu (satır × sütun sayısı + sütun); pencere dışındaysa −1. */
  cursorPosition(): number {
    if (this.addressingCgram) return -1;
    const length = this.lineLength();
    let row = this.twoLines && this.addressCounter >= 0x40 ? 1 : 0;
    let column = ((this.twoLines ? this.addressCounter & 0x3f : this.addressCounter) - this.shift + length) % length;
    if (this.rows > 2 && column >= this.columns) {
      row += 2;
      column -= this.columns;
    }
    if (row >= this.rows || column >= this.columns) return -1;
    return row * this.columns + column;
  }

  describe(): Record<string, string | number | boolean> {
    const lines = this.visibleCodes();
    const readable = (code: number): string => (code >= 0x20 && code <= 0x7d && code !== 0x5c ? String.fromCharCode(code) : code < 0x10 ? '\u25a1' : '?');
    const hex = (bytes: Iterable<number>): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return {
      displayText: lines.map((codes) => codes.map(readable).join('')).join('\n'),
      displayCodes: hex(lines.flat()),
      cgram: hex(this.cgram),
      displayOn: this.displayOn,
      cursorOn: this.cursorOn,
      blinkOn: this.blinkOn,
      cursorPosition: this.displayOn ? this.cursorPosition() : -1,
      interface: this.eightBit ? 8 : 4,
      lines: this.twoLines ? 2 : 1,
      commands: this.commands,
      dataWrites: this.dataWrites,
      ignoredWrites: this.ignoredWrites,
      readAttempts: this.readAttempts,
    };
  }
}
