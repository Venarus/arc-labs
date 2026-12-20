/**
 * Elektromekanik ve düzenlenmiş kaynak elemanları: fırçalı DC motor, sabit
 * gerilim / sabit akım (CV/CC) laboratuvar güç kaynağı ve ray sınırlı sensör
 * çıkış kaynağı.
 */

import type { ParameterMap } from '../../shared/types.ts';
import type {
  AcLoadContext,
  AcceptContext,
  AnalogElement,
  ElementProbe,
  LoadContext,
  SetupContext,
  TransientInitContext,
} from '../../solver/circuit.ts';
import { limitSaturation } from '../../solver/limiting.ts';
import { TerminalStamp } from './stamping.ts';

/* ------------------------------------------------------------------ */
/* Fırçalı DC motor                                                      */
/* ------------------------------------------------------------------ */

export interface DcMotorParameters {
  /** Armatür direnci (Ω) ve endüktansı (H). */
  resistance: number;
  inductance: number;
  /** Tork sabiti k_t (N·m/A) ve zıt EMK sabiti k_e (V·s/rad). */
  torqueConstant: number;
  backEmfConstant: number;
  /** Rotor eylemsizliği J (kg·m²) ve viskoz sürtünme b (N·m·s/rad). */
  inertia: number;
  viscousFriction: number;
  /** Harekete karşı koyan sabit yük torku (N·m); T = T_yük·tanh(ω / 1 rad/s). */
  loadTorque: number;
  /** Motorun kendi sabit (Coulomb) sürtünme torku (N·m): fırça ve yatak sürtünmesi; yük torkuyla aynı biçimde etkir. */
  frictionTorque?: number;
}

/** Sabit torkların (yük, sürtünme) yumuşatıldığı hız ölçeği (rad/s): T·tanh(ω / ölçek). */
export const MOTOR_TORQUE_SPEED_SCALE = 1;

const M_A = 0;
const M_B = 1;
const M_I = 2;
const M_W = 3;

/**
 * Fırçalı DC motor (doğrusal model):
 *   v = R·i + L·di/dt + k_e·ω,     J·dω/dt = k_t·i − b·ω − (T_yük + T_sürtünme)·tanh(ω / 1 rad/s)
 * Akım i ve açısal hız ω ek bilinmeyenlerdir; elektriksel ve mekanik denklemler
 * aynı matris içinde örtük olarak (birlikte) çözülür.
 *
 * Sabit tork terimi doyan bir karakteristiktir: hız birkaç rad/s'yi geçince düzdür. Newton
 * yinelemesinde hız adımı `limitSaturation` ile sınırlanır; aksi halde kilitli (yükü torkundan
 * büyük) motorda çözüm ileri ve geri dönüş arasında gidip gelir.
 */
export class DcMotor implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'dc-motor';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 2;
  branchIndex = -1;
  readonly nonlinear: boolean;
  readonly parameters: DcMotorParameters;

  private readonly stamp = new TerminalStamp(4);
  private fluxPrevious = 0;
  private voltagePrevious = 0;
  private momentumPrevious = 0;
  private torquePrevious = 0;
  /** Sabit tork toplamı (yük + sürtünme) ve Newton sınırlama belleği (hız / ölçek). */
  private readonly resistingTorque: number;
  private speedLast = 0;
  private speedAccepted = 0;

  constructor(id: string, componentId: string, nodeA: number, nodeB: number, parameters: DcMotorParameters, pins: (string | null)[] = [null, null]) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodeA, nodeB];
    this.pins = pins;
    this.parameters = parameters;
    const p = parameters;
    if (!(p.resistance > 0)) throw new RangeError(`'${id}': armatür direnci pozitif olmalı.`);
    if (!(p.torqueConstant > 0) || !(p.backEmfConstant > 0)) throw new RangeError(`'${id}': motor sabitleri pozitif olmalı.`);
    const frictionTorque = p.frictionTorque ?? 0;
    if (p.inductance < 0 || p.inertia < 0 || p.viscousFriction < 0 || p.loadTorque < 0 || frictionTorque < 0) {
      throw new RangeError(`'${id}': endüktans, eylemsizlik, sürtünme ve yük torku negatif olamaz.`);
    }
    this.resistingTorque = p.loadTorque + frictionTorque;
    this.nonlinear = this.resistingTorque > 0;
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupIndices(ctx, [ctx.eq(this.nodes[0] as number), ctx.eq(this.nodes[1] as number), this.branchIndex, this.branchIndex + 1]);
  }

  private fill(ctx: LoadContext): void {
    const { x, ag, theta } = ctx;
    const transient = ctx.mode === 'tran';
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const current = s.value(x, M_I);
    const speed = s.value(x, M_W);
    s.addF(M_A, current);
    s.addF(M_B, -current);
    s.addJ(M_A, M_I, 1);
    s.addJ(M_B, M_I, -1);
    let inductive = 0;
    let inertial = 0;
    let gL = 0;
    let gJ = 0;
    if (transient) {
      gL = ag * p.inductance;
      inductive = ag * (p.inductance * current - this.fluxPrevious) - theta * this.voltagePrevious;
      gJ = ag * p.inertia;
      inertial = ag * (p.inertia * speed - this.momentumPrevious) - theta * this.torquePrevious;
    }
    // Elektriksel: v_a − v_b − R·i − k_e·ω − v_L = 0
    s.addF(M_I, s.value(x, M_A) - s.value(x, M_B) - p.resistance * current - p.backEmfConstant * speed - inductive);
    s.addJ(M_I, M_A, 1);
    s.addJ(M_I, M_B, -1);
    s.addJ(M_I, M_I, -p.resistance - gL);
    s.addJ(M_I, M_W, -p.backEmfConstant);
    // Mekanik: k_t·i − b·ω − T_sabit·tanh(ω / ölçek) − J·dω/dt = 0
    let resisting = 0;
    let resistingSlope = 0;
    if (this.resistingTorque > 0) {
      const limit = limitSaturation(speed / MOTOR_TORQUE_SPEED_SCALE, this.speedLast);
      const argument = limit.value;
      this.speedLast = argument;
      const t = Math.tanh(argument);
      resistingSlope = (this.resistingTorque * (1 - t * t)) / MOTOR_TORQUE_SPEED_SCALE;
      resisting = this.resistingTorque * t;
      if (limit.limited) {
        // Doğrusallaştırma sınırlanmış hızdadır; tork gerçek yineleme noktasına doğrusal taşınır.
        ctx.limited = true;
        resisting += resistingSlope * (speed - argument * MOTOR_TORQUE_SPEED_SCALE);
      }
    }
    s.addF(M_W, p.torqueConstant * current - p.viscousFriction * speed - resisting - inertial);
    s.addJ(M_W, M_I, p.torqueConstant);
    s.addJ(M_W, M_W, -p.viscousFriction - resistingSlope - gJ);
  }

  load(ctx: LoadContext): void {
    this.fill(ctx);
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    // Çalışma noktası etrafında: son DC Jacobian'ı + jω·L ve jω·J terimleri.
    this.stamp.stampAcReal(ctx);
    this.stamp.addAcImag(ctx, M_I, M_I, -ctx.omega * this.parameters.inductance);
    this.stamp.addAcImag(ctx, M_W, M_W, -ctx.omega * this.parameters.inertia);
  }

  initTransient(ctx: TransientInitContext): void {
    const current = ctx.useInitialConditions ? 0 : (ctx.x[this.branchIndex] as number);
    const speed = ctx.useInitialConditions ? 0 : (ctx.x[this.branchIndex + 1] as number);
    this.fluxPrevious = this.parameters.inductance * current;
    this.momentumPrevious = this.parameters.inertia * speed;
    this.voltagePrevious = 0;
    this.torquePrevious = 0;
    this.speedAccepted = speed / MOTOR_TORQUE_SPEED_SCALE;
    this.speedLast = this.speedAccepted;
  }

  reject(): void {
    this.speedLast = this.speedAccepted;
  }

  accept(ctx: AcceptContext): void {
    this.speedAccepted = (ctx.x[this.branchIndex + 1] as number) / MOTOR_TORQUE_SPEED_SCALE;
    this.speedLast = this.speedAccepted;
    if (ctx.mode !== 'tran') return;
    const p = this.parameters;
    const flux = p.inductance * (ctx.x[this.branchIndex] as number);
    const momentum = p.inertia * (ctx.x[this.branchIndex + 1] as number);
    const voltage = ctx.ag * (flux - this.fluxPrevious) - ctx.theta * this.voltagePrevious;
    const torque = ctx.ag * (momentum - this.momentumPrevious) - ctx.theta * this.torquePrevious;
    this.fluxPrevious = flux;
    this.momentumPrevious = momentum;
    this.voltagePrevious = voltage;
    this.torquePrevious = torque;
  }

  probe(x: Float64Array): ElementProbe {
    const p = this.parameters;
    const current = x[this.branchIndex] as number;
    const speed = x[this.branchIndex + 1] as number;
    const voltage = (x[this.stamp.index[M_A] as number] as number) - (x[this.stamp.index[M_B] as number] as number);
    return {
      currents: [current, -current],
      power: voltage * current,
      quantities: {
        speed,
        rpm: (speed * 60) / (2 * Math.PI),
        torque: p.torqueConstant * current,
        backEmf: p.backEmfConstant * speed,
        mechanicalPower: p.torqueConstant * current * speed,
      },
    };
  }
}

/* ------------------------------------------------------------------ */
/* CV/CC güç kaynağı                                                     */
/* ------------------------------------------------------------------ */

const S_POS = 0;
const S_NEG = 1;
const S_I = 2;

/**
 * Sabit gerilim / sabit akım kaynağı. Tamamlayıcılık koşulu
 *   0 ≤ (V_ayar − v) ⟂ (I_sınır − i) ≥ 0
 * Fischer–Burmeister işleviyle tek bir türevlenebilir denkleme çevrilir:
 *   φ(a, b) = a + b − √(a² + b² + δ²) = 0,  a = (V_ayar − v)/V_ref,  b = (I_sınır − i)/I_ref.
 * i: artı uçtan devreye verilen akım. Çıkış kapalıyken i = 0 (açık devre).
 */
export class RegulatedSupply implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'regulated-supply';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 1;
  branchIndex = -1;
  readonly nonlinear = true;
  voltage: number;
  currentLimit: number;
  enabled: boolean;

  private readonly stamp = new TerminalStamp(3);
  private readonly stateReader: ((state: ParameterMap) => { voltage: number; currentLimit: number; enabled: boolean }) | null;

  constructor(
    id: string,
    componentId: string,
    nodePositive: number,
    nodeNegative: number,
    settings: { voltage: number; currentLimit: number; enabled: boolean },
    pins: (string | null)[] = [null, null],
    stateReader: ((state: ParameterMap) => { voltage: number; currentLimit: number; enabled: boolean }) | null = null,
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodePositive, nodeNegative];
    this.pins = pins;
    this.voltage = settings.voltage;
    this.currentLimit = settings.currentLimit;
    this.enabled = settings.enabled;
    this.stateReader = stateReader;
    this.validate();
  }

  private validate(): void {
    if (!Number.isFinite(this.voltage) || this.voltage < 0) throw new RangeError(`'${this.id}': gerilim ayarı negatif olmayan sonlu bir sayı olmalı.`);
    if (!(this.currentLimit > 0) || !Number.isFinite(this.currentLimit)) throw new RangeError(`'${this.id}': akım sınırı pozitif ve sonlu olmalı.`);
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupIndices(ctx, [ctx.eq(this.nodes[0] as number), ctx.eq(this.nodes[1] as number), this.branchIndex]);
  }

  load(ctx: LoadContext): void {
    const s = this.stamp;
    s.clear();
    const x = ctx.x;
    const current = s.value(x, S_I);
    s.addF(S_POS, -current);
    s.addF(S_NEG, current);
    s.addJ(S_POS, S_I, -1);
    s.addJ(S_NEG, S_I, 1);
    if (!this.enabled) {
      s.addF(S_I, current);
      s.addJ(S_I, S_I, 1);
    } else {
      const set = this.voltage * ctx.sourceScale;
      const vRef = Math.max(this.voltage, 1);
      const iRef = Math.max(this.currentLimit, 1e-3);
      const a = (set - (s.value(x, S_POS) - s.value(x, S_NEG))) / vRef;
      const b = (this.currentLimit - current) / iRef;
      const root = Math.sqrt(a * a + b * b + 1e-18);
      const da = 1 - a / root;
      const db = 1 - b / root;
      s.addF(S_I, a + b - root);
      s.addJ(S_I, S_POS, -da / vRef);
      s.addJ(S_I, S_NEG, da / vRef);
      s.addJ(S_I, S_I, -db / iRef);
    }
    s.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp.stampAcReal(ctx);
  }

  setComponentState(state: ParameterMap): boolean {
    if (this.stateReader === null) return false;
    const next = this.stateReader(state);
    const changed = next.voltage !== this.voltage || next.currentLimit !== this.currentLimit || next.enabled !== this.enabled;
    this.voltage = next.voltage;
    this.currentLimit = next.currentLimit;
    this.enabled = next.enabled;
    this.validate();
    return changed;
  }

  setSourceValue(value: number): void {
    this.voltage = value;
  }

  sourceValueAt(): number {
    return this.enabled ? this.voltage : 0;
  }

  /** Çalışma kipi: sabit gerilim, sabit akım veya kapalı. */
  mode(x: Float64Array): 'CV' | 'CC' | 'OFF' {
    if (!this.enabled) return 'OFF';
    const voltage = (x[this.stamp.index[S_POS] as number] as number) - (x[this.stamp.index[S_NEG] as number] as number);
    const current = x[this.branchIndex] as number;
    const a = (this.voltage - voltage) / Math.max(this.voltage, 1);
    const b = (this.currentLimit - current) / Math.max(this.currentLimit, 1e-3);
    return b < a ? 'CC' : 'CV';
  }

  probe(x: Float64Array): ElementProbe {
    const current = x[this.branchIndex] as number;
    const voltage = (x[this.stamp.index[S_POS] as number] as number) - (x[this.stamp.index[S_NEG] as number] as number);
    return {
      currents: [-current, current],
      power: -voltage * current,
      quantities: { outputVoltage: voltage, outputCurrent: current, constantCurrent: this.mode(x) === 'CC' ? 1 : 0 },
    };
  }
}

/* ------------------------------------------------------------------ */
/* Ray sınırlı sensör çıkışı                                             */
/* ------------------------------------------------------------------ */

const Q_OUT = 0;
const Q_VCC = 1;
const Q_GND = 2;

/**
 * Besleme raylarıyla sınırlı gerilim çıkışı (analog sensör tümdevreleri):
 *   V_hedef = min(max(hedef, 0), max(V_s − boşluk, 0)),   I = (V_hedef + V_gnd − V_çıkış)/R_çıkış
 * Çıkış akımı besleme bacağından geçer. `target` devre çözümünden bağımsızdır
 * (çevresel girişten hesaplanır) ve etkileşimli olarak güncellenebilir.
 *
 * `polarity: -1` aynı elemanın aynasıdır (negatif düzenleyiciler, 79xx / LM337): bütün düğüm
 * gerilimleri ve akımları ters işaretle değerlendirilir. Referansın ALTINDA düzenler:
 *   V_çıkış = V_gnd − min(hedef, max(V_gnd − V_s − boşluk, 0)),
 * çıkış akımı negatif besleme bacağına akar. Doğrusal bir devrenin bütün gerilim ve akımlarının
 * işareti değiştirildiğinde Kirchhoff ve eleman denklemleri korunur; elemanın artığı (uç akımları)
 * işaret değiştirir, Jacobian'ı (∂f/∂v) değişmez.
 */
export class RailLimitedSource implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'sensor-output';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = true;
  readonly dcPairs: readonly (readonly [number, number])[] = [
    [Q_OUT, Q_VCC],
    [Q_OUT, Q_GND],
  ];
  target: number;

  private readonly stamp = new TerminalStamp(3);
  private readonly conductance: number;
  private readonly headroom: number;
  private readonly quiescent: number;
  private readonly minSupply: number;
  private readonly sign: number;
  private readonly targetOf: ((state: ParameterMap) => number) | null;

  constructor(
    id: string,
    componentId: string,
    nodes: readonly [number, number, number],
    pins: readonly (string | null)[],
    options: { target: number; outputResistance: number; headroom: number; quiescentCurrent: number; minSupply: number; polarity?: 1 | -1 },
    targetOf: ((state: ParameterMap) => number) | null = null,
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [...nodes];
    this.pins = pins.slice();
    if (!(options.outputResistance > 0)) throw new RangeError(`'${id}': çıkış direnci pozitif olmalı.`);
    if (!Number.isFinite(options.target)) throw new RangeError(`'${id}': hedef gerilim sonlu olmalı.`);
    this.target = options.target;
    this.conductance = 1 / options.outputResistance;
    this.headroom = options.headroom;
    this.quiescent = options.quiescentCurrent;
    this.minSupply = options.minSupply;
    this.sign = options.polarity ?? 1;
    this.targetOf = targetOf;
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupNodes(ctx, this.nodes);
  }

  private fill(x: Float64Array): { supply: number; limited: boolean } {
    const s = this.stamp;
    const sign = this.sign;
    s.clear();
    // Ayna (polarity −1): gerilimler ters işaretle okunur, akımlar ters işaretle yazılır.
    const out = sign * s.value(x, Q_OUT);
    const supply = sign * s.value(x, Q_VCC);
    const ground = sign * s.value(x, Q_GND);
    const span = supply - ground;
    const powered = span >= this.minSupply;
    const ceiling = Math.max(span - this.headroom, 0);
    const wanted = powered ? Math.max(this.target, 0) : 0;
    const limited = wanted > ceiling;
    const level = limited ? ceiling : wanted;
    const clipping = limited && span > this.headroom ? 1 : 0;
    const g = this.conductance;
    const sourced = g * (level + ground - out);
    for (const [row, weight] of [
      [Q_OUT, -1],
      [Q_VCC, 1],
    ] as [number, number][]) {
      s.addF(row, sign * weight * sourced);
      s.addJ(row, Q_OUT, -weight * g);
      s.addJ(row, Q_VCC, weight * g * clipping);
      s.addJ(row, Q_GND, weight * g * (1 - clipping));
    }
    if (this.quiescent > 0) {
      const t = Math.tanh(span);
      const gq = this.quiescent * (1 - t * t);
      s.addF(Q_VCC, sign * this.quiescent * t);
      s.addF(Q_GND, -sign * this.quiescent * t);
      s.addJ(Q_VCC, Q_VCC, gq);
      s.addJ(Q_VCC, Q_GND, -gq);
      s.addJ(Q_GND, Q_VCC, -gq);
      s.addJ(Q_GND, Q_GND, gq);
    }
    return { supply: span, limited };
  }

  load(ctx: LoadContext): void {
    this.fill(ctx.x);
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp.stampAcReal(ctx);
  }

  setComponentState(state: ParameterMap): boolean {
    if (this.targetOf === null) return false;
    const next = this.targetOf(state);
    if (!Number.isFinite(next) || next === this.target) return false;
    this.target = next;
    return true;
  }

  probe(x: Float64Array): ElementProbe {
    const { supply, limited } = this.fill(x);
    const s = this.stamp;
    const currents = [s.f[Q_OUT] as number, s.f[Q_VCC] as number, s.f[Q_GND] as number];
    const power = currents.reduce((sum, current, k) => sum + current * s.value(x, k), 0);
    return { currents, power, quantities: { supplyVoltage: supply, limited: limited ? 1 : 0, powered: supply >= this.minSupply ? 1 : 0 } };
  }
}
