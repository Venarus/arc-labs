/**
 * Yarım köprü (push-pull) güç çıkışı: motor sürücü tümdevrelerinin (L293D, L298) bir kanalı.
 *
 * Mantık bölümü
 *   Giriş (A / IN) ve etkinleştirme (EN) bacakları mantık toprağına göre `inputThreshold` ile
 *   karşılaştırılır. Mantık beslemesi (VCC1 / VSS) `minLogicSupply` değerinin altındaysa çıkış
 *   kapalıdır. Durum ayrıktır: 'high' (EN = H, A = H), 'low' (EN = H, A = L), 'off' (EN = L ya da
 *   besleme yok) - veri sayfalarındaki işlev tablosu.
 *
 * Çıkış katı (tek yönlü; kaynak akım çekemez, batan katman akım veremez)
 *   I_kaynak = w_H · softplus(V_VS − V_OUT − V0_H) / R_H        (VS → OUT)
 *   I_batan  = w_L · softplus(V_OUT − V_SINK − V0_L) / R_L      (OUT → SINK)
 *   softplus(u) = s · ln(1 + e^(u/s)), s = 5 mV: dirsekteki keskin köşeyi Newton için yumuşatır.
 *   Doyma gerilimi dolayısıyla V0 + R·I'dır (iki noktalı veri sayfası değerlerinden ya da tek test
 *   noktasından türetilir; bkz. modeller).
 *   w_H, w_L ∈ [0, 1] durum ağırlıklarıdır; durum değişince `transitionTime` boyunca doğrusal
 *   rampayla değişir (DC çözümünde anında).
 *
 * Besleme akımları
 *   Mantık beslemesinden ve güç beslemesinden toprağa, durumun ağırlıklarıyla karıştırılmış
 *   durgun akımlar akar (veri sayfasının "bütün çıkışlar yüksek / alçak / kapalı" değerlerinin
 *   kanal başına payı). tanh(V) ile yumuşatılır: beslemesiz bir parçadan akım akmaz.
 *
 * Bu eleman çıkış kenetleme diyotlarını içermez; L293D modeli onları ayrı diyot elemanları olarak
 * ekler (L298'de diyotlar dışarıdadır).
 */

import type {
  AcLoadContext,
  AcceptContext,
  AnalogElement,
  ElementProbe,
  EventContext,
  LoadContext,
  SetupContext,
  TransientInitContext,
} from '../../solver/circuit.ts';
import { TerminalStamp } from './stamping.ts';

/** Uç sırası: [IN, EN, OUT, VS, SINK, GND, VL]. */
export const HB_IN = 0;
export const HB_EN = 1;
export const HB_OUT = 2;
export const HB_VS = 3;
export const HB_SINK = 4;
export const HB_GND = 5;
export const HB_VL = 6;

export type HalfBridgeState = 'high' | 'low' | 'off';

export interface HalfBridgeQuiescent {
  high: number;
  low: number;
  off: number;
}

export interface HalfBridgeParameters {
  /** Giriş ve etkinleştirme eşiği (V, mantık toprağına göre). */
  inputThreshold: number;
  /** Çıkışın çalıştığı en küçük mantık beslemesi (V). */
  minLogicSupply: number;
  /** Kaynak (üst) katın doyma gerilimi sabit kısmı V0_H (V). */
  sourceDrop: number;
  /** Kaynak katın seri direnci R_H (Ω). */
  sourceResistance: number;
  /** Batan (alt) katın doyma gerilimi sabit kısmı V0_L (V). */
  sinkDrop: number;
  /** Batan katın seri direnci R_L (Ω). */
  sinkResistance: number;
  /** Durum geçişinin süresi (s); 0 ise anlık. */
  transitionTime: number;
  /** Mantık beslemesinden toprağa akan kanal başı durgun akım (A). */
  logicCurrent: HalfBridgeQuiescent;
  /** Güç beslemesinden toprağa akan kanal başı durgun akım (A). */
  supplyCurrent: HalfBridgeQuiescent;
}

const SMOOTHING = 0.005;

/** softplus ve türevi (sayısal taşmaya karşı). */
function softplus(u: number): { value: number; slope: number } {
  const x = u / SMOOTHING;
  if (x > 40) return { value: u, slope: 1 };
  if (x < -40) return { value: SMOOTHING * Math.exp(x), slope: Math.exp(x) };
  const e = Math.exp(x);
  return { value: SMOOTHING * Math.log1p(e), slope: e / (1 + e) };
}

function weights(state: HalfBridgeState): [number, number] {
  return state === 'high' ? [1, 0] : state === 'low' ? [0, 1] : [0, 0];
}

export class HalfBridgeOutput implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'half-bridge';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = true;
  readonly dcPairs: readonly (readonly [number, number])[] = [
    [HB_OUT, HB_VS],
    [HB_OUT, HB_SINK],
    [HB_VS, HB_GND],
    [HB_VL, HB_GND],
  ];
  readonly parameters: HalfBridgeParameters;
  state: HalfBridgeState = 'off';

  private readonly stamp = new TerminalStamp(7);
  private fromH = 0;
  private fromL = 0;
  private toH = 0;
  private toL = 0;
  private rampStart = 0;
  private rampEnd = 0;
  private lastTime = 0;

  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: HalfBridgeParameters) {
    if (nodes.length !== 7) throw new RangeError(`'${id}': yarım köprü yedi düğüm gerektirir.`);
    const p = parameters;
    for (const [name, value] of Object.entries({ ...p, logicCurrent: 0, supplyCurrent: 0 })) {
      if (typeof value === 'number' && (!Number.isFinite(value) || value < 0)) throw new RangeError(`'${id}': ${name} negatif olmayan sonlu bir sayı olmalı.`);
    }
    if (!(p.sourceResistance > 0) || !(p.sinkResistance > 0)) throw new RangeError(`'${id}': çıkış katı dirençleri pozitif olmalı.`);
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes.slice();
    this.pins = pins.slice();
    this.parameters = { ...p, logicCurrent: { ...p.logicCurrent }, supplyCurrent: { ...p.supplyCurrent } };
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupNodes(ctx, this.nodes);
  }

  /** Çözümün gerektirdiği durum (veri sayfasının işlev tablosu). */
  decide(x: Float64Array): HalfBridgeState {
    const s = this.stamp;
    const ground = s.value(x, HB_GND);
    if (s.value(x, HB_VL) - ground < this.parameters.minLogicSupply) return 'off';
    if (s.value(x, HB_EN) - ground <= this.parameters.inputThreshold) return 'off';
    return s.value(x, HB_IN) - ground > this.parameters.inputThreshold ? 'high' : 'low';
  }

  /** t anındaki [w_H, w_L]. */
  private levels(time: number, settled: boolean): [number, number] {
    if (settled || time >= this.rampEnd) return [this.toH, this.toL];
    if (time <= this.rampStart) return [this.fromH, this.fromL];
    const k = (time - this.rampStart) / (this.rampEnd - this.rampStart);
    return [this.fromH + (this.toH - this.fromH) * k, this.fromL + (this.toL - this.fromL) * k];
  }

  private setState(next: HalfBridgeState, time: number, immediate: boolean): void {
    const [h, l] = this.levels(time, false);
    this.state = next;
    [this.toH, this.toL] = weights(next);
    if (immediate || this.parameters.transitionTime === 0) {
      this.fromH = this.toH;
      this.fromL = this.toL;
      this.rampStart = this.rampEnd = time;
    } else {
      this.fromH = h;
      this.fromL = l;
      this.rampStart = time;
      this.rampEnd = time + this.parameters.transitionTime;
    }
  }

  private fill(x: Float64Array, wH: number, wL: number, gmin: number): { source: number; sink: number } {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const out = s.value(x, HB_OUT);
    const supply = s.value(x, HB_VS);
    const sinkNode = s.value(x, HB_SINK);
    const ground = s.value(x, HB_GND);
    const logic = s.value(x, HB_VL);

    // Kaynak katı: VS → OUT
    let source = 0;
    if (wH > 0) {
      const { value, slope } = softplus(supply - out - p.sourceDrop);
      source = (wH * value) / p.sourceResistance;
      const g = (wH * slope) / p.sourceResistance;
      s.addF(HB_VS, source);
      s.addF(HB_OUT, -source);
      s.addJ(HB_VS, HB_VS, g);
      s.addJ(HB_VS, HB_OUT, -g);
      s.addJ(HB_OUT, HB_VS, -g);
      s.addJ(HB_OUT, HB_OUT, g);
    }
    // Batan kat: OUT → SINK
    let sink = 0;
    if (wL > 0) {
      const { value, slope } = softplus(out - sinkNode - p.sinkDrop);
      sink = (wL * value) / p.sinkResistance;
      const g = (wL * slope) / p.sinkResistance;
      s.addF(HB_OUT, sink);
      s.addF(HB_SINK, -sink);
      s.addJ(HB_OUT, HB_OUT, g);
      s.addJ(HB_OUT, HB_SINK, -g);
      s.addJ(HB_SINK, HB_OUT, -g);
      s.addJ(HB_SINK, HB_SINK, g);
    }
    // Kapalı çıkışın sızıntısı yalnızca sayısal amaçlıdır (çözücünün gmin değeri).
    if (gmin > 0) s.addConductance(HB_OUT, HB_SINK, gmin, out, sinkNode);

    // Durgun akımlar: ağırlıklarla karıştırılır, tanh ile yumuşatılır.
    const wOff = Math.max(0, 1 - wH - wL);
    const quiescent = (q: { high: number; low: number; off: number }): number => wH * q.high + wL * q.low + wOff * q.off;
    const addQuiescent = (row: number, current: number, span: number): void => {
      if (current <= 0) return;
      const t = Math.tanh(span);
      const g = current * (1 - t * t);
      s.addF(row, current * t);
      s.addF(HB_GND, -current * t);
      s.addJ(row, row, g);
      s.addJ(row, HB_GND, -g);
      s.addJ(HB_GND, row, -g);
      s.addJ(HB_GND, HB_GND, g);
    };
    addQuiescent(HB_VL, quiescent(p.logicCurrent), logic - ground);
    addQuiescent(HB_VS, quiescent(p.supplyCurrent), supply - ground);
    return { source, sink };
  }

  load(ctx: LoadContext): void {
    const [wH, wL] = this.levels(ctx.time, ctx.mode === 'dc');
    this.fill(ctx.x, wH, wL, ctx.gmin > 0 ? ctx.gmin : 1e-12);
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp.stampAcReal(ctx);
  }

  initTransient(_ctx: TransientInitContext): void {
    this.fromH = this.toH;
    this.fromL = this.toL;
    this.rampStart = this.rampEnd = 0;
    this.lastTime = 0;
  }

  dcStateUpdate(x: Float64Array): boolean {
    const next = this.decide(x);
    if (next === this.state) return false;
    this.setState(next, 0, true);
    return true;
  }

  /** Eşik geçişinin adımın hangi kesrinde olduğu (durum değişmiyorsa > 1). */
  checkEvent(ctx: EventContext): number {
    if (this.decide(ctx.x) === this.state) return 2;
    const s = this.stamp;
    const p = this.parameters;
    const margins = (x: Float64Array): number[] => {
      const ground = s.value(x, HB_GND);
      return [s.value(x, HB_IN) - ground - p.inputThreshold, s.value(x, HB_EN) - ground - p.inputThreshold, s.value(x, HB_VL) - ground - p.minLogicSupply];
    };
    const before = margins(ctx.xPrevious);
    const after = margins(ctx.x);
    let fraction = 2;
    for (let k = 0; k < before.length; k++) {
      const a = before[k] as number;
      const b = after[k] as number;
      if (a === b || Math.sign(a) === Math.sign(b)) continue;
      const candidate = a / (a - b);
      if (candidate < fraction) fraction = candidate;
    }
    if (fraction > 1) return 1;
    return fraction <= 0 ? 1e-3 : fraction;
  }

  accept(ctx: AcceptContext): void {
    this.lastTime = ctx.time;
  }

  /** Durum geçişi, nokta kaydedildikten sonra (kayıt, çözümün ait olduğu durumla yapılır). */
  commit(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const next = this.decide(ctx.x);
    if (next !== this.state) {
      this.setState(next, ctx.time, false);
      ctx.discontinuity = true;
    }
  }

  nextBreakpoint(time: number): number {
    return this.rampEnd > time ? this.rampEnd : Number.POSITIVE_INFINITY;
  }

  maxTimeStep(): number {
    return this.lastTime < this.rampEnd ? (this.rampEnd - this.rampStart) / 4 : Number.POSITIVE_INFINITY;
  }

  probe(x: Float64Array, time: number): ElementProbe {
    const [wH, wL] = this.levels(time, false);
    const { source, sink } = this.fill(x, wH, wL, 1e-12);
    const s = this.stamp;
    const currents: number[] = [];
    let power = 0;
    for (let k = 0; k < 7; k++) {
      const current = s.f[k] as number;
      currents.push(current);
      power += current * s.value(x, k);
    }
    const state = this.state === 'high' ? 1 : this.state === 'low' ? -1 : 0;
    return { currents, power, quantities: { state, sourceCurrent: source, sinkCurrent: sink, outputCurrent: source - sink, highLevel: wH, lowLevel: wL } };
  }
}
