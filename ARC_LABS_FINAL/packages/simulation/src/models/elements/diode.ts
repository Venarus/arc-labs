/**
 * PN eklem diyotu (Shockley denklemi + ters kırılma + eklem ve difüzyon yükü).
 *
 *   I(v) = Is·(exp(v/(N·Vt)) − 1) − Ibv·exp(−(v + BV)/(Nbv·Vt)) + gmin·v
 *   Q(v) = TT·Is·(exp(v/(N·Vt)) − 1) + Qj(v)
 *   Cj(v) = CJO·(1 − v/VJ)^(−M)            v < FC·VJ
 *         = CJO·(F3 + M·v/VJ)/F2            v >= FC·VJ   (doğrusal sürdürme)
 *
 * Seri direnç (RS) bu sınıfın dışında, model kurucusunda iç düğüm + dirençle eklenir.
 * Sıcaklık: Is(T) = Is·(T/Tnom)^(XTI/N)·exp((T/Tnom − 1)·EG/(N·Vt)).
 *
 * Model "fiziksel parametreli"dir; doğruluğu verilen parametrelerin doğruluğu
 * kadardır. Yüksek enjeksiyon, tünelleme ve yeniden birleşme akımları modellenmez.
 */

import { ZERO_CELSIUS_KELVIN } from '../../shared/constants.ts';
import type {
  AcLoadContext,
  AcceptContext,
  AnalogElement,
  ElementProbe,
  LoadContext,
  SetupContext,
  TransientInitContext,
} from '../../solver/circuit.ts';
import { junctionCriticalVoltage, pnjlim, safeExp, safeExpDerivative } from '../../solver/limiting.ts';

export interface DiodeParameters {
  /** Doyma akımı (A). */
  is: number;
  /** Emisyon (ideallik) katsayısı. */
  n: number;
  /** Sıfır kutuplama eklem kapasitesi (F). */
  cjo: number;
  /** Eklem potansiyeli (V). */
  vj: number;
  /** Derecelendirme katsayısı. */
  m: number;
  /** İleri kutuplama kapasite katsayısı. */
  fc: number;
  /** Geçiş süresi (s). */
  tt: number;
  /** Ters kırılma gerilimi (V, pozitif); kırılma yoksa Infinity. */
  bv: number;
  /** Kırılma gerilimindeki akım (A). */
  ibv: number;
  /** Kırılma emisyon katsayısı. */
  nbv: number;
  /** Bant aralığı enerjisi (eV). */
  eg: number;
  /** Doyma akımı sıcaklık üssü. */
  xti: number;
  /** Parametrelerin tanımlandığı sıcaklık (°C). */
  tnomC: number;
}

export const DEFAULT_DIODE_PARAMETERS: Readonly<DiodeParameters> = Object.freeze({
  is: 1e-14,
  n: 1,
  cjo: 0,
  vj: 1,
  m: 0.5,
  fc: 0.5,
  tt: 0,
  bv: Number.POSITIVE_INFINITY,
  ibv: 1e-3,
  nbv: 1,
  eg: 1.11,
  xti: 3,
  tnomC: 25,
});

/** Sıcaklığa göre ölçeklenmiş doyma akımı. */
export function saturationCurrentAt(
  is: number,
  n: number,
  eg: number,
  xti: number,
  temperatureC: number,
  tnomC: number,
  vt: number,
): number {
  if (temperatureC === tnomC) return is;
  const ratio = (temperatureC + ZERO_CELSIUS_KELVIN) / (tnomC + ZERO_CELSIUS_KELVIN);
  return is * Math.pow(ratio, xti / n) * Math.exp(((ratio - 1) * eg) / (n * vt));
}

export interface JunctionCharge {
  charge: number;
  capacitance: number;
}

const junctionChargeResult: JunctionCharge = { charge: 0, capacitance: 0 };

/** Tükenim bölgesi yükü ve kapasitesi (paylaşılan tampon nesne döner). */
export function depletionCharge(v: number, cjo: number, vj: number, m: number, fc: number): JunctionCharge {
  if (cjo <= 0) {
    junctionChargeResult.charge = 0;
    junctionChargeResult.capacitance = 0;
    return junctionChargeResult;
  }
  const threshold = fc * vj;
  if (v < threshold) {
    const arg = 1 - v / vj;
    const sarg = Math.pow(arg, -m);
    junctionChargeResult.charge = (cjo * vj * (1 - arg * sarg)) / (1 - m);
    junctionChargeResult.capacitance = cjo * sarg;
  } else {
    const f1 = (vj * (1 - Math.pow(1 - fc, 1 - m))) / (1 - m);
    const f2 = Math.pow(1 - fc, 1 + m);
    const f3 = 1 - fc * (1 + m);
    junctionChargeResult.charge =
      cjo * (f1 + (f3 * (v - threshold) + (m / (2 * vj)) * (v * v - threshold * threshold)) / f2);
    junctionChargeResult.capacitance = (cjo * (f3 + (m * v) / vj)) / f2;
  }
  return junctionChargeResult;
}

export class Diode implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'diode';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = true;
  readonly parameters: DiodeParameters;

  private ia = 0;
  private ik = 0;
  private haa = 0;
  private hak = 0;
  private hka = 0;
  private hkk = 0;

  private configuredTemperature = Number.NaN;
  private isEffective = 0;
  private nVt = 0;
  private nbvVt = 0;
  private vCritical = 0;
  private vCriticalBreakdown = 0;
  private readonly hasBreakdown: boolean;
  private readonly hasCharge: boolean;

  /** Yineleme belleği ve son kabul edilen eklem gerilimi. */
  private vLast = 0;
  private vAccepted = 0;
  /** Son yüklemedeki doğrusallaştırma noktası ve değerleri. */
  private vNow = 0;
  private iNow = 0;
  private gNow = 0;
  private idNow = 0;
  private gdNow = 0;
  private chargePrevious = 0;
  private chargeCurrentPrevious = 0;

  constructor(
    id: string,
    componentId: string,
    nodeAnode: number,
    nodeCathode: number,
    parameters: Partial<DiodeParameters>,
    pins: (string | null)[] = [null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodeAnode, nodeCathode];
    this.pins = pins;
    this.parameters = { ...DEFAULT_DIODE_PARAMETERS, ...parameters };
    const p = this.parameters;
    if (!(p.is > 0)) throw new RangeError(`'${id}': IS pozitif olmalı.`);
    if (!(p.n > 0)) throw new RangeError(`'${id}': N pozitif olmalı.`);
    if (!(p.m >= 0 && p.m < 1)) throw new RangeError(`'${id}': M, [0, 1) aralığında olmalı.`);
    if (!(p.fc >= 0 && p.fc < 1)) throw new RangeError(`'${id}': FC, [0, 1) aralığında olmalı.`);
    if (!(p.vj > 0)) throw new RangeError(`'${id}': VJ pozitif olmalı.`);
    if (!(p.bv > 0)) throw new RangeError(`'${id}': BV pozitif olmalı.`);
    this.hasBreakdown = Number.isFinite(p.bv);
    this.hasCharge = p.cjo > 0 || p.tt > 0;
  }

  setup(ctx: SetupContext): void {
    this.ia = ctx.eq(this.nodes[0] as number);
    this.ik = ctx.eq(this.nodes[1] as number);
    this.haa = ctx.entry(this.ia, this.ia);
    this.hak = ctx.entry(this.ia, this.ik);
    this.hka = ctx.entry(this.ik, this.ia);
    this.hkk = ctx.entry(this.ik, this.ik);
  }

  private configure(temperatureC: number, vt: number): void {
    if (temperatureC === this.configuredTemperature) return;
    const p = this.parameters;
    this.configuredTemperature = temperatureC;
    this.nVt = p.n * vt;
    this.nbvVt = p.nbv * vt;
    this.isEffective = saturationCurrentAt(p.is, p.n, p.eg, p.xti, temperatureC, p.tnomC, vt);
    this.vCritical = junctionCriticalVoltage(this.nVt, this.isEffective);
    this.vCriticalBreakdown = this.hasBreakdown ? junctionCriticalVoltage(this.nbvVt, p.ibv) : 0;
  }

  /** Eklem akımı ve iletkenliği (gmin dahil). Sonuç `idNow`, `gdNow` alanlarına yazılır. */
  private evaluateCurrent(v: number, gmin: number): void {
    const p = this.parameters;
    const arg = v / this.nVt;
    let current = this.isEffective * (safeExp(arg) - 1);
    let conductance = (this.isEffective * safeExpDerivative(arg)) / this.nVt;
    if (this.hasBreakdown) {
      const reverseArg = -(v + p.bv) / this.nbvVt;
      current -= p.ibv * safeExp(reverseArg);
      conductance += (p.ibv * safeExpDerivative(reverseArg)) / this.nbvVt;
    }
    this.idNow = current + gmin * v;
    this.gdNow = conductance + gmin;
  }

  /** Toplam eklem yükü ve kapasitesi (paylaşılan tampon nesne döner). */
  private evaluateCharge(v: number): JunctionCharge {
    const p = this.parameters;
    const result = depletionCharge(v, p.cjo, p.vj, p.m, p.fc);
    if (p.tt > 0) {
      const arg = v / this.nVt;
      result.charge += p.tt * this.isEffective * (safeExp(arg) - 1);
      result.capacitance += (p.tt * this.isEffective * safeExpDerivative(arg)) / this.nVt;
    }
    return result;
  }

  load(ctx: LoadContext): void {
    this.configure(ctx.temperatureC, ctx.vt);
    const p = this.parameters;
    const x = ctx.x;
    const vRaw = (x[this.ia] as number) - (x[this.ik] as number);
    let v = vRaw;

    if (this.hasBreakdown && vRaw < Math.min(0, -p.bv + 10 * this.nbvVt)) {
      const limit = pnjlim(-(vRaw + p.bv), -(this.vLast + p.bv), this.nbvVt, this.vCriticalBreakdown);
      v = -(limit.value + p.bv);
      if (limit.limited) ctx.limited = true;
    } else {
      const limit = pnjlim(vRaw, this.vLast, this.nVt, this.vCritical);
      v = limit.value;
      if (limit.limited) ctx.limited = true;
    }
    this.vLast = v;

    this.evaluateCurrent(v, ctx.gmin);
    let current = this.idNow;
    let conductance = this.gdNow;

    if (ctx.mode === 'tran' && this.hasCharge) {
      const q = this.evaluateCharge(v);
      const geq = ctx.ag * q.capacitance;
      const chargeCurrent = ctx.ag * (q.charge - this.chargePrevious) - ctx.theta * this.chargeCurrentPrevious;
      current += chargeCurrent;
      conductance += geq;
    }

    this.vNow = v;
    this.iNow = current;
    this.gNow = conductance;

    const equivalent = current - conductance * v;
    const A = ctx.A;
    const b = ctx.b;
    A[this.haa] = (A[this.haa] as number) + conductance;
    A[this.hkk] = (A[this.hkk] as number) + conductance;
    A[this.hak] = (A[this.hak] as number) - conductance;
    A[this.hka] = (A[this.hka] as number) - conductance;
    b[this.ia] = (b[this.ia] as number) - equivalent;
    b[this.ik] = (b[this.ik] as number) + equivalent;
  }

  loadAc(ctx: AcLoadContext): void {
    // Çalışma noktası: son DC yüklemesindeki eklem gerilimi.
    const v = this.vNow;
    this.evaluateCurrent(v, ctx.gmin);
    const g = this.gdNow;
    const capacitance = this.hasCharge ? this.evaluateCharge(v).capacitance : 0;
    const susceptance = ctx.omega * capacitance;
    ctx.Are[this.haa] = (ctx.Are[this.haa] as number) + g;
    ctx.Are[this.hkk] = (ctx.Are[this.hkk] as number) + g;
    ctx.Are[this.hak] = (ctx.Are[this.hak] as number) - g;
    ctx.Are[this.hka] = (ctx.Are[this.hka] as number) - g;
    ctx.Aim[this.haa] = (ctx.Aim[this.haa] as number) + susceptance;
    ctx.Aim[this.hkk] = (ctx.Aim[this.hkk] as number) + susceptance;
    ctx.Aim[this.hak] = (ctx.Aim[this.hak] as number) - susceptance;
    ctx.Aim[this.hka] = (ctx.Aim[this.hka] as number) - susceptance;
  }

  initTransient(ctx: TransientInitContext): void {
    const v = ctx.useInitialConditions ? 0 : (ctx.x[this.ia] as number) - (ctx.x[this.ik] as number);
    this.configure(ctx.temperatureC, ctx.vt);
    this.chargePrevious = this.hasCharge ? this.evaluateCharge(v).charge : 0;
    this.chargeCurrentPrevious = 0;
    this.vLast = v;
    this.vAccepted = v;
  }

  accept(ctx: AcceptContext): void {
    const v = (ctx.x[this.ia] as number) - (ctx.x[this.ik] as number);
    if (ctx.mode === 'tran' && this.hasCharge) {
      const charge = this.evaluateCharge(v).charge;
      const current = ctx.ag * (charge - this.chargePrevious) - ctx.theta * this.chargeCurrentPrevious;
      this.chargePrevious = charge;
      this.chargeCurrentPrevious = current;
    }
    this.vAccepted = v;
    this.vLast = v;
  }

  reject(): void {
    this.vLast = this.vAccepted;
  }

  probe(x: Float64Array): ElementProbe {
    const voltage = (x[this.ia] as number) - (x[this.ik] as number);
    const current = this.iNow + this.gNow * (voltage - this.vNow);
    return { currents: [current, -current], power: voltage * current, quantities: { voltage, current } };
  }
}
