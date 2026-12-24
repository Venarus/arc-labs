/**
 * I²C ve SPI denetleyicileri: programın istediği aktarımı hattaki yongalarla gerçekleştirir.
 *
 * Aktarımın bitleri, süresi ve onayları gerçektir; karşıdaki yonga `Buses` dizinine kayıtlıysa baytlar
 * doğrudan verilir ve dalga biçimi yalnızca gerektiğinde çizilir (bkz. digital/buses.ts).
 */

import { LOGIC_HIGH, LOGIC_LOW } from '../shared/constants.ts';
import type { I2cEndpoint } from '../digital/buses.ts';
import { drawI2c, drawSpi } from '../digital/waveforms.ts';
import type { I2cFrame } from '../digital/waveforms.ts';
import type { BoardPin, SketchBoard } from './board.ts';
import { co, Pending, SketchFault } from './runtime.ts';
import type { Wait } from './runtime.ts';

const INPUT = 0;
const OUTPUT = 1;
const INPUT_PULLUP = 2;

/** endTransmission() sonuçları. */
const OK = 0;
const TOO_LONG = 1;
const NO_ADDRESS = 2;
const NO_DATA = 3;
const STUCK = 4;

interface Slave {
  address: number;
  onReceive: number;
  onRequest: number;
  /** Ana birimden gelen, okunmamış baytlar. */
  received: string;
  incoming: string;
  /** İstek işlevinin hazırladığı yanıt. */
  reply: string;
  replyAt: number;
}

export class WireBus {
  private readonly board: SketchBoard;
  private readonly home: readonly [number, number];
  private sda: BoardPin | null = null;
  private scl: BoardPin | null = null;
  private started = false;
  private bitPs = 10_000_000;
  /** Son aktarımın yapıldığı devre anı: aynı anda iki aktarım birbirini örtmesin. */
  private lastAt = -1;
  /** Çizilen son aktarım bitiş koşulu olmadan sona erdi: saati bu kart düşük tutar, sıradaki aktarım da çizilmelidir. */
  private held = false;
  private slave: Slave | null = null;
  private registered = false;

  constructor(board: SketchBoard, sda: number, scl: number) {
    this.board = board;
    this.home = [sda, scl];
    this.setPins(sda, scl);
  }

  setPins(sda: number, scl: number): number {
    if (sda >= 0) this.sda = this.board.optionalPin(sda);
    if (scl >= 0) this.scl = this.board.optionalPin(scl);
    return 0;
  }

  reset(): void {
    this.setPins(...(this.home as [number, number]));
    this.started = false;
    this.bitPs = 10_000_000;
    this.lastAt = -1;
    this.held = false;
    this.slave = null;
  }

  begin(sda = -1, scl = -1): unknown {
    this.setPins(sda, scl);
    const { sda: data, scl: clock, board } = this;
    if (data === null || clock === null) throw new SketchFault('Wire.begin: bu kartın öntanımlı I²C bacağı yok; Wire.begin(SDA, SCL) yazın.');
    if (this.started && sda < 0) return 0;
    return board.commit(() => {
      this.started = true;
      board.assign(data, INPUT_PULLUP, true);
      board.assign(clock, INPUT_PULLUP, true);
      return 0;
    });
  }

  setClock(hz: number): number {
    if (hz > 0) this.bitPs = Math.round(1e12 / Math.min(hz, 3.4e6));
    return 0;
  }

  private ready(): readonly [BoardPin, BoardPin] {
    if (!this.started) throw new SketchFault('I²C hattı kullanılmadan önce setup() içinde Wire.begin() çağrılmalıdır.');
    return [this.sda as BoardPin, this.scl as BoardPin];
  }

  /** Aktarım: devre programın anına geldiğinde ve bir öncekiyle çakışmadan yapılır. */
  private transfer<T>(work: (sda: BoardPin, scl: BoardPin, own: I2cEndpoint[]) => T): unknown {
    const { board } = this;
    const [sda, scl] = this.ready();
    const run = (): unknown => board.sync(() => {
      this.lastAt = board.io.timePs;
      const own = sda.connected && scl.connected ? board.io.buses.i2cOn(sda.net, scl.net) : [];
      return work(sda, scl, own.filter((endpoint) => endpoint.componentId !== board.io.componentId));
    });
    if (this.lastAt === board.io.timePs && board.vm.time > board.io.timePs && !board.vm.inInterrupt) return new Pending({ until: board.vm.time }, run);
    return run();
  }

  /** Aktarımın süresini işler, gerekiyorsa dalga biçimini çizer. */
  private finish(sda: BoardPin, scl: BoardPin, own: readonly I2cEndpoint[], frames: readonly I2cFrame[], stop: boolean): void {
    const { board, bitPs } = this;
    const { io, vm } = board;
    const start = Math.max(vm.time, sda.busyUntil, scl.busyUntil);
    let end = start + (frames.length * 9 + (stop ? 2 : 1)) * bitPs;
    let visible = false;
    if (sda.connected && scl.connected) {
      const known = new Set([io.componentId, ...own.map((endpoint) => endpoint.componentId)]);
      const { buses } = io;
      visible = this.held || buses.isObserved(sda.net) || buses.isObserved(scl.net) || buses.hasOtherListener(scl.net, known) ||
        board.budget.take(frames.length, io.timePs);
      if (visible) {
        for (const endpoint of own) endpoint.muteUntil(end + bitPs);
        end = Math.max(end, drawI2c(board.queue, sda.number, scl.number, start, bitPs, frames, stop));
      }
    }
    this.held = visible && !stop;
    vm.time = end;
  }

  /** Hat boştayken yüksek olmalıdır; başka bir birimin düşükte tuttuğu hatta aktarım yapılamaz. */
  private stuck(sda: BoardPin, scl: BoardPin): boolean {
    if (this.held) return false;
    return (sda.connected && sda.seen === 0) || (scl.connected && scl.seen === 0);
  }

  /** `room`: Wire kitaplığının tamponu; doğrudan sürücüyü kullanan MicroPython'da sınır yoktur. */
  write(address: number, bytes: string, stop: boolean, room = this.board.family.wireBuffer): unknown {
    this.ready();
    if (bytes.length > room) return TOO_LONG;
    return this.transfer((sda, scl, own) => {
      if (this.stuck(sda, scl)) {
        this.board.vm.time += 25_000_000_000;
        return STUCK;
      }
      const targets = own.filter((endpoint) => endpoint.target.matches(address) && endpoint.target.start?.(false, address) !== false);
      const frames: I2cFrame[] = [{ byte: (address << 1) & 0xff, ack: targets.length > 0 }];
      let status = targets.length > 0 ? OK : NO_ADDRESS;
      for (let i = 0; i < bytes.length && status === OK; i++) {
        const byte = bytes.charCodeAt(i) & 0xff;
        let accepted = false;
        for (const endpoint of targets) if (endpoint.target.write(byte) !== false) accepted = true;
        frames.push({ byte, ack: accepted });
        if (!accepted) status = NO_DATA;
      }
      const ends = stop || status !== OK;
      this.finish(sda, scl, own, frames, ends);
      if (ends) for (const endpoint of targets) endpoint.target.stop?.();
      return status;
    });
  }

  /** İstenen baytlar; birim yanıt vermezse boş metin. */
  read(address: number, count: number, stop: boolean, room = this.board.family.wireBuffer): unknown {
    this.ready();
    const wanted = Math.min(count, room);
    return this.transfer((sda, scl, own) => {
      if (this.stuck(sda, scl)) return '';
      const targets = own.filter((endpoint) => endpoint.target.matches(address) && endpoint.target.start?.(true, address) !== false);
      const frames: I2cFrame[] = [{ byte: ((address << 1) | 1) & 0xff, ack: targets.length > 0 }];
      let bytes = '';
      for (let i = 0; i < wanted && targets.length > 0; i++) {
        // Aynı adresteki iki birim birlikte sürerse hat, bitlerin VE'sini taşır.
        let byte = 0xff;
        for (const endpoint of targets) byte &= endpoint.target.read();
        bytes += String.fromCharCode(byte & 0xff);
        frames.push({ byte: byte & 0xff, ack: i < wanted - 1 });
      }
      this.finish(sda, scl, own, frames, stop || targets.length === 0);
      if (stop) for (const endpoint of targets) endpoint.target.stop?.();
      return bytes;
    });
  }

  /* ------------------------------ bağımlı birim ------------------------------ */

  /** Kart, hatta bir bağımlı birim olarak yanıt verir. */
  listen(address: number): unknown {
    const { board } = this;
    const begun = this.begin();
    const start = (): number => {
      if (this.slave === null) board.holdInterrupts(1);
      this.slave = { address, onReceive: 0, onRequest: 0, received: '', incoming: '', reply: '', replyAt: 0 };
      this.register();
      return 0;
    };
    return begun instanceof Pending ? new Pending(begun.wait, (met) => {
      begun.resume(met);
      return start();
    }) : start();
  }

  private register(): void {
    if (this.registered || this.sda === null || this.scl === null || !this.sda.connected || !this.scl.connected) return;
    this.registered = true;
    const bus = this;
    const { board } = this;
    board.io.buses.i2c.push({
      componentId: board.io.componentId,
      sda: this.sda.net,
      scl: this.scl.net,
      active: () => bus.slave !== null && board.alive,
      muteUntil: () => undefined,
      target: {
        matches: (address) => address === bus.slave?.address,
        start(read) {
          const slave = bus.slave as Slave;
          bus.deliver(slave);
          if (!read) return;
          const now = board.io.timePs;
          board.preempt(now);
          slave.reply = '';
          slave.replyAt = 0;
          board.invoke(slave.onRequest, [], Math.max(now, board.vm.time));
          board.touch();
        },
        write(byte) {
          (bus.slave as Slave).incoming += String.fromCharCode(byte);
        },
        read() {
          const slave = bus.slave as Slave;
          return slave.replyAt < slave.reply.length ? slave.reply.charCodeAt(slave.replyAt++) : 0xff;
        },
        stop: () => bus.deliver(bus.slave as Slave),
      },
    });
  }

  private deliver(slave: Slave): void {
    if (slave.incoming === '') return;
    const now = this.board.io.timePs;
    this.board.preempt(now);
    slave.received = slave.incoming;
    slave.incoming = '';
    this.board.invoke(slave.onReceive, [slave.received.length], Math.max(now, this.board.vm.time));
    this.board.touch();
  }

  /** Bağımlı birimin olay işlevleri. */
  handlers(onReceive: number, onRequest: number): number {
    if (this.slave === null) throw new SketchFault('Wire.onReceive / onRequest, Wire.begin(adres) ile bağımlı birim olarak açılan hatta kullanılır.');
    if (onReceive !== 0) this.slave.onReceive = onReceive;
    if (onRequest !== 0) this.slave.onRequest = onRequest;
    return 0;
  }

  get isSlave(): boolean {
    return this.slave !== null;
  }

  /** Ana birimden gelen baytları teslim eder. */
  take(): string {
    if (this.slave === null) return '';
    const { received } = this.slave;
    this.slave.received = '';
    return received;
  }

  reply(bytes: string): number {
    if (this.slave !== null) this.slave.reply += bytes;
    return bytes.length;
  }
}

/** Bitleri ters sıraya dizer (LSBFIRST aktarım). */
function mirrored(byte: number): number {
  let value = 0;
  for (let bit = 0; bit < 8; bit++) if ((byte >> bit) & 1) value |= 0x80 >> bit;
  return value;
}

export class SpiBus {
  private readonly board: SketchBoard;
  private readonly home: readonly [number, number, number, number];
  private ss: BoardPin | null = null;
  private mosi: BoardPin | null = null;
  private miso: BoardPin | null = null;
  private sck: BoardPin | null = null;
  private started = false;
  private bitPs = 250_000;
  private lsbFirst = false;
  private mode = 0;

  constructor(board: SketchBoard, home: readonly [number, number, number, number]) {
    this.board = board;
    this.home = home;
    this.setPins(...home);
  }

  /** Verilmeyen bacak (−1) değişmez. */
  setPins(ss: number, mosi: number, miso: number, sck: number): number {
    if (ss >= 0) this.ss = this.board.optionalPin(ss);
    if (mosi >= 0) this.mosi = this.board.optionalPin(mosi);
    if (miso >= 0) this.miso = this.board.optionalPin(miso);
    if (sck >= 0) this.sck = this.board.optionalPin(sck);
    return 0;
  }

  reset(): void {
    this.setPins(...(this.home as [number, number, number, number]));
    this.started = false;
    this.bitPs = 250_000;
    this.lsbFirst = false;
    this.mode = 0;
  }

  begin(): unknown {
    const { board, sck, mosi, miso, ss } = this;
    if (sck === null || mosi === null) throw new SketchFault('SPI.begin: bu kartın öntanımlı SPI bacağı yok; SPI.begin(SCK, MISO, MOSI, SS) yazın.');
    if (this.started) return 0;
    return board.commit(() => {
      this.started = true;
      board.assign(sck, OUTPUT, this.mode >= 2);
      board.assign(mosi, OUTPUT, false);
      if (miso !== null) board.assign(miso, INPUT, false);
      if (board.family.avr && ss !== null && ss.mode !== OUTPUT) board.assign(ss, OUTPUT, true);
      return 0;
    });
  }

  end(): number {
    this.started = false;
    return 0;
  }

  configure(hz: number, msbFirst: boolean, mode: number): number {
    if (hz > 0) this.bitPs = Math.max(12_500, Math.round(1e12 / Math.min(hz, this.board.family.clock / 2)));
    this.lsbFirst = !msbFirst;
    this.mode = mode & 3;
    return 0;
  }

  /** Baytları gönderir, gelen baytları döner. */
  transfer(bytes: string): unknown {
    const { board, sck, mosi, miso } = this;
    if (!this.started || sck === null || mosi === null) throw new SketchFault('SPI kullanılmadan önce setup() içinde SPI.begin() çağrılmalıdır.');
    const { io, vm } = board;
    return board.sync(() => {
      const { buses } = io;
      const own = buses.spiOn(sck.net);
      const known = new Set([io.componentId, ...own.map((endpoint) => endpoint.componentId)]);
      const others = buses.hasOtherListener(sck.net, known);
      if (others && miso?.connected === true && !own.some((endpoint) => endpoint.selected())) return co(this.clockOut(bytes, sck, mosi, miso));
      const start = Math.max(vm.time, sck.busyUntil, mosi.busyUntil);
      let received = '';
      const sent = new Uint8Array(bytes.length);
      for (let i = 0; i < bytes.length; i++) {
        const byte = bytes.charCodeAt(i) & 0xff;
        sent[i] = byte;
        const answer = buses.exchangeSpi(own, mosi.net, miso?.net ?? -1, this.lsbFirst ? mirrored(byte) : byte);
        received += String.fromCharCode(this.lsbFirst ? mirrored(answer) : answer);
      }
      let end = start + 8 * bytes.length * this.bitPs;
      if (sck.connected && (others || buses.isObserved(sck.net) || buses.isObserved(mosi.net) || board.budget.take(bytes.length, io.timePs))) {
        end = Math.max(end, drawSpi(board.queue, sck.number, mosi.number, start, this.bitPs, sent, { idleHigh: this.mode >= 2, secondEdge: (this.mode & 1) === 1, lsbFirst: this.lsbFirst }));
        for (const endpoint of own) endpoint.muteUntil(end);
      }
      vm.time = end;
      return received;
    });
  }

  /** Dizine kayıtlı olmayan yongalar (74HC165 gibi) için bit bit aktarım. */
  private *clockOut(bytes: string, sck: BoardPin, mosi: BoardPin, miso: BoardPin): Generator<Wait, string, boolean> {
    const { board } = this;
    const { vm } = board;
    const half = Math.max(1000, Math.round(this.bitPs / 2));
    const idle = this.mode >= 2 ? LOGIC_HIGH : LOGIC_LOW;
    const active = this.mode >= 2 ? LOGIC_LOW : LOGIC_HIGH;
    const second = (this.mode & 1) === 1;
    let received = '';
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes.charCodeAt(i) & 0xff;
      let value = 0;
      for (let bit = 0; bit < 8; bit++) {
        const level = (byte >> (this.lsbFirst ? bit : 7 - bit)) & 1;
        const start = Math.ceil(vm.time);
        board.edgeAt(mosi, level === 1 ? LOGIC_HIGH : LOGIC_LOW, second ? start + half : start);
        board.edgeAt(sck, active, start + half);
        board.edgeAt(sck, idle, start + 2 * half);
        // MISO, örnekleme kenarından hemen önce okunur.
        yield { until: start + (second ? 2 * half : half) - 500 };
        if (miso.seen === 1) value |= 1 << (this.lsbFirst ? bit : 7 - bit);
        vm.time = start + 2 * half;
      }
      received += String.fromCharCode(value);
    }
    return received;
  }

  /** Birimin saat ve veri çıkışı; kartın öntanımlı SPI bacağı yoksa null. */
  lines(): { readonly sck: BoardPin; readonly mosi: BoardPin } | null {
    const { sck, mosi } = this;
    return sck === null || mosi === null ? null : { sck, mosi };
  }

  /** Ekran denetleyicisine doğrudan gönderim; hattaki birim bulunamazsa false. */
  direct(cs: number, dc: number, bytes: Uint8Array, data: boolean): unknown {
    const { board, sck, mosi } = this;
    if (sck === null || mosi === null) return false;
    return board.sendDirect(sck, mosi, board.optionalPin(cs), board.optionalPin(dc), bytes, data, this.bitPs);
  }
}
