/**
 * Saf sayısal (olay güdümlü) analiz.
 *
 * Her elektriksel düğüm bir mantık sinyalidir; sayısal modeller doğrudan bu
 * sinyallere bağlanır (analog çözüm yapılmaz). Yaygın analog yardımcı
 * bileşenler mantık düzeyinde uyarlanır:
 *   - toprak → güçlü L; toprak referanslı DC kaynak artı ucu → güçlü H (besleme rayı)
 *   - bir ucu raya bağlı direnç → diğer uçta zayıf sürücü (çekme direnci)
 *   - bir ucu raya bağlı anahtar/buton → kapalıyken güçlü sürücü, açıkken Z
 * Diğer analog bileşenler yok sayılır ve bilgi tanılamasıyla bildirilir; bu
 * devreler için karma sinyal (geçici durum) analizi kullanılmalıdır.
 */

import { probeShapeError } from '../analysis/probes.ts';
import type { AnalysisRun } from '../analysis/run.ts';
import type { ElectricalNode } from '../connectivity/analyzer.ts';
import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { ModelRegistry } from '../models/registry.ts';
import type { ParamReader } from '../models/types.ts';
import { analyzeProject } from '../netlist/builder.ts';
import type { AnalyzedProject } from '../netlist/builder.ts';
import type { ResolvedComponent } from '../netlist/resolve.ts';
import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type {
  ComponentDefinition,
  ComponentResult,
  ConvergenceInfo,
  DigitalAnalysisSpec,
  DigitalTrace,
  Id,
  ParameterMap,
  PinReference,
  ProbeRequest,
  Project,
  ScheduledStateChange,
  SimulationLimits,
  WaveformSet,
} from '../shared/types.ts';
import type { DigitalBuildContext, StateChangeHandler } from './buildContext.ts';
import { busesOf } from './buses.ts';
import { LogicInput, logicSymbol } from './devices.ts';
import { DigitalKernel, psToSeconds, secondsToPs } from './kernel.ts';
import type { DigitalDevice } from './kernel.ts';
import type { AnalogPort, ResistancePort } from './ports.ts';

/** Sayısal iz kaydedici: sinyal başına sınırlı sayıda (zaman, durum) olayı. */
export class DigitalTraceRecorder {
  readonly id: string;
  readonly label: string;
  readonly pin: PinReference | undefined;
  private times: Float64Array;
  private states: Uint8Array;
  private count = 0;
  private readonly maxEvents: number;
  truncated = false;

  constructor(id: string, label: string, pin: PinReference | undefined, maxEvents: number) {
    this.id = id;
    this.label = label;
    this.pin = pin;
    this.maxEvents = Math.max(2, maxEvents);
    const initial = Math.min(64, this.maxEvents);
    this.times = new Float64Array(initial);
    this.states = new Uint8Array(initial);
  }

  push(timePs: number, value: number): void {
    if (this.count > 0 && this.states[this.count - 1] === value) return;
    // Aynı andaki ardışık değişikliklerde (delta çevrimleri) yalnızca son değer tutulur.
    const time = psToSeconds(timePs);
    if (this.count > 0 && this.times[this.count - 1] === time) {
      this.states[this.count - 1] = value;
      if (this.count > 1 && this.states[this.count - 2] === value) this.count--;
      return;
    }
    if (this.count >= this.maxEvents) {
      this.truncated = true;
      return;
    }
    if (this.count === this.times.length) {
      const capacity = Math.min(this.maxEvents, this.times.length * 2);
      const times = new Float64Array(capacity);
      times.set(this.times);
      const states = new Uint8Array(capacity);
      states.set(this.states);
      this.times = times;
      this.states = states;
    }
    this.times[this.count] = time;
    this.states[this.count] = value;
    this.count++;
  }

  /** Henüz olay yoksa t = 0 için başlangıç değerini yazar (iz her zaman t = 0'dan başlar). */
  seed(value: number): void {
    if (this.count === 0) this.push(0, value);
  }

  finish(): DigitalTrace {
    const trace: DigitalTrace = {
      id: this.id,
      label: this.label,
      times: this.times.slice(0, this.count),
      states: this.states.slice(0, this.count),
    };
    if (this.pin !== undefined) trace.pin = this.pin;
    return trace;
  }
}

export interface DigitalOutput {
  ok: boolean;
  convergence: ConvergenceInfo;
  waveforms: WaveformSet;
  components: Record<Id, ComponentResult>;
  /** Düğüm kimliği → son mantık seviyesi simgesi. */
  nodeLevels: Record<Id, 'L' | 'H' | 'X' | 'Z'>;
  simulationTime: number;
  events: number;
}

export interface DigitalRunOptions {
  registry: ModelRegistry;
  definitions?: readonly ComponentDefinition[];
  limits: SimulationLimits;
  diagnostics: DiagnosticCollector;
  probes?: readonly ProbeRequest[] | undefined;
}

const SLICES = 400;

export class DigitalRun implements AnalysisRun {
  done = false;
  failed = false;
  fraction = 0;
  simulationTime = 0;
  steps = 0;
  readonly kernel: DigitalKernel;

  private readonly diagnostics: DiagnosticCollector;
  private readonly analyzed: AnalyzedProject | null = null;
  private readonly stopPs: number = 0;
  private readonly slicePs: number = 1;
  private readonly signalOfNode: number[] = [];
  private readonly nodeOfSignal = new Map<number, ElectricalNode>();
  private readonly recorders = new Map<number, DigitalTraceRecorder[]>();
  private readonly allRecorders: DigitalTraceRecorder[] = [];
  private readonly handlers = new Map<Id, StateChangeHandler[]>();
  private readonly componentState = new Map<Id, ParameterMap>();
  private pending: ScheduledStateChange[] = [];
  private cursor = 0;
  private reportedIssues = 0;
  private readonly digitalComponents = new Set<Id>();
  private readonly signalOwners = new Map<number, PinReference>();
  private maxTraceEvents = 0;

  constructor(project: Project, spec: DigitalAnalysisSpec, options: DigitalRunOptions) {
    const { diagnostics, limits } = options;
    this.diagnostics = diagnostics;
    this.kernel = new DigitalKernel({ maxEvents: limits.maxDigitalEvents, maxDeltaCycles: limits.maxDeltaCycles, maxMcuCycles: limits.maxMcuCycles, maxFirmwareBytes: limits.maxFirmwareBytes });

    if (!Number.isFinite(spec.stopTime) || !(spec.stopTime > 0)) {
      diagnostics.add('REQUEST_INVALID', { params: { detail: 'sayısal analiz: bitiş zamanı pozitif ve sonlu olmalı.' } });
      this.fail();
      return;
    }
    this.stopPs = secondsToPs(spec.stopTime);
    this.slicePs = Math.max(1, Math.ceil(this.stopPs / SLICES));

    const analyzeOptions: Parameters<typeof analyzeProject>[1] = { registry: options.registry, diagnostics };
    if (options.definitions !== undefined) analyzeOptions.definitions = options.definitions;
    this.analyzed = analyzeProject(project, analyzeOptions);
    if (diagnostics.hasErrors()) {
      this.fail();
      return;
    }
    const { resolved, connectivity } = this.analyzed;
    const kernel = this.kernel;

    // Düğüm → sinyal
    for (const node of connectivity.nodes) {
      const signal = kernel.addSignal(node.id);
      this.signalOfNode[node.index] = signal;
      this.nodeOfSignal.set(signal, node);
    }
    const signalOfPin = (componentId: Id, pinId: string): number | undefined => {
      const nodeIndex = connectivity.nodeOfPin(componentId, pinId);
      return nodeIndex === undefined ? undefined : this.signalOfNode[nodeIndex];
    };

    // Besleme rayları: toprak → L, toprak referanslı DC kaynak → H
    const railLevel = new Map<number, LogicValue>();
    for (const node of connectivity.nodes) {
      if (node.isGround) railLevel.set(node.index, LOGIC_LOW);
    }
    for (const island of connectivity.islands) {
      // Toprağı ve kaynağı olmayan (saf mantık) devrede otomatik seçilen referans düğümü bir ray DEĞİLDİR.
      if (!island.hasExplicitGround && !island.hasSource) continue;
      for (const reference of island.referenceNodes) if (!railLevel.has(reference)) railLevel.set(reference, LOGIC_LOW);
    }
    const active = resolved.filter(
      (component) => component.status === 'electrical' && !connectivity.disconnectedComponentIds.has(component.instance.id),
    );
    for (const component of active) {
      const model = component.model;
      if (model?.sourceTerminals === undefined || model.buildDigital !== undefined) continue;
      const positivePin = component.definitionPinOf.get(model.sourceTerminals[0]);
      const negativePin = component.definitionPinOf.get(model.sourceTerminals[1]);
      if (positivePin === undefined || negativePin === undefined) continue;
      const positive = connectivity.nodeOfPin(component.instance.id, positivePin);
      const negative = connectivity.nodeOfPin(component.instance.id, negativePin);
      if (positive === undefined || negative === undefined) continue;
      const voltage = component.params.numOr('voltage', Number.NaN);
      const steady = component.params.strOr('waveform', 'dc') === 'dc';
      if (railLevel.get(negative) === LOGIC_LOW && steady && Number.isFinite(voltage)) {
        railLevel.set(positive, voltage >= 1 ? LOGIC_HIGH : LOGIC_LOW);
      }
    }
    let railIndex = 0;
    for (const [nodeIndex, level] of railLevel) {
      const signal = this.signalOfNode[nodeIndex] as number;
      const driver = kernel.addDriver(signal, null, 'strong');
      kernel.addDevice(new LogicInput(`__rail_${railIndex++}`, '__engine__', driver, level));
      busesOf(kernel).noteRail(signal);
    }

    // Bileşenler
    for (const component of active) {
      const model = component.model;
      if (model === null) continue;
      const componentId = component.instance.id;
      this.componentState.set(componentId, component.state);
      if (model.buildDigital !== undefined) {
        this.digitalComponents.add(componentId);
        try {
          model.buildDigital(this.buildContext(component, signalOfPin));
        } catch (error) {
          diagnostics.add('PARAM_INVALID', {
            params: {
              componentId,
              parameter: typeof (error as { parameter?: unknown }).parameter === 'string' ? (error as { parameter: string }).parameter : '?',
              value: String((error as { value?: unknown }).value ?? '?'),
              detail: error instanceof Error ? error.message : String(error),
            },
            componentIds: [componentId],
            dedupeKey: `build|${componentId}`,
          });
        }
        continue;
      }
      if (model.isGround || model.sourceTerminals !== undefined || model.domain === 'connectivity') continue;
      if (!this.adaptAnalog(component, railLevel, signalOfPin)) {
        diagnostics.add('DIG_COMPONENT_IGNORED', {
          params: { componentId, modelId: model.modelId },
          componentIds: [componentId],
        });
      }
    }
    if (diagnostics.hasErrors()) {
      this.fail();
      return;
    }

    // Kayıt: istenen bacaklar veya (istek yoksa) tüm düğümler
    const maxEvents = Math.max(16, Math.min(spec.maxPoints ?? limits.maxWaveformPoints, limits.maxWaveformPoints));
    this.maxTraceEvents = maxEvents;
    const wellFormed = (options.probes ?? []).filter((probe) => {
      const shapeError = probeShapeError(probe);
      if (shapeError !== null) diagnostics.add('PROBE_UNRESOLVED', { params: { detail: shapeError }, dedupeKey: `probe|${shapeError}` });
      return shapeError === null;
    });
    const requested = wellFormed.filter((probe) => probe.kind === 'digital-pin' || probe.kind === 'pin-voltage' || probe.kind === 'node-voltage');
    if (requested.length > 0) {
      for (const probe of requested) {
        if (probe.kind === 'node-voltage') {
          const node = connectivity.nodes.find((candidate) => candidate.id === probe.nodeId);
          if (node === undefined) {
            diagnostics.add('PROBE_UNRESOLVED', { params: { detail: `sonda: "${probe.nodeId}" düğümü bulunamadı.` } });
            continue;
          }
          this.record(this.signalOfNode[node.index] as number, probe.id ?? `d(${node.id})`, `D(${node.id})`, undefined, maxEvents);
          continue;
        }
        const resolvedComponent = resolved.find((component) => component.instance.id === probe.pin.componentId);
        const canonical = resolvedComponent?.connectivity.resolvePin(probe.pin.pinId);
        const signal = canonical === undefined ? undefined : signalOfPin(probe.pin.componentId, canonical);
        if (signal === undefined) {
          diagnostics.add('PROBE_UNRESOLVED', {
            params: { detail: `sonda: "${probe.pin.componentId}.${probe.pin.pinId}" bacağı bulunamadı.` },
          });
          continue;
        }
        const label = `${probe.pin.componentId}.${probe.pin.pinId}`;
        this.record(signal, probe.id ?? `d(${label})`, `D(${label})`, probe.pin, maxEvents);
      }
    } else {
      let count = 0;
      for (const node of connectivity.nodes) {
        // Yalnızca bildirilen ağlar izlenir; tek bacaklı örtük düğümler (bağlanmamış bacaklar) atlanır.
        if (node.netIds.length === 0 && node.pins.length <= 1) continue;
        if (count++ >= limits.maxWaveformSignals) break;
        this.record(this.signalOfNode[node.index] as number, `d(${node.id})`, `D(${node.name})`, undefined, maxEvents);
      }
    }
    kernel.addObserver((signal, value, timePs) => {
      const list = this.recorders.get(signal);
      if (list === undefined) return;
      for (const recorder of list) recorder.push(timePs, value);
    });

    // Zamanlanmış durum değişiklikleri
    for (const event of spec.events ?? []) {
      if (typeof event !== 'object' || event === null || !Number.isFinite(event.time) || event.time < 0 || typeof event.componentId !== 'string') {
        diagnostics.add('REQUEST_INVALID', { params: { detail: 'sayısal analiz: olay tanımı { time >= 0, componentId, state } biçiminde olmalı.' } });
        this.fail();
        return;
      }
      if (!this.componentState.has(event.componentId)) {
        diagnostics.add('REQUEST_INVALID', {
          params: { detail: `zamanlanmış olay bilinmeyen bileşene işaret ediyor: "${event.componentId}".` },
          componentIds: [event.componentId],
        });
        this.fail();
        return;
      }
    }
    this.pending = (spec.events ?? []).slice().sort((a, b) => a.time - b.time);

    kernel.initialize();
    for (const [signal, list] of this.recorders) {
      for (const recorder of list) recorder.seed(kernel.read(signal));
    }
    this.reportIssues();
    // Sürülmeyen girişler
    for (const [signal, owner] of this.signalOwners) {
      if (kernel.read(signal) === LOGIC_HIGH_Z) {
        diagnostics.add('DIG_FLOATING_INPUT', {
          params: { componentId: owner.componentId, pinId: owner.pinId },
          componentIds: [owner.componentId],
          pins: [owner],
        });
      }
    }
  }

  private fail(): void {
    this.failed = true;
    this.done = true;
  }

  private record(signal: number, id: string, label: string, pin: PinReference | undefined, maxEvents: number): void {
    const recorder = new DigitalTraceRecorder(id, label, pin, maxEvents);
    const list = this.recorders.get(signal);
    if (list === undefined) this.recorders.set(signal, [recorder]);
    else list.push(recorder);
    this.allRecorders.push(recorder);
  }

  private buildContext(
    component: ResolvedComponent,
    signalOfPin: (componentId: Id, pinId: string) => number | undefined,
  ): DigitalBuildContext {
    const kernel = this.kernel;
    const componentId = component.instance.id;
    const connectivity = (this.analyzed as AnalyzedProject).connectivity;
    const privateSignals = new Map<string, number>();
    const signalFor = (pin: string): number => {
      const definitionPin = component.definitionPinOf.get(pin);
      const signal = definitionPin === undefined ? undefined : signalOfPin(componentId, definitionPin);
      if (signal !== undefined) return signal;
      let created = privateSignals.get(pin);
      if (created === undefined) {
        created = kernel.addSignal(`${componentId}#pin:${pin}`);
        privateSignals.set(pin, created);
      }
      return created;
    };
    const ownerOf = (pin: string): PinReference => ({
      componentId,
      pinId: component.definitionPinOf.get(pin) ?? pin,
    });
    const nominal = component.params.numOr('nominalSupply', 5);
    const handlers = this.handlers;
    const signalOwners = this.signalOwners;
    return {
      componentId,
      definitionId: component.instance.definitionId,
      params: component.params,
      state: component.state,
      kernel,
      diagnostics: this.diagnostics,
      mixed: false,
      input(pin: string): number {
        const signal = signalFor(pin);
        if (!signalOwners.has(signal)) signalOwners.set(signal, ownerOf(pin));
        busesOf(kernel).noteListener(signal, componentId);
        return signal;
      },
      output(pin: string, options = {}): number {
        // İtme-çekme çıkış hiçbir zaman yüksek empedans olmaz: ilk değerlendirmeye kadar belirsizdir (X).
        const floating = options.drive === 'tri-state' || options.drive === 'open-drain';
        return kernel.addDriver(signalFor(pin), ownerOf(pin), options.strength ?? 'strong', floating ? LOGIC_HIGH_Z : LOGIC_UNKNOWN);
      },
      bidirectional(pin: string): { signal: number; driver: number } {
        const signal = signalFor(pin);
        return { signal, driver: kernel.addDriver(signal, ownerOf(pin), 'strong') };
      },
      isConnected(pin: string): boolean {
        const definitionPin = component.definitionPinOf.get(pin);
        if (definitionPin === undefined) return false;
        const nodeIndex = connectivity.nodeOfPin(componentId, definitionPin);
        if (nodeIndex === undefined) return false;
        // Tek bacaklı örtük düğüm "bağlı" sayılmaz (analog kurulumdaki tanımla aynı).
        const node = connectivity.nodes[nodeIndex] as ElectricalNode;
        return node.electricalPinCount > 1 || node.isGround;
      },
      analogInput(pin: string): () => number {
        const signal = signalFor(pin);
        return () => {
          const value = kernel.read(signal);
          return value === LOGIC_HIGH ? nominal : value === LOGIC_LOW ? 0 : Number.NaN;
        };
      },
      analogOutput(pin: string): AnalogPort {
        // Gerilim yoktur: çıkış, beslemenin yarısına göre en yakın mantık seviyesine yuvarlanır.
        const driver = kernel.addDriver(signalFor(pin), ownerOf(pin), 'strong', LOGIC_HIGH_Z);
        return {
          set(volts: number | null): void {
            kernel.schedule(driver, volts === null ? LOGIC_HIGH_Z : volts >= nominal / 2 ? LOGIC_HIGH : LOGIC_LOW, 0);
          },
        };
      },
      link: (): ResistancePort => ({
        set(): void {
          /* saf sayısal analizde direnç yoktur */
        },
      }),
      net(pin: string): number {
        return (this as DigitalBuildContext).isConnected(pin) ? signalFor(pin) : -1;
      },
      supplyVoltage: () => nominal,
      powered: () => true,
      elementId: (suffix?: string) => (suffix === undefined ? componentId : `${componentId}:${suffix}`),
      add: (device: DigitalDevice) => kernel.addDevice(device),
      onStateChange(handler: StateChangeHandler): void {
        const list = handlers.get(componentId);
        if (list === undefined) handlers.set(componentId, [handler]);
        else list.push(handler);
      },
    };
  }

  /** Raya bağlı direnç ve anahtarları mantık sürücüsüne çevirir. */
  private adaptAnalog(
    component: ResolvedComponent,
    railLevel: Map<number, LogicValue>,
    signalOfPin: (componentId: Id, pinId: string) => number | undefined,
  ): boolean {
    const model = component.model;
    if (model === null || this.analyzed === null) return false;
    const componentId = component.instance.id;
    const connectivity = this.analyzed.connectivity;
    const twoPin = (first: string, second: string): { rail: LogicValue; signal: number; pin: string } | null => {
      const pinA = component.definitionPinOf.get(first);
      const pinB = component.definitionPinOf.get(second);
      if (pinA === undefined || pinB === undefined) return null;
      const nodeA = connectivity.nodeOfPin(componentId, pinA);
      const nodeB = connectivity.nodeOfPin(componentId, pinB);
      if (nodeA === undefined || nodeB === undefined) return null;
      const levelA = railLevel.get(nodeA);
      const levelB = railLevel.get(nodeB);
      if (levelA !== undefined && levelB === undefined) {
        const signal = signalOfPin(componentId, pinB);
        return signal === undefined ? null : { rail: levelA, signal, pin: pinB };
      }
      if (levelB !== undefined && levelA === undefined) {
        const signal = signalOfPin(componentId, pinA);
        return signal === undefined ? null : { rail: levelB, signal, pin: pinA };
      }
      return null;
    };
    const params: ParamReader = component.params;
    if (model.modelId === 'resistor') {
      const link = twoPin('a', 'b');
      if (link === null) return false;
      const driver = this.kernel.addDriver(link.signal, { componentId, pinId: link.pin }, 'weak');
      this.kernel.addDevice(new LogicInput(componentId, componentId, driver, link.rail));
      return true;
    }
    if (model.modelId === 'switch-spst' || model.modelId === 'push-button') {
      const link = twoPin('a', 'b');
      if (link === null) return false;
      const closedOf = (state: ParameterMap): boolean => {
        if (model.modelId === 'switch-spst') return state.closed === true || (state.closed === undefined && params.bool('closed'));
        const pressed = state.pressed === true || (state.pressed === undefined && params.bool('pressed'));
        return pressed !== params.bool('normallyClosed');
      };
      const driver = this.kernel.addDriver(link.signal, { componentId, pinId: link.pin }, 'strong');
      const input = new LogicInput(componentId, componentId, driver, closedOf(component.state) ? link.rail : LOGIC_HIGH_Z);
      this.kernel.addDevice(input);
      const list = this.handlers.get(componentId) ?? [];
      list.push((state, kernel, timePs) => input.setAt(kernel, closedOf(state) ? link.rail : LOGIC_HIGH_Z, timePs));
      this.handlers.set(componentId, list);
      return true;
    }
    return false;
  }

  /** Etkileşimli durum değişikliği: geçerli simülasyon zamanında uygulanır. */
  queueStateChange(componentId: Id, state: ParameterMap): void {
    this.applyState(componentId, state, this.kernel.timePs);
  }

  private applyState(componentId: Id, state: ParameterMap, timePs: number): void {
    const current = this.componentState.get(componentId);
    if (current === undefined) return;
    Object.assign(current, state);
    for (const handler of this.handlers.get(componentId) ?? []) handler(current, this.kernel, timePs);
  }

  private reportIssues(): void {
    const issues = this.kernel.issues;
    for (; this.reportedIssues < issues.length; this.reportedIssues++) {
      const issue = issues[this.reportedIssues] as (typeof issues)[number];
      const time = psToSeconds(issue.timePs);
      if (issue.kind === 'conflict') {
        const node = issue.signal === undefined ? undefined : this.nodeOfSignal.get(issue.signal);
        const name = node?.id ?? (issue.signal === undefined ? '?' : this.kernel.signalName(issue.signal));
        const input: Parameters<DiagnosticCollector['add']>[1] = {
          params: { net: name },
          pins: issue.owners ?? [],
          componentIds: Array.from(new Set((issue.owners ?? []).map((owner) => owner.componentId))),
          time,
          dedupeKey: `conflict|${name}`,
        };
        if (node !== undefined) input.netIds = [node.id];
        this.diagnostics.add('DIG_OUTPUT_CONFLICT', input);
      } else if (issue.kind === 'unstable-loop') {
        this.diagnostics.add('DIG_UNSTABLE_LOOP', { params: { time: `${Number(time.toPrecision(6))} s` }, time });
      } else {
        this.diagnostics.add('DIG_EVENT_LIMIT', { params: { max: this.kernel.limits.maxEvents }, time });
      }
    }
  }

  step(): void {
    if (this.done) return;
    const kernel = this.kernel;
    let target = Math.min(this.stopPs, kernel.timePs + this.slicePs);
    // Zamanlanmış durum değişiklikleri: tam zamanında uygulanır.
    while (this.cursor < this.pending.length) {
      const event = this.pending[this.cursor] as ScheduledStateChange;
      const eventPs = secondsToPs(event.time);
      if (eventPs > target) break;
      if (eventPs > kernel.timePs) kernel.run(Math.max(kernel.timePs, eventPs - 1));
      this.applyState(event.componentId, event.state, eventPs);
      this.cursor++;
      target = Math.max(target, eventPs);
    }
    kernel.run(target);
    this.reportIssues();
    this.steps++;
    this.simulationTime = psToSeconds(kernel.timePs);
    this.fraction = Math.min(1, kernel.timePs / this.stopPs);
    if (kernel.halt !== 'none') {
      this.fail();
      return;
    }
    if (kernel.timePs >= this.stopPs) this.done = true;
  }

  output(): DigitalOutput {
    const kernel = this.kernel;
    let truncated = false;
    const digital = this.allRecorders.map((recorder) => {
      if (recorder.truncated) truncated = true;
      return recorder.finish();
    });
    if (truncated) {
      this.diagnostics.add('DIG_TRACE_TRUNCATED', { params: { max: this.maxTraceEvents } });
    }
    const nodeLevels: Record<Id, 'L' | 'H' | 'X' | 'Z'> = {};
    const components: Record<Id, ComponentResult> = {};
    if (this.analyzed !== null) {
      for (const node of this.analyzed.connectivity.nodes) {
        nodeLevels[node.id] = logicSymbol(kernel.read(this.signalOfNode[node.index] as number));
      }
      const described = kernel.describeDevices();
      const visuals = kernel.visualsOfDevices();
      for (const component of this.analyzed.resolved) {
        const componentId = component.instance.id;
        const levels: Record<string, 'L' | 'H' | 'X' | 'Z'> = {};
        for (const pinId of component.connectivity.pinIds) {
          const nodeIndex = this.analyzed.connectivity.nodeOfPin(componentId, pinId);
          if (nodeIndex === undefined) continue;
          levels[pinId] = logicSymbol(kernel.read(this.signalOfNode[nodeIndex] as number));
        }
        components[componentId] = {
          componentId,
          modelId: component.model?.modelId ?? null,
          pinVoltages: {},
          pinCurrents: {},
          power: 0,
          quantities: {},
          state: described.get(componentId) ?? {},
          visual: { digitalLevels: levels, ...visuals.get(componentId) },
        };
      }
    }
    return {
      ok: !this.failed && this.done,
      convergence: {
        converged: !this.failed,
        iterations: kernel.eventCount,
        residualNorm: 0,
        maxDelta: 0,
        method: 'none',
        solver: 'none',
        unknowns: kernel.signalCount,
      },
      waveforms: { time: new Float64Array(0), signals: [], digital, decimated: truncated, storedEvery: 1 },
      components,
      nodeLevels,
      simulationTime: psToSeconds(kernel.timePs),
      events: kernel.eventCount,
    };
  }
}

/** Mantık seviyesi yardımcıları (testler ve cihazlar için). */
export const LOGIC = Object.freeze({ L: LOGIC_LOW, H: LOGIC_HIGH, X: LOGIC_UNKNOWN, Z: LOGIC_HIGH_Z });
