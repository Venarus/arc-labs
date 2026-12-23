import type { DiagnosticCategory, DiagnosticKind, DiagnosticSeverity } from '../shared/types.ts';

export interface DiagnosticCodeInfo {
  severity: DiagnosticSeverity;
  kind: DiagnosticKind;
  category: DiagnosticCategory;
}

function error(category: DiagnosticCategory): DiagnosticCodeInfo {
  return { severity: 'error', kind: 'simulation-error', category };
}
function warning(category: DiagnosticCategory): DiagnosticCodeInfo {
  return { severity: 'warning', kind: 'electrical-warning', category };
}
function info(category: DiagnosticCategory): DiagnosticCodeInfo {
  return { severity: 'info', kind: 'information', category };
}

/**
 * Kararlı tanılama kodları. Kodlar sürümler arasında yeniden adlandırılmaz;
 * yeni kodlar yalnızca eklenir. İleti metinleri `src/locales` altındadır.
 */
export const DIAGNOSTIC_CODES = {
  // Doğrulama
  PROJECT_INVALID: error('validation'),
  PROJECT_SCHEMA_VERSION: error('validation'),
  REQUEST_INVALID: error('validation'),
  STALE_SNAPSHOT: error('validation'),
  PROBE_UNRESOLVED: warning('validation'),
  PROBE_LIMIT_REACHED: warning('limit'),

  // Bağlantı
  CONN_DUPLICATE_ID: error('connectivity'),
  CONN_UNKNOWN_COMPONENT: error('connectivity'),
  CONN_INVALID_PIN: error('connectivity'),
  CONN_BROKEN_WIRE: error('connectivity'),
  CONN_NET_INCONSISTENT: warning('connectivity'),
  CONN_NO_GROUND: warning('connectivity'),
  CONN_NO_GROUND_REQUIRED: error('connectivity'),
  CONN_FLOATING_NODE: warning('connectivity'),
  CONN_UNCONNECTED_PIN: info('connectivity'),
  CONN_DISCONNECTED_COMPONENT: warning('connectivity'),
  CONN_SELF_SHORTED: info('connectivity'),
  CONN_MULTIPLE_CIRCUITS: info('connectivity'),
  CONN_ISOLATED_CIRCUIT: info('connectivity'),
  CONN_LOOSE_NODE: info('connectivity'),

  // Model
  MODEL_UNSUPPORTED: warning('model'),
  MODEL_UNSUPPORTED_ERROR: error('model'),
  MODEL_NOT_IMPLEMENTED: warning('model'),
  MODEL_EXPERIMENTAL: info('model'),
  MODEL_ANALYSIS_UNSUPPORTED: error('model'),
  PARAM_INVALID: error('model'),
  PARAM_UNKNOWN: info('model'),
  ENV_INPUT_MISSING: error('model'),

  // Elektriksel
  SRC_VOLTAGE_CONFLICT: error('electrical'),
  ELEC_SHORT_CIRCUIT: error('electrical'),
  ELEC_OVERCURRENT: warning('electrical'),
  ELEC_OVERVOLTAGE: warning('electrical'),
  ELEC_OVERPOWER: warning('electrical'),
  ELEC_REVERSE_POLARITY: warning('electrical'),
  ELEC_SUPPLY_INVALID: warning('electrical'),
  ELEC_NO_STABLE_OPERATING_POINT: warning('electrical'),

  // Sayısal
  NUM_SINGULAR_MATRIX: error('numerical'),
  NUM_NO_CONVERGENCE: error('numerical'),
  NUM_INSTABILITY: error('numerical'),
  NUM_TIMESTEP_TOO_SMALL: error('numerical'),
  NUM_CONVERGENCE_AID: info('numerical'),

  // Sınırlar ve yürütme
  LIMIT_EXCEEDED: error('limit'),
  SIM_CANCELLED: info('limit'),
  WAVEFORM_DECIMATED: info('limit'),

  // Sayısal mantık
  DIG_OUTPUT_CONFLICT: warning('digital'),
  DIG_UNSTABLE_LOOP: error('digital'),
  DIG_EVENT_LIMIT: error('digital'),
  DIG_FLOATING_INPUT: warning('digital'),
  DIG_TIMING_VIOLATION: warning('digital'),
  DIG_UNSUPPORTED_CONFIGURATION: error('digital'),
  DIG_COMPONENT_IGNORED: info('digital'),
  DIG_TRACE_TRUNCATED: info('limit'),

  // Cihazlar
  INSTR_RESISTANCE_ENERGIZED: warning('instrument'),
  INSTR_INVALID_CONFIGURATION: error('instrument'),
  INSTR_OVERLOAD: warning('instrument'),
  INSTR_NO_TRIGGER: info('instrument'),

  // SPICE
  SPICE_SYNTAX: error('spice'),
  SPICE_UNSUPPORTED: warning('spice'),
  SPICE_FORBIDDEN: error('security'),
  SPICE_BACKEND_UNAVAILABLE: warning('spice'),

  // Mikrodenetleyici
  MCU_FIRMWARE_INVALID: error('microcontroller'),
  MCU_FIRMWARE_MISSING: warning('microcontroller'),
  MCU_UNSUPPORTED_BOARD: error('microcontroller'),
  MCU_CYCLE_LIMIT: warning('microcontroller'),
  MCU_EXECUTION_FAULT: error('microcontroller'),
  MCU_SKETCH_INVALID: error('microcontroller'),
  MCU_SKETCH_FAULT: error('microcontroller'),
} as const satisfies Record<string, DiagnosticCodeInfo>;

export type DiagnosticCode = keyof typeof DIAGNOSTIC_CODES;
