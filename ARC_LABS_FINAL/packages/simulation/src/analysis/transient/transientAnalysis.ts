/**
 * Geçici durum (zaman bölgesi) analizi.
 *
 * Tümlev: yamuk kuralı (varsayılan) veya geri Euler. Başlangıçta ve her
 * süreksizlikten (kaynak kırılma noktası, anahtar değişimi, ayrık olay) sonra
 * ilk adım geri Euler ile atılır (yamuk kuralının sayısal çınlamasını sönümler).
 *
 * Uyarlamalı adım: yerel kesme hatası (LTE), çözüm ile polinom öngörücü
 * arasındaki farktan kestirilir (Milne düzeneği):
 *   Geri Euler (1. derece):  LTE ≈ (x − x_ö)·h / (2h + h₁)
 *   Yamuk     (2. derece):   LTE ≈ (x − x_ö)·h² / (h² + 2(h + h₁)(h + h₁ + h₂))
 * Oran = max |LTE_i| / (lteReltol·|x_i| + lteAbstol).
 *
 * LTE yalnızca DURUM DEĞİŞKENİ taşıyan bilinmeyenlerde (zaman türevi içeren denklemlere bağlı
 * düğüm gerilimleri ve dal akımları: kondansatör, bobin, eklem sığası ...) adımı reddeder
 * (oran > 1). Bu bilinmeyenler matrisin iki farklı tümlev katsayısıyla damgalanıp
 * karşılaştırılmasıyla bulunur. Cebirsel bilinmeyenler her zaman noktasında Newton ile tam
 * çözüldüğünden tümlev hatası taşımaz; yalnızca dalga biçimi çözünürlüğü için bir SONRAKİ adımı
 * (analizin en büyük adımının 1/256'sından küçük olmayacak şekilde) sınırlar.
 *
 * Eş-simülatör (sayısal çekirdek) olay zamanları analog adımı sınırlar; ancak o anda analog
 * sürüş değişmediyse (ör. mikrodenetleyici eşzamanlama anı) tümlevleme yeniden başlatılmaz.
 *
 * Her adımda doğrusal olmayan sistem Newton–Raphson ile çözülür; yakınsamazsa
 * adım küçültülür, en küçük adımın altına düşülürse açık hata ile durulur.
 */

import type { DiagnosticCollector } from '../../diagnostics/collector.ts';
import { Capacitor, Inductor } from '../../models/elements/passive.ts';
import type { CompiledCircuit } from '../../netlist/builder.ts';
import type {
  ConvergenceInfo,
  DigitalTrace,
  Id,
  NumericalOptions,
  ParameterMap,
  ProbeRequest,
  ScheduledStateChange,
  SimulationLimits,
  TransientAnalysisSpec,
  Waveform,
  WaveformSet,
} from '../../shared/types.ts';
import type { AnalogSystem } from '../../solver/analogSystem.ts';
import type { AcceptContext, AnalogElement, EventContext } from '../../solver/circuit.ts';
import { convergenceFromSystem } from '../dc/dcAnalysis.ts';
import { createSystem, reportSolveFailure, solveOperatingPoint } from '../dc/operatingPoint.ts';
import { resolveProbes } from '../probes.ts';
import type { ResolvedProbe } from '../probes.ts';
import { buildSnapshot, checkRatingsAt } from '../results.ts';
import type { SolutionSnapshot } from '../results.ts';
import { runToCompletion } from '../run.ts';
import type { AnalysisRun } from '../run.ts';
import { WaveformRecorder } from './waveformRecorder.ts';

/**
 * Karma sinyal eş-simülatörü arayüzü (sayısal çekirdek, mikrodenetleyici).
 * Analog motor zamanın sahibidir; eş-simülatör analog adımları kendi olay
 * zamanlarıyla sınırlar.
 */
export interface CoSimulator {
  /** Başlangıç analog çözümü ile ilklendirir. */
  initialize(x: Float64Array, time: number): void;
  /**
   * `time` anından sonra analog sürüşü değiştirecek ilk sayısal olayın zamanı.
   * Eş-simülatör bu çağrıda `limitTime` anına kadar ileri çalışabilir (ör. işlemci yürütme).
   */
  nextEventTime(time: number, limitTime: number): number;
  /** Analog adım `time` anında kabul edildikten sonra çağrılır; analog sürüş değiştiyse true döner. */
  advance(time: number, x: Float64Array): boolean;
  /** Analiz sonunda sayısal izleri döndürür. */
  finish?(time: number): void;
  /** Eş-simülatör açık hata ile durduysa true (tanılama eklenmiştir); analiz sonlandırılır. */
  readonly failed?: boolean;
  /** Köprülenen bacakların sayısal izleri (dalga biçimi kümesine eklenir). */
  digitalTraces?(): DigitalTrace[];
}

export interface TransientOutput {
  ok: boolean;
  system: AnalogSystem;
  convergence: ConvergenceInfo;
  waveforms: WaveformSet | null;
  /** Son kabul edilen zaman noktasının anlık görüntüsü. */
  snapshot: SolutionSnapshot | null;
  simulationTime: number;
  /** Kullanılan başlangıç modu. */
  startMode: 'operating-point' | 'initial-conditions';
}

export interface TransientRunOptions {
  coSimulator?: CoSimulator;
}

const RESTART_FRACTION = 2e-3;

/**
 * Gerçek zamana yetişemeyen canlı çalıştırmanın kaba çözünürlüğü: anahtarlama kenarlarının mikrosaniye
 * altındaki ayrıntısı çözülmez, yerel kesme hatasının toleransı gevşer. Olaylara ve kırılma noktalarına
 * giden adımlar ile yakınsama sorununda yapılan küçültme bundan etkilenmez.
 */
const COARSE = { shortestStep: 1e-6, lteReltol: 1e-2, lteAbstol: 1e-3, growth: 4 } as const;
const MAX_EVENT_REFINEMENTS = 12;
const INSTABILITY_LIMIT = 1e15;

export class TransientRun implements AnalysisRun {
  done = false;
  failed = false;
  fraction = 0;
  simulationTime = 0;
  steps = 0;
  readonly system: AnalogSystem;
  startMode: 'operating-point' | 'initial-conditions' = 'operating-point';

  private readonly compiled: CompiledCircuit;
  private readonly spec: TransientAnalysisSpec;
  private readonly limits: SimulationLimits;
  private readonly diagnostics: DiagnosticCollector;
  private readonly coSimulator: CoSimulator | null;
  private readonly elements: AnalogElement[];
  private readonly acceptors: AnalogElement[];
  private readonly committers: AnalogElement[];
  private readonly rejectors: AnalogElement[];
  private readonly eventful: AnalogElement[];
  private readonly breakers: AnalogElement[];
  private readonly stepLimiters: AnalogElement[];
  private readonly n: number;
  private readonly nodeUnknowns: number;

  private stopTime = 0;
  private recordStart = 0;
  private adaptive = true;
  private trapezoidal = true;
  private maxStep = 0;
  private minStep = 0;
  /** Doğruluk için kendiliğinden altına inilmeyen adım; 0: sınır yok (bkz. `COARSE`). */
  private shortestStep = 0;
  private coarse = false;
  private fixedStep = 0;
  private eventTolerance = 0;

  private time = 0;
  private nextStep = 0;
  private restart = true;
  /**
   * Sıradaki kırılma noktası yalnızca eş-simülatörün (sayısal çekirdek) olay zamanı mı. Böyle bir
   * noktada analog sürüş değişmediyse (`advance` false) tümlevleme yeniden başlatılmaz: örneğin
   * mikrodenetleyici eşzamanlama anları analog devre için süreksizlik değildir.
   */
  private softBreak = false;
  /**
   * Durum değişkeni taşıyan (zaman türevi içeren denklemlere bağlı) bilinmeyenler ve geri kalan
   * cebirsel bilinmeyenler. Yerel kesme hatası yalnızca durum değişkenlerinde adım REDDEDER;
   * cebirsel bilinmeyenler her zaman noktasında tam çözüldüğünden yalnızca dalga biçimi
   * çözünürlüğü için sonraki adımı sınırlar.
   */
  private dynamicIndices: Int32Array = new Int32Array(0);
  private algebraicIndices: Int32Array = new Int32Array(0);
  private nextBreak = Number.POSITIVE_INFINITY;
  private pendingEvents: ScheduledStateChange[] = [];
  private eventCursor = 0;
  private eventApplied = false;
  private readonly queuedChanges: { componentId: Id; state: ParameterMap }[] = [];

  // Kabul edilmiş çözüm geçmişi (0 = en yeni).
  private readonly history: Float64Array[];
  private readonly historyTime = new Float64Array(3);
  private historyCount = 0;
  private readonly predicted: Float64Array;
  private readonly eventContext: EventContext;
  private readonly acceptContext: AcceptContext;

  private probes: ResolvedProbe[] = [];
  private recorder: WaveformRecorder | null = null;
  private sample = new Float64Array(0);
  private ratedComponents: Id[] = [];

  private acceptedSteps = 0;
  private rejectedSteps = 0;
  private minStepUsed = Number.POSITIVE_INFINITY;
  private maxStepUsed = 0;
  private operatingPointMethod: ConvergenceInfo['method'] = 'none';
  private lastResidual = 0;
  private lastDelta = 0;
  private initialized = false;

  constructor(
    compiled: CompiledCircuit,
    spec: TransientAnalysisSpec,
    options: NumericalOptions,
    limits: SimulationLimits,
    probeRequests: readonly ProbeRequest[] | undefined,
    diagnostics: DiagnosticCollector,
    runOptions: TransientRunOptions = {},
  ) {
    this.compiled = compiled;
    this.spec = spec;
    this.limits = limits;
    this.diagnostics = diagnostics;
    this.coSimulator = runOptions.coSimulator ?? null;
    this.system = createSystem(compiled.circuit, options, diagnostics);
    this.elements = compiled.circuit.elements;
    this.acceptors = this.elements.filter((element) => element.accept !== undefined);
    this.committers = this.elements.filter((element) => element.commit !== undefined);
    this.rejectors = this.elements.filter((element) => element.reject !== undefined);
    this.eventful = this.elements.filter((element) => element.checkEvent !== undefined);
    this.breakers = this.elements.filter((element) => element.nextBreakpoint !== undefined);
    this.stepLimiters = this.elements.filter((element) => element.maxTimeStep !== undefined);
    this.n = this.system.n;
    this.nodeUnknowns = this.system.nodeUnknowns;
    this.history = [new Float64Array(this.n + 1), new Float64Array(this.n + 1), new Float64Array(this.n + 1)];
    this.predicted = new Float64Array(this.n + 1);
    this.eventContext = { xPrevious: this.history[0] as Float64Array, x: this.system.x, timePrevious: 0, time: 0 };
    this.acceptContext = {
      x: this.system.x,
      time: 0,
      dt: 0,
      ag: 0,
      theta: 0,
      mode: 'tran',
      vt: this.system.ctx.vt,
      gmin: this.system.ctx.gmin,
      discontinuity: false,
    };

    if (!this.validate()) return;
    this.probes = resolveProbes(compiled, probeRequests, diagnostics, limits.maxWaveformSignals);
    this.sample = new Float64Array(this.probes.length);
    const byBytes = Math.floor(limits.maxWaveformBytes / (8 * (this.probes.length + 1)));
    const capacity = Math.max(16, Math.min(spec.maxPoints ?? limits.maxWaveformPoints, limits.maxWaveformPoints, byBytes));
    this.recorder = new WaveformRecorder(this.probes.length, capacity, spec.storage ?? 'decimate');

    // Sınır değeri tanımlı bileşenler her saklanan örnekte denetlenir.
    for (const [componentId, component] of compiled.components) {
      if (!component.active) continue;
      const params = component.resolved.params;
      const hasRating =
        params.has('maxCurrent') ||
        params.has('maxVoltage') ||
        params.has('maxPower') ||
        params.has('maxReverseVoltage') ||
        component.resolved.definition.ratings !== undefined ||
        component.resolved.model?.ratings !== undefined ||
        (component.resolved.model?.checkRatings !== undefined && (component.resolved.model.ratingsActive?.(params) ?? true));
      if (hasRating) this.ratedComponents.push(componentId);
    }
  }

  private fail(): void {
    this.failed = true;
    this.done = true;
  }

  private validate(): boolean {
    const spec = this.spec;
    const invalid = (detail: string): boolean => {
      this.diagnostics.add('REQUEST_INVALID', { params: { detail } });
      this.fail();
      return false;
    };
    if (!Number.isFinite(spec.stopTime) || !(spec.stopTime > 0)) {
      return invalid('geçici durum: bitiş zamanı pozitif ve sonlu olmalı.');
    }
    for (const [name, value] of [
      ['timeStep', spec.timeStep],
      ['maxStep', spec.maxStep],
      ['minStep', spec.minStep],
    ] as const) {
      if (value !== undefined && (!Number.isFinite(value) || !(value > 0))) {
        return invalid(`geçici durum: ${name} pozitif ve sonlu olmalı.`);
      }
    }
    if (spec.recordStart !== undefined && (!Number.isFinite(spec.recordStart) || spec.recordStart < 0 || spec.recordStart >= spec.stopTime)) {
      return invalid('geçici durum: kayıt başlangıcı [0, bitiş zamanı) aralığında olmalı.');
    }
    this.stopTime = spec.stopTime;
    this.recordStart = spec.recordStart ?? 0;
    this.adaptive = spec.adaptive !== false;
    this.trapezoidal = (spec.method ?? 'trapezoidal') === 'trapezoidal';
    if (!this.adaptive && spec.timeStep === undefined) {
      return invalid('geçici durum: sabit adımlı modda "timeStep" verilmelidir.');
    }
    this.fixedStep = spec.timeStep ?? 0;
    this.maxStep = Math.min(spec.maxStep ?? Number.POSITIVE_INFINITY, spec.timeStep ?? Number.POSITIVE_INFINITY, this.stopTime / 100);
    if (!this.adaptive) this.maxStep = Math.min(spec.maxStep ?? Number.POSITIVE_INFINITY, this.fixedStep);
    this.minStep = spec.minStep ?? this.stopTime * 1e-13;
    if (this.minStep >= this.maxStep) return invalid('geçici durum: en küçük adım en büyük adımdan küçük olmalı.');
    this.eventTolerance = Math.max(this.minStep * 10, this.stopTime * 1e-10);

    const estimate = this.stopTime / this.maxStep;
    if (estimate > this.limits.maxTimeSteps) {
      this.diagnostics.add('LIMIT_EXCEEDED', {
        params: { limit: 'maxTimeSteps', value: Math.ceil(estimate), max: this.limits.maxTimeSteps },
      });
      this.fail();
      return false;
    }

    const events = (spec.events ?? []).slice();
    for (const event of events) {
      if (
        typeof event !== 'object' ||
        event === null ||
        !Number.isFinite(event.time) ||
        event.time < 0 ||
        typeof event.componentId !== 'string' ||
        typeof event.state !== 'object' ||
        event.state === null
      ) {
        return invalid('geçici durum: olay tanımı { time >= 0, componentId, state } biçiminde olmalı.');
      }
      if (!this.compiled.components.has(event.componentId)) {
        this.diagnostics.add('REQUEST_INVALID', {
          params: { detail: `zamanlanmış olay bilinmeyen bileşene işaret ediyor: "${event.componentId}".` },
          componentIds: [event.componentId],
        });
        this.fail();
        return false;
      }
    }
    this.pendingEvents = events.sort((a, b) => a.time - b.time);
    return true;
  }

  /** Etkileşimli durum değişikliği: bir sonraki adım sınırında uygulanır. */
  queueStateChange(componentId: Id, state: ParameterMap): void {
    this.queuedChanges.push({ componentId, state });
  }

  private applyState(componentId: Id, state: ParameterMap): boolean {
    const component = this.compiled.components.get(componentId);
    if (component === undefined) return false;
    Object.assign(component.resolved.state, state);
    let changed = false;
    for (const element of component.elements) {
      if (element.setComponentState?.(component.resolved.state, this.time)) changed = true;
    }
    return changed;
  }

  private effectiveMaxStep(): number {
    let limit = this.maxStep;
    for (const element of this.stepLimiters) {
      const suggestion = (element.maxTimeStep as () => number)();
      if (suggestion < limit) limit = suggestion;
    }
    return Math.max(limit, this.minStep * 4, this.shortestStep);
  }

  /** Bir süreksizlikten sonraki ilk adım. */
  private restartStep(horizon: number): number {
    return Math.max(this.minStep * 10, horizon * RESTART_FRACTION, Math.min(this.shortestStep, horizon));
  }

  /** Canlı çalıştırma duvar saatinin gerisinde kaldıysa kaba, yetiştiyse yeniden ince adımlarla sürer. */
  setCoarse(coarse: boolean): void {
    this.coarse = coarse && this.adaptive;
    this.shortestStep = this.coarse ? Math.min(COARSE.shortestStep, this.maxStep / 20) : 0;
  }

  private computeNextBreak(): number {
    let next = this.stopTime;
    const time = this.time;
    for (const element of this.breakers) {
      const candidate = (element.nextBreakpoint as (t: number) => number)(time);
      if (candidate < next) next = candidate;
    }
    while (this.eventCursor < this.pendingEvents.length) {
      const event = this.pendingEvents[this.eventCursor] as ScheduledStateChange;
      if (event.time > time + this.minStep) {
        if (event.time < next) next = event.time;
        break;
      }
      // Zamanı gelmiş (veya t = 0'daki) olaylar hemen uygulanır.
      if (this.applyState(event.componentId, event.state)) {
        this.restart = true;
        this.eventApplied = true;
      }
      this.eventCursor++;
    }
    this.softBreak = false;
    if (this.coSimulator !== null) {
      const candidate = this.coSimulator.nextEventTime(time, Math.min(next, time + this.effectiveMaxStep()));
      if (candidate < next) {
        next = candidate;
        this.softBreak = true;
      }
    }
    return next;
  }

  /** Kaydedilen noktadan sonra elemanların ayrık durum geçişlerini işler; durum değiştiyse true. */
  private commitStates(dt: number, ag: number): boolean {
    if (this.committers.length === 0) return false;
    const context = this.acceptContext;
    context.time = this.time;
    context.dt = dt;
    context.ag = ag;
    context.discontinuity = false;
    for (const element of this.committers) (element.commit as (c: AcceptContext) => void)(context);
    // Elemanlar bayrağı çağrı sırasında değiştirir; daraltılmış yerel takma ad yerine alan okunur.
    return this.acceptContext.discontinuity === true;
  }

  /** Son `computeNextBreak` çağrısında zamanlanmış bir olay uygulandı mı (okur ve sıfırlar). */
  private takeEventApplied(): boolean {
    const applied = this.eventApplied;
    this.eventApplied = false;
    return applied;
  }

  private pushHistory(): void {
    const recycled = this.history[2] as Float64Array;
    this.history[2] = this.history[1] as Float64Array;
    this.history[1] = this.history[0] as Float64Array;
    this.history[0] = recycled;
    recycled.set(this.system.x);
    this.historyTime[2] = this.historyTime[1] as number;
    this.historyTime[1] = this.historyTime[0] as number;
    this.historyTime[0] = this.time;
    if (this.historyCount < 3) this.historyCount++;
    this.eventContext.xPrevious = recycled;
  }

  private resetHistory(): void {
    // Yalnızca en yeni nokta geçerli kalır.
    this.historyCount = Math.min(this.historyCount, 1);
  }

  private record(): void {
    if (this.recorder === null || this.time < this.recordStart) return;
    const x = this.system.x;
    for (let p = 0; p < this.probes.length; p++) this.sample[p] = (this.probes[p] as ResolvedProbe).evaluate(x, this.time);
    this.recorder.push(this.time, this.sample);
    // "Sıfır durumdan başla"nın ilk noktası (t = 0⁺) kaynakların sıfır sürede yerine geldiği ideal bir
    // basamağın sonucudur: boş eklem ve kanal sığaları o anda kısa devre gibi görünür ve üzerlerinden
    // nanosaniyeden kısa süren bir şarj akımı geçer. Sınır değerleri sürekli zorlanmayı anlatır; bu
    // an sınır denetimine alınmaz. Kalıcı bir aşım hemen sonraki adımda (ve sonrasında) bildirilir.
    const idealStep = this.time === 0 && this.startMode === 'initial-conditions';
    if (this.ratedComponents.length > 0 && !idealStep) checkRatingsAt(this.compiled, x, this.time, this.ratedComponents, this.diagnostics);
  }

  private initialize(): void {
    this.initialized = true;
    const system = this.system;
    const ctx = system.ctx;
    const spec = this.spec;
    let mode = spec.startMode ?? 'auto';
    if (mode === 'auto') {
      const explicit = this.elements.some(
        (element) =>
          (element instanceof Capacitor && element.initialVoltage !== null) ||
          (element instanceof Inductor && element.initialCurrent !== null),
      );
      mode = explicit ? 'initial-conditions' : 'operating-point';
    }
    this.startMode = mode;

    // t = 0'da zamanlanmış durum değişiklikleri başlangıç koşuluna dahildir.
    while (this.eventCursor < this.pendingEvents.length) {
      const event = this.pendingEvents[this.eventCursor] as ScheduledStateChange;
      if (event.time > 0) break;
      this.applyState(event.componentId, event.state);
      this.eventCursor++;
    }

    if (mode === 'operating-point') {
      const op = solveOperatingPoint(system, this.diagnostics);
      this.operatingPointMethod = op.method;
      this.lastResidual = op.residualNorm;
      this.lastDelta = op.maxDelta;
      if (!op.converged) {
        this.fail();
        return;
      }
      for (const element of this.elements) {
        element.initTransient?.({
          x: system.x,
          useInitialConditions: false,
          vt: ctx.vt,
          gmin: ctx.gmin,
          temperatureC: ctx.temperatureC,
        });
      }
    } else {
      system.x.fill(0);
      for (const element of this.elements) {
        element.initTransient?.({
          x: system.x,
          useInitialConditions: true,
          vt: ctx.vt,
          gmin: ctx.gmin,
          temperatureC: ctx.temperatureC,
        });
      }
      // Tutarlı başlangıç: çok küçük bir geri Euler adımı, kondansatör gerilimlerini ve bobin
      // akımlarını başlangıç değerlerinde tutarken t = 0⁺ düğüm gerilimlerini ve akımlarını verir.
      const tiny = Math.max(this.minStep, Math.min(this.maxStep, this.stopTime) * 1e-9);
      ctx.mode = 'tran';
      ctx.time = 0;
      ctx.dt = tiny;
      ctx.ag = 1 / tiny;
      ctx.theta = 0;
      ctx.sourceScale = 1;
      system.diagonalGmin = 0;
      const limit = Math.max(system.options.maxDcIterations, system.options.maxTransientIterations);
      let outcome = system.newton(limit);
      this.operatingPointMethod = system.hasNonlinear ? 'newton' : 'linear';
      if (!outcome.converged && system.hasNonlinear) {
        system.x.fill(0);
        for (const element of this.rejectors) (element.reject as () => void)();
        const relaxed = system.relax(limit);
        if (relaxed.converged) {
          outcome = relaxed;
          this.operatingPointMethod = 'pseudo-transient';
        }
      }
      this.lastResidual = outcome.residualNorm;
      this.lastDelta = outcome.maxDelta;
      if (!outcome.converged) {
        reportSolveFailure(system, outcome, this.diagnostics, 'başlangıç koşullarından tutarlı başlangıç', 0);
        this.fail();
        return;
      }
      const accept = this.acceptContext;
      accept.time = 0;
      accept.dt = tiny;
      accept.ag = 1 / tiny;
      accept.theta = 0;
      accept.discontinuity = false;
      for (const element of this.acceptors) (element.accept as (c: AcceptContext) => void)(accept);
    }

    this.detectDynamicUnknowns();
    this.time = 0;
    this.pushHistory();
    this.coSimulator?.initialize(system.x, 0);
    this.record();
    if (mode !== 'operating-point') this.commitStates(0, 0);
    this.restart = true;
    this.nextBreak = this.computeNextBreak();
    const horizon = Math.min(this.effectiveMaxStep(), this.nextBreak - this.time);
    this.nextStep = this.adaptive ? this.restartStep(horizon) : this.fixedStep;
  }

  /**
   * Polinom öngörücü; sonucu `predicted` dizisine yazar ve öngörücü farkını LTE'ye çeviren
   * çarpanı döndürür (geçmiş yetersizse 0). `order`: kullanılan tümlev yönteminin derecesi.
   */
  private predict(h: number, order: 1 | 2): number {
    const predicted = this.predicted;
    const x0 = this.history[0] as Float64Array;
    const n = this.n;
    if (this.historyCount < 2) {
      predicted.set(x0);
      return 0;
    }
    const h1 = (this.historyTime[0] as number) - (this.historyTime[1] as number);
    const x1 = this.history[1] as Float64Array;
    if (this.historyCount < 3 || order === 1) {
      const ratio = h / h1;
      for (let i = 0; i < n; i++) predicted[i] = (x0[i] as number) + ratio * ((x0[i] as number) - (x1[i] as number));
      predicted[n] = 0;
      return h / (2 * h + h1);
    }
    const h2 = (this.historyTime[1] as number) - (this.historyTime[2] as number);
    const x2 = this.history[2] as Float64Array;
    const l0 = ((h + h1) * (h + h1 + h2)) / (h1 * (h1 + h2));
    const l1 = (-h * (h + h1 + h2)) / (h1 * h2);
    const l2 = (h * (h + h1)) / ((h1 + h2) * h2);
    for (let i = 0; i < n; i++) predicted[i] = l0 * (x0[i] as number) + l1 * (x1[i] as number) + l2 * (x2[i] as number);
    predicted[n] = 0;
    return (h * h) / (h * h + 2 * (h + h1) * (h + h1 + h2));
  }

  /**
   * Durum değişkeni taşıyan bilinmeyenleri bulur: matris, iki farklı tümlev katsayısıyla (ag)
   * damgalanır; katsayıya bağlı her giriş bir zaman türevi terimidir (kondansatör, bobin, eklem
   * sığası, yükselteç kutbu, motor ...). Yöntem eleman türünden bağımsızdır.
   */
  private detectDynamicUnknowns(): void {
    const system = this.system;
    const ctx = system.ctx;
    const real = system.real;
    const saved = { mode: ctx.mode, time: ctx.time, dt: ctx.dt, ag: ctx.ag, theta: ctx.theta };
    ctx.mode = 'tran';
    ctx.time = 0;
    ctx.theta = 0;
    ctx.dt = 1e-3;
    ctx.ag = 1e3;
    system.loadAll();
    const slow = Float64Array.from(real.A);
    ctx.dt = 1e-9;
    ctx.ag = 1e9;
    system.loadAll();
    const fast = real.A;
    const { rows, cols } = system.structure;
    const dynamic = new Uint8Array(this.n);
    for (let k = 0; k < slow.length; k++) {
      const a = slow[k] as number;
      const b = fast[k] as number;
      if (Math.abs(a - b) > 1e-9 * Math.max(Math.abs(a), Math.abs(b))) {
        const row = rows[k] as number;
        const col = cols[k] as number;
        if (row < this.n) dynamic[row] = 1;
        if (col < this.n) dynamic[col] = 1;
      }
    }
    ctx.mode = saved.mode;
    ctx.time = saved.time;
    ctx.dt = saved.dt;
    ctx.ag = saved.ag;
    ctx.theta = saved.theta;
    const dynamicList: number[] = [];
    const algebraicList: number[] = [];
    for (let i = 0; i < this.n; i++) (dynamic[i] === 1 ? dynamicList : algebraicList).push(i);
    this.dynamicIndices = Int32Array.from(dynamicList);
    this.algebraicIndices = Int32Array.from(algebraicList);
  }

  /**
   * Verilen bilinmeyenler üzerinde LTE oranı (durum değişkenlerinde > 1 ise adım reddedilir).
   * `factor`: öngörücü farkını LTE'ye çeviren çarpan.
   */
  private lteRatio(factor: number, indices: Int32Array): number {
    const x = this.system.x;
    const predicted = this.predicted;
    const previous = this.history[0] as Float64Array;
    const { options } = this.system;
    const reltol = this.coarse ? Math.max(options.lteReltol, COARSE.lteReltol) : options.lteReltol;
    const abstol = this.coarse ? Math.max(options.lteAbstol, COARSE.lteAbstol) : options.lteAbstol;
    const currentAbstol = abstol * 1e-3;
    let ratio = 0;
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k] as number;
      const value = x[i] as number;
      const error = Math.abs(value - (predicted[i] as number)) * factor;
      const tolerance =
        reltol * Math.max(Math.abs(value), Math.abs(previous[i] as number)) + (i < this.nodeUnknowns ? abstol : currentAbstol);
      const candidate = error / tolerance;
      if (candidate > ratio) ratio = candidate;
    }
    return ratio;
  }

  private rollback(): void {
    this.system.x.set(this.history[0] as Float64Array);
    for (const element of this.rejectors) (element.reject as () => void)();
    this.rejectedSteps++;
  }

  step(): void {
    if (this.done) return;
    if (!this.initialized) {
      this.initialize();
      return;
    }
    const system = this.system;
    const ctx = system.ctx;
    const x = system.x;

    // Etkileşimli durum değişiklikleri adım sınırında uygulanır.
    if (this.queuedChanges.length > 0) {
      for (const change of this.queuedChanges) {
        if (this.applyState(change.componentId, change.state)) this.restart = true;
      }
      this.queuedChanges.length = 0;
      if (this.restart) {
        this.resetHistory();
        this.nextBreak = this.computeNextBreak();
        const horizon = Math.min(this.effectiveMaxStep(), this.nextBreak - this.time);
        if (this.adaptive) this.nextStep = this.restartStep(horizon);
      }
    }

    if (this.steps >= this.limits.maxTimeSteps) {
      this.diagnostics.add('LIMIT_EXCEEDED', {
        params: { limit: 'maxTimeSteps', value: this.steps, max: this.limits.maxTimeSteps },
        time: this.time,
      });
      this.fail();
      return;
    }

    const maxStep = this.effectiveMaxStep();
    // Bir kırılma noktasına en küçük adımdan kısa bir adımla varılmış olabilir (kırılma, o anki zamanın
    // hemen ardındaysa): o adımdan türeyen öneri en küçük adımın altında kalır. Öneri en küçük adıma
    // yükseltilir; aşağıdaki denetim yalnızca gerçekten çöken (ya da sayı olmayan) adımı yakalar.
    let h = Math.min(this.adaptive ? Math.max(this.nextStep, this.minStep) : this.fixedStep, maxStep);
    let refinements = 0;
    let hitsBreak = false;
    let forcedStep = false;
    let lteFactor = 0;
    let usedBackwardEuler = false;
    let stalled = 0;
    let jump = false;
    ctx.reuse = this.coarse;
    // Cebirsel sıçramalarda (enerji depolamayan düğümlerin ani konum değiştirmesi) LTE hiçbir adımda
    // sağlanamaz; adım bu tabanın altına indirilmez, sıçrama süreksizlik olarak kabul edilir.
    const lteFloor = Math.max(this.minStep * 8, this.stopTime * 1e-9, this.shortestStep);

    for (;;) {
      if (!(h >= this.minStep)) {
        this.diagnostics.add('NUM_TIMESTEP_TOO_SMALL', {
          params: { time: Number(this.time.toPrecision(6)) },
          time: this.time,
        });
        this.fail();
        return;
      }
      const remaining = this.nextBreak - this.time;
      hitsBreak = false;
      if (h >= remaining * (1 - 1e-9)) {
        h = remaining;
        hitsBreak = true;
      } else if (remaining - h < 0.1 * h) {
        // Kırılma noktasına çok küçük bir artık adım bırakma.
        h = remaining / 2;
      }
      if (!(h > 0)) {
        // Zaten bir kırılma/olay noktasındayız: bekleyen olayları işle ve sonraki kırılmayı yeniden hesapla.
        if (this.coSimulator !== null && this.coSimulator.advance(this.time, x)) this.restart = true;
        if (this.coSimulator?.failed === true) {
          this.fail();
          return;
        }
        this.nextBreak = this.computeNextBreak();
        if (!(this.nextBreak > this.time) && ++stalled > 1000) {
          this.diagnostics.add('NUM_TIMESTEP_TOO_SMALL', {
            params: { time: Number(this.time.toPrecision(6)) },
            time: this.time,
          });
          this.fail();
          return;
        }
        h = Math.min(this.adaptive ? Math.max(this.nextStep, this.minStep) : this.fixedStep, maxStep);
        continue;
      }

      usedBackwardEuler = this.restart || !this.trapezoidal;
      ctx.mode = 'tran';
      ctx.time = hitsBreak ? this.nextBreak : this.time + h;
      ctx.dt = h;
      ctx.ag = usedBackwardEuler ? 1 / h : 2 / h;
      ctx.theta = usedBackwardEuler ? 0 : 1;
      ctx.sourceScale = 1;

      lteFactor = this.predict(h, usedBackwardEuler ? 1 : 2);
      x.set(this.predicted);
      x[this.n] = 0;

      let outcome = system.newton(system.options.maxTransientIterations);
      if (outcome.failure === 'iteration-limit' && h <= this.minStep * 1.0001) {
        // En küçük adımda bile salınıyor: düğümler önceki değerlerinden adım adım yürütülür.
        this.rollback();
        outcome = system.relax(system.options.maxDcIterations);
        forcedStep = true;
      }
      this.lastResidual = outcome.residualNorm;
      this.lastDelta = outcome.maxDelta;
      if (!outcome.converged) {
        ctx.reuse = false;
        this.rollback();
        if (h <= this.minStep * 1.0001) {
          if (outcome.failure === 'iteration-limit') {
            this.diagnostics.add('NUM_TIMESTEP_TOO_SMALL', {
              params: { time: Number(this.time.toPrecision(6)) },
              time: this.time,
              componentIds: (() => {
                const component = system.componentOfUnknown(outcome.worstUnknown);
                return component !== null && component !== '__engine__' ? [component] : [];
              })(),
            });
          } else {
            reportSolveFailure(system, outcome, this.diagnostics, `t = ${Number(this.time.toPrecision(6))} s`, this.time);
          }
          this.fail();
          return;
        }
        h = Math.max(h / 4, this.minStep);
        this.restart = true;
        this.resetHistory();
        forcedStep = true;
        continue;
      }

      // Kararsızlık denetimi
      let largest = 0;
      for (let i = 0; i < this.n; i++) {
        const magnitude = Math.abs(x[i] as number);
        if (magnitude > largest) largest = magnitude;
      }
      if (!(largest < INSTABILITY_LIMIT)) {
        this.diagnostics.add('NUM_INSTABILITY', {
          params: { detail: `t = ${Number(ctx.time.toPrecision(6))} s; çözüm büyüklüğü ${largest.toExponential(2)}` },
          time: this.time,
        });
        this.fail();
        return;
      }

      // Yerel kesme hatası denetimi
      if (this.adaptive && !forcedStep && lteFactor > 0) {
        const ratio = this.lteRatio(lteFactor, this.dynamicIndices);
        if (ratio > 1 && h > lteFloor) {
          this.rollback();
          const order = usedBackwardEuler || this.historyCount < 3 ? 1 : 2;
          h = Math.max(h * Math.max(0.1, 0.9 * Math.pow(ratio, -1 / (order + 1))), lteFloor);
          continue;
        }
        if (ratio > 1) jump = true;
        const order = usedBackwardEuler || this.historyCount < 3 ? 1 : 2;
        const fastest = this.coarse ? COARSE.growth : 2;
        const growth = ratio > 0 ? 0.9 * Math.pow(ratio, -1 / (order + 1)) : fastest;
        let next = h * Math.min(fastest, Math.max(0.3, growth));
        // Cebirsel bilinmeyenler adımı reddetmez (tümlev hatası taşımazlar); yalnızca dalga biçimi
        // çözünürlüğü için sonraki adımı, analizin en büyük adımının 1/256'sından küçük olmayacak şekilde
        // sınırlar. Böylece bellek içermeyen devrelerdeki hızlı mantık geçişleri adım fırtınası üretmez.
        const smooth = this.lteRatio(lteFactor, this.algebraicIndices);
        if (smooth > 0) {
          const resolution = h * Math.min(fastest, Math.max(0.3, 0.9 * Math.pow(smooth, -1 / (order + 1))));
          next = Math.min(next, Math.max(resolution, this.maxStep / 256, lteFloor));
        }
        this.nextStep = next;
      } else if (this.adaptive) {
        this.nextStep = h * 2;
      }

      // Ayrık olay konumlama
      if (this.eventful.length > 0) {
        const event = this.eventContext;
        event.x = x;
        event.timePrevious = this.time;
        event.time = ctx.time;
        let fraction = 2;
        for (const element of this.eventful) {
          const candidate = (element.checkEvent as (c: EventContext) => number)(event);
          if (candidate < fraction) fraction = candidate;
        }
        if (fraction < 1 - 1e-6 && h * (1 - fraction) > this.eventTolerance && refinements < MAX_EVENT_REFINEMENTS) {
          this.rollback();
          this.rejectedSteps--; // olay inceltmesi reddedilen adım sayılmaz
          refinements++;
          // Olay anının (doğrusal kestirim) hemen sonrasına in: aşım göreli değil mutlaktır
          // (toleransın yarısı), böylece yineleme olay anına yakınsar.
          h = Math.max(h * fraction + 0.5 * this.eventTolerance, this.minStep);
          forcedStep = true;
          continue;
        }
      }
      break;
    }

    // --- Adım kabul edildi
    this.time = ctx.time;
    this.simulationTime = this.time;
    const accept = this.acceptContext;
    accept.time = this.time;
    accept.dt = h;
    accept.ag = ctx.ag;
    accept.theta = ctx.theta;
    accept.discontinuity = false;
    for (const element of this.acceptors) (element.accept as (c: AcceptContext) => void)(accept);
    this.acceptedSteps++;
    if (h < this.minStepUsed) this.minStepUsed = h;
    if (h > this.maxStepUsed) this.maxStepUsed = h;
    this.pushHistory();
    this.record();

    // Elemanlar `accept` sırasında bayrağı değiştirebilir; daraltılmış yerel takma ad yerine alan okunur.
    let discontinuity = this.acceptContext.discontinuity === true || (hitsBreak && !this.softBreak) || jump;
    this.restart = false;
    this.eventApplied = false;
    if (this.coSimulator !== null && this.coSimulator.advance(this.time, x)) discontinuity = true;
    if (this.coSimulator?.failed === true) {
      this.steps++;
      this.fail();
      return;
    }

    this.steps++;
    this.fraction = Math.min(1, this.time / this.stopTime);
    if (this.time >= this.stopTime * (1 - 1e-12)) {
      this.done = true;
      this.coSimulator?.finish?.(this.time);
      return;
    }

    // Ayrık durum geçişleri: nokta eski durumla kaydedildi, sonraki adım yeni durumla çözülür.
    if (this.commitStates(h, ctx.ag)) discontinuity = true;
    this.nextBreak = this.computeNextBreak(); // zamanı gelen olayları da uygular
    if (this.takeEventApplied()) discontinuity = true;
    if (discontinuity) {
      this.restart = true;
      this.resetHistory();
      // Adım sınırı yeniden okunur: süreksizlikle birlikte değişmiş olabilir (ör. biten mantık geçişi).
      const horizon = Math.min(this.effectiveMaxStep(), this.nextBreak - this.time);
      if (this.adaptive) this.nextStep = this.restartStep(horizon);
    }
  }

  private waveformSet(): WaveformSet | null {
    if (this.recorder === null) return null;
    const finished = this.recorder.finish();
    const signals: Waveform[] = this.probes.map((probe, index) => ({
      id: probe.id,
      label: probe.label,
      quantity: probe.quantity,
      unit: probe.unit,
      values: finished.values[index] as Float64Array,
    }));
    if (finished.decimated && this.recorder.mode === 'decimate') {
      this.diagnostics.add('WAVEFORM_DECIMATED', { params: { factor: finished.storedEvery } });
    }
    return {
      time: finished.time,
      signals,
      digital: this.coSimulator?.digitalTraces?.() ?? [],
      decimated: finished.decimated,
      storedEvery: finished.storedEvery,
    };
  }

  output(): TransientOutput {
    const system = this.system;
    const convergence = convergenceFromSystem(
      system,
      !this.failed && this.initialized,
      this.operatingPointMethod === 'none' && this.initialized && !this.failed ? 'newton' : this.operatingPointMethod,
      system.totalIterations,
      this.lastResidual,
      this.lastDelta,
    );
    convergence.acceptedSteps = this.acceptedSteps;
    convergence.rejectedSteps = this.rejectedSteps;
    if (this.acceptedSteps > 0) {
      convergence.minStepUsed = this.minStepUsed;
      convergence.maxStepUsed = this.maxStepUsed;
    }
    const hasSolution = this.initialized && this.historyCount > 0;
    // Başarısızlıkta `x` son denemenin kalıntısını içerebilir: son KABUL EDİLEN çözüm raporlanır.
    if (hasSolution && this.failed) system.x.set(this.history[0] as Float64Array);
    return {
      ok: !this.failed && this.done,
      system,
      convergence,
      waveforms: hasSolution ? this.waveformSet() : null,
      snapshot: hasSolution
        ? buildSnapshot(this.compiled, system.x, this.time, this.failed ? {} : { diagnostics: this.diagnostics })
        : null,
      simulationTime: this.time,
      startMode: this.startMode,
    };
  }
}

/** Geçici durum analizini eşzamanlı olarak sonuna kadar yürütür. */
export function runTransientAnalysis(
  compiled: CompiledCircuit,
  spec: TransientAnalysisSpec,
  options: NumericalOptions,
  limits: SimulationLimits,
  probeRequests: readonly ProbeRequest[] | undefined,
  diagnostics: DiagnosticCollector,
  runOptions: TransientRunOptions = {},
): TransientOutput {
  const run = new TransientRun(compiled, spec, options, limits, probeRequests, diagnostics, runOptions);
  runToCompletion(run);
  return run.output();
}
