/**
 * Karma (sürekli + ayrık durumlu) elemanlar: 555 zamanlayıcı ve röle.
 *
 * Ayrık durum değişiklikleri zaman adımı içinde konumlanır (`checkEvent`),
 * kabul edilen adımda uygulanır (`accept`) ve tümlev yeniden başlatılır. DC
 * çalışma noktasında durum `dcStateUpdate` ile tutarlı hale getirilir; kararlı
 * durumu olmayan devreler (osilatör) uyarı ile bildirilir.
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

/* ------------------------------------------------------------------ */
/* 555 zamanlayıcı                                                       */
/* ------------------------------------------------------------------ */

export interface Timer555Parameters {
  /** İç bölücü direnci (her biri; Ω). */
  dividerResistance: number;
  /** Çıkış direnci (Ω). */
  outputResistance: number;
  /** Yüksek çıkışta VCC'ye göre düşüm (V) ve alçak çıkış gerilimi (V). */
  outputHighDrop: number;
  outputLowVoltage: number;
  /** Boşaltma transistörü iletim direnci (Ω). */
  dischargeResistance: number;
  /** Çıkış ve boşaltma geçiş süresi (s). */
  transitionTime: number;
  /** RESET eşiği (V). */
  resetThreshold: number;
  /** Bölücü dışındaki durgun besleme akımı (A). */
  quiescentCurrent: number;
}

export const DEFAULT_TIMER555_PARAMETERS: Readonly<Timer555Parameters> = Object.freeze({
  dividerResistance: 5000,
  outputResistance: 10,
  outputHighDrop: 1.4,
  outputLowVoltage: 0.1,
  dischargeResistance: 10,
  transitionTime: 100e-9,
  resetThreshold: 0.7,
  quiescentCurrent: 0,
});

const T_GND = 0;
const T_TRIG = 1;
const T_OUT = 2;
const T_RESET = 3;
const T_CTRL = 4;
const T_THR = 5;
const T_DIS = 6;
const T_VCC = 7;

/**
 * 555 zamanlayıcı davranış modeli: 5 kΩ–5 kΩ–5 kΩ bölücü, eşik ve tetik
 * karşılaştırıcıları (ideal, gecikmesiz), SR tutucu (tetik baskın), RESET,
 * raylara referanslı çıkış katı ve açık toplayıcı boşaltma transistörü.
 */
export class Timer555 implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'timer-555';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = true;
  readonly dcPairs: readonly (readonly [number, number])[] = [
    [T_VCC, T_CTRL],
    [T_CTRL, T_GND],
    [T_OUT, T_VCC],
    [T_OUT, T_GND],
    [T_DIS, T_GND],
  ];
  readonly parameters: Timer555Parameters;
  /** Tutucu durumu: true = çıkış yüksek, boşaltma kapalı. */
  latch = false;

  private readonly stamp = new TerminalStamp(8);
  private readonly resetConnected: boolean;
  private levelFrom = 0;
  private levelTo = 0;
  private rampStart = 0;
  private rampEnd = 0;
  private lastTime = 0;

  /** `nodes`: [GND, TRIG, OUT, RESET, CTRL, THR, DIS, VCC]. */
  constructor(
    id: string,
    componentId: string,
    nodes: readonly number[],
    pins: readonly (string | null)[],
    parameters: Partial<Timer555Parameters>,
    resetConnected: boolean,
  ) {
    if (nodes.length !== 8) throw new RangeError(`'${id}': 555 sekiz düğüm gerektirir.`);
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes.slice();
    this.pins = pins.slice();
    this.parameters = { ...DEFAULT_TIMER555_PARAMETERS, ...parameters };
    this.resetConnected = resetConnected;
    const p = this.parameters;
    for (const [name, value] of Object.entries(p)) {
      if (!Number.isFinite(value) || value < 0) throw new RangeError(`'${id}': ${name} negatif olmayan sonlu bir sayı olmalı.`);
    }
    if (!(p.dividerResistance > 0) || !(p.outputResistance > 0) || !(p.dischargeResistance > 0)) {
      throw new RangeError(`'${id}': dirençler pozitif olmalı.`);
    }
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupNodes(ctx, this.nodes);
  }

  /** Çözümdeki koşullara göre tutucunun olması gereken durumu. */
  private decide(x: Float64Array, current: boolean): boolean {
    const s = this.stamp;
    const ground = s.value(x, T_GND);
    const control = s.value(x, T_CTRL) - ground;
    if (this.resetConnected && s.value(x, T_RESET) - ground < this.parameters.resetThreshold) return false;
    if (s.value(x, T_TRIG) - ground < control / 2) return true; // tetik baskındır
    if (s.value(x, T_THR) - ground > control) return false;
    return current;
  }

  /** Çıkış seviye oranı (1 = yüksek). */
  private level(time: number, settled: boolean): number {
    if (settled || time >= this.rampEnd) return this.levelTo;
    if (time <= this.rampStart) return this.levelFrom;
    return this.levelFrom + ((this.levelTo - this.levelFrom) * (time - this.rampStart)) / (this.rampEnd - this.rampStart);
  }

  private setLatch(value: boolean, time: number, immediate: boolean): void {
    const from = this.level(time, false);
    this.latch = value;
    this.levelTo = value ? 1 : 0;
    if (immediate || this.parameters.transitionTime === 0) {
      this.levelFrom = this.levelTo;
      this.rampStart = this.rampEnd = time;
    } else {
      this.levelFrom = from;
      this.rampStart = time;
      this.rampEnd = time + this.parameters.transitionTime;
    }
  }

  private fill(x: Float64Array, alpha: number, gmin: number): void {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const ground = s.value(x, T_GND);
    const supply = s.value(x, T_VCC);
    const control = s.value(x, T_CTRL);
    const out = s.value(x, T_OUT);
    const discharge = s.value(x, T_DIS);
    const span = supply - ground;

    // İç bölücü: VCC –5k– CTRL –10k– GND
    s.addConductance(T_VCC, T_CTRL, 1 / p.dividerResistance, supply, control);
    s.addConductance(T_CTRL, T_GND, 1 / (2 * p.dividerResistance), control, ground);

    // Çıkış katı: V_th = α·V_yüksek + (1 − α)·V_alçak, raylara göre parçalı doğrusal
    const highFull = span - p.outputHighDrop > span / 2;
    const lowFull = p.outputLowVoltage < span / 2;
    const high = ground + (highFull ? span - p.outputHighDrop : span / 2);
    const low = ground + (lowFull ? p.outputLowVoltage : span / 2);
    const thevenin = alpha * high + (1 - alpha) * low;
    const cSupply = alpha * (highFull ? 1 : 0.5) + (1 - alpha) * (lowFull ? 0 : 0.5);
    const gOut = 1 / p.outputResistance;
    const sourced = gOut * (thevenin - out);
    const rows: [number, number][] = [
      [T_OUT, -1],
      [T_VCC, alpha],
      [T_GND, 1 - alpha],
    ];
    for (const [row, weight] of rows) {
      s.addF(row, weight * sourced);
      s.addJ(row, T_OUT, -weight * gOut);
      s.addJ(row, T_VCC, weight * gOut * cSupply);
      s.addJ(row, T_GND, weight * gOut * (1 - cSupply));
    }

    // Boşaltma transistörü: çıkış alçakken iletimde
    const gDischarge = Math.max((1 - alpha) / p.dischargeResistance, gmin);
    s.addConductance(T_DIS, T_GND, gDischarge, discharge, ground);

    if (p.quiescentCurrent > 0) {
      const t = Math.tanh(span);
      const iq = p.quiescentCurrent * t;
      const gq = p.quiescentCurrent * (1 - t * t);
      s.addF(T_VCC, iq);
      s.addF(T_GND, -iq);
      s.addJ(T_VCC, T_VCC, gq);
      s.addJ(T_VCC, T_GND, -gq);
      s.addJ(T_GND, T_VCC, -gq);
      s.addJ(T_GND, T_GND, gq);
    }
  }

  load(ctx: LoadContext): void {
    this.fill(ctx.x, this.level(ctx.time, ctx.mode === 'dc'), ctx.gmin > 0 ? ctx.gmin : 1e-12);
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp.stampAcReal(ctx);
  }

  initTransient(_ctx: TransientInitContext): void {
    this.levelFrom = this.levelTo;
    this.rampStart = this.rampEnd = 0;
    this.lastTime = 0;
  }

  dcStateUpdate(x: Float64Array): boolean {
    const next = this.decide(x, this.latch);
    if (next === this.latch) return false;
    this.setLatch(next, 0, true);
    return true;
  }

  checkEvent(ctx: EventContext): number {
    const next = this.decide(ctx.x, this.latch);
    if (next === this.latch) return 2;
    const s = this.stamp;
    const margin = (x: Float64Array, kind: 'trigger' | 'threshold' | 'reset'): number => {
      const ground = s.value(x, T_GND);
      const control = s.value(x, T_CTRL) - ground;
      if (kind === 'trigger') return s.value(x, T_TRIG) - ground - control / 2;
      if (kind === 'threshold') return s.value(x, T_THR) - ground - control;
      return s.value(x, T_RESET) - ground - this.parameters.resetThreshold;
    };
    let fraction = 2;
    const consider = (kind: 'trigger' | 'threshold' | 'reset', rising: boolean): void => {
      const before = margin(ctx.xPrevious, kind);
      const after = margin(ctx.x, kind);
      const crossed = rising ? before <= 0 && after > 0 : before >= 0 && after < 0;
      if (!crossed || after === before) return;
      const candidate = before / (before - after);
      if (candidate < fraction) fraction = candidate;
    };
    if (next) consider('trigger', false);
    else {
      consider('threshold', true);
      if (this.resetConnected) consider('reset', false);
      // Tetik koşulunun kalkmasıyla (tetik baskınlığı) eşik koşulunun etkinleşmesi
      consider('trigger', true);
    }
    if (fraction > 1) return 1;
    return fraction <= 0 ? 1e-3 : fraction;
  }

  accept(ctx: AcceptContext): void {
    this.lastTime = ctx.time;
  }

  /** Kilidin konum değiştirmesi: nokta kaydedildikten sonra (kayıt, çözümün ait olduğu durumla yapılır). */
  commit(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const next = this.decide(ctx.x, this.latch);
    if (next !== this.latch) {
      this.setLatch(next, ctx.time, false);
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
    const alpha = this.level(time, false);
    this.fill(x, alpha, 1e-12);
    const s = this.stamp;
    const currents: number[] = [];
    let power = 0;
    for (let k = 0; k < 8; k++) {
      const current = s.f[k] as number;
      currents.push(current);
      power += current * s.value(x, k);
    }
    return { currents, power, quantities: { outputLevel: alpha, dischargeOn: this.latch ? 0 : 1 } };
  }
}

/* ------------------------------------------------------------------ */
/* Röle                                                                  */
/* ------------------------------------------------------------------ */

export interface RelayParameters {
  coilResistance: number;
  coilInductance: number;
  /** Çekme ve bırakma akımları (A). */
  pickupCurrent: number;
  dropoutCurrent: number;
  /** Çekme / bırakma gecikmeleri (s). */
  operateTime: number;
  releaseTime: number;
  contactResistance: number;
  openResistance: number;
}

const R_A = 0;
const R_B = 1;
const R_COM = 2;
const R_NO = 3;
const R_NC = 4;
const R_I = 5;

/**
 * Elektromekanik röle: seri R–L bobin ve akım eşikli (histerezisli) SPDT kontak.
 * Kontak, bobin akımı çekme eşiğini aştıktan `operateTime` sonra konum değiştirir;
 * akım bırakma eşiğinin altına indikten `releaseTime` sonra geri döner.
 */
export class Relay implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'relay';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 1;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [
    [R_A, R_B],
    [R_COM, R_NO],
    [R_COM, R_NC],
  ];
  readonly parameters: RelayParameters;
  energized = false;

  private readonly stamp = new TerminalStamp(6);
  private fluxPrevious = 0;
  private voltagePrevious = 0;
  private pendingTime = Number.POSITIVE_INFINITY;

  /** `nodes`: [bobin A, bobin B, COM, NO, NC]. */
  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: RelayParameters) {
    if (nodes.length !== 5) throw new RangeError(`'${id}': röle beş düğüm gerektirir.`);
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes.slice();
    this.pins = pins.slice();
    this.parameters = parameters;
    const p = parameters;
    if (!(p.coilResistance > 0)) throw new RangeError(`'${id}': bobin direnci pozitif olmalı.`);
    if (!(p.coilInductance >= 0)) throw new RangeError(`'${id}': bobin endüktansı negatif olamaz.`);
    if (!(p.pickupCurrent > 0) || !(p.dropoutCurrent >= 0) || p.dropoutCurrent > p.pickupCurrent) {
      throw new RangeError(`'${id}': bırakma akımı çekme akımından büyük olamaz (çekme > 0).`);
    }
    if (!(p.contactResistance > 0) || !(p.openResistance > p.contactResistance)) {
      throw new RangeError(`'${id}': kontak dirençleri geçersiz.`);
    }
    if (p.operateTime < 0 || p.releaseTime < 0) throw new RangeError(`'${id}': gecikmeler negatif olamaz.`);
  }

  setup(ctx: SetupContext): void {
    const indices = this.nodes.map((node) => ctx.eq(node));
    indices.push(this.branchIndex);
    this.stamp.setupIndices(ctx, indices);
  }

  private fill(x: Float64Array, ag: number, theta: number, transient: boolean): void {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const current = s.value(x, R_I);
    const va = s.value(x, R_A);
    const vb = s.value(x, R_B);
    s.addF(R_A, current);
    s.addF(R_B, -current);
    s.addJ(R_A, R_I, 1);
    s.addJ(R_B, R_I, -1);
    let inductive = 0;
    let geq = 0;
    if (transient && p.coilInductance > 0) {
      geq = ag * p.coilInductance;
      inductive = ag * (p.coilInductance * current - this.fluxPrevious) - theta * this.voltagePrevious;
    }
    s.addF(R_I, va - vb - p.coilResistance * current - inductive);
    s.addJ(R_I, R_A, 1);
    s.addJ(R_I, R_B, -1);
    s.addJ(R_I, R_I, -p.coilResistance - geq);
    const closed = 1 / p.contactResistance;
    const open = 1 / p.openResistance;
    const common = s.value(x, R_COM);
    s.addConductance(R_COM, R_NO, this.energized ? closed : open, common, s.value(x, R_NO));
    s.addConductance(R_COM, R_NC, this.energized ? open : closed, common, s.value(x, R_NC));
  }

  load(ctx: LoadContext): void {
    this.fill(ctx.x, ctx.ag, ctx.theta, ctx.mode === 'tran');
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.fill(new Float64Array(ctx.bre.length), 0, 0, false);
    this.stamp.stampAcReal(ctx);
    this.stamp.addAcImag(ctx, R_I, R_I, -ctx.omega * this.parameters.coilInductance);
  }

  private coilCurrent(x: Float64Array): number {
    return Math.abs(x[this.branchIndex] as number);
  }

  /** Bobin akımına göre kontağın olması gereken konum. */
  private target(current: number): boolean {
    if (current >= this.parameters.pickupCurrent) return true;
    if (current <= this.parameters.dropoutCurrent) return false;
    return this.energized;
  }

  initTransient(ctx: TransientInitContext): void {
    const current = ctx.useInitialConditions ? 0 : (ctx.x[this.branchIndex] as number);
    this.fluxPrevious = this.parameters.coilInductance * current;
    this.voltagePrevious = 0;
    this.pendingTime = Number.POSITIVE_INFINITY;
  }

  dcStateUpdate(x: Float64Array): boolean {
    const next = this.target(this.coilCurrent(x));
    if (next === this.energized) return false;
    this.energized = next;
    return true;
  }

  checkEvent(ctx: EventContext): number {
    if (Number.isFinite(this.pendingTime)) return 2;
    const after = this.coilCurrent(ctx.x);
    if (this.target(after) === this.energized) return 2;
    const before = this.coilCurrent(ctx.xPrevious);
    const threshold = this.energized ? this.parameters.dropoutCurrent : this.parameters.pickupCurrent;
    if (after === before) return 1;
    const fraction = (threshold - before) / (after - before);
    return fraction <= 0 ? 1e-3 : fraction > 1 ? 1 : fraction;
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const p = this.parameters;
    const current = ctx.x[this.branchIndex] as number;
    if (p.coilInductance > 0) {
      const flux = p.coilInductance * current;
      const voltage = ctx.ag * (flux - this.fluxPrevious) - ctx.theta * this.voltagePrevious;
      this.fluxPrevious = flux;
      this.voltagePrevious = voltage;
    }
  }

  /** Kontağın konum değiştirmesi: nokta kaydedildikten sonra (kayıttaki kontak akımı eski konuma aittir). */
  commit(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const p = this.parameters;
    const current = ctx.x[this.branchIndex] as number;
    const wanted = this.target(Math.abs(current));
    if (Number.isFinite(this.pendingTime)) {
      if (wanted === this.energized) {
        this.pendingTime = Number.POSITIVE_INFINITY; // koşul ortadan kalktı
      } else if (ctx.time >= this.pendingTime * (1 - 1e-12)) {
        this.energized = wanted;
        this.pendingTime = Number.POSITIVE_INFINITY;
        ctx.discontinuity = true;
      }
      return;
    }
    if (wanted === this.energized) return;
    const delay = wanted ? p.operateTime : p.releaseTime;
    if (delay > 0) {
      this.pendingTime = ctx.time + delay;
      ctx.discontinuity = true; // kırılma noktası listesi yenilensin
    } else {
      this.energized = wanted;
      ctx.discontinuity = true;
    }
  }

  nextBreakpoint(time: number): number {
    return this.pendingTime > time ? this.pendingTime : Number.POSITIVE_INFINITY;
  }

  probe(x: Float64Array): ElementProbe {
    this.fill(x, 0, 0, false);
    const s = this.stamp;
    const currents: number[] = [];
    let power = 0;
    for (let k = 0; k < 5; k++) {
      const current = s.f[k] as number;
      currents.push(current);
      power += current * s.value(x, k);
    }
    return { currents, power, quantities: { coilCurrent: x[this.branchIndex] as number } };
  }
}
