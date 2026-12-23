/**
 * The authoritative circuit of the application -> a project of @notreda/simulation.
 *
 * The host hands the simulation module a self-contained request: component instances, nets
 * and the definitions they use (shared contract). The simulation engine has its own project
 * form and its own model library, with its own pin and parameter names. This file is the
 * validated bridge between the two:
 *
 * - Connectivity is taken from the nets of the request and from nothing else. The nets were
 *   computed by the core from wires and from the permanent connections inside components
 *   (breadboard strips, the contacts of one pin); positions never take part.
 * - Breadboards, jumper wires, pin headers and other pure conductors do not become components
 *   of the engine project: what they connect is already in the nets.
 * - Every other component is translated through the binding its definition carries
 *   (`extensions['@notreda/simulation']`, written by the component library): model, pin map,
 *   parameter map, fixed values, ratings, environment inputs.
 * - A component without a binding is passed on without a model. The engine treats it as an
 *   open circuit and says so in a diagnostic; it is never left out silently.
 *
 * The functions here are pure: no worker, no DOM. They are tested against the real engine in
 * tests/integration.
 */
import { electricalPinOf, readSimulationExtension, type SimulationExtension } from '@notreda/components';
import type {
  ComponentDefinition,
  ComponentInstance,
  ParameterValue,
  PinReference,
  SimulationAnalysis,
  SimulationDiagnostic,
  SimulationRequest,
} from '@notreda/shared';
import type {
  AnalysisSpec,
  ComponentDefinition as EngineDefinition,
  ComponentEnvironment,
  ComponentInstance as EngineInstance,
  EnvironmentInputs,
  Net as EngineNet,
  ParameterMap,
  PinReference as EnginePin,
  ProbeRequest,
  Project as EngineProject,
  SimulationRequest as EngineRequest,
} from '@notreda/simulation';
import { applyTransform } from './transforms';

export type ModelBinding = Extract<SimulationExtension, { kind: 'model' }>;

/** How a component of the circuit takes part in the simulation. */
export type ComponentRole = 'model' | 'connectivity' | 'unsupported';

export interface TranslatedComponent {
  id: string;
  reference: string;
  role: ComponentRole;
  definition: ComponentDefinition | null;
  binding: ModelBinding | null;
  /** Model pin ID -> electrical pin ID of the definition. */
  electricalPinOfModelPin: ReadonlyMap<string, string>;
  /** Electrical pin ID of the definition -> model pin IDs (several ground pins may share one). */
  modelPinsOfElectricalPin: ReadonlyMap<string, readonly string[]>;
  /** Parameter values of the instance, completed with the defaults of its definition. */
  parameters: Readonly<Record<string, ParameterValue>>;
}

/** A virtual laboratory source that is connected to two pins of the circuit for a run. */
export interface InstrumentSource {
  /** Identifier of the instrument inside the engine project. Starts with "__instrument_". */
  id: string;
  kind: 'function-generator' | 'power-supply';
  positive: PinReference;
  negative: PinReference;
  /** Parameters of the source model of the engine (see @notreda/simulation, instruments/sources.ts). */
  parameters: ParameterMap;
}

export interface TranslateOptions {
  /** Compiled firmware (Intel HEX text) per microcontroller component ID. */
  firmware?: Readonly<Record<string, string>>;
  /** Arduino source per component ID of a board; a board with firmware runs the firmware. */
  sketches?: Readonly<Record<string, string>>;
  /** Contents (Intel HEX or hexadecimal bytes) per component ID of a memory chip. */
  memories?: Readonly<Record<string, string>>;
  /** Virtual sources to connect for this run. */
  sources?: readonly InstrumentSource[];
  /** AC sweep: the source whose amplitude is the reference of the transfer function. */
  acInputComponentId?: string;
  /** AC sweep: the net whose voltage is the output of the transfer function. */
  acOutputNetId?: string;
  /** Nets that must be recorded (oscilloscope channels); they are probed before all others. */
  probeNetIds?: readonly string[];
  /** Pins whose logic level is recorded (channels of the logic analyzer). */
  digitalPins?: readonly PinReference[];
  /**
   * Transient analysis: start from the DC operating point (default) or from the zero state,
   * i.e. with discharged capacitors and currentless inductors (charging curves).
   */
  transientStart?: 'operating-point' | 'zero-state';
  /** Upper bounds of recorded signals for analyses that produce series. */
  maxVoltageProbes?: number;
  maxCurrentProbes?: number;
  /** Revision of the project the request was built from; copied into the result by the engine. */
  revision?: number;
}

export interface TranslatedCircuit {
  project: EngineProject;
  request: EngineRequest;
  components: ReadonlyMap<string, TranslatedComponent>;
  /** Net ID -> a pin of the engine project on that net (for probes and instruments). */
  netPins: ReadonlyMap<string, EnginePin>;
  /** Net ID -> ID of the voltage probe recorded for it (analyses with series only). */
  voltageProbes: ReadonlyMap<string, string>;
  /** Probe ID -> the pin whose current it records, in terms of the contract. */
  currentProbes: ReadonlyMap<string, PinReference>;
  /** Probe ID of a recorded logic level -> the pin of the contract it was requested for. */
  digitalProbes: ReadonlyMap<string, PinReference>;
  /** Net of a pin of the contract (a contact or an electrical pin), if it is connected. */
  netOfPin(pin: PinReference): string | undefined;
  /** A pin of the engine project that is on the same net as the given pin of the contract. */
  enginePinFor(pin: PinReference): EnginePin | undefined;
  /** What the translation itself has to report (in the language of the request). */
  notes: SimulationDiagnostic[];
}

export const INSTRUMENT_PREFIX = '__instrument_';
/**
 * Models of the engine that are independent sources: what an AC sweep can take as its reference
 * input besides the function generator of the workbench - a battery, and the function generator
 * that stands on the bench as a part of the circuit. The laboratory supply limits its current and
 * is not one.
 */
export const AC_INPUT_MODELS: ReadonlySet<string> = new Set(['battery', 'bench-function-generator']);
/** Models whose voltage a DC sweep can step: the sources with a "voltage" setting. */
export const DC_SWEEP_MODELS: ReadonlySet<string> = new Set(['battery', 'lab-power-supply']);
/** Names of the virtual sources in the messages of the translation. */
const SOURCE_LABELS: Readonly<Record<InstrumentSource['kind'], string>> = { 'function-generator': 'Fonksiyon üreteci', 'power-supply': 'DC güç kaynağı' };
const DEFAULT_VOLTAGE_PROBES = 64;
const DEFAULT_CURRENT_PROBES = 64;
const KELVIN_OFFSET = 273.15;

const pinKey = (componentId: string, pinId: string): string => `${componentId}\u0000${pinId}`;

function completeParameters(instance: ComponentInstance, definition: ComponentDefinition | null): Record<string, ParameterValue> {
  const values: Record<string, ParameterValue> = {};
  for (const parameter of definition?.parameters ?? []) values[parameter.id] = parameter.default;
  return { ...values, ...instance.parameters };
}

function translateComponent(instance: ComponentInstance, definition: ComponentDefinition | null): TranslatedComponent {
  const extension = definition ? readSimulationExtension(definition) : null;
  const electricalPinOfModelPin = new Map<string, string>();
  const modelPinsOfElectricalPin = new Map<string, string[]>();
  let role: ComponentRole = 'unsupported';
  let binding: ModelBinding | null = null;
  if (extension?.kind === 'connectivity') {
    role = 'connectivity';
  } else if (extension?.kind === 'model') {
    role = 'model';
    binding = extension;
    for (const [modelPin, electricalPin] of Object.entries(extension.pinMap)) {
      electricalPinOfModelPin.set(modelPin, electricalPin);
      const list = modelPinsOfElectricalPin.get(electricalPin);
      if (list) list.push(modelPin);
      else modelPinsOfElectricalPin.set(electricalPin, [modelPin]);
    }
  }
  return {
    id: instance.id,
    reference: instance.reference,
    role,
    definition,
    binding,
    electricalPinOfModelPin,
    modelPinsOfElectricalPin,
    parameters: completeParameters(instance, definition),
  };
}

/** Definition of the engine project for a component definition that is bound to a model. */
function engineDefinition(definition: ComponentDefinition, binding: ModelBinding): EngineDefinition {
  // A pin the model has and the part has not (the sixth gate of a model for up to six gates, the
  // IOREF of a board) is listed so that the model finds a node for it, and marked as needing no
  // connection: the engine does not report it as an unconnected pin of the part.
  const pins: EngineDefinition['pins'] = [
    ...Object.keys(binding.pinMap).map((id) => ({ id })),
    ...(binding.unconnectedModelPins ?? []).map((id) => ({ id, electricalType: 'no-connect' as const })),
  ];
  const result: EngineDefinition = {
    schemaVersion: '1.0.0',
    id: definition.id,
    name: definition.name.tr,
    category: definition.category,
    pins,
    simulation: { modelId: binding.modelId, ...(Object.keys(binding.fixed).length > 0 ? { parameters: { ...binding.fixed } } : {}) },
  };
  if (binding.ratings) {
    const { source, ...limits } = binding.ratings;
    const ratings: NonNullable<EngineDefinition['ratings']> = {};
    for (const [field, value] of Object.entries(limits)) {
      // A rating is a magnitude. The data sheet of a P-type part states its limits with the sign
      // of its polarity (2N3906: V_CEO = −40 V, IRF9540N: I_D = −23 A); the engine compares
      // magnitudes and accepts only positive limits.
      if (typeof value === 'number' && Number.isFinite(value) && value !== 0) (ratings as Record<string, number>)[field] = Math.abs(value);
    }
    if (typeof source === 'string') ratings.source = source;
    result.ratings = ratings;
  }
  return result;
}

/**
 * How often a microcontroller board reads its inputs during a live run: once per time step of
 * the run, within the bounds of 20 µs (the default of the board models) and 1 ms. The moments
 * at which the program changes an output are not affected; they stay exact to the CPU cycle.
 */
function liveSyncInterval(timeStep: number): number {
  return Math.min(1e-3, Math.max(20e-6, timeStep));
}

function engineInstance(
  component: TranslatedComponent,
  instance: ComponentInstance,
  { firmware, sketches, memories }: TranslateOptions,
  liveTimeStep: number | undefined,
): { instance: EngineInstance; environment: ComponentEnvironment | null } {
  const binding = component.binding as ModelBinding;
  const parameters: ParameterMap = {};
  for (const [parameterId, modelParameter] of Object.entries(binding.parameterMap)) {
    const value = component.parameters[parameterId];
    if (value === undefined) continue;
    parameters[modelParameter] = applyTransform(binding.transforms?.[parameterId], value);
  }
  const image = firmware?.[instance.id];
  const sketch = sketches?.[instance.id];
  const contents = memories?.[instance.id];
  if (image !== undefined) {
    parameters.firmware = image;
    if (liveTimeStep !== undefined) parameters.syncInterval = liveSyncInterval(liveTimeStep);
  } else if (sketch !== undefined) {
    parameters.sketch = sketch;
  }
  if (contents !== undefined) parameters.contents = contents;

  let environment: ComponentEnvironment | null = null;
  for (const [parameterId, input] of Object.entries(binding.environment ?? {})) {
    const value = component.parameters[parameterId];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    environment ??= {};
    environment[input] = value;
  }
  return {
    instance: { id: instance.id, definitionId: instance.definitionId, reference: instance.reference, parameters },
    environment,
  };
}

/**
 * Circuit time one live run covers. The engine derives its smallest step and the tolerance of
 * its event search from the length of a run, so the window is kept at one hour: thresholds are
 * then located within 0.4 µs. A live run that reaches the end of the window is complete and can
 * be started again.
 */
export const LIVE_RUN_SECONDS = 3600;

function toAnalysisSpec(analysis: SimulationAnalysis, options: TranslateOptions, netPins: ReadonlyMap<string, EnginePin>): AnalysisSpec {
  switch (analysis.type) {
    case 'dc-operating-point':
      return { type: 'dc' };
    case 'transient': {
      const spec: AnalysisSpec = { type: 'transient', stopTime: analysis.stopTime, timeStep: analysis.timeStep, maxPoints: 4000 };
      if (analysis.startTime !== undefined && analysis.startTime > 0) spec.recordStart = analysis.startTime;
      if (options.transientStart === 'zero-state') spec.startMode = 'initial-conditions';
      return spec;
    }
    case 'dc-sweep': {
      const span = analysis.stop - analysis.start;
      const points = analysis.step !== 0 ? Math.floor(Math.abs(span / analysis.step)) + 1 : 2;
      return { type: 'dc-sweep', sourceComponentId: analysis.sourceComponentId, start: analysis.start, stop: analysis.stop, points: Math.min(20_001, Math.max(2, points)) };
    }
    case 'ac-sweep': {
      const spec: AnalysisSpec = {
        type: 'ac',
        sweep: 'decade',
        startFrequency: analysis.startFrequency,
        stopFrequency: analysis.stopFrequency,
        points: Math.max(1, Math.round(analysis.pointsPerDecade)),
      };
      if (options.acInputComponentId) spec.inputSourceComponentId = options.acInputComponentId;
      const output = options.acOutputNetId ? netPins.get(options.acOutputNetId) : undefined;
      if (output) spec.output = { pin: output };
      return spec;
    }
    case 'interactive':
      // Continuous run: the engine keeps the last window of the series and follows real time.
      return {
        type: 'transient',
        stopTime: LIVE_RUN_SECONDS,
        timeStep: analysis.timeStep,
        maxPoints: 2000,
        storage: 'ring',
        realTimeFactor: analysis.realTimeFactor ?? 1,
      };
  }
}

/**
 * Parameters of a component of the application, in terms of its simulation model. Used while a
 * live simulation runs: a changed value (a pressed button, a turned potentiometer) is handed to
 * the engine without restarting the run. Returns null when the component has no model.
 */
export function engineStateFor(component: TranslatedComponent, parameters: Readonly<Record<string, ParameterValue>>): ParameterMap | null {
  const binding = component.binding;
  if (!binding) return null;
  const state: ParameterMap = {};
  for (const [parameterId, value] of Object.entries(parameters)) {
    const modelParameter = binding.parameterMap[parameterId];
    if (modelParameter === undefined) continue;
    state[modelParameter] = applyTransform(binding.transforms?.[parameterId], value);
  }
  return state;
}

/** Parameters that reach the engine as an environment input (temperature, light, distance) and not as a model parameter. */
export function isEnvironmentParameter(component: TranslatedComponent, parameterId: string): boolean {
  return component.binding?.environment !== undefined && Object.prototype.hasOwnProperty.call(component.binding.environment, parameterId);
}

/** Analyses whose result is a series over time, frequency or a swept value. */
export const producesSeries = (analysis: SimulationAnalysis): boolean => analysis.type !== 'dc-operating-point';

export function translateCircuit(request: SimulationRequest, options: TranslateOptions = {}): TranslatedCircuit {
  const notes: SimulationDiagnostic[] = [];
  const definitions = new Map(request.circuit.definitions.map((definition) => [definition.id, definition] as const));
  const components = new Map<string, TranslatedComponent>();
  const engineDefinitions = new Map<string, EngineDefinition>();
  const engineComponents: EngineInstance[] = [];
  const environment: EnvironmentInputs = {};

  for (const instance of request.circuit.components) {
    const definition = definitions.get(instance.definitionId) ?? null;
    const component = translateComponent(instance, definition);
    components.set(instance.id, component);
    if (component.role === 'connectivity') continue;
    if (component.role === 'model' && definition) {
      if (!engineDefinitions.has(definition.id)) engineDefinitions.set(definition.id, engineDefinition(definition, component.binding as ModelBinding));
      const translated = engineInstance(component, instance, options, request.analysis.type === 'interactive' ? request.analysis.timeStep : undefined);
      engineComponents.push(translated.instance);
      if (translated.environment) (environment.components ??= {})[instance.id] = translated.environment;
      // The reference input of an AC sweep needs an amplitude; the user chose this source.
      if (request.analysis.type === 'ac-sweep' && options.acInputComponentId === instance.id) {
        (translated.instance.parameters as ParameterMap).acMagnitude = 1;
      }
    } else {
      // No model: handed over as it is. The engine leaves it open and reports it.
      if (definition && !engineDefinitions.has(definition.id)) {
        const pinIds = [...new Set(definition.pins.map((pin) => electricalPinOf(definition, pin.id)))];
        engineDefinitions.set(definition.id, { schemaVersion: '1.0.0', id: definition.id, name: definition.name.tr, category: definition.category, pins: pinIds.map((id) => ({ id })) });
      }
      engineComponents.push({ id: instance.id, definitionId: instance.definitionId, reference: instance.reference });
    }
  }

  // Nets ---------------------------------------------------------------------------------
  const netOfContact = new Map<string, string>();
  const netPins = new Map<string, EnginePin>();
  const engineNets: EngineNet[] = [];
  for (const net of request.circuit.nets) {
    const pins: EnginePin[] = [];
    const seen = new Set<string>();
    let representative: EnginePin | undefined;
    for (const pin of net.pins) {
      netOfContact.set(pinKey(pin.componentId, pin.pinId), net.id);
      const component = components.get(pin.componentId);
      if (!component) continue;
      const electricalPin = component.definition ? electricalPinOf(component.definition, pin.pinId) : pin.pinId;
      if (!netOfContact.has(pinKey(pin.componentId, electricalPin))) netOfContact.set(pinKey(pin.componentId, electricalPin), net.id);
      if (component.role === 'connectivity') continue;
      const targets = component.role === 'model' ? (component.modelPinsOfElectricalPin.get(electricalPin) ?? []) : [electricalPin];
      for (const pinId of targets) {
        const key = pinKey(pin.componentId, pinId);
        if (seen.has(key)) continue;
        seen.add(key);
        const enginePin: EnginePin = { componentId: pin.componentId, pinId };
        pins.push(enginePin);
        if (component.role === 'model') representative ??= enginePin;
      }
    }
    engineNets.push({ id: net.id, name: net.name, pins, role: net.class });
    const anchor = representative ?? pins[0];
    if (anchor) netPins.set(net.id, anchor);
  }

  const netOfPin = (pin: PinReference): string | undefined => {
    const direct = netOfContact.get(pinKey(pin.componentId, pin.pinId));
    if (direct !== undefined) return direct;
    const definition = components.get(pin.componentId)?.definition;
    return definition ? netOfContact.get(pinKey(pin.componentId, electricalPinOf(definition, pin.pinId))) : undefined;
  };
  const enginePinFor = (pin: PinReference): EnginePin | undefined => {
    const netId = netOfPin(pin);
    if (netId !== undefined) return netPins.get(netId);
    // Not wired: the pin itself, when its component is part of the engine project.
    const component = components.get(pin.componentId);
    if (!component || component.role === 'connectivity') return undefined;
    const electricalPin = component.definition ? electricalPinOf(component.definition, pin.pinId) : pin.pinId;
    const modelPin = component.role === 'model' ? component.modelPinsOfElectricalPin.get(electricalPin)?.[0] : electricalPin;
    return modelPin === undefined ? undefined : { componentId: pin.componentId, pinId: modelPin };
  };

  // Virtual sources ------------------------------------------------------------------------
  for (const source of options.sources ?? []) {
    const terminals: [string, PinReference][] = [
      ['pos', source.positive],
      ['neg', source.negative],
    ];
    const attachments: { terminal: string; netId: string | undefined; pin: EnginePin | undefined }[] = terminals.map(([terminal, pin]) => ({
      terminal,
      netId: netOfPin(pin),
      pin: enginePinFor(pin),
    }));
    if (attachments.some((attachment) => attachment.netId === undefined && attachment.pin === undefined)) {
      notes.push({ severity: 'warning', code: 'INSTRUMENT_NOT_CONNECTED', message: `${SOURCE_LABELS[source.kind]} devreye eklenmedi: uçlarından biri devredeki bir pine bağlı değil.` });
      continue;
    }
    engineComponents.push({
      id: source.id,
      definitionId: source.kind === 'function-generator' ? 'function-generator' : 'lab-power-supply',
      reference: source.kind === 'function-generator' ? 'FG' : 'PS',
      // The reference input of an AC sweep needs a small-signal amplitude.
      parameters: { ...source.parameters, ...(request.analysis.type === 'ac-sweep' && options.acInputComponentId === source.id ? { acMagnitude: 1 } : {}) },
    });
    for (const attachment of attachments) {
      const sourcePin: EnginePin = { componentId: source.id, pinId: attachment.terminal };
      const net = attachment.netId !== undefined ? engineNets.find((candidate) => candidate.id === attachment.netId) : undefined;
      if (net) {
        net.pins.push(sourcePin);
        if (!netPins.has(net.id)) netPins.set(net.id, sourcePin);
      } else {
        // The probe touches a pin that has no other connection: a net of its own for the run.
        const name = `${SOURCE_LABELS[source.kind]} (${attachment.terminal === 'pos' ? '+' : '−'})`;
        engineNets.push({ id: `${source.id}_${attachment.terminal}`, name, pins: [sourcePin, attachment.pin as EnginePin] });
      }
    }
  }

  // Probes -----------------------------------------------------------------------------------
  const voltageProbes = new Map<string, string>();
  const currentProbes = new Map<string, PinReference>();
  const probes: ProbeRequest[] = [];
  if (producesSeries(request.analysis)) {
    const maxVoltage = options.maxVoltageProbes ?? DEFAULT_VOLTAGE_PROBES;
    const ordered = [...new Set([...(options.probeNetIds ?? []), ...request.circuit.nets.map((net) => net.id)])];
    for (const netId of ordered) {
      if (voltageProbes.size >= maxVoltage) break;
      const pin = netPins.get(netId);
      if (!pin) continue;
      const id = `v:${netId}`;
      voltageProbes.set(netId, id);
      probes.push({ kind: 'pin-voltage', id, pin });
    }
    const skipped = request.circuit.nets.filter((net) => netPins.has(net.id) && !voltageProbes.has(net.id)).length;
    if (skipped > 0) {
      notes.push({ severity: 'info', code: 'PROBE_LIMIT', message: `${skipped} ağın gerilimi kaydedilmedi: en çok ${maxVoltage} ağ kaydedilir. Osiloskop kanalı olarak seçilen ağlar önceliklidir.` });
    }
    // A frequency sweep is a small-signal solution: the engine can record a current only for an
    // element with a branch current of its own and reports every other current probe as invalid.
    // The sweep therefore records the node voltages and the transfer function, no currents.
    const maxCurrent = request.analysis.type === 'ac-sweep' ? 0 : (options.maxCurrentProbes ?? DEFAULT_CURRENT_PROBES);
    for (const component of components.values()) {
      if (currentProbes.size >= maxCurrent) break;
      if (component.role !== 'model') continue;
      const first = component.electricalPinOfModelPin.entries().next();
      if (first.done) continue;
      const [modelPin, electricalPin] = first.value;
      const id = `i:${component.id}:${modelPin}`;
      currentProbes.set(id, { componentId: component.id, pinId: electricalPin });
      probes.push({ kind: 'component-current', id, componentId: component.id, pinId: modelPin });
    }
  }
  const digitalProbes = new Map<string, PinReference>();
  if (request.analysis.type === 'transient' || request.analysis.type === 'interactive') {
    for (const pin of options.digitalPins ?? []) {
      const enginePin = enginePinFor(pin);
      if (!enginePin) {
        notes.push({ severity: 'warning', code: 'PROBE_NOT_CONNECTED', message: 'Lojik analizör kanalı devredeki bir pine bağlı değil; kanal kaydedilmedi.', pin });
        continue;
      }
      const id = `d:${digitalProbes.size}`;
      digitalProbes.set(id, pin);
      probes.push({ kind: 'digital-pin', id, pin: enginePin });
    }
  }

  // What a sweep needs, said in terms of the workbench. A request with such an error is not sent
  // to the engine (see `isBlocked`): its own message would name fields of its request.
  const inEngineProject = (componentId: string | undefined): boolean => componentId !== undefined && engineComponents.some((component) => component.id === componentId);
  if (request.analysis.type === 'ac-sweep') {
    if (!inEngineProject(options.acInputComponentId)) {
      notes.push({
        severity: 'error',
        code: 'AC_INPUT_MISSING',
        message: 'AC taraması için giriş kaynağı yok. “Fonksiyon Üreteci” sekmesinde üretecin iki ucunu devreye bağlayıp çıkışını açın ya da “Giriş kaynağı” olarak devredeki bir pili seçin.',
      });
    } else if (options.acOutputNetId === undefined || !netPins.has(options.acOutputNetId)) {
      notes.push({ severity: 'info', code: 'AC_OUTPUT_MISSING', message: 'Çıkış düğümü seçilmedi: aktarım işlevi (kazanç ve faz) hesaplanmaz, yalnızca düğüm gerilimlerinin genliği kaydedilir.' });
    }
  }
  if (request.analysis.type === 'dc-sweep' && !inEngineProject(request.analysis.sourceComponentId)) {
    notes.push({
      severity: 'error',
      code: 'SWEEP_SOURCE_MISSING',
      message:
        'DC taraması için taranan kaynak seçilmedi ya da devrede değil. “Taranan kaynak” listesinden devredeki bir kaynağı seçin; sanal bir kaynağı taramak için kendi sekmesinde iki ucunu devreye bağlayıp çıkışını açın.',
    });
  }

  // Project and request --------------------------------------------------------------------
  const ambientKelvin = request.options?.temperature;
  const ambientCelsius = typeof ambientKelvin === 'number' && Number.isFinite(ambientKelvin) ? ambientKelvin - KELVIN_OFFSET : undefined;
  if (ambientCelsius !== undefined) environment.ambientTemperatureC = ambientCelsius;

  const simulationSettings: NonNullable<EngineProject['settings']['simulation']> = { groundPolicy: 'auto', unsupportedComponentPolicy: 'warn-open' };
  if (request.groundNetId && netPins.has(request.groundNetId)) simulationSettings.groundNetId = request.groundNetId;
  if (ambientCelsius !== undefined) simulationSettings.ambientTemperatureC = ambientCelsius;

  const project: EngineProject = {
    schemaVersion: '1.0.0',
    id: request.projectId,
    name: request.projectId,
    components: engineComponents,
    nets: engineNets,
    wires: [],
    schematic: null,
    pcb: null,
    settings: { simulation: simulationSettings },
    definitions: [...engineDefinitions.values()],
    ...(options.revision !== undefined ? { revision: options.revision } : {}),
  };

  const engineRequest: EngineRequest = {
    schemaVersion: '1.0.0',
    requestId: request.id,
    analysis: toAnalysisSpec(request.analysis, options, netPins),
    progressIntervalMs: 100,
    ...(probes.length > 0 ? { probes } : {}),
    ...(Object.keys(environment).length > 0 ? { environment } : {}),
  };
  if (request.options) {
    const numerical: NonNullable<EngineRequest['options']> = {};
    if (typeof request.options.relativeTolerance === 'number') numerical.reltol = request.options.relativeTolerance;
    if (typeof request.options.absoluteTolerance === 'number') numerical.abstol = request.options.absoluteTolerance;
    if (typeof request.options.maxIterations === 'number') numerical.maxDcIterations = request.options.maxIterations;
    if (ambientCelsius !== undefined) numerical.temperatureC = ambientCelsius;
    if (Object.keys(numerical).length > 0) engineRequest.options = numerical;
  }
  if (request.analysis.type === 'interactive') {
    // A live run is paced by real time and ended by the user. The limits that keep a batch run
    // from working without end (number of steps, digital events, processor cycles, ten minutes
    // of computing) would end it after seconds or minutes of circuit time; the worker stays
    // responsive and can be stopped at any moment, so they are lifted for this run.
    engineRequest.limits = {
      maxWallTimeMs: 24 * 3600 * 1000,
      maxTimeSteps: Number.MAX_SAFE_INTEGER,
      maxDigitalEvents: Number.MAX_SAFE_INTEGER,
      maxMcuCycles: Number.MAX_SAFE_INTEGER,
    };
  }

  return { project, request: engineRequest, components, netPins, voltageProbes, currentProbes, digitalProbes, netOfPin, enginePinFor, notes };
}

/** The translation found that the request cannot be solved; its notes say what is missing. */
export function isBlocked(circuit: TranslatedCircuit): boolean {
  return circuit.notes.some((note) => note.severity === 'error');
}
