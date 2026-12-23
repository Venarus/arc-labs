/**
 * İşlemci veri yolu çevre birimleri: 82C55A (üç 8 bitlik kapı, kip 0–2) ve 82C54 (üç 16 bitlik sayıcı, kip 0–5).
 *
 * Veri yolu gerçek CS / RD / WR çevrimleriyle çalışır: veri, yazma darbesinin sonunda alınır; okuma sürerken
 * veri bacaklarını entegre sürer.
 */

import type { ComponentSimulationModel } from '../types.ts';
import type { ChipIo } from '../../digital/chipDevice.ts';
import { chip, TTL_INPUTS } from './part.ts';

const TESTS = ['tests/models/peripherals.test.ts'];

const names = (prefix: string): string[] => Array.from({ length: 8 }, (_unused, bit) => `${prefix}${bit}`);
const DATA = names('d');

/** CS ile seçilen okuma ve yazma çevrimleri. */
interface BusTarget {
  /** Yazma darbesi başladı (düşen kenar) ve bitti (veri alındı). */
  writeStarted?(address: number): void;
  write(address: number, data: number): void;
  /** Okuma başladı ve bitti. */
  readStarted?(address: number): void;
  read(address: number): number;
  readDone?(address: number): void;
}

function serveBus(io: ChipIo, target: BusTarget): { reset(): void; step(): void } {
  let writing = false;
  let reading = false;
  let address = 0;
  let data = 0;
  return {
    reset() {
      writing = false;
      reading = false;
    },
    step() {
      const selected = io.low('cs');
      const write = selected && io.low('wr');
      const read = selected && io.low('rd') && !write;
      // Adres ve veri, darbe sürerken son görülen değerleriyle alınır: darbeyle aynı anda değişmeleri bozmaz.
      if (write) {
        address = Math.max(0, io.num(['a0', 'a1']));
        data = Math.max(0, io.num(DATA));
        if (!writing) target.writeStarted?.(address);
      } else if (writing) target.write(address, data);
      writing = write;
      if (read) {
        const wanted = Math.max(0, io.num(['a0', 'a1']));
        if (!reading) {
          address = wanted;
          target.readStarted?.(address);
        }
        io.setNum(DATA, target.read(address));
      } else {
        if (reading) target.readDone?.(address);
        io.release(DATA);
      }
      reading = read;
    },
  };
}

/* ------------------------------------------------------------------ */
/* 82C55A                                                                */
/* ------------------------------------------------------------------ */

const PORTS = [names('pa'), names('pb'), names('pc')] as const;
const HEX = (value: number): string => value.toString(16).toUpperCase().padStart(2, '0');

const ppi = chip({
  id: '82c55a',
  aliases: ['8255', '8255a', '82c55', 'i8255'],
  tr: 'Programlanabilir çevre birimi arayüzü (82C55A)',
  en: 'Programmable peripheral interface (82C55A)',
  category: 'logic',
  pins:
    'pa0..7:b+ pb0..7:b+ pc0..7:b+ d0..7:b rd=nrd:i wr=nwr:i cs=ncs:i a0:i a1:i reset:i gnd=vss:g vcc=vdd:p',
  supply: [4.5, 5, 1e-3],
  logic: { ...TTL_INPUTS, pull: 200e3 },
  delay: 100e-9,
  limits: [
    'Kapı bacaklarındaki tutma (bus-hold) devresi zayıf bir çekme direnci olarak modellenir.',
    'Zamanlama tek bir yayılma gecikmesiyle verilir; kurulum ve tutma süreleri denetlenmez.',
  ],
  check: 'Intel 82C55A: kontrol sözcüğü, kip 0/1/2, bit kur/sıfırla, OBF/ACK/STB/IBF/INTR el sıkışması, durum okuma',
  tests: TESTS,
  program(io) {
    let control = 0x9b;
    let latch = [0, 0, 0];
    /** Kip 1 ve 2'de STB ile alınan giriş verisi (A, B). */
    let taken = [0, 0];
    let inputFull = [false, false];
    let outputEmpty = [true, true];
    let inputRequest = [false, false];
    let outputRequest = [true, true];
    /** Kesme izinleri, bit kur/sıfırla komutunun hedeflediği PC bitiyle. */
    let enabled: Record<number, boolean> = {};

    const modeA = (): number => Math.min(2, (control >> 5) & 3);
    const modeB = (): number => (control >> 2) & 1;
    const inputA = (): boolean => (control & 0x10) !== 0;
    const inputB = (): boolean => (control & 0x02) !== 0;

    const configure = (word: number): void => {
      control = word;
      latch = [0, 0, 0];
      inputFull = [false, false];
      outputEmpty = [true, true];
      inputRequest = [false, false];
      outputRequest = [true, true];
      enabled = {};
    };

    /** PC bitinin el sıkışmadaki görevi; yoksa undefined (serbest bacak). */
    const role = (bit: number): { out?: boolean; status: boolean } | undefined => {
      const receives = modeA() === 2 || (modeA() === 1 && inputA());
      const sends = modeA() === 2 || (modeA() === 1 && !inputA());
      if (bit === 3 && modeA() > 0) return interrupt(0, receives, sends);
      if (receives && bit === 5) return line(inputFull[0] as boolean);
      if (receives && bit === 4) return { status: enabled[4] === true };
      if (sends && bit === 7) return line(outputEmpty[0] as boolean);
      if (sends && bit === 6) return { status: enabled[6] === true };
      if (modeB() === 1) {
        if (bit === 0) return interrupt(1, inputB(), !inputB());
        if (bit === 1) return line((inputB() ? inputFull[1] : outputEmpty[1]) as boolean);
        if (bit === 2) return { status: enabled[2] === true };
      }
      return undefined;
    };
    const line = (level: boolean): { out: boolean; status: boolean } => ({ out: level, status: level });
    const interrupt = (group: 0 | 1, receives: boolean, sends: boolean): { out: boolean; status: boolean } => {
      const allowIn = group === 0 ? enabled[4] === true : enabled[2] === true;
      const allowOut = group === 0 ? enabled[6] === true : enabled[2] === true;
      return line((receives && allowIn && (inputRequest[group] as boolean)) || (sends && allowOut && (outputRequest[group] as boolean)));
    };

    const isInputC = (bit: number): boolean => (control & (bit >= 4 ? 0x08 : 0x01)) !== 0;
    const pins = (port: 0 | 1): number => Math.max(0, io.num(PORTS[port]));

    const readPort = (port: number): number => {
      if (port === 0) return modeA() === 2 || (modeA() === 1 && inputA()) ? (taken[0] as number) : inputA() ? pins(0) : (latch[0] as number);
      if (port === 1) return modeB() === 1 && inputB() ? (taken[1] as number) : inputB() ? pins(1) : (latch[1] as number);
      if (port === 3) return control;
      let value = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        const duty = role(bit);
        const level = duty ? duty.status : isInputC(bit) ? io.high(`pc${bit}`) : (((latch[2] as number) >> bit) & 1) === 1;
        if (level) value |= 1 << bit;
      }
      return value;
    };

    const bus = serveBus(io, {
      writeStarted(address) {
        // Yazma darbesinin düşen kenarı, o kapının çıkış kesmesini siler.
        if (address < 2) outputRequest[address] = false;
      },
      write(address, data) {
        if (address === 3) {
          if ((data & 0x80) !== 0) configure(data);
          else {
            const bit = (data >> 1) & 7;
            const on = (data & 1) === 1;
            if (role(bit)?.out === undefined && role(bit) !== undefined) enabled[bit] = on;
            else latch[2] = on ? (latch[2] as number) | (1 << bit) : (latch[2] as number) & ~(1 << bit);
          }
          return;
        }
        latch[address] = data;
        if (address < 2) outputEmpty[address] = false;
      },
      readStarted(address) {
        if (address < 2) inputRequest[address] = false;
      },
      read: readPort,
      readDone(address) {
        if (address < 2) inputFull[address] = false;
      },
    });

    /** Bir kapının el sıkışma girişleri: STB veriyi alır, ACK çıkışın okunduğunu bildirir. */
    const handshake = (group: 0 | 1, strobe: string | null, acknowledge: string | null): void => {
      if (strobe !== null) {
        if (io.low(strobe)) {
          taken[group] = pins(group);
          inputFull[group] = true;
        } else if (io.rose(strobe) && inputFull[group]) inputRequest[group] = true;
      }
      if (acknowledge !== null) {
        if (io.low(acknowledge)) outputEmpty[group] = true;
        else if (io.rose(acknowledge) && outputEmpty[group]) outputRequest[group] = true;
      }
      // Kullanılmayan yön hazır durumda bekler.
      if (acknowledge === null) {
        outputEmpty[group] = true;
        outputRequest[group] = true;
      }
    };

    const drive = (port: 0 | 1, on: boolean): void => {
      if (on) io.setNum(PORTS[port], latch[port] as number);
      else io.release(PORTS[port]);
    };

    return {
      reset() {
        configure(0x9b);
        bus.reset();
      },
      step() {
        if (io.high('reset')) configure(0x9b);
        bus.step();
        const a = modeA();
        handshake(0, a === 2 || (a === 1 && inputA()) ? 'pc4' : null, a === 2 || (a === 1 && !inputA()) ? 'pc6' : null);
        handshake(1, modeB() === 1 && inputB() ? 'pc2' : null, modeB() === 1 && !inputB() ? 'pc2' : null);
        drive(0, a === 2 ? io.low('pc6') : !inputA());
        drive(1, !inputB());
        for (let bit = 0; bit < 8; bit += 1) {
          const duty = role(bit);
          const pin = `pc${bit}`;
          if (duty ? duty.out === undefined : isInputC(bit)) io.release([pin]);
          else io.set(pin, duty ? duty.out === true : (((latch[2] as number) >> bit) & 1) === 1);
        }
      },
      describe: () => ({
        control: HEX(control),
        modeA: modeA(),
        modeB: modeB(),
        portA: HEX(readPort(0)),
        portB: HEX(readPort(1)),
        portC: HEX(readPort(2)),
      }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* 82C54                                                                 */
/* ------------------------------------------------------------------ */

/** 82C54'ün bir sayıcısı. Sayılar düz tamsayı tutulur; BCD yalnızca yazarken ve okurken çevrilir. */
class Counter {
  mode = 0;
  bcd = false;
  /** 1 düşük bayt, 2 yüksek bayt, 3 önce düşük sonra yüksek. */
  access = 3;
  out = false;
  value = 0;
  private written = 0;
  private secondWrite = false;
  private secondRead = false;
  private missing = true;
  private hasCount = false;
  private loaded = false;
  private pending = false;
  private halted = false;
  private strobe = false;
  private gate = false;
  private edge = false;
  private trigger = false;
  private latched: number | null = null;
  private status: number | null = null;

  private get size(): number {
    return this.bcd ? 10000 : 65536;
  }

  private raw(value: number): number {
    return this.bcd ? Number.parseInt(String(value).padStart(4, '0'), 16) : value;
  }

  /** Yazılan başlangıç değeri; BCD'de hanelerden tamsayıya. */
  private get initial(): number {
    if (!this.bcd) return this.written;
    return [12, 8, 4, 0].reduce((sum, shift) => sum * 10 + Math.min(9, (this.written >> shift) & 15), 0);
  }

  program(word: number): void {
    this.access = (word >> 4) & 3;
    const mode = (word >> 1) & 7;
    this.mode = mode > 5 ? mode - 4 : mode;
    this.bcd = (word & 1) === 1;
    this.out = this.mode !== 0;
    this.secondWrite = false;
    this.secondRead = false;
    this.missing = true;
    this.hasCount = false;
    this.loaded = false;
    this.pending = false;
    this.halted = false;
    this.strobe = false;
    this.trigger = false;
    this.edge = false;
    this.latched = null;
    this.status = null;
  }

  latchCount(): void {
    this.latched ??= this.raw(this.value);
  }

  latchStatus(): void {
    const word = (this.access << 4) | (this.mode << 1) | (this.bcd ? 1 : 0);
    this.status ??= (this.out ? 0x80 : 0) | (this.missing ? 0x40 : 0) | word;
  }

  write(data: number): void {
    if (this.mode === 0) this.out = false;
    if (this.access === 3) {
      if (!this.secondWrite) {
        this.written = (this.written & 0xff00) | data;
        this.secondWrite = true;
        if (this.mode === 0) this.halted = true;
        return;
      }
      this.written = (this.written & 0xff) | (data << 8);
      this.secondWrite = false;
    } else this.written = this.access === 1 ? data : data << 8;
    this.halted = false;
    this.missing = true;
    const first = !this.hasCount;
    this.hasCount = true;
    // Kip 0 ve 4 her yeni sayıyı, 2 ve 3 yalnızca ilkini hemen yükler; 1 ve 5 tetik bekler.
    if (this.mode === 0 || this.mode === 4 || ((this.mode === 2 || this.mode === 3) && first)) this.pending = true;
  }

  read(): number {
    if (this.status !== null) return this.status;
    const count = this.latched ?? this.raw(this.value);
    const high = this.access === 2 || (this.access === 3 && this.secondRead);
    return high ? count >> 8 : count & 0xff;
  }

  readDone(): void {
    if (this.status !== null) {
      this.status = null;
      return;
    }
    if (this.access === 3) {
      this.secondRead = !this.secondRead;
      if (this.secondRead) return;
    }
    this.latched = null;
  }

  setGate(level: boolean, rose: boolean): void {
    if (rose) this.edge = true;
    if (!level && (this.mode === 2 || this.mode === 3) && this.gateLevel) this.out = true;
    this.gateLevel = level;
  }
  private gateLevel = false;

  /** GATE, saatin yükselen kenarında örneklenir. */
  clockRose(): void {
    this.gate = this.gateLevel;
    if (this.edge) this.trigger = true;
    this.edge = false;
  }

  private load(): void {
    this.value = this.mode === 3 ? this.initial - (this.initial % 2) : this.initial;
    this.loaded = true;
    this.pending = false;
    this.missing = false;
  }

  private decrement(step = 1): void {
    this.value = (this.value - step + this.size) % this.size;
  }

  /** Yeni sayı ve azaltma, saatin düşen kenarında olur. */
  clockFell(): void {
    const triggered = this.trigger;
    this.trigger = false;
    switch (this.mode) {
      case 0:
        if (this.pending) this.load();
        else if (this.gate && this.loaded && !this.halted) {
          this.decrement();
          if (this.value === 0) this.out = true;
        }
        break;
      case 1:
        if (triggered && this.hasCount) {
          this.load();
          this.out = false;
        } else if (this.loaded) {
          this.decrement();
          if (this.value === 0) this.out = true;
        }
        break;
      case 2:
        if (this.pending || (triggered && this.hasCount)) {
          this.load();
          this.out = true;
        } else if (this.gate && this.loaded) {
          if (this.value === 1) {
            this.load();
            this.out = true;
          } else {
            this.decrement();
            this.out = this.value !== 1;
          }
        }
        break;
      case 3:
        if (this.pending || (triggered && this.hasCount)) {
          this.load();
          this.out = true;
        } else if (this.gate && this.loaded) {
          // Tek sayılarda yüksek bölüm bir saat daha uzundur.
          const last = this.initial % 2 === 1 && this.out ? 0 : 2;
          if (this.value === last) {
            this.out = !this.out;
            this.load();
          } else this.decrement(2);
        }
        break;
      default: {
        this.out = true;
        const starts = this.mode === 4 ? this.pending : triggered && this.hasCount;
        if (starts) {
          this.load();
          this.strobe = true;
        } else if (this.loaded && (this.mode === 5 || this.gate)) {
          this.decrement();
          if (this.value === 0 && this.strobe) {
            this.out = false;
            this.strobe = false;
          }
        }
      }
    }
  }
}

const pit = chip({
  id: '82c54',
  aliases: ['8254', '8253', 'i8254'],
  tr: 'Programlanabilir sayıcı / zamanlayıcı (82C54)',
  en: 'Programmable interval timer (82C54)',
  category: 'logic',
  pins:
    'd7:b d6:b d5:b d4:b d3:b d2:b d1:b d0:b clk0:i out0:o gate0:i gnd=vss:g out1:o gate1:i clk1:i gate2:i out2:o clk2:i a0:i a1:i cs=ncs:i rd=nrd:i wr=nwr:i vcc=vdd:p',
  supply: [4.5, 5, 10e-3],
  logic: TTL_INPUTS,
  delay: 100e-9,
  limits: [
    'Zamanlama tek bir yayılma gecikmesiyle verilir; kurulum ve tutma süreleri denetlenmez.',
    'Her saat kenarı çözülür: MHz mertebesindeki saatlerle uzun süreler yavaş ilerler.',
  ],
  check: 'Intel 82C54: kip 0–5 dalga biçimleri (N, N+1 saat), tek sayılarda kip 3 bakışımsızlığı, BCD, sayıcı kilitleme ve geri okuma',
  tests: TESTS,
  program(io) {
    const counters = [new Counter(), new Counter(), new Counter()] as const;
    const bus = serveBus(io, {
      write(address, data) {
        if (address < 3) {
          counters[address as 0 | 1 | 2].write(data);
          return;
        }
        const select = data >> 6;
        if (select === 3) {
          counters.forEach((counter, index) => {
            if ((data & (2 << index)) === 0) return;
            if ((data & 0x20) === 0) counter.latchCount();
            if ((data & 0x10) === 0) counter.latchStatus();
          });
        } else if ((data & 0x30) === 0) counters[select as 0 | 1 | 2].latchCount();
        else counters[select as 0 | 1 | 2].program(data & 0x3f);
      },
      read: (address) => (address < 3 ? counters[address as 0 | 1 | 2].read() : 0xff),
      readDone(address) {
        if (address < 3) counters[address as 0 | 1 | 2].readDone();
      },
    });
    return {
      reset() {
        for (const counter of counters) counter.program(0x30);
        bus.reset();
      },
      step() {
        counters.forEach((counter, index) => {
          counter.setGate(io.high(`gate${index}`), io.rose(`gate${index}`));
          if (io.rose(`clk${index}`)) counter.clockRose();
          else if (io.fell(`clk${index}`)) counter.clockFell();
        });
        bus.step();
        counters.forEach((counter, index) => io.set(`out${index}`, counter.out));
      },
      describe: () =>
        Object.fromEntries(
          counters.flatMap((counter, index) => [
            [`mode${index}`, counter.mode],
            [`count${index}`, counter.value],
          ]),
        ),
    };
  },
});

export const PERIPHERAL_MODELS: ComponentSimulationModel[] = [ppi, pit];
