/**
 * Runs simulations for the application.
 *
 * The engine of @notreda/simulation works in its own worker; this service owns that worker,
 * translates between the application's circuit and the engine (circuitTranslator,
 * resultTranslator) and keeps the state the simulation workspace displays.
 *
 * Results never outlive the circuit they were computed for:
 * - a bounded analysis whose circuit changed while it ran is reported as cancelled, with a
 *   note, and its values are dropped;
 * - a result that is on display is marked `outdated` as soon as a component value or a
 *   connection changes;
 * - a live simulation takes over changes it can (a pressed button, a turned knob) and is
 *   restarted with the new netlist for every other change.
 */
import { electricalPinOf } from '@notreda/components';
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { SimulationObserver, SimulationSession, SimulationSessionState } from '@notreda/core/src/integration/moduleApis';
import type { ModuleContext } from '@notreda/core/src/integration/moduleTypes';
import type { PinReference, Project, SimulationAnalysis, SimulationAnalysisType, SimulationRequest, SimulationResult } from '@notreda/shared';
import type { ComponentResult, ComponentVisualState, DebugAction, MultimeterConfig, RemoteSimulationHandle, SimulationProgress, SimulationResult as EngineResult, SimulationWorkerClient } from '@notreda/simulation';
import { isBlocked, type TranslatedCircuit } from './circuitTranslator';
import type { MeasuredReading, MeasureRequest, MeasureResponse } from './instrument.worker';
import { createDiagnosticTranslator, failedResult, toContractResult, toLiveResult } from './resultTranslator';
import type { Companion, LiveInput } from './companion';
import { liveInput, liveUpdateFor, planRun, type RunPlan } from './runPlan';
import { absorbSerial, clearSerialLog, EMPTY_SERIAL_LOG, markRestart, readSerialPort, recordSent, type SerialLog } from './serialLog';
import { readSimulationSettings, type MultimeterModeSetting, type SimulationSettings } from './settings';
import { circuitSignature, parameterSignature, topologySignature } from './signature';
import { currentFaults, damageStore, repair } from './damage';
import { absorbNetworks, airwavesOf, clearNetworks, networkStore } from '../network/network';
import { absorbDebugStates, clearDebugReports, debugOf, debugRequest, debugStore, updateDebug } from './debugging';
import { clearFrames, recordFrame, recorderStore, type Frame } from './recorder';
import { applyFaults } from './faults';
import { strainOf, type Strain } from './strain';

export type RunStatus = 'idle' | 'starting' | 'running' | 'paused' | 'completed' | 'failed' | 'stopped';

export interface RunSnapshot {
  status: RunStatus;
  analysisType: SimulationAnalysisType | null;
  /** Progress of a bounded analysis, 0..1; null for a live simulation. */
  fraction: number | null;
  /** Simulated time in seconds. */
  simulatedTime: number | null;
  plan: RunPlan | null;
  /** Result of the engine for the last finished run (waveforms, frequency response, digital traces). */
  native: EngineResult | null;
  /** Latest result in the form of the shared contract (the last state of a running live simulation, or the final result). */
  result: SimulationResult | null;
  /** The result is a state of a simulation that is still running. */
  live: boolean;
  /** A component value or a connection changed after the result was computed. */
  outdated: boolean;
  /**
   * Serial line of every board that has one, by component ID: what it sent and what it was sent
   * during the run (see serialLog.ts). Kept for the whole run, across restarts of a live run.
   */
  serial: Readonly<Record<string, SerialLog>>;
  /**
   * What the parts look like at this moment, by component ID: screens, digits, lamps. An entry
   * keeps its identity as long as nothing visible changed.
   */
  visuals: Readonly<Record<string, ComponentVisualState>>;
  /** How hard every part works at this moment (heat, share of its limits), by component ID. */
  strain: Readonly<Record<string, Strain>>;
  /** Arduino source the engine was given at the last (re)start, by component ID. */
  sketches: Readonly<Record<string, string>>;
}

/** The worker the multimeter readings are computed in, as far as the service uses it. */
export interface InstrumentWorkerLike {
  postMessage(message: MeasureRequest): void;
  addEventListener(type: 'message', listener: (event: { data: MeasureResponse }) => void): void;
  addEventListener(type: 'error', listener: (event: { message?: string }) => void): void;
  terminate(): void;
}

/**
 * Where the computing happens. The application supplies browser workers (workers.ts); tests
 * supply hosts that run in the same process, so that the service is tested as it is.
 */
export interface SimulationWorkers {
  createClient(locale: 'tr' | 'en'): SimulationWorkerClient;
  createInstrumentWorker(): InstrumentWorkerLike;
}

export interface SimulationServiceOptions {
  /** How long the engine may take to accept a circuit before the run is reported as failed. */
  loadTimeoutMs?: number;
  /** How long the engine may take to end a run that was stopped before its worker is replaced. */
  stopTimeoutMs?: number;
}

const DEFAULT_LOAD_TIMEOUT_MS = 20_000;
const DEFAULT_STOP_TIMEOUT_MS = 4_000;
/** The screen is painted at most this often while a companion follows the run more closely. */
const SCREEN_INTERVAL_MS = 90;

const IDLE: RunSnapshot = { status: 'idle', analysisType: null, fraction: null, simulatedTime: null, plan: null, native: null, result: null, live: false, outdated: false, serial: {}, visuals: {}, strain: {}, sketches: {} };

interface ActiveRun {
  observer: SimulationObserver;
  analysis: SimulationAnalysis;
  plan: RunPlan | null;
  handle: RemoteSimulationHandle | null;
  state: SimulationSessionState;
  startedAt: string;
  stopRequested: boolean;
  interactive: boolean;
  /** Incremented by every (re)start, so that a launch that was overtaken ends quietly. */
  generation: number;
  /** When the screen was painted last (ms), while a companion is told more often. */
  shownAt: number;
  /**
   * The project changed while the run was being started or restarted. A change in that window
   * cannot be handed to the engine (there is no running job yet); it is taken over as soon as
   * the job exists, so that the simulation never keeps running an older circuit.
   */
  pendingChange: boolean;
  /** Replaces the worker when a stopped run does not end. */
  stopTimer: ReturnType<typeof setTimeout> | null;
  topology: string;
  parameters: string;
  settingsKey: string;
  signature: string;
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The part of the settings a running simulation follows. The Arduino source is not part of it:
 * a program that is being typed is handed over when the user uploads it (`reload`), as on a real
 * board.
 */
function runSettingsKey(settings: SimulationSettings): string {
  const firmware = Object.entries(settings.firmware).map(([componentId, image]) => `${componentId}:${image.name}:${image.hex.length}`);
  const memories = Object.entries(settings.memories).map(([componentId, image]) => `${componentId}:${image.name}:${image.contents.length}`);
  return JSON.stringify([settings.analysis, settings.instruments.functionGenerator, settings.instruments.powerSupply, settings.instruments.oscilloscope.channels, settings.instruments.logicAnalyzer, firmware, memories]);
}

const lampsOf = ({ screen: _screen, ...rest }: ComponentVisualState): string => JSON.stringify(rest);

/** Two states that look the same; the pixels of a screen are compared only when its revision is the same. */
function looksTheSame(a: ComponentVisualState, b: ComponentVisualState): boolean {
  if (a.screen?.revision !== b.screen?.revision || a.screen?.data !== b.screen?.data || a.screen?.brightness !== b.screen?.brightness) return false;
  return lampsOf(a) === lampsOf(b);
}

/** How hard every part of the circuit works, from what the engine computed for it. */
export function strainsOf(components: Readonly<Record<string, ComponentResult>> | undefined, plan: RunPlan): Readonly<Record<string, Strain>> {
  const strains: Record<string, Strain> = {};
  for (const [componentId, result] of Object.entries(components ?? {})) {
    const component = plan.circuit.components.get(componentId);
    const strain = component && result.modelId !== null ? strainOf(component, result) : null;
    if (strain) strains[componentId] = strain;
  }
  return strains;
}

export class SimulationService {
  readonly store = createStore<RunSnapshot>(IDLE);
  private client: SimulationWorkerClient | null = null;
  private instrumentWorker: InstrumentWorkerLike | null = null;
  private readonly pendingMeasurements = new Map<number, { resolve(reading: MeasuredReading): void; reject(error: Error): void }>();
  private nextMeasurementId = 1;
  private active: ActiveRun | null = null;
  private companion: Companion | null = null;
  private resultSignature = '';
  private readonly unsubscribeProject: () => void;
  private readonly unsubscribeFaults: () => void;
  private disposed = false;

  private readonly loadTimeoutMs: number;
  private readonly stopTimeoutMs: number;

  constructor(
    private readonly context: ModuleContext,
    private readonly workers: SimulationWorkers,
    options: SimulationServiceOptions = {},
  ) {
    this.loadTimeoutMs = options.loadTimeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;
    this.stopTimeoutMs = options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
    this.unsubscribeProject = context.project.subscribe((document) => this.onProjectChanged(document));
    // A part burnt, or a hidden fault was put in: the running circuit goes on without it.
    let faults = currentFaults();
    this.unsubscribeFaults = damageStore.subscribe(() => {
      const next = currentFaults();
      if (next === faults) return;
      faults = next;
      this.reload();
    });
  }

  /** URL of a file in the application's asset folder (example firmware). */
  assetUrl(relativePath: string): string {
    return this.context.assets.resolveUrl(relativePath);
  }

  private get locale(): 'tr' | 'en' {
    return this.context.locale.getLanguage() === 'en' ? 'en' : 'tr';
  }

  private ensureClient(): SimulationWorkerClient {
    if (this.client && !this.client.isTerminated) return this.client;
    this.client = this.workers.createClient(this.locale);
    return this.client;
  }

  /** The engine did not answer in time: a message the user can act on, in the language of the interface. */
  private timeoutError(seconds: number): Error {
    const error = new Error(
      this.locale === 'en'
        ? `The simulation engine did not answer within ${seconds} s. It was restarted; run the simulation again.`
        : `Simülasyon motoru ${seconds} saniye içinde yanıt vermedi. Motor yeniden başlatıldı; simülasyonu tekrar çalıştırın.`,
    );
    error.name = 'SIMULATION_TIMEOUT';
    return error;
  }

  private withTimeout<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(this.timeoutError(Math.round(milliseconds / 1000))), milliseconds);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
  }

  private clearStopTimer(run: ActiveRun): void {
    if (run.stopTimer !== null) clearTimeout(run.stopTimer);
    run.stopTimer = null;
  }

  /** A worker that failed is replaced by a fresh one at the next run. */
  private dropClient(): void {
    const client = this.client;
    this.client = null;
    void client?.terminate().catch(() => undefined);
  }

  /* ---------------------------------------------------------------- */
  /* Runs                                                             */
  /* ---------------------------------------------------------------- */

  start(request: SimulationRequest, observer: SimulationObserver): SimulationSession {
    this.abandonActive();
    // A new run is made with new parts.
    repair();
    clearDebugReports();
    clearNetworks();
    clearFrames();
    const run: ActiveRun = {
      observer,
      analysis: request.analysis,
      plan: null,
      handle: null,
      state: 'running',
      startedAt: new Date().toISOString(),
      stopRequested: false,
      interactive: request.analysis.type === 'interactive',
      generation: 0,
      shownAt: 0,
      pendingChange: false,
      stopTimer: null,
      topology: '',
      parameters: '',
      settingsKey: '',
      signature: '',
    };
    this.active = run;
    this.store.setState({ ...IDLE, status: 'starting', analysisType: request.analysis.type });
    void this.launch(run, request);
    return {
      pause: () => {
        if (this.active === run && run.state === 'running') run.handle?.pause();
      },
      resume: () => {
        if (this.active === run && run.state === 'paused') run.handle?.resume();
      },
      stop: () => this.stop(run),
      getState: () => run.state,
    };
  }

  private async launch(run: ActiveRun, hostRequest: SimulationRequest): Promise<void> {
    const generation = (run.generation += 1);
    const overtaken = (): boolean => this.active !== run || run.generation !== generation;
    try {
      const document = this.context.project.getDocument();
      const settings = this.settingsOf(document);
      // The analysis chosen in the project decides: the host asks for an operating point when the
      // user chose a DC sweep (see planRun).
      const sound = hostRequest.circuit;
      const circuit = document ? applyFaults(sound, currentFaults(), document, (definitionId) => this.context.definitions.resolve(definitionId)) : sound;
      const plan = planRun(circuit === sound ? hostRequest : { ...hostRequest, circuit }, settings, document?.settings.simulation.analysis);
      run.plan = plan;
      // Changes of the project are told from the circuit as it is drawn, not from the one with its faults.
      run.topology = topologySignature(sound);
      run.parameters = parameterSignature(sound);
      run.signature = circuitSignature(sound);
      run.settingsKey = runSettingsKey(settings);
      this.store.setState({ plan, analysisType: plan.request.analysis.type, sketches: plan.sketches });

      // A request the translation knows cannot be solved (an AC sweep without an input, a sweep
      // of a source that is not connected) ends here, with the note that says what is missing.
      if (isBlocked(plan.circuit)) {
        // Reported after `start` has returned its session, like every other result.
        await Promise.resolve();
        if (!overtaken()) this.finish(run, failedResult(plan.request, [...plan.circuit.notes], new Date(run.startedAt)), null);
        return;
      }

      const client = this.ensureClient();
      const loaded = await this.withTimeout(client.loadProject(plan.circuit.project), this.loadTimeoutMs);
      if (overtaken()) return;
      if (run.stopRequested) {
        this.finish(run, failedResult(plan.request, [], new Date(run.startedAt), 'cancelled'), null);
        return;
      }
      if (!loaded.ok) {
        const diagnostics = loaded.diagnostics.map(createDiagnosticTranslator(plan.request, plan.circuit));
        this.finish(run, failedResult(plan.request, [...plan.circuit.notes, ...diagnostics], new Date(run.startedAt)), null);
        return;
      }

      const companion = run.interactive ? this.companion : null;
      const handle = client.start(companion ? { ...plan.circuit.request, progressIntervalMs: companion.intervalMs } : plan.circuit.request);
      run.handle = handle;
      run.state = 'running';
      this.store.setState({ status: 'running' });
      run.observer.onStateChange?.('running');
      if (run.interactive) {
        for (const componentId of plan.circuit.components.keys()) {
          const board = debugOf(componentId);
          if (board.watching) handle.setComponentState(componentId, { debug: debugRequest(board) });
        }
        const { online, answers } = networkStore.getState();
        if (!online || answers.length > 0) for (const componentId of Object.keys(plan.sketches)) handle.setComponentState(componentId, { airwaves: airwavesOf({ online, answers }) });
        if (companion) this.feed(run, companion.begin());
      }
      handle.onProgress((progress) => {
        if (run.handle !== handle || this.active !== run) return;
        try {
          if (this.companion && run.interactive && progress.status === 'running') {
            this.feed(run, this.companion.advance(progress.components ?? {}, progress.simulationTime));
            // The companion is told more often than a screen needs to be painted.
            const now = performance.now();
            if (now - run.shownAt < SCREEN_INTERVAL_MS) return;
            run.shownAt = now;
          }
          this.onProgress(run, progress);
        } catch (error) {
          // A state that cannot be shown must not leave an older one on display as if it were current.
          handle.cancel();
          this.fail(run, error);
        }
      });
      handle.result.then(
        (native) => {
          if (run.handle === handle && this.active === run) this.onFinished(run, native);
        },
        (error: unknown) => {
          if (run.handle === handle && this.active === run) this.fail(run, error);
        },
      );
      // The circuit may have changed while the engine was loading it.
      if (run.pendingChange) {
        run.pendingChange = false;
        const current = this.context.project.getDocument();
        if (current && run.interactive && this.active === run) this.followProject(run, current);
      }
    } catch (error) {
      if (!overtaken()) this.fail(run, error);
    }
  }

  private onProgress(run: ActiveRun, progress: SimulationProgress): void {
    const plan = run.plan;
    if (!plan) return;
    const state: SimulationSessionState = progress.status === 'paused' ? 'paused' : 'running';
    if (state !== run.state) {
      run.state = state;
      run.observer.onStateChange?.(state);
    }
    const simulatedTime = Number.isFinite(progress.simulationTime) ? progress.simulationTime : 0;
    run.observer.onProgress?.(run.interactive ? { simulatedTime } : { fraction: Math.min(1, Math.max(0, progress.fraction)), simulatedTime });
    // The user looks at an earlier moment of the paused run: it stays on display until the run goes on.
    if (state === 'paused' && recorderStore.getState().cursor !== null) {
      this.store.setState({ status: state });
      return;
    }
    const patch: Partial<RunSnapshot> = { status: state, fraction: run.interactive ? null : progress.fraction, simulatedTime };
    if (run.interactive) {
      // The state of the circuit at this moment, for the 3D view and the readings.
      const live = toLiveResult(progress, plan.request, plan.circuit, run.startedAt);
      if (live) {
        patch.result = live;
        patch.live = true;
        patch.outdated = false;
        this.resultSignature = run.signature;
        run.observer.onResult(live);
      }
    }
    const serial = this.absorbSerialStates(progress.components, plan, simulatedTime);
    if (serial) patch.serial = serial;
    patch.visuals = this.visualsOf(progress.components, plan);
    patch.strain = strainsOf(progress.components, plan);
    if (run.interactive) {
      absorbDebugStates(progress.components, simulatedTime);
      absorbNetworks(progress.components);
    }
    this.store.setState(patch);
    if (patch.result) recordFrame({ time: simulatedTime, result: patch.result, visuals: patch.visuals, strain: patch.strain, debug: debugStore.getState().boards });
  }

  /** What the parts of the circuit look like; unchanged parts keep the object they had. */
  private visualsOf(components: Readonly<Record<string, { visual?: ComponentVisualState }>> | undefined, plan: RunPlan): Readonly<Record<string, ComponentVisualState>> {
    const before = this.store.getState().visuals;
    if (!components) return before;
    const after: Record<string, ComponentVisualState> = {};
    let changed = false;
    for (const [componentId, { visual }] of Object.entries(components)) {
      if (!visual || !plan.circuit.components.has(componentId)) continue;
      const old = before[componentId];
      const same = old !== undefined && looksTheSame(old, visual);
      after[componentId] = same ? old : visual;
      if (!same) changed = true;
    }
    return changed || Object.keys(after).length !== Object.keys(before).length ? after : before;
  }

  /**
   * Takes over what the boards of the circuit report about their serial line. Returns the new
   * logs, or null when no report carried anything new.
   */
  private absorbSerialStates(components: Readonly<Record<string, { state?: Record<string, unknown> }>> | undefined, plan: RunPlan, time: number): Record<string, SerialLog> | null {
    if (!components) return null;
    const current = this.store.getState().serial;
    let next: Record<string, SerialLog> | null = null;
    for (const [componentId, component] of Object.entries(components)) {
      if (!plan.circuit.components.has(componentId)) continue;
      const port = readSerialPort(component.state);
      if (!port) continue;
      const before = current[componentId] ?? EMPTY_SERIAL_LOG;
      const after = absorbSerial(before, port, time);
      if (after === before) continue;
      next ??= { ...current };
      next[componentId] = after;
    }
    return next;
  }

  private onFinished(run: ActiveRun, native: EngineResult): void {
    const plan = run.plan as RunPlan;
    let result = toContractResult(native, plan.request, plan.circuit);
    let kept: EngineResult | null = native;
    const document = this.context.project.getDocument();
    if (!run.interactive && result.status === 'completed' && (!document || circuitSignature(document) !== run.signature)) {
      // The circuit is no longer the one that was solved: its values must not be shown.
      result = {
        ...result,
        status: 'cancelled',
        netVoltages: [],
        pinCurrents: [],
        componentStates: [],
        diagnostics: [{ severity: 'warning', code: 'RESULT_OUTDATED', message: this.locale === 'en' ? 'The circuit changed while the simulation was running; the result was discarded.' : 'Simülasyon sürerken devre değişti; sonuç uygulanmadı. Simülasyonu yeniden çalıştırın.' }],
      };
      delete result.sweep;
      kept = null;
    }
    this.finish(run, result, kept);
  }

  private finish(run: ActiveRun, result: SimulationResult, native: EngineResult | null): void {
    if (this.active === run) this.active = null;
    this.clearStopTimer(run);
    run.handle = null;
    const state: SimulationSessionState = result.status === 'completed' ? 'completed' : result.status === 'cancelled' ? 'stopped' : 'failed';
    run.state = state;
    this.resultSignature = run.signature;
    // The last state of the boards: a bounded run (transient) reports its serial output only here.
    const serial = native && run.plan ? this.absorbSerialStates(native.components, run.plan, Number.isFinite(native.simulationTime) ? native.simulationTime : 0) : null;
    this.store.setState({
      status: state,
      native,
      result,
      live: false,
      outdated: false,
      fraction: state === 'completed' && !run.interactive ? 1 : this.store.getState().fraction,
      // The time the run really reached, not the time of its last progress report.
      simulatedTime: native && Number.isFinite(native.simulationTime) ? native.simulationTime : this.store.getState().simulatedTime,
      ...(serial ? { serial } : {}),
      visuals: native && run.plan ? this.visualsOf(native.components, run.plan) : {},
      strain: native && run.plan ? strainsOf(native.components, run.plan) : {},
    });
    run.observer.onResult(result);
    run.observer.onStateChange?.(state);
  }

  private fail(run: ActiveRun, error: unknown): void {
    if (this.active === run) this.active = null;
    this.clearStopTimer(run);
    run.handle = null;
    run.state = 'failed';
    this.context.logger.error('Simulation failed', describe(error));
    this.store.setState({ status: 'failed', live: false, visuals: {}, strain: {} });
    // The worker may be unusable after an error of its own; the next run gets a new one.
    this.dropClient();
    run.observer.onError({ code: error instanceof Error ? error.name : 'SIMULATION_ERROR', message: describe(error) });
  }

  private stop(run: ActiveRun): void {
    if (this.active !== run) return;
    run.stopRequested = true;
    run.handle?.cancel();
    // A worker that is busy with a hard step answers late; one that never answers is replaced,
    // so that the next run does not depend on it.
    if (run.handle && run.stopTimer === null) run.stopTimer = setTimeout(() => this.forceStop(run), this.stopTimeoutMs);
  }

  private forceStop(run: ActiveRun): void {
    run.stopTimer = null;
    if (this.active !== run || !run.plan) return;
    this.context.logger.warn('Simulation worker did not stop in time; it was replaced');
    this.dropClient();
    const message =
      this.locale === 'en'
        ? 'The simulation engine did not answer the stop request and was restarted. The values of the stopped run were discarded.'
        : 'Simülasyon motoru durdurma isteğine yanıt vermedi ve yeniden başlatıldı. Durdurulan çalışmanın değerleri uygulanmadı.';
    this.finish(run, failedResult(run.plan.request, [{ severity: 'warning', code: 'SIMULATION_STOP_TIMEOUT', message }], new Date(run.startedAt), 'cancelled'), null);
  }

  /** A new run replaces the one in progress; the old one ends without reporting. */
  private abandonActive(): void {
    const run = this.active;
    if (!run) return;
    this.active = null;
    this.clearStopTimer(run);
    const handle = run.handle;
    run.handle = null;
    run.state = 'stopped';
    handle?.cancel();
  }

  /* ---------------------------------------------------------------- */
  /* Changes of the project                                           */
  /* ---------------------------------------------------------------- */

  private onProjectChanged(document: Project | null): void {
    if (this.disposed) return;
    const run = this.active;
    if (!document) {
      this.abandonActive();
      this.resultSignature = '';
      this.store.setState(IDLE);
      return;
    }
    if (run?.interactive) {
      // While the engine is loading the circuit there is no job to hand the change to: it is
      // remembered and taken over as soon as the job runs (see `launch`).
      if (!run.plan || !run.handle) run.pendingChange = true;
      else this.followProject(run, document);
      return;
    }
    const snapshot = this.store.getState();
    if (snapshot.result && !snapshot.outdated && !run && this.resultSignature !== circuitSignature(document)) {
      this.store.setState({ outdated: true });
    }
  }

  /**
   * Brings a running live simulation in step with the project: values the engine can take over
   * on the fly are handed to the running job, every other change starts the job again with the
   * new netlist.
   */
  private followProject(run: ActiveRun, document: Project): void {
    if (!run.plan || !run.handle) return;
    const settingsKey = runSettingsKey(this.settingsOf(document));
    if (topologySignature(document) !== run.topology || settingsKey !== run.settingsKey) {
      this.restart(run, document);
      return;
    }
    if (parameterSignature(document) === run.parameters) return;
    const update = liveUpdateFor(run.plan.request.circuit.components, document.components, run.plan.circuit);
    if (update.kind === 'restart') {
      this.restart(run, document);
      return;
    }
    for (const entry of update.updates) run.handle.setComponentState(entry.componentId, entry.state);
    // Keep the translation in step with the document: the next state is reported for these values.
    const request = this.requestFor(document, run.plan.request);
    run.plan = planRun(request, this.settingsOf(document));
    run.parameters = parameterSignature(document);
    run.signature = circuitSignature(document);
    this.store.setState({ plan: run.plan });
  }

  /** The settings of a project, with the programs a companion brings along. */
  private settingsOf(document: Project | null): SimulationSettings {
    const settings = readSimulationSettings(document);
    const programs = this.companion?.programs;
    if (!programs) return settings;
    const without = Object.fromEntries(Object.entries(settings.firmware).filter(([id]) => programs[id] === undefined));
    return { ...settings, firmware: without, sketches: { ...settings.sketches, ...Object.fromEntries(Object.entries(programs).map(([id, source]) => [id, { name: 'program.ino', source }])) } };
  }

  private requestFor(document: Project, previous: SimulationRequest): SimulationRequest {
    const { request } = buildSimulationRequest(document, (definitionId) => this.context.definitions.resolve(definitionId), previous.analysis);
    return { ...request, id: previous.id };
  }

  /**
   * Starts the running live simulation again with the project as it is now (the "upload" of a
   * changed program). Returns false when no live simulation is running.
   */
  reload(): boolean {
    const run = this.active;
    const document = this.context.project.getDocument();
    if (!run?.interactive || !run.plan || !document) return false;
    this.restart(run, document);
    return true;
  }

  /** A live simulation continues with the changed circuit: the running job is replaced. */
  private restart(run: ActiveRun, document: Project): void {
    if (!run.plan) return;
    const handle = run.handle;
    run.handle = null;
    handle?.cancel();
    clearNetworks();
    const snapshot = this.store.getState();
    if (Object.keys(snapshot.serial).length > 0) {
      const time = snapshot.simulatedTime ?? 0;
      this.store.setState({ serial: Object.fromEntries(Object.entries(snapshot.serial).map(([componentId, log]) => [componentId, markRestart(log, time)])) });
    }
    void this.launch(run, this.requestFor(document, { ...run.plan.request, analysis: run.analysis }));
  }

  /* ---------------------------------------------------------------- */
  /* A world around the circuit                                       */
  /* ---------------------------------------------------------------- */

  /**
   * Joins a live run with something that moves with it (the car on its track), or parts them with null. A
   * running simulation starts again, so that both begin at the same moment.
   */
  setCompanion(companion: Companion | null): void {
    if (this.companion === companion) return;
    this.companion = companion;
    this.reload();
  }

  private feed(run: ActiveRun, inputs: readonly LiveInput[]): void {
    if (!run.plan || !run.handle) return;
    for (const { componentId, parameters, serial } of inputs) {
      if (serial && run.plan.circuit.components.has(componentId)) run.handle.setComponentState(componentId, { serialInput: serial });
      const state = liveInput(run.plan.circuit, componentId, parameters);
      if (state && Object.keys(state).length > 0) run.handle.setComponentState(componentId, state);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Serial monitor                                                   */
  /* ---------------------------------------------------------------- */

  /**
   * Sends bytes (one character per byte) to the serial line of a board of the running live
   * simulation. Returns false when there is no live run or the board is not part of it.
   */
  sendSerial(componentId: string, bytes: string): boolean {
    const run = this.active;
    if (!run?.interactive || !run.handle || !run.plan?.circuit.components.has(componentId) || bytes.length === 0) return false;
    if (run.state !== 'running' && run.state !== 'paused') return false;
    run.handle.setComponentState(componentId, { serialInput: bytes });
    const snapshot = this.store.getState();
    const log = snapshot.serial[componentId] ?? EMPTY_SERIAL_LOG;
    this.store.setState({ serial: { ...snapshot.serial, [componentId]: recordSent(log, bytes, snapshot.simulatedTime ?? 0) } });
    return true;
  }

  /**
   * Hands breakpoints and commands to the debugger of a board. Returns false when no live run has the board;
   * the breakpoints are then handed over when the next one starts.
   */
  debug(componentId: string, action?: DebugAction): boolean {
    const board = action ? updateDebug(componentId, { serial: debugOf(componentId).serial + 1 }) : debugOf(componentId);
    const run = this.active;
    if (!run?.interactive || !run.handle || !run.plan?.circuit.components.has(componentId)) return false;
    run.handle.setComponentState(componentId, { debug: debugRequest(board, action) });
    return true;
  }

  /** Hands something to the virtual network of a board: a request of its web page, or changed conditions. */
  transmit(componentId: string, state: { webRequest: string } | { airwaves: string }): boolean {
    const run = this.active;
    if (!run?.interactive || !run.handle || !run.plan?.circuit.components.has(componentId)) return false;
    run.handle.setComponentState(componentId, state);
    return true;
  }

  /** Shows a recorded moment in place of the newest one. */
  display(frame: Frame): void {
    this.store.setState({ result: frame.result, visuals: frame.visuals, strain: frame.strain, simulatedTime: frame.time });
    const { boards } = debugStore.getState();
    debugStore.setState({ boards: Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, { ...board, report: frame.debug[id]?.report ?? null }])) });
  }

  /** Empties the serial log of a board (what it sent before does not come back). */
  clearSerial(componentId: string): void {
    const snapshot = this.store.getState();
    const log = snapshot.serial[componentId];
    if (!log) return;
    this.store.setState({ serial: { ...snapshot.serial, [componentId]: clearSerialLog(log) } });
  }

  /**
   * What a run of the given project would hand to the engine now: the circuit with the virtual
   * sources that are switched on and the analysis chosen in the project. Nothing is run.
   */
  planFor(document: Project): RunPlan {
    const { request } = buildSimulationRequest(document, (definitionId) => this.context.definitions.resolve(definitionId));
    return planRun(request, readSimulationSettings(document), document.settings.simulation.analysis);
  }

  /* ---------------------------------------------------------------- */
  /* Multimeter                                                       */
  /* ---------------------------------------------------------------- */

  /**
   * Takes a reading on the circuit as it is now, with the virtual sources that are switched on.
   * Pins are given in terms of the application; the reading is computed by the engine's
   * multimeter in a worker.
   */
  async measure(mode: MultimeterModeSetting, positive: PinReference | null, negative: PinReference | null): Promise<MeasuredReading> {
    const document = this.context.project.getDocument();
    if (!document) throw new Error(this.locale === 'en' ? 'No project is open.' : 'Açık proje yok.');
    const settings = readSimulationSettings(document);
    const { request } = buildSimulationRequest(document, (definitionId) => this.context.definitions.resolve(definitionId), { type: 'dc-operating-point' });
    const plan = planRun(request, settings);
    const current = mode === 'dc-current' || mode === 'ac-current';
    const config: MultimeterConfig = { mode };
    const missing = this.locale === 'en' ? 'The probe is not connected to a pin of the circuit.' : 'Prob devredeki bir pine bağlı değil.';
    if (current) {
      // The meter is inserted in series at this pin.
      const pin = positive ? this.seriesPin(plan.circuit, positive) : undefined;
      if (!pin) throw new Error(missing);
      config.seriesPin = pin;
    } else {
      const high = positive ? plan.circuit.enginePinFor(positive) : undefined;
      const low = negative ? plan.circuit.enginePinFor(negative) : undefined;
      if (!high || !low) throw new Error(missing);
      config.positive = high;
      config.negative = low;
    }
    if (mode === 'ac-voltage' || mode === 'ac-current') {
      // Five periods of the function generator after two periods of settling, or 100 ms without one.
      const generator = settings.instruments.functionGenerator;
      const period = generator.enabled && generator.waveform !== 'dc' ? 1 / generator.frequency : 0.02;
      config.window = { duration: period * 5, settle: period * 2 };
    }
    // The reading is taken under the conditions of the simulation: same temperature, same sensor inputs.
    const { options, environment } = plan.circuit.request;
    return this.postMeasurement({
      id: 0,
      project: plan.circuit.project,
      config,
      locale: this.locale,
      ...(options ? { numerical: options } : {}),
      ...(environment ? { environment } : {}),
    });
  }

  private seriesPin(circuit: TranslatedCircuit, pin: PinReference): PinReference | undefined {
    // The current of a pin is measured at the pin itself, not somewhere else on its net.
    const component = circuit.components.get(pin.componentId);
    if (!component || component.role !== 'model' || !component.definition) return undefined;
    const modelPin = component.modelPinsOfElectricalPin.get(electricalPinOf(component.definition, pin.pinId))?.[0];
    return modelPin !== undefined ? { componentId: pin.componentId, pinId: modelPin } : undefined;
  }

  private postMeasurement(request: MeasureRequest): Promise<MeasuredReading> {
    if (!this.instrumentWorker) {
      const worker = this.workers.createInstrumentWorker();
      worker.addEventListener('message', (event) => {
        const pending = this.pendingMeasurements.get(event.data.id);
        if (!pending) return;
        this.pendingMeasurements.delete(event.data.id);
        if (event.data.ok) pending.resolve(event.data.reading);
        else pending.reject(new Error(event.data.message));
      });
      worker.addEventListener('error', (event) => {
        for (const pending of this.pendingMeasurements.values()) pending.reject(new Error(event.message || 'Instrument worker failed'));
        this.pendingMeasurements.clear();
        this.instrumentWorker?.terminate();
        this.instrumentWorker = null;
      });
      this.instrumentWorker = worker;
    }
    const id = this.nextMeasurementId;
    this.nextMeasurementId += 1;
    return new Promise<MeasuredReading>((resolve, reject) => {
      this.pendingMeasurements.set(id, { resolve, reject });
      this.instrumentWorker?.postMessage({ ...request, id });
    });
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeProject();
    this.unsubscribeFaults();
    this.abandonActive();
    for (const pending of this.pendingMeasurements.values()) pending.reject(new Error('Simulation module was deactivated'));
    this.pendingMeasurements.clear();
    this.instrumentWorker?.terminate();
    this.instrumentWorker = null;
    const client = this.client;
    this.client = null;
    void client?.dispose().catch(() => undefined);
    this.store.setState(IDLE);
  }
}
