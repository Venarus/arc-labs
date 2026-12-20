/**
 * Bağımsız ve bağımlı kaynaklar.
 *
 * İşaret gelenekleri
 * - Gerilim kaynağı dal akımı: artı uçtan kaynağın İÇİNE doğru pozitif
 *   (SPICE geleneği). Yük besleyen kaynakta dal akımı negatiftir.
 * - Akım kaynağı: I > 0 iken akım `pos` ucundan dış devreye ÇIKAR.
 */

import type {
  AcLoadContext,
  AnalogElement,
  ElementProbe,
  LoadContext,
  SetupContext,
} from '../../solver/circuit.ts';
import { evaluateWaveform, nextWaveformBreakpoint, normalizeWaveform, waveformMaxStep } from './waveform.ts';
import type { WaveformSpec } from './waveform.ts';

export interface SourceOptions {
  waveform: WaveformSpec;
  /** AC küçük sinyal genliği (tepe). */
  acMagnitude?: number;
  /** AC fazı (derece). */
  acPhaseDeg?: number;
  /** Seri iç direnç (Ω); yalnızca gerilim kaynağı. */
  seriesResistance?: number;
}

export class VoltageSource implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'voltage-source';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 1;
  branchIndex = -1;
  readonly nonlinear = false;
  waveform: WaveformSpec;
  acMagnitude: number;
  acPhaseDeg: number;
  seriesResistance: number;
  /** Çıkış etkin mi (devre dışı kaynak 0 V üretir). */
  enabled = true;

  private ip = 0;
  private in = 0;
  private ibr = 0;
  private hpr = 0;
  private hnr = 0;
  private hrp = 0;
  private hrn = 0;
  private hrr = 0;

  constructor(
    id: string,
    componentId: string,
    nodePositive: number,
    nodeNegative: number,
    options: SourceOptions,
    pins: (string | null)[] = [null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodePositive, nodeNegative];
    this.pins = pins;
    this.waveform = normalizeWaveform(options.waveform);
    this.acMagnitude = options.acMagnitude ?? 0;
    this.acPhaseDeg = options.acPhaseDeg ?? 0;
    this.seriesResistance = options.seriesResistance ?? 0;
    if (!(this.seriesResistance >= 0) || !Number.isFinite(this.seriesResistance)) {
      throw new RangeError(`'${id}': iç direnç negatif olamaz.`);
    }
  }

  setup(ctx: SetupContext): void {
    this.ip = ctx.eq(this.nodes[0] as number);
    this.in = ctx.eq(this.nodes[1] as number);
    this.ibr = this.branchIndex;
    this.hpr = ctx.entry(this.ip, this.ibr);
    this.hnr = ctx.entry(this.in, this.ibr);
    this.hrp = ctx.entry(this.ibr, this.ip);
    this.hrn = ctx.entry(this.ibr, this.in);
    this.hrr = ctx.entry(this.ibr, this.ibr);
  }

  sourceValueAt(time: number): number {
    return this.enabled ? evaluateWaveform(this.waveform, time) : 0;
  }

  setSourceValue(value: number): void {
    this.waveform = { type: 'dc', value };
  }

  /** İç direnci olmayan kaynak ideal gerilim kısıtıdır. */
  voltageConstraint(): readonly [number, number, number] | null {
    if (this.seriesResistance > 0) return null;
    return [this.nodes[0] as number, this.nodes[1] as number, this.sourceValueAt(0)];
  }

  private stampTopology(A: Float64Array): void {
    A[this.hpr] = (A[this.hpr] as number) + 1;
    A[this.hnr] = (A[this.hnr] as number) - 1;
    A[this.hrp] = (A[this.hrp] as number) + 1;
    A[this.hrn] = (A[this.hrn] as number) - 1;
    if (this.seriesResistance > 0) A[this.hrr] = (A[this.hrr] as number) - this.seriesResistance;
  }

  load(ctx: LoadContext): void {
    this.stampTopology(ctx.A);
    // Dal: v+ − v− − Rs·i = V
    const value = ctx.mode === 'dc' ? this.sourceValueAt(0) * ctx.sourceScale : this.sourceValueAt(ctx.time);
    ctx.b[this.ibr] = (ctx.b[this.ibr] as number) + value;
  }

  loadAc(ctx: AcLoadContext): void {
    this.stampTopology(ctx.Are);
    if (this.acMagnitude !== 0 && this.enabled) {
      const phase = (this.acPhaseDeg * Math.PI) / 180;
      ctx.bre[this.ibr] = (ctx.bre[this.ibr] as number) + this.acMagnitude * Math.cos(phase);
      ctx.bim[this.ibr] = (ctx.bim[this.ibr] as number) + this.acMagnitude * Math.sin(phase);
    }
  }

  nextBreakpoint(time: number): number {
    return nextWaveformBreakpoint(this.waveform, time);
  }

  maxTimeStep(): number {
    return waveformMaxStep(this.waveform);
  }

  probe(x: Float64Array): ElementProbe {
    const voltage = (x[this.ip] as number) - (x[this.in] as number);
    const current = x[this.ibr] as number;
    return {
      currents: [current, -current],
      power: voltage * current,
      quantities: { voltage, current: -current },
    };
  }
}

export class CurrentSource implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'current-source';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  /** Akım kaynağı düğüm gerilimini tanımlamaz. */
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  waveform: WaveformSpec;
  acMagnitude: number;
  acPhaseDeg: number;
  enabled = true;

  private ip = 0;
  private in = 0;

  constructor(
    id: string,
    componentId: string,
    nodePositive: number,
    nodeNegative: number,
    options: SourceOptions,
    pins: (string | null)[] = [null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [nodePositive, nodeNegative];
    this.pins = pins;
    this.waveform = normalizeWaveform(options.waveform);
    this.acMagnitude = options.acMagnitude ?? 0;
    this.acPhaseDeg = options.acPhaseDeg ?? 0;
  }

  setup(ctx: SetupContext): void {
    this.ip = ctx.eq(this.nodes[0] as number);
    this.in = ctx.eq(this.nodes[1] as number);
  }

  sourceValueAt(time: number): number {
    return this.enabled ? evaluateWaveform(this.waveform, time) : 0;
  }

  setSourceValue(value: number): void {
    this.waveform = { type: 'dc', value };
  }

  load(ctx: LoadContext): void {
    const value = ctx.mode === 'dc' ? this.sourceValueAt(0) * ctx.sourceScale : this.sourceValueAt(ctx.time);
    // Akım pos düğümüne enjekte edilir, neg düğümünden çekilir.
    ctx.b[this.ip] = (ctx.b[this.ip] as number) + value;
    ctx.b[this.in] = (ctx.b[this.in] as number) - value;
  }

  loadAc(ctx: AcLoadContext): void {
    if (this.acMagnitude === 0 || !this.enabled) return;
    const phase = (this.acPhaseDeg * Math.PI) / 180;
    const re = this.acMagnitude * Math.cos(phase);
    const im = this.acMagnitude * Math.sin(phase);
    ctx.bre[this.ip] = (ctx.bre[this.ip] as number) + re;
    ctx.bre[this.in] = (ctx.bre[this.in] as number) - re;
    ctx.bim[this.ip] = (ctx.bim[this.ip] as number) + im;
    ctx.bim[this.in] = (ctx.bim[this.in] as number) - im;
  }

  nextBreakpoint(time: number): number {
    return nextWaveformBreakpoint(this.waveform, time);
  }

  maxTimeStep(): number {
    return waveformMaxStep(this.waveform);
  }

  probe(x: Float64Array, time: number): ElementProbe {
    const value = this.sourceValueAt(time);
    const voltage = (x[this.ip] as number) - (x[this.in] as number);
    return { currents: [-value, value], power: -voltage * value, quantities: { voltage, current: value } };
  }
}

/** Gerilim kontrollü gerilim kaynağı: v(op) − v(on) = kazanç · (v(cp) − v(cn)). */
export class Vcvs implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'vcvs';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 1;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [[0, 1]];
  gain: number;

  private iop = 0;
  private ion = 0;
  private ibr = 0;
  private hpr = 0;
  private hnr = 0;
  private hrp = 0;
  private hrn = 0;
  private hrcp = 0;
  private hrcn = 0;

  constructor(
    id: string,
    componentId: string,
    outPositive: number,
    outNegative: number,
    controlPositive: number,
    controlNegative: number,
    gain: number,
    pins: (string | null)[] = [null, null, null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [outPositive, outNegative, controlPositive, controlNegative];
    this.pins = pins;
    this.gain = gain;
  }

  setup(ctx: SetupContext): void {
    this.iop = ctx.eq(this.nodes[0] as number);
    this.ion = ctx.eq(this.nodes[1] as number);
    const icp = ctx.eq(this.nodes[2] as number);
    const icn = ctx.eq(this.nodes[3] as number);
    this.ibr = this.branchIndex;
    this.hpr = ctx.entry(this.iop, this.ibr);
    this.hnr = ctx.entry(this.ion, this.ibr);
    this.hrp = ctx.entry(this.ibr, this.iop);
    this.hrn = ctx.entry(this.ibr, this.ion);
    this.hrcp = ctx.entry(this.ibr, icp);
    this.hrcn = ctx.entry(this.ibr, icn);
  }

  private stamp(A: Float64Array): void {
    A[this.hpr] = (A[this.hpr] as number) + 1;
    A[this.hnr] = (A[this.hnr] as number) - 1;
    A[this.hrp] = (A[this.hrp] as number) + 1;
    A[this.hrn] = (A[this.hrn] as number) - 1;
    A[this.hrcp] = (A[this.hrcp] as number) - this.gain;
    A[this.hrcn] = (A[this.hrcn] as number) + this.gain;
  }

  load(ctx: LoadContext): void {
    this.stamp(ctx.A);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp(ctx.Are);
  }

  probe(x: Float64Array): ElementProbe {
    const voltage = (x[this.iop] as number) - (x[this.ion] as number);
    const current = x[this.ibr] as number;
    return { currents: [current, -current, 0, 0], power: voltage * current, quantities: { voltage, current: -current } };
  }
}

/** Gerilim kontrollü akım kaynağı: i = gm·(v(cp) − v(cn)), op ucundan kaynağın içinden on ucuna akar. */
export class Vccs implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'vccs';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  transconductance: number;

  private iop = 0;
  private ion = 0;
  private icp = 0;
  private icn = 0;
  private hpp = 0;
  private hpn = 0;
  private hnp = 0;
  private hnn = 0;

  constructor(
    id: string,
    componentId: string,
    outPositive: number,
    outNegative: number,
    controlPositive: number,
    controlNegative: number,
    transconductance: number,
    pins: (string | null)[] = [null, null, null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [outPositive, outNegative, controlPositive, controlNegative];
    this.pins = pins;
    this.transconductance = transconductance;
  }

  setup(ctx: SetupContext): void {
    this.iop = ctx.eq(this.nodes[0] as number);
    this.ion = ctx.eq(this.nodes[1] as number);
    this.icp = ctx.eq(this.nodes[2] as number);
    this.icn = ctx.eq(this.nodes[3] as number);
    this.hpp = ctx.entry(this.iop, this.icp);
    this.hpn = ctx.entry(this.iop, this.icn);
    this.hnp = ctx.entry(this.ion, this.icp);
    this.hnn = ctx.entry(this.ion, this.icn);
  }

  private stamp(A: Float64Array): void {
    const gm = this.transconductance;
    A[this.hpp] = (A[this.hpp] as number) + gm;
    A[this.hpn] = (A[this.hpn] as number) - gm;
    A[this.hnp] = (A[this.hnp] as number) - gm;
    A[this.hnn] = (A[this.hnn] as number) + gm;
  }

  load(ctx: LoadContext): void {
    this.stamp(ctx.A);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp(ctx.Are);
  }

  probe(x: Float64Array): ElementProbe {
    const control = (x[this.icp] as number) - (x[this.icn] as number);
    const current = this.transconductance * control;
    const voltage = (x[this.iop] as number) - (x[this.ion] as number);
    return { currents: [current, -current, 0, 0], power: voltage * current, quantities: { voltage, current } };
  }
}

/** Akım kontrollü akım kaynağı: i = kazanç · i(kontrol dalı). */
export class Cccs implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'cccs';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  gain: number;
  /** Kontrol akımını taşıyan gerilim kaynağı bileşeninin kimliği. */
  readonly controlComponentId: string;

  private iop = 0;
  private ion = 0;
  private icontrol = -1;
  private hpc = 0;
  private hnc = 0;

  constructor(
    id: string,
    componentId: string,
    outPositive: number,
    outNegative: number,
    controlComponentId: string,
    gain: number,
    pins: (string | null)[] = [null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [outPositive, outNegative];
    this.pins = pins;
    this.controlComponentId = controlComponentId;
    this.gain = gain;
  }

  setup(ctx: SetupContext): void {
    this.iop = ctx.eq(this.nodes[0] as number);
    this.ion = ctx.eq(this.nodes[1] as number);
    this.icontrol = ctx.branchOfComponent(this.controlComponentId);
    if (this.icontrol < 0) {
      throw new Error(`'${this.id}': kontrol kaynağı '${this.controlComponentId}' bir dal akımına sahip değil.`);
    }
    this.hpc = ctx.entry(this.iop, this.icontrol);
    this.hnc = ctx.entry(this.ion, this.icontrol);
  }

  private stamp(A: Float64Array): void {
    A[this.hpc] = (A[this.hpc] as number) + this.gain;
    A[this.hnc] = (A[this.hnc] as number) - this.gain;
  }

  load(ctx: LoadContext): void {
    this.stamp(ctx.A);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp(ctx.Are);
  }

  probe(x: Float64Array): ElementProbe {
    const current = this.gain * (x[this.icontrol] as number);
    const voltage = (x[this.iop] as number) - (x[this.ion] as number);
    return { currents: [current, -current], power: voltage * current, quantities: { voltage, current } };
  }
}

/** Akım kontrollü gerilim kaynağı: v(op) − v(on) = r · i(kontrol dalı). */
export class Ccvs implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'ccvs';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 1;
  branchIndex = -1;
  readonly nonlinear = false;
  transresistance: number;
  readonly controlComponentId: string;

  private iop = 0;
  private ion = 0;
  private ibr = 0;
  private hpr = 0;
  private hnr = 0;
  private hrp = 0;
  private hrn = 0;
  private hrc = 0;

  constructor(
    id: string,
    componentId: string,
    outPositive: number,
    outNegative: number,
    controlComponentId: string,
    transresistance: number,
    pins: (string | null)[] = [null, null],
  ) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [outPositive, outNegative];
    this.pins = pins;
    this.controlComponentId = controlComponentId;
    this.transresistance = transresistance;
  }

  setup(ctx: SetupContext): void {
    this.iop = ctx.eq(this.nodes[0] as number);
    this.ion = ctx.eq(this.nodes[1] as number);
    this.ibr = this.branchIndex;
    const control = ctx.branchOfComponent(this.controlComponentId);
    if (control < 0) {
      throw new Error(`'${this.id}': kontrol kaynağı '${this.controlComponentId}' bir dal akımına sahip değil.`);
    }
    this.hpr = ctx.entry(this.iop, this.ibr);
    this.hnr = ctx.entry(this.ion, this.ibr);
    this.hrp = ctx.entry(this.ibr, this.iop);
    this.hrn = ctx.entry(this.ibr, this.ion);
    this.hrc = ctx.entry(this.ibr, control);
  }

  private stamp(A: Float64Array): void {
    A[this.hpr] = (A[this.hpr] as number) + 1;
    A[this.hnr] = (A[this.hnr] as number) - 1;
    A[this.hrp] = (A[this.hrp] as number) + 1;
    A[this.hrn] = (A[this.hrn] as number) - 1;
    A[this.hrc] = (A[this.hrc] as number) - this.transresistance;
  }

  load(ctx: LoadContext): void {
    this.stamp(ctx.A);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp(ctx.Are);
  }

  probe(x: Float64Array): ElementProbe {
    const voltage = (x[this.iop] as number) - (x[this.ion] as number);
    const current = x[this.ibr] as number;
    return { currents: [current, -current], power: voltage * current, quantities: { voltage, current: -current } };
  }
}
