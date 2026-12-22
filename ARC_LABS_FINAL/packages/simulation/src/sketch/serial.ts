/**
 * Seri kapı: donanım UART'ı, USB seri kapısı ve SoftwareSerial aynı sınıftır.
 *
 * Gönderilen her bayt çerçeve süresi kadar hattı tutar; arabellek dolunca program gerçekte olduğu gibi
 * bekler. Bacak bağlıysa bayt, hattaki kayıtlı alıcılara iletilir ve gerektiğinde bit bit çizilir.
 * Alıcı, hem kayıtlı göndericilerden bayt alır hem de hattaki kenarları kendisi örnekler.
 */

import { drawUart } from '../digital/waveforms.ts';
import { resampleByte, UART_FRAME_BITS } from '../digital/protocols/uart.ts';
import type { ChipState } from '../digital/chipDevice.ts';
import type { BoardPin, SketchBoard } from './board.ts';
import { Pending, SketchFault } from './runtime.ts';

const LOG_LIMIT = 4096;
/** USB sanal seri kapısında bir baytın süresi (hızdan bağımsız). */
const USB_BYTE_PS = 8_000_000;
const INPUT = 0;
const OUTPUT = 1;
const INPUT_PULLUP = 2;

export class SerialLine {
  readonly name: string;
  /** Bacağı olmayan, USB üzerinden çalışan kapı. */
  readonly usb: boolean;
  baud = 9600;
  open = false;
  private readonly board: SketchBoard;
  private rx: BoardPin | null = null;
  private tx: BoardPin | null = null;
  private registered = false;
  private log = '';
  private total = 0;
  private input: { byte: number; at: number }[] = [];
  private dropped = 0;
  private txFree = 0;
  private typedUntil = 0;
  private mutedUntil = -1;
  /** Bit düzeyinde alınmakta olan çerçevenin sıra numarası; değişince eski örnekler düşer. */
  private frame = 0;
  private receiving = false;

  constructor(board: SketchBoard, name: string, rx: number, tx: number) {
    this.board = board;
    this.name = name;
    this.usb = rx < 0 && tx < 0;
    this.attach(rx, tx);
  }

  private attach(rx: number, tx: number): void {
    this.rx = this.board.optionalPin(rx);
    this.tx = this.board.optionalPin(tx);
  }

  /** Bacaklarından biri devreye bağlı. */
  get wired(): boolean {
    return this.open && (this.rx?.connected === true || this.tx?.connected === true);
  }

  /** Bir baytın hattaki süresi (ps). */
  private get bytePs(): number {
    return this.usb ? USB_BYTE_PS : Math.round((UART_FRAME_BITS * 1e12) / this.baud);
  }

  private get room(): number {
    return this.board.family.serialBuffer;
  }

  reset(): void {
    this.open = this.usb;
    this.baud = 9600;
    this.log = '';
    this.total = 0;
    this.input = [];
    this.dropped = 0;
    this.txFree = 0;
    this.typedUntil = 0;
    this.mutedUntil = -1;
    this.receiving = false;
    this.frame++;
  }

  begin(baud: number, rx = -1, tx = -1): unknown {
    if (!(baud > 0)) throw new SketchFault(`${this.name}.begin: ${baud} geçerli bir hız değil.`);
    return this.board.commit(() => {
      if (rx >= 0 || tx >= 0) this.attach(rx >= 0 ? rx : (this.rx?.number ?? -1), tx >= 0 ? tx : (this.tx?.number ?? -1));
      this.baud = baud;
      this.open = true;
      this.txFree = this.board.vm.time;
      const { rx: receiver, tx: sender } = this;
      if (sender !== null) this.board.assign(sender, OUTPUT, true);
      if (receiver !== null) {
        this.board.assign(receiver, INPUT_PULLUP, true);
        receiver.listener = (level, at) => this.edge(level, at);
        this.register();
      }
      return 0;
    });
  }

  end(): unknown {
    return this.board.commit(() => {
      this.open = this.usb;
      if (this.rx !== null) {
        this.rx.listener = null;
        this.board.assign(this.rx, INPUT, false);
      }
      if (this.tx !== null) this.board.assign(this.tx, INPUT, false);
      return 0;
    });
  }

  private register(): void {
    if (this.registered) return;
    this.registered = true;
    const line = this;
    this.board.io.buses.serial.push({
      componentId: this.board.io.componentId,
      get rx() {
        return line.rx?.net ?? -1;
      },
      active: () => line.open && line.board.alive,
      muteUntil(timePs) {
        line.mutedUntil = Math.max(line.mutedUntil, timePs);
        line.receiving = false;
        line.frame++;
      },
      receive: (byte, baud, timePs) => line.accept(resampleByte(byte, baud, line.baud), timePs),
    });
  }

  /* ------------------------------ gönderme ------------------------------ */

  /** Baytları gönderir; açılmamış donanım kapısında hiçbir şey çıkmaz. */
  put(bytes: string): unknown {
    if (bytes === '' || !this.open) return 0;
    return this.board.commit(() => {
      const { vm } = this.board;
      const { bytePs } = this;
      for (let i = 0; i < bytes.length; i++) {
        const start = Math.max(vm.time, this.txFree);
        this.txFree = start + bytePs;
        vm.time = Math.max(vm.time, this.txFree - this.room * bytePs);
        if (this.tx?.connected === true) this.transmit(this.tx, bytes.charCodeAt(i) & 0xff, start, this.txFree);
      }
      this.total += bytes.length;
      this.log = (this.log + bytes).slice(-LOG_LIMIT);
      return 0;
    });
  }

  private transmit(pin: BoardPin, byte: number, start: number, end: number): void {
    const { board, baud } = this;
    const { io } = board;
    board.later(start, () => {
      const receivers = io.buses.serialOn(pin.net);
      const known = new Set([io.componentId, ...receivers.map((endpoint) => endpoint.componentId)]);
      const visible = io.buses.isObserved(pin.net) || io.buses.hasOtherListener(pin.net, known) || board.budget.take(1, io.timePs);
      if (visible) drawUart(board.queue, pin.number, Math.max(start, io.timePs), 1e12 / baud, byte);
      for (const endpoint of receivers) endpoint.muteUntil(end);
    });
    board.later(end, (at) => {
      for (const endpoint of io.buses.serialOn(pin.net)) endpoint.receive(byte, baud, at);
    });
  }

  /** Gönderim arabelleği boşalana kadar bekler. */
  flush(): unknown {
    return this.txFree <= this.board.vm.time ? 0 : new Pending({ until: this.txFree }, () => 0);
  }

  free(): number {
    const waiting = Math.ceil(Math.max(0, this.txFree - this.board.vm.time) / this.bytePs);
    return Math.max(0, this.room - 1 - waiting);
  }

  /* ------------------------------ alma ------------------------------ */

  private accept(byte: number, at: number): void {
    if (!this.open) return;
    if (this.input.length >= this.room - 1) {
      this.dropped++;
      return;
    }
    // Program devrenin önündeyse bayt, programın bulunduğu anda görünür olur.
    this.input.push({ byte, at: Math.max(at, this.board.vm.time) });
  }

  /** Uygulamadaki seri monitörden yazılan metin (bayt başına bir karakter). */
  type(text: string): void {
    if (text === '') return;
    const now = Math.max(this.board.io.timePs, this.typedUntil);
    const { bytePs } = this;
    for (let i = 0; i < text.length; i++) this.board.later(now + (i + 1) * bytePs, (at) => this.accept(text.charCodeAt(i) & 0xff, at));
    this.typedUntil = now + text.length * bytePs;
  }

  /** Hattaki kenarlar: düşen kenar başlangıç bitidir, sonraki bitler ortalarından örneklenir. */
  private edge(level: 0 | 1, at: number): void {
    if (level === 1 || this.receiving || !this.open || at <= this.mutedUntil) return;
    const pin = this.rx as BoardPin;
    const bitPs = 1e12 / this.baud;
    const frame = ++this.frame;
    this.receiving = true;
    let value = 0;
    for (let bit = 0; bit < 9; bit++) {
      this.board.later(at + (bit + 1.5) * bitPs, (sampledAt) => {
        if (frame !== this.frame) return;
        if (bit < 8) {
          if (pin.seen === 1) value |= 1 << bit;
          return;
        }
        this.receiving = false;
        // Bitiş biti yüksek değilse çerçeve hatalıdır ve atılır.
        if (pin.seen === 1) this.accept(value, sampledAt);
      });
    }
  }

  available(): number {
    const now = this.board.vm.time;
    let count = 0;
    while (count < this.input.length && (this.input[count] as { at: number }).at <= now) count++;
    return count;
  }

  peek(): number {
    const first = this.input[0];
    return first !== undefined && first.at <= this.board.vm.time ? first.byte : -1;
  }

  read(): unknown {
    if (this.peek() < 0) return -1;
    return this.board.commit(() => this.input.shift()?.byte ?? -1);
  }

  describe(): ChipState {
    const state: ChipState = {
      serialOutput: this.log,
      serialBytes: this.total,
      serialPending: this.input.length,
      serialReceiver: this.open,
    };
    if (this.open) {
      state.serialBaud = this.baud;
      state.serialFormat = '8N1';
    }
    if (this.dropped > 0) state.serialInputDropped = this.dropped;
    return state;
  }
}
