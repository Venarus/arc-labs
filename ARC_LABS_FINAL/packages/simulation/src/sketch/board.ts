/**
 * Kart: şemadaki bacaklar ile sanal makinede çalışan program arasındaki köprü.
 *
 * Program devreden bağımsız, hızlı bir döngüde çalışır; devre ise yalnızca olay olduğunda çözülür. İkisini
 * her komutta eşitlemek (saniyede milyonlarca uyanma) canlı simülasyonu durma noktasına getirirdi. Bu yüzden
 * program kısa bir pencere kadar (en çok birkaç ms) ÖNDEN çalıştırılır:
 *
 *   - Çıkışlar kendi anlarına (ps) sıralanır; kenarların zamanı pencereden etkilenmez.
 *   - Girişlerin pencere boyunca değişmeyeceği varsayılır. Varsayım tutmazsa (okunan bacak ya da kesme
 *     bacağı değişirse) makine pencerenin başındaki kopyaya döner ve değişim anına kadar yeniden çalışır.
 *   - Geri alınamayacak işler (çıkış değiştirmek, seri kapıya yazmak) varsayıma dayalı bir okumadan sonra
 *     geliyorsa program, devre o ana ulaşana kadar bekler.
 *
 * Sonuç, her komutta eşitlenen bir benzetimle aynıdır; bekleme döngüleri yine de hızlı geçer.
 */

import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type { ChipBehavior, ChipIo, ChipState } from '../digital/chipDevice.ts';
import { WaveformBudget } from '../digital/buses.ts';
import type { AnalogPort } from '../digital/ports.ts';
import type { EdgeQueue } from '../digital/waveforms.ts';
import { compileSketch } from './compile.ts';
import type { SketchTarget } from './compile.ts';
import { SketchErrors } from './compiler.ts';
import { analogPinNumber, pinNumber } from './profiles.ts';
import type { BoardProfile, McuFamily } from './profiles.ts';
import { Pending, SketchFault } from './runtime.ts';
import type { Wait } from './runtime.ts';
import { SerialLine } from './serial.ts';
import { SketchDebugger } from './debugger.ts';
import type { ProgramDebugger } from './debugger.ts';
import { createPython, isPython, PythonDebugger, PythonMachine } from '../python/index.ts';
import type { VirtualNetwork } from './network.ts';
import { Machine } from './vm.ts';
import type { Snapshot } from './vm.ts';
import { SpiBus, WireBus } from './wires.ts';

const L = LOGIC_LOW;
const H = LOGIC_HIGH;
const Z = LOGIC_HIGH_Z;

const US = 1_000_000;
const MIN_WINDOW = 50 * US;
const MAX_WINDOW = 5000 * US;
/** Analog okumada devrenin gerisinde kalınabilecek süre. */
const MIN_SLACK = 100 * US;
const MAX_SLACK = 1000 * US;
/** Veri yolu işlemi devreden en çok bu kadar önde yapılabilir. */
const BUS_SLACK = 200 * US;

export const INPUT = 0;
export const OUTPUT = 1;
export const INPUT_PULLUP = 2;
export const INPUT_PULLDOWN = 3;
export const OPEN_DRAIN = 4;

/** Kesme kipleri (Arduino sabitleri). */
const ON_CHANGE = 1;
const ON_FALL = 2;
const ON_RISE = 3;

interface Wave {
  period: number;
  high: number;
  /** Dalganın biteceği an. */
  until: number;
}

export class BoardPin {
  readonly id: string;
  readonly number: number;
  /** Kartın dışına çıkmayan bacak (ör. karttaki LED). */
  readonly virtual: boolean;
  readonly connected: boolean;
  /** Seviyesi dışarıdan değişebilir: devreye bağlı ya da karttaki kullanıcı düğmesinin bacağı. */
  watched: boolean;
  readonly net: number;
  sense: (() => number) | null = null;
  dac: AnalogPort | null = null;
  mode: number = INPUT;
  latch = false;
  driven: LogicValue = Z;
  pulled: false | 'up' | 'down' = false;
  /** Devrede en son görülen seviye. */
  seen: 0 | 1 = 0;
  /** Programın bu bacağı okuduğu son an. */
  readAt = 0;
  interrupt: { mode: number; run: (at: number) => void } | null = null;
  /** Kenarları anında duymak isteyen kitaplıklar (seri alıcı, kızılötesi çözücü). */
  listener: ((level: 0 | 1, at: number) => void) | null = null;
  wave: Wave | null = null;
  /** Kuyruğa alınmış son kenarın anı. */
  busyUntil = 0;
  slack = MIN_SLACK;
  lastCode = -1;

  constructor(id: string, number: number, io: ChipIo | null) {
    this.id = id;
    this.number = number;
    this.virtual = io === null;
    this.connected = io?.connected(id) ?? false;
    this.watched = this.connected;
    this.net = io?.net(id) ?? -1;
  }

  /** Çıkışın görünen seviyesi: PWM'de doluluk oranı (0…1). */
  get level(): number {
    if (this.wave !== null) return this.wave.high / this.wave.period;
    return this.mode === OUTPUT && this.latch ? 1 : 0;
  }
}

/** SPI ekranına giden bir bölüm: komut ya da veri baytları. */
export interface Packet {
  readonly bytes: Uint8Array;
  readonly data: boolean;
}

interface Action {
  readonly at: number;
  readonly run: (at: number) => void;
  /** Program bu ana kadar durdurulmalıdır (zamanlayıcı kesmesi). */
  readonly callback: boolean;
}

/** Düzenli çağrılan işlev (TimerOne, Ticker). */
export interface Repeater {
  period: number;
  active: boolean;
}

export class SketchBoard implements ChipBehavior {
  readonly io: ChipIo;
  readonly profile: BoardProfile;
  readonly family: McuFamily;
  readonly pins = new Map<number, BoardPin>();
  readonly lines: SerialLine[];
  readonly wires: WireBus[];
  readonly spi: SpiBus;
  readonly eeprom: Uint8Array;
  readonly budget = new WaveformBudget();
  /** Kitaplıkların kart başına tuttuğu nesneler (karta sıfırlama gelince silinir). */
  readonly extras = new Map<string, unknown>();
  /** Uygulamanın son bildirdiği ağ koşulları; kart sıfırlanınca da geçerlidir (bkz. network.ts). */
  air = '';
  /** Yazılımla kurulan seri kapılar (bacak çifti başına bir tane). */
  private readonly software = new Map<string, SerialLine>();
  readonly queue: EdgeQueue;
  private readonly machine: Machine | PythonMachine | null;
  private readonly debug: ProgramDebugger | null;
  /** Kopya alınırken program bir durma noktasını geçmek üzereydi. */
  private baseLeaves = false;
  private readonly error: string | null;
  private readonly inputs: BoardPin[];
  private readonly aref: (() => number) | null;
  private readonly maxOps: number;

  private actions: Action[] = [];
  private masked: BoardPin[] = [];
  private base: Snapshot | null = null;
  private needsBase = false;
  private guessed = false;
  private reads = 0;
  private window = MIN_WINDOW;
  /** Devreye gönderilmiş en geç çıkış anı. */
  private horizon = 0;
  /** Bağlı kesme sayısı; varken her pencerenin başında kopya alınır. */
  private interrupts = 0;
  private wakeAtPs = -1;
  private held = false;
  private stopped = false;
  private readBits: number;
  private writeBits = 8;
  private pwmHz: number;
  /** İlk PWM bacağının yükseldiği an, dönem uzunluğuna göre: sonrakiler ona eş zamanlı başlar. */
  private readonly pwmOrigins = new Map<number, number>();
  private pinPwmHz = new Map<number, number>();
  private reference = 0;

  constructor(io: ChipIo, profile: BoardProfile, target: SketchTarget) {
    this.io = io;
    this.profile = profile;
    this.family = profile.family;
    this.readBits = this.family.readBits;
    this.pwmHz = this.family.pwmHz;
    this.eeprom = new Uint8Array(this.family.eepromBytes).fill(0xff);
    this.queue = { scheduleAt: (driver, value, timePs) => this.edgeAt(this.pin(driver), value, timePs) };
    for (const pin of profile.pins) this.pins.set(pin.number, new BoardPin(pin.id, pin.number, io));
    const hidden = [profile.led, ...(profile.spi ?? []), ...profile.i2c.flat(), ...profile.analog, ...profile.uarts.flatMap((uart) => [uart.rx, uart.tx])];
    const named = Object.values(profile.names).map((value) => pinNumber(profile, value));
    for (const number of [...hidden, ...named, ...Object.values(profile.ports).flat()]) {
      if (number >= 0 && !this.pins.has(number)) this.pins.set(number, new BoardPin(`#${number}`, number, null));
    }
    for (const number of profile.analog) {
      const pin = this.pins.get(number) as BoardPin;
      if (pin.connected) pin.sense = io.sense(pin.id);
    }
    for (const number of profile.dac) {
      const pin = this.pins.get(number) as BoardPin;
      if (pin.connected) pin.dac = io.source(pin.id, { resistance: 200 });
    }
    this.aref = io.connected('aref') || io.connected('AREF') ? io.sense(io.connected('aref') ? 'aref' : 'AREF') : null;
    const button = this.pins.get(profile.button);
    if (button !== undefined) button.watched = true;
    this.inputs = [...this.pins.values()].filter((pin) => pin.watched);
    this.lines = profile.uarts.map((uart) => new SerialLine(this, uart.name, uart.rx, uart.tx));
    this.wires = (profile.i2c.length > 0 ? profile.i2c : [[-1, -1] as const]).map(([sda, scl]) => new WireBus(this, sda, scl));
    this.spi = new SpiBus(this, profile.spi ?? [-1, -1, -1, -1]);
    this.maxOps = (io.kernel.limits.maxMcuCycles ?? 2e9) / 4;

    const source = io.text('sketch');
    let machine: Machine | PythonMachine | null = null;
    let error: string | null = null;
    if (source.trim() === '') {
      io.report('MCU_FIRMWARE_MISSING', { componentId: io.componentId });
    } else {
      try {
        if (isPython(source)) machine = createPython(source, this);
        else {
          const program = compileSketch(source, target);
          machine = new Machine(program.compiled, { natives: program.natives, opPs: this.family.opPs, divideOps: this.family.divideOps });
          machine.host = this;
        }
      } catch (problem) {
        if (!(problem instanceof SketchErrors)) throw problem;
        error = problem.errors.map((entry) => entry.text).join('\n');
        io.report('MCU_SKETCH_INVALID', { componentId: io.componentId, detail: problem.errors[0]?.text ?? '' });
      }
    }
    this.machine = machine;
    this.debug = machine === null ? null : machine instanceof PythonMachine ? new PythonDebugger(machine) : new SketchDebugger(machine);
    this.error = error;
  }

  /** Çalışan makine (yalnızca yerli işlevlerden çağrılır). Python makinesi de saat, bekleme ve kopya için aynı yüzü taşır. */
  get vm(): Machine {
    return this.machine as unknown as Machine;
  }

  /** Program şu anda çalışıyor (veri yolunda yanıt verebilir). */
  get alive(): boolean {
    return this.machine !== null && this.machine.fault === null && this.io.powered && !this.held && !this.stopped;
  }

  /** Dışarıdan çağrılan bir işlevden sonra sonuçların yenilenmesini sağlar. */
  touch(): void {
    this.io.touch();
    this.wake(this.io.timePs + 1);
  }

  /* ------------------------------ yaşam döngüsü ------------------------------ */

  reset(): void {
    const now = this.io.timePs;
    const start = Math.max(now, Math.ceil(this.horizon));
    this.actions = [];
    this.masked = [];
    this.base = null;
    this.guessed = false;
    this.needsBase = false;
    this.interrupts = 0;
    this.window = MIN_WINDOW;
    this.wakeAtPs = -1;
    this.stopped = false;
    this.readBits = this.family.readBits;
    this.writeBits = 8;
    this.pwmHz = this.family.pwmHz;
    this.pinPwmHz.clear();
    this.pwmOrigins.clear();
    this.reference = 0;
    this.extras.clear();
    for (const pin of this.pins.values()) {
      pin.mode = INPUT;
      pin.latch = false;
      pin.interrupt = null;
      pin.listener = null;
      pin.wave = null;
      pin.readAt = 0;
      pin.busyUntil = 0;
      pin.slack = MIN_SLACK;
      pin.dac?.set(null);
      if (!pin.connected || (pin.driven === Z && pin.pulled === false && start === now)) continue;
      for (const at of start > now ? [now, start] : [now]) {
        this.io.setAt(pin.id, Z, at);
        if (pin.pulled !== false) this.io.pull(pin.id, false, at);
      }
      pin.driven = Z;
      pin.pulled = false;
    }
    for (const line of this.lines) line.reset();
    for (const line of this.software.values()) line.reset();
    for (const wire of this.wires) wire.reset();
    this.spi.reset();
    this.machine?.reset(start);
    this.debug?.reset();
    // MicroPython komut satırı (REPL) seri kapıyı açılışta kendisi açar.
    if (this.machine instanceof PythonMachine) this.lines[0]?.begin(115_200);
  }

  step(): void {
    const machine = this.machine;
    if (machine === null) return;
    const now = this.io.timePs;
    if (this.io.settling) {
      for (const pin of this.inputs) pin.seen = this.levelOf(pin);
      this.wake(now + 1);
      return;
    }
    const held = this.io.flag('resetPressed') || this.resetPinActive();
    if (held !== this.held) {
      this.held = held;
      this.reset();
      for (const pin of this.inputs) pin.seen = this.levelOf(pin);
    }
    if (held) return;
    if (this.debug?.halted === true) this.holdClock(now);
    const debug = this.io.take('debug');
    if (debug !== '') this.debug?.take(debug);
    this.lines[0]?.type(this.io.take('serialInput'));
    const air = this.io.take('airwaves');
    if (air !== '') this.air = air;
    (this.extras.get('network') as VirtualNetwork | undefined)?.take(this.io.take('webRequest'), air);
    while (this.actions.length > 0 && (this.actions[0] as Action).at <= now) {
      const action = this.actions.shift() as Action;
      action.run(action.at);
    }
    this.readInputs(now);
    this.advance(now);
    this.arm(now);
  }

  private resetPinActive(): boolean {
    const id = this.profile.reset;
    if (id === null || !this.io.connected(id)) return false;
    return this.profile.resetActiveHigh ? this.io.high(id) : this.io.low(id);
  }

  private levelOf(pin: BoardPin): 0 | 1 {
    // Karttaki kullanıcı düğmesi: bacak devreye bağlıysa seviyeyi devre belirler (bkz. library/boards.ts).
    if (!pin.connected) return this.io.flag('buttonPressed') ? 0 : 1;
    const level = this.io.get(pin.id);
    return level === H ? 1 : level === L ? 0 : pin.seen;
  }

  private wake(at: number): void {
    const now = this.io.timePs;
    if (!Number.isFinite(at)) return;
    const next = Math.max(now + 1, Math.ceil(at));
    if (this.wakeAtPs > now && this.wakeAtPs <= next) return;
    this.wakeAtPs = next;
    this.io.wakeAt(next);
  }

  private arm(now: number): void {
    const vm = this.vm;
    let next = this.actions[0]?.at ?? Number.POSITIVE_INFINITY;
    if (vm.fault === null && !this.stopped && this.debug?.halted !== true) {
      const wait = vm.waiting;
      if (wait === null) next = Math.min(next, vm.time);
      else if (now < vm.time && wait.pin !== undefined) next = Math.min(next, vm.time);
      else next = Math.min(next, Math.max(wait.until, now < vm.time ? vm.time : 0));
    }
    this.wake(next);
  }

  /* ------------------------------ program akışı ------------------------------ */

  /** Verilen anda bir iş yapar. `callback` işleri programı o anda keser. */
  later(at: number, run: (at: number) => void, callback = false): void {
    const action: Action = { at: Math.max(this.io.timePs, Math.ceil(at)), run, callback };
    let index = this.actions.length;
    while (index > 0 && (this.actions[index - 1] as Action).at > action.at) index--;
    this.actions.splice(index, 0, action);
  }

  /** Düzenli çağrı kurar; program her çağrıda kesilir. */
  every(repeater: Repeater, run: (at: number) => void): void {
    const tick = (at: number): void => {
      if (!repeater.active) return;
      this.preempt(at);
      run(at);
      if (repeater.active) this.later(at + repeater.period, tick, true);
    };
    this.later(this.vm.time + repeater.period, tick, true);
  }

  private nextCallback(): number {
    for (const action of this.actions) if (action.callback) return action.at;
    return Number.POSITIVE_INFINITY;
  }

  /** Program verilen anın ilerisindeyse ve kopyası varsa o ana geri sarar. */
  preempt(at: number): void {
    const vm = this.vm;
    if (this.base === null || vm.time <= at) return;
    vm.restore(this.base);
    this.debug?.rewound(this.baseLeaves);
    this.base = null;
    this.guessed = false;
    if (vm.waiting === null && vm.time < at) this.debug?.run(at);
  }

  private readInputs(now: number): void {
    let changed: BoardPin[] | null = null;
    for (const pin of this.inputs) if (this.levelOf(pin) !== pin.seen) (changed ??= []).push(pin);
    if (changed === null) return;
    if (this.vm.time > now && this.base !== null && changed.some((pin) => pin.interrupt !== null || pin.readAt > now)) {
      this.preempt(now);
      this.window = Math.max(MIN_WINDOW, this.window / 4);
    }
    for (const pin of changed) pin.seen = pin.seen === 1 ? 0 : 1;
    for (const pin of changed) {
      pin.listener?.(pin.seen, now);
      const interrupt = pin.interrupt;
      if (interrupt === null) continue;
      const fires = interrupt.mode === ON_CHANGE || (pin.seen === 1 ? interrupt.mode === ON_RISE : interrupt.mode === ON_FALL || interrupt.mode === 0);
      if (!fires) continue;
      if (this.vm.masked) {
        if (!this.masked.includes(pin)) this.masked.push(pin);
      } else interrupt.run(now);
    }
  }

  /** Duran çekirdeğin sayaçları da durur: millis() devam edince kaldığı yerden sürer. */
  private holdClock(now: number): void {
    const { vm } = this;
    if (vm.time >= now) return;
    vm.epoch += now - vm.time;
    vm.time = now;
  }

  private advance(now: number): void {
    const vm = this.vm;
    /** Bekleme şu anda bitti: program devrenin önünde olsa da bir pencere daha çalışır. */
    let resumed = false;
    while (!this.stopped) {
      if (vm.fault !== null) {
        this.io.report('MCU_SKETCH_FAULT', { componentId: this.io.componentId, detail: vm.fault.text });
        return;
      }
      if (this.debug?.halted === true) {
        this.holdClock(now);
        return;
      }
      const wait = vm.waiting;
      if (wait !== null) {
        if (now < vm.time) return;
        const met = wait.pin !== undefined && this.level(wait.pin) === wait.level;
        if (!met && now < wait.until) return;
        vm.time = Math.max(vm.time, met ? now : Math.ceil(wait.until));
        this.base = null;
        this.guessed = false;
        vm.resume(met);
        resumed = true;
        continue;
      }
      if (vm.time > now && !resumed) return;
      const limit = Math.min(now + this.window, this.nextCallback());
      if (vm.time >= limit) return;
      if (this.needsBase || this.interrupts > 0) {
        this.base = vm.snapshot();
        this.baseLeaves = this.debug?.leaves ?? false;
        this.guessed = false;
      }
      this.reads = 0;
      this.debug?.run(limit);
      // Aynı anda ikinci bir pencere açılmaz: kopyanın anı devrenin önüne geçer, geri sarılamazdı.
      resumed = false;
      if (this.reads === 0) this.needsBase = false;
      if (vm.waiting === null) this.window = Math.min(this.listening ? 2000 * US : MAX_WINDOW, this.window * 2);
      if (vm.executed > this.maxOps) {
        this.stopped = true;
        this.io.report('MCU_CYCLE_LIMIT', { componentId: this.io.componentId, max: this.maxOps * 4 });
      }
    }
  }

  /** Bacaklara bağlı açık bir seri kapı var. */
  private get listening(): boolean {
    for (const line of this.lines) if (line.wired) return true;
    for (const line of this.software.values()) if (line.wired) return true;
    return false;
  }

  /** SoftwareSerial kapısı; aynı bacaklar için aynı nesne döner. */
  softSerial(rx: number, tx: number): SerialLine {
    const key = `${rx},${tx}`;
    let line = this.software.get(key);
    if (line === undefined) {
      line = new SerialLine(this, 'SoftwareSerial', rx, tx);
      this.software.set(key, line);
    }
    return line;
  }

  /* ------------------------------ eşitleme ------------------------------ */

  /** Program devrenin önündeyse o ana kadar bekler, sonra `work`ü yapar. */
  exactly<T>(work: () => T): T | Pending {
    const vm = this.vm;
    if (vm.inInterrupt || vm.time <= this.io.timePs) return work();
    return new Pending({ until: vm.time }, work);
  }

  /** Geri alınamayacak iş: varsayıma dayalı okumalar doğrulanmadan yapılmaz. */
  commit<T>(work: () => T): T | Pending {
    const vm = this.vm;
    if (vm.inInterrupt || vm.time <= this.io.timePs) return this.settle(work);
    if ((this.base !== null && this.guessed) || this.interrupts > 0) return new Pending({ until: vm.time }, () => this.settle(work));
    return this.settle(work);
  }

  private settle<T>(work: () => T): T | Pending {
    const vm = this.vm;
    this.base = null;
    this.guessed = false;
    const value = work();
    // Kesme beklenirken her kalıcı işten sonra yeni bir kopya alınmalıdır.
    if (this.interrupts > 0 && !vm.inInterrupt && !(value instanceof Pending)) return new Pending({ until: vm.time }, () => value);
    return value;
  }

  /** Veri yolu işlemi: karşı taraf devrenin şu anki durumunu görür. */
  sync<T>(work: () => T): T | Pending {
    const vm = this.vm;
    const now = this.io.timePs;
    if (vm.inInterrupt || vm.time <= now) return this.settle(work);
    if (this.horizon > now || this.guessed || this.interrupts > 0 || vm.time - now > BUS_SLACK) {
      return new Pending({ until: vm.time }, () => this.settle(work));
    }
    return this.settle(work);
  }

  /** Kesme kaynağı ekler/çıkarır (kopya alma ihtiyacını belirler). */
  holdInterrupts(change: 1 | -1): void {
    this.interrupts = Math.max(0, this.interrupts + change);
  }

  /** Programın bir işlevini şu anda, kesme gibi çağırır. */
  invoke(target: number, args: readonly number[], at: number): number {
    if (target === 0) return 0;
    return this.vm.call(target, args, at);
  }

  /* ------------------------------ bacaklar ------------------------------ */

  pin(number: number): BoardPin {
    const pin = this.pins.get(pinNumber(this.profile, number));
    if (pin !== undefined) return pin;
    throw new SketchFault(`${this.profile.tr}: ${number} numaralı bacak yok.`);
  }

  /** Kullanılmayan bacak yerine yazılan −1 / 255 için null. */
  optionalPin(number: number): BoardPin | null {
    return number < 0 || number === 255 ? null : this.pin(number);
  }

  /** Beklenen bacağın seviyesi (bağlı değilse çekme direncinin değeri). */
  level(number: number): 0 | 1 {
    const pin = this.pin(number);
    if (pin.mode === OUTPUT) return pin.latch ? 1 : 0;
    if (!pin.watched) return pin.mode === INPUT_PULLUP ? 1 : 0;
    return pin.seen;
  }

  /** Bir ya da birkaç bacağı aynı anda okur. */
  observe<T>(pins: readonly BoardPin[], value: () => T): T | Pending {
    const vm = this.vm;
    if (vm.inInterrupt || vm.time <= this.io.timePs || !pins.some((pin) => pin.watched && pin.mode !== OUTPUT)) return value();
    if (this.base === null) {
      this.needsBase = true;
      this.reads++;
      return new Pending({ until: vm.time }, value);
    }
    this.guessed = true;
    this.reads++;
    for (const pin of pins) pin.readAt = vm.time;
    return value();
  }

  digitalRead(number: number): number | Pending {
    const pin = this.optionalPin(number);
    this.vm.time += this.family.ioPs;
    if (pin === null) return 0;
    return this.observe([pin], () => this.level(number));
  }

  /** Çıkışın en erken değişebileceği an. */
  private outputTime(pin: BoardPin): number {
    return Math.max(this.io.timePs, Math.ceil(this.vm.time), pin.busyUntil);
  }

  /** Kalıcı bir işin içinden bacağın kipini ve mandalını değiştirir (seri kapı, I²C, SPI kurulumu). */
  assign(pin: BoardPin, mode: number, latch: boolean): void {
    this.endWave(pin);
    pin.dac?.set(null);
    pin.mode = mode;
    pin.latch = latch;
    this.apply(pin);
  }

  /** Bacağı, kip ve mandalın gerektirdiği duruma getirir. */
  private apply(pin: BoardPin): void {
    const drive = pin.mode === OUTPUT ? (pin.latch ? H : L) : pin.mode === OPEN_DRAIN ? (pin.latch ? Z : L) : Z;
    const pull = pin.mode === INPUT_PULLUP ? 'up' : pin.mode === INPUT_PULLDOWN ? 'down' : false;
    if (!pin.connected) return;
    const at = this.outputTime(pin);
    if (drive !== pin.driven) this.edgeAt(pin, drive, at);
    if (pull !== pin.pulled) {
      this.io.pull(pin.id, pull, at);
      pin.pulled = pull;
      this.horizon = Math.max(this.horizon, at);
    }
  }

  /** Kenarı verilen ana sıralar. */
  edgeAt(pin: BoardPin, value: LogicValue, at: number): void {
    pin.driven = value;
    if (!pin.connected) return;
    this.io.setAt(pin.id, value, at);
    pin.busyUntil = Math.max(pin.busyUntil, at);
    this.horizon = Math.max(this.horizon, at);
  }

  private endWave(pin: BoardPin): boolean {
    if (pin.wave === null) return false;
    pin.wave.until = Math.min(pin.wave.until, this.vm.time);
    pin.wave = null;
    return true;
  }

  /** Çıkış mandalını ya da kipi değiştirir. */
  drive(pin: BoardPin, mode: number, latch: boolean): unknown {
    if (pin.wave === null && pin.mode === mode && pin.latch === latch && pin.dac === null) return 0;
    return this.commit(() => {
      const waved = this.endWave(pin);
      pin.dac?.set(null);
      pin.mode = mode;
      pin.latch = latch;
      if (waved && pin.connected) {
        // Dalganın son kenarları kendi anlarında oluşur; yeni seviye onlardan sonra kesindir.
        this.later(this.outputTime(pin), () => {
          if (pin.wave === null) this.settleLevel(pin);
        });
      } else this.apply(pin);
      return 0;
    });
  }

  private settleLevel(pin: BoardPin): void {
    const drive = pin.mode === OUTPUT ? (pin.latch ? H : L) : pin.mode === OPEN_DRAIN ? (pin.latch ? Z : L) : Z;
    this.edgeAt(pin, drive, Math.max(this.io.timePs, pin.busyUntil));
    const pull = pin.mode === INPUT_PULLUP ? 'up' : pin.mode === INPUT_PULLDOWN ? 'down' : false;
    if (pull !== pin.pulled) this.io.pull(pin.id, pull, this.io.timePs);
    pin.pulled = pull;
  }

  pinMode(number: number, mode: number): unknown {
    const pin = this.optionalPin(number);
    this.vm.time += this.family.ioPs;
    if (pin === null) return 0;
    if (mode < INPUT || mode > OPEN_DRAIN) throw new SketchFault(`pinMode: ${mode} geçerli bir kip değil (INPUT, OUTPUT, INPUT_PULLUP).`);
    if (mode === OUTPUT && this.profile.inputOnly.has(pin.number)) throw new SketchFault(`${pin.id.toUpperCase()} yalnızca giriş olarak kullanılabilir.`);
    const latch = mode === INPUT_PULLUP || mode === OPEN_DRAIN ? true : mode === INPUT ? false : pin.latch;
    return this.drive(pin, mode, latch);
  }

  digitalWrite(number: number, value: number): unknown {
    const pin = this.optionalPin(number);
    this.vm.time += this.family.ioPs;
    if (pin === null) return 0;
    return this.put(pin, value !== 0);
  }

  /** Mandalı yazar; AVR'de giriş bacağına yazmak çekme direncini açar/kapar. */
  put(pin: BoardPin, latch: boolean): unknown {
    let mode = pin.mode;
    if (this.family.avr && (mode === INPUT || mode === INPUT_PULLUP)) mode = latch ? INPUT_PULLUP : INPUT;
    return this.drive(pin, mode, latch);
  }

  /**
   * Kare dalga başlatır (PWM, tone, servo). Süreler ps. `shared`: dalga donanım PWM'idir; aynı hızdaki PWM
   * bacakları birlikte yükselir (Uno'da 5 ve 6. bacaklar aynı sayaçtandır).
   */
  wave(pin: BoardPin, period: number, high: number, until = Number.POSITIVE_INFINITY, shared = false): unknown {
    const running = pin.wave;
    if (running !== null && running.period === period && running.high === high && running.until === until) return 0;
    return this.commit(() => {
      if (running !== null && running === pin.wave && running.period === period && pin.connected) {
        running.high = high;
        running.until = until;
        return 0;
      }
      this.endWave(pin);
      pin.mode = OUTPUT;
      pin.latch = false;
      const wave: Wave = { period, high, until };
      pin.wave = wave;
      if (!pin.connected) {
        if (Number.isFinite(until)) this.later(until, () => this.finishWave(pin, wave));
        return 0;
      }
      const rise = (at: number): void => {
        if (at >= wave.until) {
          this.finishWave(pin, wave);
          return;
        }
        if (wave.high > 0) this.edgeAt(pin, H, Math.max(this.io.timePs, at));
        if (wave.high < wave.period) {
          this.later(at + wave.high, (fall) => {
            if (fall < wave.until) this.edgeAt(pin, L, Math.max(this.io.timePs, fall));
          });
        }
        this.later(at + wave.period, rise);
      };
      const first = this.outputTime(pin);
      const origin = shared ? this.pwmOrigins.get(period) : undefined;
      if (shared && origin === undefined) this.pwmOrigins.set(period, first);
      this.later(origin === undefined ? first : origin + Math.ceil((first - origin) / period) * period, rise);
      return 0;
    });
  }

  private finishWave(pin: BoardPin, wave: Wave): void {
    if (pin.wave !== wave) return;
    pin.wave = null;
    this.settleLevel(pin);
  }

  stopWave(pin: BoardPin): unknown {
    return pin.wave === null ? 0 : this.drive(pin, OUTPUT, false);
  }

  /**
   * Görüntü denetleyicileri için toplu aktarım: seçme ve veri/komut hatlarının değeri dizideki yongaya
   * doğrudan bildirilir. Hatta dizine kayıtlı birim yoksa ya da izleniyorsa yanlış döner; kitaplık o zaman
   * bacakları gerçekten oynatır.
   */
  sendDirect(sck: BoardPin, mosi: BoardPin, cs: BoardPin | null, dc: BoardPin | null, bytes: Uint8Array, data: boolean, bitPs: number): boolean | Pending {
    return this.sendPackets(sck, mosi, cs, dc, [{ bytes, data }], bitPs);
  }

  /** Ard arda gelen komut ve veri bölümlerini tek aktarımda verir. */
  sendPackets(sck: BoardPin, mosi: BoardPin, cs: BoardPin | null, dc: BoardPin | null, packets: readonly Packet[], bitPs: number): boolean | Pending {
    const { io } = this;
    const nets = { cs: cs?.net ?? -1, dc: dc?.net ?? -1 };
    const find = () => io.buses.spiDirect(sck.net, mosi.net, nets);
    if (!sck.connected || !mosi.connected || find() === null) return false;
    return this.sync(() => {
      const endpoint = find();
      if (endpoint === null) return false;
      for (const { bytes, data } of packets) {
        endpoint.send?.(bytes, data);
        this.vm.time += 8 * bytes.length * bitPs;
      }
      return true;
    }) as boolean | Pending;
  }

  /* ------------------------------ PWM ve analog ------------------------------ */

  setPwm(settings: { bits?: number; hz?: number; pin?: number }): number {
    if (settings.bits !== undefined) this.writeBits = settings.bits;
    if (settings.hz !== undefined && settings.hz > 0) {
      if (settings.pin === undefined) this.pwmHz = settings.hz;
      else this.pinPwmHz.set(settings.pin, settings.hz);
    }
    return 0;
  }

  analogWrite(number: number, value: number, bits = this.writeBits, hz?: number): unknown {
    const pin = this.optionalPin(number);
    this.vm.time += 2 * this.family.ioPs;
    if (pin === null) return 0;
    const full = 2 ** bits - 1;
    const code = Math.max(0, Math.min(full, value));
    if (pin.dac !== null) {
      return this.commit(() => {
        pin.mode = OUTPUT;
        const volts = (code / (full + 1)) * this.supply();
        const port = pin.dac as AnalogPort;
        this.later(this.outputTime(pin), () => port.set(volts));
        return 0;
      });
    }
    // Donanım PWM'i olmayan AVR bacağında analogWrite, değere göre LOW ya da HIGH yazar.
    if (!this.profile.pwm.has(pin.number)) return this.drive(pin, OUTPUT, code > full / 2);
    if (code === 0) return this.drive(pin, OUTPUT, false);
    if (code === full) return this.drive(pin, OUTPUT, true);
    // 5 ve 6. bacaklar Timer0'ın hızlı PWM'idir (256 basamak), ötekiler faz doğru PWM (510 basamak): 976,6 ve 490,2 Hz.
    const fast = this.family.avr && (number === 5 || number === 6) && this.pwmHz === this.family.pwmHz ? 510 / 256 : 1;
    const period = Math.round(1e12 / (hz ?? this.pinPwmHz.get(number) ?? this.pwmHz * fast));
    return this.wave(pin, period, Math.round((period * code) / (full + 1)), Number.POSITIVE_INFINITY, true);
  }

  private supply(): number {
    return this.io.supply();
  }

  setReadBits(bits: number): number {
    this.readBits = Math.max(1, Math.min(16, bits));
    return 0;
  }

  /** analogReference() seçimi: 0 öntanımlı, −1 dış (AREF), pozitif değer mV. */
  setReference(choice: number): number {
    this.reference = choice;
    return 0;
  }

  private fullScale(): number {
    if (this.reference > 0) return this.reference / 1000;
    if (this.reference < 0 && this.aref !== null) return Math.max(0.1, this.aref());
    return this.family.adcReference === 'supply' ? this.supply() : this.family.adcReference;
  }

  analogPin(number: number): BoardPin {
    const channel = analogPinNumber(this.profile, number);
    if (channel === undefined) {
      throw new SketchFault(`analogRead: ${number} numaralı bacakta analog giriş yok${this.profile.analog.length === 0 ? ' (bu denetleyicinin analog girişi yoktur)' : ''}.`);
    }
    return this.pin(channel);
  }

  /** Bacak gerilimi (V); bağlı değilse NaN. */
  volts(pin: BoardPin): number {
    return pin.sense === null ? Number.NaN : pin.sense();
  }

  analogRead(number: number): number | Pending {
    const pin = this.analogPin(number);
    const vm = this.vm;
    vm.time += this.family.adcPs;
    const convert = (): number => {
      const steps = 2 ** this.family.adcBits;
      let volts = this.volts(pin);
      // Boştaki giriş: çevreden kaplanan gürültü (yinelenebilir sözde rastgele).
      if (Number.isNaN(volts)) volts = this.fullScale() * (0.3 + 0.2 * Math.sin(vm.time * 1.7e-9) + 0.1 * Math.sin(vm.time * 5.3e-8 + number));
      const code = Math.max(0, Math.min(steps - 1, Math.floor((volts / this.fullScale()) * steps)));
      pin.slack = Math.abs(code - pin.lastCode) <= 1 ? Math.min(MAX_SLACK, pin.slack * 2) : MIN_SLACK;
      pin.lastCode = code;
      const shift = this.readBits - this.family.adcBits;
      return shift >= 0 ? code * 2 ** shift : Math.floor(code / 2 ** -shift);
    };
    const now = this.io.timePs;
    if (vm.inInterrupt || vm.time <= now || (this.horizon <= now && vm.time - now <= pin.slack)) return convert();
    return new Pending({ until: vm.time }, convert);
  }

  /* ------------------------------ kesmeler ------------------------------ */

  /** attachInterrupt() numarasının bacağı. */
  interruptPin(number: number): BoardPin {
    if (this.profile.interrupts.length === 0) return this.pin(number);
    const pin = this.profile.interrupts[number];
    if (pin === undefined) {
      throw new SketchFault(
        `attachInterrupt: ${number} numaralı kesme yok. Kesme alabilen bacaklar: ${this.profile.interrupts.join(', ')}; ` +
          'attachInterrupt(digitalPinToInterrupt(bacak), …) yazın.',
      );
    }
    return this.pin(pin);
  }

  listen(pin: BoardPin, mode: number, run: ((at: number) => void) | null): unknown {
    return this.commit(() => {
      if (pin.interrupt !== null) this.holdInterrupts(-1);
      pin.interrupt = run === null ? null : { mode, run };
      if (run !== null) this.holdInterrupts(1);
      return 0;
    });
  }

  /** noInterrupts() / interrupts(). Bekleyen kesmeler açılınca çalışır. */
  mask(on: boolean): unknown {
    this.vm.masked = on;
    if (on || this.masked.length === 0) return 0;
    return this.commit(() => {
      const waiting = this.masked;
      this.masked = [];
      for (const pin of waiting) pin.interrupt?.run(Math.max(this.io.timePs, this.vm.time));
      return 0;
    });
  }

  /* ------------------------------ kapı yazmaçları ------------------------------ */

  /** Kapı bitlerinin bacakları (olmayan bit null). */
  port(index: number): (BoardPin | null)[] {
    const numbers = Object.values(this.profile.ports)[index] ?? [];
    return numbers.map((number) => (number < 0 ? null : (this.pins.get(number) ?? null)));
  }

  /* ------------------------------ sonuçlar ------------------------------ */

  describe(): ChipState {
    const line = this.lines[0];
    const led = this.pins.get(this.profile.led);
    const state: ChipState = {
      running: this.machine !== null && this.machine.fault === null && !this.held && !this.stopped,
      inReset: this.held,
    };
    const problem = this.error ?? this.machine?.fault?.text ?? null;
    if (problem !== null) state.programError = problem;
    if (led !== undefined) state.led = this.profile.ledActiveLow && led.mode === OUTPUT ? 1 - led.level : led.level;
    if (line !== undefined) Object.assign(state, line.describe());
    const debug = this.debug?.report() ?? null;
    if (debug !== null) state.debug = debug;
    const network = this.extras.get('network') as VirtualNetwork | undefined;
    if (network !== undefined) state.network = network.report();
    return state;
  }
}

/** Programı çalıştıran kart. */
export const boardOf = (vm: Machine): SketchBoard => vm.host as SketchBoard;

/** Bekleyen işlemin koşulu: verilen ana kadar bekle. */
export function until(at: number): Wait {
  return { until: at };
}
