/**
 * İşlemsel yükselteç / karşılaştırıcı davranışsal makro modeli.
 *
 * Yapı (tek iç düğüm `int`, orta besleme V_orta = (V+ + V−)/2 referanslı):
 *   1. Giriş katı: I₁ = I_maks·tanh(g_m·v_d / I_maks), v_d = V(in+) − V(in−) + V_os.
 *      I_maks = SR·C₁ dönüş hızını sınırlar; SR sonsuzsa I₁ = g_m·v_d.
 *   2. Kazanç katı: `int` düğümünde R₁ ∥ C₁ (orta beslemeye). DC kazanç A₀ = g_m·R₁,
 *      baskın kutup f_p = 1/(2π·R₁·C₁), kazanç–bant genişliği GBW = g_m/(2π·C₁).
 *   3. Kıskaç: `int` gerilimi [V− + düşüm_alt, V+ − düşüm_üst] aralığına yumuşak
 *      (softplus) kıskaçlarla sınırlanır; bütünleyici sarması (wind-up) olmaz.
 *   4. Çıkış katı:
 *      - itme-çekme: I_ç = sınır·tanh(g_ç·(V_int − V_çıkış)/sınır); kaynak akımı V+,
 *        yutak akımı V− bacağından geçer (yumuşak ayrım).
 *      - açık toplayıcı (karşılaştırıcı): `int` alçakken çıkış V−'ye doyma direnciyle bağlanır.
 *
 * Newton sınırlaması: giriş katının ve çıkış katının tanh bağımsız değişkenleri yinelemeler
 * arasında `limitSaturation` ile sınırlanır. Sınırlama olmadan doymuş bir kat sabit akım kaynağı
 * olarak doğrusallaşır, çözüm karşı doymaya fırlar ve yineleme iki ray arasında gidip gelir
 * (geri beslemeli en sade yükselteç bile yalnızca gmin / kaynak adımlamasıyla çözülebiliyordu).
 *
 * Modellenmeyenler: ortak mod giriş aralığı ve faz terslenmesi, giriş kapasitesi,
 * ikinci kutup, PSRR/CMRR, gürültü, sıcaklık kayması, kısa devre koruma dinamiği.
 */

import type {
  AcLoadContext,
  AcceptContext,
  AnalogElement,
  ElementProbe,
  LoadContext,
  SetupContext,
  TransientInitContext,
} from '../../solver/circuit.ts';
import { limitSaturation, logistic, softplus, softplusDerivative } from '../../solver/limiting.ts';
import { TerminalStamp } from './stamping.ts';

export interface OpAmpParameters {
  /** DC açık çevrim kazancı (V/V). */
  gain: number;
  /** Kazanç–bant genişliği çarpımı (Hz). */
  gbw: number;
  /** Dönüş hızı (V/s); Infinity: sınırsız. */
  slewRate: number;
  /** Çıkış direnci (Ω) (itme-çekme). */
  outputResistance: number;
  /** Çıkışın üst / alt raya en fazla yaklaşabildiği fark (V). */
  dropHigh: number;
  dropLow: number;
  /** Kaynak / yutak akım sınırı (A); Infinity: sınırsız. */
  sourceLimit: number;
  sinkLimit: number;
  /** Giriş ofset gerilimi (V). */
  inputOffset: number;
  /** Diferansiyel giriş direnci (Ω); Infinity: ideal. */
  inputResistance: number;
  /** Giriş kutuplama akımı (A, bacağın içine doğru pozitif). */
  inputBias: number;
  /** Durgun besleme akımı (A). */
  quiescentCurrent: number;
  output: 'push-pull' | 'open-collector';
  /** Açık toplayıcı doyma direnci (Ω). */
  saturationResistance: number;
  /** İç kompanzasyon kapasitesi (F): yalnızca iç ölçekleme. */
  compensationCapacitance: number;
}

export const DEFAULT_OPAMP_PARAMETERS: Readonly<OpAmpParameters> = Object.freeze({
  gain: 1e5,
  gbw: 1e6,
  slewRate: Number.POSITIVE_INFINITY,
  outputResistance: 75,
  dropHigh: 0,
  dropLow: 0,
  sourceLimit: Number.POSITIVE_INFINITY,
  sinkLimit: Number.POSITIVE_INFINITY,
  inputOffset: 0,
  inputResistance: Number.POSITIVE_INFINITY,
  inputBias: 0,
  quiescentCurrent: 0,
  output: 'push-pull',
  saturationResistance: 50,
  compensationCapacitance: 30e-12,
});

const INP = 0;
const INN = 1;
const OUT = 2;
const VP = 3;
const VN = 4;
const INT = 5;

/** Kıskaç iletkenliği (S) ve yumuşaklık ölçeği (V). */
const CLAMP_CONDUCTANCE = 1e-2;
const CLAMP_SCALE = 1e-3;
/** Besleme akımı ayrımının yumuşaklık ölçeği (A). */
const SPLIT_EPSILON = 1e-6;
/** Açık toplayıcı anahtarlama ölçeği (V, iç düğüm gerilimine göre). */
const SWITCH_SCALE = 0.1;

export class OpAmp implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind: string;
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = true;
  readonly dcPairs: readonly (readonly [number, number])[];
  readonly parameters: OpAmpParameters;

  private readonly stamp = new TerminalStamp(6);
  private readonly gm: number;
  private readonly gR: number;
  private readonly iMax: number;
  private readonly gOut: number;
  private readonly gIn: number;
  private readonly c1: number;
  private chargePrevious = 0;
  private currentPrevious = 0;
  /**
   * Newton sınırlama belleği (son yineleme / son kabul edilen çözüm): giriş katının tanh bağımsız
   * değişkeni ve çıkış katının sürme büyüklüğü (itme-çekme: tanh bağımsız değişkeni; açık
   * toplayıcı: çıkış–V− gerilimi).
   */
  private inputLast = 0;
  private inputAccepted = 0;
  private driveLast = 0;
  private driveAccepted = 0;

  /** `nodes`: [in+, in−, çıkış, V+, V−, iç düğüm]; `pins`: ilk beş ucun bacak adları. */
  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: Partial<OpAmpParameters>) {
    if (nodes.length !== 6) throw new RangeError(`'${id}': işlemsel yükselteç altı düğüm gerektirir.`);
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes.slice();
    this.pins = [...pins.slice(0, 5), null];
    this.parameters = { ...DEFAULT_OPAMP_PARAMETERS, ...parameters };
    const p = this.parameters;
    this.kind = p.output === 'open-collector' ? 'comparator' : 'opamp';
    if (!(p.gain > 0) || !Number.isFinite(p.gain)) throw new RangeError(`'${id}': kazanç pozitif ve sonlu olmalı.`);
    if (!(p.gbw > 0) || !Number.isFinite(p.gbw)) throw new RangeError(`'${id}': GBW pozitif ve sonlu olmalı.`);
    if (!(p.slewRate > 0)) throw new RangeError(`'${id}': dönüş hızı pozitif olmalı.`);
    if (!(p.outputResistance > 0)) throw new RangeError(`'${id}': çıkış direnci pozitif olmalı.`);
    if (!(p.saturationResistance > 0)) throw new RangeError(`'${id}': doyma direnci pozitif olmalı.`);
    if (p.dropHigh < 0 || p.dropLow < 0) throw new RangeError(`'${id}': çıkış düşümleri negatif olamaz.`);
    if (!(p.sourceLimit > 0) || !(p.sinkLimit > 0)) throw new RangeError(`'${id}': akım sınırları pozitif olmalı.`);
    if (!(p.inputResistance > 0)) throw new RangeError(`'${id}': giriş direnci pozitif olmalı.`);
    if (!(p.compensationCapacitance > 0)) throw new RangeError(`'${id}': kompanzasyon kapasitesi pozitif olmalı.`);
    this.c1 = p.compensationCapacitance;
    this.gm = 2 * Math.PI * p.gbw * this.c1;
    this.gR = this.gm / p.gain;
    this.iMax = Number.isFinite(p.slewRate) ? p.slewRate * this.c1 : Number.POSITIVE_INFINITY;
    this.gOut = p.output === 'open-collector' ? 1 / p.saturationResistance : 1 / p.outputResistance;
    this.gIn = Number.isFinite(p.inputResistance) ? 1 / p.inputResistance : 0;
    const pairs: [number, number][] = [
      [INT, VP],
      [INT, VN],
      [OUT, VN],
    ];
    if (p.output === 'push-pull') pairs.push([OUT, VP]);
    if (this.gIn > 0) pairs.push([INP, INN]);
    this.dcPairs = pairs;
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupNodes(ctx, this.nodes);
  }

  /** Raylara göre kıskaç yarı açıklıkları ve türev katsayıları. */
  private limits(span: number): { hH: number; hL: number; aH: number; aL: number } {
    const p = this.parameters;
    const high = span / 2 - p.dropHigh;
    const low = span / 2 - p.dropLow;
    return { hH: high > 0 ? high : 0, hL: low > 0 ? low : 0, aH: high > 0 ? 0.5 : 0, aL: low > 0 ? 0.5 : 0 };
  }

  /**
   * Çıkış katı. `drive`: itme-çekmede w = V_int − V_çıkış, açık toplayıcıda v = V_çıkış − V−.
   * `gW` akımın `drive`'a, `gE` iç düğüm gerilimine (orta beslemeye göre) türevidir.
   */
  private outputStage(e: number, drive: number): { current: number; gW: number; gE: number } {
    const p = this.parameters;
    if (p.output === 'push-pull') {
      // current: sürücüden çıkış düğümüne akan akım
      const limit = drive >= 0 ? p.sourceLimit : p.sinkLimit;
      if (Number.isFinite(limit)) {
        const t = Math.tanh((this.gOut * drive) / limit);
        return { current: limit * t, gW: this.gOut * (1 - t * t), gE: 0 };
      }
      return { current: this.gOut * drive, gW: this.gOut, gE: 0 };
    }
    // Açık toplayıcı: current = çıkış düğümünden V−'ye yutulan akım
    const rho = logistic(-e / SWITCH_SCALE);
    const slope = (-rho * (1 - rho)) / SWITCH_SCALE;
    const raw = this.gOut * rho * drive;
    if (Number.isFinite(p.sinkLimit)) {
      const t = Math.tanh(raw / p.sinkLimit);
      const scale = 1 - t * t;
      return { current: p.sinkLimit * t, gW: scale * this.gOut * rho, gE: scale * this.gOut * drive * slope };
    }
    return { current: raw, gW: this.gOut * rho, gE: this.gOut * drive * slope };
  }

  /**
   * Çıkış katının bu yinelemede değerlendirileceği sürme büyüklüğü (Newton sınırlaması).
   * Sınırlama uygulandıysa `ctx.limited` işaretlenir; çağıran, akımı gerçek noktaya doğrusal taşır.
   */
  private limitDrive(ctx: LoadContext, e: number, drive: number): number {
    const p = this.parameters;
    if (p.output === 'push-pull') {
      // u = g_ç·w / sınır (yöne göre); sınırsız yönde kat doğrusaldır (u = 0).
      const argument = (w: number): number => {
        const limit = w >= 0 ? p.sourceLimit : p.sinkLimit;
        return Number.isFinite(limit) ? (this.gOut * w) / limit : 0;
      };
      if (!Number.isFinite(p.sourceLimit) && !Number.isFinite(p.sinkLimit)) return drive;
      const limit = limitSaturation(argument(drive), this.driveLast);
      this.driveLast = limit.value;
      if (!limit.limited) return drive;
      ctx.limited = true;
      return (limit.value * (limit.value >= 0 ? p.sourceLimit : p.sinkLimit)) / this.gOut;
    }
    if (!Number.isFinite(p.sinkLimit)) return drive;
    // Açık toplayıcı: u = g_ç·ρ(e)·v / sınır. Anahtarın kapanması (ρ → 0) sınırlama gerektirmez;
    // yalnızca çıkış gerilimindeki adım, o anki ρ ile ölçeklenerek sınırlanır.
    const scale = (this.gOut * logistic(-e / SWITCH_SCALE)) / p.sinkLimit;
    const limit = limitSaturation(scale * drive, scale * this.driveLast);
    if (!limit.limited) {
      this.driveLast = drive;
      return drive;
    }
    ctx.limited = true;
    this.driveLast = limit.value / scale;
    return this.driveLast;
  }

  load(ctx: LoadContext): void {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const x = ctx.x;
    const vInp = s.value(x, INP);
    const vInn = s.value(x, INN);
    const vOut = s.value(x, OUT);
    const vPositive = s.value(x, VP);
    const vNegative = s.value(x, VN);
    const vInt = s.value(x, INT);
    const span = vPositive - vNegative;
    const e = vInt - 0.5 * (vPositive + vNegative);
    const { hH, hL, aH, aL } = this.limits(span);

    // 1) Giriş katı
    const vd = vInp - vInn + p.inputOffset;
    let i1: number;
    let g1: number;
    if (Number.isFinite(this.iMax)) {
      const scale = this.gm / this.iMax;
      const limit = limitSaturation(scale * vd, this.inputLast);
      const argument = limit.value;
      this.inputLast = argument;
      const t = Math.tanh(argument);
      i1 = this.iMax * t;
      g1 = this.gm * (1 - t * t);
      if (limit.limited) {
        // Doğrusallaştırma sınırlanmış noktadadır; artık gerçek yineleme noktasına doğrusal taşınır.
        ctx.limited = true;
        i1 += g1 * (vd - argument / scale);
      }
    } else {
      i1 = this.gm * vd;
      g1 = this.gm;
    }

    // 2) R₁ ∥ C₁ ve 3) kıskaçlar: `int` düğümünden orta beslemeye akan toplam akım
    let ge = this.gR;
    let iMid = -i1 + this.gR * e;
    if (ctx.mode === 'tran') {
      const geq = ctx.ag * this.c1;
      iMid += geq * e - ctx.ag * this.chargePrevious - ctx.theta * this.currentPrevious;
      ge += geq;
    }
    const sH = softplusDerivative(e - hH, CLAMP_SCALE);
    const sL = softplusDerivative(-e - hL, CLAMP_SCALE);
    iMid += CLAMP_CONDUCTANCE * (softplus(e - hH, CLAMP_SCALE) - softplus(-e - hL, CLAMP_SCALE));
    ge += CLAMP_CONDUCTANCE * (sH + sL);
    const cross = CLAMP_CONDUCTANCE * (sL * aL - sH * aH);
    const dPositive = -0.5 * ge + cross;
    const dNegative = -0.5 * ge - cross;
    const weights: [number, number][] = [
      [INT, 1],
      [VP, -0.5],
      [VN, -0.5],
    ];
    for (const [row, weight] of weights) {
      s.addF(row, weight * iMid);
      s.addJ(row, INP, -weight * g1);
      s.addJ(row, INN, weight * g1);
      s.addJ(row, INT, weight * ge);
      s.addJ(row, VP, weight * dPositive);
      s.addJ(row, VN, weight * dNegative);
    }

    // 4) Çıkış katı (sınırlanmış sürme noktasında değerlendirilir, gerçek noktaya doğrusal taşınır)
    const drive = p.output === 'push-pull' ? vInt - vOut : vOut - vNegative;
    const driveAt = this.limitDrive(ctx, e, drive);
    const stage = this.outputStage(e, driveAt);
    if (driveAt !== drive) stage.current += stage.gW * (drive - driveAt);
    if (p.output === 'push-pull') {
      const io = stage.current;
      const root = Math.sqrt(io * io + SPLIT_EPSILON * SPLIT_EPSILON);
      const fromPositive = 0.5 * (io + root);
      const kappa = 0.5 * (1 + io / root);
      s.addF(OUT, -io);
      s.addJ(OUT, INT, -stage.gW);
      s.addJ(OUT, OUT, stage.gW);
      s.addF(VP, fromPositive);
      s.addJ(VP, INT, kappa * stage.gW);
      s.addJ(VP, OUT, -kappa * stage.gW);
      s.addF(VN, io - fromPositive);
      s.addJ(VN, INT, (1 - kappa) * stage.gW);
      s.addJ(VN, OUT, -(1 - kappa) * stage.gW);
    } else {
      const sink = stage.current;
      const leak = ctx.gmin > 0 ? ctx.gmin : 1e-12;
      s.addF(OUT, sink);
      s.addF(VN, -sink);
      for (const [row, weight] of [
        [OUT, 1],
        [VN, -1],
      ] as [number, number][]) {
        s.addJ(row, OUT, weight * stage.gW);
        s.addJ(row, VN, weight * (-stage.gW - 0.5 * stage.gE));
        s.addJ(row, VP, weight * -0.5 * stage.gE);
        s.addJ(row, INT, weight * stage.gE);
      }
      s.addConductance(OUT, VN, leak, vOut, vNegative);
    }

    // Giriş direnci, kutuplama akımı, durgun akım
    if (this.gIn > 0) s.addConductance(INP, INN, this.gIn, vInp, vInn);
    if (p.inputBias !== 0) {
      const bias = p.inputBias * ctx.sourceScale;
      s.addF(INP, bias);
      s.addF(INN, bias);
      s.addF(VN, -2 * bias);
    }
    if (p.quiescentCurrent > 0) {
      const t = Math.tanh(span);
      const iq = p.quiescentCurrent * t;
      const gq = p.quiescentCurrent * (1 - t * t);
      s.addF(VP, iq);
      s.addF(VN, -iq);
      s.addJ(VP, VP, gq);
      s.addJ(VP, VN, -gq);
      s.addJ(VN, VP, -gq);
      s.addJ(VN, VN, gq);
    }
    s.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    // Son DC yüklemesindeki Jacobian + C₁ (int ↔ orta besleme) süseptansı.
    const s = this.stamp;
    s.stampAcReal(ctx);
    const b = ctx.omega * this.c1;
    const weights: [number, number][] = [
      [INT, 1],
      [VP, -0.5],
      [VN, -0.5],
    ];
    for (const [row, rowWeight] of weights) {
      for (const [column, columnWeight] of weights) s.addAcImag(ctx, row, column, b * rowWeight * columnWeight);
    }
  }

  private internal(x: Float64Array): number {
    const s = this.stamp;
    return s.value(x, INT) - 0.5 * (s.value(x, VP) + s.value(x, VN));
  }

  /** Kabul edilen çözümü Newton sınırlama belleğine işler. */
  private remember(x: Float64Array): void {
    const p = this.parameters;
    const s = this.stamp;
    const vd = s.value(x, INP) - s.value(x, INN) + p.inputOffset;
    this.inputAccepted = Number.isFinite(this.iMax) ? (this.gm * vd) / this.iMax : 0;
    if (p.output === 'push-pull') {
      const w = s.value(x, INT) - s.value(x, OUT);
      const limit = w >= 0 ? p.sourceLimit : p.sinkLimit;
      this.driveAccepted = Number.isFinite(limit) ? (this.gOut * w) / limit : 0;
    } else {
      this.driveAccepted = s.value(x, OUT) - s.value(x, VN);
    }
    this.inputLast = this.inputAccepted;
    this.driveLast = this.driveAccepted;
  }

  initTransient(ctx: TransientInitContext): void {
    this.chargePrevious = ctx.useInitialConditions ? 0 : this.c1 * this.internal(ctx.x);
    this.currentPrevious = 0;
    this.remember(ctx.x);
  }

  reject(): void {
    this.inputLast = this.inputAccepted;
    this.driveLast = this.driveAccepted;
  }

  accept(ctx: AcceptContext): void {
    this.remember(ctx.x);
    if (ctx.mode !== 'tran') return;
    const charge = this.c1 * this.internal(ctx.x);
    const current = ctx.ag * (charge - this.chargePrevious) - ctx.theta * this.currentPrevious;
    this.chargePrevious = charge;
    this.currentPrevious = current;
  }

  probe(x: Float64Array): ElementProbe {
    const p = this.parameters;
    const s = this.stamp;
    const vInp = s.value(x, INP);
    const vInn = s.value(x, INN);
    const vOut = s.value(x, OUT);
    const vPositive = s.value(x, VP);
    const vNegative = s.value(x, VN);
    const vInt = s.value(x, INT);
    const span = vPositive - vNegative;
    const e = vInt - 0.5 * (vPositive + vNegative);
    const { hH, hL } = this.limits(span);
    const stage = this.outputStage(e, p.output === 'push-pull' ? vInt - vOut : vOut - vNegative);
    const input = this.gIn * (vInp - vInn);
    const iq = p.quiescentCurrent > 0 ? p.quiescentCurrent * Math.tanh(span) : 0;
    let iOut: number;
    let iPositive: number;
    let iNegative: number;
    if (p.output === 'push-pull') {
      const io = stage.current;
      const fromPositive = 0.5 * (io + Math.sqrt(io * io + SPLIT_EPSILON * SPLIT_EPSILON));
      iOut = -io;
      iPositive = fromPositive + iq;
      iNegative = io - fromPositive - iq - 2 * p.inputBias;
    } else {
      iOut = stage.current;
      iPositive = iq;
      iNegative = -stage.current - iq - 2 * p.inputBias;
    }
    const currents = [input + p.inputBias, -input + p.inputBias, iOut, iPositive, iNegative, 0];
    const power =
      vInp * (currents[0] as number) + vInn * (currents[1] as number) + vOut * iOut + vPositive * iPositive + vNegative * iNegative;
    const margin = 5 * CLAMP_SCALE;
    return {
      currents,
      power,
      quantities: {
        differentialInput: vInp - vInn,
        outputCurrent: -iOut,
        saturatedHigh: e >= hH - margin ? 1 : 0,
        saturatedLow: e <= -hL + margin ? 1 : 0,
      },
    };
  }
}
