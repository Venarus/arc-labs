import type { DefinitionLookup } from '../components/resolvedDefinition';
import { SCHEMA_VERSION } from '../shared/contract';
import type {
  ComponentVisualState,
  Project,
  SimulationMeasurement,
  SimulationRequest,
  SimulationResult,
  SimulationWarning,
} from '../shared/contract';
import { issue } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { createId } from '../shared/ids';
import type { IdFactory } from '../shared/ids';

/**
 * Boundary between the 3D engine and the simulation module (@notreda/simulation, PC 4).
 *
 * Outbound: the engine can describe the project's electrical connectivity
 * (`buildSimulationRequest`). Inbound: the engine can DISPLAY states that the simulation
 * computed (`SimulationVisualFrame`). The engine contains no solver and never produces
 * voltages, currents or component states of its own. Without a simulation module the
 * workspace reports "simulation unavailable" and all components keep their neutral look.
 */

export interface SimulationVisualFrame {
  /** Identifier of the module that computed the states, e.g. "@notreda/simulation". */
  source: string;
  /** Simulation time in seconds, if applicable. */
  time?: number;
  /** Visual state per component instance ID. Instances that are not listed look neutral. */
  componentStates: Record<string, ComponentVisualState>;
  warnings?: SimulationWarning[];
  measurements?: SimulationMeasurement[];
}

export interface SimulationStatus {
  /** True while externally supplied simulation states are being displayed. */
  available: boolean;
  /** Module that supplied the displayed states. */
  source: string | null;
  /** Simulation time of the displayed frame in seconds. */
  time: number | null;
  componentCount: number;
  warningCount: number;
  measurementCount: number;
}

export const SIMULATION_UNAVAILABLE: Readonly<SimulationStatus> = Object.freeze({
  available: false,
  source: null,
  time: null,
  componentCount: 0,
  warningCount: 0,
  measurementCount: 0,
});

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_TEXT_LENGTH = 240;
const SEVERITIES = new Set(['info', 'warning', 'error']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateState(state: unknown): string | null {
  if (!isRecord(state)) {
    return 'state';
  }
  if (state.brightness !== undefined && !isFiniteNumber(state.brightness)) {
    return 'brightness';
  }
  if (state.color !== undefined && !(typeof state.color === 'string' && COLOR_PATTERN.test(state.color))) {
    return 'color';
  }
  if (state.angleDeg !== undefined && !isFiniteNumber(state.angleDeg)) {
    return 'angleDeg';
  }
  if (state.energized !== undefined && typeof state.energized !== 'boolean') {
    return 'energized';
  }
  if (state.closed !== undefined && typeof state.closed !== 'boolean') {
    return 'closed';
  }
  if (state.displayText !== undefined) {
    const lines = state.displayText;
    if (!Array.isArray(lines) || lines.some((line) => typeof line !== 'string' || line.length > MAX_TEXT_LENGTH)) {
      return 'displayText';
    }
  }
  if (state.channels !== undefined) {
    if (!isRecord(state.channels) || Object.values(state.channels).some((value) => !isFiniteNumber(value))) {
      return 'channels';
    }
  }
  return null;
}

/** Validates a frame received from the simulation module. An empty result means "valid". */
export function validateSimulationFrame(frame: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const invalid = (reason: string): void => {
    issues.push(issue('SIMULATION_STATE_INVALID', { reason }));
  };
  if (!isRecord(frame)) {
    invalid('not-an-object');
    return issues;
  }
  if (typeof frame.source !== 'string' || frame.source.trim().length === 0 || frame.source.length > 120) {
    invalid('source');
  }
  if (frame.time !== undefined && !isFiniteNumber(frame.time)) {
    invalid('time');
  }
  if (!isRecord(frame.componentStates)) {
    invalid('componentStates');
  } else {
    for (const [componentId, state] of Object.entries(frame.componentStates)) {
      const problem = validateState(state);
      if (problem) {
        invalid(`componentStates.${componentId.slice(0, 64)}.${problem}`);
      }
    }
  }
  if (frame.warnings !== undefined) {
    if (!Array.isArray(frame.warnings)) {
      invalid('warnings');
    } else {
      frame.warnings.forEach((warning, index) => {
        if (
          !isRecord(warning) ||
          typeof warning.id !== 'string' ||
          typeof warning.message !== 'string' ||
          warning.message.length > MAX_TEXT_LENGTH ||
          !SEVERITIES.has(String(warning.severity))
        ) {
          invalid(`warnings.${index}`);
        }
      });
    }
  }
  if (frame.measurements !== undefined) {
    if (!Array.isArray(frame.measurements)) {
      invalid('measurements');
    } else {
      frame.measurements.forEach((measurement, index) => {
        if (
          !isRecord(measurement) ||
          typeof measurement.id !== 'string' ||
          typeof measurement.quantity !== 'string' ||
          typeof measurement.unit !== 'string' ||
          measurement.unit.length > 12 ||
          !isFiniteNumber(measurement.value)
        ) {
          invalid(`measurements.${index}`);
        }
      });
    }
  }
  return issues;
}

/** Adapter from the shared `SimulationResult` entity to a frame the engine can display. */
export function frameFromSimulationResult(result: SimulationResult, source: string): SimulationVisualFrame {
  const frame: SimulationVisualFrame = {
    source,
    componentStates: result.componentStates ?? {},
  };
  if (result.time !== undefined) {
    frame.time = result.time;
  }
  if (result.warnings) {
    frame.warnings = result.warnings;
  }
  if (result.measurements) {
    frame.measurements = result.measurements;
  }
  return frame;
}

export interface SimulationRequestOptions {
  idFactory?: IdFactory;
  /** Analysis settings, passed through untouched. */
  analysis?: Record<string, unknown>;
}

/**
 * Describes the electrical connectivity of a project for the simulation module:
 * components with their parameters and the nets with their member pins, all by stable ID.
 */
export function buildSimulationRequest(
  project: Project,
  lookup: DefinitionLookup,
  options: SimulationRequestOptions = {},
): SimulationRequest {
  const idFactory = options.idFactory ?? createId;
  const request: SimulationRequest = {
    schemaVersion: SCHEMA_VERSION,
    id: idFactory('sim'),
    projectId: project.id,
    components: project.components.map((component) => {
      const definition = lookup(component.definitionId)?.definition;
      const entry: SimulationRequest['components'][number] = {
        id: component.id,
        definitionId: component.definitionId,
        properties: { ...definition?.defaultProperties, ...component.properties },
      };
      if (definition?.simulationModel) {
        entry.simulationModel = definition.simulationModel;
      }
      return entry;
    }),
    nets: project.nets.map((net) => ({ id: net.id, name: net.name, pins: net.pins.map((pin) => ({ ...pin })) })),
  };
  if (options.analysis) {
    request.analysis = options.analysis;
  }
  return request;
}

/**
 * Formats a measurement value with an SI prefix, e.g. 0.0153 A -> "15.3 mA". With a locale the
 * number is written the way that language writes it ("15,3 mA" in Turkish).
 */
export function formatMeasurement(value: number, unit: string, locale?: string): string {
  if (!Number.isFinite(value)) {
    return `- ${unit}`;
  }
  const prefixes: Array<[number, string]> = [
    [1e9, 'G'],
    [1e6, 'M'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'µ'],
    [1e-9, 'n'],
    [1e-12, 'p'],
  ];
  const magnitude = Math.abs(value);
  if (magnitude === 0) {
    return `0 ${unit}`;
  }
  for (const [factor, prefix] of prefixes) {
    if (magnitude >= factor) {
      const scaled = Number((value / factor).toPrecision(3));
      const text = locale === undefined ? String(scaled) : scaled.toLocaleString(locale, { maximumSignificantDigits: 3, useGrouping: false });
      return `${text} ${prefix}${unit}`;
    }
  }
  return `${value.toExponential(2)} ${unit}`;
}
