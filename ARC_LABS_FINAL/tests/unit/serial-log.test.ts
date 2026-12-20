/**
 * The serial log of the simulation workspace (apps/desktop/src/integration/simulation/serialLog):
 * how reports of a board are taken over, what is counted as lost, how the log is bounded and
 * how bytes become lines, hexadecimal rows and the bytes that are sent.
 */
import { describe, expect, it } from 'vitest';
import {
  absorbSerial,
  clearSerialLog,
  compareBaud,
  EMPTY_SERIAL_LOG,
  encodeSerialInput,
  markRestart,
  readSerialPort,
  recordSent,
  SERIAL_ENTRY_LIMIT,
  SERIAL_LOG_LIMIT,
  serialHexRows,
  serialLines,
  serialLogText,
  type SerialPort,
} from '../../apps/desktop/src/integration/simulation/serialLog';

/** A report of a board that has sent `total` bytes and still holds the last `recent` of them. */
function port(recent: string, total: number, extra: Partial<SerialPort> = {}): SerialPort {
  return { recent, total, baud: 9615.38, format: '8N1', receiver: false, pending: 0, inputDropped: 0, ...extra };
}

/** UTF-8 bytes of a text, one character per byte (the form the board reports). */
const utf8 = (text: string): string => String.fromCharCode(...new TextEncoder().encode(text));

describe('reading the state of a board', () => {
  it('reads the fields the ATmega328P boards report', () => {
    const read = readSerialPort({ serialOutput: 'OK\n', serialBytes: 3, serialBaud: 9615.384615, serialFormat: '8N1', serialReceiver: true, serialPending: 2, running: true });
    expect(read).toEqual({ recent: 'OK\n', total: 3, baud: 9615.384615, format: '8N1', receiver: true, pending: 2, inputDropped: 0 });
  });

  it('a component without a serial line, or malformed values, give no port', () => {
    expect(readSerialPort(undefined)).toBeNull();
    expect(readSerialPort({ brightness: 1 })).toBeNull();
    expect(readSerialPort({ serialOutput: 'x', serialBytes: -1 })).toBeNull();
    expect(readSerialPort({ serialOutput: 5, serialBytes: 1 })).toBeNull();
    // A port that is switched off reports no bit rate or format.
    expect(readSerialPort({ serialOutput: '', serialBytes: 0 })).toMatchObject({ baud: null, format: null, receiver: false });
    expect(readSerialPort({ serialOutput: '', serialBytes: 0, serialFormat: 'x;y' })?.format).toBeNull();
  });
});

describe('taking over reports', () => {
  it('takes over only the bytes that are new since the previous report', () => {
    let log = absorbSerial(EMPTY_SERIAL_LOG, port('Hel', 3), 0.01);
    log = absorbSerial(log, port('Hello\n', 6), 0.02);
    expect(log.entries.map((entry) => [entry.kind, entry.data, entry.time])).toEqual([
      ['rx', 'Hel', 0.01],
      ['rx', 'lo\n', 0.02],
    ]);
    expect(log.received).toBe(6);
    expect(log.lost).toBe(0);
    expect(log.cursor).toBe(6);
  });

  it('returns the same log for a report that carries nothing new', () => {
    const log = absorbSerial(EMPTY_SERIAL_LOG, port('abc', 3), 0.01);
    expect(absorbSerial(log, port('abc', 3), 0.05)).toBe(log);
    // A changed setting of the port is taken over without new data.
    const changed = absorbSerial(log, port('abc', 3, { pending: 4 }), 0.05);
    expect(changed).not.toBe(log);
    expect(changed.port?.pending).toBe(4);
    expect(changed.entries).toHaveLength(1);
  });

  it('counts bytes the board dropped before a report as lost and never invents them', () => {
    // The board holds its last 4 bytes; 10 were sent since the previous report at 2 bytes.
    let log = absorbSerial(EMPTY_SERIAL_LOG, port('ab', 2), 0.01);
    log = absorbSerial(log, port('ghij', 12), 0.02);
    expect(log.lost).toBe(6);
    expect(log.received).toBe(12);
    expect(log.entries.map((entry) => [entry.kind, entry.data])).toEqual([
      ['rx', 'ab'],
      ['note', 'lost:6'],
      ['rx', 'ghij'],
    ]);
  });

  it('a counter that goes back is a board that started again', () => {
    let log = absorbSerial(EMPTY_SERIAL_LOG, port('first\n', 6), 0.1);
    log = markRestart(log, 0.2);
    expect(log.cursor).toBe(0);
    log = absorbSerial(log, port('again\n', 6), 0.3);
    expect(serialLines(log.entries).map((line) => [line.kind, line.text])).toEqual([
      ['rx', 'first'],
      ['note', 'restart'],
      ['rx', 'again'],
    ]);
    // Without the marker (a report that arrives first): the lower counter alone starts again.
    const direct = absorbSerial(absorbSerial(EMPTY_SERIAL_LOG, port('xxxx', 4), 0.1), port('y', 1), 0.2);
    expect(direct.entries.map((entry) => entry.data)).toEqual(['xxxx', 'y']);
  });

  it('stays within its character and entry limits and counts what it removed', () => {
    let log = EMPTY_SERIAL_LOG;
    const chunk = 'z'.repeat(4000);
    let total = 0;
    for (let index = 0; index < 20; index += 1) {
      total += chunk.length;
      log = absorbSerial(log, port(chunk, total), index);
    }
    expect(log.size).toBe(SERIAL_LOG_LIMIT);
    expect(log.entries.reduce((sum, entry) => sum + entry.data.length, 0)).toBe(SERIAL_LOG_LIMIT);
    expect(log.trimmed).toBe(total - SERIAL_LOG_LIMIT);
    expect(log.received).toBe(total);

    let many = EMPTY_SERIAL_LOG;
    for (let index = 1; index <= SERIAL_ENTRY_LIMIT + 10; index += 1) many = absorbSerial(many, port('a', index), index);
    expect(many.entries).toHaveLength(SERIAL_ENTRY_LIMIT);
    expect(many.trimmed).toBe(10);
  });

  it('clearing empties the view; bytes taken over before do not come back', () => {
    let log = absorbSerial(EMPTY_SERIAL_LOG, port('old', 3), 0.1);
    log = clearSerialLog(log);
    expect(log.entries).toEqual([]);
    expect(log.cursor).toBe(3);
    log = absorbSerial(log, port('oldnew', 6), 0.2);
    expect(log.entries.map((entry) => entry.data)).toEqual(['new']);
  });
});

describe('lines, hexadecimal rows and sending', () => {
  it('decodes UTF-8 across reports and splits lines at "\\n", dropping "\\r"', () => {
    const bytes = utf8('Sayaç: 1\r\nhazır\r\n');
    // The two bytes of "ç" arrive in two different reports.
    const split = bytes.indexOf('\u00c3') + 1;
    let log = absorbSerial(EMPTY_SERIAL_LOG, port(bytes.slice(0, split), split), 0.1);
    log = absorbSerial(log, port(bytes, bytes.length), 0.2);
    const lines = serialLines(log.entries);
    expect(lines.map((line) => line.text)).toEqual(['Sayaç: 1', 'hazır']);
    // A line carries the time of the report in which it began.
    expect(lines.map((line) => line.time)).toEqual([0.1, 0.2]);
  });

  it('shows sent text as lines of its own between the received data', () => {
    let log = absorbSerial(EMPTY_SERIAL_LOG, port('ready\n', 6), 0.1);
    log = recordSent(log, encodeSerialInput('abc', 'lf'), 0.15);
    log = absorbSerial(log, port('ready\nABC', 9), 0.2);
    expect(serialLines(log.entries).map((line) => [line.kind, line.text])).toEqual([
      ['rx', 'ready'],
      ['tx', 'abc'],
      ['rx', 'ABC'],
    ]);
    expect(log.sent).toBe(4);
    expect(serialLines([])).toEqual([]);
    // An empty line is a line.
    expect(serialLines(absorbSerial(EMPTY_SERIAL_LOG, port('a\n\nb', 4), 0).entries).map((line) => line.text)).toEqual(['a', '', 'b']);
  });

  it('encodes typed text as UTF-8 with the chosen line ending', () => {
    expect(encodeSerialInput('A', 'none')).toBe('A');
    expect(encodeSerialInput('A', 'lf')).toBe('A\n');
    expect(encodeSerialInput('A', 'cr')).toBe('A\r');
    expect(encodeSerialInput('A', 'crlf')).toBe('A\r\n');
    expect(Array.from(encodeSerialInput('ş', 'none'), (character) => character.charCodeAt(0))).toEqual([0xc5, 0x9f]);
  });

  it('hexadecimal rows hold at most 16 bytes, numbered per direction', () => {
    let log = absorbSerial(EMPTY_SERIAL_LOG, port('0123456789ABCDEFG\r\n', 19), 0.1);
    log = recordSent(log, '\u0001', 0.2);
    const rows = serialHexRows(log.entries);
    expect(rows.map((row) => [row.kind, row.offset, row.hex.split(' ').length])).toEqual([
      ['rx', 0, 16],
      ['rx', 16, 3],
      ['tx', 0, 1],
    ]);
    expect(rows[1]?.hex).toBe('47 0D 0A');
    expect(rows[1]?.ascii).toBe('G..');
    expect(rows[2]?.hex).toBe('01');
  });

  it('writes the log as text with time and direction', () => {
    let log = absorbSerial(EMPTY_SERIAL_LOG, port('x\n', 2), 0.5);
    log = recordSent(log, 'y\n', 0.75);
    const text = serialLogText(log, { received: 'RX', sent: 'TX', note: (code) => `<${code}>` });
    expect(text).toBe('0.500000\tRX\tx\n0.750000\tTX\ty');
  });
});

describe('bit rate check (ATmega328P datasheet, 8-bit frames)', () => {
  it('9615 bit/s against a 9600 monitor matches', () => {
    expect(compareBaud(16e6 / (16 * 104), 9600).verdict).toBe('match');
  });

  it("115 200 at 16 MHz (U2X0, UBRR0 = 16, Arduino's setting) is marginal: +2.1 %", () => {
    const { error, verdict } = compareBaud(16e6 / (8 * 17), 115200);
    expect(error).toBeCloseTo(0.0212, 4);
    expect(verdict).toBe('marginal');
  });

  it('115 200 without U2X0 (UBRR0 = 8) is −3.5 %: marginal; a wrong rate is a mismatch', () => {
    expect(compareBaud(16e6 / (16 * 9), 115200).verdict).toBe('marginal');
    expect(compareBaud(16e6 / (16 * 104), 115200).verdict).toBe('mismatch');
    expect(compareBaud(16e6 / (16 * 104), 4800).verdict).toBe('mismatch');
    // The limits of the datasheet: +4.58 % / −4.54 %.
    expect(compareBaud(9600 * 1.0457, 9600).verdict).toBe('marginal');
    expect(compareBaud(9600 * 1.046, 9600).verdict).toBe('mismatch');
    expect(compareBaud(9600 * 0.9547, 9600).verdict).toBe('marginal');
    expect(compareBaud(9600 * 0.954, 9600).verdict).toBe('mismatch');
  });
});
