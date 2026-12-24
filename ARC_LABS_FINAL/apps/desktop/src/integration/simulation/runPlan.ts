/**
 * From "run this analysis" to what the engine is given: the request of the host, completed with
 * the settings the project stores for the simulation workspace (analysis parameters, virtual
 * sources, probes, firmware).
 *
 * Pure functions without worker or DOM, so the cross-module tests run exactly this code.
 */
import type { ComponentInstance, ParameterValue, PinReference, SimulationAnalysisType, SimulationRequest } from '@notreda/shared';
import { functionGeneratorParameters, isLiveParameter, type ParameterMap } from '@notreda/simulation';
import { AC_INPUT_MODELS, engineStateFor, INSTRUMENT_PREFIX, translateCircuit, type InstrumentSource, type TranslatedCircuit, type TranslatedComponent } from './circuitTranslator';
import { modelRegistry, programmableModel } from './programmable';
import { analysisFromSettings, type SimulationSettings } from './settings';

export const FUNCTION_GENERATOR_ID = `${INSTRUMENT_PREFIX}fg`;
export const POWER_SUPPLY_ID = `${INSTRUMENT_PREFIX}ps`;

export interface RunPlan {
  /** The request of the host with the analysis parameters of the project. */
  request: SimulationRequest;
  circuit: TranslatedCircuit;
  /** Oscilloscope channel index -> ID of the recorded signal, for channels that are connected. */
  scopeSignals: ReadonlyMap<number, string>;
  /** Arduino source the boards of this run were given, by component ID. */
  sketches: Readonly<Record<string, string>>;
}

/** The virtual sources that are switched on and connected with both leads. */
export function instrumentSources(settings: SimulationSettings): InstrumentSource[] {
  const sources: InstrumentSource[] = [];
  const generator = settings.instruments.functionGenerator;
  if (generator.enabled && generator.positive && generator.negative) {
    sources.push({
      id: FUNCTION_GENERATOR_ID,
      kind: 'function-generator',
      positive: generator.positive,
      negative: generator.negative,
      parameters: functionGeneratorParameters({
        waveform: generator.waveform,
        frequency: generator.frequency,
        amplitude: generator.amplitude,
        offset: generator.offset,
        dutyCycle: generator.dutyCycle,
        enabled: true,
      }),
    });
  }
  const supply = settings.instruments.powerSupply;
  if (supply.enabled && supply.positive && supply.negative) {
    sources.push({
      id: POWER_SUPPLY_ID,
      kind: 'power-supply',
      positive: supply.positive,
      negative: supply.negative,
      parameters: { voltage: supply.voltage, currentLimit: supply.currentLimit, enabled: true },
    });
  }
  return sources;
}

/** A component of the circuit an AC sweep can take as its reference input. */
export function isAcInput(component: TranslatedComponent | undefined): boolean {
  return component !== undefined && component.role === 'model' && component.binding !== null && AC_INPUT_MODELS.has(component.binding.modelId);
}

/**
 * `selected` is the analysis chosen in the project. The host builds its request from that choice,
 * but it cannot describe a DC sweep - it does not know the sources of a circuit - and asks for an
 * operating point in its place. The sweep the user chose is restored here.
 */
export function planRun(hostRequest: SimulationRequest, settings: SimulationSettings, selected: SimulationAnalysisType = hostRequest.analysis.type): RunPlan {
  const type = selected === 'dc-sweep' && hostRequest.analysis.type === 'dc-operating-point' ? 'dc-sweep' : hostRequest.analysis.type;
  const analysis = analysisFromSettings(type, settings);
  const request: SimulationRequest = { ...hostRequest, analysis };
  const sources = instrumentSources(settings);

  // A first translation answers "which net is this pin on" for the probes of the instruments.
  const lookup = translateCircuit(request, { sources });
  const netOf = (pin: PinReference | null): string | undefined => (pin ? lookup.netOfPin(pin) : undefined);

  const probeNetIds: string[] = [];
  const channelNets = new Map<number, string>();
  settings.instruments.oscilloscope.channels.forEach((channel, index) => {
    const netId = channel.enabled ? netOf(channel.pin) : undefined;
    if (netId === undefined) return;
    channelNets.set(index, netId);
    if (!probeNetIds.includes(netId)) probeNetIds.push(netId);
  });
  const acOutputNetId = netOf(settings.analysis.ac.output);
  if (acOutputNetId !== undefined && !probeNetIds.includes(acOutputNetId)) probeNetIds.push(acOutputNetId);

  // Programs and memory contents go to parts that take them. What the project keeps for a part that
  // was deleted or replaced by another one is left out.
  const textsOf = <File>(files: Readonly<Record<string, File>>, kind: 'board' | 'memory', read: (file: File) => string): Record<string, string> =>
    Object.fromEntries(
      Object.entries(files).flatMap(([componentId, file]) => {
        const modelId = lookup.components.get(componentId)?.binding?.modelId;
        return modelId !== undefined && programmableModel(modelId)?.kind === kind ? [[componentId, read(file)]] : [];
      }),
    );
  const firmware = textsOf(settings.firmware, 'board', (image) => image.hex);
  const sketches = Object.fromEntries(Object.entries(textsOf(settings.sketches, 'board', (sketch) => sketch.source)).filter(([componentId]) => firmware[componentId] === undefined));
  const memories = textsOf(settings.memories, 'memory', (image) => image.contents);

  // The reference input of an AC sweep: the chosen source of the circuit when it is an independent
  // source (a battery), otherwise the function generator when it is connected.
  const chosenInput = settings.analysis.ac.inputComponentId;
  const acInputComponentId = chosenInput !== null && isAcInput(lookup.components.get(chosenInput)) ? chosenInput : sources.find((source) => source.kind === 'function-generator')?.id;

  const circuit = translateCircuit(request, {
    firmware,
    sketches,
    memories,
    sources,
    probeNetIds,
    digitalPins: settings.instruments.logicAnalyzer.channels,
    transientStart: settings.analysis.transient.start,
    ...(acInputComponentId !== undefined ? { acInputComponentId } : {}),
    ...(acOutputNetId !== undefined ? { acOutputNetId } : {}),
  });

  const scopeSignals = new Map<number, string>();
  for (const [index, netId] of channelNets) {
    const signal = circuit.voltageProbes.get(netId);
    if (signal !== undefined) scopeSignals.set(index, signal);
  }
  return { request, circuit, scopeSignals, sketches };
}

/* ------------------------------------------------------------------ */
/* Logic analyzer                                                      */
/* ------------------------------------------------------------------ */

/** A logic trace of the engine result, as far as the channel lookup needs it. */
interface RecordedLogicTrace {
  id: string;
  pin?: { componentId: string; pinId: string };
}

export interface LogicChannelTrace {
  /** The pin the user chose as a channel. */
  pin: PinReference;
  /** ID of the trace in `waveforms.digital` of the engine result. */
  traceId: string;
}

/**
 * The logic traces the engine recorded for the channels of the logic analyzer.
 *
 * The engine records the logic level of every pin of a digital part or a microcontroller that
 * takes part in the circuit, and names the trace after that pin of its own model. A channel of
 * the logic analyzer is a pin of the project: it shows the trace of a digital pin on the same
 * net — the pin itself when it is one, otherwise the driver or receiver it is wired to (a
 * resistor lead or a breadboard hole has no logic level of its own). Channels on a net without
 * any digital pin are left out; the caller lists them as not recorded.
 */
export function logicChannelTraces(digital: readonly RecordedLogicTrace[], circuit: TranslatedCircuit, channels: readonly PinReference[]): LogicChannelTrace[] {
  if (digital.length === 0 || channels.length === 0) return [];
  const netOfEnginePin = new Map<string, string>();
  for (const net of circuit.project.nets) {
    for (const pin of net.pins) netOfEnginePin.set(`${pin.componentId}\u0000${pin.pinId}`, net.id);
  }
  const tracesOfNet = new Map<string, RecordedLogicTrace[]>();
  for (const trace of digital) {
    if (!trace.pin) continue;
    const netId = netOfEnginePin.get(`${trace.pin.componentId}\u0000${trace.pin.pinId}`);
    if (netId === undefined) continue;
    const known = tracesOfNet.get(netId);
    if (known) known.push(trace);
    else tracesOfNet.set(netId, [trace]);
  }
  /** The output side of a bidirectional pin is recorded as "d(x)", its input side as "d(x:in)". */
  const isInputSide = (trace: RecordedLogicTrace): boolean => trace.id.endsWith(':in)');
  const found: LogicChannelTrace[] = [];
  for (const pin of channels) {
    const netId = circuit.netOfPin(pin);
    const candidates = netId === undefined ? [] : (tracesOfNet.get(netId) ?? []);
    const preferred =
      candidates.find((trace) => trace.pin?.componentId === pin.componentId && !isInputSide(trace)) ??
      candidates.find((trace) => trace.pin?.componentId === pin.componentId) ??
      candidates.find((trace) => !isInputSide(trace)) ??
      candidates[0];
    if (preferred && !found.some((entry) => entry.traceId === preferred.id)) found.push({ pin, traceId: preferred.id });
  }
  return found;
}

/* ------------------------------------------------------------------ */
/* Changes while a live simulation runs                                */
/* ------------------------------------------------------------------ */

/** Which values a running simulation can take over is a property of the engine's models. */
export const takesOverLive = (modelId: string, modelParameter: string): boolean => isLiveParameter(modelRegistry(), modelId, modelParameter);

export type LiveUpdate = { kind: 'state'; updates: { componentId: string; state: ParameterMap }[] } | { kind: 'restart' };

/**
 * What a change of parameter values means for a running simulation: values the engine can take
 * over on the fly (a pressed button, a turned knob, the light on a sensor), or a new netlist.
 */
export function liveUpdateFor(before: readonly ComponentInstance[], after: readonly ComponentInstance[], circuit: TranslatedCircuit): LiveUpdate {
  const previous = new Map(before.map((component) => [component.id, component]));
  const updates: { componentId: string; state: ParameterMap }[] = [];
  for (const component of after) {
    const old = previous.get(component.id);
    if (!old) return { kind: 'restart' };
    if (old.parameters === component.parameters) continue;
    const changed: Record<string, ParameterValue> = {};
    for (const [parameterId, value] of Object.entries(component.parameters)) {
      if (old.parameters[parameterId] !== value) changed[parameterId] = value;
    }
    if (Object.keys(old.parameters).some((parameterId) => !(parameterId in component.parameters))) return { kind: 'restart' };
    if (Object.keys(changed).length === 0) continue;
    const translated = circuit.components.get(component.id);
    // A part that is not in the netlist (a breadboard, a part without a model) changes nothing.
    if (!translated || translated.role !== 'model') continue;
    const state = liveState(translated, changed);
    if (state === null) return { kind: 'restart' };
    if (Object.keys(state).length > 0) updates.push({ componentId: component.id, state });
  }
  return { kind: 'state', updates };
}

/** Values for a part of a running simulation that do not come from the project; null when it cannot take them. */
export function liveInput(circuit: TranslatedCircuit, componentId: string, values: Readonly<Record<string, ParameterValue>>): ParameterMap | null {
  const component = circuit.components.get(componentId);
  return component && component.role === 'model' ? liveState(component, values) : null;
}

function liveState(component: TranslatedComponent, changed: Readonly<Record<string, ParameterValue>>): ParameterMap | null {
  const binding = component.binding;
  if (!binding) return null;
  const state: ParameterMap = {};
  const mapped: Record<string, ParameterValue> = {};
  for (const [parameterId, value] of Object.entries(changed)) {
    const environmentInput = binding.environment?.[parameterId];
    if (environmentInput !== undefined) {
      if (typeof value !== 'number') return null;
      state[environmentInput] = value;
      continue;
    }
    const modelParameter = binding.parameterMap[parameterId];
    // A parameter the model does not use (a tolerance, a colour band) leaves the simulation as it is.
    if (modelParameter === undefined) continue;
    if (!takesOverLive(binding.modelId, modelParameter)) return null;
    mapped[parameterId] = value;
  }
  return { ...state, ...(engineStateFor(component, mapped) ?? {}) };
}
