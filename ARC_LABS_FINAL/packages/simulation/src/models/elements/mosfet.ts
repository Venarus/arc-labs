/**
 * MOSFET — Shichman–Hodges (SPICE Level 1) modeli, gövde kaynağa bağlı (3 uçlu).
 *
 *   Kesim      (Vgs <= Vto):        Id = 0
 *   Doyma      (Vgs − Vto <= Vds):  Id = β/2·(Vgs − Vto)²·(1 + λ·Vds)
 *   Doğrusal   (Vgs − Vto >  Vds):  Id = β·Vds·(Vgs − Vto − Vds/2)·(1 + λ·Vds)
 *   β = KP·W/L
 *
 * Vds < 0 için savak ve kaynak yer değiştirir (simetrik iletim). Gövde diyodu,
 * kapı kapasiteleri ve RD/RS parazit dirençleri model kurucusunda ayrı
 * elemanlarla eklenir. Modellenmeyenler: gövde etkisi, eşik altı iletim,
 * hareketlilik azalması, hız doyması, Meyer kapasiteleri, sıcaklık bağımlılığı.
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
import { fetlim, limvds } from '../../solver/limiting.ts';

export interface MosfetParameters {
  /** Eşik gerilimi (V); P kanalda da pozitif büyüklük olarak verilir (işaret kutuptan gelir). */
  vto: number;
  /** İletkenlik parametresi KP (A/V²). */
  kp: number;
  /** Kanal genişliği / uzunluğu oranı. */
  wOverL: number;
  /** Kanal boyu modülasyonu (1/V). */
  lambda: number;
}

export const DEFAULT_MOSFET_PARAMETERS: Readonly<MosfetParameters> = Object.freeze({
  vto: 1,
  kp: 2e-5,
  wOverL: 1,
  lambda: 0,
});

export class Mosfet implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind: string;
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = true;
  /** Kapı DC'de yalıtılmıştır; yalnızca savak–kaynak arasında DC yol vardır. */
  readonly dcPairs: readonly (readonly [number, number])[] = [[0, 2]];
  readonly parameters: MosfetParameters;
  /** +1 N kanal, −1 P kanal. */
  readonly polarity: 1 | -1;
  private readonly beta: number;

  private id_ = 0;
  private ig = 0;
  private is = 0;
  private hdd = 0;
  private hdg = 0;
  private hds = 0;
  private hsd = 0;
  private hsg = 0;
  private hss = 0;

  private vgsLast = 0;
  private vdsLast = 0;
  private vgsAccepted = 0;
  private vdsAccepted = 0;
  private vgsNow = 0;
  private vdsNow = 0;
  private idNow = 0;
  private gmNow = 0;
  private gdsNow = 0;

  constructor(
    id: string,
    componentId: string,
    nodeDrain: number,
    nodeGate: number,
    nodeSource: number,
    polarity: 1 | -1,
    parameters: Partial<MosfetParameters>,
    pins: (string | null)[] = [null, null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.kind = polarity === 1 ? 'mosfet-n' : 'mosfet-p';
    this.nodes = [nodeDrain, nodeGate, nodeSource];
    this.pins = pins;
    this.polarity = polarity;
    this.parameters = { ...DEFAULT_MOSFET_PARAMETERS, ...parameters };
    const p = this.parameters;
    if (!(p.kp > 0)) throw new RangeError(`'${id}': KP pozitif olmalı.`);
    if (!(p.wOverL > 0)) throw new RangeError(`'${id}': W/L pozitif olmalı.`);
    if (!(p.lambda >= 0)) throw new RangeError(`'${id}': LAMBDA negatif olamaz.`);
    if (!Number.isFinite(p.vto)) throw new RangeError(`'${id}': VTO sonlu olmalı.`);
    this.beta = p.kp * p.wOverL;
  }

  setup(ctx: SetupContext): void {
    this.id_ = ctx.eq(this.nodes[0] as number);
    this.ig = ctx.eq(this.nodes[1] as number);
    this.is = ctx.eq(this.nodes[2] as number);
    this.hdd = ctx.entry(this.id_, this.id_);
    this.hdg = ctx.entry(this.id_, this.ig);
    this.hds = ctx.entry(this.id_, this.is);
    this.hsd = ctx.entry(this.is, this.id_);
    this.hsg = ctx.entry(this.is, this.ig);
    this.hss = ctx.entry(this.is, this.is);
  }

  /** İleri bölge (vds >= 0) akımı; sonuç [id, gm, gds]. */
  private forward(vgs: number, vds: number, out: Float64Array): void {
    const { vto, lambda } = this.parameters;
    const beta = this.beta;
    const overdrive = vgs - vto;
    if (overdrive <= 0) {
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
      return;
    }
    const modulation = 1 + lambda * vds;
    if (overdrive <= vds) {
      out[0] = 0.5 * beta * overdrive * overdrive * modulation;
      out[1] = beta * overdrive * modulation;
      out[2] = 0.5 * beta * overdrive * overdrive * lambda;
    } else {
      out[0] = beta * vds * (overdrive - 0.5 * vds) * modulation;
      out[1] = beta * vds * modulation;
      out[2] = beta * (overdrive - vds) * modulation + beta * vds * (overdrive - 0.5 * vds) * lambda;
    }
  }

  private readonly scratch = new Float64Array(3);

  /** Savak akımı (kaynağa göre işaret uzayında) ve kısmi türevleri. */
  private evaluate(vgs: number, vds: number, gmin: number): void {
    const out = this.scratch;
    if (vds >= 0) {
      this.forward(vgs, vds, out);
      this.idNow = (out[0] as number) + gmin * vds;
      this.gmNow = out[1] as number;
      this.gdsNow = (out[2] as number) + gmin;
    } else {
      // Ters iletim: savak ve kaynak yer değiştirir. vgd = vgs − vds, vsd = −vds.
      this.forward(vgs - vds, -vds, out);
      const reverseCurrent = out[0] as number;
      const reverseGm = out[1] as number;
      const reverseGds = out[2] as number;
      this.idNow = -reverseCurrent + gmin * vds;
      this.gmNow = -reverseGm;
      this.gdsNow = reverseGm + reverseGds + gmin;
    }
  }

  load(ctx: LoadContext): void {
    const x = ctx.x;
    const sign = this.polarity;
    const vs = x[this.is] as number;
    const vgsRaw = sign * ((x[this.ig] as number) - vs);
    const vdsRaw = sign * ((x[this.id_] as number) - vs);
    let vgs = vgsRaw;
    let vds = vdsRaw;
    const vto = this.parameters.vto;

    if (this.vdsLast >= 0) {
      const vgd = vgs - vds;
      vgs = fetlim(vgs, this.vgsLast, vto);
      vds = vgs - vgd;
      vds = limvds(vds, this.vdsLast);
    } else {
      let vgd = vgs - vds;
      vgd = fetlim(vgd, this.vgsLast - this.vdsLast, vto);
      vds = vgs - vgd;
      vds = -limvds(-vds, -this.vdsLast);
      vgs = vgd + vds;
    }
    if (Math.abs(vgs - vgsRaw) > 1e-12 || Math.abs(vds - vdsRaw) > 1e-12) ctx.limited = true;
    this.vgsLast = vgs;
    this.vdsLast = vds;

    this.evaluate(vgs, vds, ctx.gmin);
    this.vgsNow = vgs;
    this.vdsNow = vds;
    const gm = this.gmNow;
    const gds = this.gdsNow;
    const equivalent = sign * (this.idNow - gm * vgs - gds * vds);

    const A = ctx.A;
    A[this.hdg] = (A[this.hdg] as number) + gm;
    A[this.hdd] = (A[this.hdd] as number) + gds;
    A[this.hds] = (A[this.hds] as number) - (gm + gds);
    A[this.hsg] = (A[this.hsg] as number) - gm;
    A[this.hsd] = (A[this.hsd] as number) - gds;
    A[this.hss] = (A[this.hss] as number) + gm + gds;
    ctx.b[this.id_] = (ctx.b[this.id_] as number) - equivalent;
    ctx.b[this.is] = (ctx.b[this.is] as number) + equivalent;
  }

  loadAc(ctx: AcLoadContext): void {
    this.evaluate(this.vgsNow, this.vdsNow, ctx.gmin);
    const gm = this.gmNow;
    const gds = this.gdsNow;
    const A = ctx.Are;
    A[this.hdg] = (A[this.hdg] as number) + gm;
    A[this.hdd] = (A[this.hdd] as number) + gds;
    A[this.hds] = (A[this.hds] as number) - (gm + gds);
    A[this.hsg] = (A[this.hsg] as number) - gm;
    A[this.hsd] = (A[this.hsd] as number) - gds;
    A[this.hss] = (A[this.hss] as number) + gm + gds;
  }

  initTransient(ctx: TransientInitContext): void {
    const sign = this.polarity;
    const vs = ctx.x[this.is] as number;
    const vgs = ctx.useInitialConditions ? 0 : sign * ((ctx.x[this.ig] as number) - vs);
    const vds = ctx.useInitialConditions ? 0 : sign * ((ctx.x[this.id_] as number) - vs);
    this.vgsLast = vgs;
    this.vdsLast = vds;
    this.vgsAccepted = vgs;
    this.vdsAccepted = vds;
  }

  accept(ctx: AcceptContext): void {
    const sign = this.polarity;
    const vs = ctx.x[this.is] as number;
    this.vgsAccepted = sign * ((ctx.x[this.ig] as number) - vs);
    this.vdsAccepted = sign * ((ctx.x[this.id_] as number) - vs);
    this.vgsLast = this.vgsAccepted;
    this.vdsLast = this.vdsAccepted;
  }

  reject(): void {
    this.vgsLast = this.vgsAccepted;
    this.vdsLast = this.vdsAccepted;
  }

  probe(x: Float64Array): ElementProbe {
    const sign = this.polarity;
    const vd = x[this.id_] as number;
    const vg = x[this.ig] as number;
    const vs = x[this.is] as number;
    const dVgs = sign * (vg - vs) - this.vgsNow;
    const dVds = sign * (vd - vs) - this.vdsNow;
    const drain = sign * (this.idNow + this.gmNow * dVgs + this.gdsNow * dVds);
    const overdrive = sign * (vg - vs) - this.parameters.vto;
    return {
      currents: [drain, 0, -drain],
      power: (vd - vs) * drain,
      quantities: { vgs: vg - vs, vds: vd - vs, id: drain, overdrive },
    };
  }
}
