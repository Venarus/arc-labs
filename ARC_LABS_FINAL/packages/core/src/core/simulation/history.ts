/**
 * The history of the simulation runs of a project, in summary.
 *
 * A record keeps, for every net voltage and pin current of a result, the first and the last
 * value, the minimum, maximum and mean and the number of points — no waveforms, so the history
 * stays small however long a transient was — together with the analysis, the status, the times
 * of the engine, the revision of the document in the session, the time the project file was
 * last saved and a fingerprint of the electrical circuit (components, values, connections), so
 * that two runs of the same circuit can be recognised.
 *
 * Records are kept per project in the profile of the user by the main process. Everything read
 * back from there is sanitised here: a record that is not complete and well-typed is dropped.
 */
import { SIMULATION_ANALYSIS_TYPES, type Project, type SimulationAnalysisType, type SimulationResult } from '@notreda/shared';

export const RUN_HISTORY_VERSION = 1;
export const RUN_HISTORY_LIMITS = { runs: 50, series: 96, diagnostics: 12, text: 200, id: 120 } as const;

export interface SeriesSummary {
  first: number | null;
  last: number | null;
  min: number | null;
  max: number | null;
  mean: number | null;
  /** Number of finite values the summary was made of. */
  points: number;
}

export interface RunSeries extends SeriesSummary {
  kind: 'voltage' | 'current';
  /** Net id (voltage) or "componentId.pinId" (current): what is compared across runs. */
  key: string;
  /** Net name or "R1.2" at the time of the run. */
  label: string;
  unit: 'V' | 'A';
}

export interface RunDiagnostic {
  severity: 'info' | 'warning' | 'error';
  code: string;
  message: string;
}

export interface SimulationRunRecord {
  /** The id of the request the result answers. */
  id: string;
  analysis: SimulationAnalysisType;
  status: 'completed' | 'failed' | 'cancelled';
  /** Times measured by the engine. */
  startedAt: string;
  finishedAt: string;
  /** When the application recorded the run. */
  recordedAt: string;
  /** Revision of the document in the session (it starts again when a project is opened). */
  revision: number;
  /** Fingerprint of the electrical circuit; equal for runs of the same circuit. */
  circuit: string;
  /** When the project file was last saved; null for a project that never was. */
  projectModifiedAt: string | null;
  components: number;
  nets: number;
  sweep: { quantity: 'time' | 'frequency' | 'parameter'; unit: string; from: number; to: number; points: number } | null;
  series: RunSeries[];
  diagnostics: RunDiagnostic[];
  solveTimeMs: number | null;
}

/* ------------------------------------------------------------------ */
/* Making a record                                                     */
/* ------------------------------------------------------------------ */

export function summarizeSeries(values: readonly number[]): SeriesSummary {
  let first: number | null = null;
  let last: number | null = null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let points = 0;
  for (const value of values) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    if (first === null) first = value;
    last = value;
    if (value < min) min = value;
    if (value > max) max = value;
    sum += value;
    points += 1;
  }
  return points === 0 ? { first: null, last: null, min: null, max: null, mean: null, points: 0 } : { first, last, min, max, mean: sum / points, points };
}

/** 64-bit FNV-1a of a text as 16 hex digits (two 32-bit lanes); stable across runs and platforms. */
export function fingerprint(text: string): string {
  let low = 0x811c9dc5;
  let high = 0xcbf29ce4;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    low = Math.imul(low ^ code, 0x01000193) >>> 0;
    high = Math.imul(high ^ ((code * 31 + index) & 0xffff), 0x01000193) >>> 0;
  }
  return high.toString(16).padStart(8, '0') + low.toString(16).padStart(8, '0');
}

export interface RunContext {
  /** Revision of the document in the session. */
  revision: number;
  /** The circuit signature of the document the result was computed for (see simulation/signature). */
  circuitSignature: string;
  recordedAt: string;
}

/** The record of a result, labelled with the names the project gives its nets and parts. */
export function createRunRecord(result: SimulationResult, project: Project, context: RunContext): SimulationRunRecord {
  const netNames = new Map(project.nets.map((net) => [net.id, net.name]));
  const references = new Map(project.components.map((component) => [component.id, component.reference]));
  const voltages: RunSeries[] = result.netVoltages.map((entry) => ({
    kind: 'voltage',
    key: entry.netId,
    label: netNames.get(entry.netId) ?? entry.netId,
    unit: 'V',
    ...summarizeSeries(entry.values),
  }));
  const currents: RunSeries[] = result.pinCurrents.map((entry) => ({
    kind: 'current',
    key: `${entry.pin.componentId}.${entry.pin.pinId}`,
    label: `${references.get(entry.pin.componentId) ?? entry.pin.componentId}.${entry.pin.pinId}`,
    unit: 'A',
    ...summarizeSeries(entry.values),
  }));
  const byLabel = (a: RunSeries, b: RunSeries): number => a.label.localeCompare(b.label, 'en', { numeric: true });
  const sweep = result.sweep && result.sweep.values.length > 0 ? summarizeSeries(result.sweep.values) : null;
  const solve = result.statistics?.solveTimeMs;
  return {
    id: result.requestId,
    analysis: result.analysisType,
    status: result.status,
    startedAt: result.startedAt,
    finishedAt: result.finishedAt,
    recordedAt: context.recordedAt,
    revision: context.revision,
    circuit: fingerprint(context.circuitSignature),
    projectModifiedAt: project.metadata?.modifiedAt ?? null,
    components: project.components.length,
    nets: project.nets.length,
    sweep:
      result.sweep && sweep && sweep.min !== null && sweep.max !== null
        ? { quantity: result.sweep.quantity as 'time' | 'frequency' | 'parameter', unit: result.sweep.unit.slice(0, 16), from: sweep.first ?? sweep.min, to: sweep.last ?? sweep.max, points: sweep.points }
        : null,
    series: [...voltages.sort(byLabel), ...currents.sort(byLabel)].slice(0, RUN_HISTORY_LIMITS.series),
    diagnostics: result.diagnostics.slice(0, RUN_HISTORY_LIMITS.diagnostics).map((entry) => ({
      severity: entry.severity,
      code: entry.code.slice(0, RUN_HISTORY_LIMITS.text),
      message: entry.message.slice(0, RUN_HISTORY_LIMITS.text),
    })),
    solveTimeMs: typeof solve === 'number' && Number.isFinite(solve) && solve >= 0 ? solve : null,
  };
}

/** A run worth keeping: it finished, or it was stopped after it had computed something. */
export function isRecordable(result: SimulationResult): boolean {
  if (result.status === 'completed' || result.status === 'failed') return true;
  return result.netVoltages.some((entry) => entry.values.length > 0);
}

/* ------------------------------------------------------------------ */
/* Sanitising what is read back                                        */
/* ------------------------------------------------------------------ */

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const text = (value: unknown, limit: number = RUN_HISTORY_LIMITS.text): string | null =>
  typeof value === 'string' && value.length > 0 ? value.replace(/[\u0000-\u001f]/g, ' ').slice(0, limit) : null;
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);
const isoTime = (value: unknown): string | null => (typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value)) ? value : null);

function sanitizeSeries(value: unknown): RunSeries | null {
  const entry = record(value);
  if (!entry) return null;
  const kind = entry.kind === 'voltage' || entry.kind === 'current' ? entry.kind : null;
  const key = text(entry.key, RUN_HISTORY_LIMITS.id);
  const label = text(entry.label);
  const points = count(entry.points);
  if (!kind || !key || !label || points === null) return null;
  return { kind, key, label, unit: kind === 'voltage' ? 'V' : 'A', first: finite(entry.first), last: finite(entry.last), min: finite(entry.min), max: finite(entry.max), mean: finite(entry.mean), points };
}

export function sanitizeRunRecord(value: unknown): SimulationRunRecord | null {
  const entry = record(value);
  if (!entry) return null;
  const id = text(entry.id, RUN_HISTORY_LIMITS.id);
  const analysis = SIMULATION_ANALYSIS_TYPES.find((type) => type === entry.analysis);
  const status = entry.status === 'completed' || entry.status === 'failed' || entry.status === 'cancelled' ? entry.status : null;
  const startedAt = isoTime(entry.startedAt);
  const finishedAt = isoTime(entry.finishedAt);
  const recordedAt = isoTime(entry.recordedAt);
  const revision = count(entry.revision);
  const circuit = typeof entry.circuit === 'string' && /^[0-9a-f]{16}$/.test(entry.circuit) ? entry.circuit : null;
  const components = count(entry.components);
  const nets = count(entry.nets);
  if (!id || !analysis || !status || !startedAt || !finishedAt || !recordedAt || revision === null || !circuit || components === null || nets === null) return null;
  const sweepEntry = record(entry.sweep);
  const sweepQuantity = (['time', 'frequency', 'parameter'] as const).find((quantity) => quantity === sweepEntry?.quantity) ?? null;
  const sweepFrom = finite(sweepEntry?.from);
  const sweepTo = finite(sweepEntry?.to);
  const sweepPoints = count(sweepEntry?.points);
  const sweep =
    sweepEntry && sweepQuantity && sweepFrom !== null && sweepTo !== null && sweepPoints !== null
      ? { quantity: sweepQuantity, unit: text(sweepEntry.unit, 16) ?? '', from: sweepFrom, to: sweepTo, points: sweepPoints }
      : null;
  const series = (Array.isArray(entry.series) ? entry.series : []).slice(0, RUN_HISTORY_LIMITS.series).map(sanitizeSeries).filter((item): item is RunSeries => item !== null);
  const diagnostics = (Array.isArray(entry.diagnostics) ? entry.diagnostics : [])
    .slice(0, RUN_HISTORY_LIMITS.diagnostics)
    .map((item) => {
      const diagnostic = record(item);
      const severity = diagnostic?.severity === 'info' || diagnostic?.severity === 'warning' || diagnostic?.severity === 'error' ? diagnostic.severity : null;
      const code = text(diagnostic?.code);
      const message = text(diagnostic?.message);
      return severity && code && message ? { severity, code, message } : null;
    })
    .filter((item): item is RunDiagnostic => item !== null);
  const solve = finite(entry.solveTimeMs);
  return {
    id,
    analysis,
    status,
    startedAt,
    finishedAt,
    recordedAt,
    revision,
    circuit,
    projectModifiedAt: isoTime(entry.projectModifiedAt),
    components,
    nets,
    sweep,
    series,
    diagnostics,
    solveTimeMs: solve !== null && solve >= 0 ? solve : null,
  };
}

/** The runs of a stored history ({ version, runs } or a bare list): valid, unique, oldest first, at most the limit. */
export function sanitizeRunHistory(value: unknown): SimulationRunRecord[] {
  const list = Array.isArray(value) ? value : Array.isArray(record(value)?.runs) ? (record(value)?.runs as unknown[]) : [];
  const runs = new Map<string, SimulationRunRecord>();
  for (const item of list) {
    const run = sanitizeRunRecord(item);
    if (run) runs.set(run.id, run);
  }
  return [...runs.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)).slice(-RUN_HISTORY_LIMITS.runs);
}

/** The history with a new run: a run with the same id is replaced; the oldest go beyond the limit. */
export function appendRunRecord(history: readonly SimulationRunRecord[], run: SimulationRunRecord, limit: number = RUN_HISTORY_LIMITS.runs): SimulationRunRecord[] {
  return [...history.filter((entry) => entry.id !== run.id), run].slice(-Math.max(1, limit));
}

/* ------------------------------------------------------------------ */
/* Comparing two runs                                                  */
/* ------------------------------------------------------------------ */

export interface RunComparisonRow {
  kind: 'voltage' | 'current';
  key: string;
  label: string;
  unit: 'V' | 'A';
  /** The last value of the series in each run (the operating point, or the end of a transient). */
  before: number | null;
  after: number | null;
  delta: number | null;
  /** delta / |before|; null when before is 0 or missing. */
  relative: number | null;
}

export interface RunComparison {
  sameCircuit: boolean;
  sameAnalysis: boolean;
  rows: RunComparisonRow[];
}

/** Series of two runs side by side (matched by net or pin, then by label), the earlier run first. */
export function compareRuns(before: SimulationRunRecord, after: SimulationRunRecord): RunComparison {
  const rows: RunComparisonRow[] = [];
  const remaining = new Map(after.series.map((series) => [`${series.kind}|${series.key}`, series]));
  const byLabel = new Map(after.series.map((series) => [`${series.kind}|${series.label}`, series]));
  const row = (kind: RunSeries['kind'], key: string, label: string, unit: RunSeries['unit'], first: number | null, second: number | null): RunComparisonRow => {
    const delta = first !== null && second !== null ? second - first : null;
    return { kind, key, label, unit, before: first, after: second, delta, relative: delta !== null && first !== null && first !== 0 ? delta / Math.abs(first) : null };
  };
  for (const series of before.series) {
    const match = remaining.get(`${series.kind}|${series.key}`) ?? byLabel.get(`${series.kind}|${series.label}`);
    if (match) {
      remaining.delete(`${match.kind}|${match.key}`);
      byLabel.delete(`${match.kind}|${match.label}`);
    }
    rows.push(row(series.kind, series.key, series.label, series.unit, series.last, match?.last ?? null));
  }
  // Series only the later run has (a part that was added).
  for (const series of remaining.values()) rows.push(row(series.kind, series.key, series.label, series.unit, null, series.last));
  return { sameCircuit: before.circuit === after.circuit, sameAnalysis: before.analysis === after.analysis, rows };
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

const quote = (value: string): string => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
const number = (value: number | null): string => (value === null ? '' : String(value));

/**
 * The history as CSV (RFC 4180, "." decimal point, SI base units): one row per series of every
 * run, with the data of the run repeated, so that the file can be filtered and pivoted as it is.
 */
export function runHistoryCsv(runs: readonly SimulationRunRecord[]): string {
  const header = ['run', 'recorded_at', 'analysis', 'status', 'revision', 'circuit', 'project_saved_at', 'kind', 'name', 'unit', 'first', 'last', 'min', 'max', 'mean', 'points'];
  const lines = [header.join(',')];
  for (const run of runs) {
    const common = [run.id, run.recordedAt, run.analysis, run.status, String(run.revision), run.circuit, run.projectModifiedAt ?? ''];
    if (run.series.length === 0) lines.push([...common, '', '', '', '', '', '', '', '', '0'].map(quote).join(','));
    for (const series of run.series) {
      lines.push([...common, series.kind, series.label, series.unit, number(series.first), number(series.last), number(series.min), number(series.max), number(series.mean), String(series.points)].map(quote).join(','));
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}
