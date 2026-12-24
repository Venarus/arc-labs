/**
 * @notreda/simulation genel motor cephesi.
 *
 * Motor, PC 1 çekirdeğinin sahip olduğu yetkili proje durumunun doğrulanmış
 * ANLIK GÖRÜNTÜLERİNİ tüketir ve yapılandırılmış sonuçlar döndürür. Kendi
 * yetkili proje durumunu tutmaz: yüklenen kopya yalnızca simülasyon girdisidir.
 */

import type { AnalysisRun } from '../analysis/run.ts';
import { DiagnosticCollector } from '../diagnostics/collector.ts';
import { ProjectValidationError, reportValidationError, sanitizeDefinitions, sanitizeProject } from '../integration/projectValidator.ts';
import { DEFAULT_LOCALE } from '../locales/index.ts';
import type { Locale } from '../locales/index.ts';
import { createDefaultRegistry } from '../models/index.ts';
import type { ModelRegistry } from '../models/registry.ts';
import type { ComponentSimulationModel } from '../models/types.ts';
import { compileMixedProject } from '../mixed-signal/index.ts';
import { NetlistError } from '../netlist/builder.ts';
import type { CompiledCircuit } from '../netlist/builder.ts';
import { contentHash, uniqueId } from '../shared/hash.ts';
import { OptionError, resolveLimits, resolveNumericalOptions } from '../shared/options.ts';
import { SCHEMA_VERSION } from '../shared/types.ts';
import type {
  AnalysisType,
  ComponentDefinition,
  ComponentResult,
  Diagnostic,
  ExecutionStatus,
  Id,
  NumericalOptions,
  ParameterMap,
  PinReference,
  Project,
  SimulationLimits,
  SimulationProgress,
  SimulationRequest,
  SimulationResult,
} from '../shared/types.ts';
import { prepareAnalysis } from './analyses.ts';
import type { PreparedAnalysis } from './analyses.ts';
import { yieldToEventLoop } from './scheduler.ts';

export interface SimulationEngineOptions {
  /** Tanılama iletilerinin dili (varsayılan Türkçe). */
  locale?: Locale;
  /** Model kaydı; verilmezse yerleşik modellerle oluşturulur. */
  registry?: ModelRegistry;
  /** Bileşen kütüphanesi tanımları (PC 3). */
  definitions?: ComponentDefinition[];
  /** Tüm analizler için varsayılan sayısal seçenekler. */
  numerical?: Partial<NumericalOptions>;
  /** Tüm analizler için varsayılan kaynak sınırları. */
  limits?: Partial<SimulationLimits>;
  /** Olay döngüsüne dönmeden önce kesintisiz çalışma süresi (ms). */
  sliceMs?: number;
  /** Saat kaynağı (test için). */
  clock?: () => number;
  /** Bellekte tutulacak son sonuç sayısı. */
  resultHistory?: number;
}

export interface LoadResult {
  ok: boolean;
  projectId: Id | null;
  projectRevision: number | string | null;
  /** İçerik özeti; sonuçlardaki `snapshotId` ile karşılaştırılır. */
  snapshotId: string | null;
  diagnostics: Diagnostic[];
}

export interface ValidationResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  /** Simüle edilebilir bileşen sayısı. */
  activeComponents: number;
  nodeCount: number;
  /** Bağımsız devre sayısı. */
  circuitCount: number;
}

export interface NetlistNode {
  id: string;
  name: string;
  isGround: boolean;
  pins: PinReference[];
}

export interface NetlistElement {
  id: string;
  componentId: Id;
  kind: string;
  /** Eleman uçlarının bağlı olduğu düğüm kimlikleri ('0' = toprak). */
  nodes: string[];
}

export interface NetlistSummary {
  ok: boolean;
  nodes: NetlistNode[];
  elements: NetlistElement[];
  unknowns: number;
  diagnostics: Diagnostic[];
}

export type SimulationStatus = 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

export interface SimulationHandle {
  readonly id: Id;
  readonly status: SimulationStatus;
  /** Sonuç hazır olduğunda çözülür; iptal ve hata durumlarında da (reddetmez) sonuç nesnesi döner. */
  readonly result: Promise<SimulationResult>;
  readonly progress: SimulationProgress;
  pause(): void;
  resume(): void;
  cancel(): void;
  /** Çalışan simülasyona etkileşimli durum değişikliği (ör. butona basma) iletir. */
  setComponentState(componentId: Id, state: ParameterMap): void;
  /** İlerleme dinleyicisi ekler; dönen işlev aboneliği kaldırır. */
  onProgress(listener: (progress: SimulationProgress) => void): () => void;
}

export class EngineDisposedError extends Error {
  constructor() {
    super('Simülasyon motoru kapatıldı (dispose).');
    this.name = 'EngineDisposedError';
  }
}

/** Canlı çalıştırma bu kadar geride kalınca kaba adımlara geçer; bu kadar yaklaşınca ince adımlara döner (ms). */
const BEHIND_MS = 60;
const CAUGHT_UP_MS = 15;

const ANALYSIS_TYPES: readonly AnalysisType[] = ['dc', 'dc-sweep', 'ac', 'transient', 'digital', 'mixed'];

class Job implements SimulationHandle {
  readonly id: Id;
  status: SimulationStatus = 'pending';
  readonly result: Promise<SimulationResult>;
  progress: SimulationProgress;
  readonly request: SimulationRequest;
  readonly snapshotId: string;
  cancelRequested = false;
  /** İptal nedeni: kullanıcı, yeni proje yüklenmesi veya motorun kapatılması. */
  cancelReason: 'user' | 'stale' | 'disposed' = 'user';
  prepared: PreparedAnalysis | null = null;
  resolve!: (result: SimulationResult) => void;
  private readonly listeners = new Set<(progress: SimulationProgress) => void>();
  private resumeWaiter: (() => void) | null = null;
  private readonly pendingChanges: { componentId: Id; state: ParameterMap }[] = [];

  constructor(id: Id, request: SimulationRequest, snapshotId: string) {
    this.id = id;
    this.request = request;
    this.snapshotId = snapshotId;
    this.progress = {
      simulationId: id,
      analysis: ANALYSIS_TYPES.includes(request.analysis?.type) ? request.analysis.type : 'dc',
      fraction: 0,
      simulationTime: 0,
      status: 'running',
      steps: 0,
      elapsedMs: 0,
    };
    this.result = new Promise<SimulationResult>((resolve) => {
      this.resolve = resolve;
    });
  }

  pause(): void {
    if (this.status === 'running' || this.status === 'pending') this.status = 'paused';
  }

  resume(): void {
    if (this.status !== 'paused') return;
    this.status = 'running';
    const waiter = this.resumeWaiter;
    this.resumeWaiter = null;
    waiter?.();
  }

  cancel(): void {
    if (this.status === 'completed' || this.status === 'failed' || this.status === 'cancelled') return;
    this.cancelRequested = true;
    const waiter = this.resumeWaiter;
    this.resumeWaiter = null;
    waiter?.();
  }

  /** Duraklatılmışken sürdürme veya iptal gelene kadar bekler. */
  waitWhilePaused(): Promise<void> {
    if (this.status !== 'paused' || this.cancelRequested) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.resumeWaiter = resolve;
    });
  }

  setComponentState(componentId: Id, state: ParameterMap): void {
    if (this.prepared?.queueStateChange) this.prepared.queueStateChange(componentId, { ...state });
    else this.pendingChanges.push({ componentId, state: { ...state } });
  }

  flushPendingChanges(): void {
    if (!this.prepared?.queueStateChange) return;
    for (const change of this.pendingChanges) this.prepared.queueStateChange(change.componentId, change.state);
    this.pendingChanges.length = 0;
  }

  onProgress(listener: (progress: SimulationProgress) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.progress);
      } catch {
        // Dinleyici hataları simülasyonu durdurmaz.
      }
    }
  }
}

export class SimulationEngine {
  readonly locale: Locale;
  readonly registry: ModelRegistry;
  private readonly baseNumerical: Partial<NumericalOptions>;
  private readonly baseLimits: Partial<SimulationLimits>;
  private readonly sliceMs: number;
  private readonly clock: () => number;
  private readonly resultHistory: number;
  private definitions: ComponentDefinition[] = [];
  private project: Project | null = null;
  private snapshotId: string | null = null;
  private readonly jobs = new Map<Id, Job>();
  private readonly results = new Map<Id, SimulationResult>();
  private disposed = false;

  constructor(options: SimulationEngineOptions = {}) {
    this.locale = options.locale ?? DEFAULT_LOCALE;
    this.registry = options.registry ?? createDefaultRegistry();
    this.baseNumerical = { ...(options.numerical ?? {}) };
    this.baseLimits = { ...(options.limits ?? {}) };
    // Seçenekler kurulumda doğrulanır (geçersizse OptionError fırlatılır).
    resolveNumericalOptions(this.baseNumerical);
    resolveLimits(this.baseLimits);
    this.sliceMs = options.sliceMs ?? 12;
    this.clock = options.clock ?? (() => performance.now());
    this.resultHistory = Math.max(1, options.resultHistory ?? 16);
    if (options.definitions) this.registerDefinitions(options.definitions);
  }

  private ensureActive(): void {
    if (this.disposed) throw new EngineDisposedError();
  }

  /* ---------------------------- Model kaydı ---------------------------- */

  /** Yeni bir bileşen simülasyon modeli kaydeder. */
  registerModel(model: ComponentSimulationModel, options: { replace?: boolean } = {}): void {
    this.ensureActive();
    this.registry.register(model, options);
  }

  /** Bileşen kütüphanesi tanımlarını (PC 3) doğrulayıp ekler; aynı kimlik üzerine yazar. */
  registerDefinitions(definitions: unknown): void {
    this.ensureActive();
    const sanitized = sanitizeDefinitions(definitions);
    const byId = new Map<Id, ComponentDefinition>(this.definitions.map((definition) => [definition.id, definition]));
    for (const definition of sanitized) byId.set(definition.id, definition);
    this.definitions = Array.from(byId.values());
  }

  /* ---------------------------- Proje ---------------------------- */

  /**
   * Proje anlık görüntüsünü doğrular ve yükler. Farklı bir anlık görüntü
   * yüklendiğinde önceki anlık görüntüye ait çalışan simülasyonlar iptal edilir.
   */
  loadProject(snapshot: unknown): LoadResult {
    this.ensureActive();
    const diagnostics = new DiagnosticCollector(this.locale);
    let project: Project;
    try {
      project = sanitizeProject(snapshot, { maxComponents: resolveLimits(this.baseLimits).maxComponents });
    } catch (error) {
      if (error instanceof ProjectValidationError && /schemaVersion .* desteklenmiyor/.test(error.message)) {
        diagnostics.add('PROJECT_SCHEMA_VERSION', {
          params: {
            version: String((snapshot as { schemaVersion?: unknown } | null)?.schemaVersion ?? '?'),
            expected: SCHEMA_VERSION,
          },
        });
      } else {
        reportValidationError(error, diagnostics);
      }
      return { ok: false, projectId: null, projectRevision: null, snapshotId: null, diagnostics: diagnostics.list() };
    }
    const snapshotId = contentHash(project);
    if (this.snapshotId !== null && this.snapshotId !== snapshotId) {
      for (const job of this.jobs.values()) {
        job.cancelReason = 'stale';
        job.cancel();
      }
    }
    this.project = project;
    this.snapshotId = snapshotId;
    return {
      ok: true,
      projectId: project.id,
      projectRevision: project.revision ?? null,
      snapshotId,
      diagnostics: diagnostics.list(),
    };
  }

  /** Yüklü projenin içerik özeti (yoksa null). */
  get currentSnapshotId(): string | null {
    return this.snapshotId;
  }

  get currentProjectId(): Id | null {
    return this.project?.id ?? null;
  }

  /** Sonucun yüklü (güncel) proje anlık görüntüsüne ait olup olmadığını bildirir. */
  isResultCurrent(result: Pick<SimulationResult, 'snapshotId'>): boolean {
    return this.snapshotId !== null && result.snapshotId === this.snapshotId;
  }

  private compile(diagnostics: DiagnosticCollector, requiresOperatingPoint: boolean): CompiledCircuit | null {
    if (this.project === null) {
      diagnostics.add('REQUEST_INVALID', { params: { detail: 'önce bir proje yüklenmelidir (loadProject).' } });
      return null;
    }
    try {
      return compileMixedProject(this.project, {
        registry: this.registry,
        definitions: this.definitions,
        numerical: resolveNumericalOptions(this.baseNumerical),
        limits: resolveLimits(this.baseLimits),
        diagnostics,
        requiresOperatingPoint,
      }).compiled;
    } catch (error) {
      if (!(error instanceof NetlistError)) {
        diagnostics.add('PROJECT_INVALID', { params: { detail: error instanceof Error ? error.message : String(error) } });
      }
      return null;
    }
  }

  /**
   * Yüklü projeyi (veya verilen anlık görüntüyü yüklemeden) doğrular: yapı,
   * bağlantı, model desteği ve parametre denetimleri. Simülasyon çalıştırmaz.
   */
  validateProject(snapshot?: unknown): ValidationResult {
    this.ensureActive();
    const diagnostics = new DiagnosticCollector(this.locale);
    const previousProject = this.project;
    try {
      if (snapshot !== undefined) {
        try {
          this.project = sanitizeProject(snapshot, { maxComponents: resolveLimits(this.baseLimits).maxComponents });
        } catch (error) {
          reportValidationError(error, diagnostics);
          return { ok: false, diagnostics: diagnostics.list(), activeComponents: 0, nodeCount: 0, circuitCount: 0 };
        }
      }
      const compiled = this.compile(diagnostics, true);
      if (compiled === null) {
        return { ok: false, diagnostics: diagnostics.list(), activeComponents: 0, nodeCount: 0, circuitCount: 0 };
      }
      let active = 0;
      for (const component of compiled.components.values()) if (component.active) active++;
      return {
        ok: !diagnostics.hasErrors(),
        diagnostics: diagnostics.list(),
        activeComponents: active,
        nodeCount: compiled.connectivity.nodes.length,
        circuitCount: compiled.connectivity.islands.filter((island) =>
          island.componentIds.some((id) => !compiled.connectivity.disconnectedComponentIds.has(id)),
        ).length,
      };
    } finally {
      if (snapshot !== undefined) this.project = previousProject;
    }
  }

  /** Yüklü projeden elektriksel netlist özeti üretir (düğümler ve ilkel elemanlar). */
  buildNetlist(): NetlistSummary {
    this.ensureActive();
    const diagnostics = new DiagnosticCollector(this.locale);
    const compiled = this.compile(diagnostics, true);
    if (compiled === null) return { ok: false, nodes: [], elements: [], unknowns: 0, diagnostics: diagnostics.list() };
    const nodes: NetlistNode[] = compiled.connectivity.nodes.map((node) => ({
      id: node.id,
      name: node.name,
      isGround: compiled.nodeNumberById.get(node.id) === 0,
      pins: node.pins.map((pin) => ({ componentId: pin.componentId, pinId: pin.pinId })),
    }));
    const elements: NetlistElement[] = compiled.circuit.elements
      .filter((element) => !element.componentId.startsWith('__'))
      .map((element) => ({
        id: element.id,
        componentId: element.componentId,
        kind: element.kind,
        nodes: element.nodes.map((node) => compiled.nodeIds[node] ?? String(node)),
      }));
    return {
      ok: !diagnostics.hasErrors(),
      nodes,
      elements,
      unknowns: compiled.circuit.unknownCount,
      diagnostics: diagnostics.list(),
    };
  }

  /**
   * Yüklü kopyadaki bir bileşenin etkileşimli durumunu günceller ve çalışan
   * simülasyonlara iletir. Yetkili proje durumu çekirdekte ayrıca güncellenmelidir;
   * bu çağrı anlık görüntü özetini (snapshotId) değiştirmez.
   */
  setComponentState(componentId: Id, state: ParameterMap): boolean {
    this.ensureActive();
    const component = this.project?.components.find((item) => item.id === componentId);
    if (component === undefined) return false;
    component.state = { ...(component.state ?? {}), ...state };
    for (const job of this.jobs.values()) job.setComponentState(componentId, state);
    return true;
  }

  /* ---------------------------- Simülasyon ---------------------------- */

  /** Simülasyonu başlatır ve denetim tutamacını döndürür. */
  start(request: SimulationRequest): SimulationHandle {
    this.ensureActive();
    const job = new Job(uniqueId('sim'), request, this.snapshotId ?? '');
    this.jobs.set(job.id, job);
    void this.execute(job);
    return job;
  }

  /** Simülasyonu çalıştırır ve sonucunu bekler. */
  run(request: SimulationRequest): Promise<SimulationResult> {
    return this.start(request).result;
  }

  runDc(extra: Omit<SimulationRequest, 'schemaVersion' | 'analysis'> = {}): Promise<SimulationResult> {
    return this.run({ schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' }, ...extra });
  }

  pause(simulationId: Id): boolean {
    const job = this.jobs.get(simulationId);
    job?.pause();
    return job !== undefined;
  }

  resume(simulationId: Id): boolean {
    const job = this.jobs.get(simulationId);
    job?.resume();
    return job !== undefined;
  }

  cancel(simulationId: Id): boolean {
    const job = this.jobs.get(simulationId);
    job?.cancel();
    return job !== undefined;
  }

  /** Çalışan tüm simülasyonları iptal eder ve saklanan sonuçları temizler. Yüklü proje korunur. */
  reset(): void {
    this.ensureActive();
    for (const job of this.jobs.values()) job.cancel();
    this.results.clear();
  }

  /** Çalışan simülasyon sayısı. */
  get activeSimulations(): number {
    return this.jobs.size;
  }

  getResult(simulationId: Id): SimulationResult | undefined {
    return this.results.get(simulationId);
  }

  /** Motoru kapatır: çalışan işler iptal edilir, tüm başvurular bırakılır. */
  dispose(): void {
    if (this.disposed) return;
    for (const job of this.jobs.values()) {
      job.cancelReason = 'disposed';
      job.cancel();
    }
    this.disposed = true;
    this.results.clear();
    this.project = null;
    this.snapshotId = null;
    this.definitions = [];
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  private validateRequest(request: SimulationRequest, diagnostics: DiagnosticCollector): boolean {
    const invalid = (detail: string): boolean => {
      diagnostics.add('REQUEST_INVALID', { params: { detail } });
      return false;
    };
    if (typeof request !== 'object' || request === null) return invalid('istek bir nesne olmalı.');
    if (typeof request.schemaVersion !== 'string' || request.schemaVersion.split('.')[0] !== SCHEMA_VERSION.split('.')[0]) {
      return invalid(`istek şema sürümü desteklenmiyor: ${String(request.schemaVersion)} (beklenen ${SCHEMA_VERSION}).`);
    }
    if (typeof request.analysis !== 'object' || request.analysis === null) return invalid('"analysis" alanı gerekli.');
    if (!ANALYSIS_TYPES.includes(request.analysis.type)) {
      return invalid(`bilinmeyen analiz türü: ${String(request.analysis.type)}.`);
    }
    if (request.probes !== undefined && !Array.isArray(request.probes)) return invalid('"probes" bir dizi olmalı.');
    return true;
  }

  private async execute(job: Job): Promise<void> {
    const startedAt = new Date();
    const startClock = this.clock();
    const request = job.request;
    const requestedMaximum = (request as { limits?: { maxDiagnostics?: unknown } } | null)?.limits?.maxDiagnostics;
    const diagnostics = new DiagnosticCollector(
      this.locale,
      typeof requestedMaximum === 'number' && requestedMaximum > 0
        ? requestedMaximum
        : resolveLimits(this.baseLimits).maxDiagnostics,
    );
    let prepared: PreparedAnalysis | null = null;
    let status: ExecutionStatus = 'failed';
    let solveMs = 0;

    // Çağıranın tutamacı alıp dinleyici eklemesine olanak tanımak için bir tur bekle.
    await Promise.resolve();

    try {
      let numerical: NumericalOptions | null = null;
      let limits: SimulationLimits | null = null;
      if (this.validateRequest(request, diagnostics)) {
        try {
          numerical = resolveNumericalOptions({ ...this.baseNumerical, ...(request.options ?? {}) });
          if (request.environment?.ambientTemperatureC !== undefined && request.options?.temperatureC === undefined) {
            numerical.temperatureC = request.environment.ambientTemperatureC;
          }
          limits = resolveLimits({ ...this.baseLimits, ...(request.limits ?? {}) });
        } catch (error) {
          const detail = error instanceof OptionError ? error.message : String(error);
          diagnostics.add('REQUEST_INVALID', { params: { detail } });
        }
      }
      if (this.project === null) {
        diagnostics.add('REQUEST_INVALID', { params: { detail: 'önce bir proje yüklenmelidir (loadProject).' } });
      }

      if (numerical !== null && limits !== null && this.project !== null && !job.cancelRequested) {
        prepared = prepareAnalysis(
          request,
          {
            project: this.project,
            registry: this.registry,
            definitions: this.definitions,
            numerical,
            limits,
            diagnostics,
          },
          this.clock,
        );
        job.prepared = prepared;
        job.flushPendingChanges();
        job.progress.analysis = prepared.analysis;
        if (job.status === 'pending') job.status = 'running';

        const run = prepared.run;
        const progressInterval = Math.max(0, request.progressIntervalMs ?? 100);
        let lastProgress = this.clock();
        const solveStart = this.clock();
        const realTimeFactor =
          (request.analysis.type === 'transient' || request.analysis.type === 'mixed') &&
          typeof request.analysis.realTimeFactor === 'number' &&
          request.analysis.realTimeFactor > 0
            ? request.analysis.realTimeFactor
            : 0;
        let pausedMs = 0;
        let limitHit = false;
        let coarse = false;

        while (!run.done && !job.cancelRequested) {
          if (job.status === 'paused') {
            const pauseStart = this.clock();
            this.publish(job, run, 'paused', startClock);
            await job.waitWhilePaused();
            pausedMs += this.clock() - pauseStart;
            continue;
          }
          const deadline = this.clock() + this.sliceMs;
          // Gerçek zaman eşlemesi: bir dilimde, dilimin sonundaki duvar saatinin karşılığından
          // öteye hesaplanmaz. Böylece hızlı çözülen devreler de duvar saatinin önüne geçmez ve
          // etkileşimli değişiklikler (buton, potansiyometre) en geç bir dilim sonra uygulanır.
          const horizon =
            realTimeFactor > 0 ? ((deadline - solveStart - pausedMs) / 1000) * realTimeFactor : Number.POSITIVE_INFINITY;
          while (!run.done && run.simulationTime < horizon && this.clock() < deadline) run.step();

          const now = this.clock();
          if (now - solveStart - pausedMs > limits.maxWallTimeMs) {
            diagnostics.add('LIMIT_EXCEEDED', {
              params: { limit: 'maxWallTimeMs', value: Math.round(now - solveStart - pausedMs), max: limits.maxWallTimeMs },
              time: run.simulationTime,
            });
            limitHit = true;
            break;
          }
          if (now - lastProgress >= progressInterval) {
            lastProgress = now;
            this.publish(job, run, 'running', startClock);
          }
          if (realTimeFactor > 0) {
            // Gerçek zaman eşlemesi: simülasyon zamanı duvar saatinin önüne geçtiyse bekle.
            const target = (run.simulationTime / realTimeFactor) * 1000;
            const elapsed = now - solveStart - pausedMs;
            // Geride kaldıysa kaba adımlarla yetişmeye çalışır, yetişince ince adımlara döner.
            const behind: boolean = elapsed - target > (coarse ? CAUGHT_UP_MS : BEHIND_MS);
            if (behind !== coarse) {
              coarse = behind;
              run.setCoarse?.(coarse);
            }
            if (target > elapsed) {
              await new Promise<void>((resolve) => setTimeout(resolve, Math.min(50, target - elapsed)));
              continue;
            }
          }
          await yieldToEventLoop();
        }
        solveMs = this.clock() - solveStart - pausedMs;

        if (job.cancelRequested) {
          status = 'cancelled';
          diagnostics.add('SIM_CANCELLED', {});
          if (job.cancelReason === 'stale') diagnostics.add('STALE_SNAPSHOT', {});
        } else if (limitHit) {
          status = 'partial';
        } else {
          status = run.failed ? 'failed' : 'completed';
        }
      } else if (job.cancelRequested) {
        status = 'cancelled';
        diagnostics.add('SIM_CANCELLED', {});
      }
    } catch (error) {
      // Beklenmeyen iç hata: sonuç uydurulmaz, açık hata olarak bildirilir.
      status = 'failed';
      diagnostics.add('PROJECT_INVALID', {
        params: { detail: `beklenmeyen iç hata: ${error instanceof Error ? error.message : String(error)}` },
      });
    }

    const result = this.assemble(job, prepared, status, diagnostics, startedAt, this.clock() - startClock, solveMs);
    this.jobs.delete(job.id);
    job.status = status === 'completed' ? 'completed' : status === 'cancelled' ? 'cancelled' : 'failed';
    job.progress = {
      ...job.progress,
      status: job.status === 'completed' ? 'completed' : job.status === 'cancelled' ? 'cancelled' : 'failed',
      fraction: status === 'completed' ? 1 : job.progress.fraction,
      simulationTime: result.simulationTime,
      elapsedMs: result.executionDurationMs,
    };
    job.emit();
    if (!this.disposed) {
      this.results.set(job.id, result);
      while (this.results.size > this.resultHistory) {
        const oldest = this.results.keys().next().value;
        if (oldest === undefined) break;
        this.results.delete(oldest);
      }
    }
    job.prepared = null;
    job.resolve(result);
  }

  private publish(job: Job, run: AnalysisRun, status: 'running' | 'paused', startClock: number): void {
    const progress: SimulationProgress = {
      simulationId: job.id,
      analysis: job.progress.analysis,
      fraction: run.fraction,
      simulationTime: run.simulationTime,
      status,
      steps: run.steps,
      elapsedMs: this.clock() - startClock,
    };
    const live = job.prepared?.liveSnapshot?.();
    if (live) {
      progress.components = live.components;
      progress.nodeVoltages = live.nodeVoltages;
    }
    job.progress = progress;
    job.emit();
  }

  private assemble(
    job: Job,
    prepared: PreparedAnalysis | null,
    status: ExecutionStatus,
    diagnostics: DiagnosticCollector,
    startedAt: Date,
    durationMs: number,
    solveMs: number,
  ): SimulationResult {
    const outcome = prepared?.collect() ?? null;
    // Analiz toplama sırasında eklenen tanılamalar (ör. seyreltme bildirimi) dahil edilir.
    const snapshot = outcome?.snapshot ?? null;
    const components: Record<Id, ComponentResult> = snapshot?.components ?? {};
    const performance = prepared?.performance ?? {
      buildMs: 0,
      solveMs: 0,
      totalMs: 0,
      unknowns: 0,
      nonzeros: 0,
      elementCount: 0,
      nodeCount: 0,
    };
    performance.solveMs = solveMs;
    performance.totalMs = durationMs;
    let finalStatus = status;
    if (status === 'completed' && outcome !== null && !outcome.ok) finalStatus = 'failed';

    const result: SimulationResult = {
      schemaVersion: SCHEMA_VERSION,
      simulationId: job.id,
      analysis: prepared?.analysis ?? job.progress.analysis,
      projectId: this.project?.id ?? '',
      projectRevision: this.project?.revision ?? null,
      snapshotId: job.snapshotId,
      status: finalStatus,
      simulationTime: outcome?.simulationTime ?? 0,
      nodeVoltages: snapshot?.nodeVoltages ?? {},
      branchCurrents: snapshot?.branchCurrents ?? {},
      components,
      sources: snapshot?.sources ?? [],
      totalPowerDissipated: snapshot?.totalPowerDissipated ?? 0,
      totalPowerDelivered: snapshot?.totalPowerDelivered ?? 0,
      diagnostics: diagnostics.list(),
      convergence: outcome?.convergence ?? {
        converged: false,
        iterations: 0,
        residualNorm: Number.NaN,
        maxDelta: Number.NaN,
        method: 'none',
        solver: 'none',
        unknowns: 0,
      },
      performance,
      executionDurationMs: durationMs,
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
    };
    if (job.request.requestId !== undefined) result.requestId = job.request.requestId;
    if (outcome?.waveforms !== undefined) result.waveforms = outcome.waveforms;
    if (outcome?.frequencyResponse !== undefined) result.frequencyResponse = outcome.frequencyResponse;
    if (outcome?.sweep !== undefined) result.sweep = outcome.sweep;
    if (outcome?.digitalNodeLevels !== undefined) result.digitalNodeLevels = outcome.digitalNodeLevels;
    return result;
  }
}

/** Yeni bir simülasyon motoru oluşturur (genel API giriş noktası). */
export function createSimulationEngine(options: SimulationEngineOptions = {}): SimulationEngine {
  return new SimulationEngine(options);
}
