/**
 * The serial monitor of the simulation workspace: what the emulated boards sent and what the
 * user sent to them during a run.
 *
 * An emulated board reports its USART in its component state (the ATmega328P boards of
 * @notreda/simulation): `serialOutput` holds the most recent bytes it sent (at most 4,096, one
 * character per byte), `serialBytes` counts every byte sent since the program started, and
 * `serialBaud` / `serialFormat` give the line settings the firmware configured. The log takes
 * over only the bytes that are new since the previous report, so a program that writes
 * continuously is followed byte by byte. Bytes the board had already dropped from its buffer
 * before a report are counted as lost; they are never invented.
 *
 * Everything here is pure; the simulation service keeps one log per board in its run snapshot.
 */

/** Characters a log keeps; older output is removed from the start. */
export const SERIAL_LOG_LIMIT = 64 * 1024;
/** Entries a log keeps (one per report of the running simulation, one per sent line). */
export const SERIAL_ENTRY_LIMIT = 4096;
/** Characters one send may carry. */
export const SERIAL_INPUT_LIMIT = 1024;

export type SerialLineEnding = 'none' | 'lf' | 'cr' | 'crlf';
export const SERIAL_LINE_ENDINGS: readonly SerialLineEnding[] = ['none', 'lf', 'cr', 'crlf'];

/** Bit rates the monitor offers (the list of the Arduino serial monitor). */
export const SERIAL_BAUD_RATES: readonly number[] = [300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 31250, 38400, 57600, 74880, 115200, 230400, 250000, 500000, 1000000, 2000000];

/** The serial port of a board as its last report described it. */
export interface SerialPort {
  /** Most recent bytes the board sent, one character per byte. */
  readonly recent: string;
  /** Bytes sent since the program started (including those no longer in `recent`). */
  readonly total: number;
  /** Bit rate the firmware configured (bit/s); null while transmitter and receiver are off. */
  readonly baud: number | null;
  /** Frame format the firmware configured, e.g. "8N1"; null while the port is off. */
  readonly format: string | null;
  /** The receiver of the board is switched on. */
  readonly receiver: boolean;
  /** Bytes waiting for the receiver of the board. */
  readonly pending: number;
  /** Bytes the board could not take because its input queue was full. */
  readonly inputDropped: number;
}

export type SerialEntryKind = 'rx' | 'tx' | 'note';

/** Notes the monitor writes between the data (shown in the language of the interface). */
export type SerialNote = 'restart' | `lost:${number}`;

export interface SerialEntry {
  readonly kind: SerialEntryKind;
  /** Simulated time of the report that carried the bytes, or of the send (s). */
  readonly time: number;
  /** Bytes, one character per byte (rx, tx); the note code (note). */
  readonly data: string;
}

export interface SerialLog {
  readonly entries: readonly SerialEntry[];
  /** Characters of data held in `entries`. */
  readonly size: number;
  /** Bytes the board sent during the run. */
  readonly received: number;
  /** Bytes sent to the board during the run. */
  readonly sent: number;
  /** Bytes the board sent but had dropped from its buffer before the monitor could take them over. */
  readonly lost: number;
  /** Bytes removed from the start of the log to keep it within its limits. */
  readonly trimmed: number;
  readonly port: SerialPort | null;
  /** `total` of the board at its last report: where the next report continues. */
  readonly cursor: number;
}

export const EMPTY_SERIAL_LOG: SerialLog = Object.freeze({ entries: Object.freeze([]), size: 0, received: 0, sent: 0, lost: 0, trimmed: 0, port: null, cursor: 0 });

const count = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);

/** The serial port in the state a board reports; null for a component that has none. */
export function readSerialPort(state: Readonly<Record<string, unknown>> | undefined): SerialPort | null {
  if (!state) return null;
  const total = count(state.serialBytes);
  const recent = state.serialOutput;
  if (total === null || typeof recent !== 'string') return null;
  const baud = state.serialBaud;
  const format = state.serialFormat;
  return {
    recent,
    total,
    baud: typeof baud === 'number' && Number.isFinite(baud) && baud > 0 ? baud : null,
    format: typeof format === 'string' && /^[5-9][NEO][12]$/.test(format) ? format : null,
    receiver: state.serialReceiver === true,
    pending: count(state.serialPending) ?? 0,
    inputDropped: count(state.serialInputDropped) ?? 0,
  };
}

function samePort(a: SerialPort | null, b: SerialPort): boolean {
  return a !== null && a.total === b.total && a.baud === b.baud && a.format === b.format && a.receiver === b.receiver && a.pending === b.pending && a.inputDropped === b.inputDropped;
}

function append(log: SerialLog, entry: SerialEntry): SerialLog {
  if (entry.data.length === 0) return log;
  const entries = [...log.entries, entry];
  let size = log.size + entry.data.length;
  let trimmed = log.trimmed;
  while ((size > SERIAL_LOG_LIMIT || entries.length > SERIAL_ENTRY_LIMIT) && entries.length > 1) {
    const first = entries[0] as SerialEntry;
    const excess = size - SERIAL_LOG_LIMIT;
    if (entries.length > SERIAL_ENTRY_LIMIT || first.data.length <= excess || first.kind === 'note') {
      entries.shift();
      size -= first.data.length;
      if (first.kind !== 'note') trimmed += first.data.length;
    } else {
      entries[0] = { ...first, data: first.data.slice(excess) };
      size -= excess;
      trimmed += excess;
    }
  }
  return { ...log, entries, size, trimmed };
}

/**
 * Takes over a report of the board. A counter below the cursor means the board started again
 * (a live simulation restarted with a changed circuit): the report continues from zero.
 * Returns the same log when the report carries nothing new.
 */
export function absorbSerial(log: SerialLog, port: SerialPort, time: number): SerialLog {
  const cursor = port.total < log.cursor ? 0 : log.cursor;
  const fresh = port.total - cursor;
  if (fresh <= 0 && cursor === log.cursor && samePort(log.port, port)) return log;
  let next: SerialLog = { ...log, port, cursor: port.total };
  if (fresh <= 0) return next;
  const available = Math.min(fresh, port.recent.length);
  const lost = fresh - available;
  next = { ...next, received: log.received + fresh, lost: log.lost + lost };
  if (lost > 0) next = append(next, { kind: 'note', time, data: `lost:${lost}` });
  return append(next, { kind: 'rx', time, data: port.recent.slice(port.recent.length - available) });
}

/** Records bytes sent to the board (one character per byte). */
export function recordSent(log: SerialLog, bytes: string, time: number): SerialLog {
  if (bytes.length === 0) return log;
  return append({ ...log, sent: log.sent + bytes.length }, { kind: 'tx', time, data: bytes });
}

/** Marks a restart of the simulation: the counters of the boards begin again at zero. */
export function markRestart(log: SerialLog, time: number): SerialLog {
  return append({ ...log, cursor: 0 }, { kind: 'note', time, data: 'restart' });
}

/** Empties the view; what the board sent before stays taken over (it does not come back). */
export function clearSerialLog(log: SerialLog): SerialLog {
  return { ...EMPTY_SERIAL_LOG, port: log.port, cursor: log.cursor };
}

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

const ENDINGS: Record<SerialLineEnding, string> = { none: '', lf: '\n', cr: '\r', crlf: '\r\n' };

/**
 * The bytes of a line the user types, as one character per byte: the text in UTF-8 (as the
 * Arduino serial monitor sends it) followed by the chosen line ending.
 */
export function encodeSerialInput(text: string, ending: SerialLineEnding): string {
  const bytes = new TextEncoder().encode(text.slice(0, SERIAL_INPUT_LIMIT));
  let encoded = '';
  for (const byte of bytes) encoded += String.fromCharCode(byte);
  return encoded + ENDINGS[ending];
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

const bytesOf = (data: string): Uint8Array => Uint8Array.from(data, (character) => character.charCodeAt(0) & 0xff);

export interface SerialLine {
  readonly kind: SerialEntryKind;
  /** Time of the entry in which the line began (s). */
  readonly time: number;
  readonly text: string;
}

/**
 * The log as lines of text. Received and sent bytes are decoded as UTF-8 across entries (a
 * character split between two reports is shown once, complete); "\n" ends a line, "\r" is
 * dropped. Notes are lines of their own.
 */
export function serialLines(entries: readonly SerialEntry[]): SerialLine[] {
  const lines: SerialLine[] = [];
  const decoders = { rx: new TextDecoder('utf-8'), tx: new TextDecoder('utf-8') };
  let current: { kind: SerialEntryKind; time: number; text: string } | null = null;
  for (const entry of entries) {
    if (entry.kind === 'note') {
      if (current) lines.push(current);
      current = null;
      lines.push({ kind: 'note', time: entry.time, text: entry.data });
      continue;
    }
    const text = decoders[entry.kind].decode(bytesOf(entry.data), { stream: true }).replace(/\r/g, '');
    if (current && current.kind !== entry.kind) {
      lines.push(current);
      current = null;
    }
    const parts = text.split('\n');
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index] as string;
      if (index > 0) {
        lines.push(current ?? { kind: entry.kind, time: entry.time, text: '' });
        current = null;
      }
      if (part.length > 0) {
        current ??= { kind: entry.kind, time: entry.time, text: '' };
        current.text += part;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

export interface SerialHexRow {
  readonly kind: 'rx' | 'tx';
  readonly time: number;
  /** Position of the first byte of the row in its direction (bytes). */
  readonly offset: number;
  readonly hex: string;
  readonly ascii: string;
}

/** The log as rows of at most 16 bytes per direction, for the hexadecimal view. */
export function serialHexRows(entries: readonly SerialEntry[]): SerialHexRow[] {
  const rows: SerialHexRow[] = [];
  const offsets = { rx: 0, tx: 0 };
  for (const entry of entries) {
    if (entry.kind === 'note') continue;
    for (let start = 0; start < entry.data.length; start += 16) {
      const chunk = entry.data.slice(start, start + 16);
      const codes = Array.from(chunk, (character) => character.charCodeAt(0) & 0xff);
      rows.push({
        kind: entry.kind,
        time: entry.time,
        offset: offsets[entry.kind],
        hex: codes.map((code) => code.toString(16).toUpperCase().padStart(2, '0')).join(' '),
        ascii: codes.map((code) => (code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : '.')).join(''),
      });
      offsets[entry.kind] += codes.length;
    }
  }
  return rows;
}

/** The log as a text file: received and sent data as lines, each with its time and direction. */
export function serialLogText(log: SerialLog, labels: { received: string; sent: string; note(code: string): string }): string {
  return serialLines(log.entries)
    .map((line) => {
      const time = line.time.toFixed(6);
      if (line.kind === 'note') return `${time}\t--\t${labels.note(line.text)}`;
      return `${time}\t${line.kind === 'rx' ? labels.received : labels.sent}\t${line.text}`;
    })
    .join('\n');
}

/* ------------------------------------------------------------------ */
/* Bit rate                                                            */
/* ------------------------------------------------------------------ */

export type BaudVerdict = 'match' | 'marginal' | 'mismatch';

/**
 * Whether the two ends of the line understand each other. The limits are those of the ATmega328P
 * datasheet ("Asynchronous Operational Range", normal speed, 8-bit frames as in 8N1): up to ±2.0 %
 * is the recommended maximum receiver error; frames fail beyond +4.58 % / −4.54 %. Between the
 * two the link works only when the rest of the error budget is small ("marginal").
 */
export function compareBaud(firmwareBaud: number, monitorBaud: number): { error: number; verdict: BaudVerdict } {
  const error = (firmwareBaud - monitorBaud) / monitorBaud;
  if (Math.abs(error) <= 0.02) return { error, verdict: 'match' };
  if (error <= 0.0458 && error >= -0.0454) return { error, verdict: 'marginal' };
  return { error, verdict: 'mismatch' };
}
