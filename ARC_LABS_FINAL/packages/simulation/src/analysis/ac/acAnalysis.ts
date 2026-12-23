/**
 * AC küçük sinyal frekans analizi.
 *
 * Yöntem: önce DC çalışma noktası bulunur; doğrusal olmayan elemanlar bu
 * noktada doğrusallaştırılır (küçük sinyal iletkenlikleri ve kapasiteleri) ve
 * her frekansta karmaşık MNA sistemi (G + jωC)·X = B çözülür.
 *
 * Bu analiz DOĞRUSALLAŞTIRILMIŞ küçük sinyal yanıtıdır: kırpma, doyma, harmonik
 * bozulma gibi büyük sinyal etkilerini göstermez. Bunlar için geçici durum
 * (zaman bölgesi) analizi kullanılmalıdır.
 */

import type { DiagnosticCollector } from '../../diagnostics/collector.ts';
import { magnitudeToDb, unwrapPhaseDeg } from '../../math/complex.ts';
import type { CompiledCircuit } from '../../netlist/builder.ts';
import type {
  AcAnalysisSpec,
  ConvergenceInfo,
  FrequencyResponse,
  FrequencySignal,
  NumericalOptions,
  ProbeRequest,
  ResonanceInfo,
  SimulationLimits,
} from '../../shared/types.ts';
import type { AnalogSystem } from '../../solver/analogSystem.ts';
import type { AcLoadContext, AnalogElement } from '../../solver/circuit.ts';
import type { ComplexLinearSystem } from '../../solver/matrix.ts';
import { convergenceFromSystem } from '../dc/dcAnalysis.ts';
import { createSystem, solveOperatingPoint } from '../dc/operatingPoint.ts';
import { resolveProbe, resolveProbes } from '../probes.ts';
import type { ResolvedProbe } from '../probes.ts';
import { buildSnapshot } from '../results.ts';
import type { SolutionSnapshot } from '../results.ts';
import { runToCompletion } from '../run.ts';
import type { AnalysisRun } from '../run.ts';

export interface AcAnalysisOutput {
  ok: boolean;
  system: AnalogSystem;
  convergence: ConvergenceInfo;
  /** DC çalışma noktası anlık görüntüsü. */
  snapshot: SolutionSnapshot | null;
  frequencyResponse: FrequencyResponse | null;
  completedPoints: number;
}

interface AcSourceLike {
  acMagnitude: number;
  acPhaseDeg: number;
}

function isAcSource(element: AnalogElement): element is AnalogElement & AcSourceLike {
  return typeof (element as unknown as AcSourceLike).acMagnitude === 'number';
}

/** Tarama frekanslarını üretir; son nokta her zaman tam olarak `stop` değeridir. */
export function buildFrequencyList(spec: AcAnalysisSpec): Float64Array {
  const { startFrequency: start, stopFrequency: stop, points } = spec;
  if (start === stop) return Float64Array.from([start]);
  if (spec.sweep === 'linear') {
    const list = new Float64Array(points);
    for (let k = 0; k < points; k++) list[k] = start + ((stop - start) * k) / (points - 1);
    list[points - 1] = stop;
    return list;
  }
  const base = spec.sweep === 'decade' ? 10 : 2;
  const spans = Math.log(stop / start) / Math.log(base);
  const count = Math.max(1, Math.ceil(points * spans - 1e-9));
  const list = new Float64Array(count + 1);
  for (let k = 0; k < count; k++) list[k] = start * Math.pow(base, k / points);
  list[count] = stop;
  return list;
}

export class AcSweepRun implements AnalysisRun {
  done = false;
  failed = false;
  fraction = 0;
  readonly simulationTime = 0;
  steps = 0;
  readonly system: AnalogSystem;

  private readonly compiled: CompiledCircuit;
  private readonly spec: AcAnalysisSpec;
  private readonly diagnostics: DiagnosticCollector;
  private convergence: ConvergenceInfo;
  private snapshot: SolutionSnapshot | null = null;
  private frequencies: Float64Array = new Float64Array(0);
  private probes: ResolvedProbe[] = [];
  private real: Float64Array[] = [];
  private imag: Float64Array[] = [];
  private complexSystem: ComplexLinearSystem | null = null;
  private acContext: AcLoadContext | null = null;
  private solutionRe = new Float64Array(0);
  private solutionIm = new Float64Array(0);
  private outputProbe: ResolvedProbe | null = null;
  private inputPhasor: { re: number; im: number } | null = null;
  private transferRe = new Float64Array(0);
  private transferIm = new Float64Array(0);
  private restoreSource: (() => void) | null = null;

  constructor(
    compiled: CompiledCircuit,
    spec: AcAnalysisSpec,
    options: NumericalOptions,
    limits: SimulationLimits,
    probeRequests: readonly ProbeRequest[] | undefined,
    diagnostics: DiagnosticCollector,
  ) {
    this.compiled = compiled;
    this.spec = spec;
    this.diagnostics = diagnostics;
    this.system = createSystem(compiled.circuit, options, diagnostics);
    this.convergence = convergenceFromSystem(this.system, false, 'none', 0, Number.NaN, Number.NaN);

    if (!this.validate(limits)) return;

    // Küçük sinyal modeli olmayan eleman varsa AC analizi yapılamaz.
    const unsupported = new Set<string>();
    for (const element of compiled.circuit.elements) {
      if (element.loadAc === undefined) unsupported.add(element.componentId);
    }
    if (unsupported.size > 0) {
      for (const componentId of unsupported) {
        const modelId = compiled.components.get(componentId)?.resolved.model?.modelId ?? '?';
        diagnostics.add('MODEL_ANALYSIS_UNSUPPORTED', {
          params: { componentId, modelId, analysis: 'AC' },
          componentIds: [componentId],
        });
      }
      this.fail();
      return;
    }

    // DC çalışma noktası
    const op = solveOperatingPoint(this.system, diagnostics);
    this.convergence = convergenceFromSystem(
      this.system,
      op.converged,
      op.method,
      op.iterations,
      op.residualNorm,
      op.maxDelta,
    );
    if (!op.converged) {
      this.fail();
      return;
    }
    this.snapshot = buildSnapshot(compiled, this.system.x, 0, { diagnostics });

    if (!this.prepareSources()) return;

    this.frequencies = buildFrequencyList(spec);
    const count = this.frequencies.length;

    // Sondalar: yalnızca bilinmeyenlerin doğrusal bileşimi olarak ifade edilebilenler.
    const candidates = resolveProbes(compiled, probeRequests, diagnostics, limits.maxWaveformSignals);
    for (const probe of candidates) {
      if (probe.linear !== undefined) this.probes.push(probe);
      else if (probeRequests !== undefined && probeRequests.length > 0) {
        diagnostics.add('REQUEST_INVALID', {
          params: { detail: `sonda "${probe.id}" AC analizinde desteklenmiyor (dal akımı taşıyan eleman gerekli).` },
          dedupeKey: `ac-probe|${probe.id}`,
        });
      }
    }
    this.real = this.probes.map(() => new Float64Array(count));
    this.imag = this.probes.map(() => new Float64Array(count));

    if (spec.output !== undefined) {
      const request: ProbeRequest =
        spec.output.reference !== undefined
          ? { kind: 'pin-voltage', id: 'transfer', pin: spec.output.pin, reference: spec.output.reference }
          : { kind: 'pin-voltage', id: 'transfer', pin: spec.output.pin };
      this.outputProbe = resolveProbe(compiled, request, diagnostics);
      if (this.outputProbe === null) {
        this.fail();
        return;
      }
      this.transferRe = new Float64Array(count);
      this.transferIm = new Float64Array(count);
    }

    const n = this.system.n;
    this.complexSystem = this.system.complex();
    this.solutionRe = new Float64Array(n + 1);
    this.solutionIm = new Float64Array(n + 1);
    this.acContext = {
      Are: this.complexSystem.Are,
      Aim: this.complexSystem.Aim,
      bre: this.complexSystem.bre,
      bim: this.complexSystem.bim,
      omega: 0,
      vt: this.system.ctx.vt,
      gmin: this.system.ctx.gmin,
    };
  }

  private fail(): void {
    this.failed = true;
    this.done = true;
    this.restoreSource?.();
    this.restoreSource = null;
  }

  private validate(limits: SimulationLimits): boolean {
    const spec = this.spec;
    const invalid = (detail: string): boolean => {
      this.diagnostics.add('REQUEST_INVALID', { params: { detail } });
      this.fail();
      return false;
    };
    if (!Number.isFinite(spec.startFrequency) || !Number.isFinite(spec.stopFrequency)) {
      return invalid('AC: başlangıç ve bitiş frekansları sonlu olmalı.');
    }
    if (spec.startFrequency < 0 || spec.stopFrequency < spec.startFrequency) {
      return invalid('AC: 0 <= başlangıç frekansı <= bitiş frekansı olmalı.');
    }
    if (spec.sweep !== 'linear' && spec.sweep !== 'decade' && spec.sweep !== 'octave') {
      return invalid(`AC: bilinmeyen tarama türü "${String(spec.sweep)}".`);
    }
    if (spec.sweep !== 'linear' && !(spec.startFrequency > 0)) {
      return invalid('AC: logaritmik taramada başlangıç frekansı pozitif olmalı.');
    }
    if (!Number.isInteger(spec.points) || spec.points < 1) return invalid('AC: nokta sayısı pozitif tam sayı olmalı.');
    if (spec.sweep === 'linear' && spec.points < 2 && spec.startFrequency !== spec.stopFrequency) {
      return invalid('AC: doğrusal taramada en az 2 nokta gerekli.');
    }
    const estimated =
      spec.sweep === 'linear' || spec.startFrequency === spec.stopFrequency
        ? spec.points
        : (spec.points * Math.log(spec.stopFrequency / spec.startFrequency)) / Math.log(spec.sweep === 'decade' ? 10 : 2) + 1;
    if (estimated > limits.maxFrequencyPoints) {
      this.diagnostics.add('LIMIT_EXCEEDED', {
        params: { limit: 'maxFrequencyPoints', value: Math.ceil(estimated), max: limits.maxFrequencyPoints },
      });
      this.fail();
      return false;
    }
    return true;
  }

  /** AC kaynaklarını belirler; aktarım işlevi için giriş fazörünü hazırlar. */
  private prepareSources(): boolean {
    const spec = this.spec;
    const sources = this.compiled.circuit.elements.filter(isAcSource);
    if (spec.inputSourceComponentId !== undefined) {
      const input = sources.find((element) => element.componentId === spec.inputSourceComponentId);
      if (input === undefined) {
        this.diagnostics.add('REQUEST_INVALID', {
          params: { detail: `AC giriş kaynağı "${spec.inputSourceComponentId}" bağımsız bir kaynak değil.` },
          componentIds: [spec.inputSourceComponentId],
        });
        this.fail();
        return false;
      }
      // Giriş kaynağına genlik verilmemişse 1∠0° kabul edilir (analiz sonunda geri alınır).
      if (input.acMagnitude === 0) {
        const previousMagnitude = input.acMagnitude;
        const previousPhase = input.acPhaseDeg;
        input.acMagnitude = 1;
        input.acPhaseDeg = 0;
        this.restoreSource = () => {
          input.acMagnitude = previousMagnitude;
          input.acPhaseDeg = previousPhase;
        };
      }
      const phase = (input.acPhaseDeg * Math.PI) / 180;
      this.inputPhasor = { re: input.acMagnitude * Math.cos(phase), im: input.acMagnitude * Math.sin(phase) };
    } else {
      const active = sources.filter((element) => element.acMagnitude !== 0);
      if (active.length === 1) {
        const input = active[0] as AnalogElement & AcSourceLike;
        const phase = (input.acPhaseDeg * Math.PI) / 180;
        this.inputPhasor = { re: input.acMagnitude * Math.cos(phase), im: input.acMagnitude * Math.sin(phase) };
      }
    }
    if (!sources.some((element) => element.acMagnitude !== 0)) {
      this.diagnostics.add('REQUEST_INVALID', {
        params: {
          detail:
            'AC analizi için küçük sinyal kaynağı yok: bir kaynağa "acMagnitude" verin veya isteğe "inputSourceComponentId" ekleyin.',
        },
      });
      this.fail();
      return false;
    }
    return true;
  }

  /** Verilen frekansta sistemi çözer; çözüm `solutionRe/Im` içindedir. */
  private solveAt(frequency: number, quiet = false): boolean {
    const complexSystem = this.complexSystem as ComplexLinearSystem;
    const context = this.acContext as AcLoadContext;
    complexSystem.clear();
    context.omega = 2 * Math.PI * frequency;
    const elements = this.compiled.circuit.elements;
    for (let i = 0; i < elements.length; i++) (elements[i] as AnalogElement).loadAc?.(context);
    if (this.system.nodeShunt > 0) this.system.loadNodeShunt(complexSystem.Are);
    const solve = () => complexSystem.solve(this.solutionRe, this.solutionIm);
    let status = solve();
    if (!status.ok) status = this.system.retryTied(complexSystem.Are, status, solve);
    if (!status.ok) {
      if (!quiet) {
        this.diagnostics.add('NUM_SINGULAR_MATRIX', {
          params: {
            detail: `AC analizi, f = ${Number(frequency.toPrecision(6))} Hz; sorunlu bilinmeyen ${this.system.describeUnknown(status.singularColumn)}`,
          },
        });
      }
      return false;
    }
    for (let i = 0; i < this.system.n; i++) {
      if (!Number.isFinite(this.solutionRe[i] as number) || !Number.isFinite(this.solutionIm[i] as number)) {
        if (!quiet) {
          this.diagnostics.add('NUM_INSTABILITY', {
            params: { detail: `AC analizi, f = ${Number(frequency.toPrecision(6))} Hz; sonlu olmayan çözüm` },
          });
        }
        return false;
      }
    }
    return true;
  }

  private evaluate(probe: ResolvedProbe): { re: number; im: number } {
    let re = 0;
    let im = 0;
    for (const term of probe.linear ?? []) {
      re += term.coefficient * (this.solutionRe[term.index] as number);
      im += term.coefficient * (this.solutionIm[term.index] as number);
    }
    return { re, im };
  }

  private transferOf(value: { re: number; im: number }): { re: number; im: number } {
    const input = this.inputPhasor;
    if (input === null) return value;
    const norm = input.re * input.re + input.im * input.im;
    return {
      re: (value.re * input.re + value.im * input.im) / norm,
      im: (value.im * input.re - value.re * input.im) / norm,
    };
  }

  /** Aktarım işlevinin genliği (rezonans/kesim frekansı inceltmesi için rastgele frekansta). */
  private transferMagnitudeAt(frequency: number): number {
    if (this.outputProbe === null || !this.solveAt(frequency, true)) return Number.NaN;
    const value = this.transferOf(this.evaluate(this.outputProbe));
    return Math.hypot(value.re, value.im);
  }

  step(): void {
    if (this.done) return;
    const k = this.steps;
    const frequency = this.frequencies[k] as number;
    if (!this.solveAt(frequency)) {
      this.fail();
      return;
    }
    for (let p = 0; p < this.probes.length; p++) {
      const value = this.evaluate(this.probes[p] as ResolvedProbe);
      (this.real[p] as Float64Array)[k] = value.re;
      (this.imag[p] as Float64Array)[k] = value.im;
    }
    if (this.outputProbe !== null) {
      const value = this.transferOf(this.evaluate(this.outputProbe));
      this.transferRe[k] = value.re;
      this.transferIm[k] = value.im;
    }
    this.steps = k + 1;
    this.fraction = this.steps / this.frequencies.length;
    if (this.steps >= this.frequencies.length) this.done = true;
  }

  private signal(id: string, label: string, re: Float64Array, im: Float64Array, count: number): FrequencySignal {
    const magnitude = new Float64Array(count);
    const magnitudeDb = new Float64Array(count);
    const phase = new Float64Array(count);
    for (let k = 0; k < count; k++) {
      const real = re[k] as number;
      const imaginary = im[k] as number;
      const value = Math.hypot(real, imaginary);
      magnitude[k] = value;
      magnitudeDb[k] = magnitudeToDb(value);
      phase[k] = value === 0 ? 0 : (Math.atan2(imaginary, real) * 180) / Math.PI;
    }
    return {
      id,
      label,
      real: re.slice(0, count),
      imag: im.slice(0, count),
      magnitude,
      magnitudeDb,
      phaseDeg: unwrapPhaseDeg(phase),
    };
  }

  /** |H(f)| = hedef denkleminin [low, high] aralığındaki kökünü logaritmik ikiye bölmeyle bulur. */
  private refineCrossing(low: number, high: number, target: number): number {
    let a = low;
    let b = high;
    let fa = this.transferMagnitudeAt(a) - target;
    for (let i = 0; i < 60; i++) {
      const middle = a > 0 && b > 0 ? Math.sqrt(a * b) : 0.5 * (a + b);
      if (middle === a || middle === b) break;
      const fm = this.transferMagnitudeAt(middle) - target;
      if (!Number.isFinite(fm)) break;
      if (fa * fm <= 0) b = middle;
      else {
        a = middle;
        fa = fm;
      }
      if (Math.abs(b - a) <= 1e-10 * Math.abs(b)) break;
    }
    return a > 0 && b > 0 ? Math.sqrt(a * b) : 0.5 * (a + b);
  }

  /** İç noktadaki uç değeri altın oran aramasıyla inceltir. */
  private refineExtremum(low: number, high: number, maximize: boolean): { frequency: number; magnitude: number } {
    const ratio = (Math.sqrt(5) - 1) / 2;
    let a = Math.log(low);
    let b = Math.log(high);
    const value = (x: number): number => {
      const magnitude = this.transferMagnitudeAt(Math.exp(x));
      return maximize ? magnitude : -magnitude;
    };
    let c = b - ratio * (b - a);
    let d = a + ratio * (b - a);
    let fc = value(c);
    let fd = value(d);
    for (let i = 0; i < 80 && Math.abs(b - a) > 1e-11; i++) {
      if (fc > fd) {
        b = d;
        d = c;
        fd = fc;
        c = b - ratio * (b - a);
        fc = value(c);
      } else {
        a = c;
        c = d;
        fc = fd;
        d = a + ratio * (b - a);
        fd = value(d);
      }
    }
    const frequency = Math.exp(0.5 * (a + b));
    return { frequency, magnitude: this.transferMagnitudeAt(frequency) };
  }

  /** Aktarım işlevinden rezonans ve −3 dB kesim frekanslarını çıkarır. */
  private analyzeTransfer(magnitude: Float64Array): { resonance?: ResonanceInfo; cutoffs: number[] } {
    const frequencies = this.frequencies;
    const count = magnitude.length;
    const cutoffs: number[] = [];
    if (count < 3) return { cutoffs };
    let maxIndex = 0;
    let minIndex = 0;
    for (let k = 1; k < count; k++) {
      if ((magnitude[k] as number) > (magnitude[maxIndex] as number)) maxIndex = k;
      if ((magnitude[k] as number) < (magnitude[minIndex] as number)) minIndex = k;
    }
    const peakValue = magnitude[maxIndex] as number;
    let resonance: ResonanceInfo | undefined;
    let reference = peakValue;

    // En büyük genlik tarama kenarındaysa (alçak/yüksek geçiren), geçiş bandı referansı olarak
    // tarama dışındaki asimptot değeri kullanılır; yanıt orada düzleşmişse (1 dB içinde) geçerlidir.
    if (maxIndex === 0 || maxIndex === count - 1) {
      const edge = frequencies[maxIndex] as number;
      const far = maxIndex === 0 ? edge * 1e-6 : edge * 1e6;
      if (far > 0 && Number.isFinite(far)) {
        const asymptote = this.transferMagnitudeAt(far);
        if (Number.isFinite(asymptote) && asymptote >= peakValue && asymptote <= peakValue * 1.122) {
          reference = asymptote;
        }
      }
    }

    const interiorPeak = maxIndex > 0 && maxIndex < count - 1;
    const interiorNotch = minIndex > 0 && minIndex < count - 1;
    if (interiorPeak && (frequencies[maxIndex - 1] as number) > 0) {
      const refined = this.refineExtremum(frequencies[maxIndex - 1] as number, frequencies[maxIndex + 1] as number, true);
      if (Number.isFinite(refined.magnitude)) {
        reference = Math.max(peakValue, refined.magnitude);
        resonance = {
          frequency: refined.frequency,
          magnitude: refined.magnitude,
          magnitudeDb: magnitudeToDb(refined.magnitude),
          kind: 'peak',
        };
      }
    } else if (interiorNotch && (frequencies[minIndex - 1] as number) > 0) {
      const edge = Math.min(magnitude[0] as number, magnitude[count - 1] as number);
      // Çentik: iç en küçük değer her iki uçtan en az 3 dB aşağıda.
      if ((magnitude[minIndex] as number) < edge * Math.SQRT1_2) {
        const refined = this.refineExtremum(frequencies[minIndex - 1] as number, frequencies[minIndex + 1] as number, false);
        if (Number.isFinite(refined.magnitude)) {
          resonance = {
            frequency: refined.frequency,
            magnitude: refined.magnitude,
            magnitudeDb: magnitudeToDb(refined.magnitude),
            kind: 'notch',
          };
        }
      }
    }

    // −3 dB geçişleri: referans (en büyük) genliğin 1/√2 katı.
    const target = reference * Math.SQRT1_2;
    if (target > 0) {
      for (let k = 0; k < count - 1; k++) {
        const a = (magnitude[k] as number) - target;
        const b = (magnitude[k + 1] as number) - target;
        if (a === 0) cutoffs.push(frequencies[k] as number);
        else if (a * b < 0) cutoffs.push(this.refineCrossing(frequencies[k] as number, frequencies[k + 1] as number, target));
      }
    }
    if (resonance !== undefined && resonance.kind === 'peak') {
      const lower = cutoffs.filter((f) => f < (resonance as ResonanceInfo).frequency).pop();
      const upper = cutoffs.find((f) => f > (resonance as ResonanceInfo).frequency);
      if (lower !== undefined) resonance.lowerCutoff = lower;
      if (upper !== undefined) resonance.upperCutoff = upper;
      if (lower !== undefined && upper !== undefined && upper > lower) {
        resonance.bandwidth = upper - lower;
        resonance.qualityFactor = resonance.frequency / resonance.bandwidth;
      }
    }
    return resonance !== undefined ? { resonance, cutoffs } : { cutoffs };
  }

  output(): AcAnalysisOutput {
    const completed = this.steps;
    if (this.snapshot === null || completed === 0) {
      this.restoreSource?.();
      this.restoreSource = null;
      return {
        ok: false,
        system: this.system,
        convergence: this.convergence,
        snapshot: this.snapshot,
        frequencyResponse: null,
        completedPoints: 0,
      };
    }
    const response: FrequencyResponse = {
      frequencies: this.frequencies.slice(0, completed),
      signals: this.probes.map((probe, index) =>
        this.signal(probe.id, probe.label, this.real[index] as Float64Array, this.imag[index] as Float64Array, completed),
      ),
    };
    if (this.outputProbe !== null) {
      const label = this.inputPhasor !== null ? 'H(f) = Vçıkış / Vgiriş' : 'Vçıkış(f)';
      response.transfer = this.signal('transfer', label, this.transferRe, this.transferIm, completed);
      if (!this.failed && completed === this.frequencies.length) {
        const analysis = this.analyzeTransfer(response.transfer.magnitude);
        if (analysis.resonance !== undefined) response.resonance = analysis.resonance;
        response.cutoffFrequencies = analysis.cutoffs;
      }
    }
    this.restoreSource?.();
    this.restoreSource = null;
    return {
      ok: !this.failed && completed === this.frequencies.length,
      system: this.system,
      convergence: this.convergence,
      snapshot: this.snapshot,
      frequencyResponse: response,
      completedPoints: completed,
    };
  }
}

/** AC analizini eşzamanlı olarak sonuna kadar yürütür. */
export function runAcAnalysis(
  compiled: CompiledCircuit,
  spec: AcAnalysisSpec,
  options: NumericalOptions,
  limits: SimulationLimits,
  probeRequests: readonly ProbeRequest[] | undefined,
  diagnostics: DiagnosticCollector,
): AcAnalysisOutput {
  const run = new AcSweepRun(compiled, spec, options, limits, probeRequests, diagnostics);
  runToCompletion(run);
  return run.output();
}
