/**
 * Bellek yongaları: I²C / SPI / Microwire EEPROM, SPI flaş, seri ve paralel SRAM, EPROM.
 *
 * İçerik gerçek bir bayt dizisidir; yazma sayfaları, yazma süresi, yazma koruması ve meşgul bayrağı
 * veri sayfasındaki sırayla işler. `contents` ayarı başlangıç içeriğini verir (Intel HEX ya da
 * boşlukla ayrılmış onaltılık baytlar).
 */

import type { ChipIo } from '../../digital/chipDevice.ts';
import type { I2cTarget, SpiTarget } from '../../digital/buses.ts';
import { serveI2c } from '../../digital/protocols/i2c.ts';
import { bytewise, serveSpi } from '../../digital/protocols/spi.ts';
import { parseIntelHex } from '../../microcontrollers/intelHex.ts';
import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import { numberParam } from './helpers.ts';
import { TTL_INPUTS, chip } from './part.ts';

const TESTS = ['tests/models/memories.test.ts'];

const CONTENTS: ParameterSpec = {
  name: 'contents',
  type: 'string',
  default: '',
  description: 'Başlangıç içeriği: Intel HEX metni ya da boşlukla ayrılmış onaltılık baytlar. Boşsa bellek silinmiş durumdadır.',
};

const writeTime = (seconds: number, what = 'Yazma'): ParameterSpec =>
  numberParam('writeTime', 's', `${what} süresi; bu sürede yonga meşguldür.`, { default: seconds, min: 0 });

/* ------------------------------------------------------------------ */
/* İçerik                                                               */
/* ------------------------------------------------------------------ */

/** Başlangıç içeriğini okur; anlaşılmayan metin null döner. */
export function parseContents(source: string, size: number): Uint8Array | null {
  const trimmed = source.trim();
  if (trimmed === '') return new Uint8Array(0);
  if (trimmed.startsWith(':')) {
    try {
      return parseIntelHex(trimmed, { flashBytes: size }).bytes.slice(0, size);
    } catch {
      return null;
    }
  }
  const digits = trimmed.replace(/0x/gi, '').replace(/[\s,;]+/g, ' ').trim();
  const words = digits.includes(' ') ? digits.split(' ') : (digits.match(/.{1,2}/g) ?? []);
  const bytes: number[] = [];
  for (const word of words) {
    if (!/^[0-9a-f]{1,2}$/i.test(word)) return null;
    bytes.push(Number.parseInt(word, 16));
  }
  return bytes.length > size ? null : Uint8Array.from(bytes);
}

/** Kalıcı bellek dizisi: silinmiş durumdan başlar, `contents` ile doldurulur. */
function preload(io: ChipIo, memory: Uint8Array): Uint8Array {
  memory.fill(0xff);
  const contents = parseContents(io.text('contents'), memory.length);
  if (contents === null) {
    io.report('PARAM_INVALID', { componentId: io.componentId, parameter: 'contents', reason: `Intel HEX ya da en çok ${memory.length} onaltılık bayt olmalıdır.` });
  } else {
    memory.set(contents);
  }
  return memory;
}

/** SRAM açılışta tanımsız değerler taşır: yinelenebilir ama sıfır olmayan bir desen. */
function scramble(memory: Uint8Array): void {
  let word = 0x2f6b;
  for (let index = 0; index < memory.length; index++) {
    word = (word * 0x41a7 + 0x3619) & 0xffff;
    memory[index] = word >> 8;
  }
}

/* ------------------------------------------------------------------ */
/* I²C EEPROM                                                           */
/* ------------------------------------------------------------------ */

export interface EepromOptions {
  size: number;
  page: number;
  /** Bellek adresinin uzunluğu (bayt). */
  pointerBytes: 1 | 2;
  address(): number;
  locked(): boolean;
}

/** I²C EEPROM: sayfa yazma, yazarken adresi onaylamama ve ardışık okuma. */
export function eepromTarget(io: ChipIo, options: EepromOptions): { target: I2cTarget; describe(): Record<string, number | boolean> } {
  const memory = preload(io, new Uint8Array(options.size));
  const staged = new Map<number, number>();
  let pointer = 0;
  let pending = 0;
  let busyUntil = -1;
  let writes = 0;
  return {
    target: {
      matches: (address) => address === options.address() && io.timePs >= busyUntil,
      start(read) {
        staged.clear();
        if (!read) pending = options.pointerBytes;
      },
      write(byte) {
        if (pending > 0) {
          pointer = pending === options.pointerBytes ? byte : (pointer << 8) | byte;
          pending--;
          if (pending === 0) pointer %= options.size;
          return;
        }
        staged.set(pointer, byte);
        // Sayfa içinde kalınır: sayfanın sonunu aşan bayt sayfa başına yazılır.
        pointer = pointer - (pointer % options.page) + ((pointer + 1) % options.page);
      },
      read() {
        const value = memory[pointer]!;
        pointer = (pointer + 1) % options.size;
        return value;
      },
      stop() {
        if (staged.size === 0) return;
        if (!options.locked()) {
          for (const [address, value] of staged) memory[address] = value;
          busyUntil = io.timePs + Math.round(io.number('writeTime') * 1e12);
          writes++;
        }
        staged.clear();
      },
    },
    describe: () => ({ busy: io.timePs < busyUntil, writes, lastAddress: pointer }),
  };
}

function i2cEeprom(options: { id: string; aliases: string[]; name: string; size: number; page: number; pointerBytes: 1 | 2; seconds: number; supply: number }): ComponentSimulationModel {
  return chip({
    id: options.id,
    aliases: options.aliases,
    tr: `I²C EEPROM (${options.name}, ${options.size} bayt)`,
    en: `I²C EEPROM (${options.name}, ${options.size} bytes)`,
    category: 'digital-ic',
    pins: 'a0:i- a1:i- a2:i- vss=gnd:g sda:c scl:c wp:i- vcc=vdd:p',
    params: [CONTENTS, writeTime(options.seconds)],
    supply: [options.supply, 5, 1e-3],
    limits: [
      'Yazma ömrü ve veri saklama süresi modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.',
      'Hat hızı sınırı denetlenmez; besleme akımı sabittir.',
    ],
    check: 'Bayt ve sayfa yazma, sayfa sonunda başa sarma, yazma sırasında adresin onaylanmaması, WP ile koruma ve A0–A2 adresleri veri sayfasıyla karşılaştırıldı.',
    tests: TESTS,
    program(io) {
      const memory = eepromTarget(io, {
        size: options.size,
        page: options.page,
        pointerBytes: options.pointerBytes,
        address: () => 0x50 | io.num(['a0', 'a1', 'a2']),
        locked: () => io.high('wp'),
      });
      serveI2c(io, memory.target);
      return { describe: memory.describe };
    },
  });
}

/* ------------------------------------------------------------------ */
/* Komutlu SPI bellekler                                                */
/* ------------------------------------------------------------------ */

interface SpiCommand {
  /** Komuttan sonraki adres ve boş bayt sayısı. */
  address?: number;
  dummy?: number;
  read?(address: number, offset: number): number;
  write?(address: number, offset: number, byte: number): void;
  /** Yonga bırakıldığında; `count` aktarılan veri baytı. */
  finish?(address: number, count: number): void;
}

/** Komut + adres + veri düzenindeki SPI belleği. `held()` true iken saat yok sayılır. */
function commandMemory(held: () => boolean, lookup: (code: number) => SpiCommand | null): SpiTarget {
  let command: SpiCommand | null = null;
  let started = false;
  let address = 0;
  let header = 0;
  let count = 0;
  const target = bytewise({
    select() {
      command = null;
      started = false;
      address = 0;
      header = 0;
      count = 0;
    },
    receive(byte) {
      if (!started) {
        started = true;
        command = lookup(byte);
        header = (command?.address ?? 0) + (command?.dummy ?? 0);
        return;
      }
      if (command === null) return;
      if (header > 0) {
        if (header > (command.dummy ?? 0)) address = address * 256 + byte;
        header--;
        return;
      }
      command.write?.(address, count, byte);
      count++;
    },
    transmit() {
      if (!started || command === null || header > 0 || command.read === undefined) return -1;
      return command.read(address, count) & 0xff;
    },
    deselect() {
      if (started && command !== null && header === 0) command.finish?.(address, count);
    },
  });
  return {
    select: () => target.select?.(),
    deselect: () => target.deselect?.(),
    clock(mosi) {
      if (!held()) target.clock(mosi);
    },
    miso: () => (held() ? -1 : target.miso()),
    exchange: (byte) => (held() ? 0xff : target.exchange!(byte)),
  };
}

const spiEeprom = chip({
  id: 'eeprom-25lc256',
  aliases: ['25lc256', '25aa256'],
  tr: 'SPI EEPROM (25LC256, 32 KB)',
  en: 'SPI EEPROM (25LC256, 32 KB)',
  category: 'digital-ic',
  pins: 'cs:i so:z wp:i vss=gnd:g si:i sck:i hold:i vcc:p',
  params: [CONTENTS, writeTime(5e-3)],
  supply: [2.5, 5, 1e-3],
  limits: [
    'Yazma ömrü modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.',
    'Saat hızı sınırı denetlenmez; besleme akımı sabittir.',
  ],
  check: 'WREN/WRITE/READ/RDSR/WRSR komutları, 64 baytlık sayfa sınırı, 5 ms yazma süresi, blok koruma bitleri, WP ve HOLD uçları denendi.',
  tests: TESTS,
  program(io) {
    const memory = preload(io, new Uint8Array(0x8000));
    const staged = new Map<number, number>();
    let status = 0;
    let latch = false;
    let busyUntil = -1;
    let writes = 0;
    const busy = (): boolean => io.timePs < busyUntil;
    const settle = (): void => {
      if (busyUntil >= 0 && !busy()) {
        busyUntil = -1;
        latch = false;
      }
    };
    const begin = (): void => {
      busyUntil = io.timePs + Math.round(io.number('writeTime') * 1e12);
      writes++;
    };
    const protectedFrom = (): number => [0x8000, 0x6000, 0x4000, 0][(status >> 2) & 3]!;
    serveSpi(
      io,
      { sck: 'sck', mosi: 'si', miso: 'so', cs: 'cs' },
      commandMemory(
        () => io.low('hold'),
        (code) => {
          settle();
          if (code === 0x05) {
            return {
              read() {
                settle();
                return (status & 0x8c) | (latch ? 2 : 0) | (busy() ? 1 : 0);
              },
            };
          }
          if (busy()) return null;
          if (code === 0x03) return { address: 2, read: (address, offset) => memory[(address + offset) & 0x7fff]! };
          if (code === 0x06) return { finish: () => (latch = true) };
          if (code === 0x04) return { finish: () => (latch = false) };
          if (!latch) return null;
          if (code === 0x02) {
            staged.clear();
            return {
              address: 2,
              write: (address, offset, byte) => staged.set((address & 0x7fc0) | ((address + offset) & 0x3f), byte),
              finish(address) {
                if (staged.size === 0 || (address & 0x7fff) >= protectedFrom()) return;
                for (const [at, value] of staged) memory[at] = value;
                begin();
              },
            };
          }
          if (code !== 0x01 || ((status & 0x80) !== 0 && io.low('wp'))) return null;
          let next = status;
          return {
            write: (_address, _offset, byte) => (next = byte & 0x8c),
            finish(_address, count) {
              if (count === 0) return;
              status = next;
              begin();
            },
          };
        },
      ),
    );
    return {
      reset() {
        latch = false;
        busyUntil = -1;
      },
      describe: () => ({ busy: busy(), writes, writeEnabled: latch }),
    };
  },
});

const spiSram = chip({
  id: 'sram-23lc1024',
  aliases: ['23lc1024'],
  tr: 'SPI SRAM (23LC1024, 128 KB)',
  en: 'SPI SRAM (23LC1024, 128 KB)',
  category: 'digital-ic',
  pins: 'cs:i so=so_sio1:z sio2:n vss=gnd:g si=si_sio0:i sck:i hold=hold_sio3:i vcc:p',
  supply: [2.5, 5, 3e-3],
  limits: ['İkili (SDI) ve dörtlü (SQI) veri yolu kipleri uygulanmadı.', 'Açılıştaki içerik tanımsızdır; model yinelenebilir ama rastgele görünen değerlerle başlar.'],
  check: 'Bayt, sayfa ve ardışık kiplerde yazma/okuma ile kip kaydı (RDMR/WRMR) denendi.',
  tests: TESTS,
  program(io) {
    const memory = new Uint8Array(0x20000);
    let mode = 0x40;
    let writes = 0;
    const at = (address: number, offset: number): number => {
      const base = address & 0x1ffff;
      if (mode === 0x40) return (base + offset) & 0x1ffff;
      return mode === 0x80 ? (base & ~31) | ((base + offset) & 31) : base;
    };
    serveSpi(
      io,
      { sck: 'sck', mosi: 'si', miso: 'so', cs: 'cs' },
      commandMemory(
        () => io.low('hold'),
        (code) => {
          if (code === 0x03) return { address: 3, read: (address, offset) => memory[at(address, offset)]! };
          if (code === 0x02) {
            return {
              address: 3,
              write(address, offset, byte) {
                memory[at(address, offset)] = byte;
                writes++;
              },
            };
          }
          if (code === 0x05) return { read: () => mode };
          return code === 0x01 ? { write: (_address, _offset, byte) => (mode = byte & 0xc0) } : null;
        },
      ),
    );
    return {
      reset() {
        mode = 0x40;
        scramble(memory);
      },
      describe: () => ({ writes, mode: mode === 0x40 ? 'sequential' : mode === 0x80 ? 'page' : 'byte' }),
    };
  },
});

function spiFlash(options: { id: string; aliases: string[]; name: string; megabits: number; capacity: number; chipErase: number }): ComponentSimulationModel {
  const size = (options.megabits * 1024 * 1024) / 8;
  return chip({
    id: options.id,
    aliases: options.aliases,
    tr: `SPI flaş bellek (${options.name}, ${options.megabits / 8} MB)`,
    en: `SPI flash memory (${options.name}, ${options.megabits / 8} MB)`,
    category: 'digital-ic',
    pins: 'cs:i do=do_io1|so:z wp=wp_io2:i vss=gnd:g di=di_io0|si:i clk=sck:i hold=hold_io3:i vcc:p',
    params: [
      CONTENTS,
      numberParam('programTime', 's', 'Sayfa yazma süresi.', { default: 0.4e-3, min: 0 }),
      numberParam('eraseTime', 's', '4 KB kesim silme süresi.', { default: 45e-3, min: 0 }),
      numberParam('chipEraseTime', 's', 'Bütün yongayı silme süresi.', { default: options.chipErase, min: 0 }),
    ],
    supply: [2.7, 3.3, 5e-3],
    limits: [
      'İkili ve dörtlü (dual/quad) okuma komutları, SFDP tablosu ve güvenlik kayıtları uygulanmadı.',
      'Koruma bitlerinden yalnızca BP0–BP2 (üst bölge) değerlendirilir; TB, SEC ve tek tek blok kilitleri yok sayılır.',
      'İçerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.',
    ],
    check: 'JEDEC kimliği, silmeden yazmanın yalnızca bitleri 0 yapması, 256 baytlık sayfa sınırı, 4/32/64 KB ve tüm yonga silme, meşgul bayrağı ve güç tasarrufu komutları denendi.',
    tests: TESTS,
    program(io) {
      const sectors = new Map<number, Uint8Array>();
      const contents = parseContents(io.text('contents'), size);
      if (contents === null) {
        io.report('PARAM_INVALID', { componentId: io.componentId, parameter: 'contents', reason: 'Intel HEX ya da onaltılık bayt dizisi olmalıdır.' });
      }
      const get = (address: number): number => sectors.get(address >> 12)?.[address & 0xfff] ?? 0xff;
      /** Yazma yalnızca 1 olan bitleri 0 yapabilir. */
      const program = (address: number, value: number): void => {
        let sector = sectors.get(address >> 12);
        if (sector === undefined) {
          sector = new Uint8Array(4096).fill(0xff);
          sectors.set(address >> 12, sector);
        }
        sector[address & 0xfff]! &= value;
      };
      contents?.forEach((value, address) => program(address, value));
      const staged = new Map<number, number>();
      const status = [0, 0, 0x60];
      let latch = false;
      let asleep = false;
      let busyUntil = -1;
      let writes = 0;
      let erases = 0;
      const busy = (): boolean => io.timePs < busyUntil;
      const settle = (): void => {
        if (busyUntil >= 0 && !busy()) {
          busyUntil = -1;
          latch = false;
        }
      };
      const begin = (seconds: number): void => {
        busyUntil = io.timePs + Math.round(seconds * 1e12);
      };
      const locked = (address: number): boolean => {
        const level = (status[0]! >> 2) & 7;
        const steps = options.megabits === 16 ? 6 : 7;
        if (level === 0) return false;
        return level >= steps || address >= size - (size >> (steps - level));
      };
      const statusByte = (index: number): SpiCommand => ({
        read() {
          settle();
          return index === 0 ? (status[0]! & 0xfc) | (latch ? 2 : 0) | (busy() ? 1 : 0) : status[index]!;
        },
      });
      const erase = (bytes: number, seconds: () => number): SpiCommand => ({
        address: 3,
        finish(address) {
          const first = Math.floor((address % size) / bytes) * bytes;
          if (locked(first)) return;
          for (let at = first; at < first + bytes; at += 4096) sectors.delete(at >> 12);
          erases++;
          begin(seconds());
        },
      });
      const read = (dummy: number): SpiCommand => ({ address: 3, dummy, read: (address, offset) => get((address + offset) % size) });
      serveSpi(
        io,
        { sck: 'clk', mosi: 'di', miso: 'do', cs: 'cs' },
        commandMemory(
          () => io.low('hold') && (status[1]! & 2) === 0,
          (code) => {
            settle();
            if (code === 0xab) {
              asleep = false;
              return { dummy: 3, read: () => options.capacity - 1 };
            }
            if (asleep) return null;
            if (code === 0x05) return statusByte(0);
            if (code === 0x35) return statusByte(1);
            if (code === 0x15) return statusByte(2);
            if (busy()) return null;
            switch (code) {
              case 0x03:
                return read(0);
              case 0x0b:
                return read(1);
              case 0x9f:
                return { read: (_address, offset) => [0xef, 0x40, options.capacity][offset % 3]! };
              case 0x90:
                return { address: 3, read: (address, offset) => [0xef, options.capacity - 1][(address + offset) & 1]! };
              case 0x4b:
                return { dummy: 4, read: (_address, offset) => (0x37 * (offset + 3)) & 0xff };
              case 0xb9:
                return { finish: () => (asleep = true) };
              case 0x06:
                return { finish: () => (latch = true) };
              case 0x04:
                return { finish: () => (latch = false) };
              default:
            }
            if (!latch) return null;
            switch (code) {
              case 0x02:
                staged.clear();
                return {
                  address: 3,
                  write: (address, offset, byte) => staged.set(((address % size) & ~0xff) | ((address + offset) & 0xff), byte),
                  finish(address) {
                    if (staged.size === 0 || locked(address % size)) return;
                    for (const [at, value] of staged) program(at, value);
                    writes++;
                    begin(io.number('programTime'));
                  },
                };
              case 0x20:
                return erase(4096, () => io.number('eraseTime'));
              case 0x52:
                return erase(32768, () => io.number('eraseTime') * 2.7);
              case 0xd8:
                return erase(65536, () => io.number('eraseTime') * 3.3);
              case 0xc7:
              case 0x60:
                return {
                  finish() {
                    if (((status[0]! >> 2) & 7) !== 0) return;
                    sectors.clear();
                    erases++;
                    begin(io.number('chipEraseTime'));
                  },
                };
              case 0x01: {
                const next = [...status];
                return {
                  write: (_address, offset, byte) => (next[offset] = byte),
                  finish(_address, count) {
                    if (count === 0) return;
                    status[0] = next[0]! & 0xfc;
                    if (count > 1) status[1] = next[1]!;
                    begin(10e-3);
                  },
                };
              }
              default:
                return null;
            }
          },
        ),
      );
      return {
        reset() {
          latch = false;
          asleep = false;
          busyUntil = -1;
        },
        describe: () => ({ busy: busy(), writes, erases, asleep }),
      };
    },
  });
}

/* ------------------------------------------------------------------ */
/* Microwire EEPROM                                                     */
/* ------------------------------------------------------------------ */

const microwire = chip({
  id: 'eeprom-93lc46b',
  aliases: ['93lc46b', '93c46'],
  tr: 'Microwire EEPROM (93LC46B, 64 × 16 bit)',
  en: 'Microwire EEPROM (93LC46B, 64 × 16 bit)',
  category: 'digital-ic',
  pins: 'cs:i clk:i di:i do:z vss=gnd:g vcc:p',
  params: [CONTENTS, writeTime(2e-3)],
  supply: [2.5, 5, 1e-3],
  delay: 200e-9,
  limits: ['Yazma ömrü modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.', 'Düzen 16 bittir (B türü); sözcüğün ilk baytı üst bayttır.'],
  check: 'EWEN/EWDS kilidi, WRITE, READ (öndeki sıfır biti ve ardışık okuma), ERASE, ERAL, WRAL komutları ve DO hazır bilgisi denendi.',
  tests: TESTS,
  program(io) {
    const bytes = preload(io, new Uint8Array(128));
    const words = Uint16Array.from({ length: 64 }, (_, index) => (bytes[2 * index]! << 8) | bytes[2 * index + 1]!);
    let enabled = false;
    let started = false;
    let shift = 0;
    let bits = 0;
    let data = 0;
    let dataBits = 0;
    let armed: (() => void) | null = null;
    let out = 0;
    let outBits = -1;
    let address = 0;
    let busyUntil = -1;
    let showsReady = false;
    let writes = 0;
    const ready = io.timer();
    const idle = (): void => {
      started = false;
      shift = 0;
      bits = 0;
      data = 0;
      dataBits = 0;
      outBits = -1;
    };
    const store = (change: () => void): (() => void) => () => {
      if (!enabled) return;
      change();
      writes++;
      busyUntil = io.timePs + Math.round(io.number('writeTime') * 1e12);
      showsReady = true;
      ready.start(io.number('writeTime'));
    };
    const decode = (): void => {
      const operation = shift >> 6;
      address = shift & 63;
      const at = address;
      if (operation === 2) {
        out = words[address]!;
        outBits = 16;
        io.set('do', false); // veriden önce bir sıfır biti
      } else if (operation === 3) {
        armed = store(() => (words[at] = 0xffff));
      } else if (operation === 0) {
        const extended = address >> 4;
        if (extended === 3) enabled = true;
        else if (extended === 0) enabled = false;
        else if (extended === 2) armed = store(() => words.fill(0xffff));
      }
    };
    const clocked = (bit: number): void => {
      if (!started) {
        // Önceki yazma sürerken başlangıç biti dikkate alınmaz.
        if (bit === 1 && io.timePs >= busyUntil) {
          started = true;
          showsReady = false;
        }
        return;
      }
      if (bits < 8) {
        shift = (shift << 1) | bit;
        if (++bits === 8) decode();
        return;
      }
      if (outBits >= 0) {
        if (outBits === 0) {
          address = (address + 1) & 63;
          out = words[address]!;
          outBits = 16;
        }
        outBits--;
        io.set('do', ((out >> outBits) & 1) === 1);
        return;
      }
      const operation = shift >> 6;
      const writing = operation === 1 || (operation === 0 && address >> 4 === 1);
      if (!writing || dataBits === 16) return;
      data = (data << 1) | bit;
      if (++dataBits < 16) return;
      const value = data;
      const at = address;
      armed = operation === 1 ? store(() => (words[at] = value)) : store(() => words.fill(value));
    };
    return {
      reset() {
        enabled = false;
        armed = null;
        showsReady = false;
        busyUntil = -1;
        idle();
        io.release(['do']);
      },
      step() {
        const due = ready.due();
        if (io.fell('cs')) {
          armed?.();
          armed = null;
          idle();
          io.release(['do']);
          return;
        }
        if (!io.high('cs')) return;
        if (io.rose('cs')) idle();
        if (showsReady && (io.rose('cs') || due)) io.set('do', io.timePs >= busyUntil);
        if (io.rose('clk')) {
          clocked(io.high('di') ? 1 : 0);
          if (!showsReady && outBits < 0) io.release(['do']);
        }
      },
      describe: () => ({ busy: io.timePs < busyUntil, writes, writeEnabled: enabled }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Paralel bellekler                                                    */
/* ------------------------------------------------------------------ */

interface ParallelMemory {
  id: string;
  aliases: string[];
  name: string;
  kind: 'sram' | 'eeprom' | 'eprom';
  addressBits: number;
  /** Adres ve veri dışındaki bacaklar. */
  control: string;
  /** Yonga seçili mi. */
  selected(io: ChipIo): boolean;
  accessTime: number;
  current: number;
  notes?: string[];
}

const KIND_NAMES = {
  sram: { tr: 'SRAM', en: 'SRAM' },
  eeprom: { tr: 'Paralel EEPROM', en: 'Parallel EEPROM' },
  eprom: { tr: 'EPROM', en: 'EPROM' },
} as const;

const KIND_LIMITS = {
  sram: ['Açılıştaki içerik tanımsızdır; model yinelenebilir ama rastgele görünen değerlerle başlar.'],
  eeprom: ['Yazma ömrü modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.'],
  eprom: ['Morötesi silme ve yüksek gerilimle programlama modellenmez; içerik "contents" ayarıyla verilir.'],
} as const;

const KIND_CHECKS = {
  sram: 'Adres boyunca yazılan değerlerin geri okunması, OE/WE/CE ile veri yolunun bırakılması ve erişim süresi denendi.',
  eeprom: 'Bayt ve sayfa yazma, yazma sırasında I/O7 tümleyeni ve I/O6 değişimi, yazılım veri koruması ve erişim süresi denendi.',
  eprom: 'Verilen içeriğin adreslerden okunması, CE/OE ile veri yolunun bırakılması ve erişim süresi denendi.',
} as const;

function parallelMemory(options: ParallelMemory): ComponentSimulationModel {
  const { kind, addressBits } = options;
  const size = 2 ** addressBits;
  const kilobytes = size / 1024;
  const addressPins = Array.from({ length: addressBits }, (_, index) => `a${index}`);
  const dataPins = Array.from({ length: 8 }, (_, index) => `d${index}`);
  return chip({
    id: options.id,
    aliases: options.aliases,
    tr: `${KIND_NAMES[kind].tr} (${options.name}, ${kilobytes} KB)`,
    en: `${KIND_NAMES[kind].en} (${options.name}, ${kilobytes} KB)`,
    category: 'digital-ic',
    pins: `a0..${addressBits - 1}:i d0..7=${kind === 'eprom' ? 'o0..7:z' : 'i_o0..7:b'} ${options.control} gnd=vss:g vcc:p`,
    params: kind === 'sram' ? [] : kind === 'eprom' ? [CONTENTS] : [CONTENTS, writeTime(5e-3)],
    supply: [4.5, 5, options.current],
    delay: options.accessTime,
    logic: { ...TTL_INPUTS, transition: 5e-9 },
    limits: [...KIND_LIMITS[kind], 'Bütün okuma yolları için tek bir erişim süresi kullanılır.', ...(options.notes ?? [])],
    check: KIND_CHECKS[kind],
    tests: TESTS,
    program(io) {
      const memory = new Uint8Array(size);
      if (kind !== 'sram') preload(io, memory);
      const page = new Map<number, number>();
      const loading = kind === 'eeprom' ? io.timer() : null;
      const programming = kind === 'eeprom' ? io.timer() : null;
      const unlockA = 0x5555 & (size - 1);
      const unlockB = 0x2aaa & (size - 1);
      let writing = false;
      let address = -1;
      let data = -1;
      let sequence: number[] = [];
      let locked = false;
      let last = 0;
      let toggle = 0;
      let wasReading = false;
      let writes = 0;
      /** Koruma dizisinden sonra gelen baytlar bir kez yazılabilir. */
      let open = false;

      /** Yazılım veri koruması dizisi; tamamlanan komut belleğe yazılmaz. */
      const protection = (): void => {
        const code = address * 256 + data;
        const lock = [unlockA * 256 + 0xaa, unlockB * 256 + 0x55, unlockA * 256 + 0xa0];
        const unlock = [unlockA * 256 + 0xaa, unlockB * 256 + 0x55, unlockA * 256 + 0x80, unlockA * 256 + 0xaa, unlockB * 256 + 0x55, unlockA * 256 + 0x20];
        sequence.push(code);
        const starts = (pattern: readonly number[]): boolean => sequence.every((value, index) => pattern[index] === value);
        if (sequence.length === 3 && starts(lock)) {
          page.clear();
          sequence = [];
          locked = true;
          open = true;
        } else if (sequence.length === 6 && starts(unlock)) {
          page.clear();
          sequence = [];
          locked = false;
          open = true;
        } else if (!starts(lock) && !starts(unlock)) {
          sequence = [];
        }
      };
      const store = (): void => {
        if (address < 0 || data < 0) return;
        if (kind === 'sram') {
          memory[address] = data;
          writes++;
          return;
        }
        if (programming!.active) return;
        page.set(address, data);
        last = data;
        protection();
        loading!.start(150e-6);
      };

      return {
        reset() {
          if (kind === 'sram') scramble(memory);
          writing = false;
          page.clear();
          loading?.stop();
          programming?.stop();
        },
        step() {
          if (loading?.due() === true) {
            sequence = [];
            if (page.size > 0 && (!locked || open)) {
              for (const [at, value] of page) memory[at] = value;
              writes += page.size;
              programming!.start(io.number('writeTime'));
            }
            open = false;
            page.clear();
          }
          programming?.due();
          const selected = options.selected(io);
          const writable = kind !== 'eprom' && selected && io.low('we') && (kind === 'sram' || io.high('oe'));
          if (kind === 'sram') {
            if (writable) {
              address = io.num(addressPins);
              data = io.num(dataPins);
              store();
            }
          } else if (kind === 'eeprom') {
            // Adres yazma darbesinin başında, veri sonunda yakalanır.
            if (writable && !writing) address = io.num(addressPins);
            if (writable) data = io.num(dataPins);
            if (!writable && writing) store();
          }
          writing = writable;
          const reading = selected && io.low('oe') && (kind === 'eprom' || !io.low('we'));
          if (!reading) {
            if (wasReading) io.release(dataPins);
            wasReading = false;
            return;
          }
          const at = io.num(addressPins);
          if (loading?.active === true || programming?.active === true) {
            // Yazma sürerken: I/O7 son yazılan bitin tümleyeni, I/O6 her okumada değişir.
            if (!wasReading) toggle ^= 0x40;
            io.setNum(dataPins, ((last ^ 0x80) & 0xbf) | toggle);
          } else if (at < 0) {
            io.release(dataPins);
          } else {
            io.setNum(dataPins, memory[at]!);
          }
          wasReading = true;
        },
        describe: () => ({ writes, ...(kind === 'eeprom' ? { busy: programming!.active, protected: locked } : {}) }),
      };
    },
  });
}

const plainSelect = (io: ChipIo): boolean => io.low('ce');

export const MEMORY_MODELS: ComponentSimulationModel[] = [
  i2cEeprom({ id: 'eeprom-24c02', aliases: ['at24c02', 'at24c02c', '24lc02b'], name: 'AT24C02C', size: 256, page: 8, pointerBytes: 1, seconds: 5e-3, supply: 1.7 }),
  i2cEeprom({ id: 'eeprom-24c32', aliases: ['at24c32'], name: 'AT24C32', size: 4096, page: 32, pointerBytes: 2, seconds: 5e-3, supply: 1.8 }),
  i2cEeprom({ id: 'eeprom-24lc256', aliases: ['24lc256', 'at24c256'], name: '24LC256', size: 32768, page: 64, pointerBytes: 2, seconds: 5e-3, supply: 2.5 }),
  spiEeprom,
  spiSram,
  spiFlash({ id: 'flash-w25q16', aliases: ['w25q16jv', 'w25q16'], name: 'W25Q16JV', megabits: 16, capacity: 0x15, chipErase: 5 }),
  spiFlash({ id: 'flash-w25q64', aliases: ['w25q64jv', 'w25q64'], name: 'W25Q64JV', megabits: 64, capacity: 0x17, chipErase: 20 }),
  microwire,
  parallelMemory({ id: 'sram-6116', aliases: ['6116'], name: '6116', kind: 'sram', addressBits: 11, control: 'ce:i oe:i we:i', selected: plainSelect, accessTime: 150e-9, current: 35e-3 }),
  parallelMemory({
    id: 'sram-6264',
    aliases: ['6264'],
    name: '6264',
    kind: 'sram',
    addressBits: 13,
    control: 'ce1:i ce2:i oe:i we:i',
    selected: (io) => io.low('ce1') && io.high('ce2'),
    accessTime: 70e-9,
    current: 30e-3,
  }),
  parallelMemory({ id: 'sram-62256', aliases: ['62256'], name: '62256', kind: 'sram', addressBits: 15, control: 'ce:i oe:i we:i', selected: plainSelect, accessTime: 70e-9, current: 30e-3 }),
  parallelMemory({ id: 'eeprom-28c64', aliases: ['at28c64b'], name: 'AT28C64B', kind: 'eeprom', addressBits: 13, control: 'ce:i oe:i we:i', selected: plainSelect, accessTime: 150e-9, current: 30e-3 }),
  parallelMemory({ id: 'eeprom-28c256', aliases: ['at28c256'], name: 'AT28C256', kind: 'eeprom', addressBits: 15, control: 'ce:i oe:i we:i', selected: plainSelect, accessTime: 150e-9, current: 30e-3 }),
  parallelMemory({ id: 'eprom-27c64', aliases: ['27c64'], name: '27C64', kind: 'eprom', addressBits: 13, control: 'ce:i oe:i pgm:i? vpp:n', selected: plainSelect, accessTime: 150e-9, current: 20e-3 }),
  parallelMemory({ id: 'eprom-27c256', aliases: ['27c256'], name: '27C256', kind: 'eprom', addressBits: 15, control: 'ce:i oe:i vpp:n', selected: plainSelect, accessTime: 150e-9, current: 20e-3 }),
  parallelMemory({ id: 'eprom-27c512', aliases: ['27c512'], name: '27C512', kind: 'eprom', addressBits: 16, control: 'ce:i oe=oe_vpp:i', selected: plainSelect, accessTime: 150e-9, current: 20e-3 }),
];
