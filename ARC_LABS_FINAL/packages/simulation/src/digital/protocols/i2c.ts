/**
 * I²C bağımlı birimi: bir yonganın SDA/SCL uçlarını `I2cTarget` davranışına bağlar.
 *
 * İki yol vardır ve ikisi de aynı davranışı çağırır:
 *  - Hızlı yol: ana birim bu yongayı `Buses` dizininde bulur ve baytları doğrudan verir.
 *  - Bit yolu: SDA/SCL kenarları çözülür (başlangıç, adres, ACK, veri, bitiş). Kendi I²C'sini yazılımla
 *    üreten mikrodenetleyicilerle ve başka yongalarla çalışmayı sağlar.
 */

import { LOGIC_HIGH_Z, LOGIC_LOW } from '../../shared/constants.ts';
import type { I2cTarget } from '../buses.ts';
import type { ChipIo, ChipPart } from '../chipDevice.ts';

type Phase =
  | 'idle'
  | 'address'
  | 'address-ack'
  | 'receive'
  | 'receive-ack'
  | 'transmit'
  | 'master-ack'
  | 'ignore'; // seçilmedi ya da onaylamadı: bitişi bekler

class I2cSlave implements ChipPart {
  private readonly io: ChipIo;
  private readonly sda: string;
  private readonly scl: string;
  private readonly target: I2cTarget;
  private phase: Phase = 'idle';
  private shift = 0;
  private bits = 0;
  private reading = false;
  private engaged = false;
  private acknowledged = false;
  private mutedUntil = -1;

  constructor(io: ChipIo, sda: string, scl: string, target: I2cTarget) {
    this.io = io;
    this.sda = sda;
    this.scl = scl;
    this.target = target;
  }

  mute(timePs: number): void {
    this.mutedUntil = Math.max(this.mutedUntil, timePs);
    this.phase = 'idle';
    this.engaged = false;
  }

  reset(): void {
    this.phase = 'idle';
    this.engaged = false;
    this.io.set(this.sda, LOGIC_HIGH_Z);
  }

  private drive(bit: number): void {
    this.io.set(this.sda, bit === 0 ? LOGIC_LOW : LOGIC_HIGH_Z);
  }

  private nextByte(): void {
    this.shift = this.target.read() & 0xff;
    this.bits = 0;
    this.phase = 'transmit';
    this.drive(this.shift & 0x80);
  }

  step(): void {
    const { io, sda, scl } = this;
    if (io.timePs <= this.mutedUntil) return;
    const clockRose = io.rose(scl);
    if (!clockRose && io.high(scl)) {
      if (io.fell(sda)) {
        this.phase = 'address';
        this.shift = 0;
        this.bits = 0;
        this.drive(1);
        return;
      }
      if (io.rose(sda)) {
        if (this.engaged) this.target.stop?.();
        this.engaged = false;
        this.phase = 'idle';
        this.drive(1);
        return;
      }
    }
    if (clockRose) this.sample(io.low(sda) ? 0 : 1);
    else if (io.fell(scl)) this.advance();
  }

  private sample(bit: number): void {
    if (this.phase === 'address' || this.phase === 'receive') {
      this.shift = ((this.shift << 1) | bit) & 0xff;
      this.bits++;
    } else if (this.phase === 'transmit') {
      this.bits++;
    } else if (this.phase === 'master-ack') {
      this.acknowledged = bit === 0;
    }
  }

  private advance(): void {
    switch (this.phase) {
      case 'address': {
        if (this.bits < 8) return;
        const address = this.shift >> 1;
        this.reading = (this.shift & 1) === 1;
        if (!this.target.matches(address) || this.target.start?.(this.reading, address) === false) {
          this.phase = 'ignore';
          return;
        }
        this.engaged = true;
        this.phase = 'address-ack';
        this.drive(0);
        return;
      }
      case 'address-ack':
        if (this.reading) this.nextByte();
        else this.listen();
        return;
      case 'receive':
        if (this.bits < 8) return;
        if (this.target.write(this.shift) === false) {
          this.phase = 'ignore';
          return;
        }
        this.phase = 'receive-ack';
        this.drive(0);
        return;
      case 'receive-ack':
        this.listen();
        return;
      case 'transmit':
        if (this.bits < 8) {
          this.drive((this.shift >> (7 - this.bits)) & 1);
        } else {
          this.phase = 'master-ack';
          this.acknowledged = false;
          this.drive(1);
        }
        return;
      case 'master-ack':
        if (this.acknowledged) this.nextByte();
        else this.phase = 'ignore';
        return;
      default:
    }
  }

  private listen(): void {
    this.phase = 'receive';
    this.shift = 0;
    this.bits = 0;
    this.drive(1);
  }
}

/** Yongayı I²C hattına bağımlı birim olarak bağlar (varsayılan bacaklar `sda` ve `scl`). */
export function serveI2c(io: ChipIo, target: I2cTarget, sda = 'sda', scl = 'scl'): void {
  const slave = new I2cSlave(io, sda, scl, target);
  io.attach(slave);
  const [sdaNet, sclNet] = [io.net(sda), io.net(scl)];
  if (sdaNet < 0 || sclNet < 0) return;
  io.buses.i2c.push({
    componentId: io.componentId,
    sda: sdaNet,
    scl: sclNet,
    active: () => io.powered,
    muteUntil: (timePs) => slave.mute(timePs),
    target: {
      matches: (address) => target.matches(address),
      start: (read, address) => target.start?.(read, address),
      write(byte) {
        const accepted = target.write(byte);
        io.touch();
        return accepted;
      },
      read() {
        const byte = target.read() & 0xff;
        io.touch();
        return byte;
      },
      stop() {
        target.stop?.();
        io.touch();
      },
    },
  });
}

export interface RegisterMap {
  /** 7 bit adres (adres uçlarına göre değişebilir). */
  address(): number;
  /** Kayıt adresinin uzunluğu (bayt). */
  pointerBytes?: 1 | 2;
  read(register: number): number;
  write?(register: number, value: number): boolean | void;
  /** Her bayttan sonraki kayıt adresi; verilmezse bir artar. */
  next?(register: number): number;
  start?(read: boolean): void;
  stop?(): void;
}

/** "Önce kayıt adresi, sonra veri" düzenindeki birim: sensörler, gerçek zaman saatleri, bellekler. */
export function registerTarget(map: RegisterMap): I2cTarget {
  const width = map.pointerBytes ?? 1;
  const limit = width === 1 ? 0xff : 0xffff;
  const next = (register: number): number => (map.next === undefined ? register + 1 : map.next(register)) & limit;
  let pointer = 0;
  let pending = 0;
  return {
    matches: (address) => address === map.address(),
    start(read) {
      if (!read) pending = width;
      map.start?.(read);
    },
    write(byte) {
      if (pending > 0) {
        pointer = pending === width ? byte : ((pointer << 8) | byte) & limit;
        pending--;
        return;
      }
      const accepted = map.write?.(pointer, byte);
      pointer = next(pointer);
      return accepted;
    },
    read() {
      const value = map.read(pointer) & 0xff;
      pointer = next(pointer);
      return value;
    },
    stop: () => map.stop?.(),
  };
}

export interface WordRegisterMap {
  address(): number;
  /** 16 bit kayıt; en anlamlı bayt önce gönderilir. */
  read(register: number): number;
  write?(register: number, value: number): void;
}

/** 16 bitlik kayıtları olan birim (INA219, ADS1115, LM75 …): kayıt adresi okuma boyunca sabit kalır. */
export function wordRegisterTarget(map: WordRegisterMap): I2cTarget {
  let pointer = 0;
  let expectPointer = false;
  let high = -1;
  let low = -1;
  return {
    matches: (address) => address === map.address(),
    start(read) {
      expectPointer = !read;
      high = -1;
      low = -1;
    },
    write(byte) {
      if (expectPointer) {
        pointer = byte;
        expectPointer = false;
      } else if (high < 0) {
        high = byte;
      } else {
        map.write?.(pointer, (high << 8) | byte);
        high = -1;
      }
    },
    read() {
      if (low >= 0) {
        const byte = low;
        low = -1;
        return byte;
      }
      const value = map.read(pointer) & 0xffff;
      low = value & 0xff;
      return value >> 8;
    },
  };
}
