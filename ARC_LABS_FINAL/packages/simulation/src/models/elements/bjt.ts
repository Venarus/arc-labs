/**
 * Çift kutuplu eklem transistörü (BJT) — Gummel–Poon taşıma modeli alt kümesi.
 *
 *   If = Is·(exp(Vbe/(NF·Vt)) − 1)       Ir = Is·(exp(Vbc/(NR·Vt)) − 1)
 *   q1 = 1/(1 − Vbc/VAF − Vbe/VAR)       q2 = If/IKF + Ir/IKR
 *   qb = q1·(1 + √(1 + 4·q2))/2
 *   Ic = (If − Ir)/qb − Ir/BR − Isc·(exp(Vbc/(NC·Vt)) − 1)
 *   Ib = If/BF + Ise·(exp(Vbe/(NE·Vt)) − 1) + Ir/BR + Isc·(exp(Vbc/(NC·Vt)) − 1)
 *   Qbe = TF·If + Qje(Vbe)               Qbc = TR·Ir + Qjc(Vbc)
 *
 * Modellenmeyenler: taban genişliği modülasyonunun TF üzerindeki etkisi, fazlalık
 * faz, altlık eklemi, yarı-doyma, kendi kendine ısınma. RB/RC/RE parazit dirençleri
 * model kurucusunda iç düğümlerle eklenir.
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
import { junctionCriticalVoltage, pnjlim, safeExp, safeExpDerivative } from '../../solver/limiting.ts';
import { depletionCharge, saturationCurrentAt } from './diode.ts';

export interface BjtParameters {
  is: number;
  bf: number;
  br: number;
  nf: number;
  nr: number;
  /** İleri Early gerilimi (V); Infinity = etkisiz. */
  vaf: number;
  var: number;
  /** İleri yüksek enjeksiyon diz akımı (A); Infinity = etkisiz. */
  ikf: number;
  ikr: number;
  ise: number;
  ne: number;
  isc: number;
  nc: number;
  cje: number;
  vje: number;
  mje: number;
  cjc: number;
  vjc: number;
  mjc: number;
  fc: number;
  tf: number;
  tr: number;
  eg: number;
  xti: number;
  tnomC: number;
}

export const DEFAULT_BJT_PARAMETERS: Readonly<BjtParameters> = Object.freeze({
  is: 1e-16,
  bf: 100,
  br: 1,
  nf: 1,
  nr: 1,
  vaf: Number.POSITIVE_INFINITY,
  var: Number.POSITIVE_INFINITY,
  ikf: Number.POSITIVE_INFINITY,
  ikr: Number.POSITIVE_INFINITY,
  ise: 0,
  ne: 1.5,
  isc: 0,
  nc: 2,
  cje: 0,
  vje: 0.75,
  mje: 0.33,
  cjc: 0,
  vjc: 0.75,
  mjc: 0.33,
  fc: 0.5,
  tf: 0,
  tr: 0,
  eg: 1.11,
  xti: 3,
  tnomC: 25,
});

export class Bjt implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind: string;
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = true;
  readonly parameters: BjtParameters;
  /** +1 NPN, −1 PNP. */
  readonly polarity: 1 | -1;

  private ic = 0;
  private ib = 0;
  private ie = 0;
  private hcc = 0;
  private hcb = 0;
  private hce = 0;
  private hbc = 0;
  private hbb = 0;
  private hbe = 0;
  private hec = 0;
  private heb = 0;
  private hee = 0;

  private configuredTemperature = Number.NaN;
  private isEffective = 0;
  private nfVt = 0;
  private nrVt = 0;
  private neVt = 0;
  private ncVt = 0;
  private vCriticalBe = 0;
  private vCriticalBc = 0;
  private readonly hasCharge: boolean;

  private vbeLast = 0;
  private vbcLast = 0;
  private vbeAccepted = 0;
  private vbcAccepted = 0;

  // Son yüklemedeki doğrusallaştırma (transistör işaret uzayında).
  private vbeNow = 0;
  private vbcNow = 0;
  private icNow = 0;
  private ibNow = 0;
  private gcBe = 0; // ∂Ic/∂Vbe
  private gcBc = 0; // ∂Ic/∂Vbc
  private gbBe = 0; // ∂Ib/∂Vbe
  private gbBc = 0; // ∂Ib/∂Vbc
  // Yük akımları ve eşdeğer iletkenlikleri (geçici durum)
  private iqBeNow = 0;
  private iqBcNow = 0;
  private gqBe = 0;
  private gqBc = 0;
  private qbePrevious = 0;
  private qbcPrevious = 0;
  private iqBePrevious = 0;
  private iqBcPrevious = 0;

  constructor(
    id: string,
    componentId: string,
    nodeCollector: number,
    nodeBase: number,
    nodeEmitter: number,
    polarity: 1 | -1,
    parameters: Partial<BjtParameters>,
    pins: (string | null)[] = [null, null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.kind = polarity === 1 ? 'bjt-npn' : 'bjt-pnp';
    this.nodes = [nodeCollector, nodeBase, nodeEmitter];
    this.pins = pins;
    this.polarity = polarity;
    this.parameters = { ...DEFAULT_BJT_PARAMETERS, ...parameters };
    const p = this.parameters;
    if (!(p.is > 0)) throw new RangeError(`'${id}': IS pozitif olmalı.`);
    if (!(p.bf > 0) || !(p.br > 0)) throw new RangeError(`'${id}': BF ve BR pozitif olmalı.`);
    if (!(p.nf > 0) || !(p.nr > 0)) throw new RangeError(`'${id}': NF ve NR pozitif olmalı.`);
    if (!(p.vaf > 0) || !(p.var > 0)) throw new RangeError(`'${id}': VAF ve VAR pozitif olmalı.`);
    if (!(p.ikf > 0) || !(p.ikr > 0)) throw new RangeError(`'${id}': IKF ve IKR pozitif olmalı.`);
    this.hasCharge = p.cje > 0 || p.cjc > 0 || p.tf > 0 || p.tr > 0;
  }

  setup(ctx: SetupContext): void {
    this.ic = ctx.eq(this.nodes[0] as number);
    this.ib = ctx.eq(this.nodes[1] as number);
    this.ie = ctx.eq(this.nodes[2] as number);
    this.hcc = ctx.entry(this.ic, this.ic);
    this.hcb = ctx.entry(this.ic, this.ib);
    this.hce = ctx.entry(this.ic, this.ie);
    this.hbc = ctx.entry(this.ib, this.ic);
    this.hbb = ctx.entry(this.ib, this.ib);
    this.hbe = ctx.entry(this.ib, this.ie);
    this.hec = ctx.entry(this.ie, this.ic);
    this.heb = ctx.entry(this.ie, this.ib);
    this.hee = ctx.entry(this.ie, this.ie);
  }

  private configure(temperatureC: number, vt: number): void {
    if (temperatureC === this.configuredTemperature) return;
    const p = this.parameters;
    this.configuredTemperature = temperatureC;
    this.nfVt = p.nf * vt;
    this.nrVt = p.nr * vt;
    this.neVt = p.ne * vt;
    this.ncVt = p.nc * vt;
    this.isEffective = saturationCurrentAt(p.is, 1, p.eg, p.xti, temperatureC, p.tnomC, vt);
    this.vCriticalBe = junctionCriticalVoltage(this.nfVt, this.isEffective);
    this.vCriticalBc = junctionCriticalVoltage(this.nrVt, this.isEffective);
  }

  /** Verilen eklem gerilimlerinde akımları ve türevleri hesaplar (alanlara yazar). */
  private evaluate(vbe: number, vbc: number, gmin: number): void {
    const p = this.parameters;
    const is = this.isEffective;
    const argF = vbe / this.nfVt;
    const argR = vbc / this.nrVt;
    const ifwd = is * (safeExp(argF) - 1);
    const gif = (is * safeExpDerivative(argF)) / this.nfVt;
    const irev = is * (safeExp(argR) - 1);
    const gir = (is * safeExpDerivative(argR)) / this.nrVt;

    let ibe = ifwd / p.bf + gmin * vbe;
    let gbe = gif / p.bf + gmin;
    if (p.ise > 0) {
      const arg = vbe / this.neVt;
      ibe += p.ise * (safeExp(arg) - 1);
      gbe += (p.ise * safeExpDerivative(arg)) / this.neVt;
    }
    let ibc = irev / p.br + gmin * vbc;
    let gbc = gir / p.br + gmin;
    if (p.isc > 0) {
      const arg = vbc / this.ncVt;
      ibc += p.isc * (safeExp(arg) - 1);
      gbc += (p.isc * safeExpDerivative(arg)) / this.ncVt;
    }

    // Taban yükü
    let q1Inverse = 1;
    if (Number.isFinite(p.vaf)) q1Inverse -= vbc / p.vaf;
    if (Number.isFinite(p.var)) q1Inverse -= vbe / p.var;
    // Aşırı ters Early bölgesinde paydayı sınırla (sayısal koruma).
    if (q1Inverse < 0.05) q1Inverse = 0.05;
    const q1 = 1 / q1Inverse;
    const dq1Be = Number.isFinite(p.var) && q1Inverse > 0.05 ? (q1 * q1) / p.var : 0;
    const dq1Bc = Number.isFinite(p.vaf) && q1Inverse > 0.05 ? (q1 * q1) / p.vaf : 0;
    let q2 = 0;
    let dq2Be = 0;
    let dq2Bc = 0;
    if (Number.isFinite(p.ikf)) {
      q2 += ifwd / p.ikf;
      dq2Be = gif / p.ikf;
    }
    if (Number.isFinite(p.ikr)) {
      q2 += irev / p.ikr;
      dq2Bc = gir / p.ikr;
    }
    let qb = q1;
    let dqbBe = dq1Be;
    let dqbBc = dq1Bc;
    if (q2 !== 0) {
      const root = Math.sqrt(Math.max(1 + 4 * q2, 1e-12));
      qb = (q1 * (1 + root)) / 2;
      dqbBe = (dq1Be * (1 + root)) / 2 + (q1 * dq2Be) / root;
      dqbBc = (dq1Bc * (1 + root)) / 2 + (q1 * dq2Bc) / root;
    }

    const ict = (ifwd - irev) / qb;
    const dictBe = (gif - ict * dqbBe) / qb;
    const dictBc = (-gir - ict * dqbBc) / qb;

    this.icNow = ict - ibc;
    this.ibNow = ibe + ibc;
    this.gcBe = dictBe;
    this.gcBc = dictBc - gbc;
    this.gbBe = gbe;
    this.gbBc = gbc;
  }

  private chargeBe(vbe: number): { charge: number; capacitance: number } {
    const p = this.parameters;
    const result = depletionCharge(vbe, p.cje, p.vje, p.mje, p.fc);
    let charge = result.charge;
    let capacitance = result.capacitance;
    if (p.tf > 0) {
      const arg = vbe / this.nfVt;
      charge += p.tf * this.isEffective * (safeExp(arg) - 1);
      capacitance += (p.tf * this.isEffective * safeExpDerivative(arg)) / this.nfVt;
    }
    return { charge, capacitance };
  }

  private chargeBc(vbc: number): { charge: number; capacitance: number } {
    const p = this.parameters;
    const result = depletionCharge(vbc, p.cjc, p.vjc, p.mjc, p.fc);
    let charge = result.charge;
    let capacitance = result.capacitance;
    if (p.tr > 0) {
      const arg = vbc / this.nrVt;
      charge += p.tr * this.isEffective * (safeExp(arg) - 1);
      capacitance += (p.tr * this.isEffective * safeExpDerivative(arg)) / this.nrVt;
    }
    return { charge, capacitance };
  }

  load(ctx: LoadContext): void {
    this.configure(ctx.temperatureC, ctx.vt);
    const x = ctx.x;
    const sign = this.polarity;
    const vb = x[this.ib] as number;
    let vbe = sign * (vb - (x[this.ie] as number));
    let vbc = sign * (vb - (x[this.ic] as number));

    let limit = pnjlim(vbe, this.vbeLast, this.nfVt, this.vCriticalBe);
    vbe = limit.value;
    if (limit.limited) ctx.limited = true;
    limit = pnjlim(vbc, this.vbcLast, this.nrVt, this.vCriticalBc);
    vbc = limit.value;
    if (limit.limited) ctx.limited = true;
    this.vbeLast = vbe;
    this.vbcLast = vbc;

    this.evaluate(vbe, vbc, ctx.gmin);
    this.vbeNow = vbe;
    this.vbcNow = vbc;

    let gqBe = 0;
    let gqBc = 0;
    let iqBe = 0;
    let iqBc = 0;
    if (ctx.mode === 'tran' && this.hasCharge) {
      const qbe = this.chargeBe(vbe);
      gqBe = ctx.ag * qbe.capacitance;
      iqBe = ctx.ag * (qbe.charge - this.qbePrevious) - ctx.theta * this.iqBePrevious;
      const qbc = this.chargeBc(vbc);
      gqBc = ctx.ag * qbc.capacitance;
      iqBc = ctx.ag * (qbc.charge - this.qbcPrevious) - ctx.theta * this.iqBcPrevious;
    }
    this.gqBe = gqBe;
    this.gqBc = gqBc;
    this.iqBeNow = iqBe;
    this.iqBcNow = iqBc;

    // Toplam uç akımları (transistör işaret uzayı): yük akımları tabandan yayıcıya / toplayıcıya akar.
    const a = this.gcBe; // ∂Ic/∂Vbe
    const bq = this.gcBc - gqBc; // ∂Ic/∂Vbc (yük akımı toplayıcıdan çıkar)
    const gbe = this.gbBe + gqBe;
    const gbc = this.gbBc + gqBc;
    const icTotal = this.icNow - iqBc;
    const ibTotal = this.ibNow + iqBe + iqBc;

    const A = ctx.A;
    const rhs = ctx.b;
    // Toplayıcı satırı
    A[this.hcb] = (A[this.hcb] as number) + a + bq;
    A[this.hce] = (A[this.hce] as number) - a;
    A[this.hcc] = (A[this.hcc] as number) - bq;
    // Taban satırı
    A[this.hbb] = (A[this.hbb] as number) + gbe + gbc;
    A[this.hbe] = (A[this.hbe] as number) - gbe;
    A[this.hbc] = (A[this.hbc] as number) - gbc;
    // Yayıcı satırı = −(toplayıcı + taban)
    A[this.heb] = (A[this.heb] as number) - (a + bq + gbe + gbc);
    A[this.hee] = (A[this.hee] as number) + a + gbe;
    A[this.hec] = (A[this.hec] as number) + bq + gbc;

    const icEquivalent = sign * (icTotal - a * vbe - bq * vbc);
    const ibEquivalent = sign * (ibTotal - gbe * vbe - gbc * vbc);
    rhs[this.ic] = (rhs[this.ic] as number) - icEquivalent;
    rhs[this.ib] = (rhs[this.ib] as number) - ibEquivalent;
    rhs[this.ie] = (rhs[this.ie] as number) + icEquivalent + ibEquivalent;
  }

  loadAc(ctx: AcLoadContext): void {
    this.evaluate(this.vbeNow, this.vbcNow, ctx.gmin);
    const a = this.gcBe;
    const bq = this.gcBc;
    const gbe = this.gbBe;
    const gbc = this.gbBc;
    const A = ctx.Are;
    A[this.hcb] = (A[this.hcb] as number) + a + bq;
    A[this.hce] = (A[this.hce] as number) - a;
    A[this.hcc] = (A[this.hcc] as number) - bq;
    A[this.hbb] = (A[this.hbb] as number) + gbe + gbc;
    A[this.hbe] = (A[this.hbe] as number) - gbe;
    A[this.hbc] = (A[this.hbc] as number) - gbc;
    A[this.heb] = (A[this.heb] as number) - (a + bq + gbe + gbc);
    A[this.hee] = (A[this.hee] as number) + a + gbe;
    A[this.hec] = (A[this.hec] as number) + bq + gbc;
    if (this.hasCharge) {
      const cbe = ctx.omega * this.chargeBe(this.vbeNow).capacitance;
      const cbc = ctx.omega * this.chargeBc(this.vbcNow).capacitance;
      const B = ctx.Aim;
      // Cbe: taban–yayıcı arası
      B[this.hbb] = (B[this.hbb] as number) + cbe + cbc;
      B[this.hbe] = (B[this.hbe] as number) - cbe;
      B[this.heb] = (B[this.heb] as number) - cbe;
      B[this.hee] = (B[this.hee] as number) + cbe;
      // Cbc: taban–toplayıcı arası
      B[this.hbc] = (B[this.hbc] as number) - cbc;
      B[this.hcb] = (B[this.hcb] as number) - cbc;
      B[this.hcc] = (B[this.hcc] as number) + cbc;
    }
  }

  initTransient(ctx: TransientInitContext): void {
    this.configure(ctx.temperatureC, ctx.vt);
    const sign = this.polarity;
    const vb = ctx.x[this.ib] as number;
    const vbe = ctx.useInitialConditions ? 0 : sign * (vb - (ctx.x[this.ie] as number));
    const vbc = ctx.useInitialConditions ? 0 : sign * (vb - (ctx.x[this.ic] as number));
    this.qbePrevious = this.hasCharge ? this.chargeBe(vbe).charge : 0;
    this.qbcPrevious = this.hasCharge ? this.chargeBc(vbc).charge : 0;
    this.iqBePrevious = 0;
    this.iqBcPrevious = 0;
    this.vbeLast = vbe;
    this.vbcLast = vbc;
    this.vbeAccepted = vbe;
    this.vbcAccepted = vbc;
  }

  accept(ctx: AcceptContext): void {
    const sign = this.polarity;
    const vb = ctx.x[this.ib] as number;
    const vbe = sign * (vb - (ctx.x[this.ie] as number));
    const vbc = sign * (vb - (ctx.x[this.ic] as number));
    if (ctx.mode === 'tran' && this.hasCharge) {
      const qbe = this.chargeBe(vbe).charge;
      const iqBe = ctx.ag * (qbe - this.qbePrevious) - ctx.theta * this.iqBePrevious;
      this.qbePrevious = qbe;
      this.iqBePrevious = iqBe;
      const qbc = this.chargeBc(vbc).charge;
      const iqBc = ctx.ag * (qbc - this.qbcPrevious) - ctx.theta * this.iqBcPrevious;
      this.qbcPrevious = qbc;
      this.iqBcPrevious = iqBc;
    }
    this.vbeAccepted = vbe;
    this.vbcAccepted = vbc;
    this.vbeLast = vbe;
    this.vbcLast = vbc;
  }

  reject(): void {
    this.vbeLast = this.vbeAccepted;
    this.vbcLast = this.vbcAccepted;
  }

  probe(x: Float64Array): ElementProbe {
    const sign = this.polarity;
    const vc = x[this.ic] as number;
    const vb = x[this.ib] as number;
    const ve = x[this.ie] as number;
    const dVbe = sign * (vb - ve) - this.vbeNow;
    const dVbc = sign * (vb - vc) - this.vbcNow;
    const icDevice =
      this.icNow - this.iqBcNow + this.gcBe * dVbe + (this.gcBc - this.gqBc) * dVbc;
    const ibDevice =
      this.ibNow + this.iqBeNow + this.iqBcNow + (this.gbBe + this.gqBe) * dVbe + (this.gbBc + this.gqBc) * dVbc;
    const collector = sign * icDevice;
    const base = sign * ibDevice;
    const emitter = -(collector + base);
    return {
      currents: [collector, base, emitter],
      power: vc * collector + vb * base + ve * emitter,
      quantities: {
        vbe: vb - ve,
        vce: vc - ve,
        ic: collector,
        ib: base,
        ie: emitter,
      },
    };
  }
}
