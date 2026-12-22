/**
 * Olay güdümlü sayısal simülasyon çekirdeği.
 *
 * - Dört değerli mantık: L (0), H (1), X (bilinmiyor), Z (yüksek empedans).
 * - Zaman tam sayı pikosaniyedir; olaylar (zaman, sıra numarası) ikilisiyle
 *   sıralanır, bu nedenle yürütme tamamen belirlenimcidir.
 * - Aynı andaki olaylar "delta çevrimleri" halinde işlenir; sıfır gecikmeli
 *   geri besleme döngüleri `maxDeltaCycles` ile sınırlanır (sonsuz döngü olmaz).
 * - Eylemsiz (inertial) gecikme: bir çıkış için yeni zamanlama, bekleyen
 *   değişikliği iptal eder; gecikmeden kısa darbeler bastırılır.
 * - Çok sürücülü ağlar çözümleme işleviyle birleştirilir; çakışan güçlü
 *   sürücüler X üretir ve tanılama olarak bildirilir.
 * - Başlangıçta (ve karma sinyal DC çözümünde) ağ "sıfır gecikmeli yerleşme"
 *   kipinde kararlı duruma getirilir: gecikmeler yok sayılır, ardışıl aygıtlar
 *   kenar algılamaz. Böylece t = 0 değerleri sahte kenar veya X üretmez.
 */

import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type { ComponentVisualState, PinReference } from '../shared/types.ts';

export const PS_PER_SECOND = 1e12;

export function secondsToPs(seconds: number): number {
  return Math.max(0, Math.round(seconds * PS_PER_SECOND));
}

export function psToSeconds(ps: number): number {
  return ps / PS_PER_SECOND;
}

export interface DigitalDevice {
  readonly id: string;
  readonly componentId: string;
  /** Aygıtın duyarlı olduğu sinyaller. */
  readonly inputs: readonly number[];
  /** t = 0'da çıkışları kurar. */
  initialize(kernel: DigitalKernel): void;
  /** Duyarlı girişlerden biri değiştiğinde (delta çevrimi başına en fazla bir kez) çağrılır. */
  evaluate(kernel: DigitalKernel): void;
  /** Görselleştirme / sonuç için iç durum. */
  describe?(): Record<string, string | number | boolean>;
  /** Bileşenin görünen durumu (ekran görüntüsü, LED parlaklığı …). */
  visual?(): ComponentVisualState | undefined;
  /**
   * true: aygıt besleme gerilimine duyarlıdır (açılış sıfırlaması, oransal çıkış). Karma sinyal
   * analizinde besleme geldiğinde, gittiğinde ya da belirgin biçimde değiştiğinde uyandırılır.
   */
  readonly supplySensitive?: boolean;
}

export interface KernelLimits {
  maxEvents: number;
  maxDeltaCycles: number;
  /** Mikrodenetleyici aygıtlarının yürütebileceği toplam işlemci çevrimi (aygıt başına). */
  maxMcuCycles?: number;
  /** İçe aktarılan aygıt yazılımı metni için en büyük boyut (bayt). */
  maxFirmwareBytes?: number;
}

export type KernelHalt = 'none' | 'unstable-loop' | 'event-limit';

export interface KernelIssue {
  kind: 'conflict' | 'unstable-loop' | 'event-limit';
  signal?: number;
  timePs: number;
  owners?: PinReference[];
}

export type SignalObserver = (signal: number, value: LogicValue, timePs: number) => void;

const NO_PENDING = -1;
const WEAK = 0;
const STRONG = 1;

export class DigitalKernel {
  readonly limits: KernelLimits;
  /** Geçerli simülasyon zamanı (ps). */
  timePs = 0;
  eventCount = 0;
  halt: KernelHalt = 'none';
  readonly issues: KernelIssue[] = [];
  /** Sıfır gecikmeli yerleşme kipi etkin mi (aygıtlar kenar algılamamalıdır). */
  settling = false;
  /** Son yerleşme kararlı duruma ulaştı mı. */
  lastSettleConverged = true;

  // Sinyaller
  private readonly signalNames: string[] = [];
  private values = new Uint8Array(16);
  private readonly signalDrivers: number[][] = [];
  private readonly signalListeners: DigitalDevice[][] = [];
  private readonly conflicted: boolean[] = [];

  // Sürücüler
  private readonly driverSignal: number[] = [];
  private readonly driverValue: number[] = [];
  private readonly driverStrength: number[] = [];
  private readonly driverOwner: (PinReference | null)[] = [];
  private readonly driverGeneration: number[] = [];
  private readonly driverPendingValue: number[] = [];
  private readonly driverPendingTime: number[] = [];

  private readonly devices: DigitalDevice[] = [];
  private readonly deviceIndex = new Map<DigitalDevice, number>();
  private readonly observers: SignalObserver[] = [];

  // Olay yığını (ikili en küçük yığın; paralel diziler)
  private heapTime: number[] = [];
  private heapSequence: number[] = [];
  private heapDriver: number[] = [];
  private heapValue: number[] = [];
  private heapGeneration: number[] = [];
  private sequence = 0;

  // Delta çevrimi çalışma alanları
  private readonly dirtySignals: number[] = [];
  private dirtyFlags = new Uint8Array(16);
  private readonly toEvaluate: DigitalDevice[] = [];
  private readonly queued = new Set<DigitalDevice>();
  private initialized = false;

  constructor(limits: KernelLimits) {
    this.limits = limits;
  }

  /* ----------------------------- Kurulum ----------------------------- */

  addSignal(name: string): number {
    const index = this.signalNames.length;
    this.signalNames.push(name);
    this.signalDrivers.push([]);
    this.signalListeners.push([]);
    this.conflicted.push(false);
    if (index >= this.values.length) {
      const grown = new Uint8Array(this.values.length * 2);
      grown.set(this.values);
      this.values = grown;
      const flags = new Uint8Array(this.dirtyFlags.length * 2);
      flags.set(this.dirtyFlags);
      this.dirtyFlags = flags;
    }
    this.values[index] = LOGIC_HIGH_Z;
    return index;
  }

  get signalCount(): number {
    return this.signalNames.length;
  }

  signalName(signal: number): string {
    return this.signalNames[signal] ?? `#${signal}`;
  }

  /** Bir sinyale sürücü ekler; sürücü başlangıçta Z (yüksek empedans) sürer. */
  addDriver(signal: number, owner: PinReference | null = null, strength: 'strong' | 'weak' = 'strong', initial: LogicValue = LOGIC_HIGH_Z): number {
    const index = this.driverSignal.length;
    this.driverSignal.push(signal);
    this.driverValue.push(initial);
    this.driverStrength.push(strength === 'strong' ? STRONG : WEAK);
    this.driverOwner.push(owner);
    this.driverGeneration.push(0);
    this.driverPendingValue.push(NO_PENDING);
    this.driverPendingTime.push(0);
    (this.signalDrivers[signal] as number[]).push(index);
    return index;
  }

  addDevice(device: DigitalDevice): void {
    this.deviceIndex.set(device, this.devices.length);
    this.devices.push(device);
    for (const signal of device.inputs) {
      const listeners = this.signalListeners[signal] as DigitalDevice[];
      if (!listeners.includes(device)) listeners.push(device);
    }
  }

  get deviceCount(): number {
    return this.devices.length;
  }

  addObserver(observer: SignalObserver): void {
    this.observers.push(observer);
  }

  /* ----------------------------- Okuma ----------------------------- */

  /** Sinyalin çözümlenmiş değeri. */
  read(signal: number): LogicValue {
    return this.values[signal] as LogicValue;
  }

  /** Giriş olarak okunan değer: Z (sürülmeyen giriş) X olarak yorumlanır. */
  readInput(signal: number): LogicValue {
    const value = this.values[signal] as LogicValue;
    return value === LOGIC_HIGH_Z ? LOGIC_UNKNOWN : value;
  }

  driverOutput(driver: number): LogicValue {
    return this.driverValue[driver] as LogicValue;
  }

  /* ----------------------------- Zamanlama ----------------------------- */

  private push(time: number, driver: number, value: number, generation: number): void {
    let index = this.heapTime.length;
    const sequence = this.sequence++;
    this.heapTime.push(time);
    this.heapSequence.push(sequence);
    this.heapDriver.push(driver);
    this.heapValue.push(value);
    this.heapGeneration.push(generation);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      const parentTime = this.heapTime[parent] as number;
      if (parentTime < time || (parentTime === time && (this.heapSequence[parent] as number) < sequence)) break;
      this.swap(index, parent);
      index = parent;
    }
  }

  private swap(a: number, b: number): void {
    let tmp = this.heapTime[a] as number;
    this.heapTime[a] = this.heapTime[b] as number;
    this.heapTime[b] = tmp;
    tmp = this.heapSequence[a] as number;
    this.heapSequence[a] = this.heapSequence[b] as number;
    this.heapSequence[b] = tmp;
    tmp = this.heapDriver[a] as number;
    this.heapDriver[a] = this.heapDriver[b] as number;
    this.heapDriver[b] = tmp;
    tmp = this.heapValue[a] as number;
    this.heapValue[a] = this.heapValue[b] as number;
    this.heapValue[b] = tmp;
    tmp = this.heapGeneration[a] as number;
    this.heapGeneration[a] = this.heapGeneration[b] as number;
    this.heapGeneration[b] = tmp;
  }

  private less(a: number, b: number): boolean {
    const ta = this.heapTime[a] as number;
    const tb = this.heapTime[b] as number;
    return ta < tb || (ta === tb && (this.heapSequence[a] as number) < (this.heapSequence[b] as number));
  }

  private popInto(out: { driver: number; value: number; generation: number }): void {
    const last = this.heapTime.length - 1;
    out.driver = this.heapDriver[0] as number;
    out.value = this.heapValue[0] as number;
    out.generation = this.heapGeneration[0] as number;
    if (last > 0) this.swap(0, last);
    this.heapTime.pop();
    this.heapSequence.pop();
    this.heapDriver.pop();
    this.heapValue.pop();
    this.heapGeneration.pop();
    let index = 0;
    const size = last;
    for (;;) {
      const left = 2 * index + 1;
      if (left >= size) break;
      const right = left + 1;
      const child = right < size && this.less(right, left) ? right : left;
      if (!this.less(child, index)) break;
      this.swap(index, child);
      index = child;
    }
  }

  /**
   * Eylemsiz gecikmeli zamanlama: sürücü `delayPs` sonra `value` değerini alır.
   * Bekleyen farklı bir değişiklik iptal edilir; hedef değer zaten sürülüyorsa
   * bekleyen değişiklik de iptal edilir (kısa darbe bastırma).
   */
  schedule(driver: number, value: LogicValue, delayPs: number): void {
    const time = this.timePs + (this.settling ? 0 : Math.max(0, Math.round(delayPs)));
    const pending = this.driverPendingValue[driver] as number;
    if (pending === value && (this.driverPendingTime[driver] as number) <= time) return;
    if (pending === NO_PENDING && this.driverValue[driver] === value) return;
    const generation = (this.driverGeneration[driver] as number) + 1;
    this.driverGeneration[driver] = generation;
    if (this.driverValue[driver] === value) {
      this.driverPendingValue[driver] = NO_PENDING;
      return;
    }
    this.driverPendingValue[driver] = value;
    this.driverPendingTime[driver] = time;
    this.push(time, driver, value, generation);
  }

  /**
   * Taşıma (transport) gecikmeli zamanlama: önceki bekleyen olaylar iptal edilmez.
   * Mikrodenetleyici gibi, kesin zaman damgalı ardışık değişiklikler üreten kaynaklar içindir.
   */
  scheduleTransport(driver: number, value: LogicValue, delayPs: number): void {
    this.push(this.timePs + Math.max(0, Math.round(delayPs)), driver, value, -1);
  }

  /** Mutlak zamanda taşıma gecikmeli zamanlama (dış uyarılar için). */
  scheduleAt(driver: number, value: LogicValue, timePs: number): void {
    this.push(Math.max(this.timePs, Math.round(timePs)), driver, value, -1);
  }

  /**
   * Aygıtı mutlak bir zamanda, giriş değişimi olmadan değerlendirmeye çağırır
   * (saat kaynağı, zamanlayıcı, işlemci eşzamanlama noktası).
   */
  scheduleWake(device: DigitalDevice, timePs: number): void {
    const index = this.deviceIndex.get(device);
    if (index === undefined) throw new Error(`'${device.id}' aygıtı çekirdeğe eklenmemiş.`);
    this.push(Math.max(this.timePs, Math.round(timePs)), -(index + 1), 0, -1);
  }

  /**
   * Sürücü değerini anında (olay kuyruğu olmadan) değiştirir; bekleyen eylemsiz
   * değişiklik iptal edilir. Ardından `settleNow()` veya `run()` çağrılmalıdır.
   */
  force(driver: number, value: LogicValue): void {
    this.driverGeneration[driver] = (this.driverGeneration[driver] as number) + 1;
    this.driverPendingValue[driver] = NO_PENDING;
    if (this.driverValue[driver] !== value) {
      this.driverValue[driver] = value;
      this.markDirty(this.driverSignal[driver] as number);
    }
  }

  /** Bekleyen ilk olayın zamanı (ps); olay yoksa Infinity. */
  nextEventTime(): number {
    return this.heapTime.length > 0 ? (this.heapTime[0] as number) : Number.POSITIVE_INFINITY;
  }

  get pendingEvents(): number {
    return this.heapTime.length;
  }

  /* ----------------------------- Çözümleme ----------------------------- */

  private resolve(signal: number): LogicValue {
    const drivers = this.signalDrivers[signal] as number[];
    let strongLow = false;
    let strongHigh = false;
    let strongUnknown = false;
    let weakLow = false;
    let weakHigh = false;
    let weakUnknown = false;
    for (let i = 0; i < drivers.length; i++) {
      const driver = drivers[i] as number;
      const value = this.driverValue[driver] as number;
      if (value === LOGIC_HIGH_Z) continue;
      if (this.driverStrength[driver] === STRONG) {
        if (value === LOGIC_LOW) strongLow = true;
        else if (value === LOGIC_HIGH) strongHigh = true;
        else strongUnknown = true;
      } else if (value === LOGIC_LOW) weakLow = true;
      else if (value === LOGIC_HIGH) weakHigh = true;
      else weakUnknown = true;
    }
    if (strongLow || strongHigh || strongUnknown) {
      if (strongLow && strongHigh) {
        if (!this.conflicted[signal]) {
          this.conflicted[signal] = true;
          this.issues.push({
            kind: 'conflict',
            signal,
            timePs: this.timePs,
            owners: drivers
              .filter((driver) => this.driverStrength[driver] === STRONG && this.driverValue[driver] !== LOGIC_HIGH_Z)
              .map((driver) => this.driverOwner[driver])
              .filter((owner): owner is PinReference => owner !== null),
          });
        }
        return LOGIC_UNKNOWN;
      }
      if (strongUnknown) return LOGIC_UNKNOWN;
      return strongHigh ? LOGIC_HIGH : LOGIC_LOW;
    }
    if (weakLow && weakHigh) return LOGIC_UNKNOWN;
    if (weakUnknown) return LOGIC_UNKNOWN;
    if (weakHigh) return LOGIC_HIGH;
    if (weakLow) return LOGIC_LOW;
    return LOGIC_HIGH_Z;
  }

  private markDirty(signal: number): void {
    if (this.dirtyFlags[signal] === 0) {
      this.dirtyFlags[signal] = 1;
      this.dirtySignals.push(signal);
    }
  }

  /** Kirli sinyalleri çözümler, gözlemcileri bilgilendirir ve değerlendirilecek aygıtları toplar. */
  private resolveDirty(): void {
    for (let i = 0; i < this.dirtySignals.length; i++) {
      const signal = this.dirtySignals[i] as number;
      this.dirtyFlags[signal] = 0;
      const value = this.resolve(signal);
      if (value === this.values[signal]) continue;
      this.values[signal] = value;
      for (let k = 0; k < this.observers.length; k++) (this.observers[k] as SignalObserver)(signal, value, this.timePs);
      const listeners = this.signalListeners[signal] as DigitalDevice[];
      for (let k = 0; k < listeners.length; k++) {
        const device = listeners[k] as DigitalDevice;
        if (!this.queued.has(device)) {
          this.queued.add(device);
          this.toEvaluate.push(device);
        }
      }
    }
    this.dirtySignals.length = 0;
  }

  private evaluateQueued(): void {
    // Aygıtlar eklenme sırasına göre değil, kuyruğa girme sırasına göre değerlendirilir (belirlenimci).
    const batch = this.toEvaluate.splice(0);
    this.queued.clear();
    for (let i = 0; i < batch.length; i++) (batch[i] as DigitalDevice).evaluate(this);
  }

  private applyEvent(event: { driver: number; value: number; generation: number }): void {
    const driver = event.driver;
    if (driver < 0) {
      // Uyandırma olayı: aygıt bu delta çevriminde değerlendirilir.
      const device = this.devices[-driver - 1] as DigitalDevice;
      if (!this.queued.has(device)) {
        this.queued.add(device);
        this.toEvaluate.push(device);
      }
      return;
    }
    if (event.generation >= 0) {
      if (event.generation !== this.driverGeneration[driver]) return; // iptal edilmiş
      this.driverPendingValue[driver] = NO_PENDING;
    }
    if (this.driverValue[driver] !== event.value) {
      this.driverValue[driver] = event.value;
      this.markDirty(this.driverSignal[driver] as number);
    }
  }

  /**
   * Sıfır gecikmeli yerleşme: geçerli andaki olaylar ve tetikledikleri
   * değerlendirmeler, yayılma gecikmeleri yok sayılarak ağ kararlı duruma gelene
   * kadar işlenir. Ardışıl aygıtlar bu kipte kenar algılamaz (DC durumu).
   * Ağ `maxCycles` çevrimde yerleşmezse (ör. gecikmeye dayalı osilatör) hata
   * verilmez; kalan olaylar normal (gecikmeli) yürütmeye bırakılır.
   * Dönen değer: kararlı duruma ulaşıldı mı.
   */
  settleNow(maxCycles: number = Math.min(this.limits.maxDeltaCycles, 256)): boolean {
    if (!this.initialized) {
      this.initialize();
      return this.lastSettleConverged;
    }
    const event = { driver: 0, value: 0, generation: 0 };
    const time = this.timePs;
    let converged = false;
    this.settling = true;
    try {
      for (let cycle = 0; cycle <= maxCycles; cycle++) {
        while (this.heapTime.length > 0 && (this.heapTime[0] as number) <= time) {
          this.popInto(event);
          this.eventCount++;
          this.applyEvent(event);
        }
        this.resolveDirty();
        if (this.toEvaluate.length === 0) {
          converged = true;
          break;
        }
        this.evaluateQueued();
      }
    } finally {
      this.settling = false;
    }
    this.lastSettleConverged = converged;
    return converged;
  }

  /** t = 0 başlangıcı: aygıtlar ilklendirilir ve sıfır zamanlı olaylar yerleştirilir. */
  initialize(): void {
    if (this.initialized) return;
    this.initialized = true;
    for (let signal = 0; signal < this.signalNames.length; signal++) this.markDirty(signal);
    this.resolveDirty();
    this.toEvaluate.length = 0;
    this.queued.clear();
    for (const device of this.devices) device.initialize(this);
    // Başlangıç (DC) durumu: kaynak seviyeleri ve birleşimsel mantık gecikmesiz yerleşir.
    this.settleNow();
  }

  /**
   * `untilPs` anına kadar (dahil) olayları işler. Kararsız döngü veya olay
   * sınırı durumunda `halt` ayarlanır ve yürütme durur.
   */
  run(untilPs: number): KernelHalt {
    if (!this.initialized) this.initialize();
    if (this.halt !== 'none') return this.halt;
    const event = { driver: 0, value: 0, generation: 0 };
    while (this.heapTime.length > 0 && (this.heapTime[0] as number) <= untilPs) {
      const time = this.heapTime[0] as number;
      this.timePs = time;
      let deltaCycles = 0;
      for (;;) {
        // Bu andaki tüm olayları uygula.
        while (this.heapTime.length > 0 && (this.heapTime[0] as number) === time) {
          this.popInto(event);
          this.eventCount++;
          this.applyEvent(event);
        }
        this.resolveDirty();
        if (this.toEvaluate.length === 0) break;
        this.evaluateQueued();
        if (this.eventCount > this.limits.maxEvents) {
          this.halt = 'event-limit';
          this.issues.push({ kind: 'event-limit', timePs: time });
          return this.halt;
        }
        if (this.heapTime.length === 0 || (this.heapTime[0] as number) !== time) break;
        if (++deltaCycles > this.limits.maxDeltaCycles) {
          this.halt = 'unstable-loop';
          this.issues.push({ kind: 'unstable-loop', timePs: time });
          return this.halt;
        }
      }
      if (this.eventCount > this.limits.maxEvents) {
        this.halt = 'event-limit';
        this.issues.push({ kind: 'event-limit', timePs: time });
        return this.halt;
      }
    }
    if (untilPs > this.timePs && Number.isFinite(untilPs)) this.timePs = untilPs;
    return this.halt;
  }

  /** Aygıtların iç durumlarını bileşen kimliğine göre toplar. */
  describeDevices(): Map<string, Record<string, string | number | boolean>> {
    const result = new Map<string, Record<string, string | number | boolean>>();
    for (const device of this.devices) {
      if (device.describe === undefined) continue;
      const existing = result.get(device.componentId) ?? {};
      const description = device.describe();
      const prefix = device.id === device.componentId ? '' : `${device.id.slice(device.componentId.length + 1)}.`;
      for (const [key, value] of Object.entries(description)) existing[`${prefix}${key}`] = value;
      result.set(device.componentId, existing);
    }
    return result;
  }

  /** Aygıtların görsel durumlarını bileşen kimliğine göre toplar. */
  visualsOfDevices(): Map<string, ComponentVisualState> {
    const result = new Map<string, ComponentVisualState>();
    for (const device of this.devices) {
      const visual = device.visual?.();
      if (visual !== undefined) result.set(device.componentId, { ...result.get(device.componentId), ...visual });
    }
    return result;
  }
}
