/**
 * Davranışsal sayısal aygıt: bir tümdevrenin işlev tablosunu küçük bir "adım" işleviyle anlatır.
 *
 * Adım işlevi girişleri adlarıyla okur, kenarları sorar ve çıkışları adlarıyla sürer; sinyal ve sürücü
 * tutamaçlarıyla, gecikmeyle, açık akaç / üç durumlu çıkışla bu sınıf ilgilenir. Aynı tanım saf sayısal
 * analizde ve karma sinyal analizinde çalışır.
 *
 * Belirsizlik kötümser yayılır: bir sayı girişinin bitlerinden biri L/H değilse sayı "bilinmiyor" (-1)
 * okunur ve ona bağlı çıkışlar X olur. Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır;
 * çekirdek yerleşme kipindeyken (t = 0, DC çözümü) hiçbir geçiş kenar sayılmaz.
 */

import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type { DigitalDevice, DigitalKernel } from './kernel.ts';

const L = LOGIC_LOW;
const H = LOGIC_HIGH;
const X = LOGIC_UNKNOWN;
const Z = LOGIC_HIGH_Z;

/** Adım işlevinin gördüğü giriş/çıkış arayüzü. */
export interface LogicIo {
  /** Girişin seviyesi: L, H ya da X (sürülmeyen giriş X okunur). */
  get(name: string): LogicValue;
  /** Giriş kesin olarak yüksek mi. */
  high(name: string): boolean;
  /** Giriş kesin olarak alçak mı. */
  low(name: string): boolean;
  /** Girişler ikili sayı olarak (ilk ad en düşük anlamlı bit); bitlerden biri belirsizse -1. */
  num(names: readonly string[]): number;
  /** Bu değerlendirmede girişte kesin L → H geçişi oldu mu. */
  rose(name: string): boolean;
  /** Bu değerlendirmede girişte kesin H → L geçişi oldu mu. */
  fell(name: string): boolean;
  /** Çıkışı sürer: true = H, false = L; ya da doğrudan bir mantık değeri (Z dahil). */
  set(name: string, value: LogicValue | boolean): void;
  /** Çıkışları ikili sayıyla sürer (ilk ad en düşük anlamlı bit); -1 hepsini X yapar. */
  setNum(names: readonly string[], value: number): void;
  /** Üç durumlu çıkışları bırakır (yüksek empedans). */
  release(names: readonly string[]): void;
}

export interface LogicBehavior<S> {
  /** Güç verildiğindeki iç durum. */
  init(): S;
  /** Girişlerden biri değiştiğinde çağrılır: durumu günceller ve çıkışları sürer. */
  step(io: LogicIo, state: S): void;
  /** Sonuç ve görselleştirme için iç durum. */
  describe?(state: S): Record<string, string | number | boolean>;
}

export interface BehavioralWiring {
  /** Giriş adı → sinyal tutamacı; bağlanmamış giriş için sabit seviye. */
  inputs: ReadonlyMap<string, { signal: number } | { constant: LogicValue }>;
  /** Çıkış adı → sürücü tutamacı. Açık akaç çıkışta H yerine Z sürülür. */
  outputs: ReadonlyMap<string, { driver: number; openDrain: boolean }>;
}

export class BehavioralDevice<S> implements DigitalDevice, LogicIo {
  readonly id: string;
  readonly componentId: string;
  readonly inputs: readonly number[];
  private readonly behavior: LogicBehavior<S>;
  private readonly delayPs: number;
  private readonly index = new Map<string, number>();
  private readonly signals: number[] = [];
  private readonly constants: LogicValue[] = [];
  private readonly current: LogicValue[] = [];
  private readonly previous: LogicValue[] = [];
  private readonly outputs: ReadonlyMap<string, { driver: number; openDrain: boolean }>;
  private state: S;
  private kernel: DigitalKernel | null = null;
  private edges = false;
  /** İlk gerçek (yerleşme dışı) değerlendirme yapıldı mı. */
  private started = false;

  constructor(id: string, componentId: string, wiring: BehavioralWiring, behavior: LogicBehavior<S>, delayPs: number) {
    this.id = id;
    this.componentId = componentId;
    this.behavior = behavior;
    this.delayPs = delayPs;
    this.outputs = wiring.outputs;
    const sensitive: number[] = [];
    for (const [name, source] of wiring.inputs) {
      this.index.set(name, this.signals.length);
      if ('signal' in source) {
        this.signals.push(source.signal);
        this.constants.push(X);
        if (!sensitive.includes(source.signal)) sensitive.push(source.signal);
      } else {
        this.signals.push(-1);
        this.constants.push(source.constant);
      }
      this.current.push(X);
      this.previous.push(X);
    }
    this.inputs = sensitive;
    this.state = behavior.init();
  }

  private sample(kernel: DigitalKernel): void {
    for (let i = 0; i < this.signals.length; i++) {
      const signal = this.signals[i] as number;
      this.current[i] = signal >= 0 ? kernel.readInput(signal) : (this.constants[i] as LogicValue);
    }
  }

  private run(kernel: DigitalKernel, edges: boolean): void {
    this.sample(kernel);
    this.kernel = kernel;
    this.edges = edges;
    this.behavior.step(this, this.state);
    this.kernel = null;
    for (let i = 0; i < this.current.length; i++) this.previous[i] = this.current[i] as LogicValue;
  }

  initialize(kernel: DigitalKernel): void {
    // Bu anda diğer aygıtlar çıkışlarını henüz sürmemiştir: girişler belirsizdir. Adım burada atılmaz;
    // aygıt, t = 0 yerleşmesinde (girişler çözümlendikten sonra) en az bir kez değerlendirilmek üzere uyandırılır.
    this.sample(kernel);
    for (let i = 0; i < this.current.length; i++) this.previous[i] = this.current[i] as LogicValue;
    kernel.scheduleWake(this, kernel.timePs);
  }

  evaluate(kernel: DigitalKernel): void {
    if (!kernel.settling) this.started = true;
    else if (!this.started) {
      // Başlangıç yerleşmesi birkaç çevrim sürebilir ve ilk çevrimlerde girişler henüz belirsiz olabilir.
      // Belirsiz bir eşzamansız girişin güç verilme durumunu kalıcı olarak bozmaması için her çevrim
      // başlangıç durumundan yeniden hesaplanır: t = 0 durumu yalnızca yerleşmiş girişlerin işlevidir.
      this.state = this.behavior.init();
    }
    this.run(kernel, !kernel.settling);
  }

  describe(): Record<string, string | number | boolean> {
    return this.behavior.describe?.(this.state) ?? {};
  }

  /* ----------------------------- LogicIo ----------------------------- */

  private position(name: string): number {
    const position = this.index.get(name);
    if (position === undefined) throw new Error(`'${this.id}': tanımsız giriş "${name}".`);
    return position;
  }

  get(name: string): LogicValue {
    return this.current[this.position(name)] as LogicValue;
  }

  high(name: string): boolean {
    return this.get(name) === H;
  }

  low(name: string): boolean {
    return this.get(name) === L;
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
    if (!this.edges) return false;
    const position = this.position(name);
    return this.previous[position] === L && this.current[position] === H;
  }

  fell(name: string): boolean {
    if (!this.edges) return false;
    const position = this.position(name);
    return this.previous[position] === H && this.current[position] === L;
  }

  set(name: string, value: LogicValue | boolean): void {
    const output = this.outputs.get(name);
    if (output === undefined) return; // parçada bulunmayan çıkış
    let level: LogicValue = value === true ? H : value === false ? L : value;
    if (output.openDrain && level === H) level = Z;
    (this.kernel as DigitalKernel).schedule(output.driver, level, this.delayPs);
  }

  setNum(names: readonly string[], value: number): void {
    for (let bit = 0; bit < names.length; bit++) {
      this.set(names[bit] as string, value < 0 ? X : Math.floor(value / 2 ** bit) % 2 === 1);
    }
  }

  release(names: readonly string[]): void {
    for (const name of names) this.set(name, Z);
  }
}
