/**
 * Yonga aygıtı: veri yolu, zamanlayıcı, analog uç ve iç belleği olan tümdevrelerin ortak gövdesi.
 *
 * Bir yonga modeli küçük bir "program" işlevidir. Program kurulumda bir kez çağrılır; analog uçlarını,
 * zamanlayıcılarını ve veri yolu birimlerini ister, kapanışında kendi durumunu tutar ve iki işlev döner:
 *
 *   program: (io) => {
 *     let count = 0;
 *     return {
 *       reset() { count = 0; },              // besleme geldiğinde (açılış sıfırlaması)
 *       step() {                             // giriş, zamanlayıcı ya da ayar değiştiğinde
 *         if (io.rose('clk')) count = (count + 1) & 15;
 *         io.setNum(['q0', 'q1', 'q2', 'q3'], count);
 *       },
 *     };
 *   }
 *
 * Bu sınıfın üstlendiği işler: besleme yokken çalışmamak, besleme gelince sıfırlamak, t = 0 yerleşmesinde
 * hiçbir geçişi kenar saymamak, dahili çekme dirençleri, açık akaç / üç durumlu çıkışlar, bağlanmamış
 * uçlar ve çıkış gecikmesi. Aynı program saf sayısal analizde ve karma sinyal analizinde çalışır.
 */

import type { DiagnosticCode } from '../diagnostics/codes.ts';
import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type { ComponentVisualState, ParameterMap } from '../shared/types.ts';
import type { LogicIo } from './behavioral.ts';
import type { DigitalBuildContext } from './buildContext.ts';
import { busesOf } from './buses.ts';
import type { Buses } from './buses.ts';
import { psToSeconds, secondsToPs } from './kernel.ts';
import type { DigitalDevice, DigitalKernel } from './kernel.ts';
import type { AnalogPort, AnalogPortOptions, ResistancePort, ResistancePortOptions } from './ports.ts';

const L = LOGIC_LOW;
const H = LOGIC_HIGH;
const X = LOGIC_UNKNOWN;
const Z = LOGIC_HIGH_Z;

export type ChipPinKind =
  | 'input'
  | 'output' // itme-çekme
  | 'tri-state'
  | 'open-drain'
  | 'io' // üç durumlu çift yönlü
  | 'open-drain-io' // açık akaçlı çift yönlü
  | 'analog';

/** Dahili çekme direnci: sabit yukarı/aşağı ya da programın açıp kapattığı yukarı çekme. */
export type ChipPull = 'up' | 'down' | 'switchable';

export interface ChipPin {
  readonly id: string;
  readonly kind: ChipPinKind;
  readonly pull?: ChipPull;
}

export type ChipState = Record<string, string | number | boolean>;

/** Tek atımlık zamanlayıcı; süre dolduğunda `step()` çağrılır ve `due()` bir kez true döner. */
export interface ChipTimer {
  /** Şu andan `seconds` sonrasına kurar (önceki kurulum iptal olur). */
  start(seconds: number): void;
  /** Son dolduğu andan `seconds` sonrasına kurar: yinelenen işlerde kayma birikmez. */
  again(seconds: number): void;
  stop(): void;
  /** Süre dolduysa true döner ve zamanlayıcıyı boşa alır. */
  due(): boolean;
  readonly active: boolean;
}

/** Aygıta eklenen veri yolu birimi: programın `step()` işlevinden önce çalışır. */
export interface ChipPart {
  reset?(): void;
  step?(): void;
}

/** Yonga programının gördüğü arayüz. */
export interface ChipIo extends LogicIo {
  readonly componentId: string;
  /** Simülasyon zamanı (s). */
  readonly now: number;
  /** Simülasyon zamanı (ps, tam sayı). */
  readonly timePs: number;
  /** t = 0 yerleşmesi sürüyor: zaman ilerlemez, kenar algılanmaz. */
  readonly settling: boolean;
  /** Besleme en düşük çalışma geriliminin üstünde mi. */
  readonly powered: boolean;
  readonly kernel: DigitalKernel;
  readonly buses: Buses;
  /** Besleme gerilimi (V). */
  supply(): number;
  /** Bacak devrede başka bir şeye bağlı mı. */
  connected(pin: string): boolean;
  /** Bacağın ağ kimliği; bağlı değilse -1. */
  net(pin: string): number;
  /** Çıkışı `seconds` gecikmeyle sürer (olağan `set` yonganın yayılım gecikmesini kullanır). */
  setAfter(pin: string, value: LogicValue | boolean, seconds: number): void;
  /** Çıkışı, zamanı önceden bilinen bir kenar olarak sırayla kuyruğa alır (mutlak ps). */
  setAt(pin: string, value: LogicValue | boolean, timePs: number): void;
  /**
   * Değiştirilebilir çekme direnci: true ya da 'up' yukarı, 'down' aşağı çeker, false kapatır.
   * `timePs` verilirse değişiklik o anda (mutlak) olur.
   */
  pull(pin: string, to: boolean | 'up' | 'down', timePs?: number): void;
  /** Bacak gerilimini (V, yonga toprağına göre) okuyan işlev; bağlı değilse NaN. Yalnızca kurulumda. */
  sense(pin: string): () => number;
  /** Denetimli gerilim çıkışı. Yalnızca kurulumda. */
  source(pin: string, options?: AnalogPortOptions): AnalogPort;
  /** İki bacak arasında denetimli direnç. Yalnızca kurulumda. */
  link(a: string, b: string, options?: ResistancePortOptions): ResistancePort;
  /** Zamanlayıcı oluşturur. Yalnızca kurulumda. */
  timer(): ChipTimer;
  /** Veri yolu birimi ekler. Yalnızca kurulumda. */
  attach(part: ChipPart): void;
  /** Canlı değiştirilebilen ayar: önce durum, sonra ortam girişi, sonra parametre. */
  number(name: string): number;
  flag(name: string): boolean;
  text(name: string): string;
  /** Tek kullanımlık girdiyi (ör. seri hatta yazılan metin) alır ve siler; yoksa boş metin. */
  take(name: string): string;
  /** `step()` işlevini şu anda yeniden çağırtır (veri yolu birimleri dışarıdan veri aldığında). */
  touch(): void;
  /** `step()` işlevini verilen anda (mutlak ps) çağırtır. Yinelenenleri ayıklamak çağırana düşer. */
  wakeAt(timePs: number): void;
  /** Tanılama bildirir; aynı kod bir bileşen için bir kez görünür. */
  report(code: DiagnosticCode, params?: Record<string, string | number>): void;
}

export interface ChipBehavior {
  /** Açılış sıfırlaması: bütün değişken durumu kurar. Kalıcı bellek burada silinmez. */
  reset?(): void;
  step?(): void;
  /** Sonuç ve görselleştirme için iç durum. */
  describe?(): ChipState;
  /** Görünen durum (ekran, LED'ler). Besleme yokken çağrılmaz. */
  visual?(): ComponentVisualState | undefined;
}

export type ChipProgram = (io: ChipIo) => ChipBehavior;

interface InputSlot {
  signal: number;
  /** Ağı olmayan bacağın okunan düzeyi: sürülüyorsa sürülen, bırakılmışsa çekilen düzey. */
  constant: LogicValue;
  /** Dahili çekmenin düzeyi (çekme yoksa X). */
  idle: LogicValue;
  /** Yonganın bağlanmamış bacağa verdiği düzey; Z bırakılmış demektir. */
  driven: LogicValue;
  openDrain: boolean;
  current: LogicValue;
  previous: LogicValue;
}

interface OutputSlot {
  driver: number;
  openDrain: boolean;
}

class Timer implements ChipTimer {
  private readonly chip: ChipDevice;
  private at = Number.POSITIVE_INFINITY;
  private last = 0;

  constructor(chip: ChipDevice) {
    this.chip = chip;
  }

  start(seconds: number): void {
    this.arm(this.chip.timePs + secondsToPs(seconds));
  }

  again(seconds: number): void {
    this.arm(Math.max(this.chip.timePs, this.last + secondsToPs(seconds)));
  }

  private arm(timePs: number): void {
    this.at = timePs;
    this.chip.wakeAt(timePs);
  }

  stop(): void {
    this.at = Number.POSITIVE_INFINITY;
  }

  due(): boolean {
    if (this.chip.timePs < this.at) return false;
    this.last = this.at;
    this.at = Number.POSITIVE_INFINITY;
    return true;
  }

  get active(): boolean {
    return this.at !== Number.POSITIVE_INFINITY;
  }
}

function readBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return ['true', '1', 'on'].includes(String(value).toLowerCase());
}

export class ChipDevice implements DigitalDevice, ChipIo {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  readonly supplySensitive = true;
  readonly kernel: DigitalKernel;
  readonly buses: Buses;

  private readonly ctx: DigitalBuildContext;
  private readonly live: ParameterMap;
  private readonly behavior: ChipBehavior;
  private readonly delayPs: number;
  private readonly slots = new Map<string, InputSlot>();
  private readonly slotList: InputSlot[] = [];
  private readonly drivers = new Map<string, OutputSlot>();
  private readonly pulls = new Map<string, number>();
  private readonly timers: Timer[] = [];
  private readonly parts: ChipPart[] = [];
  private edges = false;
  private alive = false;
  /** İlk gerçek (yerleşme dışı) değerlendirme yapıldı mı. */
  private started = false;
  private building = true;
  private touchedAt = -1;

  constructor(ctx: DigitalBuildContext, pins: readonly ChipPin[], program: ChipProgram, delaySeconds: number, suffix?: string) {
    this.ctx = ctx;
    this.kernel = ctx.kernel;
    this.buses = busesOf(ctx.kernel);
    this.id = ctx.elementId(suffix);
    this.componentId = ctx.componentId;
    this.delayPs = secondsToPs(delaySeconds);
    this.live = { ...ctx.state };
    const sensitive = new Set<number>();
    for (const pin of pins) this.wire(pin, sensitive);
    this.inputs = [...sensitive];
    this.behavior = program(this);
    this.building = false;
    ctx.add(this);
    ctx.onStateChange((state) => {
      // Yazılan metin, web isteği ve ağ iletisi olaydır, kalıcı durum değildir: birleştirilmiş durumda kalırlarsa
      // sonraki her değişiklikte yeniden gönderilirlerdi. Henüz alınmamış olanın arkasına eklenir.
      for (const name of ['serialInput', 'webRequest'] as const) {
        const text = state[name];
        if (typeof text === 'string') state[name] = `${typeof this.live[name] === 'string' ? this.live[name] : ''}${text}`;
      }
      Object.assign(this.live, state);
      for (const name of ['serialInput', 'webRequest', 'airwaves']) delete state[name];
      this.touch();
    });
  }

  private wire(pin: ChipPin, sensitive: Set<number>): void {
    if (pin.kind === 'analog') return;
    const { ctx } = this;
    const connected = ctx.isConnected(pin.id);
    const reads = pin.kind === 'input' || pin.kind === 'io' || pin.kind === 'open-drain-io';
    const drives = pin.kind !== 'input';
    if (drives && connected) {
      const drive = pin.kind === 'output' ? 'push-pull' : pin.kind === 'tri-state' || pin.kind === 'io' ? 'tri-state' : 'open-drain';
      this.drivers.set(pin.id, {
        driver: ctx.output(pin.id, { drive }),
        openDrain: pin.kind === 'open-drain' || pin.kind === 'open-drain-io',
      });
    }
    if (connected && pin.pull !== undefined) {
      const driver = ctx.output(pin.id, { drive: 'tri-state', strength: 'weak' });
      this.pulls.set(pin.id, driver);
      if (pin.pull !== 'switchable') this.kernel.force(driver, pin.pull === 'up' ? H : L);
    }
    if (!reads) return;
    const idle: LogicValue = pin.pull === 'up' ? H : pin.pull === 'down' ? L : X;
    // Dahili çekmesi olmayan salt giriş boş bırakılmışsa bağlam bunu tanılama olarak bildirir.
    const signal = connected || (pin.kind === 'input' && pin.pull === undefined) ? ctx.input(pin.id) : -1;
    if (signal >= 0) sensitive.add(signal);
    const slot: InputSlot = { signal, constant: idle, idle, driven: Z, openDrain: pin.kind === 'open-drain-io', current: X, previous: X };
    this.slots.set(pin.id, slot);
    this.slotList.push(slot);
  }

  /* ----------------------------- Çekirdek ----------------------------- */

  private sample(): void {
    for (const slot of this.slotList) slot.current = slot.signal >= 0 ? this.kernel.readInput(slot.signal) : slot.constant;
  }

  private remember(): void {
    for (const slot of this.slotList) slot.previous = slot.current;
  }

  initialize(kernel: DigitalKernel): void {
    // Bu anda diğer aygıtlar çıkışlarını henüz sürmemiştir; aygıt, girişler çözümlendikten sonra
    // en az bir kez değerlendirilmek üzere uyandırılır.
    this.sample();
    this.remember();
    kernel.scheduleWake(this, kernel.timePs);
  }

  evaluate(kernel: DigitalKernel): void {
    this.touchedAt = -1;
    if (!this.ctx.powered()) {
      this.alive = false;
      return;
    }
    // Yerleşmenin ilk çevrimlerinde girişler henüz belirsiz olabilir: ilk gerçek değerlendirmeye kadar
    // her çevrim açılış durumundan yeniden hesaplanır.
    const restart = !this.alive || (kernel.settling && !this.started);
    if (!kernel.settling) this.started = true;
    this.sample();
    if (restart) {
      this.alive = true;
      this.edges = false;
      this.remember();
      for (const timer of this.timers) timer.stop();
      for (const part of this.parts) part.reset?.();
      this.behavior.reset?.();
    } else {
      this.edges = !kernel.settling;
    }
    for (const part of this.parts) part.step?.();
    this.behavior.step?.();
    this.edges = false;
    this.remember();
  }

  describe(): ChipState {
    if (!this.ctx.powered()) return { powered: false };
    return { powered: true, ...this.behavior.describe?.() };
  }

  visual(): ComponentVisualState | undefined {
    return this.ctx.powered() ? this.behavior.visual?.() : undefined;
  }

  wakeAt(timePs: number): void {
    if (!this.building) this.kernel.scheduleWake(this, timePs);
  }

  touch(): void {
    if (this.building || this.touchedAt === this.kernel.timePs) return;
    // Aynı anda birden çok bayt gelebilir: an başına bir uyandırma yeterlidir.
    this.touchedAt = this.kernel.settling ? -1 : this.kernel.timePs;
    this.kernel.scheduleWake(this, this.kernel.timePs);
  }

  /* ------------------------------ LogicIo ------------------------------ */

  private slot(name: string): InputSlot {
    const slot = this.slots.get(name);
    if (slot === undefined) throw new Error(`'${this.id}': tanımsız giriş "${name}".`);
    return slot;
  }

  get(name: string): LogicValue {
    return this.slot(name).current;
  }

  high(name: string): boolean {
    return this.slot(name).current === H;
  }

  low(name: string): boolean {
    return this.slot(name).current === L;
  }

  num(names: readonly string[]): number {
    let value = 0;
    for (let bit = 0; bit < names.length; bit++) {
      const level = this.get(names[bit] as string);
      if (level === H) value += 2 ** bit;
      else if (level !== L) return -1;
    }
    return value;
  }

  rose(name: string): boolean {
    const slot = this.slot(name);
    return this.edges && slot.previous === L && slot.current === H;
  }

  fell(name: string): boolean {
    const slot = this.slot(name);
    return this.edges && slot.previous === H && slot.current === L;
  }

  private level(output: { openDrain: boolean }, value: LogicValue | boolean): LogicValue {
    const level: LogicValue = value === true ? H : value === false ? L : value;
    return output.openDrain && level === H ? Z : level;
  }

  /** Bağlanmamış bacağın düzeyi gecikmesiz güncellenir; yonga geri okuduğunda kendi çıkışını görür. */
  private setLoose(name: string, value: LogicValue | boolean): void {
    const slot = this.slots.get(name);
    if (slot === undefined || slot.signal >= 0) return;
    slot.driven = this.level(slot, value);
    slot.constant = slot.driven === Z ? slot.idle : slot.driven;
  }

  set(name: string, value: LogicValue | boolean): void {
    const output = this.drivers.get(name);
    if (output !== undefined) this.kernel.schedule(output.driver, this.level(output, value), this.delayPs);
    else this.setLoose(name, value);
  }

  setAfter(name: string, value: LogicValue | boolean, seconds: number): void {
    const output = this.drivers.get(name);
    if (output !== undefined) this.kernel.schedule(output.driver, this.level(output, value), secondsToPs(seconds));
    else this.setLoose(name, value);
  }

  setAt(name: string, value: LogicValue | boolean, timePs: number): void {
    const output = this.drivers.get(name);
    if (output !== undefined) this.kernel.scheduleAt(output.driver, this.level(output, value), timePs);
    else this.setLoose(name, value);
  }

  setNum(names: readonly string[], value: number): void {
    for (let bit = 0; bit < names.length; bit++) {
      this.set(names[bit] as string, value < 0 ? X : Math.floor(value / 2 ** bit) % 2 === 1);
    }
  }

  release(names: readonly string[]): void {
    for (const name of names) this.set(name, Z);
  }

  /* ------------------------------- ChipIo ------------------------------- */

  get now(): number {
    return psToSeconds(this.kernel.timePs);
  }

  get timePs(): number {
    return this.kernel.timePs;
  }

  get settling(): boolean {
    return this.kernel.settling;
  }

  get powered(): boolean {
    return this.ctx.powered();
  }

  supply(): number {
    return this.ctx.supplyVoltage();
  }

  connected(pin: string): boolean {
    return this.ctx.isConnected(pin);
  }

  net(pin: string): number {
    return this.ctx.net(pin);
  }

  pull(pin: string, to: boolean | 'up' | 'down', timePs?: number): void {
    const level = to === false ? Z : to === 'down' ? L : H;
    const driver = this.pulls.get(pin);
    if (driver !== undefined) {
      if (timePs === undefined) this.kernel.schedule(driver, level, this.delayPs);
      else this.kernel.scheduleAt(driver, level, timePs);
    }
    const slot = this.slots.get(pin);
    if (slot === undefined || slot.signal >= 0) return;
    slot.idle = level === Z ? X : level;
    if (slot.driven === Z) slot.constant = slot.idle;
  }

  report(code: DiagnosticCode, params: Record<string, string | number> = {}): void {
    this.ctx.diagnostics.add(code, {
      params: { componentId: this.componentId, ...params },
      componentIds: [this.componentId],
      dedupeKey: `${code}:${this.id}`,
      time: this.now,
    });
  }

  sense(pin: string): () => number {
    return this.ctx.analogInput(pin);
  }

  source(pin: string, options?: AnalogPortOptions): AnalogPort {
    return this.ctx.analogOutput(pin, options);
  }

  link(a: string, b: string, options?: ResistancePortOptions): ResistancePort {
    return this.ctx.link(a, b, options);
  }

  timer(): ChipTimer {
    const timer = new Timer(this);
    this.timers.push(timer);
    return timer;
  }

  attach(part: ChipPart): void {
    this.parts.push(part);
  }

  number(name: string): number {
    const value = this.live[name];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    return this.ctx.params.num(name);
  }

  flag(name: string): boolean {
    const value = this.live[name];
    return value === undefined || value === null ? this.ctx.params.bool(name) : readBoolean(value);
  }

  text(name: string): string {
    const value = this.live[name];
    return typeof value === 'string' ? value : this.ctx.params.str(name);
  }

  take(name: string): string {
    const value = this.live[name];
    delete this.live[name];
    return typeof value === 'string' ? value : '';
  }
}
