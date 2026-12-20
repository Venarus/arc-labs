/**
 * Sayısal aygıt davranış modelleri: kapılar, flip-floplar, sayıcılar, kaydırmalı
 * kaydediciler, saat kaynakları ve mantık girişleri.
 *
 * Tüm aygıtlar dört değerli mantıkla çalışır: belirsiz (X) veya sürülmeyen (Z)
 * girişler kötümser biçimde yayılır; yalnızca denetleyici değerler (ör. AND
 * girişinde L) belirsizliği bastırır.
 */

import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type { DigitalDevice, DigitalKernel } from './kernel.ts';

const L = LOGIC_LOW;
const H = LOGIC_HIGH;
const X = LOGIC_UNKNOWN;
const Z = LOGIC_HIGH_Z;

export type GateFunction = 'and' | 'or' | 'not' | 'nand' | 'nor' | 'xor' | 'xnor' | 'buffer';

function invert(value: LogicValue): LogicValue {
  return value === L ? H : value === H ? L : X;
}

/** Dört değerli kapı işlevi (girişlerde Z, X sayılır). */
export function evaluateGate(kind: GateFunction, inputs: readonly LogicValue[]): LogicValue {
  let anyLow = false;
  let anyHigh = false;
  let anyUnknown = false;
  let ones = 0;
  for (const raw of inputs) {
    const value = raw === Z ? X : raw;
    if (value === L) anyLow = true;
    else if (value === H) {
      anyHigh = true;
      ones++;
    } else anyUnknown = true;
  }
  switch (kind) {
    case 'and':
      return anyLow ? L : anyUnknown ? X : H;
    case 'nand':
      return anyLow ? H : anyUnknown ? X : L;
    case 'or':
      return anyHigh ? H : anyUnknown ? X : L;
    case 'nor':
      return anyHigh ? L : anyUnknown ? X : H;
    case 'xor':
      return anyUnknown ? X : ones % 2 === 1 ? H : L;
    case 'xnor':
      return anyUnknown ? X : ones % 2 === 1 ? L : H;
    case 'not':
      return invert((inputs[0] === Z ? X : inputs[0]) ?? X);
    case 'buffer':
      return (inputs[0] === Z ? X : inputs[0]) ?? X;
  }
}

export interface GateTiming {
  /** Çıkış L→H yayılma gecikmesi (ps). */
  riseDelayPs: number;
  /** Çıkış H→L yayılma gecikmesi (ps). */
  fallDelayPs: number;
}

export class LogicGate implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  readonly kind: GateFunction;
  private readonly output: number;
  private readonly timing: GateTiming;
  private readonly scratch: LogicValue[];

  constructor(id: string, componentId: string, kind: GateFunction, inputs: readonly number[], output: number, timing: GateTiming) {
    if ((kind === 'not' || kind === 'buffer') && inputs.length !== 1) {
      throw new RangeError(`'${id}': ${kind} kapısı tek girişli olmalı.`);
    }
    if (inputs.length < 1) throw new RangeError(`'${id}': kapı en az bir girişe sahip olmalı.`);
    this.id = id;
    this.componentId = componentId;
    this.kind = kind;
    this.inputs = inputs;
    this.output = output;
    this.timing = timing;
    this.scratch = new Array<LogicValue>(inputs.length).fill(X);
  }

  initialize(): void {
    /* çıkış ilk değerlendirmede kurulur */
  }

  evaluate(kernel: DigitalKernel): void {
    for (let i = 0; i < this.inputs.length; i++) this.scratch[i] = kernel.read(this.inputs[i] as number);
    const value = evaluateGate(this.kind, this.scratch);
    kernel.schedule(this.output, value, value === H ? this.timing.riseDelayPs : this.timing.fallDelayPs);
  }
}

export interface FlipFlopOptions {
  /** Saat → çıkış yayılma gecikmesi (ps). */
  clockDelayPs: number;
  /** Eşzamansız kur/sil → çıkış gecikmesi (ps). */
  asyncDelayPs: number;
  /** Kurulum süresi (ps); 0 ise denetlenmez. */
  setupPs: number;
  /** Tutma süresi (ps); 0 ise denetlenmez. */
  holdPs: number;
  initialState: LogicValue;
}

export type TimingViolationHandler = (deviceId: string, componentId: string, detail: string, timePs: number) => void;

/**
 * Yükselen kenar tetiklemeli D flip-flop; etkin-düşük eşzamansız PRE ve CLR girişleri
 * (74HC74 işlev tablosu). PRE ve CLR birlikte düşükken Q ve Q̄ ikisi de yüksektir.
 */
export class DFlipFlop implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  private readonly d: number;
  private readonly clock: number;
  private readonly preset: number;
  private readonly clear: number;
  private readonly q: number;
  private readonly qBar: number;
  private readonly options: FlipFlopOptions;
  private state: LogicValue;
  private previousClock: LogicValue = X;
  private previousD: LogicValue = X;
  private lastDataChangePs = Number.NEGATIVE_INFINITY;
  private lastClockRisePs = Number.NEGATIVE_INFINITY;
  private forced = false;
  onViolation: TimingViolationHandler | null = null;

  /** `preset` / `clear` -1 verilirse o giriş yok (her zaman pasif) sayılır. */
  constructor(
    id: string,
    componentId: string,
    pins: { d: number; clock: number; preset: number; clear: number; q: number; qBar: number },
    options: FlipFlopOptions,
  ) {
    this.id = id;
    this.componentId = componentId;
    this.d = pins.d;
    this.clock = pins.clock;
    this.preset = pins.preset;
    this.clear = pins.clear;
    this.q = pins.q;
    this.qBar = pins.qBar;
    this.options = options;
    this.state = options.initialState;
    this.inputs = [pins.d, pins.clock, pins.preset, pins.clear].filter((signal) => signal >= 0);
  }

  initialize(kernel: DigitalKernel): void {
    this.previousClock = kernel.readInput(this.clock);
    this.previousD = kernel.readInput(this.d);
    this.drive(kernel, this.state, invert(this.state), 0);
  }

  private drive(kernel: DigitalKernel, q: LogicValue, qBar: LogicValue, delayPs: number): void {
    kernel.schedule(this.q, q, delayPs);
    if (this.qBar >= 0) kernel.schedule(this.qBar, qBar, delayPs);
  }

  evaluate(kernel: DigitalKernel): void {
    const d = kernel.readInput(this.d);
    const clock = kernel.readInput(this.clock);
    const preset = this.preset >= 0 ? kernel.readInput(this.preset) : H;
    const clear = this.clear >= 0 ? kernel.readInput(this.clear) : H;
    const now = kernel.timePs;
    // Yerleşme (DC) kipinde saat/veri değişimleri kenar veya zamanlama olayı sayılmaz.
    const settling = kernel.settling;

    if (d !== this.previousD) {
      if (!settling) {
        this.lastDataChangePs = now;
        if (this.options.holdPs > 0 && now - this.lastClockRisePs < this.options.holdPs && now > this.lastClockRisePs) {
          this.onViolation?.(this.id, this.componentId, `tutma süresi ihlali (${now - this.lastClockRisePs} ps < ${this.options.holdPs} ps)`, now);
        }
      }
      this.previousD = d;
    }
    const clockWas = this.previousClock;
    this.previousClock = clock;

    // Eşzamansız girişler önceliklidir.
    if (preset === L || clear === L) {
      if (preset === L && clear === L) {
        this.state = X; // her iki giriş bırakıldığında durum belirsizdir
        this.forced = true;
        this.drive(kernel, H, H, this.options.asyncDelayPs);
      } else {
        this.forced = false;
        this.state = preset === L ? H : L;
        this.drive(kernel, this.state, invert(this.state), this.options.asyncDelayPs);
      }
      return;
    }
    if (preset === X || clear === X) {
      this.state = X;
      this.drive(kernel, X, X, this.options.asyncDelayPs);
      return;
    }

    if (!settling && clockWas === L && clock === H) {
      this.lastClockRisePs = now;
      if (this.options.setupPs > 0 && now - this.lastDataChangePs < this.options.setupPs) {
        this.onViolation?.(this.id, this.componentId, `kurulum süresi ihlali (${now - this.lastDataChangePs} ps < ${this.options.setupPs} ps)`, now);
      }
      this.state = d;
      this.drive(kernel, this.state, invert(this.state), this.options.clockDelayPs);
    } else if (!settling && clockWas !== clock && (clockWas === X || clock === X) && clock !== L) {
      // Belirsiz kenar: veri mevcut durumdan farklıysa sonuç bilinemez.
      if (d !== this.state) {
        this.state = X;
        this.drive(kernel, X, X, this.options.clockDelayPs);
      }
    } else if (this.forced) {
      // PRE ve CLR birlikte bırakıldı: zorlanmış (H, H) çıkışlar belirsiz duruma döner.
      this.forced = false;
      this.drive(kernel, this.state, invert(this.state), this.options.asyncDelayPs);
    }
  }

  describe(): Record<string, string | number | boolean> {
    return { q: this.state === H ? 1 : this.state === L ? 0 : 'X' };
  }
}

/** Yükselen kenar tetiklemeli JK flip-flop (J=K=1: değiştir). */
export class JkFlipFlop implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  private readonly j: number;
  private readonly k: number;
  private readonly clock: number;
  private readonly q: number;
  private readonly qBar: number;
  private readonly delayPs: number;
  private state: LogicValue;
  private previousClock: LogicValue = X;

  constructor(
    id: string,
    componentId: string,
    pins: { j: number; k: number; clock: number; q: number; qBar: number },
    delayPs: number,
    initialState: LogicValue,
  ) {
    this.id = id;
    this.componentId = componentId;
    this.j = pins.j;
    this.k = pins.k;
    this.clock = pins.clock;
    this.q = pins.q;
    this.qBar = pins.qBar;
    this.delayPs = delayPs;
    this.state = initialState;
    this.inputs = [pins.j, pins.k, pins.clock];
  }

  initialize(kernel: DigitalKernel): void {
    this.previousClock = kernel.readInput(this.clock);
    kernel.schedule(this.q, this.state, 0);
    if (this.qBar >= 0) kernel.schedule(this.qBar, invert(this.state), 0);
  }

  evaluate(kernel: DigitalKernel): void {
    const clock = kernel.readInput(this.clock);
    const active = !kernel.settling;
    const rising = active && this.previousClock === L && clock === H;
    const uncertain = active && this.previousClock !== clock && (this.previousClock === X || clock === X) && clock !== L;
    this.previousClock = clock;
    if (!rising && !uncertain) return;
    const j = kernel.readInput(this.j);
    const k = kernel.readInput(this.k);
    let next: LogicValue;
    if (j === X || k === X) next = X;
    else if (j === L && k === L) next = this.state;
    else if (j === H && k === L) next = H;
    else if (j === L && k === H) next = L;
    else next = invert(this.state);
    if (uncertain && next !== this.state) next = X;
    this.state = next;
    kernel.schedule(this.q, next, this.delayPs);
    if (this.qBar >= 0) kernel.schedule(this.qBar, invert(next), this.delayPs);
  }

  describe(): Record<string, string | number | boolean> {
    return { q: this.state === H ? 1 : this.state === L ? 0 : 'X' };
  }
}

/** Yükselen kenarda sayan n bitlik ikili sayıcı; eşzamansız sıfırlama (etkin yüksek) ve izin girişi. */
export class BinaryCounter implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  private readonly clock: number;
  private readonly reset: number;
  private readonly enable: number;
  private readonly outputs: readonly number[];
  private readonly delayPs: number;
  private count = 0;
  private known: boolean;
  private previousClock: LogicValue = X;

  constructor(
    id: string,
    componentId: string,
    pins: { clock: number; reset: number; enable: number; outputs: readonly number[] },
    delayPs: number,
    startKnown: boolean,
  ) {
    this.id = id;
    this.componentId = componentId;
    this.clock = pins.clock;
    this.reset = pins.reset;
    this.enable = pins.enable;
    this.outputs = pins.outputs;
    this.delayPs = delayPs;
    this.known = startKnown;
    this.inputs = [pins.clock, pins.reset, pins.enable].filter((signal) => signal >= 0);
  }

  initialize(kernel: DigitalKernel): void {
    this.previousClock = kernel.readInput(this.clock);
    this.drive(kernel, 0);
  }

  private drive(kernel: DigitalKernel, delayPs: number): void {
    for (let bit = 0; bit < this.outputs.length; bit++) {
      const value: LogicValue = this.known ? (((this.count >> bit) & 1) === 1 ? H : L) : X;
      kernel.schedule(this.outputs[bit] as number, value, delayPs);
    }
  }

  evaluate(kernel: DigitalKernel): void {
    const clock = kernel.readInput(this.clock);
    const reset = this.reset >= 0 ? kernel.readInput(this.reset) : L;
    const enable = this.enable >= 0 ? kernel.readInput(this.enable) : H;
    const rising = !kernel.settling && this.previousClock === L && clock === H;
    this.previousClock = clock;
    if (reset === H) {
      this.count = 0;
      this.known = true;
      this.drive(kernel, this.delayPs);
      return;
    }
    if (reset === X) {
      this.known = false;
      this.drive(kernel, this.delayPs);
      return;
    }
    if (!rising) return;
    if (enable === X) this.known = false;
    else if (enable === H && this.known) this.count = (this.count + 1) % (1 << this.outputs.length);
    this.drive(kernel, this.delayPs);
  }

  describe(): Record<string, string | number | boolean> {
    return { count: this.known ? this.count : 'X' };
  }
}

/**
 * CD4017 onlu sayıcı / bölücü: 10 çözülmüş çıkış (Q0..Q9) ve elde çıkışı (CO).
 * Sayma, (CLK VE İZİN̄) işaretinin yükselen kenarında olur: CLK yükselirken INH
 * düşükse veya CLK yüksekken INH düşerse. RST yüksekken sayıcı 0'dır (eşzamansız).
 * CO, 0–4 sayılarında yüksek, 5–9 sayılarında düşüktür.
 */
export class DecadeCounter4017 implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  private readonly clock: number;
  private readonly inhibit: number;
  private readonly reset: number;
  private readonly outputs: readonly number[];
  private readonly carry: number;
  private readonly delayPs: number;
  private count = 0;
  private known: boolean;
  private previousGated: LogicValue = X;

  constructor(
    id: string,
    componentId: string,
    pins: { clock: number; inhibit: number; reset: number; outputs: readonly number[]; carry: number },
    delayPs: number,
    startKnown: boolean,
  ) {
    if (pins.outputs.length !== 10) throw new RangeError(`'${id}': CD4017 on çıkışa sahip olmalı.`);
    this.id = id;
    this.componentId = componentId;
    this.clock = pins.clock;
    this.inhibit = pins.inhibit;
    this.reset = pins.reset;
    this.outputs = pins.outputs;
    this.carry = pins.carry;
    this.delayPs = delayPs;
    this.known = startKnown;
    this.inputs = [pins.clock, pins.inhibit, pins.reset];
  }

  private gated(kernel: DigitalKernel): LogicValue {
    const clock = kernel.readInput(this.clock);
    const inhibit = kernel.readInput(this.inhibit);
    if (clock === L || inhibit === H) return L;
    if (clock === H && inhibit === L) return H;
    return X;
  }

  initialize(kernel: DigitalKernel): void {
    this.previousGated = this.gated(kernel);
    this.drive(kernel, 0);
  }

  private drive(kernel: DigitalKernel, delayPs: number): void {
    for (let i = 0; i < 10; i++) {
      const value: LogicValue = this.known ? (i === this.count ? H : L) : X;
      kernel.schedule(this.outputs[i] as number, value, delayPs);
    }
    if (this.carry >= 0) kernel.schedule(this.carry, this.known ? (this.count < 5 ? H : L) : X, delayPs);
  }

  evaluate(kernel: DigitalKernel): void {
    const reset = kernel.readInput(this.reset);
    const gated = this.gated(kernel);
    const previous = this.previousGated;
    this.previousGated = gated;
    if (reset === H) {
      this.count = 0;
      this.known = true;
      this.drive(kernel, this.delayPs);
      return;
    }
    if (reset === X) {
      this.known = false;
      this.drive(kernel, this.delayPs);
      return;
    }
    if (kernel.settling) return;
    if (previous === L && gated === H) {
      if (this.known) this.count = (this.count + 1) % 10;
      this.drive(kernel, this.delayPs);
    } else if (previous !== gated && (previous === X || gated === X) && gated !== L) {
      this.known = false;
      this.drive(kernel, this.delayPs);
    }
  }

  describe(): Record<string, string | number | boolean> {
    return { count: this.known ? this.count : 'X' };
  }
}

/**
 * 74HC595: 8 bit seri giriş kaydırmalı kaydedici + çıkış tutucu, üç durumlu çıkışlar.
 * SRCLK↑: kaydır (bit0 ← SER); RCLK↑: kaydırma içeriği tutucuya; SRCLR̄ düşük: kaydırma
 * içeriği sıfır; OĒ yüksek: QA..QH yüksek empedans. QH′ kaydırma bit 7'sidir (OĒ etkilemez).
 */
export class ShiftRegister595 implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  private readonly serial: number;
  private readonly shiftClock: number;
  private readonly latchClock: number;
  private readonly clear: number;
  private readonly outputEnable: number;
  private readonly outputs: readonly number[];
  private readonly serialOut: number;
  private readonly delayPs: number;
  /** Kaydırma ve tutucu içerikleri: bit başına L/H/X. */
  private readonly shift: LogicValue[];
  private readonly latch: LogicValue[];
  private previousShiftClock: LogicValue = X;
  private previousLatchClock: LogicValue = X;

  constructor(
    id: string,
    componentId: string,
    pins: {
      serial: number;
      shiftClock: number;
      latchClock: number;
      clear: number;
      outputEnable: number;
      outputs: readonly number[];
      serialOut: number;
    },
    delayPs: number,
    initial: LogicValue,
  ) {
    if (pins.outputs.length !== 8) throw new RangeError(`'${id}': 74HC595 sekiz çıkışa sahip olmalı.`);
    this.id = id;
    this.componentId = componentId;
    this.serial = pins.serial;
    this.shiftClock = pins.shiftClock;
    this.latchClock = pins.latchClock;
    this.clear = pins.clear;
    this.outputEnable = pins.outputEnable;
    this.outputs = pins.outputs;
    this.serialOut = pins.serialOut;
    this.delayPs = delayPs;
    this.shift = new Array<LogicValue>(8).fill(initial);
    this.latch = new Array<LogicValue>(8).fill(initial);
    this.inputs = [pins.serial, pins.shiftClock, pins.latchClock, pins.clear, pins.outputEnable];
  }

  initialize(kernel: DigitalKernel): void {
    this.previousShiftClock = kernel.readInput(this.shiftClock);
    this.previousLatchClock = kernel.readInput(this.latchClock);
    this.drive(kernel, 0);
  }

  private drive(kernel: DigitalKernel, delayPs: number): void {
    const enable = kernel.readInput(this.outputEnable);
    for (let i = 0; i < 8; i++) {
      const value: LogicValue = enable === L ? (this.latch[i] as LogicValue) : enable === H ? Z : X;
      kernel.schedule(this.outputs[i] as number, value, delayPs);
    }
    if (this.serialOut >= 0) kernel.schedule(this.serialOut, this.shift[7] as LogicValue, delayPs);
  }

  evaluate(kernel: DigitalKernel): void {
    const shiftClock = kernel.readInput(this.shiftClock);
    const latchClock = kernel.readInput(this.latchClock);
    const clear = kernel.readInput(this.clear);
    const active = !kernel.settling;
    const shiftRising = active && this.previousShiftClock === L && shiftClock === H;
    const latchRising = active && this.previousLatchClock === L && latchClock === H;
    const shiftUncertain =
      active && this.previousShiftClock !== shiftClock && (this.previousShiftClock === X || shiftClock === X) && shiftClock !== L;
    const latchUncertain =
      active && this.previousLatchClock !== latchClock && (this.previousLatchClock === X || latchClock === X) && latchClock !== L;
    this.previousShiftClock = shiftClock;
    this.previousLatchClock = latchClock;

    // SRCLR̄ bir seviyedir: saatlerden bağımsız olarak kaydırma içeriğini sıfırda tutar.
    if (clear === L) this.shift.fill(L);
    else if (clear === X) this.shift.fill(X);

    // Tutucu, RCLK yükselen kenarında kaydırma içeriğinin kenardan ÖNCEKİ değerini alır. İki saat aynı
    // hatta bağlıysa kenarlar aynı anda gelir ve tutucu bir saat geriden gelir (SN74HC595 veri sayfası:
    // "the shift register always is one clock pulse ahead of the storage register").
    if (latchRising) for (let i = 0; i < 8; i++) this.latch[i] = this.shift[i] as LogicValue;
    else if (latchUncertain) this.latch.fill(X);

    if (clear !== L && clear !== X) {
      if (shiftRising) {
        for (let i = 7; i > 0; i--) this.shift[i] = this.shift[i - 1] as LogicValue;
        this.shift[0] = kernel.readInput(this.serial);
      } else if (shiftUncertain) this.shift.fill(X);
    }
    this.drive(kernel, this.delayPs);
  }

  describe(): Record<string, string | number | boolean> {
    const text = (bits: LogicValue[]): string =>
      bits
        .slice()
        .reverse()
        .map((bit) => (bit === H ? '1' : bit === L ? '0' : 'X'))
        .join('');
    return { shift: text(this.shift), latch: text(this.latch) };
  }
}

/**
 * Serbest çalışan saat kaynağı. Çekirdeğin uyandırma olaylarıyla çalışır: her
 * kenar anında çıkışını değiştirir ve bir sonraki kenar için kendini zamanlar
 * (kesin zamanlı; seğirme yok).
 */
export class ClockSource implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[] = [];
  private readonly driver: number;
  private readonly highPs: number;
  private readonly lowPs: number;
  private readonly delayPs: number;
  private readonly startHigh: boolean;
  private level: LogicValue = L;
  private nextTogglePs = Number.POSITIVE_INFINITY;

  constructor(
    id: string,
    componentId: string,
    driver: number,
    options: { periodPs: number; dutyCycle: number; delayPs: number; startHigh: boolean },
  ) {
    if (!(options.periodPs >= 2)) throw new RangeError(`'${id}': saat periyodu en az 2 ps olmalı.`);
    if (!(options.dutyCycle > 0 && options.dutyCycle < 1)) throw new RangeError(`'${id}': görev oranı (0, 1) aralığında olmalı.`);
    this.id = id;
    this.componentId = componentId;
    this.driver = driver;
    this.highPs = Math.max(1, Math.round(options.periodPs * options.dutyCycle));
    this.lowPs = Math.max(1, Math.round(options.periodPs) - this.highPs);
    this.delayPs = Math.max(0, Math.round(options.delayPs));
    this.startHigh = options.startHigh;
  }

  initialize(kernel: DigitalKernel): void {
    this.level = this.startHigh ? H : L;
    kernel.scheduleTransport(this.driver, this.level, 0);
    this.nextTogglePs = kernel.timePs + this.delayPs + (this.startHigh ? this.highPs : this.lowPs);
    kernel.scheduleWake(this, this.nextTogglePs);
  }

  evaluate(kernel: DigitalKernel): void {
    if (kernel.timePs < this.nextTogglePs) return; // kenar zamanı henüz gelmedi
    this.level = this.level === H ? L : H;
    kernel.scheduleTransport(this.driver, this.level, 0);
    this.nextTogglePs = kernel.timePs + (this.level === H ? this.highPs : this.lowPs);
    kernel.scheduleWake(this, this.nextTogglePs);
  }

  describe(): Record<string, string | number | boolean> {
    return { level: this.level === H ? 'H' : 'L' };
  }
}
/** Sabit veya etkileşimli mantık girişi (anahtar, sabit seviye, çekme direnci). */
export class LogicInput implements DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[] = [];
  private readonly driver: number;
  private value: LogicValue;

  constructor(id: string, componentId: string, driver: number, value: LogicValue) {
    this.id = id;
    this.componentId = componentId;
    this.driver = driver;
    this.value = value;
  }

  initialize(kernel: DigitalKernel): void {
    kernel.schedule(this.driver, this.value, 0);
  }

  evaluate(): void {
    /* girişi yok */
  }

  /** Değeri hemen (geçerli kernel zamanında) değiştirir. */
  set(kernel: DigitalKernel, value: LogicValue): void {
    this.value = value;
    kernel.scheduleTransport(this.driver, value, 0);
  }

  /** Değeri mutlak bir zamanda değiştirir. */
  setAt(kernel: DigitalKernel, value: LogicValue, timePs: number): void {
    this.value = value;
    kernel.scheduleAt(this.driver, value, timePs);
  }

  describe(): Record<string, string | number | boolean> {
    return { level: this.value === H ? 'H' : this.value === L ? 'L' : this.value === Z ? 'Z' : 'X' };
  }
}

/** Mantık değerini simgeye çevirir. */
export function logicSymbol(value: number): 'L' | 'H' | 'X' | 'Z' {
  return value === L ? 'L' : value === H ? 'H' : value === Z ? 'Z' : 'X';
}

/** Metin / sayı / mantıksal değeri mantık seviyesine çevirir. */
export function parseLogicLevel(value: unknown, fallback: LogicValue = X): LogicValue {
  if (value === true || value === 1 || value === 'H' || value === 'h' || value === 'high' || value === '1') return H;
  if (value === false || value === 0 || value === 'L' || value === 'l' || value === 'low' || value === '0') return L;
  if (value === 'Z' || value === 'z') return Z;
  if (value === 'X' || value === 'x' || value === 'unknown') return X;
  return fallback;
}
