/**
 * Aynı çekirdeği paylaşan N sargı: transformatör, ortak mod bobini.
 *
 *   v_i = R_i·i_i + dλ_i/dt ,  λ_i = Σ_j L_ij·i_j ,  L_ij = k·√(L_i·L_j)  (i ≠ j)
 *
 * Her sargının akımı ayrı bir dal bilinmeyenidir. DC'de sargı, direncinden ibarettir (çekirdek DC
 * aktarmaz). Çekirdek doğrusaldır: doyma ve histerezis kaybı yoktur.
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
import { RingingGuard } from './ringing.ts';
import { TerminalStamp } from './stamping.ts';

export interface WindingsParameters {
  /** Sargıların öz endüktansları (H). */
  inductances: readonly number[];
  /** Sargı dirençleri (Ω). */
  resistances: readonly number[];
  /** Sargı çiftleri arasındaki bağlaşım katsayısı (0 … 0,9999). */
  coupling: number;
}

/** Bağlaşım 1 olursa endüktans matrisi tekil olur; gerçek çekirdeklerde de her zaman kaçak akı vardır. */
const MAX_COUPLING = 0.9999;
/** Bu genliğin altındaki gerilim salınımı sayısal çınlama sayılmaz (V). */
const VOLTAGE_FLOOR = 1e-3;

export class CoupledWindings implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'windings';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount: number;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[];
  private readonly count: number;
  private readonly resistances: readonly number[];
  /** Endüktans matrisi, satır satır. */
  private readonly matrix: Float64Array;
  private readonly stamp: TerminalStamp;
  private readonly fluxPrevious: Float64Array;
  private readonly voltagePrevious: Float64Array;
  private readonly ringing: readonly RingingGuard[];

  /** `nodes`: [a1, b1, a2, b2 …]; `a` uçları noktalı (aynı kutuplu) uçlardır. */
  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: WindingsParameters) {
    const { inductances, resistances, coupling } = parameters;
    const count = inductances.length;
    if (nodes.length !== 2 * count || resistances.length !== count || count === 0) throw new RangeError(`'${id}': sargı sayısı uçlarla uyuşmuyor.`);
    if (!inductances.every((value) => value > 0) || !resistances.every((value) => value >= 0)) throw new RangeError(`'${id}': sargı endüktansı pozitif, direnci negatif olmayan bir sayı olmalı.`);
    if (!(coupling >= 0) || coupling > 1) throw new RangeError(`'${id}': bağlaşım katsayısı 0 ile 1 arasında olmalı.`);
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes.slice();
    this.pins = pins.slice();
    this.count = count;
    this.branchCount = count;
    this.resistances = resistances.slice();
    this.dcPairs = inductances.map((_, k) => [2 * k, 2 * k + 1] as const);
    this.stamp = new TerminalStamp(3 * count);
    this.fluxPrevious = new Float64Array(count);
    this.voltagePrevious = new Float64Array(count);
    this.ringing = inductances.map(() => new RingingGuard(VOLTAGE_FLOOR));
    this.matrix = new Float64Array(count * count);
    const k = Math.min(coupling, MAX_COUPLING);
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        const mutual = Math.sqrt((inductances[row] as number) * (inductances[col] as number));
        this.matrix[row * count + col] = row === col ? (inductances[row] as number) : k * mutual;
      }
    }
  }

  setup(ctx: SetupContext): void {
    const indices = this.nodes.map((node) => ctx.eq(node));
    for (let k = 0; k < this.count; k++) indices.push(this.branchIndex + k);
    this.stamp.setupIndices(ctx, indices);
  }

  private inductance(row: number, col: number): number {
    return this.matrix[row * this.count + col] as number;
  }

  private flux(winding: number, current: (k: number) => number): number {
    let sum = 0;
    for (let k = 0; k < this.count; k++) sum += this.inductance(winding, k) * current(k);
    return sum;
  }

  private fill(x: Float64Array, ag: number, theta: number, transient: boolean): void {
    const s = this.stamp;
    s.clear();
    const branch = (k: number): number => 2 * this.count + k;
    const current = (k: number): number => s.value(x, branch(k));
    for (let k = 0; k < this.count; k++) {
      const [a, b, row] = [2 * k, 2 * k + 1, branch(k)];
      s.addF(a, current(k));
      s.addF(b, -current(k));
      s.addJ(a, row, 1);
      s.addJ(b, row, -1);
      s.addJ(row, a, 1);
      s.addJ(row, b, -1);
      let induced = 0;
      if (transient) {
        induced = ag * (this.flux(k, current) - (this.fluxPrevious[k] as number)) - theta * (this.voltagePrevious[k] as number);
        for (let col = 0; col < this.count; col++) s.addJ(row, branch(col), -ag * this.inductance(k, col));
      }
      const resistance = this.resistances[k] as number;
      s.addF(row, s.value(x, a) - s.value(x, b) - resistance * current(k) - induced);
      s.addJ(row, row, -resistance);
    }
  }

  load(ctx: LoadContext): void {
    this.fill(ctx.x, ctx.ag, ctx.theta, ctx.mode === 'tran');
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.fill(new Float64Array(ctx.bre.length), 0, 0, false);
    this.stamp.stampAcReal(ctx);
    for (let row = 0; row < this.count; row++) {
      for (let col = 0; col < this.count; col++) {
        this.stamp.addAcImag(ctx, 2 * this.count + row, 2 * this.count + col, -ctx.omega * this.inductance(row, col));
      }
    }
  }

  initTransient(ctx: TransientInitContext): void {
    for (let k = 0; k < this.count; k++) {
      this.fluxPrevious[k] = ctx.useInitialConditions ? 0 : this.flux(k, (j) => ctx.x[this.branchIndex + j] as number);
      this.voltagePrevious[k] = 0;
      (this.ringing[k] as RingingGuard).reset();
    }
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    for (let k = 0; k < this.count; k++) {
      const flux = this.flux(k, (j) => ctx.x[this.branchIndex + j] as number);
      this.voltagePrevious[k] = ctx.ag * (flux - (this.fluxPrevious[k] as number)) - ctx.theta * (this.voltagePrevious[k] as number);
      this.fluxPrevious[k] = flux;
      if ((this.ringing[k] as RingingGuard).observe(this.voltagePrevious[k] as number)) ctx.discontinuity = true;
    }
  }

  probe(x: Float64Array): ElementProbe {
    const currents: number[] = [];
    let power = 0;
    for (let k = 0; k < this.count; k++) {
      const current = x[this.branchIndex + k] as number;
      currents.push(current, -current);
      power += (this.stamp.value(x, 2 * k) - this.stamp.value(x, 2 * k + 1)) * current;
    }
    return { currents, power };
  }
}
