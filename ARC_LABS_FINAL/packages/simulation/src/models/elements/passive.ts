/**
 * Doğrusal pasif elemanlar: direnç, durum bağımlı direnç (anahtar, potansiyometre),
 * kondansatör ve bobin.
 *
 * Tümlev (yamuk / geri Euler) eşlik modelleri:
 *   Kondansatör  i = ag·(q − q₀) − θ·i₀,          q = C·v
 *   Bobin        v_L = ag·(φ − φ₀) − θ·v_L₀,      φ = L·i
 * Geri Euler: ag = 1/h, θ = 0. Yamuk: ag = 2/h, θ = 1.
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
import { RingingGuard } from './ringing.ts';

/** Bu genliğin altındaki salınımlar sonuçlarda görünmez; sayısal çınlama sayılmaz. */
const CURRENT_FLOOR = 1e-6;
const VOLTAGE_FLOOR = 1e-3;

export class Resistor implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind: string = 'resistor';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  conductance: number;

  protected ia = 0;
  protected ib = 0;
  private haa = 0;
  private hab = 0;
  private hba = 0;
  private hbb = 0;

  constructor(
    id: string,
    componentId: string,
    nodeA: number,
    nodeB: number,
    resistance: number,
    pins: (string | null)[] = [null, null],
  ) {
    if (!(resistance > 0) || !Number.isFinite(resistance)) {
      throw new RangeError(`'${id}': direnç pozitif ve sonlu olmalı (verilen ${resistance}).`);
    }
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodeA, nodeB];
    this.pins = pins;
    this.conductance = 1 / resistance;
  }

  get resistance(): number {
    return 1 / this.conductance;
  }

  setResistance(resistance: number): void {
    if (!(resistance > 0) || !Number.isFinite(resistance)) {
      throw new RangeError(`'${this.id}': direnç pozitif ve sonlu olmalı (verilen ${resistance}).`);
    }
    this.conductance = 1 / resistance;
  }

  setup(ctx: SetupContext): void {
    this.ia = ctx.eq(this.nodes[0] as number);
    this.ib = ctx.eq(this.nodes[1] as number);
    this.haa = ctx.entry(this.ia, this.ia);
    this.hab = ctx.entry(this.ia, this.ib);
    this.hba = ctx.entry(this.ib, this.ia);
    this.hbb = ctx.entry(this.ib, this.ib);
  }

  load(ctx: LoadContext): void {
    const g = this.conductance;
    const A = ctx.A;
    A[this.haa] = (A[this.haa] as number) + g;
    A[this.hbb] = (A[this.hbb] as number) + g;
    A[this.hab] = (A[this.hab] as number) - g;
    A[this.hba] = (A[this.hba] as number) - g;
  }

  loadAc(ctx: AcLoadContext): void {
    const g = this.conductance;
    const A = ctx.Are;
    A[this.haa] = (A[this.haa] as number) + g;
    A[this.hbb] = (A[this.hbb] as number) + g;
    A[this.hab] = (A[this.hab] as number) - g;
    A[this.hba] = (A[this.hba] as number) - g;
  }

  probe(x: Float64Array): ElementProbe {
    const voltage = (x[this.ia] as number) - (x[this.ib] as number);
    const current = this.conductance * voltage;
    return { currents: [current, -current], power: voltage * current, quantities: { voltage, current } };
  }
}

/**
 * Direnci bileşenin etkileşimli durumuna bağlı eleman (anahtar kontağı,
 * potansiyometre kolu, sensör). `resistanceOf` saf bir işlev olmalıdır.
 */
export class StateResistor extends Resistor {
  override readonly kind: string = 'state-resistor';
  private readonly resistanceOf: (state: ParameterMap) => number;

  constructor(
    id: string,
    componentId: string,
    nodeA: number,
    nodeB: number,
    initialState: ParameterMap,
    resistanceOf: (state: ParameterMap) => number,
    pins: (string | null)[] = [null, null],
  ) {
    super(id, componentId, nodeA, nodeB, resistanceOf(initialState), pins);
    this.resistanceOf = resistanceOf;
  }

  setComponentState(state: ParameterMap): boolean {
    const next = this.resistanceOf(state);
    if (!(next > 0) || !Number.isFinite(next)) return false;
    const changed = Math.abs(1 / next - this.conductance) > 1e-15 * Math.max(1 / next, this.conductance);
    this.conductance = 1 / next;
    return changed;
  }
}

export class Capacitor implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'capacitor';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  /** Kondansatör DC akım yolu sağlamaz. */
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  readonly capacitance: number;
  /** Başlangıç gerilimi (V); verilmemişse null. */
  readonly initialVoltage: number | null;

  private ia = 0;
  private ib = 0;
  private haa = 0;
  private hab = 0;
  private hba = 0;
  private hbb = 0;
  private chargePrevious = 0;
  private currentPrevious = 0;
  /** Son kabul edilen adımdaki akım (A). */
  private currentNow = 0;
  private readonly ringing = new RingingGuard(CURRENT_FLOOR);

  constructor(
    id: string,
    componentId: string,
    nodePositive: number,
    nodeNegative: number,
    capacitance: number,
    initialVoltage: number | null = null,
    pins: (string | null)[] = [null, null],
  ) {
    if (!(capacitance > 0) || !Number.isFinite(capacitance)) {
      throw new RangeError(`'${id}': kapasite pozitif ve sonlu olmalı (verilen ${capacitance}).`);
    }
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodePositive, nodeNegative];
    this.pins = pins;
    this.capacitance = capacitance;
    this.initialVoltage = initialVoltage;
  }

  setup(ctx: SetupContext): void {
    this.ia = ctx.eq(this.nodes[0] as number);
    this.ib = ctx.eq(this.nodes[1] as number);
    this.haa = ctx.entry(this.ia, this.ia);
    this.hab = ctx.entry(this.ia, this.ib);
    this.hba = ctx.entry(this.ib, this.ia);
    this.hbb = ctx.entry(this.ib, this.ib);
  }

  load(ctx: LoadContext): void {
    if (ctx.mode === 'dc') return; // DC'de açık devre
    const geq = ctx.ag * this.capacitance;
    const ieq = -ctx.ag * this.chargePrevious - ctx.theta * this.currentPrevious;
    const A = ctx.A;
    const b = ctx.b;
    A[this.haa] = (A[this.haa] as number) + geq;
    A[this.hbb] = (A[this.hbb] as number) + geq;
    A[this.hab] = (A[this.hab] as number) - geq;
    A[this.hba] = (A[this.hba] as number) - geq;
    b[this.ia] = (b[this.ia] as number) - ieq;
    b[this.ib] = (b[this.ib] as number) + ieq;
  }

  loadAc(ctx: AcLoadContext): void {
    const susceptance = ctx.omega * this.capacitance;
    const A = ctx.Aim;
    A[this.haa] = (A[this.haa] as number) + susceptance;
    A[this.hbb] = (A[this.hbb] as number) + susceptance;
    A[this.hab] = (A[this.hab] as number) - susceptance;
    A[this.hba] = (A[this.hba] as number) - susceptance;
  }

  initTransient(ctx: TransientInitContext): void {
    const voltage = ctx.useInitialConditions
      ? (this.initialVoltage ?? 0)
      : (ctx.x[this.ia] as number) - (ctx.x[this.ib] as number);
    this.chargePrevious = this.capacitance * voltage;
    this.currentPrevious = 0;
    this.currentNow = 0;
    this.ringing.reset();
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const charge = this.capacitance * ((ctx.x[this.ia] as number) - (ctx.x[this.ib] as number));
    const current = ctx.ag * (charge - this.chargePrevious) - ctx.theta * this.currentPrevious;
    this.chargePrevious = charge;
    this.currentPrevious = current;
    this.currentNow = current;
    if (this.ringing.observe(current)) ctx.discontinuity = true;
  }

  probe(x: Float64Array): ElementProbe {
    const voltage = (x[this.ia] as number) - (x[this.ib] as number);
    const current = this.currentNow;
    return {
      currents: [current, -current],
      power: voltage * current,
      quantities: { voltage, current, charge: this.capacitance * voltage, energy: 0.5 * this.capacitance * voltage * voltage },
    };
  }
}

export class Inductor implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'inductor';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 1;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly inductance: number;
  readonly seriesResistance: number;
  /** Başlangıç akımı (A); verilmemişse null. */
  readonly initialCurrent: number | null;

  private ia = 0;
  private ib = 0;
  private ibr = 0;
  private hab = 0;
  private hbb = 0;
  private hra = 0;
  private hrb = 0;
  private hrr = 0;
  private currentPrevious = 0;
  private inductiveVoltagePrevious = 0;
  private readonly ringing = new RingingGuard(VOLTAGE_FLOOR);

  constructor(
    id: string,
    componentId: string,
    nodeA: number,
    nodeB: number,
    inductance: number,
    seriesResistance = 0,
    initialCurrent: number | null = null,
    pins: (string | null)[] = [null, null],
  ) {
    if (!(inductance > 0) || !Number.isFinite(inductance)) {
      throw new RangeError(`'${id}': endüktans pozitif ve sonlu olmalı (verilen ${inductance}).`);
    }
    if (!(seriesResistance >= 0) || !Number.isFinite(seriesResistance)) {
      throw new RangeError(`'${id}': seri direnç negatif olamaz (verilen ${seriesResistance}).`);
    }
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodeA, nodeB];
    this.pins = pins;
    this.inductance = inductance;
    this.seriesResistance = seriesResistance;
    this.initialCurrent = initialCurrent;
  }

  setup(ctx: SetupContext): void {
    this.ia = ctx.eq(this.nodes[0] as number);
    this.ib = ctx.eq(this.nodes[1] as number);
    this.ibr = this.branchIndex;
    this.hab = ctx.entry(this.ia, this.ibr);
    this.hbb = ctx.entry(this.ib, this.ibr);
    this.hra = ctx.entry(this.ibr, this.ia);
    this.hrb = ctx.entry(this.ibr, this.ib);
    this.hrr = ctx.entry(this.ibr, this.ibr);
  }

  load(ctx: LoadContext): void {
    const A = ctx.A;
    // KCL: dal akımı a düğümünden çıkar, b düğümüne girer.
    A[this.hab] = (A[this.hab] as number) + 1;
    A[this.hbb] = (A[this.hbb] as number) - 1;
    // Dal: v_a − v_b − (Rs + ag·L)·i = −ag·L·i₀ − θ·v_L₀   (DC'de ag = 0)
    A[this.hra] = (A[this.hra] as number) + 1;
    A[this.hrb] = (A[this.hrb] as number) - 1;
    if (ctx.mode === 'dc') {
      A[this.hrr] = (A[this.hrr] as number) - this.seriesResistance;
      return;
    }
    const req = ctx.ag * this.inductance;
    A[this.hrr] = (A[this.hrr] as number) - (this.seriesResistance + req);
    ctx.b[this.ibr] = (ctx.b[this.ibr] as number) - req * this.currentPrevious - ctx.theta * this.inductiveVoltagePrevious;
  }

  loadAc(ctx: AcLoadContext): void {
    const A = ctx.Are;
    A[this.hab] = (A[this.hab] as number) + 1;
    A[this.hbb] = (A[this.hbb] as number) - 1;
    A[this.hra] = (A[this.hra] as number) + 1;
    A[this.hrb] = (A[this.hrb] as number) - 1;
    A[this.hrr] = (A[this.hrr] as number) - this.seriesResistance;
    ctx.Aim[this.hrr] = (ctx.Aim[this.hrr] as number) - ctx.omega * this.inductance;
  }

  /** Seri direnci olmayan bobin DC'de ideal kısa devredir (0 V kısıtı). */
  voltageConstraint(): readonly [number, number, number] | null {
    return this.seriesResistance > 0 ? null : [this.nodes[0] as number, this.nodes[1] as number, 0];
  }

  initTransient(ctx: TransientInitContext): void {
    this.currentPrevious = ctx.useInitialConditions ? (this.initialCurrent ?? 0) : (ctx.x[this.ibr] as number);
    this.inductiveVoltagePrevious = 0;
    this.ringing.reset();
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const current = ctx.x[this.ibr] as number;
    const inductiveVoltage =
      ctx.ag * this.inductance * (current - this.currentPrevious) - ctx.theta * this.inductiveVoltagePrevious;
    this.currentPrevious = current;
    this.inductiveVoltagePrevious = inductiveVoltage;
    if (this.ringing.observe(inductiveVoltage)) ctx.discontinuity = true;
  }

  probe(x: Float64Array): ElementProbe {
    const voltage = (x[this.ia] as number) - (x[this.ib] as number);
    const current = x[this.ibr] as number;
    return {
      currents: [current, -current],
      power: voltage * current,
      quantities: { voltage, current, energy: 0.5 * this.inductance * current * current },
    };
  }
}

/** İdeal kısa devre (0 V dalı): 0 Ω direnç, ideal ampermetre ve atlama teli için. */
export class IdealShort implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'short';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 1;
  branchIndex = -1;
  readonly nonlinear = false;

  private ia = 0;
  private ib = 0;
  private ibr = 0;
  private hab = 0;
  private hbb = 0;
  private hra = 0;
  private hrb = 0;

  constructor(id: string, componentId: string, nodeA: number, nodeB: number, pins: (string | null)[] = [null, null]) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodeA, nodeB];
    this.pins = pins;
  }

  setup(ctx: SetupContext): void {
    this.ia = ctx.eq(this.nodes[0] as number);
    this.ib = ctx.eq(this.nodes[1] as number);
    this.ibr = this.branchIndex;
    this.hab = ctx.entry(this.ia, this.ibr);
    this.hbb = ctx.entry(this.ib, this.ibr);
    this.hra = ctx.entry(this.ibr, this.ia);
    this.hrb = ctx.entry(this.ibr, this.ib);
  }

  private stamp(A: Float64Array): void {
    A[this.hab] = (A[this.hab] as number) + 1;
    A[this.hbb] = (A[this.hbb] as number) - 1;
    A[this.hra] = (A[this.hra] as number) + 1;
    A[this.hrb] = (A[this.hrb] as number) - 1;
  }

  voltageConstraint(): readonly [number, number, number] {
    return [this.nodes[0] as number, this.nodes[1] as number, 0];
  }

  load(ctx: LoadContext): void {
    this.stamp(ctx.A);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp(ctx.Are);
  }

  probe(x: Float64Array): ElementProbe {
    const current = x[this.ibr] as number;
    return { currents: [current, -current], power: 0, quantities: { voltage: 0, current } };
  }
}
