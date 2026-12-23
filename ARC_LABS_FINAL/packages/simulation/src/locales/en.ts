import type { DiagnosticCode } from '../diagnostics/codes.ts';
import type { DiagnosticText } from './tr.ts';

/** English diagnostic messages (secondary locale). */
export const EN_DIAGNOSTICS: Record<DiagnosticCode, DiagnosticText> = {
  PROJECT_INVALID: {
    message: 'Invalid project data: {detail}',
    hint: 'Verify that the project snapshot follows the shared schema (1.0.0).',
  },
  PROJECT_SCHEMA_VERSION: { message: 'Unsupported schema version: {version}. Expected: {expected}.' },
  REQUEST_INVALID: { message: 'Invalid simulation request: {detail}' },
  STALE_SNAPSHOT: {
    message: 'The result belongs to an older project revision and cannot be applied.',
    hint: 'Re-run the simulation with the current project snapshot.',
  },
  PROBE_UNRESOLVED: {
    message: 'Probe could not be resolved and was ignored: {detail}',
    hint: 'Verify that the node, component and pin identifiers of the probe exist in the current project.',
  },
  PROBE_LIMIT_REACHED: {
    message: 'Probe limit ({max}) reached; {dropped} probe(s) were not recorded.',
    hint: 'Request fewer probes or raise the maxWaveformSignals limit.',
  },

  CONN_DUPLICATE_ID: {
    message: 'Duplicate identifier: {kind} "{id}" is defined more than once.',
    hint: 'Every component, wire, net and pin must have a unique, stable identifier.',
  },
  CONN_UNKNOWN_COMPONENT: {
    message: 'A connection references a component that does not exist: "{componentId}" ({owner}).',
  },
  CONN_INVALID_PIN: {
    message: 'Invalid pin: component "{componentId}" has no pin named "{pinId}".',
    hint: 'Valid pins: {validPins}',
  },
  CONN_BROKEN_WIRE: {
    message: 'Broken connection: the {end} end of wire "{wireId}" is not attached to a valid pin.',
  },
  CONN_NET_INCONSISTENT: {
    message: 'Inconsistent net definition: {detail}',
    hint: 'The engine merged all declared connections and continued; fix the net definitions.',
  },
  CONN_NO_GROUND: {
    message: 'No ground connection was found in the circuit.',
    hint: 'Voltages are reported relative to node "{node}". Add a ground for an explicit reference.',
  },
  CONN_NO_GROUND_REQUIRED: {
    message: 'No ground connection was found in the circuit.',
    hint: 'The project settings require a ground reference; add a ground component.',
  },
  CONN_FLOATING_NODE: {
    message: 'Floating node: node "{node}" has no current path to the reference.',
    hint: 'Its DC voltage is indeterminate. Connect the node through a resistor or a source.',
  },
  CONN_UNCONNECTED_PIN: {
    message: 'Unconnected pin: {count} pin(s) of component "{componentId}" are not connected ({pinId}).',
  },
  CONN_DISCONNECTED_COMPONENT: { message: 'Component is not connected to the circuit: "{componentId}".' },
  CONN_SELF_SHORTED: {
    message: 'All terminals of "{componentId}" are on the same node; it is shorted and carries no current.',
  },
  CONN_MULTIPLE_CIRCUITS: {
    message: 'The project contains {count} independent circuits; each was solved against its own reference.',
  },
  CONN_ISOLATED_CIRCUIT: {
    message: 'Isolated circuit: the section fed by source "{componentId}" has no conductive connection to ground.',
    hint: 'Its voltages were computed against its own reference (node "{node}", 0 V).',
  },
  CONN_LOOSE_NODE: {
    message: 'Nothing sets the voltage of node "{node}"; nodes were tied to ground through 1 TΩ so that the calculation could go on.',
    hint: 'Usually a supply pin is not connected. The tie does not change the results of the rest of the circuit.',
  },

  MODEL_UNSUPPORTED: {
    message: 'This component does not support simulation yet: "{componentId}" ({definitionId}).',
    hint: 'It was treated as an open circuit; results do not include its effect.',
  },
  MODEL_UNSUPPORTED_ERROR: {
    message: 'This component does not support simulation yet: "{componentId}" ({definitionId}).',
    hint: 'The project settings stop the simulation on unsupported components.',
  },
  MODEL_NOT_IMPLEMENTED: {
    message:
      'This component does not support simulation yet: model "{modelId}" for "{componentId}" is registered but not implemented.',
    hint: 'It was treated as an open circuit.',
  },
  MODEL_EXPERIMENTAL: {
    message: 'Experimental model in use: "{componentId}" ({modelId}). Results are not validated.',
  },
  MODEL_ANALYSIS_UNSUPPORTED: {
    message: 'Component "{componentId}" ({modelId}) is not supported in {analysis} analysis.',
  },
  PARAM_INVALID: {
    message: 'Invalid electrical parameter: {parameter} = {value} on "{componentId}". {detail}',
  },
  PARAM_UNKNOWN: { message: 'Unknown parameter ignored: "{parameter}" on "{componentId}".' },
  ENV_INPUT_MISSING: {
    message: 'Missing environmental input: no {input} value was provided for "{componentId}".',
    hint: 'Sensor readings are never invented; provide the value in the request "environment" field.',
  },

  SRC_VOLTAGE_CONFLICT: {
    message: 'Conflicting ideal voltage sources: {detail}',
    hint: 'Ideal sources with different voltages cannot be paralleled; add resistance or an internal resistance.',
  },
  ELEC_SHORT_CIRCUIT: {
    message: 'Short circuit detected: the terminals of source "{componentId}" are tied together.',
    hint: 'Place a load between the source terminals.',
  },
  ELEC_OVERCURRENT: {
    message: 'Modeled current limit exceeded: {value} through "{componentId}", limit {limit}.',
  },
  ELEC_OVERVOLTAGE: {
    message: 'Modeled voltage limit exceeded: {value} across "{componentId}", limit {limit}.',
  },
  ELEC_OVERPOWER: {
    message: 'Modeled power limit exceeded: {value} in "{componentId}", limit {limit}.',
  },
  ELEC_REVERSE_POLARITY: { message: 'Reverse polarity detected: "{componentId}" ({detail}).' },
  ELEC_SUPPLY_INVALID: { message: 'Invalid supply connection: "{componentId}" ({detail}).' },
  ELEC_NO_STABLE_OPERATING_POINT: {
    message: 'No stable DC operating point: the discrete state of "{componentId}" keeps changing (oscillator).',
    hint: 'Use transient analysis to observe the time behaviour.',
  },

  NUM_SINGULAR_MATRIX: {
    message: 'The circuit equations are singular and cannot be solved ({detail}).',
    hint: 'Check for floating nodes, ideal source loops and shorted sources.',
  },
  NUM_NO_CONVERGENCE: {
    message: 'The simulation did not converge ({detail}).',
    hint: 'Check component parameters; reduce the time step or relax tolerances if needed.',
  },
  NUM_INSTABILITY: { message: 'Numerical instability detected ({detail}).' },
  NUM_TIMESTEP_TOO_SMALL: {
    message: 'The simulation did not converge: the time step fell below the minimum (t = {time}).',
    hint: 'Add rise times to abrupt signals or lower the minimum step.',
  },
  NUM_CONVERGENCE_AID: { message: 'The operating point was found using {method}.' },

  LIMIT_EXCEEDED: { message: 'Simulation limit exceeded: {limit} (value {value}, limit {max}).' },
  SIM_CANCELLED: { message: 'The simulation was cancelled.' },
  WAVEFORM_DECIMATED: {
    message: 'Waveforms were decimated because of the memory limit (one of every {factor} steps was stored).',
  },

  DIG_OUTPUT_CONFLICT: {
    message: 'Conflicting digital outputs: multiple outputs drive different levels on net "{net}".',
  },
  DIG_UNSTABLE_LOOP: {
    message: 'Unstable feedback loop: zero-delay events did not settle at t = {time}.',
    hint: 'Add propagation delay to the feedback path.',
  },
  DIG_EVENT_LIMIT: { message: 'Excessive digital event generation (limit {max}).' },
  DIG_FLOATING_INPUT: { message: 'Floating digital input: input "{pinId}" of "{componentId}" is not driven.' },
  DIG_TIMING_VIOLATION: { message: 'Timing violation: "{componentId}" ({detail}).' },
  DIG_UNSUPPORTED_CONFIGURATION: { message: 'Unsupported logic configuration: {detail}' },
  DIG_COMPONENT_IGNORED: {
    message: 'Component "{componentId}" ({modelId}) was ignored in pure digital analysis.',
    hint: 'Use mixed-signal (transient) analysis to simulate together with analog components.',
  },
  DIG_TRACE_TRUNCATED: {
    message: 'Digital trace reached the recording limit ({max} events); later events were not recorded.',
  },

  INSTR_RESISTANCE_ENERGIZED: {
    message: 'Resistance measurement on an energized circuit is not reliable.',
    hint: 'Switch the sources off or isolate the part being measured.',
  },
  INSTR_INVALID_CONFIGURATION: { message: 'Invalid instrument configuration: {detail}' },
  INSTR_OVERLOAD: { message: 'Measurement range exceeded: {detail}' },
  INSTR_NO_TRIGGER: { message: 'Trigger condition not met; showing a free-running capture.' },

  SPICE_SYNTAX: { message: 'SPICE syntax error (line {line}): {detail}' },
  SPICE_UNSUPPORTED: { message: 'Unsupported SPICE item ignored (line {line}): {detail}' },
  SPICE_FORBIDDEN: {
    message: 'SPICE directive rejected for security reasons (line {line}): {detail}',
    hint: 'Commands in imported netlists are never executed; external files are read only from permitted project resources.',
  },
  SPICE_BACKEND_UNAVAILABLE: { message: 'SPICE backend unavailable: {detail}' },

  MCU_FIRMWARE_INVALID: { message: 'Invalid firmware: {detail}' },
  MCU_FIRMWARE_MISSING: {
    message: 'Board "{componentId}" has no program; the CPU was not run.',
    hint: 'Select the board and write a program in the "Code" panel, or load one of the examples.',
  },
  MCU_UNSUPPORTED_BOARD: { message: 'Emulation is not supported for this board: {board}.' },
  MCU_CYCLE_LIMIT: { message: 'Microcontroller cycle limit reached ({max} cycles); execution stopped.' },
  MCU_EXECUTION_FAULT: { message: 'Microcontroller execution fault: {detail}' },
  MCU_SKETCH_INVALID: {
    message: 'The program of "{componentId}" does not compile: {detail}',
    hint: 'The line is marked in the "Code" panel. The board does not run until the error is fixed.',
  },
  MCU_SKETCH_FAULT: { message: 'The program of "{componentId}" stopped while running: {detail}' },
};
