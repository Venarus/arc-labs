/**
 * A result of @notreda/simulation -> the `SimulationResult` of the shared contract.
 *
 * Everything in the contract result is a value the engine computed, re-keyed from the
 * engine's model pins to the pins and nets of the application. Nothing is estimated here:
 * a quantity the engine did not report is left out.
 *
 * Display channels (`componentStates[].quantities`) the 3D view understands:
 *
 *   brightness        0..1   luminous output of an LED (engine: normalised forward current)
 *   color             #rrggbb colour of the light (lens colour of the part, or the RGB mix)
 *   segment_<a..g,dp> 0..1   segments of a seven-segment display
 *   indicator_<name>  0 | 1  indicator LED of a board, from the simulated level of its pin
 *   energized, closed        relay coil and switch contact
 *   motorSpeed        rad/s  shaft speed, the sign is the direction
 *   <part channel>           position of a movable part (button cap, knob), from the parameter
 *                            the simulation was run with
 *   power             W      power dissipated in the component
 */
import { readLibraryExtension } from '@notreda/components';
import { SCHEMA_VERSION } from '@notreda/shared';
import type { ParameterDefinition, ParameterValue, PinReference, SimulationDiagnostic, SimulationRequest, SimulationResult } from '@notreda/shared';
import type { ComponentResult, Diagnostic as EngineDiagnostic, SimulationProgress, SimulationResult as EngineResult, Waveform } from '@notreda/simulation';
import { INSTRUMENT_PREFIX, type TranslatedCircuit, type TranslatedComponent } from './circuitTranslator';
import { meterWarningText } from './displays';

const QUANTITY_KEY = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
/** A pin above this voltage lights the indicator LED that follows it (logic boards of 3.3 V and 5 V). */
const INDICATOR_THRESHOLD_V = 1.5;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isInstrument = (componentId: string): boolean => componentId.startsWith(INSTRUMENT_PREFIX);

function quantityKey(name: string): string | null {
  const key = name.replace(/[^A-Za-z0-9_.-]/g, '_');
  return QUANTITY_KEY.test(key) ? key : null;
}

function toHex(red: number, green: number, blue: number): string {
  const channel = (value: number): string => Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, '0');
  return `#${channel(red)}${channel(green)}${channel(blue)}`;
}

/** Position of a parameter value between the ends of its range, 0..1, or null when it has no range. */
function normalised(value: ParameterValue | undefined, parameter: ParameterDefinition | undefined): number | null {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const options = parameter?.options ?? [];
    const index = options.findIndex((option) => option.value === value);
    return index >= 0 && options.length > 1 ? index / (options.length - 1) : null;
  }
  if (!finite(value)) return null;
  if (parameter && finite(parameter.min) && finite(parameter.max) && parameter.max > parameter.min) {
    return Math.min(1, Math.max(0, (value - parameter.min) / (parameter.max - parameter.min)));
  }
  return value >= 0 && value <= 1 ? value : null;
}

function componentQuantities(component: TranslatedComponent, result: ComponentResult): Record<string, number | string | boolean> {
  const quantities: Record<string, number | string | boolean> = {};
  const put = (name: string, value: unknown): void => {
    const key = quantityKey(name);
    if (key === null) return;
    if (finite(value) || typeof value === 'boolean' || (typeof value === 'string' && value.length <= 240)) quantities[key] = value;
  };

  if (finite(result.power)) put('power', result.power);
  for (const [name, value] of Object.entries(result.quantities ?? {})) put(name, value);
  for (const [name, value] of Object.entries(result.state ?? {})) put(name, value);

  const visual = result.visual;
  if (visual) {
    if (finite(visual.ledIntensity)) {
      put('brightness', Math.min(1, Math.max(0, visual.ledIntensity)));
      const colour = component.parameters.color;
      if (typeof colour === 'string' && HEX_COLOUR.test(colour)) put('color', colour.toLowerCase());
    }
    if (visual.rgb) {
      const { r, g, b } = visual.rgb;
      const peak = Math.max(r, g, b);
      put('brightness', finite(peak) ? Math.min(1, Math.max(0, peak)) : 0);
      // The mix decides the hue, the brightness channel decides how strongly it shines.
      if (finite(peak) && peak > 0) put('color', toHex(r / peak, g / peak, b / peak));
      put('red', r);
      put('green', g);
      put('blue', b);
    }
    for (const [segment, level] of Object.entries(visual.segments ?? {})) put(`segment_${segment}`, level);
    if (visual.relayEnergized !== undefined) put('energized', visual.relayEnergized);
    if (visual.switchClosed !== undefined) put('closed', visual.switchClosed);
    if (finite(visual.motorSpeed)) put('motorSpeed', visual.motorSpeed);
    if (visual.motorDirection !== undefined) put('motorDirection', visual.motorDirection);
    if (visual.buzzerActive !== undefined) put('buzzerActive', visual.buzzerActive);
    if (finite(visual.buzzerFrequency)) put('buzzerFrequency', visual.buzzerFrequency);
    for (const [pin, level] of Object.entries(visual.digitalLevels ?? {})) {
      const electricalPin = component.electricalPinOfModelPin.get(pin) ?? pin;
      put(`level_${electricalPin}`, level);
    }
  }

  const library = component.definition ? readLibraryExtension(component.definition) : null;
  for (const indicator of library?.indicators ?? []) {
    const modelPin = component.modelPinsOfElectricalPin.get(indicator.pin)?.[0];
    const voltage = modelPin !== undefined ? result.pinVoltages?.[modelPin] : undefined;
    if (!finite(voltage)) continue;
    const high = voltage > INDICATOR_THRESHOLD_V;
    put(`indicator_${indicator.name}`, (indicator.activeLow ? !high : high) ? 1 : 0);
  }
  for (const part of library?.movableParts ?? []) {
    // A position the model computed (the horn of a servo, the shaft of a stepper motor) is the
    // position of the part; the parameter only says where it started. And a state the model
    // reports under the name of the parameter (the waveform of a generator, "running" of an
    // oscilloscope) is that state: it is never replaced by the travel of a button.
    if (quantities[part.channel] !== undefined) continue;
    const parameter = component.definition?.parameters.find((candidate) => candidate.id === part.parameter);
    const position = normalised(component.parameters[part.parameter], parameter);
    if (position === null) continue;
    put(part.channel, part.kind === 'translate' ? position : part.from + (part.to - part.from) * position);
  }
  return quantities;
}

function toContractPin(circuit: TranslatedCircuit, pin: { componentId: string; pinId: string }): PinReference | undefined {
  const component = circuit.components.get(pin.componentId);
  if (!component) return undefined;
  return { componentId: pin.componentId, pinId: component.electricalPinOfModelPin.get(pin.pinId) ?? pin.pinId };
}

/**
 * Diagnostics the application shows as a note instead of a warning.
 *
 * CONN_NO_GROUND: a circuit without a ground symbol — every battery circuit on a breadboard —
 * is solved against the negative terminal of its source. The engine says which node that is;
 * nothing is wrong with the circuit, so the message is kept and shown as information.
 */
const NOTES = new Set(['CONN_NO_GROUND']);

/**
 * The engine lists every unconnected pin as information, which is right for the unused pins of
 * an integrated circuit or a board. A part with two or three terminals that is wired on one
 * side and open on another is a different matter: no current can flow through it, and that is
 * almost always a wiring mistake. Those are shown as warnings.
 */
const OPEN_LEAD_CODE = 'CONN_UNCONNECTED_PIN';
const OPEN_LEAD_MAX_TERMINALS = 3;

const INSTRUMENT_NAMES: Readonly<Record<string, string>> = { fg: 'Fonksiyon üreteci', ps: 'DC güç kaynağı' };

export type DiagnosticTranslator = (diagnostic: EngineDiagnostic) => SimulationDiagnostic;

/**
 * Diagnostics of the engine in terms of the application: pins and nets of the contract, and
 * reference designators and net names in the text instead of internal identifiers.
 */
export function createDiagnosticTranslator(request: SimulationRequest, circuit: TranslatedCircuit): DiagnosticTranslator {
  const netNames = new Map(request.circuit.nets.map((net) => [net.id, net.name]));
  const readable = (message: string, diagnostic: EngineDiagnostic): string => {
    let text = message;
    for (const componentId of new Set([...diagnostic.componentIds, ...diagnostic.pins.map((pin) => pin.componentId)])) {
      const name = isInstrument(componentId) ? INSTRUMENT_NAMES[componentId.slice(INSTRUMENT_PREFIX.length)] : circuit.components.get(componentId)?.reference;
      if (name && name !== componentId) text = text.split(componentId).join(name);
    }
    for (const netId of diagnostic.netIds) {
      const name = netNames.get(netId);
      if (name && name !== netId) text = text.split(netId).join(name);
    }
    return text;
  };
  const wiredComponents = new Set<string>();
  for (const net of request.circuit.nets) {
    if (net.pins.length < 2) continue;
    for (const pin of net.pins) wiredComponents.add(pin.componentId);
  }
  const isOpenLead = (diagnostic: EngineDiagnostic): boolean => {
    if (diagnostic.code !== OPEN_LEAD_CODE || diagnostic.severity !== 'info') return false;
    return diagnostic.componentIds.some((id) => {
      const component = circuit.components.get(id);
      return component !== undefined && component.role === 'model' && component.electricalPinOfModelPin.size <= OPEN_LEAD_MAX_TERMINALS && wiredComponents.has(id);
    });
  };
  return (diagnostic) => {
    const message = readable(diagnostic.hint ? `${diagnostic.message} ${diagnostic.hint}` : diagnostic.message, diagnostic);
    const note = NOTES.has(diagnostic.code);
    const severity = note ? 'info' : isOpenLead(diagnostic) ? 'warning' : diagnostic.severity;
    const entry: SimulationDiagnostic = { severity, code: diagnostic.code.slice(0, 120) || 'UNKNOWN', message: message.slice(0, 4000) };
    // A note about the whole circuit is not pinned to one of its components.
    const componentId = note ? undefined : diagnostic.componentIds.find((id) => circuit.components.has(id));
    if (componentId !== undefined) entry.componentId = componentId;
    const netId = diagnostic.netIds.find((id) => netNames.has(id));
    if (netId !== undefined) entry.netId = netId;
    for (const pin of diagnostic.pins) {
      const mapped = toContractPin(circuit, pin);
      if (mapped) {
        entry.pin = mapped;
        break;
      }
    }
    return entry;
  };
}

const toArray = (values: ArrayLike<number>): number[] => Array.from(values, (value) => (Number.isFinite(value) ? value : 0));

/** The series of a result and its independent variable, when the analysis produced one. */
function seriesOf(native: EngineResult): { sweep: NonNullable<SimulationResult['sweep']>; signal(id: string): number[] | undefined } | null {
  if (native.waveforms && native.waveforms.time.length > 0) {
    const signals = new Map<string, Waveform>(native.waveforms.signals.map((signal) => [signal.id, signal]));
    return {
      sweep: { quantity: 'time', unit: 's', values: toArray(native.waveforms.time) },
      signal: (id) => {
        const signal = signals.get(id);
        return signal ? toArray(signal.values) : undefined;
      },
    };
  }
  if (native.frequencyResponse && native.frequencyResponse.frequencies.length > 0) {
    const signals = new Map(native.frequencyResponse.signals.map((signal) => [signal.id, signal]));
    return {
      sweep: { quantity: 'frequency', unit: 'Hz', values: toArray(native.frequencyResponse.frequencies) },
      // Amplitude of the phasor; the phase is available to the instruments from the engine result.
      signal: (id) => {
        const signal = signals.get(id);
        return signal ? toArray(signal.magnitude) : undefined;
      },
    };
  }
  if (native.sweep && native.sweep.values.length > 0) {
    const signals = new Map<string, Waveform>(native.sweep.signals.map((signal) => [signal.id, signal]));
    return {
      sweep: { quantity: 'parameter', unit: 'V', values: toArray(native.sweep.values) },
      signal: (id) => {
        const signal = signals.get(id);
        return signal ? toArray(signal.values) : undefined;
      },
    };
  }
  return null;
}

/** One solved state of the circuit: what a DC analysis returns and what a running simulation reports while it runs. */
interface CircuitPoint {
  nodeVoltages: Readonly<Record<string, number>>;
  components: Readonly<Record<string, ComponentResult>>;
}

function pointVoltages(point: CircuitPoint, request: SimulationRequest, circuit: TranslatedCircuit): SimulationResult['netVoltages'] {
  const netVoltages: SimulationResult['netVoltages'] = [];
  for (const net of request.circuit.nets) {
    let voltage: number | undefined = point.nodeVoltages[net.id];
    if (!finite(voltage)) {
      const pin = circuit.netPins.get(net.id);
      voltage = pin ? point.components[pin.componentId]?.pinVoltages?.[pin.pinId] : undefined;
    }
    if (finite(voltage)) netVoltages.push({ netId: net.id, values: [voltage] });
  }
  return netVoltages;
}

function pointCurrents(point: CircuitPoint, circuit: TranslatedCircuit): SimulationResult['pinCurrents'] {
  const pinCurrents: SimulationResult['pinCurrents'] = [];
  for (const component of circuit.components.values()) {
    if (component.role !== 'model') continue;
    const currents = point.components[component.id]?.pinCurrents;
    if (!currents) continue;
    for (const [electricalPin, modelPins] of component.modelPinsOfElectricalPin) {
      let total = 0;
      let reported = false;
      for (const modelPin of modelPins) {
        const current = currents[modelPin];
        if (finite(current)) {
          total += current;
          reported = true;
        }
      }
      if (reported) pinCurrents.push({ pin: { componentId: component.id, pinId: electricalPin }, values: [total] });
    }
  }
  return pinCurrents;
}

function componentStatesOf(components: Readonly<Record<string, ComponentResult>>, circuit: TranslatedCircuit): NonNullable<SimulationResult['componentStates']> {
  const componentStates: NonNullable<SimulationResult['componentStates']> = [];
  for (const [componentId, componentResult] of Object.entries(components)) {
    if (isInstrument(componentId)) continue;
    const component = circuit.components.get(componentId);
    if (!component) continue;
    const quantities = componentQuantities(component, componentResult);
    if (Object.keys(quantities).length > 0) componentStates.push({ componentId, quantities });
  }
  return componentStates;
}

/**
 * What the measuring instruments on the bench say about their own connection: a multimeter whose
 * probes hang in the air, or whose red probe sits in the current jack while it is set to volts.
 * The reading on its screen is marked there; here the same finding becomes a sentence in the
 * diagnostics of the result, pinned to the instrument.
 */
function instrumentDiagnostics(componentStates: NonNullable<SimulationResult['componentStates']>, circuit: TranslatedCircuit): SimulationDiagnostic[] {
  const diagnostics: SimulationDiagnostic[] = [];
  for (const state of componentStates) {
    const warning = state.quantities.warning;
    const text = meterWarningText(warning);
    if (text === null || typeof warning !== 'string') continue;
    const reference = circuit.components.get(state.componentId)?.reference ?? state.componentId;
    diagnostics.push({
      // A missing signal is a remark about the circuit; everything else is a mistake in the hook-up.
      severity: warning === 'no-signal' ? 'info' : 'warning',
      code: `INSTRUMENT_${warning.toUpperCase().replace(/-/g, '_')}`,
      message: `${reference}: ${text}`,
      componentId: state.componentId,
    });
  }
  return diagnostics;
}

/**
 * The state a running simulation reports between its start and its end, as a result of the
 * contract with one value per net and pin. Returns null when the report carries no state (the
 * engine sends it for analyses over time only).
 */
export function toLiveResult(progress: SimulationProgress, request: SimulationRequest, circuit: TranslatedCircuit, startedAt: string): SimulationResult | null {
  if (!progress.components || !progress.nodeVoltages) return null;
  const point: CircuitPoint = { nodeVoltages: progress.nodeVoltages, components: progress.components };
  const result: SimulationResult = {
    schemaVersion: SCHEMA_VERSION,
    requestId: request.id,
    status: 'completed',
    analysisType: request.analysis.type,
    startedAt,
    finishedAt: new Date().toISOString(),
    sweep: { quantity: 'time', unit: 's', values: [finite(progress.simulationTime) ? progress.simulationTime : 0] },
    netVoltages: pointVoltages(point, request, circuit),
    pinCurrents: pointCurrents(point, circuit),
    componentStates: componentStatesOf(point.components, circuit),
    diagnostics: [...circuit.notes],
  };
  result.diagnostics.push(...instrumentDiagnostics(result.componentStates ?? [], circuit));
  if (Number.isInteger(progress.steps) && progress.steps >= 0) result.statistics = { steps: progress.steps };
  return result;
}

export function toContractResult(native: EngineResult, request: SimulationRequest, circuit: TranslatedCircuit): SimulationResult {
  const translateDiagnostic = createDiagnosticTranslator(request, circuit);
  const series = seriesOf(native);

  let netVoltages: SimulationResult['netVoltages'] = [];
  let pinCurrents: SimulationResult['pinCurrents'] = [];
  if (series) {
    for (const net of request.circuit.nets) {
      const probe = circuit.voltageProbes.get(net.id);
      const values = probe !== undefined ? series.signal(probe) : undefined;
      if (values) netVoltages.push({ netId: net.id, values });
    }
    for (const [probe, pin] of circuit.currentProbes) {
      const values = series.signal(probe);
      if (values) pinCurrents.push({ pin, values });
    }
  } else {
    netVoltages = pointVoltages(native, request, circuit);
    pinCurrents = pointCurrents(native, circuit);
  }

  const componentStates = componentStatesOf(native.components, circuit);

  const diagnostics: SimulationDiagnostic[] = [
    ...circuit.notes,
    ...native.diagnostics.map(translateDiagnostic),
    ...instrumentDiagnostics(componentStates, circuit),
  ].slice(0, 10_000);

  const result: SimulationResult = {
    schemaVersion: SCHEMA_VERSION,
    requestId: request.id,
    // A run that reached a limit of the engine still carries valid data up to that point; the
    // engine names the limit in a diagnostic.
    status: native.status === 'partial' ? 'completed' : native.status,
    analysisType: request.analysis.type,
    startedAt: native.startedAt,
    finishedAt: native.finishedAt,
    netVoltages,
    pinCurrents,
    componentStates,
    diagnostics,
  };
  if (series) result.sweep = series.sweep;

  const statistics: NonNullable<SimulationResult['statistics']> = {};
  if (finite(native.performance?.solveMs) && native.performance.solveMs >= 0) statistics.solveTimeMs = native.performance.solveMs;
  if (Number.isInteger(native.convergence?.iterations) && native.convergence.iterations >= 0) statistics.iterations = native.convergence.iterations;
  const steps = native.convergence?.acceptedSteps;
  if (typeof steps === 'number' && Number.isInteger(steps) && steps >= 0) statistics.steps = steps;
  if (Object.keys(statistics).length > 0) result.statistics = statistics;
  return result;
}

/** A contract result for a run that could not be started (the project was refused by the engine). */
export function failedResult(request: SimulationRequest, diagnostics: SimulationDiagnostic[], startedAt: Date, status: 'failed' | 'cancelled' = 'failed'): SimulationResult {
  return {
    schemaVersion: SCHEMA_VERSION,
    requestId: request.id,
    status,
    analysisType: request.analysis.type,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    netVoltages: [],
    pinCurrents: [],
    diagnostics,
  };
}

