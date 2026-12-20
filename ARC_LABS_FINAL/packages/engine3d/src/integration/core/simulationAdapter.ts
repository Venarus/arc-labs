import type { ComponentVisualState, SimulationMeasurement, SimulationWarning } from '../../shared/contract';
import type { SimulationVisualFrame } from '../simulation';
import type { CoreSimulationDisplayOptions, CoreSimulationResult } from './hostTypes';

/**
 * `SimulationResult` of the shared contract -> a frame the engine can display.
 *
 * The engine shows what the simulation module computed and adds nothing to it. A result
 * carries, per component, a set of named quantities; contract 1.0.0 does not fix their names
 * ("model-specific quantities"). The engine therefore understands them by name only:
 *
 * | quantity      | type                 | shown as                                        |
 * | ------------- | -------------------- | ----------------------------------------------- |
 * | `brightness`  | number, 0..1         | luminous output of a light source               |
 * | `color`       | string `#rrggbb`     | emitted colour                                  |
 * | `angleDeg`    | number               | shaft angle                                     |
 * | `energized`   | boolean              | relay coil state                                |
 * | `closed`      | boolean              | switch contact state                            |
 * | `displayText` | string               | lines of a character display (split at `\n`)    |
 * | anything else | number or boolean    | channel of that name, for the visual bindings   |
 * |               |                      | of the component definition (true = 1)          |
 *
 * Which channel drives which part of a model is declared by the component definition
 * (`visualBindings` in its engine extension), not here. A quantity that no binding uses has no
 * visible effect.
 */

export const SIMULATION_MODULE_ID = '@notreda/simulation';

/**
 * `source`: module that computed the result. `netVoltages` / `pinCurrents`: label every net
 * with its voltage / every reported pin with its current (off by default: many nets make many
 * labels). `sampleIndex`: which point of a series to show (time step, sweep point); the last
 * one by default.
 */
export type SimulationDisplayOptions = CoreSimulationDisplayOptions;

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_TEXT_LENGTH = 240;
const MAX_DISPLAY_LINES = 16;

function sampleOf(values: readonly number[], index: number | undefined): number | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const position = index === undefined ? values.length - 1 : Math.min(Math.max(0, Math.floor(index)), values.length - 1);
  const value = values[position];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function toVisualState(quantities: Record<string, number | string | boolean>): ComponentVisualState {
  const state: ComponentVisualState = {};
  const channels: Record<string, number> = {};
  for (const [name, value] of Object.entries(quantities)) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      continue;
    }
    switch (name) {
      case 'brightness':
        if (typeof value === 'number') {
          state.brightness = value;
        }
        break;
      case 'color':
        if (typeof value === 'string' && COLOR_PATTERN.test(value)) {
          state.color = value;
        }
        break;
      case 'angleDeg':
        if (typeof value === 'number') {
          state.angleDeg = value;
        }
        break;
      case 'energized':
        if (typeof value === 'boolean') {
          state.energized = value;
        }
        break;
      case 'closed':
        if (typeof value === 'boolean') {
          state.closed = value;
        }
        break;
      case 'displayText':
        if (typeof value === 'string') {
          state.displayText = value
            .split('\n')
            .slice(0, MAX_DISPLAY_LINES)
            .map((line) => line.slice(0, MAX_TEXT_LENGTH));
        }
        break;
      default:
        if (typeof value === 'number') {
          channels[name] = value;
        } else if (typeof value === 'boolean') {
          channels[name] = value ? 1 : 0;
        }
        break;
    }
  }
  if (Object.keys(channels).length > 0) {
    state.channels = channels;
  }
  return state;
}

/**
 * Converts a result of the simulation module. Returns null when there is nothing to show:
 * only a completed simulation is displayed, a failed or cancelled one leaves the components
 * in their neutral look.
 */
export function frameFromCoreSimulationResult(
  result: CoreSimulationResult,
  options: SimulationDisplayOptions = {},
): SimulationVisualFrame | null {
  if (result.status !== 'completed') {
    return null;
  }
  const frame: SimulationVisualFrame = {
    source: options.source?.trim() || SIMULATION_MODULE_ID,
    componentStates: {},
  };
  for (const entry of result.componentStates ?? []) {
    frame.componentStates[entry.componentId] = toVisualState(entry.quantities);
  }
  if (result.sweep?.quantity === 'time') {
    const time = sampleOf(result.sweep.values, options.sampleIndex);
    if (time !== undefined) {
      frame.time = time;
    }
  }

  const warnings: SimulationWarning[] = result.diagnostics.map((diagnostic, index) => {
    const warning: SimulationWarning = {
      id: `diagnostic-${index + 1}`,
      severity: diagnostic.severity,
      message: diagnostic.message.slice(0, MAX_TEXT_LENGTH),
    };
    if (diagnostic.componentId !== undefined) {
      warning.componentId = diagnostic.componentId;
    }
    if (diagnostic.pin !== undefined) {
      warning.pin = diagnostic.pin;
    }
    if (diagnostic.netId !== undefined) {
      warning.netId = diagnostic.netId;
    }
    return warning;
  });
  if (warnings.length > 0) {
    frame.warnings = warnings;
  }

  const measurements: SimulationMeasurement[] = [];
  if (options.netVoltages) {
    for (const entry of result.netVoltages) {
      const value = sampleOf(entry.values, options.sampleIndex);
      if (value !== undefined) {
        measurements.push({ id: `voltage-${entry.netId}`, quantity: 'voltage', value, unit: 'V', netId: entry.netId });
      }
    }
  }
  if (options.pinCurrents) {
    for (const entry of result.pinCurrents) {
      const value = sampleOf(entry.values, options.sampleIndex);
      if (value !== undefined) {
        measurements.push({
          id: `current-${entry.pin.componentId}.${entry.pin.pinId}`,
          quantity: 'current',
          value,
          unit: 'A',
          pin: entry.pin,
        });
      }
    }
  }
  if (measurements.length > 0) {
    frame.measurements = measurements;
  }
  return frame;
}
