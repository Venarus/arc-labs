/**
 * Davranışsal analog elemanlar: tristör/triyak, servo, tek kutuplu adım motoru rotoru,
 * ultrasonik mesafe sensörü, genel sensör çıkış katı, işaret istatistikleri.
 *
 * Bu elemanların elektriksel uçları yalnızca doğrusal iletkenlikler ve Norton akım
 * kaynaklarıyla damgalanır; ayrık durumları (iletimde/kesimde, yankı darbesi, rotor açısı)
 * kabul edilen çözümlerden türetilir. Hiçbiri kendi başına gerilim ya da akım "uydurmaz":
 * her çıktı, çözülen devre düğüm gerilimlerinden ve belgelenmiş parametrelerden hesaplanır.
 */

import type { ParameterMap } from '../../shared/types.ts';
import type {
  AcLoadContext,
  AcceptContext,
  AnalogElement,
  ComponentDescription,
  ElementProbe,
  EventContext,
  LoadContext,
  SetupContext,
  TransientInitContext,
} from '../../solver/circuit.ts';
import { TerminalStamp } from './stamping.ts';

const OPEN_CONDUCTANCE = 1e-12;

/** Uçları yalnızca `TerminalStamp` ile damgalanan elemanların ortak gövdesi. */
abstract class StampedElement implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  abstract readonly kind: string;
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount: number = 0;
  branchIndex = -1;
  readonly nonlinear: boolean = false;
  protected readonly stamp: TerminalStamp;

  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[]) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes.slice();
    this.pins = pins.slice();
    this.stamp = new TerminalStamp(nodes.length);
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupNodes(ctx, this.nodes);
  }

  /** `stamp` içini doğrusallaştırma noktası `x` için doldurur (önce `clear`). */
  protected abstract fill(x: Float64Array): void;

  load(ctx: LoadContext): void {
    this.fill(ctx.x);
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.fill(new Float64Array(ctx.bre.length));
    this.stamp.stampAcReal(ctx);
  }

  protected voltage(x: Float64Array, terminal: number): number {
    return this.stamp.value(x, terminal);
  }

  probe(x: Float64Array, _time: number): ElementProbe {
    this.fill(x);
    const currents: number[] = [];
    let power = 0;
    for (let k = 0; k < this.nodes.length; k++) {
      const current = this.stamp.f[k] as number;
      currents.push(current);
      power += current * this.stamp.value(x, k);
    }
    return { currents, power };
  }
}

/* ------------------------------------------------------------------ */
/* İşaret istatistikleri                                                 */
/* ------------------------------------------------------------------ */

export interface SignalStatistics {
  /** Ortalama (DC bileşen). */
  mean: number;
  /** Gerçek etkin değer (DC dahil). */
  rms: number;
  /** AC bileşenin etkin değeri: √(rms² − ortalama²). */
  acRms: number;
  min: number;
  max: number;
  /** Yükselen geçişlerden ölçülen frekans (Hz); periyodik değilse 0. */
  frequency: number;
  /** Değerlerin hesaplandığı süre (s); anlık değerde 0. */
  span: number;
}

/** Genlik, geçiş seviyesinin alındığı genliğin bu kadar katına çıkınca seviye yeniden alınır. */
const OUTGROWN = 4;

/**
 * Kabul edilen zaman adımlarından pencere istatistikleri üretir (multimetre, osiloskop
 * ölçümleri, pasif buzzer). Örnekler arasında işaret doğrusal sayılır; tümlevler bu
 * varsayım altında tamdır. Pencerede en az iki yükselen geçiş varsa ortalama ve etkin değer
 * tam periyot sayısı üzerinden hesaplanır (pencere uzunluğunun periyoda oranından bağımsız).
 */
export class SignalWindow {
  readonly windowSeconds: number;
  private result: SignalStatistics | null = null;
  private startTime = Number.NaN;
  private lastTime = Number.NaN;
  private lastValue = 0;
  private sum = 0;
  private sumSquares = 0;
  private low = Number.POSITIVE_INFINITY;
  private high = Number.NEGATIVE_INFINITY;
  /** Geçiş seviyesi ve histerezis (önceki pencerenin orta seviyesinden). */
  private level = 0;
  private hysteresis = 0;
  private above = false;
  private levelKnown = false;
  /** Seviyenin alındığı tepe-tepe genlik. */
  private levelSwing = 0;
  private crossings = 0;
  private firstCrossing = Number.NaN;
  private lastCrossing = Number.NaN;
  private sumAtFirst = 0;
  private squaresAtFirst = 0;
  private sumAtLast = 0;
  private squaresAtLast = 0;
  /** Pencereler arası süren son geçiş (düşük frekanslar için). */
  private previousCrossing = Number.NaN;
  private lastPeriod = Number.NaN;

  constructor(windowSeconds: number) {
    this.windowSeconds = windowSeconds > 0 ? windowSeconds : 0.1;
  }

  reset(time: number, value: number): void {
    this.result = null;
    this.levelKnown = false;
    this.previousCrossing = Number.NaN;
    this.lastPeriod = Number.NaN;
    this.begin(time, value);
  }

  private begin(time: number, value: number): void {
    this.startTime = time;
    this.lastTime = time;
    this.lastValue = value;
    this.sum = 0;
    this.sumSquares = 0;
    this.low = value;
    this.high = value;
    this.crossings = 0;
    this.firstCrossing = Number.NaN;
    this.lastCrossing = Number.NaN;
    if (this.levelKnown) this.above = value > this.level;
  }

  /** Kabul edilen bir çözüm noktasını ekler. */
  push(time: number, value: number): void {
    if (!Number.isFinite(value)) return;
    if (!Number.isFinite(this.lastTime) || time < this.lastTime) {
      this.reset(time, value);
      return;
    }
    const dt = time - this.lastTime;
    if (dt <= 0) {
      this.lastValue = value;
      return;
    }
    const previous = this.lastValue;
    if (!this.levelKnown && time - this.startTime >= this.windowSeconds / 4 && this.high > this.low) {
      // İlk pencere: çeyreği dolunca o ana kadarki orta seviye geçiş seviyesi olarak alınır,
      // böylece frekans ilk pencerenin sonunda da ölçülmüş olur.
      this.takeLevel(previous);
    }
    if (this.levelKnown) {
      if (!this.above && value > this.level + this.hysteresis) {
        // Yükselen geçiş: seviyeyi kestiği an doğrusal ara değerlemeyle bulunur.
        const span = value - previous;
        const fraction = span !== 0 ? Math.min(1, Math.max(0, (this.level - previous) / span)) : 1;
        const crossingTime = this.lastTime + fraction * dt;
        const partial = fraction * dt;
        const sumAt = this.sum + 0.5 * (previous + this.level) * partial;
        const squaresAt = this.sumSquares + ((previous * previous + previous * this.level + this.level * this.level) / 3) * partial;
        if (this.crossings === 0) {
          this.firstCrossing = crossingTime;
          this.sumAtFirst = sumAt;
          this.squaresAtFirst = squaresAt;
        }
        this.lastCrossing = crossingTime;
        this.sumAtLast = sumAt;
        this.squaresAtLast = squaresAt;
        this.crossings += 1;
        if (Number.isFinite(this.previousCrossing)) this.lastPeriod = crossingTime - this.previousCrossing;
        this.previousCrossing = crossingTime;
        this.above = true;
      } else if (this.above && value < this.level - this.hysteresis) {
        this.above = false;
      }
    }
    this.sum += 0.5 * (previous + value) * dt;
    this.sumSquares += ((previous * previous + previous * value + value * value) / 3) * dt;
    if (value < this.low) this.low = value;
    if (value > this.high) this.high = value;
    this.lastTime = time;
    this.lastValue = value;
    if (this.levelKnown && this.high - this.low > OUTGROWN * this.levelSwing) {
      // Sessiz işaret canlandı: eski seviye gürültünün içinde kalmıştır, sayılan geçişler geçersizdir.
      this.takeLevel(value);
      this.crossings = 0;
      this.firstCrossing = Number.NaN;
      this.previousCrossing = Number.NaN;
      this.lastPeriod = Number.NaN;
    }
    if (time - this.startTime >= this.windowSeconds) this.finish(time, value);
  }

  /** Geçiş seviyesini pencerenin şimdiye kadarki genliğinden alır. */
  private takeLevel(value: number): void {
    const swing = this.high - this.low;
    this.level = 0.5 * (this.high + this.low);
    this.hysteresis = 0.05 * swing;
    this.levelSwing = swing;
    this.levelKnown = swing > 0;
    this.above = value > this.level;
  }

  private finish(time: number, value: number): void {
    const span = time - this.startTime;
    let mean = this.sum / span;
    let meanSquare = this.sumSquares / span;
    let frequency = 0;
    if (this.crossings >= 2 && this.lastCrossing > this.firstCrossing) {
      const cycles = this.lastCrossing - this.firstCrossing;
      mean = (this.sumAtLast - this.sumAtFirst) / cycles;
      meanSquare = (this.squaresAtLast - this.squaresAtFirst) / cycles;
      frequency = (this.crossings - 1) / cycles;
    } else if (this.crossings >= 1 && Number.isFinite(this.lastPeriod) && this.lastPeriod > 0) {
      frequency = 1 / this.lastPeriod;
    } else if (Number.isFinite(this.previousCrossing) && Number.isFinite(this.lastPeriod) && time - this.previousCrossing < 1.5 * this.lastPeriod) {
      // Pencereden uzun periyotlu işaret: son ölçülen periyot geçerliliğini korur.
      frequency = 1 / this.lastPeriod;
    }
    const rms = Math.sqrt(Math.max(0, meanSquare));
    this.result = {
      mean,
      rms,
      acRms: Math.sqrt(Math.max(0, meanSquare - mean * mean)),
      min: this.low,
      max: this.high,
      frequency,
      span,
    };
    this.takeLevel(value);
    this.begin(time, value);
  }

  /** Son tamamlanan pencere; yoksa şimdiye kadarki kısmi pencere, o da yoksa anlık değer. */
  statistics(): SignalStatistics {
    if (this.result) return this.result;
    const span = Number.isFinite(this.lastTime) ? this.lastTime - this.startTime : 0;
    if (span > 0) {
      const mean = this.sum / span;
      const meanSquare = this.sumSquares / span;
      return { mean, rms: Math.sqrt(Math.max(0, meanSquare)), acRms: Math.sqrt(Math.max(0, meanSquare - mean * mean)), min: this.low, max: this.high, frequency: 0, span };
    }
    const value = this.lastValue;
    return { mean: value, rms: Math.abs(value), acRms: 0, min: value, max: value, frequency: 0, span: 0 };
  }

  get hasWindow(): boolean {
    return this.result !== null;
  }
}

/* ------------------------------------------------------------------ */
/* Tristör (SCR) ve triyak                                              */
/* ------------------------------------------------------------------ */

export interface ThyristorParameters {
  /** true: triyak (iki yönde iletir, kapı akımının yönü önemsizdir). */
  bidirectional: boolean;
  /** Kapı tetikleme akımı I_GT (A). */
  gateTriggerCurrent: number;
  /** Tutma akımı I_H (A). */
  holdingCurrent: number;
  /** İletim eşik gerilimi V_T0 (V). */
  onVoltage: number;
  /** İletim eğim direnci (Ω). */
  onResistance: number;
  /** Kesim direnci (Ω). */
  offResistance: number;
  /** Kapı akımının ölçüldüğü seri direnç (Ω). */
  gateSenseResistance: number;
}

const T_A = 0;
const T_K = 1;
const T_G = 2;
const T_GX = 3;

/**
 * Tristör / triyak ana yolu: parçalı doğrusal kilitlenen anahtar.
 *
 * Kesimde: yüksek direnç. İletimde: V_T0 eşik kaynağı + seri eğim direnci (yön, akım yönüne
 * göre). Tetikleme: kapı akımı |I_G| ≥ I_GT iken ana uçlar eşik geriliminin üzerinde ileri
 * kutupluysa (SCR'de yalnızca A→K, triyakta iki yönde). Sönme: ana akım tutma akımının altına
 * indiğinde ve kapı sürülmüyorken (ya da akım yön değiştirirken).
 *
 * Kapı akımı, kapı ucu ile iç düğüm arasındaki seri direncin (modelin ayrıca eklediği
 * `Resistor`) gerilim düşümünden okunur: uçlar [A, K, G, G_iç].
 */
export class Thyristor extends StampedElement {
  readonly kind: string;
  override readonly nonlinear = true;
  readonly dcPairs: readonly (readonly [number, number])[] = [[T_A, T_K]];
  readonly parameters: ThyristorParameters;
  /** İletimde mi. */
  conducting = false;
  /** İletim yönü: +1 A→K, −1 K→A (yalnızca triyak). */
  private direction: 1 | -1 = 1;

  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: ThyristorParameters) {
    super(id, componentId, nodes, pins);
    if (nodes.length !== 4) throw new RangeError(`'${id}': tristör dört düğüm gerektirir.`);
    const p = parameters;
    if (!(p.gateTriggerCurrent > 0) || !(p.holdingCurrent > 0)) throw new RangeError(`'${id}': tetikleme ve tutma akımları pozitif olmalı.`);
    if (!(p.onResistance > 0) || !(p.offResistance > p.onResistance)) throw new RangeError(`'${id}': iletim/kesim dirençleri geçersiz.`);
    if (!(p.onVoltage >= 0) || !(p.gateSenseResistance > 0)) throw new RangeError(`'${id}': eşik gerilimi veya kapı direnci geçersiz.`);
    this.kind = p.bidirectional ? 'triac' : 'scr';
    this.parameters = parameters;
  }

  private gateCurrent(x: Float64Array): number {
    return (this.voltage(x, T_G) - this.voltage(x, T_GX)) / this.parameters.gateSenseResistance;
  }

  private gateTriggered(x: Float64Array): boolean {
    const current = this.gateCurrent(x);
    return (this.parameters.bidirectional ? Math.abs(current) : current) >= this.parameters.gateTriggerCurrent;
  }

  /** Ana akım (A → K yönünde pozitif), verilen iletim durumu için. */
  private mainCurrent(x: Float64Array, conducting: boolean, direction: 1 | -1): number {
    const p = this.parameters;
    const voltage = this.voltage(x, T_A) - this.voltage(x, T_K);
    return conducting ? (voltage - direction * p.onVoltage) / p.onResistance : voltage / p.offResistance;
  }

  protected fill(x: Float64Array): void {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const va = this.voltage(x, T_A);
    const vk = this.voltage(x, T_K);
    if (this.conducting) {
      const g = 1 / p.onResistance;
      s.addConductance(T_A, T_K, g, va, vk);
      // Eşik gerilimi: seri kaynağın Norton eşdeğeri.
      const offset = this.direction * p.onVoltage * g;
      s.addF(T_A, -offset);
      s.addF(T_K, offset);
    } else {
      s.addConductance(T_A, T_K, 1 / p.offResistance, va, vk);
    }
  }

  /** Çözüme göre olması gereken durum; değişmeyecekse null. */
  private nextState(x: Float64Array): { conducting: boolean; direction: 1 | -1 } | null {
    const p = this.parameters;
    const triggered = this.gateTriggered(x);
    if (this.conducting) {
      const forward = this.direction * this.mainCurrent(x, true, this.direction);
      if (forward >= p.holdingCurrent) return null;
      if (triggered && forward > 0) return null;
      return { conducting: false, direction: this.direction };
    }
    if (!triggered) return null;
    const voltage = this.voltage(x, T_A) - this.voltage(x, T_K);
    const margin = p.onVoltage + p.holdingCurrent * p.onResistance;
    if (voltage > margin) return { conducting: true, direction: 1 };
    if (p.bidirectional && voltage < -margin) return { conducting: true, direction: -1 };
    return null;
  }

  dcStateUpdate(x: Float64Array): boolean {
    const next = this.nextState(x);
    if (next === null) return false;
    this.conducting = next.conducting;
    this.direction = next.direction;
    return true;
  }

  checkEvent(ctx: EventContext): number {
    if (this.nextState(ctx.x) === null) return 2;
    if (this.conducting) {
      // Sönme: ileri akımın tutma akımını kestiği an.
      const before = this.direction * this.mainCurrent(ctx.xPrevious, true, this.direction);
      const after = this.direction * this.mainCurrent(ctx.x, true, this.direction);
      const threshold = this.gateTriggered(ctx.x) ? 0 : this.parameters.holdingCurrent;
      if (after === before) return 1;
      const fraction = (threshold - before) / (after - before);
      return fraction <= 0 ? 1e-3 : fraction > 1 ? 1 : fraction;
    }
    // Tetikleme: kapı akımının eşiği kestiği an.
    const magnitude = (x: Float64Array): number => (this.parameters.bidirectional ? Math.abs(this.gateCurrent(x)) : this.gateCurrent(x));
    const before = magnitude(ctx.xPrevious);
    const after = magnitude(ctx.x);
    if (after === before || before >= this.parameters.gateTriggerCurrent) return 1;
    const fraction = (this.parameters.gateTriggerCurrent - before) / (after - before);
    return fraction <= 0 ? 1e-3 : fraction > 1 ? 1 : fraction;
  }

  /** Durum geçişi nokta kaydedildikten sonra yapılır: kayıttaki akım, çözümün ait olduğu durumla hesaplanır. */
  commit(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const next = this.nextState(ctx.x);
    if (next === null) return;
    this.conducting = next.conducting;
    this.direction = next.direction;
    ctx.discontinuity = true;
  }

  describeComponent(x: Float64Array): ComponentDescription {
    return { state: { conducting: this.conducting, gateCurrent: this.gateCurrent(x) } };
  }

  override probe(x: Float64Array, time: number): ElementProbe {
    const result = super.probe(x, time);
    result.quantities = { mainCurrent: result.currents[T_A] ?? 0, gateCurrent: this.gateCurrent(x) };
    return result;
  }
}

/* ------------------------------------------------------------------ */
/* Servo                                                                 */
/* ------------------------------------------------------------------ */

export interface ServoParameters {
  /** Darbe genişliği aralığı (s): `pulseMin` → `angleMin`, `pulseMax` → `angleMax`. */
  pulseMin: number;
  pulseMax: number;
  angleMin: number;
  angleMax: number;
  /** Anma geriliminde dönüş hızı (°/s). */
  slewRate: number;
  ratedVoltage: number;
  /** Çalışma için en düşük besleme (V). */
  minSupply: number;
  /** Boştaki ve hareket halindeki besleme akımları (A, anma geriliminde). */
  idleCurrent: number;
  movingCurrent: number;
  /** İşaret girişi direnci (Ω) ve lojik eşiği (V). */
  inputResistance: number;
  threshold: number;
  /** Darbe gelmezse konum denetiminin bırakıldığı süre (s). */
  signalTimeout: number;
  initialAngle: number;
}

const S_VCC = 0;
const S_GND = 1;
const S_SIG = 2;

/**
 * Konum denetimli hobi servosu. İşaret ucundaki darbelerin genişliği kabul edilen adımlar
 * arasında doğrusal ara değerlemeyle ölçülür; geçerli bir darbe hedef açıyı belirler ve mil,
 * besleme gerilimiyle orantılı hızla hedefe döner. Besleme akımı boşta ve hareket halinde
 * farklı iki iletkenlikle modellenir.
 */
export class ServoMotor extends StampedElement {
  readonly kind = 'servo';
  readonly parameters: ServoParameters;
  angle: number;
  target: number;
  pulseWidth = 0;
  private moving = false;
  private powered = false;
  private high = false;
  private riseTime = Number.NaN;
  private lastPulseTime = Number.NEGATIVE_INFINITY;
  private lastTime = 0;
  private lastSignal = 0;
  private hasSignal = false;

  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: ServoParameters) {
    super(id, componentId, nodes, pins);
    const p = parameters;
    if (!(p.pulseMax > p.pulseMin) || !(p.pulseMin > 0)) throw new RangeError(`'${id}': darbe genişliği aralığı geçersiz.`);
    if (!(p.angleMax > p.angleMin)) throw new RangeError(`'${id}': açı aralığı geçersiz.`);
    if (!(p.slewRate > 0) || !(p.ratedVoltage > 0) || !(p.inputResistance > 0)) throw new RangeError(`'${id}': servo parametreleri pozitif olmalı.`);
    this.parameters = parameters;
    this.angle = Math.min(p.angleMax, Math.max(p.angleMin, p.initialAngle));
    this.target = this.angle;
  }

  protected fill(x: Float64Array): void {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const vcc = this.voltage(x, S_VCC);
    const gnd = this.voltage(x, S_GND);
    const supplyCurrent = p.idleCurrent + (this.moving ? p.movingCurrent : 0);
    s.addConductance(S_VCC, S_GND, Math.max(OPEN_CONDUCTANCE, supplyCurrent / p.ratedVoltage), vcc, gnd);
    s.addConductance(S_SIG, S_GND, 1 / p.inputResistance, this.voltage(x, S_SIG), gnd);
  }

  initTransient(ctx: TransientInitContext): void {
    this.lastTime = 0;
    this.lastSignal = ctx.useInitialConditions ? 0 : this.voltage(ctx.x, S_SIG) - this.voltage(ctx.x, S_GND);
    this.high = this.lastSignal > this.parameters.threshold;
    this.riseTime = Number.NaN;
    this.lastPulseTime = Number.NEGATIVE_INFINITY;
    this.hasSignal = false;
    this.moving = false;
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const p = this.parameters;
    const supply = this.voltage(ctx.x, S_VCC) - this.voltage(ctx.x, S_GND);
    const signal = this.voltage(ctx.x, S_SIG) - this.voltage(ctx.x, S_GND);
    const dt = ctx.time - this.lastTime;
    this.powered = supply >= p.minSupply;

    if (dt > 0) {
      const crossing = (): number => {
        const span = signal - this.lastSignal;
        const fraction = span !== 0 ? Math.min(1, Math.max(0, (p.threshold - this.lastSignal) / span)) : 1;
        return this.lastTime + fraction * dt;
      };
      if (!this.high && signal > p.threshold) {
        this.high = true;
        this.riseTime = crossing();
      } else if (this.high && signal < p.threshold) {
        this.high = false;
        if (Number.isFinite(this.riseTime)) {
          const width = crossing() - this.riseTime;
          // Geçerli konum darbeleri: aralığın %40 dışına kadar kabul edilir, daha ötesi yok sayılır.
          const slack = 0.4 * (p.pulseMax - p.pulseMin);
          if (width >= p.pulseMin - slack && width <= p.pulseMax + slack) {
            this.pulseWidth = width;
            const position = Math.min(1, Math.max(0, (width - p.pulseMin) / (p.pulseMax - p.pulseMin)));
            this.target = p.angleMin + (p.angleMax - p.angleMin) * position;
            this.lastPulseTime = ctx.time;
            this.hasSignal = true;
          }
        }
        this.riseTime = Number.NaN;
      }
    }

    const driven = this.powered && this.hasSignal && ctx.time - this.lastPulseTime <= p.signalTimeout;
    let moving = false;
    if (driven && dt > 0) {
      const error = this.target - this.angle;
      if (Math.abs(error) > 1e-6) {
        const step = p.slewRate * (supply / p.ratedVoltage) * dt;
        if (Math.abs(error) <= step) this.angle = this.target;
        else {
          this.angle += Math.sign(error) * step;
          moving = true;
        }
      }
    }
    if (moving !== this.moving) {
      this.moving = moving;
      ctx.discontinuity = true;
    }
    this.lastTime = ctx.time;
    this.lastSignal = signal;
  }

  describeComponent(): ComponentDescription {
    return {
      state: {
        angleDeg: this.angle,
        // The same angle as `servo.write()` counts it: from the end stop, not from the middle.
        positionDeg: this.angle - this.parameters.angleMin,
        targetDeg: this.target,
        pulseWidth: this.pulseWidth,
        moving: this.moving,
        powered: this.powered,
        signalValid: this.hasSignal,
      },
    };
  }
}

/* ------------------------------------------------------------------ */
/* Tek kutuplu adım motoru (rotor)                                      */
/* ------------------------------------------------------------------ */

export interface StepperRotorParameters {
  /** Bobin eleman kimlikleri, elektriksel sırayla (0°, 90°, 180°, 270°). */
  coilElementIds: readonly string[];
  /** Çıkış mili devri başına yarım adım sayısı (28BYJ-48: 4096). */
  halfStepsPerRevolution: number;
  /** Rotorun alana kilitlenmesi için gereken en küçük bobin akımı (A). */
  minimumCurrent: number;
  /** Rotorun izleyebildiği en yüksek hız (yarım adım/s). */
  maxHalfStepRate: number;
  initialAngle: number;
}

/**
 * Adım motorunun rotoru. Elektriksel uçları yoktur: faz bobinleri ayrı `Inductor` elemanlarıdır ve
 * rotor onların dal akımlarını okur. Dört bobin tek kutuplu motordur (akımın yönü önemsiz, fazlar 90°
 * arayla), iki bobin çift kutuplu motordur (akımın işareti alanın yönüdür). Stator alanının elektriksel
 * açısı faz akımlarının vektör toplamından bulunur; rotor en kısa yoldan bu açıya döner (hız sınırıyla).
 * Alan 180° elektriksel açıdan fazla sıçrarsa (atlanan adımlar) rotor eşzamanlılığı yitirir ve
 * en yakın denge konumuna gider — gerçek motorun adım kaçırması gibi.
 */
export class StepperRotor implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'stepper-rotor';
  readonly nodes: number[] = [];
  readonly pins: (string | null)[] = [];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  readonly parameters: StepperRotorParameters;
  /** Birikmiş elektriksel açı (°). */
  private electrical = 0;
  /** İlk kilitlenmedeki elektriksel açı: mil açısı buna göre ölçülür. */
  private origin = 0;
  private aligned = false;
  private branches: number[] = [];
  private lastTime = 0;
  private holding = false;
  private readonly initialAngle: number;

  constructor(id: string, componentId: string, parameters: StepperRotorParameters) {
    this.id = id;
    this.componentId = componentId;
    if (!(parameters.halfStepsPerRevolution >= 8)) throw new RangeError(`'${id}': devir başına adım sayısı geçersiz.`);
    if (!(parameters.maxHalfStepRate > 0) || !(parameters.minimumCurrent > 0)) throw new RangeError(`'${id}': adım motoru parametreleri pozitif olmalı.`);
    this.parameters = parameters;
    this.initialAngle = parameters.initialAngle;
  }

  setup(ctx: SetupContext): void {
    this.branches = this.parameters.coilElementIds.map((elementId) => ctx.branchOfElement(elementId));
  }

  load(): void {
    /* elektriksel ucu yok */
  }

  loadAc(): void {
    /* elektriksel ucu yok */
  }

  /** Stator alanının elektriksel açısı (°) ve büyüklüğü (A). */
  private field(x: Float64Array): { angle: number; magnitude: number } {
    let fx = 0;
    let fy = 0;
    const bipolar = this.branches.length === 2;
    for (let phase = 0; phase < this.branches.length; phase++) {
      const branch = this.branches[phase] ?? -1;
      const signed = branch >= 0 ? (x[branch] as number) : 0;
      const current = bipolar ? signed : Math.abs(signed);
      const radians = (phase * Math.PI) / 2;
      fx += current * Math.cos(radians);
      fy += current * Math.sin(radians);
    }
    return { angle: (Math.atan2(fy, fx) * 180) / Math.PI, magnitude: Math.hypot(fx, fy) };
  }

  initTransient(ctx: TransientInitContext): void {
    this.lastTime = 0;
    this.aligned = false;
    this.electrical = 0;
    if (!ctx.useInitialConditions) this.follow(ctx.x, 0);
  }

  private follow(x: Float64Array, dt: number): void {
    const field = this.field(x);
    this.holding = field.magnitude >= this.parameters.minimumCurrent;
    if (!this.holding) return;
    if (!this.aligned) {
      // İlk enerjilenme: rotor bulunduğu yerde alana kilitlenir (bu bir adım sayılmaz).
      this.electrical = field.angle;
      this.aligned = true;
      this.origin = field.angle;
      return;
    }
    let delta = (field.angle - this.electrical) % 360;
    if (delta > 180) delta -= 360;
    if (delta <= -180) delta += 360;
    if (Math.abs(delta) < 1e-9) return;
    // Bir yarım adım 45° elektriksel açıdır.
    const limit = this.parameters.maxHalfStepRate * 45 * dt;
    this.electrical += Math.abs(delta) <= limit ? delta : Math.sign(delta) * limit;
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const dt = ctx.time - this.lastTime;
    this.lastTime = ctx.time;
    if (dt > 0) this.follow(ctx.x, dt);
  }

  /** Çıkış mili açısı (°): bir elektriksel tur sekiz yarım adımdır. */
  get shaftAngle(): number {
    return this.initialAngle + ((this.electrical - this.origin) * 8) / this.parameters.halfStepsPerRevolution;
  }

  get halfSteps(): number {
    return (this.electrical - this.origin) / 45;
  }

  describeComponent(): ComponentDescription {
    return { state: { angleDeg: this.shaftAngle, halfSteps: Math.round(this.halfSteps * 1000) / 1000, holding: this.holding } };
  }

  probe(): ElementProbe {
    return { currents: [], power: 0, quantities: { shaftAngle: this.shaftAngle, halfSteps: this.halfSteps } };
  }
}

/* ------------------------------------------------------------------ */
/* Genel sensör çıkış katı                                               */
/* ------------------------------------------------------------------ */

/** Çıkış ucunun bu andaki sürülme biçimi. */
export type SensorDrive =
  | { kind: 'open' }
  /** Toprağa çeken açık kollektör/akaç çıkış. */
  | { kind: 'sink'; resistance: number }
  /** Toprağa göre `voltage` seviyesini `resistance` üzerinden süren çıkış. */
  | { kind: 'level'; voltage: number; resistance: number };

export interface SensorOutputParameters {
  /** Besleme akımı (A) anma geriliminde; iletkenlik olarak modellenir. */
  supplyCurrent: number;
  ratedVoltage: number;
  minSupply: number;
  /** Çıkış ile besleme arasındaki iç çekme direnci (Ω); yoksa 0. */
  pullUpResistance: number;
}

const O_VCC = 0;
const O_GND = 1;
const O_OUT = 2;

/**
 * Üç uçlu (besleme, toprak, çıkış) sensör modüllerinin çıkış katı. Çıkışın nasıl sürüleceğini
 * `driveOf(durum, besleme gerilimi)` söyler; besleme en düşük değerin altındaysa çıkış bırakılır.
 * Histerezisli sensörler (Hall) durumlarını `driveOf` içinde kendileri tutar.
 */
export class SensorOutput extends StampedElement {
  readonly kind = 'sensor-output';
  readonly parameters: SensorOutputParameters;
  private readonly driveOf: (state: ParameterMap, supply: number) => SensorDrive;
  private state: ParameterMap;
  private drive: SensorDrive = { kind: 'open' };
  private powered = false;

  constructor(
    id: string,
    componentId: string,
    nodes: readonly number[],
    pins: readonly (string | null)[],
    parameters: SensorOutputParameters,
    initialState: ParameterMap,
    driveOf: (state: ParameterMap, supply: number) => SensorDrive,
  ) {
    super(id, componentId, nodes, pins);
    if (!(parameters.ratedVoltage > 0) || !(parameters.supplyCurrent >= 0)) throw new RangeError(`'${id}': besleme parametreleri geçersiz.`);
    this.parameters = parameters;
    this.state = { ...initialState };
    this.driveOf = driveOf;
  }

  protected fill(x: Float64Array): void {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const vcc = this.voltage(x, O_VCC);
    const gnd = this.voltage(x, O_GND);
    const out = this.voltage(x, O_OUT);
    s.addConductance(O_VCC, O_GND, Math.max(OPEN_CONDUCTANCE, p.supplyCurrent / p.ratedVoltage), vcc, gnd);
    if (p.pullUpResistance > 0) s.addConductance(O_OUT, O_VCC, 1 / p.pullUpResistance, out, vcc);
    const drive = this.drive;
    if (drive.kind === 'sink') {
      s.addConductance(O_OUT, O_GND, 1 / drive.resistance, out, gnd);
    } else if (drive.kind === 'level') {
      const g = 1 / drive.resistance;
      s.addConductance(O_OUT, O_GND, g, out, gnd);
      s.addF(O_OUT, -g * drive.voltage);
      s.addF(O_GND, g * drive.voltage);
    } else {
      s.addConductance(O_OUT, O_GND, OPEN_CONDUCTANCE, out, gnd);
    }
  }

  private sameDrive(a: SensorDrive, b: SensorDrive): boolean {
    if (a.kind !== b.kind) return false;
    if (a.kind === 'sink' && b.kind === 'sink') return a.resistance === b.resistance;
    if (a.kind === 'level' && b.kind === 'level') return a.resistance === b.resistance && Math.abs(a.voltage - b.voltage) < 1e-12;
    return true;
  }

  /** Durumu besleme gerilimine göre yeniden değerlendirir; çıkış değiştiyse true. */
  private evaluate(x: Float64Array): boolean {
    const supply = this.voltage(x, O_VCC) - this.voltage(x, O_GND);
    this.powered = supply >= this.parameters.minSupply;
    const next: SensorDrive = this.powered ? this.driveOf(this.state, supply) : { kind: 'open' };
    if (this.sameDrive(next, this.drive)) return false;
    this.drive = next;
    return true;
  }

  dcStateUpdate(x: Float64Array): boolean {
    return this.evaluate(x);
  }

  commit(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    if (this.evaluate(ctx.x)) ctx.discontinuity = true;
  }

  setComponentState(state: ParameterMap): boolean {
    this.state = { ...this.state, ...state };
    // Besleme durumu bir sonraki kabul edilen adımda yeniden okunur; şimdilik son bilinenle değerlendirilir.
    const next: SensorDrive = this.powered ? this.driveOf(this.state, this.parameters.ratedVoltage) : this.drive;
    if (this.sameDrive(next, this.drive)) return false;
    this.drive = next;
    return true;
  }

  describeComponent(x: Float64Array): ComponentDescription {
    const out = this.voltage(x, O_OUT) - this.voltage(x, O_GND);
    return { state: { powered: this.powered, outputVoltage: out, outputActive: this.drive.kind !== 'open' } };
  }
}

/* ------------------------------------------------------------------ */
/* Ultrasonik mesafe sensörü (HC-SR04 türü)                             */
/* ------------------------------------------------------------------ */

export interface UltrasonicParameters {
  /** Tetik darbesinin en kısa süresi (s). */
  triggerPulse: number;
  /** Tetikten yankı darbesinin başına kadar geçen süre (s): 8 çevrimlik patlama + işlem. */
  burstDelay: number;
  /** Yankı alınamazsa darbenin süresi (s). */
  timeout: number;
  soundSpeed: number;
  minDistance: number;
  maxDistance: number;
  supplyCurrent: number;
  ratedVoltage: number;
  minSupply: number;
  inputResistance: number;
  outputResistance: number;
  /** Lojik eşik / besleme oranı. */
  thresholdRatio: number;
}

const U_VCC = 0;
const U_GND = 1;
const U_TRIG = 2;
const U_ECHO = 3;

/**
 * Tetik/yankı arayüzlü ultrasonik mesafe sensörü. Tetik ucu en az `triggerPulse` kadar yüksek
 * kalıp düştüğünde ölçüm başlar; `burstDelay` sonra yankı ucu yükselir ve gidiş-dönüş süresi
 * 2·d/c kadar yüksek kalır. Mesafe, bileşenin etkileşimli `distance` durumudur (metre).
 * Yankı kenarları kırılma noktası olarak bildirilir: darbe genişliği zaman adımından bağımsızdır.
 */
export class UltrasonicRanger extends StampedElement {
  readonly kind = 'ultrasonic-ranger';
  readonly parameters: UltrasonicParameters;
  private distance: number;
  private echoHigh = false;
  private trigHigh = false;
  private trigRise = Number.NaN;
  private echoStart = Number.POSITIVE_INFINITY;
  private echoEnd = Number.POSITIVE_INFINITY;
  private lastTime = 0;
  private lastTrig = 0;
  private powered = false;
  private measurements = 0;
  private lastEchoWidth = 0;

  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: UltrasonicParameters, distance: number) {
    super(id, componentId, nodes, pins);
    if (!(parameters.soundSpeed > 0) || !(parameters.outputResistance > 0) || !(parameters.inputResistance > 0)) {
      throw new RangeError(`'${id}': ultrasonik sensör parametreleri pozitif olmalı.`);
    }
    this.parameters = parameters;
    this.distance = distance;
  }

  protected fill(x: Float64Array): void {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const vcc = this.voltage(x, U_VCC);
    const gnd = this.voltage(x, U_GND);
    const echo = this.voltage(x, U_ECHO);
    s.addConductance(U_VCC, U_GND, Math.max(OPEN_CONDUCTANCE, p.supplyCurrent / p.ratedVoltage), vcc, gnd);
    s.addConductance(U_TRIG, U_GND, 1 / p.inputResistance, this.voltage(x, U_TRIG), gnd);
    // Yankı çıkışı: yüksekken beslemeye, alçakken toprağa çıkış direnci üzerinden bağlanır.
    const g = 1 / p.outputResistance;
    if (this.echoHigh) s.addConductance(U_ECHO, U_VCC, g, echo, vcc);
    else s.addConductance(U_ECHO, U_GND, g, echo, gnd);
  }

  initTransient(ctx: TransientInitContext): void {
    this.lastTime = 0;
    this.lastTrig = ctx.useInitialConditions ? 0 : this.voltage(ctx.x, U_TRIG) - this.voltage(ctx.x, U_GND);
    this.trigHigh = false;
    this.trigRise = Number.NaN;
    this.echoHigh = false;
    this.echoStart = Number.POSITIVE_INFINITY;
    this.echoEnd = Number.POSITIVE_INFINITY;
  }

  /** Geçerli mesafe için yankı darbesinin süresi (s). */
  echoDuration(): number {
    const p = this.parameters;
    if (!(this.distance >= p.minDistance) || this.distance > p.maxDistance) return p.timeout;
    return (2 * this.distance) / p.soundSpeed;
  }

  /** Tetik ölçümü ve yankı çıkışının konum değiştirmesi: nokta kaydedildikten sonra işlenir. */
  commit(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const p = this.parameters;
    const supply = this.voltage(ctx.x, U_VCC) - this.voltage(ctx.x, U_GND);
    const trig = this.voltage(ctx.x, U_TRIG) - this.voltage(ctx.x, U_GND);
    const dt = ctx.time - this.lastTime;
    this.powered = supply >= p.minSupply;
    const threshold = p.thresholdRatio * Math.max(supply, p.minSupply);

    if (dt > 0) {
      const crossing = (): number => {
        const span = trig - this.lastTrig;
        const fraction = span !== 0 ? Math.min(1, Math.max(0, (threshold - this.lastTrig) / span)) : 1;
        return this.lastTime + fraction * dt;
      };
      if (!this.trigHigh && trig > threshold) {
        this.trigHigh = true;
        this.trigRise = crossing();
      } else if (this.trigHigh && trig < threshold) {
        this.trigHigh = false;
        const fall = crossing();
        const idle = !this.echoHigh && !Number.isFinite(this.echoStart);
        if (this.powered && idle && Number.isFinite(this.trigRise) && fall - this.trigRise >= p.triggerPulse * 0.9) {
          this.echoStart = Math.max(ctx.time, fall + p.burstDelay);
          this.echoEnd = this.echoStart + this.echoDuration();
          ctx.discontinuity = true;
        }
        this.trigRise = Number.NaN;
      }
    }

    if (!this.echoHigh && ctx.time >= this.echoStart * (1 - 1e-12)) {
      this.echoHigh = true;
      ctx.discontinuity = true;
    }
    if (this.echoHigh && ctx.time >= this.echoEnd * (1 - 1e-12)) {
      this.echoHigh = false;
      this.lastEchoWidth = this.echoEnd - this.echoStart;
      this.measurements += 1;
      this.echoStart = Number.POSITIVE_INFINITY;
      this.echoEnd = Number.POSITIVE_INFINITY;
      ctx.discontinuity = true;
    }
    this.lastTime = ctx.time;
    this.lastTrig = trig;
  }

  nextBreakpoint(time: number): number {
    if (!this.echoHigh && this.echoStart > time) return this.echoStart;
    if (this.echoHigh && this.echoEnd > time) return this.echoEnd;
    return Number.POSITIVE_INFINITY;
  }

  setComponentState(state: ParameterMap): boolean {
    // Mesafe çevresel giriştir (`distanceM`); `distance` adıyla verilen durum da kabul edilir.
    const distance = typeof state.distanceM === 'number' ? state.distanceM : state.distance;
    if (typeof distance === 'number' && Number.isFinite(distance)) this.distance = distance;
    return false;
  }

  describeComponent(): ComponentDescription {
    return {
      state: {
        powered: this.powered,
        echoHigh: this.echoHigh,
        measurements: this.measurements,
        echoWidth: this.lastEchoWidth,
        measuredDistance: (this.lastEchoWidth * this.parameters.soundSpeed) / 2,
      },
    };
  }
}

/* ------------------------------------------------------------------ */
/* İşaret gözlemcisi (pasif buzzer)                                     */
/* ------------------------------------------------------------------ */

/**
 * İki uç arasındaki gerilimi izleyen, devreye hiçbir şey damgalamayan gözlemci. Pasif buzzer
 * gibi "üzerindeki işaretin frekansına göre davranan" parçaların durumunu üretir.
 */
export class VoltageObserver implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'voltage-observer';
  readonly nodes: number[];
  readonly pins: (string | null)[] = [null, null];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  readonly window: SignalWindow;
  private positive = -1;
  private negative = -1;
  private count = 0;

  constructor(id: string, componentId: string, nodePositive: number, nodeNegative: number, windowSeconds: number) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodePositive, nodeNegative];
    this.window = new SignalWindow(windowSeconds);
  }

  setup(ctx: SetupContext): void {
    this.count = ctx.n;
    this.positive = ctx.eq(this.nodes[0] as number);
    this.negative = ctx.eq(this.nodes[1] as number);
  }

  load(): void {
    /* gözlemci: damga yok */
  }

  loadAc(): void {
    /* gözlemci: damga yok */
  }

  private read(x: Float64Array): number {
    const at = (index: number): number => (index >= 0 && index < this.count ? (x[index] as number) : 0);
    return at(this.positive) - at(this.negative);
  }

  initTransient(ctx: TransientInitContext): void {
    this.window.reset(0, ctx.useInitialConditions ? 0 : this.read(ctx.x));
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    this.window.push(ctx.time, this.read(ctx.x));
  }

  probe(): ElementProbe {
    return { currents: [0, 0], power: 0 };
  }
}
