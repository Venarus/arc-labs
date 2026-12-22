/**
 * Radyo, kart okuyucu, bellek kartı, ses ve sinyal üreteci modülleri: RFM95W (LoRa), 433 MHz verici ve
 * alıcı, RC522, microSD, MAX98357A, AD9833, seviye çeviriciler.
 *
 * Radyolar birbirini `Buses.air` kanalı üzerinden duyar; menzil ve parazit modellenmez.
 */

import { bytewise, frameTarget, serveSpi } from '../../digital/protocols/spi.ts';
import type { ComponentSimulationModel } from '../types.ts';
import { booleanParam, clamp, live, numberParam } from './helpers.ts';
import { chip, part } from './part.ts';

const TESTS = ['tests/models/wireless.test.ts'];

/* ------------------------------------------------------------------ */
/* LoRa (SX1276)                                                         */
/* ------------------------------------------------------------------ */

interface LoraPacket {
  frequency: number;
  spreading: number;
  bandwidth: number;
  sync: number;
  payload: number[];
}

const LORA_BANDWIDTH = [7.8e3, 10.4e3, 15.6e3, 20.8e3, 31.25e3, 41.7e3, 62.5e3, 125e3, 250e3, 500e3];

/** Yonga açılışındaki sıfırdan farklı yazmaçlar (SX1276 veri sayfası, LoRa sayfası). */
const LORA_DEFAULTS: Record<number, number> = {
  0x01: 0x09, 0x06: 0x6c, 0x07: 0x80, 0x08: 0x00, 0x09: 0x4f, 0x0b: 0x2b, 0x0c: 0x20, 0x0e: 0x80, 0x1d: 0x72, 0x1e: 0x70,
  0x1f: 0x64, 0x21: 0x08, 0x22: 0x01, 0x23: 0xff, 0x31: 0xc3, 0x33: 0x27, 0x37: 0x0a, 0x39: 0x12, 0x42: 0x12, 0x4d: 0x84,
};

const rfm95 = chip({
  id: 'rfm95w',
  aliases: ['lora-sx1276', 'sx1276', 'ra-02'],
  tr: 'LoRa radyo modülü (RFM95W / SX1276)',
  en: 'LoRa radio module (RFM95W / SX1276)',
  category: 'module',
  pins: 'gnd=n|g:g miso:z mosi:i sck:i nss=cs:i+ reset=rst:i+ dio5:o ant:a dio3:o dio4:o vcc=3_3v|3v3|vdd:p dio0:o dio1:o dio2:o',
  supply: [1.8, 3.3, 11e-3],
  params: [live(numberParam('linkRssi', 'dBm', 'Alınan sinyal gücü.', { default: -60, min: -140, max: 0 }))],
  limits: [
    'LoRa kipi modellenir (yazmaçlar, FIFO, havada kalma süresi, TxDone/RxDone/CadDone); FSK/OOK kipi yoktur.',
    'Aynı frekans, yayılma katsayısı, bant genişliği ve eşleme sözcüğündeki modüller her paketi alır; menzil ve çakışma hesaplanmaz.',
  ],
  check: 'SX1276 yazmaç haritası ve havada kalma süresi bağıntısı',
  tests: TESTS,
  program(io) {
    const registers = new Uint8Array(128);
    const fifo = new Uint8Array(256);
    const finish = io.timer();
    let address = -1;
    let sent = 0;
    let received = 0;
    const reg = (index: number): number => registers[index] as number;
    const mode = (): number => reg(1) & 7;
    const setMode = (value: number): void => {
      registers[1] = (reg(1) & 0xf8) | value;
    };
    const flag = (bits: number): void => {
      registers[0x12] = reg(0x12) | (bits & ~reg(0x11));
    };
    const frequency = (): number => (((reg(6) << 16) | (reg(7) << 8) | reg(8)) * 32e6) / 2 ** 19;
    const spreading = (): number => clamp(reg(0x1e) >> 4, 6, 12);
    const bandwidth = (): number => LORA_BANDWIDTH[Math.min(9, reg(0x1d) >> 4)] as number;
    const symbol = (): number => 2 ** spreading() / bandwidth();
    const airTime = (length: number): number => {
      const slow = (reg(0x26) & 8) !== 0 ? 1 : 0;
      const header = (reg(0x1d) & 1) !== 0 ? 1 : 0;
      const crc = (reg(0x1e) & 4) !== 0 ? 1 : 0;
      const bits = 8 * length - 4 * spreading() + 28 + 16 * crc - 20 * header;
      const symbols = 8 + Math.max(Math.ceil(bits / (4 * (spreading() - 2 * slow))) * (((reg(0x1d) >> 1) & 7) + 4), 0);
      return ((reg(0x20) << 8) + reg(0x21) + 4.25 + symbols) * symbol();
    };
    const packet = (): LoraPacket => ({
      frequency: frequency(),
      spreading: spreading(),
      bandwidth: bandwidth(),
      sync: reg(0x39),
      payload: Array.from({ length: reg(0x22) }, (_, index) => fifo[(reg(0x0e) + index) & 0xff] as number),
    });
    const enter = (): void => {
      finish.stop();
      if (mode() === 3) finish.start(airTime(reg(0x22)));
      else if (mode() === 7) finish.start(symbol() * 2);
      else if (mode() === 6) finish.start((((reg(0x1e) & 3) << 8) | reg(0x1f)) * symbol());
      if (mode() === 5 || mode() === 6) registers[0x10] = reg(0x0f);
    };
    io.buses.air.push({
      componentId: io.componentId,
      channel: 'lora',
      active: () => io.powered && (mode() === 5 || mode() === 6),
      receive(signal) {
        const message = signal as LoraPacket;
        const same =
          Math.abs(message.frequency - frequency()) < bandwidth() / 4 &&
          message.spreading === spreading() &&
          message.bandwidth === bandwidth() &&
          message.sync === reg(0x39);
        if (!same) return;
        const start = reg(0x0f);
        message.payload.forEach((byte, index) => {
          fifo[(start + index) & 0xff] = byte;
        });
        registers[0x10] = start;
        registers[0x13] = message.payload.length;
        const rssi = io.number('linkRssi');
        // LoRa kitaplıkları yüksek bantta −157, alçak bantta −164 dB kaydırma kullanır.
        registers[0x1a] = clamp(Math.round(rssi + (frequency() > 868e6 / 1.3 ? 157 : 164)), 0, 255);
        registers[0x19] = 40;
        received++;
        flag(0x50);
        if (mode() === 6) {
          setMode(1);
          finish.stop();
        }
        io.touch();
      },
    });
    const initialize = (): void => {
      registers.fill(0);
      for (const [index, value] of Object.entries(LORA_DEFAULTS)) registers[Number(index)] = value;
      finish.stop();
    };
    const write = (index: number, value: number): void => {
      if (index === 0) {
        fifo[reg(0x0d)] = value;
        registers[0x0d] = (reg(0x0d) + 1) & 0xff;
      } else if (index === 0x12) registers[0x12] = reg(0x12) & ~value;
      else if (index !== 0x42 && index !== 0x10 && index !== 0x13) {
        registers[index] = value;
        if (index === 1) enter();
      }
    };
    serveSpi(
      io,
      { sck: 'sck', mosi: 'mosi', miso: 'miso', cs: 'nss' },
      bytewise({
        select() {
          address = -1;
        },
        receive(byte) {
          if (address < 0) {
            address = byte;
            return;
          }
          const index = address & 0x7f;
          if (address >= 0x80) write(index, byte);
          else if (index === 0) registers[0x0d] = (reg(0x0d) + 1) & 0xff;
          // FIFO dışında adres her baytta ilerler.
          if (index !== 0) address = (address & 0x80) | ((index + 1) & 0x7f);
        },
        transmit() {
          if (address < 0 || address >= 0x80) return 0;
          return address === 0 ? (fifo[reg(0x0d)] as number) : reg(address);
        },
      }),
    );
    return {
      reset: initialize,
      step() {
        if (io.fell('reset')) initialize();
        if (finish.due()) {
          if (mode() === 3) {
            sent++;
            io.buses.broadcast('lora', io.componentId, packet(), io.timePs);
            flag(0x08);
          } else if (mode() === 7) flag(0x04);
          else flag(0x80);
          setMode(1);
        }
        const flags = reg(0x12);
        const mapping = reg(0x40);
        const source = [flags & 0x40, flags & 0x08, flags & 0x04, 0][mapping >> 6] as number;
        io.set('dio0', source !== 0);
        io.set('dio1', (flags & 0x80) !== 0);
        io.set('dio2', false);
        io.set('dio3', (flags & 0x04) !== 0);
        io.set('dio4', false);
        io.set('dio5', mode() > 0);
      },
      describe: () => ({ mode: ['sleep', 'standby', 'fstx', 'tx', 'fsrx', 'rx', 'rx-single', 'cad'][mode()] as string, frequency: frequency(), packetsSent: sent, packetsReceived: received }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* 433 MHz OOK                                                           */
/* ------------------------------------------------------------------ */

const fs1000a = chip({
  id: 'rf-transmitter-433',
  aliases: ['fs1000a'],
  tr: '433 MHz verici modülü (FS1000A)',
  en: '433 MHz transmitter module (FS1000A)',
  category: 'module',
  pins: 'data=dat|ata:i- vcc=vdd|p:p gnd=g|n:g ant:a?',
  supply: [3, 5, 10e-3],
  delay: 0,
  params: [],
  limits: ['Taşıyıcı dalga üretilmez: DATA ucu yüksekken verici açık sayılır. Aynı projedeki bütün 433 MHz alıcılar duyar.'],
  check: 'Verici ucundaki darbelerin alıcı çıkışında yinelenmesi',
  tests: TESTS,
  program(io) {
    let on = false;
    let pulses = 0;
    return {
      reset() {
        on = false;
      },
      step() {
        const level = io.high('data');
        if (level === on) return;
        on = level;
        if (on) pulses++;
        io.buses.broadcast('ook-433', io.componentId, on, io.timePs);
      },
      describe: () => ({ transmitting: on, pulses }),
    };
  },
});

const xyMk5v = chip({
  id: 'rf-receiver-433',
  aliases: ['xy-mk-5v'],
  tr: '433 MHz alıcı modülü (XY-MK-5V)',
  en: '433 MHz receiver module (XY-MK-5V)',
  category: 'module',
  pins: 'vcc=vdd|p:p data=dat|out:o gnd=g|n:g ant:a?',
  supply: [4.5, 5, 4e-3],
  delay: 20e-6,
  params: [],
  limits: ['Sinyal yokken gerçek alıcının çıkışındaki gürültü darbeleri üretilmez; çıkış alçak kalır.'],
  check: 'Verici ucundaki darbelerin alıcı çıkışında yinelenmesi',
  tests: TESTS,
  program(io) {
    const transmitters = new Set<string>();
    io.buses.air.push({
      componentId: io.componentId,
      channel: 'ook-433',
      active: () => io.powered,
      receive(signal, from) {
        if (signal === true) transmitters.add(from);
        else transmitters.delete(from);
        io.touch();
      },
    });
    return {
      reset: () => transmitters.clear(),
      step: () => io.set('data', transmitters.size > 0),
      describe: () => ({ receiving: transmitters.size > 0 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* RC522                                                                 */
/* ------------------------------------------------------------------ */

/** ISO/IEC 14443-A CRC'si. */
export function crcA(bytes: readonly number[]): [number, number] {
  let crc = 0x6363;
  for (const byte of bytes) {
    let value = (byte ^ crc) & 0xff;
    value = (value ^ (value << 4)) & 0xff;
    crc = ((crc >> 8) ^ (value << 8) ^ (value << 3) ^ (value >> 4)) & 0xffff;
  }
  return [crc & 0xff, crc >> 8];
}

const FACTORY_KEY = 0xff;

/** MIFARE Classic 1K kartı: 16 sektör, 64 blok. */
class MifareCard {
  readonly memory = new Uint8Array(1024);
  private state: 'idle' | 'ready' | 'active' | 'halted' = 'idle';
  private sector = -1;
  private writing = -1;
  readonly uid: number[];

  constructor(uid: number[]) {
    this.uid = uid;
    this.memory.set([...uid, uid.reduce((sum, byte) => sum ^ byte, 0), 0x08, 0x04, 0x00], 0);
    for (let sector = 0; sector < 16; sector++) {
      const trailer = sector * 64 + 48;
      this.memory.set([FACTORY_KEY, FACTORY_KEY, FACTORY_KEY, FACTORY_KEY, FACTORY_KEY, FACTORY_KEY, 0xff, 0x07, 0x80, 0x69], trailer);
      this.memory.fill(FACTORY_KEY, trailer + 10, trailer + 16);
    }
  }

  leave(): void {
    this.state = 'idle';
    this.sector = -1;
    this.writing = -1;
  }

  authenticate(command: number, block: number, key: readonly number[]): boolean {
    if (this.state !== 'active' || block > 63) return false;
    const trailer = (block >> 2) * 64 + 48;
    const offset = trailer + (command === 0x61 ? 10 : 0);
    const right = key.every((byte, index) => this.memory[offset + index] === byte);
    this.sector = right ? block >> 2 : -1;
    if (!right) this.state = 'idle';
    return right;
  }

  get authenticated(): boolean {
    return this.sector >= 0;
  }

  /** Karta giden çerçeve; yanıt baytları ve son bayttaki geçerli bit sayısı, yanıt yoksa null. */
  exchange(frame: readonly number[], lastBits: number): { bytes: number[]; bits: number } | null {
    const [first = 0, second = 0] = frame;
    if (frame.length === 1 && lastBits === 7) {
      if (first !== 0x52 && (first !== 0x26 || this.state === 'halted')) return null;
      this.state = 'ready';
      this.sector = -1;
      return { bytes: [0x04, 0x00], bits: 0 };
    }
    const check = this.uid.reduce((sum, byte) => sum ^ byte, 0);
    if (this.state === 'ready' && first === 0x93) {
      if (second === 0x20) return { bytes: [...this.uid, check], bits: 0 };
      if (second === 0x70 && this.uid.every((byte, index) => frame[2 + index] === byte)) {
        this.state = 'active';
        return { bytes: [0x08, ...crcA([0x08])], bits: 0 };
      }
      return null;
    }
    if (this.state !== 'active') return null;
    if (this.writing >= 0) {
      const block = this.writing;
      this.writing = -1;
      if (frame.length < 18) return { bytes: [0x04], bits: 4 };
      this.memory.set(frame.slice(0, 16), block * 16);
      return { bytes: [0x0a], bits: 4 };
    }
    if (first === 0x50) {
      this.state = 'halted';
      return null;
    }
    const allowed = second < 64 && second >> 2 === this.sector;
    if (first === 0x30) {
      if (!allowed) return { bytes: [0x04], bits: 4 };
      const data = [...this.memory.slice(second * 16, second * 16 + 16)];
      // A anahtarı hiçbir zaman okunmaz.
      if (second % 4 === 3) data.fill(0, 0, 6);
      return { bytes: [...data, ...crcA(data)], bits: 0 };
    }
    if (first === 0xa0) {
      if (!allowed || second === 0) return { bytes: [0x04], bits: 4 };
      this.writing = second;
      return { bytes: [0x0a], bits: 4 };
    }
    return null;
  }
}

const rc522 = chip({
  id: 'rc522',
  aliases: ['mfrc522', 'rfid-rc522'],
  tr: 'RFID kart okuyucu (RC522)',
  en: 'RFID card reader (RC522)',
  category: 'module',
  pins: 'nss=sda_ss|sda|ss|cs|nss_sda:i+ sck:i mosi:i miso:z irq:o gnd=g|n:g rst=reset|nrstpd:i+ vcc=3v3|3_3v|vdd:p',
  supply: [2.5, 3.3, 13e-3],
  params: [
    live(booleanParam('cardPresent', 'Kart okuyucunun üzerinde.', false)),
    live(numberParam('cardNumber', '', 'Kartın kimliği (UID, 32 bit sayı).', { default: 0xdeadbeef, min: 0, max: 0xffffffff })),
  ],
  limits: [
    'Kart, 4 bayt kimlikli bir MIFARE Classic 1K\'dır; anahtarları fabrika değeridir (FF FF FF FF FF FF) ve içeriği çalışma boyunca saklanır.',
    'Birden çok kart, kimlik çakışması ve 7 baytlık kimlikler modellenmez; SPI dışındaki arayüzler yoktur.',
  ],
  check: 'MFRC522 yazmaçları, ISO/IEC 14443-A seçim dizisi ve CRC_A',
  tests: TESTS,
  program(io) {
    const registers = new Uint8Array(64);
    const cards = new Map<number, MifareCard>();
    const finish = io.timer();
    let fifo: number[] = [];
    let address = -1;
    let reads = 0;
    let pending: (() => void) | null = null;
    const reg = (index: number): number => registers[index] as number;
    const card = (): MifareCard | null => {
      if (!io.flag('cardPresent')) return null;
      const number = Math.round(io.number('cardNumber')) >>> 0;
      const known = cards.get(number);
      if (known !== undefined) return known;
      const created = new MifareCard([number >>> 24, (number >>> 16) & 0xff, (number >>> 8) & 0xff, number & 0xff]);
      cards.set(number, created);
      return created;
    };
    const raise = (bits: number): void => {
      registers[0x04] = reg(0x04) | bits;
    };
    const initialize = (): void => {
      registers.fill(0);
      registers[0x01] = 0x20;
      registers[0x07] = 0x21;
      registers[0x0b] = 0x08;
      registers[0x11] = 0x3f;
      registers[0x14] = 0x80;
      registers[0x37] = 0x92;
      fifo = [];
      finish.stop();
      pending = null;
      for (const known of cards.values()) known.leave();
    };
    const transceive = (): void => {
      const frame = fifo;
      const lastBits = reg(0x0d) & 7;
      fifo = [];
      registers[0x06] = 0;
      const present = card();
      const answer = (reg(0x14) & 3) === 3 && present !== null ? present.exchange(frame, lastBits) : null;
      // 106 kbit/s: bayt başına yaklaşık 85 µs.
      const duration = (frame.length + (answer?.bytes.length ?? 0)) * 85e-6 + 90e-6;
      registers[0x0d] = reg(0x0d) & 0x7f;
      raise(0x40);
      if (answer === null) {
        // Zamanlayıcı yazmaçlarından bekleme süresi: (TPrescaler·2+1)·(TReload+1)/13,56 MHz.
        const prescale = ((reg(0x2a) & 0x0f) << 8) | reg(0x2b);
        const reload = (reg(0x2c) << 8) | reg(0x2d);
        const automatic = (reg(0x2a) & 0x80) !== 0;
        if (automatic) finish.start(Math.max(1e-4, ((prescale * 2 + 1) * (reload + 1)) / 13.56e6));
        pending = automatic ? () => raise(0x01) : null;
        return;
      }
      finish.start(duration);
      pending = () => {
        fifo = [...answer.bytes];
        registers[0x0c] = answer.bits;
        raise(0x20);
        reads++;
      };
    };
    const execute = (command: number): void => {
      registers[0x01] = (reg(0x01) & 0x30) | command;
      if (command === 0x0f) initialize();
      else if (command === 0x00) {
        finish.stop();
        pending = null;
      } else if (command === 0x03) {
        const [low, high] = crcA(fifo);
        fifo = [];
        registers[0x22] = low;
        registers[0x21] = high;
        registers[0x05] = reg(0x05) | 0x04;
      } else if (command === 0x0e) {
        const [kind = 0, block = 0] = fifo;
        const key = fifo.slice(2, 8);
        fifo = [];
        const accepted = card()?.authenticate(kind, block, key) ?? false;
        finish.start(accepted ? 1e-3 : 25e-3);
        pending = () => {
          if (accepted) {
            registers[0x08] = reg(0x08) | 0x08;
            registers[0x01] = reg(0x01) & 0xf0;
            raise(0x10);
          } else {
            registers[0x06] = 0x08;
            raise(0x01);
          }
        };
      }
    };
    const write = (index: number, value: number): void => {
      switch (index) {
        case 0x01:
          execute(value & 0x0f);
          break;
        case 0x04:
        case 0x05:
          registers[index] = (value & 0x80) !== 0 ? reg(index) | (value & 0x7f) : reg(index) & ~value;
          break;
        case 0x08:
          registers[index] = (reg(index) & ~0x08) | (value & reg(index) & 0x08) | (value & 0xc0);
          break;
        case 0x09:
          if (fifo.length < 64) fifo.push(value);
          break;
        case 0x0a:
          if ((value & 0x80) !== 0) fifo = [];
          break;
        case 0x0d:
          registers[index] = value;
          if ((value & 0x80) !== 0 && (reg(0x01) & 0x0f) === 0x0c) transceive();
          break;
        case 0x37:
          break;
        default:
          registers[index] = value;
      }
    };
    serveSpi(
      io,
      { sck: 'sck', mosi: 'mosi', miso: 'miso', cs: 'nss' },
      bytewise({
        select() {
          address = -1;
        },
        receive(byte) {
          if (address < 0) address = byte;
          else if (address >= 0x80) address = byte;
          else write((address >> 1) & 0x3f, byte);
        },
        transmit() {
          // Yazma işleminde yanıt yoktur; okumada her bayt yeni adresi de taşır.
          if (address < 0x80) return 0;
          const index = (address >> 1) & 0x3f;
          if (index === 0x09) return fifo.shift() ?? 0;
          if (index === 0x0a) return fifo.length;
          return reg(index);
        },
      }),
    );
    return {
      reset: initialize,
      step() {
        if (io.fell('rst')) initialize();
        if (finish.due()) {
          pending?.();
          pending = null;
        }
        if (!io.flag('cardPresent')) for (const known of cards.values()) known.leave();
        io.set('irq', (reg(0x04) & reg(0x02) & 0x7f) === 0);
      },
      describe: () => ({ cardPresent: io.flag('cardPresent'), reads, antenna: (reg(0x14) & 3) === 3 }),
      visual: () => ({ ledIntensity: 1 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* microSD                                                               */
/* ------------------------------------------------------------------ */

const BLOCK = 512;

const microSd = chip({
  id: 'microsd-module',
  aliases: ['sd-card-module'],
  tr: 'microSD kart modülü',
  en: 'microSD card module',
  category: 'module',
  pins: 'gnd=g|n:g vcc=vdd|p:p miso=do:z mosi=di:i+ sck=clk|sclk:i cs=ss|ncs:i+',
  supply: [3.2, 5, 1e-3],
  logic: { vil: 0.16, vih: 0.4, dropHigh: 1.7 },
  params: [numberParam('capacity', 'MB', 'Kart kapasitesi.', { default: 64, min: 8, max: 2048 })],
  limits: [
    'SPI blok düzeyi modellenir (CMD0, 8, 9, 10, 12, 13, 16, 17, 18, 24, 58, ACMD41); kart biçimlendirilmemiştir, dosya sistemi (SD.h) yoktur.',
    'Kart içeriği çalışma boyunca saklanır, sonraki çalışmada boş başlar.',
  ],
  check: 'SD Physical Layer Simplified Specification, SPI kipi komut ve yanıtları',
  tests: TESTS,
  program(io) {
    const blocks = new Map<number, Uint8Array>();
    let out: number[] = [];
    let command: number[] = [];
    let application = false;
    let ready = false;
    let initialized = 0;
    let writing = -1;
    let incoming: number[] | null = null;
    let streaming = -1;
    let reads = 0;
    let writes = 0;
    const size = (): number => Math.round(io.number('capacity')) * 2048;
    const read = (block: number): void => {
      reads++;
      out.push(0xff, 0xfe, ...(blocks.get(block) ?? new Uint8Array(BLOCK)), 0xff, 0xff);
    };
    const register = (bytes: number[]): number[] => [0xff, 0xfe, ...bytes, 0xff, 0xff];
    const run = (index: number, argument: number): void => {
      const status = ready ? 0 : 1;
      const block = argument;
      out = [0xff];
      const custom = application;
      application = false;
      if (custom && index === 41) {
        // Kart birkaç sorgudan sonra hazır olur.
        if (++initialized >= 3) ready = true;
        out.push(ready ? 0 : 1);
        return;
      }
      switch (index) {
        case 0: ready = false; initialized = 0; out.push(1); break;
        case 8: out.push(status, 0, 0, (argument >> 8) & 0x0f, argument & 0xff); break;
        case 55: application = true; out.push(status); break;
        case 58: out.push(status, ready ? 0xc0 : 0, 0xff, 0x80, 0); break;
        case 9: {
          const count = Math.floor(size() / 1024) - 1;
          out.push(status, ...register([0x40, 0x0e, 0, 0x32, 0x5b, 0x59, 0, (count >> 16) & 0x3f, (count >> 8) & 0xff, count & 0xff, 0x7f, 0x80, 0x0a, 0x40, 0, 1]));
          break;
        }
        case 10: out.push(status, ...register([3, 0x4e, 0x52, 0x53, 0x49, 0x4d, 0x53, 0x44, 0x10, 0, 0, 0, 1, 1, 0x91, 1])); break;
        case 12: streaming = -1; out.push(0xff, 0); break;
        case 13: out.push(status, 0); break;
        case 16: out.push(argument === BLOCK ? status : 0x40); break;
        case 17: case 18:
          if (!ready || block >= size()) { out.push(ready ? 0x40 : 1); break; }
          out.push(0);
          read(block);
          if (index === 18) streaming = block + 1;
          break;
        case 24:
          if (!ready || block >= size()) { out.push(ready ? 0x40 : 1); break; }
          out.push(0);
          writing = block;
          break;
        default: out.push(status | 4);
      }
    };
    serveSpi(
      io,
      { sck: 'sck', mosi: 'mosi', miso: 'miso', cs: 'cs' },
      bytewise({
        select() {
          command = [];
        },
        deselect() {
          out = [];
          incoming = null;
        },
        receive(byte) {
          if (incoming !== null) {
            incoming.push(byte);
            if (incoming.length < BLOCK + 2) return;
            blocks.set(writing, Uint8Array.from(incoming.slice(0, BLOCK)));
            writes++;
            incoming = null;
            writing = -1;
            // Veri kabul yanıtı ve kısa meşgul süresi.
            out = [0x05, 0, 0, 0];
            return;
          }
          if (writing >= 0 && out.length === 0 && byte === 0xfe) {
            incoming = [];
            return;
          }
          if (command.length === 0 && (byte & 0xc0) !== 0x40) return;
          command.push(byte);
          if (command.length < 6) return;
          const [first = 0, a = 0, b = 0, c = 0, d = 0] = command;
          command = [];
          run(first & 0x3f, ((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
        },
        transmit() {
          if (out.length === 0 && streaming >= 0) read(streaming++);
          return out.shift() ?? 0xff;
        },
      }),
    );
    return {
      reset() {
        out = [];
        command = [];
        application = false;
        ready = false;
        initialized = 0;
        writing = -1;
        incoming = null;
        streaming = -1;
      },
      describe: () => ({ ready, blockReads: reads, blockWrites: writes }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* MAX98357A                                                             */
/* ------------------------------------------------------------------ */

const max98357 = chip({
  id: 'max98357a',
  aliases: ['i2s-amplifier'],
  tr: 'I²S girişli D sınıfı yükselteç (MAX98357A)',
  en: 'I²S class-D amplifier (MAX98357A)',
  category: 'audio',
  pins: 'lrc=lrclk|ws:i bclk:i din:i gain=gain_slot:a? sd=sd_mode|nsd:a? gnd=g|n:g vin=vdd|vcc:p spkp=outp|out_p:a spkn=outn|out_n:a',
  supply: [2.5, 5, 2.4e-3],
  logic: { vil: 0.12, vih: 0.26 },
  params: [],
  limits: [
    'Anahtarlamalı çıkış yerine ortalama çıkış gerilimi üretilir; örnekleme hızında basamaklı dalga elde edilir.',
    'Sol sözcük (LRC alçak) çalınır; SD ucu 0,16 V altında kapatır, 0,77–1,4 V arasında sağ kanal, boştayken iki kanalın ortalaması seçilir.',
  ],
  check: 'Veri sayfasındaki kazanç tablosu (9 dB boşta, 12 dB GND, 6 dB VDD) ve I²S bit düzeni',
  tests: TESTS,
  program(io) {
    const positive = io.source('spkp', { resistance: 0.2 });
    const negative = io.source('spkn', { resistance: 0.2 });
    const gainPin = io.sense('gain');
    const modePin = io.sense('sd');
    let shift = 0;
    let bits = 0;
    let previous = false;
    let channels = [0, 0];
    let samples = 0;
    const gain = (): number => {
      const volts = gainPin();
      if (Number.isNaN(volts)) return 9;
      if (volts < 0.05 * io.supply()) return 12;
      if (volts > 0.95 * io.supply()) return 6;
      return volts < 0.5 * io.supply() ? 15 : 3;
    };
    const play = (): void => {
      const mode = modePin();
      const [left = 0, right = 0] = channels;
      const sample = Number.isNaN(mode) ? (left + right) / 2 : mode < 0.16 ? null : mode < 0.77 ? (left + right) / 2 : mode < 1.4 ? right : left;
      if (sample === null) {
        positive.set(null);
        negative.set(null);
        return;
      }
      // Tam ölçek sinüs: 2,1 dBV + kazanç (etkin değer).
      const peak = Math.SQRT2 * 10 ** ((2.1 + gain()) / 20);
      const output = clamp(sample * peak, -io.supply(), io.supply()) / 2;
      positive.set(io.supply() / 2 + output);
      negative.set(io.supply() / 2 - output);
    };
    return {
      reset() {
        shift = 0;
        bits = 0;
        channels = [0, 0];
        play();
      },
      step() {
        if (!io.rose('bclk')) return;
        const word = io.high('lrc');
        if (word !== previous) {
          // I²S: sözcük, LRC değişiminden bir saat sonra başlar; en anlamlı 32 bit alınır.
          const value = bits === 0 ? 0 : (shift | 0) / 2 ** 31;
          channels[previous ? 1 : 0] = value;
          previous = word;
          samples++;
          shift = 0;
          bits = -1;
          play();
        }
        if (bits >= 0 && bits < 32 && io.high('din')) shift |= 1 << (31 - bits);
        bits++;
      },
      describe: () => ({ samples, gainDb: gain() }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* AD9833                                                                */
/* ------------------------------------------------------------------ */

interface Dds {
  wave: 'sine' | 'triangle' | 'square' | 'off';
  frequency: number;
  /** `since` anındaki faz (çevrim). */
  phase: number;
  since: number;
}

const DDS_PEAK_TO_PEAK = 0.6;
const DDS_LOW = 0.038;

const ad9833 = chip<Dds>({
  id: 'ad9833',
  aliases: ['ad9833-module'],
  tr: 'Programlanabilir sinyal üreteci (AD9833)',
  en: 'Programmable waveform generator (AD9833)',
  category: 'module',
  pins: 'vcc=vdd:p dgnd=gnd:g sdata=dat|data:i sclk=clk:i fsync=fnc|cs:i+ agnd:a out=vout:a',
  supply: [2.3, 5, 4.5e-3],
  params: [numberParam('clockFrequency', 'Hz', 'Kart üzerindeki saat (MCLK).', { default: 25e6, min: 1e3, max: 50e6 })],
  limits: [
    'Çıkış ideal bir sinüs, üçgen ya da kare dalgadır; 10 bit DAC basamakları ve saat sızıntısı modellenmez.',
    'Sinüs ve üçgen 38 mV – 638 mV arasındadır (200 Ω çıkış direnci), kare dalga beslemeye kadar çıkar.',
  ],
  check: '\\( f = M\\,f_{MCLK}/2^{28} \\) ve veri sayfasındaki çıkış düzeyleri',
  tests: TESTS,
  build(p) {
    const dds: Dds = { wave: 'off', frequency: 0, phase: 0, since: 0 };
    p.r('ground', 'agnd', 'dgnd', 0.05);
    p.f('dac', 'ad9833-dac', ['vcc', 'dgnd', 'out'], (...pins) => {
      const [vcc, gnd, out] = pins as [number, number, number];
      const cycle = (time: number): number => {
        const turns = dds.phase + (time - dds.since) * dds.frequency;
        return turns - Math.floor(turns);
      };
      return {
        currents(f) {
          const at = cycle(f.time);
          let volts = 0;
          if (dds.wave === 'sine') volts = DDS_LOW + (DDS_PEAK_TO_PEAK * (1 + Math.sin(2 * Math.PI * at))) / 2;
          else if (dds.wave === 'triangle') volts = DDS_LOW + DDS_PEAK_TO_PEAK * (at < 0.5 ? 2 * at : 2 - 2 * at);
          else if (dds.wave === 'square') volts = at < 0.5 ? 0 : f.v(vcc, gnd);
          f.source(out, gnd, volts, 200);
        },
        maxTimeStep: () => (dds.wave === 'off' || dds.frequency <= 0 ? Number.POSITIVE_INFINITY : 1 / dds.frequency / 32),
        nextBreakpoint(time) {
          if (dds.wave !== 'square' && dds.wave !== 'triangle') return Number.POSITIVE_INFINITY;
          if (dds.frequency <= 0) return Number.POSITIVE_INFINITY;
          const half = 0.5 / dds.frequency;
          const at = cycle(time);
          const left = (at < 0.5 ? 0.5 - at : 1 - at) / dds.frequency;
          return time + (left > half * 1e-6 ? left : left + half);
        },
      };
    });
    return dds;
  },
  program(io, dds) {
    let control = 0;
    const words = [0, 0];
    const phases = [0, 0];
    const apply = (): void => {
      const now = io.now;
      const turns = dds.phase + (now - dds.since) * dds.frequency;
      const reset = (control & 0x100) !== 0;
      const selected = (control & 0x800) !== 0 ? 1 : 0;
      dds.phase = reset ? (phases[(control & 0x400) !== 0 ? 1 : 0] as number) / 4096 : turns - Math.floor(turns);
      dds.since = now;
      dds.frequency = reset ? 0 : ((words[selected] as number) * io.number('clockFrequency')) / 2 ** 28;
      if ((control & 0x20) !== 0) {
        dds.wave = 'square';
        // DIV2 = 0 ise çıkış frekansı yarıya iner.
        if ((control & 0x08) === 0) dds.frequency /= 2;
      } else dds.wave = (control & 0x02) !== 0 ? 'triangle' : 'sine';
      if ((control & 0x40) !== 0 && dds.wave !== 'square') dds.wave = 'off';
    };
    serveSpi(
      io,
      { sck: 'sclk', mosi: 'sdata', cs: 'fsync', sampleOnFall: true },
      frameTarget((value, bits) => {
        // FSYNC alçakken birden çok 16 bitlik sözcük gönderilebilir.
        for (let left = Math.min(bits, 32) - 16; left >= 0; left -= 16) {
          const word = Math.floor(value / 2 ** left) & 0xffff;
          const kind = word >> 14;
          if (kind === 0) control = word;
          else if (kind === 3) phases[(word >> 13) & 1] = word & 0xfff;
          else {
            const index = kind === 2 ? 1 : 0;
            const low = (control & 0x2000) !== 0 ? !halves[index] : (control & 0x1000) === 0;
            const data = word & 0x3fff;
            const old = words[index] as number;
            words[index] = low ? (old & ~0x3fff) | data : (old & 0x3fff) | (data * 16384);
            if ((control & 0x2000) !== 0) halves[index] = !halves[index];
          }
        }
        apply();
      }),
    );
    const halves = [false, false];
    return {
      reset() {
        control = 0x100;
        words.fill(0);
        phases.fill(0);
        halves.fill(false);
        apply();
      },
      describe: () => ({ waveform: dds.wave, frequency: dds.frequency }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Seviye çeviriciler                                                    */
/* ------------------------------------------------------------------ */

const levelConverter = part({
  id: 'logic-level-converter',
  aliases: ['bss138-level-shifter'],
  tr: 'Çift yönlü seviye çevirici (4 kanal, BSS138)',
  en: 'Bidirectional logic level converter (4 channels, BSS138)',
  category: 'module',
  pins: 'lv1..4:a? lv:a gnd=g:g hv1..4:a? hv:a',
  params: [numberParam('pullUp', 'Ω', 'Her iki taraftaki çekme dirençleri.', { default: 10e3, min: 100 })],
  limits: ['LV gerilimi HV\'den yüksek olamaz. Kenar hızını hattın sığası ve 10 kΩ çekme direnci belirler; yaklaşık 400 kHz üstünde bozulur.'],
  check: 'İki yönde 3,3 V ↔ 5 V çevirme ve I²C aktarımı',
  tests: TESTS,
  build(p) {
    const ohms = p.num('pullUp');
    for (const channel of [1, 2, 3, 4]) {
      const [low, high] = [`lv${channel}`, `hv${channel}`];
      if (!p.connected(low) && !p.connected(high)) continue;
      p.r(`pull-low${channel}`, low, 'lv', ohms);
      p.r(`pull-high${channel}`, high, 'hv', ohms);
      p.nmos(`pass${channel}`, high, 'lv', low, { vto: 1.3, kp: 0.2, rd: 1, cgs: 25e-12, cgd: 6e-12, cds: 10e-12 });
      p.join(low, high);
    }
  },
});

/** TXS010x: geçiş transistörlü, dahili çekme dirençli çevirici. */
function txs(id: string, channels: number, tr: string, pins: string, aliases: string[]): ComponentSimulationModel {
  return part({
    id,
    aliases,
    tr: `Çift yönlü seviye çevirici (${tr})`,
    en: `Bidirectional level translator (${tr})`,
    category: 'digital-ic',
    pins,
    params: [
      numberParam('pullUp', 'Ω', 'Dahili çekme dirençleri.', { default: 10e3, min: 100 }),
      numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: 1.2, min: 0 }),
      numberParam('nominalSupply', 'V', 'Anma besleme gerilimi.', { default: 5, min: 0, exclusiveMin: true }),
      numberParam('supplyCurrent', 'A', 'VCCB besleme akımı.', { default: 2e-6, min: 0 }),
    ],
    limits: [
      'VCCA, VCCB\'den yüksek olamaz. Kenar hızlandırıcı (one-shot) devreleri modellenmez; yükselen kenarı 10 kΩ çekme direnci ve hat sığası belirler.',
      'OE alçakken geçiş transistörleri ve çekme dirençleri kapanır.',
    ],
    check: 'İki yönde çevirme ve OE ile ayırma',
    tests: TESTS,
    build(p) {
      p.quiescent('vccb', 'gnd', p.num('nominalSupply'), p.num('supplyCurrent'));
      const enabled = { on: false };
      p.f('enable', 'translator-enable', ['oe', 'vcca', 'gnd', '#gate', '#pulla', '#pullb', 'vccb'], (...pins) => {
        const [oe, vcca, gnd, gate, pullA, pullB, vccb] = pins as [number, number, number, number, number, number, number];
        return {
          currents(f) {
            const supply = f.v(vcca, gnd);
            // Düzgün geçiş: OE eşiği 0,65·VCCA dolayındadır.
            const level = supply < p.num('minSupply') ? 0 : clamp((f.v(oe, gnd) / Math.max(supply, 0.1) - 0.45) / 0.2, 0, 1);
            enabled.on = level > 0.5;
            f.resistor(oe, gnd, 1e6);
            f.source(gate, gnd, level * (supply + 0.5), 1e3);
            f.switch(pullA, vcca, level, 1);
            f.switch(pullB, vccb, level, 1);
          },
          state: () => ({ enabled: enabled.on }),
        };
      });
      for (let channel = 1; channel <= channels; channel++) {
        const [a, b] = [`a${channel}`, `b${channel}`];
        if (!p.connected(a) && !p.connected(b)) continue;
        p.r(`pull-a${channel}`, a, '#pulla', p.num('pullUp'));
        p.r(`pull-b${channel}`, b, '#pullb', p.num('pullUp'));
        p.nmos(`pass${channel}`, b, '#gate', a, { vto: 0.7, kp: 0.5, rd: 2, cgs: 5e-12, cgd: 5e-12, noBody: true });
        p.join(a, b);
      }
    },
  });
}

const TXS_PINS = 'vcca=va:p a1..8:a? oe:a gnd:g vccb=vb:a b1..8:a?';

export const WIRELESS_MODELS: ComponentSimulationModel[] = [
  rfm95,
  fs1000a,
  xyMk5v,
  rc522,
  microSd,
  max98357,
  ad9833,
  levelConverter,
  txs('txs0108e', 8, 'TXS0108E', TXS_PINS, ['txs0108']),
];
