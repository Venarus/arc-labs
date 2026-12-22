/**
 * Karma sinyal katmanı: analog çözücü ile olay güdümlü sayısal çekirdeği
 * eşzamanlar.
 *
 * Kurulum: netlist oluşturucu, sayısal modelli her bileşen için
 * `buildDigitalComponent` çağırır. Katman bileşenin sayısal aygıtlarını
 * çekirdeğe kurar ve devreye bağlı her bacak için bir köprü elemanı ekler
 * (`bridges.ts`). Sayısal bileşenler arasındaki bağlantılar da analog
 * düğümlerden geçer: her ağın gerilimi gerçekten çözülür.
 *
 * DC: `MixedSignalCoordinator` elemanı, çalışma noktası döngüsünde giriş
 * seviyelerini çözümden okur, çekirdeği gecikmesiz yerleştirir ve çıkış
 * sürücülerini günceller; durum değiştikçe analog çözüm yinelenir.
 *
 * Geçici durum (`CoSimulator`): zamanın sahibi analog motordur.
 *  - Analog adım, çekirdeğin bir sonraki olay zamanını aşamaz.
 *  - Girişlerin eşik geçişleri analog adım içinde konumlanır ve kabul edilen
 *    adımın zamanında çekirdeğe iletilir (çekirdek asla analog zamanın önüne geçmez).
 *  - Çıkış değişimleri köprülerde sonlu süreli rampa başlatır; tümlev yeniden başlatılır.
 */

import type { CoSimulator } from '../analysis/transient/transientAnalysis.ts';
import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { DigitalBuildContext, StateChangeHandler } from '../digital/buildContext.ts';
import { busesOf } from '../digital/buses.ts';
import { DigitalTraceRecorder } from '../digital/digitalAnalysis.ts';
import { DigitalKernel, psToSeconds, secondsToPs } from '../digital/kernel.ts';
import type { DigitalDevice } from '../digital/kernel.ts';
import type { AnalogPort, AnalogPortOptions, ResistancePort, ResistancePortOptions } from '../digital/ports.ts';
import type { MixedBuildHooks, MixedComponentRequest } from '../models/types.ts';
import { LOGIC_HIGH_Z, LOGIC_UNKNOWN } from '../shared/constants.ts';
import type {
  ComponentVisualState,
  DigitalTrace,
  LogicSymbol,
  ParameterMap,
  PinReference,
  SimulationLimits,
} from '../shared/types.ts';
import { formatEngineering } from '../shared/units.ts';
import { GROUND_NODE } from '../solver/circuit.ts';
import type { AnalogElement, Circuit, ComponentDescription, ElementProbe } from '../solver/circuit.ts';
import { AnalogSenseBridge, DigitalAnchor, DigitalInputBridge, DigitalOutputBridge, PowerDomain, symbolOf } from './bridges.ts';
import { AnalogPortBridge, ResistancePortBridge } from './portBridges.ts';
import type { PortBridge } from './portBridges.ts';

export interface MixedSignalOptions {
  limits: SimulationLimits;
  diagnostics: DiagnosticCollector;
}

interface PinRecord {
  pin: string;
  kind: 'input' | 'output';
  signal: number;
}

interface ComponentRecord {
  domain: PowerDomain;
  pins: PinRecord[];
  devices: DigitalDevice[];
  handlers: StateChangeHandler[];
  state: ParameterMap;
  outputs: DigitalOutputBridge[];
}

/** Beslemeye duyarlı aygıtların en son haberdar edildiği besleme durumu. */
interface SupplyWatch {
  domain: PowerDomain;
  devices: DigitalDevice[];
  powered: boolean;
  voltage: number;
}

/** Besleme gerilimi bu oranda değişince beslemeye duyarlı aygıtlar uyandırılır. */
const SUPPLY_STEP = 0.02;

const NO_PROBE: ElementProbe = { currents: [], power: 0 };

/** DC çalışma noktası döngüsünde sayısal durumu analog çözümle tutarlı hale getirir. */
class MixedSignalCoordinator implements AnalogElement {
  readonly id = '__mixed_coordinator';
  readonly componentId = '__engine__';
  readonly kind = 'mixed-coordinator';
  readonly nodes: number[] = [];
  readonly pins: (string | null)[] = [];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  private readonly layer: MixedSignalLayer;

  constructor(layer: MixedSignalLayer) {
    this.layer = layer;
  }

  setup(): void {
    // Bilinmeyen yok. Devre tamamlanmıştır: çıkış köprüleri aygıtların başlangıç seviyelerini alır.
    this.layer.seedOutputs();
  }

  load(): void {
    /* damga yok */
  }

  loadAc(): void {
    /* damga yok */
  }

  /** Tüm köprüleri günceller; değişen bileşenleri `DigitalAnchor` elemanları bildirir. */
  dcStateUpdate(x: Float64Array): boolean {
    this.layer.dcSettle(x);
    return false;
  }

  probe(): ElementProbe {
    return NO_PROBE;
  }
}

export class MixedSignalLayer implements MixedBuildHooks, CoSimulator {
  readonly kernel: DigitalKernel;
  /** Çekirdek hata ile durdu mu (kararsız döngü, olay sınırı). */
  failed = false;

  private readonly diagnostics: DiagnosticCollector;
  private readonly limits: SimulationLimits;
  private circuit: Circuit | null = null;
  private coordinatorAdded = false;
  private readonly components = new Map<string, ComponentRecord>();
  private readonly supplyWatches: SupplyWatch[] = [];
  private readonly inputs: DigitalInputBridge[] = [];
  private readonly outputs: DigitalOutputBridge[] = [];
  private readonly outputOfSignal = new Map<number, DigitalOutputBridge>();
  private readonly dirtyOutputs = new Set<DigitalOutputBridge>();
  /** Aygıtların analog uçları (DAC çıkışı, denetimli direnç) ve hedefi değişmiş olanlar. */
  private readonly ports: PortBridge[] = [];
  private readonly dirtyPorts = new Set<PortBridge>();
  private readonly powerChanged = new Set<PowerDomain>();
  private readonly dcChanged = new Set<string>();
  private readonly recorders = new Map<number, DigitalTraceRecorder>();
  private readonly orderedRecorders: DigitalTraceRecorder[] = [];
  private x: Float64Array = new Float64Array(1);
  private reportedIssues = 0;
  private started = false;
  private seeded = false;

  constructor(options: MixedSignalOptions) {
    this.diagnostics = options.diagnostics;
    this.limits = options.limits;
    this.kernel = new DigitalKernel({
      maxEvents: options.limits.maxDigitalEvents,
      maxDeltaCycles: options.limits.maxDeltaCycles,
      maxMcuCycles: options.limits.maxMcuCycles,
      maxFirmwareBytes: options.limits.maxFirmwareBytes,
    });
    this.kernel.addObserver((signal, value, timePs) => {
      const bridge = this.outputOfSignal.get(signal);
      if (bridge !== undefined) this.dirtyOutputs.add(bridge);
      if (this.started) this.recorders.get(signal)?.push(timePs, value);
    });
  }

  /** Netlist oluşturucu kancası. */
  bind(circuit: Circuit): MixedBuildHooks {
    this.circuit = circuit;
    busesOf(this.kernel).noteRail(GROUND_NODE);
    return this;
  }

  /** İki düğüm küçük bir seri dirençle bağlı: aynı veri hattının parçasıdır. */
  joinNets(a: number, b: number): void {
    busesOf(this.kernel).join(a, b);
  }

  /** Düğüm bir ölçü aletiyle izleniyor: veri yolu dalga biçimleri eksiksiz çizilir. */
  observeNet(node: number): void {
    busesOf(this.kernel).observe(node);
  }

  /** Kurulan sayısal bileşen sayısı. */
  get componentCount(): number {
    return this.components.size;
  }

  /* ------------------------------------------------------------------ */
  /* Kurulum                                                              */
  /* ------------------------------------------------------------------ */

  buildDigitalComponent(request: MixedComponentRequest): void {
    const { componentId, model, diagnostics } = request;
    const kernel = this.kernel;
    const digitalInterface = model.digitalInterface;
    if (model.buildDigital === undefined || digitalInterface === undefined) {
      diagnostics.add('MODEL_ANALYSIS_UNSUPPORTED', {
        params: { componentId, modelId: model.modelId, analysis: 'karma sinyal (analog)' },
        componentIds: [componentId],
      });
      return;
    }
    if (!this.coordinatorAdded && this.circuit !== null) {
      this.circuit.addElement(new MixedSignalCoordinator(this));
      this.coordinatorAdded = true;
    }

    const family = digitalInterface.family(request.params);
    const supplyConnected = request.isConnected(digitalInterface.supplyPin);
    const groundConnected = request.isConnected(digitalInterface.groundPin);
    const mode: 'rails' | 'internal' | 'unconnected' =
      supplyConnected && groundConnected
        ? 'rails'
        : digitalInterface.internalSupply === true && !supplyConnected && !groundConnected
          ? 'internal'
          : 'unconnected';
    const domain = new PowerDomain(componentId, family, mode, request.params.numOr('nominalSupply', 5));
    if (mode === 'unconnected') {
      diagnostics.add('ELEC_SUPPLY_INVALID', {
        params: {
          componentId,
          detail: `besleme bacakları (${digitalInterface.supplyPin}, ${digitalInterface.groundPin}) devreye bağlı değil; bileşen çalışmıyor`,
        },
        componentIds: [componentId],
        dedupeKey: `supply|${componentId}`,
      });
    }
    const rails =
      mode === 'rails'
        ? {
            supply: request.node(digitalInterface.supplyPin),
            ground: request.node(digitalInterface.groundPin),
            supplyPin: digitalInterface.supplyPin,
            groundPin: digitalInterface.groundPin,
          }
        : null;

    const buses = busesOf(kernel);
    if (rails !== null) {
      buses.noteRail(rails.supply);
      buses.noteRail(rails.ground);
    }

    const record: ComponentRecord = { domain, pins: [], devices: [], handlers: [], state: request.state, outputs: [] };
    this.components.set(componentId, record);
    let watch: SupplyWatch | null = null;
    domain.onChange = (changed) => this.powerChanged.add(changed);

    request.add(
      new DigitalAnchor(request.elementId('anchor'), componentId, domain, rails, {
        applyState: (id, state, time) => this.applyState(id, state, time),
        describe: (id) => this.describe(id),
        changedInDc: (id) => this.dcChanged.has(id),
        powerState: (changed, time) => this.reportPower(changed, time),
      }),
    );

    const pinReference = (pin: string): PinReference => ({ componentId, pinId: request.definitionPin(pin) ?? pin });
    const inputSignals = new Map<string, number>();
    const inputs = this.inputs;
    const outputs = this.outputs;
    const outputOfSignal = this.outputOfSignal;
    const layer = this;
    const markPort = (port: PortBridge): void => {
      layer.dirtyPorts.add(port);
    };

    const context: DigitalBuildContext = {
      componentId,
      definitionId: request.definitionId,
      params: request.params,
      state: request.state,
      kernel,
      diagnostics,
      mixed: true,
      input(pin: string): number {
        const existing = inputSignals.get(pin);
        if (existing !== undefined) return existing;
        const signal = kernel.addSignal(`${componentId}.${pin}:in`);
        inputSignals.set(pin, signal);
        if (!request.isConnected(pin)) {
          // Bağlanmamış giriş: sürücüsüz sinyal (Z) → aygıtlar X olarak okur.
          diagnostics.add('DIG_FLOATING_INPUT', {
            params: { componentId, pinId: request.definitionPin(pin) ?? pin },
            componentIds: [componentId],
            pins: [pinReference(pin)],
          });
          return signal;
        }
        const driver = kernel.addDriver(signal, null, 'strong', LOGIC_UNKNOWN);
        const bridge = new DigitalInputBridge(request.elementId(`in:${pin}`), componentId, request.node(pin), pin, domain, driver);
        request.add(bridge);
        inputs.push(bridge);
        buses.noteListener(request.node(pin), componentId);
        record.pins.push({ pin, kind: 'input', signal });
        layer.addRecorder(signal, pinReference(pin));
        return signal;
      },
      output(pin: string, options = {}): number {
        // Zayıf sürücü (iç çekme direnci): aynı bacakta ayrı, yüksek dirençli bir köprü.
        const weak = options.strength === 'weak';
        const signal = kernel.addSignal(`${componentId}.${pin}:${weak ? 'pull' : 'out'}`);
        const floating = options.drive === 'tri-state' || options.drive === 'open-drain';
        const initial = floating ? LOGIC_HIGH_Z : LOGIC_UNKNOWN;
        const driver = kernel.addDriver(signal, pinReference(pin), 'strong', initial);
        if (!weak) record.pins.push({ pin, kind: 'output', signal });
        // Çıkış köprüsü, bacak başka bir şeye bağlı olmasa da kurulur: bacak gerilimi her zaman tanımlıdır.
        const bridge = new DigitalOutputBridge(
          request.elementId(weak ? `pull:${pin}` : `out:${pin}`),
          componentId,
          request.node(pin),
          pin,
          domain,
          rails,
          driver,
          signal,
          initial,
          weak ? request.params.numOr('pullUpResistance', 35e3) : null,
        );
        request.add(bridge);
        outputs.push(bridge);
        record.outputs.push(bridge);
        outputOfSignal.set(signal, bridge);
        if (!weak && (request.isConnected(pin) || request.definitionPin(pin) !== undefined)) layer.addRecorder(signal, pinReference(pin));
        return driver;
      },
      bidirectional(pin: string): { signal: number; driver: number } {
        const driver = this.output(pin, { drive: 'tri-state' });
        const signal = this.input(pin);
        return { signal, driver };
      },
      isConnected: (pin: string) => request.isConnected(pin),
      analogInput(pin: string): () => number {
        if (!request.isConnected(pin)) return () => Number.NaN;
        const sense = new AnalogSenseBridge(request.elementId(`sense:${pin}`), componentId, request.node(pin), pin, domain);
        request.add(sense);
        return () => sense.voltage(layer.x);
      },
      analogOutput(pin: string, options: AnalogPortOptions = {}): AnalogPort {
        const ground = rails === null ? null : { node: rails.ground, pin: rails.groundPin };
        const port = new AnalogPortBridge(
          request.elementId(`port:${pin}`),
          componentId,
          pin,
          request.node(pin),
          ground,
          domain,
          options,
          markPort,
        );
        request.add(port);
        layer.ports.push(port);
        return port;
      },
      link(pinA: string, pinB: string, options: ResistancePortOptions = {}): ResistancePort {
        const port = new ResistancePortBridge(
          request.elementId(`link:${pinA}:${pinB}`),
          componentId,
          [pinA, pinB],
          [request.node(pinA), request.node(pinB)],
          domain,
          options,
          markPort,
        );
        request.add(port);
        layer.ports.push(port);
        return port;
      },
      net: (pin: string) => (request.isConnected(pin) ? request.node(pin) : -1),
      supplyVoltage: () => domain.voltage,
      powered: () => domain.powered,
      elementId: (suffix?: string) => request.elementId(suffix),
      add(device: DigitalDevice): void {
        kernel.addDevice(device);
        record.devices.push(device);
        if (device.supplySensitive !== true) return;
        if (watch === null) {
          watch = { domain, devices: [], powered: domain.powered, voltage: domain.voltage };
          layer.supplyWatches.push(watch);
        }
        watch.devices.push(device);
      },
      onStateChange(handler: StateChangeHandler): void {
        record.handlers.push(handler);
      },
    };
    model.buildDigital(context);
  }

  private addRecorder(signal: number, pin: PinReference): void {
    if (this.recorders.has(signal) || this.orderedRecorders.length >= this.limits.maxWaveformSignals) return;
    const label = `${pin.componentId}.${pin.pinId}`;
    // Aynı bacakta hem giriş hem çıkış köprüsü varsa (çift yönlü) ikinci iz ayrı kimlik alır.
    const taken = this.orderedRecorders.some((recorder) => recorder.id === `d(${label})`);
    const recorder = new DigitalTraceRecorder(
      taken ? `d(${label}:in)` : `d(${label})`,
      `D(${label})`,
      pin,
      Math.max(16, this.limits.maxWaveformPoints),
    );
    this.recorders.set(signal, recorder);
    this.orderedRecorders.push(recorder);
  }

  /* ------------------------------------------------------------------ */
  /* Durum ve tanılama                                                    */
  /* ------------------------------------------------------------------ */

  private applyState(componentId: string, state: ParameterMap, time: number): void {
    const record = this.components.get(componentId);
    if (record === undefined) return;
    const timePs = Math.max(this.kernel.timePs, secondsToPs(time));
    for (const handler of record.handlers) handler(state, this.kernel, timePs);
  }

  private describe(componentId: string): ComponentDescription {
    const record = this.components.get(componentId);
    if (record === undefined) return {};
    const kernel = this.kernel;
    const digitalLevels: Record<string, LogicSymbol> = {};
    for (const entry of record.pins) {
      const value = entry.kind === 'output' && !record.domain.powered ? LOGIC_HIGH_Z : kernel.read(entry.signal);
      digitalLevels[entry.pin] = symbolOf(value);
    }
    const state: Record<string, string | number | boolean> = { powered: record.domain.powered };
    let visual: ComponentVisualState | undefined;
    for (const device of record.devices) {
      const seen = device.visual?.();
      if (seen !== undefined) visual = { ...visual, ...seen };
      if (device.describe === undefined) continue;
      const prefix = device.id === componentId ? '' : `${device.id.slice(componentId.length + 1)}.`;
      for (const [key, value] of Object.entries(device.describe())) state[`${prefix}${key}`] = value;
    }
    return visual === undefined ? { state, digitalLevels } : { state, digitalLevels, visual };
  }

  /** Besleme durumu tanılamaları (DC çözümü işlendiğinde veya güç durumu değiştiğinde). */
  private reportPower(domain: PowerDomain, time: number): void {
    if (domain.internal || !domain.connected) return;
    const componentId = domain.componentId;
    if (domain.voltage < -0.3) {
      this.diagnostics.add('ELEC_REVERSE_POLARITY', {
        params: { componentId, detail: `besleme gerilimi ${formatEngineering(domain.voltage, 'V')}` },
        componentIds: [componentId],
        time,
        dedupeKey: `reverse|${componentId}`,
      });
    } else if (!domain.powered) {
      this.diagnostics.add('ELEC_SUPPLY_INVALID', {
        params: {
          componentId,
          detail: `besleme gerilimi ${formatEngineering(domain.voltage, 'V')}; çalışma için en az ${formatEngineering(domain.family.minSupply, 'V')} gerekli`,
        },
        componentIds: [componentId],
        time,
        dedupeKey: `supply|${componentId}`,
      });
    }
  }

  private reportIssues(time: number): void {
    const issues = this.kernel.issues;
    for (; this.reportedIssues < issues.length; this.reportedIssues++) {
      const issue = issues[this.reportedIssues] as (typeof issues)[number];
      if (issue.kind === 'unstable-loop') {
        this.diagnostics.add('DIG_UNSTABLE_LOOP', { params: { time: `${Number(time.toPrecision(6))} s` }, time });
      } else if (issue.kind === 'event-limit') {
        this.diagnostics.add('DIG_EVENT_LIMIT', { params: { max: this.kernel.limits.maxEvents }, time });
      } else {
        this.diagnostics.add('DIG_OUTPUT_CONFLICT', {
          params: { net: issue.signal === undefined ? '?' : this.kernel.signalName(issue.signal) },
          pins: issue.owners ?? [],
          componentIds: Array.from(new Set((issue.owners ?? []).map((owner) => owner.componentId))),
          time,
        });
      }
    }
    if (this.kernel.halt !== 'none') this.failed = true;
  }

  /* ------------------------------------------------------------------ */
  /* Başlangıç                                                            */
  /* ------------------------------------------------------------------ */

  /**
   * İlk analog çözümden önce: çekirdek ilklendirilir (aygıtlar güç verildiğindeki durumlarını
   * sürer) ve her çıkış köprüsü o seviyeyi alır. Girişleri henüz bilinmeyen birleşimsel
   * çıkışlar X (ray ortası) kalır; ardışıl aygıtların çıkışları başlangıç durumlarındadır.
   */
  seedOutputs(): void {
    if (this.seeded || this.components.size === 0) return;
    this.seeded = true;
    this.kernel.initialize();
    for (const bridge of this.outputs) bridge.seed(this.kernel.read(bridge.signal));
    this.dirtyOutputs.clear();
    for (const port of this.ports) port.applyTarget(0, true);
    this.dirtyPorts.clear();
  }

  /** Beslemesi değişen, beslemeye duyarlı aygıtları `timePs` anında uyandırır; güç durumu değiştiyse true. */
  private notifySupplies(timePs: number): boolean {
    let switched = false;
    for (const watch of this.supplyWatches) {
      const { powered, voltage } = watch.domain;
      if (powered !== watch.powered) switched = true;
      else if (!powered || Math.abs(voltage - watch.voltage) <= SUPPLY_STEP * Math.abs(watch.voltage)) continue;
      watch.powered = powered;
      watch.voltage = voltage;
      for (const device of watch.devices) this.kernel.scheduleWake(device, timePs);
    }
    return switched;
  }

  /* ------------------------------------------------------------------ */
  /* DC yerleşmesi                                                        */
  /* ------------------------------------------------------------------ */

  /**
   * Analog çözüm `x` ile tutarlı sayısal durum: besleme durumu → giriş seviyeleri →
   * gecikmesiz çekirdek yerleşmesi → çıkış sürücüleri. Çıkışı değişen bileşenler
   * `dcChanged` kümesine yazılır (analog çözüm yinelenmelidir).
   */
  dcSettle(x: Float64Array): void {
    this.x = x;
    this.dcChanged.clear();
    if (this.components.size === 0) return;
    const kernel = this.kernel;
    kernel.initialize();
    for (const record of this.components.values()) record.domain.update(x);
    this.notifySupplies(kernel.timePs);
    for (const bridge of this.inputs) {
      bridge.takeChanged();
      bridge.updateDc(x);
      // Koşulsuz: köprünün seviyesi bu çağrıdan önce de değişmiş olabilir (başlangıç koşullarından
      // başlayan analizde t = 0⁺ çözümünün `accept` çağrısı seviyeyi kurar ve değişikliği tüketir).
      // Yalnızca "şimdi değişti mi" diye bakılırsa çekirdek o girişi sonsuza dek X görür.
      kernel.force(bridge.driver, bridge.level);
    }
    kernel.settleNow();
    for (const bridge of this.outputs) {
      if (bridge.setTarget(kernel.read(bridge.signal), psToSeconds(kernel.timePs), true)) this.dcChanged.add(bridge.componentId);
    }
    for (const port of this.ports) {
      if (port.applyTarget(psToSeconds(kernel.timePs), true)) this.dcChanged.add(port.componentId);
    }
    this.dirtyOutputs.clear();
    this.dirtyPorts.clear();
    this.powerChanged.clear();
    this.reportIssues(psToSeconds(kernel.timePs));
  }

  /* ------------------------------------------------------------------ */
  /* Eş-simülatör arayüzü                                                 */
  /* ------------------------------------------------------------------ */

  initialize(x: Float64Array, _time: number): void {
    this.x = x;
    if (this.components.size === 0) return;
    // Başlangıç koşullarından başlanan analizde DC döngüsü çalışmamıştır: durumu burada kur.
    this.dcSettle(x);
    this.dcChanged.clear();
    this.started = true;
    for (const [signal, recorder] of this.recorders) recorder.seed(this.kernel.read(signal));
  }

  nextEventTime(time: number, _limitTime: number): number {
    if (this.failed) return Number.POSITIVE_INFINITY;
    const next = this.kernel.nextEventTime();
    if (!Number.isFinite(next)) return Number.POSITIVE_INFINITY;
    // Çekirdek tam pikosaniye sayar; analog zaman herhangi bir andadır. `advance(time)` çekirdeği
    // `secondsToPs(time)` anına kadar yürütür: o ana kadarki her olay "şimdi"dir. Analog zaman
    // pikosaniye ızgarasında değilken zamanlanan bir olay (etkileşimli durum değişikliği) en yakın
    // pikosaniyeye yuvarlanır ve dönüşümde analog zamanın bir pikosaniyenin kesri kadar SONRASINA
    // düşebilir; bu, olaya en küçük adımdan çok daha kısa bir adım atılmasına yol açardı.
    if (next <= secondsToPs(time)) return time;
    return Math.max(time, psToSeconds(next));
  }

  advance(time: number, x: Float64Array): boolean {
    this.x = x;
    if (this.failed || this.components.size === 0) return false;
    const kernel = this.kernel;
    const timePs = Math.max(kernel.timePs, secondsToPs(time));
    // Beslemesi bu adımda gelen bileşen: girişleri "bilinmiyor"dan gerçek seviyelerine geçer. Bu bir
    // kenar değildir (tümdevre o ana dek çalışmıyordu): seviyeler kenar algılanmadan yerleştirilir,
    // ardışıl aygıtlar güç verildiğindeki durumlarını korur.
    let poweredUp = false;
    for (const bridge of this.inputs) {
      if (!bridge.takeChanged()) continue;
      if (bridge.domain.powered && this.powerChanged.has(bridge.domain)) {
        kernel.force(bridge.driver, bridge.level);
        poweredUp = true;
      } else {
        kernel.scheduleAt(bridge.driver, bridge.level, timePs);
      }
    }
    if (this.notifySupplies(timePs)) poweredUp = true;
    if (poweredUp) kernel.settleNow();
    kernel.run(timePs);
    this.reportIssues(time);
    if (this.failed) return false;
    if (this.powerChanged.size > 0) {
      // Besleme durumu değişen bileşenlerin tüm çıkışları yeniden hedeflenir.
      for (const bridge of this.outputs) if (this.powerChanged.has(bridge.domain)) this.dirtyOutputs.add(bridge);
      for (const port of this.ports) if (this.powerChanged.has(port.domain)) this.dirtyPorts.add(port);
      this.powerChanged.clear();
    }
    let changed = false;
    for (const bridge of this.dirtyOutputs) {
      if (bridge.setTarget(kernel.read(bridge.signal), time, false)) changed = true;
    }
    this.dirtyOutputs.clear();
    for (const port of this.dirtyPorts) if (port.applyTarget(time, false)) changed = true;
    this.dirtyPorts.clear();
    return changed;
  }

  finish(_time: number): void {
    /* izler `digitalTraces` ile alınır */
  }

  /** Köprülenen bacakların sayısal izleri. */
  digitalTraces(): DigitalTrace[] {
    let truncated = false;
    const traces = this.orderedRecorders.map((recorder) => {
      if (recorder.truncated) truncated = true;
      return recorder.finish();
    });
    if (truncated) this.diagnostics.add('DIG_TRACE_TRUNCATED', { params: { max: Math.max(16, this.limits.maxWaveformPoints) } });
    return traces;
  }
}
