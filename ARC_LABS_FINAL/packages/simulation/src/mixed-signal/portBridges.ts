/**
 * Sayısal aygıtların analog uçlarını devreye bağlayan köprü elemanları (bkz. `digital/ports.ts`).
 *
 *  - `AnalogPortBridge`: bacak ile bileşenin toprağı arasında denetimli Thévenin kaynağı.
 *  - `ResistancePortBridge`: iki bacak arasında denetimli direnç.
 *
 * Hedef değişince gerilim ve iletkenlik kısa bir sürede doğrusal olarak yeni değerine gider:
 * sıçrama tümlev alıcının yeniden başlatılmasıyla karşılanır, rampa boyunca adım sınırlanır.
 * Bileşen beslenmiyorsa uç açıktır (yalnızca `gmin` kaçağı).
 */

import type { AnalogPort, AnalogPortOptions, ResistancePort, ResistancePortOptions } from '../digital/ports.ts';
import type { AcLoadContext, AcceptContext, AnalogElement, ElementProbe, LoadContext, SetupContext } from '../solver/circuit.ts';
import type { PowerDomain } from './bridges.ts';

const DEFAULT_TRANSITION = 100e-9;
const MIN_RESISTANCE = 1e-3;

export interface PortBridge extends AnalogElement {
  readonly domain: PowerDomain;
  /** Bekleyen hedefi devreye uygular; analog sürüş değiştiyse true. */
  applyTarget(time: number, immediate: boolean): boolean;
}

/** İki uçlu, iletkenliği ve (isteğe bağlı) kaynak gerilimi rampayla değişen eleman. */
abstract class RampedBranch implements PortBridge {
  readonly id: string;
  readonly componentId: string;
  abstract readonly kind: string;
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[];
  readonly dcGrounded: readonly number[];
  readonly domain: PowerDomain;

  /** Aygıtın istediği hedef (henüz devreye uygulanmamış olabilir). */
  protected wantedVolts = 0;
  protected wantedConductance = 0;

  private voltsFrom = 0;
  private voltsTo = 0;
  private conductanceFrom = 0;
  private conductanceTo = 0;
  private rampStart = 0;
  private rampEnd = 0;
  private lastTime = 0;
  private readonly transition: number;
  private readonly keepsUnpowered: boolean;
  private readonly notify: (bridge: PortBridge) => void;
  private gmin = 1e-12;
  private ia = 0;
  private ib = 0;
  private readonly h = new Int32Array(4);

  constructor(
    id: string,
    componentId: string,
    nodes: number[],
    pins: (string | null)[],
    domain: PowerDomain,
    transition: number | undefined,
    keepsUnpowered: boolean,
    notify: (bridge: PortBridge) => void,
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes;
    this.pins = pins;
    this.domain = domain;
    this.transition = Math.max(transition ?? DEFAULT_TRANSITION, 1e-9);
    this.keepsUnpowered = keepsUnpowered;
    this.notify = notify;
    // İç beslemeli bileşende ikinci uç devre toprağıdır.
    this.dcPairs = nodes.length === 2 ? [[0, 1]] : [];
    this.dcGrounded = nodes.length === 2 ? [] : [0];
  }

  protected request(volts: number, conductance: number): void {
    if (volts === this.wantedVolts && conductance === this.wantedConductance) return;
    this.wantedVolts = volts;
    this.wantedConductance = conductance;
    this.notify(this);
  }

  setup(ctx: SetupContext): void {
    this.ia = ctx.eq(this.nodes[0] as number);
    this.ib = this.nodes.length === 2 ? ctx.eq(this.nodes[1] as number) : ctx.n;
    this.h[0] = ctx.entry(this.ia, this.ia);
    this.h[1] = ctx.entry(this.ia, this.ib);
    this.h[2] = ctx.entry(this.ib, this.ia);
    this.h[3] = ctx.entry(this.ib, this.ib);
  }

  private blend(time: number): number {
    if (time >= this.rampEnd) return 1;
    if (time <= this.rampStart) return 0;
    return (time - this.rampStart) / (this.rampEnd - this.rampStart);
  }

  private values(time: number, settled: boolean): { volts: number; conductance: number } {
    const s = settled ? 1 : this.blend(time);
    return {
      volts: this.voltsFrom + (this.voltsTo - this.voltsFrom) * s,
      conductance: Math.max(this.gmin, this.conductanceFrom + (this.conductanceTo - this.conductanceFrom) * s),
    };
  }

  applyTarget(time: number, immediate: boolean): boolean {
    const active = this.domain.powered || this.keepsUnpowered;
    const conductance = active ? this.wantedConductance : 0;
    // Uç bırakılırken gerilim korunur: yalnızca iletkenlik sıfıra iner.
    const volts = conductance > 0 ? this.wantedVolts : this.voltsTo;
    if (volts === this.voltsTo && conductance === this.conductanceTo) return false;
    if (immediate) {
      this.voltsFrom = this.voltsTo = volts;
      this.conductanceFrom = this.conductanceTo = conductance;
      this.rampStart = this.rampEnd = time;
      return true;
    }
    const now = this.values(time, false);
    // Açık uçtan sürmeye geçişte gerilim doğrudan hedefinden başlar.
    this.voltsFrom = this.conductanceTo === 0 && time >= this.rampEnd ? volts : now.volts;
    this.conductanceFrom = this.conductanceTo === 0 && time >= this.rampEnd ? 0 : now.conductance;
    this.voltsTo = volts;
    this.conductanceTo = conductance;
    this.rampStart = time;
    this.rampEnd = time + this.transition;
    return true;
  }

  load(ctx: LoadContext): void {
    this.gmin = ctx.gmin > 0 ? ctx.gmin : 1e-12;
    const { volts, conductance: g } = this.values(ctx.time, ctx.mode === 'dc');
    const A = ctx.A;
    const h = this.h;
    A[h[0] as number] = (A[h[0] as number] as number) + g;
    A[h[1] as number] = (A[h[1] as number] as number) - g;
    A[h[2] as number] = (A[h[2] as number] as number) - g;
    A[h[3] as number] = (A[h[3] as number] as number) + g;
    const source = g * volts * ctx.sourceScale;
    ctx.b[this.ia] = (ctx.b[this.ia] as number) + source;
    ctx.b[this.ib] = (ctx.b[this.ib] as number) - source;
  }

  loadAc(ctx: AcLoadContext): void {
    const { conductance: g } = this.values(0, true);
    const A = ctx.Are;
    const h = this.h;
    A[h[0] as number] = (A[h[0] as number] as number) + g;
    A[h[1] as number] = (A[h[1] as number] as number) - g;
    A[h[2] as number] = (A[h[2] as number] as number) - g;
    A[h[3] as number] = (A[h[3] as number] as number) + g;
  }

  accept(ctx: AcceptContext): void {
    this.lastTime = ctx.time;
  }

  nextBreakpoint(time: number): number {
    return this.rampEnd > time ? this.rampEnd : Number.POSITIVE_INFINITY;
  }

  maxTimeStep(): number {
    return this.lastTime < this.rampEnd ? (this.rampEnd - this.rampStart) / 4 : Number.POSITIVE_INFINITY;
  }

  probe(x: Float64Array, time: number): ElementProbe {
    const { volts, conductance } = this.values(time, false);
    const va = x[this.ia] as number;
    const vb = this.nodes.length === 2 ? (x[this.ib] as number) : 0;
    const current = conductance * (va - vb - volts);
    return {
      currents: this.nodes.length === 2 ? [current, -current] : [current],
      power: current * (va - vb),
      quantities: { current, target: volts, resistance: 1 / conductance },
    };
  }
}

export class AnalogPortBridge extends RampedBranch implements AnalogPort {
  readonly kind = 'analog-port';
  private readonly resistance: number;

  constructor(
    id: string,
    componentId: string,
    pin: string,
    node: number,
    ground: { node: number; pin: string } | null,
    domain: PowerDomain,
    options: AnalogPortOptions,
    notify: (bridge: PortBridge) => void,
  ) {
    super(
      id,
      componentId,
      ground === null ? [node] : [node, ground.node],
      ground === null ? [pin] : [pin, ground.pin],
      domain,
      options.transition,
      false,
      notify,
    );
    this.resistance = Math.max(options.resistance ?? 50, MIN_RESISTANCE);
  }

  set(volts: number | null, ohms?: number): void {
    if (volts === null || !Number.isFinite(volts)) {
      this.request(this.wantedVolts, 0);
      return;
    }
    const resistance = ohms === undefined ? this.resistance : Math.max(ohms, MIN_RESISTANCE);
    this.request(volts, Number.isFinite(resistance) ? 1 / resistance : 0);
  }
}

export class ResistancePortBridge extends RampedBranch implements ResistancePort {
  readonly kind = 'resistance-port';

  constructor(
    id: string,
    componentId: string,
    pins: [string, string],
    nodes: [number, number],
    domain: PowerDomain,
    options: ResistancePortOptions,
    notify: (bridge: PortBridge) => void,
  ) {
    super(id, componentId, nodes, pins, domain, options.transition, options.unpowered === true, notify);
  }

  set(ohms: number): void {
    this.request(0, Number.isFinite(ohms) ? 1 / Math.max(ohms, MIN_RESISTANCE) : 0);
  }
}
