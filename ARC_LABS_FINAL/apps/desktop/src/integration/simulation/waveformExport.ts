/**
 * The numbers behind the plots and the oscilloscope of the simulation workspace, as CSV.
 *
 * RFC 4180: comma separator, CR LF line ends, one header row, a field with a comma, a quote or a
 * line break in quotes. Numbers are written in SI base units with the shortest representation
 * that reads back to the same double ("." decimal point), so a spreadsheet or a script gets
 * exactly what the engine computed. A value that is not finite is an empty cell.
 */

export interface CsvColumn {
  readonly header: string;
  readonly values: ArrayLike<number>;
}

export function quoteCsv(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const cell = (value: number | undefined): string => (typeof value === 'number' && Number.isFinite(value) ? String(value) : '');

/** Columns side by side; a shorter column leaves its remaining cells empty. */
export function csvTable(columns: readonly CsvColumn[]): string {
  if (columns.length === 0) return '';
  const rows = Math.max(...columns.map((column) => column.values.length));
  const lines = [columns.map((column) => quoteCsv(column.header)).join(',')];
  for (let row = 0; row < rows; row += 1) lines.push(columns.map((column) => cell(column.values[row])).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

function sameSamples(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) return false;
  return true;
}

export interface ScopeTrace {
  /** Name of the channel, e.g. "CH1 A1.d13". */
  readonly label: string;
  readonly time: ArrayLike<number>;
  /** Volts, as the channel shows them (AC coupling removes the mean). */
  readonly values: ArrayLike<number>;
}

/**
 * What the oscilloscope shows: one time column when the channels share their samples (they do
 * for one capture), otherwise a time column per channel.
 */
export function scopeCsv(traces: readonly ScopeTrace[]): string {
  const first = traces[0];
  if (!first) return '';
  const shared = traces.every((trace) => sameSamples(trace.time, first.time));
  const columns: CsvColumn[] = [];
  if (shared) {
    columns.push({ header: 't (s)', values: first.time });
    for (const trace of traces) columns.push({ header: `${trace.label} (V)`, values: trace.values });
  } else {
    for (const trace of traces) columns.push({ header: `${trace.label} t (s)`, values: trace.time }, { header: `${trace.label} (V)`, values: trace.values });
  }
  return csvTable(columns);
}

/** A file name stem without characters that a file system refuses. */
export function fileStem(text: string, fallback: string): string {
  const stem = text
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return stem.length > 0 ? stem : fallback;
}
